import assert from 'node:assert/strict';
import test from 'node:test';
import { computeBalances } from './engine';
import { createInitialLedgerState } from './seed';
import {
  buildMonthlyInterestAccrualBreakdown,
  buildOverdueQueue,
  computePartyMonthlyInterest,
  formatCollectionReminderText,
  generateDueInterestMemos,
  getNextDueDate,
  looksLikeBankSms,
  parseBankSmsToDraft,
} from './upgrades';

test('monthly interest calculation and due date clamping handle edge cases', () => {
  assert.equal(computePartyMonthlyInterest(90000, 3), 2700);
  assert.equal(computePartyMonthlyInterest(50000, 2.5), 1250);
  assert.equal(computePartyMonthlyInterest(-5000, 2), 0);
  assert.equal(getNextDueDate('2026-12-31', 2), '2027-01-02');
  assert.equal(getNextDueDate('2027-01-10', 31), '2027-01-31');
  assert.equal(getNextDueDate('2027-01-31', 30), '2027-02-28');
});

test('generateDueInterestMemos skips existing cycle memos and creates MEMO_ONLY drafts for new parties', () => {
  const state = createInitialLedgerState();
  const balances = computeBalances(state);
  // Bittu (P0016) already has MEMO-0001 for 2027-01-02
  const initialGen = generateDueInterestMemos(state, balances.partyBalances, '2026-12-31');
  assert.equal(initialGen.length, 0);

  // Adding a monthly rate + due day on Amit chacha (P0004, ₹30,000) generates one MEMO_ONLY reminder
  const updatedState = {
    ...state,
    parties: state.parties.map((p) =>
      p.partyCode === 'P0004' ? { ...p, interestRateMonthly: 2, dueDay: 5 } : p,
    ),
  };
  const nextBalances = computeBalances(updatedState);
  const generated = generateDueInterestMemos(updatedState, nextBalances.partyBalances, '2027-01-01');
  assert.equal(generated.length, 1);
  assert.equal(generated[0].party, 'Amit chacha');
  assert.equal(generated[0].amount, 600);
  assert.equal(generated[0].dueDate, '2027-01-05');
  assert.equal(generated[0].status, 'MEMO_ONLY');
});

test('buildOverdueQueue prioritizes overdue parties, TBD interest, and upcoming due memos', () => {
  const state = createInitialLedgerState();
  const balances = computeBalances(state);
  const queue = buildOverdueQueue(balances.partyBalances, state.futureMemos, '2026-12-31');
  assert.ok(queue.some((q) => q.title === 'Kittu' && q.urgency === 'high'));
  assert.ok(queue.some((q) => q.title === 'Mukku' && q.urgency === 'high'));
  assert.ok(queue.some((q) => q.title === 'Amit chacha' && q.kind === 'TBD_INTEREST'));
  assert.ok(queue.some((q) => q.title === 'Bittu' && q.kind === 'MEMO_DUE' && q.urgency === 'medium'));

  const wa = formatCollectionReminderText('Kittu', 28000, 2000, 'Overdue');
  assert.match(wa, /₹28,000/);
  assert.match(wa, /₹2,000/);
});

