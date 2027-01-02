import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { formatINR } from '../ledger/engine';
import { getSyncFreshness } from '../ledger/extras';
import { formatReminderTiming, type MonthlyReminderAlert } from '../ledger/reminders';
import { buildOverdueQueue } from '../ledger/upgrades';
import type { LedgerBalances, LedgerState } from '../ledger/types';
import { getCopy } from '../lib/i18n';
import type { AppLang } from '../theme/ThemeProvider';
import { Mark, type MarkName } from './Mark';
import { LedgerPond } from './LedgerPond';
import { MotionStage3D } from './MotionStage3D';
import { OverviewCharts } from './OverviewCharts';
import { AnimatedCount, AnimatedINR } from './ui';
import { LogoParticleField, StatusDot, TiltButton, TiltCard } from './ui/MotionPrimitives';

export const panel = 'rounded-2xl border border-signal-line bg-signal-panel';
export const subtleButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-signal-line px-3.5 text-sm font-semibold whitespace-nowrap text-signal-ink hover:bg-signal-raised transition-transform active:scale-[0.98] [&>svg]:shrink-0';
export const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-signal-accent px-4 text-sm font-bold whitespace-nowrap text-signal-action hover:bg-signal-accent-hover transition-transform active:scale-[0.98] [&>svg]:shrink-0';

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const showDate = (date: string) => {
  const parsed = new Date(date);
  return Number.isFinite(parsed.valueOf()) ? dateFormat.format(parsed) : date;
};

type Props = {
  state: LedgerState;
  balances: LedgerBalances;
  linkedSheetTitle?: string | null;
  lastSyncedAt?: string | null;
  cloudSynced?: boolean;
  openEntry: () => void;
  openReports: () => void;
  openParties: () => void;
  openMemos: () => void;
  openRules: () => void;
  onShare?: () => void;
  onOpenTour?: () => void;
  onOpenFlux?: () => void;
  onOpen3dLab?: () => void;
  activeReminders?: MonthlyReminderAlert[];
  onOpenReminders?: () => void;
  onReviewReminder?: (alert: MonthlyReminderAlert) => void;
  onSnoozeReminder?: (alert: MonthlyReminderAlert) => void;
  lang?: AppLang;
};

