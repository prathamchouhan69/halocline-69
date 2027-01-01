import assert from 'node:assert/strict';
import test from 'node:test';
import { computeBalances, summarizeJournalRange } from './engine';
import {
  allocateInterestPool,
  confirmOffLedgerMemo,
  getUnallocatedInterestPool,
  resolveAmitModePending,
  suggestMnemonicForName,
} from './openItems';
import { extractUnknownPartyCandidate, splitBatchPromptLines } from './parser';
import { createInitialLedgerState } from './seed';

test('getUnallocatedInterestPool starts at ₹15,000 and allocateInterestPool reclassifies with ₹0 net change', () => {
  const state = createInitialLedgerState();
  assert.equal(getUnallocatedInterestPool(state), 15000);
  const before = computeBalances(state);

  // Over-allocation rejected
  const over = allocateInterestPool([{ partyCode: 'P0002', amount: 16000 }], state, '2027-01-01');
  assert.equal(over.ok, false);

  // Valid split allocation keeps Net Position & Trial Balance intact
  const ok = allocateInterestPool(
    [
      { partyCode: 'P0002', amount: 5000 },
      { partyCode: 'P0007', amount: 3000 },
    ],
    state,
    '2027-01-01',
  );
  assert.equal(ok.ok, true);
  assert.equal(getUnallocatedInterestPool(ok.state), 7000);
  assert.equal(summarizeJournalRange(ok.state.journal).isBalanced, true);

  const after = computeBalances(ok.state);
  assert.equal(after.isBalanced, true);
  assert.equal(after.netInclConfirmedInterest, before.netInclConfirmedInterest);
  assert.equal(after.partyBalances.find((p) => p.partyCode === 'P0002')?.interestReceivable, 5000);
  assert.equal(after.partyBalances.find((p) => p.partyCode === 'P0007')?.interestReceivable, 3000);
  assert.equal(after.confirmedInterestReceivable, before.confirmedInterestReceivable);
});

test('resolveAmitModePending handles Cash and Write-off cleanly and clears alert', () => {
  const state = createInitialLedgerState();
  const before = computeBalances(state);

  const cashRes = resolveAmitModePending('CASH', 10000, state, '2027-01-01');
  assert.equal(cashRes.ok, true);
  const afterCash = computeBalances(cashRes.state);
  assert.equal(afterCash.isBalanced, true);
  assert.equal(afterCash.cash, before.cash + 10000);
  assert.equal(afterCash.partyBalances.find((p) => p.partyCode === 'P0004')?.principalReceivable, 20000);
  assert.equal(afterCash.partyBalances.find((p) => p.partyCode === 'P0004')?.alert, '');
  assert.equal(afterCash.netInclConfirmedInterest, before.netInclConfirmedInterest);

  // Write-off requires explicit ack
  assert.equal(resolveAmitModePending('WRITE_OFF', 10000, state, '2027-01-01', false).ok, false);
  const woRes = resolveAmitModePending('WRITE_OFF', 10000, state, '2027-01-01', true);
  assert.equal(woRes.ok, true);
  const afterWo = computeBalances(woRes.state);
  assert.equal(afterWo.isBalanced, true);
  assert.equal(afterWo.cash, before.cash);
  assert.equal(afterWo.netInclConfirmedInterest, before.netInclConfirmedInterest - 10000);
  assert.equal(afterWo.partyBalances.find((p) => p.partyCode === 'P0004')?.principalReceivable, 20000);
  assert.equal(afterWo.partyBalances.find((p) => p.partyCode === 'P0004')?.alert, '');
});

