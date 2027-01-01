import { addParty, computeBalances, formatINR, postDraft, round2 } from './engine';
import type { JournalLine, LedgerState, LiquidAccountCode, VoucherRecord } from './types';
import { OPENING_DATE } from './seed';

function nextVoucherSeq(state: LedgerState, date: string): string {
  const prefix = `V-${date.replace(/-/g, '')}-`;
  const maxSeq = state.vouchers.reduce((max, v) => {
    if (!v.voucherId.startsWith(prefix)) return max;
    const n = Number(v.voucherId.slice(prefix.length));
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function nowTime(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function makeAudit(action: string, voucherId: string, details: string, promptId = 'OPEN-ITEM') {
  return {
    timestamp: new Date().toISOString(),
    action,
    promptId,
    voucherId,
    user: 'owner',
    details,
  };
}

/**
 * Computes the remaining unallocated tracked interest pool (`INT_REC` lines with no partyCode).
 * Starts at ₹15,000 from the 01 Jan 2027 opening snapshot.
 */
export function getUnallocatedInterestPool(state: LedgerState): number {
  let pool = 0;
  for (const line of state.journal) {
    if (line.status !== 'POSTED') continue;
    if (line.accountCode === 'INT_REC' && !line.partyCode) {
      pool += Number(line.debit || 0) - Number(line.credit || 0);
    }
  }
  return round2(Math.max(0, pool));
}

export interface InterestAllocationInput {
  partyCode: string;
  amount: number;
}

/**
 * Reclassifies part or all of the unallocated `INT_REC` pool to specific parties.
 * Strictly zero change to Total Assets or Net Position (`DR INT_REC <party> / CR INT_REC (pool)`).
 */
export function allocateInterestPool(
  allocations: InterestAllocationInput[],
  state: LedgerState,
  date = OPENING_DATE,
): { ok: boolean; error?: string; state: LedgerState; voucherId?: string } {
  const remaining = getUnallocatedInterestPool(state);
  if (remaining <= 0) {
    return { ok: false, error: 'The unallocated interest pool is already ₹0.', state };
  }

  const cleaned = allocations
    .map((a) => ({ partyCode: a.partyCode.trim(), amount: round2(Number(a.amount || 0)) }))
    .filter((a) => a.partyCode && a.amount > 0);

  if (cleaned.length === 0) {
    return { ok: false, error: 'Add at least one party allocation greater than ₹0.', state };
  }

  const seen = new Set<string>();
  let total = 0;
  for (const row of cleaned) {
    if (seen.has(row.partyCode)) {
      return { ok: false, error: 'Each party can only appear once in an allocation batch.', state };
    }
    seen.add(row.partyCode);
    const party = state.parties.find((p) => p.partyCode === row.partyCode);
    if (!party) {
      return { ok: false, error: `Unknown party code: ${row.partyCode}.`, state };
    }
    total = round2(total + row.amount);
  }

  if (total - remaining > 0.009) {
    return {
      ok: false,
      error: `Allocated total (${formatINR(total)}) exceeds remaining pool (${formatINR(remaining)}).`,
      state,
    };
  }

  const before = computeBalances(state);
  const voucherId = nextVoucherSeq(state, date);
  const time = nowTime();
  const journalLines: JournalLine[] = [];
  let lineNo = 0;

  const summaryParts: string[] = [];
  for (const row of cleaned) {
    const party = state.parties.find((p) => p.partyCode === row.partyCode)!;
    summaryParts.push(`${party.canonicalName} ${formatINR(row.amount)}`);
    lineNo += 1;
    journalLines.push({
      journalLineId: `J-${voucherId}-${lineNo}`,
      voucherId,
      date,
      time,
      lineNo,
      accountCode: 'INT_REC',
      accountName: `${party.canonicalName} — Pending Interest Receivable`,
      partyCode: party.partyCode,
      debit: row.amount,
      credit: 0,
      principal: 0,
      interest: row.amount,
      expense: 0,
      source: '',
      destination: '',
      remark: `Allocated from unallocated tracked interest pool to ${party.canonicalName}`,
      status: 'POSTED',
      reversalFlag: false,
      originalJournalLineId: '',
      reference: 'INT-POOL-ALLOC',
    });
  }

  lineNo += 1;
  journalLines.push({
    journalLineId: `J-${voucherId}-${lineNo}`,
    voucherId,
    date,
    time,
    lineNo,
    accountCode: 'INT_REC',
    accountName: 'Unallocated Tracked Interest Receivable',
    partyCode: '',
    debit: 0,
    credit: total,
    principal: 0,
    interest: total,
    expense: 0,
    source: '',
    destination: '',
    remark: `Reclassified ${formatINR(total)} from unallocated pool (${summaryParts.join(', ')})`,
    status: 'POSTED',
    reversalFlag: false,
    originalJournalLineId: '',
    reference: 'INT-POOL-ALLOC',
  });

  const voucher: VoucherRecord = {
    voucherId,
    date,
    time,
    promptId: 'OPEN-ITEM-INT-ALLOC',
    mode: 'I',
    partyCode: cleaned.length === 1 ? cleaned[0].partyCode : '',
    fromParty: '',
    toParty: cleaned.length === 1 ? cleaned[0].partyCode : '',
    totalAmount: total,
    principal: 0,
    interest: total,
    expense: 0,
    source: '',
    destination: '',
    status: 'POSTED',
    aiRemark: `Allocated ${formatINR(total)} tracked interest: ${summaryParts.join(', ')}`,
    userRemark: `Interest pool breakdown (${formatINR(remaining)} → ${formatINR(round2(remaining - total))})`,
    netBefore: before.netInclConfirmedInterest,
    netAfter: before.netInclConfirmedInterest,
    netChange: 0,
    warning: '',
    reversedFlag: false,
    reversalOf: '',
    originalVoucherId: '',
    reference: 'INT-POOL-ALLOC',
    idempotencyKey: `INTALLOC-${date}-${total}-${cleaned.map((c) => `${c.partyCode}:${c.amount}`).join('|')}`,
  };

  const nextState: LedgerState = {
    ...state,
    vouchers: [...state.vouchers, voucher],
    journal: [...state.journal, ...journalLines],
    auditLog: [
      makeAudit(
        'INTEREST_POOL_ALLOCATED',
        voucherId,
        `Allocated ${formatINR(total)} from unallocated pool (${summaryParts.join(', ')}); remaining ${formatINR(round2(remaining - total))}.`,
      ),
      ...state.auditLog,
    ],
  };

  return { ok: true, state: nextState, voucherId };
}

export type AmitResolutionMode = LiquidAccountCode | 'WRITE_OFF';

/**
 * Resolves Amit chacha's pending −₹10,000 reduction (`P0004`) via Cash, UCO, Axis, or explicit Write-off.
 * Clears his "Mode pending" alert once posted.
 */
export function resolveAmitModePending(
  mode: AmitResolutionMode,
  amountInput: number,
  state: LedgerState,
  date = OPENING_DATE,
  acknowledgeWriteOff = false,
): { ok: boolean; error?: string; state: LedgerState; voucherId?: string } {
  const amit = state.parties.find((p) => p.partyCode === 'P0004');
  if (!amit) {
    return { ok: false, error: 'Amit chacha (P0004) was not found in the party list.', state };
  }
  const amount = round2(Number(amountInput || 0));
  if (amount <= 0) {
    return { ok: false, error: 'Enter a positive adjustment amount.', state };
  }

  let nextState: LedgerState;
  let voucherId: string;

  if (mode === 'WRITE_OFF') {
    if (!acknowledgeWriteOff) {
      return {
        ok: false,
        error: `Confirm the net position decrease of ${formatINR(amount)} before writing off.`,
        state,
      };
    }
    const before = computeBalances(state);
    voucherId = nextVoucherSeq(state, date);
    const time = nowTime();
    const lines: JournalLine[] = [
      {
        journalLineId: `J-${voucherId}-1`,
        voucherId,
        date,
        time,
        lineNo: 1,
        accountCode: 'EXPENSE',
        accountName: 'Expense — Bad Debt / Write-off',
        partyCode: amit.partyCode,
        debit: amount,
        credit: 0,
        principal: 0,
        interest: 0,
        expense: amount,
        source: '',
        destination: '',
        remark: `Write-off / discount confirmed for ${amit.canonicalName} (−${formatINR(amount)})`,
        status: 'POSTED',
        reversalFlag: false,
        originalJournalLineId: '',
        reference: 'AMIT-MODE-RESOLVE',
      },
      {
        journalLineId: `J-${voucherId}-2`,
        voucherId,
        date,
        time,
        lineNo: 2,
        accountCode: 'DEBTOR_PRIN',
        accountName: `${amit.canonicalName} — Principal Receivable`,
        partyCode: amit.partyCode,
        debit: 0,
        credit: amount,
        principal: amount,
        interest: 0,
        expense: 0,
        source: '',
        destination: '',
        remark: `Principal reduction resolved as write-off / discount`,
        status: 'POSTED',
        reversalFlag: false,
        originalJournalLineId: '',
        reference: 'AMIT-MODE-RESOLVE',
      },
    ];
    const voucher: VoucherRecord = {
      voucherId,
      date,
      time,
      promptId: 'AMIT-MODE-RESOLVE',
      mode: 'E',
      partyCode: amit.partyCode,
      fromParty: amit.partyCode,
      toParty: '',
      totalAmount: amount,
      principal: amount,
      interest: 0,
      expense: amount,
      source: '',
      destination: '',
      status: 'POSTED',
      aiRemark: `Resolved ${amit.canonicalName} −${formatINR(amount)} as write-off / discount`,
      userRemark: `Amit chacha pending mode resolved (Write-off)`,
      netBefore: before.netInclConfirmedInterest,
      netAfter: round2(before.netInclConfirmedInterest - amount),
      netChange: round2(-amount),
      warning: `Net position decreased by ${formatINR(amount)} (write-off).`,
      reversedFlag: false,
      reversalOf: '',
      originalVoucherId: '',
      reference: 'AMIT-MODE-RESOLVE',
      idempotencyKey: `AMIT-WRITEOFF-${date}-${amount}`,
    };
    nextState = {
      ...state,
      vouchers: [...state.vouchers, voucher],
      journal: [...state.journal, ...lines],
    };
  } else {
    const res = postDraft(
      {
        draftId: `AMIT-RESOLVE-${Date.now()}`,
        rawPrompt: `Resolved Amit chacha ${formatINR(amount)} reduction via ${mode}`,
        mode: 'R',
        date,
        partyCode: amit.partyCode,
        partyName: amit.canonicalName,
        fromPartyCode: amit.partyCode,
        toPartyCode: null,
        amount,
        source: mode,
        destination: null,
        splits: [{ kind: 'PRINCIPAL', amount }],
        remark: `Amit chacha pending −${formatINR(amount)} resolved via ${mode}`,
        voucherModes: ['R'],
        passThrough: null,
        reference: 'AMIT-MODE-RESOLVE',
        originalVoucherId: null,
        closeCounts: null,
        netPositionWarning: null,
        missingFields: [],
      },
      state,
      { rawPrompt: `Resolved Amit chacha ${formatINR(amount)} via ${mode}` },
    );
    if (!res.ok || !res.voucherId) {
      return { ok: false, error: res.error || 'Could not post Amit chacha resolution.', state };
    }
    nextState = res.state;
    voucherId = res.voucherId;
  }

  // Clear pending alert cleanly and record resolution in notes + audit log
  const updatedParties = nextState.parties.map((p) => {
    if (p.partyCode !== amit.partyCode) return p;
    const clearedAlert = /mode pending/i.test(p.alert) ? '' : p.alert;
    return {
      ...p,
      alert: clearedAlert,
      notes: `${p.notes} · Resolved −${formatINR(amount)} via ${mode === 'WRITE_OFF' ? 'Write-off' : mode} on ${date}`,
    };
  });

  nextState = {
    ...nextState,
    parties: updatedParties,
    auditLog: [
      makeAudit(
        'AMIT_MODE_RESOLVED',
        voucherId,
        `Resolved Amit chacha −${formatINR(amount)} mode pending via ${mode === 'WRITE_OFF' ? 'Write-off / Discount' : mode}.`,
      ),
      ...nextState.auditLog,
    ],
  };

  return { ok: true, state: nextState, voucherId };
}

export type OffLedgerMemoAction = 'KEEP' | 'SETTLE' | 'RECORD_LIABILITY';

/**
 * Confirms or converts an off-ledger contingent memo (e.g. `MEMO-0002`, Bittu 2 Credit Card ₹41,000).
 * Converting to on-ledger uses a balanced ₹0-net pass-through (`DR AR Bittu / CR AP Bittu 2 Credit Card`)
 * so both the liability and expected repayment from Bittu are tracked without distorting Net Position.
 */
export function confirmOffLedgerMemo(
  memoId: string,
  action: OffLedgerMemoAction,
  state: LedgerState,
  date = OPENING_DATE,
): { ok: boolean; error?: string; state: LedgerState; voucherId?: string } {
  const memo = state.futureMemos.find((m) => m.memoId === memoId);
  if (!memo) return { ok: false, error: `Memo ${memoId} not found.`, state };
  if (memo.status === 'PROMOTED') {
    return { ok: false, error: `Memo ${memoId} has already been resolved.`, state };
  }

  if (action === 'KEEP') {
    const nextState: LedgerState = {
      ...state,
      futureMemos: state.futureMemos.map((m) =>
        m.memoId === memoId
          ? { ...m, notes: `${m.notes.replace(/\s*·\s*Confirmed off-ledger on \d{4}-\d{2}-\d{2}$/, '')} · Confirmed off-ledger on ${date}` }
          : m,
      ),
      auditLog: [
        makeAudit('OFF_LEDGER_MEMO_CONFIRMED', memoId, `Kept ${memo.party} (${formatINR(memo.amount)}) excluded from net position on ${date}.`),
        ...state.auditLog,
      ],
    };
    return { ok: true, state: nextState };
  }

  if (action === 'SETTLE') {
    const nextState: LedgerState = {
      ...state,
      futureMemos: state.futureMemos.map((m) =>
        m.memoId === memoId
          ? { ...m, status: 'PROMOTED', notes: `${m.notes} · Marked settled off-ledger on ${date}` }
          : m,
      ),
      auditLog: [
        makeAudit('OFF_LEDGER_MEMO_SETTLED', memoId, `Marked ${memo.party} (${formatINR(memo.amount)}) settled off-ledger (zero ledger impact).`),
        ...state.auditLog,
      ],
    };
    return { ok: true, state: nextState };
  }

  // RECORD_LIABILITY: ensure a Creditor party exists for the card liability, and record ₹0-net paired entry with Bittu
  let workingState = state;
  let ccParty = workingState.parties.find((p) => p.mnemonic === 'BITTUCC2' || p.canonicalName.toLowerCase() === memo.party.toLowerCase());
  if (!ccParty) {
    const created = addParty(
      {
        canonicalName: memo.party,
        mnemonic: 'BITTUCC2',
        aliases: 'bittu 2, credit card, cc2',
        type: 'Creditor',
        notes: `Promoted from off-ledger memo ${memo.memoId} on ${date}`,
      },
      workingState,
    );
    if (!created.ok || !created.party) {
      return { ok: false, error: created.error || 'Could not create credit card liability party.', state };
    }
    workingState = created.state;
    ccParty = created.party;
  }

  const bittu = workingState.parties.find((p) => p.partyCode === 'P0016');
  if (!bittu) {
    return { ok: false, error: 'Linked party Bittu (P0016) not found.', state };
  }

  const before = computeBalances(workingState);
  const amount = round2(memo.amount);
  const voucherId = nextVoucherSeq(workingState, date);
  const time = nowTime();

  const lines: JournalLine[] = [
    {
      journalLineId: `J-${voucherId}-1`,
      voucherId,
      date,
      time,
      lineNo: 1,
      accountCode: 'DEBTOR_PRIN',
      accountName: `${bittu.canonicalName} — Principal Receivable`,
      partyCode: bittu.partyCode,
      debit: amount,
      credit: 0,
      principal: amount,
      interest: 0,
      expense: 0,
      source: '',
      destination: '',
      remark: `Expected repayment from ${bittu.canonicalName} for ${memo.party} (${memo.memoId})`,
      status: 'POSTED',
      reversalFlag: false,
      originalJournalLineId: '',
      reference: memo.memoId,
    },
    {
      journalLineId: `J-${voucherId}-2`,
      voucherId,
      date,
      time,
      lineNo: 2,
      accountCode: 'CREDITOR_PRIN',
      accountName: `${ccParty.canonicalName} — Principal Payable`,
      partyCode: ccParty.partyCode,
      debit: 0,
      credit: amount,
      principal: amount,
      interest: 0,
      expense: 0,
      source: '',
      destination: '',
      remark: `Realized liability for ${memo.party} promoted from ${memo.memoId}`,
      status: 'POSTED',
      reversalFlag: false,
      originalJournalLineId: '',
      reference: memo.memoId,
    },
  ];

  const voucher: VoucherRecord = {
    voucherId,
    date,
    time,
    promptId: `PROMOTE-${memo.memoId}`,
    mode: 'X',
    partyCode: ccParty.partyCode,
    fromParty: ccParty.partyCode,
    toParty: bittu.partyCode,
    totalAmount: amount,
    principal: amount,
    interest: 0,
    expense: 0,
    source: '',
    destination: '',
    status: 'POSTED',
    aiRemark: `Promoted ${memo.party} ${formatINR(amount)}: Receivable from ${bittu.canonicalName} / Payable to ${ccParty.canonicalName}`,
    userRemark: `Promoted ${memo.memoId} on-ledger (₹0 net position impact)`,
    netBefore: before.netInclConfirmedInterest,
    netAfter: before.netInclConfirmedInterest,
    netChange: 0,
    warning: '',
    reversedFlag: false,
    reversalOf: '',
    originalVoucherId: '',
    reference: memo.memoId,
    idempotencyKey: `MEMO-LIABILITY-${memo.memoId}`,
  };

  const nextState: LedgerState = {
    ...workingState,
    vouchers: [...workingState.vouchers, voucher],
    journal: [...workingState.journal, ...lines],
    futureMemos: workingState.futureMemos.map((m) =>
      m.memoId === memoId
        ? { ...m, status: 'PROMOTED', notes: `${m.notes} · Recorded on-ledger as ${voucherId} on ${date}` }
        : m,
    ),
    auditLog: [
      makeAudit(
        'OFF_LEDGER_MEMO_PROMOTED',
        voucherId,
        `Recorded ${memo.party} (${formatINR(amount)}) as paired Receivable/Payable (₹0 net impact).`,
      ),
      ...workingState.auditLog,
    ],
  };

  return { ok: true, state: nextState, voucherId };
}

/** Generates a clean unique uppercase mnemonic from a party name (e.g. "Mohit Kumar" -> "MOHIT"). */
export function suggestMnemonicForName(name: string, state: LedgerState): string {
  const base =
    name
      .trim()
      .toUpperCase()
      .split(/\s+/)[0]
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 10) || 'PARTY';
  const taken = new Set(state.parties.map((p) => p.mnemonic.toUpperCase()));
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}${i}`)) i += 1;
  return `${base}${i}`;
}
