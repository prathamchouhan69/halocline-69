import { computeBalances, formatINR, round2 } from './engine';
import type {
  ComputedPartyBalance,
  FutureMemoRecord,
  LedgerBalances,
  LedgerState,
  LiquidAccountCode,
  PartyRecord,
  VoucherDraft,
} from './types';

export function computePartyMonthlyInterest(principal: number, rateMonthly: number): number {
  const p = Number(principal);
  const r = Number(rateMonthly);
  if (!Number.isFinite(p) || !Number.isFinite(r) || p <= 0 || r <= 0) return 0;
  return round2((p * r) / 100);
}

function clampDayInMonth(year: number, month1To12: number, day: number): string {
  const daysInMonth = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  const safeDay = Math.max(1, Math.min(daysInMonth, Math.round(day)));
  return `${year}-${String(month1To12).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function getNextDueDate(asOfIso: string, dueDay: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((asOfIso || '').slice(0, 10));
  const now = m
    ? { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) }
    : (() => {
        const dt = new Date();
        return { y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
      })();

  if (dueDay >= now.d) {
    return clampDayInMonth(now.y, now.mo, dueDay);
  }
  const nextMo = now.mo === 12 ? 1 : now.mo + 1;
  const nextY = now.mo === 12 ? now.y + 1 : now.y;
  return clampDayInMonth(nextY, nextMo, dueDay);
}

/**
 * Generates MEMO_ONLY future interest due reminders for active parties that have
 * both a monthly % rate and a due day configured. Never auto-posts to Journal.
 */
export function generateDueInterestMemos(
  state: LedgerState,
  partyBalances: ComputedPartyBalance[],
  asOfDate?: string,
): FutureMemoRecord[] {
  const anchor = asOfDate || new Date().toISOString().slice(0, 10);
  const existingKeys = new Set(
    state.futureMemos.map((m) => `${m.party.trim().toLowerCase()}::${m.dueDate}`),
  );
  let seq = state.futureMemos.reduce((max, m) => {
    const match = /^MEMO-(\d+)$/i.exec(m.memoId || '');
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  const created: FutureMemoRecord[] = [];

  for (const p of partyBalances) {
    const rate = Number(p.interestRateMonthly || 0);
    const dueDay = Number(p.dueDay || 0);
    if (rate <= 0 || dueDay < 1 || dueDay > 31) continue;

    const basePrincipal = p.principalPayable > 0 ? p.principalPayable : p.principalReceivable;
    if (basePrincipal <= 0) continue;

    const dueDate = getNextDueDate(anchor, dueDay);
    const key = `${p.canonicalName.trim().toLowerCase()}::${dueDate}`;
    if (existingKeys.has(key)) continue;

    const amount = computePartyMonthlyInterest(basePrincipal, rate);
    if (amount <= 0) continue;

    seq += 1;
    existingKeys.add(key);
    created.push({
      memoId: `MEMO-${String(seq).padStart(4, '0')}`,
      type: 'FUTURE_DUE',
      party: p.canonicalName,
      amount,
      dueDate,
      status: 'MEMO_ONLY',
      notes: `Auto-generated reminder (${rate}%/mo on ${formatINR(basePrincipal)} ${p.principalPayable > 0 ? 'payable' : 'receivable'}). Confirm before posting.`,
    });
  }

  return created;
}

export interface CollectionQueueItem {
  id: string;
  kind: 'OVERDUE_PARTY' | 'TBD_INTEREST' | 'MEMO_DUE';
  title: string;
  subtitle: string;
  amount: number;
  urgency: 'high' | 'medium' | 'normal';
  dueDate?: string;
  partyCode?: string;
  reminderText: string;
}

export function formatCollectionReminderText(
  partyName: string,
  principal: number,
  interest: number,
  note?: string,
): string {
  const lines = [
    `Namaste ${partyName} ji,`,
    `Gentle reminder regarding the ledger balance with Karm Enterprises:`,
  ];
  if (principal > 0) lines.push(`• Principal: ${formatINR(principal)}`);
  if (interest > 0) lines.push(`• Pending interest: ${formatINR(interest)}`);
  if (note) lines.push(`• Note: ${note}`);
  lines.push(`Please share an update when convenient. Thank you.`);
  return lines.join('\n');
}

export function buildOverdueQueue(
  partyBalances: ComputedPartyBalance[],
  futureMemos: FutureMemoRecord[],
  asOfDate?: string,
): CollectionQueueItem[] {
  const today = (asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const items: CollectionQueueItem[] = [];

  for (const p of partyBalances) {
    if (p.status !== 'Active') continue;
    const isOverdue = /overdue/i.test(p.alert || '');
    if (isOverdue && (p.principalReceivable > 0 || p.interestReceivable > 0)) {
      items.push({
        id: `overdue-${p.partyCode}`,
        kind: 'OVERDUE_PARTY',
        title: p.canonicalName,
        subtitle: `Overdue · Principal ${formatINR(p.principalReceivable)}${p.interestReceivable > 0 ? ` + Int. ${formatINR(p.interestReceivable)}` : ''}`,
        amount: round2(p.principalReceivable + p.interestReceivable),
        urgency: 'high',
        partyCode: p.partyCode,
        reminderText: formatCollectionReminderText(
          p.canonicalName,
          p.principalReceivable,
          p.interestReceivable,
          'Marked overdue — kindly confirm repayment date.',
        ),
      });
    } else if (p.tbdInterest && p.principalReceivable > 0) {
      items.push({
        id: `tbd-${p.partyCode}`,
        kind: 'TBD_INTEREST',
        title: p.canonicalName,
        subtitle: `Interest TBD · Principal ${formatINR(p.principalReceivable)}`,
        amount: p.principalReceivable,
        urgency: 'medium',
        partyCode: p.partyCode,
        reminderText: formatCollectionReminderText(
          p.canonicalName,
          p.principalReceivable,
          0,
          'Pending interest amount still to be confirmed.',
        ),
      });
    }
  }

  for (const m of futureMemos) {
    if (m.status === 'PROMOTED') continue;
    const dueMs = Date.parse(`${m.dueDate}T00:00:00Z`);
    const daysAway = Number.isFinite(dueMs) && Number.isFinite(todayMs)
      ? Math.round((dueMs - todayMs) / 86_400_000)
      : 99;
    const urgency: CollectionQueueItem['urgency'] =
      daysAway < 0 ? 'high' : daysAway <= 7 ? 'medium' : 'normal';
    const timingLabel =
      daysAway < 0
        ? `Overdue by ${Math.abs(daysAway)}d`
        : daysAway === 0
          ? 'Due today'
          : `Due in ${daysAway}d (${m.dueDate})`;

    items.push({
      id: `memo-${m.memoId}`,
      kind: 'MEMO_DUE',
      title: m.party,
      subtitle: `${m.memoId} · ${timingLabel}`,
      amount: m.amount,
      urgency,
      dueDate: m.dueDate,
      reminderText: formatCollectionReminderText(m.party, 0, m.amount, `Due ${m.dueDate} (${m.memoId})`),
    });
  }

  const rank = { high: 0, medium: 1, normal: 2 };
  return items.sort((a, b) => rank[a.urgency] - rank[b.urgency] || b.amount - a.amount);
}

export function looksLikeBankSms(text: string): boolean {
  const s = (text || '').trim();
  if (s.length < 18) return false;
  return (
    /(debited|credited|a\/c|acct|account|upi|imps|neft|rtgs|txn|utr|ref\s*no)/i.test(s) &&
    /(rs\.?|inr|₹)\s*[\d,]+(?:\.\d{1,2})?/i.test(s)
  );
}

export interface SmsParseResult {
  ok: boolean;
  draft: VoucherDraft | null;
  summary: string;
  error?: string;
}

function matchPartyInText(text: string, parties: PartyRecord[]): PartyRecord | null {
  const hay = text.toLowerCase();
  const candidates: Array<{ party: PartyRecord; tokenLen: number }> = [];
  for (const p of parties) {
    const tokens = [p.canonicalName, p.mnemonic, ...p.aliases]
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 3);
    for (const tok of tokens) {
      const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(hay)) {
        candidates.push({ party: p, tokenLen: tok.length });
      }
    }
  }
  candidates.sort((a, b) => b.tokenLen - a.tokenLen);
  return candidates[0]?.party ?? null;
}

function isValidSmsDate(y: number, mo: number, d: number): boolean {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2020 || y > 2035) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function extractSmsDate(text: string, fallbackIso: string): string {
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(text);
  if (iso && isValidSmsDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))) {
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  const dmy = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/.exec(text);
  if (dmy) {
    const d = Number(dmy[1]);
    const mo = Number(dmy[2]);
    let y = Number(dmy[3]);
    if (y < 100) y += 2000;
    if (isValidSmsDate(y, mo, d)) {
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return fallbackIso;
}

/**
 * Offline parser for Indian bank / UPI SMS notifications.
 * Always produces a reviewable VoucherDraft — never auto-posts.
 */
export function parseBankSmsToDraft(rawText: string, state: LedgerState): SmsParseResult {
  const raw = (rawText || '').trim();
  const amtMatch = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i.exec(raw);
  if (!amtMatch) {
    return {
      ok: false,
      draft: null,
      summary: '',
      error: 'Could not find a rupee amount (Rs./INR/₹) in this SMS.',
    };
  }
  const amount = round2(Number(amtMatch[1].replace(/,/g, '')));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, draft: null, summary: '', error: 'SMS amount must be greater than zero.' };
  }

  const isCredit = /\b(credited|received|deposited|cr\b)\b/i.test(raw) && !/\b(debited|paid|sent|withdrawn|dr\b)\b/i.test(raw);
  const isDebit = /\b(debited|paid|sent|spent|withdrawn|purchase|dr\b)\b/i.test(raw);
  const direction: 'IN' | 'OUT' = isCredit && !isDebit ? 'IN' : 'OUT';

  let source: LiquidAccountCode = 'AXIS';
  if (/\buco\b/i.test(raw)) source = 'UCO';
  else if (/\baxis\b/i.test(raw)) source = 'AXIS';
  else if (/\bcash\b|\batm\b/i.test(raw)) source = 'CASH';

  const party = matchPartyInText(raw, state.parties);
  const date = extractSmsDate(raw, state.controls.openingDate || new Date().toISOString().slice(0, 10));

  let mode: Exclude<NonNullable<VoucherDraft['mode']>, 'C' | 'CLOSE'> = 'E';
  let splits: VoucherDraft['splits'] = [{ kind: 'EXPENSE', amount, category: 'Misc' }];

  if (direction === 'IN') {
    if (party && party.type === 'Creditor') {
      mode = 'B';
      splits = [{ kind: 'PRINCIPAL', amount }];
    } else {
      mode = 'R';
      splits = [{ kind: 'PRINCIPAL', amount }];
    }
  } else {
    if (party && party.type === 'Creditor') {
      mode = 'P';
      splits = [{ kind: 'PRINCIPAL', amount }];
    } else if (party && party.type === 'Debtor') {
      mode = 'G';
      splits = [{ kind: 'PRINCIPAL', amount }];
    } else {
      mode = 'E';
      const cat = /fuel|petrol|diesel|hpcl|bpcl|iocl/i.test(raw)
        ? 'Fuel'
        : /swiggy|zomato|food|cafe|rest/i.test(raw)
          ? 'Food'
          : /uber|ola|rail|irctc|flight|bus|travel/i.test(raw)
            ? 'Travel'
            : /med|pharm|hosp|clinic/i.test(raw)
              ? 'Medical'
              : /bill|electr|recharge|airtel|jio|broadband/i.test(raw)
                ? 'Utilities'
                : state.categories[0] || 'Misc';
      splits = [{ kind: 'EXPENSE', amount, category: cat }];
    }
  }

  const draft: VoucherDraft = {
    draftId: `SMS-${Date.now()}`,
    rawPrompt: raw.slice(0, 220),
    mode,
    date,
    partyCode: party?.partyCode || null,
    partyName: party?.canonicalName || null,
    fromPartyCode: null,
    toPartyCode: null,
    amount,
    source,
    destination: null,
    splits,
    remark: `SMS import (${direction === 'IN' ? 'credit' : 'debit'} ${source})${party ? ` · ${party.canonicalName}` : ''}`,
    voucherModes: [mode],
    passThrough: null,
    reference: 'SMS-IMPORT',
    originalVoucherId: null,
    closeCounts: null,
    netPositionWarning: null,
    missingFields: mode !== 'E' && !party ? ['partyCode'] : [],
  };

  return {
    ok: true,
    draft,
    summary: `${mode} ${formatINR(amount)} · ${source}${party ? ` · ${party.canonicalName}` : ' · Select party if needed'}`,
  };
}

export interface InterestAccrualPartyRow {
  partyCode: string;
  canonicalName: string;
  role: 'Debtor' | 'Creditor' | 'Both';
  principalBalance: number;
  interestRateMonthly: number | null;
  monthlyRunRate: number;
  cumulativeInterestReceivable: number;
  cumulativeInterestPayable: number;
  offLedgerMemoAmount: number;
  offLedgerMemoDueDate: string | null;
  tbdInterest: boolean;
  alert: string;
}

export interface MonthlyInterestAccrualRow {
  month: string;
  label: string;
  debtorAccrued: number;
  debtorSettled: number;
  creditorAccrued: number;
  creditorSettled: number;
  runningDebtorInterest: number;
  runningCreditorInterest: number;
  netCumulativeInterest: number;
  scheduledMemoAmount: number;
  scheduledMemoCount: number;
  hasJournalActivity: boolean;
}

export interface MonthlyInterestAccrualBreakdown {
  totalDebtorInterestOwed: number;
  totalCreditorInterestOwed: number;
  netCumulativeInterest: number;
  debtorWithInterestCount: number;
  creditorWithInterestCount: number;
  tbdParties: string[];
  monthlyRunRateReceivable: number;
  monthlyRunRatePayable: number;
  offLedgerMemoTotal: number;
  byParty: InterestAccrualPartyRow[];
  byMonth: MonthlyInterestAccrualRow[];
}

const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthShort(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  const idx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${MONTH_SHORT_NAMES[idx]} ${m[1]}`;
}