test('confirmOffLedgerMemo supports KEEP, SETTLE, and ₹0-net RECORD_LIABILITY for Bittu 2 Credit Card', () => {
  const state = createInitialLedgerState();
  const before = computeBalances(state);

  const kept = confirmOffLedgerMemo('MEMO-0002', 'KEEP', state, '2027-01-01');
  assert.equal(kept.ok, true);
  assert.equal(kept.state.futureMemos.find((m) => m.memoId === 'MEMO-0002')?.status, 'MEMO_ONLY');

  const settled = confirmOffLedgerMemo('MEMO-0002', 'SETTLE', state, '2027-01-01');
  assert.equal(settled.ok, true);
  assert.equal(settled.state.futureMemos.find((m) => m.memoId === 'MEMO-0002')?.status, 'PROMOTED');
  assert.equal(computeBalances(settled.state).netInclConfirmedInterest, before.netInclConfirmedInterest);

  const promoted = confirmOffLedgerMemo('MEMO-0002', 'RECORD_LIABILITY', state, '2027-01-01');
  assert.equal(promoted.ok, true);
  const afterPromo = computeBalances(promoted.state);
  assert.equal(afterPromo.isBalanced, true);
  assert.equal(afterPromo.netInclConfirmedInterest, before.netInclConfirmedInterest);
  assert.equal(afterPromo.creditorsPrincipal, before.creditorsPrincipal + 41000);
  assert.equal(afterPromo.debtorsPrincipal, before.debtorsPrincipal + 41000);
  assert.equal(promoted.state.futureMemos.find((m) => m.memoId === 'MEMO-0002')?.status, 'PROMOTED');
});

test('batch splitter, unknown party extractor, and mnemonic generator behave cleanly', () => {
  const state = createInitialLedgerState();
  assert.deepEqual(
    splitBatchPromptLines('1. Rama gave me 5k cash\n- Fuel 500 cash\n• Paid Papa 10k uco'),
    ['Rama gave me 5k cash', 'Fuel 500 cash', 'Paid Papa 10k uco'],
  );
  assert.deepEqual(splitBatchPromptLines('Chai 50 cash; Auto 80 cash'), ['Chai 50 cash', 'Auto 80 cash']);
  assert.equal(
    splitBatchPromptLines('A/C XX1234 debited by Rs 500\nAvl Bal Rs 1200').length,
    1,
  );
  assert.equal(extractUnknownPartyCandidate('Mohit gave me 5000 cash'), 'Mohit');
  assert.equal(extractUnknownPartyCandidate('5000 cash'), null);
  assert.equal(suggestMnemonicForName('Rama', state), 'RAMA2');
  assert.equal(suggestMnemonicForName('Mohit Kumar', state), 'MOHIT');
});

test('ambiguous party+amount offers Received, Given, Paid, and Interest and Hinglish kal/parso dates resolve cleanly', async () => {
  const { parseShorthandPrompt, applyClarificationAnswer } = await import('./parser');
  const state = createInitialLedgerState();

  const ambig = parseShorthandPrompt('5000 Billu C', state, '2027-01-10');
  assert.equal(ambig.status, 'needs_clarification');
  assert.ok(ambig.question?.options.some((o) => /\(R\)/.test(o)));
  assert.ok(ambig.question?.options.some((o) => /\(G\)/.test(o)));
  assert.ok(ambig.question?.options.some((o) => /\(P\)/.test(o)));
  const intOpt = ambig.question?.options.find((o) => /\(I\)/.test(o));
  assert.ok(intOpt, 'Expected Interest (I) option in ambiguous prompt');

  const resolved = applyClarificationAnswer(ambig.draft!, 'mode_and_splits', intOpt!, state);
  assert.equal(resolved.status, 'complete');
  assert.equal(resolved.draft?.mode, 'I');
  assert.equal(resolved.draft?.splits[0]?.kind, 'INTEREST');

  const kal = parseShorthandPrompt('kal Rama gave me 2000 cash', state, '2027-01-10');
  assert.equal(kal.draft?.date, '2027-01-09');
  const parso = parseShorthandPrompt('parso Fuel 300 cash', state, '2027-01-10');
  assert.equal(parso.draft?.date, '2027-01-08');
});
