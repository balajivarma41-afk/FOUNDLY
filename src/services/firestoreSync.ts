import {
  collection,
  doc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '../lib/firebase.ts';
import type {
  AgentLogStep,
  AppNotification,
  CaseFile,
  CaseMatch,
  CollectionPoint,
  HandoffRecord,
  LanguageCode,
  UserProfile,
} from '../types/foundly.ts';

const publishedVersion = () => where('publicationVersion', '==', 2);

function toIsoString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    return (value.toDate() as Date).toISOString();
  }
  return '';
}

function mapCase(id: string, data: DocumentData): CaseFile {
  return {
    id,
    publicationVersion: data.publicationVersion,
    caseNumber: data.caseNumber || id,
    type: data.type === 'found' ? 'found' : 'lost',
    ownerUid: data.ownerUid || '',
    visibility: data.visibility === 'public' ? 'public' : 'private',
    status: data.status || 'open',
    title: data.title || 'Untitled report',
    description: data.description || '',
    translatedDescriptionEN: data.translatedDescriptionEN,
    category: data.category || 'Other',
    colors: Array.isArray(data.colors) ? data.colors : [],
    brand: data.brand || '',
    material: data.material || '',
    imageUrls: Array.isArray(data.imageUrls) ? data.imageUrls : [],
    sensitiveFlag: Boolean(data.sensitiveFlag),
    publicAttributes: data.publicAttributes || {},
    location: data.location || { lat: 0, lng: 0, address: 'Location unavailable', radiusMeters: 1000 },
    holdingLocation: data.holdingLocation,
    language: data.language || 'en',
    timestamp: toIsoString(data.timestamp),
    createdAt: toIsoString(data.createdAt),
  };
}

function mapMatch(snapshot: QueryDocumentSnapshot): CaseMatch {
  const data = snapshot.data();
  return { ...data, id: snapshot.id, createdAt: toIsoString(data.createdAt) } as CaseMatch;
}

function mapHandoff(snapshot: QueryDocumentSnapshot): HandoffRecord {
  const data = snapshot.data();
  return {
    ...data,
    id: snapshot.id,
    createdAt: toIsoString(data.createdAt),
    completedAt: toIsoString(data.completedAt) || undefined,
    credentialExpiresAt: toIsoString(data.credentialExpiresAt) || undefined,
    pin: '',
    qrToken: '',
  } as HandoffRecord;
}

function workspaceQuery(collectionName: string, field: string, uid: string, size: number) {
  return query(
    collection(db, collectionName),
    publishedVersion(),
    where(field, '==', uid),
    orderBy('createdAt', 'desc'),
    limit(size)
  );
}

function listen<T>(
  source: Query,
  mapDocument: (snapshot: QueryDocumentSnapshot) => T,
  onData: (records: T[]) => void,
  onError: () => void
) {
  return onSnapshot(source, (snapshot) => onData(snapshot.docs.map(mapDocument)), onError);
}

