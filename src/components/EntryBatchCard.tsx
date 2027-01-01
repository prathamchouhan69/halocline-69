import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Trash2, X } from './Mark';
import { computeBalances, formatINR, previewDraft, round2 } from '../ledger/engine';
import { AnimatedINR } from './ui';
import type { LedgerState, VoucherDraft } from '../ledger/types';

export interface BatchEntryItem {
  id: string;
  rawLine: string;
  selected: boolean;
  draft: VoucherDraft | null;
  error: string | null;
  clarificationText?: string | null;
}

interface EntryBatchCardProps {
  items: BatchEntryItem[];
  state: LedgerState;
  onToggleItem: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onEditItem: (item: BatchEntryItem) => void;
  onPostSelected: (selected: BatchEntryItem[], acks: { net: boolean; neg: boolean }) => void;
  onCancel: () => void;
}

function summarizeDraft(d: VoucherDraft): string {
  const parts: string[] = [];
  if (d.mode) parts.push(d.mode);
  if (d.partyName) parts.push(d.partyName);
  if (d.source && d.destination) parts.push(`${d.source} → ${d.destination}`);
  else if (d.source) parts.push(d.source);
  return parts.join(' · ') || 'Entry';
}

function partyDeltaLabel(
  mode: VoucherDraft['mode'],
  before: { partyName: string; principalReceivable: number; principalPayable: number; interestReceivable: number },
  after: { partyName: string; principalReceivable: number; principalPayable: number; interestReceivable: number },
): string {
  if (mode === 'P' || mode === 'B') {
    return `${before.partyName} Pay: ${formatINR(before.principalPayable)} → ${formatINR(after.principalPayable)}`;
  }
  if (mode === 'I' && after.interestReceivable !== before.interestReceivable) {
    return `${before.partyName} Int: ${formatINR(before.interestReceivable)} → ${formatINR(after.interestReceivable)}`;
  }
  if (after.principalReceivable !== before.principalReceivable) {
    return `${before.partyName} Rec: ${formatINR(before.principalReceivable)} → ${formatINR(after.principalReceivable)}`;
  }
  if (after.principalPayable !== before.principalPayable) {
    return `${before.partyName} Pay: ${formatINR(before.principalPayable)} → ${formatINR(after.principalPayable)}`;
  }
  return `${before.partyName}: ${formatINR(before.principalReceivable)} → ${formatINR(after.principalReceivable)}`;
}

