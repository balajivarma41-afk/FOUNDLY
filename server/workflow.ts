import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  Timestamp, type DocumentSnapshot, type Transaction,
} from 'firebase-admin/firestore';
import type {
  AuditLogEntry, CaseMatch, HandoffRecord, VerificationQuestion,
} from '../src/types/foundly.ts';
import {
  classifyMatchTier, computeLocationScore, computeOverallMatchScore, computeTimeScore,
  haversineDistanceMeters,
} from '../src/utils/scoring.ts';
import { makePublicCase, MAX_IMAGE_BYTES, parseImage, serializeCase, validImageBytes, type CaseDocument } from './report.ts';
import type { IntakeRequest } from './schemas.ts';
import { ApiError, db, digest, PUBLICATION_VERSION, storage } from './security.ts';
import { getActiveVerificationLock, MAX_VERIFICATION_ATTEMPTS, recordVerificationAttempt } from './verificationAttempts.ts';

const cases = db.collection('cases');
const vaults = db.collection('caseVault');
const matches = db.collection('matches');
const handoffs = db.collection('handoffs');
const secrets = db.collection('handoffSecrets');
const sessions = db.collection('verificationSessions');
const attemptCounts = db.collection('verificationAttempts');
const notifications = db.collection('notifications');
const auditLogs = db.collection('auditLogs');
const matchQueue = db.collection('matchQueue');

const ELIGIBLE_STATUSES = ['open', 'matched'] as const;
const MATCH_CANDIDATES = 36;
const CREDENTIAL_LIFETIME = 15 * 60_000;
const SESSION_LIFETIME = 20 * 60_000;
const MAX_CREDENTIAL_FAILURES = 5;
export const MATCH_SWEEP_INTERVAL = 30_000;
const question: VerificationQuestion = {
  id: 'private-detail',
  q: 'Enter one short identifying detail about the item that the finder kept private.',
  type: 'open_detail',
};

type Versioned = { publicationVersion: number };
type VaultDocument = Omit<IntakeRequest, 'caseId' | 'images'> & Versioned & {
  ownerUid: string;
  fingerprint: string;
  photoPaths: string[];
  ready: boolean;
  createdAt: Timestamp;
};
type MatchDocument = Omit<CaseMatch, 'id' | 'createdAt'> & Versioned & { createdAt: Timestamp };
type HandoffDocument = Omit<HandoffRecord, 'id' | 'pin' | 'qrToken' | 'createdAt' | 'completedAt' | 'credentialExpiresAt'>
  & Versioned & { createdAt: Timestamp; completedAt?: Timestamp };
type SecretDocument = { pin: string; qrToken: string; expiresAt: Timestamp; failures: number };
type SessionDocument = {
  uid: string; matchId: string; foundCaseId: string; expiresAt: Timestamp; passed: boolean;
};
type AttemptDocument = { attempts: number; lockedUntil?: number };
type PendingMatch = { uid: string; attempts: number; nextAttemptAt: Timestamp };
type HandoffResponse = HandoffRecord & { credentialExpiresAt?: string };

function saved<T extends Versioned>(snapshot: DocumentSnapshot): T | null {
  const data = snapshot.data();
  return data?.publicationVersion === PUBLICATION_VERSION ? data as T : null;
}

function stableId(...parts: string[]) {
  return digest(JSON.stringify(parts)).slice(0, 40);
}

function activeReport(report: CaseDocument) {
  return report.visibility === 'public' && ELIGIBLE_STATUSES.some((status) => status === report.status);
}

function iso(timestamp: Timestamp) {
  return timestamp.toDate().toISOString();
}

function serializeMatch(id: string, match: MatchDocument): CaseMatch {
  const { publicationVersion, createdAt, ...summary } = match;
  return { ...summary, id, createdAt: iso(createdAt) };
}

function serializeHandoff(id: string, handoff: HandoffDocument, secret?: SecretDocument): HandoffResponse {
  const { publicationVersion, createdAt, completedAt, ...shared } = handoff;
  return {
    ...shared, id, createdAt: iso(createdAt),
    ...(completedAt ? { completedAt: iso(completedAt) } : {}),
    pin: secret?.pin ?? '',
    qrToken: secret?.qrToken ?? '',
    ...(secret ? { credentialExpiresAt: iso(secret.expiresAt) } : {}),
  };
}

