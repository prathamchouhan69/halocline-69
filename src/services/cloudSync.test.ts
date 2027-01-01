import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuditId,
  clampStr,
  isStarterUntouchedState,
  sanitizeId,
  toFirestoreFutureMemo,
  toFirestoreParty,
  toFirestorePendingTransfer,
  toFirestoreVoucher,
} from './cloudSync';
import { createInitialLedgerState } from '../ledger/seed';

test('sanitizeId strips invalid characters and caps length at 64', () => {
  assert.equal(sanitizeId('V-2026/12:29 0001!'), 'V-2026-12-29-0001');
  assert.equal(sanitizeId('a'.repeat(120)).length, 64);
  assert.equal(sanitizeId('***', 'fallback'), 'fallback');
});

test('toFirestoreParty omits null optional numbers and clamps aliases <= 20', () => {
  const data = toFirestoreParty('user_1', {
    partyCode: 'P0001',
    mnemonic: 'TEST',
    canonicalName: 'Test Party',
    aliases: Array.from({ length: 30 }, (_, i) => `alias-${i}`),
    phone: '9999999999',
    type: 'Debtor',
    status: 'Active',
    alert: '',
    tbdInterest: false,
    notes: 'x'.repeat(800),
    interestRateMonthly: null,
    dueDay: 5,
  });
  assert.equal('interestRateMonthly' in data, false);
  assert.equal(data.dueDay, 5);
  assert.equal((data.aliases as string[]).length, 20);
  assert.equal((data.notes as string).length, 600);
});

test('toFirestorePendingTransfer converts null account and party fields to empty strings', () => {
  const data = toFirestorePendingTransfer('user_1', {
    transferId: 'PT-0001',
    date: '2026-12-29',
    source: null,
    destination: null,
    amount: 500,
    beneficiary: 'Test',
    partyCode: null,
    mode: 'P',
    status: 'PENDING',
    draftVoucherId: '',
    finalVoucherId: '',
    remark: 'Held',
    rawPrompt: 'H 500 Test',
  });
  assert.equal(data.source, '');
  assert.equal(data.destination, '');
  assert.equal(data.partyCode, '');
});

test('toFirestoreFutureMemo omits undefined optional fields', () => {
  const data = toFirestoreFutureMemo('user_1', {
    memoId: 'MEMO-0001',
    type: 'FUTURE_DUE',
    party: 'Bittu',
    amount: 2700,
    dueDate: '2027-01-02',
    status: 'MEMO_ONLY',
    notes: 'note',
  });
  assert.equal('billingDate' in data, false);
  assert.equal('promotedVoucherId' in data, false);
});

test('toFirestoreVoucher enforces valid ISO date and clamps remarks', () => {
  const data = toFirestoreVoucher('user_1', {
    voucherId: 'V-1',
    date: 'bad-date',
    time: '12:00:00',
    promptId: 'PR-1',
    mode: 'R',
    partyCode: 'P0001',
    fromParty: 'A',
    toParty: 'B',
    totalAmount: 100,
    principal: 100,
    interest: 0,
    expense: 0,
    source: 'CASH',
    destination: '',
    status: 'POSTED',
    aiRemark: clampStr('a', 600),
    userRemark: 'u'.repeat(700),
    netBefore: 0,
    netAfter: 0,
    netChange: 0,
    warning: '',
    reversedFlag: false,
    reversalOf: '',
    originalVoucherId: '',
    reference: '',
    idempotencyKey: 'idem-1',
  });
  assert.match(data.date as string, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((data.userRemark as string).length, 500);
});

test('buildAuditId produces deterministic rule-safe IDs and isStarterUntouchedState detects starter ledger', () => {
  const entry = {
    timestamp: '2026-12-29T10:11:12.000Z',
    action: 'OPENING',
    promptId: '',
    voucherId: 'V-1',
    user: 'owner',
    details: 'ok',
  };
  const id = buildAuditId(0, entry);
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
  assert.equal(buildAuditId(42, entry), id);
  assert.notEqual(buildAuditId(0, { ...entry, details: 'other' }), id);
  const starter = createInitialLedgerState();
  assert.equal(isStarterUntouchedState(starter), true);
  starter.vouchers.push({ ...starter.vouchers[0], voucherId: 'V-2', mode: 'R' });
  assert.equal(isStarterUntouchedState(starter), false);
});
