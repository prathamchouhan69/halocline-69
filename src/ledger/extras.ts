import { computeBalances, DateRange, formatINR, round2 } from './engine';
import type { ComputedPartyBalance, JournalLine, LedgerState, LiquidAccountCode } from './types';
import type { LinkedSheetMeta } from '../services/sheetsSync';

export interface PassbookEntry {
  journalLineId: string;
  voucherId: string;
  date: string;
  time: string;
  accountCode: LiquidAccountCode;
  debit: number;
  credit: number;
  netEffect: number;
  runningBalance: number;
  remark: string;
  partyCode: string;
}

export interface AccountPassbook {
  account: LiquidAccountCode;
  openingBalance: number;
  closingBalance: number;
  totalIn: number;
  totalOut: number;
  entries: PassbookEntry[];
}

export function buildAccountPassbook(
  state: LedgerState,
  account: LiquidAccountCode,
  range: DateRange = { from: '', to: '' },
): AccountPassbook {
  const from = range.from.trim();
  const to = range.to.trim();
  const inverted = Boolean(from && to && from > to);

  const compareLineId = (idA: string, idB: string) => {
    const mA = /^J-(\d+)$/.exec(idA);
    const mB = /^J-(\d+)$/.exec(idB);
    if (mA && mB) return Number(mA[1]) - Number(mB[1]);
    return idA.localeCompare(idB);
  };

  const accountLines = [...state.journal]
    .filter((l) => l.status === 'POSTED' && l.accountCode === account)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.time !== b.time) return a.time.localeCompare(b.time);
      return compareLineId(a.journalLineId, b.journalLineId);
    });

  let running = 0;
  let openingBalance = 0;
  let totalIn = 0;
  let totalOut = 0;
  const entries: PassbookEntry[] = [];

  for (const line of accountLines) {
    const netEffect = round2(line.debit - line.credit);
    if (inverted) {
      running = round2(running + netEffect);
      continue;
    }

    if (from && line.date < from) {
      running = round2(running + netEffect);
      openingBalance = running;
      continue;
    }

    if (to && line.date > to) {
      continue;
    }

    running = round2(running + netEffect);
    totalIn = round2(totalIn + line.debit);
    totalOut = round2(totalOut + line.credit);

    entries.push({
      journalLineId: line.journalLineId,
      voucherId: line.voucherId,
      date: line.date,
      time: line.time,
      accountCode: account,
      debit: line.debit,
      credit: line.credit,
      netEffect,
      runningBalance: running,
      remark: line.remark,
      partyCode: line.partyCode,
    });
  }

  return {
    account,
    openingBalance,
    closingBalance: entries.length > 0 ? running : openingBalance,
    totalIn,
    totalOut,
    entries,
  };
}

export interface PartyStatement {
  party: ComputedPartyBalance;
  generatedDate: string;
  range: DateRange;
  lines: JournalLine[];
  totalDebit: number;
  totalCredit: number;
}

export function buildPartyStatement(
  state: LedgerState,
  partyCode: string,
  range: DateRange = { from: '', to: '' },
): PartyStatement | null {
  const b = computeBalances(state);
  const party = b.partyBalances.find((p) => p.partyCode === partyCode);
  if (!party) return null;

  const from = range.from.trim();
  const to = range.to.trim();
  const inverted = Boolean(from && to && from > to);

  const lines = inverted
    ? []
    : [...state.journal]
        .filter((l) => l.status === 'POSTED' && l.partyCode === partyCode)
        .filter((l) => (!from || l.date >= from) && (!to || l.date <= to))
        .sort((a, b2) => {
          if (a.date !== b2.date) return a.date.localeCompare(b2.date);
          if (a.time !== b2.time) return a.time.localeCompare(b2.time);
          const mA = /^J-(\d+)$/.exec(a.journalLineId);
          const mB = /^J-(\d+)$/.exec(b2.journalLineId);
          if (mA && mB) return Number(mA[1]) - Number(mB[1]);
          return a.journalLineId.localeCompare(b2.journalLineId);
        });

  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));

  return {
    party,
    generatedDate: new Date().toISOString().slice(0, 10),
    range,
    lines,
    totalDebit,
    totalCredit,
  };
}

