import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { createInitialLedgerState } from './ledger/seed';
import { computeBalances } from './ledger/engine';
import { LedgerState, VoucherDraft } from './ledger/types';
import type { LinkedSheetMeta } from './services/sheetsSync';
import { CommandCentre, subtleButton } from './components/CommandCentre';
import { Mark, type MarkName } from './components/Mark';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { getSyncFreshness } from './ledger/extras';

type TabKey = 'overview' | 'entry' | 'dashboard' | 'parties' | 'operations' | 'vault';

const EntryView = lazy(() => import('./components/EntryView').then(m => ({ default: m.EntryView })));
const DashboardView = lazy(() => import('./components/DashboardView').then(m => ({ default: m.DashboardView })));
const PartiesView = lazy(() => import('./components/PartiesView').then(m => ({ default: m.PartiesView })));
const OperationsView = lazy(() => import('./components/OperationsView').then(m => ({ default: m.OperationsView })));
const ScriptVaultView = lazy(() => import('./components/ScriptVaultView').then(m => ({ default: m.ScriptVaultView })));
const SheetsSyncModal = lazy(() => import('./components/SheetsSyncModal').then(m => ({ default: m.SheetsSyncModal })));

const STORAGE_KEY = 'khataledger_state_v1';
const SHEET_META_KEY = 'khataledger_sheet_meta_v1';
const PRIVACY_KEY = 'rta_privacy_mode_v1';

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
              className="min-h-11 rounded-lg bg-signal-accent px-4 text-sm font-bold text-signal-action hover:bg-signal-accent-hover"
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
  { key: 'vault', label: 'Apps Script', icon: 'script', group: 'Tools' },
];

const MOBILE_ITEMS: { key: TabKey; label: string; icon: MarkName }[] = [
  { key: 'entry', label: 'Entry', icon: 'entry' },
  { key: 'overview', label: 'Dashboard', icon: 'overview' },
  { key: 'parties', label: 'Parties', icon: 'parties' },
  { key: 'operations', label: 'Close', icon: 'rules' },
];

