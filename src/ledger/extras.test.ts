import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialLedgerState } from './seed';
import {
  buildAccountPassbook,
  buildDailyNetTrend,
  buildMonthlyPnL,
  buildPartyStatement,
  createBackupSnapshot,
  formatPartyWhatsAppText,
  getSyncFreshness,
  parseAndValidateBackup,
} from './extras';
import { postDraft, updateCategories, updateControls, updateParty } from './engine';
import { parseShorthandPrompt } from './parser';

test('account passbook tracks opening balance, inflows, outflows, and running balance across dates', () => {
  let state = createInitialLedgerState();
  const parsed = parseShorthandPrompt('01/01 R Amit 5000 C', state);
  assert.equal(parsed.status, 'complete');
  assert.ok(parsed.draft);
  const posted = postDraft({ ...parsed.draft, date: '2027-01-02' }, state, { rawPrompt: '01/01 R Amit 5000 C' });
  assert.equal(posted.ok, true);
  state = posted.state;

  const full = buildAccountPassbook(state, 'CASH');
  assert.equal(full.entries.length, 2);
  assert.equal(full.openingBalance, 0);
  assert.equal(full.totalIn, 107500);
  assert.equal(full.totalOut, 0);
  assert.equal(full.closingBalance, 107500);
  assert.equal(full.entries[1].runningBalance, 107500);

  const filtered = buildAccountPassbook(state, 'CASH', { from: '2027-01-02', to: '2027-01-02' });
  assert.equal(filtered.entries.length, 1);
  assert.equal(filtered.openingBalance, 102500);
  assert.equal(filtered.totalIn, 5000);
  assert.equal(filtered.closingBalance, 107500);
});

test('party statement and WhatsApp summary include balances and TBD interest warning accurately', () => {
  const state = createInitialLedgerState();
  const stmt = buildPartyStatement(state, 'P0004');
  assert.ok(stmt);
  const text = formatPartyWhatsAppText(stmt);
  assert.match(text, /Amit chacha \(P0004\)/);
  assert.match(text, /₹30,000/);
  assert.match(text, /TBD/);
});

test('JSON backup snapshot round-trips cleanly and rejects unbalanced backups', () => {
  const state = createInitialLedgerState();
  const snapshot = createBackupSnapshot(state, {
    spreadsheetId: 'sheet12345678901234567890',
    title: 'RTA Master',
    spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet12345678901234567890',
    lastSyncedAt: '2026-12-29T10:00:00.000Z',
  });
  const ok = parseAndValidateBackup(JSON.stringify(snapshot));
  assert.equal(ok.ok, true);
  assert.equal(ok.linkedSheet?.title, 'RTA Master');
  assert.equal(ok.state?.journal.length, state.journal.length);

  const corrupt = {
    ...snapshot,
    state: {
      ...state,
      journal: state.journal.map((l, i) => (i === 0 ? { ...l, debit: l.debit + 100 } : l)),
    },
  };
  const rejected = parseAndValidateBackup(JSON.stringify(corrupt));
  assert.equal(rejected.ok, false);
  assert.match(rejected.error || '', /unbalanced/i);

  assert.equal(parseAndValidateBackup('not-json').ok, false);
});

test('sync freshness classifies never, fresh, stale, and overdue accurately', () => {
  const now = Date.parse('2026-12-30T12:00:00.000Z');
  assert.equal(getSyncFreshness('', now).status, 'never');
  assert.equal(getSyncFreshness('2026-12-30T11:30:00.000Z', now).status, 'fresh');
  assert.equal(getSyncFreshness('2026-12-28T12:00:00.000Z', now).status, 'stale');
  assert.equal(getSyncFreshness('2026-12-20T12:00:00.000Z', now).status, 'overdue');
});

test('updateParty edits phone, aliases, notes, interest rate, and due day while enforcing guards', () => {
  const state = createInitialLedgerState();
  const updated = updateParty(
    'P0004',
    {
      canonicalName: 'Amit chacha',
      mnemonic: 'AMIT',
      type: 'Debtor',
      phone: '9876543210',
      aliases: 'amit, chacha ji',
      notes: 'Updated terms',
      interestRateMonthly: 2,
      dueDay: 5,
    },
    state,
  );
  assert.equal(updated.ok, true);
  assert.equal(updated.party?.phone, '9876543210');
  assert.equal(updated.party?.interestRateMonthly, 2);
  assert.equal(updated.party?.dueDay, 5);
  assert.equal(updated.state.auditLog[0].action, 'PARTY_UPDATED');

  // Duplicate mnemonic with another party (P0001 PULSAR) fails
  const dup = updateParty(
    'P0004',
    { canonicalName: 'Amit chacha', mnemonic: 'PULSAR', type: 'Debtor' },
    updated.state,
  );
  assert.equal(dup.ok, false);

  // Invalid interest rate / due day rejected
  const badRate = updateParty(
    'P0004',
    { canonicalName: 'Amit chacha', mnemonic: 'AMIT', type: 'Debtor', interestRateMonthly: 150 },
    updated.state,
  );
  assert.equal(badRate.ok, false);

  const badDue = updateParty(
    'P0004',
    { canonicalName: 'Amit chacha', mnemonic: 'AMIT', type: 'Debtor', dueDay: 32 },
    updated.state,
  );
  assert.equal(badDue.ok, false);
});

