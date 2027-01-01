import { useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'framer-motion';
import { formatINR, round2 } from '../../ledger/engine';

interface AnimatedINRProps {
  value: number;
  showPaise?: boolean;
  className?: string;
}

const TICKER_SPRING = {
  stiffness: 135,
  damping: 22,
  mass: 0.75,
  restDelta: 0.5,
  restSpeed: 0.5,
};

const COUNT_SPRING = {
  stiffness: 160,
  damping: 24,
  mass: 0.7,
  restDelta: 0.05,
  restSpeed: 0.05,
};

/**
 * Smooth GPU-friendly Framer Motion currency ticker formatted in Indian numbering (₹1,58,400).
 * Starts at the exact initial value on mount and smoothly rolls whenever the value changes.
 */
export function AnimatedINR({ value, showPaise = false, className = '' }: AnimatedINRProps) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const reduced = useReducedMotion();
  const hasDecimals = showPaise || Math.abs(safeValue - Math.round(safeValue)) >= 0.005;

  const raw = useMotionValue(safeValue);
  const spring = useSpring(raw, TICKER_SPRING);
  const display = useTransform(spring, (latest) => {
    const snapped = Math.abs(latest - safeValue) < (hasDecimals ? 0.01 : 0.6) ? safeValue : latest;
    const rounded = hasDecimals ? round2(snapped) : Math.round(snapped);
    return formatINR(rounded, hasDecimals);
  });

  const prevRef = useRef(safeValue);
  const [pulseKey, setPulseKey] = useState(0);

  useEffect(() => {
    if (prevRef.current === safeValue) return;
    const delta = safeValue - prevRef.current;
    prevRef.current = safeValue;
    if (reduced || Math.abs(delta) < 0.001) {
      raw.jump(safeValue);
      return;
    }
    raw.set(safeValue);
    setPulseKey((k) => k + 1);
  }, [raw, reduced, safeValue]);

  if (reduced) {
    return <span className={`tabular-nums ${className}`}>{formatINR(safeValue, hasDecimals)}</span>;
  }

  return (
    <motion.span
      key={pulseKey}
      initial={pulseKey > 0 ? { scale: 1.045, opacity: 0.88 } : false}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
      className={`inline-block tabular-nums origin-left ${className}`}
    >
      {display}
    </motion.span>
  );
}

/**
 * Smooth Framer Motion integer counter for ledger counts (pending transfers, reminders, etc.).
 */
export function AnimatedCount({ value, className = '' }: { value: number; className?: string }) {
  const safeValue = Number.isFinite(value) ? Math.round(value) : 0;
  const reduced = useReducedMotion();

  const raw = useMotionValue(safeValue);
  const spring = useSpring(raw, COUNT_SPRING);
  const display = useTransform(spring, (latest) =>
    String(Math.abs(latest - safeValue) < 0.4 ? safeValue : Math.round(latest)),
  );

  const prevRef = useRef(safeValue);

  useEffect(() => {
    if (prevRef.current === safeValue) return;
    prevRef.current = safeValue;
    if (reduced) {
      raw.jump(safeValue);
      return;
    }
    raw.set(safeValue);
  }, [raw, reduced, safeValue]);

  if (reduced) {
    return <span className={`tabular-nums ${className}`}>{safeValue}</span>;
  }

  return <motion.span className={`inline-block tabular-nums ${className}`}>{display}</motion.span>;
}
