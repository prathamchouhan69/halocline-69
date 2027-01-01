import { motion, useReducedMotion } from 'framer-motion';
import { formatINR } from '../ledger/engine';

export interface DonutDatum {
  key: string;
  label: string;
  value: number;
  count?: number;
  color: string;
  displayValue?: string;
}

/**
 * Video 02 (Dotted Donut) & Video 10 (Clickable Severity Donut).
 * Pure SVG so it renders cleanly in SSR, scales crisply on HiDPI, uses zero green,
 * and supports pointer + keyboard segment cross-filtering.
 */
export function DottedDonut({
  data,
  selectedKey,
  onSelect,
  variant = 'dotted',
  centerLabel,
  centerValue,
  ariaLabel,
  size = 188,
}: {
  data: DonutDatum[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  variant?: 'dotted' | 'segmented';
  centerLabel: string;
  centerValue: string;
  ariaLabel: string;
  size?: number;
}) {
  const reduced = useReducedMotion();
  const positive = data.filter((d) => d.value > 0);
  const total = positive.reduce((s, d) => s + d.value, 0);
  const cx = size / 2;
  const cy = size / 2;

  if (variant === 'dotted') {
    // 3 concentric rings of crisp dots proportional to segment share (Video 02 style)
    const rings = [
      { r: size * 0.42, count: 44, dotR: 2.35 },
      { r: size * 0.365, count: 38, dotR: 2.15 },
      { r: size * 0.31, count: 32, dotR: 1.9 },
    ];

    const slotColorFor = (fraction: number): DonutDatum | null => {
      if (total <= 0) return null;
      let acc = 0;
      for (const item of positive) {
        acc += item.value / total;
        if (fraction <= acc + 0.0001) return item;
      }
      return positive[positive.length - 1] ?? null;
    };

    return (
      <div className="relative mx-auto shrink-0" style={{ width: size, height: size }}>
        <svg
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={ariaLabel}
          className="h-full w-full"
        >
          {rings.map((ring, rIdx) =>
            Array.from({ length: ring.count }, (_, idx) => {
              const frac = idx / ring.count;
              const angle = frac * Math.PI * 2 - Math.PI / 2;
              const x = cx + Math.cos(angle) * ring.r;
              const y = cy + Math.sin(angle) * ring.r;
              const item = slotColorFor(frac);
              const isDimmed = selectedKey !== null && item?.key !== selectedKey;
              return (
                <circle
                  key={`${rIdx}-${idx}`}
                  cx={x.toFixed(2)}
                  cy={y.toFixed(2)}
                  r={ring.dotR}
                  fill={item ? item.color : 'var(--color-signal-track)'}
                  fillOpacity={item ? (isDimmed ? 0.2 : 0.92 - rIdx * 0.1) : 0.45}
                  style={{ cursor: item ? 'pointer' : 'default', transition: 'fill-opacity 180ms ease' }}
                  onClick={() => item && onSelect(item.key)}
                />
              );
            }),
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-signal-muted">
            {centerLabel}
          </span>
          <span className="mt-0.5 font-mono text-sm font-bold tabular-nums text-signal-ink">
            {centerValue}
          </span>
        </div>
      </div>
    );
  }

  // Segmented Donut with gap & clickable severity slices (Video 10 style)
  const radius = size * 0.36;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * radius;
  const gap = positive.length > 1 ? 4 : 0;
  let offset = 0;

  return (
    <div className="relative mx-auto shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={ariaLabel} className="h-full w-full -rotate-90">
        {total <= 0 ? (
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="var(--color-signal-track)"
            strokeWidth={strokeWidth}
          />
        ) : (
          positive.map((item) => {
            const share = item.value / total;
            const segLen = Math.max(share * circumference - gap, 2);
            const dashOffset = -offset;
            offset += share * circumference;
            const isSelected = selectedKey === item.key;
            const isDimmed = selectedKey !== null && !isSelected;

            return (
              <motion.circle
                key={item.key}
                cx={cx}
                cy={cy}
                r={radius}
                fill="none"
                stroke={item.color}
                strokeWidth={isSelected ? strokeWidth + 5 : strokeWidth}
                strokeDasharray={`${segLen} ${circumference}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
                opacity={isDimmed ? 0.28 : 1}
                style={{ cursor: 'pointer' }}
                whileTap={reduced ? undefined : { scale: 0.98 }}
                tabIndex={0}
                role="button"
                aria-label={`${item.label}: ${item.displayValue ?? formatINR(item.value)}${item.count != null ? ` (${item.count})` : ''}`}
                onClick={() => onSelect(item.key)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(item.key);
                  }
                }}
              />
            );
          })
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-signal-muted">
          {centerLabel}
        </span>
        <span className="mt-0.5 font-mono text-sm font-bold tabular-nums text-signal-ink">
          {centerValue}
        </span>
      </div>
    </div>
  );
}
