import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  FieldValue, Timestamp, type DocumentSnapshot, type Transaction,
} from 'firebase-admin/firestore';
import type {
  AuditLogEntry, CaseMatch, HandoffRecord, VerificationQuestion,
} from '../src/types/foundly.ts';
import {
  classifyMatchTier, computeLocationScore, computeOverallMatchScore, computeTimeScore,
  haversineDistanceMeters,
} from '../src/utils/scoring.ts';
import { matchWindow, MAX_MATCH_DISTANCE_METERS } from './matchWindow.ts';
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
const verificationRequests = db.collection('verificationRequests');
const notifications = db.collection('notifications');
const auditLogs = db.collection('auditLogs');
const matchQueue = db.collection('matchQueue');

const ELIGIBLE_STATUSES = ['open', 'matched'] as const;
const MATCH_CANDIDATES = 120;
const UPLOAD_LEASE_MS = 30 * 60_000;
const HANDOFF_RESERVATION_MS = 72 * 60 * 60_000;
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
  pendingUntil?: Timestamp;
  purging?: boolean;
  activeHandoffId?: string;
  createdAt: Timestamp;
};
type MatchDocument = Omit<CaseMatch, 'id' | 'createdAt'> & Versioned & { createdAt: Timestamp };
type HandoffDocument = Omit<HandoffRecord,
  'id' | 'pin' | 'qrToken' | 'status' | 'createdAt' | 'completedAt' |
  'credentialExpiresAt' | 'reservationExpiresAt' | 'reviewRequested'
> & Versioned & {
  status: HandoffRecord['status'] | 'review';
  createdAt: Timestamp;
  completedAt?: Timestamp;
  reservationExpiresAt?: Timestamp;
};
type SecretDocument = { pin: string; qrToken: string; expiresAt: Timestamp; failures: number };
type SessionDocument = {
  uid: string; matchId: string; foundCaseId: string; expiresAt: Timestamp; passed: boolean;
};
type AttemptDocument = { attempts: number; lockedUntil?: number };
type VerificationReceipt = {
  result: ReturnType<typeof verificationResult>;
  handoffId?: string;
  expiresAt: Timestamp;
};
type PendingMatch = { uid: string; attempts: number; nextAttemptAt: Timestamp };
type HandoffResponse = HandoffRecord & {
  credentialExpiresAt?: string;
  reservationExpiresAt?: string;
  reviewRequested?: boolean;
};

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

function reservationExpiry(handoff: HandoffDocument) {
  return handoff.reservationExpiresAt ??
    Timestamp.fromMillis(handoff.createdAt.toMillis() + HANDOFF_RESERVATION_MS);
}

function serializeHandoff(id: string, handoff: HandoffDocument, secret?: SecretDocument): HandoffResponse {
  const { publicationVersion, createdAt, completedAt, reservationExpiresAt, status, ...shared } = handoff;
  return {
    ...shared, id, createdAt: iso(createdAt),
    status: status === 'review' ? 'active' : status,
    reservationExpiresAt: iso(reservationExpiry(handoff)),
    ...(status === 'review' ? { reviewRequested: true } : {}),
    ...(completedAt ? { completedAt: iso(completedAt) } : {}),
    pin: secret?.pin ?? '',
    qrToken: secret?.qrToken ?? '',
    ...(secret ? { credentialExpiresAt: iso(secret.expiresAt) } : {}),
  };
}

