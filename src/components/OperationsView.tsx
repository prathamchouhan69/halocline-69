import { useEffect, useState } from 'react';
import {
  computeBalances,
  finalizePendingTransfer,
  formatINR,
  reconcileAccount,
  resolveUnreconciledDiff,
  reverseVoucher,
  updateCategories,
  updateControls,
} from '../ledger/engine';
import { LedgerState, LiquidAccountCode } from '../ledger/types';
import { Plus, SlidersHorizontal, X } from './Mark';
import { OpenItemsPanel } from './OpenItemsPanel';

interface OperationsViewProps {
  state: LedgerState;
  onStateChange: (next: LedgerState) => void;
  preselectVoucherId?: string | null;
  onClearPreselect?: () => void;
}

export function OperationsView({
  state,
  onStateChange,
  preselectVoucherId,
  onClearPreselect,
}: OperationsViewProps) {
  const b = computeBalances(state);
  const [closeDate, setCloseDate] = useState(state.controls.openingDate);
  const [closeAccount, setCloseAccount] = useState<LiquidAccountCode>('AXIS');
  const [closeActual, setCloseActual] = useState('');
  const [closeMsg, setCloseMsg] = useState<string | null>(null);

  const [revVoucherId, setRevVoucherId] = useState(preselectVoucherId || '');
  const [revReason, setRevReason] = useState('');
  const [revMsg, setRevMsg] = useState<string | null>(null);

  const [diffReasons, setDiffReasons] = useState<Record<string, string>>({});
  const [diffLinks, setDiffLinks] = useState<Record<string, string>>({});

  // Controls & Expense Categories state
  const [cashLimitInput, setCashLimitInput] = useState(String(state.controls.cashLimit));
  const [axisLimitInput, setAxisLimitInput] = useState(String(state.controls.axisLimit));
  const [ucoLimitInput, setUcoLimitInput] = useState(String(state.controls.ucoLimit));
  const [dailyCloseReq, setDailyCloseReq] = useState(state.controls.dailyCloseRequired);
  const [controlsMsg, setControlsMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [newCategory, setNewCategory] = useState('');
  const [categoryMsg, setCategoryMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setCashLimitInput(String(state.controls.cashLimit));
    setAxisLimitInput(String(state.controls.axisLimit));
    setUcoLimitInput(String(state.controls.ucoLimit));
    setDailyCloseReq(state.controls.dailyCloseRequired);
  }, [state.controls.cashLimit, state.controls.axisLimit, state.controls.ucoLimit, state.controls.dailyCloseRequired]);

  useEffect(() => {
    if (preselectVoucherId) {
      setRevVoucherId(preselectVoucherId);
      onClearPreselect?.();
    }
  }, [preselectVoucherId, onClearPreselect]);

  const handleSaveControls = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateControls(
      {
        cashLimit: Number(cashLimitInput),
        axisLimit: Number(axisLimitInput),
        ucoLimit: Number(ucoLimitInput),
        dailyCloseRequired: dailyCloseReq,
      },
      state,
    );
    if (!res.ok) {
      setControlsMsg({ ok: false, text: res.error || 'Could not update controls.' });
      return;
    }
    onStateChange(res.state);
    setControlsMsg({ ok: true, text: 'Account limits and daily close rule saved.' });
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategory.trim();
    if (!trimmed) return;
    if (state.categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      setCategoryMsg({ ok: false, text: `"${trimmed}" already exists.` });
      return;
    }
    const res = updateCategories([...state.categories, trimmed], state);
    if (!res.ok) {
      setCategoryMsg({ ok: false, text: res.error || 'Could not add category.' });
      return;
    }
    onStateChange(res.state);
    setNewCategory('');
    setCategoryMsg({ ok: true, text: `Added "${trimmed}".` });
  };

  const handleRemoveCategory = (cat: string) => {
    const res = updateCategories(state.categories.filter((c) => c !== cat), state);
    if (!res.ok) {
      setCategoryMsg({ ok: false, text: res.error || 'Keep at least one category.' });
      return;
    }
    onStateChange(res.state);
    setCategoryMsg({ ok: true, text: `Removed "${cat}".` });
  };

  const reversibleVouchers = state.vouchers.filter(
    (v) => v.mode !== 'OPENING' && !v.reversedFlag && v.mode !== 'C',
  );

  const handleCloseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(closeActual);
    if (closeActual.trim() === '' || !Number.isFinite(num)) {
      setCloseMsg('Enter a valid actual closing count.');
      return;
    }
    const res = reconcileAccount(closeDate, closeAccount, num, state);
    onStateChange(res.state);
    setCloseMsg(
      res.status === 'RECONCILED'
        ? `${closeAccount} reconciled cleanly (exact match at ${formatINR(num)}).`
        : `${closeAccount} mismatch of ${formatINR(res.difference)} logged as ${res.diffId}. No silent adjustment posted.`,
    );
    setCloseActual('');
  };

  const handleFinalize = (transferId: string, outcome: 'SUCCEEDED' | 'FAILED') => {
    const res = finalizePendingTransfer(transferId, outcome, state);
    if (!res.ok) {
      setCloseMsg(res.error || 'Could not finalise transfer.');
      return;
    }
    onStateChange(res.state);
  };

  const handleReverse = (e: React.FormEvent) => {
    e.preventDefault();
    if (!revVoucherId) {
      setRevMsg('Select a posted voucher to reverse.');
      return;
    }
    const res = reverseVoucher(revVoucherId, revReason, state);
    if (!res.ok) {
      setRevMsg(res.error || 'Could not reverse voucher.');
      return;
    }
    onStateChange(res.state);
    setRevMsg(`Reversed ${revVoucherId} via immutable voucher ${res.reversalVoucherId}.`);
    setRevVoucherId('');
    setRevReason('');
  };

  const calculatedForAcct =
    closeAccount === 'CASH' ? b.cash : closeAccount === 'AXIS' ? b.axis : b.uco;

  return (
    <div className="space-y-6">
      <OpenItemsPanel state={state} onStateChange={onStateChange} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      {/* Daily Close & Unreconciled */}
      <div className="space-y-5">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-900">Daily Cash & Bank Close</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Compare physical/bank closing against posted Journal. Differences never auto-plug into income or expense.
          </p>
          <form onSubmit={handleCloseSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="close-date" className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                <input
                  id="close-date"
                  type="date"
                  value={closeDate}
                  onChange={(e) => setCloseDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="close-acct" className="block text-xs font-medium text-slate-600 mb-1">Account</label>
                <select
                  id="close-acct"
                  value={closeAccount}
                  onChange={(e) => setCloseAccount(e.target.value as LiquidAccountCode)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="CASH">Cash (Calc {formatINR(b.cash)})</option>
                  <option value="AXIS">Axis (Calc {formatINR(b.axis)})</option>
                  <option value="UCO">UCO (Calc {formatINR(b.uco)})</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="close-actual" className="block text-xs font-medium text-slate-600 mb-1">
                Actual Count / Statement Balance (Calculated: {formatINR(calculatedForAcct)})
              </label>
              <input
                id="close-actual"
                type="number"
                step="0.01"
                value={closeActual}
                onChange={(e) => setCloseActual(e.target.value)}
                placeholder={`e.g. ${calculatedForAcct}`}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-signal-accent text-signal-action text-sm font-semibold hover:bg-signal-accent-hover cursor-pointer"
            >
              Check Daily Close
            </button>
          </form>
          {closeMsg && <p className="mt-3 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3">{closeMsg}</p>}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Unreconciled Differences ({state.unreconciled.length})
          </h3>
          {state.unreconciled.length === 0 ? (
            <p className="text-xs text-slate-500">No unreconciled differences logged.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {state.unreconciled.map((d) => (
                <div key={d.diffId} className="py-3 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="text-xs font-mono font-semibold text-slate-900">
                        {d.diffId} · {d.account}
                      </span>
                      <span className={`ml-2 text-xs font-medium ${d.status === 'RESOLVED' ? 'text-signal-cyan' : 'text-amber-700'}`}>
                        {d.status}
                      </span>
                    </div>
                    <span className="text-sm font-mono tabular-nums font-semibold text-red-700">
                      {formatINR(d.difference)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    Calc {formatINR(d.calculated)} · Actual {formatINR(d.actual)} · {d.date}
                  </div>
                  {d.status === 'UNRESOLVED' ? (
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <select
                        value={diffReasons[d.diffId] || 'Omitted expense posted'}
                        onChange={(e) => setDiffReasons((prev) => ({ ...prev, [d.diffId]: e.target.value }))}
                        aria-label={`Resolution reason for ${d.diffId}`}
                        className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                      >
                        <option value="Omitted expense posted">Omitted expense posted</option>
                        <option value="Omitted receipt posted">Omitted receipt posted</option>
                        <option value="Omitted party principal/given">Omitted party principal/given</option>
                        <option value="Omitted interest entry">Omitted interest entry</option>
                        <option value="Omitted bank/cash transfer">Omitted bank/cash transfer</option>
                        <option value="Counting error confirmed">Counting error confirmed</option>
                      </select>
                      <input
                        placeholder="Linked Voucher ID"
                        value={diffLinks[d.diffId] || ''}
                        onChange={(e) => setDiffLinks((prev) => ({ ...prev, [d.diffId]: e.target.value }))}
                        className="w-36 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onStateChange(
                            resolveUnreconciledDiff(
                              d.diffId,
                              diffReasons[d.diffId] || 'Omitted expense posted',
                              diffLinks[d.diffId] || '',
                              state,
                            ),
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Mark Resolved
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600">
                      {d.reason} {d.linkedVoucherId ? `· Linked ${d.linkedVoucherId}` : ''}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Pending Transfers & Corrections */}
      <div className="space-y-5">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-base font-semibold text-slate-900">Held / Pending Transfers (H)</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-3">
            Zero balance effect until explicitly marked Succeeded (posts voucher) or Failed (closes draft).
          </p>
          {state.pendingTransfers.length === 0 ? (
            <p className="text-xs text-slate-500">No pending transfers. Enter e.g. "H 2000 Rajat Axis" in Entry.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {state.pendingTransfers.map((pt) => (
                <div key={pt.transferId} className="py-3 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="text-xs font-mono text-slate-700">
                      <span className="font-semibold text-slate-900">{pt.transferId}</span> · {pt.status}
                    </div>
                    <div className="text-sm font-mono tabular-nums font-semibold">{formatINR(pt.amount)}</div>
                  </div>
                  <div className="text-xs text-slate-600">{pt.remark}</div>
                  {pt.status === 'PENDING' && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleFinalize(pt.transferId, 'SUCCEEDED')}
                        className="px-3 py-1.5 rounded-lg bg-signal-accent text-signal-action hover:bg-signal-accent-hover text-xs font-semibold cursor-pointer"
                      >
                        Mark Succeeded (Post)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFinalize(pt.transferId, 'FAILED')}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium cursor-pointer"
                      >
                        Mark Failed (No Post)
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-base font-semibold text-slate-900">Corrections & Reversals (C)</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Posted Journal rows are immutable. Corrections post a mirrored reversal voucher linked to the original.
          </p>
          <form onSubmit={handleReverse} className="space-y-3">
            <div>
              <label htmlFor="rev-voucher" className="block text-xs font-medium text-slate-600 mb-1">Original Voucher ID</label>
              <select
                id="rev-voucher"
                value={revVoucherId}
                onChange={(e) => setRevVoucherId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white font-mono"
              >
                <option value="">Select a posted voucher...</option>
                {reversibleVouchers.map((v) => (
                  <option key={v.voucherId} value={v.voucherId}>
                    {v.voucherId} — {v.mode} {formatINR(v.totalAmount)} ({v.aiRemark.slice(0, 32)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rev-reason" className="block text-xs font-medium text-slate-600 mb-1">Reversal Reason</label>
              <input
                id="rev-reason"
                required
                value={revReason}
                onChange={(e) => setRevReason(e.target.value)}
                placeholder="e.g. Wrong account selected; re-enter under UCO"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={!reversibleVouchers.length}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-red-700 text-white text-sm font-semibold hover:bg-red-800 disabled:opacity-40 cursor-pointer"
            >
              Post Reversal Voucher
            </button>
          </form>
          {revMsg && <p className="mt-3 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3">{revMsg}</p>}

          {state.corrections.length > 0 && (
            <div className="mt-4 pt-4 border-t border-slate-100 space-y-2">
              <h4 className="text-xs font-semibold text-slate-700">Reversal History</h4>
              {state.corrections.map((c) => (
                <div key={c.correctionId} className="text-xs text-slate-600 font-mono">
                  {c.correctionId}: {c.originalVoucherId} → {c.reversalVoucherId} ({c.reason})
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Ledger Controls & Categories */}
      <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <SlidersHorizontal className="w-4 h-4 text-signal-accent" />
            <h3 className="text-base font-semibold text-slate-900">Account Limits & Rules</h3>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            Set allowed negative balance limits (₹0 or negative). Postings beyond these limits are blocked automatically.
          </p>
          <form onSubmit={handleSaveControls} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="ctrl-cash" className="block text-xs font-medium text-slate-600 mb-1">Cash Limit (₹)</label>
                <input
                  id="ctrl-cash"
                  type="number"
                  step="1"
                  max="0"
                  value={cashLimitInput}
                  onChange={(e) => setCashLimitInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="ctrl-axis" className="block text-xs font-medium text-slate-600 mb-1">Axis Limit (₹)</label>
                <input
                  id="ctrl-axis"
                  type="number"
                  step="1"
                  max="0"
                  value={axisLimitInput}
                  onChange={(e) => setAxisLimitInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="ctrl-uco" className="block text-xs font-medium text-slate-600 mb-1">UCO Limit (₹)</label>
                <input
                  id="ctrl-uco"
                  type="number"
                  step="1"
                  max="0"
                  value={ucoLimitInput}
                  onChange={(e) => setUcoLimitInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={dailyCloseReq}
                onChange={(e) => setDailyCloseReq(e.target.checked)}
                className="accent-signal-accent size-4"
              />
              <span>Require daily close check for Cash, Axis, and UCO</span>
            </label>
            <button
              type="submit"
              className="min-h-[42px] px-5 py-2 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover cursor-pointer"
            >
              Save Limits & Rule
            </button>
            {controlsMsg && (
              <p className={`text-xs font-medium rounded-lg border p-2.5 ${controlsMsg.ok ? 'border-signal-cyan/40 bg-signal-cyan/10 text-signal-ink' : 'border-red-200 bg-red-50 text-red-700'}`}>
                {controlsMsg.text}
              </p>
            )}
          </form>
        </div>

        <div>
          <h3 className="text-base font-semibold text-slate-900 mb-1">Expense Categories</h3>
          <p className="text-xs text-slate-500 mb-4">
            Categories used in Transaction entry dropdowns and Gemini parsing.
          </p>
          <div className="flex flex-wrap gap-2 mb-3">
            {state.categories.map((cat) => (
              <span
                key={cat}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800"
              >
                {cat}
                <button
                  type="button"
                  onClick={() => handleRemoveCategory(cat)}
                  aria-label={`Remove category ${cat}`}
                  className="text-slate-400 hover:text-red-700 p-0.5 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
          <form onSubmit={handleAddCategory} className="flex gap-2">
            <label htmlFor="new-cat-input" className="sr-only">New expense category</label>
            <input
              id="new-cat-input"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="e.g. Medical, Travel, Rent"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>
          {categoryMsg && (
            <p className={`mt-2.5 text-xs font-medium rounded-lg border p-2.5 ${categoryMsg.ok ? 'border-signal-cyan/40 bg-signal-cyan/10 text-signal-ink' : 'border-red-200 bg-red-50 text-red-700'}`}>
              {categoryMsg.text}
            </p>
          )}
        </div>
      </section>
      </div>
    </div>
  );
}
