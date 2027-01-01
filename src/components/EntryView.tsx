import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Mic, MicOff, Plus, RotateCcw, Sparkles, Check, AlertTriangle, CornerDownLeft, Trash2, X } from './Mark';
import {
  computeBalances,
  formatINR,
  postDraft,
  previewDraft,
  round2,
} from '../ledger/engine';
import {
  loadSavedTemplates,
  persistSavedTemplates,
  type SavedTemplate,
} from '../ledger/extras';
import { applyClarificationAnswer, parseShorthandPrompt } from '../ledger/parser';
import { looksLikeBankSms, parseBankSmsToDraft } from '../ledger/upgrades';
import { trackEvent } from '../lib/analytics';
import { ConfettiBurst, useToast } from './ui';
import { getCurrentIdToken } from '../services/googleAuth';
import {
  ClarificationQuestion,
  DraftSplit,
  InterestTreatment,
  LedgerState,
  LiquidAccountCode,
  ParseResponse,
  QaTurn,
  SplitKind,
  VoucherDraft,
} from '../ledger/types';

interface EntryViewProps {
  state: LedgerState;
  onStateChange: (next: LedgerState) => void;
  onJumpToCorrection: (voucherId: string) => void;
  geminiAvailable: boolean;
  preloadedDraft?: VoucherDraft | null;
  onConsumePreloadedDraft?: () => void;
}

const EDITABLE_MODES: Array<{ value: Exclude<NonNullable<VoucherDraft['mode']>, 'C' | 'CLOSE'>; label: string }> = [
  { value: 'R', label: 'R — Received from debtor' },
  { value: 'G', label: 'G — Given / loaned' },
  { value: 'P', label: 'P — Paid creditor' },
  { value: 'B', label: 'B — Borrowed' },
  { value: 'I', label: 'I — Interest (rec. / confirm TBD)' },
  { value: 'IP', label: 'IP — Interest paid / accrued' },
  { value: 'E', label: 'E — Expense' },
  { value: 'T', label: 'T — Account transfer' },
  { value: 'X', label: 'X — Party offset (no cash)' },
  { value: 'H', label: 'H — Pending / held transfer' },
];

const EXAMPLE_PROMPTS: Array<{ label: string; prompt: string }> = [
  { label: 'Split R (Amit)', prompt: '31/12 R Amit 12000 C P10000 I2000' },
  { label: 'Ambiguous (Billu)', prompt: '5000 Billu C' },
  { label: 'Pass-through (Papa)', prompt: '10000 Papa through Anubhav by Axis' },
  { label: 'Paid Papa (UCO)', prompt: 'Paid Papa 10000 by UCO' },
  { label: 'Sourabh → Papa', prompt: 'Sourabh paid Papa 10000' },
  { label: 'Arpit → Rama', prompt: 'Arpit gave Rama 5000' },
  { label: 'Interest (Billu)', prompt: '2000 interest Billu cash' },
  { label: 'Transfer', prompt: 'T 1000 UCO to Cash' },
  { label: 'Expense (Fuel)', prompt: 'E 650 diesel cash' },
  { label: 'Pending (H)', prompt: 'H 2000 Rajat Axis' },
  { label: 'Axis Close 1000', prompt: 'Axis close 1000' },
];

const SHORTCUTS = [...EDITABLE_MODES.map(mode => ({ code: mode.value, label: mode.label.split(' — ')[1] })), { code: 'C', label: 'Correction' }];