function issueCredential(): SecretDocument {
  return {
    pin: String(randomInt(1_000_000)).padStart(6, '0'),
    qrToken: randomBytes(24).toString('base64url'),
    expiresAt: Timestamp.fromMillis(Date.now() + CREDENTIAL_LIFETIME),
    failures: 0,
  };
}

function equalSecret(a: string, b: string) {
  return timingSafeEqual(Buffer.from(digest(a), 'hex'), Buffer.from(digest(b), 'hex'));
}

function canonicalAnswer(answer: string) {
  return answer.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ');
}

function notifyParticipants(
  tx: Transaction, id: string, match: MatchDocument, event: 'suggestion' | 'ready' | 'complete', now: Timestamp,
) {
  const messages = {
    suggestion: ['Possible match', 'Open your case to review a possible match.'],
    ready: ['Handoff ready', 'Open the handoff to arrange a staffed public meeting.'],
    complete: ['Handoff completed', 'Both participants confirmed the item exchange.'],
  };
  const [title, body] = messages[event];
  const recipients = [
    [match.lostOwnerUid, match.lostCaseId],
    [match.foundOwnerUid, match.foundCaseId],
  ];
  for (const [uid, caseId] of recipients) {
    tx.create(notifications.doc(stableId(event, id, uid)), {
      publicationVersion: PUBLICATION_VERSION, uid, caseId, matchId: id, title, body, read: false, createdAt: now,
      ...(event === 'suggestion' ? {} : { handoffId: id }),
    });
  }
}

export async function createReport(uid: string, input: IntakeRequest) {
  const { caseId, images, ...privateInput } = input;
  const decoded = images.map(parseImage);
  const fingerprint = digest(JSON.stringify(input));
  const batchDate = Timestamp.now();
  const pendingCase = makePublicCase(input, uid, batchDate);
  const caseRef = cases.doc(caseId);
  const vaultRef = vaults.doc(caseId);
  const photoPaths = decoded.map((_, i) => 'case-originals/' + caseId + '/' + (i + 1));

  const published = await db.runTransaction(async (tx) => {
    const [caseDoc, vaultDoc] = await tx.getAll(caseRef, vaultRef);
    const vault = saved<VaultDocument>(vaultDoc);
    const report = saved<CaseDocument>(caseDoc);
    if (caseDoc.exists && !report || vaultDoc.exists && !vault ||
        vault && (vault.ownerUid !== uid || vault.fingerprint !== fingerprint) ||
        report && (!vault?.ready || report.ownerUid !== uid)) {
      throw new ApiError(409, 'This report ID is already in use.');
    }
    if (report) return true;
    if (!vault) tx.create(vaultRef, {
      ...privateInput, ownerUid: uid, fingerprint, photoPaths, ready: false,
      publicationVersion: PUBLICATION_VERSION, createdAt: batchDate,
    } satisfies VaultDocument);
    return false;
  });

  if (!published) {
    await Promise.all(decoded.map(async ({ bytes, mime }, i) => {
      try {
        await storage.file(photoPaths[i]).save(bytes, {
          resumable: false, contentType: mime, preconditionOpts: { ifGenerationMatch: 0 },
          metadata: { cacheControl: 'private, no-store', contentDisposition: 'attachment' },
        });
      } catch (error) {
        if ((error as { code?: number }).code !== 412) throw error;
      }
    }));

    await db.runTransaction(async (tx) => {
      const [caseDoc, vaultDoc] = await tx.getAll(caseRef, vaultRef);
      const vault = saved<VaultDocument>(vaultDoc);
      if (!vault || vault.ownerUid !== uid || vault.fingerprint !== fingerprint) {
        throw new ApiError(409, 'This report reservation is unavailable.');
      }
      if (caseDoc.exists && !vault.ready) throw new ApiError(409, 'This report ID is already in use.');
      if (!caseDoc.exists) {
        tx.create(caseRef, pendingCase);
        tx.update(vaultRef, { ready: true });
        tx.create(matchQueue.doc(caseId), {
          uid, attempts: 0, nextAttemptAt: Timestamp.fromMillis(Date.now() + MATCH_SWEEP_INTERVAL),
        } satisfies PendingMatch);
        tx.create(db.collection('agentLogs').doc(caseId).collection('steps').doc('intake'), {
          publicationVersion: PUBLICATION_VERSION, caseOwnerUid: uid, stepType: 'intake',
          title: 'Report published', detail: 'Private report information and photos are stored separately.',
          confidence: 100, evidence: [], createdAt: batchDate,
        });
      }
    });
  }

  const final = saved<CaseDocument>(await caseRef.get());
  if (!final || final.ownerUid !== uid) throw new ApiError(409, 'The report is unavailable.');
  let suggested: CaseMatch[] = [];
  try {
    if (activeReport(final)) suggested = await rankMatches(uid, caseId);
    await matchQueue.doc(caseId).delete();
  } catch (error) {
    console.warn('Report published with matching pending', (error as { code?: number }).code ?? 'retry');
  }
  const current = saved<CaseDocument>(await caseRef.get()) ?? final;
  return { case: serializeCase(caseId, current), matches: suggested };
}