export function formatPartyWhatsAppText(statement: PartyStatement): string {
  const { party, lines, range, generatedDate } = statement;
  const headerLines = [
    `*RTA by KARM — Account Statement*`,
    `Party: ${party.canonicalName} (${party.partyCode})`,
    `Date: ${generatedDate}`,
  ];
  if (range.from || range.to) {
    headerLines.push(`Period: ${range.from || 'Start'} to ${range.to || 'Today'}`);
  }

  const summaryLines = ['', '*Current Balances:*'];
  if (Math.abs(party.principalReceivable) >= 0.01) {
    summaryLines.push(
      party.principalReceivable > 0
        ? `Principal Receivable (you owe): ${formatINR(party.principalReceivable)}`
        : `Principal Receivable (overpaid credit): ${formatINR(party.principalReceivable)}`,
    );
  }
  if (Math.abs(party.principalPayable) >= 0.01) {
    summaryLines.push(
      party.principalPayable > 0
        ? `Principal Payable (to pay you): ${formatINR(party.principalPayable)}`
        : `Principal Payable (overpaid advance): ${formatINR(party.principalPayable)}`,
    );
  }
  if (Math.abs(party.interestReceivable) >= 0.01) {
    summaryLines.push(
      party.interestReceivable > 0
        ? `Confirmed Pending Interest: ${formatINR(party.interestReceivable)}`
        : `Confirmed Pending Interest (credit): ${formatINR(party.interestReceivable)}`,
    );
  }
  if (Math.abs(party.interestPayable) >= 0.01) {
    summaryLines.push(
      party.interestPayable > 0
        ? `Interest Payable: ${formatINR(party.interestPayable)}`
        : `Interest Payable (advance): ${formatINR(party.interestPayable)}`,
    );
  }
  if (party.tbdInterest) {
    summaryLines.push(`Pending Interest: TBD (unconfirmed, Rs 0 booked)`);
  }
  if (
    Math.abs(party.principalReceivable) < 0.01 &&
    Math.abs(party.principalPayable) < 0.01 &&
    Math.abs(party.interestReceivable) < 0.01 &&
    Math.abs(party.interestPayable) < 0.01 &&
    !party.tbdInterest
  ) {
    summaryLines.push(`Settled at ${formatINR(0)}`);
  }

  const recent = lines.slice(-6);
  const historyLines: string[] = [];
  if (recent.length > 0) {
    historyLines.push('', `*Recent Entries (${recent.length} of ${lines.length}):*`);
    for (const l of recent) {
      const side = l.debit > 0 ? `DR ${formatINR(l.debit)}` : `CR ${formatINR(l.credit)}`;
      const note = l.remark ? ` - ${l.remark.slice(0, 60)}` : '';
      historyLines.push(`- ${l.date} | ${side}${note}`);
    }
  }

  return [...headerLines, ...summaryLines, ...historyLines].join('\n');
}

export interface BackupSnapshot {
  app: 'RTA by KARM';
  schemaVersion: 1;
  exportedAt: string;
  linkedSheet: LinkedSheetMeta | null;
  state: LedgerState;
}

export function createBackupSnapshot(
  state: LedgerState,
  linkedSheet: LinkedSheetMeta | null = null,
): BackupSnapshot {
  return {
    app: 'RTA by KARM',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    linkedSheet,
    state,
  };
}

export interface BackupValidationResult {
  ok: boolean;
  state?: LedgerState;
  linkedSheet?: LinkedSheetMeta | null;
  summary?: string;
  error?: string;
}

function isLedgerShapeValid(value: unknown): value is LedgerState {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<LedgerState>;
  return (
    Array.isArray(s.journal) &&
    Array.isArray(s.parties) &&
    Array.isArray(s.vouchers) &&
    Array.isArray(s.pendingTransfers) &&
    Array.isArray(s.reconciliations) &&
    Array.isArray(s.unreconciled) &&
    Array.isArray(s.futureMemos) &&
    Array.isArray(s.corrections) &&
    Array.isArray(s.auditLog) &&
    Array.isArray(s.postedIdempotencyKeys) &&
    Boolean(s.controls && typeof s.controls === 'object')
  );
}