test('updateControls and updateCategories validate limits, dedupe categories, and log audit trail', () => {
  const state = createInitialLedgerState();
  assert.equal(
    updateControls({ cashLimit: 500, axisLimit: -15000, ucoLimit: -15000, dailyCloseRequired: true }, state).ok,
    false,
  );
  const ctrlOk = updateControls({ cashLimit: -10000, axisLimit: -20000, ucoLimit: -12000, dailyCloseRequired: false }, state);
  assert.equal(ctrlOk.ok, true);
  assert.equal(ctrlOk.state.controls.cashLimit, -10000);
  assert.equal(ctrlOk.state.controls.dailyCloseRequired, false);
  assert.equal(ctrlOk.state.auditLog[0].action, 'CONTROLS_UPDATED');

  assert.equal(updateCategories([], state).ok, false);
  const catOk = updateCategories(['Fuel', 'fuel', '  Medical  ', ''], ctrlOk.state);
  assert.equal(catOk.ok, true);
  assert.deepEqual(catOk.state.categories, ['Fuel', 'Medical']);
  assert.equal(catOk.state.auditLog[0].action, 'CATEGORIES_UPDATED');
});

test('buildDailyNetTrend and buildMonthlyPnL derive figures strictly from Journal lines', () => {
  let state = createInitialLedgerState();
  const openTrend = buildDailyNetTrend(state);
  assert.equal(openTrend.length, 1);
  assert.equal(openTrend[0].date, '2027-01-01');
  assert.equal(openTrend[0].netInclConfirmedInterest, 158400);

  // Post a next-day split receipt (P10000 + I2000) and a fuel expense (E500)
  const r = parseShorthandPrompt('02/01 R Amit 12000 C P10000 I2000', state);
  assert.equal(r.status, 'complete');
  const rPost = postDraft({ ...r.draft!, date: '2027-01-02' }, state, { rawPrompt: '02/01 R Amit 12000 C P10000 I2000' });
  assert.equal(rPost.ok, true);
  state = rPost.state;

  const e = parseShorthandPrompt('02/01 E 500 Fuel cash', state);
  assert.equal(e.status, 'complete');
  const ePost = postDraft({ ...e.draft!, date: '2027-01-02' }, state, {
    rawPrompt: '02/01 E 500 Fuel cash',
    acknowledgeNetDecrease: true,
  });
  assert.equal(ePost.ok, true);
  state = ePost.state;

  const trend = buildDailyNetTrend(state);
  assert.equal(trend.length, 2);
  assert.equal(trend[0].netInclConfirmedInterest, 158400);
  assert.equal(trend[1].netInclConfirmedInterest, 159900); // +2000 interest income - 500 expense

  const pnl = buildMonthlyPnL(state);
  assert.equal(pnl.length, 1);
  const jan = pnl.find((p) => p.month === '2027-01');
  assert.ok(jan);
  assert.equal(jan.equityInterestAdjustments, 17000);
  assert.equal(jan.interestIncome, 2000);
  assert.equal(jan.operatingExpenses, 500);
  assert.equal(jan.netOperatingResult, 1500);
});

test('passbook and statement ignore non-POSTED lines and WhatsApp never masks negative balances as ₹0', () => {
  const st = createInitialLedgerState();
  st.journal.push({
    journalLineId: 'J-VOID-1',
    voucherId: 'V-VOID',
    date: '2027-01-02',
    time: '09:00:00',
    lineNo: 1,
    accountCode: 'CASH',
    accountName: 'Cash in Hand',
    partyCode: 'P0002',
    debit: 99999,
    credit: 0,
    principal: 0,
    interest: 0,
    expense: 0,
    source: 'CASH',
    destination: '',
    remark: 'Voided',
    status: 'REVERSED' as 'POSTED',
    reversalFlag: false,
    originalJournalLineId: '',
    reference: '',
  });
  assert.equal(buildAccountPassbook(st, 'CASH').closingBalance, 102500);
  assert.equal(buildPartyStatement(st, 'P0002')?.totalDebit, 50000);

  const overpay = parseShorthandPrompt('R Anubhav 3000 C', st);
  const posted = postDraft(overpay.draft!, st, { rawPrompt: 'R Anubhav 3000 C' });
  assert.equal(posted.ok, true);
  const stmt = buildPartyStatement(posted.state, 'P0015')!;
  const wa = formatPartyWhatsAppText(stmt);
  assert.equal(wa.includes('Settled at ₹0'), false);
  assert.equal(wa.includes('-₹1,000'), true);
});


