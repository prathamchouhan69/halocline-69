import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Plus, Trash2 } from './Mark';
import { computeBalances, formatINR, round2 } from '../ledger/engine';
import {
  allocateInterestPool,
  confirmOffLedgerMemo,
  getUnallocatedInterestPool,
  resolveAmitModePending,
  type AmitResolutionMode,
  type OffLedgerMemoAction,
} from '../ledger/openItems';
import { getEffectiveTodayIso } from '../ledger/reminders';
import { AnimatedINR, useToast } from './ui';
import type { LedgerState } from '../ledger/types';

interface OpenItemsPanelProps {
  state: LedgerState;
  onStateChange: (next: LedgerState) => void;
}

interface AllocationRow {
  id: string;
  partyCode: string;
  amount: string;
}

export function OpenItemsPanel({ state, onStateChange }: OpenItemsPanelProps) {
  const { toast } = useToast();
  const balances = useMemo(() => computeBalances(state), [state]);
  const today = useMemo(
    () => getEffectiveTodayIso(state.controls.openingDate),
    [state.controls.openingDate],
  );

  // 1) Amit chacha (P0004) mode pending
  const amitParty = balances.partyBalances.find((p) => p.partyCode === 'P0004');
  const amitPending = Boolean(amitParty && /mode pending/i.test(amitParty.alert));
  const [amitAmount, setAmitAmount] = useState('10000');
  const [amitWriteOffMode, setAmitWriteOffMode] = useState(false);
  const [amitAckWriteOff, setAmitAckWriteOff] = useState(false);
  const [amitError, setAmitError] = useState<string | null>(null);

  // 2) Unallocated ₹15,000 interest pool
  const poolRemaining = useMemo(() => getUnallocatedInterestPool(state), [state]);
  const debtorOptions = useMemo(
    () =>
      balances.partyBalances
        .filter((p) => p.type === 'Debtor' || p.type === 'Both' || p.principalReceivable > 0)
        .sort((a, b) => b.principalReceivable - a.principalReceivable),
    [balances.partyBalances],
  );
  const [rows, setRows] = useState<AllocationRow[]>(() => [
    { id: 'alloc-1', partyCode: 'P0002', amount: '' },
  ]);
  const [poolError, setPoolError] = useState<string | null>(null);

  // 3) Bittu 2 Credit Card off-ledger memo (MEMO-0002)
  const bittuMemo = state.futureMemos.find(
    (m) => m.memoId === 'MEMO-0002' && m.status !== 'PROMOTED',
  );
  const [memoError, setMemoError] = useState<string | null>(null);

  const allocSum = useMemo(
    () => round2(rows.reduce((s, r) => s + round2(Number(r.amount) || 0), 0)),
    [rows],
  );
  const poolAfter = round2(poolRemaining - allocSum);

  if (!amitPending && poolRemaining <= 0 && !bittuMemo) {
    return null;
  }

  const handleResolveAmit = (mode: AmitResolutionMode) => {
    setAmitError(null);
    const num = Number(amitAmount);
    if (!Number.isFinite(num) || num <= 0) {
      setAmitError('Enter a valid amount above ₹0.');
      return;
    }
    const res = resolveAmitModePending(mode, num, state, today, amitAckWriteOff);
    if (!res.ok) {
      setAmitError(res.error || 'Could not resolve Amit chacha pending entry.');
      return;
    }
    onStateChange(res.state);
    setAmitWriteOffMode(false);
    setAmitAckWriteOff(false);
    toast(
      `Resolved Amit chacha −${formatINR(num)} via ${mode === 'WRITE_OFF' ? 'Write-off' : mode}.`,
    );
  };

  const handleAllocatePool = (e: React.FormEvent) => {
    e.preventDefault();
    setPoolError(null);
    const parsed = rows
      .map((r) => ({ partyCode: r.partyCode, amount: Number(r.amount) }))
      .filter((r) => r.partyCode && Number.isFinite(r.amount) && r.amount > 0);
    const res = allocateInterestPool(parsed, state, today);
    if (!res.ok) {
      setPoolError(res.error || 'Could not allocate interest pool.');
      return;
    }
    onStateChange(res.state);
    setRows([{ id: `alloc-${Date.now()}`, partyCode: debtorOptions[0]?.partyCode || 'P0002', amount: '' }]);
    toast(`Allocated ${formatINR(parsed.reduce((s, r) => s + r.amount, 0))} (₹0 net impact).`);
  };

  const handleMemoAction = (action: OffLedgerMemoAction) => {
    if (!bittuMemo) return;
    setMemoError(null);
    const res = confirmOffLedgerMemo(bittuMemo.memoId, action, state, today);
    if (!res.ok) {
      setMemoError(res.error || 'Could not update memo.');
      return;
    }
    onStateChange(res.state);
    if (action === 'KEEP') toast('Confirmed Bittu 2 Credit Card stays off-ledger.', 'info');
    else if (action === 'SETTLE') toast('Marked Bittu 2 Credit Card settled off-ledger.');
    else toast('Recorded on-ledger as paired receivable/payable (₹0 net change).');
  };

  const openCount = (amitPending ? 1 : 0) + (poolRemaining > 0 ? 1 : 0) + (bittuMemo ? 1 : 0);

  return (
    <section
      aria-label="Open ledger items"
      className="mb-6 rounded-2xl border border-signal-amber/40 bg-signal-panel p-4 sm:p-5 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-signal-line pb-3">
        <div>
          <h2 className="text-base font-semibold text-signal-ink flex items-center gap-2">
            <AlertTriangle className="size-4 text-signal-amber" />
            Open Ledger Items ({openCount})
          </h2>
          <p className="mt-0.5 text-xs text-signal-muted">
            Guided one-click resolvers. Every action posts a balanced, auditable entry.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* 1) Amit chacha mode pending */}
        {amitPending && amitParty && (
          <div className="rounded-xl border border-signal-line bg-signal-base p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-signal-ink">Amit chacha</h3>
                <span className="rounded-md border border-signal-amber/40 bg-signal-amber/10 px-2 py-0.5 text-[11px] font-semibold text-signal-amber">
                  Mode pending
                </span>
              </div>
              <p className="mt-1 text-xs text-signal-muted">
                Current balance:{' '}
                <span className="font-mono font-semibold text-signal-ink">
                  <AnimatedINR value={amitParty.principalReceivable} />
                </span>{' '}
                · Confirm how the −₹10,000 reduction happened.
              </p>
            </div>

            <div>
              <label htmlFor="amit-amt" className="block text-[11px] font-semibold text-signal-muted mb-1">
                Adjustment amount (₹)
              </label>
              <input
                id="amit-amt"
                type="number"
                min="1"
                step="0.01"
                value={amitAmount}
                onChange={(e) => {
                  setAmitAmount(e.target.value);
                  setAmitError(null);
                }}
                className="min-h-11 w-full rounded-xl border border-signal-line bg-signal-panel px-3 font-mono text-sm text-signal-ink"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['CASH', 'UCO', 'AXIS'] as const).map((acct) => (
                <button
                  key={acct}
                  type="button"
                  onClick={() => handleResolveAmit(acct)}
                  className="min-h-11 rounded-xl border border-signal-line bg-signal-panel px-3 text-xs font-semibold text-signal-ink hover:border-signal-accent hover:bg-signal-raised cursor-pointer"
                >
                  {acct === 'CASH' ? 'Received Cash' : acct === 'UCO' ? 'UCO Bank' : 'Axis Bank'}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setAmitWriteOffMode((v) => !v);
                  setAmitAckWriteOff(false);
                  setAmitError(null);
                }}
                className={`min-h-11 rounded-xl border px-3 text-xs font-semibold cursor-pointer ${
                  amitWriteOffMode
                    ? 'border-signal-rose bg-signal-rose/15 text-signal-rose'
                    : 'border-signal-line bg-signal-panel text-signal-rose hover:bg-signal-raised'
                }`}
              >
                Write-off
              </button>
            </div>

            {amitWriteOffMode && (
              <div className="rounded-xl border border-signal-rose/40 bg-signal-rose/10 p-3 space-y-2 text-xs">
                <label className="flex items-start gap-2 text-signal-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={amitAckWriteOff}
                    onChange={(e) => setAmitAckWriteOff(e.target.checked)}
                    className="mt-0.5 size-4 accent-signal-accent"
                  />
                  <span>
                    Confirm net position decreases by{' '}
                    <span className="font-mono font-semibold">
                      {formatINR(Number(amitAmount) || 0)}
                    </span>
                    .
                  </span>
                </label>
                <button
                  type="button"
                  disabled={!amitAckWriteOff}
                  onClick={() => handleResolveAmit('WRITE_OFF')}
                  className="min-h-10 w-full rounded-lg bg-signal-rose px-3 text-xs font-bold text-signal-base disabled:opacity-40 cursor-pointer"
                >
                  Confirm write-off
                </button>
              </div>
            )}

            {amitError && (
              <p role="alert" className="text-xs font-medium text-signal-rose">
                {amitError}
              </p>
            )}
          </div>
        )}

        {/* 2) Unallocated Tracked Interest Pool */}
        {poolRemaining > 0 && (
          <form
            onSubmit={handleAllocatePool}
            className="rounded-xl border border-signal-line bg-signal-base p-4 space-y-3"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-signal-ink">Tracked Interest Pool</h3>
                <span className="rounded-md border border-signal-cyan/40 bg-signal-cyan/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-signal-cyan">
                  ₹0 net change
                </span>
              </div>
              <p className="mt-1 text-xs text-signal-muted">
                Unallocated:{' '}
                <span className="font-mono font-semibold text-signal-ink">
                  <AnimatedINR value={poolRemaining} />
                </span>{' '}
                → after:{' '}
                <span
                  className={`font-mono font-semibold ${
                    poolAfter < 0 ? 'text-signal-rose' : 'text-signal-cyan'
                  }`}
                >
                  {formatINR(poolAfter)}
                </span>
              </p>
            </div>

            <div className="space-y-2">
              {rows.map((row, idx) => (
                <div key={row.id} className="flex items-center gap-1.5">
                  <select
                    aria-label={`Interest allocation party ${idx + 1}`}
                    value={row.partyCode}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, partyCode: val } : r)),
                      );
                    }}
                    className="min-h-11 min-w-0 flex-1 rounded-lg border border-signal-line bg-signal-panel px-2 text-xs text-signal-ink"
                  >
                    {debtorOptions.map((p) => (
                      <option key={p.partyCode} value={p.partyCode}>
                        {p.canonicalName}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={`Interest allocation amount ${idx + 1}`}
                    type="number"
                    min="1"
                    step="0.01"
                    value={row.amount}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, amount: val } : r)),
                      );
                      setPoolError(null);
                    }}
                    placeholder="Amount"
                    className="min-h-11 w-28 shrink-0 rounded-lg border border-signal-line bg-signal-panel px-2.5 font-mono text-xs text-signal-ink"
                  />
                  {rows.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove allocation row ${idx + 1}`}
                      onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
                      className="grid size-10 shrink-0 place-items-center rounded-lg text-signal-muted hover:text-signal-rose cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const used = new Set(rows.map((r) => r.partyCode));
                  const next = debtorOptions.find((p) => !used.has(p.partyCode)) || debtorOptions[0];
                  setRows((prev) => [
                    ...prev,
                    { id: `alloc-${Date.now()}-${prev.length}`, partyCode: next?.partyCode || 'P0002', amount: '' },
                  ]);
                }}
                className="inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-signal-accent hover:underline cursor-pointer"
              >
                <Plus className="size-3.5" />
                Add party
              </button>
              <button
                type="submit"
                disabled={allocSum <= 0 || poolAfter < 0}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-signal-accent px-4 text-xs font-bold text-signal-action hover:bg-signal-accent-hover disabled:opacity-45 cursor-pointer"
              >
                <Check className="size-3.5" />
                Allocate interest
              </button>
            </div>

            {poolError && (
              <p role="alert" className="text-xs font-medium text-signal-rose">
                {poolError}
              </p>
            )}
          </form>
        )}

        {/* 3) Bittu 2 Credit Card off-ledger memo */}
        {bittuMemo && (
          <div className="rounded-xl border border-signal-line bg-signal-base p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-signal-ink">{bittuMemo.party}</h3>
                <span className="rounded-md border border-signal-line bg-signal-panel px-2 py-0.5 text-[11px] font-semibold text-signal-muted">
                  Off-ledger
                </span>
              </div>
              <p className="mt-1 text-xs text-signal-muted">
                <span className="font-mono font-semibold text-signal-ink">
                  <AnimatedINR value={bittuMemo.amount} />
                </span>{' '}
                · Excluded from Net Position · Due {bittuMemo.dueDate || '20 Jan 2027'}.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => handleMemoAction('RECORD_LIABILITY')}
                className="min-h-11 w-full rounded-xl bg-signal-accent px-3 text-xs font-bold text-signal-action hover:bg-signal-accent-hover cursor-pointer"
              >
                Record on-ledger (₹0 net · paired w/ Bittu)
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleMemoAction('KEEP')}
                  className="min-h-11 rounded-xl border border-signal-line bg-signal-panel px-3 text-xs font-semibold text-signal-ink hover:bg-signal-raised cursor-pointer"
                >
                  Keep as memo
                </button>
                <button
                  type="button"
                  onClick={() => handleMemoAction('SETTLE')}
                  className="min-h-11 rounded-xl border border-signal-line bg-signal-panel px-3 text-xs font-semibold text-signal-muted hover:text-signal-ink hover:bg-signal-raised cursor-pointer"
                >
                  Mark settled
                </button>
              </div>
            </div>

            {memoError && (
              <p role="alert" className="text-xs font-medium text-signal-rose">
                {memoError}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
