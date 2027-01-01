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
import {
  applyPartySuggestionToPrompt,
  parseShorthandPrompt,
  suggestPartiesForPrompt,
} from './parser';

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

test('Gemini-style natural English, Hinglish, expense, and transfer prompts parse cleanly', () => {
  const state = createInitialLedgerState();

  const r1 = parseShorthandPrompt('Rama gave me 5000 cash', state);
  assert.equal(r1.status, 'complete');
  assert.equal(r1.draft?.mode, 'R');
  assert.equal(r1.draft?.amount, 5000);
  assert.equal(r1.draft?.source, 'CASH');

  const r2 = parseShorthandPrompt('Rama ne 5000 diye cash', state);
  assert.equal(r2.status, 'complete');
  assert.equal(r2.draft?.mode, 'R');
  assert.equal(r2.draft?.amount, 5000);

  const p1 = parseShorthandPrompt('Papa ko 10000 diye UCO se', state);
  assert.equal(p1.status, 'complete');
  assert.equal(p1.draft?.mode, 'P');
  assert.equal(p1.draft?.source, 'UCO');
  assert.equal(p1.draft?.amount, 10000);

  const g1 = parseShorthandPrompt('Kittu ko 2000 diye cash', state);
  assert.equal(g1.status, 'complete');
  assert.equal(g1.draft?.mode, 'G');
  assert.equal(g1.draft?.amount, 2000);

  const e1 = parseShorthandPrompt('Fuel 500 cash', state);
  assert.equal(e1.status, 'complete');
  assert.equal(e1.draft?.mode, 'E');
  assert.equal(e1.draft?.amount, 500);
  assert.equal(e1.draft?.splits[0]?.category, 'Fuel');

  const e2 = parseShorthandPrompt('Spent 500 on fuel cash', state);
  assert.equal(e2.status, 'complete');
  assert.equal(e2.draft?.mode, 'E');
  assert.equal(e2.draft?.amount, 500);

  const t1 = parseShorthandPrompt('Transferred 1000 to Cash from UCO', state);
  assert.equal(t1.status, 'complete');
  assert.equal(t1.draft?.mode, 'T');
  assert.equal(t1.draft?.source, 'UCO');
  assert.equal(t1.draft?.destination, 'CASH');

  const t2 = parseShorthandPrompt('Deposited 2000 cash into axis', state);
  assert.equal(t2.status, 'complete');
  assert.equal(t2.draft?.mode, 'T');
  assert.equal(t2.draft?.source, 'CASH');
  assert.equal(t2.draft?.destination, 'AXIS');

  // Rich amounts, paid-me direction, fuzzy names, and Bittu 2.7k / 2,700 guard fix
  const paidMe = parseShorthandPrompt('Rama paid me 5k cash', state);
  assert.equal(paidMe.status, 'complete');
  assert.equal(paidMe.draft?.mode, 'R');
  assert.equal(paidMe.draft?.amount, 5000);

  const missingAcct = parseShorthandPrompt('Rama gave me 5k', state);
  assert.equal(missingAcct.status, 'needs_clarification');
  assert.equal(missingAcct.draft?.mode, 'R');
  assert.equal(missingAcct.question?.field, 'source');

  const lakh = parseShorthandPrompt('Rs. 1.5 lakh received from Billu uco', state);
  assert.equal(lakh.status, 'complete');
  assert.equal(lakh.draft?.mode, 'R');
  assert.equal(lakh.draft?.amount, 150000);

  const bittuDec = parseShorthandPrompt('bittu 2.7k interest cash', state);
  assert.equal(bittuDec.status, 'complete');
  assert.equal(bittuDec.draft?.mode, 'IP');
  assert.equal(bittuDec.draft?.amount, 2700);

  const bittuComma = parseShorthandPrompt('bittu 2,700 interest cash', state);
  assert.equal(bittuComma.status, 'complete');
  assert.equal(bittuComma.draft?.mode, 'IP');
  assert.equal(bittuComma.draft?.amount, 2700);

  const bittu2Blocked = parseShorthandPrompt('bittu 2 credit card 41000', state);
  assert.equal(bittu2Blocked.status, 'invalid');
  assert.equal(bittu2Blocked.error?.code, 'OFF_LEDGER_MEMO');

  const typoRama = parseShorthandPrompt('Rma gave me 5k cash', state);
  assert.equal(typoRama.status, 'complete');
  assert.equal(typoRama.draft?.partyName, 'Rama bhaiya');

  const amanAmbig = parseShorthandPrompt('Aman 5k cash', state);
  assert.equal(amanAmbig.status, 'needs_clarification');
  assert.equal(amanAmbig.question?.field, 'party_choice');

  const unknownParty = parseShorthandPrompt('Mohit gave me 5000 cash', state);
  assert.equal(unknownParty.status, 'needs_clarification');
  assert.equal(unknownParty.question?.field, 'entry_type');
  assert.equal(unknownParty.draft?.amount, 5000);

  const chai = parseShorthandPrompt('Chai 50', state);
  assert.equal(chai.status, 'needs_clarification');
  assert.equal(chai.draft?.mode, 'E');
  assert.equal(chai.question?.field, 'source');

  const shopping = parseShorthandPrompt('Shopping 1500 cash', state);
  assert.equal(shopping.status, 'complete');
  assert.equal(shopping.draft?.mode, 'E');
  assert.equal(shopping.draft?.amount, 1500);

  const yday = parseShorthandPrompt('Paid Papa 10000 yesterday uco', state, '2027-01-01');
  assert.equal(yday.status, 'complete');
  assert.equal(yday.draft?.date, '2026-12-31');

  const noAmt = parseShorthandPrompt('hello there', state);
  assert.equal(noAmt.status, 'invalid');
  assert.equal(noAmt.error?.message.includes('Parse with Gemini'), false);
});

test('suggestPartiesForPrompt ranks prefix/fuzzy matches and applyPartySuggestionToPrompt replaces cleanly', () => {
  const state = createInitialLedgerState();

  const prefix = suggestPartiesForPrompt('bil gave me cash', state.parties, 4);
  assert.equal(prefix.matchedFromPrompt, true);
  assert.equal(prefix.parties[0]?.canonicalName, 'Billu bhaiya');

  const typo = suggestPartiesForPrompt('chitran', state.parties, 4);
  assert.equal(typo.matchedFromPrompt, true);
  assert.equal(typo.parties[0]?.canonicalName, 'Chitransh');

  const fallback = suggestPartiesForPrompt('5000', state.parties, 4);
  assert.equal(fallback.matchedFromPrompt, false);
  assert.equal(fallback.parties.length, 4);

  const rama = state.parties.find((p) => p.partyCode === 'P0002')!;
  const replacedUnknown = applyPartySuggestionToPrompt('Mohit gave me 5000 cash', rama);
  assert.equal(replacedUnknown, 'Rama gave me 5000 cash');

  const billu = state.parties.find((p) => p.partyCode === 'P0007')!;
  const replacedPrefix = applyPartySuggestionToPrompt('bil gave me 5k cash', billu);
  assert.equal(replacedPrefix, 'Billu gave me 5k cash');

  const inserted = applyPartySuggestionToPrompt('5000 cash', rama);
  assert.equal(inserted, 'Rama 5000 cash');
});