function issueCredential(handoff: HandoffDocument): SecretDocument {
  return {
    pin: String(randomInt(1_000_000)).padStart(6, '0'),
    qrToken: randomBytes(24).toString('base64url'),
    expiresAt: Timestamp.fromMillis(Math.min(Date.now() + CREDENTIAL_LIFETIME, reservationExpiry(handoff).toMillis())),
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
  tx: Transaction, id: string, match: MatchDocument, event: 'suggestion' | 'ready' | 'complete' | 'cancelled' | 'review', now: Timestamp,
) {
  const messages = {
    suggestion: ['Possible match', 'Open your case to review a possible match.'],
    ready: ['Handoff ready', 'Open the handoff to arrange a staffed public meeting.'],
    complete: ['Handoff completed', 'The item exchange has been recorded.'],
    cancelled: ['Handoff cancelled', 'The reports are available for matching again.'],
    review: ['Handoff needs staff review', 'A staff member needs to review the handoff before it can finish.'],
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
    if (caseDoc.exists && !report || vaultDoc.exists && !vault || vault?.purging ||
        vault && (vault.ownerUid !== uid || vault.fingerprint !== fingerprint) ||
        report && (!vault?.ready || report.ownerUid !== uid)) {
      throw new ApiError(409, 'This report ID is already in use.');
    }
    if (report) return true;
    const pendingUntil = Timestamp.fromMillis(Date.now() + UPLOAD_LEASE_MS);
    if (vault) {
      tx.update(vaultRef, { pendingUntil });
    } else {
      tx.create(vaultRef, {
        ...privateInput, ownerUid: uid, fingerprint, photoPaths, ready: false, pendingUntil,
        publicationVersion: PUBLICATION_VERSION, createdAt: batchDate,
      } satisfies VaultDocument);
    }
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
      if (!vault || vault.purging || vault.ownerUid !== uid || vault.fingerprint !== fingerprint) {
        throw new ApiError(409, 'This report reservation is unavailable.');
      }
      if (caseDoc.exists && !vault.ready) throw new ApiError(409, 'This report ID is already in use.');
      if (!caseDoc.exists) {
        tx.create(caseRef, pendingCase);
        tx.update(vaultRef, { ready: true, pendingUntil: FieldValue.delete() });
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
  if (report?.ownerUid !== uid || vault?.ownerUid !== uid || !vault.ready || vault.purging) {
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
  if (distance > MAX_MATCH_DISTANCE_METERS || time === 0) return null;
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

  const window = matchWindow(source);
  if (!window) return [];
  const base = cases
    .where('publicationVersion', '==', PUBLICATION_VERSION)
    .where('type', '==', source.type === 'lost' ? 'found' : 'lost')
    .where('category', '==', source.category)
    .where('status', 'in', ELIGIBLE_STATUSES)
    .where('timestamp', '>=', window.minTimestamp)
    .where('timestamp', '<=', window.maxTimestamp)
    .where('location.lat', '>=', window.minLat)
    .where('location.lat', '<=', window.maxLat);
  const snapshots = await Promise.all(window.longitudeRanges.map(([min, max]) => base
    .where('location.lng', '>=', min)
    .where('location.lng', '<=', max)
    .orderBy('timestamp', 'desc')
    .orderBy('location.lat')
    .orderBy('location.lng')
    .orderBy('createdAt', 'desc')
    .limit(Math.floor(MATCH_CANDIDATES / window.longitudeRanges.length)).get()));

  const ranked = snapshots.flatMap(({ docs }) => docs).flatMap((doc) => {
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
  const [lostDoc, foundDoc, lostVaultDoc, foundVaultDoc] = await tx.getAll(
    cases.doc(match.lostCaseId), cases.doc(match.foundCaseId),
    vaults.doc(match.lostCaseId), vaults.doc(match.foundCaseId),
  );
  const lost = saved<CaseDocument>(lostDoc);
  const found = saved<CaseDocument>(foundDoc);
  const lostVault = saved<VaultDocument>(lostVaultDoc);
  const vault = saved<VaultDocument>(foundVaultDoc);
  if (!lost || !found || lost.ownerUid !== match.lostOwnerUid || found.ownerUid !== match.foundOwnerUid ||
      lost.ownerUid === found.ownerUid || lost.type !== 'lost' || found.type !== 'found' ||
      !activeReport(lost) || !activeReport(found) || !vault?.ready || !lostVault?.ready ||
      vault.ownerUid !== found.ownerUid || lostVault.ownerUid !== lost.ownerUid ||
      vault.purging || lostVault.purging || vault.activeHandoffId || lostVault.activeHandoffId ||
      !vault.privateClues.length) {
    throw new ApiError(409, 'The linked reports are unavailable for verification.');
  }
  return {
    vault, lostRef: lostDoc.ref, foundRef: foundDoc.ref,
    lostVaultRef: lostVaultDoc.ref, foundVaultRef: foundVaultDoc.ref,
  };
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
    maxAttempts: MAX_VERIFICATION_ATTEMPTS, feedback: feedback[result],
    ...(lockedUntil ? { lockedUntil } : {}),
  };
}

export async function submitVerification(uid: string, verificationId: string, answer: string, requestId?: string) {
  const sessionRef = sessions.doc(verificationId);
  const requestRef = requestId ? verificationRequests.doc(stableId(uid, verificationId, requestId)) : undefined;

  const outcome = await db.runTransaction(async (tx) => {
    const receipt = requestRef &&
      (await tx.get(requestRef)).data() as VerificationReceipt | undefined;
    if (receipt && receipt.expiresAt.toMillis() > Date.now()) {
      return { result: receipt.result, handoffId: receipt.handoffId };
    }

    // The receipt and any attempt or handoff are committed together. It contains no answer or pickup code.
    function respond(result: VerificationReceipt['result'], handoffId?: string) {
      const resultRecord = { result, ...(handoffId ? { handoffId } : {}) };
      if (requestRef) tx.set(requestRef, {
        ...resultRecord, expiresAt: Timestamp.fromMillis(Date.now() + SESSION_LIFETIME),
      } satisfies VerificationReceipt);
      return resultRecord;
    }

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
      return respond(verificationResult(verificationId, 'passed', attempt.attempts), session.matchId);
    }
    if (session.expiresAt.toMillis() <= Date.now() || match.status !== 'verifying') {
      throw new ApiError(409, 'Start verification again before submitting an answer.');
    }
    const { vault, lostRef, foundRef, lostVaultRef, foundVaultRef } = await verificationContext(tx, match);
    const locked = getActiveVerificationLock(attempt);
    if (locked) return respond(verificationResult(verificationId, 'locked', attempt.attempts, locked));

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
      return respond(verificationResult(verificationId, lockedUntil ? 'locked' : 'failed', attempt.attempts, lockedUntil));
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
      reservationExpiresAt: Timestamp.fromMillis(now.toMillis() + HANDOFF_RESERVATION_MS),
    };
    tx.update(sessionRef, { passed: true });
    tx.update(matchRef, { status: 'verified' });
    tx.update(lostRef, { status: 'handoff', updatedAt: now });
    tx.update(foundRef, { status: 'handoff', updatedAt: now });
    tx.update(lostVaultRef, { activeHandoffId: session.matchId });
    tx.update(foundVaultRef, { activeHandoffId: session.matchId });
    tx.create(handoffs.doc(session.matchId), handoff);
    tx.create(secrets.doc(session.matchId), issueCredential(handoff));
    notifyParticipants(tx, session.matchId, match, 'ready', now);
    return respond(verificationResult(verificationId, 'passed', attempt.attempts), session.matchId);
  });

  return outcome.handoffId
    ? { ...outcome.result, ...(await readHandoff(uid, outcome.handoffId, false)) }
    : outcome.result;
}

function participant(uid: string, handoff: HandoffDocument | null) {
  if (!handoff || ![handoff.ownerUid, handoff.finderUid].includes(uid)) {
    throw new ApiError(404, 'Handoff not found.');
  }
  return handoff;
}

async function loadReservation(tx: Transaction, handoffId: string, handoff: HandoffDocument) {
  const matchRef = matches.doc(handoff.matchId);
  const [matchDoc, lostDoc, foundDoc, lostVaultDoc, foundVaultDoc] = await tx.getAll(
    matchRef, cases.doc(handoff.lostCaseId), cases.doc(handoff.foundCaseId),
    vaults.doc(handoff.lostCaseId), vaults.doc(handoff.foundCaseId),
  );
  const match = saved<MatchDocument>(matchDoc);
  const lost = saved<CaseDocument>(lostDoc);
  const found = saved<CaseDocument>(foundDoc);
  const vaultDocs = [lostVaultDoc, foundVaultDoc];
  const vaultsValid = vaultDocs.every((doc) => {
    const vault = saved<VaultDocument>(doc);
    if (handoff.reservationExpiresAt) return vault?.activeHandoffId === handoffId;
    return !vault?.activeHandoffId || vault.activeHandoffId === handoffId;
  });

  if (!match || match.status !== 'verified' || handoff.matchId !== handoffId ||
      match.lostCaseId !== handoff.lostCaseId || match.foundCaseId !== handoff.foundCaseId ||
      match.lostOwnerUid !== handoff.ownerUid || match.foundOwnerUid !== handoff.finderUid ||
      handoff.ownerUid === handoff.finderUid || lost?.ownerUid !== handoff.ownerUid ||
      found?.ownerUid !== handoff.finderUid || lost.type !== 'lost' || found.type !== 'found' ||
      lost.status !== 'handoff' || found.status !== 'handoff' || !vaultsValid) {
    throw new ApiError(409, 'The linked cases are unavailable for this handoff.');
  }
  const reservedVaults = vaultDocs.filter((doc) => doc.get('activeHandoffId') === handoffId);
  return { match, matchRef, lostRef: lostDoc.ref, foundRef: foundDoc.ref, reservedVaults };
}

type Reservation = Awaited<ReturnType<typeof loadReservation>>;
type Disposition = 'return-to-matching' | 'mark-completed';

function finishReservation(
  tx: Transaction, handoffId: string, handoff: HandoffDocument, reservation: Reservation,
  disposition: Disposition, now: Timestamp,
): HandoffDocument {
  const completed = disposition === 'mark-completed';
  const status: HandoffDocument['status'] = completed ? 'completed' : 'cancelled';
  const { match, matchRef, lostRef, foundRef, reservedVaults } = reservation;
  const changes = completed ? {
    status, completedAt: now, confirmedByOwner: handoff.confirmedByOwner,
    confirmedByFinder: handoff.confirmedByFinder,
  } : { status };
  tx.update(handoffs.doc(handoffId), changes);
  tx.update(matchRef, { status: completed ? 'completed' : 'rejected' });
  const caseChange = { status: completed ? 'closed' : 'open', updatedAt: now };
  tx.update(lostRef, caseChange);
  tx.update(foundRef, caseChange);
  reservedVaults.forEach(({ ref }) => tx.update(ref, { activeHandoffId: FieldValue.delete() }));
  tx.delete(secrets.doc(handoffId));
  notifyParticipants(tx, handoffId, match, completed ? 'complete' : 'cancelled', now);
  return { ...handoff, ...changes };
}

async function cancelOrReview(tx: Transaction, handoffId: string, handoff: HandoffDocument) {
  const reservation = await loadReservation(tx, handoffId, handoff);
  const now = Timestamp.now();
  if (!handoff.confirmedByOwner && !handoff.confirmedByFinder) {
    return finishReservation(tx, handoffId, handoff, reservation, 'return-to-matching', now);
  }
  tx.update(handoffs.doc(handoffId), { status: 'review' });
  tx.delete(secrets.doc(handoffId));
  notifyParticipants(tx, handoffId, reservation.match, 'review', now);
  return { ...handoff, status: 'review' as const };
}

function expired(handoff: HandoffDocument) {
  return reservationExpiry(handoff).toMillis() <= Date.now();
}

export async function readHandoff(uid: string, handoffId: string, renewCredential = true) {
  return db.runTransaction(async (tx) => {
    let handoff = participant(uid, saved<HandoffDocument>(await tx.get(handoffs.doc(handoffId))));
    if (handoff.status === 'active' && expired(handoff)) handoff = await cancelOrReview(tx, handoffId, handoff);
    if (handoff.ownerUid !== uid || handoff.confirmedByFinder || handoff.status !== 'active') {
      return { handoff: serializeHandoff(handoffId, handoff) };
    }
    await loadReservation(tx, handoffId, handoff);
    const ref = secrets.doc(handoffId);
    let secret = (await tx.get(ref)).data() as SecretDocument | undefined;
    if (!secret || secret.expiresAt.toMillis() <= Date.now()) {
      secret = renewCredential ? issueCredential(handoff) : undefined;
      if (secret) tx.set(ref, secret);
    }
    return { handoff: serializeHandoff(handoffId, handoff, secret) };
  });
}

export async function cancelHandoff(uid: string, handoffId: string) {
  return db.runTransaction(async (tx) => {
    const handoff = participant(uid, saved<HandoffDocument>(await tx.get(handoffs.doc(handoffId))));
    if (handoff.status === 'completed') throw new ApiError(409, 'This handoff is already completed.');
    const changed = handoff.status === 'active' ? await cancelOrReview(tx, handoffId, handoff) : handoff;
    return { handoff: serializeHandoff(handoffId, changed) };
  });
}

export async function confirmHandoff(uid: string, handoffId: string, credential: string) {
  const ref = handoffs.doc(handoffId);
  const secretRef = secrets.doc(handoffId);
  const outcome = await db.runTransaction(async (tx) => {
    const handoff = participant(uid, saved<HandoffDocument>(await tx.get(ref)));
    if (handoff.status === 'completed') return serializeHandoff(handoffId, handoff);
    if (handoff.status !== 'active') throw new ApiError(409, 'This handoff is no longer active.');
    if (expired(handoff)) {
      return serializeHandoff(handoffId, await cancelOrReview(tx, handoffId, handoff));
    }

    const finder = uid === handoff.finderUid;
    const side = finder ? 'confirmedByFinder' : 'confirmedByOwner';
    if (handoff[side]) return serializeHandoff(handoffId, handoff);
    const reservation = await loadReservation(tx, handoffId, handoff);
    const secret = (await tx.get(secretRef)).data() as SecretDocument | undefined;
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
    }

    handoff[side] = true;
    if (handoff.confirmedByOwner && handoff.confirmedByFinder) {
      const completed = finishReservation(tx, handoffId, handoff, reservation, 'mark-completed', Timestamp.now());
      return serializeHandoff(handoffId, completed);
    }
    if (finder) tx.delete(secretRef);
    tx.update(ref, { [side]: true });
    const credentialForOwner = !finder && secret &&
      secret.expiresAt.toMillis() > Date.now() ? secret : undefined;
    return serializeHandoff(handoffId, handoff, credentialForOwner);
  });
  if (outcome instanceof ApiError) throw outcome;
  return { handoff: outcome };
}

export async function loadHandoffsForReview() {
  const reviews = await handoffs.where('publicationVersion', '==', PUBLICATION_VERSION)
    .where('status', '==', 'review').orderBy('createdAt').limit(50).get();
  return { handoffs: reviews.docs.map((doc) => serializeHandoff(doc.id, saved<HandoffDocument>(doc)!)) };
}

export async function resolveHandoff(uid: string, handoffId: string, disposition: Disposition) {
  return db.runTransaction(async (tx) => {
    const handoff = saved<HandoffDocument>(await tx.get(handoffs.doc(handoffId)));
    if (!handoff) throw new ApiError(404, 'Handoff not found.');
    const target = disposition === 'mark-completed' ? 'completed' : 'cancelled';
    if (handoff.status === target) return { handoff: serializeHandoff(handoffId, handoff) };
    if (handoff.status !== 'review') throw new ApiError(409, 'This handoff is unavailable for staff review.');
    const reservation = await loadReservation(tx, handoffId, handoff);
    const now = Timestamp.now();
    const resolved = finishReservation(tx, handoffId, handoff, reservation, disposition, now);
    tx.create(auditLogs.doc(), {
      actorUid: uid, eventType: 'HANDOFF_RECONCILED', severity: 'medium',
      detail: disposition === 'mark-completed' ? 'Staff recorded a completed handoff.' : 'Staff returned both reports to matching.',
      caseId: handoff.foundCaseId, createdAt: now,
    });
    return { handoff: serializeHandoff(handoffId, resolved) };
  });
}

export async function expireAbandonedHandoffs() {
  const cutoff = Timestamp.fromMillis(Date.now() - HANDOFF_RESERVATION_MS);
  const due = await handoffs.where('publicationVersion', '==', PUBLICATION_VERSION)
    .where('status', '==', 'active').where('createdAt', '<=', cutoff).orderBy('createdAt').limit(5).get();

  const results = await Promise.allSettled(due.docs.map(({ ref }) => db.runTransaction(async (tx) => {
    const handoff = saved<HandoffDocument>(await tx.get(ref));
    if (handoff?.status !== 'active' || !expired(handoff)) return;
    try {
      await cancelOrReview(tx, ref.id, handoff);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      // A stale record must never change newer reservations or block later expiry work.
      tx.update(ref, { status: 'review' });
      tx.delete(secrets.doc(ref.id));
      tx.create(auditLogs.doc(), {
        actorUid: 'system', eventType: 'HANDOFF_LINK_REVIEW', severity: 'high',
        detail: 'An expired handoff had inconsistent case or match links.', caseId: handoff.foundCaseId,
        createdAt: Timestamp.now(),
      });
    }
  })));
  for (const result of results) {
    if (result.status === 'rejected') {
      console.warn('Handoff expiry could not finish', (result.reason as { code?: number } | undefined)?.code ?? 'retry');
    }
  }
}

export function startWorkflowSweeper(intervalMs = MATCH_SWEEP_INTERVAL, hourly?: () => Promise<unknown>) {
  let sweeping = false;
  let nextMaintenanceAt = 0;
  function sweep() {
    if (sweeping) return;
    sweeping = true;
    if (hourly && Date.now() >= nextMaintenanceAt) {
      nextMaintenanceAt = Date.now() + 60 * 60_000;
      void Promise.resolve().then(hourly).catch((error: { code?: number }) => {
        console.warn('Hourly cleanup will retry', error?.code ?? 'retry');
      });
    }
    void Promise.allSettled([retryPendingMatches(), expireAbandonedHandoffs()]).then((results) => {
      for (const result of results) {
        if (result.status === 'rejected') {
          console.warn('Workflow sweep will retry', (result.reason as { code?: number } | undefined)?.code ?? 'retry');
        }
      }
      sweeping = false;
    });
  }
  sweep();
  const timer = setInterval(sweep, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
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
