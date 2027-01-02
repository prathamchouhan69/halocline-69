import { useEffect, useRef, useState } from 'react';
import { formatINR } from '../ledger/engine';
import type { LedgerBalances } from '../ledger/types';
import type { StageFinish, StageMode } from '../three/rtaStageMath';
import { Mark } from './Mark';
import { MotionStage3D, type MotionStage3DHandle } from './MotionStage3D';

const MODES: Array<{ id: StageMode; label: string }> = [
  { id: 'core', label: 'Capital Orb' },
  { id: 'helix', label: 'DNA Helix' },
  { id: 'layers', label: 'Exploded' },
];

const FINISHES: Array<{ id: StageFinish; label: string; swatch: string }> = [
  { id: 'obsidian', label: 'Obsidian', swatch: 'bg-[#1f2c44]' },
  { id: 'sapphire', label: 'Sapphire', swatch: 'bg-[#4ca9ff]' },
  { id: 'brass', label: 'Brass', swatch: 'bg-[#c9a555]' },
];

/**
 * Full-viewport 3D Motion Lab with a single collapsible bottom control dock
 * (zero viewport clutter, zero backdrop-blur over WebGL, keyboard toggle H).
 */
export function MotionLabView({
  balances,
  onOpenOverview,
}: {
  balances: LedgerBalances;
  onOpenOverview: () => void;
}) {
  const stageRef = useRef<MotionStage3DHandle>(null);
  const [mode, setMode] = useState<StageMode>('core');
  const [finish, setFinish] = useState<StageFinish>('obsidian');
  const [exploded, setExploded] = useState(0.55);
  const [speed, setSpeed] = useState(1);
  const [dockOpen, setDockOpen] = useState(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'h') setDockOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="relative h-[calc(100dvh-13.5rem)] min-h-[480px] w-full overflow-hidden rounded-3xl border border-signal-line bg-signal-panel">
      {/* Unobstructed full-bleed 3D canvas */}
      <MotionStage3D
        ref={stageRef}
        balances={balances}
        mode={mode}
        finish={finish}
        exploded={exploded}
        speed={speed}
      />

      {/* Minimal top-left spec readout (solid/rgba surface — no backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-2xl border border-signal-line bg-signal-base/90 px-3.5 py-2.5 text-xs text-signal-ink sm:left-4 sm:top-4">
        <p className="font-display text-sm font-bold tracking-tight">
          ṚTA 3D Motion Lab
        </p>
        <p className="mt-0.5 font-mono tabular-nums text-signal-muted">
          Net <span className="font-semibold text-signal-accent">{formatINR(balances.netInclConfirmedInterest)}</span>
          {' · '}
          Liquid <span className="font-semibold text-signal-cyan">{formatINR(balances.totalLiquid)}</span>
        </p>
        <p className="mt-0.5 text-[11px] text-signal-muted">
          {balances.isBalanced ? 'Balanced DR = CR' : 'Out of balance'} · Drag to orbit · Scroll to zoom
        </p>
      </div>

      {/* Top-right compact legend swatch key (solid surface, zero pulsating dots) */}
      <div className="absolute right-4 top-4 z-10 hidden items-center gap-3 rounded-2xl border border-signal-line bg-signal-base/90 px-3.5 py-2 text-xs text-signal-muted sm:flex">
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-signal-cyan" />Liquid</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-signal-blue" />Receivables</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-signal-violet" />Interest</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-signal-rose" />Payables</span>
      </div>

      {/* Unified Collapsible Bottom Control Dock (Cinema / Zen toggle) */}
      <div className="absolute inset-x-0 bottom-3 z-20 flex flex-col items-center px-3 sm:bottom-3.5">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          aria-expanded={dockOpen}
          className="mb-1.5 inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-signal-line bg-signal-base/92 px-3 text-[11px] font-semibold text-signal-ink hover:bg-signal-raised cursor-pointer"
        >
          <Mark name="layers" className="size-3 text-signal-accent" />
          <span>{dockOpen ? 'Hide Controls (H)' : 'Show Controls (H)'}</span>
        </button>

        {dockOpen && (
          <div className="flex w-fit max-w-full flex-wrap items-center justify-center gap-2 overflow-x-auto rounded-2xl border border-signal-line bg-signal-base/94 px-3 py-2 text-xs text-signal-ink shadow-2xl shadow-black/45 lg:flex-nowrap lg:justify-between lg:gap-2.5">
            {/* Mode Switcher */}
            <div className="flex shrink-0 items-center gap-0.5 rounded-xl border border-signal-line bg-signal-panel p-0.5" role="group" aria-label="3D scene mode">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`min-h-8 rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    mode === m.id
                      ? 'bg-signal-accent text-signal-action'
                      : 'text-signal-muted hover:bg-signal-raised hover:text-signal-ink'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Material Finish Swatches */}
            <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Material finish">
              {FINISHES.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFinish(f.id)}
                  aria-pressed={finish === f.id}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium whitespace-nowrap cursor-pointer ${
                    finish === f.id
                      ? 'border-signal-accent bg-signal-raised text-signal-ink'
                      : 'border-signal-line text-signal-muted hover:text-signal-ink'
                  }`}
                >
                  <span className={`size-2.5 rounded-full ring-1 ring-white/35 ${f.swatch}`} />
                  <span className="hidden sm:inline">{f.label}</span>
                </button>
              ))}
            </div>

            {/* Exploded View Slider */}
            <label className="flex shrink-0 items-center gap-1.5 text-signal-muted">
              <span className="whitespace-nowrap text-[11px] font-medium">Explode</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={exploded}
                onChange={(e) => setExploded(Number(e.target.value))}
                className="w-14 accent-[var(--color-signal-accent)] xl:w-18 cursor-pointer"
              />
            </label>

            {/* Speed Slider */}
            <label className="flex shrink-0 items-center gap-1.5 text-signal-muted">
              <span className="whitespace-nowrap text-[11px] font-medium">Motion</span>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="w-14 accent-[var(--color-signal-violet)] xl:w-18 cursor-pointer"
              />
            </label>

            {/* Camera Reset & Back */}
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => stageRef.current?.resetCamera()}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-signal-line px-2.5 text-xs font-semibold text-signal-ink hover:bg-signal-raised cursor-pointer"
              >
                <Mark name="reset" className="size-3.5" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                onClick={onOpenOverview}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-signal-line px-2.5 text-xs font-semibold text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"
              >
                <Mark name="overview" className="size-3.5" />
                <span className="hidden sm:inline">Overview</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
