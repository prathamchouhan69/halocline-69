import { filterByDateRange, round2, type DateRange } from './engine';
import { getEffectiveTodayIso } from './reminders';
import type { LedgerBalances, LedgerState, LiquidAccountCode } from './types';

export interface NetWorthPoint {
  date: string;
  label: string;
  netIncl: number;
  netExcl: number;
  cash: number;
  uco: number;
  axis: number;
  totalLiquid: number;
  voucherCount: number;
}

export interface CashflowPoint {
  date: string;
  label: string;
  inflow: number;
  outflow: number;
  net: number;
}

export interface AccountSplitSlice {
  code: LiquidAccountCode;
  name: string;
  balance: number;
  absBalance: number;
  sharePct: number;
  isNegative: boolean;
}

export interface PartyRankItem {
  partyCode: string;
  name: string;
  role: 'Debtor' | 'Creditor';
  amount: number;
  interestPending: number;
  sharePct: number;
  isTbd: boolean;
  status: string;
  alert: string;
}

export interface CategorySlice {
  category: string;
  amount: number;
  sharePct: number;
}

export interface MonthlyBusinessPoint {
  month: string;
  label: string;
  interestIncome: number;
  interestExpense: number;
  operatingExpenses: number;
  netPL: number;
  inflow: number;
  outflow: number;
}

export interface AgingBucket {
  key: 'overdue' | 'today' | 'week' | 'month' | 'later' | 'tbd';
  label: string;
  count: number;
  amount: number;
}

export interface AssetLiabilityBar {
  name: string;
  group: 'Assets' | 'Liabilities' | 'Net';
  amount: number;
}

export interface InterestProjectionItem {
  label: string;
  posted: number;
  projectedMonthly: number;
}

