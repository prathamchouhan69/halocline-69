import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { formatINR } from '../ledger/engine';
import type { PartyRankItem } from '../ledger/analytics';
import { Mark } from './Mark';
import { StatusDot } from './ui/MotionPrimitives';

/**
 * Video 08 & Video 14: Restrained 3D perspective depth carousel for browsing top Debtors/Creditors.
 * Keyboard arrow + touch + click accessible, with flat reduced-motion fallback.
 */
export function DebtorsCarousel({
  items,
  role,
  onOpenParty,
}: {
  items: PartyRankItem[];
  role: 'debtors' | 'creditors';
  onOpenParty: (item: PartyRankItem) => void;
}) {
  const reduced = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const count = items.length;
  const safeIndex = count > 0 ? Math.min(activeIndex, count - 1) : 0;

  if (count === 0) return null;

  const step = (delta: number) => {
    setActiveIndex((prev) => (prev + delta + count) % count);
  };

  const getOffset = (idx: number) => {
    let diff = idx - safeIndex;
    if (diff > count / 2) diff -= count;
    if (diff < -count / 2) diff += count;
    return diff;
  };

  const active = items[safeIndex];

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={`Interactive ${role} depth carousel`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          step(1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          step(-1);
        }
      }}
      className="space-y-3 outline-none focus-visible:ring-2 focus-visible:ring-signal-accent rounded-xl"
    >
      <div className="relative flex h-[176px] items-center justify-center overflow-hidden rounded-xl border border-signal-line/60 bg-signal-base/45 px-2">
        {items.map((item, idx) => {
          const offset = getOffset(idx);
          const abs = Math.abs(offset);
          if (abs > 2) return null;
          const isCenter = offset === 0;
          const tone = item.alert ? 'warning' : item.isTbd ? 'copper' : role === 'debtors' ? 'receivable' : 'warning';
          const statusLabel = item.alert ? 'Review' : item.isTbd ? 'Rate TBD' : item.role;

          return (
            <motion.button
              key={item.partyCode}
              type="button"
              onClick={() => (isCenter ? onOpenParty(item) : setActiveIndex(idx))}
              initial={false}
              animate={
                reduced
                  ? {
                      opacity: isCenter ? 1 : 0.45,
                      x: offset * 124,
                      scale: isCenter ? 1 : 0.88,
                    }
                  : {
                      x: offset * 126,
                      scale: isCenter ? 1 : abs === 1 ? 0.86 : 0.72,
                      rotateY: offset * -18,
                      opacity: isCenter ? 1 : abs === 1 ? 0.62 : 0.25,
                      zIndex: 10 - abs,
                    }
              }
              transition={{ type: 'spring', stiffness: 320, damping: 28, mass: 0.75 }}
              style={{
                position: 'absolute',
                width: 210,
                transformPerspective: 900,
              }}
              className={`rounded-2xl border p-4 text-left shadow-sm cursor-pointer ${
                isCenter
                  ? role === 'debtors'
                    ? 'border-signal-accent/70 bg-signal-panel'
                    : 'border-signal-amber/70 bg-signal-panel'
                  : 'border-signal-line bg-signal-raised/85'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <StatusDot tone={tone} label={statusLabel} className="text-xs font-medium text-signal-muted" />
                <span className="font-mono text-xs tabular-nums text-signal-muted">
                  #{idx + 1}
                </span>
              </div>
              <p className="mt-2 truncate font-display text-sm font-bold text-signal-ink">
                {item.name}
              </p>
              <p
                className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                  role === 'debtors' ? 'text-signal-blue' : 'text-signal-amber'
                }`}
              >
                {formatINR(item.amount)}
              </p>
              <p className="mt-1.5 text-xs text-signal-muted">
                {item.sharePct.toFixed(1)}% share
                {item.interestPending > 0 ? ` · Int. ${formatINR(item.interestPending)}` : ''}
              </p>
            </motion.button>
          );
        })}
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label="Previous party"
            className="grid size-9 place-items-center rounded-lg border border-signal-line bg-signal-base text-signal-ink hover:bg-signal-raised cursor-pointer"
          >
            <Mark name="chevron" className="size-4 rotate-180" />
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label="Next party"
            className="grid size-9 place-items-center rounded-lg border border-signal-line bg-signal-base text-signal-ink hover:bg-signal-raised cursor-pointer"
          >
            <Mark name="chevron" className="size-4" />
          </button>
          <span className="ml-1 font-mono text-xs tabular-nums text-signal-muted">
            {String(safeIndex + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onOpenParty(active)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-signal-accent px-3 text-xs font-bold text-signal-action hover:bg-signal-accent-hover cursor-pointer"
        >
          <span>Open {active.name.split(' ')[0]}</span>
          <Mark name="diagonal" className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
