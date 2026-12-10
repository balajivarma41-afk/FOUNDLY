import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Bell, Lock, Menu, Plus, X } from 'lucide-react';
import {
  auth,
  checkIsUserAdmin,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase.ts';
import {
  SEED_CASES,
  SEED_COLLECTION_POINTS,
  SEED_PREVENTION_TIPS,
} from './data/seedData.ts';
import type {
  AgentLogStep,
  AppNotification,
  AuditLogEntry,
  CaseFile,
  CaseMatch,
  CaseType,
  CollectionPoint,
  HandoffRecord,
  LanguageCode,
  PreventionTip,
  UserProfile,
} from './types/foundly.ts';
import { agentApi } from './services/agentApi.ts';
import {
  loadAdminAuditLogsFromFirestore,
  loadAgentLogsForCaseFromFirestore,
  loadCollectionPointsFromFirestore,
  loadLeaderboardFromFirestore,
  loadPublicCasesFromFirestore,
  loadUserCasesFromFirestore,
  loadUserHandoffsFromFirestore,
  loadUserMatchesFromFirestore,
  loadUserNotificationsFromFirestore,
  markNotificationReadInFirestore,
  saveAdminAuditLogToFirestore,
  saveAgentStepToFirestore,
  saveCaseToFirestore,
  saveCollectionPointToFirestore,
  saveHandoffToFirestore,
  saveMatchToFirestore,
  saveNotificationToFirestore,
  syncUserProfileToFirestore,
  updateCaseModerationInFirestore,
  updateCaseStatusInFirestore,
  updateHandoffConfirmationInFirestore,
  updateMatchStatusInFirestore,
} from './services/firestoreSync.ts';
import { t } from './i18n/translations.ts';
import { playMatchPing } from './utils/sound.ts';
import { LandingView } from './components/LandingView.tsx';
import { ReportWizard } from './components/ReportWizard.tsx';
import { MyCasesKanban } from './components/MyCasesKanban.tsx';
import { CaseDetailView } from './components/CaseDetailView.tsx';
import { VerificationView } from './components/VerificationView.tsx';
import { HandoffView } from './components/HandoffView.tsx';
import { BrowseGalleryView } from './components/BrowseGalleryView.tsx';
import { ImpactDashboardView } from './components/ImpactDashboardView.tsx';
import { CollectionPointsView } from './components/CollectionPointsView.tsx';
import { AdminPanelView } from './components/AdminPanelView.tsx';
import { JudgeModeOverlay } from './components/JudgeModeOverlay.tsx';
import { PrivacyPolicyModal, WorkspaceDrawer } from './components/WorkspaceDrawer.tsx';
import { OfflineBanner } from './components/PWAInstallButton.tsx';

type ActiveRoute =
  | { view: 'landing' }
  | { view: 'cases' }
  | { view: 'browse' }
  | { view: 'impact' }
  | { view: 'points' }
  | { view: 'admin' }
  | { view: 'report'; type: CaseType }
  | { view: 'case_detail'; caseId: string }
  | { view: 'verify'; matchId: string }
  | { view: 'handoff'; handoffId: string };

function mergeById<T extends { id: string }>(incoming: T[], existing: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of existing) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return Array.from(map.values());
}

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>({ view: 'landing' });
  const [darkMode, setDarkMode] = useState(true);
  const [lang, setLang] = useState<LanguageCode>('en');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [judgeModeOpen, setJudgeModeOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Firebase Auth & Admin verification state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const activeUserUid = useRef<string | undefined>(undefined);

  // Production Live Firestore State (no demo seed data injected on boot)
  const [cases, setCases] = useState<CaseFile[]>([]);
  const [matches, setMatches] = useState<CaseMatch[]>([]);
  const [agentLogs, setAgentLogs] = useState<AgentLogStep[]>([]);
  const [handoffs, setHandoffs] = useState<HandoffRecord[]>([]);
  const [collectionPoints, setCollectionPoints] = useState<CollectionPoint[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [leaderboard, setLeaderboard] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [preventionTips, setPreventionTips] = useState<PreventionTip[]>(SEED_PREVENTION_TIPS);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 4200);
  };

  // Sync Tailwind v4 dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Hydrate public Firestore data on startup
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [publicCases, points] = await Promise.all([
          loadPublicCasesFromFirestore(),
          loadCollectionPointsFromFirestore(),
        ]);
        if (cancelled) return;
        setCases((prev) => mergeById(publicCases, prev));
        setCollectionPoints(points);
      } catch (err) {
        console.warn('Initial Firestore public sync notice:', err);
      } finally {
        if (!cancelled) setLoadingWorkspace(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Firebase Auth listener, Admin role check, and user-scoped Firestore hydration
  useEffect(() => {
    let active = true;
    let requestId = 0;
    const unsub = onAuthStateChanged(auth, async (user) => {
      const uid = user?.uid;
      if (!active || auth.currentUser?.uid !== uid) return;
      const currentRequest = ++requestId;
      const isCurrent = () =>
        active && currentRequest === requestId && auth.currentUser?.uid === uid;

      if (activeUserUid.current !== uid) {
        activeUserUid.current = uid;
        setIsAdmin(false);
        setCases((prev) => prev.filter((item) => item.visibility === 'public'));
        setAgentLogs([]);
        setMatches([]);
        setHandoffs([]);
        setNotifications([]);
        setAuditLogs([]);
        setLeaderboard([]);
      }
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) return;

      try {
        await syncUserProfileToFirestore(user, lang).catch((err) => {
          console.warn('Firestore profile sync notice:', err);
        });
        if (!isCurrent()) return;

        const [adminStatus, userCases, userMatches, userHandoffs, userNotifs, board] =
          await Promise.all([
            checkIsUserAdmin(user),
            loadUserCasesFromFirestore(user.uid),
            loadUserMatchesFromFirestore(user.uid),
            loadUserHandoffsFromFirestore(user.uid),
            loadUserNotificationsFromFirestore(user.uid),
            loadLeaderboardFromFirestore(),
          ]);
        if (!isCurrent()) return;

        setIsAdmin(adminStatus);
        if (userCases.length > 0) {
          setCases((prev) => mergeById(userCases, prev));
        }
        setMatches(userMatches);
        setHandoffs(userHandoffs.map((handoff) => {
          const match = userMatches.find((item) => item.id === handoff.matchId);
          if (!match) return handoff;
          return {
            ...handoff,
            lostCaseId: handoff.lostCaseId || match.lostCaseId,
            foundCaseId: handoff.foundCaseId || match.foundCaseId,
          };
        }));
        setNotifications(userNotifs);
        if (board.length > 0) setLeaderboard(board);

        // Admin-only audit log hydration (never fetched for non-admin accounts)
        if (adminStatus) {
          const [firestoreLogs, serverLogsResp] = await Promise.all([
            loadAdminAuditLogsFromFirestore(),
            agentApi.getAdminAuditLogs().catch(() => ({ auditLogs: [] as AuditLogEntry[] })),
          ]);
          if (!isCurrent()) return;
          const serverMapped: AuditLogEntry[] = (serverLogsResp.auditLogs || []).map((l) => ({
            id: l.id,
            actorUid: l.actorUid,
            actorLabel: l.actorLabel,
            eventType: l.eventType,
            severity: l.severity,
            detail: l.detail,
            caseId: l.caseId,
            createdAt: l.createdAt,
          }));
          setAuditLogs(mergeById([...serverMapped, ...firestoreLogs], []));
        } else {
          setAuditLogs([]);
        }
      } catch (err) {
        console.warn('Firestore user sync notice:', err);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [lang]);

  // Lazy-load Detective's Notebook logs when inspecting a case
  useEffect(() => {
    if (route.view !== 'case_detail') return;
    const uid = firebaseUser?.uid;
    let cancelled = false;
    void loadAgentLogsForCaseFromFirestore(route.caseId).then((steps) => {
      if (!cancelled && auth.currentUser?.uid === uid && steps.length > 0) {
        setAgentLogs((prev) => mergeById(steps, prev));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [route, firebaseUser?.uid]);

  const currentUid = firebaseUser?.uid || '';
  const currentName = firebaseUser?.displayName || firebaseUser?.email || 'Guest';

  const currentProfile: UserProfile = leaderboard.find((u) => u.uid === currentUid) || {
    uid: currentUid || 'guest',
    displayName: currentName,
    email: firebaseUser?.email || undefined,
    language: lang,
    karma: 0,
    badges: [],
    itemsReturned: 0,
    trustScore: 100,
    isAdmin,
    createdAt: new Date().toISOString(),
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      showToast('Signed in with Google.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign-in cancelled.');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    if (route.view === 'admin') {
      setRoute({ view: 'landing' });
    }
    showToast('Signed out.');
  };

  // Admin-only database bootstrap tool (persists real starter collection points & sample cases to Firestore)
  const handleAdminSeedSampleData = async () => {
    if (!firebaseUser || !isAdmin) {
      showToast('Administrator privileges required.');
      return;
    }
    setSeeding(true);
    try {
      for (const cp of SEED_COLLECTION_POINTS) {
        await saveCollectionPointToFirestore(cp);
      }
      const starterCases: CaseFile[] = SEED_CASES.slice(0, 8).map((c) => ({
        ...c,
        ownerUid: firebaseUser.uid,
        status: 'open',
        imageUrls: c.sensitiveFlag ? [] : c.imageUrls,
      }));
      for (const c of starterCases) {
        await saveCaseToFirestore(c);
      }
      setCollectionPoints((prev) => mergeById(SEED_COLLECTION_POINTS, prev));
      setCases((prev) => mergeById(starterCases, prev));
      showToast(
        `Seeded ${SEED_COLLECTION_POINTS.length} collection points and ${starterCases.length} starter cases to Firestore.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to seed starter data.');
    } finally {
      setSeeding(false);
    }
  };

  const appendLog = (step: AgentLogStep) => {
    setAgentLogs((prev) => mergeById([step], prev));
    if (firebaseUser) {
      void saveAgentStepToFirestore(step).catch(() => {});
    }
  };

  // Run multi-signal Stakeout match scan via Gemini server pipeline
  const runStakeoutForCase = async (sourceCase: CaseFile) => {
    const user = firebaseUser;
    if (!user || auth.currentUser?.uid !== user.uid) return;

    const oppositeType: CaseType = sourceCase.type === 'lost' ? 'found' : 'lost';
    const candidates = cases
      .filter((c) => c.type === oppositeType && c.status !== 'closed' && c.status !== 'expired')
      .slice(0, 10);

    if (candidates.length === 0) {
      showToast('Stakeout active — no opposite-type open candidates yet.');
      return;
    }

    try {
      const resp = await agentApi.findMatches(sourceCase, candidates);
      if (auth.currentUser?.uid !== user.uid) return;
      if (resp.matches.length === 0) {
        appendLog({
          id: `log-${Date.now().toString(36)}`,
          caseId: sourceCase.id,
          caseOwnerUid: sourceCase.ownerUid,
          stepType: 'stakeout',
          title: 'Stakeout Rescan Complete — Still Watching',
          detail: `Scanned ${candidates.length} open ${oppositeType} reports. No candidate crossed the 50% threshold yet; watch remains armed.`,
          confidence: 88,
          evidence: [`Candidates inspected: ${candidates.length}`],
          modelUsed: 'gemini-4-hydrogen + gemini-4-carbon',
          createdAt: new Date().toISOString(),
        });
        showToast('Stakeout scan complete — watch stays active.');
        return;
      }

      const newMatches: CaseMatch[] = resp.matches.map((m) => ({
        id: `match-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        lostCaseId: m.lostCaseId,
        foundCaseId: m.foundCaseId,
        lostOwnerUid: m.lostOwnerUid === 'self' ? currentUid : m.lostOwnerUid,
        foundOwnerUid: m.foundOwnerUid === 'self' ? currentUid : m.foundOwnerUid,
        scores: m.scores,
        explanation: m.explanation,
        plausibilityNote: m.plausibilityNote,
        tier: m.tier,
        status: 'suggested',
        createdAt: new Date().toISOString(),
      }));

      setMatches((prev) => {
        const filtered = prev.filter(
          (existing) =>
            !newMatches.some(
              (nm) => nm.lostCaseId === existing.lostCaseId && nm.foundCaseId === existing.foundCaseId
            )
        );
        return [...newMatches, ...filtered];
      });

      const best = newMatches[0];
      const topMeta = resp.matches[0];

      if (best.tier === 'match' && sourceCase.status === 'open') {
        setCases((prev) =>
          prev.map((c) => (c.id === sourceCase.id ? { ...c, status: 'matched' } : c))
        );
        if (firebaseUser) {
          void updateCaseStatusInFirestore(sourceCase.id, 'matched').catch(() => {});
        }
      }

      appendLog({
        id: `log-m-${Date.now().toString(36)}`,
        caseId: sourceCase.id,
        caseOwnerUid: sourceCase.ownerUid,
        stepType: 'match',
        title: `Evidence Board Updated · Best Match ${best.scores.overall}%`,
        detail: `${best.explanation} ${best.plausibilityNote}`,
        confidence: best.scores.overall,
        evidence: topMeta.evidenceBullets.length
          ? topMeta.evidenceBullets
          : [`Distance: ${topMeta.distanceMeters}m`, `Tier: ${best.tier}`],
        modelUsed: topMeta.modelUsed,
        createdAt: new Date().toISOString(),
      });

      if (best.tier === 'match' && firebaseUser) {
        playMatchPing(soundEnabled);
        const notif: AppNotification = {
          id: `notif-${Date.now().toString(36)}`,
          uid: firebaseUser.uid,
          title: `Match Found (${best.scores.overall}%) for ${sourceCase.caseNumber}`,
          body: best.plausibilityNote || best.explanation.slice(0, 140),
          caseId: sourceCase.id,
          matchId: best.id,
          read: false,
          createdAt: new Date().toISOString(),
        };
        setNotifications((prev) => [notif, ...prev]);
        void saveNotificationToFirestore(notif).catch(() => {});
      }

      if (firebaseUser) {
        for (const m of newMatches) {
          void saveMatchToFirestore(m).catch(() => {});
        }
      }

      showToast(`Detective Foundly found ${newMatches.length} candidate match(es)!`);
    } catch (err) {
      if (auth.currentUser?.uid === user.uid) {
        showToast(err instanceof Error ? err.message : 'Match scan encountered an API error.');
      }
    }
  };

  // Report submission handler
  const handleCaseCreated = async (
    newCase: CaseFile,
    intakeSummary: {
      modelUsed: string;
      confidence: number;
      secretVaultCount: number;
      embeddingDimensions: number;
      sensitiveRegionCount: number;
    }
  ) => {
    if (!firebaseUser || auth.currentUser?.uid !== newCase.ownerUid) {
      throw new Error('Sign in again before submitting your report.');
    }
    try {
      await saveCaseToFirestore(newCase);
    } catch {
      throw new Error('Could not save your case. Your report is still here, so you can try again.');
    }
    if (auth.currentUser?.uid !== newCase.ownerUid) return;

    setCases((prev) => [newCase, ...prev.filter((item) => item.id !== newCase.id)]);

    appendLog({
      id: `log-in-${Date.now().toString(36)}`,
      caseId: newCase.id,
      caseOwnerUid: newCase.ownerUid,
      stepType: newCase.sensitiveFlag ? 'privacy' : 'intake',
      title: `Detective Foundly Opened ${newCase.caseNumber}`,
      detail: `Indexed ${newCase.category} (${newCase.colors.join(', ')}, ${newCase.brand}). Locked ${intakeSummary.secretVaultCount} secret verification trait(s) in server vault. Generated ${intakeSummary.embeddingDimensions}-dim semantic vector.`,
      confidence: intakeSummary.confidence,
      evidence: [
        `Public caption: ${newCase.publicAttributes.aiCaption || newCase.title}`,
        newCase.sensitiveFlag
          ? 'Privacy Guard: Public photos withheld'
          : 'Privacy Guard: Clear',
      ],
      modelUsed: intakeSummary.modelUsed,
      createdAt: new Date().toISOString(),
    });

    if (newCase.sensitiveFlag && isAdmin) {
      const entry: AuditLogEntry = {
        id: `audit-${Date.now().toString(36)}`,
        actorUid: 'system-privacy',
        actorLabel: 'Privacy Guard Vision',
        eventType: 'SENSITIVE_ITEM_MASKED',
        severity: 'medium',
        detail: `Withheld public photos for flagged case ${newCase.caseNumber} (${newCase.title}).`,
        caseId: newCase.id,
        createdAt: new Date().toISOString(),
      };
      setAuditLogs((prev) => [entry, ...prev]);
      void saveAdminAuditLogToFirestore(entry).catch(() => {});
    }

    setRoute((currentRoute) =>
      currentRoute === route ? { view: 'case_detail', caseId: newCase.id } : currentRoute
    );
    showToast(`Detective Foundly opened ${newCase.caseNumber} and launched Stakeout scan.`);
    void runStakeoutForCase(newCase);
  };

  // Verification passed -> create Safe Handoff
  const handleVerificationPassed = ({
    match,
    score,
    suspicion,
    qrToken,
    pin,
  }: {
    match: CaseMatch;
    score: number;
    suspicion: number;
    qrToken: string;
    pin: string;
  }) => {
    const user = firebaseUser;
    if (!user || auth.currentUser?.uid !== user.uid) return;

    const foundCase = cases.find((c) => c.id === match.foundCaseId);
    const chosenPoint =
      collectionPoints.find((cp) => cp.id === foundCase?.holdingLocation) || collectionPoints[0];

    const newHandoff: HandoffRecord = {
      id: `handoff-${Date.now().toString(36)}`,
      matchId: match.id,
      lostCaseId: match.lostCaseId,
      foundCaseId: match.foundCaseId,
      ownerUid: match.lostOwnerUid,
      finderUid: match.foundOwnerUid,
      meetupSuggestion: chosenPoint
        ? `${chosenPoint.name} — ${chosenPoint.address} (${chosenPoint.hours})`
        : 'Central Campus Security Desk (24/7 CCTV Lobby)',
      collectionPointId: chosenPoint?.id,
      qrToken,
      pin,
      confirmedByOwner: false,
      confirmedByFinder: false,
      status: 'active',
      createdAt: new Date().toISOString(),
    };

    setHandoffs((prev) => [newHandoff, ...prev]);
    setMatches((prev) =>
      prev.map((m) => (m.id === match.id ? { ...m, status: 'verified' } : m))
    );
    setCases((prev) =>
      prev.map((c) =>
        c.id === match.lostCaseId || c.id === match.foundCaseId
          ? { ...c, status: 'handoff' }
          : c
      )
    );

    appendLog({
      id: `log-ver-${Date.now().toString(36)}`,
      caseId: match.lostCaseId,
      caseOwnerUid: match.lostOwnerUid,
      stepType: 'interrogate',
      title: `Ownership Verified (${score}% · Suspicion ${suspicion}%)`,
      detail: `Dynamic interrogation passed. Generated one-time Safe Handoff QR token and 6-digit PIN at ${chosenPoint?.name || 'Verified Collection Point'}.`,
      confidence: score,
      evidence: ['PIN Issued', `Safe Point: ${chosenPoint?.name || 'Campus Security'}`],
      modelUsed: 'gemini-4-neon',
      createdAt: new Date().toISOString(),
    });

    void saveHandoffToFirestore(newHandoff).catch(() => {});
    void updateCaseStatusInFirestore(match.lostCaseId, 'handoff').catch(() => {});

    showToast('Verification passed! Safe Handoff QR and 6-digit PIN are ready.');
    window.setTimeout(() => {
      if (auth.currentUser?.uid === user.uid) {
        setRoute((currentRoute) =>
          currentRoute === route ? { view: 'handoff', handoffId: newHandoff.id } : currentRoute
        );
      }
    }, 1100);
  };

  // Dual handoff confirmation is based on the latest saved state of both participants.
  const handleConfirmHandoffSide = async (handoffId: string, side: 'owner' | 'finder') => {
    const target = handoffs.find((h) => h.id === handoffId);
    const user = firebaseUser;
    if (!target || !user || auth.currentUser?.uid !== user.uid) return false;

    if (side === 'owner' && user.uid !== target.ownerUid) {
      showToast('Only the verified item owner can confirm receipt.');
      return false;
    }
    if (side === 'finder' && user.uid !== target.finderUid) {
      showToast('Only the finder can confirm handover.');
      return false;
    }

    let updatedHandoff: HandoffRecord;
    try {
      updatedHandoff = await updateHandoffConfirmationInFirestore(target, side);
    } catch {
      if (auth.currentUser?.uid === user.uid) {
        showToast('Unable to save handoff confirmation. Please try again.');
      }
      return false;
    }
    if (auth.currentUser?.uid !== user.uid) return false;
    setHandoffs((prev) => prev.map((h) => (h.id === handoffId ? updatedHandoff : h)));

    if (updatedHandoff.status === 'cancelled') {
      showToast('This handoff has been cancelled.');
      return false;
    }
    if (updatedHandoff.status === 'completed') {
      setMatches((mPrev) =>
        mPrev.map((m) => (m.id === target.matchId ? { ...m, status: 'completed' } : m))
      );
      const caseIds = [
        isAdmin || user.uid === updatedHandoff.ownerUid ? updatedHandoff.lostCaseId : '',
        isAdmin || user.uid === updatedHandoff.finderUid ? updatedHandoff.foundCaseId : '',
      ];
      for (const caseId of caseIds) {
        if (!caseId) continue;
        void updateCaseStatusInFirestore(caseId, 'closed').then(() => {
          if (auth.currentUser?.uid === user.uid) {
            setCases((prev) =>
              prev.map((item) => item.id === caseId ? { ...item, status: 'closed' } : item)
            );
          }
        }).catch(() => {});
      }
      showToast('Both sides confirmed the handoff.');
      return true;
    }
    showToast(
      side === 'owner'
        ? 'Owner receipt confirmed — waiting for finder confirmation.'
        : 'Finder handover confirmed — waiting for owner confirmation.'
    );
    return false;
  };

  // Admin tab is strictly hidden from non-admins
  const navItems: Array<{
    id: 'cases' | 'browse' | 'impact' | 'points' | 'admin';
    label: string;
  }> = [
    { id: 'cases', label: t(lang, 'navCases') },
    { id: 'browse', label: t(lang, 'navBrowse') },
    { id: 'impact', label: t(lang, 'navImpact') },
    { id: 'points', label: t(lang, 'navPoints') },
    ...(isAdmin ? [{ id: 'admin' as const, label: t(lang, 'navAdmin') }] : []),
  ];

  const activeCase =
    route.view === 'case_detail' ? cases.find((c) => c.id === route.caseId) : undefined;
  const activeMatch =
    route.view === 'verify' ? matches.find((m) => m.id === route.matchId) : undefined;
  const activeHandoff =
    route.view === 'handoff' ? handoffs.find((h) => h.id === route.handoffId) : undefined;
  const verifyLostCase = activeMatch
    ? cases.find((c) => c.id === activeMatch.lostCaseId)
    : undefined;
  const verifyFoundCase = activeMatch
    ? cases.find((c) => c.id === activeMatch.foundCaseId)
    : undefined;

  const renderSignInGate = (title: string, subtitle: string) => (
    <div className="mx-auto max-w-lg px-4 sm:px-6 py-20 text-center space-y-5">
      <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-500">
        <Lock className="w-7 h-7" />
      </div>
      <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{title}</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{subtitle}</p>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={handleSignIn}
          className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
        >
          Sign In with Google
        </button>
        <button
          type="button"
          onClick={() => setRoute({ view: 'browse' })}
          className="rounded-lg border border-slate-300 dark:border-slate-700 px-5 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
        >
          Browse Public Listings
        </button>
      </div>
    </div>
  );

  const renderNotFoundState = (label: string) => (
    <div className="mx-auto max-w-lg px-4 sm:px-6 py-20 text-center space-y-4">
      <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
        {label} Not Found
      </h1>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        This record may have been closed, removed, or belongs to another account.
      </p>
      <button
        type="button"
        onClick={() => setRoute({ view: 'browse' })}
        className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
      >
        Browse Active Listings
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1020] text-slate-900 dark:text-slate-100 noir-grain transition-colors duration-200 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-[#0B1020]/85 glass-panel">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3 sm:gap-8">
          {/* Zone 1: Clean single-element brand wordmark */}
          <button
            type="button"
            onClick={() => setRoute({ view: 'landing' })}
            className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t(lang, 'brand')}
          </button>

          {/* Zone 2: Concise single-line text nav links (Admin only rendered for verified admins) */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            {navItems.map((item) => {
              const active = route.view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoute({ view: item.id })}
                  className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1 border-b-2 ${
                    active
                      ? 'border-amber-500 text-slate-900 dark:text-white font-semibold'
                      : 'border-transparent hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action + Compact Account/Alerts Trigger */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setRoute({ view: 'report', type: 'lost' })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t(lang, 'reportItem')}
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="relative rounded-lg border border-slate-200 dark:border-slate-800 p-2 text-slate-600 dark:text-slate-300 hover:border-amber-500 transition-colors cursor-pointer"
              aria-label="Open profile, notifications, and settings"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-[10px] font-mono font-bold text-slate-950 flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              className="md:hidden rounded-lg border border-slate-200 dark:border-slate-800 p-2 text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileNavOpen && (
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1529] px-4 py-3 flex flex-wrap gap-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setRoute({ view: item.id });
                  setMobileNavOpen(false);
                }}
                className={`rounded-lg px-3 py-2 text-xs font-semibold cursor-pointer ${
                  route.view === item.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {route.view === 'landing' && (
          <LandingView
            lang={lang}
            cases={cases}
            matches={matches}
            loading={loadingWorkspace}
            onStartReport={(type) => setRoute({ view: 'report', type })}
            onStartJudgeMode={() => setJudgeModeOpen(true)}
            onOpenCase={(caseId) => setRoute({ view: 'case_detail', caseId })}
            onNavigate={(tab) => setRoute({ view: tab })}
            onOpenPrivacy={() => setPrivacyOpen(true)}
          />
        )}

        {route.view === 'report' &&
          (firebaseUser ? (
            <ReportWizard
              key={`${firebaseUser.uid}:${route.type}`}
              initialType={route.type}
              lang={lang}
              collectionPoints={collectionPoints}
              onCancel={() => setRoute({ view: 'cases' })}
              onSubmitComplete={handleCaseCreated}
              currentUserUid={firebaseUser.uid}
              currentUserName={currentName}
            />
          ) : (
            renderSignInGate(
              'Sign In to File a Case Report',
              'Google Sign-In protects the Secret-Detail Vault, links your Stakeout alerts, and enables verified ownership handoffs.'
            )
          ))}

        {route.view === 'cases' &&
          (firebaseUser ? (
            <MyCasesKanban
              cases={cases}
              matches={matches}
              currentUserUid={firebaseUser.uid}
              onOpenCase={(caseId) => setRoute({ view: 'case_detail', caseId })}
              onNewReport={(type) => setRoute({ view: 'report', type })}
            />
          ) : (
            renderSignInGate(
              'Sign In to View Your Case Board',
              'Access your lost and found reports, active Stakeout alerts, and Safe Handoff PINs across devices.'
            )
          ))}

        {route.view === 'case_detail' &&
          (activeCase ? (
            <CaseDetailView
              caseFile={activeCase}
              allCases={cases}
              matches={matches}
              logs={agentLogs}
              handoff={handoffs.find(
                (h) => h.lostCaseId === activeCase.id || h.foundCaseId === activeCase.id
              )}
              lang={lang}
              onBack={() => setRoute({ view: firebaseUser ? 'cases' : 'browse' })}
              onRunStakeoutScan={async (c) => {
                if (!firebaseUser) {
                  showToast('Sign in with Google to run an AI Stakeout scan.');
                  return;
                }
                await runStakeoutForCase(c);
              }}
              onStartVerification={(match) => {
                if (!firebaseUser) {
                  showToast('Sign in with Google to verify ownership.');
                  return;
                }
                setCases((prev) =>
                  prev.map((c) => (c.id === match.lostCaseId ? { ...c, status: 'verifying' } : c))
                );
                void updateCaseStatusInFirestore(match.lostCaseId, 'verifying').catch(() => {});
                void updateMatchStatusInFirestore(match.id, 'verifying').catch(() => {});
                setRoute({ view: 'verify', matchId: match.id });
              }}
              onRejectMatch={(matchId) => {
                setMatches((prev) =>
                  prev.map((m) => (m.id === matchId ? { ...m, status: 'rejected' } : m))
                );
                if (firebaseUser) {
                  void updateMatchStatusInFirestore(matchId, 'rejected').catch(() => {});
                }
                showToast('Candidate dismissed — Detective Foundly will keep watching.');
              }}
              onKeepWatching={(caseId) => {
                appendLog({
                  id: `log-watch-${Date.now().toString(36)}`,
                  caseId,
                  caseOwnerUid: activeCase.ownerUid,
                  stepType: 'stakeout',
                  title: 'Standing Watch Extended',
                  detail: 'Owner requested continued Stakeout monitoring for stronger incoming candidates.',
                  confidence: 95,
                  evidence: ['Auto-rescan active every 15 minutes'],
                  createdAt: new Date().toISOString(),
                });
                showToast('Stakeout watch extended for this case.');
              }}
              onOpenHandoff={(h) => setRoute({ view: 'handoff', handoffId: h.id })}
            />
          ) : (
            renderNotFoundState('Case File')
          ))}

        {route.view === 'verify' &&
          (!firebaseUser
            ? renderSignInGate(
                'Sign In to Verify Ownership',
                'Ownership interrogation is bound to your verified Google account to prevent impersonation and fraud.'
              )
            : activeMatch && verifyLostCase && verifyFoundCase
              ? (
                  <VerificationView
                    key={`${firebaseUser.uid}:${activeMatch.id}`}
                    match={activeMatch}
                    lostCase={verifyLostCase}
                    foundCase={verifyFoundCase}
                    onBack={() => setRoute({ view: 'case_detail', caseId: activeMatch.lostCaseId })}
                    onVerificationPassed={handleVerificationPassed}
                    onFraudEvent={(detail, severity) => {
                      if (isAdmin && auth.currentUser?.uid === firebaseUser.uid) {
                        setAuditLogs((prev) => [
                          {
                            id: `audit-f-${Date.now().toString(36)}`,
                            actorUid: firebaseUser.uid,
                            actorLabel: currentName,
                            eventType: severity === 'high' ? 'FRAUD_LOCKOUT_24H' : 'VERIFICATION_FAILED',
                            severity,
                            detail,
                            caseId: activeMatch.foundCaseId,
                            createdAt: new Date().toISOString(),
                          },
                          ...prev,
                        ]);
                      }
                    }}
                  />
                )
              : renderNotFoundState('Verification Session'))}

        {route.view === 'handoff' &&
          (!firebaseUser
            ? renderSignInGate(
                'Sign In to Access Safe Handoff',
                'One-time QR codes, 6-digit handover PINs, and dual confirmations are accessible only to verified participants.'
              )
            : activeHandoff
              ? (
                  <HandoffView
                    handoff={activeHandoff}
                    currentUid={firebaseUser.uid}
                    lostCase={cases.find((c) => c.id === activeHandoff.lostCaseId)}
                    foundCase={cases.find((c) => c.id === activeHandoff.foundCaseId)}
                    collectionPoint={collectionPoints.find((cp) => cp.id === activeHandoff.collectionPointId)}
                    onBack={() => setRoute(activeHandoff.lostCaseId
                      ? { view: 'case_detail', caseId: activeHandoff.lostCaseId }
                      : { view: 'cases' })}
                    onConfirmSide={handleConfirmHandoffSide}
                  />
                )
              : renderNotFoundState('Handoff Record'))}

        {route.view === 'browse' && (
          <BrowseGalleryView
            cases={cases}
            onOpenCase={(caseId) => setRoute({ view: 'case_detail', caseId })}
          />
        )}

        {route.view === 'impact' && (
          <ImpactDashboardView
            cases={cases}
            leaderboard={leaderboard}
            preventionTips={preventionTips}
            onUpdateTips={(tips) => {
              setPreventionTips(tips);
              showToast('Refreshed AI Prevention Tips with Gemini.');
            }}
          />
        )}

        {route.view === 'points' && (
          <CollectionPointsView
            points={collectionPoints}
            isAdmin={isAdmin}
            onAddPoint={async (point) => {
              if (!firebaseUser || !isAdmin) {
                showToast('Only verified administrators can add Collection Points.');
                return;
              }
              setCollectionPoints((prev) => [point, ...prev]);
              try {
                await saveCollectionPointToFirestore(point);
                showToast(`Added Collection Point: ${point.name}`);
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Failed to save Collection Point.');
              }
            }}
          />
        )}

        {route.view === 'admin' && (
          <AdminPanelView
            cases={cases}
            auditLogs={auditLogs}
            isAdmin={isAdmin}
            isSignedIn={Boolean(firebaseUser)}
            seeding={seeding}
            onSignIn={handleSignIn}
            onReturnHome={() => setRoute({ view: 'landing' })}
            onSeedSampleData={handleAdminSeedSampleData}
            onToggleSensitive={(caseId) => {
              if (!isAdmin || !firebaseUser) return;
              const target = cases.find((c) => c.id === caseId);
              if (!target) return;
              const nextFlag = !target.sensitiveFlag;
              setCases((prev) =>
                prev.map((c) =>
                  c.id === caseId
                    ? {
                        ...c,
                        sensitiveFlag: nextFlag,
                        sensitiveReason: nextFlag
                          ? 'A moderator hid the photos from the gallery.'
                          : undefined,
                      }
                    : c
                )
              );
              void updateCaseModerationInFirestore(caseId, { sensitiveFlag: nextFlag }).catch(() => {});
              const entry: AuditLogEntry = {
                id: `audit-mod-${Date.now().toString(36)}`,
                actorUid: firebaseUser.uid,
                actorLabel: currentName,
                eventType: nextFlag ? 'ADMIN_SENSITIVE_MASKED' : 'ADMIN_SENSITIVE_CLEARED',
                severity: 'medium',
                detail: `${nextFlag ? 'Flagged' : 'Cleared the privacy flag for'} ${target.caseNumber} (${target.title}).`,
                caseId,
                createdAt: new Date().toISOString(),
              };
              setAuditLogs((prev) => [entry, ...prev]);
              void saveAdminAuditLogToFirestore(entry).catch(() => {});
              showToast('Updated the Privacy Guard flag.');
            }}
            onArchiveCase={(caseId) => {
              if (!isAdmin || !firebaseUser) return;
              const target = cases.find((c) => c.id === caseId);
              setCases((prev) =>
                prev.map((c) => (c.id === caseId ? { ...c, status: 'expired' } : c))
              );
              void updateCaseModerationInFirestore(caseId, { status: 'expired' }).catch(() => {});
              const entry: AuditLogEntry = {
                id: `audit-arc-${Date.now().toString(36)}`,
                actorUid: firebaseUser.uid,
                actorLabel: currentName,
                eventType: 'ADMIN_CASE_ARCHIVED',
                severity: 'low',
                detail: `Archived ${target?.caseNumber || caseId} as expired.`,
                caseId,
                createdAt: new Date().toISOString(),
              };
              setAuditLogs((prev) => [entry, ...prev]);
              void saveAdminAuditLogToFirestore(entry).catch(() => {});
              showToast('Case archived as expired.');
            }}
            onOpenCase={(caseId) => setRoute({ view: 'case_detail', caseId })}
          />
        )}
      </main>

      {/* Interactive Walkthrough Overlay */}
      {judgeModeOpen && (
        <JudgeModeOverlay
          soundEnabled={soundEnabled}
          onClose={() => setJudgeModeOpen(false)}
          onInspectRealCase={(caseId) => {
            const exists = cases.some((c) => c.id === caseId);
            setRoute(exists ? { view: 'case_detail', caseId } : { view: 'browse' });
          }}
        />
      )}

      {/* Profile, Notifications & Settings Slide-Over Drawer */}
      <WorkspaceDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        firebaseUser={authReady ? firebaseUser : null}
        profile={currentProfile}
        notifications={notifications}
        darkMode={darkMode}
        soundEnabled={soundEnabled}
        lang={lang}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        onChangeLang={setLang}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onSelectNotification={(n) => {
          setNotifications((prev) =>
            prev.map((item) => (item.id === n.id ? { ...item, read: true } : item))
          );
          if (firebaseUser) {
            void markNotificationReadInFirestore(n.id).catch(() => {});
          }
          setDrawerOpen(false);
          if (n.caseId) {
            setRoute({ view: 'case_detail', caseId: n.caseId });
          }
        }}
        onMarkAllRead={() => {
          setNotifications((prev) => {
            if (firebaseUser) {
              prev.filter((n) => !n.read).forEach((n) => void markNotificationReadInFirestore(n.id));
            }
            return prev.map((n) => ({ ...n, read: true }));
          });
        }}
      />

      {/* Privacy & Ethics Policy Modal */}
      <PrivacyPolicyModal open={privacyOpen} onClose={() => setPrivacyOpen(false)} />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-amber-500/40 bg-slate-900 dark:bg-[#131C35] px-4 py-3 text-xs font-medium text-white shadow-xl"
        >
          {toast}
        </div>
      )}

      {/* Offline PWA Indicator */}
      <OfflineBanner />
    </div>
  );
}
