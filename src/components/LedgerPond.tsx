import { useId, useState } from 'react';
import { formatINR } from '../ledger/engine';
import type { LedgerBalances } from '../ledger/types';
import { Mark } from './Mark';
import { AnimatedINR } from './ui';

export function LedgerPond({ balances, onParties }: { balances: LedgerBalances; onParties: () => void }) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const accounts = [
    { label: 'Cash in hand', amount: balances.cash, colour: 'var(--color-signal-accent)' },
    { label: 'Axis Bank', amount: balances.axis, colour: 'var(--color-signal-cyan)' },
    { label: 'UCO Bank', amount: balances.uco, colour: 'var(--color-signal-blue)' },
  ];
  const scale = Math.max(1, ...accounts.map(account => account.amount));
  const flowScale = Math.max(1, balances.debtorsPrincipal, balances.creditorsPrincipal);

  return (
    <figure className="mt-4" aria-label="Liquidity pond">
      <svg viewBox="0 0 440 170" aria-hidden="true" className="block max-h-52 w-full rounded-xl bg-signal-base">
        <defs>
          <pattern id={`${id}-hatch`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><path d="M0 0V7" stroke="var(--color-signal-rose)" strokeWidth="2" opacity=".45" /></pattern>
        </defs>
        <path d="M8 48C94 22 113 74 220 48S354 65 432 42" fill="none" stroke="var(--color-signal-accent)" opacity=".6" strokeWidth={1 + 5 * balances.debtorsPrincipal / flowScale} />
        <path d="M8 143C95 119 126 156 220 139S341 114 432 141" fill="none" stroke="var(--color-signal-brass)" opacity=".65" strokeWidth={1 + 5 * balances.creditorsPrincipal / flowScale} />
        {accounts.map((account, index) => {
          const x = 83 + index * 137;
          const height = Math.max(0, account.amount) / scale * 56;
          const clip = `${id}-pool-${index}`;
          return (
            <g key={account.label}>
              <clipPath id={clip}><rect x={x - 46} y="69" width="92" height="56" rx="19" /></clipPath>
              <rect x={x - 46} y="69" width="92" height="56" rx="19" fill={account.amount < 0 ? `url(#${id}-hatch)` : 'var(--color-signal-panel)'} stroke={active === index ? account.colour : 'var(--color-signal-line)'} strokeWidth={active === index ? 2 : 1} />
              {height > 0 && <g clipPath={`url(#${clip})`}>
                <path d={`M${x - 46} ${125 - height} q23 -6 46 0 t46 0 V125 h-92Z`} fill={account.colour} fillOpacity=".26" />
                <path d={`M${x - 46} ${125 - height} q23 -6 46 0 t46 0`} fill="none" stroke={account.colour} strokeWidth="2" />
              </g>}
            </g>
          );
        })}
      </svg>
      <div className="mt-2 grid gap-1 min-[500px]:grid-cols-3">
        {accounts.map((account, index) => (
          <button type="button" key={account.label} aria-pressed={active === index} onClick={() => setActive(active === index ? null : index)} className="flex min-h-12 min-w-0 flex-wrap items-center justify-between gap-x-3 rounded-lg border border-signal-line px-2.5 py-2 text-left text-sm hover:bg-signal-raised aria-pressed:border-signal-accent aria-pressed:bg-signal-raised min-[500px]:block">
            <span className="block text-signal-muted">{account.label}</span>
            <span className={`block break-words font-semibold tabular-nums ${account.amount < 0 ? 'text-signal-rose' : 'text-signal-ink'}`}><AnimatedINR value={account.amount} /></span>
            {account.amount < 0 && <span className="block text-signal-rose">Negative balance</span>}
          </button>
        ))}
      </div>
      <figcaption className="mt-3 text-sm leading-5 text-signal-muted" aria-live="polite">
        {active === null ? 'Water levels compare posted balances. Hatched pools indicate negative balances.' : `${accounts[active].label}: ${formatINR(accounts[active].amount)}${accounts[active].amount < 0 ? ' (negative balance)' : ''}.`}
      </figcaption>
      <div className="mt-3 grid gap-1 border-t border-signal-line pt-2">
        {[{ label: 'Owed to you', value: balances.debtorsPrincipal, icon: 'incoming' as const, tone: 'text-signal-accent' }, { label: 'Owed by you', value: balances.creditorsPrincipal, icon: 'outgoing' as const, tone: 'text-signal-brass' }].map(flow => (
          <button key={flow.label} type="button" onClick={onParties} className="flex min-h-12 flex-wrap items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-signal-raised">
            <Mark name={flow.icon} className={`size-4 shrink-0 ${flow.tone}`} /><span className="flex-1">{flow.label}</span><span className="font-semibold tabular-nums"><AnimatedINR value={flow.value} /></span><Mark name="chevron" className="size-4 shrink-0 text-signal-muted" />
          </button>
        ))}
      </div>
    </figure>
  );
}
