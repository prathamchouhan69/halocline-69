import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialLedgerState } from './seed';
import {
  addParty,
  computeBalances,
  filterByDateRange,
  finalizePendingTransfer,
  getDateRangePreset,
  postDraft,
  previewDraft,
  reconcileAccount,
  reverseVoucher,
  summarizeJournalRange,
  verifyOpeningBalance,
} from './engine';
import { applyClarificationAnswer, parseShorthandPrompt } from './parser';

test('opening balance matches exact verified 01 Jan 2027 totals and balances DR === CR', () => {
  const state = createInitialLedgerState();
  const report = verifyOpeningBalance(state);
  assert.equal(report.passed, true, JSON.stringify(report.checks.filter((c) => !c.ok)));
  const b = computeBalances(state);
  assert.equal(b.debtorsPrincipal, 349700);
  assert.equal(b.confirmedInterestReceivable, 17000);
  assert.equal(b.cash, 102500);
  assert.equal(b.axis, 0);
  assert.equal(b.uco, 1200);
  assert.equal(b.totalLiquid, 103700);
  assert.equal(b.creditorsPrincipal, 312000);
  assert.equal(b.netExclInterest, 141400);
  assert.equal(b.netInclConfirmedInterest, 158400);
  assert.deepEqual(b.tbdInterestParties, ['Amit chacha']);
  assert.equal(state.futureMemos.length, 2);
  assert.equal(state.parties.filter((p) => p.status === 'Settled').length, 5);
  assert.equal(b.partyBalances.filter((p) => p.principalReceivable > 0).length, 16);
  assert.equal(b.partyBalances.filter((p) => p.principalPayable > 0).length, 5);
  assert.equal(b.partyBalances.find((p) => p.partyCode === 'P0026')?.canonicalName, 'Scooty');
  assert.equal(b.partyBalances.find((p) => p.partyCode === 'P0026')?.principalReceivable, 6000);
});

test('split receipt "01/01 R Amit 12000 C P10000 I2000" posts cleanly without touching pending interest', () => {
  const state = createInitialLedgerState();
  const parsed = parseShorthandPrompt('01/01 R Amit 12000 C P10000 I2000', state);
  assert.equal(parsed.status, 'complete');
  assert.ok(parsed.draft);
  assert.equal(parsed.draft.partyCode, 'P0004');
  assert.equal(parsed.draft.splits.length, 2);
  assert.equal(parsed.draft.splits[1].interestTreatment, 'INCOME');

  const prev = previewDraft(parsed.draft, state);
  assert.equal(prev.valid, true);
  assert.equal(prev.totalDebit, 12000);
  assert.equal(prev.totalCredit, 12000);
  assert.equal(prev.netChange, 2000);

  const posted = postDraft(parsed.draft, state, { rawPrompt: '01/01 R Amit 12000 C P10000 I2000' });
  assert.equal(posted.ok, true);
  const after = computeBalances(posted.state);
  assert.equal(after.cash, 114500);
  assert.equal(after.debtorsPrincipal, 339700);
  assert.equal(after.confirmedInterestReceivable, 17000);
  assert.equal(after.interestIncome, 2000);
  assert.equal(after.netInclConfirmedInterest, 160400);
  assert.equal(after.isBalanced, true);
});

test('ambiguous prompt "5000 Rahul C" asks one question with recommended option first', () => {
  const state = createInitialLedgerState();
  const parsed = parseShorthandPrompt('5000 Rahul C', state);
  assert.equal(parsed.status, 'needs_clarification');
  assert.ok(parsed.question);
  assert.ok(parsed.question.options.length >= 2 && parsed.question.options.length <= 5);
  assert.equal(parsed.question.recommended, parsed.question.options[0]);

  const resolved = applyClarificationAnswer(parsed.draft!, parsed.question.field, parsed.question.options[1], state);
  assert.equal(resolved.status, 'complete');
  assert.ok(resolved.draft);
  const posted = postDraft(resolved.draft, state, { rawPrompt: '5000 Rahul C' });
  assert.equal(posted.ok, true);
  const after = computeBalances(posted.state);
  // 2000 clears Rahul's accrued interest, 3000 clears principal -> net neutral asset swap!
  assert.equal(after.confirmedInterestReceivable, 15000);
  assert.equal(after.debtorsPrincipal, 346700);
  assert.equal(after.cash, 107500);
  assert.equal(after.netInclConfirmedInterest, 158400);
});

