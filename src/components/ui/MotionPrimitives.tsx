import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'framer-motion';

export type StatusTone =
  | 'active'
  | 'balanced'
  | 'liquid'
  | 'receivable'
  | 'interest'
  | 'pending'
  | 'warning'
  | 'copper'
  | 'error'
  | 'idle';

const STATUS_DOT_COLOR: Record<StatusTone, string> = {
  active: 'bg-signal-accent',
  balanced: 'bg-signal-accent',
  liquid: 'bg-signal-cyan',
  receivable: 'bg-signal-blue',
  interest: 'bg-signal-violet',
  pending: 'bg-signal-brass',
  warning: 'bg-signal-amber',
  copper: 'bg-signal-copper',
  error: 'bg-signal-rose',
  idle: 'bg-signal-muted',
};

/**
 * Video 09: Compact semantic status dot. Always paired with readable text or accessible label.
 */
export function StatusDot({
  tone,
  label,
  className = '',
  showLabel = true,
  decorative = false,
}: {
  tone: StatusTone;
  label: string;
  className?: string;
  showLabel?: boolean;
  decorative?: boolean;
}) {
  return (
    <span aria-hidden={decorative || undefined} className={`inline-flex items-center gap-1.5 text-xs ${className}`}>
      <span
        aria-hidden="true"
        className={`inline-block size-2 shrink-0 rounded-full ${STATUS_DOT_COLOR[tone]}`}
      />
      {showLabel ? <span>{label}</span> : decorative ? null : <span className="sr-only">{label}</span>}
    </span>
  );
}

/**
 * Shared GPU-only 3D hover tilt + subtle dual-tone cursor sheen hook.
 * Automatically disables tilt on touch pointers and when prefers-reduced-motion is enabled.
 */
export function useTiltMotion<T extends HTMLElement = HTMLElement>(
  maxTilt = 4,
  enabled = true,
) {
  const reduced = useReducedMotion();
  const ref = useRef<T | null>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const glowX = useMotionValue(50);
  const glowY = useMotionValue(50);
  const glowOpacity = useMotionValue(0);

  const rotateX = useSpring(rawY, { stiffness: 300, damping: 24, mass: 0.65 });
  const rotateY = useSpring(rawX, { stiffness: 300, damping: 24, mass: 0.65 });
  const smoothGlowOpacity = useSpring(glowOpacity, { stiffness: 260, damping: 26 });
  const sheen = useMotionTemplate`radial-gradient(380px circle at ${glowX}% ${glowY}%, color-mix(in srgb, var(--color-signal-accent) 12%, transparent), color-mix(in srgb, var(--color-signal-violet) 5%, transparent) 38%, transparent 66%)`;

  const canTilt = enabled && !reduced;

  const handlePointerMove = (e: ReactPointerEvent<T>) => {
    if (!canTilt || e.pointerType === 'touch' || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    rawX.set((px - 0.5) * 2 * maxTilt);
    rawY.set(-(py - 0.5) * 2 * maxTilt);
    glowX.set(px * 100);
    glowY.set(py * 100);
    glowOpacity.set(1);
  };

  const handlePointerLeave = () => {
    rawX.set(0);
    rawY.set(0);
    glowOpacity.set(0);
  };

  return {
    ref,
    reduced,
    canTilt,
    sheen,
    smoothGlowOpacity,
    tiltStyle: canTilt
      ? {
          rotateX,
          rotateY,
          transformPerspective: 1100,
          transformStyle: 'preserve-3d' as const,
        }
      : undefined,
    handlePointerMove,
    handlePointerLeave,
  };
}

/**
 * Reusable Framer Motion entrance + 3D hover tilt card with subtle cursor sheen.
 * Respects prefers-reduced-motion and renders valid markup cleanly during SSR.
 */
export function TiltCard({
  children,
  className = '',
  delay = 0,
  maxTilt = 4,
  immediate = false,
  interactive = true,
  as = 'div',
  ariaLabel,
  ariaLabelledBy,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  maxTilt?: number;
  immediate?: boolean;
  interactive?: boolean;
  as?: 'div' | 'article' | 'section';
  ariaLabel?: string;
  ariaLabelledBy?: string;
}) {
  const {
    ref,
    reduced,
    canTilt,
    sheen,
    smoothGlowOpacity,
    tiltStyle,
    handlePointerMove,
    handlePointerLeave,
  } = useTiltMotion<HTMLDivElement>(maxTilt, interactive);

  const MotionTag = as === 'article' ? motion.article : as === 'section' ? motion.section : motion.div;

  const motionProps = reduced
    ? { initial: false as const }
    : immediate
      ? {
          initial: { opacity: 0.92, y: 12, scale: 0.992 },
          animate: { opacity: 1, y: 0, scale: 1 },
          transition: { duration: 0.36, delay, ease: [0.16, 1, 0.3, 1] as const },
        }
      : {
          initial: { opacity: 0, y: 16, scale: 0.988 },
          whileInView: { opacity: 1, y: 0, scale: 1 },
          viewport: { once: true, amount: 'some' as const },
          transition: { duration: 0.38, delay, ease: [0.16, 1, 0.3, 1] as const },
        };

  return (
    <MotionTag
      ref={ref}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={tiltStyle}
      {...motionProps}
      className={`relative will-change-transform ${className}`}
    >
      {children}
      {canTilt && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
          style={{ background: sheen, opacity: smoothGlowOpacity }}
        />
      )}
    </MotionTag>
  );
}

