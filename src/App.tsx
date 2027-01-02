import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { createInitialLedgerState } from './ledger/seed';
import { computeBalances, formatINR } from './ledger/engine';
import {
  addDaysIso,
  buildInterestReminderDraft,
  buildInterestReminders,
  formatReminderTiming,
  getEffectiveTodayIso,
  loadReminderPrefs,
  saveReminderPrefs,
  shouldSendBrowserNotification,
  type MonthlyReminderAlert,
  type ReminderPrefs,
} from './ledger/reminders';
import { generateDueInterestMemos } from './ledger/upgrades';
import { LedgerState, VoucherDraft } from './ledger/types';
import type { LinkedSheetMeta } from './services/sheetsSync';
import { auth } from './services/firebase';
import {
  clearCloudCache,
  fetchCloudWorkspaceMeta,
  isStarterUntouchedState,
  pullLedgerFromCloud,
  pushLedgerToCloud,
} from './services/cloudSync';
import type { CloudSyncStatus } from './components/SheetsSyncModal';
import { CommandCentre, subtleButton } from './components/CommandCentre';
import { Mark, type MarkName } from './components/Mark';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { OnboardingFlow } from './components/OnboardingFlow';
import { ProfileSheet } from './components/ProfileSheet';
import { ShareSnapshotSheet } from './components/ShareSnapshotSheet';
import { FluxDrawer } from './components/FluxDrawer';
import { RemindersDrawer } from './components/RemindersDrawer';
import { Avatar, ToastProvider, ViewSkeleton } from './components/ui';
import { getSyncFreshness } from './ledger/extras';
import { trackEvent } from './lib/analytics';
import { getCopy } from './lib/i18n';
import { PAGE_TRANSITION, SPRINGS, triggerHaptic } from './lib/motion';
import { ThemeProvider, useTheme } from './theme/ThemeProvider';

type TabKey = 'overview' | 'entry' | 'dashboard' | 'parties' | 'operations' | 'lab3d' | 'vault';

const EntryView = lazy(() => import('./components/EntryView').then(m => ({ default: m.EntryView })));
const DashboardView = lazy(() => import('./components/DashboardView').then(m => ({ default: m.DashboardView })));
const PartiesView = lazy(() => import('./components/PartiesView').then(m => ({ default: m.PartiesView })));
const OperationsView = lazy(() => import('./components/OperationsView').then(m => ({ default: m.OperationsView })));
const MotionLabView = lazy(() => import('./components/MotionLabView').then(m => ({ default: m.MotionLabView })));
const ScriptVaultView = lazy(() => import('./components/ScriptVaultView').then(m => ({ default: m.ScriptVaultView })));
const SheetsSyncModal = lazy(() => import('./components/SheetsSyncModal').then(m => ({ default: m.SheetsSyncModal })));

const STORAGE_KEY = 'khataledger_state_v3';
const SHEET_META_KEY = 'khataledger_sheet_meta_v1';
const PRIVACY_KEY = 'rta_privacy_mode_v1';
const CLOUD_PREF_KEY = 'rta_cloud_autosync_v1';

function isValidLedgerState(value: unknown): value is LedgerState {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<LedgerState>;
  return (
    Array.isArray(s.journal) &&
    Array.isArray(s.parties) &&
    Array.isArray(s.vouchers) &&
    Array.isArray(s.pendingTransfers) &&
    Array.isArray(s.reconciliations) &&
    Array.isArray(s.unreconciled) &&
    Array.isArray(s.futureMemos) &&
    Array.isArray(s.corrections) &&
    Array.isArray(s.auditLog) &&
    Array.isArray(s.postedIdempotencyKeys) &&
    Boolean(s.controls && typeof s.controls === 'object')
  );
}

function loadInitialState(): LedgerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidLedgerState(parsed)) {
        const isUnmodifiedStarter =
          isStarterUntouchedState(parsed) &&
          parsed.auditLog.length === 1 &&
          parsed.auditLog[0]?.action === 'SETUP_OPENING_BALANCE' &&
          parsed.promptLog.length === 0 &&
          parsed.futureMemos.every((m) => m.status === 'MEMO_ONLY') &&
          !parsed.parties.some((p) => Boolean(p.phone));
        if (isUnmodifiedStarter) {
          return createInitialLedgerState();
        }
        return parsed;
      }
    }
  } catch {
    // Fall back to opening balance seed if storage is unavailable or corrupt
  }
  return createInitialLedgerState();
}

