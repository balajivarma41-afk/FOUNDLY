import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
} from 'firebase/firestore';
import { ref, uploadString, getDownloadURL } from 'firebase/storage';
import type { User } from 'firebase/auth';
import { db, storage, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { planHandoffConfirmation } from './handoffConfirmation.ts';
import type {
  AgentLogStep,
  AppNotification,
  AuditLogEntry,
  CaseFile,
  CaseMatch,
  CaseStatus,
  CollectionPoint,
  HandoffRecord,
  LanguageCode,
  MatchStatus,
  UserProfile,
} from '../types/foundly.ts';

function toIsoString(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val.length >= 8) return val;
  return new Date().toISOString();
}

function mapDocToCase(id: string, data: DocumentData): CaseFile {
  const createdIso = toIsoString(data.createdAt);
  return {
    id,
    caseNumber: data.caseNumber || id,
    type: data.type === 'found' ? 'found' : 'lost',
    ownerUid: data.ownerUid || '',
    visibility: data.visibility === 'private' ? 'private' : 'public',
    status: data.status || 'open',
    title: data.title || 'Untitled Case',
    description: data.description || '',
    translatedDescriptionEN: data.translatedDescriptionEN || data.description || '',
    category: data.category || 'Accessories',
    subcategory: data.subcategory || '',
    colors: Array.isArray(data.colors) ? data.colors : [],
    brand: data.brand || '',
    material: data.material || '',
    imageUrls: Array.isArray(data.imageUrls) ? data.imageUrls : [],
    sensitiveFlag: Boolean(data.sensitiveFlag),
    publicAttributes: data.publicAttributes || {},
    location: data.location || { lat: 37.8719, lng: -122.2585, address: 'Location', radiusMeters: 300 },
    holdingLocation: data.holdingLocation,
    language: data.language || 'en',
    timestamp: toIsoString(data.timestamp || createdIso),
    createdAt: createdIso,
  };
}

export async function uploadCaseImageToStorage(
  uid: string,
  caseId: string,
  dataUrl: string,
  index: number
): Promise<string | null> {
  if (!dataUrl.startsWith('data:image/')) return dataUrl;
  try {
    const storageRef = ref(storage, `cases/${uid}/${caseId}/photo_${index}.jpg`);
    await uploadString(storageRef, dataUrl, 'data_url');
    return await getDownloadURL(storageRef);
  } catch (err) {
    console.warn('Storage upload unavailable (falling back without cloud photo URL):', err);
    return null;
  }
}