async function getPrivateReportForOwner(uid: string, caseId: string) {
  const [caseDoc, vaultDoc] = await db.getAll(cases.doc(caseId), vaults.doc(caseId));
  const report = saved<CaseDocument>(caseDoc);
  const vault = saved<VaultDocument>(vaultDoc);
  if (report?.ownerUid !== uid || vault?.ownerUid !== uid || !vault.ready) {
    throw new ApiError(404, 'Report not found.');
  }
  return vault;
}

export async function readPrivateReport(uid: string, caseId: string) {
  const vault = await getPrivateReportForOwner(uid, caseId);
  const { title, description, brand, material, colors, location, holdingLocation, timestamp } = vault;
  return {
    details: {
      title, description, brand, material, colors, location, holdingLocation, timestamp,
      photoCount: vault.photoPaths.length,
    },
  };
}

export async function readPrivatePhoto(uid: string, caseId: string, index: number) {
  const vault = await getPrivateReportForOwner(uid, caseId);
  const path = vault.photoPaths[index];
  const missing = new ApiError(404, 'Photo not found.');
  if (path !== 'case-originals/' + caseId + '/' + (index + 1)) throw missing;

  const file = storage.file(path);
  try {
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size);
    if (!Number.isSafeInteger(size) || size < 12 || size > MAX_IMAGE_BYTES) throw missing;

    const chunks: Buffer[] = [];
    let received = 0;
    for await (const chunk of file.createReadStream({ decompress: false })) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      received += bytes.length;
      if (received > size) throw missing;
      chunks.push(bytes);
    }
    const bytes = Buffer.concat(chunks, received);
    const mime = metadata.contentType ?? '';
    if (received !== size || !validImageBytes(bytes, mime)) throw missing;
    return { imageDataUrl: 'data:' + mime + ';base64,' + bytes.toString('base64') };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (Number((error as { code?: number }).code) === 404) throw missing;
    throw new ApiError(503, 'Could not load the photo. Please try again.');
  }
}

export async function retryPendingMatches() {
  const due = await matchQueue.where('nextAttemptAt', '<=', Timestamp.now())
    .orderBy('nextAttemptAt').limit(5).get();
  await Promise.all(due.docs.map(async ({ ref }) => {
    const uid = await db.runTransaction(async (tx) => {
      const work = (await tx.get(ref)).data() as PendingMatch | undefined;
      const now = Date.now();
      if (!work || work.nextAttemptAt.toMillis() > now) return;
      const wait = Math.min(3_600_000, MATCH_SWEEP_INTERVAL * 2 ** Math.min(7, work.attempts));
      tx.update(ref, { attempts: work.attempts + 1, nextAttemptAt: Timestamp.fromMillis(now + wait) });
      return work.uid;
    });
    if (!uid) return;
    try {
      await rankMatches(uid, ref.id);
      await ref.delete();
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        await ref.delete();
      } else {
        console.warn('Pending report matching will retry', (error as { code?: number }).code ?? 'retry');
      }
    }
  }));
}

