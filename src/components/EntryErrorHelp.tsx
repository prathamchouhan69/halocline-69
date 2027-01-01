import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, ArrowRight, Plus, Search, Sparkles, X } from './Mark';
import { formatINR } from '../ledger/engine';
import { extractUnknownPartyCandidate, suggestPartiesForPrompt } from '../ledger/parser';
import type { ComputedPartyBalance, PartyRecord } from '../ledger/types';

export interface SyntaxHelpCard {
  id: string;
  code: string;
  title: string;
  example: string;
  hint: string;
}

const SYNTAX_HELP_CARDS: SyntaxHelpCard[] = [
  {
    id: 'received',
    code: 'R',
    title: 'Received money',
    example: 'Rama gave me 5k cash',
    hint: 'Also: "Rama ne 5k diye", "paid me", "from Billu"',
  },
  {
    id: 'paid',
    code: 'P / G',
    title: 'Paid or given',
    example: 'Paid Papa 10k UCO',
    hint: 'Creditors auto-route to Paid; debtors to Given',
  },
  {
    id: 'expense',
    code: 'E',
    title: 'Quick expense',
    example: 'Fuel 500 cash',
    hint: 'Works for chai, lunch, shopping, bills, rent & more',
  },
  {
    id: 'interest',
    code: 'IP / T',
    title: 'Interest or transfer',
    example: 'Bittu 2.7k interest cash',
    hint: 'Or "Transfer 1k UCO to Cash" · supports ₹, k, lakh',
  },
];

function partyBalanceLabel(bal: ComputedPartyBalance | undefined): string {
  if (!bal) return '';
  if (bal.principalReceivable > 0) return `owed ${formatINR(bal.principalReceivable)}`;
  if (bal.principalPayable > 0) return `you owe ${formatINR(bal.principalPayable)}`;
  return 'Settled';
}

interface EntryErrorHelpProps {
  errorMsg: string;
  prompt: string;
  parties: PartyRecord[];
  partyBalances: ComputedPartyBalance[];
  onPickParty: (party: PartyRecord) => void;
  onQuickAddParty?: (name: string, type: PartyRecord['type']) => void;
  onApplyExample: (example: string) => void;
  onOpenSimpleForm: () => void;
  onDismiss: () => void;
}

export function EntryErrorHelp({
  errorMsg,
  prompt,
  parties,
  partyBalances,
  onPickParty,
  onQuickAddParty,
  onApplyExample,
  onOpenSimpleForm,
  onDismiss,
}: EntryErrorHelpProps) {
  const reduced = useReducedMotion();
  const [newPartyType, setNewPartyType] = useState<'Debtor' | 'Creditor'>('Debtor');

  const balMap = useMemo(() => {
    const map = new Map<string, ComputedPartyBalance>();
    for (const pb of partyBalances) map.set(pb.partyCode, pb);
    return map;
  }, [partyBalances]);

  const suggestions = useMemo(
    () => suggestPartiesForPrompt(prompt, parties, 6),
    [prompt, parties],
  );

  const candidateName = useMemo(() => {
    const cand = extractUnknownPartyCandidate(prompt);
    if (!cand) return null;
    const lc = cand.toLowerCase();
    const exists = parties.some(
      (p) =>
        p.canonicalName.toLowerCase() === lc ||
        p.mnemonic.toLowerCase() === lc ||
        p.aliases.some((a) => a.toLowerCase() === lc),
    );
    return exists ? null : cand;
  }, [prompt, parties]);

  return (
    <motion.section
      role="alert"
      aria-live="polite"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={reduced ? { duration: 0.14 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-signal-rose/40 bg-signal-panel p-4 sm:p-5 space-y-4"
    >
      {/* Error header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl border border-signal-rose/35 bg-signal-rose/10 text-signal-rose">
            <AlertTriangle className="size-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-signal-ink">
              Couldn&apos;t build an entry yet
            </h3>
            <p className="mt-0.5 text-sm leading-relaxed text-signal-muted">
              {errorMsg}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss error help"
          className="grid size-10 shrink-0 place-items-center rounded-xl text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Quick-create new party directly from prompt */}
      {candidateName && onQuickAddParty && (
        <div className="rounded-xl border border-signal-cyan/40 bg-signal-cyan/10 p-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-signal-ink">
              New party detected: <span className="text-signal-cyan">&ldquo;{candidateName}&rdquo;</span>
            </p>
            <div className="mt-1.5 inline-flex rounded-lg border border-signal-line bg-signal-base p-0.5">
              {(['Debtor', 'Creditor'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNewPartyType(t)}
                  className={`min-h-8 rounded-md px-2.5 text-[11px] font-semibold cursor-pointer ${
                    newPartyType === t
                      ? 'bg-signal-accent text-signal-action'
                      : 'text-signal-muted hover:text-signal-ink'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onQuickAddParty(candidateName, newPartyType)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-signal-accent px-3.5 text-xs font-bold text-signal-action hover:bg-signal-accent-hover cursor-pointer"
          >
            <Plus className="size-3.5" />
            Add &ldquo;{candidateName}&rdquo; &amp; continue
          </button>
        </div>
      )}

      {/* Autocomplete party name suggestions */}
      {suggestions.parties.length > 0 && (
        <div className="space-y-2 border-t border-signal-line/70 pt-3.5">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-signal-ink">
            <Search className="size-3.5 text-signal-accent" />
            {suggestions.matchedFromPrompt
              ? 'Did you mean one of these parties?'
              : 'Tap a party to insert into your prompt'}
          </p>
          <div className="flex flex-wrap gap-2" aria-label="Party suggestions">
            {suggestions.parties.map((party) => {
              const label = partyBalanceLabel(balMap.get(party.partyCode));
              return (
                <button
                  key={party.partyCode}
                  type="button"
                  onClick={() => onPickParty(party)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-signal-line bg-signal-base px-3 py-1.5 text-left transition-colors hover:border-signal-accent hover:bg-signal-raised cursor-pointer"
                >
                  <span className="text-xs font-semibold text-signal-ink">
                    {party.canonicalName}
                  </span>
                  {label && (
                    <span className="font-mono text-[11px] tabular-nums text-signal-muted">
                      {label}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive syntax help cards */}
      <div className="space-y-2.5 border-t border-signal-line/70 pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-signal-ink">
            <Sparkles className="size-3.5 text-signal-cyan" />
            Try one of these formats
          </p>
          <button
            type="button"
            onClick={onOpenSimpleForm}
            className="text-xs font-semibold text-signal-accent hover:underline cursor-pointer"
          >
            Open simple form
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {SYNTAX_HELP_CARDS.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onApplyExample(card.example)}
              className="group flex min-h-[76px] flex-col items-start justify-between rounded-xl border border-signal-line bg-signal-base p-3 text-left transition-colors hover:border-signal-accent hover:bg-signal-raised cursor-pointer"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="rounded-md border border-signal-line bg-signal-panel px-1.5 py-0.5 font-mono text-[11px] font-bold text-signal-accent">
                    {card.code}
                  </span>
                  <span className="text-xs font-semibold text-signal-ink truncate">
                    {card.title}
                  </span>
                </div>
                <ArrowRight className="size-3.5 shrink-0 text-signal-muted transition-transform group-hover:translate-x-0.5 group-hover:text-signal-accent" />
              </div>
              <div className="mt-1.5 w-full">
                <div className="font-mono text-xs font-semibold text-signal-cyan">
                  &ldquo;{card.example}&rdquo;
                </div>
                <div className="mt-0.5 text-[11px] leading-snug text-signal-muted">
                  {card.hint}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </motion.section>
  );
}
