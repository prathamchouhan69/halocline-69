import { computeBalances, verifyOpeningBalance } from '../ledger/engine';
import {
  AuditLogEntry,
  CorrectionRecord,
  FutureMemoRecord,
  JournalLine,
  LedgerState,
  PartyRecord,
  PendingTransferRecord,
  ReconciliationRecord,
  UnreconciledDiffRecord,
  VoucherRecord,
} from '../ledger/types';

export interface LinkedSheetMeta {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  lastSyncedAt: string;
}

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const SYNC_TABS = [
  'Dashboard',
  'Party_Master',
  'Vouchers',
  'Journal',
  'Pending_Transfers',
  'Reconciliation',
  'Unreconciled',
  'Future_Memos',
  'Corrections',
  'Audit_Log',
  'Controls',
] as const;

export function parseSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function sheetsFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let detail = `Google Sheets request failed (HTTP ${res.status})`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) detail = body.error.message;
    } catch {
      // Keep default HTTP message
    }
    throw new SheetsApiError(detail, res.status);
  }
  return (await res.json()) as T;
}

interface SpreadsheetMetadata {
  spreadsheetId: string;
  spreadsheetUrl?: string;
  properties?: { title?: string };
  sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
}

export async function fetchSpreadsheetMeta(
  spreadsheetId: string,
  accessToken: string,
): Promise<{ spreadsheetId: string; title: string; spreadsheetUrl: string; sheetTitles: string[] }> {
  const meta = await sheetsFetch<SpreadsheetMetadata>(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    accessToken,
  );
  return {
    spreadsheetId: meta.spreadsheetId,
    title: meta.properties?.title || 'Untitled Spreadsheet',
    spreadsheetUrl: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}`,
    sheetTitles: (meta.sheets || []).map((s) => s.properties?.title || '').filter(Boolean),
  };
}

export async function createLedgerSpreadsheet(
  title: string,
  accessToken: string,
): Promise<{ spreadsheetId: string; title: string; spreadsheetUrl: string }> {
  const body = {
    properties: { title: title.trim() || 'RTA by KARM (Master)' },
    sheets: SYNC_TABS.map((name, idx) => ({
      properties: {
        title: name,
        index: idx,
        gridProperties: { frozenRowCount: 1 },
      },
    })),
  };
  const created = await sheetsFetch<SpreadsheetMetadata>(SHEETS_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || title,
    spreadsheetUrl: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}`,
  };
}