/**
 * Accessible native button variant of TiltCard for interactive financial metric tiles.
 */
export function TiltButton({
  children,
  onClick,
  className = '',
  delay = 0,
  maxTilt = 4.2,
  ariaLabel,
  ariaPressed,
}: {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
  delay?: number;
  maxTilt?: number;
  ariaLabel?: string;
  ariaPressed?: boolean;
}) {
  const {
    ref,
    reduced,
    canTilt,
    sheen,
    smoothGlowOpacity,
    tiltStyle,
    handlePointerMove,
    handlePointerLeave,
  } = useTiltMotion<HTMLButtonElement>(maxTilt, true);

  return (
    <motion.button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={tiltStyle}
      initial={reduced ? false : { opacity: 0.92, y: 10, scale: 0.99 }}
      animate={reduced ? undefined : { opacity: 1, y: 0, scale: 1 }}
      whileTap={reduced ? undefined : { scale: 0.99 }}
      transition={{ duration: 0.32, delay, ease: [0.16, 1, 0.3, 1] }}
      className={`relative overflow-hidden will-change-transform ${className}`}
    >
      {children}
      {canTilt && (
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
          style={{ background: sheen, opacity: smoothGlowOpacity }}
        />
      )}
    </motion.button>
  );
}

// Golden-angle particle field derived from ṚTA by KARM's hexagonal emblem geometry.
const PARTICLE_POINTS = Array.from({ length: 64 }, (_, i) => {
  const angle = i * Math.PI * (3 - Math.sqrt(5));
  const ring = 26 + Math.sqrt(i / 64) * 96;
  const cx = 218 + Math.cos(angle) * ring * 1.18;
  const cy = 139 + Math.sin(angle) * ring * 0.78;
  return {
    id: i,
    cx: Number(cx.toFixed(1)),
    cy: Number(cy.toFixed(1)),
    r: i % 7 === 0 ? 2.4 : i % 3 === 0 ? 1.7 : 1.15,
    accent: i % 5 === 0,
    factor: 0.16 + ((i * 37) % 100) / 160,
  };
});

/**
 * Video 05: Gentle pointer/touch-reactive particle silhouette derived from ṚTA by KARM's logo mark.
 * Completely STILL at rest (no idle loop). Responds only on interaction and respects reduced motion.
 */