export function parseAndValidateBackup(rawJson: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Selected file is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Backup JSON must be an object.' };
  }

  const obj = parsed as Partial<BackupSnapshot> & { state?: unknown };
  const candidateState = obj.state ?? parsed;

  if (!isLedgerShapeValid(candidateState)) {
    return {
      ok: false,
      error: 'Backup is missing required ledger tables (journal, parties, vouchers, or controls).',
    };
  }

  if (candidateState.journal.length === 0 || candidateState.parties.length === 0) {
    return {
      ok: false,
      error: 'Backup must contain at least one party and one journal line.',
    };
  }

  const balances = computeBalances(candidateState);
  if (!balances.isBalanced) {
    return {
      ok: false,
      error: `Backup journal is unbalanced (DR ${formatINR(balances.totalJournalDebit)} vs CR ${formatINR(balances.totalJournalCredit)}). Restore blocked.`,
    };
  }

  const meta =
    obj.linkedSheet &&
    typeof obj.linkedSheet === 'object' &&
    typeof obj.linkedSheet.spreadsheetId === 'string'
      ? obj.linkedSheet
      : null;

  return {
    ok: true,
    state: candidateState,
    linkedSheet: meta,
    summary: `${candidateState.vouchers.length} vouchers, ${candidateState.journal.length} journal lines, ${candidateState.parties.length} parties (DR = CR = ${formatINR(balances.totalJournalDebit)}).`,
  };
}

export interface SyncFreshness {
  status: 'never' | 'fresh' | 'stale' | 'overdue';
  label: string;
  ageHours: number | null;
}

export function getSyncFreshness(lastSyncedAt: string | null | undefined, nowMs = Date.now()): SyncFreshness {
  if (!lastSyncedAt) {
    return { status: 'never', label: 'Never synced', ageHours: null };
  }
  const ts = Date.parse(lastSyncedAt);
  if (!Number.isFinite(ts)) {
    return { status: 'never', label: 'Never synced', ageHours: null };
  }
  const diffMs = Math.max(0, nowMs - ts);
  const ageHours = diffMs / 3_600_000;

  if (ageHours < 1) {
    const mins = Math.max(1, Math.round(diffMs / 60_000));
    return { status: 'fresh', label: `Synced ${mins}m ago`, ageHours };
  }
  if (ageHours < 24) {
    return { status: 'fresh', label: `Synced ${Math.round(ageHours)}h ago`, ageHours };
  }
  const days = Math.floor(ageHours / 24);
  if (ageHours < 72) {
    return { status: 'stale', label: `Last synced ${days}d ago (sync recommended)`, ageHours };
  }
  return { status: 'overdue', label: `Last synced ${days}d ago (overdue)`, ageHours };
}

export interface SavedTemplate {
  id: string;
  label: string;
  prompt: string;
}

export const TEMPLATES_STORAGE_KEY = 'rta_entry_templates_v1';

export const DEFAULT_TEMPLATES: SavedTemplate[] = [
  { id: 'tpl-fuel', label: 'Fuel ₹500 Cash', prompt: 'E 500 Fuel cash' },
  { id: 'tpl-papa-uco', label: 'Pay Papa UCO', prompt: 'P 5000 Papa UCO' },
];

export function loadSavedTemplates(): SavedTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY);
    if (!raw) return DEFAULT_TEMPLATES;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_TEMPLATES;
    return parsed.filter(
      (item): item is SavedTemplate =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as SavedTemplate).id === 'string' &&
            typeof (item as SavedTemplate).label === 'string' &&
            typeof (item as SavedTemplate).prompt === 'string',
        ),
    );
  } catch {
    return DEFAULT_TEMPLATES;
  }
}

export function persistSavedTemplates(templates: SavedTemplate[]): void {
  try {
    localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // Ignore storage quota errors
  }
}

export interface DailyNetPoint {
  date: string;
  label: string;
  netExclInterest: number;
  netInclConfirmedInterest: number;
  totalLiquid: number;
  voucherCount: number;
}

export interface MonthlyPnLRow {
  month: string;
  label: string;
  interestIncome: number;
  interestExpense: number;
  operatingExpenses: number;
  netOperatingResult: number;
  equityInterestAdjustments: number;
  voucherCount: number;
}

function formatShortDay(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${Number(m[3])} ${months[monthIdx]}`;
}

function formatMonthLabel(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${months[monthIdx]} ${m[1]}`;
}

