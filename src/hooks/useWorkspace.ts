import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type {
  AppNotification,
  CaseFile,
  CaseMatch,
  CollectionPoint,
  HandoffRecord,
  LanguageCode,
} from '../types/foundly.ts';

export function mergeById<T extends { id: string }>(previous: T[], updates: T[]): T[] {
  const records = new Map(previous.map((item) => [item.id, item]));
  for (const item of updates) records.set(item.id, item);
  return [...records.values()];
}

export function useWorkspace(language: LanguageCode) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loadingPublic, setLoadingPublic] = useState(true);
  const [publicError, setPublicError] = useState(false);
  const [accountError, setAccountError] = useState(false);
  const [publicCases, setPublicCases] = useState<CaseFile[]>([]);
  const [myCases, setMyCases] = useState<CaseFile[]>([]);
  const [matches, setMatches] = useState<CaseMatch[]>([]);
  const [handoffs, setHandoffs] = useState<HandoffRecord[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [points, setPoints] = useState<CollectionPoint[]>([]);
  const currentUid = useRef('');

  useEffect(() => {
    let disposed = false;
    let stopAuth: (() => void) | undefined;
    let stopPublic: (() => void) | undefined;
    let stopAccount: (() => void) | undefined;

    void Promise.all([import('../lib/firebase.ts'), import('../services/firestoreSync.ts')])
      .then(([firebase, firestore]) => {
        if (disposed) return;
        stopAuth = firebase.observeAuth((account) => {
          if (disposed) return;
          const uid = account?.uid ?? '';
          if (uid !== currentUid.current) {
            currentUid.current = uid;
            stopAccount?.();
            stopAccount = undefined;
            setIsAdmin(false);
            setAccountError(false);
            setMyCases([]);
            setMatches([]);
            setHandoffs([]);
            setNotifications([]);
          }
          setUser(account);
          setAuthReady(true);
          if (!account || stopAccount) return;
          const active = () => !disposed && currentUid.current === uid;
          stopAccount = firestore.observeWorkspace(uid, {
            cases: (items) => { if (active()) setMyCases(items); },
            matches: (items) => { if (active()) setMatches(items); },
            handoffs: (items) => { if (active()) setHandoffs(items); },
            notifications: (items) => { if (active()) setNotifications(items); },
            onError: () => { if (active()) setAccountError(true); },
          });
          void firebase.checkIsUserAdmin(account)
            .then((admin) => { if (active()) setIsAdmin(admin); })
            .catch(() => { if (active()) setIsAdmin(false); });
        });
        stopPublic = firestore.observePublicCases(
          (items) => {
            if (disposed) return;
            setPublicCases(items);
            setLoadingPublic(false);
            setPublicError(false);
          },
          () => {
            if (disposed) return;
            setLoadingPublic(false);
            setPublicError(true);
          }
        );
        void firestore.loadCollectionPointsFromFirestore()
          .then((items) => { if (!disposed) setPoints(items); })
          .catch(() => { if (!disposed) setPublicError(true); });
      })
      .catch(() => {
        if (disposed) return;
        setAuthReady(true);
        setLoadingPublic(false);
        setPublicError(true);
      });

    return () => {
      disposed = true;
      stopAuth?.();
      stopPublic?.();
      stopAccount?.();
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let disposed = false;
    void import('../services/firestoreSync.ts')
      .then((firestore) => {
        if (!disposed) return firestore.syncUserProfileToFirestore(user, language);
      })
      .catch(() => { if (!disposed) setAccountError(true); });
    return () => { disposed = true; };
  }, [user, language]);

  const cases = useMemo(
    () => mergeById(publicCases, myCases).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [publicCases, myCases]
  );

  function rememberCase(item: CaseFile) {
    if (item.ownerUid === currentUid.current) setMyCases((items) => mergeById(items, [item]));
    setPublicCases((items) => item.visibility === 'public'
      ? mergeById(items, [item])
      : items.filter(({ id }) => id !== item.id));
  }

  return {
    user, currentUid, authReady, isAdmin, loadingPublic, publicError, accountError,
    publicCases, myCases, cases, matches, handoffs, notifications, points,
    setPoints, rememberCase,
    rememberMatches: (items: CaseMatch[]) => setMatches((previous) => mergeById(previous, items)),
  };
}
