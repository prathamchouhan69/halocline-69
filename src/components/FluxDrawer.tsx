import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { formatINR } from '../ledger/engine';
import { buildMonthlyInterestAccrualBreakdown, buildOverdueQueue } from '../ledger/upgrades';
import type { LedgerBalances, LedgerState } from '../ledger/types';
import { getCopy } from '../lib/i18n';
import { useTheme } from '../theme/ThemeProvider';
import { BottomSheet, Button } from './ui';
import { FluxLoadingParticle } from './ui/MotionPrimitives';
import { Mark } from './Mark';

type FluxMessage = {
  id: string;
  role: 'user' | 'flux';
  kind?: 'verified' | 'suggestion' | 'approval';
  heading?: string;
  body: string;
  metrics?: Array<{ label: string; value: string }>;
  source?: string;
  actionLabel?: string;
  actionTarget?: 'entry' | 'parties' | 'memos' | 'reports' | 'operations';
};

function answerQuery(
  query: string,
  state: LedgerState,
  b: LedgerBalances,
  isHi: boolean,
): FluxMessage[] {
  const q = query.trim().toLowerCase();
  const overdue = buildOverdueQueue(b.partyBalances, state.futureMemos, state.controls.openingDate);
  const dueNow = overdue.filter((item) => item.urgency === 'high' || item.urgency === 'medium');
  const accrual = buildMonthlyInterestAccrualBreakdown(state, b);
  const topDebtors = b.partyBalances
    .filter((p) => p.principalReceivable > 0)
    .sort((a, b2) => b2.principalReceivable - a.principalReceivable)
    .slice(0, 3);
  const idBase = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  // Cash & liquidity query
  if (q.includes('cash') || q.includes('bank') || q.includes('liquid') || q.includes('uco') || q.includes('axis') || q.includes('नकद') || q.includes('बैंक')) {
    return [
      {
        id: `${idBase}-v`,
        role: 'flux',
        kind: 'verified',
        heading: isHi ? 'नकद और बैंक शेष' : 'Liquid funds snapshot',
        body: isHi
          ? `सभी पोस्ट की गई जर्नल प्रविष्टियों के अनुसार कुल तरल निधि ${formatINR(b.totalLiquid)} है।`
          : `Posted cash and bank balances total ${formatINR(b.totalLiquid)} across 3 active accounts.`,
        metrics: [
          { label: 'UCO Bank', value: formatINR(b.uco) },
          { label: 'Axis Bank', value: formatINR(b.axis) },
          { label: isHi ? 'नकद' : 'Cash in hand', value: formatINR(b.cash) },
        ],
        source: `${state.journal.length} journal lines · as of ${state.controls.openingDate}`,
        actionLabel: isHi ? 'रिपोर्ट्स खोलें' : 'Open Reports',
        actionTarget: 'reports',
      },
    ];
  }

  // Interest accrual query
  if (q.includes('interest') || q.includes('bittu') || q.includes('accru') || q.includes('ब्याज')) {
    return [
      {
        id: `${idBase}-v`,
        role: 'flux',
        kind: 'verified',
        heading: isHi ? 'मासिक ब्याज सारांश' : 'Interest accrual breakdown',
        body: isHi
          ? `पुष्ट प्राप्य ब्याज ${formatINR(b.confirmedInterestReceivable)} है। ऑफ-लेजर मेमो अलग रखे गए हैं और शुद्ध स्थिति में नहीं जोड़े गए हैं।`
          : `Confirmed interest receivable stands at ${formatINR(b.confirmedInterestReceivable)}. Off-ledger future memos (${formatINR(accrual.offLedgerMemoTotal)}) are excluded until reviewed and posted.`,
        metrics: [
          { label: isHi ? 'प्राप्य पुष्ट ब्याज' : 'Confirmed receivable', value: formatINR(b.confirmedInterestReceivable) },
          { label: isHi ? 'ऑफ-लेजर मेमो' : 'Off-ledger memos', value: formatINR(accrual.offLedgerMemoTotal) },
          { label: isHi ? 'TBD अनिर्धारित' : 'TBD parties', value: `${accrual.tbdParties.length}` },
        ],
        source: `Derived from journal & memos · ${state.controls.openingDate}`,
        actionLabel: isHi ? 'ब्याज रिपोर्ट देखें' : 'Inspect accrual report',
        actionTarget: 'reports',
      },
      {
        id: `${idBase}-a`,
        role: 'flux',
        kind: 'approval',
        heading: isHi ? 'प्रमोशन के लिए मंज़ूरी आवश्यक' : 'Approval required before posting',
        body: isHi
          ? 'किसी भी ऑफ-लेजर मेमो (जैसे Bittu) को खाते में जोड़ने से पहले आपकी स्पष्ट समीक्षा ज़रूरी है।'
          : 'Promoting any future memo to a posted voucher reduces net position and requires your explicit review on the Parties & ledger screen.',
        actionLabel: isHi ? 'मेमो समीक्षा करें' : 'Review future memos',
        actionTarget: 'memos',
      },
    ];
  }

  // Top debtors query
  if (q.includes('debtor') || q.includes('owe') || q.includes('top') || q.includes('देनदार')) {
    return [
      {
        id: `${idBase}-v`,
        role: 'flux',
        kind: 'verified',
        heading: isHi ? 'शीर्ष देनदार (मूलधन के अनुसार)' : 'Top debtors by principal',
        body: isHi
          ? `कुल प्राप्य मूलधन ${formatINR(b.debtorsPrincipal)} (${b.partyBalances.filter((p) => p.principalReceivable > 0).length} सक्रिय खाते) है।`
          : `Total receivables principal is ${formatINR(b.debtorsPrincipal)} across active debtor accounts.`,
        metrics: topDebtors.map((d) => ({ label: d.canonicalName, value: formatINR(d.principalReceivable) })),
        source: `Local party ledger · ${state.controls.openingDate}`,
        actionLabel: isHi ? 'पार्टियाँ देखें' : 'Open Parties & ledger',
        actionTarget: 'parties',
      },
    ];
  }

  // Balance integrity query
  if (q.includes('balance') || q.includes('check') || q.includes('audit') || q.includes('संतुलन')) {
    return [
      {
        id: `${idBase}-v`,
        role: 'flux',
        kind: 'verified',
        heading: b.isBalanced
          ? (isHi ? 'खाता पूर्णतः संतुलित है' : 'Double-entry balance verified')
          : (isHi ? 'ध्यान दें: खाता असंतुलित है' : 'Out-of-balance warning'),
        body: b.isBalanced
          ? (isHi
            ? `डेबिट और क्रेडिट दोनों ${formatINR(b.totalJournalDebit)} पर बराबर हैं। कोई स्वचालित समायोजन नहीं किया गया है।`
            : `Total debits and total credits match exactly at ${formatINR(b.totalJournalDebit)}.`)
          : (isHi
            ? `डेबिट (${formatINR(b.totalJournalDebit)}) और क्रेडिट (${formatINR(b.totalJournalCredit)}) में अंतर है। कृपया तुरंत जाँच करें।`
            : `Debits (${formatINR(b.totalJournalDebit)}) and credits (${formatINR(b.totalJournalCredit)}) differ. Inspect vouchers before posting further entries.`),
        metrics: [
          { label: isHi ? 'कुल डेबिट' : 'Total DR', value: formatINR(b.totalJournalDebit) },
          { label: isHi ? 'कुल क्रेडिट' : 'Total CR', value: formatINR(b.totalJournalCredit) },
          { label: isHi ? 'शुद्ध (ब्याज सहित)' : 'Net incl. int.', value: formatINR(b.netInclConfirmedInterest) },
        ],
        source: `${state.journal.length} immutable journal lines`,
        actionLabel: isHi ? 'क्लोज़ और नियम' : 'Open Close & rules',
        actionTarget: 'operations',
      },
    ];
  }

  // Default / attention summary
  const pendingTransfers = state.pendingTransfers.filter((t) => t.status === 'PENDING').length;
  const unresolved = state.unreconciled.filter((d) => d.status === 'UNRESOLVED').length;
  const openMemos = state.futureMemos.filter((m) => m.status !== 'PROMOTED').length;
  return [
    {
      id: `${idBase}-v`,
      role: 'flux',
      kind: 'verified',
      heading: isHi ? 'समीक्षा के लिए वर्तमान स्थिति' : 'Current attention summary',
      body: isHi
        ? `इस समय ${dueNow.length} बकाया/देय रिमाइंडर और ${openMemos} लंबित भविष्य मेमो समीक्षा के लिए हैं।`
        : `${dueNow.length} overdue or upcoming reminder${dueNow.length === 1 ? '' : 's'} and ${openMemos} unpromoted future memo${openMemos === 1 ? '' : 's'} are currently open.`,
      metrics: [
        { label: isHi ? 'देय रिमाइंडर' : 'Due reminders', value: `${dueNow.length}` },
        { label: isHi ? 'लंबित ट्रांसफ़र' : 'Pending transfers', value: `${pendingTransfers}` },
        { label: isHi ? 'असत्यापित' : 'Unreconciled', value: `${unresolved}` },
        { label: isHi ? 'भविष्य मेमो' : 'Future memos', value: `${openMemos}` },
      ],
      source: `Local ledger · ${state.controls.openingDate}`,
      actionLabel: isHi ? 'रिमाइंडर देखें' : 'Review queue',
      actionTarget: 'memos',
    },
    {
      id: `${idBase}-s`,
      role: 'flux',
      kind: 'suggestion',
      heading: isHi ? 'सुझाया गया कदम' : 'Suggested next step',
      body: isHi
        ? 'बकाया वसूली के लिए WhatsApp रिमाइंडर कॉपी करें, या नई प्रविष्टि दर्ज करने से पहले ड्राफ़्ट की जाँच करें।'
        : 'Copy a ready-made WhatsApp reminder for the top due party, or draft a receipt in Transaction entry to review before posting.',
      actionLabel: isHi ? 'नई प्रविष्टि ड्राफ़्ट करें' : 'Draft new entry',
      actionTarget: 'entry',
    },
  ];
}

