import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';

const projectId = 'demo-foundly';
const ownerUid = 'rules-owner';
const finderUid = 'rules-finder';
const visitorUid = 'rules-visitor';
const owner = { email_verified: true };
const publicationVersion = 2;
const report = { ownerUid, visibility: 'public', publicationVersion };
const match = { lostOwnerUid: ownerUid, foundOwnerUid: finderUid, publicationVersion };
const handoff = { ownerUid, finderUid, publicationVersion };
const notification = { uid: ownerUid, read: false, publicationVersion };
const privateCollections = ['caseVault', 'verificationSessions', 'verificationAttempts', 'verificationRequests', 'handoffSecrets', 'quotaBuckets', 'matchQueue'];

let environment: RulesTestEnvironment;

before(async () => {
  const [firestore, storage] = await Promise.all([
    readFile(new URL('./firestore.rules', import.meta.url), 'utf8'),
    readFile(new URL('./storage.rules', import.meta.url), 'utf8'),
  ]);
  environment = await initializeTestEnvironment({
    projectId, firestore: { rules: firestore }, storage: { rules: storage },
  });

  await environment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore();
    const batch = database.batch();
    batch.set(database.doc('cases/rules-public'), report);
    batch.set(database.doc('cases/rules-private'), { ...report, visibility: 'private' });
    batch.set(database.doc('cases/rules-legacy'), { ownerUid, visibility: 'public' });
    batch.set(database.doc('users/' + ownerUid), { uid: ownerUid, displayName: 'Synthetic Profile' });
    batch.set(database.doc('matches/rules-match'), match);
    batch.set(database.doc('matches/rules-legacy'), { lostOwnerUid: ownerUid, foundOwnerUid: finderUid });
    batch.set(database.doc('handoffs/rules-handoff'), handoff);
    batch.set(database.doc('notifications/rules-notification'), notification);
    for (const name of privateCollections) {
      batch.set(database.doc(name + '/rules-private'), { uid: ownerUid, fixture: true });
    }
    await batch.commit();
    await context.storage().ref('case-originals/rules-public/1').put(new Uint8Array([1, 2, 3]), {
      contentType: 'image/png',
    });
  });
});

after(async () => {
  await environment?.cleanup();
});

test('only current public reports are readable by guests', async () => {
  const database = environment.unauthenticatedContext().firestore();
  await assertSucceeds(database.doc('cases/rules-public').get());
  await assertFails(database.doc('cases/rules-private').get());
  await assertFails(database.doc('cases/rules-legacy').get());
});

test('only current matches and handoffs are available to their participants', async () => {
  const ownerDatabase = environment.authenticatedContext(ownerUid, owner).firestore();
  const finderDatabase = environment.authenticatedContext(finderUid, owner).firestore();
  const visitorDatabase = environment.authenticatedContext(visitorUid, owner).firestore();
  for (const path of ['matches/rules-match', 'handoffs/rules-handoff']) {
    await assertSucceeds(ownerDatabase.doc(path).get());
    await assertSucceeds(finderDatabase.doc(path).get());
    await assertFails(visitorDatabase.doc(path).get());
  }
  await assertFails(ownerDatabase.doc('matches/rules-legacy').get());
});

test('notifications are readable only by their recipient', async () => {
  const ownerDatabase = environment.authenticatedContext(ownerUid, owner).firestore();
  const finderDatabase = environment.authenticatedContext(finderUid, owner).firestore();
  await assertSucceeds(ownerDatabase.doc('notifications/rules-notification').get());
  await assertFails(finderDatabase.doc('notifications/rules-notification').get());
});

test('clients use the server API for report, match, and handoff writes', async () => {
  const database = environment.authenticatedContext(ownerUid, owner).firestore();
  await assertFails(database.doc('cases/rules-new').set(report));
  await assertFails(database.doc('matches/rules-match').update({ status: 'verified' }));
  await assertFails(database.doc('handoffs/rules-handoff').update({ confirmedByOwner: true }));
});

test('private collections stay server-only even for the report owner', async () => {
  const database = environment.authenticatedContext(ownerUid, owner).firestore();
  for (const name of privateCollections) {
    const document = database.doc(name + '/rules-private');
    await assertFails(document.get());
    await assertFails(document.set({ uid: ownerUid, fixture: true }));
  }
});

test('private original uploads cannot be read directly from Cloud Storage', async () => {
  const bucket = environment.authenticatedContext(ownerUid, owner).storage();
  const original = bucket.ref('case-originals/rules-public/1');
  const failure = await assertFails(original.getMetadata());
  assert.equal((failure as { code?: string }).code, 'storage/unauthorized');
});

test('profiles are readable by their owner and staff only', async () => {
  const ownerDatabase = environment.authenticatedContext(ownerUid, owner).firestore();
  const visitorDatabase = environment.authenticatedContext(visitorUid, owner).firestore();
  const staffDatabase = environment.authenticatedContext('rules-staff', { ...owner, admin: true }).firestore();
  const guestDatabase = environment.unauthenticatedContext().firestore();
  const path = 'users/' + ownerUid;
  assert.equal((await assertSucceeds(ownerDatabase.doc(path).get())).data()?.displayName, 'Synthetic Profile');
  await assertSucceeds(staffDatabase.doc(path).get());
  await assertSucceeds(staffDatabase.collection('users').get());
  await assertFails(visitorDatabase.doc(path).get());
  await assertFails(guestDatabase.doc(path).get());
  await assertFails(ownerDatabase.collection('users').get());
});

test('public case lists enforce the maximum page size', async () => {
  const database = environment.unauthenticatedContext().firestore();
  const query = database.collection('cases').where('publicationVersion', '==', 2).where('visibility', '==', 'public');
  const page = await assertSucceeds(query.limit(60).get());
  assert.deepEqual(page.docs.map((record) => record.id), ['rules-public']);
  await assertFails(query.get());
  await assertFails(query.limit(61).get());
});