function scoreCandidate(sourceId: string, source: CaseDocument, otherId: string, other: CaseDocument) {
  const sourceIsLost = source.type === 'lost';
  const [lostCaseId, foundCaseId] = sourceIsLost ? [sourceId, otherId] : [otherId, sourceId];
  const [lost, found] = sourceIsLost ? [source, other] : [other, source];
  const distance = haversineDistanceMeters(lost.location.lat, lost.location.lng, found.location.lat, found.location.lng);
  const time = computeTimeScore(lost.timestamp, found.timestamp);
  if (distance > 20_000 || time === 0) return null;
  const location = computeLocationScore(distance, lost.location.radiusMeters, found.location.radiusMeters);
  const sharedColors = lost.colors.filter((color) => found.colors.includes(color));
  const visual = lost.colors.length > 0 && found.colors.length > 0
    ? (sharedColors.length > 0 ? 95 : 33)
    : 60;
  const semantic = lost.material && found.material ? (lost.material === found.material ? 92 : 55) : 72;
  const scores = computeOverallMatchScore({ visual, semantic, time, location, plausibility: (time + location) / 2 });
  const tier = classifyMatchTier(scores.overall);
  if (tier === 'unlikely') return null;
  const match: MatchDocument = {
    publicationVersion: PUBLICATION_VERSION,
    lostCaseId, foundCaseId, lostOwnerUid: lost.ownerUid, foundOwnerUid: found.ownerUid, scores, tier,
    status: 'suggested', createdAt: Timestamp.now(),
    explanation: sharedColors.length > 0
      ? 'These reports share a category and at least one reported color.'
      : 'These reports share a category. Review the available details before making a claim.',
    plausibilityNote: 'Timing and approximate area contribute to the score.',
  };
  return { match, id: stableId(lostCaseId, foundCaseId), otherId };
}

export async function rankMatches(uid: string, caseId: string) {
  const caseRef = cases.doc(caseId);
  const source = saved<CaseDocument>(await caseRef.get());
  if (!source || source.ownerUid !== uid) throw new ApiError(404, 'Report not found.');
  if (!activeReport(source)) return [];

  const snapshot = await cases
    .where('publicationVersion', '==', PUBLICATION_VERSION)
    .where('type', '==', source.type === 'lost' ? 'found' : 'lost')
    .where('category', '==', source.category)
    .where('status', 'in', ELIGIBLE_STATUSES)
    .orderBy('createdAt', 'desc')
    .limit(MATCH_CANDIDATES).get();

  const ranked = snapshot.docs.flatMap((doc) => {
    const candidate = saved<CaseDocument>(doc);
    if (!candidate || !activeReport(candidate) || candidate.ownerUid === uid) return [];
    const scored = scoreCandidate(caseId, source, doc.id, candidate);
    return scored ? [scored] : [];
  }).sort((a, b) => b.match.scores.overall - a.match.scores.overall || a.id.localeCompare(b.id));
  if (!ranked.length) return [];
  const existing = await db.getAll(...ranked.map(({ id }) => matches.doc(id)));
  const top = ranked.filter((_, index) => {
    const snapshot = existing[index];
    const match = saved<MatchDocument>(snapshot);
    return !snapshot.exists || match?.status === 'suggested' || match?.status === 'verifying';
  }).slice(0, 3);
  if (!top.length) return [];

  return db.runTransaction(async (tx) => {
    const [sourceDoc, ...rows] = await tx.getAll(
      caseRef, ...top.map(({ otherId }) => cases.doc(otherId)), ...top.map(({ id }) => matches.doc(id)),
    );
    const current = saved<CaseDocument>(sourceDoc);
    if (!current || current.ownerUid !== uid || !activeReport(current)) return [];
    const now = Timestamp.now();
    const result: CaseMatch[] = [];
    top.forEach(({ match, id }, index) => {
      const candidate = saved<CaseDocument>(rows[index]);
      if (!candidate || !activeReport(candidate)) return;
      const existing = saved<MatchDocument>(rows[top.length + index]);
      if (existing) {
        if (existing.status === 'suggested' || existing.status === 'verifying') {
          result.push(serializeMatch(id, existing));
        }
        return;
      }
      if (rows[top.length + index].exists) return;
      tx.create(matches.doc(id), match);
      notifyParticipants(tx, id, match, 'suggestion', now);
      if (candidate.status === 'open') tx.update(rows[index].ref, { status: 'matched', updatedAt: now });
      result.push(serializeMatch(id, match));
    });
    if (result.length && current.status === 'open') tx.update(caseRef, { status: 'matched', updatedAt: now });
    return result;
  });
}

export async function dismissMatch(uid: string, matchId: string) {
  const ref = matches.doc(matchId);
  return db.runTransaction(async (tx) => {
    const match = saved<MatchDocument>(await tx.get(ref));
    if (!match || ![match.lostOwnerUid, match.foundOwnerUid].includes(uid)) {
      throw new ApiError(404, 'Match not found.');
    }
    if (match.status === 'rejected') return { match: serializeMatch(matchId, match) };
    if (match.status !== 'suggested' && match.status !== 'verifying') {
      throw new ApiError(409, 'This match already has a handoff.');
    }
    match.status = 'rejected';
    tx.update(ref, { status: match.status });
    return { match: serializeMatch(matchId, match) };
  });
}

