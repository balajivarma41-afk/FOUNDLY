import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { deleteApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import type { CaseFile, CaseMatch, HandoffRecord, VerificationQuestion } from '../src/types/foundly.ts';

const projectId = 'demo-foundly';
const storageBucket = projectId + '.appspot.com';
const port = '39153';
const baseURL = 'http://127.0.0.1:' + port;
const privateClue = 'Teal comet stitched under the inner pocket';
const privateAddress = 'Suite 17, Stewart Study Hall';
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2S8AAAAASUVORK5CYII=';

let admin: App;
let server: ChildProcess | undefined;
let authHost: string;

function emulatorAddress(value: string | undefined) {
  const host = (value ?? '').replace(/^http:\/\//, '');
  assert.match(host, /^127\.0\.0\.1:\d+$/, 'Start local emulators with bun run test:integration');
  return host;
}

before(async () => {
  assert.equal(process.env.GCLOUD_PROJECT, projectId, 'Use the local demo project');
  authHost = emulatorAddress(process.env.FIREBASE_AUTH_EMULATOR_HOST);
  const databaseHost = emulatorAddress(process.env.FIRESTORE_EMULATOR_HOST);
  const storageHost = emulatorAddress(process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? process.env.STORAGE_EMULATOR_HOST);

  const emulatorEnvironment = {
    NODE_ENV: 'test',
    FIREBASE_PROJECT_ID: projectId,
    FIREBASE_DATABASE_ID: '(default)',
    FIREBASE_STORAGE_BUCKET: storageBucket,
    FIREBASE_AUTH_EMULATOR_HOST: authHost,
    FIRESTORE_EMULATOR_HOST: databaseHost,
    STORAGE_EMULATOR_HOST: 'http://' + storageHost,
  };
  Object.assign(process.env, emulatorEnvironment);
  admin = initializeApp({ projectId, storageBucket }, 'recovery-integration');
  await startServer();
});

after(async () => {
  await stopChild(server);
  await Promise.all(getApps().map((app) => deleteApp(app)));
});

function spawnLocal(args: string[]) {
  return spawn(process.execPath, ['--import', 'tsx', ...args], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: port, GEMINI_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
}

async function stopChild(child?: ChildProcess) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const stopped = once(child, 'exit');
  child.kill();
  await stopped;
}

async function startServer() {
  const child = spawnLocal(['server.ts']);
  server = child;
  let serverLog = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on('data', (chunk) => { serverLog = (serverLog + String(chunk)).slice(-3000); });
  }
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null || child.signalCode !== null) break;
    try {
      const response = await fetch(baseURL + '/api/health', { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch {
      // The test server can still be starting.
    }
    await delay(125);
  }
  assert.fail('Local API did not start. ' + serverLog);
}

async function signIn(uid: string, staff = false) {
  const email = uid + '@example.test';
  const password = 'Local emulator password 123';
  await getAuth(admin).createUser({ uid, email, password, emailVerified: true });
  if (staff) await getAuth(admin).setCustomUserClaims(uid, { admin: true });
  const response = await fetch('http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200, 'Sign in to the Auth emulator');
  return (await response.json() as { idToken: string }).idToken;
}

async function api<T>(path: string, body: object | null, token?: string, expectedStatus = 200): Promise<T> {
  const prefix = path.startsWith('admin/') ? '/api/' : '/api/agent/';
  const response = await fetch(baseURL + prefix + path, {
    method: body === null ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: body === null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json() as T & { error?: string };
  assert.equal(response.status, expectedStatus, path + (result.error ? ' returned: ' + result.error : ''));
  return result;
}

test('two signed-in people publish, verify, and complete a recovery', async () => {
  const [owner, finder] = await Promise.all([signIn('workflow-owner'), signIn('workflow-finder')]);
  const location = {
    lat: 37.8719, lng: -122.2585, address: privateAddress, radiusMeters: 200,
  };
  const shared = {
    title: 'Blue canvas book bag',
    description: 'Contact fixture@example.test about ' + privateClue,
    category: 'Bags',
    colors: ['Blue'],
    material: 'Canvas',
    location,
  };
  const lostCaseId = 'workflow-lost';
  const foundCaseId = 'workflow-found';
  const lost = {
    ...shared, type: 'lost', caseId: lostCaseId, timestamp: new Date(Date.now() - 60 * 60_000).toISOString(),
  };
  const found = {
    ...shared, type: 'found', caseId: foundCaseId, timestamp: new Date(Date.now() - 30 * 60_000).toISOString(),
    privateClues: [privateClue], images: [photo],
  };

  await api('intake', lost, undefined, 401);
  const lostResult = await api<{ case: CaseFile }>('intake', lost, owner);
  assert.equal(lostResult.case.id, lostCaseId);
  const duplicate = await api<{ case: CaseFile }>('intake', lost, owner);
  assert.equal(duplicate.case.id, lostResult.case.id);
  assert.equal(duplicate.case.createdAt, lostResult.case.createdAt);
  await api('preview', { title: 'Private draft marker' }, owner, 404);
  const foundResult = await api<{ case: CaseFile; matches: CaseMatch[] }>('intake', found, finder);
  assert.equal(foundResult.case.id, foundCaseId);
  assert.deepEqual(foundResult.case.imageUrls, []);
  assert.equal(foundResult.case.sensitiveFlag, true);
  for (const marker of [privateClue, privateAddress, 'fixture@example.test']) {
    assert.equal(JSON.stringify(foundResult).includes(marker), false);
  }
  const ownerDetails = await api<{ details: { description: string; location: { address: string }; photoCount: number } }>(
    'case/private', { caseId: foundCaseId }, finder,
  );
  assert.equal(ownerDetails.details.description, found.description);
  assert.equal(ownerDetails.details.location.address, privateAddress);
  assert.equal(ownerDetails.details.photoCount, 1);
  await api('case/private', { caseId: foundCaseId }, owner, 404);

  const ownerPhoto = await api<{ imageDataUrl: string }>(
    'case/photo', { caseId: foundCaseId, index: 0 }, finder,
  );
  assert.equal(ownerPhoto.imageDataUrl, photo);
  await api('case/photo', { caseId: foundCaseId, index: 0 }, owner, 404);
  await api('case/photo', { caseId: foundCaseId, index: 1 }, finder, 404);

  const suggested = foundResult.matches.find((match) => match.lostCaseId === lostCaseId);
  assert.ok(suggested);

  const matched = await api<{ matches: CaseMatch[] }>('match', { caseId: lostCaseId }, owner);
  assert.deepEqual(matched.matches.map(({ id }) => id), [suggested.id]);

  const started = await api<{ verificationId: string; questions: VerificationQuestion[] }>(
    'verify/start', { matchId: suggested.id }, owner,
  );
  assert.equal(started.questions.length, 1);
  assert.equal(JSON.stringify(started).includes(privateClue), false);
  const { verificationId } = started;
  const incorrect = await api<{ result: string; handoff?: HandoffRecord }>(
    'verify/submit', { verificationId, requestId: 'first-answer', answers: ['A gray ribbon'] }, owner,
  );
  assert.equal(incorrect.result, 'failed');
  assert.equal(incorrect.handoff, undefined);
  const previousProcessId = server?.pid;
  await stopChild(server);
  await startServer();
  assert.notEqual(server?.pid, previousProcessId);
  const sameAnswer = await api<{ result: string; attempts: number }>(
    'verify/submit', { verificationId, requestId: 'first-answer', answers: ['A gray ribbon'] }, owner,
  );
  assert.equal(sameAnswer.result, 'failed');
  assert.equal(sameAnswer.attempts, 1);

  const verified = await api<{ result: string; handoff: HandoffRecord }>(
    'verify/submit', { verificationId, answers: [privateClue.toLowerCase()] }, owner,
  );
  assert.equal(verified.result, 'passed');
  const handoffId = verified.handoff.id;

  const ownerView = await api<{ handoff: HandoffRecord }>('handoff/read', { handoffId }, owner);
  const finderView = await api<{ handoff: HandoffRecord }>('handoff/read', { handoffId }, finder);
  const pin = ownerView.handoff.pin;
  assert.match(pin, /^\d{6}$/);
  assert.equal(finderView.handoff.pin, '');
  assert.equal(finderView.handoff.qrToken, '');

  const [receipt, delivery] = await Promise.all([
    api<{ handoff: HandoffRecord }>('handoff/confirm', { handoffId }, owner),
    api<{ handoff: HandoffRecord }>('handoff/confirm', { handoffId, credential: pin }, finder),
  ]);
  assert.equal(receipt.handoff.confirmedByOwner, true);
  assert.equal(delivery.handoff.confirmedByFinder, true);
  assert.equal(delivery.handoff.pin, '');
  assert.ok([receipt, delivery].some(({ handoff }) => handoff.status === 'completed'));

  const database = getFirestore(admin);
  const [lostDoc, foundDoc, matchDoc, handoffDoc, credentialDoc] = await database.getAll(
    database.doc('cases/' + lostCaseId), database.doc('cases/' + foundCaseId),
    database.doc('matches/' + suggested.id), database.doc('handoffs/' + handoffId),
    database.doc('handoffSecrets/' + handoffId),
  );
  assert.equal(lostDoc.get('status'), 'closed');
  assert.equal(foundDoc.get('status'), 'closed');
  assert.equal(matchDoc.get('status'), 'completed');
  assert.equal(handoffDoc.get('pin'), undefined);
  assert.equal(credentialDoc.exists, false);

  const replay = await api<{ handoff: HandoffRecord }>('handoff/confirm', { handoffId, credential: pin }, finder);
  assert.equal(replay.handoff.status, 'completed');
  const notices = await database.collection('notifications').where('handoffId', '==', handoffId).get();
  assert.deepEqual(notices.docs.filter((entry) => entry.get('title') === 'Handoff completed')
    .map((entry) => entry.get('uid')).sort(), ['workflow-finder', 'workflow-owner']);
});

async function openHandoff(prefix: string, category: CaseFile['category']) {
  const [owner, finder] = await Promise.all([signIn(prefix + '-owner'), signIn(prefix + '-finder')]);
  const lostCaseId = prefix + '-lost';
  const foundCaseId = prefix + '-found';
  const shared = {
    title: 'Synthetic ' + category + ' item', description: 'Fixture for a handoff lifecycle check.',
    category, colors: ['Blue'], material: 'Metal',
    location: { lat: 37.85, lng: -122.25, address: privateAddress, radiusMeters: 200 },
  };
  await api('intake', {
    ...shared, caseId: lostCaseId, type: 'lost', timestamp: new Date(Date.now() - 60 * 60_000).toISOString(),
  }, owner);
  const found = await api<{ matches: CaseMatch[] }>('intake', {
    ...shared, caseId: foundCaseId, type: 'found', timestamp: new Date(Date.now() - 30 * 60_000).toISOString(),
    privateClues: [privateClue],
  }, finder);
  const match = found.matches.find((candidate) => candidate.lostCaseId === lostCaseId);
  assert.ok(match);
  const started = await api<{ verificationId: string }>('verify/start', { matchId: match.id }, owner);
  const result = await api<{ result: string; handoff: HandoffRecord }>('verify/submit', {
    verificationId: started.verificationId, answers: [privateClue], requestId: prefix + '-answer',
  }, owner);
  assert.equal(result.result, 'passed');
  const { handoff } = await api<{ handoff: HandoffRecord }>('handoff/read', { handoffId: result.handoff.id }, owner);
  assert.equal(handoff.status, 'active');
  assert.match(handoff.pin, /^\d{6}$/);
  assert.equal(Date.parse(handoff.reservationExpiresAt!) - Date.parse(handoff.createdAt), 72 * 60 * 60_000);
  return { owner, finder, handoff, match, lostCaseId, foundCaseId };
}

async function assertReleased({ handoff, match, lostCaseId, foundCaseId }: Awaited<ReturnType<typeof openHandoff>>) {
  const database = getFirestore(admin);
  const [lost, found, linkedMatch, savedHandoff, credential, lostVault, foundVault] = await database.getAll(
    database.doc('cases/' + lostCaseId), database.doc('cases/' + foundCaseId), database.doc('matches/' + match.id),
    database.doc('handoffs/' + handoff.id), database.doc('handoffSecrets/' + handoff.id),
    database.doc('caseVault/' + lostCaseId), database.doc('caseVault/' + foundCaseId),
  );
  assert.deepEqual([lost.get('status'), found.get('status'), linkedMatch.get('status'), savedHandoff.get('status')],
    ['open', 'open', 'rejected', 'cancelled']);
  assert.equal(credential.exists, false);
  assert.equal(lostVault.get('activeHandoffId'), undefined);
  assert.equal(foundVault.get('activeHandoffId'), undefined);
}

test('an unconfirmed cancellation releases both reservations and invalidates the old credential', async () => {
  const fixture = await openHandoff('cancel', 'Umbrellas');
  const { handoff, owner, finder } = fixture;
  for (const participant of [owner, finder]) {
    const reply = await api<{ handoff: HandoffRecord }>('handoff/cancel', { handoffId: handoff.id }, participant);
    assert.equal(reply.handoff.status, 'cancelled');
  }
  await api('handoff/confirm', { handoffId: handoff.id, credential: handoff.pin }, finder, 409);
  await assertReleased(fixture);
});

test('partial confirmation keeps both reservations in staff review until staff resolves it', async () => {
  const fixture = await openHandoff('review', 'Wallets');
  const { handoff, owner, finder, lostCaseId, foundCaseId } = fixture;
  const staff = await signIn('review-staff', true);
  const body = { handoffId: handoff.id };
  const resolution = { ...body, disposition: 'return-to-matching' };
  await api('handoff/confirm', body, owner);
  const reply = await api<{ handoff: HandoffRecord }>('handoff/cancel', body, finder);
  assert.equal(reply.handoff.status, 'active');
  assert.equal(reply.handoff.reviewRequested, true);
  await api('admin/handoffs/review', null, finder, 403);
  await api('admin/handoffs/resolve', resolution, finder, 403);
  await api('handoff/confirm', { ...body, credential: handoff.pin }, finder, 409);

  const database = getFirestore(admin);
  const [lost, found, review, credential] = await database.getAll(
    database.doc('caseVault/' + lostCaseId), database.doc('caseVault/' + foundCaseId),
    database.doc('handoffs/' + handoff.id), database.doc('handoffSecrets/' + handoff.id),
  );
  assert.equal(review.get('status'), 'review');
  assert.deepEqual([lost.get('activeHandoffId'), found.get('activeHandoffId')], [handoff.id, handoff.id]);
  assert.equal(credential.exists, false);

  const reviews = await api<{ handoffs: HandoffRecord[] }>('admin/handoffs/review', null, staff);
  assert.deepEqual(reviews.handoffs.map((listed) => listed.id), [handoff.id]);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const resolved = await api<{ handoff: HandoffRecord }>('admin/handoffs/resolve', resolution, staff);
    assert.equal(resolved.handoff.status, 'cancelled');
  }
  await assertReleased(fixture);
});

test('a new scheduler process recovers a queued match and releases an expired unconfirmed handoff', async () => {
  const expired = await openHandoff('expired', 'Drinkware');
  const database = getFirestore(admin);
  const now = Timestamp.now();
  const dayMs = 24 * 60 * 60_000;
  const lostCaseId = 'queue-lost';
  const foundCaseId = 'queue-found';
  const ownerUid = 'queue-owner';
  const finderUid = 'queue-finder';
  const published = {
    publicationVersion: 2, visibility: 'public', status: 'open', category: 'Keys',
    colors: ['blue'], material: 'metal', location: { lat: 37.85, lng: -122.25, radiusMeters: 5_000 },
    timestamp: new Date(now.toMillis()).toISOString().slice(0, 10) + 'T00:00:00.000Z',
    createdAt: Timestamp.fromMillis(now.toMillis() - dayMs),
  };
  const queued = database.doc('matchQueue/' + foundCaseId);
  const batch = database.batch();
  batch.set(database.doc('cases/' + lostCaseId), { ...published, type: 'lost', ownerUid });
  batch.set(database.doc('cases/' + foundCaseId), { ...published, type: 'found', ownerUid: finderUid });
  for (let index = 0; index < 125; index += 1) {
    const irrelevant = { ...published, type: 'lost', ownerUid: 'decoy-owner', createdAt: now };
    batch.set(database.doc('cases/queue-distant-' + index), {
      ...irrelevant, location: { ...published.location, lat: 32.85, lng: -117.25 },
    });
    batch.set(database.doc('cases/queue-late-' + index), {
      ...irrelevant, timestamp: new Date(now.toMillis() + dayMs).toISOString(),
    });
  }
  batch.set(queued, { uid: finderUid, attempts: 0, nextAttemptAt: now });
  batch.update(database.doc('handoffs/' + expired.handoff.id), {
    createdAt: Timestamp.fromMillis(now.toMillis() - 4 * dayMs),
    reservationExpiresAt: Timestamp.fromMillis(now.toMillis() - dayMs),
  });
  await batch.commit();

  // The real scheduler is also installed by the production Express process.
  const worker = spawnLocal([
    '--input-type=module', '--eval',
    "const { startWorkflowSweeper } = await import('./server/workflow.ts'); " +
    "const stop = startWorkflowSweeper(100); await new Promise((resolve) => setTimeout(resolve, 20_000)); stop();",
  ]);
  let workerLog = '';
  for (const stream of [worker.stdout, worker.stderr]) {
    stream?.on('data', (chunk) => { workerLog = (workerLog + String(chunk)).slice(-3000); });
  }
  try {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline && worker.exitCode === null) {
      const [marker, handoff] = await database.getAll(queued, database.doc('handoffs/' + expired.handoff.id));
      if (!marker.exists && handoff.get('status') === 'cancelled') break;
      await delay(150);
    }
    assert.equal((await queued.get()).exists, false, workerLog);
    const matches = await database.collection('matches').where('lostCaseId', '==', lostCaseId).get();
    assert.deepEqual(matches.docs.map((document) => document.get('foundCaseId')), [foundCaseId]);
    await assertReleased(expired);
    await api('handoff/confirm', { handoffId: expired.handoff.id, credential: expired.handoff.pin }, expired.finder, 409);
  } finally {
    await stopChild(worker);
  }
});

test('abandoned upload cleanup removes stale drafts but preserves renewed and published originals', async () => {
  const database = getFirestore(admin);
  const bucket = getStorage(admin).bucket();
  const now = Date.now();
  const earlier = Timestamp.fromMillis(now - 60 * 60_000);
  const abandoned = 'cleanup-abandoned';
  const renewed = 'cleanup-renewed';
  const committed = 'cleanup-committed';
  const batch = database.batch();
  batch.set(database.doc('caseVault/' + abandoned), { ready: false, createdAt: earlier });
  batch.set(database.doc('caseVault/' + renewed), {
    ready: false, createdAt: earlier, pendingUntil: Timestamp.fromMillis(now + 10 * 60_000),
  });
  batch.set(database.doc('caseVault/' + committed), { ready: true, createdAt: earlier });
  batch.set(database.doc('cases/' + committed), { publicationVersion: 2, status: 'open' });
  await batch.commit();

  const paths = [abandoned, renewed, committed].map((id) => bucket.file('case-originals/' + id + '/1'));
  const bytes = Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64');
  await Promise.all(paths.map((file) => file.save(bytes, { resumable: false, contentType: 'image/png' })));

  const { purgeAbandonedUploads } = await import('../server/reportCleanup.ts');
  assert.equal(await purgeAbandonedUploads(), 1);
  const vaults = await database.getAll(...[abandoned, renewed, committed].map((id) => database.doc('caseVault/' + id)));
  assert.deepEqual(vaults.map((vault) => vault.exists), [false, true, true]);
  const objects = await Promise.all(paths.map(async (file) => (await file.exists())[0]));
  assert.deepEqual(objects, [false, true, true]);
});
