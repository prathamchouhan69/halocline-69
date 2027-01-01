import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { computeBalances, formatINR } from '../ledger/engine';
import { createInitialLedgerState } from '../ledger/seed';
import type { LedgerState } from '../ledger/types';
import { CommandCentre } from './CommandCentre';
import { LedgerPond } from './LedgerPond';
import { PartiesView } from './PartiesView';

const noop = () => undefined;

test('the liquidity pond labels an overdrawn account and retains its exact amount', () => {
  const balances = computeBalances(createInitialLedgerState());
  const page = renderToStaticMarkup(<LedgerPond balances={{ ...balances, axis: -234.5 }} onParties={noop} />);
  assert.match(page, /Negative balance/);
  assert.ok(page.includes(formatINR(-234.5)));
  assert.match(page, /Water levels compare posted balances/);
});

function renderLedger(state: LedgerState) {
  return renderToStaticMarkup(<CommandCentre state={state} balances={computeBalances(state)} openEntry={noop} openReports={noop} openParties={noop} openMemos={noop} openRules={noop} />);
}

test('overview shows the existing ledger balances and identifies starter data', () => {
  const state = createInitialLedgerState();
  const balances = computeBalances(state);
  const page = renderLedger(state);
  for (const value of [balances.netInclConfirmedInterest, balances.totalLiquid, balances.debtorsPrincipal, balances.creditorsPrincipal, balances.cash, balances.axis, balances.uco]) {
    assert.ok(page.includes(formatINR(value)), `Missing ledger amount ${formatINR(value)}`);
  }
  assert.match(page, /Opening snapshot \((?:0?1 Jan 2027)\) · Not synced yet/);
  assert.match(page, /Overdue &amp; due reminders/);
  assert.match(page, /Debits and credits are balanced/);
  assert.equal([...page.matchAll(/aria-pressed="false"/g)].length, 3);
});

test('overview reflects voucher history without treating the opening record as a payment', () => {
  const state = createInitialLedgerState();
  const voucher = { ...state.vouchers[0], mode: 'R' as const, voucherId: 'QA-RECEIPT', totalAmount: 2750, userRemark: 'QA receipt' };
  const page = renderLedger({ ...state, vouchers: [...state.vouchers, voucher] });
  assert.match(page, /QA receipt/);
  assert.ok(page.includes(formatINR(voucher.totalAmount)));
  assert.doesNotMatch(page, /Opening snapshot/);
  assert.ok(!page.includes(formatINR(state.vouchers[0].totalAmount)));
});

test('overview offers an honest empty activity state', () => {
  const state = createInitialLedgerState();
  assert.match(renderLedger({ ...state, vouchers: [] }), /No vouchers yet. Post an entry to see it here./);
});

test('ledger signal has a text action and distinguishes an out-of-balance ledger', () => {
  const state = createInitialLedgerState();
  const journal = state.journal.map((line, index) => index === 0 ? { ...line, debit: line.debit + 1 } : line);
  assert.match(renderLedger(state), /aria-label="Debits and credits are balanced: open reports"/);
  assert.match(renderLedger({ ...state, journal }), /aria-label="Ledger is out of balance: open reports"/);
});

test('parties page can open directly on the existing future memos', () => {
  const state = createInitialLedgerState();
  const page = renderToStaticMarkup(<PartiesView state={state} initialSection="memos" onStateChange={noop} onPromoteDraft={noop} />);
  assert.ok(state.futureMemos.length > 0);
  assert.ok(page.includes(state.futureMemos[0].memoId));
});