export default function App() {
  const [state, setState] = useState<LedgerState>(() => loadInitialState());
  const [activeTab, setActiveTab] = useState<TabKey>('entry');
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
  const [dayMode, setDayMode] = useState(() => {
    try { return localStorage.getItem('rta_theme') === 'day'; } catch { return false; }
  });
  const [linkedSheet, setLinkedSheet] = useState<LinkedSheetMeta | null>(() => loadLinkedSheetMeta());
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
    try { localStorage.setItem('rta_theme', dayMode ? 'day' : 'night'); } catch { /* The current theme still applies. */ }
  }, [dayMode]);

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

  const balances = computeBalances(state);
  const syncFreshness = getSyncFreshness(linkedSheet?.lastSyncedAt);
  const syncNeedsAttention = Boolean(linkedSheet && syncFreshness.status !== 'fresh');
  const activeLabel = NAV_ITEMS.find(item => item.key === activeTab)?.label;
  const matchingPages = NAV_ITEMS.filter(item => item.label.toLowerCase().includes(query.trim().toLowerCase()));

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
    setMenuOpen(false);
    setShowMemos(memos);
    setActiveTab(tab);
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

  const handleConfirmReset = () => {
    const fresh = createInitialLedgerState();
    setState(fresh);
    resetDialog.current?.close();
  };

  return (
    <div className={`min-h-dvh bg-signal-base text-signal-ink md:pl-[218px] ${dayMode ? 'ledger-day' : ''} ${privacyMode ? 'rta-privacy-active' : ''}`}>
      <a href="#workspace-content" className="sr-only z-50 rounded bg-signal-accent px-4 py-3 text-signal-action focus:not-sr-only focus:fixed focus:left-2 focus:top-2">Skip to content</a>
      <aside id="workspace-nav" className={`${menuOpen ? 'flex' : 'hidden'} fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 max-h-[calc(100dvh-130px)] flex-col overflow-y-auto border-y border-signal-line bg-signal-sidebar px-4 pb-5 md:inset-x-auto md:inset-y-0 md:left-0 md:flex md:max-h-none md:w-[218px] md:border-y-0 md:border-r md:pt-5`}>
        <button type="button" onClick={() => navigate('overview')} className="mb-7 hidden min-h-11 items-center gap-3 px-1 text-left md:flex">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-signal-accent/45 bg-signal-raised text-signal-accent"><Mark name="brand" className="size-[22px]" /></span>
          <span><span className="block font-display text-[1.42rem] leading-none tracking-tight">ṚTA <span className="font-body text-sm font-semibold text-signal-muted">by KARM</span></span><span className="mt-1 block whitespace-nowrap text-xs leading-5 text-signal-muted">Finance workspace</span></span>
        </button>
        <nav aria-label="Workspace navigation" className="space-y-6">
          {(['Workspace', 'Tools'] as const).map(group => (
            <div key={group}>
              <p className="mb-2 px-2 pt-2 text-sm font-semibold text-signal-muted">{group}</p>
              <div className="space-y-1">
                {NAV_ITEMS.filter(item => item.group === group).map(item => (
                  <button key={item.key} type="button" aria-current={activeTab === item.key ? 'page' : undefined} onClick={() => navigate(item.key)} className="flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 text-left text-sm font-medium text-signal-muted hover:bg-signal-raised hover:text-signal-ink aria-[current=page]:border-signal-accent/30 aria-[current=page]:bg-signal-raised aria-[current=page]:text-signal-accent">
                    <Mark name={item.icon} className="size-[17px] shrink-0" />{item.label}
                  </button>
                ))}
                {group === 'Tools' && <button type="button" onClick={openSheets} className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-signal-muted hover:bg-signal-raised hover:text-signal-ink"><Mark name="sync" className="size-[17px] shrink-0" /> Google Sheets</button>}
              </div>
            </div>
          ))}
        </nav>
        <div className="mt-auto space-y-3 pt-6">
          <button type="button" aria-pressed={dayMode} onClick={() => setDayMode(!dayMode)} className={`${subtleButton} w-full`}>Day mode <span aria-hidden="true" className="text-signal-muted">{dayMode ? 'On' : 'Off'}</span></button>
          <PWAInstallButton compact />
          <div className="hidden items-center gap-3 rounded-xl border border-signal-line bg-signal-panel p-3 md:flex">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-signal-raised font-display text-signal-accent">K</span><span className="min-w-0 text-sm"><span className="block font-semibold">Karm Enterprises</span><span className="block text-signal-muted">Local workspace</span></span>
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-40 flex min-h-[64px] flex-wrap items-center justify-between gap-x-2 border-b border-signal-line bg-signal-base/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={() => navigate('entry')} className="flex min-h-12 items-center gap-2 font-display text-lg md:hidden"><Mark name="brand" className="size-5 text-signal-brass" /> ṚTA <span className="font-body text-sm text-signal-muted">by KARM</span></button>
          <span className="hidden text-sm text-signal-muted md:inline">Workspace</span><Mark name="chevron" className="hidden size-3.5 text-signal-muted md:inline" /><span className="hidden text-sm font-semibold md:inline">{activeLabel}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPrivacyMode((v) => !v)}
            aria-pressed={privacyMode}
            aria-label={privacyMode ? 'Show rupee amounts' : 'Blur rupee amounts for privacy'}
            title={privacyMode ? 'Show amounts' : 'Privacy mode (blur amounts)'}
            className={`${subtleButton} min-w-11 max-sm:px-2.5`}
          >
            <Mark name={privacyMode ? 'eyeOff' : 'eye'} className={`size-[17px] ${privacyMode ? 'text-signal-accent' : 'text-signal-muted'}`} />
            <span className="hidden lg:inline">{privacyMode ? 'Hidden' : 'Privacy'}</span>
          </button>
          <button ref={searchButton} type="button" onClick={openSearch} aria-label="Find a page" aria-keyshortcuts="Control+K Meta+K" className={`${subtleButton} min-w-11 max-sm:px-2.5`}><Mark name="search" className="size-[17px] text-signal-muted" /><span className="hidden sm:inline">Find a page</span><kbd className="ml-2 hidden rounded border border-signal-line px-1.5 font-mono text-xs text-signal-muted lg:inline">⌘ K</kbd></button>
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
            <Mark name="sync" className={`size-[17px] ${syncNeedsAttention ? 'text-signal-amber' : 'text-signal-cyan'}`} />
            <span className="hidden sm:inline">{linkedSheet ? 'Sheet linked' : 'Local ledger'}</span>
            {syncNeedsAttention && (
              <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-signal-amber ring-2 ring-signal-base" />
            )}
          </button>
        </div>
      </header>

      <main id="workspace-content" ref={main} tabIndex={-1} className="mx-auto w-full max-w-[1510px] px-4 py-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] outline-none sm:px-6 md:pb-8 lg:px-8">
        <WorkspaceErrorBoundary onRecover={() => navigate('overview')}>
        {activeTab === 'overview' && <CommandCentre state={state} balances={balances} linkedSheetTitle={linkedSheet?.title || null} lastSyncedAt={linkedSheet?.lastSyncedAt || null} openEntry={() => navigate('entry')} openParties={() => navigate('parties')} openMemos={() => navigate('parties', true)} openRules={() => navigate('operations')} openReports={() => navigate('dashboard')} />}
        {activeTab !== 'overview' && <div className="ledger-skin min-w-0">
        <header className="mb-6 flex items-center gap-3 border-b border-signal-line pb-5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-signal-line bg-signal-panel text-signal-accent"><Mark name={NAV_ITEMS.find(item => item.key === activeTab)?.icon ?? 'overview'} /></span>
          <div><p className="text-sm font-semibold text-signal-muted">Finance workspace</p><h1 className="mt-0.5 font-display text-[clamp(1.65rem,4vw,2.65rem)] leading-tight tracking-tight">{activeLabel}</h1></div>
        </header>
        <Suspense fallback={<p role="status" className="p-3 text-sm text-signal-muted">Loading {activeLabel?.toLowerCase()}…</p>}>
        {activeTab === 'entry' && (
          <EntryView
            state={state}
            onStateChange={setState}
            onJumpToCorrection={handleJumpToCorrection}
            geminiAvailable={geminiAvailable}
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
        {activeTab === 'vault' && <ScriptVaultView />}
        </Suspense>
        </div>}
        </WorkspaceErrorBoundary>
      </main>
      <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-signal-line bg-signal-sidebar pb-[env(safe-area-inset-bottom)] md:hidden">
        {MOBILE_ITEMS.map(item => (
          <button type="button" key={item.key} aria-current={activeTab === item.key ? 'page' : undefined} onClick={() => navigate(item.key)} className="flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 text-sm font-medium text-signal-muted aria-[current=page]:bg-signal-raised aria-[current=page]:text-signal-accent">
            <Mark name={item.icon} className="size-[18px]" />{item.label}
          </button>
        ))}
        <button ref={menuButton} type="button" aria-controls="workspace-nav" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)} className="flex min-h-16 flex-col items-center justify-center gap-1 text-sm font-medium text-signal-muted aria-expanded:bg-signal-raised aria-expanded:text-signal-accent"><Mark name={menuOpen ? 'close' : 'menu'} className="size-[18px]" />More</button>
      </nav>

      <dialog ref={searchDialog} aria-labelledby="find-page-title" onClick={(e) => { if (e.target === searchDialog.current) searchDialog.current?.close(); }} onClose={() => { if (!main.current?.contains(document.activeElement) && document.activeElement === document.body) searchButton.current?.focus(); }} className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-signal-line bg-signal-panel p-4 text-signal-ink backdrop:bg-signal-base/80">
        <div className="flex items-center justify-between gap-3"><h2 id="find-page-title" className="text-xl font-semibold">Find a page</h2><button type="button" aria-label="Close page search" onClick={() => searchDialog.current?.close()} className={`${subtleButton} min-w-11`}><Mark name="close" /></button></div>
        <form onSubmit={(event) => { event.preventDefault(); if (matchingPages.length) { searchDialog.current?.close(); navigate(matchingPages[0].key); } }}>
          <input ref={searchInput} aria-label="Filter workspace pages" placeholder="Search workspace pages…" value={query} onChange={event => setQuery(event.target.value)} className="my-3 min-h-11 w-full rounded-lg border border-signal-line bg-signal-base px-3 text-sm placeholder:text-signal-muted" />
          {matchingPages.map(item => <button type="button" key={item.key} onClick={() => { searchDialog.current?.close(); navigate(item.key); }} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm hover:bg-signal-raised"><Mark name={item.icon} className="size-[17px] text-signal-accent" />{item.label}</button>)}
          {!matchingPages.length && <p role="status" className="p-2 text-sm text-signal-muted">No matching pages. Try a different search.</p>}
        </form>
      </dialog>

      {sheetsVisited && <Suspense fallback={<p role="status" className="fixed bottom-4 right-4 z-50 rounded-lg border border-signal-line bg-signal-panel p-3 text-sm">Loading Google Sheets…</p>}>
        <SheetsSyncModal
        open={sheetsOpen}
        onClose={() => setSheetsOpen(false)}
        state={state}
        onReplaceState={setState}
        linkedSheet={linkedSheet}
        onLinkedSheetChange={setLinkedSheet}
        />
      </Suspense>}

        <dialog
          ref={resetDialog}
          aria-labelledby="reset-dialog-title"
          onClick={(e) => { if (e.target === resetDialog.current) resetDialog.current?.close(); }}
          className="ledger-skin m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-signal-line bg-signal-panel p-5 text-signal-ink shadow-2xl shadow-black/70 backdrop:bg-signal-base/85"
        >
            <h2 id="reset-dialog-title" className="text-base font-semibold text-slate-900">
              Reset Ledger to Opening Balance?
            </h2>
            <p className="text-sm text-slate-600 mt-2">
              This clears local entries and restores the verified 2026-12-29 opening balance (Net excl. interest ₹1,33,950 · Incl. confirmed interest ₹1,54,450).
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                ref={resetCancel}
                type="button"
                onClick={() => resetDialog.current?.close()}
                className="min-h-11 px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="min-h-11 px-4 py-2 rounded-lg bg-red-700 text-white text-sm font-semibold hover:bg-red-800 cursor-pointer"
              >
                Reset Ledger
              </button>
            </div>
        </dialog>

        <OfflineIndicator />
    </div>
  );
}