export interface DashboardAnalytics {
  range: DateRange;
  effectiveToday: string;
  hasFilter: boolean;
  periodTotals: {
    inflow: number;
    outflow: number;
    netCashflow: number;
    interestIncome: number;
    interestExpense: number;
    expenses: number;
    netPL: number;
    voucherCount: number;
  };
  netWorthSeries: NetWorthPoint[];
  cashflowSeries: CashflowPoint[];
  assetsVsLiabilities: AssetLiabilityBar[];
  accountSplit: AccountSplitSlice[];
  debtorsRanking: PartyRankItem[];
  creditorsRanking: PartyRankItem[];
  concentrationTop3Pct: number;
  expenseByCategory: CategorySlice[];
  monthlySeries: MonthlyBusinessPoint[];
  interestProjection: InterestProjectionItem[];
  projectedMonthlyReceivable: number;
  projectedMonthlyPayable: number;
  agingBuckets: AgingBucket[];
  totalPendingItems: number;
  offLedgerTotal: number;
  tbdPartyCount: number;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDateLabel(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1] || m[2]}`;
}

function monthLabel(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  return `${MONTH_NAMES[Number(m[2]) - 1] || m[2]} ${m[1].slice(2)}`;
}

function diffDays(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.round((b - a) / 86_400_000);
}

function isWithinRange(date: string, range: DateRange): boolean {
  if (range.from && date < range.from) return false;
  if (range.to && date > range.to) return false;
  return true;
}

export function buildDashboardAnalytics(
  state: LedgerState,
  b: LedgerBalances,
  range: DateRange,
  todayIso?: string,
  accountFilter?: LiquidAccountCode | null,
): DashboardAnalytics {
  const effectiveToday = todayIso || getEffectiveTodayIso(state.controls.openingDate);
  const hasFilter = Boolean(range.from || range.to);
  const inverted = Boolean(range.from && range.to && range.from > range.to);

  const postedLines = state.journal
    .filter((l) => l.status === 'POSTED')
    .sort((x, y) => x.date.localeCompare(y.date) || (x.journalLineId || '').localeCompare(y.journalLineId || ''));

  // Voucher mode lookup so internal transfers & opening balances are excluded from cashflow
  const voucherById = new Map(state.vouchers.map((v) => [v.voucherId, v]));

  // 1. Running daily Net Worth + Cash/UCO/Axis history (carries forward balances into filtered window)
  const datesSet = new Set<string>();
  const linesByDate = new Map<string, typeof postedLines>();
  const vouchersByDate = new Map<string, Set<string>>();

  for (const line of postedLines) {
    datesSet.add(line.date);
    const list = linesByDate.get(line.date) ?? [];
    list.push(line);
    linesByDate.set(line.date, list);
    if (line.voucherId) {
      const vs = vouchersByDate.get(line.date) ?? new Set<string>();
      vs.add(line.voucherId);
      vouchersByDate.set(line.date, vs);
    }
  }

  const sortedDates = Array.from(datesSet).sort();
  let runCash = 0;
  let runUco = 0;
  let runAxis = 0;
  let runDebtors = 0;
  let runCreditors = 0;
  let runIntRec = 0;
  let runIntPay = 0;

  const fullNetSeries: NetWorthPoint[] = [];
  const cashflowByDate = new Map<string, { inflow: number; outflow: number }>();
  const monthlyMap = new Map<string, MonthlyBusinessPoint>();
  const expenseCatMap = new Map<string, number>();

  let periodInflow = 0;
  let periodOutflow = 0;
  let periodIntIn = 0;
  let periodIntOut = 0;
  let periodExp = 0;

  const ensureMonth = (ym: string): MonthlyBusinessPoint => {
    const existing = monthlyMap.get(ym);
    if (existing) return existing;
    const created: MonthlyBusinessPoint = {
      month: ym,
      label: monthLabel(ym),
      interestIncome: 0,
      interestExpense: 0,
      operatingExpenses: 0,
      netPL: 0,
      inflow: 0,
      outflow: 0,
    };
    monthlyMap.set(ym, created);
    return created;
  };

  for (const date of sortedDates) {
    const dayLines = linesByDate.get(date) ?? [];
    let dayIn = 0;
    let dayOut = 0;
    const inRange = !inverted && isWithinRange(date, range);
    const ym = date.slice(0, 7);

    for (const line of dayLines) {
      const dr = Number(line.debit || 0);
      const cr = Number(line.credit || 0);
      const deltaAsset = dr - cr;
      const voucher = voucherById.get(line.voucherId);
      const isOpening = voucher?.mode === 'OPENING';
      const isTransfer = voucher?.mode === 'T';

      if (line.accountCode === 'CASH') runCash = round2(runCash + deltaAsset);
      else if (line.accountCode === 'UCO') runUco = round2(runUco + deltaAsset);
      else if (line.accountCode === 'AXIS') runAxis = round2(runAxis + deltaAsset);
      else if (line.accountCode === 'DEBTOR_PRIN') runDebtors = round2(runDebtors + deltaAsset);
      else if (line.accountCode === 'CREDITOR_PRIN') runCreditors = round2(runCreditors + (cr - dr));
      else if (line.accountCode === 'INT_REC') runIntRec = round2(runIntRec + deltaAsset);
      else if (line.accountCode === 'INT_PAY') runIntPay = round2(runIntPay + (cr - dr));

      if (!inRange) continue;

      const isLiquid = line.accountCode === 'CASH' || line.accountCode === 'UCO' || line.accountCode === 'AXIS';
      const matchesAccount = !accountFilter || line.accountCode === accountFilter;

      if (isLiquid && matchesAccount && !isOpening && !isTransfer) {
        dayIn = round2(dayIn + dr);
        dayOut = round2(dayOut + cr);
        periodInflow = round2(periodInflow + dr);
        periodOutflow = round2(periodOutflow + cr);
        const mRow = ensureMonth(ym);
        mRow.inflow = round2(mRow.inflow + dr);
        mRow.outflow = round2(mRow.outflow + cr);
      }

      if (line.accountCode === 'INT_INC' && !isOpening) {
        const amt = round2(cr - dr);
        if (amt !== 0) {
          periodIntIn = round2(periodIntIn + amt);
          const mRow = ensureMonth(ym);
          mRow.interestIncome = round2(mRow.interestIncome + amt);
        }
      } else if (line.accountCode === 'INT_EXP' && !isOpening) {
        const amt = round2(dr - cr);
        if (amt !== 0) {
          periodIntOut = round2(periodIntOut + amt);
          const mRow = ensureMonth(ym);
          mRow.interestExpense = round2(mRow.interestExpense + amt);
          const cat = 'Interest paid';
          expenseCatMap.set(cat, round2((expenseCatMap.get(cat) ?? 0) + amt));
        }
      } else if (line.accountCode === 'EXPENSE' && !isOpening) {
        const amt = round2(dr - cr);
        if (amt !== 0) {
          periodExp = round2(periodExp + amt);
          const mRow = ensureMonth(ym);
          mRow.operatingExpenses = round2(mRow.operatingExpenses + amt);
          const rawCat = line.accountName.replace(/^Expense\s*[-–:]\s*/i, '').trim() || 'Misc';
          expenseCatMap.set(rawCat, round2((expenseCatMap.get(rawCat) ?? 0) + amt));
        }
      }
    }

    const totalLiquid = round2(runCash + runUco + runAxis);
    const netExcl = round2(totalLiquid + runDebtors - runCreditors - runIntPay);
    const netIncl = round2(netExcl + runIntRec);

    fullNetSeries.push({
      date,
      label: shortDateLabel(date),
      netIncl,
      netExcl,
      cash: runCash,
      uco: runUco,
      axis: runAxis,
      totalLiquid,
      voucherCount: vouchersByDate.get(date)?.size ?? 0,
    });

    if (inRange && (dayIn > 0 || dayOut > 0)) {
      cashflowByDate.set(date, { inflow: dayIn, outflow: dayOut });
    }
  }

  const netWorthSeries = inverted
    ? []
    : fullNetSeries.filter((pt) => isWithinRange(pt.date, range));

  if (netWorthSeries.length === 0 && !inverted) {
    const fallbackDate = state.controls.openingDate || effectiveToday;
    netWorthSeries.push({
      date: fallbackDate,
      label: shortDateLabel(fallbackDate),
      netIncl: b.netInclConfirmedInterest,
      netExcl: b.netExclInterest,
      cash: b.cash,
      uco: b.uco,
      axis: b.axis,
      totalLiquid: b.totalLiquid,
      voucherCount: 0,
    });
  }

  const cashflowSeries: CashflowPoint[] = Array.from(cashflowByDate.entries())
    .sort(([a], [z]) => a.localeCompare(z))
    .map(([date, flow]) => ({
      date,
      label: shortDateLabel(date),
      inflow: flow.inflow,
      outflow: flow.outflow,
      net: round2(flow.inflow - flow.outflow),
    }));

  // Monthly P&L series
  const monthlySeries = Array.from(monthlyMap.values())
    .sort((a, z) => a.month.localeCompare(z.month))
    .map((m) => ({
      ...m,
      netPL: round2(m.interestIncome - m.interestExpense - m.operatingExpenses),
    }));

  // Ensure current month appears on empty ledger for honest zero baseline
  if (monthlySeries.length === 0) {
    const ym = effectiveToday.slice(0, 7);
    monthlySeries.push({
      month: ym,
      label: monthLabel(ym),
      interestIncome: 0,
      interestExpense: 0,
      operatingExpenses: 0,
      netPL: 0,
      inflow: 0,
      outflow: 0,
    });
  }

  // 2. Assets vs Liabilities comparison
  const liquidAsset = Math.max(0, b.totalLiquid);
  const liquidOverdraft = Math.max(0, -b.totalLiquid);
  const assetsVsLiabilities: AssetLiabilityBar[] = [
    { name: 'Cash & Bank', group: 'Assets', amount: round2(liquidAsset) },
    { name: 'Receivables', group: 'Assets', amount: round2(b.debtorsPrincipal) },
    { name: 'Conf. Interest', group: 'Assets', amount: round2(b.confirmedInterestReceivable) },
    { name: 'Payables', group: 'Liabilities', amount: round2(b.creditorsPrincipal) },
    ...(b.interestPayable > 0 ? [{ name: 'Int. Payable', group: 'Liabilities' as const, amount: round2(b.interestPayable) }] : []),
    ...(liquidOverdraft > 0 ? [{ name: 'Overdraft', group: 'Liabilities' as const, amount: round2(liquidOverdraft) }] : []),
    { name: 'Net Position', group: 'Net', amount: round2(b.netInclConfirmedInterest) },
  ];

  // 3. Liquid account split
  const absTotal =
    Math.abs(b.cash) + Math.abs(b.uco) + Math.abs(b.axis);
  const makeSlice = (code: LiquidAccountCode, name: string, balance: number): AccountSplitSlice => ({
    code,
    name,
    balance: round2(balance),
    absBalance: round2(Math.abs(balance)),
    sharePct: absTotal > 0 ? round2((Math.abs(balance) / absTotal) * 100) : 0,
    isNegative: balance < 0,
  });
  const accountSplit: AccountSplitSlice[] = [
    makeSlice('CASH', 'Cash in hand', b.cash),
    makeSlice('UCO', 'UCO Bank', b.uco),
    makeSlice('AXIS', 'Axis Bank', b.axis),
  ];

  // 4. Debtors & Creditors ranking + Top-3 concentration
  const totalRec = Math.max(b.debtorsPrincipal, 0.01);
  const totalPay = Math.max(b.creditorsPrincipal, 0.01);

  const debtorsRanking: PartyRankItem[] = b.partyBalances
    .filter((p) => p.principalReceivable > 0)
    .sort((x, y) => y.principalReceivable - x.principalReceivable)
    .map((p) => ({
      partyCode: p.partyCode,
      name: p.canonicalName,
      role: 'Debtor',
      amount: round2(p.principalReceivable),
      interestPending: round2(p.interestReceivable),
      sharePct: b.debtorsPrincipal > 0 ? round2((p.principalReceivable / totalRec) * 100) : 0,
      isTbd: Boolean(p.tbdInterest),
      status: p.status,
      alert: p.alert,
    }));

  const creditorsRanking: PartyRankItem[] = b.partyBalances
    .filter((p) => p.principalPayable > 0)
    .sort((x, y) => y.principalPayable - x.principalPayable)
    .map((p) => ({
      partyCode: p.partyCode,
      name: p.canonicalName,
      role: 'Creditor',
      amount: round2(p.principalPayable),
      interestPending: round2(p.interestPayable),
      sharePct: b.creditorsPrincipal > 0 ? round2((p.principalPayable / totalPay) * 100) : 0,
      isTbd: Boolean(p.tbdInterest),
      status: p.status,
      alert: p.alert,
    }));

  const top3Sum = debtorsRanking.slice(0, 3).reduce((s, x) => s + x.amount, 0);
  const concentrationTop3Pct = b.debtorsPrincipal > 0 ? round2((top3Sum / b.debtorsPrincipal) * 100) : 0;

  // 5. Expense breakdown by category
  const totalExpCombined = Array.from(expenseCatMap.values()).reduce((s, v) => s + v, 0);
  const expenseByCategory: CategorySlice[] = Array.from(expenseCatMap.entries())
    .sort((a, z) => z[1] - a[1])
    .map(([category, amount]) => ({
      category,
      amount: round2(amount),
      sharePct: totalExpCombined > 0 ? round2((amount / totalExpCombined) * 100) : 0,
    }));

  // 6. Monthly interest projection from explicit party rates / recurring memos (never guesses TBD!)
  let projectedMonthlyReceivable = 0;
  let projectedMonthlyPayable = 0;

  for (const p of state.parties) {
    const rate = p.interestRateMonthly;
    if (rate == null || rate <= 0) continue;
    const pb = b.partyBalances.find((x) => x.partyCode === p.partyCode);
    if (!pb) continue;
    if (pb.principalReceivable > 0) {
      projectedMonthlyReceivable = round2(projectedMonthlyReceivable + (pb.principalReceivable * rate) / 100);
    }
    if (pb.principalPayable > 0) {
      projectedMonthlyPayable = round2(projectedMonthlyPayable + (pb.principalPayable * rate) / 100);
    }
  }

  // Fallback to explicit active FUTURE_DUE interest memos when the party has no explicit rate set
  for (const memo of state.futureMemos) {
    if (memo.status === 'PROMOTED' || memo.type !== 'FUTURE_DUE' || memo.amount <= 0) continue;
    if (!/interest|monthly/i.test(memo.notes || '')) continue;
    const partyLower = (memo.party || '').toLowerCase();
    const matched = state.parties.find(
      (p) =>
        p.canonicalName.toLowerCase() === partyLower ||
        p.aliases.some((a) => a.toLowerCase() === partyLower),
    );
    if (matched && (matched.interestRateMonthly ?? 0) > 0) continue;
    if (matched?.type === 'Creditor' || /to\s+|payable|bittu/i.test(memo.notes || '')) {
      projectedMonthlyPayable = round2(projectedMonthlyPayable + memo.amount);
    } else {
      projectedMonthlyReceivable = round2(projectedMonthlyReceivable + memo.amount);
    }
  }

  const interestProjection: InterestProjectionItem[] = [
    {
      label: 'Interest Earned',
      posted: round2(periodIntIn),
      projectedMonthly: projectedMonthlyReceivable,
    },
    {
      label: 'Interest Paid',
      posted: round2(periodIntOut),
      projectedMonthly: projectedMonthlyPayable,
    },
  ];

  // 7. Pending reminders, memos & overdue aging buckets
  const buckets: Record<AgingBucket['key'], AgingBucket> = {
    overdue: { key: 'overdue', label: 'Overdue', count: 0, amount: 0 },
    today: { key: 'today', label: 'Due Today', count: 0, amount: 0 },
    week: { key: 'week', label: '1–7 Days', count: 0, amount: 0 },
    month: { key: 'month', label: '8–30 Days', count: 0, amount: 0 },
    later: { key: 'later', label: 'Later', count: 0, amount: 0 },
    tbd: { key: 'tbd', label: 'TBD Rate', count: 0, amount: 0 },
  };

  let offLedgerTotal = 0;
  for (const memo of state.futureMemos) {
    if (memo.status === 'PROMOTED') continue;
    if (memo.type === 'OFF_LEDGER_CONTINGENT') {
      offLedgerTotal = round2(offLedgerTotal + memo.amount);
    }
    const days = diffDays(effectiveToday, memo.dueDate);
    if (days < 0) {
      buckets.overdue.count += 1;
      buckets.overdue.amount = round2(buckets.overdue.amount + memo.amount);
    } else if (days === 0) {
      buckets.today.count += 1;
      buckets.today.amount = round2(buckets.today.amount + memo.amount);
    } else if (days <= 7) {
      buckets.week.count += 1;
      buckets.week.amount = round2(buckets.week.amount + memo.amount);
    } else if (days <= 30) {
      buckets.month.count += 1;
      buckets.month.amount = round2(buckets.month.amount + memo.amount);
    } else {
      buckets.later.count += 1;
      buckets.later.amount = round2(buckets.later.amount + memo.amount);
    }
  }

  let tbdPartyCount = 0;
  for (const pb of b.partyBalances) {
    if (pb.tbdInterest && (pb.principalReceivable > 0 || pb.principalPayable > 0)) {
      tbdPartyCount += 1;
      buckets.tbd.count += 1;
      buckets.tbd.amount = round2(buckets.tbd.amount + pb.principalReceivable + pb.principalPayable);
    } else if (pb.alert && /pending|check|dispute/i.test(pb.alert)) {
      buckets.overdue.count += 1;
    }
  }

  for (const pt of state.pendingTransfers) {
    if (pt.status === 'PENDING') {
      buckets.today.count += 1;
      buckets.today.amount = round2(buckets.today.amount + pt.amount);
    }
  }

  const agingBuckets = Object.values(buckets);
  const totalPendingItems = agingBuckets.reduce((s, x) => s + x.count, 0);

  const filteredVoucherCount = inverted
    ? 0
    : filterByDateRange(state.vouchers, range).filter((v) => v.status === 'POSTED').length;

  return {
    range,
    effectiveToday,
    hasFilter,
    periodTotals: {
      inflow: periodInflow,
      outflow: periodOutflow,
      netCashflow: round2(periodInflow - periodOutflow),
      interestIncome: periodIntIn,
      interestExpense: periodIntOut,
      expenses: periodExp,
      netPL: round2(periodIntIn - periodIntOut - periodExp),
      voucherCount: filteredVoucherCount,
    },
    netWorthSeries,
    cashflowSeries,
    assetsVsLiabilities,
    accountSplit,
    debtorsRanking,
    creditorsRanking,
    concentrationTop3Pct,
    expenseByCategory,
    monthlySeries,
    interestProjection,
    projectedMonthlyReceivable,
    projectedMonthlyPayable,
    agingBuckets,
    totalPendingItems,
    offLedgerTotal,
    tbdPartyCount,
  };
}