function listenForParticipants<T extends { id: string; createdAt: string }>(
  collectionName: string,
  fields: [string, string],
  uid: string,
  mapDocument: (snapshot: QueryDocumentSnapshot) => T,
  onData: (records: T[]) => void,
  onError: () => void
) {
  const records: T[][] = [[], []];
  const unsubscribe = fields.map((field, index) => listen(
    workspaceQuery(collectionName, field, uid, 40),
    mapDocument,
    (items) => {
      records[index] = items;
      const distinct = new Map(records.flat().map((item) => [item.id, item]));
      onData([...distinct.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    },
    onError
  ));
  return () => unsubscribe.forEach((stop) => stop());
}

export function observePublicCases(onData: (records: CaseFile[]) => void, onError: () => void) {
  return listen(
    query(collection(db, 'cases'), publishedVersion(), where('visibility', '==', 'public'),
      orderBy('createdAt', 'desc'), limit(60)),
    (snapshot) => mapCase(snapshot.id, snapshot.data()),
    onData,
    onError
  );
}

export function observeWorkspace(uid: string, handlers: {
  cases: (records: CaseFile[]) => void;
  matches: (records: CaseMatch[]) => void;
  handoffs: (records: HandoffRecord[]) => void;
  notifications: (records: AppNotification[]) => void;
  onError: () => void;
}) {
  const stop = [
    listen(query(collection(db, 'cases'), where('ownerUid', '==', uid), orderBy('createdAt', 'desc'), limit(50)),
      (snapshot) => mapCase(snapshot.id, snapshot.data()), handlers.cases, handlers.onError),
    listenForParticipants('matches', ['lostOwnerUid', 'foundOwnerUid'], uid,
      mapMatch, handlers.matches, handlers.onError),
    listenForParticipants('handoffs', ['ownerUid', 'finderUid'], uid,
      mapHandoff, handlers.handoffs, handlers.onError),
    listen(workspaceQuery('notifications', 'uid', uid, 30), (snapshot) => {
      const data = snapshot.data();
      return { ...data, id: snapshot.id, createdAt: toIsoString(data.createdAt) } as AppNotification;
    }, handlers.notifications, handlers.onError),
  ];
  return () => stop.forEach((unsubscribe) => unsubscribe());
}

export async function loadCaseFromFirestore(id: string): Promise<CaseFile | undefined> {
  const snapshot = await getDocFromServer(doc(db, 'cases', id));
  return snapshot.exists() ? mapCase(snapshot.id, snapshot.data()) : undefined;
}

export async function loadAgentLogsForCaseFromFirestore(caseId: string): Promise<AgentLogStep[]> {
  const snap = await getDocs(query(
    collection(db, 'agentLogs', caseId, 'steps'), publishedVersion(), orderBy('createdAt', 'desc'), limit(50)
  ));
  return snap.docs.map((snapshot) => ({
    ...snapshot.data(),
    id: snapshot.id,
    caseId,
    createdAt: toIsoString(snapshot.data().createdAt),
  } as AgentLogStep)).reverse();
}

export async function syncUserProfileToFirestore(user: User, language: LanguageCode): Promise<void> {
  if (!user.emailVerified) return;
  const userRef = doc(db, 'users', user.uid);
  const profile = {
    displayName: (user.displayName || 'Foundly Member').slice(0, 80),
    photoURL: (user.photoURL || '').slice(0, 500),
    language,
  };
  await runTransaction(db, async (tx) => {
    const current = await tx.get(userRef);
    if (current.exists()) {
      if (current.get('displayName') !== profile.displayName ||
          current.get('photoURL') !== profile.photoURL || current.get('language') !== language) {
        tx.update(userRef, profile);
      }
      return;
    }
    tx.set(userRef, {
      ...profile, uid: user.uid, karma: 0, itemsReturned: 0, badges: [], createdAt: serverTimestamp(),
    });
  });
}

export async function markNotificationsReadInFirestore(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const batch = writeBatch(db);
  ids.forEach((id) => batch.update(doc(db, 'notifications', id), { read: true }));
  await batch.commit();
}

export async function loadCollectionPointsFromFirestore(): Promise<CollectionPoint[]> {
  const snap = await getDocs(query(collection(db, 'collectionPoints'), limit(30)));
  return snap.docs.map((snapshot) => ({ ...snapshot.data(), id: snapshot.id } as CollectionPoint));
}

export async function saveCollectionPointToFirestore(point: CollectionPoint): Promise<void> {
  const { id, ...data } = point;
  await setDoc(doc(db, 'collectionPoints', id), {
    ...data,
    name: data.name.slice(0, 120),
    address: data.address.slice(0, 240),
    hours: data.hours.slice(0, 120),
    contact: data.contact.slice(0, 120),
  });
}

export async function loadLeaderboardFromFirestore(): Promise<UserProfile[]> {
  const snap = await getDocs(query(
    collection(db, 'users'), where('karma', '>=', 0), orderBy('karma', 'desc'), limit(20)
  ));
  return snap.docs.map((snapshot) => {
    const data = snapshot.data();
    return {
      ...data, uid: snapshot.id, trustScore: 100, createdAt: toIsoString(data.createdAt),
    } as UserProfile;
  });
}