export async function syncUserProfileToFirestore(user: User, language: LanguageCode): Promise<void> {
  const publicPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/profile`;
  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        displayName: (user.displayName || 'Foundly Member').slice(0, 80),
        photoURL: (user.photoURL || '').slice(0, 500),
        language,
        karma: 0,
        badges: [],
        itemsReturned: 0,
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: (user.displayName || 'Foundly Member').slice(0, 80),
        photoURL: (user.photoURL || '').slice(0, 500),
        language,
      });
    } catch {
      handleFirestoreError(err, OperationType.WRITE, publicPath);
    }
  }

  try {
    await setDoc(
      doc(db, 'users', user.uid, 'private', 'profile'),
      {
        uid: user.uid,
        email: (user.email || 'unknown@foundly.local').slice(0, 160),
        fcmTokens: [],
        trustScore: 100,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Private profile sync notice:', privatePath, err);
  }
}

export async function saveCaseToFirestore(caseItem: CaseFile): Promise<void> {
  const path = `cases/${caseItem.id}`;
  try {
    await setDoc(doc(db, 'cases', caseItem.id), {
      caseNumber: caseItem.caseNumber.slice(0, 32),
      type: caseItem.type,
      ownerUid: caseItem.ownerUid,
      visibility: caseItem.visibility,
      status: caseItem.status,
      title: caseItem.title.slice(0, 140),
      description: caseItem.description.slice(0, 2000),
      translatedDescriptionEN: (caseItem.translatedDescriptionEN || caseItem.description).slice(0, 2000),
      category: caseItem.category.slice(0, 60),
      subcategory: (caseItem.subcategory || '').slice(0, 60),
      colors: (caseItem.colors || []).slice(0, 6),
      brand: (caseItem.brand || '').slice(0, 80),
      material: (caseItem.material || '').slice(0, 80),
      imageUrls: caseItem.sensitiveFlag
        ? []
        : (caseItem.imageUrls || []).filter((u) => !u.startsWith('data:')).slice(0, 4),
      sensitiveFlag: Boolean(caseItem.sensitiveFlag),
      publicAttributes: caseItem.publicAttributes || {},
      location: {
        lat: Number(caseItem.location.lat),
        lng: Number(caseItem.location.lng),
        address: caseItem.location.address.slice(0, 240),
        radiusMeters: Math.max(50, Math.min(50000, Number(caseItem.location.radiusMeters || 300))),
      },
      holdingLocation: (caseItem.holdingLocation || 'with finder').slice(0, 120),
      language: caseItem.language,
      timestamp: caseItem.timestamp.slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCaseStatusInFirestore(caseId: string, status: CaseStatus): Promise<void> {
  const path = `cases/${caseId}`;
  try {
    await updateDoc(doc(db, 'cases', caseId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateCaseModerationInFirestore(
  caseId: string,
  updates: { sensitiveFlag?: boolean; status?: CaseStatus }
): Promise<void> {
  const path = `cases/${caseId}`;
  try {
    await updateDoc(doc(db, 'cases', caseId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveAgentStepToFirestore(step: AgentLogStep): Promise<void> {
  const path = `agentLogs/${step.caseId}/steps/${step.id}`;
  try {
    await setDoc(doc(db, 'agentLogs', step.caseId, 'steps', step.id), {
      caseOwnerUid: step.caseOwnerUid,
      stepType: step.stepType,
      title: step.title.slice(0, 160),
      detail: step.detail.slice(0, 2000),
      confidence: Math.max(0, Math.min(100, Number(step.confidence))),
      evidence: (step.evidence || []).slice(0, 8),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadAgentLogsForCaseFromFirestore(caseId: string): Promise<AgentLogStep[]> {
  try {
    const q = query(
      collection(db, 'agentLogs', caseId, 'steps'),
      orderBy('createdAt', 'asc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        caseId,
        caseOwnerUid: data.caseOwnerUid || '',
        stepType: data.stepType || 'intake',
        title: data.title || '',
        detail: data.detail || '',
        confidence: Number(data.confidence ?? 0),
        evidence: Array.isArray(data.evidence) ? data.evidence : [],
        createdAt: toIsoString(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

export async function saveMatchToFirestore(matchItem: CaseMatch): Promise<void> {
  const path = `matches/${matchItem.id}`;
  try {
    await setDoc(doc(db, 'matches', matchItem.id), {
      lostCaseId: matchItem.lostCaseId,
      foundCaseId: matchItem.foundCaseId,
      lostOwnerUid: matchItem.lostOwnerUid,
      foundOwnerUid: matchItem.foundOwnerUid,
      scores: matchItem.scores,
      explanation: matchItem.explanation.slice(0, 2000),
      plausibilityNote: (matchItem.plausibilityNote || '').slice(0, 600),
      status: 'suggested',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateMatchStatusInFirestore(
  matchId: string,
  status: MatchStatus
): Promise<void> {
  const path = `matches/${matchId}`;
  try {
    await updateDoc(doc(db, 'matches', matchId), { status });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveHandoffToFirestore(handoff: HandoffRecord): Promise<void> {
  const path = `handoffs/${handoff.id}`;
  try {
    await setDoc(doc(db, 'handoffs', handoff.id), {
      matchId: handoff.matchId,
      ownerUid: handoff.ownerUid,
      finderUid: handoff.finderUid,
      meetupSuggestion: handoff.meetupSuggestion.slice(0, 500),
      collectionPointId: (handoff.collectionPointId || '').slice(0, 128),
      qrToken: handoff.qrToken.slice(0, 128),
      pin: handoff.pin.slice(0, 12),
      confirmedByOwner: false,
      confirmedByFinder: false,
      status: 'active',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateHandoffConfirmationInFirestore(
  handoff: HandoffRecord,
  side: 'owner' | 'finder'
): Promise<HandoffRecord> {
  const path = `handoffs/${handoff.id}`;
  const handoffRef = doc(db, 'handoffs', handoff.id);
  try {
    return await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(handoffRef);
      if (!snapshot.exists()) throw new Error('Handoff record is not available.');

      const saved = snapshot.data();
      const current: HandoffRecord = {
        ...handoff,
        status: saved.status || 'active',
        confirmedByOwner: saved.confirmedByOwner === true,
        confirmedByFinder: saved.confirmedByFinder === true,
        completedAt: saved.completedAt ? toIsoString(saved.completedAt) : undefined,
      };
      const confirmation = planHandoffConfirmation(current, side);
      if (!confirmation) return current;

      const { flag, status } = confirmation;
      const completed = status === 'completed';
      tx.update(handoffRef, {
        [flag]: true,
        status,
        ...(completed ? { completedAt: serverTimestamp() } : {}),
      });
      return {
        ...current,
        [flag]: true,
        status,
        completedAt: completed ? new Date().toISOString() : undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveCollectionPointToFirestore(point: CollectionPoint): Promise<void> {
  const path = `collectionPoints/${point.id}`;
  try {
    await setDoc(doc(db, 'collectionPoints', point.id), {
      name: point.name.slice(0, 120),
      type: point.type,
      lat: Number(point.lat),
      lng: Number(point.lng),
      address: point.address.slice(0, 240),
      hours: point.hours.slice(0, 120),
      contact: point.contact.slice(0, 120),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveNotificationToFirestore(notif: AppNotification): Promise<void> {
  const path = `notifications/${notif.id}`;
  try {
    await setDoc(doc(db, 'notifications', notif.id), {
      uid: notif.uid,
      title: notif.title.slice(0, 140),
      body: notif.body.slice(0, 500),
      caseId: (notif.caseId || '').slice(0, 128),
      matchId: (notif.matchId || '').slice(0, 128),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markNotificationReadInFirestore(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch {
    // Non-critical UI read marker
  }
}

export async function loadPublicCasesFromFirestore(): Promise<CaseFile[]> {
  try {
    const q = query(
      collection(db, 'cases'),
      where('visibility', '==', 'public'),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDocToCase(d.id, d.data()));
  } catch (err) {
    console.warn('Public cases Firestore query notice:', err);
    return [];
  }
}

export async function loadUserCasesFromFirestore(uid: string): Promise<CaseFile[]> {
  try {
    const q = query(
      collection(db, 'cases'),
      where('ownerUid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDocToCase(d.id, d.data()));
  } catch (err) {
    console.warn('User cases Firestore query notice:', err);
    return [];
  }
}

export async function loadUserMatchesFromFirestore(uid: string): Promise<CaseMatch[]> {
  try {
    const [lostSnap, foundSnap] = await Promise.all([
      getDocs(query(collection(db, 'matches'), where('lostOwnerUid', '==', uid), orderBy('createdAt', 'desc'), limit(40))),
      getDocs(query(collection(db, 'matches'), where('foundOwnerUid', '==', uid), orderBy('createdAt', 'desc'), limit(40))),
    ]);
    const map = new Map<string, CaseMatch>();
    for (const d of [...lostSnap.docs, ...foundSnap.docs]) {
      const data = d.data();
      const overall = Number(data.scores?.overall ?? 0);
      map.set(d.id, {
        id: d.id,
        lostCaseId: data.lostCaseId,
        foundCaseId: data.foundCaseId,
        lostOwnerUid: data.lostOwnerUid,
        foundOwnerUid: data.foundOwnerUid,
        scores: data.scores,
        explanation: data.explanation || '',
        plausibilityNote: data.plausibilityNote || '',
        tier: overall >= 70 ? 'match' : 'possible',
        status: data.status || 'suggested',
        createdAt: toIsoString(data.createdAt),
      });
    }
    return Array.from(map.values());
  } catch (err) {
    console.warn('User matches Firestore query notice:', err);
    return [];
  }
}

export async function loadUserHandoffsFromFirestore(uid: string): Promise<HandoffRecord[]> {
  try {
    const [ownerSnap, finderSnap] = await Promise.all([
      getDocs(query(collection(db, 'handoffs'), where('ownerUid', '==', uid), orderBy('createdAt', 'desc'), limit(30))),
      getDocs(query(collection(db, 'handoffs'), where('finderUid', '==', uid), orderBy('createdAt', 'desc'), limit(30))),
    ]);
    const map = new Map<string, HandoffRecord>();
    for (const d of [...ownerSnap.docs, ...finderSnap.docs]) {
      const data = d.data();
      map.set(d.id, {
        id: d.id,
        matchId: data.matchId,
        lostCaseId: data.lostCaseId || '',
        foundCaseId: data.foundCaseId || '',
        ownerUid: data.ownerUid,
        finderUid: data.finderUid,
        meetupSuggestion: data.meetupSuggestion || '',
        collectionPointId: data.collectionPointId || undefined,
        qrToken: data.qrToken || '',
        pin: data.pin || '',
        confirmedByOwner: Boolean(data.confirmedByOwner),
        confirmedByFinder: Boolean(data.confirmedByFinder),
        status: data.status || 'active',
        createdAt: toIsoString(data.createdAt),
        completedAt: data.completedAt ? toIsoString(data.completedAt) : undefined,
      });
    }
    return Array.from(map.values());
  } catch (err) {
    console.warn('User handoffs Firestore query notice:', err);
    return [];
  }
}

export async function loadUserNotificationsFromFirestore(uid: string): Promise<AppNotification[]> {
  try {
    const q = query(
      collection(db, 'notifications'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: data.uid,
        title: data.title || '',
        body: data.body || '',
        caseId: data.caseId || undefined,
        matchId: data.matchId || undefined,
        read: Boolean(data.read),
        createdAt: toIsoString(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

export async function loadCollectionPointsFromFirestore(): Promise<CollectionPoint[]> {
  try {
    const q = query(collection(db, 'collectionPoints'), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: data.name || '',
        type: data.type || 'campus_hub',
        lat: Number(data.lat),
        lng: Number(data.lng),
        address: data.address || '',
        hours: data.hours || '',
        contact: data.contact || '',
      };
    });
  } catch {
    return [];
  }
}

export async function loadLeaderboardFromFirestore(): Promise<UserProfile[]> {
  try {
    const q = query(
      collection(db, 'users'),
      where('karma', '>=', 0),
      orderBy('karma', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: d.id,
        displayName: data.displayName || 'Foundly Member',
        photoURL: data.photoURL || undefined,
        language: data.language || 'en',
        karma: Number(data.karma ?? 0),
        badges: Array.isArray(data.badges) ? data.badges : [],
        itemsReturned: Number(data.itemsReturned ?? 0),
        trustScore: 100,
        createdAt: toIsoString(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

export async function loadAdminAuditLogsFromFirestore(): Promise<AuditLogEntry[]> {
  try {
    const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        actorUid: data.actorUid || '',
        actorLabel: data.actorLabel || data.actorUid || '',
        eventType: data.eventType || 'EVENT',
        severity: data.severity || 'low',
        detail: data.detail || '',
        caseId: data.caseId || undefined,
        createdAt: toIsoString(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

export async function saveAdminAuditLogToFirestore(entry: AuditLogEntry): Promise<void> {
  const path = `auditLogs/${entry.id}`;
  try {
    await setDoc(doc(db, 'auditLogs', entry.id), {
      actorUid: entry.actorUid,
      actorLabel: (entry.actorLabel || entry.actorUid).slice(0, 120),
      eventType: entry.eventType.slice(0, 80),
      severity: entry.severity,
      detail: entry.detail.slice(0, 1000),
      caseId: (entry.caseId || '').slice(0, 128),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