test('pass-through "10000 Papa through Anubhav by Axis" has zero Anubhav impact and warns on negative Axis', () => {
  const state = createInitialLedgerState();
  const parsed = parseShorthandPrompt('10000 Papa through Anubhav by Axis', state);
  assert.equal(parsed.status, 'complete');
  assert.equal(parsed.draft?.passThrough?.intermediaryCode, 'P0015');
  assert.equal(parsed.draft?.passThrough?.narrationOnly, true);

  const prev = previewDraft(parsed.draft!, state);
  assert.equal(prev.valid, true);
  assert.equal(prev.requiresNegativeAck, true);
  assert.equal(prev.liquidAfter.AXIS, -10000);

  // Blocked without explicit negative balance ack
  const denied = postDraft(parsed.draft!, state, { rawPrompt: '10000 Papa through Anubhav by Axis' });
  assert.equal(denied.ok, false);

  const posted = postDraft(parsed.draft!, state, {
    rawPrompt: '10000 Papa through Anubhav by Axis',
    acknowledgeNegativeBalance: true,
  });
  assert.equal(posted.ok, true);
  const after = computeBalances(posted.state);
  const anubhav = after.partyBalances.find((p) => p.partyCode === 'P0015');
  const papa = after.partyBalances.find((p) => p.partyCode === 'P0019');
  assert.equal(anubhav?.principalReceivable, 2000);
  assert.equal(papa?.principalPayable, 30000);
});

test('expense decreasing net position requires explicit acknowledgment and blocks beyond liquid limit', () => {
  const state = createInitialLedgerState();
  const parsed = parseShorthandPrompt('E 650 diesel cash', state);
  assert.equal(parsed.status, 'complete');

  const denied = postDraft(parsed.draft!, state, { rawPrompt: 'E 650 diesel cash' });
  assert.equal(denied.ok, false);

  const posted = postDraft(parsed.draft!, state, {
    rawPrompt: 'E 650 diesel cash',
    acknowledgeNetDecrease: true,
  });
  assert.equal(posted.ok, true);
  const after = computeBalances(posted.state);
  assert.equal(after.netInclConfirmedInterest, 157750);
  assert.equal(after.expenseByCategory.Fuel, 650);

  // Cash limit is -5000 (so max cash outflow from 102500 is 107500)
  const overLimit = parseShorthandPrompt('E 110000 fuel cash', state);
  assert.equal(overLimit.status, 'complete');
  const prevOver = previewDraft(overLimit.draft!, state);
  assert.equal(prevOver.valid, false);
  assert.equal(prevOver.blockedByLimit, true);
});

test('duplicate post prevention (idempotency)', () => {
  const state = createInitialLedgerState();
  const parsed = parseShorthandPrompt('T 500 UCO to Cash', state);
  assert.equal(parsed.status, 'complete');
  const first = postDraft(parsed.draft!, state, { rawPrompt: 'T 500 UCO to Cash' });
  assert.equal(first.ok, true);
  const second = postDraft(parsed.draft!, first.state, { rawPrompt: 'T 500 UCO to Cash' });
  assert.equal(second.ok, false);
  assert.match(second.error || '', /duplicate/i);
});

test('reversal voucher mirrors original immutable lines and preserves exact balance', () => {
  const state = createInitialLedgerState();
  const parsed = parseShorthandPrompt('E 500 food cash', state);
  const posted = postDraft(parsed.draft!, state, {
    rawPrompt: 'E 500 food cash',
    acknowledgeNetDecrease: true,
  });
  assert.equal(posted.ok, true);
  const midBalances = computeBalances(posted.state);
  assert.equal(midBalances.cash, 102000);

  const rev = reverseVoucher(posted.voucherId!, 'Entered wrong amount', posted.state);
  assert.equal(rev.ok, true);
  const finalBalances = computeBalances(rev.state);
  assert.equal(finalBalances.cash, 102500);
  assert.equal(finalBalances.netInclConfirmedInterest, 158400);
  assert.equal(finalBalances.isBalanced, true);
  // Original voucher remains in array with reversedFlag = true (never deleted!)
  const orig = rev.state.vouchers.find((v) => v.voucherId === posted.voucherId);
  assert.equal(orig?.reversedFlag, true);
});

