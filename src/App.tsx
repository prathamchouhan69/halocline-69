import { useEffect, useState } from 'react';
import {
  BookOpen,
  Code2,
  LayoutDashboard,
  PenLine,
  Scale,
  Sheet,
} from 'lucide-react';
import { createInitialLedgerState } from './ledger/seed';
import { computeBalances, formatINR } from './ledger/engine';
import { LedgerState, VoucherDraft } from './ledger/types';
import { EntryView } from './components/EntryView';
import { DashboardView } from './components/DashboardView';
import { PartiesView } from './components/PartiesView';
import { OperationsView } from './components/OperationsView';
import { ScriptVaultView } from './components/ScriptVaultView';
import { SheetsSyncModal } from './components/SheetsSyncModal';
import { LinkedSheetMeta } from './services/sheetsSync';

type TabKey = 'entry' | 'dashboard' | 'parties' | 'operations' | 'vault';

const STORAGE_KEY = 'khataledger_state_v1';
const SHEET_META_KEY = 'khataledger_sheet_meta_v1';

function loadInitialState(): LedgerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LedgerState;
      if (parsed && Array.isArray(parsed.journal) && Array.isArray(parsed.parties)) {
        return parsed;
      }
    }
  } catch {
    // Fall back to opening balance seed if storage is unavailable or corrupt
  }
  return createInitialLedgerState();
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

const NAV_ITEMS: Array<{ key: TabKey; label: string; shortLabel: string; icon: typeof PenLine }> = [
  { key: 'entry', label: 'Entry', shortLabel: 'Entry', icon: PenLine },
  { key: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutDashboard },
  { key: 'parties', label: 'Parties & Ledger', shortLabel: 'Parties', icon: BookOpen },
  { key: 'operations', label: 'Close & Rules', shortLabel: 'Close', icon: Scale },
  { key: 'vault', label: 'Apps Script', shortLabel: 'Script', icon: Code2 },
];

export default function App() {
  const [state, setState] = useState<LedgerState>(() => loadInitialState());
  const [activeTab, setActiveTab] = useState<TabKey>('entry');
  const [geminiAvailable, setGeminiAvailable] = useState(false);
  const [preselectVoucherId, setPreselectVoucherId] = useState<string | null>(null);
  const [preloadedDraft, setPreloadedDraft] = useState<VoucherDraft | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [linkedSheet, setLinkedSheet] = useState<LinkedSheetMeta | null>(() => loadLinkedSheetMeta());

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

  const handleJumpToCorrection = (voucherId: string) => {
    setPreselectVoucherId(voucherId);
    setActiveTab('operations');
  };

  const handlePromoteDraft = (draft: VoucherDraft) => {
    setPreloadedDraft(draft);
    setActiveTab('entry');
  };

  const handleConfirmReset = () => {
    const fresh = createInitialLedgerState();
    setState(fresh);
    setConfirmResetOpen(false);
    setActiveTab('dashboard');
  };

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-slate-900 flex flex-col">
      {/* Top Bar Contract: single row, 3 clean zones */}
      <header className="sticky top-0 z-30 h-[56px] md:h-[60px] bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 md:px-6 flex items-center justify-between gap-4 md:gap-8">
        <button
          type="button"
          onClick={() => setActiveTab('entry')}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Halocline
        </button>

        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`py-1.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#0f5132] text-[#0f5132]'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSheetsOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            title={linkedSheet ? `Google Sheet linked: ${linkedSheet.title}` : 'Connect Google Sheets sync'}
          >
            <Sheet className="w-3.5 h-3.5 text-[#0f5132]" />
            <span>Sheets</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="text-sm font-mono tabular-nums font-semibold text-[#0f5132] whitespace-nowrap shrink-0 cursor-pointer"
            title="Net Position Incl. Confirmed Interest"
          >
            {formatINR(balances.netInclConfirmedInterest)}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1220px] mx-auto px-4 md:px-6 py-5 pb-24 md:pb-10">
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
            onResetLedger={() => setConfirmResetOpen(true)}
            onOpenSheetsSync={() => setSheetsOpen(true)}
            linkedSheetTitle={linkedSheet?.title || null}
          />
        )}
        {activeTab === 'parties' && (
          <PartiesView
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
      </main>

      {/* Mobile Bottom Navigation (58px, <=15% combined sticky height with 56px top bar) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-[58px] bg-white/95 backdrop-blur-sm border-t border-slate-200 grid grid-cols-5"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveTab(item.key)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                active ? 'text-[#0f5132]' : 'text-slate-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Google Sheets Two-Way Sync Modal */}
      <SheetsSyncModal
        open={sheetsOpen}
        onClose={() => setSheetsOpen(false)}
        state={state}
        onReplaceState={setState}
        linkedSheet={linkedSheet}
        onLinkedSheetChange={setLinkedSheet}
      />

      {/* Inline Reset Confirmation Modal */}
      {confirmResetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-dialog-title"
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 shadow-xl">
            <h2 id="reset-dialog-title" className="text-base font-semibold text-slate-900">
              Reset Ledger to Opening Balance?
            </h2>
            <p className="text-sm text-slate-600 mt-2">
              This clears local entries and restores the verified 2026-12-29 opening balance (Net excl. interest ₹1,33,950 · Incl. confirmed interest ₹1,54,450).
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-red-700 text-white text-sm font-semibold hover:bg-red-800 cursor-pointer"
              >
                Reset Ledger
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