async function verificationContext(tx: Transaction, match: MatchDocument) {
  const [lostDoc, foundDoc, vaultDoc] = await tx.getAll(
    cases.doc(match.lostCaseId), cases.doc(match.foundCaseId), vaults.doc(match.foundCaseId),
  );
  const lost = saved<CaseDocument>(lostDoc);
  const found = saved<CaseDocument>(foundDoc);
  const vault = saved<VaultDocument>(vaultDoc);
  if (!lost || !found || lost.ownerUid !== match.lostOwnerUid || found.ownerUid !== match.foundOwnerUid ||
      lost.ownerUid === found.ownerUid || lost.type !== 'lost' || found.type !== 'found' ||
      !activeReport(lost) || !activeReport(found) || !vault?.ready || vault.ownerUid !== found.ownerUid ||
      !vault.privateClues.length) {
    throw new ApiError(409, 'The linked reports are unavailable for verification.');
  }
  return { vault, lostRef: lostDoc.ref, foundRef: foundDoc.ref };
}

function lockError() {
  return new ApiError(429, 'Too many unsuccessful answers. Try again after the 24-hour lockout.');
}

export async function startVerification(uid: string, matchId: string) {
  const verificationId = stableId('verify', uid, matchId);
  const ref = matches.doc(matchId);
  return db.runTransaction(async (tx) => {
    const match = saved<MatchDocument>(await tx.get(ref));
    if (!match || match.lostOwnerUid !== uid) throw new ApiError(404, 'Match not found.');
    if (match.status !== 'suggested' && match.status !== 'verifying') {
      throw new ApiError(409, 'This match is unavailable for verification.');
    }
    await verificationContext(tx, match);
    const state = (await tx.get(attemptCounts.doc(stableId(uid, match.foundCaseId)))).data() as AttemptDocument | undefined;
    if (state && getActiveVerificationLock(state)) throw lockError();
    const session: SessionDocument = {
      uid, matchId, foundCaseId: match.foundCaseId, passed: false,
      expiresAt: Timestamp.fromMillis(Date.now() + SESSION_LIFETIME),
    };
    tx.set(sessions.doc(verificationId), session);
    if (match.status === 'suggested') tx.update(ref, { status: 'verifying' });
    return {
      verificationId, modelUsed: 'Private detail check', attemptsUsed: state?.attempts ?? 0,
      maxAttempts: MAX_VERIFICATION_ATTEMPTS, questions: [question],
    };
  });
}

type CheckResult = 'passed' | 'failed' | 'locked';

function verificationResult(verificationId: string, result: CheckResult, attempts: number, lockedUntil?: string) {
  const feedback = {
    passed: 'The private detail matched. Your handoff is ready.',
    failed: 'That answer did not match the private detail.',
    locked: 'Too many unsuccessful answers. Try again after the lockout.',
  };
  const score = result === 'passed' ? 100 : 0;
  return {
    verificationId, result, modelUsed: 'Private detail check',
    overallScore: score, suspicionScore: 0, perQuestionScore: [score], attempts,
    maxAttempts: MAX_VERIFICATION_ATTEMPTS, feedback: feedback[result], lockedUntil,
  };
}