async function ensureSyncTabsExist(spreadsheetId: string, accessToken: string): Promise<void> {
  const meta = await fetchSpreadsheetMeta(spreadsheetId, accessToken);
  const existing = new Set(meta.sheetTitles);
  const missing = SYNC_TABS.filter((tab) => !existing.has(tab));
  if (!missing.length) return;
  await sheetsFetch(`${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      requests: missing.map((title) => ({
        addSheet: {
          properties: {
            title,
            gridProperties: { frozenRowCount: 1 },
          },
        },
      })),
    }),
  });
}

function buildPushRanges(state: LedgerState): Array<{ range: string; values: Array<Array<string | number | boolean>> }> {
  const b = computeBalances(state);
  const memoTotal = state.futureMemos.reduce((s, m) => s + m.amount, 0);

  return [
    {
      range: 'Dashboard!A1:C15',
      values: [
        ['Metric', 'Value', 'Category'],
        ['Debtors Principal', b.debtorsPrincipal, 'CONFIRMED'],
        ['Creditors Principal', b.creditorsPrincipal, 'CONFIRMED'],
        ['Cash', b.cash, 'CONFIRMED'],
        ['Axis', b.axis, 'CONFIRMED'],
        ['UCO', b.uco, 'CONFIRMED'],
        ['Total Liquid', b.totalLiquid, 'CONFIRMED'],
        ['Confirmed Interest Receivable', b.confirmedInterestReceivable, 'CONFIRMED'],
        ['TBD Interest', 0, 'TBD'],
        ['Net Excl. Interest', b.netExclInterest, 'CONFIRMED'],
        ['Net Incl. Confirmed Interest', b.netInclConfirmedInterest, 'CONFIRMED'],
        ['Interest Income', b.interestIncome, 'CONFIRMED'],
        ['Total Expenses', b.totalExpenses, 'CONFIRMED'],
        ['Memo / Off-Ledger Total', memoTotal, 'MEMO_OFF_LEDGER'],
        ['Last Synced', new Date().toISOString(), 'SYSTEM'],
      ],
    },
    {
      range: 'Party_Master!A1',
      values: [
        ['PartyCode', 'Mnemonic', 'CanonicalName', 'Aliases', 'Phone', 'Type', 'PrincipalReceivable', 'PrincipalPayable', 'InterestReceivable', 'InterestPayable', 'Status', 'Alert', 'TBDInterest', 'Notes'],
        ...b.partyBalances.map((p) => [
          p.partyCode, p.mnemonic, p.canonicalName, p.aliases.join(', '), p.phone, p.type,
          p.principalReceivable, p.principalPayable, p.interestReceivable, p.interestPayable,
          p.status, p.alert, p.tbdInterest ? 'YES' : 'NO', p.notes,
        ]),
      ],
    },
    {
      range: 'Vouchers!A1',
      values: [
        ['VoucherID', 'Date', 'Time', 'PromptID', 'Mode', 'PartyCode', 'FromParty', 'ToParty', 'TotalAmount', 'Principal', 'Interest', 'Expense', 'Source', 'Destination', 'Status', 'AIRemark', 'UserRemark', 'NetBefore', 'NetAfter', 'NetChange', 'Warning', 'ReversedFlag', 'ReversalOf', 'OriginalVoucherID', 'Reference', 'IdempotencyKey'],
        ...state.vouchers.map((v) => [
          v.voucherId, v.date, v.time, v.promptId, v.mode, v.partyCode, v.fromParty, v.toParty,
          v.totalAmount, v.principal, v.interest, v.expense, v.source, v.destination, v.status,
          v.aiRemark, v.userRemark, v.netBefore, v.netAfter, v.netChange, v.warning,
          v.reversedFlag ? 'YES' : 'NO', v.reversalOf, v.originalVoucherId, v.reference, v.idempotencyKey,
        ]),
      ],
    },
    {
      range: 'Journal!A1',
      values: [
        ['JournalLineID', 'VoucherID', 'Date', 'Time', 'LineNo', 'AccountCode', 'AccountName', 'PartyCode', 'Debit', 'Credit', 'Principal', 'Interest', 'Expense', 'Source', 'Destination', 'Remark', 'Status', 'ReversalFlag', 'OriginalJournalLineID', 'Reference'],
        ...state.journal.map((j) => [
          j.journalLineId, j.voucherId, j.date, j.time, j.lineNo, j.accountCode, j.accountName,
          j.partyCode, j.debit, j.credit, j.principal, j.interest, j.expense, j.source, j.destination,
          j.remark, j.status, j.reversalFlag ? 'YES' : 'NO', j.originalJournalLineId, j.reference,
        ]),
      ],
    },
    {
      range: 'Pending_Transfers!A1',
      values: [
        ['TransferID', 'Date', 'Source', 'Destination', 'Amount', 'Beneficiary', 'PartyCode', 'Mode', 'Status', 'DraftVoucherID', 'FinalVoucherID', 'Remark', 'RawPrompt'],
        ...state.pendingTransfers.map((t) => [
          t.transferId, t.date, t.source || '', t.destination || '', t.amount, t.beneficiary,
          t.partyCode || '', t.mode, t.status, t.draftVoucherId, t.finalVoucherId, t.remark, t.rawPrompt,
        ]),
      ],
    },
    {
      range: 'Reconciliation!A1',
      values: [
        ['RecID', 'Date', 'Account', 'CalculatedClosing', 'ActualClosing', 'Difference', 'Status', 'ResolutionType', 'LinkedVoucherID', 'Remark'],
        ...state.reconciliations.map((r) => [
          r.recId, r.date, r.account, r.calculatedClosing, r.actualClosing, r.difference,
          r.status, r.resolutionType, r.linkedVoucherId, r.remark,
        ]),
      ],
    },
    {
      range: 'Unreconciled!A1',
      values: [
        ['DiffID', 'Date', 'Account', 'Calculated', 'Actual', 'Difference', 'Status', 'Reason', 'LinkedVoucherID', 'Notes'],
        ...state.unreconciled.map((u) => [
          u.diffId, u.date, u.account, u.calculated, u.actual, u.difference,
          u.status, u.reason, u.linkedVoucherId, u.notes,
        ]),
      ],
    },
    {
      range: 'Future_Memos!A1',
      values: [
        ['MemoID', 'Type', 'Party', 'Amount', 'DueDate', 'BillingDate', 'Status', 'Notes'],
        ...state.futureMemos.map((m) => [
          m.memoId, m.type, m.party, m.amount, m.dueDate, m.billingDate || '', m.status, m.notes,
        ]),
      ],
    },
    {
      range: 'Corrections!A1',
      values: [
        ['CorrectionID', 'OriginalVoucherID', 'ReversalVoucherID', 'NewVoucherID', 'Reason', 'Timestamp', 'User'],
        ...state.corrections.map((c) => [
          c.correctionId, c.originalVoucherId, c.reversalVoucherId, c.newVoucherId, c.reason, c.timestamp, c.user,
        ]),
      ],
    },
    {
      range: 'Audit_Log!A1',
      values: [
        ['Timestamp', 'Action', 'PromptID', 'VoucherID', 'User', 'DetailsJSON'],
        ...state.auditLog.map((a) => [a.timestamp, a.action, a.promptId, a.voucherId, a.user, a.details]),
      ],
    },
    {
      range: 'Controls!A1',
      values: [
        ['key', 'value'],
        ...Object.entries(state.controls).map(([k, v]) => [k, String(v)]),
      ],
    },
  ];
}

export async function pushLedgerToSheets(
  spreadsheetId: string,
  state: LedgerState,
  accessToken: string,
): Promise<{ updatedCells: number; syncedAt: string }> {
  await ensureSyncTabsExist(spreadsheetId, accessToken);

  const ranges = buildPushRanges(state);
  // Clear existing data in target tabs first so stale rows never linger
  await sheetsFetch(`${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`, accessToken, {
    method: 'POST',
    body: JSON.stringify({ ranges: SYNC_TABS.map((t) => `${t}!A:Z`) }),
  });

  const resp = await sheetsFetch<{ totalUpdatedCells?: number }>(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: ranges,
      }),
    },
  );

  return {
    updatedCells: resp.totalUpdatedCells || 0,
    syncedAt: new Date().toISOString(),
  };
}

interface BatchGetResponse {
  valueRanges?: Array<{ range?: string; values?: string[][] }>;
}

const num = (v: unknown): number => {
  const cleaned = String(v ?? '').replace(/[₹,\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
};

export async function pullLedgerFromSheets(
  spreadsheetId: string,
  fallbackState: LedgerState,
  accessToken: string,
): Promise<{ state: LedgerState; summary: string }> {
  const ranges = [
    'Party_Master!A2:N',
    'Vouchers!A2:Z',
    'Journal!A2:T',
    'Pending_Transfers!A2:M',
    'Reconciliation!A2:J',
    'Unreconciled!A2:J',
    'Future_Memos!A2:H',
    'Corrections!A2:G',
    'Audit_Log!A2:F',
    'Controls!A2:B',
  ];

  const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
  const data = await sheetsFetch<BatchGetResponse>(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${query}`,
    accessToken,
  );

  const vr = data.valueRanges || [];
  const rowsOf = (idx: number): string[][] => vr[idx]?.values || [];

  const partyRows = rowsOf(0);
  const voucherRows = rowsOf(1);
  const journalRows = rowsOf(2);
  const pendingRows = rowsOf(3);
  const recRows = rowsOf(4);
  const unrecRows = rowsOf(5);
  const memoRows = rowsOf(6);
  const corRows = rowsOf(7);
  const auditRows = rowsOf(8);
  const ctrlRows = rowsOf(9);

  if (!journalRows.length || !voucherRows.length) {
    throw new SheetsApiError(
      'This spreadsheet does not contain Vouchers or Journal rows yet. Push your current ledger first to initialise it.',
      400,
    );
  }

  const parties: PartyRecord[] = partyRows
    .filter((r) => r[0] && r[2])
    .map((r) => ({
      partyCode: String(r[0]),
      mnemonic: String(r[1] || r[0]),
      canonicalName: String(r[2]),
      aliases: String(r[3] || '').split(',').map((s) => s.trim()).filter(Boolean),
      phone: String(r[4] || ''),
      type: (r[5] === 'Debtor' || r[5] === 'Creditor' || r[5] === 'Both' ? r[5] : 'Both'),
      status: (r[10] === 'Settled' ? 'Settled' : 'Active'),
      alert: String(r[11] || ''),
      tbdInterest: String(r[12] || '').toUpperCase() === 'YES',
      notes: String(r[13] || ''),
    }));

  const vouchers: VoucherRecord[] = voucherRows
    .filter((r) => r[0])
    .map((r) => ({
      voucherId: String(r[0]),
      date: String(r[1] || ''),
      time: String(r[2] || '00:00:00'),
      promptId: String(r[3] || ''),
      mode: String(r[4] || 'R') as VoucherRecord['mode'],
      partyCode: String(r[5] || ''),
      fromParty: String(r[6] || ''),
      toParty: String(r[7] || ''),
      totalAmount: num(r[8]),
      principal: num(r[9]),
      interest: num(r[10]),
      expense: num(r[11]),
      source: String(r[12] || ''),
      destination: String(r[13] || ''),
      status: r[14] === 'REVERSED' ? 'REVERSED' : 'POSTED',
      aiRemark: String(r[15] || ''),
      userRemark: String(r[16] || ''),
      netBefore: num(r[17]),
      netAfter: num(r[18]),
      netChange: num(r[19]),
      warning: String(r[20] || ''),
      reversedFlag: String(r[21] || '').toUpperCase() === 'YES',
      reversalOf: String(r[22] || ''),
      originalVoucherId: String(r[23] || ''),
      reference: String(r[24] || ''),
      idempotencyKey: String(r[25] || r[0]),
    }));

  const journal: JournalLine[] = journalRows
    .filter((r) => r[0] && r[1])
    .map((r) => ({
      journalLineId: String(r[0]),
      voucherId: String(r[1]),
      date: String(r[2] || ''),
      time: String(r[3] || '00:00:00'),
      lineNo: num(r[4]) || 1,
      accountCode: String(r[5] || ''),
      accountName: String(r[6] || ''),
      partyCode: String(r[7] || ''),
      debit: num(r[8]),
      credit: num(r[9]),
      principal: num(r[10]),
      interest: num(r[11]),
      expense: num(r[12]),
      source: String(r[13] || ''),
      destination: String(r[14] || ''),
      remark: String(r[15] || ''),
      status: 'POSTED',
      reversalFlag: String(r[17] || '').toUpperCase() === 'YES',
      originalJournalLineId: String(r[18] || ''),
      reference: String(r[19] || ''),
    }));

  const pendingTransfers: PendingTransferRecord[] = pendingRows
    .filter((r) => r[0])
    .map((r) => ({
      transferId: String(r[0]),
      date: String(r[1] || ''),
      source: (r[2] === 'CASH' || r[2] === 'AXIS' || r[2] === 'UCO' ? r[2] : null),
      destination: (r[3] === 'CASH' || r[3] === 'AXIS' || r[3] === 'UCO' ? r[3] : null),
      amount: num(r[4]),
      beneficiary: String(r[5] || ''),
      partyCode: r[6] ? String(r[6]) : null,
      mode: (r[7] === 'R' || r[7] === 'G' || r[7] === 'P' || r[7] === 'B' || r[7] === 'T' ? r[7] : 'P'),
      status: (r[8] === 'SUCCEEDED' || r[8] === 'FAILED' ? r[8] : 'PENDING'),
      draftVoucherId: String(r[9] || ''),
      finalVoucherId: String(r[10] || ''),
      remark: String(r[11] || ''),
      rawPrompt: String(r[12] || ''),
    }));

  const reconciliations: ReconciliationRecord[] = recRows
    .filter((r) => r[0])
    .map((r) => ({
      recId: String(r[0]),
      date: String(r[1] || ''),
      account: (r[2] === 'CASH' || r[2] === 'AXIS' || r[2] === 'UCO' ? r[2] : 'CASH'),
      calculatedClosing: num(r[3]),
      actualClosing: num(r[4]),
      difference: num(r[5]),
      status: r[6] === 'UNRECONCILED' ? 'UNRECONCILED' : 'RECONCILED',
      resolutionType: String(r[7] || ''),
      linkedVoucherId: String(r[8] || ''),
      remark: String(r[9] || ''),
    }));

  const unreconciled: UnreconciledDiffRecord[] = unrecRows
    .filter((r) => r[0])
    .map((r) => ({
      diffId: String(r[0]),
      date: String(r[1] || ''),
      account: (r[2] === 'CASH' || r[2] === 'AXIS' || r[2] === 'UCO' ? r[2] : 'CASH'),
      calculated: num(r[3]),
      actual: num(r[4]),
      difference: num(r[5]),
      status: r[6] === 'RESOLVED' ? 'RESOLVED' : 'UNRESOLVED',
      reason: String(r[7] || ''),
      linkedVoucherId: String(r[8] || ''),
      notes: String(r[9] || ''),
    }));

  const futureMemos: FutureMemoRecord[] = memoRows
    .filter((r) => r[0])
    .map((r) => ({
      memoId: String(r[0]),
      type: r[1] === 'OFF_LEDGER_CONTINGENT' ? 'OFF_LEDGER_CONTINGENT' : 'FUTURE_DUE',
      party: String(r[2] || ''),
      amount: num(r[3]),
      dueDate: String(r[4] || ''),
      billingDate: r[5] ? String(r[5]) : undefined,
      status: 'MEMO_ONLY',
      notes: String(r[7] || ''),
    }));

  const corrections: CorrectionRecord[] = corRows
    .filter((r) => r[0])
    .map((r) => ({
      correctionId: String(r[0]),
      originalVoucherId: String(r[1] || ''),
      reversalVoucherId: String(r[2] || ''),
      newVoucherId: String(r[3] || ''),
      reason: String(r[4] || ''),
      timestamp: String(r[5] || ''),
      user: String(r[6] || 'owner'),
    }));

  const auditLog: AuditLogEntry[] = auditRows
    .filter((r) => r[0])
    .map((r) => ({
      timestamp: String(r[0]),
      action: String(r[1] || ''),
      promptId: String(r[2] || ''),
      voucherId: String(r[3] || ''),
      user: String(r[4] || 'owner'),
      details: String(r[5] || ''),
    }));

  const ctrlMap = new Map<string, string>();
  ctrlRows.forEach((r) => {
    if (r[0]) ctrlMap.set(String(r[0]), String(r[1] ?? ''));
  });

  const nextState: LedgerState = {
    ...fallbackState,
    parties: parties.length ? parties : fallbackState.parties,
    vouchers,
    journal,
    pendingTransfers,
    reconciliations,
    unreconciled,
    futureMemos: futureMemos.length ? futureMemos : fallbackState.futureMemos,
    corrections,
    auditLog,
    controls: {
      ...fallbackState.controls,
      cashLimit: ctrlMap.has('cashLimit') ? num(ctrlMap.get('cashLimit')) : fallbackState.controls.cashLimit,
      axisLimit: ctrlMap.has('axisLimit') ? num(ctrlMap.get('axisLimit')) : fallbackState.controls.axisLimit,
      ucoLimit: ctrlMap.has('ucoLimit') ? num(ctrlMap.get('ucoLimit')) : fallbackState.controls.ucoLimit,
      lastVoucherSeq: ctrlMap.has('lastVoucherSeq') ? num(ctrlMap.get('lastVoucherSeq')) : vouchers.length,
      lastJournalSeq: ctrlMap.has('lastJournalSeq') ? num(ctrlMap.get('lastJournalSeq')) : journal.length,
      lastPromptSeq: ctrlMap.has('lastPromptSeq') ? num(ctrlMap.get('lastPromptSeq')) : fallbackState.controls.lastPromptSeq,
      lastTransferSeq: ctrlMap.has('lastTransferSeq') ? num(ctrlMap.get('lastTransferSeq')) : pendingTransfers.length,
      lastDiffSeq: ctrlMap.has('lastDiffSeq') ? num(ctrlMap.get('lastDiffSeq')) : unreconciled.length,
      lastRecSeq: ctrlMap.has('lastRecSeq') ? num(ctrlMap.get('lastRecSeq')) : reconciliations.length,
      lastCorrectionSeq: ctrlMap.has('lastCorrectionSeq') ? num(ctrlMap.get('lastCorrectionSeq')) : corrections.length,
      lastReconcileDate: ctrlMap.get('lastReconcileDate') || fallbackState.controls.lastReconcileDate,
      dashboardRefreshedAt: new Date().toISOString(),
    },
    postedIdempotencyKeys: vouchers.map((v) => v.idempotencyKey).filter(Boolean),
  };

  // Validate double-entry balance integrity before accepting pulled data
  const bal = computeBalances(nextState);
  if (!bal.isBalanced) {
    throw new SheetsApiError(
      `Pulled Journal is unbalanced (DR ${bal.totalJournalDebit} vs CR ${bal.totalJournalCredit}). Local ledger left untouched.`,
      422,
    );
  }
  const openingCheck = verifyOpeningBalance(nextState);
  const openingNote = openingCheck.passed ? 'Opening verified' : 'Custom opening / post-opening edits';

  return {
    state: nextState,
    summary: `Pulled ${vouchers.length} vouchers, ${journal.length} journal lines, ${nextState.parties.length} parties (${openingNote}).`,
  };
}
