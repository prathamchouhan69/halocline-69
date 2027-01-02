import { useState } from 'react';
import { Download, Mark, Printer, RotateCcw, Sheet } from './Mark';
import {
  computeBalances,
  DateRange,
  exportSheetCsv,
  filterByDateRange,
  formatINR,
  round2,
  summarizeJournalRange,
} from '../ledger/engine';
import { buildDailyNetTrend, buildMonthlyPnL, createBackupSnapshot } from '../ledger/extras';
import { buildMonthlyInterestAccrualBreakdown } from '../ledger/upgrades';
import { LedgerState } from '../ledger/types';
import { DateRangeFilter } from './DateRangeFilter';
import { AnimatedCount, AnimatedINR } from './ui';
import { TiltCard } from './ui/MotionPrimitives';

interface DashboardViewProps {
  state: LedgerState;
  onResetLedger: () => void;
  onOpenSheetsSync?: () => void;
  linkedSheetTitle?: string | null;
}

function downloadText(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function DashboardView({
  state,
  onResetLedger,
  onOpenSheetsSync,
  linkedSheetTitle,
}: DashboardViewProps) {
  const [dateRange, setDateRange] = useState<DateRange>({ from: '', to: '' });
  const [ledgerView, setLedgerView] = useState<'vouchers' | 'journal'>('vouchers');
  const [accrualView, setAccrualView] = useState<'party' | 'month'>('party');
  const [accrualRoleFilter, setAccrualRoleFilter] = useState<'all' | 'debtor' | 'creditor'>('all');
  const [showAllDebtors, setShowAllDebtors] = useState(false);

  const b = computeBalances(state);
  const interestAccrual = buildMonthlyInterestAccrualBreakdown(state, b);
  const filteredVouchers = filterByDateRange([...state.vouchers].reverse(), dateRange);
  const filteredJournal = filterByDateRange([...state.journal].reverse(), dateRange);
  const periodJournalSummary = summarizeJournalRange(filteredJournal);
  const pendingCount = state.pendingTransfers.filter((t) => t.status === 'PENDING').length;
  const unresolvedCount = state.unreconciled.filter((d) => d.status === 'UNRESOLVED').length;
  const resolvedCount = state.unreconciled.filter((d) => d.status === 'RESOLVED').length;
  const activeMemos = state.futureMemos.filter((m) => m.status !== 'PROMOTED');
  const promotedMemoCount = state.futureMemos.length - activeMemos.length;
  const memoTotal = round2(activeMemos.reduce((s, m) => s + m.amount, 0));

  const allActiveDebtors = b.partyBalances
    .filter((p) => p.principalReceivable > 0)
    .sort((x, y) => y.principalReceivable - x.principalReceivable);
  const debtors = showAllDebtors ? allActiveDebtors : allActiveDebtors.slice(0, 8);
  const maxDebtor = Math.max(...debtors.map((d) => d.principalReceivable), 1);

  const creditors = b.partyBalances
    .filter((p) => p.principalPayable > 0)
    .sort((x, y) => y.principalPayable - x.principalPayable);
  const maxCreditor = Math.max(...creditors.map((c) => c.principalPayable), 1);

  // Assets vs Liabilities SVG chart data (negative liquid total moves to liabilities so Assets - Liabilities === Net)
  const liquidAsset = Math.max(0, b.totalLiquid);
  const liquidOverdraft = Math.max(0, -b.totalLiquid);
  const assetsExcl = round2(b.debtorsPrincipal + liquidAsset);
  const assetsIncl = round2(assetsExcl + b.confirmedInterestReceivable);
  const liabilities = round2(b.creditorsPrincipal + b.interestPayable + liquidOverdraft);
  const maxBar = Math.max(assetsIncl, liabilities, 1);

  // Live journal-derived daily net position trend (zero illustrative values)
  const dailyTrend = buildDailyNetTrend(state);
  const monthlyPnL = buildMonthlyPnL(state);
  const trendPoints =
    dailyTrend.length > 0
      ? dailyTrend.map((d) => ({ label: d.label, value: d.netInclConfirmedInterest, date: d.date, vouchers: d.voucherCount }))
      : [{ label: state.controls.openingDate.slice(5), value: b.netInclConfirmedInterest, date: state.controls.openingDate, vouchers: 0 }];
  const minTrendVal = Math.min(...trendPoints.map((t) => t.value));
  const maxTrendVal = Math.max(...trendPoints.map((t) => t.value));
  const trendPad = Math.max(1000, Math.round((maxTrendVal - minTrendVal) * 0.25));
  const minTrend = minTrendVal - trendPad;
  const maxTrend = maxTrendVal + trendPad;
  const trendX = (i: number) =>
    trendPoints.length === 1 ? 180 : 38 + (i / (trendPoints.length - 1)) * 284;
  const trendY = (v: number) =>
    132 - ((v - minTrend) / Math.max(maxTrend - minTrend, 1)) * 96;
  const svgPoints = trendPoints.map((pt, i) => `${trendX(i)},${trendY(pt.value)}`).join(' ');

  // Liquid Split Donut math (exact circumference 2 * pi * r for r = 40)
  const donutCircumference = 2 * Math.PI * 40;
  const hasNegativeLiquid = b.cash < 0 || b.axis < 0 || b.uco < 0;
  const liquidPos = [
    { label: 'Cash', val: Math.max(0, b.cash), color: 'var(--color-signal-cyan)' },
    { label: 'Axis', val: Math.max(0, b.axis), color: 'var(--color-signal-amber)' },
    { label: 'UCO', val: Math.max(0, b.uco), color: 'var(--color-signal-blue)' },
  ];
  const liquidSum = Math.max(liquidPos.reduce((s, x) => s + x.val, 0), 1);
  let cumulative = 0;
  const donutSegs = liquidPos.map((seg) => {
    const frac = seg.val / liquidSum;
    const dash = frac * donutCircumference;
    const offset = -cumulative * donutCircumference;
    cumulative += frac;
    return { ...seg, dash, offset };
  });

  // Live Waterfall Net Change bridge strictly from Opening Balance Equity to Live Net
  const openingNet = round2(b.openingEquityExclInterest + b.openingEquityConfirmedInterest);
  const expAndIntExp = round2(-(b.totalExpenses + b.interestExpense));
  const otherAdj = round2(b.netInclConfirmedInterest - (openingNet + b.interestIncome + expAndIntExp));
  const rawSteps: Array<{ label: string; kind: 'total' | 'delta'; value: number }> = [
    { label: 'Opening Net', kind: 'total', value: openingNet },
    { label: 'Int. Income', kind: 'delta', value: b.interestIncome },
    { label: 'Exp. & Int.', kind: 'delta', value: expAndIntExp },
  ];
  if (Math.abs(otherAdj) >= 0.01) {
    rawSteps.push({ label: 'Equity / Adj.', kind: 'delta', value: otherAdj });
  }
  rawSteps.push({ label: 'Live Net', kind: 'total', value: b.netInclConfirmedInterest });

  let running = 0;
  const waterfallBars = rawSteps.map((st) => {
    if (st.kind === 'total') {
      running = st.value;
      return { ...st, start: 0, end: st.value };
    }
    const start = running;
    const end = round2(running + st.value);
    running = end;
    return { ...st, start, end };
  });
  const wfAllVals = waterfallBars.flatMap((w) =>
    w.kind === 'total' ? [w.end] : [w.start, w.end],
  );
  const wfRawMin = Math.min(...wfAllVals);
  const wfRawMax = Math.max(...wfAllVals);
  const wfPad = Math.max(2000, Math.round((wfRawMax - wfRawMin) * 0.25));
  const wfMin = Math.floor((wfRawMin - wfPad) / 1000) * 1000;
  const wfMax = Math.ceil((wfRawMax + wfPad) / 1000) * 1000;
  const wfRange = Math.max(wfMax - wfMin, 1);
  const wfChartTop = 24;
  const wfChartBottom = 148;
  const wfChartHeight = wfChartBottom - wfChartTop;
  const wfY = (v: number) =>
    Math.min(wfChartBottom, Math.max(wfChartTop, wfChartBottom - ((v - wfMin) / wfRange) * wfChartHeight));

  // Interest Status Donut math (keep Expense P&L separate from unpaid Payable to avoid double-counting accruals)
  const interestSlices = [
    { label: 'Confirmed Pending Rec.', val: Math.max(0, b.confirmedInterestReceivable), color: 'var(--color-signal-violet)' },
    { label: 'Fresh Int. Income', val: Math.max(0, b.interestIncome), color: 'var(--color-signal-cyan)' },
    { label: 'Int. Expense (P&L)', val: Math.max(0, b.interestExpense), color: 'var(--color-signal-rose)' },
    { label: 'Int. Payable (Unpaid)', val: Math.max(0, b.interestPayable), color: 'var(--color-signal-copper)' },
  ];
  const intSum = Math.max(interestSlices.reduce((s, x) => s + x.val, 0), 1);
  let intCum = 0;
  const intSegs = interestSlices.map((seg) => {
    const frac = seg.val / intSum;
    const dash = frac * donutCircumference;
    const offset = -intCum * donutCircumference;
    intCum += frac;
    return { ...seg, dash, offset };
  });

  const handleExportJournalCsv = () => {
    const csv = exportSheetCsv(state.journal.map((j) => ({ ...j })));
    downloadText('RTA_by_KARM_Journal.csv', csv);
  };

  const handleExportPartiesCsv = () => {
    const csv = exportSheetCsv(
      b.partyBalances.map((p) => ({
        PartyCode: p.partyCode,
        Mnemonic: p.mnemonic,
        CanonicalName: p.canonicalName,
        Type: p.type,
        PrincipalReceivable: p.principalReceivable,
        PrincipalPayable: p.principalPayable,
        InterestReceivable: p.interestReceivable,
        InterestPayable: p.interestPayable,
        Status: p.status,
        Alert: p.alert,
      })),
    );
    downloadText('RTA_by_KARM_Party_Master.csv', csv);
  };

  const kpis: Array<{
    label: string;
    value: string;
    numeric?: number;
    kind?: 'currency' | 'count';
    note: string;
    accent?: string;
  }> = [
    { label: 'Net Incl. Confirmed Int.', value: formatINR(b.netInclConfirmedInterest), numeric: b.netInclConfirmedInterest, kind: 'currency', note: 'Confirmed · Journal derived', accent: 'text-signal-accent' },
    { label: 'Net Excl. Interest', value: formatINR(b.netExclInterest), numeric: b.netExclInterest, kind: 'currency', note: 'Confirmed · Assets minus liabilities' },
    { label: 'Debtors Principal', value: formatINR(b.debtorsPrincipal), numeric: b.debtorsPrincipal, kind: 'currency', note: `${b.partyBalances.filter((p) => p.principalReceivable > 0).length} active debtors`, accent: 'text-signal-blue' },
    { label: 'Creditors Principal', value: formatINR(b.creditorsPrincipal), numeric: b.creditorsPrincipal, kind: 'currency', note: `${b.partyBalances.filter((p) => p.principalPayable > 0).length} active creditors`, accent: 'text-signal-rose' },
    { label: 'Total Liquid', value: formatINR(b.totalLiquid), numeric: b.totalLiquid, kind: 'currency', note: 'Cash + Axis + UCO', accent: 'text-signal-cyan' },
    { label: 'Cash', value: formatINR(b.cash), numeric: b.cash, kind: 'currency', note: `Limit ${formatINR(state.controls.cashLimit)}` },
    { label: 'Axis Bank', value: formatINR(b.axis), numeric: b.axis, kind: 'currency', note: `Limit ${formatINR(state.controls.axisLimit)}` },
    { label: 'UCO Bank', value: formatINR(b.uco), numeric: b.uco, kind: 'currency', note: `Limit ${formatINR(state.controls.ucoLimit)}` },
    { label: 'Confirmed Interest Rec.', value: formatINR(b.confirmedInterestReceivable), numeric: b.confirmedInterestReceivable, kind: 'currency', note: 'Confirmed pending accrual', accent: 'text-signal-violet' },
    {
      label: 'TBD Interest',
      value: b.tbdInterestParties.length > 0 ? '₹0' : 'Resolved',
      note: b.tbdInterestParties.length > 0 ? `${b.tbdInterestParties.join(', ')} unresolved` : 'All pending interest confirmed',
      accent: b.tbdInterestParties.length === 0 ? 'text-signal-accent' : 'text-signal-amber',
    },
    { label: 'Pending Transfers', value: String(pendingCount), numeric: pendingCount, kind: 'count', note: 'Zero balance effect' },
    { label: 'Unreconciled Count', value: String(unresolvedCount), numeric: unresolvedCount, kind: 'count', note: `${resolvedCount} resolved` },
    {
      label: 'Memo / Off-Ledger',
      value: formatINR(memoTotal),
      numeric: memoTotal,
      kind: 'currency',
      note: promotedMemoCount > 0 ? `${promotedMemoCount} promoted to ledger` : 'Excluded from net position',
      accent: 'text-signal-copper',
    },
    { label: 'Total Expenses', value: formatINR(b.totalExpenses), numeric: b.totalExpenses, kind: 'currency', note: 'Net-reducing expense lines', accent: 'text-signal-amber' },
    {
      label: 'Journal Balance Check',
      value: b.isBalanced ? 'Balanced' : 'Mismatch',
      note: `DR ${formatINR(b.totalJournalDebit)}`,
      accent: b.isBalanced ? 'text-signal-accent' : 'text-signal-rose',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Financial Position Overview</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Read-only metrics recomputed strictly from {state.journal.length} immutable Journal lines.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {onOpenSheetsSync && (
            <button
              type="button"
              onClick={onOpenSheetsSync}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-signal-accent text-xs font-semibold text-signal-action hover:bg-signal-accent-hover whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sheet className="w-3.5 h-3.5" />
              {linkedSheetTitle ? `Sync: ${linkedSheetTitle.slice(0, 18)}` : 'Sheets Sync'}
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
          <button
            type="button"
            onClick={handleExportJournalCsv}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Journal CSV
          </button>
          <button
            type="button"
            onClick={handleExportPartiesCsv}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Parties CSV
          </button>
          <button
            type="button"
            onClick={onResetLedger}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 hover:text-red-700 hover:border-red-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Opening
          </button>
        </div>
      </div>

      {/* KPI grid — Framer Motion staggered entrance & calm 3D hover tilt */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
        {kpis.map((k, idx) => (
          <TiltCard
            key={k.label}
            immediate={idx < 5}
            delay={Math.min(idx * 0.025, 0.28)}
            maxTilt={5}
            className="bg-white border border-slate-200 rounded-xl p-4"
          >
            <div className="text-xs text-slate-500">{k.label}</div>
            <div className={`rta-type-financial text-lg font-semibold mt-1 flex items-center gap-1.5 ${k.accent || 'text-slate-900'}`}>
              {k.label === 'Journal Balance Check' && (
                <Mark
                  name={b.isBalanced ? 'success' : 'error'}
                  state={b.isBalanced ? 'success' : 'error'}
                  className="size-4 shrink-0"
                />
              )}
              {k.kind === 'currency' && k.numeric !== undefined ? (
                <AnimatedINR value={k.numeric} />
              ) : k.kind === 'count' && k.numeric !== undefined ? (
                <AnimatedCount value={k.numeric} />
              ) : (
                <span>{k.value}</span>
              )}
            </div>
            <div className="text-xs text-slate-400 mt-1">{k.note}</div>
          </TiltCard>
        ))}
      </div>

      {/* Charts row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <TiltCard as="section" delay={0.04} maxTilt={2.2} className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900">Live Daily Net Trend</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-3">
            {trendPoints.length === 1
              ? `Single active date (${trendPoints[0].label}) — grows automatically as you post across days`
              : `${trendPoints[0].label} – ${trendPoints[trendPoints.length - 1].label} · derived strictly from Journal`}
          </p>
          <svg viewBox="0 0 360 165" className="w-full h-40" role="img" aria-label="Live daily net position trend chart">
            {[0, 1, 2, 3].map((i) => (
              <line key={i} x1="32" y1={32 + i * 33} x2="332" y2={32 + i * 33} stroke="var(--color-signal-line)" strokeWidth="1" />
            ))}
            {trendPoints.length === 1 ? (
              <line x1="64" y1={trendY(trendPoints[0].value)} x2="296" y2={trendY(trendPoints[0].value)} stroke="var(--color-signal-accent)" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.6" />
            ) : (
              <polyline fill="none" stroke="var(--color-signal-accent)" strokeWidth="2.5" strokeLinejoin="round" points={svgPoints} />
            )}
            {trendPoints.map((pt, i) => {
              const x = trendX(i);
              const y = trendY(pt.value);
              const showLabel =
                trendPoints.length <= 6 || i === 0 || i === trendPoints.length - 1 || i % Math.ceil(trendPoints.length / 5) === 0;
              return (
                <g key={pt.date}>
                  <title>{`${pt.date}: ${formatINR(pt.value)} (${pt.vouchers} vouchers)`}</title>
                  <circle cx={x} cy={y} r={trendPoints.length === 1 ? '5' : '3.5'} fill="var(--color-signal-accent)" />
                  {trendPoints.length === 1 && (
                    <text x={x} y={y - 12} textAnchor="middle" fontSize="12" fontFamily="var(--font-mono)" fill="var(--color-signal-ink)">
                      {formatINR(pt.value)}
                    </text>
                  )}
                  {showLabel && (
                    <text x={x} y="154" textAnchor="middle" fontSize="12" fill="var(--color-signal-muted)">
                      {pt.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </TiltCard>

        <TiltCard as="section" delay={0.08} maxTilt={2.2} className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900">Assets vs Liabilities</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Active confirmed ledger balances</p>
          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">Assets Incl. Confirmed Int.</span>
                <span className="font-mono tabular-nums font-medium"><AnimatedINR value={assetsIncl} /></span>
              </div>
              <div className="h-3 rounded bg-slate-100 overflow-hidden">
                <div className="h-full bg-signal-accent transition-[width] duration-500 ease-out" style={{ width: `${(assetsIncl / maxBar) * 100}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">Assets Excl. Interest</span>
                <span className="font-mono tabular-nums font-medium"><AnimatedINR value={assetsExcl} /></span>
              </div>
              <div className="h-3 rounded bg-slate-100 overflow-hidden">
                <div className="h-full bg-signal-blue transition-[width] duration-500 ease-out" style={{ width: `${(assetsExcl / maxBar) * 100}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">Liabilities (Creditors + Int. Pay)</span>
                <span className="font-mono tabular-nums font-medium text-red-700"><AnimatedINR value={liabilities} /></span>
              </div>
              <div className="h-3 rounded bg-slate-100 overflow-hidden">
                <div className="h-full bg-signal-rose transition-[width] duration-500 ease-out" style={{ width: `${(liabilities / maxBar) * 100}%` }} />
              </div>
            </div>
          </div>
        </TiltCard>

        <TiltCard as="section" delay={0.12} maxTilt={2.2} className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900">Liquid Split</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-3">
            {hasNegativeLiquid ? 'Positive accounts shown in ring; overdraft in liabilities' : 'Positive liquid balances distribution'}
          </p>
          <div className="flex flex-wrap items-center gap-5">
            <svg viewBox="0 0 110 110" className="w-28 h-28 shrink-0 -rotate-90" role="img" aria-label="Liquid account split donut">
              <circle cx="55" cy="55" r="40" fill="none" stroke="var(--color-signal-track)" strokeWidth="14" />
              {donutSegs.map((seg) => (
                <circle
                  key={seg.label}
                  cx="55"
                  cy="55"
                  r="40"
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="14"
                  strokeDasharray={`${seg.dash} ${donutCircumference}`}
                  strokeDashoffset={seg.offset}
                />
              ))}
            </svg>
            <div className="space-y-2 text-sm flex-1">
              {[
                { label: 'Cash', val: b.cash, color: 'var(--color-signal-cyan)' },
                { label: 'Axis', val: b.axis, color: 'var(--color-signal-amber)' },
                { label: 'UCO', val: b.uco, color: 'var(--color-signal-blue)' },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                    {item.label}
                  </span>
                  <span className="font-mono tabular-nums font-medium text-slate-900"><AnimatedINR value={item.val} /></span>
                </div>
              ))}
            </div>
          </div>
        </TiltCard>
      </div>

      {/* Charts row 2: Waterfall Net Change & Interest Status Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <TiltCard as="section" delay={0.06} maxTilt={1.8} className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Waterfall Net Change</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Live bridge from Opening Balance Equity to current net position incl. confirmed interest
              </p>
            </div>
            <span className="rta-type-financial text-xs font-semibold text-signal-accent">
              {formatINR(b.netInclConfirmedInterest)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <svg
              viewBox="0 0 560 185"
              className="w-full h-48 min-w-[440px]"
              role="img"
              aria-label="Waterfall net position change chart"
            >
              {[0, 1, 2, 3].map((i) => {
                const gy = wfChartTop + (i / 3) * wfChartHeight;
                const val = Math.round(wfMax - (i / 3) * wfRange);
                return (
                  <g key={i}>
                    <line x1="56" y1={gy} x2="544" y2={gy} stroke="var(--color-signal-line)" strokeWidth="1" />
                    <text x="50" y={gy + 3} textAnchor="end" fontSize="12" fill="var(--color-signal-muted)" className="font-mono">
                      {Math.round(val / 1000)}k
                    </text>
                  </g>
                );
              })}

              {waterfallBars.map((bar, idx) => {
                const slotW = (544 - 64) / waterfallBars.length;
                const barW = Math.min(48, slotW * 0.62);
                const x = 64 + idx * slotW + (slotW - barW) / 2;
                const yTop = wfY(Math.max(bar.start, bar.end));
                const yBot = wfY(Math.min(bar.start, bar.end));
                const height = Math.max(2, yBot - yTop);
                const fill =
                  bar.kind === 'total'
                    ? idx === waterfallBars.length - 1
                      ? 'var(--color-signal-accent)'
                      : 'var(--color-signal-blue)'
                    : bar.value >= 0
                      ? 'var(--color-signal-cyan)'
                      : 'var(--color-signal-rose)';
                const labelVal =
                  bar.kind === 'total'
                    ? formatINR(bar.value)
                    : bar.value === 0
                      ? '₹0'
                      : `${bar.value > 0 ? '+' : '-'}${formatINR(Math.abs(bar.value))}`;

                const nextBar = waterfallBars[idx + 1];
                const nextX = nextBar
                  ? 64 + (idx + 1) * slotW + (slotW - barW) / 2
                  : 0;
                const connectorY = wfY(bar.end);

                return (
                  <g key={bar.label}>
                    {nextBar && (
                      <line
                        x1={x + barW}
                        y1={connectorY}
                        x2={nextX}
                        y2={connectorY}
                        stroke="var(--color-signal-muted)"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                      />
                    )}
                    <rect x={x} y={yTop} width={barW} height={height} rx="3" fill={fill} />
                    <text
                      x={x + barW / 2}
                      y={Math.max(12, yTop - 5)}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="600"
                      fill={bar.kind === 'delta' && bar.value < 0 ? 'var(--color-signal-rose)' : 'var(--color-signal-ink)'}
                      className="font-mono"
                    >
                      {labelVal}
                    </text>
                    <text x={x + barW / 2} y="168" textAnchor="middle" fontSize="12" fill="var(--color-signal-muted)">
                      {bar.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </TiltCard>

        <TiltCard as="section" delay={0.1} maxTilt={2.2} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Interest Status Breakdown</h3>
            <p className="text-xs text-slate-500 mt-0.5 mb-4">
              Confirmed receivable vs earned income vs expense & payable
            </p>
            <div className="flex flex-col sm:flex-row items-center gap-5">
              <svg viewBox="0 0 110 110" className="w-32 h-32 shrink-0 -rotate-90" role="img" aria-label="Interest status donut chart">
                <circle cx="55" cy="55" r="40" fill="none" stroke="var(--color-signal-track)" strokeWidth="14" />
                {intSegs.map((seg) =>
                  seg.val > 0 ? (
                    <circle
                      key={seg.label}
                      cx="55"
                      cy="55"
                      r="40"
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="14"
                      strokeDasharray={`${seg.dash} ${donutCircumference}`}
                      strokeDashoffset={seg.offset}
                    />
                  ) : null,
                )}
              </svg>
              <div className="space-y-2.5 text-xs flex-1 w-full">
                {interestSlices.map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-slate-700">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                      {item.label}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {formatINR(item.val)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0 border border-dashed border-amber-600 bg-amber-100" />
                    {b.tbdInterestParties.length > 0
                      ? `TBD (${b.tbdInterestParties.join(', ')})`
                      : 'TBD Interest'}
                  </span>
                  <span className="font-mono tabular-nums font-medium text-amber-800">
                    {b.tbdInterestParties.length > 0 ? '₹0 booked' : 'Resolved'}
                  </span>
                </div>
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-500 mt-4 pt-3 border-t border-slate-100">
            Unknown TBD interest is never estimated or added to chart totals until explicitly confirmed via Draft Preview.
          </p>
        </TiltCard>
      </div>

      {/* Monthly P&L Summary */}
      <TiltCard as="section" delay={0.08} maxTilt={1.5} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Monthly P&amp;L Summary</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Strict income &amp; expense view derived from Journal lines (principal loans, repayments, and transfers excluded).
          </p>
        </div>
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="py-2.5 px-3 text-left font-medium">Month</th>
                <th className="py-2.5 px-3 text-right font-medium">Interest Income</th>
                <th className="py-2.5 px-3 text-right font-medium">Interest Expense</th>
                <th className="py-2.5 px-3 text-right font-medium">Expenses</th>
                <th className="py-2.5 px-3 text-right font-medium">Net P&amp;L</th>
                <th className="py-2.5 px-3 text-right font-medium">Opening Int. Eq.</th>
                <th className="py-2.5 px-3 text-right font-medium">Vouchers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthlyPnL.map((row) => (
                <tr key={row.month}>
                  <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">{row.label}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-signal-cyan whitespace-nowrap">
                    {formatINR(row.interestIncome)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                    {formatINR(row.interestExpense)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                    {formatINR(row.operatingExpenses)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                      row.netOperatingResult > 0
                        ? 'text-signal-cyan'
                        : row.netOperatingResult < 0
                          ? 'text-red-700'
                          : 'text-slate-900'
                    }`}
                  >
                    {formatINR(row.netOperatingResult)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {formatINR(row.equityInterestAdjustments)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-500 whitespace-nowrap">
                    {row.voucherCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TiltCard>

      {/* Monthly Interest Accrual Breakdown */}
      {(() => {
        const filteredAccrualParties = interestAccrual.byParty.filter((row) => {
          if (accrualRoleFilter === 'debtor') return row.role === 'Debtor' || row.role === 'Both';
          if (accrualRoleFilter === 'creditor') return row.role === 'Creditor' || row.role === 'Both';
          return true;
        });
        const rawOnLedgerInt = round2(interestAccrual.totalDebtorInterestOwed + interestAccrual.totalCreditorInterestOwed);
        const totalOnLedgerInt = Math.max(rawOnLedgerInt, 1);
        const debtorSharePct = rawOnLedgerInt > 0
          ? Math.round((interestAccrual.totalDebtorInterestOwed / rawOnLedgerInt) * 100)
          : 0;
        const creditorSharePct = rawOnLedgerInt > 0 ? 100 - debtorSharePct : 0;

        return (
          <TiltCard as="section" delay={0.05} maxTilt={1.4} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Monthly Interest Accrual Breakdown</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cumulative posted interest owed across debtors and creditors, kept strictly separate from off-ledger memos and TBD amounts.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg print:hidden">
                <button
                  type="button"
                  onClick={() => setAccrualView('party')}
                  className={`min-h-[30px] px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    accrualView === 'party' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  By Party ({interestAccrual.byParty.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAccrualView('month')}
                  className={`min-h-[30px] px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    accrualView === 'month' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  By Month ({interestAccrual.byMonth.length})
                </button>
              </div>
            </div>

            {/* Summary KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <TiltCard delay={0.02} maxTilt={3.5} className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs text-slate-500">Debtor Int. Owed to You</div>
                <div className="rta-type-financial text-lg font-semibold text-signal-violet mt-1">
                  {formatINR(interestAccrual.totalDebtorInterestOwed)}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {interestAccrual.debtorWithInterestCount} confirmed
                  {interestAccrual.tbdParties.length > 0 ? ` · ${interestAccrual.tbdParties.join(', ')} TBD` : ''}
                </div>
              </TiltCard>
              <TiltCard delay={0.05} maxTilt={3.5} className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs text-slate-500">Creditor Int. You Owe</div>
                <div className="rta-type-financial text-lg font-semibold text-signal-rose mt-1">
                  {formatINR(interestAccrual.totalCreditorInterestOwed)}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {interestAccrual.creditorWithInterestCount} posted on-ledger
                </div>
              </TiltCard>
              <TiltCard delay={0.08} maxTilt={3.5} className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs text-slate-500">Net Cumulative Interest</div>
                <div
                  className={`rta-type-financial text-lg font-semibold mt-1 ${
                    interestAccrual.netCumulativeInterest > 0
                      ? 'text-signal-violet'
                      : interestAccrual.netCumulativeInterest < 0
                        ? 'text-signal-rose'
                        : 'text-slate-900'
                  }`}
                >
                  {formatINR(interestAccrual.netCumulativeInterest)}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  INT_REC minus INT_PAY
                </div>
              </TiltCard>
              <TiltCard delay={0.11} maxTilt={3.5} className="rounded-lg border border-amber-200 bg-amber-50 p-3.5">
                <div className="text-xs text-amber-800">Off-Ledger Run-Rate / Memos</div>
                <div className="rta-type-financial text-lg font-semibold text-amber-800 mt-1">
                  {formatINR(interestAccrual.offLedgerMemoTotal)}
                </div>
                <div className="text-xs text-amber-700 mt-0.5">
                  {interestAccrual.monthlyRunRatePayable > 0 && interestAccrual.monthlyRunRateReceivable > 0
                    ? `${formatINR(interestAccrual.monthlyRunRateReceivable)}/mo rec. · ${formatINR(interestAccrual.monthlyRunRatePayable)}/mo pay.`
                    : interestAccrual.monthlyRunRatePayable > 0
                      ? `${formatINR(interestAccrual.monthlyRunRatePayable)}/mo payable`
                      : `${formatINR(interestAccrual.monthlyRunRateReceivable)}/mo rec.`}
                  {' · off-ledger'}
                </div>
              </TiltCard>
            </div>

            {/* Proportional debtor vs creditor split bar */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>Confirmed receivable ({debtorSharePct}%) vs payable ({creditorSharePct}%)</span>
                <span className="font-mono tabular-nums">
                  {formatINR(interestAccrual.totalDebtorInterestOwed)} / {formatINR(interestAccrual.totalCreditorInterestOwed)}
                </span>
              </div>
              <div className="h-2.5 w-full rounded bg-slate-100 overflow-hidden flex">
                {interestAccrual.totalDebtorInterestOwed > 0 && (
                  <div
                    className="h-full bg-signal-violet"
                    style={{ width: `${(interestAccrual.totalDebtorInterestOwed / totalOnLedgerInt) * 100}%` }}
                  />
                )}
                {interestAccrual.totalCreditorInterestOwed > 0 && (
                  <div
                    className="h-full bg-signal-rose"
                    style={{ width: `${(interestAccrual.totalCreditorInterestOwed / totalOnLedgerInt) * 100}%` }}
                  />
                )}
              </div>
            </div>

            {accrualView === 'party' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  {(
                    [
                      { id: 'all', label: 'All Parties' },
                      { id: 'debtor', label: 'Debtors' },
                      { id: 'creditor', label: 'Creditors' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAccrualRoleFilter(opt.id)}
                      className={`min-h-[34px] rounded-md border px-3 text-xs font-medium cursor-pointer ${
                        accrualRoleFilter === opt.id
                          ? 'border-slate-300 bg-slate-100 text-slate-900 font-semibold'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {filteredAccrualParties.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">No interest balances or memos for this filter.</p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                          <th className="py-2.5 px-3 text-left font-medium">Party</th>
                          <th className="py-2.5 px-3 text-left font-medium">Role</th>
                          <th className="py-2.5 px-3 text-right font-medium">Principal</th>
                          <th className="py-2.5 px-3 text-right font-medium">Rate / Mo</th>
                          <th className="py-2.5 px-3 text-right font-medium">Cum. Owed to You</th>
                          <th className="py-2.5 px-3 text-right font-medium">Cum. You Owe</th>
                          <th className="py-2.5 px-3 text-right font-medium">Memos / Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredAccrualParties.map((row) => (
                          <tr key={row.partyCode}>
                            <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                              {row.canonicalName}
                              {row.alert && /overdue/i.test(row.alert) && (
                                <span className="ml-1.5 text-red-700 font-semibold">· Overdue</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">{row.role}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {formatINR(row.principalBalance)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {row.interestRateMonthly != null ? `${row.interestRateMonthly}% (${formatINR(row.monthlyRunRate)})` : '—'}
                            </td>
                            <td className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${row.cumulativeInterestReceivable > 0 ? 'text-signal-violet font-semibold' : 'text-slate-500'}`}>
                              {row.cumulativeInterestReceivable > 0 ? formatINR(row.cumulativeInterestReceivable) : '—'}
                            </td>
                            <td className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${row.cumulativeInterestPayable > 0 ? 'text-signal-rose font-semibold' : 'text-slate-500'}`}>
                              {row.cumulativeInterestPayable > 0 ? formatINR(row.cumulativeInterestPayable) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {row.tbdInterest ? (
                                <span className="text-amber-700 font-medium">TBD (₹0 booked)</span>
                              ) : row.offLedgerMemoAmount > 0 ? (
                                <span className="text-amber-700">
                                  {formatINR(row.offLedgerMemoAmount)} memo
                                  {row.offLedgerMemoDueDate ? ` (${row.offLedgerMemoDueDate})` : ''}
                                </span>
                              ) : (
                                <span className="text-slate-500">Confirmed</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                          <td className="py-2.5 px-3" colSpan={4}>Total Confirmed On-Ledger</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-signal-violet">
                            {formatINR(interestAccrual.totalDebtorInterestOwed)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-signal-rose">
                            {formatINR(interestAccrual.totalCreditorInterestOwed)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                            {interestAccrual.offLedgerMemoTotal > 0 ? `${formatINR(interestAccrual.offLedgerMemoTotal)} off-ledger` : '—'}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                      <th className="py-2.5 px-3 text-left font-medium">Month</th>
                      <th className="py-2.5 px-3 text-right font-medium">Debtor Accrued</th>
                      <th className="py-2.5 px-3 text-right font-medium">Debtor Settled</th>
                      <th className="py-2.5 px-3 text-right font-medium">Creditor Accrued</th>
                      <th className="py-2.5 px-3 text-right font-medium">Creditor Paid</th>
                      <th className="py-2.5 px-3 text-right font-medium">Cum. Receivable</th>
                      <th className="py-2.5 px-3 text-right font-medium">Cum. Payable</th>
                      <th className="py-2.5 px-3 text-right font-medium">Net Cumulative</th>
                      <th className="py-2.5 px-3 text-right font-medium">Off-Ledger Memos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {interestAccrual.byMonth.map((row) => (
                      <tr key={row.month}>
                        <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                          {row.label}
                          {!row.hasJournalActivity && (
                            <span className="ml-1.5 text-amber-700 font-normal">· Upcoming</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-signal-violet whitespace-nowrap">
                          {row.debtorAccrued > 0 ? formatINR(row.debtorAccrued) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {row.debtorSettled > 0 ? formatINR(row.debtorSettled) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-signal-rose whitespace-nowrap">
                          {row.creditorAccrued > 0 ? formatINR(row.creditorAccrued) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {row.creditorSettled > 0 ? formatINR(row.creditorSettled) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-signal-violet whitespace-nowrap">
                          {formatINR(row.runningDebtorInterest)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-signal-rose whitespace-nowrap">
                          {formatINR(row.runningCreditorInterest)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            row.netCumulativeInterest > 0
                              ? 'text-signal-violet'
                              : row.netCumulativeInterest < 0
                                ? 'text-signal-rose'
                                : 'text-slate-900'
                          }`}
                        >
                          {formatINR(row.netCumulativeInterest)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                          {row.scheduledMemoAmount > 0
                            ? `${formatINR(row.scheduledMemoAmount)} (${row.scheduledMemoCount})`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TiltCard>
        );
      })()}

      {/* Rankings row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <TiltCard as="section" delay={0.04} maxTilt={2} className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Top Debtors (Principal Receivable)
              {allActiveDebtors.length > 8 && !showAllDebtors && (
                <span className="ml-2 text-xs font-normal text-slate-500">
                  Top 8 of {allActiveDebtors.length}
                </span>
              )}
            </h3>
            {allActiveDebtors.length > 8 && (
              <button
                type="button"
                onClick={() => setShowAllDebtors((v) => !v)}
                className="min-h-[32px] rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 print:hidden cursor-pointer"
              >
                {showAllDebtors ? 'Show top 8' : `Show all (${allActiveDebtors.length})`}
              </button>
            )}
          </div>
          <div className="space-y-2.5">
            {debtors.map((d) => (
              <div key={d.partyCode}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-800">
                    {d.canonicalName}
                    {d.alert ? <span className="text-red-700 font-medium"> · {d.alert}</span> : ''}
                  </span>
                  <span className="font-mono tabular-nums text-slate-900"><AnimatedINR value={d.principalReceivable} /></span>
                </div>
                <div className="h-2 rounded bg-slate-100 overflow-hidden">
                  <div className="h-full bg-signal-accent transition-[width] duration-500 ease-out" style={{ width: `${(d.principalReceivable / maxDebtor) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </TiltCard>

        <TiltCard as="section" delay={0.08} maxTilt={2} className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Creditors (Principal Payable)</h3>
          <div className="space-y-2.5">
            {creditors.map((c) => (
              <div key={c.partyCode}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-800">{c.canonicalName}</span>
                  <span className="font-mono tabular-nums text-signal-rose"><AnimatedINR value={c.principalPayable} /></span>
                </div>
                <div className="h-2 rounded bg-slate-100 overflow-hidden">
                  <div className="h-full bg-signal-rose transition-[width] duration-500 ease-out" style={{ width: `${(c.principalPayable / maxCreditor) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100">
            <h4 className="text-xs font-semibold text-slate-700 mb-2">Interest & Expense Summary</h4>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <div className="text-slate-500">Fresh Int. Income</div>
                <div className="font-mono tabular-nums font-medium text-signal-violet mt-0.5">
                  <AnimatedINR value={b.interestIncome} />
                </div>
              </div>
              <div>
                <div className="text-slate-500">Interest Expense</div>
                <div className="font-mono tabular-nums font-medium text-signal-rose mt-0.5">
                  <AnimatedINR value={b.interestExpense} />
                </div>
              </div>
              <div>
                <div className="text-slate-500">Total Expenses</div>
                <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                  <AnimatedINR value={b.totalExpenses} />
                </div>
              </div>
            </div>
          </div>
        </TiltCard>
      </div>

      {/* Explicit classification table */}
      <TiltCard as="section" delay={0.06} maxTilt={1.4} className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Classification Breakdown (Never Mixed)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 text-left font-medium">Bucket</th>
                <th className="py-2 text-left font-medium">Included in Net?</th>
                <th className="py-2 text-right font-medium">Amount / Count</th>
                <th className="py-2 text-left font-medium pl-4">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-2.5 font-medium text-slate-900">Confirmed</td>
                <td className="py-2.5 text-signal-accent font-medium">Yes</td>
                <td className="py-2.5 text-right font-mono tabular-nums">{formatINR(b.netInclConfirmedInterest)}</td>
                <td className="py-2.5 pl-4 text-slate-500">Derived strictly from posted Journal rows</td>
              </tr>
              <tr>
                <td className="py-2.5 font-medium text-slate-900">Pending Transfers (H)</td>
                <td className="py-2.5 text-slate-600">No</td>
                <td className="py-2.5 text-right font-mono tabular-nums">{pendingCount} open</td>
                <td className="py-2.5 pl-4 text-slate-500">Zero balance effect until finalised</td>
              </tr>
              <tr>
                <td className="py-2.5 font-medium text-slate-900">TBD Interest</td>
                <td className={b.tbdInterestParties.length > 0 ? 'py-2.5 text-amber-700' : 'py-2.5 text-signal-accent font-medium'}>
                  {b.tbdInterestParties.length > 0 ? 'No (₹0 confirmed)' : 'Resolved'}
                </td>
                <td className="py-2.5 text-right font-mono tabular-nums">
                  {b.tbdInterestParties.length > 0 ? 'TBD' : '0 open'}
                </td>
                <td className="py-2.5 pl-4 text-slate-500">
                  {b.tbdInterestParties.length > 0
                    ? `${b.tbdInterestParties.join(', ')} pending interest unresolved`
                    : 'All party pending interest confirmed'}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 font-medium text-slate-900">Memo / Off-Ledger</td>
                <td className="py-2.5 text-slate-600">No</td>
                <td className="py-2.5 text-right font-mono tabular-nums">{formatINR(memoTotal)}</td>
                <td className="py-2.5 pl-4 text-slate-500">
                  {activeMemos.length > 0
                    ? activeMemos.map((m) => `${m.party} ${formatINR(m.amount)}`).join(' · ')
                    : 'All memos promoted to ledger'}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 font-medium text-slate-900">Unresolved Reconciliation</td>
                <td className="py-2.5 text-slate-600">No</td>
                <td className="py-2.5 text-right font-mono tabular-nums">{unresolvedCount} open</td>
                <td className="py-2.5 pl-4 text-slate-500">{resolvedCount} resolved historically; zero auto-plugs</td>
              </tr>
            </tbody>
          </table>
        </div>
      </TiltCard>

      {/* Date-range filtered Transactions & Journal view */}
      <TiltCard as="section" delay={0.08} maxTilt={1.1} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Transactions & Journal</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Filter vouchers and immutable journal lines by date without altering global ledger balances.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setLedgerView('vouchers')}
                className={`min-h-[30px] px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  ledgerView === 'vouchers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Transactions ({filteredVouchers.length})
              </button>
              <button
                type="button"
                onClick={() => setLedgerView('journal')}
                className={`min-h-[30px] px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  ledgerView === 'journal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Journal ({filteredJournal.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                const suffix = dateRange.from || dateRange.to ? `_${dateRange.from || 'start'}_to_${dateRange.to || 'end'}` : '';
                if (ledgerView === 'vouchers') {
                  downloadText(
                    `RTA_by_KARM_Vouchers${suffix}.csv`,
                    exportSheetCsv(filteredVouchers.map((v) => ({ ...v }))),
                  );
                } else {
                  downloadText(
                    `RTA_by_KARM_Journal${suffix}.csv`,
                    exportSheetCsv(filteredJournal.map((j) => ({ ...j }))),
                  );
                }
              }}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Filtered
            </button>
            <button
              type="button"
              onClick={() => {
                const snap = createBackupSnapshot(state);
                downloadText(
                  `RTA_by_KARM_Backup_${state.controls.openingDate}.json`,
                  JSON.stringify(snap, null, 2),
                  'application/json;charset=utf-8',
                );
              }}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              JSON Backup
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1 pb-3 border-b border-slate-100">
          <DateRangeFilter
            range={dateRange}
            onChange={setDateRange}
            anchorDate={state.controls.openingDate}
            idPrefix="dash-ledger"
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
            <span>DR <strong className="text-slate-900">{formatINR(periodJournalSummary.totalDebit)}</strong></span>
            <span>CR <strong className="text-slate-900">{formatINR(periodJournalSummary.totalCredit)}</strong></span>
            <span className={periodJournalSummary.isBalanced ? 'text-signal-accent font-semibold' : 'text-signal-rose font-semibold'}>
              {periodJournalSummary.isBalanced ? 'Balanced' : 'Mismatch'}
            </span>
          </div>
        </div>

        {ledgerView === 'vouchers' ? (
          filteredVouchers.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No transactions match this date range.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-3 text-left font-medium">Voucher ID</th>
                    <th className="py-2 px-3 text-left font-medium">Date</th>
                    <th className="py-2 px-3 text-left font-medium">Mode</th>
                    <th className="py-2 px-3 text-right font-medium">Amount</th>
                    <th className="py-2 px-3 text-right font-medium">Net Change</th>
                    <th className="py-2 pl-3 text-left font-medium">Status / Remark</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredVouchers.map((v) => (
                    <tr key={v.voucherId}>
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-900 whitespace-nowrap">{v.voucherId}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-500 whitespace-nowrap">{v.date}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-700">{v.mode}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">{formatINR(v.totalAmount)}</td>
                      <td className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${v.netChange < 0 ? 'text-signal-rose' : v.netChange > 0 ? 'text-signal-cyan' : 'text-slate-500'}`}>
                        {v.netChange === 0 ? '₹0' : formatINR(v.netChange)}
                      </td>
                      <td className="py-2.5 pl-3 text-xs text-slate-700">
                        <span className="font-medium">{v.status}</span> · {v.aiRemark || v.userRemark}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredJournal.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            No journal lines match this date range.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 text-left font-medium">Date</th>
                  <th className="py-2 px-3 text-left font-medium">Line ID</th>
                  <th className="py-2 px-3 text-left font-medium">Voucher</th>
                  <th className="py-2 px-3 text-left font-medium">Account</th>
                  <th className="py-2 px-3 text-right font-medium">Debit</th>
                  <th className="py-2 px-3 text-right font-medium">Credit</th>
                  <th className="py-2 pl-3 text-left font-medium">Remark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredJournal.map((l) => (
                  <tr key={l.journalLineId}>
                    <td className="py-2 pr-3 font-mono text-slate-500 whitespace-nowrap">{l.date}</td>
                    <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{l.journalLineId}</td>
                    <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">{l.voucherId}</td>
                    <td className="py-2 px-3 text-slate-900">{l.accountName}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">{l.debit > 0 ? formatINR(l.debit) : '—'}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">{l.credit > 0 ? formatINR(l.credit) : '—'}</td>
                    <td className="py-2 pl-3 text-slate-600">{l.remark}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </TiltCard>
    </div>
  );
}
