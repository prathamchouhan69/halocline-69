import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildDashboardAnalytics,
  type AgingBucket,
  type PartyRankItem,
} from '../ledger/analytics';
import {
  formatINR,
  getDateRangePreset,
  type DateRange,
  type DateRangePreset,
} from '../ledger/engine';
import { getEffectiveTodayIso } from '../ledger/reminders';
import type { LedgerBalances, LedgerState, LiquidAccountCode } from '../ledger/types';
import type { AppLang } from '../theme/ThemeProvider';
import { DebtorsCarousel } from './DebtorsCarousel';
import { DottedDonut } from './DottedDonut';
import { Mark } from './Mark';
import { AnimatedCount, AnimatedINR } from './ui';
import { StatusDot, TiltCard, useTiltMotion, type StatusTone } from './ui/MotionPrimitives';

const cardClass = 'rounded-2xl border border-signal-line bg-signal-panel';
const tabBase =
  'inline-flex min-h-9 items-center justify-center rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors';
const tabActive = 'bg-signal-accent text-signal-action';
const tabIdle = 'text-signal-muted hover:bg-signal-raised hover:text-signal-ink';

const KPI_ORDER_KEY = 'rta_overview_kpi_order_v1';
const LEGACY_KPI_ORDER_KEY = 'neel_overview_kpi_order_v1';
type KpiId = 'inflow' | 'outflow' | 'netpl' | 'pending';
const DEFAULT_KPI_ORDER: KpiId[] = ['inflow', 'outflow', 'netpl', 'pending'];

const ACCOUNT_COLOURS: Record<LiquidAccountCode, string> = {
  CASH: 'var(--color-signal-cyan)',
  UCO: 'var(--color-signal-blue)',
  AXIS: 'var(--color-signal-amber)',
};

const EXPENSE_PALETTE = [
  'var(--color-signal-copper)',
  'var(--color-signal-amber)',
  'var(--color-signal-violet)',
  'var(--color-signal-rose)',
  'var(--color-signal-brass)',
  'var(--color-signal-cyan)',
];

const AGING_COLOURS: Record<AgingBucket['key'], string> = {
  overdue: 'var(--color-signal-rose)',
  today: 'var(--color-signal-amber)',
  week: 'var(--color-signal-accent)',
  month: 'var(--color-signal-violet)',
  later: 'var(--color-signal-cyan)',
  tbd: 'var(--color-signal-copper)',
};

const AGING_TONES: Record<AgingBucket['key'], StatusTone> = {
  overdue: 'error',
  today: 'warning',
  week: 'active',
  month: 'interest',
  later: 'liquid',
  tbd: 'copper',
};

interface KpiCardDescriptor {
  label: string;
  tone: StatusTone;
  value: ReactNode;
  valueClass: string;
  sub: string;
  onClick: () => void;
}

function DraggableKpiCard({
  card,
  index,
  total,
  isDragging,
  onDragStart,
  onDragEnd,
  onDrop,
  onMove,
}: {
  card: KpiCardDescriptor;
  index: number;
  total: number;
  isDragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDrop: () => void;
  onMove: (delta: -1 | 1) => void;
}) {
  const {
    ref,
    reduced,
    canTilt,
    sheen,
    smoothGlowOpacity,
    tiltStyle,
    handlePointerMove,
    handlePointerLeave,
  } = useTiltMotion<HTMLDivElement>(4.2, !isDragging);

  return (
    <motion.div
      ref={ref}
      layout
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={tiltStyle}
      initial={reduced ? false : { opacity: 0, y: 12, scale: 0.985 }}
      whileInView={reduced ? undefined : { opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 'some' }}
      transition={{ duration: 0.34, delay: 0.03 + index * 0.04, ease: [0.16, 1, 0.3, 1] }}
      className={`group relative min-w-0 overflow-hidden rounded-xl border bg-signal-base/65 p-3.5 transition-colors hover:bg-signal-raised will-change-transform ${
        isDragging ? 'border-signal-accent opacity-70' : 'border-signal-line/80'
      }`}
    >
      <div className="relative z-10 flex items-start justify-between gap-1">
        <button
          type="button"
          onClick={card.onClick}
          className="min-w-0 flex-1 text-left cursor-pointer"
        >
          <StatusDot tone={card.tone} label={card.label} className="text-xs font-semibold text-signal-muted" />
          <span className={`mt-1 block font-mono text-base font-semibold tabular-nums sm:text-lg ${card.valueClass}`}>
            {card.value}
          </span>
          <span className="mt-0.5 block truncate text-xs text-signal-muted">
            {card.sub}
          </span>
        </button>
        <div className="flex shrink-0 flex-col gap-0.5 opacity-75 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <button
            type="button"
            onClick={() => onMove(-1)}
            disabled={index === 0}
            aria-label={`Move ${card.label} left`}
            className="grid size-7 place-items-center rounded-md text-signal-muted hover:bg-signal-panel hover:text-signal-ink disabled:opacity-25 cursor-pointer"
          >
            <Mark name="chevron" className="size-3.5 rotate-180" />
          </button>
          <button
            type="button"
            onClick={() => onMove(1)}
            disabled={index === total - 1}
            aria-label={`Move ${card.label} right`}
            className="grid size-7 place-items-center rounded-md text-signal-muted hover:bg-signal-panel hover:text-signal-ink disabled:opacity-25 cursor-pointer"
          >
            <Mark name="chevron" className="size-3.5" />
          </button>
        </div>
      </div>
      {canTilt && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
          style={{ background: sheen, opacity: smoothGlowOpacity }}
        />
      )}
    </motion.div>
  );
}

function compactINR(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(abs % 100000 === 0 ? 0 : 1)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

interface TooltipPayloadEntry {
  name?: string;
  value?: number;
  color?: string;
  payload?: Record<string, unknown>;
}

function SignalTooltip({
  active,
  payload,
  label,
  extraLine,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  extraLine?: (row: Record<string, unknown>) => string | null;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const raw = payload[0]?.payload;
  const extra = raw && extraLine ? extraLine(raw) : null;
  return (
    <div className="min-w-[168px] rounded-xl border border-signal-line bg-signal-base/95 px-3 py-2.5 text-xs shadow-lg">
      {label && <p className="mb-1.5 font-semibold text-signal-ink">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-signal-muted">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color || 'var(--color-signal-accent)' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-mono font-semibold tabular-nums text-signal-ink">
              {typeof entry.value === 'number' ? formatINR(entry.value) : String(entry.value ?? '')}
            </span>
          </div>
        ))}
      </div>
      {extra && <p className="mt-1.5 border-t border-signal-line pt-1.5 text-xs text-signal-muted">{extra}</p>}
    </div>
  );
}

