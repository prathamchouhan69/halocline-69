import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { computeBalances, formatINR } from '../ledger/engine';
import { createInitialLedgerState } from '../ledger/seed';
import type { LedgerState } from '../ledger/types';
import { CommandCentre } from './CommandCentre';

const noop = () => undefined;

function renderLedger(state: LedgerState) {
  return renderToStaticMarkup(<CommandCentre state={state} balances={computeBalances(state)} openEntry={noop} openReports={noop} openParties={noop} openRules={noop} />);
}

test('overview shows the existing ledger balances and identifies starter data', () => {
  const state = createInitialLedgerState();
  const balances = computeBalances(state);
  const page = renderLedger(state);
  for (const value of [balances.netInclConfirmedInterest, balances.totalLiquid, balances.debtorsPrincipal, balances.creditorsPrincipal, balances.cash, balances.axis, balances.uco]) {
    assert.ok(page.includes(formatINR(value)), `Missing ledger amount ${formatINR(value)}`);
  }
  assert.match(page, /Starter opening balances · Not synced to Zoho Books/);
  assert.match(page, /Debits and credits are balanced/);
  assert.equal([...page.matchAll(/aria-pressed="false"/g)].length, 3);
});

test('overview reflects voucher history without treating the opening record as a payment', () => {
  const state = createInitialLedgerState();
  const voucher = { ...state.vouchers[0], mode: 'R' as const, voucherId: 'QA-RECEIPT', totalAmount: 2750, userRemark: 'QA receipt' };
  const page = renderLedger({ ...state, vouchers: [...state.vouchers, voucher] });
  assert.match(page, /QA receipt/);
  assert.ok(page.includes(formatINR(voucher.totalAmount)));
  assert.doesNotMatch(page, /Starter opening balances/);
  assert.ok(!page.includes(formatINR(state.vouchers[0].totalAmount)));
});

test('overview offers an honest empty activity state', () => {
  const state = createInitialLedgerState();
  assert.match(renderLedger({ ...state, vouchers: [] }), /No vouchers yet. Post an entry to see it here./);
});
