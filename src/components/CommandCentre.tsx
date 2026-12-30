import { useState } from 'react';
import { formatINR } from '../ledger/engine';
import type { LedgerBalances, LedgerState } from '../ledger/types';
import { Mark, type MarkName } from './Mark';

export const panel = 'rounded-xl border border-signal-line bg-signal-panel';
export const subtleButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-signal-line px-3.5 text-sm font-semibold text-signal-ink hover:bg-signal-raised';
export const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-signal-accent px-4 text-sm font-bold text-signal-action hover:bg-signal-accent-hover';

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const showDate = (date: string) => {
  const parsed = new Date(date);
  return Number.isFinite(parsed.valueOf()) ? dateFormat.format(parsed) : date;
};

// Nested orbital paths use golden-angle spacing, like the seeds in a sunflower.
const orbits = Array.from({ length: 29 }, (_, index) => {
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    const points = Array.from({ length: 101 }, (_, step) => {
      const t = (step / 100) * Math.PI * 2;
      const x = 120 * Math.cos(t);
      const y = 56 * Math.sin(t);
      const tilt = angle / 7;
      const wobble = 10 * Math.sin(t * 3 + index / 7);
      return `${(218 + x * Math.cos(tilt) - (y + wobble) * Math.sin(tilt)).toFixed(1)},${(139 + x * Math.sin(tilt) + (y + wobble) * Math.cos(tilt)).toFixed(1)}`;
    });
    return points.join(' ');
});

function SignalField({ balanced }: { balanced: boolean }) {
  return (
    <svg viewBox="0 0 440 280" aria-hidden="true" className="pointer-events-none absolute -right-23 -top-11 h-[340px] w-[540px] sm:-right-5 sm:-top-13 lg:right-1 lg:w-[570px]">
      <defs>
        <radialGradient id="orb-haze"><stop stopColor="#5446b7" stopOpacity=".35" /><stop offset="1" stopColor="#5446b7" stopOpacity="0" /></radialGradient>
        <linearGradient id="orb-lines" x2="1" y2="1"><stop stopColor="#6353ff" /><stop offset=".49" stopColor="#b098ff" /><stop offset="1" stopColor="#596df0" /></linearGradient>
        <pattern id="orb-grid" width="23" height="23" patternUnits="userSpaceOnUse"><path d="M23 0H0v23" fill="none" stroke="#a6a5ef" strokeOpacity=".12" /></pattern>
        <radialGradient id="orb-fade"><stop offset=".26" stopColor="white" /><stop offset="1" stopColor="black" /></radialGradient>
        <mask id="orb-grid-mask"><rect width="440" height="280" fill="url(#orb-fade)" /></mask>
      </defs>
      <rect width="440" height="280" fill="url(#orb-grid)" mask="url(#orb-grid-mask)" />
      <circle cx="218" cy="139" r="138" fill="url(#orb-haze)" />
      <circle cx="218" cy="139" r="129" fill="none" stroke="#9994fa" strokeOpacity=".32" strokeDasharray="1 5" />
      <path d="M56 139h324M218 8v262" stroke="#9994fa" strokeOpacity=".19" strokeDasharray="3 6" />
      {orbits.map((points, index) => <polyline key={index} points={points} fill="none" stroke="url(#orb-lines)" strokeWidth=".7" opacity={.29 + (index % 6) / 15} />)}
      <circle cx="329" cy="91" r="2.4" fill="#e0dcff" /><circle cx={balanced ? 107 : 130} cy={balanced ? 187 : 202} r="2.4" fill={balanced ? 'var(--color-signal-cyan)' : 'var(--color-signal-amber)'} />
      <path d="M372 61h10m-5-5v10M62 209h10m-5-5v10" stroke="#a9a6dc" strokeOpacity=".7" />
    </svg>
  );
}

type Props = {
  state: LedgerState;
  balances: LedgerBalances;
  openEntry: () => void;
  openReports: () => void;
  openParties: () => void;
  openMemos: () => void;
  openRules: () => void;
};

