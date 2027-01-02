import assert from 'node:assert/strict';
import test from 'node:test';
import { computeBalances } from '../ledger/engine';
import { createInitialLedgerState } from '../ledger/seed';
import {
  clampExploded,
  clampSpeed,
  computeStageRatios,
  goldenAnglePoint,
} from './rtaStageMath';

test('computeStageRatios produces bounded non-zero visual proportions for the live 01 Jan 2027 ledger', () => {
  const balances = computeBalances(createInitialLedgerState());
  const ratios = computeStageRatios(balances);
  assert.equal(ratios.isBalanced, true);
  assert.ok(ratios.cashRatio > ratios.ucoRatio, 'Cash should scale larger than UCO');
  assert.ok(ratios.axisRatio >= 0.14, '₹0 Axis node should stay readable');
  assert.ok(ratios.receivableRatio > 0 && ratios.receivableRatio <= 1);
  assert.ok(ratios.payableRatio > 0 && ratios.payableRatio <= 1);
  assert.ok(ratios.interestRatio > 0 && ratios.interestRatio <= 1);
  assert.ok(ratios.balanceSkew > 0, 'Receivables exceed payables on 01 Jan 2027');
});

test('computeStageRatios handles zero and negative balances safely without NaN', () => {
  const balances = computeBalances(createInitialLedgerState());
  const ratios = computeStageRatios({
    ...balances,
    cash: -5000,
    uco: 0,
    axis: 0,
    debtorsPrincipal: 0,
    creditorsPrincipal: 0,
    confirmedInterestReceivable: 0,
    isBalanced: false,
  });
  for (const val of Object.values(ratios)) {
    if (typeof val === 'number') {
      assert.ok(Number.isFinite(val), `Expected finite ratio, got ${val}`);
    }
  }
  assert.equal(ratios.isBalanced, false);
});

test('clampExploded, clampSpeed, and goldenAnglePoint stay deterministic and bounded', () => {
  assert.equal(clampExploded(-1), 0);
  assert.equal(clampExploded(2.4), 1);
  assert.equal(clampExploded(Number.NaN), 0);
  assert.equal(clampSpeed(-0.5), 0);
  assert.equal(clampSpeed(9), 2.5);
  assert.equal(clampSpeed(Number.POSITIVE_INFINITY), 1);

  const a = goldenAnglePoint(0, 120, 3);
  const b = goldenAnglePoint(60, 120, 3);
  assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z));
  assert.notEqual(a.y, b.y);
});
