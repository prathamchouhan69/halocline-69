import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBalances, postDraft } from './engine.ts';
import { createInitialLedgerState } from './seed.ts';
import { buildDashboardAnalytics } from './analytics.ts';

test('buildDashboardAnalytics computes honest opening figures and zero fabricated cashflow', () => {
  const state = createInitialLedgerState();
  const balances = computeBalances(state);
  const a = buildDashboardAnalytics(state, balances, { from: '', to: '' }, '2027-01-01');

  assert.equal(a.periodTotals.inflow, 0);
  assert.equal(a.periodTotals.outflow, 0);
  assert.equal(a.accountSplit.reduce((s, x) => s + x.balance, 0), balances.totalLiquid);
  assert.equal(a.debtorsRanking[0].name.length > 0, true);
  assert.ok(a.concentrationTop3Pct > 0 && a.concentrationTop3Pct <= 100);
  assert.ok(a.projectedMonthlyPayable >= 2700); // Bittu recurring interest memo
  assert.ok(a.agingBuckets.some((b) => b.key === 'week' && b.count >= 1)); // Bittu due 2027-01-02
});

test('buildDashboardAnalytics respects global date range and tracks cashflow + expenses strictly from journal', () => {
  let state = createInitialLedgerState();
  const r1 = postDraft(
    {
      draftId: 'D-EXP-1',
      mode: 'E',
      voucherModes: ['E'],
      date: '2027-01-03',
      partyCode: null,
      partyName: null,
      fromPartyCode: null,
      toPartyCode: null,
      amount: 650,
      source: 'CASH',
      destination: null,
      splits: [{ kind: 'EXPENSE', amount: 650, category: 'Fuel' }],
      remark: 'Fuel 650',
      rawPrompt: 'Fuel 650 cash',
      passThrough: null,
      reference: null,
      originalVoucherId: null,
      closeCounts: null,
      netPositionWarning: null,
      missingFields: [],
    },
    state,
    { rawPrompt: 'Fuel 650 cash', acknowledgeNetDecrease: true, acknowledgeNegativeBalance: false },
  );
  assert.equal(r1.ok, true);
  state = r1.state;

  const r2 = postDraft(
    {
      draftId: 'D-REC-1',
      mode: 'R',
      voucherModes: ['R'],
      date: '2027-01-10',
      partyCode: state.parties.find((p) => p.canonicalName.toLowerCase().includes('rama'))?.partyCode ?? null,
      partyName: 'Rama bhaiya',
      fromPartyCode: null,
      toPartyCode: null,
      amount: 5000,
      source: 'UCO',
      destination: null,
      splits: [{ kind: 'PRINCIPAL', amount: 5000 }],
      remark: 'Received 5000 UCO',
      rawPrompt: 'Rama gave 5000 uco',
      passThrough: null,
      reference: null,
      originalVoucherId: null,
      closeCounts: null,
      netPositionWarning: null,
      missingFields: [],
    },
    state,
    { rawPrompt: 'Rama gave 5000 uco', acknowledgeNetDecrease: false, acknowledgeNegativeBalance: false },
  );
  assert.equal(r2.ok, true);
  state = r2.state;

  const balances = computeBalances(state);
  const full = buildDashboardAnalytics(state, balances, { from: '', to: '' }, '2027-01-10');
  assert.equal(full.periodTotals.inflow, 5000);
  assert.equal(full.periodTotals.outflow, 650);
  assert.equal(full.periodTotals.expenses, 650);
  assert.equal(full.expenseByCategory[0].amount, 650);

  // Filter strictly to 2027-01-01..2027-01-05 -> excludes 2027-01-10 inflow
  const early = buildDashboardAnalytics(state, balances, { from: '2027-01-01', to: '2027-01-05' }, '2027-01-10');
  assert.equal(early.periodTotals.inflow, 0);
  assert.equal(early.periodTotals.outflow, 650);

  // Account filter strictly to UCO -> sees only ₹5,000 inflow
  const ucoOnly = buildDashboardAnalytics(state, balances, { from: '', to: '' }, '2027-01-10', 'UCO');
  assert.equal(ucoOnly.periodTotals.inflow, 5000);
  assert.equal(ucoOnly.periodTotals.outflow, 0);
});