export async function submitVerification(uid: string, verificationId: string, answer: string) {
  const sessionRef = sessions.doc(verificationId);
  const outcome = await db.runTransaction(async (tx) => {
    const session = (await tx.get(sessionRef)).data() as SessionDocument | undefined;
    if (!session || session.uid !== uid) throw new ApiError(404, 'Verification session not found.');
    const matchRef = matches.doc(session.matchId);
    const attemptRef = attemptCounts.doc(stableId(uid, session.foundCaseId));
    const [matchDoc, attemptDoc] = await tx.getAll(matchRef, attemptRef);
    const match = saved<MatchDocument>(matchDoc);
    if (!match || match.lostOwnerUid !== uid || match.foundCaseId !== session.foundCaseId) {
      throw new ApiError(404, 'Match not found.');
    }
    const attempt = attemptDoc.data() as AttemptDocument | undefined ?? { attempts: 0 };
    if (session.passed && (match.status === 'verified' || match.status === 'completed')) {
      return { result: verificationResult(verificationId, 'passed', attempt.attempts), handoffId: session.matchId };
    }
    if (session.expiresAt.toMillis() <= Date.now() || match.status !== 'verifying') {
      throw new ApiError(409, 'Start verification again before submitting an answer.');
    }
    const { vault, lostRef, foundRef } = await verificationContext(tx, match);
    const locked = getActiveVerificationLock(attempt);
    if (locked) return { result: verificationResult(verificationId, 'locked', attempt.attempts, locked) };
    const submitted = canonicalAnswer(answer);
    const passed = vault.privateClues.map((clue) => equalSecret(canonicalAnswer(clue), submitted)).includes(true);
    if (!passed) {
      const lockedUntil = recordVerificationAttempt(attempt, false);
      tx.set(attemptRef, attempt);
      if (lockedUntil) tx.create(auditLogs.doc(), {
        actorUid: uid, eventType: 'VERIFICATION_LOCK', severity: 'high',
        detail: 'Repeated unsuccessful private-detail verification.', caseId: match.foundCaseId,
        createdAt: Timestamp.now(),
      });
      return {
        result: verificationResult(verificationId, lockedUntil ? 'locked' : 'failed', attempt.attempts, lockedUntil),
      };
    }

    const pointId = /^[A-Za-z0-9_-]{1,128}$/.test(vault.holdingLocation) ? vault.holdingLocation : '';
    const point = pointId ? (await tx.get(db.collection('collectionPoints').doc(pointId))).data() : undefined;
    const now = Timestamp.now();
    const handoff: HandoffDocument = {
      publicationVersion: PUBLICATION_VERSION,
      matchId: session.matchId, lostCaseId: match.lostCaseId, foundCaseId: match.foundCaseId,
      ownerUid: uid, finderUid: match.foundOwnerUid, status: 'active',
      meetupSuggestion: point ? String(point.name).slice(0, 120) + ' — ' + String(point.address).slice(0, 240)
        : 'Agree on a staffed, public collection point.',
      ...(point ? { collectionPointId: pointId } : {}),
      confirmedByOwner: false, confirmedByFinder: false, createdAt: now,
    };
    tx.update(sessionRef, { passed: true });
    tx.update(matchRef, { status: 'verified' });
    tx.update(lostRef, { status: 'handoff', updatedAt: now });
    tx.update(foundRef, { status: 'handoff', updatedAt: now });
    tx.create(handoffs.doc(session.matchId), handoff);
    tx.create(secrets.doc(session.matchId), issueCredential());
    notifyParticipants(tx, session.matchId, match, 'ready', now);
    return { result: verificationResult(verificationId, 'passed', attempt.attempts), handoffId: session.matchId };
  });

  return outcome.handoffId
    ? { ...outcome.result, ...(await readHandoff(uid, outcome.handoffId)) }
    : outcome.result;
}

function participant(uid: string, handoff: HandoffDocument | null) {
  if (!handoff || ![handoff.ownerUid, handoff.finderUid].includes(uid)) {
    throw new ApiError(404, 'Handoff not found.');
  }
  return handoff;
}

export async function readHandoff(uid: string, handoffId: string) {
  return db.runTransaction(async (tx) => {
    const shared = participant(uid, saved<HandoffDocument>(await tx.get(handoffs.doc(handoffId))));
    if (shared.ownerUid !== uid || shared.confirmedByFinder || shared.status !== 'active') {
      return { handoff: serializeHandoff(handoffId, shared) };
    }
    const ref = secrets.doc(handoffId);
    let secret = (await tx.get(ref)).data() as SecretDocument | undefined;
    if (!secret || secret.expiresAt.toMillis() <= Date.now()) {
      secret = issueCredential();
      tx.set(ref, secret);
    }
    return { handoff: serializeHandoff(handoffId, shared, secret) };
  });
}