export function FluxDrawer({
  open,
  onClose,
  state,
  balances,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  state: LedgerState;
  balances: LedgerBalances;
  onNavigate: (target: 'entry' | 'parties' | 'memos' | 'reports' | 'operations') => void;
}) {
  const { lang } = useTheme();
  const copy = getCopy(lang);
  const isHi = lang === 'hi';
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [history, setHistory] = useState<FluxMessage[]>(() =>
    answerQuery('attention', state, balances, lang === 'hi'),
  );
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [open, history.length, thinking]);

  const quickPrompts = useMemo(
    () => [
      { key: 'attention', label: copy.flux.prompts.attention },
      { key: 'cash', label: copy.flux.prompts.cash },
      { key: 'interest', label: copy.flux.prompts.interest },
      { key: 'debtors', label: copy.flux.prompts.debtors },
      { key: 'balance', label: copy.flux.prompts.balance },
    ],
    [copy],
  );

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || thinking) return;
    const userMsg: FluxMessage = { id: `u-${Date.now()}`, role: 'user', body: trimmed };
    setHistory((prev) => [...prev.slice(-6), userMsg]);
    setInput('');
    setThinking(true);
    // Transient active state for Video 13 Flux particle feedback (zero idle loop).
    window.setTimeout(() => {
      const replies = answerQuery(trimmed, state, balances, isHi);
      setHistory((prev) => [...prev.slice(-6), ...replies]);
      setThinking(false);
    }, 280);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(input);
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={copy.flux.title}
      subtitle={copy.flux.subtitle}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => send(p.label)}
              className="min-h-10 rounded-lg border border-signal-line bg-signal-base px-3 text-xs font-medium text-signal-ink hover:bg-signal-raised cursor-pointer"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="max-h-[46dvh] space-y-3 overflow-y-auto pr-1" aria-live="polite">
          {history.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="ml-auto max-w-[85%] rounded-2xl bg-signal-raised px-4 py-2.5 text-sm text-signal-ink">
                  {msg.body}
                </div>
              );
            }
            const tagLabel =
              msg.kind === 'approval'
                ? copy.flux.approvalTag
                : msg.kind === 'suggestion'
                  ? copy.flux.suggestionTag
                  : copy.flux.verifiedTag;
            const toneClass =
              msg.kind === 'approval'
                ? 'border-signal-amber/45 bg-signal-base'
                : msg.kind === 'suggestion'
                  ? 'border-signal-violet/35 bg-signal-base'
                  : 'border-signal-accent/35 bg-signal-hero/55';
            const tagTone =
              msg.kind === 'approval'
                ? 'text-signal-amber'
                : msg.kind === 'suggestion'
                  ? 'text-signal-violet'
                  : 'text-signal-accent';
            return (
              <div key={msg.id} className={`rounded-2xl border p-4 text-sm ${toneClass}`}>
                <p className={`flex items-center gap-1.5 text-xs font-semibold tracking-wide ${tagTone}`}>
                  <Mark
                    name={msg.kind === 'approval' ? 'warning' : msg.kind === 'suggestion' ? 'fluxResponding' : 'success'}
                    state={msg.kind === 'approval' ? 'warning' : msg.kind === 'suggestion' ? 'default' : 'success'}
                    className="size-4 shrink-0"
                  />
                  <span>{tagLabel}</span>
                </p>
                {msg.heading && <p className="flux-question mt-1.5">{msg.heading}</p>}
                <p className={msg.kind === 'suggestion' ? 'flux-guidance mt-1' : 'flux-response mt-1'}>{msg.body}</p>
                {msg.metrics && msg.metrics.length > 0 && (
                  <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-signal-line pt-3">
                    {msg.metrics.map((m) => (
                      <div key={m.label}>
                        <dt className="text-xs text-signal-muted">{m.label}</dt>
                        <dd className="rta-type-financial text-sm font-semibold text-signal-ink">{m.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  {msg.source && <span className="flux-meta">{msg.source}</span>}
                  {msg.actionLabel && msg.actionTarget && (
                    <Button
                      type="button"
                      size="sm"
                      variant={msg.kind === 'approval' ? 'primary' : 'secondary'}
                      onClick={() => {
                        onClose();
                        onNavigate(msg.actionTarget!);
                      }}
                    >
                      {msg.actionLabel}
                      <Mark name="right" className="size-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {thinking && (
            <div className="rounded-2xl border border-signal-accent/35 bg-signal-hero/35 px-4 py-3">
              <FluxLoadingParticle
                active={thinking}
                label={isHi ? 'खाता पढ़ा जा रहा है…' : 'Reading verified ledger…'}
              />
            </div>
          )}
          <div ref={threadEndRef} aria-hidden="true" />
        </div>

        <form onSubmit={handleSubmit} className="flex gap-2 border-t border-signal-line pt-3">
          <input
            aria-label={copy.flux.placeholder}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={copy.flux.placeholder}
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-signal-line bg-signal-base px-3 text-sm text-signal-ink placeholder:text-signal-muted"
          />
          <Button type="submit" variant="primary" disabled={thinking} haptic>
            <Mark
              name={thinking ? 'fluxThinking' : 'flux'}
              state={thinking ? 'flux-thinking' : 'default'}
              className="size-4"
            />
            {copy.flux.ask}
          </Button>
        </form>

        <p className="flux-meta leading-relaxed">{copy.flux.offlineNote}</p>
      </div>
    </BottomSheet>
  );
}