/**
 * Builds a 100% journal-derived chronological daily closing net position series.
 * Zero illustrative or synthetic baseline points are invented.
 */
export function buildDailyNetTrend(state: LedgerState): DailyNetPoint[] {
  const byDate = new Map<string, typeof state.journal>();
  for (const line of state.journal) {
    const arr = byDate.get(line.date) || [];
    arr.push(line);
    byDate.set(line.date, arr);
  }
  const dates = Array.from(byDate.keys()).sort();
  if (dates.length === 0) return [];

  let cash = 0;
  let axis = 0;
  let uco = 0;
  let drRec = 0;
  let crPay = 0;
  let intRec = 0;
  let intPay = 0;

  const voucherDates = new Map<string, Set<string>>();
  for (const v of state.vouchers) {
    const set = voucherDates.get(v.date) || new Set<string>();
    set.add(v.voucherId);
    voucherDates.set(v.date, set);
  }

  return dates.map((date) => {
    const lines = byDate.get(date) || [];
    for (const l of lines) {
      if (l.status !== 'POSTED') continue;
      const dr = Number(l.debit || 0);
      const cr = Number(l.credit || 0);
      if (l.accountCode === 'CASH') cash += dr - cr;
      else if (l.accountCode === 'AXIS') axis += dr - cr;
      else if (l.accountCode === 'UCO') uco += dr - cr;
      else if (l.accountCode === 'DEBTOR_PRIN') drRec += dr - cr;
      else if (l.accountCode === 'CREDITOR_PRIN') crPay += cr - dr;
      else if (l.accountCode === 'INT_REC') intRec += dr - cr;
      else if (l.accountCode === 'INT_PAY') intPay += cr - dr;
    }
    const totalLiquid = round2(cash + axis + uco);
    const netExclInterest = round2(totalLiquid + drRec - crPay);
    const netInclConfirmedInterest = round2(netExclInterest + intRec - intPay);
    return {
      date,
      label: formatShortDay(date),
      netExclInterest,
      netInclConfirmedInterest,
      totalLiquid,
      voucherCount: voucherDates.get(date)?.size ?? 0,
    };
  });
}

/**
 * Computes monthly P&L strictly from posted Journal income/expense lines.
 * Principal loans/repayments and internal transfers never enter P&L.
 */
export function buildMonthlyPnL(state: LedgerState): MonthlyPnLRow[] {
  const buckets = new Map<
    string,
    {
      interestIncome: number;
      interestExpense: number;
      operatingExpenses: number;
      equityInterestAdjustments: number;
      vouchers: Set<string>;
    }
  >();

  for (const l of state.journal) {
    if (l.status !== 'POSTED') continue;
    const month = l.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    let bucket = buckets.get(month);
    if (!bucket) {
      bucket = {
        interestIncome: 0,
        interestExpense: 0,
        operatingExpenses: 0,
        equityInterestAdjustments: 0,
        vouchers: new Set<string>(),
      };
      buckets.set(month, bucket);
    }
    bucket.vouchers.add(l.voucherId);
    const dr = Number(l.debit || 0);
    const cr = Number(l.credit || 0);
    if (l.accountCode === 'INT_INC') bucket.interestIncome += cr - dr;
    else if (l.accountCode === 'INT_EXP') bucket.interestExpense += dr - cr;
    else if (l.accountCode === 'EXPENSE') bucket.operatingExpenses += dr - cr;
    else if (l.accountCode === 'OBE_INT') bucket.equityInterestAdjustments += cr - dr;
  }

  return Array.from(buckets.keys())
    .sort()
    .reverse()
    .map((month) => {
      const b = buckets.get(month)!;
      const interestIncome = round2(b.interestIncome);
      const interestExpense = round2(b.interestExpense);
      const operatingExpenses = round2(b.operatingExpenses);
      const equityInterestAdjustments = round2(b.equityInterestAdjustments);
      const netOperatingResult = round2(interestIncome - interestExpense - operatingExpenses);
      return {
        month,
        label: formatMonthLabel(month),
        interestIncome,
        interestExpense,
        operatingExpenses,
        netOperatingResult,
        equityInterestAdjustments,
        voucherCount: b.vouchers.size,
      };
    });
}