export function CommandCentre({
  state,
  balances: b,
  linkedSheetTitle,
  lastSyncedAt,
  cloudSynced,
  openEntry,
  openReports,
  openParties,
  openMemos,
  openRules,
  onShare,
  onOpenTour,
  onOpenFlux,
  onOpen3dLab,
  activeReminders,
  onOpenReminders,
  onReviewReminder,
  onSnoozeReminder,
  lang = 'en',
}: Props) {
  const copy = getCopy(lang);
  const [hero3d, setHero3d] = useState(true);
  const topReminder = activeReminders && activeReminders.length > 0 ? activeReminders[0] : null;
  const overdueQueue = buildOverdueQueue(b.partyBalances, state.futureMemos, state.controls.openingDate);
  const dueSoonCount = overdueQueue.filter(i => i.urgency === 'high' || i.urgency === 'medium').length;
  const metrics: { label: string; value: number; note: string; icon: MarkName; colour: string; action: () => void }[] = [
    { label: copy.overview.liquidFunds, value: b.totalLiquid, note: copy.overview.liquidNote, icon: 'cash', colour: 'text-signal-cyan', action: openReports },
    { label: copy.overview.receivables, value: b.debtorsPrincipal, note: copy.overview.receivablesNote, icon: 'incoming', colour: 'text-signal-blue', action: openParties },
    { label: copy.overview.payables, value: b.creditorsPrincipal, note: copy.overview.payablesNote, icon: 'outgoing', colour: 'text-signal-amber', action: openParties },
  ];
  const queue: { label: string; count: number; icon: MarkName; colour: string; tone: 'warning' | 'receivable' | 'copper' | 'interest' | 'idle'; action: () => void }[] = [
    { label: copy.overview.overdueLabel, count: dueSoonCount, icon: 'calendar', colour: dueSoonCount > 0 ? 'text-signal-amber' : 'text-signal-muted', tone: dueSoonCount > 0 ? 'warning' : 'idle', action: openMemos },
    { label: copy.overview.pendingTransfers, count: state.pendingTransfers.filter(t => t.status === 'PENDING').length, icon: 'transfer', colour: 'text-signal-blue', tone: state.pendingTransfers.some(t => t.status === 'PENDING') ? 'receivable' : 'idle', action: openRules },
    { label: copy.overview.unreconciled, count: state.unreconciled.filter(d => d.status === 'UNRESOLVED').length, icon: 'rules', colour: 'text-signal-copper', tone: state.unreconciled.some(d => d.status === 'UNRESOLVED') ? 'copper' : 'idle', action: openRules },
    { label: copy.overview.futureMemos, count: state.futureMemos.filter(m => m.status !== 'PROMOTED').length, icon: 'note', colour: 'text-signal-violet', tone: state.futureMemos.some(m => m.status !== 'PROMOTED') ? 'interest' : 'idle', action: openMemos },
  ];
  const openingOnly = state.vouchers.length > 0 && state.vouchers.every(v => v.mode === 'OPENING');
  const recent = (openingOnly ? state.vouchers : state.vouchers.filter(v => v.mode !== 'OPENING')).slice(-4).reverse();
  const [heroPointer, setHeroPointer] = useState({ x: 0, y: 0 });
  const handleHeroPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    setHeroPointer({
      x: ((e.clientX - rect.left) / rect.width - 0.5) * 2,
      y: ((e.clientY - rect.top) / rect.height - 0.5) * 2,
    });
  };
  const handleHeroPointerLeave = () => setHeroPointer({ x: 0, y: 0 });

  return (
    <div className="space-y-5 lg:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 flex items-center gap-2 text-sm font-semibold text-signal-muted"><span className="size-1.5 rotate-45 bg-signal-accent" /> {copy.overview.kicker}</p>
          <h1 id="overview-title" className="font-display text-[clamp(2rem,5vw,3.55rem)] leading-[1.04] tracking-[-.04em]">{copy.overview.titleLead} <span className="font-medium text-signal-accent">{copy.overview.titleAccent}</span></h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenFlux && (
            <button type="button" onClick={onOpenFlux} className={subtleButton}>
              <Mark name="flux" className="size-[16px] text-signal-violet" />
              <span className="hidden sm:inline">{copy.overview.askFlux}</span>
            </button>
          )}
          {onOpenTour && (
            <button type="button" onClick={onOpenTour} className={subtleButton}>
              <Mark name="assist" className="size-[16px] text-signal-accent" />
              <span className="hidden sm:inline">{copy.overview.setupTour}</span>
            </button>
          )}
          {onShare && (
            <button type="button" onClick={onShare} className={subtleButton}>
              <Mark name="share" className="size-[16px] text-signal-muted" />
              <span className="hidden sm:inline">{copy.overview.share}</span>
            </button>
          )}
          <button type="button" onClick={openEntry} className={primaryButton}><Mark name="plus" className="size-[17px]" /> {copy.overview.newEntry}</button>
        </div>
      </header>

      {topReminder && (
        <TiltCard
          as="section"
          immediate
          maxTilt={1.5}
          ariaLabel={copy.reminders.bannerKicker}
          className="flex flex-col gap-3 rounded-2xl border border-signal-amber/55 bg-signal-panel px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
        >
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-signal-raised text-signal-amber">
              <Mark name="bell" className="size-[18px]" />
            </span>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold text-signal-amber">
                <span>{copy.reminders.bannerKicker}</span>
                <span aria-hidden="true">·</span>
                <span>{formatReminderTiming(topReminder.daysUntilDue, lang === 'hi')}</span>
                {activeReminders && activeReminders.length > 1 && (
                  <span className="text-signal-muted">+{activeReminders.length - 1}</span>
                )}
              </p>
              <p className="mt-0.5 text-sm font-semibold text-signal-ink break-words">
                {topReminder.partyName}: <span className="font-mono tabular-nums">{formatINR(topReminder.amount)}</span>
                {topReminder.cashAfterPayment !== null && (
                  <span className="ml-2 font-mono text-xs font-normal tabular-nums text-signal-muted">
                    ({copy.reminders.cashAfter}: {formatINR(b.cash)} → {formatINR(topReminder.cashAfterPayment)})
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            {onReviewReminder && topReminder.kind !== 'OFF_LEDGER_DUE' && (
              <button
                type="button"
                onClick={() => onReviewReminder(topReminder)}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-signal-accent px-3.5 text-xs font-bold whitespace-nowrap text-signal-action hover:bg-signal-accent-hover cursor-pointer"
              >
                {topReminder.role === 'Payable' ? copy.reminders.reviewAndPay : copy.reminders.recordReceipt}
              </button>
            )}
            {onSnoozeReminder && (
              <button type="button" onClick={() => onSnoozeReminder(topReminder)} className={`${subtleButton} text-xs cursor-pointer`}>
                {copy.reminders.snooze1d}
              </button>
            )}
            {onOpenReminders && (
              <button type="button" onClick={onOpenReminders} className={`${subtleButton} text-xs cursor-pointer`}>
                {copy.reminders.viewAll}
              </button>
            )}
          </div>
        </TiltCard>
      )}

      <TiltCard as="section" immediate maxTilt={2.2} ariaLabel="Key ledger figures" className={`${panel} overflow-hidden`}>
        <div
          onPointerMove={handleHeroPointerMove}
          onPointerLeave={handleHeroPointerLeave}
          className="relative isolate flex min-h-[220px] flex-col justify-between gap-4 overflow-hidden bg-linear-to-br from-signal-hero via-signal-panel to-signal-raised px-5 py-5 sm:min-h-[248px] sm:px-7 sm:py-6 lg:flex-row lg:items-end"
        >
          <div className="pointer-events-none absolute inset-y-0 -right-24 -z-10 w-[240px] opacity-75 sm:right-2 sm:w-[380px] sm:opacity-95 lg:right-[14%] lg:w-[46%]">
            {hero3d ? (
              <MotionStage3D balances={b} mode="core" compact />
            ) : (
              <LogoParticleField balanced={b.isBalanced} pointerOffset={heroPointer} />
            )}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 bg-linear-to-r from-signal-hero via-signal-hero/75 to-transparent sm:via-signal-hero/20 lg:hidden"
          />
          <div className="relative min-w-0">
            <p className="flex items-center gap-2 text-sm font-semibold text-signal-accent"><Mark name="layers" className="size-4" /> {copy.overview.netPosition}</p>
            <p className="mt-2 break-words font-mono tabular-nums text-[clamp(1.9rem,6vw,3.7rem)] font-medium leading-none tracking-[-.05em]"><AnimatedINR value={b.netInclConfirmedInterest} /></p>
            <p className="mt-3 text-sm text-signal-muted">{copy.overview.inclInterest}</p>
          </div>
          <div className="relative flex flex-wrap items-center gap-2 self-start lg:self-end">
            <button
              type="button"
              onClick={() => setHero3d((v) => !v)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-signal-line bg-signal-base/95 px-2.5 text-xs font-semibold whitespace-nowrap text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"
            >
              <Mark name={hero3d ? 'cube3d' : 'layers'} className="size-3.5 text-signal-violet" />
              <span>{hero3d ? '3D On' : '2D Saver'}</span>
            </button>
            {onOpen3dLab && (
              <button
                type="button"
                onClick={onOpen3dLab}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-signal-line bg-signal-base/95 px-2.5 text-xs font-semibold whitespace-nowrap text-signal-ink hover:bg-signal-raised cursor-pointer"
              >
                <Mark name="cube3d" className="size-3.5 text-signal-cyan" />
                <span>3D Lab</span>
              </button>
            )}
            <button type="button" onClick={openReports} aria-label={`${b.isBalanced ? 'Debits and credits are balanced' : 'Ledger is out of balance'}: open reports`} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-signal-line bg-signal-base/95 px-3 text-left text-sm font-semibold whitespace-nowrap hover:bg-signal-raised transition-transform active:scale-[0.98] cursor-pointer">
              <StatusDot
                tone={b.isBalanced ? 'balanced' : 'warning'}
                label={b.isBalanced ? copy.overview.balanced : copy.overview.outOfBalance}
                className="text-sm font-semibold text-signal-ink"
              />
              <Mark name="diagonal" className="size-4 shrink-0 text-signal-muted" />
            </button>
          </div>
        </div>
        <div className="grid divide-y divide-signal-line border-t border-signal-line min-[550px]:grid-cols-3 min-[550px]:divide-x min-[550px]:divide-y-0">
          {metrics.map((metric, idx) => (
            <TiltButton
              key={metric.label}
              onClick={metric.action}
              delay={0.04 + idx * 0.04}
              maxTilt={4.2}
              className="min-w-0 px-5 py-4 text-left hover:bg-signal-raised focus-visible:-outline-offset-3 sm:px-7 cursor-pointer"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-signal-muted"><Mark name={metric.icon} className={`size-[17px] shrink-0 ${metric.colour}`} />{metric.label}</span>
                <Mark name="diagonal" className="size-4 shrink-0 text-signal-muted" />
              </span>
              <span className="mt-2 block break-words font-mono tabular-nums text-[clamp(1.15rem,3vw,1.65rem)] font-medium leading-tight tracking-[-.04em]"><AnimatedINR value={metric.value} /></span>
              <span className="mt-1 block text-sm leading-5 text-signal-muted">{metric.note}</span>
            </TiltButton>
          ))}
        </div>
      </TiltCard>

      <OverviewCharts
        state={state}
        balances={b}
        lang={lang}
        openEntry={openEntry}
        openParties={openParties}
        openMemos={openMemos}
        openReports={openReports}
        openRules={openRules}
        onOpenReminders={onOpenReminders}
      />

      <TiltCard delay={0.08} maxTilt={2} className={`${panel} grid min-w-0 divide-y divide-signal-line lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:divide-x lg:divide-y-0`}>
        <section aria-labelledby="liquidity-title" className="min-w-0 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h2 id="liquidity-title" className="text-xl font-semibold text-signal-ink">{copy.overview.liquidityPond}</h2><p className="mt-1 text-sm text-signal-muted">{copy.overview.liquidityNote}</p></div>
            <button type="button" onClick={openReports} className={subtleButton}>{copy.overview.openReports} <Mark name="diagonal" className="size-4" /></button>
          </div>
          <LedgerPond balances={b} onParties={openParties} />
        </section>

        <section aria-labelledby="queue-title" className="min-w-0 p-5 sm:p-6">
          <div><h2 id="queue-title" className="text-xl font-semibold text-signal-ink">{copy.overview.needsAttention}</h2><p className="mt-1 text-sm text-signal-muted">{copy.overview.needsAttentionNote}</p></div>
          <div className="mt-4 divide-y divide-signal-line">
            {queue.map(item => (
              <button key={item.label} type="button" onClick={item.action} className="flex min-h-[54px] w-full items-center gap-2.5 rounded-md px-1 py-2 text-left text-sm text-signal-ink hover:bg-signal-raised cursor-pointer">
                <span className={`grid size-8 shrink-0 place-items-center rounded-lg bg-signal-raised ${item.colour}`}><Mark name={item.icon} className="size-[17px]" /></span>
                <span className="min-w-0 flex-1">{item.label}</span>
                <StatusDot
                  tone={item.tone}
                  label={String(item.count)}
                  showLabel={false}
                  decorative
                />
                <span className="font-mono text-signal-muted"><AnimatedCount value={item.count} /></span><Mark name="chevron" className="size-4 shrink-0 text-signal-muted" />
              </button>
            ))}
          </div>
        </section>
      </TiltCard>

      <TiltCard as="section" delay={0.12} maxTilt={2} ariaLabelledBy="activity-title" className={`${panel} min-w-0 p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="activity-title" className="text-xl font-semibold text-signal-ink">{copy.overview.recentActivity}</h2>
            <p className="mt-1 text-sm text-signal-muted">
              {openingOnly
                ? `Opening snapshot (${showDate(state.controls.openingDate)}) · ${cloudSynced ? 'Cloud synced' : linkedSheetTitle ? `Linked to ${linkedSheetTitle}` : 'Not synced yet'}`
                : `Latest vouchers · ${cloudSynced ? 'Cloud synced' : 'Local ledger'}`}
              {linkedSheetTitle && (() => {
                const sync = getSyncFreshness(lastSyncedAt);
                const cls = sync.status === 'overdue' || sync.status === 'stale' ? 'text-signal-amber font-medium' : '';
                return <span className={cls}> · {sync.label}</span>;
              })()}
            </p>
          </div>
          <button type="button" onClick={openReports} className={subtleButton}>{copy.overview.viewLedger} <Mark name="right" className="size-4" /></button>
        </div>
        {recent.length ? (
          <ul className="mt-3 divide-y divide-signal-line">
            {recent.map(voucher => (
              <li key={voucher.voucherId} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-signal-raised text-signal-brass"><Mark name="note" className="size-[18px]" /></span>
                <span className="min-w-[120px] flex-1 break-words text-signal-ink">
                  {voucher.mode === 'OPENING'
                    ? `Opening snapshot · ${b.partyBalances.filter((p) => p.principalReceivable > 0).length} debtors, ${b.partyBalances.filter((p) => p.principalPayable > 0).length} creditors, ${formatINR(b.confirmedInterestReceivable)} interest`
                    : voucher.userRemark || voucher.aiRemark || voucher.voucherId}
                  <span className="mt-0.5 block text-signal-muted">{showDate(voucher.date)} · {voucher.status === 'POSTED' ? 'Posted' : 'Reversed'}</span>
                </span>
                <span className="font-mono tabular-nums text-signal-ink">{voucher.mode === 'OPENING' ? '—' : formatINR(voucher.totalAmount)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-4 text-sm text-signal-muted">{copy.overview.emptyVouchers}</p>}
      </TiltCard>
    </div>
  );
}