function ChartFrame({
  height,
  mounted,
  label,
  children,
}: {
  height: number;
  mounted: boolean;
  label: string;
  children: React.ReactElement;
}) {
  return (
    <div role="img" aria-label={label} className="w-full min-w-0" style={{ height }}>
      {mounted ? (
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      ) : (
        <div
          className="grid h-full w-full place-items-center rounded-xl border border-dashed border-signal-line/60 bg-signal-raised/30 text-xs text-signal-muted"
          aria-hidden="true"
        >
          {label}
        </div>
      )}
    </div>
  );
}

const PRESETS: { key: DateRangePreset; en: string; hi: string }[] = [
  { key: 'all', en: 'All', hi: 'सभी' },
  { key: 'today', en: 'Today', hi: 'आज' },
  { key: '7d', en: '7D', hi: '7 दिन' },
  { key: '30d', en: '30D', hi: '30 दिन' },
  { key: 'month', en: 'This Month', hi: 'यह महीना' },
];

type Props = {
  state: LedgerState;
  balances: LedgerBalances;
  lang?: AppLang;
  openEntry: () => void;
  openParties: () => void;
  openMemos: () => void;
  openReports: () => void;
  openRules: () => void;
  onOpenReminders?: () => void;
};

export function OverviewCharts({
  state,
  balances,
  lang = 'en',
  openEntry,
  openParties,
  openMemos,
  openReports,
  openRules,
  onOpenReminders,
}: Props) {
  const hi = lang === 'hi';
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const anchorDate = getEffectiveTodayIso(state.controls.openingDate);
  const [preset, setPreset] = useState<DateRangePreset>('all');
  const [range, setRange] = useState<DateRange>({ from: '', to: '' });
  const [accountFilter, setAccountFilter] = useState<LiquidAccountCode | null>(null);
  const [selectedParty, setSelectedParty] = useState<PartyRankItem | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedAgingKey, setSelectedAgingKey] = useState<AgingBucket['key'] | null>(null);

  const [trendTab, setTrendTab] = useState<'net' | 'cashflow' | 'accounts'>('net');
  const [partyTab, setPartyTab] = useState<'debtors' | 'creditors'>('debtors');
  const [partyView, setPartyView] = useState<'chart' | 'carousel'>('chart');
  const [expenseTab, setExpenseTab] = useState<'categories' | 'monthly'>('categories');
  const [agingView, setAgingView] = useState<'donut' | 'bars'>('donut');

  // Video 07: Rearrangeable KPI cards (drag + keyboard move + localStorage persistence)
  const [kpiOrder, setKpiOrder] = useState<KpiId[]>(() => {
    if (typeof window === 'undefined') return DEFAULT_KPI_ORDER;
    try {
      const raw = window.localStorage.getItem(KPI_ORDER_KEY) || window.localStorage.getItem(LEGACY_KPI_ORDER_KEY);
      const saved = JSON.parse(raw || 'null');
      if (Array.isArray(saved) && saved.length === 4 && DEFAULT_KPI_ORDER.every((id) => saved.includes(id))) {
        return saved as KpiId[];
      }
    } catch {
      // Ignore corrupt storage
    }
    return DEFAULT_KPI_ORDER;
  });
  const [draggedKpi, setDraggedKpi] = useState<KpiId | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(KPI_ORDER_KEY, JSON.stringify(kpiOrder));
    } catch {
      // Ignore quota errors
    }
  }, [kpiOrder]);

  const moveKpi = (id: KpiId, delta: -1 | 1) => {
    setKpiOrder((prev) => {
      const idx = prev.indexOf(id);
      const next = idx + delta;
      if (idx < 0 || next < 0 || next >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(next, 0, item);
      return copy;
    });
  };

  const dropKpiOn = (targetId: KpiId) => {
    if (!draggedKpi || draggedKpi === targetId) return;
    setKpiOrder((prev) => {
      const fromIdx = prev.indexOf(draggedKpi);
      const toIdx = prev.indexOf(targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const copy = [...prev];
      const [item] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, item);
      return copy;
    });
    setDraggedKpi(null);
  };

  const isDefaultOrder = kpiOrder.every((id, i) => id === DEFAULT_KPI_ORDER[i]);

  const analytics = useMemo(
    () => buildDashboardAnalytics(state, balances, range, anchorDate, accountFilter),
    [state, balances, range, anchorDate, accountFilter],
  );

  const handlePreset = (next: DateRangePreset) => {
    setPreset(next);
    setRange(getDateRangePreset(next, anchorDate));
  };

  const handleCustomDate = (key: 'from' | 'to', value: string) => {
    setPreset('all');
    setRange((prev) => ({ ...prev, [key]: value }));
  };

  const clearAllFilters = () => {
    setPreset('all');
    setRange({ from: '', to: '' });
    setAccountFilter(null);
    setSelectedParty(null);
    setSelectedCategory(null);
    setSelectedAgingKey(null);
  };

  const toggleAccount = (code: LiquidAccountCode) => {
    setAccountFilter((prev) => (prev === code ? null : code));
  };

  const hasAnyCrossFilter = Boolean(
    accountFilter || selectedParty || selectedCategory || selectedAgingKey || range.from || range.to,
  );
  const rankingData =
    partyTab === 'debtors' ? analytics.debtorsRanking.slice(0, 8) : analytics.creditorsRanking.slice(0, 8);
  const periodLabel =
    range.from || range.to
      ? `${range.from || 'Start'} → ${range.to || 'Latest'}`
      : hi ? 'सभी तिथियां' : 'All dates';

  const accountName = (code: LiquidAccountCode) =>
    code === 'CASH' ? 'Cash in hand' : code === 'UCO' ? 'UCO Bank' : 'Axis Bank';

  const tickStyle = { fill: 'var(--color-signal-muted)', fontSize: 12, fontFamily: 'var(--font-mono)' };
  const gridStroke = 'var(--color-signal-line)';

  const openAgingBucket = (key: AgingBucket['key']) => {
    if (key === 'tbd') openParties();
    else if (key === 'today' && state.pendingTransfers.some((t) => t.status === 'PENDING')) openRules();
    else if (onOpenReminders) onOpenReminders();
    else openMemos();
  };

  const selectedAging = selectedAgingKey
    ? analytics.agingBuckets.find((b) => b.key === selectedAgingKey) ?? null
    : null;

  const kpiCards: Record<
    KpiId,
    {
      label: string;
      tone: StatusTone;
      value: React.ReactNode;
      sub: string;
      valueClass: string;
      onClick: () => void;
    }
  > = {
    inflow: {
      label: `${hi ? 'अवधि आवक' : 'Period inflow'}${accountFilter ? ` (${accountFilter})` : ''}`,
      tone: analytics.periodTotals.inflow > 0 ? 'liquid' : 'idle',
      value: <AnimatedINR value={analytics.periodTotals.inflow} />,
      sub: `${analytics.periodTotals.voucherCount} ${
        hi ? 'पोस्टेड वाउचर' : analytics.periodTotals.voucherCount === 1 ? 'posted voucher' : 'posted vouchers'
      }`,
      valueClass: 'text-signal-cyan',
      onClick: () => setTrendTab('cashflow'),
    },
    outflow: {
      label: `${hi ? 'अवधि जावक' : 'Period outflow'}${accountFilter ? ` (${accountFilter})` : ''}`,
      tone: analytics.periodTotals.outflow > 0 ? 'copper' : 'idle',
      value: <AnimatedINR value={analytics.periodTotals.outflow} />,
      sub: `Net: ${formatINR(analytics.periodTotals.netCashflow)}`,
      valueClass: 'text-signal-copper',
      onClick: () => setTrendTab('cashflow'),
    },
    netpl: {
      label: hi ? 'शुद्ध लाभ-हानि' : 'Period net P&L',
      tone: analytics.periodTotals.netPL < 0 ? 'error' : analytics.periodTotals.netPL > 0 ? 'interest' : 'idle',
      value: <AnimatedINR value={analytics.periodTotals.netPL} />,
      sub: `${hi ? 'खर्च' : 'Expenses'}: ${formatINR(analytics.periodTotals.expenses)}`,
      valueClass: analytics.periodTotals.netPL < 0 ? 'text-signal-rose' : analytics.periodTotals.netPL > 0 ? 'text-signal-violet' : 'text-signal-ink',
      onClick: () => setExpenseTab('monthly'),
    },
    pending: {
      label: hi ? 'लंबित व एजिंग' : 'Pending & aging',
      tone: analytics.totalPendingItems > 0 ? 'warning' : 'balanced',
      value: <AnimatedCount value={analytics.totalPendingItems} />,
      sub: `${analytics.tbdPartyCount} TBD · ${hi ? 'देखें' : 'view queue'}`,
      valueClass: 'text-signal-amber',
      onClick: () => (onOpenReminders ? onOpenReminders() : openMemos()),
    },
  };

  const accountDonutData = analytics.accountSplit.map((s) => ({
    key: s.code,
    label: s.name,
    value: s.absBalance,
    color: s.isNegative ? 'var(--color-signal-rose)' : ACCOUNT_COLOURS[s.code],
    displayValue: formatINR(s.balance),
  }));

  const expenseDonutData = analytics.expenseByCategory.map((e, idx) => ({
    key: e.category,
    label: e.category,
    value: e.amount,
    color: EXPENSE_PALETTE[idx % EXPENSE_PALETTE.length],
    displayValue: formatINR(e.amount),
  }));

  const agingDonutData = analytics.agingBuckets
    .filter((b) => b.amount > 0 || b.count > 0)
    .map((b) => ({
      key: b.key,
      label: b.label,
      value: Math.max(b.amount, b.count > 0 ? 1 : 0),
      count: b.count,
      color: AGING_COLOURS[b.key],
      displayValue: b.amount > 0 ? formatINR(b.amount) : `${b.count} item${b.count === 1 ? '' : 's'}`,
    }));

  return (
    <section aria-labelledby="dashboard-analytics-title" className="space-y-4 lg:space-y-5">
      {/* Global Date Range + Cross-Filter Bar + Rearrangeable KPI Cards */}
      <TiltCard delay={0.02} maxTilt={1.6} className={`${cardClass} p-4 sm:p-5`}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 id="dashboard-analytics-title" className="flex items-center gap-2 text-lg font-semibold text-signal-ink sm:text-xl">
              <Mark name="reports" className="size-5 shrink-0 text-signal-accent" />
              <span>{hi ? 'बिज़नेस डैशबोर्ड और विज़ुअल्स' : 'Business dashboard & visuals'}</span>
            </h2>
            <p className="mt-0.5 text-xs text-signal-muted">
              {hi
                ? `अवधि: ${periodLabel} · सभी चार्ट पोस्ट किए गए असली लेजर से जुड़े हैं`
                : `Window: ${periodLabel} · Drag or use arrows to reorder KPI cards`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={hi ? 'ग्लोबल तिथि फ़िल्टर' : 'Global date range filter'}>
            {PRESETS.map((p) => {
              const active = preset === p.key && (p.key !== 'all' || (!range.from && !range.to));
              return (
                <button
                  key={p.key}
                  type="button"
                  data-active={active ? 'true' : 'false'}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => handlePreset(p.key)}
                  className={`${tabBase} min-h-10 cursor-pointer border active:scale-[0.97] ${
                    active
                      ? 'border-signal-accent bg-signal-accent text-signal-action'
                      : 'border-signal-line bg-signal-base/60 text-signal-muted hover:bg-signal-raised hover:text-signal-ink'
                  }`}
                >
                  {hi ? p.hi : p.en}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-2.5 border-t border-signal-line/70 pt-3">
          <label className="flex min-w-[140px] flex-1 flex-col gap-1 text-xs font-semibold text-signal-muted sm:flex-none">
            <span>{hi ? 'से' : 'From'}</span>
            <input
              type="date"
              value={range.from}
              onChange={(e) => handleCustomDate('from', e.target.value)}
              className="min-h-10 rounded-lg border border-signal-line bg-signal-base px-2.5 font-mono text-xs text-signal-ink"
            />
          </label>
          <label className="flex min-w-[140px] flex-1 flex-col gap-1 text-xs font-semibold text-signal-muted sm:flex-none">
            <span>{hi ? 'तक' : 'To'}</span>
            <input
              type="date"
              value={range.to}
              onChange={(e) => handleCustomDate('to', e.target.value)}
              className="min-h-10 rounded-lg border border-signal-line bg-signal-base px-2.5 font-mono text-xs text-signal-ink"
            />
          </label>

          {/* Active Cross-Filter Controls */}
          {accountFilter && (
            <button
              type="button"
              onClick={() => setAccountFilter(null)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-signal-accent/60 bg-signal-raised px-3 text-xs font-semibold text-signal-accent cursor-pointer hover:bg-signal-accent hover:text-signal-action"
            >
              <span>Account: {accountName(accountFilter)}</span>
              <span aria-hidden="true">×</span>
            </button>
          )}
          {selectedParty && (
            <button
              type="button"
              onClick={() => setSelectedParty(null)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-signal-blue/60 bg-signal-raised px-3 text-xs font-semibold text-signal-blue cursor-pointer"
            >
              <span>Party: {selectedParty.name}</span>
              <span aria-hidden="true">×</span>
            </button>
          )}
          {selectedCategory && (
            <button
              type="button"
              onClick={() => setSelectedCategory(null)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-signal-amber/60 bg-signal-raised px-3 text-xs font-semibold text-signal-amber cursor-pointer"
            >
              <span>Category: {selectedCategory}</span>
              <span aria-hidden="true">×</span>
            </button>
          )}
          {selectedAging && (
            <button
              type="button"
              onClick={() => setSelectedAgingKey(null)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-signal-rose/60 bg-signal-raised px-3 text-xs font-semibold text-signal-rose cursor-pointer"
            >
              <span>Aging: {selectedAging.label}</span>
              <span aria-hidden="true">×</span>
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {!isDefaultOrder && (
              <button
                type="button"
                onClick={() => setKpiOrder(DEFAULT_KPI_ORDER)}
                className="inline-flex min-h-10 items-center rounded-lg border border-signal-line px-3 text-xs font-semibold text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"
              >
                {hi ? 'क्रम रीसेट करें' : 'Reset order'}
              </button>
            )}
            {hasAnyCrossFilter && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-signal-line px-3 text-xs font-semibold text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"
              >
                {hi ? 'फ़िल्टर हटाएं' : 'Clear filters'}
              </button>
            )}
          </div>
        </div>

        {/* 4 Rearrangeable Compact Period KPI Cards (Video 07) */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {kpiOrder.map((id, idx) => (
            <DraggableKpiCard
              key={id}
              card={kpiCards[id]}
              index={idx}
              total={kpiOrder.length}
              isDragging={draggedKpi === id}
              onDragStart={() => setDraggedKpi(id)}
              onDragEnd={() => setDraggedKpi(null)}
              onDrop={() => dropKpiOn(id)}
              onMove={(delta) => moveKpi(id, delta)}
            />
          ))}
        </div>
      </TiltCard>

      {/* 1. Primary Trend Card: Net Worth / Cashflow / Account History */}
      <TiltCard as="article" delay={0.04} maxTilt={1.8} className={`${cardClass} p-4 sm:p-5`}>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-signal-ink sm:text-lg">
              {trendTab === 'net'
                ? hi ? 'नेट वर्थ ट्रेंड' : 'Net worth trend'
                : trendTab === 'cashflow'
                  ? hi ? 'कैशफ़्लो (आवक बनाम जावक)' : 'Cashflow (inflow vs outflow)'
                  : hi ? 'कैश, UCO और Axis बैलेंस इतिहास' : 'Cash, UCO & Axis balance history'}
            </h3>
            <p className="mt-0.5 text-xs text-signal-muted">
              {trendTab === 'net'
                ? hi ? 'ब्याज सहित और बिना ब्याज कुल स्थिति' : 'Daily posted net position with and without tracked interest'
                : trendTab === 'cashflow'
                  ? hi ? 'ओपनिंग और आंतरिक ट्रांसफर छोड़कर' : `Excludes opening balance & internal transfers${accountFilter ? ` · Filtered: ${accountName(accountFilter)}` : ''}`
                  : hi ? 'प्रत्येक खाते की दैनिक बैलेंस चाल' : 'Cumulative posted liquid balance per account'}
            </p>
          </div>
          <div className="flex flex-wrap gap-1 rounded-xl border border-signal-line bg-signal-base/70 p-1">
            <button type="button" onClick={() => setTrendTab('net')} className={`${tabBase} cursor-pointer ${trendTab === 'net' ? tabActive : tabIdle}`}>
              {hi ? 'नेट वर्थ' : 'Net worth'}
            </button>
            <button type="button" onClick={() => setTrendTab('cashflow')} className={`${tabBase} cursor-pointer ${trendTab === 'cashflow' ? tabActive : tabIdle}`}>
              {hi ? 'कैशफ़्लो' : 'Cashflow'}
            </button>
            <button type="button" onClick={() => setTrendTab('accounts')} className={`${tabBase} cursor-pointer ${trendTab === 'accounts' ? tabActive : tabIdle}`}>
              {hi ? 'खाता इतिहास' : 'Accounts history'}
            </button>
          </div>
        </div>

        {trendTab === 'net' && (
          analytics.netWorthSeries.length === 0 ? (
            <EmptyChartState message={hi ? 'चुनी अवधि में कोई डेटा नहीं है।' : 'No entries match the selected date range.'} />
          ) : (
            <ChartFrame height={255} mounted={mounted} label="Net worth trend chart">
              <AreaChart data={analytics.netWorthSeries} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="rtaNetFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-signal-accent)" stopOpacity={0.34} />
                    <stop offset="95%" stopColor="var(--color-signal-accent)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={tickStyle} axisLine={{ stroke: gridStroke }} tickLine={false} />
                <YAxis tickFormatter={compactINR} tick={tickStyle} axisLine={false} tickLine={false} width={60} />
                <Tooltip content={<SignalTooltip />} />
                <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-signal-muted)' }} />
                <ReferenceLine y={0} stroke={gridStroke} />
                <Area
                  type="monotone"
                  dataKey="netIncl"
                  name="Net incl. interest"
                  stroke="var(--color-signal-accent)"
                  strokeWidth={2.5}
                  fill="url(#rtaNetFill)"
                  dot={{ r: 5, fill: 'var(--color-signal-accent)', stroke: 'var(--color-signal-panel)', strokeWidth: 2 }}
                  activeDot={{ r: 6 }}
                />
                <Area
                  type="monotone"
                  dataKey="netExcl"
                  name="Net excl. interest"
                  stroke="var(--color-signal-violet)"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  fill="none"
                  dot={{ r: 4, fill: 'var(--color-signal-violet)', stroke: 'var(--color-signal-panel)', strokeWidth: 2 }}
                  activeDot={{ r: 5 }}
                />
              </AreaChart>
            </ChartFrame>
          )
        )}
        {trendTab === 'net' && analytics.netWorthSeries.length === 1 && (
          <p className="mt-2 text-xs text-signal-muted">
            {hi
              ? 'यह ओपनिंग स्नैपशॉट है — अगली तारीख़ पर एंट्री पोस्ट करते ही ट्रेंड लाइन अपने आप बन जाएगी।'
              : `Single-date snapshot (${formatINR(analytics.netWorthSeries[0].netIncl)} incl. / ${formatINR(analytics.netWorthSeries[0].netExcl)} excl.) — trend lines grow automatically as you post entries on new dates.`}
          </p>
        )}

        {trendTab === 'cashflow' && (
          analytics.cashflowSeries.length === 0 ? (
            <EmptyChartState
              message={
                hi
                  ? 'इस अवधि में कोई नया आवक/जावक वाउचर पोस्ट नहीं हुआ है।'
                  : 'No inflow or outflow vouchers posted in this window yet (opening snapshot & contra transfers excluded).'
              }
              actionLabel={hi ? 'नई एंट्री जोड़ें' : 'Record entry'}
              onAction={openEntry}
            />
          ) : (
            <ChartFrame height={255} mounted={mounted} label="Cashflow trend chart">
              <BarChart data={analytics.cashflowSeries} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={tickStyle} axisLine={{ stroke: gridStroke }} tickLine={false} />
                <YAxis tickFormatter={compactINR} tick={tickStyle} axisLine={false} tickLine={false} width={58} />
                <Tooltip content={<SignalTooltip />} />
                <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-signal-muted)' }} />
                <ReferenceLine y={0} stroke={gridStroke} />
                <Bar dataKey="inflow" name="Inflow" fill="var(--color-signal-accent)" radius={[6, 6, 0, 0]} maxBarSize={38} />
                <Bar dataKey="outflow" name="Outflow" fill="var(--color-signal-amber)" radius={[6, 6, 0, 0]} maxBarSize={38} />
              </BarChart>
            </ChartFrame>
          )
        )}

        {trendTab === 'accounts' && (
          <ChartFrame height={255} mounted={mounted} label="Liquid accounts balance history">
            <LineChart data={analytics.netWorthSeries} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={tickStyle} axisLine={{ stroke: gridStroke }} tickLine={false} />
              <YAxis tickFormatter={compactINR} tick={tickStyle} axisLine={false} tickLine={false} width={58} />
              <Tooltip content={<SignalTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-signal-muted)' }} />
              <ReferenceLine y={0} stroke={gridStroke} />
              <Line type="monotone" dataKey="cash" name="Cash in hand" stroke="var(--color-signal-cyan)" strokeWidth={2.5} dot={{ r: 4 }} />
              <Line type="monotone" dataKey="uco" name="UCO Bank" stroke="var(--color-signal-blue)" strokeWidth={2.2} dot={{ r: 4 }} />
              <Line type="monotone" dataKey="axis" name="Axis Bank" stroke="var(--color-signal-amber)" strokeWidth={2.2} dot={{ r: 4 }} />
            </LineChart>
          </ChartFrame>
        )}
      </TiltCard>

      {/* Grid of Business Visuals */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 lg:gap-5">
        {/* 2. Assets vs Liabilities */}
        <TiltCard as="article" delay={0.05} maxTilt={3} className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-signal-ink">{hi ? 'संपत्ति बनाम देयता' : 'Assets vs liabilities'}</h3>
              <p className="mt-0.5 text-xs text-signal-muted">
                {hi ? 'कैश, लेना, ब्याज बनाम देना और शुद्ध स्थिति' : 'Posted balance sheet breakdown feeding your net position'}
              </p>
            </div>
            <button type="button" onClick={openReports} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-signal-line px-2.5 text-xs font-semibold text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer">
              {hi ? 'रिपोर्ट' : 'Reports'}
            </button>
          </div>
          <ChartFrame height={235} mounted={mounted} label="Assets versus liabilities bar chart">
            <BarChart data={analytics.assetsVsLiabilities} margin={{ top: 10, right: 8, left: 4, bottom: 0 }}>
              <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: 'var(--color-signal-muted)', fontSize: 12 }}
                axisLine={{ stroke: gridStroke }}
                tickLine={false}
                interval={0}
                tickFormatter={(v) => String(v).replace('Conf. Interest', 'Conf. Int.').replace('Net Position', 'Net Pos.')}
              />
              <YAxis tickFormatter={compactINR} tick={tickStyle} axisLine={false} tickLine={false} width={58} />
              <Tooltip content={<SignalTooltip />} />
              <ReferenceLine y={0} stroke={gridStroke} />
              <Bar dataKey="amount" name="Amount" radius={[6, 6, 0, 0]} maxBarSize={44}>
                {analytics.assetsVsLiabilities.map((entry) => (
                  <Cell
                    key={entry.name}
                    fill={
                      entry.name.includes('Cash')
                        ? 'var(--color-signal-cyan)'
                        : entry.name.includes('Receivable')
                          ? 'var(--color-signal-blue)'
                          : entry.name.includes('Interest')
                            ? 'var(--color-signal-violet)'
                            : entry.group === 'Liabilities'
                              ? 'var(--color-signal-copper)'
                              : entry.amount < 0
                                ? 'var(--color-signal-rose)'
                                : 'var(--color-signal-accent)'
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ChartFrame>
        </TiltCard>

        {/* 3. Account Split — Video 02 Dotted Donut + Cross-Filter */}
        <TiltCard as="article" delay={0.08} maxTilt={3} className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-signal-ink">{hi ? 'खाता विभाजन (क्लिक कर फ़िल्टर करें)' : 'Cash, UCO & Axis split'}</h3>
              <p className="mt-0.5 text-xs text-signal-muted">
                {hi ? 'कैशफ़्लो फ़िल्टर करने के लिए किसी खाते पर क्लिक करें' : 'Dotted donut · Click any account to cross-filter KPIs'}
              </p>
            </div>
            {accountFilter && (
              <button type="button" onClick={() => setAccountFilter(null)} className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-signal-accent/60 px-2.5 text-xs font-semibold text-signal-accent cursor-pointer">
                Reset
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
            <DottedDonut
              data={accountDonutData}
              selectedKey={accountFilter}
              onSelect={(code) => toggleAccount(code as LiquidAccountCode)}
              variant="dotted"
              centerLabel={accountFilter ? accountFilter : hi ? 'कुल लिक्विड' : 'Total liquid'}
              centerValue={
                accountFilter
                  ? formatINR(analytics.accountSplit.find((s) => s.code === accountFilter)?.balance ?? 0)
                  : formatINR(balances.totalLiquid)
              }
              ariaLabel="Cash, UCO and Axis account split dotted donut chart"
              size={196}
            />

            <div className="space-y-2">
              {analytics.accountSplit.map((slice) => {
                const active = accountFilter === slice.code;
                return (
                  <button
                    key={slice.code}
                    type="button"
                    data-active={active ? 'true' : 'false'}
                    onClick={() => toggleAccount(slice.code)}
                    className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-signal-accent bg-signal-raised'
                        : 'border-signal-line/70 bg-signal-base/50 hover:bg-signal-raised'
                    }`}
                  >
                    <StatusDot
                      tone={slice.isNegative ? 'error' : slice.code === 'CASH' ? 'liquid' : slice.code === 'UCO' ? 'receivable' : 'warning'}
                      label={slice.name}
                      className="min-w-0 truncate text-xs font-semibold text-signal-ink"
                    />
                    <span className="shrink-0 text-right">
                      <span className={`block font-mono text-xs font-semibold tabular-nums ${slice.isNegative ? 'text-signal-rose' : 'text-signal-ink'}`}>
                        {formatINR(slice.balance)}
                      </span>
                      <span className="block font-mono text-xs tabular-nums text-signal-muted">
                        {slice.sharePct.toFixed(1)}%
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </TiltCard>

        {/* 4. Top Debtors vs Creditors + Depth Carousel (Videos 08 & 14) */}
        <TiltCard as="article" delay={0.1} maxTilt={3} className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-signal-ink">
                {partyTab === 'debtors'
                  ? hi ? 'प्रमुख देनदार (लेना है)' : 'Top debtors ranking'
                  : hi ? 'प्रमुख लेनदार (देना है)' : 'Top creditors ranking'}
              </h3>
              <p className="mt-0.5 text-xs text-signal-muted">
                {partyTab === 'debtors'
                  ? `Top 3 concentration: ${analytics.concentrationTop3Pct.toFixed(1)}% of receivables`
                  : `${analytics.creditorsRanking.length} active creditors`}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <div className="flex gap-1 rounded-xl border border-signal-line bg-signal-base/70 p-1">
                <button type="button" onClick={() => setPartyTab('debtors')} className={`${tabBase} cursor-pointer ${partyTab === 'debtors' ? tabActive : tabIdle}`}>
                  {hi ? 'लेना' : 'Debtors'}
                </button>
                <button type="button" onClick={() => setPartyTab('creditors')} className={`${tabBase} cursor-pointer ${partyTab === 'creditors' ? tabActive : tabIdle}`}>
                  {hi ? 'देना' : 'Creditors'}
                </button>
              </div>
              <div className="flex gap-1 rounded-xl border border-signal-line bg-signal-base/70 p-1">
                <button type="button" onClick={() => setPartyView('chart')} className={`${tabBase} cursor-pointer ${partyView === 'chart' ? tabActive : tabIdle}`}>
                  {hi ? 'चार्ट' : 'Bars'}
                </button>
                <button type="button" onClick={() => setPartyView('carousel')} className={`${tabBase} cursor-pointer ${partyView === 'carousel' ? tabActive : tabIdle}`}>
                  {hi ? 'कार्ड' : 'Carousel'}
                </button>
              </div>
            </div>
          </div>

          {rankingData.length === 0 ? (
            <EmptyChartState message={hi ? 'कोई सक्रिय पार्टी बैलेंस नहीं।' : 'No active party balances in this group.'} />
          ) : partyView === 'carousel' ? (
            <DebtorsCarousel
              items={rankingData}
              role={partyTab}
              onOpenParty={() => openParties()}
            />
          ) : (
            <>
              <ChartFrame height={Math.max(210, rankingData.length * 32)} mounted={mounted} label="Top debtors and creditors ranking chart">
                <BarChart data={rankingData} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tickFormatter={compactINR} tick={tickStyle} axisLine={{ stroke: gridStroke }} tickLine={false} />
                  <YAxis type="category" dataKey="name" tick={tickStyle} axisLine={false} tickLine={false} width={120} />
                  <Tooltip
                    content={
                      <SignalTooltip
                        extraLine={(row) => {
                          const share = typeof row.sharePct === 'number' ? row.sharePct : 0;
                          const isTbd = Boolean(row.isTbd);
                          const intP = typeof row.interestPending === 'number' ? row.interestPending : 0;
                          return `Share: ${share.toFixed(1)}%${intP > 0 ? ` · Interest: ${formatINR(intP)}` : ''}${isTbd ? ' · Rate TBD' : ''}`;
                        }}
                      />
                    }
                  />
                  <Bar
                    dataKey="amount"
                    name={partyTab === 'debtors' ? 'Receivable' : 'Payable'}
                    radius={[0, 6, 6, 0]}
                    maxBarSize={22}
                    onClick={(_, index) => {
                      const entry = rankingData[index];
                      if (entry?.partyCode) setSelectedParty((prev) => (prev?.partyCode === entry.partyCode ? null : entry));
                    }}
                  >
                    {rankingData.map((row) => {
                      const dimmed = selectedParty !== null && selectedParty.partyCode !== row.partyCode;
                      return (
                        <Cell
                          key={row.partyCode}
                          fill={partyTab === 'debtors' ? 'var(--color-signal-blue)' : 'var(--color-signal-amber)'}
                          fillOpacity={dimmed ? 0.3 : 1}
                          style={{ cursor: 'pointer' }}
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ChartFrame>

              {selectedParty && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-signal-line bg-signal-raised/60 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-signal-ink">{selectedParty.name}</span>
                    <span className="ml-2 font-mono tabular-nums text-signal-muted">
                      {formatINR(selectedParty.amount)} ({selectedParty.sharePct.toFixed(1)}%)
                    </span>
                    {selectedParty.alert && <span className="ml-2 text-signal-amber">· {selectedParty.alert}</span>}
                  </div>
                  <button type="button" onClick={openParties} className="inline-flex min-h-8 items-center rounded-lg bg-signal-accent px-2.5 text-xs font-bold text-signal-action cursor-pointer">
                    {hi ? 'पार्टी खोलें' : 'Open parties'}
                  </button>
                </div>
              )}
            </>
          )}
        </TiltCard>

        {/* 5. Monthly Interest Earned vs Paid & Projections */}
        <TiltCard as="article" delay={0.12} maxTilt={3} className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-signal-ink">{hi ? 'मासिक ब्याज और अनुमान' : 'Interest earned vs paid & projection'}</h3>
              <p className="mt-0.5 text-xs text-signal-muted">
                {hi ? 'पोस्ट किया गया ब्याज बनाम निर्धारित दर का मासिक अनुमान' : 'Posted actuals in period vs monthly run-rate from explicit rates'}
              </p>
            </div>
            <button type="button" onClick={openRules} className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-signal-line px-2.5 text-xs font-semibold text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer">
              {hi ? 'नियम' : 'Rules'}
            </button>
          </div>
          <ChartFrame height={230} mounted={mounted} label="Interest earned versus paid and monthly projection chart">
            <BarChart data={analytics.interestProjection} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={tickStyle} axisLine={{ stroke: gridStroke }} tickLine={false} />
              <YAxis tickFormatter={compactINR} tick={tickStyle} axisLine={false} tickLine={false} width={58} />
              <Tooltip content={<SignalTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-signal-muted)' }} />
              <Bar dataKey="posted" name="Posted (range)" fill="var(--color-signal-violet)" radius={[6, 6, 0, 0]} maxBarSize={48} />
              <Bar dataKey="projectedMonthly" name="Projected / month" fill="var(--color-signal-brass)" radius={[6, 6, 0, 0]} maxBarSize={48} />
            </BarChart>
          </ChartFrame>
          <p className="mt-2.5 text-xs leading-relaxed text-signal-muted">
            {analytics.tbdPartyCount > 0
              ? `Explicit rates only (${formatINR(analytics.projectedMonthlyPayable)}/mo payable run-rate). ${analytics.tbdPartyCount} TBD-rate ${analytics.tbdPartyCount === 1 ? 'party is' : 'parties are'} intentionally excluded until you confirm their rates.`
              : 'Computed strictly from explicit party interest rates and active recurring interest memos.'}
          </p>
        </TiltCard>

        {/* 6. Expense Breakdown (Dotted Donut) & Monthly P&L */}
        <TiltCard as="article" delay={0.14} maxTilt={3} className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-signal-ink">
                {expenseTab === 'categories'
                  ? hi ? 'खर्च विभाजन (श्रेणी अनुसार)' : 'Expense breakdown by category'
                  : hi ? 'मासिक लाभ-हानि (P&L)' : 'Monthly P&L'}
              </h3>
              <p className="mt-0.5 text-xs text-signal-muted">
                {expenseTab === 'categories'
                  ? hi ? 'सिर्फ पोस्ट किए गए खर्च और ब्याज भुगतान' : 'Posted operating expenses & interest paid in selected window'
                  : hi ? 'ब्याज आय, ब्याज खर्च, अन्य खर्च और शुद्ध लाभ' : 'Interest income, interest paid, operating expenses & net P&L'}
              </p>
            </div>
            <div className="flex gap-1 rounded-xl border border-signal-line bg-signal-base/70 p-1">
              <button type="button" onClick={() => setExpenseTab('categories')} className={`${tabBase} cursor-pointer ${expenseTab === 'categories' ? tabActive : tabIdle}`}>
                {hi ? 'श्रेणी' : 'Categories'}
              </button>
              <button type="button" onClick={() => setExpenseTab('monthly')} className={`${tabBase} cursor-pointer ${expenseTab === 'monthly' ? tabActive : tabIdle}`}>
                {hi ? 'मासिक P&L' : 'Monthly P&L'}
              </button>
            </div>
          </div>

          {expenseTab === 'categories' ? (
            analytics.expenseByCategory.length === 0 ? (
              <EmptyChartState
                message={hi ? 'इस अवधि में कोई खर्च पोस्ट नहीं हुआ है।' : 'No expenses posted in this window yet.'}
                actionLabel={hi ? 'खर्च जोड़ें' : 'Add expense'}
                onAction={openEntry}
              />
            ) : (
              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <DottedDonut
                  data={expenseDonutData}
                  selectedKey={selectedCategory}
                  onSelect={(cat) => setSelectedCategory((prev) => (prev === cat ? null : cat))}
                  variant="dotted"
                  centerLabel={selectedCategory || (hi ? 'कुल खर्च' : 'Total')}
                  centerValue={formatINR(
                    selectedCategory
                      ? analytics.expenseByCategory.find((e) => e.category === selectedCategory)?.amount ?? 0
                      : analytics.periodTotals.expenses + analytics.periodTotals.interestExpense,
                  )}
                  ariaLabel="Expense breakdown dotted donut chart"
                  size={188}
                />
                <div className="space-y-1.5">
                  {analytics.expenseByCategory.slice(0, 6).map((cat, idx) => (
                    <button
                      key={cat.category}
                      type="button"
                      onClick={() => setSelectedCategory((prev) => (prev === cat.category ? null : cat.category))}
                      className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-left text-xs cursor-pointer ${
                        selectedCategory === cat.category
                          ? 'border-signal-amber bg-signal-raised'
                          : 'border-signal-line/60 bg-signal-base/40 hover:bg-signal-raised'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: EXPENSE_PALETTE[idx % EXPENSE_PALETTE.length] }} />
                        <span className="truncate font-semibold text-signal-ink">{cat.category}</span>
                      </span>
                      <span className="shrink-0 font-mono tabular-nums text-signal-muted">
                        {formatINR(cat.amount)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )
          ) : analytics.monthlySeries.every((m) => m.interestIncome === 0 && m.interestExpense === 0 && m.operatingExpenses === 0) ? (
            <EmptyChartState
              message={hi ? 'इस अवधि में अभी कोई लाभ-हानि एंट्री पोस्ट नहीं हुई है।' : 'No posted P&L entries in this window yet — interest earned, interest paid, and expenses will plot here automatically.'}
              actionLabel={hi ? 'नई एंट्री जोड़ें' : 'Record entry'}
              onAction={openEntry}
            />
          ) : (
            <ChartFrame height={230} mounted={mounted} label="Monthly profit and loss chart">
              <BarChart data={analytics.monthlySeries} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={tickStyle} axisLine={{ stroke: gridStroke }} tickLine={false} />
                <YAxis tickFormatter={compactINR} tick={tickStyle} axisLine={false} tickLine={false} width={58} />
                <Tooltip content={<SignalTooltip />} />
                <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-signal-muted)' }} />
                <ReferenceLine y={0} stroke={gridStroke} />
                <Bar dataKey="interestIncome" name="Interest in" fill="var(--color-signal-violet)" radius={[5, 5, 0, 0]} maxBarSize={28} />
                <Bar dataKey="interestExpense" name="Interest paid" fill="var(--color-signal-copper)" radius={[5, 5, 0, 0]} maxBarSize={28} />
                <Bar dataKey="operatingExpenses" name="Expenses" fill="var(--color-signal-amber)" radius={[5, 5, 0, 0]} maxBarSize={28} />
                <Bar dataKey="netPL" name="Net P&L" fill="var(--color-signal-accent)" radius={[5, 5, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ChartFrame>
          )}
        </TiltCard>

        {/* 7. Pending Reminders, Memos & Overdue Aging — Video 10 Clickable Severity Donut */}
        <TiltCard as="article" delay={0.16} maxTilt={3} className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-signal-ink">{hi ? 'लंबित रिमाइंडर, मेमो और एजिंग' : 'Reminders, memos & overdue aging'}</h3>
              <p className="mt-0.5 text-xs text-signal-muted">
                {hi ? 'गंभीरता अनुसार क्लिक कर फ़िल्टर करें' : 'Severity donut · Click any slice to inspect urgency bucket'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="flex gap-1 rounded-xl border border-signal-line bg-signal-base/70 p-1">
                <button type="button" onClick={() => setAgingView('donut')} className={`${tabBase} cursor-pointer ${agingView === 'donut' ? tabActive : tabIdle}`}>
                  {hi ? 'डोनट' : 'Donut'}
                </button>
                <button type="button" onClick={() => setAgingView('bars')} className={`${tabBase} cursor-pointer ${agingView === 'bars' ? tabActive : tabIdle}`}>
                  {hi ? 'बार' : 'Bars'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => (onOpenReminders ? onOpenReminders() : openMemos())}
                className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-signal-line px-2.5 text-xs font-semibold whitespace-nowrap text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"
              >
                {hi ? 'सब देखें' : 'Queue'}
              </button>
            </div>
          </div>

          {agingView === 'donut' ? (
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[minmax(0,0.95fr)_minmax(0,1.1fr)]">
              <DottedDonut
                data={agingDonutData}
                selectedKey={selectedAgingKey}
                onSelect={(key) => setSelectedAgingKey((prev) => (prev === key ? null : (key as AgingBucket['key'])))}
                variant="segmented"
                centerLabel={selectedAging ? selectedAging.label : hi ? 'कुल आइटम' : 'Pending'}
                centerValue={
                  selectedAging
                    ? selectedAging.amount > 0
                      ? formatINR(selectedAging.amount)
                      : `${selectedAging.count} item${selectedAging.count === 1 ? '' : 's'}`
                    : `${analytics.totalPendingItems} items`
                }
                ariaLabel="Clickable aging severity donut chart"
                size={188}
              />

              <div className="space-y-1.5">
                {analytics.agingBuckets
                  .filter((b) => b.count > 0 || b.amount > 0)
                  .map((b) => {
                    const active = selectedAgingKey === b.key;
                    return (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => setSelectedAgingKey((prev) => (prev === b.key ? null : b.key))}
                        className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-left text-xs cursor-pointer ${
                          active
                            ? 'border-signal-accent bg-signal-raised'
                            : 'border-signal-line/60 bg-signal-base/40 hover:bg-signal-raised'
                        }`}
                      >
                        <StatusDot tone={AGING_TONES[b.key]} label={`${b.label} (${b.count})`} className="font-semibold text-signal-ink" />
                        <span className="font-mono tabular-nums text-signal-muted">
                          {b.amount > 0 ? formatINR(b.amount) : 'Review'}
                        </span>
                      </button>
                    );
                  })}
                {selectedAging && (
                  <button
                    type="button"
                    onClick={() => openAgingBucket(selectedAging.key)}
                    className="mt-1 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-signal-accent px-3 text-xs font-bold text-signal-action hover:bg-signal-accent-hover cursor-pointer"
                  >
                    <span>Open {selectedAging.label}</span>
                    <Mark name="right" className="size-3.5" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <ChartFrame height={225} mounted={mounted} label="Pending reminders and overdue aging bar chart">
              <BarChart data={analytics.agingBuckets} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={tickStyle} axisLine={{ stroke: gridStroke }} tickLine={false} interval={0} />
                <YAxis tickFormatter={compactINR} tick={tickStyle} axisLine={false} tickLine={false} width={58} />
                <Tooltip
                  content={
                    <SignalTooltip
                      extraLine={(row) => {
                        const c = typeof row.count === 'number' ? row.count : 0;
                        return `${c} item${c === 1 ? '' : 's'}`;
                      }}
                    />
                  }
                />
                <Bar
                  dataKey="amount"
                  name="Amount"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                  onClick={(_, index) => {
                    const entry = analytics.agingBuckets[index];
                    if (entry?.key) openAgingBucket(entry.key);
                  }}
                >
                  {analytics.agingBuckets.map((bucket) => (
                    <Cell key={bucket.key} fill={AGING_COLOURS[bucket.key]} style={{ cursor: 'pointer' }} />
                  ))}
                </Bar>
              </BarChart>
            </ChartFrame>
          )}
          {analytics.offLedgerTotal > 0 && (
            <p className="mt-2.5 text-xs leading-relaxed text-signal-muted">
              Includes off-ledger contingent memo (<span className="font-mono tabular-nums">{formatINR(analytics.offLedgerTotal)}</span>) tracked separately and excluded from Net Position.
            </p>
          )}
        </TiltCard>
      </div>
    </section>
  );
}

function EmptyChartState({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex min-h-[205px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-signal-line bg-signal-base/40 px-5 py-6 text-center">
      <Mark name="reports" className="size-6 text-signal-muted/70" />
      <p className="max-w-sm text-xs leading-relaxed text-signal-muted">{message}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex min-h-10 items-center rounded-lg border border-signal-line bg-signal-panel px-3.5 text-xs font-semibold text-signal-ink hover:bg-signal-raised cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