export function EntryView({
  state,
  onStateChange,
  onJumpToCorrection,
  geminiAvailable,
  preloadedDraft,
  onConsumePreloadedDraft,
}: EntryViewProps) {
  const [prompt, setPrompt] = useState('');
  const [draft, setDraft] = useState<VoucherDraft | null>(null);
  const [question, setQuestion] = useState<ClarificationQuestion | null>(null);
  const [qaHistory, setQaHistory] = useState<QaTurn[]>([]);
  const [parseEngine, setParseEngine] = useState<'shorthand' | 'gemini' | 'promoted' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const promptInput = useRef<HTMLTextAreaElement>(null);
  const netDialog = useRef<HTMLDialogElement>(null);
  const netCancel = useRef<HTMLButtonElement>(null);
  const submittedDraft = useRef<VoucherDraft | null>(null);
  const [editing, setEditing] = useState(false);
  const [ackNet, setAckNet] = useState(false);
  const [ackNeg, setAckNeg] = useState(false);
  const [loadingGemini, setLoadingGemini] = useState(false);
  const [templates, setTemplates] = useState<SavedTemplate[]>(() => loadSavedTemplates());
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateLabel, setTemplateLabel] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const [quickFormOpen, setQuickFormOpen] = useState(false);
  const [qfMode, setQfMode] = useState<'R' | 'P' | 'G' | 'E' | 'T'>('R');
  const [qfParty, setQfParty] = useState('');
  const [qfAmount, setQfAmount] = useState('');
  const [qfSource, setQfSource] = useState<LiquidAccountCode>('UCO');
  const [qfDest, setQfDest] = useState<LiquidAccountCode>('CASH');
  const [qfCategory, setQfCategory] = useState(state.categories[0] || 'Fuel');
  const [qfNote, setQfNote] = useState('');
  const [confettiKey, setConfettiKey] = useState(0);
  const draftSectionRef = useRef<HTMLElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (draft && !question) {
      const t = window.setTimeout(() => {
        draftSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
      return () => window.clearTimeout(t);
    }
  }, [draft, question]);

  const handleParseSms = () => {
    const res = parseBankSmsToDraft(prompt, state);
    if (!res.ok || !res.draft) {
      setErrorMsg(res.error || 'Could not parse SMS.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setQuestion(null);
    setQaHistory([]);
    setDraft(res.draft);
    setParseEngine('shorthand');
    setEditing(!res.draft.partyCode && res.draft.mode !== 'E');
    setAckNet(false);
    setAckNeg(false);
    trackEvent('sms_parsed');
    toast('SMS parsed — review draft before posting.', 'info');
  };

  const handleQuickFormPreview = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = round2(Number(qfAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Enter a valid positive amount in Quick Entry.');
      return;
    }
    const party = qfParty ? state.parties.find((p) => p.partyCode === qfParty) : null;
    if ((qfMode === 'R' || qfMode === 'P' || qfMode === 'G') && !party) {
      setErrorMsg('Select a party for Received / Paid / Given.');
      return;
    }
    if (qfMode === 'T' && qfSource === qfDest) {
      setErrorMsg('Choose two different accounts for a transfer.');
      return;
    }
    const nextDraft: VoucherDraft = {
      draftId: `QF-${Date.now()}`,
      rawPrompt: qfNote.trim() || `Quick ${qfMode} ${amt} ${party?.canonicalName || qfCategory}`,
      mode: qfMode,
      date: state.controls.openingDate || new Date().toISOString().slice(0, 10),
      partyCode: party?.partyCode || null,
      partyName: party?.canonicalName || null,
      fromPartyCode: null,
      toPartyCode: null,
      amount: amt,
      source: qfSource,
      destination: qfMode === 'T' ? qfDest : null,
      splits: [
        qfMode === 'E'
          ? { kind: 'EXPENSE', amount: amt, category: qfCategory }
          : qfMode === 'T'
            ? { kind: 'TRANSFER', amount: amt }
            : { kind: 'PRINCIPAL', amount: amt },
      ],
      remark:
        qfNote.trim() ||
        (qfMode === 'T'
          ? `Transfer ${qfSource} → ${qfDest}`
          : qfMode === 'E'
            ? `${qfCategory} expense (${qfSource})`
            : `${qfMode === 'R' ? 'Received from' : qfMode === 'P' ? 'Paid to' : 'Given to'} ${party?.canonicalName}`),
      voucherModes: [qfMode],
      passThrough: null,
      reference: 'QUICK-FORM',
      originalVoucherId: null,
      closeCounts: null,
      netPositionWarning: null,
      missingFields: [],
    };
    setErrorMsg(null);
    setSuccessMsg(null);
    setQuestion(null);
    setQaHistory([]);
    setDraft(nextDraft);
    setParseEngine('shorthand');
    setEditing(false);
    setAckNet(false);
    setAckNeg(false);
    setQuickFormOpen(false);
    trackEvent('quick_entry_used');
    toast('Draft ready — review & tap Confirm.', 'info');
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const handleToggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      setVoiceNote(null);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: ((event: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
        onerror: ((event: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: ((event: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
        onerror: ((event: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNote('Voice dictation is not supported in this browser. Try Chrome or Edge.');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (event) => {
        const lastIdx = event.results.length - 1;
        const transcript = event.results[lastIdx]?.[0]?.transcript?.trim() || '';
        if (transcript) {
          setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
          setVoiceNote(`Heard: "${transcript}"`);
        }
      };
      rec.onerror = (event) => {
        const err = event.error || 'unknown';
        setVoiceNote(
          err === 'not-allowed'
            ? 'Microphone permission denied. Allow mic access in browser settings.'
            : `Voice input stopped (${err}).`,
        );
        setListening(false);
      };
      rec.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      setVoiceNote('Listening… speak e.g. "Paid Papa 5000 by UCO"');
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNote('Could not start microphone.');
    }
  };

  const handleSaveTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPrompt = prompt.trim();
    const cleanedLabel = templateLabel.trim() || cleanedPrompt.slice(0, 24);
    if (!cleanedPrompt) return;
    const next: SavedTemplate[] = [
      { id: `tpl-${Date.now()}`, label: cleanedLabel, prompt: cleanedPrompt },
      ...templates.filter((t) => t.prompt !== cleanedPrompt),
    ].slice(0, 20);
    setTemplates(next);
    persistSavedTemplates(next);
    setTemplateLabel('');
    setSavingTemplate(false);
  };

  const handleDeleteTemplate = (id: string) => {
    const next = templates.filter((t) => t.id !== id);
    setTemplates(next);
    persistSavedTemplates(next);
  };

  useEffect(() => {
    if (!preloadedDraft) return;
    setDraft(preloadedDraft);
    setPrompt(preloadedDraft.rawPrompt || preloadedDraft.remark || '');
    setQuestion(null);
    setQaHistory([]);
    setParseEngine('promoted');
    setErrorMsg(null);
    setSuccessMsg(null);
    setAckNet(false);
    setAckNeg(false);
    setEditing(false);
    onConsumePreloadedDraft?.();
  }, [preloadedDraft, onConsumePreloadedDraft]);

  const balances = computeBalances(state);
  const preview = draft ? previewDraft(draft, state) : null;

  const updateDraft = (patch: Partial<VoucherDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setAckNet(false);
    setAckNeg(false);
    setErrorMsg(null);
  };

  const handleModeChange = (nextMode: Exclude<NonNullable<VoucherDraft['mode']>, 'C' | 'CLOSE'>) => {
    if (!draft) return;
    const amt = round2(Number(draft.amount || 0));
    let nextSplits: DraftSplit[] = draft.splits;
    let nextSource = draft.source;
    let nextDest = draft.destination;
    if (nextMode === 'I') {
      nextSplits = [{ kind: 'INTEREST', amount: amt, interestTreatment: 'INCOME' }];
      if (!nextSource) nextSource = 'CASH';
    } else if (nextMode === 'IP') {
      nextSplits = [{ kind: 'INTEREST', amount: amt, interestTreatment: 'EXPENSE_PAID' }];
    } else if (nextMode === 'E') {
      nextSplits = [{ kind: 'EXPENSE', amount: amt, category: state.categories[0] || 'Misc' }];
      if (!nextSource) nextSource = 'CASH';
    } else if (nextMode === 'T') {
      nextSplits = [{ kind: 'TRANSFER', amount: amt }];
      if (!nextSource) nextSource = 'UCO';
      if (!nextDest || nextDest === nextSource) nextDest = nextSource === 'CASH' ? 'AXIS' : 'CASH';
    } else if (nextMode === 'X') {
      nextSplits = [{ kind: 'OFFSET', amount: amt }];
      nextSource = null;
      nextDest = null;
    } else if (nextMode === 'R' || nextMode === 'G' || nextMode === 'P' || nextMode === 'B') {
      nextSplits = [{ kind: 'PRINCIPAL', amount: amt }];
      if (!nextSource) nextSource = 'CASH';
    }
    updateDraft({
      mode: nextMode,
      voucherModes: [nextMode],
      source: nextSource,
      destination: nextDest,
      splits: nextSplits,
    });
  };

  const handleAmountChange = (raw: string) => {
    if (!draft) return;
    const val = raw === '' ? null : Number(raw);
    const nextSplits =
      draft.splits.length === 1 && val !== null && Number.isFinite(val)
        ? [{ ...draft.splits[0], amount: round2(val) }]
        : draft.splits;
    updateDraft({ amount: val, splits: nextSplits });
  };

  const handleSplitChange = (index: number, patch: Partial<DraftSplit>) => {
    if (!draft) return;
    const nextSplits = draft.splits.map((s, idx) => (idx === index ? { ...s, ...patch } : s));
    updateDraft({ splits: nextSplits });
  };

  const handleAddSplit = () => {
    if (!draft) return;
    const sumSoFar = round2(draft.splits.reduce((s, x) => s + round2(Number(x.amount || 0)), 0));
    const rem = Math.max(0, round2(Number(draft.amount || 0) - sumSoFar));
    const nextSplit: DraftSplit =
      draft.mode === 'R'
        ? { kind: 'INTEREST', amount: rem, interestTreatment: 'INCOME' }
        : draft.mode === 'E'
          ? { kind: 'EXPENSE', amount: rem, category: state.categories[0] || 'Misc' }
          : { kind: 'PRINCIPAL', amount: rem };
    updateDraft({ splits: [...draft.splits, nextSplit] });
  };

  const handleRemoveSplit = (index: number) => {
    if (!draft || draft.splits.length <= 1) return;
    updateDraft({ splits: draft.splits.filter((_, idx) => idx !== index) });
  };

  const splitSum = draft ? round2(draft.splits.reduce((s, x) => s + round2(Number(x.amount || 0)), 0)) : 0;
  const splitMismatch =
    draft && draft.mode === 'R' && draft.amount !== null && Math.abs(splitSum - round2(Number(draft.amount))) > 0.009;

  const resetComposer = () => {
    setDraft(null);
    setQuestion(null);
    setQaHistory([]);
    setParseEngine(null);
    setErrorMsg(null);
    setEditing(false);
    setAckNet(false);
    setAckNeg(false);
  };

  const applyParseResult = (res: ParseResponse, sourceEngine: 'shorthand' | 'gemini') => {
    setParseEngine(sourceEngine);
    setErrorMsg(null);
    setSuccessMsg(null);
    setAckNet(false);
    setAckNeg(false);
    setEditing(false);

    if (res.status === 'needs_clarification' && res.question && res.draft) {
      setDraft(res.draft);
      setQuestion(res.question);
      return;
    }

    if ((res.status === 'complete' || res.status === 'pending_transfer') && res.draft) {
      setDraft(res.draft);
      setQuestion(null);
      return;
    }

    setDraft(null);
    setQuestion(null);
    if (res.error?.message) {
      setErrorMsg(res.error.message);
    }
  };

  const handleParseShorthand = () => {
    setQaHistory([]);
    const res = parseShorthandPrompt(prompt, state);
    applyParseResult(res, 'shorthand');
  };

  const handleParseGemini = async (nextQaHistory: QaTurn[] = []) => {
    const trimmed = prompt.trim();
    if (!trimmed) {
      setErrorMsg('Enter a transaction prompt first.');
      return;
    }
    setLoadingGemini(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const idToken = await getCurrentIdToken();
      if (!idToken) {
        setErrorMsg('Sign in with Google (top-right Local ledger button) to use Gemini parsing, or use Parse Shorthand offline.');
        return;
      }
      const resp = await fetch('/api/parse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          prompt: trimmed,
          today: state.controls.openingDate,
          accounts: {
            CASH: { balance: balances.cash },
            AXIS: { balance: balances.axis },
            UCO: { balance: balances.uco },
          },
          parties: balances.partyBalances.map((p) => ({
            partyCode: p.partyCode,
            mnemonic: p.mnemonic,
            canonicalName: p.canonicalName,
            aliases: p.aliases,
            type: p.type,
            principalReceivable: p.principalReceivable,
            principalPayable: p.principalPayable,
            interestReceivable: p.interestReceivable,
            status: p.status,
            alert: p.alert,
          })),
          categories: state.categories,
          qaHistory: nextQaHistory,
        }),
      });
      const data = (await resp.json()) as ParseResponse;
      if (!resp.ok) {
        setErrorMsg(data?.error?.message || 'Gemini parse failed. Use Parse Shorthand for offline parsing.');
        return;
      }
      applyParseResult(data, 'gemini');
    } catch {
      setErrorMsg('Network error reaching Gemini parser. Use Parse Shorthand instead.');
    } finally {
      setLoadingGemini(false);
    }
  };

  const handleSelectOption = (option: string) => {
    if (!question || !draft) return;
    if (/^cancel$/i.test(option.trim())) {
      resetComposer();
      return;
    }
    const nextQa = [...qaHistory, { field: question.field, question: question.text, answer: option }];
    setQaHistory(nextQa);

    if (parseEngine === 'gemini') {
      void handleParseGemini(nextQa);
      return;
    }

    const res = applyClarificationAnswer(draft, question.field, option, state);
    applyParseResult(res, 'shorthand');
  };

  const handleConfirmPost = () => {
    if (!draft || submittedDraft.current === draft || !preview?.valid || (preview.requiresNetAck && !ackNet) || (preview.requiresNegativeAck && !ackNeg)) return;
    submittedDraft.current = draft;
    const result = postDraft(draft, state, {
      rawPrompt: prompt.trim() || draft.remark,
      acknowledgeNetDecrease: ackNet,
      acknowledgeNegativeBalance: ackNeg,
    });
    if (!result.ok) {
      submittedDraft.current = null;
      setErrorMsg(result.error || 'Unable to post voucher.');
      return;
    }
    onStateChange(result.state);
    trackEvent('entry_posted', { mode: draft.mode || 'unknown' });
    setConfettiKey((k) => k + 1);
    if (result.voucherId) {
      const msg = `Posted ${result.voucherId} · Journal balanced and dashboard refreshed.`;
      setSuccessMsg(msg);
      toast(`Posted ${result.voucherId} — ledger balanced!`);
    } else if (result.transferId) {
      const msg = `Saved pending transfer ${result.transferId} · Zero balance effect until finalized.`;
      setSuccessMsg(msg);
      toast(`Pending transfer ${result.transferId} saved.`, 'info');
    } else if (result.recResults) {
      const msg = `Daily close recorded · ${result.recResults}`;
      setSuccessMsg(msg);
      toast('Daily close recorded!');
    }
    setPrompt('');
    resetComposer();
  };

  const recentVouchers = state.vouchers.slice(-3).reverse();
  const recentParties = [...new Set(state.vouchers.slice().reverse().map(voucher => voucher.partyCode).filter(Boolean))]
    .map(code => state.parties.find(party => party.partyCode === code))
    .filter(party => party !== undefined)
    .slice(0, 4);
  const useShortcut = (value: string, prefix = false) => {
    resetComposer();
    setSuccessMsg(null);
    setPrompt(previous => prefix ? `${value} ${previous.trim().replace(/^(?:IP|[RGPBIETXCH])(?:\s+|$)/i, '')}` : `${previous.trim()}${previous.trim() ? ' ' : ''}${value} `);
    promptInput.current?.focus();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <ConfettiBurst fireKey={confettiKey} />
      {/* Left column: fast entry composer */}
      <div className="lg:col-span-7 space-y-5">
        <section className="relative isolate overflow-hidden rounded-2xl border border-signal-line bg-linear-to-br from-signal-hero to-signal-panel p-4 sm:p-6">
          <div className="mb-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-signal-accent">Fast entry · INR</p>
              <span className="text-xs text-signal-muted">Review before posting</span>
            </div>
            <h2 className="text-[clamp(1.5rem,4vw,2rem)] font-semibold tracking-tight text-signal-ink">What moved?</h2>
            <p className="text-base text-signal-muted">Write one line, paste a bank/UPI SMS, or use Quick form.</p>
          </div>

          <label htmlFor="entry-prompt" className="sr-only">
            Transaction prompt
          </label>
          <textarea
            ref={promptInput}
            id="entry-prompt"
            rows={3}
            value={prompt}
            onChange={(e) => { if (draft) resetComposer(); setSuccessMsg(null); setPrompt(e.target.value); }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                handleParseShorthand();
              }
            }}
            placeholder="e.g. R 2500 client cash — or paste a bank/UPI SMS"
            className="w-full rounded-lg border border-slate-300 bg-slate-50/50 px-3.5 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0f5132] focus:outline-none focus:ring-2 focus:ring-[#0f5132]/15 font-mono"
          />
          {looksLikeBankSms(prompt) && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-signal-cyan/40 bg-slate-50 px-3 py-2 text-xs text-slate-800">
              <span>Bank / UPI SMS detected. Review as a draft before posting.</span>
              <button
                type="button"
                onClick={handleParseSms}
                className="min-h-[34px] rounded-md bg-signal-accent px-3 font-semibold text-signal-action hover:bg-signal-accent-hover cursor-pointer"
              >
                Parse as SMS
              </button>
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Shorthand modes">
            {SHORTCUTS.map(mode => <button type="button" key={mode.code} onClick={() => useShortcut(mode.code, true)} aria-label={`${mode.code}: ${mode.label}`} title={mode.label} className="min-h-12 min-w-12 rounded-xl border border-signal-line bg-signal-panel px-2 font-mono text-sm font-medium text-signal-accent hover:bg-signal-raised motion-safe:active:scale-95">{mode.code}</button>)}
            <button
              type="button"
              aria-expanded={quickFormOpen}
              onClick={() => setQuickFormOpen(v => !v)}
              className="min-h-12 rounded-xl border border-signal-line bg-signal-raised px-3 text-xs font-semibold text-signal-ink hover:border-signal-accent cursor-pointer"
            >
              {quickFormOpen ? 'Hide quick form' : 'Quick form'}
            </button>
          </div>
          {quickFormOpen && (
            <form onSubmit={handleQuickFormPreview} className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {([
                  ['R', 'Received'],
                  ['P', 'Paid'],
                  ['G', 'Given'],
                  ['E', 'Expense'],
                  ['T', 'Transfer'],
                ] as const).map(([code, label]) => (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={qfMode === code}
                    onClick={() => setQfMode(code)}
                    className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                      qfMode === code
                        ? 'border-signal-accent bg-signal-accent text-signal-action'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {qfMode !== 'T' && qfMode !== 'E' ? (
                  <select
                    aria-label="Party"
                    value={qfParty}
                    onChange={(e) => setQfParty(e.target.value)}
                    className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                  >
                    <option value="">Select party…</option>
                    {state.parties
                      .filter((p) => (qfMode === 'P' ? p.type !== 'Debtor' : true))
                      .slice()
                      .sort((a, b) => (a.status === b.status ? a.canonicalName.localeCompare(b.canonicalName) : a.status === 'Active' ? -1 : 1))
                      .map((p) => (
                        <option key={p.partyCode} value={p.partyCode}>
                          {p.canonicalName} ({p.type}{p.status === 'Settled' ? ' · Settled' : ''})
                        </option>
                      ))}
                  </select>
                ) : qfMode === 'E' ? (
                  <select
                    aria-label="Expense category"
                    value={qfCategory}
                    onChange={(e) => setQfCategory(e.target.value)}
                    className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                  >
                    {state.categories.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                ) : (
                  <select
                    aria-label="Transfer destination"
                    value={qfDest}
                    onChange={(e) => setQfDest(e.target.value as LiquidAccountCode)}
                    className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                  >
                    <option value="CASH">To Cash</option>
                    <option value="AXIS">To Axis Bank</option>
                    <option value="UCO">To UCO Bank</option>
                  </select>
                )}
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  inputMode="decimal"
                  aria-label="Amount in INR"
                  placeholder="Amount (₹)"
                  value={qfAmount}
                  onChange={(e) => setQfAmount(e.target.value)}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono text-slate-900"
                />
                <select
                  aria-label="Account"
                  value={qfSource}
                  onChange={(e) => setQfSource(e.target.value as LiquidAccountCode)}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                >
                  <option value="UCO">{qfMode === 'T' ? 'From UCO Bank' : 'UCO Bank'}</option>
                  <option value="AXIS">{qfMode === 'T' ? 'From Axis Bank' : 'Axis Bank'}</option>
                  <option value="CASH">{qfMode === 'T' ? 'From Cash' : 'Cash in Hand'}</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-1.5" aria-label="Quick amount presets">
                {[100, 500, 1000, 2000, 5000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setQfAmount(String(amt))}
                    className="min-h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    +₹{amt.toLocaleString('en-IN')}
                  </button>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  aria-label="Optional remark"
                  placeholder="Optional remark"
                  value={qfNote}
                  onChange={(e) => setQfNote(e.target.value)}
                  className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                />
                <button
                  type="submit"
                  className="min-h-[40px] rounded-lg bg-[#0f5132] px-4 text-sm font-semibold text-white hover:bg-[#0c4128] cursor-pointer"
                >
                  Preview Draft
                </button>
              </div>
            </form>
          )}
          {recentParties.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm"><span className="text-signal-muted">Recent parties</span>{recentParties.map(party => <button type="button" key={party.partyCode} onClick={() => useShortcut(party.mnemonic || party.partyCode)} className="min-h-12 rounded-lg border border-signal-line px-3 hover:bg-signal-raised">{party.canonicalName}</button>)}</div>}

          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleParseShorthand}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 sm:px-5 py-2.5 rounded-lg bg-[#0f5132] text-white text-sm font-semibold hover:bg-[#0c4128] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CornerDownLeft className="w-4 h-4 shrink-0" />
              Parse Shorthand
            </button>

            <button
              type="button"
              onClick={() => void handleParseGemini([])}
              disabled={loadingGemini}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3 sm:px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm font-medium hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title={geminiAvailable ? 'Parse with server-side Gemini API' : 'Gemini is not configured; shorthand is available'}
            >
              <Sparkles className="w-4 h-4 shrink-0 text-[#0f5132]" />
              {loadingGemini ? 'Parsing...' : 'Parse (Gemini)'}
            </button>

            <button
              type="button"
              onClick={handleToggleVoice}
              aria-pressed={listening}
              aria-label={listening ? 'Stop voice dictation' : 'Start voice dictation'}
              title={listening ? 'Stop listening' : 'Dictate entry by voice (en-IN)'}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2.5 rounded-lg border text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                listening
                  ? 'border-red-300 bg-red-50 text-red-700 animate-pulse'
                  : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4 shrink-0" /> : <Mic className="w-4 h-4 shrink-0 text-[#0f5132]" />}
              {listening ? 'Listening…' : 'Voice'}
            </button>

            {(draft || question || prompt) && (
              <button
                type="button"
                onClick={() => {
                  setPrompt('');
                  resetComposer();
                  setSuccessMsg(null);
                  setVoiceNote(null);
                }}
                className="col-span-2 sm:col-span-1 inline-flex items-center justify-center min-h-[40px] px-3 py-2 text-sm text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
          {voiceNote && (
            <p role="status" className="mt-2 text-xs text-slate-600">
              {voiceNote}
            </p>
          )}

          <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <Bookmark className="w-3.5 h-3.5" />
                  Saved templates
                </p>
                {prompt.trim() && !savingTemplate && (
                  <button
                    type="button"
                    onClick={() => {
                      setTemplateLabel('');
                      setSavingTemplate(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f5132] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Save current as template
                  </button>
                )}
              </div>

              {savingTemplate && (
                <form onSubmit={handleSaveTemplate} className="mb-2.5 flex flex-col sm:flex-row gap-2">
                  <input
                    aria-label="Template name"
                    value={templateLabel}
                    onChange={(e) => setTemplateLabel(e.target.value)}
                    placeholder="Template label (e.g. Monthly Interest)"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#0f5132] text-white text-xs font-semibold hover:bg-[#0c4128] cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setSavingTemplate(false)}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {templates.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Type a frequent entry above and tap &ldquo;Save current as template&rdquo;.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {templates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50/50 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setPrompt(tpl.prompt);
                          setErrorMsg(null);
                          setSuccessMsg(null);
                        }}
                        title={tpl.prompt}
                        className="px-2.5 py-1.5 text-xs font-semibold text-[#0f5132] hover:bg-emerald-50 whitespace-nowrap cursor-pointer"
                      >
                        {tpl.label}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove template ${tpl.label}`}
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        className="px-1.5 py-1.5 text-slate-500 hover:text-red-700 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <p className="text-xs font-medium text-slate-500 mb-2">Quick sample prompts</p>
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLE_PROMPTS.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    onClick={() => {
                      setPrompt(ex.prompt);
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-red-700" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-signal-cyan/50 bg-signal-panel px-4 py-3 text-sm text-signal-ink motion-safe:animate-[ledger-arrive_240ms_ease-out]">
            <Check className="size-5 shrink-0 text-signal-cyan" />
            <span className="min-w-0 flex-1">{successMsg}</span>
            <button type="button" className="min-h-12 rounded-lg px-3 font-semibold text-signal-accent hover:bg-signal-raised" onClick={() => { setSuccessMsg(null); promptInput.current?.focus(); }}>Next entry</button>
          </div>
        )}

        {/* Single-question clarification card */}
        {question && draft && (
          <section className="rounded-xl border border-dashed border-signal-amber bg-signal-panel p-5 motion-safe:animate-[ledger-arrive_240ms_ease-out]" aria-live="polite">
            <div className="text-xs font-medium text-amber-800 mb-1">
              Clarification required · No balance effect
            </div>
            <button type="button" onClick={() => { resetComposer(); promptInput.current?.focus(); }} className="mt-2 min-h-12 rounded-lg px-3 text-sm text-signal-muted hover:bg-signal-raised">Cancel</button>
            <h3 className="text-base font-semibold text-slate-900 mb-4">{question.text}</h3>
            <div className="space-y-2">
              {question.options.map((opt, idx) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleSelectOption(opt)}
                  className={`w-full text-left min-h-[44px] px-4 py-2.5 rounded-lg border text-sm font-medium transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                    idx === 0
                      ? 'bg-[#0f5132] text-white border-[#0f5132] hover:bg-[#0c4128]'
                      : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span>
                    {opt}
                    {idx === 0 && <span className="ml-2 text-xs font-normal opacity-85">(Recommended)</span>}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0 opacity-75" />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Compact double-entry preview card */}
        {draft && !question && preview && (
          <section ref={draftSectionRef} className="rounded-2xl border border-dashed border-signal-line bg-signal-panel p-5 motion-safe:animate-[ledger-arrive_320ms_ease-out]">
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Draft preview · {draft.mode}
                </h3>
                <div className="text-xs text-slate-500 mt-0.5 font-mono">
                  {draft.date}
                  {draft.partyName ? ` · ${draft.partyName} (${draft.partyCode})` : ''}
                  {draft.source ? ` · ${draft.source}` : ''}
                  {draft.destination ? ` → ${draft.destination}` : ''}
                </div>
              </div>
              <span className="text-xs font-medium text-slate-600">
                {parseEngine === 'gemini'
                  ? 'Parsed by Gemini'
                  : parseEngine === 'promoted'
                    ? draft.sourceMemoId
                      ? `Promoted · ${draft.sourceMemoId}`
                      : 'Confirming TBD Interest'
                    : 'Parsed by Shorthand'}
              </span>
            </div>
            <p className="mt-3 text-sm font-semibold text-signal-brass">No balance effect</p>

            {/* Editable Draft Fields & Remark */}
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-medium text-slate-600">
                  {editing ? 'Edit draft fields (recalculates DR/CR & warnings live)' : 'Remark'}
                </span>
                {draft.mode !== 'CLOSE' && draft.mode !== 'C' && (
                  <button
                    type="button"
                    onClick={() => setEditing((v) => !v)}
                    className="text-xs font-semibold text-[#0f5132] hover:underline cursor-pointer"
                  >
                    {editing ? 'Done editing' : 'Edit fields'}
                  </button>
                )}
              </div>

              {editing && draft.mode !== 'CLOSE' && draft.mode !== 'C' ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="edit-mode" className="block text-xs font-medium text-slate-600 mb-1">Mode</label>
                      <select
                        id="edit-mode"
                        value={draft.mode || 'R'}
                        onChange={(e) => handleModeChange(e.target.value as Exclude<NonNullable<VoucherDraft['mode']>, 'C' | 'CLOSE'>)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      >
                        {EDITABLE_MODES.map((m) => (
                          <option key={m.value} value={m.value}>{m.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-date" className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                      <input
                        id="edit-date"
                        type="date"
                        value={draft.date}
                        onChange={(e) => updateDraft({ date: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono text-slate-900"
                      />
                    </div>

                    {draft.mode === 'X' ? (
                      <>
                        <div>
                          <label htmlFor="edit-from-party" className="block text-xs font-medium text-slate-600 mb-1">From Party</label>
                          <select
                            id="edit-from-party"
                            value={draft.fromPartyCode || ''}
                            onChange={(e) => updateDraft({ fromPartyCode: e.target.value || null })}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                          >
                            <option value="">Select party...</option>
                            {state.parties.map((p) => (
                              <option key={p.partyCode} value={p.partyCode}>{p.canonicalName} ({p.partyCode})</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="edit-to-party" className="block text-xs font-medium text-slate-600 mb-1">To Party</label>
                          <select
                            id="edit-to-party"
                            value={draft.toPartyCode || ''}
                            onChange={(e) => updateDraft({ toPartyCode: e.target.value || null })}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                          >
                            <option value="">Select party...</option>
                            {state.parties.map((p) => (
                              <option key={p.partyCode} value={p.partyCode}>{p.canonicalName} ({p.partyCode})</option>
                            ))}
                          </select>
                        </div>
                      </>
                    ) : draft.mode !== 'T' ? (
                      <div>
                        <label htmlFor="edit-party" className="block text-xs font-medium text-slate-600 mb-1">Party</label>
                        <select
                          id="edit-party"
                          value={draft.partyCode || ''}
                          onChange={(e) => {
                            const found = state.parties.find((p) => p.partyCode === e.target.value);
                            updateDraft({
                              partyCode: found?.partyCode || null,
                              partyName: found?.canonicalName || null,
                            });
                          }}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        >
                          <option value="">None / Select party...</option>
                          {state.parties.map((p) => (
                            <option key={p.partyCode} value={p.partyCode}>{p.canonicalName} ({p.partyCode})</option>
                          ))}
                        </select>
                      </div>
                    ) : null}

                    <div>
                      <label htmlFor="edit-amount" className="block text-xs font-medium text-slate-600 mb-1">Amount (₹)</label>
                      <input
                        id="edit-amount"
                        type="number"
                        step="0.01"
                        min="0"
                        value={draft.amount ?? ''}
                        onChange={(e) => handleAmountChange(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono text-slate-900"
                      />
                    </div>

                    {draft.mode !== 'X' && (
                      <div>
                        <label htmlFor="edit-source" className="block text-xs font-medium text-slate-600 mb-1">
                          {draft.mode === 'T' ? 'Source Account' : 'Account'}
                        </label>
                        <select
                          id="edit-source"
                          value={draft.source || ''}
                          onChange={(e) => updateDraft({ source: (e.target.value || null) as LiquidAccountCode | null })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        >
                          <option value="">None (non-cash accrual)</option>
                          <option value="CASH">Cash in Hand (CASH)</option>
                          <option value="AXIS">Axis Bank (AXIS)</option>
                          <option value="UCO">UCO Bank (UCO)</option>
                        </select>
                      </div>
                    )}

                    {(draft.mode === 'T' || draft.mode === 'H') && (
                      <div>
                        <label htmlFor="edit-dest" className="block text-xs font-medium text-slate-600 mb-1">Destination Account</label>
                        <select
                          id="edit-dest"
                          value={draft.destination || ''}
                          onChange={(e) => updateDraft({ destination: (e.target.value || null) as LiquidAccountCode | null })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        >
                          <option value="">None</option>
                          <option value="CASH">Cash in Hand (CASH)</option>
                          <option value="AXIS">Axis Bank (AXIS)</option>
                          <option value="UCO">UCO Bank (UCO)</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Dynamic Splits Editor */}
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700">
                        Splits ({draft.splits.length})
                      </span>
                      <div className="flex items-center gap-2">
                        {draft.amount !== null && (
                          <span
                            className={`text-[11px] font-mono tabular-nums font-medium ${
                              Math.abs(splitSum - round2(Number(draft.amount))) <= 0.009
                                ? 'text-emerald-700'
                                : 'text-red-700'
                            }`}
                          >
                            Sum {formatINR(splitSum, true)} / {formatINR(draft.amount, true)}
                            {splitMismatch ? ' (Mismatch)' : ' (OK)'}
                          </span>
                        )}
                        {draft.mode === 'R' && (
                          <button
                            type="button"
                            onClick={handleAddSplit}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0f5132] hover:underline cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            Add Split
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      {draft.splits.map((sp, idx) => (
                        <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                          <select
                            aria-label={`Split ${idx + 1} kind`}
                            value={sp.kind}
                            onChange={(e) => handleSplitChange(idx, { kind: e.target.value as SplitKind })}
                            className="col-span-4 sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                          >
                            <option value="PRINCIPAL">Principal</option>
                            <option value="INTEREST">Interest</option>
                            <option value="EXPENSE">Expense</option>
                            <option value="TRANSFER">Transfer</option>
                            <option value="OFFSET">Offset</option>
                          </select>
                          <input
                            aria-label={`Split ${idx + 1} amount`}
                            type="number"
                            step="0.01"
                            min="0"
                            value={sp.amount}
                            onChange={(e) => handleSplitChange(idx, { amount: Number(e.target.value) })}
                            className="col-span-3 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono"
                          />
                          <div className="col-span-4 sm:col-span-5">
                            {sp.kind === 'INTEREST' ? (
                              <select
                                aria-label={`Split ${idx + 1} interest treatment`}
                                value={sp.interestTreatment || (draft.mode === 'IP' ? 'EXPENSE_PAID' : 'INCOME')}
                                onChange={(e) => handleSplitChange(idx, { interestTreatment: e.target.value as InterestTreatment })}
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                              >
                                {draft.mode === 'IP' ? (
                                  <>
                                    <option value="EXPENSE_PAID">Interest Exp. Paid</option>
                                    <option value="EXPENSE_ACCRUED">Interest Exp. Accrued</option>
                                  </>
                                ) : (
                                  <>
                                    <option value="INCOME">Fresh Income</option>
                                    <option value="ACCRUED">Clear Accrued</option>
                                    <option value="ACCRUE_EQUITY">Accrue TBD (Opening Eq.)</option>
                                    <option value="ACCRUE_INCOME">Accrue TBD (Income)</option>
                                  </>
                                )}
                              </select>
                            ) : sp.kind === 'EXPENSE' ? (
                              <select
                                aria-label={`Split ${idx + 1} expense category`}
                                value={sp.category || state.categories[0] || 'Misc'}
                                onChange={(e) => handleSplitChange(idx, { category: e.target.value })}
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                              >
                                {state.categories.map((cat) => (
                                  <option key={cat} value={cat}>{cat}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-[11px] text-slate-400 px-1">—</span>
                            )}
                          </div>
                          <div className="col-span-1 flex justify-end">
                            {draft.splits.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveSplit(idx)}
                                aria-label={`Remove split ${idx + 1}`}
                                className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="draft-remark" className="block text-xs font-medium text-slate-600 mb-1">Remark</label>
                    <input
                      id="draft-remark"
                      type="text"
                      value={draft.remark}
                      onChange={(e) => updateDraft({ remark: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0f5132] focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-800">{draft.remark}</p>
              )}

              {draft.passThrough?.narrationOnly && (
                <p className="text-xs text-slate-600 mt-1.5">
                  Pass-through via {draft.passThrough.intermediaryName}: narration only — zero balance change on intermediary.
                </p>
              )}
            </div>

            {/* Double-entry lines */}
            {preview.lines.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 text-left font-medium">Account</th>
                      <th className="py-2 text-right font-medium w-28">Debit</th>
                      <th className="py-2 text-right font-medium w-28">Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.lines.map((line, i) => (
                      <tr key={i} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-2 pr-2 text-slate-800">{line.accountName}</td>
                        <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                          {line.debit > 0 ? formatINR(line.debit) : '—'}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                          {line.credit > 0 ? formatINR(line.credit) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-300 font-semibold">
                      <td className="py-2 text-slate-900">Balanced Total</td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                        {formatINR(preview.totalDebit)}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                        {formatINR(preview.totalCredit)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {/* Close summary table when mode CLOSE */}
            {draft.mode === 'CLOSE' && draft.closeCounts && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 text-left font-medium">Account</th>
                      <th className="py-2 text-right font-medium">Calculated</th>
                      <th className="py-2 text-right font-medium">Actual</th>
                      <th className="py-2 text-right font-medium">Difference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.closeCounts.map((c) => (
                      <tr key={c.account} className="border-b border-slate-100">
                        <td className="py-2 font-medium text-slate-900">{c.account}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{formatINR(c.calculated)}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{formatINR(c.actual)}</td>
                        <td className={`py-2 text-right font-mono tabular-nums font-semibold ${c.difference === 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {formatINR(c.difference)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Before / after impact grid */}
            <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-slate-500">Cash</div>
                <div className="font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatINR(preview.liquidBefore.CASH)} → {formatINR(preview.liquidAfter.CASH)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Axis</div>
                <div className="font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatINR(preview.liquidBefore.AXIS)} → {formatINR(preview.liquidAfter.AXIS)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">UCO</div>
                <div className="font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatINR(preview.liquidBefore.UCO)} → {formatINR(preview.liquidAfter.UCO)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Net Incl. Interest</div>
                <div className={`font-mono tabular-nums mt-0.5 font-semibold ${preview.netChange < 0 ? 'text-red-700' : preview.netChange > 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                  {formatINR(preview.netInclBefore)} → {formatINR(preview.netInclAfter)}
                </div>
              </div>
            </div>

            {preview.partyBefore && preview.partyAfter && (
              <div className="mt-3 text-xs text-slate-600 font-mono tabular-nums">
                {preview.partyBefore.partyName}: Principal Rec {formatINR(preview.partyBefore.principalReceivable)} → {formatINR(preview.partyAfter.principalReceivable)} · Payable {formatINR(preview.partyBefore.principalPayable)} → {formatINR(preview.partyAfter.principalPayable)} · Accrued Int {formatINR(preview.partyBefore.interestReceivable)} → {formatINR(preview.partyAfter.interestReceivable)}
              </div>
            )}

            {/* Hard errors */}
            {preview.errors.length > 0 && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 space-y-1">
                {preview.errors.map((err, i) => (
                  <p key={i}>{err}</p>
                ))}
              </div>
            )}

            {/* Warnings & explicit confirmations */}
            {preview.warnings.length > 0 && (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
                {preview.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
                {preview.requiresNetAck && <button type="button" onClick={() => { netDialog.current?.showModal(); netCancel.current?.focus(); }} className="min-h-12 rounded-lg border border-signal-line px-3 font-semibold hover:bg-signal-raised">{ackNet ? 'Decrease acknowledged · review' : 'Review net-position decrease'}</button>}
                {preview.requiresNegativeAck && (
                  <label className="flex items-start gap-2.5 pt-1 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ackNeg}
                      onChange={(e) => setAckNeg(e.target.checked)}
                      className="mt-1 w-4 h-4 accent-[#0f5132]"
                    />
                    <span>I confirm the negative cash/bank balance within the configured limit.</span>
                  </label>
                )}
              </div>
            )}

            <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 mt-5 flex flex-wrap items-center gap-2.5 border-t border-signal-line bg-signal-panel py-3 md:bottom-0">
              <button
                type="button"
                onClick={handleConfirmPost}
                disabled={
                  !preview.valid ||
                  (preview.requiresNetAck && !ackNet) ||
                  (preview.requiresNegativeAck && !ackNeg)
                }
                className="min-h-[44px] px-6 py-2.5 rounded-lg bg-[#0f5132] text-white text-sm font-semibold hover:bg-[#0c4128] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {draft.mode === 'H' ? 'SAVE PENDING' : draft.mode === 'CLOSE' ? 'RECORD CLOSE' : 'POST'}
              </button>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="min-h-[44px] px-5 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                EDIT
              </button>
              <button
                type="button"
                onClick={resetComposer}
                className="min-h-[44px] px-5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 text-sm font-medium hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                CANCEL
              </button>
            </div>
            <dialog ref={netDialog} aria-labelledby="net-warning-title" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-signal-amber bg-signal-panel p-5 text-signal-ink backdrop:bg-black/70">
              <h3 id="net-warning-title" className="text-xl font-bold">Net position will decrease</h3>
              <p className="mt-2 font-semibold tabular-nums text-signal-amber">{formatINR(Math.abs(preview.netChange))} decrease</p>
              <dl className="my-4 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-signal-muted">Before</dt><dd className="font-semibold tabular-nums">{formatINR(preview.netInclBefore)}</dd></div>
                <div><dt className="text-signal-muted">After posting</dt><dd className="font-semibold tabular-nums">{formatINR(preview.netInclAfter)}</dd></div>
              </dl>
              <p className="text-sm text-signal-muted">{draft.netPositionWarning || preview.warnings[0] || 'The proposed voucher decreases the net position.'}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button ref={netCancel} type="button" onClick={() => netDialog.current?.close()} className="min-h-12 rounded-lg border border-signal-line px-3">Back</button>
                <button type="button" onClick={() => { setAckNet(true); netDialog.current?.close(); }} className="min-h-12 rounded-lg bg-signal-accent px-3 font-semibold text-signal-action">Acknowledge decrease</button>
              </div>
            </dialog>
          </section>
        )}
      </div>

      {/* Right column: live snapshot + recent posted vouchers */}
      <aside className="lg:col-span-5 space-y-5">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Live Account Balances</h3>
          <div className="grid grid-cols-3 gap-3 pb-4 border-b border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Cash</div>
              <div className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${balances.cash < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                {formatINR(balances.cash)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Axis</div>
              <div className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${balances.axis < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                {formatINR(balances.axis)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">UCO</div>
              <div className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${balances.uco < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                {formatINR(balances.uco)}
              </div>
            </div>
          </div>
          <div className="pt-3 grid grid-cols-2 gap-3 text-sm">
            <div>
              <div className="text-xs text-slate-500">Net Excl. Interest</div>
              <div className="font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {formatINR(balances.netExclInterest)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Net Incl. Confirmed Int.</div>
              <div className="font-semibold font-mono tabular-nums text-[#0f5132] mt-0.5">
                {formatINR(balances.netInclConfirmedInterest)}
              </div>
            </div>
          </div>
          <div className="mt-3 text-xs text-slate-500">
            {balances.tbdInterestParties.length > 0
              ? `${balances.tbdInterestParties.join(', ')} interest: TBD (unresolved)`
              : 'All pending interest confirmed'}
            {' · Memos excluded: '}
            {formatINR(
              state.futureMemos
                .filter((m) => m.status !== 'PROMOTED')
                .reduce((s, m) => s + m.amount, 0),
            )}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Recent Posted Vouchers</h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">{state.vouchers.length} total</span>
          </div>
          <div className="divide-y divide-slate-100">
            {recentVouchers.map((v) => (
              <div key={v.voucherId} className="py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-mono text-slate-500">
                    {v.voucherId} · {v.mode} · {v.date}
                    {v.reversedFlag ? ' · Reversed' : ''}
                  </div>
                  <div className="text-sm text-slate-900 mt-0.5 line-clamp-2">{v.aiRemark || v.userRemark}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                    {formatINR(v.totalAmount)}
                  </div>
                  {v.mode !== 'OPENING' && !v.reversedFlag && v.mode !== 'C' && (
                    <button
                      type="button"
                      onClick={() => onJumpToCorrection(v.voucherId)}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-700 mt-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reverse
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </aside>
    </div>
  );
}