export function EntryBatchCard({
  items,
  state,
  onToggleItem,
  onRemoveItem,
  onEditItem,
  onPostSelected,
  onCancel,
}: EntryBatchCardProps) {
  const [ackNet, setAckNet] = useState(false);
  const [ackNeg, setAckNeg] = useState(false);

  const baseBalances = useMemo(() => computeBalances(state), [state]);

  const previews = useMemo(() => {
    const map = new Map<string, ReturnType<typeof previewDraft>>();
    for (const item of items) {
      if (item.draft) {
        map.set(item.id, previewDraft(item.draft, state));
      }
    }
    return map;
  }, [items, state]);

  const selectedItems = useMemo(
    () => items.filter((i) => i.selected && i.draft && previews.get(i.id)?.valid),
    [items, previews],
  );

  const totals = useMemo(() => {
    let netChange = 0;
    let grossAmount = 0;
    let cashDelta = 0;
    let ucoDelta = 0;
    let axisDelta = 0;
    let needsNetAck = false;
    let needsNegAck = false;
    const partyChanges = new Map<string, { name: string; label: string }>();

    for (const item of selectedItems) {
      const p = previews.get(item.id);
      if (!p) continue;
      netChange = round2(netChange + p.netChange);
      grossAmount = round2(grossAmount + round2(Number(item.draft?.amount || 0)));
      cashDelta = round2(cashDelta + (p.liquidAfter.CASH - p.liquidBefore.CASH));
      ucoDelta = round2(ucoDelta + (p.liquidAfter.UCO - p.liquidBefore.UCO));
      axisDelta = round2(axisDelta + (p.liquidAfter.AXIS - p.liquidBefore.AXIS));
      if (p.requiresNetAck) needsNetAck = true;
      if (p.requiresNegativeAck) needsNegAck = true;
      if (p.partyBefore && p.partyAfter) {
        partyChanges.set(p.partyBefore.partyCode, {
          name: p.partyBefore.partyName,
          label: partyDeltaLabel(item.draft?.mode ?? null, p.partyBefore, p.partyAfter),
        });
      }
    }

    const netBefore = baseBalances.netInclConfirmedInterest;
    const netAfter = round2(netBefore + netChange);
    return {
      netChange,
      grossAmount,
      netBefore,
      netAfter,
      cashAfter: round2(baseBalances.cash + cashDelta),
      ucoAfter: round2(baseBalances.uco + ucoDelta),
      axisAfter: round2(baseBalances.axis + axisDelta),
      needsNetAck,
      needsNegAck,
      partyChanges: Array.from(partyChanges.values()),
    };
  }, [selectedItems, previews, baseBalances]);

  const hasPendingAck = (totals.needsNetAck && !ackNet) || (totals.needsNegAck && !ackNeg);
  const canPost = selectedItems.length > 0 && !hasPendingAck;

  const allReadyCount = items.filter((i) => i.draft && previews.get(i.id)?.valid).length;

  return (
    <section
      aria-label="Batch entries review"
      className="rounded-2xl border border-dashed border-signal-accent/60 bg-signal-panel p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-signal-line pb-3">
        <div>
          <h3 className="text-base font-semibold text-signal-ink">
            Batch Review · {items.length} line{items.length === 1 ? '' : 's'}
          </h3>
          <p className="mt-0.5 text-xs text-signal-muted">
            {allReadyCount} ready to post · shows exact net position &amp; party balance changes.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel batch review"
          className="grid size-10 shrink-0 place-items-center rounded-xl text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="divide-y divide-signal-line/70">
        {items.map((item) => {
          const preview = item.draft ? previews.get(item.id) : null;
          const isValid = Boolean(item.draft && preview?.valid);
          return (
            <div
              key={item.id}
              className={`py-3 flex items-start gap-3 ${!item.selected && isValid ? 'opacity-55' : ''}`}
            >
              <input
                type="checkbox"
                aria-label={`Include "${item.rawLine}"`}
                checked={item.selected && isValid}
                disabled={!isValid}
                onChange={() => onToggleItem(item.id)}
                className="mt-1 size-4 shrink-0 accent-signal-accent cursor-pointer disabled:cursor-not-allowed"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {item.draft ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="shrink-0 rounded-md border border-signal-line bg-signal-base px-1.5 py-0.5 font-mono text-[11px] font-semibold text-signal-accent">
                          {summarizeDraft(item.draft)}
                        </span>
                        <span className="min-w-0 text-sm font-medium text-signal-ink break-words">
                          {item.draft.remark}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-sm font-medium text-signal-rose">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span className="truncate">{item.rawLine}</span>
                      </div>
                    )}
                    <div className="mt-0.5 font-mono text-[11px] text-signal-muted truncate">
                      {item.rawLine}
                    </div>
                  </div>
                  {item.draft?.amount != null && (
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-semibold tabular-nums text-signal-ink">
                        {formatINR(item.draft.amount)}
                      </div>
                      {preview && (
                        <div
                          className={`font-mono text-[11px] tabular-nums ${
                            preview.netChange < 0
                              ? 'text-signal-rose'
                              : preview.netChange > 0
                                ? 'text-signal-cyan'
                                : 'text-signal-muted'
                          }`}
                        >
                          {preview.netChange === 0
                            ? '₹0 net'
                            : `${preview.netChange > 0 ? '+' : ''}${formatINR(preview.netChange)} net`}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Per-row party balance impact */}
                {preview?.partyBefore && preview?.partyAfter && (
                  <div className="font-mono text-[11px] tabular-nums text-signal-cyan">
                    {partyDeltaLabel(item.draft?.mode ?? null, preview.partyBefore, preview.partyAfter)}
                  </div>
                )}

                {!isValid && (
                  <p className="text-xs text-signal-amber">
                    {item.clarificationText ||
                      item.error ||
                      preview?.errors[0] ||
                      'Needs a quick edit before posting.'}
                  </p>
                )}

                <div className="flex items-center gap-3 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onEditItem(item)}
                    className="text-xs font-semibold text-signal-accent hover:underline cursor-pointer"
                  >
                    {isValid ? 'Edit row' : 'Open in prompt'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    className="inline-flex items-center gap-1 text-xs text-signal-muted hover:text-signal-rose cursor-pointer"
                  >
                    <Trash2 className="size-3" />
                    Skip
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Combined Before → After: Net Position & Accounts */}
      <div className="rounded-xl border border-signal-line bg-signal-base p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <div className="text-signal-muted">Net position (incl. int.)</div>
            <div
              className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                totals.netChange < 0
                  ? 'text-signal-rose'
                  : totals.netChange > 0
                    ? 'text-signal-cyan'
                    : 'text-signal-ink'
              }`}
            >
              {formatINR(totals.netBefore)} → <AnimatedINR value={totals.netAfter} />
              {totals.netChange !== 0 && (
                <span className="ml-1.5 text-[11px]">
                  ({totals.netChange > 0 ? '+' : ''}
                  {formatINR(totals.netChange)})
                </span>
              )}
            </div>
          </div>
          <div>
            <div className="text-signal-muted">Selected gross volume</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-signal-ink">
              <AnimatedINR value={totals.grossAmount} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 border-t border-signal-line/60 pt-2.5 text-[11px] font-mono tabular-nums">
          <div>
            <span className="text-signal-muted block">Cash</span>
            <span className={totals.cashAfter < 0 ? 'text-signal-rose font-semibold' : 'text-signal-ink'}>
              {formatINR(baseBalances.cash)} → {formatINR(totals.cashAfter)}
            </span>
          </div>
          <div>
            <span className="text-signal-muted block">UCO</span>
            <span className={totals.ucoAfter < 0 ? 'text-signal-rose font-semibold' : 'text-signal-ink'}>
              {formatINR(baseBalances.uco)} → {formatINR(totals.ucoAfter)}
            </span>
          </div>
          <div>
            <span className="text-signal-muted block">Axis</span>
            <span className={totals.axisAfter < 0 ? 'text-signal-rose font-semibold' : 'text-signal-ink'}>
              {formatINR(baseBalances.axis)} → {formatINR(totals.axisAfter)}
            </span>
          </div>
        </div>

        {(totals.needsNetAck || totals.needsNegAck) && (
          <div className="rounded-xl border border-signal-amber/40 bg-signal-amber/10 p-3 text-xs text-signal-amber space-y-2">
            {totals.needsNetAck && (
              <label className="flex items-start gap-2.5 font-semibold text-signal-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={ackNet}
                  onChange={(e) => setAckNet(e.target.checked)}
                  className="mt-0.5 size-4 accent-signal-accent"
                />
                <span>Confirm net position decreases in the selected rows.</span>
              </label>
            )}
            {totals.needsNegAck && (
              <label className="flex items-start gap-2.5 font-semibold text-signal-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={ackNeg}
                  onChange={(e) => setAckNeg(e.target.checked)}
                  className="mt-0.5 size-4 accent-signal-accent"
                />
                <span>Confirm any resulting negative cash/bank balance within limit.</span>
              </label>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {selectedItems.length > 0 && hasPendingAck ? (
          <button
            type="button"
            onClick={() => onPostSelected(selectedItems, { net: true, neg: true })}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-signal-accent px-5 text-sm font-bold text-signal-action hover:bg-signal-accent-hover transition-colors cursor-pointer"
          >
            <Check className="size-4" />
            Confirm &amp; Post ({selectedItems.length})
          </button>
        ) : (
          <button
            type="button"
            disabled={!canPost}
            onClick={() => onPostSelected(selectedItems, { net: ackNet, neg: ackNeg })}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-signal-accent px-5 text-sm font-bold text-signal-action hover:bg-signal-accent-hover disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Check className="size-4" />
            Post selected ({selectedItems.length})
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="min-h-12 rounded-xl border border-signal-line px-4 text-sm font-medium text-signal-muted hover:bg-signal-raised cursor-pointer"
        >
          Cancel
        </button>
      </div>
    </section>
  );
}