export function LogoParticleField({
  balanced,
  pointerOffset,
}: {
  balanced: boolean;
  pointerOffset: { x: number; y: number };
}) {
  const reduced = useReducedMotion();
  const dx = reduced ? 0 : pointerOffset.x * 16;
  const dy = reduced ? 0 : pointerOffset.y * 12;

  return (
    <svg viewBox="0 0 440 280" aria-hidden="true" className="pointer-events-none h-full w-full">
      <defs>
        <radialGradient id="rta-orb-haze">
          <stop stopColor="var(--color-signal-accent)" stopOpacity=".24" />
          <stop offset="1" stopColor="var(--color-signal-accent)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="218" cy="139" r="136" fill="url(#rta-orb-haze)" />
      {/* ṚTA by KARM hexagonal anchor frame */}
      <path
        d="M218 76 272 107v64l-54 31-54-31v-64l54-31Z"
        fill="none"
        stroke={balanced ? 'var(--color-signal-accent)' : 'var(--color-signal-amber)'}
        strokeOpacity=".22"
        strokeWidth="1.2"
        style={{
          transform: `translate(${(dx * 0.3).toFixed(2)}px, ${(dy * 0.3).toFixed(2)}px)`,
          transition: 'transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
      {/* Emblem anchor ring */}
      <circle
        cx="218"
        cy="139"
        r="58"
        fill="none"
        stroke={balanced ? 'var(--color-signal-accent)' : 'var(--color-signal-amber)'}
        strokeOpacity=".28"
        strokeWidth="1"
        strokeDasharray="2 6"
        style={{
          transform: `translate(${(dx * 0.25).toFixed(2)}px, ${(dy * 0.25).toFixed(2)}px)`,
          transition: 'transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
      <circle
        cx="218"
        cy="139"
        r="92"
        fill="none"
        stroke="var(--color-signal-blue)"
        strokeOpacity=".18"
        strokeWidth="0.9"
        style={{
          transform: `translate(${(-dx * 0.18).toFixed(2)}px, ${(-dy * 0.18).toFixed(2)}px)`,
          transition: 'transform 340ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
      {PARTICLE_POINTS.map((pt) => {
        const tx = (dx * pt.factor).toFixed(2);
        const ty = (dy * pt.factor).toFixed(2);
        const fill = !balanced && pt.accent
          ? 'var(--color-signal-amber)'
          : pt.id % 11 === 0
            ? 'var(--color-signal-brass)'
            : pt.id % 7 === 0
              ? 'var(--color-signal-violet)'
              : pt.accent
                ? 'var(--color-signal-accent)'
                : pt.id % 3 === 0
                  ? 'var(--color-signal-cyan)'
                  : 'var(--color-signal-blue)';
        return (
          <circle
            key={pt.id}
            cx={pt.cx}
            cy={pt.cy}
            r={pt.r}
            fill={fill}
            fillOpacity={pt.accent || pt.id % 7 === 0 ? 0.85 : 0.44}
            style={{
              transform: `translate(${tx}px, ${ty}px)`,
              transition: 'transform 320ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          />
        );
      })}
      {/* Crosshair ticks */}
      <path d="M56 139h324M218 8v262" stroke="var(--color-signal-blue)" strokeOpacity=".12" strokeDasharray="3 6" />
      <path d="M368 64h10m-5-5v10M66 208h10m-5-5v10" stroke="var(--color-signal-accent)" strokeOpacity=".45" />
    </svg>
  );
}

const FLUX_DOTS = Array.from({ length: 16 }, (_, i) => {
  const angle = (i / 16) * Math.PI * 2;
  const r = i % 2 === 0 ? 11 : 7.5;
  return {
    id: i,
    x: 16 + Math.cos(angle) * r,
    y: 16 + Math.sin(angle) * r,
    accent: i % 4 === 0,
  };
});

/**
 * Video 13: Transient particle loading indicator for active Flux / AI parse states only.
 * Never loops while idle; unmounts or stays still when active === false.
 */
export function FluxLoadingParticle({
  active,
  label = 'Working',
  size = 32,
}: {
  active: boolean;
  label?: string;
  size?: number;
}) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (!active || reduced) return;
    const id = window.setInterval(() => setPhase((p) => (p + 1) % 360), 50);
    return () => window.clearInterval(id);
  }, [active, reduced]);

  if (!active) return null;

  return (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-2 text-xs font-medium text-signal-accent">
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-hidden="true"
        className="shrink-0"
      >
        <g transform={reduced ? undefined : `rotate(${phase} 16 16)`}>
          {FLUX_DOTS.map((d) => (
            <circle
              key={d.id}
              cx={d.x}
              cy={d.y}
              r={d.accent ? 1.8 : 1.1}
              fill={d.accent ? 'var(--color-signal-amber)' : 'var(--color-signal-accent)'}
              fillOpacity={d.accent ? 0.95 : 0.6}
            />
          ))}
        </g>
        <circle cx="16" cy="16" r="2.2" fill="var(--color-signal-accent)" />
      </svg>
      <span>{label}</span>
    </span>
  );
}