export async function confirmHandoff(uid: string, handoffId: string, credential: string) {
  const ref = handoffs.doc(handoffId);
  const secretRef = secrets.doc(handoffId);
  const outcome = await db.runTransaction(async (tx) => {
    const shared = participant(uid, saved<HandoffDocument>(await tx.get(ref)));
    const finder = uid === shared.finderUid;
    const side = finder ? 'confirmedByFinder' : 'confirmedByOwner';
    if (shared[side] || shared.status === 'completed') return serializeHandoff(handoffId, shared);
    if (shared.status !== 'active') throw new ApiError(409, 'This handoff is no longer active.');
    const matchRef = matches.doc(shared.matchId);
    const [matchDoc, lostDoc, foundDoc, secretDoc] = await tx.getAll(
      matchRef, cases.doc(shared.lostCaseId), cases.doc(shared.foundCaseId), secretRef,
    );
    const match = saved<MatchDocument>(matchDoc);
    const lost = saved<CaseDocument>(lostDoc);
    const found = saved<CaseDocument>(foundDoc);
    if (!match || match.status !== 'verified' || shared.matchId !== handoffId ||
        match.lostCaseId !== shared.lostCaseId || match.foundCaseId !== shared.foundCaseId ||
        match.lostOwnerUid !== shared.ownerUid || match.foundOwnerUid !== shared.finderUid ||
        lost?.ownerUid !== shared.ownerUid || found?.ownerUid !== shared.finderUid ||
        lost.status !== 'handoff' || found.status !== 'handoff') {
      throw new ApiError(409, 'The linked cases are unavailable for confirmation.');
    }
    const secret = secretDoc.data() as SecretDocument | undefined;
    if (finder) {
      if (!credential) throw new ApiError(400, 'Enter the owner’s handoff PIN or QR code.');
      if (!secret || secret.expiresAt.toMillis() <= Date.now()) {
        throw new ApiError(409, 'Ask the owner to open the handoff for a fresh code.');
      }
      if (secret.failures >= MAX_CREDENTIAL_FAILURES) {
        throw new ApiError(429, 'Too many unsuccessful codes. Wait for the owner to get a fresh code.');
      }
      const qrText = 'foundly://handoff/' + handoffId + '/' + secret.qrToken;
      if (!equalSecret(credential, secret.pin) && !equalSecret(credential, qrText)) {
        tx.update(secretRef, { failures: secret.failures + 1 });
        return new ApiError(403, 'The handoff code does not match.');
      }
      tx.delete(secretRef);
    }

    shared[side] = true;
    if (shared.confirmedByOwner && shared.confirmedByFinder) {
      const now = Timestamp.now();
      shared.status = 'completed';
      shared.completedAt = now;
      tx.update(ref, { [side]: true, status: 'completed', completedAt: now });
      tx.update(matchRef, { status: 'completed' });
      tx.update(lostDoc.ref, { status: 'closed', updatedAt: now });
      tx.update(foundDoc.ref, { status: 'closed', updatedAt: now });
      notifyParticipants(tx, handoffId, match, 'complete', now);
    } else {
      tx.update(ref, { [side]: true });
    }
    const credentialForOwner = !finder && !shared.confirmedByFinder && secret &&
      secret.expiresAt.toMillis() > Date.now() ? secret : undefined;
    return serializeHandoff(handoffId, shared, credentialForOwner);
  });
  if (outcome instanceof ApiError) throw outcome;
  return { handoff: outcome };
}

export async function archiveReport(uid: string, caseId: string) {
  return db.runTransaction(async (tx) => {
    const ref = cases.doc(caseId);
    const report = saved<CaseDocument>(await tx.get(ref));
    if (!report) throw new ApiError(404, 'Report not found.');
    if (report.status === 'expired') return { case: serializeCase(caseId, report) };
    if (!activeReport(report)) throw new ApiError(409, 'Only open reports can be archived.');
    const updated: CaseDocument = { ...report, visibility: 'private', status: 'expired', updatedAt: Timestamp.now() };
    tx.update(ref, { status: updated.status, visibility: updated.visibility, updatedAt: updated.updatedAt });
    tx.create(auditLogs.doc(), {
      actorUid: uid, eventType: 'REPORT_ARCHIVED', severity: 'medium',
      detail: 'Staff archived the public report.', caseId, createdAt: updated.updatedAt,
    });
    return { case: serializeCase(caseId, updated) };
  });
}

export async function loadAuditLogs() {
  const snapshot = await auditLogs.orderBy('createdAt', 'desc').limit(50).get();
  return snapshot.docs.map((doc): AuditLogEntry => {
    const { actorUid, actorLabel, eventType, severity, detail, caseId, createdAt } = doc.data();
    return {
      id: doc.id, actorUid, actorLabel, eventType, severity, detail, caseId, createdAt: iso(createdAt),
    };
  });
}