/**
 * Builds a strict, journal-derived monthly & per-party cumulative interest accrual breakdown.
 * Keeps confirmed posted INT_REC / INT_PAY completely separate from TBD flags, rate run-rates,
 * and off-ledger MEMO_ONLY future reminders.
 */
export function buildMonthlyInterestAccrualBreakdown(
  state: LedgerState,
  precomputed?: LedgerBalances,
): MonthlyInterestAccrualBreakdown {
  const b = precomputed ?? computeBalances(state);

  const activeMemos = state.futureMemos.filter((m) => m.status !== 'PROMOTED');
  const memoByParty = new Map<string, { amount: number; earliestDue: string | null }>();
  const memoByMonth = new Map<string, { amount: number; count: number }>();
  let offLedgerMemoTotal = 0;

  for (const m of activeMemos) {
    offLedgerMemoTotal = round2(offLedgerMemoTotal + m.amount);
    const key = m.party.trim().toLowerCase();
    const cur = memoByParty.get(key) ?? { amount: 0, earliestDue: null };
    cur.amount = round2(cur.amount + m.amount);
    if (m.dueDate && (!cur.earliestDue || m.dueDate < cur.earliestDue)) {
      cur.earliestDue = m.dueDate;
    }
    memoByParty.set(key, cur);

    const month = (m.dueDate || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(month)) {
      const mBucket = memoByMonth.get(month) ?? { amount: 0, count: 0 };
      mBucket.amount = round2(mBucket.amount + m.amount);
      mBucket.count += 1;
      memoByMonth.set(month, mBucket);
    }
  }

  let monthlyRunRateReceivable = 0;
  let monthlyRunRatePayable = 0;
  const byParty: InterestAccrualPartyRow[] = [];

  for (const p of b.partyBalances) {
    const partyMemo = memoByParty.get(p.canonicalName.trim().toLowerCase());
    const offLedgerMemoAmount = partyMemo?.amount ?? 0;
    const rate = p.interestRateMonthly != null && p.interestRateMonthly > 0 ? p.interestRateMonthly : null;
    const basePrincipal = p.principalPayable > 0 ? p.principalPayable : p.principalReceivable;
    const monthlyRunRate = rate != null && basePrincipal > 0 ? computePartyMonthlyInterest(basePrincipal, rate) : 0;

    if (monthlyRunRate > 0) {
      if (p.principalPayable > 0) {
        monthlyRunRatePayable = round2(monthlyRunRatePayable + monthlyRunRate);
      } else {
        monthlyRunRateReceivable = round2(monthlyRunRateReceivable + monthlyRunRate);
      }
    }

    const relevant =
      p.interestReceivable > 0 ||
      p.interestPayable > 0 ||
      p.tbdInterest ||
      rate != null ||
      offLedgerMemoAmount > 0;

    if (!relevant) continue;

    const role: InterestAccrualPartyRow['role'] =
      p.principalPayable > 0 && p.principalReceivable > 0
        ? 'Both'
        : p.principalPayable > 0 || p.interestPayable > 0 || p.type === 'Creditor'
          ? 'Creditor'
          : 'Debtor';

    byParty.push({
      partyCode: p.partyCode,
      canonicalName: p.canonicalName,
      role,
      principalBalance: basePrincipal,
      interestRateMonthly: rate,
      monthlyRunRate,
      cumulativeInterestReceivable: round2(p.interestReceivable),
      cumulativeInterestPayable: round2(p.interestPayable),
      offLedgerMemoAmount,
      offLedgerMemoDueDate: partyMemo?.earliestDue ?? null,
      tbdInterest: p.tbdInterest,
      alert: p.alert || '',
    });
  }

  byParty.sort((x, y) => {
    const totalX = x.cumulativeInterestReceivable + x.cumulativeInterestPayable + x.offLedgerMemoAmount;
    const totalY = y.cumulativeInterestReceivable + y.cumulativeInterestPayable + y.offLedgerMemoAmount;
    if (totalY !== totalX) return totalY - totalX;
    if (x.tbdInterest !== y.tbdInterest) return x.tbdInterest ? -1 : 1;
    return y.principalBalance - x.principalBalance;
  });

  const journalMonths = new Map<
    string,
    { debtorAccrued: number; debtorSettled: number; creditorAccrued: number; creditorSettled: number }
  >();

  for (const line of state.journal) {
    if (line.status !== 'POSTED') continue;
    if (line.accountCode !== 'INT_REC' && line.accountCode !== 'INT_PAY') continue;
    const month = (line.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    let bucket = journalMonths.get(month);
    if (!bucket) {
      bucket = { debtorAccrued: 0, debtorSettled: 0, creditorAccrued: 0, creditorSettled: 0 };
      journalMonths.set(month, bucket);
    }
    const dr = Number(line.debit || 0);
    const cr = Number(line.credit || 0);
    if (line.accountCode === 'INT_REC') {
      bucket.debtorAccrued = round2(bucket.debtorAccrued + dr);
      bucket.debtorSettled = round2(bucket.debtorSettled + cr);
    } else if (line.accountCode === 'INT_PAY') {
      bucket.creditorAccrued = round2(bucket.creditorAccrued + cr);
      bucket.creditorSettled = round2(bucket.creditorSettled + dr);
    }
  }

  const allMonths = Array.from(new Set([...journalMonths.keys(), ...memoByMonth.keys()])).sort();
  let runningDebtor = 0;
  let runningCreditor = 0;
  const ascendingRows: MonthlyInterestAccrualRow[] = [];

  for (const month of allMonths) {
    const jb = journalMonths.get(month);
    const mb = memoByMonth.get(month);
    const debtorAccrued = jb?.debtorAccrued ?? 0;
    const debtorSettled = jb?.debtorSettled ?? 0;
    const creditorAccrued = jb?.creditorAccrued ?? 0;
    const creditorSettled = jb?.creditorSettled ?? 0;

    runningDebtor = round2(runningDebtor + debtorAccrued - debtorSettled);
    runningCreditor = round2(runningCreditor + creditorAccrued - creditorSettled);

    ascendingRows.push({
      month,
      label: formatMonthShort(month),
      debtorAccrued,
      debtorSettled,
      creditorAccrued,
      creditorSettled,
      runningDebtorInterest: runningDebtor,
      runningCreditorInterest: runningCreditor,
      netCumulativeInterest: round2(runningDebtor - runningCreditor),
      scheduledMemoAmount: mb?.amount ?? 0,
      scheduledMemoCount: mb?.count ?? 0,
      hasJournalActivity: Boolean(jb),
    });
  }

  const debtorWithInterestCount = b.partyBalances.filter((p) => p.interestReceivable > 0).length;
  const creditorWithInterestCount = b.partyBalances.filter((p) => p.interestPayable > 0).length;

  return {
    totalDebtorInterestOwed: round2(b.confirmedInterestReceivable),
    totalCreditorInterestOwed: round2(b.interestPayable),
    netCumulativeInterest: round2(b.confirmedInterestReceivable - b.interestPayable),
    debtorWithInterestCount,
    creditorWithInterestCount,
    tbdParties: b.tbdInterestParties,
    monthlyRunRateReceivable,
    monthlyRunRatePayable,
    offLedgerMemoTotal,
    byParty,
    byMonth: ascendingRows.reverse(),
  };
}

