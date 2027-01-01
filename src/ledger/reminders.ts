import { formatINR, round2 } from './engine';
import { computePartyMonthlyInterest, getNextDueDate } from './upgrades';
import type { FutureMemoRecord, LedgerBalances, LedgerState, VoucherDraft } from './types';

export const REMINDER_PREFS_STORAGE_KEY = 'neel_reminder_prefs_v1';

export interface ReminderPrefs {
  enabled: boolean;
  leadDays: 0 | 1 | 3 | 7;
  browserNotifications: boolean;
  snoozedUntil: Record<string, string>;
  dismissedKeys: Record<string, string>;
  notifiedKeys: Record<string, string>;
}

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  enabled: true,
  leadDays: 3,
  browserNotifications: false,
  snoozedUntil: {},
  dismissedKeys: {},
  notifiedKeys: {},
};

export type ReminderUrgency = 'overdue' | 'today' | 'soon' | 'upcoming';

export interface MonthlyReminderAlert {
  id: string;
  kind: 'MEMO_DUE' | 'UPCOMING_CYCLE' | 'OFF_LEDGER_DUE';
  partyCode?: string;
  partyName: string;
  amount: number;
  dueDate: string;
  billingDate?: string;
  daysUntilDue: number;
  urgency: ReminderUrgency;
  rateMonthly: number | null;
  dueDay: number | null;
  role: 'Payable' | 'Receivable' | 'Off-ledger';
  sourceMemoId?: string;
  isRecurring: boolean;
  nextCycleDate: string | null;
  cashAfterPayment: number | null;
  notes: string;
}

