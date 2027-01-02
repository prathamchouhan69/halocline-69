import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Download,
  ExternalLink,
  FilePlus2,
  Link2,
  LogOut,
  X,
} from './Mark';
import { User } from 'firebase/auth';
import {
  clearCachedSheetsToken,
  initGoogleAuth,
  signInWithGoogleAccount,
  signInWithGoogleSheets,
  signOutGoogleSheets,
} from '../services/googleAuth';
import {
  createLedgerSpreadsheet,
  fetchSpreadsheetMeta,
  LinkedSheetMeta,
  parseSpreadsheetId,
  pullLedgerFromSheets,
  pushLedgerToSheets,
  SheetsApiError,
  SYNC_TABS,
} from '../services/sheetsSync';
import {
  createBackupSnapshot,
  getSyncFreshness,
  parseAndValidateBackup,
  type BackupValidationResult,
} from '../ledger/extras';
import { LedgerState } from '../ledger/types';

export type CloudSyncStatus = 'local' | 'checking' | 'ready' | 'syncing' | 'synced' | 'error';

interface SheetsSyncModalProps {
  open: boolean;
  onClose: () => void;
  state: LedgerState;
  onReplaceState: (next: LedgerState) => void;
  linkedSheet: LinkedSheetMeta | null;
  onLinkedSheetChange: (meta: LinkedSheetMeta | null) => void;
  cloudStatus: CloudSyncStatus;
  cloudLastSyncedAt: string | null;
  cloudExists: boolean;
  cloudError: string | null;
  onCloudPush: () => Promise<{ ok: boolean; message: string }>;
  onCloudPull: () => Promise<{ ok: boolean; message: string }>;
}