export function CommandCentre({ state, balances: b, openEntry, openReports, openParties, openMemos, openRules }: Props) {
  const [activeAccount, setActiveAccount] = useState<number | null>(null);
  const accounts = [
    { label: 'Cash in hand', value: b.cash, fill: 'bg-signal-accent' },
    { label: 'Axis Bank', value: b.axis, fill: 'bg-signal-cyan' },
    { label: 'UCO Bank', value: b.uco, fill: 'bg-signal-blue' },
  ];
  const capacity = Math.max(1, ...accounts.map(a => Math.abs(a.value)));
  const metrics: { label: string; value: number; note: string; icon: MarkName; colour: string; action: () => void }[] = [
    { label: 'Net position', value: b.netInclConfirmedInterest, note: 'Including confirmed interest', icon: 'layers', colour: 'text-signal-accent', action: openReports },
    { label: 'Liquid funds', value: b.totalLiquid, note: 'Cash and bank accounts', icon: 'cash', colour: 'text-signal-cyan', action: openReports },
    { label: 'Receivables', value: b.debtorsPrincipal, note: 'Principal owed to you', icon: 'incoming', colour: 'text-signal-blue', action: openParties },
    { label: 'Payables', value: b.creditorsPrincipal, note: 'Principal owed by you', icon: 'outgoing', colour: 'text-signal-amber', action: openParties },
  ];
  const queue: { label: string; count: number; icon: MarkName; colour: string; action: () => void }[] = [
    { label: 'Pending transfers', count: state.pendingTransfers.filter(t => t.status === 'PENDING').length, icon: 'transfer', colour: 'text-signal-blue', action: openRules },
    { label: 'Unreconciled items', count: state.unreconciled.filter(d => d.status === 'UNRESOLVED').length, icon: 'rules', colour: 'text-signal-amber', action: openRules },
    { label: 'Future memos', count: state.futureMemos.filter(m => m.status !== 'PROMOTED').length, icon: 'note', colour: 'text-signal-accent', action: openMemos },
  ];
  const recent = state.vouchers.slice(-4).reverse();
  const openingOnly = state.vouchers.length > 0 && state.vouchers.every(v => v.mode === 'OPENING');

  return (
    <div className="space-y-5">
      <section aria-labelledby="overview-title" className="relative isolate flex min-h-[245px] flex-col justify-center overflow-hidden rounded-2xl border border-signal-line bg-signal-hero px-5 py-7 sm:px-8">
        <div className="absolute inset-y-0 right-0 -z-10 hidden w-[65%] sm:block"><SignalField balanced={b.isBalanced} /></div>
        <div className="relative max-w-[430px]">
          <div className="mb-4 flex items-center gap-2 font-mono text-xs font-semibold tracking-[.15em] text-signal-accent"><span className="h-1.5 w-1.5 rotate-45 bg-current" /> FINANCE / COMMAND CENTRE</div>
          <h1 id="overview-title" className="font-display text-[2.7rem] leading-[.98] tracking-[-.045em] text-signal-ink sm:text-[3.45rem]">Financial <span className="italic text-signal-accent">overview.</span></h1>
          <p className="mt-4 max-w-[350px] text-sm leading-6 text-signal-muted">See where your money sits, what’s due, and what needs your attention.</p>
          <button type="button" onClick={openEntry} className={`${primaryButton} mt-5`}><Mark name="plus" className="size-[17px]" /> New entry</button>
        </div>
        <button type="button" onClick={openReports} aria-label={`${b.isBalanced ? 'Debits and credits are balanced' : 'Ledger is out of balance'}: open reports`} className={`${subtleButton} relative mt-3 self-start bg-signal-base sm:self-end lg:absolute lg:right-6 lg:bottom-5`}>
          <Mark name={b.isBalanced ? 'check' : 'warning'} className={`size-4 ${b.isBalanced ? 'text-signal-cyan' : 'text-signal-amber'}`} />
          {b.isBalanced ? 'Debits and credits are balanced' : 'Ledger is out of balance'} <Mark name="diagonal" className="size-4" />
        </button>
      </section>

      <section aria-label="Key ledger figures" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(metric => (
          <button key={metric.label} type="button" onClick={metric.action} className={`${panel} min-w-0 p-4 text-left hover:border-signal-accent/60`}>
            <span className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-medium text-signal-muted"><span className={`grid size-8 shrink-0 place-items-center rounded-lg bg-signal-raised ${metric.colour}`}><Mark name={metric.icon} className="size-[17px]" /></span>{metric.label}</span>
              <Mark name="diagonal" className="size-4 shrink-0 text-signal-muted" />
            </span>
            <span className="mt-3 block break-words font-mono text-[clamp(1.125rem,2.4vw,1.6rem)] font-semibold leading-tight tracking-[-.065em] text-signal-ink">{formatINR(metric.value)}</span>
            <span className="mt-1.5 block text-sm leading-5 text-signal-muted">{metric.note}</span>
          </button>
        ))}
      </section>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section aria-labelledby="liquidity-title" className={`${panel} min-w-0 p-5`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h2 id="liquidity-title" className="text-xl font-semibold text-signal-ink">Liquidity by account</h2><p className="mt-1 text-sm text-signal-muted">Local ledger · Current balances in INR</p></div>
            <button type="button" onClick={openReports} className={subtleButton}>Open reports <Mark name="diagonal" className="size-4" /></button>
          </div>
          <div className="mt-4 grid gap-1">
            {accounts.map((account, i) => (
              <button key={account.label} type="button" aria-pressed={activeAccount === i} onClick={() => setActiveAccount(activeAccount === i ? null : i)} className="w-full rounded-lg px-2 py-2 text-left hover:bg-signal-raised aria-pressed:bg-signal-raised">
                <span className="flex flex-wrap items-center justify-between gap-x-2 text-sm"><span className="text-signal-muted">{account.label}</span><span className="font-mono font-medium text-signal-ink">{formatINR(account.value)}</span></span>
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-signal-track" aria-hidden="true"><span className={`block h-full rounded-full ${account.fill}`} style={{ width: `${Math.abs(account.value) / capacity * 100}%` }} /></span>
              </button>
            ))}
          </div>
          <p aria-live="polite" className="mt-3 border-t border-signal-line pt-3 text-sm leading-5 text-signal-muted">
            {activeAccount === null ? 'Bar length shows balance magnitude. Select an account for details.' : `${accounts[activeAccount].label}: ${formatINR(accounts[activeAccount].value)}${accounts[activeAccount].value < 0 ? ' (negative balance)' : ''}.`}
          </p>
        </section>

        <section aria-labelledby="queue-title" className={`${panel} min-w-0 p-5`}>
          <div><h2 id="queue-title" className="text-xl font-semibold text-signal-ink">Needs attention</h2><p className="mt-1 text-sm text-signal-muted">Items to review in the local ledger</p></div>
          <div className="mt-4 divide-y divide-signal-line">
            {queue.map(item => (
              <button key={item.label} type="button" onClick={item.action} className="flex min-h-[54px] w-full items-center gap-2.5 rounded-md py-2 text-left text-sm text-signal-ink hover:bg-signal-raised">
                <span className={`grid size-8 shrink-0 place-items-center rounded-lg bg-signal-raised ${item.colour}`}><Mark name={item.icon} className="size-[17px]" /></span>
                <span className="min-w-0 flex-1">{item.label}</span>
                <span className="font-mono text-signal-muted">{item.count}</span><Mark name="chevron" className="size-4 shrink-0 text-signal-muted" />
              </button>
            ))}
          </div>
        </section>
      </div>

      <section aria-labelledby="activity-title" className={`${panel} min-w-0 p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h2 id="activity-title" className="text-xl font-semibold text-signal-ink">Recent activity</h2><p className="mt-1 text-sm text-signal-muted">{openingOnly ? 'Starter opening balances · Not synced to Zoho Books' : 'Latest vouchers in the local ledger'}</p></div>
          <button type="button" onClick={openReports} className={subtleButton}>View ledger <Mark name="right" className="size-4" /></button>
        </div>
        {recent.length ? (
          <ul className="mt-3 divide-y divide-signal-line">
            {recent.map(voucher => (
              <li key={voucher.voucherId} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-signal-raised text-signal-accent"><Mark name="note" className="size-[18px]" /></span>
                <span className="min-w-[120px] flex-1 break-words text-signal-ink">{voucher.mode === 'OPENING' ? 'Opening balance' : voucher.userRemark || voucher.aiRemark || voucher.voucherId}<span className="mt-0.5 block text-signal-muted">{showDate(voucher.date)} · {voucher.status === 'POSTED' ? 'Posted' : 'Reversed'}</span></span>
                <span className="font-mono text-signal-ink">{voucher.mode === 'OPENING' ? '—' : formatINR(voucher.totalAmount)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-4 text-sm text-signal-muted">No vouchers yet. Post an entry to see it here.</p>}
      </section>
    </div>
  );
}