test('pending transfer H has zero balance effect until finalized as Succeeded or Failed', () => {
  const state = createInitialLedgerState();
  const parsed = parseShorthandPrompt('H 2000 Rajat Axis', state);
  assert.equal(parsed.status, 'pending_transfer');

  const saved = postDraft(parsed.draft!, state, { rawPrompt: 'H 2000 Rajat Axis' });
  assert.equal(saved.ok, true);
  assert.ok(saved.transferId);
  assert.equal(computeBalances(saved.state).axis, 0);

  const failed = finalizePendingTransfer(saved.transferId, 'FAILED', saved.state);
  assert.equal(failed.ok, true);
  assert.equal(computeBalances(failed.state).axis, 0);
});

test('daily close mismatch creates Unreconciled draft with zero silent adjustment', () => {
  const state = createInitialLedgerState();
  const res = reconcileAccount('2027-01-01', 'UCO', 1000, state);
  assert.equal(res.status, 'UNRECONCILED');
  assert.equal(res.difference, -200);
  assert.equal(res.state.unreconciled.length, 1);
  assert.equal(computeBalances(res.state).uco, 1200);
});

test('party duplicate guard blocks duplicate name/mnemonic/phone', () => {
  const state = createInitialLedgerState();
  const dup = addParty({ mnemonic: 'AMIT', canonicalName: 'Someone Else', type: 'Debtor' }, state);
  assert.equal(dup.ok, false);
  const ok = addParty({ mnemonic: 'VIKAS', canonicalName: 'Vikas Verma', phone: '9876543210', type: 'Debtor' }, state);
  assert.equal(ok.ok, true);
  assert.equal(ok.party?.partyCode, 'P0027');
});

test('promoting MEMO-0001 (Bittu ₹2,700 interest accrued) posts DR INT_EXP / CR INT_PAY, requires net-decrease ack, and marks memo promoted', () => {
  const state = createInitialLedgerState();
  const memoDraft = {
    draftId: 'PROMO-MEMO-0001',
    mode: 'IP' as const,
    date: '2027-01-02',
    partyCode: 'P0016',
    partyName: 'Bittu',
    fromPartyCode: null,
    toPartyCode: null,
    amount: 2700,
    source: null,
    destination: null,
    splits: [{ kind: 'INTEREST' as const, amount: 2700, interestTreatment: 'EXPENSE_ACCRUED' as const }],
    remark: 'Promoted memo MEMO-0001: Bittu interest due 2027-01-02',
    voucherModes: ['IP'],
    passThrough: null,
    reference: 'MEMO-0001',
    originalVoucherId: null,
    closeCounts: null,
    netPositionWarning: null,
    missingFields: [],
    sourceMemoId: 'MEMO-0001',
  };

  const prev = previewDraft(memoDraft, state);
  assert.equal(prev.valid, true);
  assert.equal(prev.totalDebit, 2700);
  assert.equal(prev.totalCredit, 2700);
  assert.equal(prev.netChange, -2700);
  assert.equal(prev.requiresNetAck, true);

  const denied = postDraft(memoDraft, state, { rawPrompt: 'Promote MEMO-0001' });
  assert.equal(denied.ok, false);

  const posted = postDraft(memoDraft, state, {
    rawPrompt: 'Promote MEMO-0001',
    acknowledgeNetDecrease: true,
  });
  assert.equal(posted.ok, true);
  assert.ok(posted.voucherId);

  const after = computeBalances(posted.state);
  assert.equal(after.interestExpense, 2700);
  assert.equal(after.interestPayable, 2700);
  assert.equal(after.netInclConfirmedInterest, 155700);
  assert.equal(after.isBalanced, true);

  const memo = posted.state.futureMemos.find((m) => m.memoId === 'MEMO-0001');
  assert.equal(memo?.status, 'PROMOTED');
  assert.equal(memo?.promotedVoucherId, posted.voucherId);
});

