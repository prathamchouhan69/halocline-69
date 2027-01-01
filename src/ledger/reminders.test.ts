import assert from 'node:assert/strict';
import test from 'node:test';
import { computeBalances, previewDraft } from './engine';
import { createInitialLedgerState } from './seed';
import {
  addDaysIso,
  buildInterestReminderDraft,
  buildInterestReminders,
  DEFAULT_REMINDER_PREFS,
  getEffectiveTodayIso,
  getNextMonthlyCycleDate,
  shouldSendBrowserNotification,
} from './reminders';

test('Bittu monthly interest surfaces as due tomorrow on 2027-01-01 with exact Cash in Hand impact', () => {
  const state = createInitialLedgerState();
  const balances = computeBalances(state);
  const res = buildInterestReminders(state, balances, DEFAULT_REMINDER_PREFS, '2027-01-01');

  assert.equal(res.active.length, 1);
  const bittu = res.active[0];
  assert.equal(bittu.partyName, 'Bittu');
  assert.equal(bittu.amount, 2700);
  assert.equal(bittu.dueDate, '2027-01-02');
  assert.equal(bittu.daysUntilDue, 1);
  assert.equal(bittu.urgency, 'soon');
  assert.equal(bittu.isRecurring, true);
  assert.equal(bittu.nextCycleDate, '2027-02-02');
  assert.equal(bittu.cashAfterPayment, 99800);

  // Off-ledger Bittu 2 Credit Card (2027-01-20) stays in upcoming when leadDays is 3
  assert.ok(res.upcoming.some((u) => u.partyName === 'Bittu 2 Credit Card' && u.amount === 41000 && u.kind === 'OFF_LEDGER_DUE'));
});

test('reminder urgency transitions across due today, overdue, and snooze/dismiss cycles', () => {
  const state = createInitialLedgerState();
  const balances = computeBalances(state);

  const dueToday = buildInterestReminders(state, balances, DEFAULT_REMINDER_PREFS, '2027-01-02');
  assert.equal(dueToday.active[0]?.urgency, 'today');
  assert.equal(dueToday.active[0]?.daysUntilDue, 0);

  const overdue = buildInterestReminders(state, balances, DEFAULT_REMINDER_PREFS, '2027-01-04');
  assert.equal(overdue.active[0]?.urgency, 'overdue');
  assert.equal(overdue.active[0]?.daysUntilDue, -2);

  // Snooze hides for 1 day, reappears on expiry
  const snoozedPrefs = {
    ...DEFAULT_REMINDER_PREFS,
    snoozedUntil: { 'MEMO-0001::2027-01-02': addDaysIso('2027-01-01', 1) },
  };
  const hiddenNow = buildInterestReminders(state, balances, snoozedPrefs, '2027-01-01');
  assert.equal(hiddenNow.active.length, 0);
  assert.equal(hiddenNow.hiddenCount, 1);
  const backTomorrow = buildInterestReminders(state, balances, snoozedPrefs, '2027-01-02');
  assert.equal(backTomorrow.active.length, 1);

  // Dismissing current memo hides it until next cycle is promoted/generated
  const dismissedPrefs = {
    ...DEFAULT_REMINDER_PREFS,
    dismissedKeys: { 'MEMO-0001::2027-01-02': '2027-01-01' },
  };
  const afterDismiss = buildInterestReminders(state, balances, dismissedPrefs, '2027-01-01');
  assert.equal(afterDismiss.active.length, 0);
  assert.equal(afterDismiss.hiddenCount, 1);
});

test('next monthly cycle clamps month-end due dates and promotes cleanly after payment', () => {
  assert.equal(getNextMonthlyCycleDate('2027-01-31', 31), '2027-02-28');
  assert.equal(getNextMonthlyCycleDate('2027-01-02', 2), '2027-02-02');
  assert.equal(getEffectiveTodayIso('2027-01-01', '2026-12-30'), '2027-01-01');
  assert.equal(getEffectiveTodayIso('2027-01-01', '2027-01-05'), '2027-01-05');

  const state = createInitialLedgerState();
  const promotedState = {
    ...state,
    futureMemos: state.futureMemos.map((m) =>
      m.memoId === 'MEMO-0001' ? { ...m, status: 'PROMOTED' as const } : m,
    ),
  };
  const next = buildInterestReminders(promotedState, computeBalances(promotedState), DEFAULT_REMINDER_PREFS, '2027-01-02');
  const nextBittu = [...next.active, ...next.upcoming].find((item) => item.partyName === 'Bittu');
  assert.ok(nextBittu);
  assert.equal(nextBittu.dueDate, '2027-02-02');
  assert.equal(nextBittu.amount, 2700);
  assert.equal(nextBittu.kind, 'UPCOMING_CYCLE');
});

test('buildInterestReminderDraft produces a balanced reviewable IP draft requiring net-decrease ack', () => {
  const state = createInitialLedgerState();
  const balances = computeBalances(state);
  const { active } = buildInterestReminders(state, balances, DEFAULT_REMINDER_PREFS, '2027-01-01');
  const draft = buildInterestReminderDraft(active[0], state, 'PAID_CASH');
  assert.ok(draft);
  assert.equal(draft.mode, 'IP');
  assert.equal(draft.source, 'CASH');
  assert.equal(draft.amount, 2700);
  assert.equal(draft.sourceMemoId, 'MEMO-0001');

  const prev = previewDraft(draft, state);
  assert.equal(prev.valid, true);
  assert.equal(prev.totalDebit, 2700);
  assert.equal(prev.totalCredit, 2700);
  assert.equal(prev.liquidAfter.CASH, 99800);
  assert.equal(prev.requiresNetAck, true);
});

test('shouldSendBrowserNotification deduplicates alerts to once per day and respects opt-in', () => {
  const state = createInitialLedgerState();
  const balances = computeBalances(state);
  const { active } = buildInterestReminders(state, balances, DEFAULT_REMINDER_PREFS, '2027-01-01');
  const alert = active[0];

  assert.equal(shouldSendBrowserNotification(alert, DEFAULT_REMINDER_PREFS, '2027-01-01'), false);
  const optedIn = { ...DEFAULT_REMINDER_PREFS, browserNotifications: true };
  assert.equal(shouldSendBrowserNotification(alert, optedIn, '2027-01-01'), true);
  const alreadySent = { ...optedIn, notifiedKeys: { [alert.id]: '2027-01-01' } };
  assert.equal(shouldSendBrowserNotification(alert, alreadySent, '2027-01-01'), false);
  assert.equal(shouldSendBrowserNotification(alert, alreadySent, '2027-01-02'), true);
});
