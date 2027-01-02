import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion, useDragControls, useReducedMotion } from 'framer-motion';
import { SPRINGS, triggerHaptic } from '../../lib/motion';
import { Mark, type MarkName } from '../Mark';
export { AnimatedINR, AnimatedCount } from './AnimatedNumber';

/* ── Button ── */
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  haptic?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  haptic = false,
  className = '',
  onClick,
  children,
  ...rest
}: ButtonProps) {
  const variantClasses =
    variant === 'primary'
      ? 'bg-signal-accent text-signal-action font-bold hover:bg-signal-accent-hover'
      : variant === 'danger'
        ? 'bg-signal-danger text-white font-semibold hover:bg-signal-danger-hover'
        : variant === 'ghost'
          ? 'bg-transparent text-signal-muted font-medium hover:bg-signal-raised hover:text-signal-ink'
          : 'border border-signal-line bg-signal-panel text-signal-ink font-semibold hover:bg-signal-raised';

  const sizeClasses =
    size === 'lg'
      ? 'min-h-12 px-5 text-sm rounded-2xl'
      : size === 'sm'
        ? 'min-h-11 px-3.5 text-xs rounded-xl'
        : 'min-h-11 px-4 text-sm rounded-xl';

  return (
    <button
      {...rest}
      onClick={(e) => {
        if (haptic) triggerHaptic(10);
        onClick?.(e);
      }}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-[transform,background-color,color,border-color] duration-150 motion-safe:active:scale-[0.97] disabled:opacity-50 disabled:cursor-not-allowed ${variantClasses} ${sizeClasses} ${className}`}
    >
      {children}
    </button>
  );
}

/* ── Card ── */
export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`rounded-2xl border border-signal-line bg-signal-panel ${className}`}>
      {children}
    </div>
  );
}

/* ── Avatar ── */
export function Avatar({
  emoji,
  name,
  size = 'sm',
  className = '',
}: {
  emoji?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const initial = (name.trim()[0] || 'K').toUpperCase();
  const dims =
    size === 'lg' ? 'size-14 text-2xl rounded-2xl' : size === 'md' ? 'size-10 text-base rounded-xl' : 'size-8 text-sm rounded-lg';
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center border border-signal-accent/30 bg-signal-raised font-display font-bold text-signal-accent select-none ${dims} ${className}`}
    >
      {emoji ? emoji : initial}
    </span>
  );
}

/* ── Skeleton Loader ── */
export function ViewSkeleton({ label = 'Loading view' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <div className="rta-skeleton h-28 w-full rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rta-skeleton h-24 rounded-2xl" />
        <div className="rta-skeleton h-24 rounded-2xl" />
        <div className="rta-skeleton h-24 rounded-2xl" />
        <div className="rta-skeleton h-24 rounded-2xl" />
      </div>
      <div className="rta-skeleton h-52 w-full rounded-2xl" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

/* ── EmptyState ── */
export function EmptyState({
  icon = 'note',
  title,
  description,
  action,
}: {
  icon?: MarkName;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-signal-line bg-signal-panel/70 px-6 py-10 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-signal-raised text-signal-accent">
        <Mark name={icon} className="size-6" />
      </span>
      <h3 className="mt-3 font-display text-base font-semibold text-signal-ink">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-signal-muted">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ── BottomSheet (drag-to-dismiss on mobile, centered dialog on desktop) ── */
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  maxWidthClass?: string;
}) {
  const reduced = useReducedMotion();
  const dragControls = useDragControls();
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/72 backdrop-blur-[2px]"
          />
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.985 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.985, transition: { duration: 0.14, ease: 'easeIn' } }}
            transition={reduced ? { duration: 0.12 } : SPRINGS.snappy}
            drag={reduced ? false : 'y'}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 260 }}
            dragElastic={{ top: 0, bottom: 0.45 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 500) {
                triggerHaptic(8);
                onClose();
              }
            }}
            className={`relative z-10 w-full ${maxWidthClass} max-h-[88dvh] overflow-y-auto rounded-t-[28px] border border-signal-line bg-signal-panel px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2 text-signal-ink shadow-2xl sm:rounded-3xl sm:p-6`}
          >
            <div
              aria-hidden="true"
              onPointerDown={(e) => { if (!reduced) dragControls.start(e); }}
              className="mx-auto mb-2 flex w-16 touch-none items-center justify-center py-2 sm:hidden cursor-grab active:cursor-grabbing"
            >
              <span className="h-1.5 w-10 rounded-full bg-signal-line" />
            </div>
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id={titleId} className="font-display text-lg font-bold tracking-tight text-signal-ink">
                  {title}
                </h2>
                {subtitle && <p className="mt-0.5 text-sm text-signal-muted">{subtitle}</p>}
              </div>
              <button
                type="button"
                aria-label={`Close ${title}`}
                onClick={onClose}
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-signal-line text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"
              >
                <Mark name="close" className="size-4" />
              </button>
            </div>
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ── Toast System ── */
export type ToastKind = 'success' | 'info' | 'error';

interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

interface ToastContextValue {
  toast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seqRef = useRef(0);
  const reduced = useReducedMotion();

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback((message: string, kind: ToastKind = 'success') => {
    seqRef.current += 1;
    const id = seqRef.current;
    if (kind === 'success') triggerHaptic([10, 24, 10]);
    else if (kind === 'error') triggerHaptic([24, 30, 24]);
    setItems((prev) => [...prev.slice(-2), { id, message, kind }]);
    window.setTimeout(() => dismiss(id), 3200);
  }, [dismiss]);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(5.2rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 md:bottom-6 md:left-auto md:right-6 md:items-end print:hidden"
      >
        <AnimatePresence>
          {items.map((item) => {
            const tone =
              item.kind === 'error'
                ? 'border-signal-rose/45 text-signal-rose'
                : item.kind === 'success'
                  ? 'border-signal-accent/45 text-signal-accent'
                  : 'border-signal-line text-signal-ink';
            return (
              <motion.div
                key={item.id}
                role={item.kind === 'error' ? 'alert' : 'status'}
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.96 }}
                transition={reduced ? { duration: 0.14 } : SPRINGS.snappy}
                className={`pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-2xl border bg-signal-panel px-4 py-3 text-sm font-medium shadow-2xl ${tone}`}
              >
                <Mark
                  name={item.kind === 'error' ? 'warning' : item.kind === 'success' ? 'check' : 'assist'}
                  className="size-4 shrink-0"
                />
                <span className="text-signal-ink">{item.message}</span>
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => dismiss(item.id)}
                  className="ml-1 grid size-8 shrink-0 place-items-center rounded-lg text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"
                >
                  <Mark name="close" className="size-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) return { toast: () => undefined };
  return ctx;
}

/* ── ConfettiBurst (GPU-only celebration moment) ── */
const CONFETTI_PIECES = Array.from({ length: 16 }, (_, i) => {
  const angle = (i / 16) * Math.PI * 2;
  const dist = 56 + (i % 4) * 24;
  return {
    id: i,
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist - 28,
    rotate: (i % 2 === 0 ? 1 : -1) * (120 + i * 18),
    color: i % 3 === 0 ? 'var(--color-signal-accent)' : i % 3 === 1 ? 'var(--color-signal-cyan)' : 'var(--color-signal-amber)',
  };
});

export function ConfettiBurst({ fireKey }: { fireKey: number }) {
  const reduced = useReducedMotion();
  if (!fireKey || reduced) return null;

  return (
    <div
      key={fireKey}
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-1/3 z-[70] flex justify-center overflow-visible print:hidden"
    >
      <div className="relative h-0 w-0">
        {CONFETTI_PIECES.map((piece) => (
          <motion.span
            key={piece.id}
            initial={{ x: 0, y: 0, scale: 1, opacity: 1, rotate: 0 }}
            animate={{ x: piece.x, y: piece.y, scale: 0.4, opacity: 0, rotate: piece.rotate }}
            transition={{ duration: 0.68, ease: [0.16, 1, 0.3, 1] }}
            style={{ backgroundColor: piece.color }}
            className="absolute left-0 top-0 h-2.5 w-2.5 rounded-sm"
          />
        ))}
      </div>
    </div>
  );
}