test('resolving Amit chacha TBD interest creates balanced DR INT_REC / CR OBE_INT and clears tbdInterest flag', () => {
  const state = createInitialLedgerState();
  const tbdDraft = {
    draftId: 'TBD-P0004',
    mode: 'I' as const,
    date: '2027-01-01',
    partyCode: 'P0004',
    partyName: 'Amit chacha',
    fromPartyCode: null,
    toPartyCode: null,
    amount: 1500,
    source: null,
    destination: null,
    splits: [{ kind: 'INTEREST' as const, amount: 1500, interestTreatment: 'ACCRUE_EQUITY' as const }],
    remark: 'Confirmed Amit chacha pending interest receivable',
    voucherModes: ['I'],
    passThrough: null,
    reference: 'TBD-P0004',
    originalVoucherId: null,
    closeCounts: null,
    netPositionWarning: null,
    missingFields: [],
    resolveTbdPartyCode: 'P0004',
  };

  const prev = previewDraft(tbdDraft, state);
  assert.equal(prev.valid, true);
  assert.equal(prev.totalDebit, 1500);
  assert.equal(prev.totalCredit, 1500);
  assert.equal(prev.netChange, 1500);
  assert.equal(prev.lines[0].accountCode, 'INT_REC');
  assert.equal(prev.lines[1].accountCode, 'OBE_INT');

  const posted = postDraft(tbdDraft, state, { rawPrompt: 'Resolve TBD interest for Amit chacha' });
  assert.equal(posted.ok, true);
  const after = computeBalances(posted.state);
  assert.equal(after.confirmedInterestReceivable, 18500);
  assert.equal(after.netInclConfirmedInterest, 159900);
  assert.equal(after.openingEquityConfirmedInterest, 18500);
  assert.equal(after.tbdInterestParties.length, 0);
  assert.equal(after.isBalanced, true);

  const amit = posted.state.parties.find((p) => p.partyCode === 'P0004');
  assert.equal(amit?.tbdInterest, false);
});

test('date range presets and filtering handle inclusive boundaries and inverted ranges', () => {
  assert.deepEqual(getDateRangePreset('all', '2027-01-01'), { from: '', to: '' });
  assert.deepEqual(getDateRangePreset('today', '2027-01-01'), { from: '2027-01-01', to: '2027-01-01' });
  assert.deepEqual(getDateRangePreset('7d', '2026-12-31'), { from: '2026-12-25', to: '2026-12-31' });
  assert.deepEqual(getDateRangePreset('30d', '2026-12-31'), { from: '2026-12-02', to: '2026-12-31' });
  assert.deepEqual(getDateRangePreset('month', '2026-12-31'), { from: '2026-12-01', to: '2026-12-31' });

  const sample = [
    { id: '1', date: '2026-12-20' },
    { id: '2', date: '2026-12-25' },
    { id: '3', date: '2026-12-31' },
    { id: '4', date: '2027-01-02' },
  ];
  assert.deepEqual(
    filterByDateRange(sample, { from: '2026-12-25', to: '2026-12-31' }).map((x) => x.id),
    ['2', '3'],
  );
  assert.deepEqual(
    filterByDateRange(sample, { from: '2027-01-01', to: '' }).map((x) => x.id),
    ['4'],
  );
  assert.deepEqual(
    filterByDateRange(sample, { from: '2026-12-31', to: '2026-12-20' }),
    [],
  );

  const state = createInitialLedgerState();
  const sumAll = summarizeJournalRange(state.journal);
  assert.equal(sumAll.isBalanced, true);
  assert.equal(sumAll.totalDebit, 470400);
  assert.equal(sumAll.totalCredit, 470400);
  const sumEmpty = summarizeJournalRange(filterByDateRange(state.journal, { from: '2027-01-02', to: '2027-01-10' }));
  assert.equal(sumEmpty.count, 0);
  assert.equal(sumEmpty.totalDebit, 0);
  assert.equal(sumEmpty.isBalanced, true);
});
