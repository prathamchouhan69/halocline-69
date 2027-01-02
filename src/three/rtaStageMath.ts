import type { LedgerBalances } from '../ledger/types';

export type StageMode = 'core' | 'helix' | 'layers';
export type StageFinish = 'obsidian' | 'sapphire' | 'brass';

export interface StageRatios {
  cashRatio: number;
  ucoRatio: number;
  axisRatio: number;
  receivableRatio: number;
  payableRatio: number;
  interestRatio: number;
  balanceSkew: number;
  isBalanced: boolean;
}

/**
 * Pure, DOM-free calculation mapping live ledger balances into bounded 3D proportions.
 * Keeps every visual node readable even when an account is ₹0 or slightly overdrawn.
 */
export function computeStageRatios(b: LedgerBalances): StageRatios {
  const absCash = Math.max(0, Math.abs(b.cash));
  const absUco = Math.max(0, Math.abs(b.uco));
  const absAxis = Math.max(0, Math.abs(b.axis));
  const liquidDenom = Math.max(absCash + absUco + absAxis, 1);

  const rec = Math.max(0, b.debtorsPrincipal);
  const pay = Math.max(0, b.creditorsPrincipal);
  const intr = Math.max(0, Math.abs(b.confirmedInterestReceivable));
  const totalBook = Math.max(rec + pay + liquidDenom + intr, 1);

  const netSpan = Math.max(rec + pay, 1);
  const balanceSkew = Math.max(-1, Math.min(1, (rec - pay) / netSpan));

  return {
    cashRatio: Math.max(0.14, absCash / liquidDenom),
    ucoRatio: Math.max(0.14, absUco / liquidDenom),
    axisRatio: Math.max(0.14, absAxis / liquidDenom),
    receivableRatio: Math.max(0.18, Math.min(1, rec / (totalBook * 0.65))),
    payableRatio: Math.max(0.18, Math.min(1, pay / (totalBook * 0.65))),
    interestRatio: Math.max(0.15, Math.min(1, intr / Math.max(rec * 0.25, 1))),
    balanceSkew,
    isBalanced: b.isBalanced,
  };
}

export function clampExploded(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function clampSpeed(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(0, Math.min(2.5, value));
}

export function goldenAnglePoint(index: number, total: number, baseRadius: number): { x: number; y: number; z: number } {
  const safeTotal = Math.max(total, 1);
  const t = (index + 0.5) / safeTotal;
  const phi = Math.acos(1 - 2 * t);
  const theta = index * Math.PI * (3 - Math.sqrt(5));
  const radius = baseRadius * (0.88 + 0.24 * Math.sin(index * 1.7));
  return {
    x: Math.sin(phi) * Math.cos(theta) * radius,
    y: Math.cos(phi) * radius * 0.72,
    z: Math.sin(phi) * Math.sin(theta) * radius,
  };
}