export function SheetsSyncModal({
  open,
  onClose,
  state,
  onReplaceState,
  linkedSheet,
  onLinkedSheetChange,
  cloudStatus,
  cloudLastSyncedAt,
  cloudExists,
  cloudError,
  onCloudPush,
  onCloudPull,
}: SheetsSyncModalProps) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [sheetInput, setSheetInput] = useState(linkedSheet?.spreadsheetId || '');
  const [newSheetTitle, setNewSheetTitle] = useState('ṚTA by KARM Ledger (Master)');
  const [confirmAction, setConfirmAction] = useState<'push' | 'pull' | 'cloud-pull' | null>(null);
  const [pendingRestore, setPendingRestore] = useState<BackupValidationResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const confirmActionRef = useRef<'push' | 'pull' | 'cloud-pull' | null>(null);
  confirmActionRef.current = confirmAction;

  useEffect(() => {
    const unsub = initGoogleAuth(({ user: u, accessToken }) => {
      setUser(u);
      setToken(accessToken);
      setIsChecking(false);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!open) return;
    lastFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (confirmActionRef.current) {
          setConfirmAction(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      lastFocusedRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleAuthError = (err: unknown) => {
    if (err instanceof SheetsApiError && err.status === 401) {
      clearCachedSheetsToken();
      setToken(null);
      setNotice({ kind: 'err', text: 'Google session expired. Sign in again to continue syncing.' });
      return;
    }
    setNotice({
      kind: 'err',
      text: err instanceof Error ? err.message : 'Google Sheets request failed.',
    });
  };

  const handleCloudSignIn = async () => {
    setBusy('cloud-signin');
    setNotice(null);
    try {
      const signedInUser = await signInWithGoogleAccount();
      setUser(signedInUser);
      setNotice({ kind: 'ok', text: `Signed in as ${signedInUser.email || 'Google account'}. Cloud sync and Gemini parsing are now unlocked.` });
    } catch (err) {
      handleAuthError(err);
    } finally {
      setBusy(null);
    }
  };

  const handleCloudPushClick = async () => {
    setBusy('cloud-push');
    setNotice(null);
    try {
      const res = await onCloudPush();
      setNotice({ kind: res.ok ? 'ok' : 'err', text: res.message });
    } finally {
      setBusy(null);
    }
  };

  const handleCloudPullConfirmed = async () => {
    setConfirmAction(null);
    setBusy('cloud-pull');
    setNotice(null);
    try {
      const res = await onCloudPull();
      setNotice({ kind: res.ok ? 'ok' : 'err', text: res.message });
    } finally {
      setBusy(null);
    }
  };

  const handleSignIn = async () => {
    setBusy('signin');
    setNotice(null);
    try {
      const res = await signInWithGoogleSheets();
      setUser(res.user);
      setToken(res.accessToken);
      setNotice({ kind: 'ok', text: `Connected as ${res.user.email || 'Google account'}.` });
    } catch (err) {
      handleAuthError(err);
    } finally {
      setBusy(null);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogleSheets();
    setUser(null);
    setToken(null);
    setNotice(null);
  };

  const handleCreateSheet = async () => {
    if (!token) return;
    setBusy('create');
    setNotice(null);
    try {
      const created = await createLedgerSpreadsheet(newSheetTitle, token);
      const pushed = await pushLedgerToSheets(created.spreadsheetId, state, token);
      const meta: LinkedSheetMeta = {
        spreadsheetId: created.spreadsheetId,
        title: created.title,
        spreadsheetUrl: created.spreadsheetUrl,
        lastSyncedAt: pushed.syncedAt,
      };
      onLinkedSheetChange(meta);
      setSheetInput(created.spreadsheetId);
      setNotice({
        kind: 'ok',
        text: `Created "${created.title}" with ${SYNC_TABS.length} tabs and synced ${pushed.updatedCells} cells.`,
      });
    } catch (err) {
      handleAuthError(err);
    } finally {
      setBusy(null);
    }
  };

  const handleLinkExisting = async () => {
    if (!token) return;
    const id = parseSpreadsheetId(sheetInput);
    if (!id) {
      setNotice({ kind: 'err', text: 'Paste a valid Google Sheets URL or spreadsheet ID.' });
      return;
    }
    setBusy('link');
    setNotice(null);
    try {
      const info = await fetchSpreadsheetMeta(id, token);
      onLinkedSheetChange({
        spreadsheetId: info.spreadsheetId,
        title: info.title,
        spreadsheetUrl: info.spreadsheetUrl,
        lastSyncedAt: linkedSheet?.lastSyncedAt || '',
      });
      setNotice({
        kind: 'ok',
        text: `Linked "${info.title}" (${info.sheetTitles.length} tabs found). Choose Push or Pull below.`,
      });
    } catch (err) {
      handleAuthError(err);
    } finally {
      setBusy(null);
    }
  };

  const executeConfirmedPush = async () => {
    if (!token || !linkedSheet) return;
    setConfirmAction(null);
    setBusy('push');
    setNotice(null);
    try {
      const res = await pushLedgerToSheets(linkedSheet.spreadsheetId, state, token);
      onLinkedSheetChange({ ...linkedSheet, lastSyncedAt: res.syncedAt });
      setNotice({
        kind: 'ok',
        text: `Pushed ${state.vouchers.length} vouchers and ${state.journal.length} journal lines (${res.updatedCells} cells updated).`,
      });
    } catch (err) {
      handleAuthError(err);
    } finally {
      setBusy(null);
    }
  };

  const executeConfirmedPull = async () => {
    if (!token || !linkedSheet) return;
    setConfirmAction(null);
    setBusy('pull');
    setNotice(null);
    try {
      const res = await pullLedgerFromSheets(linkedSheet.spreadsheetId, state, token);
      onReplaceState(res.state);
      onLinkedSheetChange({ ...linkedSheet, lastSyncedAt: new Date().toISOString() });
      setNotice({ kind: 'ok', text: res.summary });
    } catch (err) {
      handleAuthError(err);
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadBackup = () => {
    const snapshot = createBackupSnapshot(state, linkedSheet);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RTA_by_KARM_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice({ kind: 'ok', text: `Downloaded full JSON backup (${state.vouchers.length} vouchers, ${state.journal.length} journal lines).` });
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    setPendingRestore(null);
    try {
      const text = await file.text();
      const validated = parseAndValidateBackup(text);
      if (!validated.ok) {
        setNotice({ kind: 'err', text: validated.error || 'Backup validation failed.' });
        return;
      }
      setPendingRestore(validated);
    } catch {
      setNotice({ kind: 'err', text: 'Could not read the selected backup file.' });
    }
  };

  const executeConfirmedRestore = () => {
    if (!pendingRestore?.ok || !pendingRestore.state) return;
    onReplaceState(pendingRestore.state);
    if (pendingRestore.linkedSheet) {
      onLinkedSheetChange(pendingRestore.linkedSheet);
    }
    setNotice({ kind: 'ok', text: `Restored backup: ${pendingRestore.summary}` });
    setPendingRestore(null);
  };

  const freshness = linkedSheet ? getSyncFreshness(linkedSheet.lastSyncedAt) : null;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (confirmAction) setConfirmAction(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, confirmAction, onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheets-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (confirmAction) setConfirmAction(null);
          else onClose();
        }
      }}
      className="ledger-skin fixed inset-0 z-50 flex items-center justify-center bg-signal-base/80 p-4 backdrop-blur-sm"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto space-y-5">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 id="sheets-modal-title" className="text-lg font-semibold text-slate-900">
              Sync &amp; Local Backup
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect a real Google Sheet for two-way sync, or export/restore a validated JSON backup.
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close Google Sheets sync dialog"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {freshness && (freshness.status === 'stale' || freshness.status === 'overdue' || freshness.status === 'never') && (
          <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950">
            Sync reminder: {freshness.label} for &ldquo;{linkedSheet?.title}&rdquo;. Sign in below to Push or Pull.
          </div>
        )}

        {/* Private Firestore Cloud Sync */}
        <section aria-labelledby="cloud-sync-heading" className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 id="cloud-sync-heading" className="text-xs font-semibold text-slate-900">
                Cloud Sync (Firestore)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Sync your private ledger across devices and unlock Gemini parsing.
              </p>
            </div>
            {user && (
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                {cloudStatus === 'syncing'
                  ? 'Syncing…'
                  : cloudStatus === 'synced'
                    ? 'Cloud synced'
                    : cloudStatus === 'error'
                      ? 'Sync error'
                      : cloudExists
                        ? 'Cloud ready'
                        : 'Not yet pushed'}
              </span>
            )}
          </div>

          {!user ? (
            <button
              type="button"
              onClick={() => void handleCloudSignIn()}
              disabled={Boolean(busy)}
              className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-signal-accent text-signal-action hover:bg-signal-accent-hover text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {busy === 'cloud-signin' ? 'Signing in…' : 'Sign in with Google for Cloud Sync & AI'}
            </button>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2">
                <span className="truncate">
                  Signed in as <strong className="text-slate-900">{user.email || 'Google account'}</strong>
                  {cloudLastSyncedAt ? ` · ${cloudLastSyncedAt.slice(11, 19)}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1 text-slate-600 hover:text-red-700 font-medium cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              </div>
              {cloudError && (
                <p role="alert" className="text-xs text-red-700">
                  {cloudError}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy) || cloudStatus === 'syncing'}
                  onClick={() => void handleCloudPushClick()}
                  className="min-h-[42px] px-3 py-2 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <ArrowUpFromLine className="w-4 h-4" />
                  {busy === 'cloud-push' ? 'Saving…' : cloudExists ? 'Save Changes → Cloud' : 'Enable & Save to Cloud'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy) || !cloudExists || cloudStatus === 'syncing'}
                  onClick={() => setConfirmAction('cloud-pull')}
                  className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <ArrowDownToLine className="w-4 h-4" />
                  {busy === 'cloud-pull' ? 'Loading…' : 'Load Cloud → Local'}
                </button>
              </div>
              {confirmAction === 'cloud-pull' && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2">
                  <p className="text-xs text-amber-950 font-medium">
                    Replace this device’s local ledger with your Cloud copy? DR = CR is verified before applying.
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCloudPullConfirmed()}
                      className="px-3 py-1.5 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover cursor-pointer"
                    >
                      Confirm Load
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        <div className="pt-2 border-t border-slate-100">
          <h3 className="text-xs font-semibold text-slate-700 mb-2">Google Sheets Two-Way Sync</h3>
        </div>

        {isChecking ? (
          <p className="text-sm text-slate-500">Checking Google connection...</p>
        ) : !token ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700">
              Authorise spreadsheet access to push or pull a live Google Sheet. Access tokens stay strictly in memory.
            </div>
            <button
              type="button"
              onClick={() => void handleSignIn()}
              disabled={Boolean(busy)}
              className="w-full min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-3 transition-colors cursor-pointer disabled:opacity-60"
            >
              <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>{busy === 'signin' ? 'Authorising Sheets...' : 'Authorise Google Sheets'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              <span>Signed in as <strong className="text-slate-900">{user?.email || 'Google account'}</strong></span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1 text-slate-600 hover:text-red-700 font-medium cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>

            {linkedSheet && (
              <div className="rounded-xl border border-signal-cyan/40 bg-signal-cyan/10 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-signal-cyan">Linked Spreadsheet</div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5">{linkedSheet.title}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5 break-all">
                      {linkedSheet.spreadsheetId}
                      {linkedSheet.lastSyncedAt ? ` · Last sync ${linkedSheet.lastSyncedAt.slice(0, 19).replace('T', ' ')}` : ''}
                    </div>
                  </div>
                  <a
                    href={linkedSheet.spreadsheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-signal-cyan hover:underline shrink-0"
                  >
                    Open
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => setConfirmAction('push')}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <ArrowUpFromLine className="w-4 h-4" />
                    {busy === 'push' ? 'Pushing...' : 'Push Local → Sheet'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => setConfirmAction('pull')}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <ArrowDownToLine className="w-4 h-4" />
                    {busy === 'pull' ? 'Pulling...' : 'Pull Sheet → Local'}
                  </button>
                </div>
              </div>
            )}

            {/* Confirmation Panel (Mandatory before mutating Sheet or replacing Local) */}
            {(confirmAction === 'push' || confirmAction === 'pull') && linkedSheet && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3">
                <div className="text-sm font-semibold text-amber-950">
                  {confirmAction === 'push'
                    ? `Update "${linkedSheet.title}" with your local ledger?`
                    : `Replace local ledger with "${linkedSheet.title}"?`}
                </div>
                <p className="text-xs text-amber-900">
                  {confirmAction === 'push'
                    ? `This overwrites ${SYNC_TABS.length} tabs (${state.vouchers.length} vouchers, ${state.journal.length} journal lines, ${state.parties.length} parties). Make sure you intended to overwrite the sheet.`
                    : `This pulls Vouchers, Journal, Party_Master, Memos, Reconciliation, and Audit_Log and validates DR === CR before updating local state.`}
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void (confirmAction === 'push' ? executeConfirmedPush() : executeConfirmedPull())}
                    className="px-4 py-1.5 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover cursor-pointer"
                  >
                    {confirmAction === 'push' ? 'Confirm Push' : 'Confirm Pull'}
                  </button>
                </div>
              </div>
            )}

            {/* Create new spreadsheet */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <label htmlFor="new-sheet-title" className="block text-xs font-semibold text-slate-700">
                Create a new ṚTA by KARM Google Sheet
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="new-sheet-title"
                  value={newSheetTitle}
                  onChange={(e) => setNewSheetTitle(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="ṚTA by KARM Ledger (Master)"
                />
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void handleCreateSheet()}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  {busy === 'create' ? 'Creating...' : 'Create & Push'}
                </button>
              </div>
            </div>

            {/* Link existing spreadsheet */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <label htmlFor="existing-sheet-url" className="block text-xs font-semibold text-slate-700">
                Or link an existing spreadsheet URL / ID
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="existing-sheet-url"
                  value={sheetInput}
                  onChange={(e) => setSheetInput(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                />
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void handleLinkExisting()}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  {busy === 'link' ? 'Checking...' : 'Link Sheet'}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div>
            <h3 className="text-xs font-semibold text-slate-700">Local JSON Backup &amp; Restore</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Works offline without Google sign-in. Restore verifies DR = CR before replacing local data.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download Backup (.json)
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <ArrowUpFromLine className="w-4 h-4" />
              Restore Backup (.json)
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleBackupFileSelected(e)}
            />
          </div>

          {pendingRestore?.ok && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-amber-950">
                Ready to restore validated backup?
              </div>
              <p className="text-xs text-amber-900">{pendingRestore.summary}</p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingRestore(null)}
                  className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={executeConfirmedRestore}
                  className="px-4 py-1.5 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover cursor-pointer"
                >
                  Confirm Restore
                </button>
              </div>
            </div>
          )}
        </div>

        {notice && (
          <div
            role={notice.kind === 'err' ? 'alert' : 'status'}
            className={`rounded-lg px-3.5 py-2.5 text-xs font-medium ${
              notice.kind === 'err'
                ? 'bg-red-50 text-red-800 border border-red-200'
                : 'bg-signal-cyan/10 text-signal-ink border border-signal-cyan/40'
            }`}
          >
            {notice.text}
          </div>
        )}
      </div>
    </div>
  );
}