export function getEffectiveTodayIso(openingDate: string, clockIso?: string): string {
  const realToday = (clockIso || new Date().toISOString()).slice(0, 10);
  const opening = (openingDate || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(opening) && realToday < opening) {
    return opening;
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(realToday) ? realToday : opening || '2027-01-01';
}

export function addDaysIso(isoDate: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').slice(0, 10));
  if (!m) return isoDate;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + Math.round(days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.round((b - a) / 86_400_000);
}

export function getNextMonthlyCycleDate(afterIsoDate: string, dueDay: number): string {
  const nextDay = addDaysIso(afterIsoDate, 1);
  return getNextDueDate(nextDay, dueDay);
}

function classifyUrgency(daysUntilDue: number, leadDays: number): ReminderUrgency {
  if (daysUntilDue < 0) return 'overdue';
  if (daysUntilDue === 0) return 'today';
  if (daysUntilDue <= leadDays) return 'soon';
  return 'upcoming';
}

function findMatchingParty(
  memo: FutureMemoRecord,
  balances: LedgerBalances,
) {
  const nameKey = memo.party.trim().toLowerCase();
  return balances.partyBalances.find(
    (p) =>
      p.canonicalName.trim().toLowerCase() === nameKey ||
      p.aliases.some((al) => al.trim().toLowerCase() === nameKey),
  );
}

export function buildInterestReminders(
  state: LedgerState,
  balances: LedgerBalances,
  prefs: ReminderPrefs,
  asOfDate: string,
): { active: MonthlyReminderAlert[]; upcoming: MonthlyReminderAlert[]; hiddenCount: number } {
  const today = asOfDate.slice(0, 10);
  const all: MonthlyReminderAlert[] = [];
  const coveredCycleKeys = new Set<string>();

  // 1. Existing unpromoted memos (e.g. MEMO-0001 Bittu ₹2,700 due 2027-01-02, MEMO-0002 Bittu 2 Credit Card ₹41,000)
  for (const memo of state.futureMemos) {
    if (memo.status === 'PROMOTED') continue;
    const isOffLedger = memo.type === 'OFF_LEDGER_CONTINGENT';
    const party = findMatchingParty(memo, balances);
    const daysUntilDue = diffDaysIso(today, memo.dueDate);
    const isRecurring = Boolean(
      !isOffLedger && party && (party.interestRateMonthly ?? 0) > 0 && (party.dueDay ?? 0) >= 1,
    );
    const id = `${memo.memoId}::${memo.dueDate}`;
    if (party) {
      coveredCycleKeys.add(`${party.partyCode}::${memo.dueDate.slice(0, 7)}`);
    }

    const role: MonthlyReminderAlert['role'] = isOffLedger
      ? 'Off-ledger'
      : party && party.principalReceivable > 0 && party.principalPayable === 0
        ? 'Receivable'
        : 'Payable';

    const cashAfterPayment = role === 'Payable' ? round2(balances.cash - memo.amount) : null;

    all.push({
      id,
      kind: isOffLedger ? 'OFF_LEDGER_DUE' : 'MEMO_DUE',
      partyCode: isOffLedger ? undefined : party?.partyCode,
      partyName: memo.party,
      amount: memo.amount,
      dueDate: memo.dueDate,
      billingDate: memo.billingDate,
      daysUntilDue,
      urgency: classifyUrgency(daysUntilDue, prefs.leadDays),
      rateMonthly: isOffLedger ? null : (party?.interestRateMonthly ?? null),
      dueDay: isOffLedger ? null : (party?.dueDay ?? null),
      role,
      sourceMemoId: memo.memoId,
      isRecurring,
      nextCycleDate: isRecurring && party?.dueDay ? getNextMonthlyCycleDate(memo.dueDate, party.dueDay) : null,
      cashAfterPayment,
      notes: memo.notes,
    });
  }

  // 2. Recurring schedule derived from party monthly interest rate + dueDay
  for (const party of balances.partyBalances) {
    if (party.status !== 'Active') continue;
    const rate = Number(party.interestRateMonthly || 0);
    const dueDay = Number(party.dueDay || 0);
    if (rate <= 0 || dueDay < 1 || dueDay > 31) continue;

    const isPayable = party.principalPayable > 0;
    const basePrincipal = isPayable ? party.principalPayable : party.principalReceivable;
    if (basePrincipal <= 0) continue;

    const amount = computePartyMonthlyInterest(basePrincipal, rate);
    if (amount <= 0) continue;

    let dueDate = getNextDueDate(today, dueDay);
    const monthKey = `${party.partyCode}::${dueDate.slice(0, 7)}`;

    // If this month already has an unpromoted memo, avoid duplicating it
    if (coveredCycleKeys.has(monthKey)) {
      continue;
    }

    // If this month's memo was already promoted, automatically look ahead to next cycle
    const alreadyPromoted = state.futureMemos.some(
      (m) =>
        m.status === 'PROMOTED' &&
        m.dueDate.slice(0, 7) === dueDate.slice(0, 7) &&
        m.party.trim().toLowerCase() === party.canonicalName.trim().toLowerCase(),
    );
    if (alreadyPromoted) {
      dueDate = getNextMonthlyCycleDate(dueDate, dueDay);
    }

    const daysUntilDue = diffDaysIso(today, dueDate);
    all.push({
      id: `CYCLE-${party.partyCode}::${dueDate}`,
      kind: 'UPCOMING_CYCLE',
      partyCode: party.partyCode,
      partyName: party.canonicalName,
      amount,
      dueDate,
      daysUntilDue,
      urgency: classifyUrgency(daysUntilDue, prefs.leadDays),
      rateMonthly: rate,
      dueDay,
      role: isPayable ? 'Payable' : 'Receivable',
      isRecurring: true,
      nextCycleDate: getNextMonthlyCycleDate(dueDate, dueDay),
      cashAfterPayment: isPayable ? round2(balances.cash - amount) : null,
      notes: `Recurring ${rate}%/mo on ${formatINR(basePrincipal)} (${isPayable ? 'payable' : 'receivable'}). Review before posting.`,
    });
  }

  let hiddenCount = 0;
  const visible = all.filter((item) => {
    const snoozed = prefs.snoozedUntil[item.id];
    if (snoozed && snoozed > today) {
      hiddenCount += 1;
      return false;
    }
    if (prefs.dismissedKeys[item.id]) {
      hiddenCount += 1;
      return false;
    }
    return true;
  });

  const rank: Record<ReminderUrgency, number> = {
    overdue: 0,
    today: 1,
    soon: 2,
    upcoming: 3,
  };
  visible.sort((a, b) => rank[a.urgency] - rank[b.urgency] || a.daysUntilDue - b.daysUntilDue || b.amount - a.amount);

  if (!prefs.enabled) {
    return {
      active: [],
      upcoming: visible,
      hiddenCount,
    };
  }

  return {
    active: visible.filter((item) => item.urgency === 'overdue' || item.urgency === 'today' || item.urgency === 'soon'),
    upcoming: visible.filter((item) => item.urgency === 'upcoming'),
    hiddenCount,
  };
}

export function buildInterestReminderDraft(
  alert: MonthlyReminderAlert,
  state: LedgerState,
  settlement: 'PAID_CASH' | 'ACCRUED' = 'PAID_CASH',
): VoucherDraft | null {
  if (alert.kind === 'OFF_LEDGER_DUE') {
    return null;
  }
  const party = alert.partyCode
    ? state.parties.find((p) => p.partyCode === alert.partyCode)
    : state.parties.find((p) => p.canonicalName.trim().toLowerCase() === alert.partyName.trim().toLowerCase());
  if (!party) return null;

  const dueDate = alert.dueDate || state.controls.openingDate;
  if (alert.role === 'Receivable') {
    return {
      draftId: `REM-${alert.id}`,
      rawPrompt: `Interest reminder ${party.canonicalName} ${alert.amount} due ${dueDate}`,
      mode: 'I',
      date: dueDate,
      partyCode: party.partyCode,
      partyName: party.canonicalName,
      fromPartyCode: null,
      toPartyCode: null,
      amount: alert.amount,
      source: settlement === 'PAID_CASH' ? 'CASH' : null,
      destination: null,
      splits: [
        {
          kind: 'INTEREST',
          amount: alert.amount,
          interestTreatment: settlement === 'PAID_CASH' ? 'INCOME' : 'ACCRUE_INCOME',
        },
      ],
      remark: `Monthly interest from ${party.canonicalName} (due ${dueDate})`,
      voucherModes: ['I'],
      passThrough: null,
      reference: alert.sourceMemoId || `DUE-${dueDate}`,
      originalVoucherId: null,
      closeCounts: null,
      netPositionWarning: null,
      missingFields: [],
      sourceMemoId: alert.sourceMemoId || null,
    };
  }

  return {
    draftId: `REM-${alert.id}`,
    rawPrompt: `Pay monthly interest ${party.canonicalName} ${alert.amount} due ${dueDate}`,
    mode: 'IP',
    date: dueDate,
    partyCode: party.partyCode,
    partyName: party.canonicalName,
    fromPartyCode: null,
    toPartyCode: null,
    amount: alert.amount,
    source: settlement === 'PAID_CASH' ? 'CASH' : null,
    destination: null,
    splits: [
      {
        kind: 'INTEREST',
        amount: alert.amount,
        interestTreatment: settlement === 'PAID_CASH' ? 'EXPENSE_PAID' : 'EXPENSE_ACCRUED',
      },
    ],
    remark: `Monthly interest to ${party.canonicalName} (${alert.sourceMemoId || `due ${dueDate}`})`,
    voucherModes: ['IP'],
    passThrough: null,
    reference: alert.sourceMemoId || `DUE-${dueDate}`,
    originalVoucherId: null,
    closeCounts: null,
    netPositionWarning: null,
    missingFields: [],
    sourceMemoId: alert.sourceMemoId || null,
  };
}

export function formatReminderTiming(daysUntilDue: number, isHi = false): string {
  if (daysUntilDue < 0) {
    const d = Math.abs(daysUntilDue);
    return isHi ? `${d} दिन बकाया` : `Overdue by ${d}d`;
  }
  if (daysUntilDue === 0) return isHi ? 'आज देय' : 'Due today';
  if (daysUntilDue === 1) return isHi ? 'कल देय' : 'Due tomorrow';
  return isHi ? `${daysUntilDue} दिन में देय` : `Due in ${daysUntilDue}d`;
}

export function shouldSendBrowserNotification(
  alert: MonthlyReminderAlert,
  prefs: ReminderPrefs,
  todayIso: string,
): boolean {
  if (!prefs.enabled || !prefs.browserNotifications) return false;
  if (alert.urgency !== 'overdue' && alert.urgency !== 'today' && alert.urgency !== 'soon') return false;
  return prefs.notifiedKeys[alert.id] !== todayIso;
}

export function loadReminderPrefs(): ReminderPrefs {
  try {
    const raw = localStorage.getItem(REMINDER_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_REMINDER_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReminderPrefs>;
    const leadDays = parsed.leadDays === 0 || parsed.leadDays === 1 || parsed.leadDays === 3 || parsed.leadDays === 7
      ? parsed.leadDays
      : DEFAULT_REMINDER_PREFS.leadDays;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      leadDays,
      browserNotifications: Boolean(parsed.browserNotifications),
      snoozedUntil: parsed.snoozedUntil && typeof parsed.snoozedUntil === 'object' ? parsed.snoozedUntil : {},
      dismissedKeys: parsed.dismissedKeys && typeof parsed.dismissedKeys === 'object' ? parsed.dismissedKeys : {},
      notifiedKeys: parsed.notifiedKeys && typeof parsed.notifiedKeys === 'object' ? parsed.notifiedKeys : {},
    };
  } catch {
    return DEFAULT_REMINDER_PREFS;
  }
}

export function saveReminderPrefs(prefs: ReminderPrefs): void {
  try {
    localStorage.setItem(REMINDER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota/privacy failures gracefully
  }
}
