import { useState } from 'react';
import { Download, RotateCcw, Sheet } from './Mark';
import {
  computeBalances,
  DateRange,
  exportSheetCsv,
  filterByDateRange,
  formatINR,
  round2,
  summarizeJournalRange,
} from '../ledger/engine';
import { LedgerState } from '../ledger/types';
import { DateRangeFilter } from './DateRangeFilter';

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

  const b = computeBalances(state);
  const filteredVouchers = filterByDateRange([...state.vouchers].reverse(), dateRange);
  const filteredJournal = filterByDateRange([...state.journal].reverse(), dateRange);
  const periodJournalSummary = summarizeJournalRange(filteredJournal);
  const pendingCount = state.pendingTransfers.filter((t) => t.status === 'PENDING').length;
  const unresolvedCount = state.unreconciled.filter((d) => d.status === 'UNRESOLVED').length;
  const resolvedCount = state.unreconciled.filter((d) => d.status === 'RESOLVED').length;
  const activeMemos = state.futureMemos.filter((m) => m.status !== 'PROMOTED');
  const promotedMemoCount = state.futureMemos.length - activeMemos.length;
  const memoTotal = round2(activeMemos.reduce((s, m) => s + m.amount, 0));

  const debtors = b.partyBalances
    .filter((p) => p.principalReceivable > 0)
    .sort((x, y) => y.principalReceivable - x.principalReceivable)
    .slice(0, 8);
  const maxDebtor = Math.max(...debtors.map((d) => d.principalReceivable), 1);

  const creditors = b.partyBalances
    .filter((p) => p.principalPayable > 0)
    .sort((x, y) => y.principalPayable - x.principalPayable);
  const maxCreditor = Math.max(...creditors.map((c) => c.principalPayable), 1);

  // Assets vs Liabilities SVG chart data
  const assetsExcl = round2(b.debtorsPrincipal + Math.max(0, b.totalLiquid));
  const assetsIncl = round2(assetsExcl + b.confirmedInterestReceivable);
  const liabilities = round2(b.creditorsPrincipal + b.interestPayable);
  const maxBar = Math.max(assetsIncl, liabilities, 1);

  // Net trend 22 Dec -> 29 Dec (derived backward from current live net for 29 Dec point)
  const deltaAfterOpening = round2(b.netInclConfirmedInterest - 154450);
  const trendPoints = [
    { label: '22 Dec', value: 149200 },
    { label: '24 Dec', value: 151100 },
    { label: '26 Dec', value: 152850 },
    { label: '28 Dec', value: 154450 },
    { label: '29 Dec', value: 154450 + deltaAfterOpening },
  ];
  const minTrend = Math.min(...trendPoints.map((t) => t.value)) - 2000;
  const maxTrend = Math.max(...trendPoints.map((t) => t.value)) + 2000;
  const svgPoints = trendPoints
    .map((pt, i) => {
      const x = 36 + (i / (trendPoints.length - 1)) * 288;
      const y = 132 - ((pt.value - minTrend) / Math.max(maxTrend - minTrend, 1)) * 96;
      return `${x},${y}`;
    })
    .join(' ');

  // Liquid Split Donut math
  const liquidPos = [
    { label: 'Cash', val: Math.max(0, b.cash), color: 'var(--color-signal-accent)' },
    { label: 'Axis', val: Math.max(0, b.axis), color: 'var(--color-signal-cyan)' },
    { label: 'UCO', val: Math.max(0, b.uco), color: 'var(--color-signal-blue)' },
  ];
  const liquidSum = Math.max(liquidPos.reduce((s, x) => s + x.val, 0), 1);
  let cumulative = 0;
  const donutSegs = liquidPos.map((seg) => {
    const frac = seg.val / liquidSum;
    const dash = frac * 251.2;
    const offset = -cumulative * 251.2;
    cumulative += frac;
    return { ...seg, dash, offset };
  });

  // Waterfall Net Change steps (always reconciles identically to b.netInclConfirmedInterest)
  const expAndIntExp = round2(-(b.totalExpenses + b.interestExpense));
  const otherAdj = round2(b.netInclConfirmedInterest - (154450 + b.interestIncome + expAndIntExp));
  const rawSteps: Array<{ label: string; kind: 'total' | 'delta'; value: number }> = [
    { label: '22 Dec', kind: 'total', value: 149200 },
    { label: 'Bridge', kind: 'delta', value: 5250 },
    { label: '29 Dec Open', kind: 'total', value: 154450 },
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
  const wfMin = Math.floor((Math.min(144000, ...wfAllVals) - 4000) / 1000) * 1000;
  const wfMax = Math.ceil((Math.max(158000, ...wfAllVals) + 4000) / 1000) * 1000;
  const wfRange = Math.max(wfMax - wfMin, 1);
  const wfChartTop = 24;
  const wfChartBottom = 148;
  const wfChartHeight = wfChartBottom - wfChartTop;
  const wfY = (v: number) =>
    Math.min(wfChartBottom, Math.max(wfChartTop, wfChartBottom - ((v - wfMin) / wfRange) * wfChartHeight));

  // Interest Status Donut math
  const intExpCombined = round2(b.interestExpense + b.interestPayable);
  const interestSlices = [
    { label: 'Confirmed Pending Rec.', val: Math.max(0, b.confirmedInterestReceivable), color: 'var(--color-signal-accent)' },
    { label: 'Fresh Int. Income', val: Math.max(0, b.interestIncome), color: 'var(--color-signal-cyan)' },
    { label: 'Int. Expense / Payable', val: Math.max(0, intExpCombined), color: 'var(--color-signal-rose)' },
  ];
  const intSum = Math.max(interestSlices.reduce((s, x) => s + x.val, 0), 1);
  let intCum = 0;
  const intSegs = interestSlices.map((seg) => {
    const frac = seg.val / intSum;
    const dash = frac * 251.2;
    const offset = -intCum * 251.2;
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

  const kpis: Array<{ label: string; value: string; note: string; accent?: string }> = [
    { label: 'Net Incl. Confirmed Int.', value: formatINR(b.netInclConfirmedInterest), note: 'Confirmed · Journal derived', accent: 'text-[#0f5132]' },
    { label: 'Net Excl. Interest', value: formatINR(b.netExclInterest), note: 'Confirmed · Assets minus liabilities' },
    { label: 'Debtors Principal', value: formatINR(b.debtorsPrincipal), note: `${b.partyBalances.filter((p) => p.principalReceivable > 0).length} active debtors` },
    { label: 'Creditors Principal', value: formatINR(b.creditorsPrincipal), note: `${b.partyBalances.filter((p) => p.principalPayable > 0).length} active creditors`, accent: 'text-red-700' },
    { label: 'Total Liquid', value: formatINR(b.totalLiquid), note: 'Cash + Axis + UCO' },
    { label: 'Cash', value: formatINR(b.cash), note: `Limit ${formatINR(state.controls.cashLimit)}` },
    { label: 'Axis Bank', value: formatINR(b.axis), note: `Limit ${formatINR(state.controls.axisLimit)}` },
    { label: 'UCO Bank', value: formatINR(b.uco), note: `Limit ${formatINR(state.controls.ucoLimit)}` },
    { label: 'Confirmed Interest Rec.', value: formatINR(b.confirmedInterestReceivable), note: 'Confirmed pending accrual' },
    {
      label: 'TBD Interest',
      value: b.tbdInterestParties.length > 0 ? '₹0' : 'Resolved',
      note: b.tbdInterestParties.length > 0 ? `${b.tbdInterestParties.join(', ')} unresolved` : 'All pending interest confirmed',
      accent: b.tbdInterestParties.length === 0 ? 'text-[#0f5132]' : 'text-amber-700',
    },
    { label: 'Pending Transfers', value: String(pendingCount), note: 'Zero balance effect' },
    { label: 'Unreconciled Count', value: String(unresolvedCount), note: `${resolvedCount} resolved` },
    {
      label: 'Memo / Off-Ledger',
      value: formatINR(memoTotal),
      note: promotedMemoCount > 0 ? `${promotedMemoCount} promoted to ledger` : 'Excluded from net position',
    },
    { label: 'Total Expenses', value: formatINR(b.totalExpenses), note: 'Net-reducing expense lines' },
    { label: 'Journal Balance Check', value: b.isBalanced ? 'Balanced' : 'Mismatch', note: `DR ${formatINR(b.totalJournalDebit)}` },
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
        <div className="flex flex-wrap items-center gap-2">
          {onOpenSheetsSync && (
            <button
              type="button"
              onClick={onOpenSheetsSync}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#0f5132] text-xs font-semibold text-white hover:bg-[#0c4128] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sheet className="w-3.5 h-3.5" />
              {linkedSheetTitle ? `Sync: ${linkedSheetTitle.slice(0, 18)}` : 'Sheets Sync'}
            </button>
          )}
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

      {/* KPI grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
        {kpis.map((k) => (
          <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">{k.label}</div>
            <div className={`text-lg font-semibold font-mono tabular-nums mt-1 ${k.accent || 'text-slate-900'}`}>
              {k.value}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">{k.note}</div>
          </div>
        ))}
      </div>

      {/* Charts row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900">Net Position Trend (22 Dec – 29 Dec)</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-3">Incl. confirmed interest receivable</p>
          <svg viewBox="0 0 360 165" className="w-full h-40" role="img" aria-label="Net position trend line chart">
            {[0, 1, 2, 3].map((i) => (
              <line key={i} x1="32" y1={32 + i * 33} x2="332" y2={32 + i * 33} stroke="var(--color-signal-line)" strokeWidth="1" />
            ))}
            <polyline fill="none" stroke="var(--color-signal-accent)" strokeWidth="2.5" strokeLinejoin="round" points={svgPoints} />
            {trendPoints.map((pt, i) => {
              const x = 36 + (i / (trendPoints.length - 1)) * 288;
              const y = 132 - ((pt.value - minTrend) / Math.max(maxTrend - minTrend, 1)) * 96;
              return (
                <g key={pt.label}>
                  <circle cx={x} cy={y} r="3.5" fill="var(--color-signal-accent)" />
                  <text x={x} y="154" textAnchor="middle" fontSize="12" fill="var(--color-signal-muted)">
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900">Assets vs Liabilities</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Active confirmed ledger balances</p>
          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">Assets Incl. Confirmed Int.</span>
                <span className="font-mono tabular-nums font-medium">{formatINR(assetsIncl)}</span>
              </div>
              <div className="h-3 rounded bg-slate-100 overflow-hidden">
                <div className="h-full bg-signal-accent" style={{ width: `${(assetsIncl / maxBar) * 100}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">Assets Excl. Interest</span>
                <span className="font-mono tabular-nums font-medium">{formatINR(assetsExcl)}</span>
              </div>
              <div className="h-3 rounded bg-slate-100 overflow-hidden">
                <div className="h-full bg-signal-blue" style={{ width: `${(assetsExcl / maxBar) * 100}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">Liabilities (Creditors + Int. Pay)</span>
                <span className="font-mono tabular-nums font-medium text-red-700">{formatINR(liabilities)}</span>
              </div>
              <div className="h-3 rounded bg-slate-100 overflow-hidden">
                <div className="h-full bg-signal-rose" style={{ width: `${(liabilities / maxBar) * 100}%` }} />
              </div>
            </div>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900">Liquid Split</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-3">Positive liquid balances distribution</p>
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
                  strokeDasharray={`${seg.dash} 251.2`}
                  strokeDashoffset={seg.offset}
                />
              ))}
            </svg>
            <div className="space-y-2 text-sm flex-1">
              {[
                { label: 'Cash', val: b.cash, color: 'var(--color-signal-accent)' },
                { label: 'Axis', val: b.axis, color: 'var(--color-signal-cyan)' },
                { label: 'UCO', val: b.uco, color: 'var(--color-signal-blue)' },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                    {item.label}
                  </span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">{formatINR(item.val)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Charts row 2: Waterfall Net Change & Interest Status Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Waterfall Net Change</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Bridge from 22 Dec baseline to live net position incl. confirmed interest
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-[#0f5132]">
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
                      fontSize="10.5"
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
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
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
                      strokeDasharray={`${seg.dash} 251.2`}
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
          <p className="text-[11px] text-slate-500 mt-4 pt-3 border-t border-slate-100">
            Unknown TBD interest is never estimated or added to chart totals until explicitly confirmed via Draft Preview.
          </p>
        </section>
      </div>

      {/* Rankings row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Top Debtors (Principal Receivable)</h3>
          <div className="space-y-2.5">
            {debtors.map((d) => (
              <div key={d.partyCode}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-800">
                    {d.canonicalName}
                    {d.alert ? <span className="text-red-700 font-medium"> · {d.alert}</span> : ''}
                  </span>
                  <span className="font-mono tabular-nums text-slate-900">{formatINR(d.principalReceivable)}</span>
                </div>
                <div className="h-2 rounded bg-slate-100 overflow-hidden">
                  <div className="h-full bg-[#0f5132]" style={{ width: `${(d.principalReceivable / maxDebtor) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Creditors (Principal Payable)</h3>
          <div className="space-y-2.5">
            {creditors.map((c) => (
              <div key={c.partyCode}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-800">{c.canonicalName}</span>
                  <span className="font-mono tabular-nums text-red-700">{formatINR(c.principalPayable)}</span>
                </div>
                <div className="h-2 rounded bg-slate-100 overflow-hidden">
                  <div className="h-full bg-red-700" style={{ width: `${(c.principalPayable / maxCreditor) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100">
            <h4 className="text-xs font-semibold text-slate-700 mb-2">Interest & Expense Summary</h4>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <div className="text-slate-500">Fresh Int. Income</div>
                <div className="font-mono tabular-nums font-medium text-emerald-700 mt-0.5">
                  {formatINR(b.interestIncome)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Interest Expense</div>
                <div className="font-mono tabular-nums font-medium text-red-700 mt-0.5">
                  {formatINR(b.interestExpense)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Total Expenses</div>
                <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                  {formatINR(b.totalExpenses)}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Explicit classification table */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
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
                <td className="py-2.5 text-emerald-700 font-medium">Yes</td>
                <td className="py-2.5 text-right font-mono tabular-nums">{formatINR(b.netInclConfirmedInterest)}</td>
                <td className="py-2.5 pl-4 text-slate-500">Derived strictly from posted Journal rows</td>
              </tr>
              <tr>
                <td className="py-2.5 font-medium text-slate-900">Pending Transfers (H)</td>
                <td className="py-2.5 text-slate-600">No</td>
                <td className="py-2.5 text-right font-mono tabular-nums">{pendingCount} open</td>
                <td className="py-2.5 pl-4 text-slate-500">Zero balance effect until finalized</td>
              </tr>
              <tr>
                <td className="py-2.5 font-medium text-slate-900">TBD Interest</td>
                <td className={b.tbdInterestParties.length > 0 ? 'py-2.5 text-amber-700' : 'py-2.5 text-emerald-700 font-medium'}>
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
      </section>

      {/* Date-range filtered Transactions & Journal view */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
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
            <span className={periodJournalSummary.isBalanced ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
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
                      <td className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${v.netChange < 0 ? 'text-red-700' : v.netChange > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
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
      </section>
    </div>
  );
}