class WorkspaceErrorBoundary extends Component<
  { children: ReactNode; onRecover: () => void },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(err: unknown) {
    console.error('Workspace render error:', err);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="mx-auto max-w-lg rounded-2xl border border-signal-line bg-signal-panel p-6 text-signal-ink">
          <h2 className="font-display text-xl font-semibold">Something interrupted this view</h2>
          <p className="mt-2 text-sm text-signal-muted">
            Your saved ledger data is untouched. Try returning to the overview or reload the page.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onRecover();
              }}
              className="min-h-11 rounded-xl bg-signal-accent px-4 text-sm font-bold text-signal-action hover:bg-signal-accent-hover"
            >
              Return to Overview
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className={subtleButton}
            >
              Reload app
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function loadLinkedSheetMeta(): LinkedSheetMeta | null {
  try {
    const raw = localStorage.getItem(SHEET_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LinkedSheetMeta;
      if (parsed && typeof parsed.spreadsheetId === 'string') {
        return parsed;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

const NAV_ITEMS: { key: TabKey; label: string; icon: MarkName; group: 'Workspace' | 'Tools' }[] = [
  { key: 'overview', label: 'Overview', icon: 'overview', group: 'Workspace' },
  { key: 'entry', label: 'Transaction entry', icon: 'entry', group: 'Workspace' },
  { key: 'parties', label: 'Parties & ledger', icon: 'parties', group: 'Workspace' },
  { key: 'operations', label: 'Close & rules', icon: 'rules', group: 'Workspace' },
  { key: 'dashboard', label: 'Reports', icon: 'reports', group: 'Workspace' },
  { key: 'lab3d', label: '3D Lab', icon: 'cube3d', group: 'Workspace' },
  { key: 'vault', label: 'Apps Script', icon: 'script', group: 'Tools' },
];

const MOBILE_ITEMS: { key: TabKey; label: string; icon: MarkName; isPrimary?: boolean }[] = [
  { key: 'overview', label: 'Home', icon: 'overview' },
  { key: 'parties', label: 'Parties', icon: 'parties' },
  { key: 'entry', label: 'Entry', icon: 'plus', isPrimary: true },
  { key: 'dashboard', label: 'Reports', icon: 'reports' },
];

function WorkspaceShell() {
  const { themeMode, cycleThemeMode, lang, profile } = useTheme();
  const copy = getCopy(lang);
  const [state, setState] = useState<LedgerState>(() => loadInitialState());
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [menuOpen, setMenuOpen] = useState(false);
  const [showMemos, setShowMemos] = useState(false);
  const [query, setQuery] = useState('');
  const menuButton = useRef<HTMLButtonElement>(null);
  const searchDialog = useRef<HTMLDialogElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const [geminiAvailable, setGeminiAvailable] = useState(false);
  const [preselectVoucherId, setPreselectVoucherId] = useState<string | null>(null);
  const [preloadedDraft, setPreloadedDraft] = useState<VoucherDraft | null>(null);
  const resetDialog = useRef<HTMLDialogElement>(null);
  const resetCancel = useRef<HTMLButtonElement>(null);
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [sheetsVisited, setSheetsVisited] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [fluxOpen, setFluxOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [reminderPrefs, setReminderPrefs] = useState<ReminderPrefs>(() => loadReminderPrefs());
  const [linkedSheet, setLinkedSheet] = useState<LinkedSheetMeta | null>(() => loadLinkedSheetMeta());
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>('local');
  const [cloudExists, setCloudExists] = useState(false);
  const [cloudEnabled, setCloudEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem(CLOUD_PREF_KEY) === '1'; } catch { return false; }
  });
  const [toolsOpen, setToolsOpen] = useState(false);
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const skipNextCloudAutoPush = useRef(false);
  const [privacyMode, setPrivacyMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PRIVACY_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(PRIVACY_KEY, privacyMode ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [privacyMode]);

  useEffect(() => {
    saveReminderPrefs(reminderPrefs);
  }, [reminderPrefs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [state]);

  useEffect(() => {
    try {
      if (linkedSheet) {
        localStorage.setItem(SHEET_META_KEY, JSON.stringify(linkedSheet));
      } else {
        localStorage.removeItem(SHEET_META_KEY);
      }
    } catch {
      // Ignore quota errors
    }
  }, [linkedSheet]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d: { geminiConfigured?: boolean }) => {
        setGeminiAvailable(Boolean(d.geminiConfigured));
      })
      .catch(() => setGeminiAvailable(false));
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (!user) {
        clearCloudCache();
        setCloudEnabled(false);
        setCloudExists(false);
        setCloudStatus('local');
        setCloudError(null);
        setCloudLastSyncedAt(null);
        return;
      }
      setCloudStatus('checking');
      setCloudError(null);
      try {
        const meta = await fetchCloudWorkspaceMeta(user.uid);
        setCloudExists(meta.exists);
        setCloudLastSyncedAt(meta.updatedAtIso);
        setCloudStatus(meta.exists ? 'ready' : 'local');
      } catch (err) {
        setCloudStatus('error');
        setCloudError(err instanceof Error ? err.message : 'Could not check cloud workspace.');
      }
    });
    return unsub;
  }, []);

  const handleCloudPush = useCallback(async (overrideState?: LedgerState, isReset = false): Promise<{ ok: boolean; message: string }> => {
    if (!authUser) {
      return { ok: false, message: 'Sign in with Google first to save to Cloud.' };
    }
    setCloudStatus('syncing');
    setCloudError(null);
    try {
      const res = await pushLedgerToCloud(authUser.uid, overrideState ?? state, linkedSheet, { isReset });
      setCloudExists(true);
      setCloudEnabled(true);
      try { localStorage.setItem(CLOUD_PREF_KEY, '1'); } catch { /* Ignore storage errors */ }
      setCloudLastSyncedAt(res.syncedAt);
      setCloudStatus('synced');
      return {
        ok: true,
        message: res.writtenDocs === 0
          ? 'Cloud ledger is already up to date.'
          : `Saved ${res.writtenDocs} updated record${res.writtenDocs === 1 ? '' : 's'} to Cloud.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud sync failed.';
      setCloudStatus('error');
      setCloudError(msg);
      return { ok: false, message: msg };
    }
  }, [authUser, linkedSheet, state]);

  const handleCloudPull = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!authUser) {
      return { ok: false, message: 'Sign in with Google first to load from Cloud.' };
    }
    setCloudStatus('syncing');
    setCloudError(null);
    try {
      const res = await pullLedgerFromCloud(authUser.uid, state);
      if (!res) {
        setCloudExists(false);
        setCloudStatus('local');
        return { ok: false, message: 'No cloud ledger found yet. Enable & Save to Cloud first.' };
      }
      skipNextCloudAutoPush.current = true;
      setState(res.state);
      if (res.linkedSheet) setLinkedSheet(res.linkedSheet);
      setCloudExists(true);
      setCloudEnabled(true);
      try { localStorage.setItem(CLOUD_PREF_KEY, '1'); } catch { /* Ignore storage errors */ }
      setCloudLastSyncedAt(new Date().toISOString());
      setCloudStatus('synced');
      return { ok: true, message: res.summary };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load cloud ledger.';
      setCloudStatus('error');
      setCloudError(msg);
      return { ok: false, message: msg };
    }
  }, [authUser, state]);

  useEffect(() => {
    if (!authUser || !cloudEnabled) return;
    if (skipNextCloudAutoPush.current) {
      skipNextCloudAutoPush.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void handleCloudPush();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [authUser, cloudEnabled, state, linkedSheet, handleCloudPush]);

  const balances = useMemo(() => computeBalances(state), [state]);
  const todayIso = useMemo(() => getEffectiveTodayIso(state.controls.openingDate), [state.controls.openingDate]);
  const reminderSummary = useMemo(
    () => buildInterestReminders(state, balances, reminderPrefs, todayIso),
    [state, balances, reminderPrefs, todayIso],
  );
  const syncFreshness = getSyncFreshness(linkedSheet?.lastSyncedAt);
  const syncNeedsAttention = Boolean(linkedSheet && syncFreshness.status !== 'fresh');

  useEffect(() => {
    if (!reminderPrefs.browserNotifications || !reminderPrefs.enabled) return;
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;

    const toNotify = reminderSummary.active.filter((alert) =>
      shouldSendBrowserNotification(alert, reminderPrefs, todayIso),
    );
    if (toNotify.length === 0) return;

    const nextNotified = { ...reminderPrefs.notifiedKeys };
    for (const alert of toNotify) {
      try {
        const timing = formatReminderTiming(alert.daysUntilDue, lang === 'hi');
        const cashLine = alert.cashAfterPayment !== null
          ? ` · Cash after: ${formatINR(alert.cashAfterPayment)}`
          : '';
        new Notification(`${alert.partyName}: ${formatINR(alert.amount)} (${timing})`, {
          body: `Due ${alert.dueDate}${cashLine}. Open ṚTA by KARM to review before posting.`,
          tag: alert.id,
        });
        nextNotified[alert.id] = todayIso;
      } catch {
        // Ignore browser notification errors in restricted iframe/sandbox contexts
      }
    }

    setReminderPrefs((prev) => ({
      ...prev,
      notifiedKeys: { ...prev.notifiedKeys, ...nextNotified },
    }));
  }, [lang, reminderPrefs, reminderSummary.active, todayIso]);
  const navLabel = (key: TabKey) => copy.nav[key];
  const mobileLabel = (key: TabKey) =>
    key === 'overview'
      ? copy.nav.mobileHome
      : key === 'parties'
        ? copy.nav.mobileParties
        : key === 'dashboard'
          ? copy.nav.mobileReports
          : copy.nav.entry;
  const activeLabel = navLabel(activeTab);
  const matchingPages = NAV_ITEMS.filter(item => navLabel(item.key).toLowerCase().includes(query.trim().toLowerCase()) || item.label.toLowerCase().includes(query.trim().toLowerCase()));

  const openSearch = () => {
    setQuery('');
    if (!searchDialog.current?.open) searchDialog.current?.showModal();
    searchInput.current?.focus();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !document.querySelector('[aria-modal="true"], dialog[open]')) {
        event.preventDefault();
        openSearch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('[aria-modal="true"], dialog[open]')) {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

  const navigate = (tab: TabKey, memos = false) => {
    triggerHaptic(8);
    setMenuOpen(false);
    setShowMemos(memos);
    setActiveTab(tab);
    trackEvent('tab_viewed', { tab });
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  };

  const openSheets = () => {
    setMenuOpen(false);
    setSheetsVisited(true);
    setSheetsOpen(true);
  };

  const handleJumpToCorrection = (voucherId: string) => {
    setPreselectVoucherId(voucherId);
    navigate('operations');
  };

  const handlePromoteDraft = (draft: VoucherDraft) => {
    setPreloadedDraft(draft);
    navigate('entry');
  };

  const handleReviewReminder = (alert: MonthlyReminderAlert) => {
    const draft = buildInterestReminderDraft(alert, state, 'PAID_CASH');
    if (draft) handlePromoteDraft(draft);
  };

  const handleSnoozeReminder = (alert: MonthlyReminderAlert) => {
    const until = addDaysIso(todayIso, 1);
    setReminderPrefs((prev) => ({
      ...prev,
      snoozedUntil: { ...prev.snoozedUntil, [alert.id]: until },
    }));
  };

  const handleGenerateNextMemos = (): number => {
    let created = generateDueInterestMemos(state, balances.partyBalances, todayIso);
    if (created.length === 0) {
      const nextAnchors = [...reminderSummary.active, ...reminderSummary.upcoming]
        .map((r) => r.nextCycleDate)
        .filter((d): d is string => Boolean(d))
        .sort();
      const fallbackAnchor = nextAnchors[0] || addDaysIso(todayIso, 32);
      created = generateDueInterestMemos(state, balances.partyBalances, fallbackAnchor);
    }
    if (created.length > 0) {
      setState((prev) => ({
        ...prev,
        futureMemos: [...prev.futureMemos, ...created],
      }));
    }
    return created.length;
  };

  const handleConfirmReset = () => {
    const fresh = createInitialLedgerState();
    skipNextCloudAutoPush.current = true;
    setState(fresh);
    resetDialog.current?.close();
    if (authUser && cloudEnabled) {
      void handleCloudPush(fresh, true);
    }
  };

  const themeLabel =
    themeMode === 'dark'
      ? 'Night'
      : themeMode === 'light'
        ? 'Day'
        : themeMode === 'classic'
          ? 'Classic'
          : 'System';
  const themeIcon: MarkName =
    themeMode === 'dark' ? 'moon' : themeMode === 'light' ? 'sun' : themeMode === 'classic' ? 'classic' : 'theme';

  return (
    <div className={`min-h-dvh bg-signal-base text-signal-ink md:pl-[236px] print:pl-0 ${privacyMode ? 'rta-privacy-active' : ''}`}>
      <a href="#workspace-content" className="sr-only z-50 rounded-xl bg-signal-accent px-4 py-3 text-signal-action focus:not-sr-only focus:fixed focus:left-2 focus:top-2 print:hidden">Skip to content</a>

      <aside id="workspace-nav" className={`${menuOpen ? 'flex' : 'hidden'} fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 max-h-[calc(100dvh-130px)] flex-col overflow-y-auto border-y border-signal-line bg-signal-sidebar/95 backdrop-blur-md px-4 pb-5 md:inset-x-auto md:inset-y-0 md:left-0 md:flex md:max-h-none md:w-[236px] md:border-y-0 md:border-r md:pt-5 print:hidden`}>
        <button type="button" onClick={() => navigate('overview')} className="mb-7 hidden min-h-11 items-center gap-3 px-1 text-left md:flex cursor-pointer">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-signal-accent/45 bg-signal-raised text-signal-accent"><Mark name="brand" className="size-[22px]" /></span>
          <span><span className="block font-display text-[1.42rem] font-bold leading-none tracking-tight">{copy.brandName} <span className="font-body text-sm font-medium text-signal-muted">{lang === 'hi' ? 'ṚTA' : 'ऋत'}</span></span><span className="mt-1 block whitespace-nowrap text-xs leading-5 text-signal-muted">{copy.brandSubtitle}</span></span>
        </button>

        <nav aria-label="Workspace navigation" className="space-y-5">
          <div>
            <p className="mb-2 px-2 pt-2 text-xs font-semibold tracking-wide text-signal-muted">{copy.workspace}</p>
            <div className="space-y-1">
              {NAV_ITEMS.filter(item => item.group === 'Workspace').map(item => {
                const isActive = activeTab === item.key;
                return (
                  <button key={item.key} type="button" aria-current={isActive ? 'page' : undefined} onClick={() => navigate(item.key)} className={`relative flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm font-medium transition-colors cursor-pointer ${isActive ? 'text-signal-accent' : 'text-signal-muted hover:bg-signal-raised hover:text-signal-ink'}`}>
                    {isActive && (
                      <motion.span
                        layoutId="sidebar-active-tab"
                        transition={SPRINGS.tab}
                        className="absolute inset-0 z-0 rounded-xl border border-signal-accent/30 bg-signal-raised"
                      />
                    )}
                    <Mark name={item.icon} className="relative z-10 size-[17px] shrink-0" />
                    <span className="relative z-10">{navLabel(item.key)}</span>
                  </button>
                );
              })}
              <button type="button" onClick={() => { setMenuOpen(false); setFluxOpen(true); }} className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm font-medium text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer">
                <Mark name="flux" className="size-[17px] shrink-0 text-signal-accent" />
                <span>{copy.header.flux}</span>
              </button>
            </div>
          </div>

          <div>
            <button
              type="button"
              aria-expanded={toolsOpen || activeTab === 'vault'}
              onClick={() => setToolsOpen(v => !v)}
              className="flex min-h-10 w-full items-center justify-between rounded-xl px-2 text-xs font-semibold tracking-wide text-signal-muted hover:text-signal-ink cursor-pointer"
            >
              <span>{copy.toolsAndSync}</span>
              <Mark name="chevron" className={`size-3.5 transition-transform ${(toolsOpen || activeTab === 'vault') ? 'rotate-90' : ''}`} />
            </button>
            {(toolsOpen || activeTab === 'vault') && (
              <div className="mt-1 space-y-1">
                {NAV_ITEMS.filter(item => item.group === 'Tools').map(item => (
                  <button key={item.key} type="button" aria-current={activeTab === item.key ? 'page' : undefined} onClick={() => navigate(item.key)} className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-transparent px-2.5 text-left text-sm font-medium text-signal-muted hover:bg-signal-raised hover:text-signal-ink aria-[current=page]:border-signal-accent/30 aria-[current=page]:bg-signal-raised aria-[current=page]:text-signal-accent cursor-pointer">
                    <Mark name={item.icon} className="size-[17px] shrink-0" />{navLabel(item.key)}
                  </button>
                ))}
                <button type="button" onClick={openSheets} className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm font-medium text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"><Mark name="sync" className="size-[17px] shrink-0" /> Cloud &amp; Sheets</button>
                <button type="button" onClick={() => { setMenuOpen(false); setOnboardingOpen(true); }} className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm font-medium text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"><Mark name="assist" className="size-[17px] shrink-0" /> {copy.overview.setupTour}</button>
              </div>
            )}
          </div>
        </nav>

        <div className="mt-auto space-y-2.5 pt-6">
          <button type="button" onClick={cycleThemeMode} className={`${subtleButton} w-full justify-between`}>
            <span className="inline-flex items-center gap-2"><Mark name={themeIcon} className="size-4 text-signal-muted" />Theme</span>
            <span className="text-signal-accent">{themeLabel}</span>
          </button>
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => { setMenuOpen(false); setProfileOpen(true); }}
            className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-signal-line bg-signal-panel p-2.5 text-left hover:bg-signal-raised cursor-pointer"
          >
            <Avatar emoji={profile.avatarEmoji} name={profile.displayName} size="sm" />
            <span className="min-w-0 flex-1 text-sm">
              <span className="block truncate font-semibold text-signal-ink">{profile.displayName}</span>
              <span className="block truncate text-xs text-signal-muted">{authUser?.email || 'Local workspace'}</span>
            </span>
          </button>
        </div>
      </aside>

      <header className="sticky top-0 z-40 flex min-h-[60px] flex-wrap items-center justify-between gap-x-2 border-b border-signal-line bg-signal-base/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:px-6 lg:px-8 print:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={() => navigate('overview')} className="flex min-h-11 items-center gap-2 font-display text-lg font-bold md:hidden cursor-pointer"><Mark name="brand" className="size-5 text-signal-accent" /> {copy.brandName}</button>
          <span className="hidden text-sm text-signal-muted md:inline">{copy.workspace}</span><Mark name="chevron" className="hidden size-3.5 text-signal-muted md:inline" /><span className="hidden text-sm font-semibold md:inline">{activeLabel}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRemindersOpen(true)}
            aria-label={
              reminderSummary.active.length > 0
                ? `${copy.reminders.bellLabel} (${reminderSummary.active.length})`
                : copy.reminders.bellLabel
            }
            className={`${subtleButton} relative min-w-11 max-sm:px-2.5 cursor-pointer`}
          >
            <Mark
              name="bell"
              className={`size-[17px] ${reminderSummary.active.length > 0 ? 'text-signal-amber' : 'text-signal-muted'}`}
            />
            {reminderSummary.active.length > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-signal-amber px-1 font-mono text-xs font-bold leading-5 text-signal-base ring-2 ring-signal-base"
              >
                {reminderSummary.active.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setFluxOpen(true)}
            aria-label="Open Flux assistant"
            className={`${subtleButton} min-w-11 max-sm:px-2.5`}
          >
            <Mark name="flux" className="size-[17px] text-signal-violet" />
            <span className="hidden sm:inline">{copy.header.flux}</span>
          </button>
          <button
            type="button"
            onClick={() => setPrivacyMode((v) => !v)}
            aria-pressed={privacyMode}
            aria-label={privacyMode ? 'Show rupee amounts' : 'Blur rupee amounts for privacy'}
            title={privacyMode ? 'Show amounts' : 'Privacy mode (blur amounts)'}
            className={`${subtleButton} min-w-11 max-[460px]:hidden max-sm:px-2.5`}
          >
            <Mark name={privacyMode ? 'eyeOff' : 'eye'} className={`size-[17px] ${privacyMode ? 'text-signal-accent' : 'text-signal-muted'}`} />
            <span className="hidden lg:inline">{privacyMode ? copy.header.hidden : copy.header.privacy}</span>
          </button>
          <button ref={searchButton} type="button" onClick={openSearch} aria-label="Find a page" aria-keyshortcuts="Control+K Meta+K" className={`${subtleButton} min-w-11 max-[460px]:hidden max-sm:px-2.5`}><Mark name="search" className="size-[17px] text-signal-muted" /><span className="hidden sm:inline">{copy.header.find}</span><kbd className="ml-1 hidden rounded border border-signal-line px-1.5 font-mono text-xs text-signal-muted lg:inline">⌘K</kbd></button>
          <button
            type="button"
            onClick={openSheets}
            aria-label={
              linkedSheet
                ? `Google Sheets: linked sheet details (${syncFreshness.label})`
                : 'Google Sheets & local backup'
            }
            className={`${subtleButton} relative min-w-11 max-sm:px-2.5`}
          >
            <Mark name="sync" className={`size-[17px] ${syncNeedsAttention || cloudStatus === 'error' ? 'text-signal-amber' : 'text-signal-accent'}`} />
            <span className="hidden sm:inline">{cloudStatus === 'syncing' ? copy.header.syncing : cloudStatus === 'synced' ? copy.header.synced : linkedSheet ? copy.header.linked : authUser ? copy.header.cloud : copy.header.local}</span>
            {(syncNeedsAttention || cloudStatus === 'error') && (
              <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-signal-amber ring-2 ring-signal-base" />
            )}
          </button>
          <button
            type="button"
            aria-label="Open profile and theme settings"
            onClick={() => setProfileOpen(true)}
            className="grid size-11 place-items-center rounded-xl border border-signal-line bg-signal-panel hover:bg-signal-raised md:hidden cursor-pointer"
          >
            <Avatar emoji={profile.avatarEmoji} name={profile.displayName} size="sm" />
          </button>
        </div>
      </header>

      <main id="workspace-content" ref={main} tabIndex={-1} className={`mx-auto w-full max-w-[1510px] px-4 outline-none sm:px-6 lg:px-8 print:p-0 ${activeTab === 'entry' ? 'py-3 pb-[calc(4.9rem+env(safe-area-inset-bottom))] md:py-3.5 md:pb-4' : 'py-5 pb-[calc(5.8rem+env(safe-area-inset-bottom))] md:py-6 md:pb-8'}`}>
        <WorkspaceErrorBoundary onRecover={() => navigate('overview')}>
          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeTab}-${showMemos ? 'm' : 'p'}`}
              initial={PAGE_TRANSITION.initial}
              animate={PAGE_TRANSITION.animate}
              exit={PAGE_TRANSITION.exit}
              transition={PAGE_TRANSITION.transition}
            >
              {activeTab === 'overview' && (
                <CommandCentre
                  state={state}
                  balances={balances}
                  linkedSheetTitle={linkedSheet?.title || null}
                  lastSyncedAt={linkedSheet?.lastSyncedAt || cloudLastSyncedAt}
                  cloudSynced={cloudStatus === 'synced'}
                  openEntry={() => navigate('entry')}
                  openParties={() => navigate('parties')}
                  openMemos={() => navigate('parties', true)}
                  openRules={() => navigate('operations')}
                  openReports={() => navigate('dashboard')}
                  onShare={() => setShareOpen(true)}
                  onOpenTour={() => setOnboardingOpen(true)}
                  onOpenFlux={() => setFluxOpen(true)}
                  onOpen3dLab={() => navigate('lab3d')}
                  activeReminders={reminderSummary.active}
                  onOpenReminders={() => setRemindersOpen(true)}
                  onReviewReminder={handleReviewReminder}
                  onSnoozeReminder={handleSnoozeReminder}
                  lang={lang}
                />
              )}
              {activeTab !== 'overview' && (
                <div className="ledger-skin min-w-0">
                  <header className={`flex items-center gap-3 border-b border-signal-line ${activeTab === 'entry' ? 'mb-3 pb-2.5' : 'mb-6 pb-5'}`}>
                    <span className={`grid shrink-0 place-items-center border border-signal-line bg-signal-panel text-signal-accent ${activeTab === 'entry' ? 'size-9 rounded-xl' : 'size-11 rounded-2xl'}`}>
                      <Mark name={NAV_ITEMS.find(item => item.key === activeTab)?.icon ?? 'overview'} />
                    </span>
                    <div className={activeTab === 'entry' ? 'flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5' : 'flex flex-col'}>
                      <p className={`font-semibold text-signal-muted ${activeTab === 'entry' ? 'text-xs' : 'text-sm'}`}>{copy.brandName} · {copy.workspace}</p>
                      <h1 className={`font-display leading-tight tracking-tight ${activeTab === 'entry' ? 'text-xl sm:text-2xl' : 'mt-0.5 text-[clamp(1.65rem,4vw,2.65rem)]'}`}>{activeLabel}</h1>
                    </div>
                  </header>
                  <Suspense fallback={<ViewSkeleton label={`Loading ${activeLabel?.toLowerCase()}…`} />}>
                    {activeTab === 'entry' && (
                      <EntryView
                        state={state}
                        onStateChange={setState}
                        onJumpToCorrection={handleJumpToCorrection}
                        geminiAvailable={geminiAvailable}
                        aiSignedIn={Boolean(authUser)}
                        onOpenAuth={openSheets}
                        preloadedDraft={preloadedDraft}
                        onConsumePreloadedDraft={() => setPreloadedDraft(null)}
                      />
                    )}
                    {activeTab === 'dashboard' && (
                      <DashboardView
                        state={state}
                        onResetLedger={() => { resetDialog.current?.showModal(); resetCancel.current?.focus(); }}
                        onOpenSheetsSync={openSheets}
                        linkedSheetTitle={linkedSheet?.title || null}
                      />
                    )}
                    {activeTab === 'parties' && (
                      <PartiesView
                        key={showMemos ? 'memos' : 'parties'}
                        initialSection={showMemos ? 'memos' : 'parties'}
                        state={state}
                        onStateChange={setState}
                        onPromoteDraft={handlePromoteDraft}
                      />
                    )}
                    {activeTab === 'operations' && (
                      <OperationsView
                        state={state}
                        onStateChange={setState}
                        preselectVoucherId={preselectVoucherId}
                        onClearPreselect={() => setPreselectVoucherId(null)}
                      />
                    )}
                    {activeTab === 'lab3d' && (
                      <MotionLabView
                        balances={balances}
                        onOpenOverview={() => navigate('overview')}
                      />
                    )}
                    {activeTab === 'vault' && <ScriptVaultView />}
                  </Suspense>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </WorkspaceErrorBoundary>
      </main>

      {/* Floating glass animated mobile bottom tab bar (compact, safe-area aware) */}
      <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-40 grid min-h-16 grid-cols-5 items-center border-t border-signal-line bg-signal-sidebar/92 backdrop-blur-lg pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
        {MOBILE_ITEMS.map(item => {
          const isActive = activeTab === item.key;
          if (item.isPrimary) {
            return (
              <button
                type="button"
                key={item.key}
                aria-current={isActive ? 'page' : undefined}
                aria-label="New transaction entry"
                onClick={() => navigate(item.key)}
                className="flex h-16 items-center justify-center cursor-pointer"
              >
                <span className="grid size-11 place-items-center rounded-2xl bg-signal-accent text-signal-action shadow-lg transition-transform motion-safe:active:scale-95">
                  <Mark name={item.icon} className="size-5" />
                </span>
              </button>
            );
          }
          return (
            <button
              type="button"
              key={item.key}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => navigate(item.key)}
              className={`relative flex h-16 min-w-0 flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors cursor-pointer ${isActive ? 'text-signal-accent' : 'text-signal-muted'}`}
            >
              {isActive && (
                <motion.span
                  layoutId="mobile-active-tab"
                  transition={SPRINGS.tab}
                  className="absolute inset-x-1.5 inset-y-1.5 z-0 rounded-xl border border-signal-accent/25 bg-signal-raised"
                />
              )}
              <Mark name={item.icon} className="relative z-10 size-[19px]" />
              <span className="relative z-10">{mobileLabel(item.key)}</span>
            </button>
          );
        })}
        <button ref={menuButton} type="button" aria-controls="workspace-nav" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)} className={`flex h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold cursor-pointer ${menuOpen ? 'bg-signal-raised text-signal-accent' : 'text-signal-muted'}`}>
          <Mark name={menuOpen ? 'close' : 'menu'} className="size-[19px]" />
          <span>{copy.nav.mobileMore}</span>
        </button>
      </nav>

      <dialog ref={searchDialog} aria-labelledby="find-page-title" onClick={(e) => { if (e.target === searchDialog.current) searchDialog.current?.close(); }} onClose={() => { if (!main.current?.contains(document.activeElement) && document.activeElement === document.body) searchButton.current?.focus(); }} className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-signal-line bg-signal-panel p-5 text-signal-ink backdrop:bg-signal-base/80">
        <div className="flex items-center justify-between gap-3"><h2 id="find-page-title" className="text-xl font-semibold">Find a page</h2><button type="button" aria-label="Close page search" onClick={() => searchDialog.current?.close()} className={`${subtleButton} min-w-11`}><Mark name="close" /></button></div>
        <form onSubmit={(event) => { event.preventDefault(); if (matchingPages.length) { searchDialog.current?.close(); navigate(matchingPages[0].key); } }}>
          <input ref={searchInput} aria-label="Filter workspace pages" placeholder="Search workspace pages…" value={query} onChange={event => setQuery(event.target.value)} className="my-3 min-h-11 w-full rounded-xl border border-signal-line bg-signal-base px-3 text-sm placeholder:text-signal-muted" />
          {matchingPages.map(item => <button type="button" key={item.key} onClick={() => { searchDialog.current?.close(); navigate(item.key); }} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-left text-sm hover:bg-signal-raised cursor-pointer"><Mark name={item.icon} className="size-[17px] text-signal-accent" />{item.label}</button>)}
          {!matchingPages.length && <p role="status" className="p-2 text-sm text-signal-muted">No matching pages. Try a different search.</p>}
        </form>
      </dialog>

      <OnboardingFlow
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
        balances={balances}
        onOpenSheets={openSheets}
      />

      <ProfileSheet
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        userEmail={authUser?.email || null}
        privacyMode={privacyMode}
        onTogglePrivacy={() => setPrivacyMode((v) => !v)}
        onOpenOnboarding={() => setOnboardingOpen(true)}
        onOpenSheets={openSheets}
      />

      <ShareSnapshotSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        balances={balances}
        asOfDate={state.controls.openingDate}
      />

      <FluxDrawer
        open={fluxOpen}
        onClose={() => setFluxOpen(false)}
        state={state}
        balances={balances}
        onNavigate={(target) => {
          if (target === 'memos') navigate('parties', true);
          else if (target === 'reports') navigate('dashboard');
          else navigate(target);
        }}
      />

      <RemindersDrawer
        open={remindersOpen}
        onClose={() => setRemindersOpen(false)}
        state={state}
        balances={balances}
        todayIso={todayIso}
        prefs={reminderPrefs}
        active={reminderSummary.active}
        upcoming={reminderSummary.upcoming}
        hiddenCount={reminderSummary.hiddenCount}
        onUpdatePrefs={setReminderPrefs}
        onReviewDraft={handlePromoteDraft}
        onOpenMemos={() => navigate('parties', true)}
        onGenerateNextMemos={handleGenerateNextMemos}
      />

      {sheetsVisited && <Suspense fallback={<p role="status" className="fixed bottom-4 right-4 z-50 rounded-xl border border-signal-line bg-signal-panel p-3 text-sm">Loading Google Sheets…</p>}>
        <SheetsSyncModal
          open={sheetsOpen}
          onClose={() => setSheetsOpen(false)}
          state={state}
          onReplaceState={setState}
          linkedSheet={linkedSheet}
          onLinkedSheetChange={setLinkedSheet}
          cloudStatus={cloudStatus}
          cloudLastSyncedAt={cloudLastSyncedAt}
          cloudExists={cloudExists}
          cloudError={cloudError}
          onCloudPush={() => handleCloudPush()}
          onCloudPull={handleCloudPull}
        />
      </Suspense>}

      <dialog
        ref={resetDialog}
        aria-labelledby="reset-dialog-title"
        onClick={(e) => { if (e.target === resetDialog.current) resetDialog.current?.close(); }}
        className="ledger-skin m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-signal-line bg-signal-panel p-5 text-signal-ink shadow-2xl shadow-black/70 backdrop:bg-signal-base/85"
      >
        <h2 id="reset-dialog-title" className="text-base font-semibold text-slate-900">
          Reset Ledger to Opening Balance?
        </h2>
        <p className="text-sm text-slate-600 mt-2">
          This clears local entries and restores the verified 2027-01-01 opening balance (Net excl. interest ₹1,41,400 · Incl. tracked interest ₹1,58,400).
        </p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            ref={resetCancel}
            type="button"
            onClick={() => resetDialog.current?.close()}
            className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmReset}
            className="min-h-11 px-4 py-2 rounded-xl bg-red-700 text-white text-sm font-semibold hover:bg-red-800 cursor-pointer"
          >
            Reset Ledger
          </button>
        </div>
      </dialog>

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell />
        </ToastProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}
