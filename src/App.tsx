import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, Lock, Menu, Plus, X } from 'lucide-react';
import { LandingView } from './components/LandingView.tsx';
import { OfflineBanner } from './components/PWAInstallButton.tsx';
import { useWorkspace, mergeById } from './hooks/useWorkspace.ts';
import { t } from './i18n/translations.ts';
import { agentApi } from './services/agentApi.ts';
import { readRoute, routePath, type Route } from './services/routes.ts';
import type {
  AgentLogStep, AuditLogEntry, CaseFile, HandoffRecord, LanguageCode, PreventionTip, UserProfile,
} from './types/foundly.ts';

const ReportWizard = lazy(() => import('./components/ReportWizard.tsx').then((m) => ({ default: m.ReportWizard })));
const MyCasesKanban = lazy(() => import('./components/MyCasesKanban.tsx').then((m) => ({ default: m.MyCasesKanban })));
const CaseDetailView = lazy(() => import('./components/CaseDetailView.tsx').then((m) => ({ default: m.CaseDetailView })));
const VerificationView = lazy(() => import('./components/VerificationView.tsx').then((m) => ({ default: m.VerificationView })));
const HandoffView = lazy(() => import('./components/HandoffView.tsx').then((m) => ({ default: m.HandoffView })));
const BrowseGalleryView = lazy(() => import('./components/BrowseGalleryView.tsx').then((m) => ({ default: m.BrowseGalleryView })));
const ImpactDashboardView = lazy(() => import('./components/ImpactDashboardView.tsx').then((m) => ({ default: m.ImpactDashboardView })));
const CollectionPointsView = lazy(() => import('./components/CollectionPointsView.tsx').then((m) => ({ default: m.CollectionPointsView })));
const AdminPanelView = lazy(() => import('./components/AdminPanelView.tsx').then((m) => ({ default: m.AdminPanelView })));
const JudgeModeOverlay = lazy(() => import('./components/JudgeModeOverlay.tsx').then((m) => ({ default: m.JudgeModeOverlay })));
const WorkspaceDrawer = lazy(() => import('./components/WorkspaceDrawer.tsx').then((m) => ({ default: m.WorkspaceDrawer })));
const PrivacyPolicyModal = lazy(() => import('./components/WorkspaceDrawer.tsx').then((m) => ({ default: m.PrivacyPolicyModal })));

