import { useEffect, useState } from 'react';
import {
  computeBalances,
  finalizePendingTransfer,
  formatINR,
  reconcileAccount,
  resolveUnreconciledDiff,
  reverseVoucher,
} from '../ledger/engine';
import { LedgerState, LiquidAccountCode } from '../ledger/types';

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

  useEffect(() => {
    if (preselectVoucherId) {
      setRevVoucherId(preselectVoucherId);
      onClearPreselect?.();
    }
  }, [preselectVoucherId, onClearPreselect]);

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
      setCloseMsg(res.error || 'Could not finalize transfer.');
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
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#0f5132] text-white text-sm font-semibold hover:bg-[#0c4128] cursor-pointer"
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
                      <span className={`ml-2 text-xs font-medium ${d.status === 'RESOLVED' ? 'text-emerald-700' : 'text-amber-700'}`}>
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
                        className="px-3 py-1.5 rounded-lg bg-[#0f5132] text-white text-xs font-semibold cursor-pointer"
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
    </div>
  );
}
