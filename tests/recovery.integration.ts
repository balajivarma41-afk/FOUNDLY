import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { deleteApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { CaseFile, CaseMatch, HandoffRecord, VerificationQuestion } from '../src/types/foundly.ts';

const projectId = 'demo-foundly';
const storageBucket = projectId + '.appspot.com';
const port = '39153';
const baseURL = 'http://127.0.0.1:' + port;
const privateClue = 'Teal comet stitched under the inner pocket';
const privateAddress = 'Suite 17, Stewart Study Hall';
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2S8AAAAASUVORK5CYII=';

let admin: App;
let server: ChildProcess;
let authHost: string;
let serverLog = '';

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
  server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: port, GEMINI_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  for (const stream of [server.stdout, server.stderr]) {
    stream?.on('data', (chunk) => { serverLog = (serverLog + String(chunk)).slice(-3000); });
  }

  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null) break;
    try {
      const response = await fetch(baseURL + '/api/health', { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch {
      // The test server can still be starting.
    }
    await delay(125);
  }
  assert.fail('Local API did not start. ' + serverLog);
});

after(async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
  await Promise.all(getApps().map((app) => deleteApp(app)));
});

async function signIn(uid: string) {
  const email = uid + '@example.test';
  const password = 'Local emulator password 123';
  await getAuth(admin).createUser({ uid, email, password, emailVerified: true });
  const response = await fetch('http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200, 'Sign in to the Auth emulator');
  return (await response.json() as { idToken: string }).idToken;
}

async function post<T>(path: string, body: object, token?: string, expectedStatus = 200): Promise<T> {
  const response = await fetch(baseURL + '/api/agent/' + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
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

  await post('intake', lost, undefined, 401);
  const lostResult = await post<{ case: CaseFile }>('intake', lost, owner);
  assert.equal(lostResult.case.id, lostCaseId);
  const foundResult = await post<{ case: CaseFile; matches: CaseMatch[] }>('intake', found, finder);
  assert.equal(foundResult.case.id, foundCaseId);
  assert.deepEqual(foundResult.case.imageUrls, []);
  assert.equal(foundResult.case.sensitiveFlag, true);
  for (const marker of [privateClue, privateAddress, 'fixture@example.test']) {
    assert.equal(JSON.stringify(foundResult).includes(marker), false);
  }
  const ownerDetails = await post<{ details: { description: string; location: { address: string }; photoCount: number } }>(
    'case/private', { caseId: foundCaseId }, finder,
  );
  assert.equal(ownerDetails.details.description, found.description);
  assert.equal(ownerDetails.details.location.address, privateAddress);
  assert.equal(ownerDetails.details.photoCount, 1);
  await post('case/private', { caseId: foundCaseId }, owner, 404);

  const ownerPhoto = await post<{ imageDataUrl: string }>(
    'case/photo', { caseId: foundCaseId, index: 0 }, finder,
  );
  assert.equal(ownerPhoto.imageDataUrl, photo);
  await post('case/photo', { caseId: foundCaseId, index: 0 }, owner, 404);
  await post('case/photo', { caseId: foundCaseId, index: 1 }, finder, 404);

  const suggested = foundResult.matches.find((match) => match.lostCaseId === lostCaseId);
  assert.ok(suggested);

  const matched = await post<{ matches: CaseMatch[] }>('match', { caseId: lostCaseId }, owner);
  assert.deepEqual(matched.matches.map(({ id }) => id), [suggested.id]);

  const started = await post<{ verificationId: string; questions: VerificationQuestion[] }>(
    'verify/start', { matchId: suggested.id }, owner,
  );
  assert.equal(started.questions.length, 1);
  assert.equal(JSON.stringify(started).includes(privateClue), false);
  const { verificationId } = started;
  const incorrect = await post<{ result: string; handoff?: HandoffRecord }>(
    'verify/submit', { verificationId, answers: ['A gray ribbon'] }, owner,
  );
  assert.equal(incorrect.result, 'failed');
  assert.equal(incorrect.handoff, undefined);

  const verified = await post<{ result: string; handoff: HandoffRecord }>(
    'verify/submit', { verificationId, answers: [privateClue.toLowerCase()] }, owner,
  );
  assert.equal(verified.result, 'passed');
  const handoffId = verified.handoff.id;

  const ownerView = await post<{ handoff: HandoffRecord }>('handoff/read', { handoffId }, owner);
  const finderView = await post<{ handoff: HandoffRecord }>('handoff/read', { handoffId }, finder);
  const pin = ownerView.handoff.pin;
  assert.match(pin, /^\d{6}$/);
  assert.equal(finderView.handoff.pin, '');
  assert.equal(finderView.handoff.qrToken, '');

  const pending = await post<{ handoff: HandoffRecord }>('handoff/confirm', { handoffId }, owner);
  assert.equal(pending.handoff.status, 'active');
  assert.equal(pending.handoff.confirmedByOwner, true);
  assert.equal(pending.handoff.confirmedByFinder, false);
  const completed = await post<{ handoff: HandoffRecord }>('handoff/confirm', { handoffId, credential: pin }, finder);
  assert.equal(completed.handoff.status, 'completed');
  assert.equal(completed.handoff.pin, '');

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

  const replay = await post<{ handoff: HandoffRecord }>('handoff/confirm', { handoffId, credential: pin }, finder);
  assert.equal(replay.handoff.status, 'completed');
});

test('a pending match from a previous process is resumed', async () => {
  const database = getFirestore(admin);
  const now = Timestamp.now();
  const lostCaseId = 'queue-lost';
  const foundCaseId = 'queue-found';
  const ownerUid = 'queue-owner';
  const finderUid = 'queue-finder';
  const published = {
    publicationVersion: 2,
    visibility: 'public',
    status: 'open',
    category: 'Keys',
    colors: ['blue'],
    material: 'metal',
    location: { lat: 37.85, lng: -122.25, radiusMeters: 5_000 },
    timestamp: new Date(now.toMillis()).toISOString().slice(0, 10) + 'T00:00:00.000Z',
    createdAt: now,
  };
  const queued = database.doc('matchQueue/' + foundCaseId);
  const batch = database.batch();
  batch.set(database.doc('cases/' + lostCaseId), { ...published, type: 'lost', ownerUid });
  batch.set(database.doc('cases/' + foundCaseId), { ...published, type: 'found', ownerUid: finderUid });
  batch.set(queued, { uid: finderUid, attempts: 0, nextAttemptAt: now });
  await batch.commit();

  const { retryPendingMatches } = await import('../server/workflow.ts');
  await retryPendingMatches();

  const matches = await database.collection('matches').where('lostCaseId', '==', lostCaseId).get();
  assert.deepEqual(matches.docs.map((document) => document.get('foundCaseId')), [foundCaseId]);
  assert.equal((await queued.get()).exists, false);
});