const primaryButton = 'rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400';
const compactButton = 'rounded-lg border border-slate-300 p-2 dark:border-slate-600 hover:border-amber-500';

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export default function App() {
  const [route, setRoute] = useState(() => readRoute(window.location.pathname));
  const [darkMode, setDarkMode] = useState(true);
  const [lang, setLang] = useState<LanguageCode>('en');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [judgeModeOpen, setJudgeModeOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [toast, setToast] = useState<string>();
  const [lookup, setLookup] = useState<{ key: string; item?: CaseFile }>();
  const [notebook, setNotebook] = useState<{ key: string; steps: AgentLogStep[] }>();
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [handoffReviews, setHandoffReviews] = useState<HandoffRecord[]>([]);
  const [preventionTips, setPreventionTips] = useState<PreventionTip[]>([]);
  const main = useRef<HTMLElement>(null);
  const workspace = useWorkspace();
  const { user, currentUid, authReady, isAdmin, cases, matches, handoffs, notifications, points } = workspace;
  const uid = user?.uid ?? '';
  const caseId = route.view === 'case_detail' ? route.caseId : undefined;
  const listedCase = caseId ? cases.find((item) => item.id === caseId) : undefined;
  const caseKey = uid + '/' + (caseId ?? '');
  const activeCase = listedCase || (lookup?.key === caseKey ? lookup.item : undefined);
  const path = routePath(route);
  const previousPath = useRef(path);

  useEffect(() => {
    const title: Record<Route['view'], string> = {
      landing: 'Campus lost and found', cases: 'My cases', report: 'File a report',
      case_detail: 'Report details', verify: 'Verify ownership', handoff: 'Safe handoff',
      browse: 'Public gallery', impact: 'Recovery impact', points: 'Collection points', admin: 'Staff moderation',
    };
    document.title = title[route.view] + ' | Foundly';
  }, [route.view]);

  function navigate(next: Route) {
    const nextPath = routePath(next);
    if (nextPath === window.location.pathname) return;
    window.history.pushState(null, '', nextPath);
    setRoute(next);
    setMobileNavOpen(false);
  }

  useEffect(() => {
    const onPop = () => {
      setRoute(readRoute(window.location.pathname));
      setMobileNavOpen(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (path === previousPath.current) return;
    previousPath.current = path;
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [path]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!caseId || listedCase || !authReady) return;
    let active = true;
    void import('./services/firestoreSync.ts')
      .then((firestore) => firestore.loadCaseFromFirestore(caseId))
      .then((item) => { if (active) setLookup({ key: caseKey, item }); })
      .catch(() => { if (active) setLookup({ key: caseKey }); });
    return () => { active = false; };
  }, [authReady, caseId, caseKey, listedCase]);

  useEffect(() => {
    if (!caseId || !uid) return;
    let active = true;
    void import('./services/firestoreSync.ts')
      .then((firestore) => firestore.loadAgentLogsForCaseFromFirestore(caseId))
      .then((steps) => { if (active) setNotebook({ key: caseKey, steps }); })
      .catch(() => { if (active) setNotebook({ key: caseKey, steps: [] }); });
    return () => { active = false; };
  }, [caseId, caseKey, uid]);

  useEffect(() => {
    if (route.view !== 'admin' || !isAdmin) return;
    let active = true;
    void agentApi.getAdminAuditLogs()
      .then(({ auditLogs: records }) => { if (active) setAuditLogs(records); })
      .catch(() => { if (active) setToast('Could not load the audit history.'); });
    void agentApi.getHandoffsForReview()
      .then(({ handoffs: records }) => { if (active) setHandoffReviews(records); })
      .catch(() => { if (active) setToast('Could not load handoffs for staff review.'); });
    return () => { active = false; };
  }, [route.view, isAdmin, uid]);


  async function signIn() {
    try {
      const firebase = await import('./lib/firebase.ts');
      await firebase.signInWithGoogle();
    } catch (error) {
      setToast(errorText(error, 'Could not complete sign-in.'));
    }
  }

  async function signOut() {
    try {
      const firebase = await import('./lib/firebase.ts');
      await firebase.signOutUser();
      setDrawerOpen(false);
      setLookup(undefined);
      setNotebook(undefined);
      setAuditLogs([]);
      setHandoffReviews([]);
      setPreventionTips([]);
      if (path === '/admin') navigate({ view: 'landing' });
      setToast('Signed out.');
    } catch {
      setToast('Could not sign out. Please try again.');
    }
  }

  async function scanCase(item: CaseFile) {
    try {
      const result = await agentApi.findMatches(item.id);
      if (currentUid.current !== uid) return;
      workspace.rememberMatches(result.matches);
      setToast(result.matches.length
        ? 'Potential matches updated.'
        : 'No new match found. Eligible incoming reports are checked automatically.');
    } catch (error) {
      if (currentUid.current === uid) setToast(errorText(error, 'Could not check for matches.'));
    }
  }

  async function dismissMatch(matchId: string) {
    try {
      const { match } = await agentApi.dismissMatch(matchId);
      if (currentUid.current !== uid) return;
      workspace.rememberMatches([match]);
      setToast('Match dismissed.');
    } catch (error) {
      if (currentUid.current === uid) setToast(errorText(error, 'Could not dismiss the match.'));
    }
  }

  async function markRead(ids: string[]) {
    try {
      const firestore = await import('./services/firestoreSync.ts');
      await firestore.markNotificationsReadInFirestore(ids);
    } catch {
      if (currentUid.current === uid) setToast('Could not update notifications.');
    }
  }

  const unreadCount = notifications.filter((item) => !item.read).length;
  const profile: UserProfile = {
    uid, displayName: user?.displayName || 'Foundly member', email: user?.email || undefined,
    photoURL: user?.photoURL || undefined, language: lang, karma: 0, itemsReturned: 0,
    trustScore: 100, badges: [], isAdmin, createdAt: user?.metadata.creationTime || '',
  };
  const nav: Array<{ view: 'cases' | 'browse' | 'impact' | 'points' | 'admin'; label: string }> = [
    { view: 'cases', label: t(lang, 'navCases') },
    { view: 'browse', label: t(lang, 'navBrowse') },
    { view: 'impact', label: t(lang, 'navImpact') },
    { view: 'points', label: t(lang, 'navPoints') },
  ];
  if (isAdmin) nav.push({ view: 'admin', label: t(lang, 'navAdmin') });

  function renderSignInGate(title: string) {
    return (
      <div className="mx-auto max-w-lg px-5 py-20 text-center space-y-5">
        <Lock aria-hidden="true" className="mx-auto h-8 w-8 text-amber-600 dark:text-amber-400" />
        <h1 className="font-display text-2xl font-bold">{title}</h1>
        <button type="button" onClick={() => void signIn()} className={primaryButton}>Sign in with Google</button>
      </div>
    );
  }

  function renderMissing(record: string) {
    return (
      <div className="mx-auto max-w-lg px-5 py-20 text-center space-y-5">
        <h1 className="font-display text-2xl font-bold">{record} unavailable</h1>
        <p>The record may have been removed or may belong to another account.</p>
        <button type="button" className={primaryButton} onClick={() => navigate({ view: 'browse' })}>
          Browse listings
        </button>
      </div>
    );
  }

  const loading = <p role="status" className="p-6">Loading…</p>;
  const signedIn = (title: string, content: ReactNode) =>
    !authReady ? loading : user ? content : renderSignInGate(title);

  function renderPage() {
    switch (route.view) {
      case 'landing':
        return <LandingView
          lang={lang} cases={workspace.publicCases} matches={matches} loading={workspace.loadingPublic}
          onStartReport={(type) => navigate({ view: 'report', type })}
          onStartJudgeMode={() => setJudgeModeOpen(true)}
          onOpenCase={(id) => navigate({ view: 'case_detail', caseId: id })}
          onNavigate={(view) => navigate({ view })}
          onOpenPrivacy={() => setPrivacyOpen(true)}
        />;
      case 'report':
        return signedIn('Sign in to file a report', <ReportWizard
          key={uid + ':' + route.type} initialType={route.type} lang={lang} collectionPoints={points}
          onCancel={() => navigate({ view: 'cases' })}
          onSubmitComplete={(item) => {
            if (currentUid.current !== item.ownerUid) return;
            workspace.rememberCase(item);
            if (window.location.pathname === path) navigate({ view: 'case_detail', caseId: item.id });
            setToast('Report saved. Foundly checks it against eligible reports.');
          }}
        />);
      case 'cases':
        return signedIn('Sign in to view your cases', <MyCasesKanban
          cases={workspace.myCases} matches={matches} currentUserUid={uid}
          onOpenCase={(id) => navigate({ view: 'case_detail', caseId: id })}
          onNewReport={(type) => navigate({ view: 'report', type })}
        />);
      case 'case_detail':
        if (!activeCase) return !authReady || lookup?.key !== caseKey ? loading : renderMissing('Report');
        return <CaseDetailView
          key={caseKey} caseFile={activeCase} currentUid={uid} lang={lang} allCases={cases} matches={matches}
          logs={notebook?.key === caseKey ? notebook.steps : []}
          handoff={handoffs.find((item) => item.lostCaseId === activeCase.id || item.foundCaseId === activeCase.id)}
          onBack={() => navigate({ view: user ? 'cases' : 'browse' })}
          onRunStakeoutScan={scanCase}
          onStartVerification={(match) => navigate({ view: 'verify', matchId: match.id })}
          onRejectMatch={(id) => void dismissMatch(id)}
          onOpenHandoff={(id) => navigate({ view: 'handoff', handoffId: id })}
        />;
      case 'verify': {
        const match = matches.find((item) => item.id === route.matchId);
        return signedIn('Sign in to verify ownership', <VerificationView
          key={uid + ':' + route.matchId} matchId={route.matchId}
          onBack={() => navigate(match ? { view: 'case_detail', caseId: match.lostCaseId } : { view: 'cases' })}
          onVerificationPassed={(handoff) => {
            if (currentUid.current !== uid || window.location.pathname !== path) return;
            navigate({ view: 'handoff', handoffId: handoff.id });
          }}
        />);
      }
      case 'handoff': {
        const summary = handoffs.find((item) => item.id === route.handoffId);
        return signedIn('Sign in to access your handoff', <HandoffView
          key={uid + ':' + route.handoffId} handoffId={route.handoffId} currentUid={uid}
          summary={summary} points={points}
          onBack={() => navigate({ view: 'cases' })}
        />);
      }
      case 'browse':
        return <BrowseGalleryView cases={workspace.publicCases}
          onOpenCase={(id) => navigate({ view: 'case_detail', caseId: id })} />;
      case 'impact':
        return <ImpactDashboardView cases={workspace.publicCases}
          preventionTips={preventionTips} canRequestTips={Boolean(user?.emailVerified)}
          onUpdateTips={(tips) => {
            if (currentUid.current === uid) setPreventionTips(tips);
          }} />;
      case 'points':
        return <CollectionPointsView points={points} isAdmin={isAdmin}
          onAddPoint={async (point) => {
            const firestore = await import('./services/firestoreSync.ts');
            await firestore.saveCollectionPointToFirestore(point);
            if (currentUid.current !== uid) return;
            workspace.setPoints((items) => mergeById(items, [point]));
            setToast('Collection point added.');
          }} />;
      case 'admin':
        return <AdminPanelView isAdmin={isAdmin} isSignedIn={Boolean(user)}
          cases={workspace.publicCases} auditLogs={isAdmin ? auditLogs : []}
          handoffReviews={isAdmin ? handoffReviews : []}
          onRefreshHandoffs={async () => {
            const { handoffs: records } = await agentApi.getHandoffsForReview();
            if (currentUid.current === uid) setHandoffReviews(records);
          }}
          onResolveHandoff={async (id, disposition) => {
            await agentApi.resolveHandoff(id, disposition);
            if (currentUid.current === uid) {
              setHandoffReviews((items) => items.filter((item) => item.id !== id));
              setToast('Staff resolution saved.');
            }
          }}
          onSignIn={() => void signIn()} onReturnHome={() => navigate({ view: 'landing' })}
          onArchiveCase={async (id) => {
            try {
              const { case: item } = await agentApi.archiveCase(id);
              if (currentUid.current !== uid) return;
              workspace.rememberCase(item);
              setToast('Report archived.');
              const { auditLogs: records } = await agentApi.getAdminAuditLogs();
              if (currentUid.current === uid) setAuditLogs(records);
            } catch (error) {
              if (currentUid.current === uid) setToast(errorText(error, 'Could not update the report.'));
            }
          }}
          onOpenCase={(id) => navigate({ view: 'case_detail', caseId: id })} />;
    }
  }

  const navigationButtons = nav.map((item) => (
    <button key={item.view} type="button" onClick={() => navigate({ view: item.view })} lang={lang}
      aria-current={route.view === item.view ? 'page' : undefined}
      className={'whitespace-nowrap border-b-2 px-1 py-1 ' + (route.view === item.view
        ? 'border-amber-500 font-semibold' : 'border-transparent hover:border-slate-500')}>
      {item.label}
    </button>
  ));

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1020] text-slate-900 dark:text-slate-100 noir-grain flex flex-col">
      <a href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded focus:bg-amber-400 focus:p-3 focus:text-slate-950"
        onClick={(event) => { event.preventDefault(); main.current?.focus(); }}>
        Skip to main content
      </a>
      <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B1020]/95 glass-panel">
        <div className="mx-auto max-w-[1440px] min-h-16 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2">
          <button type="button" onClick={() => navigate({ view: 'landing' })} lang={lang}
            className="font-display text-lg sm:text-xl font-bold tracking-tight shrink-0">
            {t(lang, 'brand')}
          </button>
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-sm">
            {navigationButtons}
          </nav>
          <div className="flex items-center gap-2 sm:gap-3">
            <button type="button" onClick={() => navigate({ view: 'report', type: 'lost' })}
              lang={lang} className={primaryButton + ' inline-flex items-center gap-1 px-2 sm:px-4 text-xs'}>
              <Plus aria-hidden="true" className="h-4 w-4 hidden sm:block" />{t(lang, 'reportItem')}
            </button>
            <button type="button" className={compactButton + ' relative'} onClick={() => setDrawerOpen(true)}
              aria-label={unreadCount ? 'Open profile, notifications, and settings (' + unreadCount + ' unread)' : 'Open profile, notifications, and settings'}
              aria-haspopup="dialog">
              <Bell aria-hidden="true" className="h-4 w-4" />
              {unreadCount > 0 && <span aria-hidden="true" className="absolute -top-1 -right-1 min-w-4 rounded-full bg-amber-500 text-xs text-slate-950">{unreadCount}</span>}
            </button>
            <button type="button" className={compactButton + ' md:hidden'}
              aria-label="Toggle navigation menu" aria-expanded={mobileNavOpen} aria-controls="mobile-navigation"
              onClick={() => setMobileNavOpen((open) => !open)}>
              {mobileNavOpen ? <X aria-hidden="true" className="h-4 w-4" /> : <Menu aria-hidden="true" className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <nav id="mobile-navigation" aria-label="Mobile navigation" hidden={!mobileNavOpen}
          className="md:hidden border-t border-slate-200 dark:border-slate-700 px-3 py-2 text-sm space-x-2">
          {navigationButtons}
        </nav>
      </header>

      <main id="main-content" tabIndex={-1} ref={main} className="flex-1 scroll-mt-20">
        {workspace.publicError && <p role="status" className="px-5 py-2">Some public data could not be loaded.</p>}
        {uid && workspace.accountError && <p role="status" className="px-5 py-2">Some workspace data could not be synchronized.</p>}
        <Suspense fallback={loading}>{renderPage()}</Suspense>
      </main>

      <Suspense fallback={null}>
        {judgeModeOpen && <JudgeModeOverlay soundEnabled={soundEnabled} onClose={() => setJudgeModeOpen(false)}
          onInspectRealCase={(id) => navigate(workspace.publicCases.some((item) => item.id === id)
            ? { view: 'case_detail', caseId: id } : { view: 'browse' })} />}
        {drawerOpen && <WorkspaceDrawer
          open onClose={() => setDrawerOpen(false)} firebaseUser={user} profile={profile}
          notifications={notifications} darkMode={darkMode} soundEnabled={soundEnabled} lang={lang}
          onToggleDarkMode={() => setDarkMode((value) => !value)}
          onToggleSound={() => setSoundEnabled((value) => !value)} onChangeLang={setLang}
          onSignIn={() => void signIn()} onSignOut={() => void signOut()}
          onSelectNotification={(item) => {
            if (!item.read) void markRead([item.id]);
            setDrawerOpen(false);
            if (item.handoffId) navigate({ view: 'handoff', handoffId: item.handoffId });
            else if (item.caseId) navigate({ view: 'case_detail', caseId: item.caseId });
          }}
          onMarkAllRead={() => void markRead(notifications.filter((item) => !item.read).map((item) => item.id))}
        />}
        {privacyOpen && <PrivacyPolicyModal open onClose={() => setPrivacyOpen(false)} />}
      </Suspense>

      <div role="status" aria-live="polite"
        className={toast ? 'fixed bottom-5 right-5 z-50 max-w-sm rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl' : 'sr-only'}>
        {toast}
      </div>
      <OfflineBanner />
    </div>
  );
}