test('bank/UPI SMS detector and parser turn notifications into safe reviewable drafts', () => {
  const state = createInitialLedgerState();
  assert.equal(looksLikeBankSms('R 500 cash'), false);
  const debitSms = 'Rs. 5,000.00 debited from UCO Bank A/c XX4412 to Papa via UPI on 31/12/2026';
  assert.equal(looksLikeBankSms(debitSms), true);

  const parsedDebit = parseBankSmsToDraft(debitSms, state);
  assert.equal(parsedDebit.ok, true);
  assert.equal(parsedDebit.draft?.mode, 'P');
  assert.equal(parsedDebit.draft?.amount, 5000);
  assert.equal(parsedDebit.draft?.source, 'UCO');
  assert.equal(parsedDebit.draft?.partyCode, 'P0019');
  assert.equal(parsedDebit.draft?.date, '2026-12-31');

  const creditSms = 'INR 2,500 credited to Axis Bank A/c from Amit chacha Ref 991234';
  const parsedCredit = parseBankSmsToDraft(creditSms, state);
  assert.equal(parsedCredit.ok, true);
  assert.equal(parsedCredit.draft?.mode, 'R');
  assert.equal(parsedCredit.draft?.source, 'AXIS');
  assert.equal(parsedCredit.draft?.partyCode, 'P0004');
  assert.equal(parsedCredit.draft?.amount, 2500);

  const expSms = 'Paid ₹650 at HPCL petrol pump via UCO UPI';
  const parsedExp = parseBankSmsToDraft(expSms, state);
  assert.equal(parsedExp.ok, true);
  assert.equal(parsedExp.draft?.mode, 'E');
  assert.equal(parsedExp.draft?.splits[0]?.category, 'Fuel');
});

test('buildMonthlyInterestAccrualBreakdown separates confirmed posted accruals from off-ledger memos and TBD interest', () => {
  const state = createInitialLedgerState();
  const base = buildMonthlyInterestAccrualBreakdown(state);

  assert.equal(base.totalDebtorInterestOwed, 17000);
  assert.equal(base.totalCreditorInterestOwed, 0);
  assert.equal(base.netCumulativeInterest, 17000);
  assert.equal(base.debtorWithInterestCount, 1);
  assert.equal(base.creditorWithInterestCount, 0);
  assert.deepEqual(base.tbdParties, ['Amit chacha']);
  assert.equal(base.monthlyRunRatePayable, 2700);
  assert.equal(base.offLedgerMemoTotal, 43700);

  // Opening tracked interest + scheduled memos are all in 2027-01
  assert.equal(base.byMonth.length, 1);
  assert.equal(base.byMonth[0].month, '2027-01');
  assert.equal(base.byMonth[0].hasJournalActivity, true);
  assert.equal(base.byMonth[0].debtorAccrued, 17000);
  assert.equal(base.byMonth[0].scheduledMemoAmount, 43700);
  assert.equal(base.byMonth[0].runningDebtorInterest, 17000);
  assert.equal(base.byMonth[0].runningCreditorInterest, 0);

  // Simulate posted Jan 2027 debtor settlement (-₹1,000 INT_REC) + creditor accrual (+₹2,700 INT_PAY)
  const mutated = {
    ...state,
    journal: [
      ...state.journal,
      {
        ...state.journal[0],
        journalLineId: 'J-000101',
        voucherId: 'V-20270102-0001',
        date: '2027-01-02',
        accountCode: 'INT_REC',
        partyCode: 'P0013',
        debit: 0,
        credit: 1000,
      },
      {
        ...state.journal[0],
        journalLineId: 'J-000102',
        voucherId: 'V-20270102-0002',
        date: '2027-01-02',
        accountCode: 'INT_PAY',
        partyCode: 'P0016',
        debit: 0,
        credit: 2700,
      },
    ],
  };

  const after = buildMonthlyInterestAccrualBreakdown(mutated);
  assert.equal(after.totalDebtorInterestOwed, 16000);
  assert.equal(after.totalCreditorInterestOwed, 2700);
  assert.equal(after.netCumulativeInterest, 13300);
  assert.equal(after.byMonth[0].month, '2027-01');
  assert.equal(after.byMonth[0].hasJournalActivity, true);
  assert.equal(after.byMonth[0].debtorSettled, 1000);
  assert.equal(after.byMonth[0].creditorAccrued, 2700);
  assert.equal(after.byMonth[0].runningDebtorInterest, 16000);
  assert.equal(after.byMonth[0].runningCreditorInterest, 2700);
  assert.equal(after.byMonth[0].netCumulativeInterest, 13300);
});

