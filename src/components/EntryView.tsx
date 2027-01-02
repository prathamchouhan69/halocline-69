import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Check,
  CornerDownLeft,
  Mic,
  MicOff,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from './Mark';
import {
  addParty,
  computeBalances,
  formatINR,
  postDraft,
  previewDraft,
  reverseVoucher,
  round2,
} from '../ledger/engine';
import {
  loadSavedTemplates,
  persistSavedTemplates,
  type SavedTemplate,
} from '../ledger/extras';
import { suggestMnemonicForName } from '../ledger/openItems';
import {
  applyClarificationAnswer,
  applyPartySuggestionToPrompt,
  extractUnknownPartyCandidate,
  parseShorthandPrompt,
  splitBatchPromptLines,
  suggestPartiesForPrompt,
} from '../ledger/parser';
import {
  isCancelCommand,
  isConfirmCommand,
  resolveTypedQuestionReply,
} from '../ledger/promptReply';
import { getEffectiveTodayIso } from '../ledger/reminders';
import { looksLikeBankSms, parseBankSmsToDraft } from '../ledger/upgrades';
import { trackEvent } from '../lib/analytics';
import { EntryBatchCard, type BatchEntryItem } from './EntryBatchCard';
import { EntryErrorHelp } from './EntryErrorHelp';
import { AnimatedINR, ConfettiBurst, useToast } from './ui';
import { getCurrentIdToken } from '../services/googleAuth';
import type {
  ClarificationQuestion,
  ComputedPartyBalance,
  DraftSplit,
  InterestTreatment,
  LedgerState,
  LiquidAccountCode,
  ParseResponse,
  QaTurn,
  VoucherDraft,
  VoucherRecord,
} from '../ledger/types';

interface EntryViewProps {
  state: LedgerState;
  onStateChange: (next: LedgerState) => void;
  onJumpToCorrection: (voucherId: string) => void;
  geminiAvailable: boolean;
  aiSignedIn?: boolean;
  onOpenAuth?: () => void;
  preloadedDraft?: VoucherDraft | null;
  onConsumePreloadedDraft?: () => void;
}

type EntryTab = 'simple' | 'smart';
type SimpleMode = Exclude<NonNullable<VoucherDraft['mode']>, 'C' | 'CLOSE'>;

const PRIMARY_MODES: Array<{ code: SimpleMode; label: string; hint: string }> = [
  { code: 'R', label: 'Received', hint: 'Money in from a person' },
  { code: 'P', label: 'Paid', hint: 'Pay back someone you owe' },
  { code: 'G', label: 'Given', hint: 'Lend or give money out' },
  { code: 'E', label: 'Expense', hint: 'Fuel, food, bills, misc' },
  { code: 'T', label: 'Transfer', hint: 'Move Cash ↔ Bank' },
];

const EXTRA_MODES: Array<{ code: SimpleMode; label: string; hint: string }> = [
  { code: 'B', label: 'Borrowed', hint: 'Take loan / credit in' },
  { code: 'I', label: 'Interest In', hint: 'Interest earned or accrued' },
  { code: 'IP', label: 'Interest Out', hint: 'Interest paid or due' },
  { code: 'X', label: 'Party Offset', hint: 'Adjust two parties (no cash)' },
  { code: 'H', label: 'Pending', hint: 'Hold draft with zero effect' },
];

const ALL_SIMPLE_MODES = [...PRIMARY_MODES, ...EXTRA_MODES];

const EDITABLE_MODES: Array<{ value: SimpleMode; label: string }> = [
  { value: 'R', label: 'R — Received from debtor' },
  { value: 'G', label: 'G — Given / loaned' },
  { value: 'P', label: 'P — Paid creditor' },
  { value: 'B', label: 'B — Borrowed' },
  { value: 'I', label: 'I — Interest received / accrued' },
  { value: 'IP', label: 'IP — Interest paid / accrued' },
  { value: 'E', label: 'E — Expense' },
  { value: 'T', label: 'T — Account transfer' },
  { value: 'X', label: 'X — Party offset (no cash)' },
  { value: 'H', label: 'H — Pending / held transfer' },
];

const NATURAL_PROMPTS: Array<{ label: string; prompt: string }> = [
  { label: 'Rama gave me 5000 cash', prompt: 'Rama gave me 5000 cash' },
  { label: 'Paid Papa 10000 from UCO', prompt: 'Paid Papa 10000 from UCO' },
  { label: 'Fuel 500 cash', prompt: 'Fuel 500 cash' },
  { label: 'Paid Bittu 2700 interest cash', prompt: 'Paid Bittu 2700 interest cash' },
  { label: 'Transfer 1000 UCO to Cash', prompt: 'Transfer 1000 UCO to Cash' },
];

const EXAMPLE_PROMPTS: Array<{ label: string; prompt: string }> = [
  { label: 'Split R (Amit)', prompt: '31/12 R Amit 12000 C P10000 I2000' },
  { label: 'Ambiguous (Billu)', prompt: '5000 Billu C' },
  { label: 'Pass-through (Papa)', prompt: '10000 Papa through Anubhav by Axis' },
  { label: 'Hinglish (Rama ne)', prompt: 'Rama ne 5000 diye cash' },
  { label: 'Hinglish (Papa ko)', prompt: 'Papa ko 10000 diye UCO se' },
  { label: 'Sourabh → Papa', prompt: 'Sourabh paid Papa 10000' },
  { label: 'Arpit → Rama', prompt: 'Arpit gave Rama 5000' },
  { label: 'Interest (Billu)', prompt: '2000 interest Billu cash' },
  { label: 'Expense (Fuel)', prompt: 'E 650 diesel cash' },
  { label: 'Pending (H)', prompt: 'H 2000 Rajat Axis' },
  { label: 'Axis Close 1000', prompt: 'Axis close 1000' },
];

const ACCOUNT_OPTIONS: Array<{ code: LiquidAccountCode; label: string; short: string }> = [
  { code: 'CASH', label: 'Cash in Hand', short: 'Cash' },
  { code: 'UCO', label: 'UCO Bank', short: 'UCO' },
  { code: 'AXIS', label: 'Axis Bank', short: 'Axis' },
];

const QUICK_AMOUNTS = [500, 1000, 2000, 5000, 10000];

const SHORTCUTS = [
  ...EDITABLE_MODES.map((m) => ({ code: m.value, label: m.label.split(' — ')[1] })),
  { code: 'C', label: 'Correction' },
];

function makeDraftId(prefix = 'ENTRY'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function getModeLabel(mode: VoucherDraft['mode']): string {
  if (!mode) return 'Entry';
  if (mode === 'CLOSE') return 'Daily Close';
  if (mode === 'C') return 'Reversal';
  return ALL_SIMPLE_MODES.find((m) => m.code === mode)?.label ?? mode;
}

function isLiquidCode(val: string | null | undefined): val is LiquidAccountCode {
  return val === 'CASH' || val === 'AXIS' || val === 'UCO';
}

function buildRemark(
  mode: SimpleMode,
  partyName: string | null,
  fromName: string | null,
  toName: string | null,
  category: string,
  source: LiquidAccountCode,
  dest: LiquidAccountCode,
  intInMode: 'CASH' | 'ACCRUE',
  intOutMode: 'PAID' | 'ACCRUED',
): string {
  if (mode === 'R') return partyName ? `Received from ${partyName}` : 'Received';
  if (mode === 'P') return partyName ? `Paid to ${partyName}` : 'Paid';
  if (mode === 'G') return partyName ? `Given to ${partyName}` : 'Given';
  if (mode === 'B') return partyName ? `Borrowed from ${partyName}` : 'Borrowed';
  if (mode === 'E') return `${category} expense (${source === 'CASH' ? 'Cash' : source})`;
  if (mode === 'T') return `Transfer ${source} → ${dest}`;
  if (mode === 'I') {
    return intInMode === 'ACCRUE'
      ? `Interest accrued from ${partyName || 'party'}`
      : `Interest received from ${partyName || 'party'}`;
  }
  if (mode === 'IP') {
    return intOutMode === 'ACCRUED'
      ? `Interest payable accrued for ${partyName || 'party'}`
      : `Interest paid to ${partyName || 'party'}`;
  }
  if (mode === 'X') return `Offset ${fromName || 'party'} → ${toName || 'party'} (no cash)`;
  return partyName ? `Pending transfer · ${partyName}` : `Pending transfer (${source})`;
}

function formatPartyOptionBalance(p: ComputedPartyBalance, mode: SimpleMode): string {
  if (mode === 'P' || mode === 'B' || mode === 'IP') {
    if (p.principalPayable > 0) return `owe ${formatINR(p.principalPayable)}`;
    if (p.principalReceivable > 0) return `owed to you ${formatINR(p.principalReceivable)}`;
    return '₹0';
  }
  if (mode === 'I') {
    if (p.interestReceivable > 0) return `int. pending ${formatINR(p.interestReceivable)}`;
    if (p.principalReceivable > 0) return `owed ${formatINR(p.principalReceivable)}`;
    return '₹0';
  }
  if (p.principalReceivable > 0) return `owed ${formatINR(p.principalReceivable)}`;
  if (p.principalPayable > 0) return `you owe ${formatINR(p.principalPayable)}`;
  return '₹0';
}

function getSuggestedFullBalance(p: ComputedPartyBalance | undefined, mode: SimpleMode): number {
  if (!p) return 0;
  if (mode === 'R' || mode === 'X') return p.principalReceivable > 0 ? p.principalReceivable : 0;
  if (mode === 'P') return p.principalPayable > 0 ? p.principalPayable : 0;
  if (mode === 'I') return p.interestReceivable > 0 ? p.interestReceivable : 0;
  return 0;
}

function canEditInSimpleForm(draft: VoucherDraft): boolean {
  if (!draft.mode || draft.mode === 'C' || draft.mode === 'CLOSE') return false;
  if (draft.passThrough?.narrationOnly) return false;
  if (draft.sourceMemoId || draft.resolveTbdPartyCode) return false;
  if (draft.splits.length > 1) return false;
  return true;
}

function reconstructVoucherFields(
  voucher: VoucherRecord,
  state: LedgerState,
): {
  mode: SimpleMode;
  date: string;
  partyCode: string;
  fromPartyCode: string;
  toPartyCode: string;
  amount: string;
  source: LiquidAccountCode;
  dest: LiquidAccountCode;
  category: string;
  note: string;
  receiveKind: 'PRINCIPAL' | 'ACCRUED' | 'INCOME';
  intInMode: 'CASH' | 'ACCRUE';
  intOutMode: 'PAID' | 'ACCRUED';
} | null {
  if (voucher.mode === 'OPENING' || voucher.mode === 'C' || voucher.mode === 'CLOSE') return null;
  const lines = state.journal.filter((l) => l.voucherId === voucher.voucherId);
  const expLine = lines.find((l) => l.accountCode === 'EXPENSE');
  const extractedCat = expLine?.accountName.replace(/^Expense\s*[—-]\s*/i, '').trim() || '';
  const matchedCat =
    state.categories.find((c) => c.toLowerCase() === extractedCat.toLowerCase()) ||
    state.categories[0] ||
    'Fuel';

  const sourceCode: LiquidAccountCode = isLiquidCode(voucher.source) ? voucher.source : 'CASH';
  const destCode: LiquidAccountCode = isLiquidCode(voucher.destination)
    ? voucher.destination
    : sourceCode === 'CASH'
      ? 'UCO'
      : 'CASH';

  const hasIntRec = lines.some((l) => l.accountCode === 'INT_REC' && l.credit > 0);
  const hasIntInc = lines.some((l) => l.accountCode === 'INT_INC' && l.credit > 0);
  const hasIntPay = lines.some((l) => l.accountCode === 'INT_PAY' && l.credit > 0);
  const isNonCashInt = voucher.mode === 'I' && !isLiquidCode(voucher.source);

  const fromLine = lines.find((l) => l.credit > 0 && l.partyCode);
  const toLine = lines.find((l) => l.debit > 0 && l.partyCode);
  const resolvedFromCode =
    fromLine?.partyCode ||
    state.parties.find((p) => p.canonicalName === voucher.fromParty)?.partyCode ||
    '';
  const resolvedToCode =
    toLine?.partyCode ||
    state.parties.find((p) => p.canonicalName === voucher.toParty)?.partyCode ||
    '';

  const isSplitR = voucher.mode === 'R' && voucher.principal > 0 && voucher.interest > 0;
  if (isSplitR) return null;

  return {
    mode: voucher.mode as SimpleMode,
    date: voucher.date || state.controls.openingDate,
    partyCode: voucher.partyCode || '',
    fromPartyCode: resolvedFromCode,
    toPartyCode: resolvedToCode,
    amount: String(voucher.totalAmount),
    source: sourceCode,
    dest: destCode,
    category: matchedCat,
    note: voucher.userRemark || voucher.aiRemark || '',
    receiveKind:
      voucher.mode === 'R' && voucher.principal === 0 && voucher.interest > 0
        ? hasIntRec
          ? 'ACCRUED'
          : 'INCOME'
        : 'PRINCIPAL',
    intInMode: isNonCashInt || (voucher.mode === 'I' && !hasIntInc && !hasIntRec) ? 'ACCRUE' : 'CASH',
    intOutMode: hasIntPay ? 'ACCRUED' : 'PAID',
  };
}

export function EntryView({
  state,
  onStateChange,
  onJumpToCorrection,
  geminiAvailable,
  aiSignedIn = false,
  onOpenAuth,
  preloadedDraft,
  onConsumePreloadedDraft,
}: EntryViewProps) {
  const balances = useMemo(() => computeBalances(state), [state]);
  const defaultDate = useMemo(
    () => getEffectiveTodayIso(state.controls.openingDate),
    [state.controls.openingDate],
  );
  const { toast } = useToast();

  // Top-level tab: Prompt box (default, Gemini-style) vs Simple form
  const [entryTab, setEntryTab] = useState<EntryTab>('smart');
  const [showMoreModes, setShowMoreModes] = useState(false);

  // Simple form state
  const [sfMode, setSfMode] = useState<SimpleMode>('R');
  const [sfDate, setSfDate] = useState(defaultDate);
  const [sfParty, setSfParty] = useState('');
  const [sfFromParty, setSfFromParty] = useState('');
  const [sfToParty, setSfToParty] = useState('');
  const [sfAmount, setSfAmount] = useState('');
  const [sfSource, setSfSource] = useState<LiquidAccountCode>('CASH');
  const [sfDest, setSfDest] = useState<LiquidAccountCode>('UCO');
  const [sfCategory, setSfCategory] = useState(state.categories[0] || 'Fuel');
  const [sfNote, setSfNote] = useState('');
  const [sfReceiveKind, setSfReceiveKind] = useState<'PRINCIPAL' | 'ACCRUED' | 'INCOME'>('PRINCIPAL');
  const [sfIntInMode, setSfIntInMode] = useState<'CASH' | 'ACCRUE'>('CASH');
  const [sfIntOutMode, setSfIntOutMode] = useState<'PAID' | 'ACCRUED'>('PAID');
  const [sfAckNet, setSfAckNet] = useState(false);
  const [sfAckNeg, setSfAckNeg] = useState(false);
  const [sfShowJournal, setSfShowJournal] = useState(false);
  const [sfError, setSfError] = useState<string | null>(null);
  const sfPostingRef = useRef(false);
  const sfAmountRef = useRef<HTMLInputElement>(null);

  // Smart text / SMS & review draft state
  const [prompt, setPrompt] = useState('');
  const [draft, setDraft] = useState<VoucherDraft | null>(null);
  const [question, setQuestion] = useState<ClarificationQuestion | null>(null);
  const [qaHistory, setQaHistory] = useState<QaTurn[]>([]);
  const [parseEngine, setParseEngine] = useState<'shorthand' | 'gemini' | 'sms' | 'promoted' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{ text: string; voucherId?: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [ackNet, setAckNet] = useState(false);
  const [ackNeg, setAckNeg] = useState(false);
  const [showDraftJournal, setShowDraftJournal] = useState(false);
  const [loadingGemini, setLoadingGemini] = useState(false);
  const [templates, setTemplates] = useState<SavedTemplate[]>(() => loadSavedTemplates());
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateLabel, setTemplateLabel] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [confettiKey, setConfettiKey] = useState(0);
  const [correctingVoucherId, setCorrectingVoucherId] = useState<string | null>(null);
  const [batchItems, setBatchItems] = useState<BatchEntryItem[]>([]);
  const [newPartyType, setNewPartyType] = useState<'Debtor' | 'Creditor'>('Debtor');
  const [activePromptText, setActivePromptText] = useState('');
  const [turnReplies, setTurnReplies] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const [showExamplesPanel, setShowExamplesPanel] = useState(false);
  const pendingReplacesRef = useRef<string | null>(null);
  const [chatFeed, setChatFeed] = useState<
    Array<{
      id: string;
      prompt: string;
      status: 'posted' | 'reversed';
      summary: string;
      voucherId?: string;
      replacesVoucherId?: string;
      amount?: number;
      timestamp: string;
    }>
  >(() => {
    try {
      const raw = localStorage.getItem('neel_prompt_chat_feed_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('neel_prompt_chat_feed_v1', JSON.stringify(chatFeed));
    } catch {
      // Ignore storage quota issues
    }
  }, [chatFeed]);

  const pushChatEntry = (entry: {
    prompt: string;
    summary: string;
    voucherId?: string;
    amount?: number;
  }) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const replacesVoucherId = pendingReplacesRef.current || undefined;
    pendingReplacesRef.current = null;
    setChatFeed((prev) => [
      {
        id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        prompt: entry.prompt,
        status: 'posted' as const,
        summary: entry.summary,
        voucherId: entry.voucherId,
        replacesVoucherId,
        amount: entry.amount,
        timestamp: time,
      },
      ...prev,
    ].slice(0, 40));
  };

  const promptInput = useRef<HTMLTextAreaElement>(null);
  const threadScrollRef = useRef<HTMLDivElement>(null);
  const draftSectionRef = useRef<HTMLElement>(null);
  const batchSectionRef = useRef<HTMLDivElement>(null);
  const errorHelpRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const submittedDraft = useRef<VoucherDraft | null>(null);

  // Keep category valid if user deletes a category in Operations
  useEffect(() => {
    if (state.categories.length > 0 && !state.categories.includes(sfCategory)) {
      setSfCategory(state.categories[0]);
    }
  }, [state.categories, sfCategory]);

  // Reset confirmation checkboxes when simple form key fields change
  useEffect(() => {
    setSfAckNet(false);
    setSfAckNeg(false);
    setSfError(null);
  }, [sfMode, sfParty, sfFromParty, sfToParty, sfAmount, sfSource, sfDest, sfCategory, sfReceiveKind, sfIntInMode, sfIntOutMode]);

  // Scroll ONLY inside the Prompt Book thread — never scroll the outer page.
  // When a new Question or Draft Review opens, align to the top of that card if taller than the viewport.
  useEffect(() => {
    if (entryTab !== 'smart') return;
    const el = threadScrollRef.current;
    if (!el) return;
    const t = window.setTimeout(() => {
      if (draft && !question && draftSectionRef.current) {
        const card = draftSectionRef.current;
        if (card.offsetHeight > el.clientHeight - 16) {
          el.scrollTo({ top: Math.max(0, card.offsetTop - 12), behavior: 'smooth' });
          return;
        }
      }
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }, 50);
    return () => window.clearTimeout(t);
  }, [
    entryTab,
    activePromptText,
    turnReplies.length,
    loadingGemini,
    question?.text,
    draft?.draftId,
    batchItems.length,
    errorMsg,
    successInfo?.text,
    chatFeed.length,
  ]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const loadDraftIntoSimpleForm = (targetDraft: VoucherDraft) => {
    const m = targetDraft.mode as SimpleMode;
    const firstSplit = targetDraft.splits[0];
    setEntryTab('simple');
    setSfMode(m);
    if (EXTRA_MODES.some((x) => x.code === m)) setShowMoreModes(true);
    setSfDate(targetDraft.date || defaultDate);
    setSfParty(targetDraft.partyCode || '');
    setSfFromParty(targetDraft.fromPartyCode || '');
    setSfToParty(targetDraft.toPartyCode || '');
    setSfAmount(targetDraft.amount != null ? String(targetDraft.amount) : '');
    setSfSource(isLiquidCode(targetDraft.source) ? targetDraft.source : 'CASH');
    setSfDest(
      isLiquidCode(targetDraft.destination)
        ? targetDraft.destination
        : targetDraft.source === 'CASH'
          ? 'UCO'
          : 'CASH',
    );
    if (firstSplit?.category) setSfCategory(firstSplit.category);
    if (m === 'R' && firstSplit?.kind === 'INTEREST') {
      setSfReceiveKind(firstSplit.interestTreatment === 'ACCRUED' ? 'ACCRUED' : 'INCOME');
    } else {
      setSfReceiveKind('PRINCIPAL');
    }
    if (m === 'I') {
      setSfIntInMode(
        firstSplit?.interestTreatment === 'ACCRUE_EQUITY' ||
          firstSplit?.interestTreatment === 'ACCRUE_INCOME'
          ? 'ACCRUE'
          : 'CASH',
      );
    }
    if (m === 'IP') {
      setSfIntOutMode(firstSplit?.interestTreatment === 'EXPENSE_ACCRUED' ? 'ACCRUED' : 'PAID');
    }
    setSfNote(targetDraft.remark || '');
    setDraft(null);
    setQuestion(null);
    setQaHistory([]);
    setParseEngine(null);
    setEditing(false);
    setErrorMsg(null);
    setSfError(null);
    window.setTimeout(() => sfAmountRef.current?.focus(), 60);
  };

  // Consume preloaded drafts (from Reminders, Memos, or Open Items) inside the Prompt Book
  useEffect(() => {
    if (!preloadedDraft) return;
    submittedDraft.current = null;
    setErrorMsg(null);
    setSuccessInfo(null);
    setQuestion(null);
    setQaHistory([]);
    setTurnReplies([]);
    setBatchItems([]);
    setAckNet(false);
    setAckNeg(false);
    setShowDraftJournal(false);

    const summaryPrompt = preloadedDraft.rawPrompt || preloadedDraft.remark || 'Loaded entry';
    setEntryTab('smart');
    setDraft(preloadedDraft);
    setActivePromptText(summaryPrompt);
    setPrompt('');
    setParseEngine('promoted');
    setEditing(false);

    onConsumePreloadedDraft?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preloadedDraft, onConsumePreloadedDraft, defaultDate]);

  // Helper values for Simple form
  const liquidBalMap: Record<LiquidAccountCode, number> = {
    CASH: balances.cash,
    UCO: balances.uco,
    AXIS: balances.axis,
  };

  const selectedPartyBal = useMemo(
    () => balances.partyBalances.find((p) => p.partyCode === sfParty),
    [balances.partyBalances, sfParty],
  );
  const selectedFromBal = useMemo(
    () => balances.partyBalances.find((p) => p.partyCode === sfFromParty),
    [balances.partyBalances, sfFromParty],
  );
  const selectedToBal = useMemo(
    () => balances.partyBalances.find((p) => p.partyCode === sfToParty),
    [balances.partyBalances, sfToParty],
  );

  // Organize party dropdown cleanly (most relevant active parties first, never hiding anyone)
  const { primaryParties, otherParties } = useMemo(() => {
    const sorted = [...balances.partyBalances].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'Active' ? -1 : 1;
      const aScore =
        sfMode === 'P' || sfMode === 'B' || sfMode === 'IP'
          ? a.principalPayable
          : a.principalReceivable;
      const bScore =
        sfMode === 'P' || sfMode === 'B' || sfMode === 'IP'
          ? b.principalPayable
          : b.principalReceivable;
      if (aScore !== bScore) return bScore - aScore;
      return a.canonicalName.localeCompare(b.canonicalName);
    });
    const isPrimary = (p: ComputedPartyBalance) => {
      if (sfMode === 'P' || sfMode === 'B' || sfMode === 'IP') {
        return p.principalPayable > 0 || p.type === 'Creditor' || p.type === 'Both';
      }
      if (sfMode === 'R' || sfMode === 'G' || sfMode === 'I') {
        return p.principalReceivable > 0 || p.interestReceivable > 0 || p.type === 'Debtor' || p.type === 'Both';
      }
      return p.status === 'Active';
    };
    const primary = sorted.filter(isPrimary);
    const others = sorted.filter((p) => !isPrimary(p));
    return { primaryParties: primary, otherParties: others };
  }, [balances.partyBalances, sfMode]);

  // Live draft & preview for Simple form (instant as user fills fields)
  const sfParsedAmount = round2(Number(sfAmount));
  const sfHasAmount = sfAmount.trim() !== '' && Number.isFinite(sfParsedAmount) && sfParsedAmount > 0;

  const sfDraft = useMemo<VoucherDraft | null>(() => {
    if (!sfHasAmount) return null;
    const needsParty = sfMode === 'R' || sfMode === 'P' || sfMode === 'G' || sfMode === 'B' || sfMode === 'I' || sfMode === 'IP';
    if (needsParty && !sfParty) return null;
    if (sfMode === 'X' && (!sfFromParty || !sfToParty)) return null;

    const pObj = sfParty ? state.parties.find((p) => p.partyCode === sfParty) : null;
    const fromObj = sfFromParty ? state.parties.find((p) => p.partyCode === sfFromParty) : null;
    const toObj = sfToParty ? state.parties.find((p) => p.partyCode === sfToParty) : null;

    let splits: DraftSplit[];
    let source: LiquidAccountCode | null = sfSource;
    let destination: LiquidAccountCode | null = sfMode === 'T' ? sfDest : null;

    if (sfMode === 'E') {
      splits = [{ kind: 'EXPENSE', amount: sfParsedAmount, category: sfCategory }];
    } else if (sfMode === 'T') {
      splits = [{ kind: 'TRANSFER', amount: sfParsedAmount }];
    } else if (sfMode === 'X') {
      splits = [{ kind: 'OFFSET', amount: sfParsedAmount }];
      source = null;
      destination = null;
    } else if (sfMode === 'I') {
      const treatment: InterestTreatment =
        sfIntInMode === 'ACCRUE'
          ? 'ACCRUE_INCOME'
          : pObj && (selectedPartyBal?.interestReceivable || 0) >= sfParsedAmount
            ? 'ACCRUED'
            : 'INCOME';
      splits = [{ kind: 'INTEREST', amount: sfParsedAmount, interestTreatment: treatment }];
      if (sfIntInMode === 'ACCRUE') source = null;
    } else if (sfMode === 'IP') {
      const treatment: InterestTreatment = sfIntOutMode === 'ACCRUED' ? 'EXPENSE_ACCRUED' : 'EXPENSE_PAID';
      splits = [{ kind: 'INTEREST', amount: sfParsedAmount, interestTreatment: treatment }];
      if (sfIntOutMode === 'ACCRUED') source = null;
    } else if (sfMode === 'R' && sfReceiveKind !== 'PRINCIPAL') {
      splits = [{ kind: 'INTEREST', amount: sfParsedAmount, interestTreatment: sfReceiveKind }];
    } else {
      splits = [{ kind: 'PRINCIPAL', amount: sfParsedAmount }];
    }

    const remark =
      sfNote.trim() ||
      buildRemark(
        sfMode,
        pObj?.canonicalName || null,
        fromObj?.canonicalName || null,
        toObj?.canonicalName || null,
        sfCategory,
        sfSource,
        sfDest,
        sfIntInMode,
        sfIntOutMode,
      );

    return {
      draftId: 'SIMPLE-PREVIEW',
      rawPrompt: remark,
      mode: sfMode,
      date: sfDate || defaultDate,
      partyCode: sfMode === 'X' ? null : pObj?.partyCode || null,
      partyName: sfMode === 'X' ? null : pObj?.canonicalName || null,
      fromPartyCode: sfMode === 'X' ? fromObj?.partyCode || null : null,
      toPartyCode: sfMode === 'X' ? toObj?.partyCode || null : null,
      amount: sfParsedAmount,
      source,
      destination,
      splits,
      remark,
      voucherModes: [sfMode],
      passThrough: null,
      reference: 'SIMPLE-FORM',
      originalVoucherId: null,
      closeCounts: null,
      netPositionWarning: null,
      missingFields: [],
    };
  }, [
    sfHasAmount,
    sfMode,
    sfParty,
    sfFromParty,
    sfToParty,
    sfParsedAmount,
    sfDate,
    sfSource,
    sfDest,
    sfCategory,
    sfNote,
    sfReceiveKind,
    sfIntInMode,
    sfIntOutMode,
    state.parties,
    selectedPartyBal,
    defaultDate,
  ]);

  const sfPreview = useMemo(
    () => (sfDraft ? previewDraft(sfDraft, state) : null),
    [sfDraft, state],
  );

  // Plain-English blocker reason for Simple form Post button
  const sfBlocker = useMemo(() => {
    if (!sfHasAmount) return 'Enter an amount above ₹0.';
    if (
      (sfMode === 'R' || sfMode === 'P' || sfMode === 'G' || sfMode === 'B' || sfMode === 'I' || sfMode === 'IP') &&
      !sfParty
    ) {
      return 'Choose a party.';
    }
    if (sfMode === 'X') {
      if (!sfFromParty || !sfToParty) return 'Select both From and To parties.';
      if (sfFromParty === sfToParty) return 'Pick two different parties.';
    }
    if (sfMode === 'T' && sfSource === sfDest) return 'Pick two different accounts for transfer.';
    if (sfPreview && !sfPreview.valid) return sfPreview.errors[0] || 'Check entry details.';
    if (sfPreview?.requiresNetAck && !sfAckNet) return 'Tick the box above to confirm the net decrease.';
    if (sfPreview?.requiresNegativeAck && !sfAckNeg) return 'Tick the box above to confirm the negative balance.';
    return null;
  }, [sfHasAmount, sfMode, sfParty, sfFromParty, sfToParty, sfSource, sfDest, sfPreview, sfAckNet, sfAckNeg]);

  const handleSimplePost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sfDraft || !sfPreview || sfBlocker || sfPostingRef.current) {
      if (sfBlocker) setSfError(sfBlocker);
      return;
    }
    sfPostingRef.current = true;
    const finalDraft: VoucherDraft = {
      ...sfDraft,
      draftId: makeDraftId('SF'),
    };
    const result = postDraft(finalDraft, state, {
      rawPrompt: finalDraft.remark,
      acknowledgeNetDecrease: sfAckNet,
      acknowledgeNegativeBalance: sfAckNeg,
    });
    sfPostingRef.current = false;

    if (!result.ok) {
      setSfError(result.error || 'Could not post entry.');
      return;
    }

    onStateChange(result.state);
    trackEvent('quick_entry_used', { mode: sfMode });
    setConfettiKey((k) => k + 1);

    if (result.voucherId) {
      setSuccessInfo({
        text: `Saved ${result.voucherId} · ${finalDraft.remark} (${formatINR(finalDraft.amount || 0)})`,
        voucherId: result.voucherId,
      });
      pushChatEntry({
        prompt: finalDraft.remark,
        summary: `${result.voucherId} · ${finalDraft.remark}`,
        voucherId: result.voucherId,
        amount: finalDraft.amount || 0,
      });
      toast(`Posted ${result.voucherId} — ledger balanced!`);
    } else if (result.transferId) {
      setSuccessInfo({
        text: `Saved pending transfer ${result.transferId} · Zero balance effect until finalised.`,
      });
      toast(`Pending transfer ${result.transferId} saved.`, 'info');
    }

    setSfAmount('');
    setSfNote('');
    setSfReceiveKind('PRINCIPAL');
    setSfAckNet(false);
    setSfAckNeg(false);
    setSfError(null);
    window.setTimeout(() => sfAmountRef.current?.focus(), 40);
  };

  // Correct (immutable reverse + reload into Simple form)
  const handleConfirmCorrect = (voucher: VoucherRecord) => {
    const reconstructed = reconstructVoucherFields(voucher, state);
    if (!reconstructed) {
      setErrorMsg('This voucher type cannot be edited in Simple form. Use Close & rules to reverse.');
      setCorrectingVoucherId(null);
      return;
    }
    const rev = reverseVoucher(voucher.voucherId, 'Reversed to re-enter corrected details', state);
    if (!rev.ok) {
      setErrorMsg(rev.error || 'Could not reverse voucher.');
      setCorrectingVoucherId(null);
      return;
    }
    onStateChange(rev.state);
    setCorrectingVoucherId(null);
    setChatFeed((prev) =>
      prev.map((item) =>
        item.voucherId === voucher.voucherId ? { ...item, status: 'reversed' } : item,
      ),
    );
    setEntryTab('simple');
    setSfMode(reconstructed.mode);
    if (EXTRA_MODES.some((x) => x.code === reconstructed.mode)) setShowMoreModes(true);
    setSfDate(reconstructed.date);
    setSfParty(reconstructed.partyCode);
    setSfFromParty(reconstructed.fromPartyCode);
    setSfToParty(reconstructed.toPartyCode);
    setSfAmount(reconstructed.amount);
    setSfSource(reconstructed.source);
    setSfDest(reconstructed.dest);
    setSfCategory(reconstructed.category);
    setSfNote(reconstructed.note);
    setSfReceiveKind(reconstructed.receiveKind);
    setSfIntInMode(reconstructed.intInMode);
    setSfIntOutMode(reconstructed.intOutMode);
    setSfAckNet(false);
    setSfAckNeg(false);
    setSuccessInfo({
      text: `Reversed ${voucher.voucherId} and loaded its details below. Edit and tap Post entry to save the correction.`,
    });
    toast(`Loaded ${voucher.voucherId} for correction`, 'info');
    window.setTimeout(() => sfAmountRef.current?.focus(), 60);
  };

  // Quick undo for a posted voucher into Simple form
  const handleUndoPosted = (voucherId: string) => {
    const v = state.vouchers.find((x) => x.voucherId === voucherId);
    if (!v || v.reversedFlag) return;
    pendingReplacesRef.current = voucherId;
    handleConfirmCorrect(v);
  };

  // Reverse a posted voucher and reload its original prompt text into the Prompt box ready to tweak
  const handleUndoToPrompt = (voucherId: string, originalPrompt: string) => {
    const v = state.vouchers.find((x) => x.voucherId === voucherId);
    if (!v || v.reversedFlag) return;
    const rev = reverseVoucher(voucherId, 'Reversed to edit in Prompt box', state);
    if (!rev.ok) {
      setErrorMsg(rev.error || 'Could not reverse voucher.');
      return;
    }
    onStateChange(rev.state);
    pendingReplacesRef.current = voucherId;
    setChatFeed((prev) =>
      prev.map((item) =>
        item.voucherId === voucherId ? { ...item, status: 'reversed' } : item,
      ),
    );
    setEntryTab('smart');
    resetComposer();
    setPrompt(originalPrompt);
    setSuccessInfo({
      text: `Undid ${voucherId}. Original prompt is ready above — tweak and press Enter to repost.`,
    });
    toast(`Undid ${voucherId} — ready to edit in prompt`, 'info');
    window.setTimeout(() => promptInput.current?.focus(), 60);
  };

  // Smart text / SMS draft preview
  const preview = draft ? previewDraft(draft, state) : null;

  const updateDraft = (patch: Partial<VoucherDraft>) => {
    submittedDraft.current = null;
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setAckNet(false);
    setAckNeg(false);
    setErrorMsg(null);
  };

  const resetComposer = () => {
    submittedDraft.current = null;
    setDraft(null);
    setQuestion(null);
    setQaHistory([]);
    setParseEngine(null);
    setErrorMsg(null);
    setBatchItems([]);
    setActivePromptText('');
    setTurnReplies([]);
    setEditing(false);
    setAckNet(false);
    setAckNeg(false);
    setShowDraftJournal(false);
  };

  const applyParseResult = (res: ParseResponse, sourceEngine: 'shorthand' | 'gemini') => {
    submittedDraft.current = null;
    setParseEngine(sourceEngine);
    setErrorMsg(null);
    setSuccessInfo(null);
    setAckNet(false);
    setAckNeg(false);
    setEditing(false);
    setShowDraftJournal(false);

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

  const handleParseShorthand = (overridePrompt?: string) => {
    const text = (overridePrompt ?? prompt).trim();
    setQaHistory([]);
    setTurnReplies([]);
    setActivePromptText(text);
    const res = parseShorthandPrompt(text, state, defaultDate);
    applyParseResult(res, 'shorthand');
  };

  const handleParseSms = (overridePrompt?: string) => {
    const text = (overridePrompt ?? prompt).trim();
    setActivePromptText(text);
    const res = parseBankSmsToDraft(text, state);
    if (!res.ok || !res.draft) {
      setErrorMsg(res.error || 'Could not parse SMS.');
      return;
    }
    submittedDraft.current = null;
    setErrorMsg(null);
    setSuccessInfo(null);
    setQuestion(null);
    setQaHistory([]);
    setTurnReplies([]);
    setDraft(res.draft);
    setParseEngine('sms');
    setEditing(!res.draft.partyCode && res.draft.mode !== 'E');
    setAckNet(false);
    setAckNeg(false);
    trackEvent('sms_parsed');
    toast('SMS parsed — review before posting.', 'info');
  };

  const handleParseGemini = async (
    nextQaHistory: QaTurn[] = [],
    allowFallback = false,
    overridePrompt?: string,
  ): Promise<boolean> => {
    const trimmed = (overridePrompt ?? (nextQaHistory.length > 0 ? activePromptText : '') ?? '').trim() || prompt.trim();
    if (!trimmed) {
      setErrorMsg('Type an entry first — e.g. Rama gave me 5000 cash.');
      return false;
    }
    if (nextQaHistory.length === 0) {
      setActivePromptText(trimmed);
      setTurnReplies([]);
    }
    setLoadingGemini(true);
    setErrorMsg(null);
    setSuccessInfo(null);
    try {
      const idToken = await getCurrentIdToken();
      if (!idToken) {
        if (allowFallback) return false;
        setErrorMsg('Sign in to use AI parsing, or continue offline.');
        return false;
      }
      const resp = await fetch('/api/parse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          prompt: trimmed,
          today: defaultDate,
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
          recentHistory: state.vouchers
            .filter((v) => v.mode !== 'OPENING')
            .slice(-10)
            .reverse()
            .map((v) => ({
              voucherId: v.voucherId,
              date: v.date,
              mode: v.mode,
              amount: v.totalAmount,
              partyCode: v.partyCode,
              remark: (v.userRemark || v.aiRemark).slice(0, 120),
              reversed: v.reversedFlag,
            })),
          qaHistory: nextQaHistory,
        }),
      });
      const data = (await resp.json()) as ParseResponse;
      if (!resp.ok) {
        if (allowFallback) return false;
        setErrorMsg(data?.error?.message || 'AI parse failed. Please check the entry and try again.');
        return false;
      }
      applyParseResult(data, 'gemini');
      return true;
    } catch {
      if (allowFallback) return false;
      setErrorMsg('Network error reaching parser. Try again offline.');
      return false;
    } finally {
      setLoadingGemini(false);
    }
  };

  // Single unified Prompt Book submission:
  // Handles typed replies to active questions, confirm/cancel on active reviews,
  // multi-line batch paste, bank SMS, AI parsing (when signed in), and instant offline parsing.
  const handleSmartSubmit = async () => {
    const trimmed = prompt.trim();
    if (!trimmed) {
      if (question) {
        setTurnReplies((prev) => [
          ...prev,
          { role: 'assistant', text: 'Tap a numbered option above, or type a reply like 1, cash, uco, received, or cancel.' },
        ]);
      } else {
        setErrorMsg('Type what happened — e.g. Rama gave me 5000 cash.');
      }
      promptInput.current?.focus();
      return;
    }
    if (loadingGemini) return;

    // 1. If a clarification question is open in the Prompt Book, interpret reply inline first
    if (question && draft) {
      const reply = resolveTypedQuestionReply(trimmed, question.options);
      if (reply.kind === 'cancel') {
        setPrompt('');
        resetComposer();
        promptInput.current?.focus();
        return;
      }
      if (reply.kind === 'option') {
        setPrompt('');
        handleSelectOption(reply.option);
        promptInput.current?.focus();
        return;
      }
      if (reply.kind === 'free_reply') {
        if (geminiAvailable && aiSignedIn && parseEngine === 'gemini') {
          const nextQa = [...qaHistory, { field: question.field, question: question.text, answer: reply.text }];
          setQaHistory(nextQa);
          setTurnReplies((prev) => [...prev, { role: 'user', text: reply.text }]);
          setPrompt('');
          await handleParseGemini(nextQa, false, activePromptText);
          return;
        }
        setTurnReplies((prev) => [
          ...prev,
          { role: 'user', text: reply.text },
          {
            role: 'assistant',
            text: `Pick a number (1–${question.options.length}), type a keyword like Cash / UCO / Received / Interest, or tap an option below.`,
          },
        ]);
        setPrompt('');
        promptInput.current?.focus();
        return;
      }
      // reply.kind === 'new_prompt': fall through and parse as a fresh entry
    }

    // 2. If a single-entry Review card is open, accept quick typed confirm/cancel
    if (draft && !question && preview) {
      if (isCancelCommand(trimmed)) {
        setPrompt('');
        resetComposer();
        promptInput.current?.focus();
        return;
      }
      if (isConfirmCommand(trimmed) && preview.valid) {
        setPrompt('');
        handleConfirmPost({ net: true, neg: true });
        promptInput.current?.focus();
        return;
      }
    }

    // 3. If a Batch Review card is open, accept quick typed confirm/cancel
    if (batchItems.length > 0) {
      if (isCancelCommand(trimmed)) {
        setPrompt('');
        resetComposer();
        promptInput.current?.focus();
        return;
      }
      if (isConfirmCommand(trimmed)) {
        const readySelected = batchItems.filter((item) => item.selected && item.draft && previewDraft(item.draft, state).valid);
        if (readySelected.length > 0) {
          setPrompt('');
          handlePostBatch(readySelected, { net: true, neg: true });
          promptInput.current?.focus();
          return;
        }
      }
    }

    setErrorMsg(null);
    setSuccessInfo(null);
    setShowExamplesPanel(false);
    setActivePromptText(trimmed);
    setTurnReplies([]);

    if (looksLikeBankSms(trimmed)) {
      setBatchItems([]);
      setPrompt('');
      handleParseSms(trimmed);
      return;
    }

    const lines = splitBatchPromptLines(trimmed);
    if (lines.length >= 2) {
      const parsed: BatchEntryItem[] = lines.map((line, idx) => {
        const res = parseShorthandPrompt(line, state, defaultDate);
        const ready = (res.status === 'complete' || res.status === 'pending_transfer') && Boolean(res.draft);
        return {
          id: `batch-${Date.now()}-${idx}`,
          rawLine: line,
          selected: ready,
          draft: res.draft ?? null,
          error: res.error?.message ?? null,
          clarificationText: res.status === 'needs_clarification' ? res.question?.text ?? null : null,
        };
      });
      setDraft(null);
      setQuestion(null);
      setQaHistory([]);
      setBatchItems(parsed);
      setPrompt('');
      return;
    }

    setBatchItems([]);
    setPrompt('');
    if (geminiAvailable && aiSignedIn) {
      const ok = await handleParseGemini([], true, trimmed);
      if (ok) return;
    }

    handleParseShorthand(trimmed);
  };

  const handlePostBatch = (selected: BatchEntryItem[], acks: { net: boolean; neg: boolean }) => {
    let workingState = state;
    const postedSummaries: Array<{ prompt: string; summary: string; voucherId?: string; amount?: number }> = [];
    for (const item of selected) {
      if (!item.draft) continue;
      const finalDraft: VoucherDraft = {
        ...item.draft,
        draftId: makeDraftId('BATCH'),
      };
      const res = postDraft(finalDraft, workingState, {
        rawPrompt: item.rawLine,
        acknowledgeNetDecrease: acks.net,
        acknowledgeNegativeBalance: acks.neg,
      });
      if (!res.ok) {
        onStateChange(workingState);
        for (const p of postedSummaries) pushChatEntry(p);
        setErrorMsg(`Stopped at "${item.rawLine}": ${res.error || 'Could not post row.'}`);
        setBatchItems((prev) =>
          prev.filter((r) => !selected.slice(0, postedSummaries.length).some((p) => p.id === r.id)),
        );
        return;
      }
      workingState = res.state;
      postedSummaries.push({
        prompt: item.rawLine,
        summary: res.voucherId
          ? `${res.voucherId} · ${finalDraft.remark}`
          : res.transferId
            ? `Pending ${res.transferId} · ${finalDraft.remark}`
            : finalDraft.remark,
        voucherId: res.voucherId,
        amount: finalDraft.amount || 0,
      });
    }
    if (postedSummaries.length > 0) {
      onStateChange(workingState);
      trackEvent('entry_posted', { mode: 'batch', count: postedSummaries.length });
      setConfettiKey((k) => k + 1);
      for (const p of postedSummaries) pushChatEntry(p);
      setSuccessInfo({
        text: `Posted ${postedSummaries.length} entries from batch — ledger balanced.`,
        voucherId: postedSummaries[postedSummaries.length - 1]?.voucherId,
      });
      toast(`Posted ${postedSummaries.length} entries!`);
      setBatchItems([]);
      setPrompt('');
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
    setTurnReplies((prev) => [
      ...prev,
      { role: 'assistant', text: question.text },
      { role: 'user', text: option },
    ]);

    if (parseEngine === 'gemini') {
      void handleParseGemini(nextQa, false, activePromptText);
      return;
    }

    const res = applyClarificationAnswer(draft, question.field, option, state);
    if (question.field === 'entry_type' && /\(pick in form\)/i.test(option) && res.draft) {
      loadDraftIntoSimpleForm(res.draft);
      return;
    }
    applyParseResult(res, 'shorthand');
  };

  // Allow 1-5 quick keys when a question is active and user focus is outside text inputs
  useEffect(() => {
    if (entryTab !== 'smart' || !question || !draft) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const num = Number(e.key);
      if (Number.isInteger(num) && num >= 1 && num <= question.options.length) {
        e.preventDefault();
        handleSelectOption(question.options[num - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryTab, question, draft, qaHistory, parseEngine, activePromptText, state]);

  const handleModeChange = (nextMode: SimpleMode) => {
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
      if (!nextSource) nextSource = 'CASH';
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
    updateDraft({ splits: draft.splits.map((s, idx) => (idx === index ? { ...s, ...patch } : s)) });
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

  const handleConfirmPost = (overrideAcks?: { net?: boolean; neg?: boolean }) => {
    const useNet = overrideAcks?.net ?? ackNet;
    const useNeg = overrideAcks?.neg ?? ackNeg;
    if (
      !draft ||
      submittedDraft.current === draft ||
      !preview?.valid ||
      (preview.requiresNetAck && !useNet) ||
      (preview.requiresNegativeAck && !useNeg)
    ) {
      return;
    }
    submittedDraft.current = draft;
    const recordedPrompt = (activePromptText || prompt.trim() || draft.remark).trim();
    const result = postDraft(draft, state, {
      rawPrompt: recordedPrompt,
      acknowledgeNetDecrease: useNet,
      acknowledgeNegativeBalance: useNeg,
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
      setSuccessInfo({
        text: `Posted ${result.voucherId} · Journal balanced and dashboard refreshed.`,
        voucherId: result.voucherId,
      });
      pushChatEntry({
        prompt: recordedPrompt,
        summary: `${result.voucherId} · ${draft.remark}`,
        voucherId: result.voucherId,
        amount: draft.amount || 0,
      });
      toast(`Posted ${result.voucherId} — ledger balanced!`);
    } else if (result.transferId) {
      setSuccessInfo({
        text: `Saved pending transfer ${result.transferId} · Zero balance effect until finalised.`,
      });
      pushChatEntry({
        prompt: recordedPrompt,
        summary: `Pending ${result.transferId} · ${draft.remark}`,
        amount: draft.amount || 0,
      });
      toast(`Pending transfer ${result.transferId} saved.`, 'info');
    } else if (result.recResults) {
      setSuccessInfo({ text: `Daily close recorded · ${result.recResults}` });
      pushChatEntry({
        prompt: recordedPrompt || 'Daily close',
        summary: `Daily close · ${result.recResults}`,
      });
      toast('Daily close recorded!');
    }
    setPrompt('');
    resetComposer();
  };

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

  const splitSum = draft ? round2(draft.splits.reduce((s, x) => s + round2(Number(x.amount || 0)), 0)) : 0;
  const splitMismatch =
    draft && draft.mode === 'R' && draft.amount !== null && Math.abs(splitSum - round2(Number(draft.amount))) > 0.009;

  const recentVouchers = state.vouchers.slice(-5).reverse();
  const recentParties = [...new Set(state.vouchers.slice().reverse().map((v) => v.partyCode).filter(Boolean))]
    .map((code) => state.parties.find((p) => p.partyCode === code))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .slice(0, 4);

  const useShortcut = (value: string, prefix = false) => {
    resetComposer();
    setSuccessInfo(null);
    setPrompt((previous) =>
      prefix
        ? `${value} ${previous.trim().replace(/^(?:IP|[RGPBIETXCH])(?:\s+|$)/i, '')}`
        : `${previous.trim()}${previous.trim() ? ' ' : ''}${value} `,
    );
    promptInput.current?.focus();
  };

  // Pick a suggested party chip: replace closest unmatched word / insert, and immediately re-parse if an amount is present
  const handlePickSuggestedParty = (party: LedgerState['parties'][number]) => {
    const sourcePrompt = activePromptText || prompt;
    const nextPrompt = applyPartySuggestionToPrompt(sourcePrompt, party);
    setPrompt('');
    setActivePromptText(nextPrompt);
    setTurnReplies([]);
    setErrorMsg(null);
    setSuccessInfo(null);
    setQuestion(null);
    setDraft(null);
    if (/\d/.test(nextPrompt)) {
      setQaHistory([]);
      const res = parseShorthandPrompt(nextPrompt, state, defaultDate);
      applyParseResult(res, 'shorthand');
    } else {
      setPrompt(nextPrompt);
      promptInput.current?.focus();
    }
  };

  const handleApplyHelpExample = (example: string) => {
    resetComposer();
    setSuccessInfo(null);
    setPrompt(example);
    promptInput.current?.focus();
  };

  const handleQuickAddParty = (name: string, type: LedgerState['parties'][number]['type']) => {
    const mnemonic = suggestMnemonicForName(name, state);
    const created = addParty(
      {
        canonicalName: name.trim(),
        mnemonic,
        aliases: name.trim().toLowerCase(),
        type,
        notes: 'Added quickly from Prompt Book',
      },
      state,
    );
    if (!created.ok) {
      setErrorMsg(created.error || `Could not add "${name}".`);
      return;
    }
    onStateChange(created.state);
    toast(`Added "${created.party?.canonicalName || name}" (${type})`, 'info');
    setErrorMsg(null);
    setQuestion(null);
    setQaHistory([]);
    const targetPrompt = activePromptText || prompt;
    setActivePromptText(targetPrompt);
    const parsed = parseShorthandPrompt(targetPrompt, created.state, defaultDate);
    applyParseResult(parsed, 'shorthand');
  };

  const effectiveErrorPrompt = activePromptText || prompt;

  const clarificationPartySuggestions = useMemo(() => {
    if (entryTab !== 'smart' || question?.field !== 'entry_type') return null;
    return suggestPartiesForPrompt(effectiveErrorPrompt, state.parties, 6);
  }, [entryTab, question, effectiveErrorPrompt, state.parties]);

  const unknownClarificationCandidate = useMemo(() => {
    if (entryTab !== 'smart' || question?.field !== 'entry_type') return null;
    const cand = extractUnknownPartyCandidate(effectiveErrorPrompt);
    if (!cand) return null;
    const lc = cand.toLowerCase();
    const exists = state.parties.some(
      (p) =>
        p.canonicalName.toLowerCase() === lc ||
        p.mnemonic.toLowerCase() === lc ||
        p.aliases.some((a) => a.toLowerCase() === lc),
    );
    return exists ? null : cand;
  }, [entryTab, question, effectiveErrorPrompt, state.parties]);

  const suggestedFull = getSuggestedFullBalance(selectedPartyBal, sfMode);

  const draftBlocker = useMemo(() => {
    if (!draft || !preview) return null;
    if (!preview.valid) return preview.errors[0] || 'Check highlighted errors above.';
    if (preview.requiresNetAck && !ackNet) return 'Tick the box above to confirm the net decrease.';
    if (preview.requiresNegativeAck && !ackNeg) return 'Tick the box above to confirm the negative balance.';
    return null;
  }, [draft, preview, ackNet, ackNeg]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <ConfettiBurst fireKey={confettiKey} />

      {/* Left column: Prompt book (default, viewport-locked) or Simple form */}
      <div className="lg:col-span-7 min-w-0">
        {entryTab === 'simple' && successInfo && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-signal-cyan/50 bg-signal-panel px-4 py-3.5 text-sm text-signal-ink motion-safe:animate-[ledger-arrive_240ms_ease-out]"
          >
            <Check className="size-5 shrink-0 text-signal-cyan" />
            <span className="min-w-0 flex-1">{successInfo.text}</span>
            {successInfo.voucherId && (
              <button
                type="button"
                onClick={() => handleUndoPosted(successInfo.voucherId!)}
                className="min-h-11 rounded-xl border border-signal-line px-3 text-xs font-semibold text-signal-ink hover:bg-signal-raised cursor-pointer"
              >
                Edit / Undo
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSuccessInfo(null);
                sfAmountRef.current?.focus();
              }}
              className="min-h-11 rounded-xl px-3 text-xs font-semibold text-signal-accent hover:bg-signal-raised cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <section
          className={
            entryTab === 'smart'
              ? 'flex flex-col h-[calc(100dvh-13.25rem)] sm:h-[calc(100dvh-9.75rem)] lg:h-[calc(100dvh-8.75rem)] min-h-[420px] max-h-[820px] rounded-2xl border border-signal-line bg-linear-to-br from-signal-hero to-signal-panel overflow-hidden'
              : 'rounded-2xl border border-signal-line bg-linear-to-br from-signal-hero to-signal-panel p-4 sm:p-6'
          }
        >
          {/* Mode Switcher */}
          <div
            className={
              entryTab === 'smart'
                ? 'shrink-0 flex items-center justify-between gap-2 border-b border-signal-line bg-signal-panel/75 px-3 py-2'
                : 'mb-5 flex flex-wrap items-center justify-between gap-3'
            }
          >
            <div
              role="tablist"
              aria-label="Entry method"
              className="inline-flex shrink-0 rounded-xl border border-signal-line bg-signal-base/70 p-0.5 sm:p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={entryTab === 'smart'}
                onClick={() => {
                  setEntryTab('smart');
                  setSfError(null);
                }}
                className={`inline-flex min-h-9 sm:min-h-10 items-center gap-1 rounded-lg px-2.5 sm:px-3.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  entryTab === 'smart'
                    ? 'bg-signal-accent text-signal-action'
                    : 'text-signal-muted hover:text-signal-ink'
                }`}
              >
                <Sparkles className="size-3.5 shrink-0" />
                Prompt book
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={entryTab === 'simple'}
                onClick={() => {
                  setEntryTab('simple');
                  setErrorMsg(null);
                }}
                className={`min-h-9 sm:min-h-10 rounded-lg px-2.5 sm:px-3.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  entryTab === 'simple'
                    ? 'bg-signal-accent text-signal-action'
                    : 'text-signal-muted hover:text-signal-ink'
                }`}
              >
                Simple form
              </button>
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              {entryTab === 'smart' && (chatFeed.length > 0 || Boolean(activePromptText) || Boolean(draft) || Boolean(question) || batchItems.length > 0) && (
                <button
                  type="button"
                  onClick={() => setShowExamplesPanel((v) => !v)}
                  className={`min-h-9 rounded-lg border px-2 sm:px-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    showExamplesPanel
                      ? 'border-signal-accent bg-signal-accent/15 text-signal-accent'
                      : 'border-signal-line bg-signal-base text-signal-muted hover:text-signal-ink'
                  }`}
                >
                  Examples
                </button>
              )}
              {entryTab === 'smart' && chatFeed.length > 0 && (
                <button
                  type="button"
                  onClick={() => setChatFeed([])}
                  className="min-h-9 rounded-lg px-2 text-xs font-medium whitespace-nowrap text-signal-muted hover:text-signal-ink hover:bg-signal-raised cursor-pointer"
                >
                  Clear
                </button>
              )}
              <span className="hidden xl:inline text-xs font-medium text-signal-muted whitespace-nowrap">INR · Review inline</span>
            </div>
          </div>

          {/* ================= TAB 1: SIMPLE FORM ================= */}
          {entryTab === 'simple' && (
            <form onSubmit={handleSimplePost} className="space-y-5" noValidate>
              {/* 1. Action Type */}
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-signal-muted">
                    1. What happened?
                  </span>
                  <button
                    type="button"
                    aria-expanded={showMoreModes}
                    onClick={() => setShowMoreModes((v) => !v)}
                    className="min-h-9 rounded-lg px-2 text-xs font-semibold text-signal-accent hover:bg-signal-raised cursor-pointer"
                  >
                    {showMoreModes ? 'Fewer types' : 'More types'}
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {PRIMARY_MODES.map((m, idx) => {
                    const active = sfMode === m.code;
                    return (
                      <button
                        key={m.code}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSfMode(m.code)}
                        title={m.hint}
                        className={`min-h-12 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                          idx === PRIMARY_MODES.length - 1 ? 'col-span-2 sm:col-span-1' : ''
                        } ${
                          active
                            ? 'border-signal-accent bg-signal-accent text-signal-action'
                            : 'border-signal-line bg-signal-panel text-signal-ink hover:bg-signal-raised'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
                {showMoreModes && (
                  <div className="mt-2 grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {EXTRA_MODES.map((m) => {
                      const active = sfMode === m.code;
                      return (
                        <button
                          key={m.code}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSfMode(m.code)}
                          title={m.hint}
                          className={`min-h-11 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-signal-accent bg-signal-accent text-signal-action'
                              : 'border-signal-line bg-signal-panel text-signal-muted hover:text-signal-ink hover:bg-signal-raised'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 2. Party / Category / Transfer Destination */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {sfMode === 'X' ? (
                  <>
                    <div>
                      <label htmlFor="sf-from-party" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-signal-muted">
                        From party (reduces owed)
                      </label>
                      <select
                        id="sf-from-party"
                        value={sfFromParty}
                        onChange={(e) => setSfFromParty(e.target.value)}
                        className="min-h-12 w-full rounded-xl border border-signal-line bg-signal-panel px-3 text-sm text-signal-ink"
                      >
                        <option value="">Select party…</option>
                        {balances.partyBalances.map((p) => (
                          <option key={p.partyCode} value={p.partyCode}>
                            {p.canonicalName} · {formatPartyOptionBalance(p, 'R')}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="sf-to-party" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-signal-muted">
                        To party (receives offset)
                      </label>
                      <select
                        id="sf-to-party"
                        value={sfToParty}
                        onChange={(e) => setSfToParty(e.target.value)}
                        className="min-h-12 w-full rounded-xl border border-signal-line bg-signal-panel px-3 text-sm text-signal-ink"
                      >
                        <option value="">Select party…</option>
                        {balances.partyBalances.map((p) => (
                          <option key={p.partyCode} value={p.partyCode}>
                            {p.canonicalName} · {formatPartyOptionBalance(p, 'R')}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : sfMode === 'E' ? (
                  <div>
                    <label htmlFor="sf-category" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-signal-muted">
                      2. Category
                    </label>
                    <select
                      id="sf-category"
                      value={sfCategory}
                      onChange={(e) => setSfCategory(e.target.value)}
                      className="min-h-12 w-full rounded-xl border border-signal-line bg-signal-panel px-3 text-sm text-signal-ink"
                    >
                      {state.categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : sfMode === 'T' ? (
                  <div>
                    <label htmlFor="sf-dest" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-signal-muted">
                      2. Transfer to account
                    </label>
                    <select
                      id="sf-dest"
                      value={sfDest}
                      onChange={(e) => setSfDest(e.target.value as LiquidAccountCode)}
                      className="min-h-12 w-full rounded-xl border border-signal-line bg-signal-panel px-3 text-sm text-signal-ink"
                    >
                      {ACCOUNT_OPTIONS.map((a) => (
                        <option key={a.code} value={a.code}>
                          {a.label} · {formatINR(liquidBalMap[a.code])}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label htmlFor="sf-party" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-signal-muted">
                      2. Party
                    </label>
                    <select
                      id="sf-party"
                      value={sfParty}
                      onChange={(e) => {
                        setSfParty(e.target.value);
                        setSfReceiveKind('PRINCIPAL');
                      }}
                      className="min-h-12 w-full rounded-xl border border-signal-line bg-signal-panel px-3 text-sm text-signal-ink"
                    >
                      <option value="">Choose person / party…</option>
                      <optgroup label={sfMode === 'P' || sfMode === 'B' || sfMode === 'IP' ? 'Creditors & Active' : 'Debtors & Active'}>
                        {primaryParties.map((p) => (
                          <option key={p.partyCode} value={p.partyCode}>
                            {p.canonicalName} · {formatPartyOptionBalance(p, sfMode)}
                          </option>
                        ))}
                      </optgroup>
                      {otherParties.length > 0 && (
                        <optgroup label="Other parties">
                          {otherParties.map((p) => (
                            <option key={p.partyCode} value={p.partyCode}>
                              {p.canonicalName} · {formatPartyOptionBalance(p, sfMode)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                )}

                {/* Amount */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label htmlFor="sf-amount" className="text-xs font-semibold uppercase tracking-wide text-signal-muted">
                      {sfMode === 'X' ? 'Amount (₹)' : '3. Amount (₹)'}
                    </label>
                    {suggestedFull > 0 && (
                      <button
                        type="button"
                        onClick={() => setSfAmount(String(suggestedFull))}
                        className="text-xs font-semibold text-signal-accent hover:underline cursor-pointer"
                      >
                        Full {formatINR(suggestedFull)}
                      </button>
                    )}
                  </div>
                  <input
                    ref={sfAmountRef}
                    id="sf-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    inputMode="decimal"
                    placeholder="0"
                    value={sfAmount}
                    onChange={(e) => setSfAmount(e.target.value)}
                    className="min-h-12 w-full rounded-xl border border-signal-line bg-signal-panel px-3.5 font-mono text-lg font-semibold tabular-nums text-signal-ink placeholder:text-signal-muted/60"
                  />
                </div>
              </div>

              {/* Quick amount chips */}
              <div className="flex flex-wrap items-center gap-1.5" aria-label="Quick amounts">
                {QUICK_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setSfAmount(String(amt))}
                    className="min-h-10 rounded-lg border border-signal-line bg-signal-panel px-3 font-mono text-xs font-medium text-signal-muted hover:border-signal-accent hover:text-signal-ink cursor-pointer"
                  >
                    ₹{amt.toLocaleString('en-IN')}
                  </button>
                ))}
              </div>

              {/* Context-specific simple toggles (zero split editor jargon) */}
              {sfMode === 'R' && selectedPartyBal && selectedPartyBal.interestReceivable > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-signal-line bg-signal-panel/70 p-3">
                  <span className="text-xs font-medium text-signal-muted mr-1">Apply to:</span>
                  {([
                    ['PRINCIPAL', 'Principal'],
                    ['ACCRUED', `Pending interest (${formatINR(selectedPartyBal.interestReceivable)})`],
                    ['INCOME', 'Fresh interest'],
                  ] as const).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={sfReceiveKind === val}
                      onClick={() => setSfReceiveKind(val)}
                      className={`min-h-10 rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                        sfReceiveKind === val
                          ? 'border-signal-accent bg-signal-accent text-signal-action'
                          : 'border-signal-line bg-signal-base text-signal-ink hover:bg-signal-raised'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {sfMode === 'I' && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-signal-muted mr-1">Status:</span>
                  {([
                    ['CASH', 'Received now (Cash/Bank)'],
                    ['ACCRUE', 'Mark pending (no cash)'],
                  ] as const).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={sfIntInMode === val}
                      onClick={() => setSfIntInMode(val)}
                      className={`min-h-10 rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                        sfIntInMode === val
                          ? 'border-signal-accent bg-signal-accent text-signal-action'
                          : 'border-signal-line bg-signal-panel text-signal-ink hover:bg-signal-raised'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {sfMode === 'IP' && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-signal-muted mr-1">Status:</span>
                  {([
                    ['PAID', 'Paid now (Cash/Bank)'],
                    ['ACCRUED', 'Due later (accrue)'],
                  ] as const).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={sfIntOutMode === val}
                      onClick={() => setSfIntOutMode(val)}
                      className={`min-h-10 rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                        sfIntOutMode === val
                          ? 'border-signal-accent bg-signal-accent text-signal-action'
                          : 'border-signal-line bg-signal-panel text-signal-ink hover:bg-signal-raised'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {/* 4. Account selector pills (defaults to Cash) */}
              {sfMode !== 'X' &&
                !(sfMode === 'I' && sfIntInMode === 'ACCRUE') &&
                !(sfMode === 'IP' && sfIntOutMode === 'ACCRUED') && (
                  <div>
                    <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-signal-muted">
                      {sfMode === 'T' ? '4. From account' : '4. Account'}
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {ACCOUNT_OPTIONS.map((acct) => {
                        const active = sfSource === acct.code;
                        const bal = liquidBalMap[acct.code];
                        return (
                          <button
                            key={acct.code}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setSfSource(acct.code)}
                            className={`flex min-h-14 flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                              active
                                ? 'border-signal-accent bg-signal-raised text-signal-ink ring-1 ring-signal-accent/40'
                                : 'border-signal-line bg-signal-panel text-signal-muted hover:bg-signal-raised hover:text-signal-ink'
                            }`}
                          >
                            <span className="text-xs font-semibold">{acct.short}</span>
                            <span className={`font-mono text-sm font-semibold tabular-nums ${bal < 0 ? 'text-signal-rose' : active ? 'text-signal-accent' : 'text-signal-ink'}`}>
                              <AnimatedINR value={bal} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* Date + Optional Note */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="sf-date" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-signal-muted">
                    Date
                  </label>
                  <input
                    id="sf-date"
                    type="date"
                    value={sfDate}
                    onChange={(e) => setSfDate(e.target.value)}
                    className="min-h-12 w-full rounded-xl border border-signal-line bg-signal-panel px-3 font-mono text-sm text-signal-ink"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="sf-note" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-signal-muted">
                    Note (optional)
                  </label>
                  <input
                    id="sf-note"
                    type="text"
                    value={sfNote}
                    onChange={(e) => setSfNote(e.target.value)}
                    placeholder={
                      sfMode === 'E'
                        ? `e.g. ${sfCategory} bill`
                        : 'Add a short note or reference…'
                    }
                    className="min-h-12 w-full rounded-xl border border-signal-line bg-signal-panel px-3 text-sm text-signal-ink placeholder:text-signal-muted/70"
                  />
                </div>
              </div>

              {/* Instant Live Preview */}
              {sfPreview && sfDraft && (
                <div className="rounded-xl border border-signal-line bg-signal-panel p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-signal-muted">
                      Preview before posting
                    </span>
                    {sfPreview.lines.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSfShowJournal((v) => !v)}
                        className="text-xs font-semibold text-signal-accent hover:underline cursor-pointer"
                      >
                        {sfShowJournal ? 'Hide DR/CR lines' : 'Show DR/CR lines'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    {sfMode !== 'X' &&
                      !(sfMode === 'I' && sfIntInMode === 'ACCRUE') &&
                      !(sfMode === 'IP' && sfIntOutMode === 'ACCRUED') && (
                        <div>
                          <div className="text-signal-muted">{ACCOUNT_OPTIONS.find((a) => a.code === sfSource)?.short} balance</div>
                          <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-signal-ink">
                            {formatINR(sfPreview.liquidBefore[sfSource])} → {formatINR(sfPreview.liquidAfter[sfSource])}
                          </div>
                        </div>
                      )}
                    {sfMode === 'T' && (
                      <div>
                        <div className="text-signal-muted">{ACCOUNT_OPTIONS.find((a) => a.code === sfDest)?.short} balance</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-signal-ink">
                          {formatINR(sfPreview.liquidBefore[sfDest])} → {formatINR(sfPreview.liquidAfter[sfDest])}
                        </div>
                      </div>
                    )}
                    {sfPreview.partyBefore && sfPreview.partyAfter && (
                      <div>
                        <div className="text-signal-muted">{sfPreview.partyBefore.partyName}</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-signal-ink">
                          {sfMode === 'P' || sfMode === 'B'
                            ? `${formatINR(sfPreview.partyBefore.principalPayable)} → ${formatINR(sfPreview.partyAfter.principalPayable)}`
                            : sfMode === 'R' && sfReceiveKind === 'ACCRUED'
                              ? `${formatINR(sfPreview.partyBefore.interestReceivable)} → ${formatINR(sfPreview.partyAfter.interestReceivable)}`
                              : `${formatINR(sfPreview.partyBefore.principalReceivable)} → ${formatINR(sfPreview.partyAfter.principalReceivable)}`}
                        </div>
                      </div>
                    )}
                    {sfMode === 'X' && selectedFromBal && selectedToBal && (
                      <div>
                        <div className="text-signal-muted">Offset</div>
                        <div className="mt-0.5 text-sm font-semibold text-signal-ink">
                          {selectedFromBal.canonicalName} → {selectedToBal.canonicalName}
                        </div>
                      </div>
                    )}
                    <div>
                      <div className="text-signal-muted">Net position</div>
                      <div
                        className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                          sfPreview.netChange < 0
                            ? 'text-signal-rose'
                            : sfPreview.netChange > 0
                              ? 'text-signal-cyan'
                              : 'text-signal-ink'
                        }`}
                      >
                        {formatINR(sfPreview.netInclBefore)} → {formatINR(sfPreview.netInclAfter)}
                      </div>
                    </div>
                  </div>

                  {sfShowJournal && sfPreview.lines.length > 0 && (
                    <div className="overflow-x-auto border-t border-signal-line pt-3">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-signal-line text-signal-muted">
                            <th className="py-1.5 text-left font-medium">Account</th>
                            <th className="py-1.5 text-right font-medium w-24">Debit</th>
                            <th className="py-1.5 text-right font-medium w-24">Credit</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sfPreview.lines.map((line, idx) => (
                            <tr key={idx} className="border-b border-signal-line/50 last:border-b-0">
                              <td className="py-1.5 pr-2 text-signal-ink">{line.accountName}</td>
                              <td className="py-1.5 text-right font-mono tabular-nums text-signal-ink">
                                {line.debit > 0 ? formatINR(line.debit) : '—'}
                              </td>
                              <td className="py-1.5 text-right font-mono tabular-nums text-signal-ink">
                                {line.credit > 0 ? formatINR(line.credit) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Hard errors */}
                  {sfPreview.errors.length > 0 && (
                    <div role="alert" className="rounded-xl border border-signal-rose/40 bg-signal-rose/10 p-3 text-xs font-medium text-signal-rose space-y-1">
                      {sfPreview.errors.map((err, i) => (
                        <p key={i}>{err}</p>
                      ))}
                    </div>
                  )}

                  {/* Inline confirmations — NO hidden modal trap */}
                  {sfPreview.warnings.length > 0 && (
                    <div className="rounded-xl border border-signal-amber/40 bg-signal-amber/10 p-3 text-xs text-signal-amber space-y-2">
                      {sfPreview.warnings.map((w, i) => (
                        <p key={i}>{w}</p>
                      ))}
                      {sfPreview.requiresNetAck && (
                        <label className="flex items-start gap-2.5 pt-1 font-semibold text-signal-ink cursor-pointer">
                          <input
                            type="checkbox"
                            checked={sfAckNet}
                            onChange={(e) => setSfAckNet(e.target.checked)}
                            className="mt-0.5 size-4 accent-signal-accent"
                          />
                          <span>
                            Confirm net position decrease of {formatINR(Math.abs(sfPreview.netChange))} ({formatINR(sfPreview.netInclBefore)} → {formatINR(sfPreview.netInclAfter)})
                          </span>
                        </label>
                      )}
                      {sfPreview.requiresNegativeAck && (
                        <label className="flex items-start gap-2.5 pt-1 font-semibold text-signal-ink cursor-pointer">
                          <input
                            type="checkbox"
                            checked={sfAckNeg}
                            onChange={(e) => setSfAckNeg(e.target.checked)}
                            className="mt-0.5 size-4 accent-signal-accent"
                          />
                          <span>Confirm negative cash/bank balance within limit.</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )}

              {sfError && (
                <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-signal-rose/40 bg-signal-rose/10 px-4 py-3 text-sm text-signal-rose">
                  <AlertTriangle className="size-4 mt-0.5 shrink-0" />
                  <span>{sfError}</span>
                </div>
              )}

              {/* Primary Submit Bar */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={Boolean(sfBlocker)}
                  className="min-h-12 rounded-xl bg-signal-accent px-6 text-sm font-bold text-signal-action hover:bg-signal-accent-hover disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {sfMode === 'H' ? 'Save pending' : 'Post entry'}
                </button>
                {(sfAmount || sfNote || sfParty || sfFromParty || sfToParty) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSfAmount('');
                      setSfNote('');
                      setSfParty('');
                      setSfFromParty('');
                      setSfToParty('');
                      setSfReceiveKind('PRINCIPAL');
                      setSfAckNet(false);
                      setSfAckNeg(false);
                      setSfError(null);
                    }}
                    className="min-h-12 rounded-xl border border-signal-line px-4 text-sm font-medium text-signal-muted hover:bg-signal-raised hover:text-signal-ink cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                {sfBlocker && (
                  <span className="text-xs text-signal-muted">{sfBlocker}</span>
                )}
              </div>
            </form>
          )}

          {/* ================= TAB 1 (DEFAULT): PROMPT BOOK (SCROLLING THREAD + PINNED COMPOSER) ================= */}
          {entryTab === 'smart' && (
            <>
              <div
                ref={threadScrollRef}
                aria-label="Prompt book thread"
                className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-4"
              >
              {/* Welcome & Quick examples when empty or toggled */}
              {(showExamplesPanel ||
                (chatFeed.length === 0 &&
                  !activePromptText &&
                  !draft &&
                  !question &&
                  batchItems.length === 0 &&
                  !errorMsg &&
                  !successInfo)) && (
                <div className="rounded-2xl border border-signal-line/80 bg-signal-panel/70 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <h2 className="text-base font-semibold tracking-tight text-signal-ink">
                        Prompt book
                      </h2>
                      <p className="text-xs text-signal-muted">
                        Type any entry in English, Hinglish, shorthand, bank SMS, or multiple lines. Every question, party check, and confirmation happens right here.
                      </p>
                    </div>
                    {showExamplesPanel && (
                      <button
                        type="button"
                        onClick={() => setShowExamplesPanel(false)}
                        aria-label="Hide examples"
                        className="grid size-8 shrink-0 place-items-center rounded-lg text-signal-muted hover:bg-signal-raised cursor-pointer"
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </div>

                  {/* Quick natural prompt examples */}
                  <div className="flex flex-wrap gap-1.5" aria-label="Quick examples">
                    {NATURAL_PROMPTS.map((ex) => (
                      <button
                        key={ex.label}
                        type="button"
                        onClick={() => {
                          setPrompt(ex.prompt);
                          setErrorMsg(null);
                          setSuccessInfo(null);
                          promptInput.current?.focus();
                        }}
                        className="min-h-9 rounded-xl border border-signal-line bg-signal-base px-2.5 text-xs font-medium text-signal-muted hover:text-signal-ink hover:border-signal-accent transition-colors cursor-pointer"
                      >
                        {ex.label}
                      </button>
                    ))}
                  </div>

                  {/* Saved templates */}
                  {(templates.length > 0 || prompt.trim() || savingTemplate) && (
                    <div className="pt-2 border-t border-signal-line/60 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-signal-muted">
                          <Bookmark className="size-3.5" />
                          Saved templates
                        </p>
                        {prompt.trim() && !savingTemplate && (
                          <button
                            type="button"
                            onClick={() => {
                              setTemplateLabel('');
                              setSavingTemplate(true);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-signal-accent hover:underline cursor-pointer"
                          >
                            <Plus className="size-3" />
                            Save prompt
                          </button>
                        )}
                      </div>

                      {savingTemplate && (
                        <form onSubmit={handleSaveTemplate} className="flex flex-col sm:flex-row gap-2">
                          <input
                            aria-label="Template name"
                            value={templateLabel}
                            onChange={(e) => setTemplateLabel(e.target.value)}
                            placeholder="Label (e.g. Bittu Monthly Interest)"
                            className="min-h-10 flex-1 rounded-xl border border-signal-line bg-signal-base px-3 text-xs text-signal-ink"
                          />
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              className="min-h-10 rounded-xl bg-signal-accent px-4 text-xs font-semibold text-signal-action cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setSavingTemplate(false)}
                              className="min-h-10 rounded-xl border border-signal-line bg-signal-base px-3 text-xs text-signal-muted cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}

                      {templates.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {templates.map((tpl) => (
                            <div
                              key={tpl.id}
                              className="inline-flex items-center rounded-xl border border-signal-cyan/35 bg-signal-base overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setPrompt(tpl.prompt);
                                  setErrorMsg(null);
                                  setSuccessInfo(null);
                                  promptInput.current?.focus();
                                }}
                                title={tpl.prompt}
                                className="min-h-9 px-2.5 text-xs font-semibold text-signal-cyan hover:bg-signal-raised whitespace-nowrap cursor-pointer"
                              >
                                {tpl.label}
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove template ${tpl.label}`}
                                onClick={() => handleDeleteTemplate(tpl.id)}
                                className="min-h-9 px-2 text-signal-muted hover:text-signal-rose cursor-pointer"
                              >
                                <X className="size-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Collapsible shorthand codes */}
                  <details className="rounded-xl border border-signal-line bg-signal-base/60 px-3 py-2">
                    <summary className="cursor-pointer select-none text-xs font-semibold text-signal-muted hover:text-signal-ink">
                      Shorthand codes &amp; more examples
                    </summary>
                    <div className="mt-2.5 space-y-2.5 pb-1">
                      <div className="flex flex-wrap gap-1.5" aria-label="Shorthand modes">
                        {SHORTCUTS.map((mode) => (
                          <button
                            type="button"
                            key={mode.code}
                            onClick={() => useShortcut(mode.code, true)}
                            aria-label={`${mode.code}: ${mode.label}`}
                            title={mode.label}
                            className="min-h-9 min-w-9 rounded-lg border border-signal-line bg-signal-panel px-2 font-mono text-xs font-semibold text-signal-accent hover:bg-signal-raised cursor-pointer"
                          >
                            {mode.code}
                          </button>
                        ))}
                      </div>

                      {recentParties.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="text-signal-muted mr-1">Recent:</span>
                          {recentParties.map((party) => (
                            <button
                              type="button"
                              key={party.partyCode}
                              onClick={() => useShortcut(party.mnemonic || party.partyCode)}
                              className="min-h-9 rounded-lg border border-signal-line bg-signal-panel px-2.5 text-signal-ink hover:bg-signal-raised cursor-pointer"
                            >
                              {party.canonicalName}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        {EXAMPLE_PROMPTS.map((ex) => (
                          <button
                            key={ex.label}
                            type="button"
                            onClick={() => {
                              setPrompt(ex.prompt);
                              setErrorMsg(null);
                              setSuccessInfo(null);
                              promptInput.current?.focus();
                            }}
                            className="min-h-9 rounded-lg border border-signal-line bg-signal-panel px-2.5 text-xs font-medium text-signal-muted hover:text-signal-ink hover:border-signal-accent cursor-pointer"
                          >
                            {ex.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </details>
                </div>
              )}

              {/* Chronological saved Prompt Book history (oldest top → newest right above composer) */}
              {chatFeed.length > 0 && (
                <div aria-label="Session entry log" className="space-y-3">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-signal-muted">
                      Prompt history ({chatFeed.length}) · Saved on this device
                    </span>
                  </div>
                  {[...chatFeed].reverse().map((item) => {
                    const isCorrection = Boolean(item.replacesVoucherId);
                    return (
                      <div
                        key={item.id}
                        className={`space-y-1.5 ${isCorrection ? 'pl-3 border-l-2 border-signal-accent/50' : ''}`}
                      >
                        <div className="flex justify-end">
                          <div className="max-w-[85%] rounded-2xl rounded-tr-sm border border-signal-line bg-signal-base px-3.5 py-2 text-xs text-signal-ink">
                            {isCorrection && (
                              <span className="mr-1.5 font-mono text-[10px] font-semibold text-signal-accent">
                                Correction for {item.replacesVoucherId}
                              </span>
                            )}
                            {item.prompt}
                          </div>
                        </div>
                        <div className="flex justify-start">
                          <div className="max-w-[96%] rounded-2xl rounded-tl-sm border border-signal-cyan/35 bg-signal-cyan/10 px-3.5 py-2 text-xs flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                            <Check className="size-3.5 shrink-0 text-signal-cyan" />
                            <span className={item.status === 'reversed' ? 'line-through text-signal-muted' : 'text-signal-ink font-medium'}>
                              {item.summary}
                              {item.amount != null && item.amount > 0 ? ` · ${formatINR(item.amount)}` : ''}
                            </span>
                            <span className="font-mono text-[11px] text-signal-muted">{item.timestamp}</span>
                            {item.voucherId && item.status === 'posted' && (
                              <div className="ml-auto flex flex-wrap items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => handleUndoToPrompt(item.voucherId!, item.prompt)}
                                  className="font-semibold text-signal-accent hover:underline cursor-pointer"
                                >
                                  Edit in prompt
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUndoPosted(item.voucherId!)}
                                  className="font-semibold text-signal-ink hover:underline cursor-pointer"
                                >
                                  Edit in form
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUndoToPrompt(item.voucherId!, item.prompt)}
                                  className="font-semibold text-signal-rose hover:underline cursor-pointer"
                                >
                                  Undo
                                </button>
                              </div>
                            )}
                            {item.status === 'reversed' && (
                              <span className="ml-auto font-semibold text-signal-muted">Reversed</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Active Prompt Bubble inside thread */}
              {activePromptText && (loadingGemini || question || draft || batchItems.length > 0 || errorMsg) && (
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm border border-signal-accent/45 bg-signal-accent/15 px-3.5 py-2 text-sm text-signal-ink whitespace-pre-wrap">
                    {activePromptText}
                  </div>
                </div>
              )}

              {/* Previous Q&A turns within the current prompt */}
              {turnReplies.length > 0 && (
                <div className="space-y-2">
                  {turnReplies.map((turn, idx) => (
                    <div
                      key={`${turn.role}-${idx}`}
                      className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[90%] rounded-2xl px-3.5 py-2 text-xs ${
                          turn.role === 'user'
                            ? 'rounded-tr-sm border border-signal-line bg-signal-base text-signal-ink'
                            : 'rounded-tl-sm border border-signal-line bg-signal-panel text-signal-muted'
                        }`}
                      >
                        {turn.text}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* AI Parsing status bubble */}
              {loadingGemini && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm border border-signal-line bg-signal-panel px-3.5 py-2.5 text-xs text-signal-muted">
                    <Sparkles className="size-3.5 text-signal-accent animate-pulse" />
                    Reading your entry…
                  </div>
                </div>
              )}

              {/* Batch Review inline in Prompt Book */}
              {batchItems.length > 0 && (
                <div ref={batchSectionRef}>
                  <EntryBatchCard
                    items={batchItems}
                    state={state}
                    onToggleItem={(id) =>
                      setBatchItems((prev) =>
                        prev.map((item) => (item.id === id ? { ...item, selected: !item.selected } : item)),
                      )
                    }
                    onRemoveItem={(id) =>
                      setBatchItems((prev) => prev.filter((item) => item.id !== id))
                    }
                    onEditItem={(item) => {
                      setBatchItems([]);
                      setActivePromptText(item.rawLine);
                      setTurnReplies([]);
                      setPrompt(item.rawLine);
                      if (item.draft) {
                        setDraft(item.draft);
                        setQuestion(null);
                        setParseEngine('shorthand');
                        setEditing(true);
                      } else {
                        const res = parseShorthandPrompt(item.rawLine, state, defaultDate);
                        applyParseResult(res, 'shorthand');
                      }
                    }}
                    onPostSelected={handlePostBatch}
                    onCancel={() => resetComposer()}
                  />
                </div>
              )}

              {/* Error / Party match / Quick-Add inline in Prompt Book */}
              {errorMsg && (
                <div ref={errorHelpRef}>
                  <EntryErrorHelp
                    errorMsg={errorMsg}
                    prompt={effectiveErrorPrompt}
                    parties={state.parties}
                    partyBalances={balances.partyBalances}
                    onPickParty={handlePickSuggestedParty}
                    onQuickAddParty={handleQuickAddParty}
                    onApplyExample={handleApplyHelpExample}
                    onOpenSimpleForm={() => {
                      setEntryTab('simple');
                      setErrorMsg(null);
                    }}
                    onDismiss={() => {
                      setErrorMsg(null);
                      promptInput.current?.focus();
                    }}
                  />
                </div>
              )}

              {/* Inline numbered interactive Question Card (right inside Prompt Book thread) */}
              {question && draft && (
                <section className="rounded-2xl border border-signal-amber/70 bg-signal-panel p-4 space-y-3" aria-live="polite">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-signal-amber">
                      Quick question · Tap an option or reply below
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        resetComposer();
                        promptInput.current?.focus();
                      }}
                      className="min-h-8 rounded-lg px-2 text-xs text-signal-muted hover:bg-signal-raised cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                  <h3 className="text-sm sm:text-base font-semibold text-signal-ink">{question.text}</h3>
                  <div className="space-y-2">
                    {question.options.map((opt, idx) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => handleSelectOption(opt)}
                        className={`w-full text-left min-h-11 px-3.5 py-2.5 rounded-xl border text-sm font-medium transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                          idx === 0
                            ? 'bg-signal-accent text-signal-action border-signal-accent hover:bg-signal-accent-hover'
                            : 'bg-signal-base text-signal-ink border-signal-line hover:bg-signal-raised'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`grid size-6 shrink-0 place-items-center rounded-md font-mono text-xs font-bold ${
                              idx === 0
                                ? 'bg-signal-action/15 text-signal-action'
                                : 'bg-signal-panel text-signal-muted border border-signal-line'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <span className="min-w-0 break-words">
                            {opt}
                            {idx === 0 && <span className="ml-2 text-xs opacity-85">(Recommended)</span>}
                          </span>
                        </span>
                        <ArrowRight className="size-4 shrink-0 opacity-75" />
                      </button>
                    ))}
                  </div>

                  {unknownClarificationCandidate && (
                    <div className="rounded-xl border border-signal-cyan/40 bg-signal-cyan/10 p-3 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-signal-ink">
                          New party: <span className="text-signal-cyan">&ldquo;{unknownClarificationCandidate}&rdquo;</span>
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
                        onClick={() => handleQuickAddParty(unknownClarificationCandidate, newPartyType)}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-signal-accent px-3.5 text-xs font-bold text-signal-action hover:bg-signal-accent-hover cursor-pointer"
                      >
                        <Plus className="size-3.5" />
                        Add &ldquo;{unknownClarificationCandidate}&rdquo; &amp; continue
                      </button>
                    </div>
                  )}

                  {clarificationPartySuggestions && clarificationPartySuggestions.parties.length > 0 && (
                    <div className="border-t border-signal-line/70 pt-3 space-y-2">
                      <p className="text-xs font-semibold text-signal-muted">
                        {clarificationPartySuggestions.matchedFromPrompt
                          ? 'Did you mean one of these parties?'
                          : 'Or pick a party to retry instantly'}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {clarificationPartySuggestions.parties.map((party) => (
                          <button
                            key={party.partyCode}
                            type="button"
                            onClick={() => handlePickSuggestedParty(party)}
                            className="min-h-9 rounded-xl border border-signal-line bg-signal-base px-3 text-xs font-semibold text-signal-ink hover:border-signal-accent hover:bg-signal-raised cursor-pointer"
                          >
                            {party.canonicalName}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Parsed / promoted draft preview card (Smart tab) */}
              {draft && !question && preview && (
          <section
            ref={draftSectionRef}
            className="rounded-2xl border border-dashed border-signal-accent/50 bg-signal-panel p-3.5 sm:p-4 space-y-3 motion-safe:animate-[ledger-arrive_280ms_ease-out]"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-signal-line">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-signal-ink">
                    Review · {getModeLabel(draft.mode)}
                  </h3>
                  {parseEngine && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-signal-line bg-signal-base px-2 py-0.5 text-[11px] font-semibold text-signal-muted">
                      {parseEngine === 'gemini' ? 'AI parsed' : parseEngine === 'sms' ? 'SMS parsed' : parseEngine === 'promoted' ? 'Loaded draft' : 'Understood'}
                    </span>
                  )}
                </div>
                <div className="text-xs text-signal-muted mt-0.5 font-mono">
                  {draft.date}
                  {draft.partyName ? ` · ${draft.partyName}` : ''}
                  {draft.source ? ` · ${draft.source}` : ''}
                  {draft.destination ? ` → ${draft.destination}` : ''}
                </div>
              </div>
              <span className="text-xs font-medium text-signal-brass">
                Not posted yet
              </span>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-medium text-signal-muted">
                  {editing ? 'Edit fields (updates preview live)' : 'Remark'}
                </span>
                <div className="flex items-center gap-3">
                  {canEditInSimpleForm(draft) && (
                    <button
                      type="button"
                      onClick={() => loadDraftIntoSimpleForm(draft)}
                      className="text-xs font-semibold text-signal-muted hover:text-signal-ink hover:underline cursor-pointer"
                    >
                      Open in form
                    </button>
                  )}
                  {draft.mode !== 'CLOSE' && draft.mode !== 'C' && (
                    <button
                      type="button"
                      onClick={() => setEditing((v) => !v)}
                      className="text-xs font-semibold text-signal-accent hover:underline cursor-pointer"
                    >
                      {editing ? 'Done editing' : 'Edit fields'}
                    </button>
                  )}
                </div>
              </div>

              {editing && draft.mode !== 'CLOSE' && draft.mode !== 'C' ? (
                <div className="rounded-xl border border-signal-line bg-signal-base/70 p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="edit-mode" className="block text-xs font-medium text-signal-muted mb-1">Mode</label>
                      <select
                        id="edit-mode"
                        value={draft.mode || 'R'}
                        onChange={(e) => handleModeChange(e.target.value as SimpleMode)}
                        className="w-full min-h-11 rounded-lg border border-signal-line bg-signal-panel px-2.5 text-sm text-signal-ink"
                      >
                        {EDITABLE_MODES.map((m) => (
                          <option key={m.value} value={m.value}>{m.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-date" className="block text-xs font-medium text-signal-muted mb-1">Date</label>
                      <input
                        id="edit-date"
                        type="date"
                        value={draft.date}
                        onChange={(e) => updateDraft({ date: e.target.value })}
                        className="w-full min-h-11 rounded-lg border border-signal-line bg-signal-panel px-2.5 font-mono text-sm text-signal-ink"
                      />
                    </div>

                    {draft.mode === 'X' ? (
                      <>
                        <div>
                          <label htmlFor="edit-from-party" className="block text-xs font-medium text-signal-muted mb-1">From Party</label>
                          <select
                            id="edit-from-party"
                            value={draft.fromPartyCode || ''}
                            onChange={(e) => updateDraft({ fromPartyCode: e.target.value || null })}
                            className="w-full min-h-11 rounded-lg border border-signal-line bg-signal-panel px-2.5 text-sm text-signal-ink"
                          >
                            <option value="">Select party…</option>
                            {state.parties.map((p) => (
                              <option key={p.partyCode} value={p.partyCode}>{p.canonicalName}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="edit-to-party" className="block text-xs font-medium text-signal-muted mb-1">To Party</label>
                          <select
                            id="edit-to-party"
                            value={draft.toPartyCode || ''}
                            onChange={(e) => updateDraft({ toPartyCode: e.target.value || null })}
                            className="w-full min-h-11 rounded-lg border border-signal-line bg-signal-panel px-2.5 text-sm text-signal-ink"
                          >
                            <option value="">Select party…</option>
                            {state.parties.map((p) => (
                              <option key={p.partyCode} value={p.partyCode}>{p.canonicalName}</option>
                            ))}
                          </select>
                        </div>
                      </>
                    ) : draft.mode !== 'T' ? (
                      <div>
                        <label htmlFor="edit-party" className="block text-xs font-medium text-signal-muted mb-1">Party</label>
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
                          className="w-full min-h-11 rounded-lg border border-signal-line bg-signal-panel px-2.5 text-sm text-signal-ink"
                        >
                          <option value="">None / Select party…</option>
                          {state.parties.map((p) => (
                            <option key={p.partyCode} value={p.partyCode}>{p.canonicalName}</option>
                          ))}
                        </select>
                      </div>
                    ) : null}

                    <div>
                      <label htmlFor="edit-amount" className="block text-xs font-medium text-signal-muted mb-1">Amount (₹)</label>
                      <input
                        id="edit-amount"
                        type="number"
                        step="0.01"
                        min="0"
                        value={draft.amount ?? ''}
                        onChange={(e) => handleAmountChange(e.target.value)}
                        className="w-full min-h-11 rounded-lg border border-signal-line bg-signal-panel px-2.5 font-mono text-sm text-signal-ink"
                      />
                    </div>

                    {draft.mode !== 'X' && (
                      <div>
                        <label htmlFor="edit-source" className="block text-xs font-medium text-signal-muted mb-1">
                          {draft.mode === 'T' ? 'Source Account' : 'Account'}
                        </label>
                        <select
                          id="edit-source"
                          value={draft.source || ''}
                          onChange={(e) => updateDraft({ source: (e.target.value || null) as LiquidAccountCode | null })}
                          className="w-full min-h-11 rounded-lg border border-signal-line bg-signal-panel px-2.5 text-sm text-signal-ink"
                        >
                          <option value="">None (non-cash accrual)</option>
                          <option value="CASH">Cash in Hand</option>
                          <option value="UCO">UCO Bank</option>
                          <option value="AXIS">Axis Bank</option>
                        </select>
                      </div>
                    )}

                    {(draft.mode === 'T' || draft.mode === 'H') && (
                      <div>
                        <label htmlFor="edit-dest" className="block text-xs font-medium text-signal-muted mb-1">Destination Account</label>
                        <select
                          id="edit-dest"
                          value={draft.destination || ''}
                          onChange={(e) => updateDraft({ destination: (e.target.value || null) as LiquidAccountCode | null })}
                          className="w-full min-h-11 rounded-lg border border-signal-line bg-signal-panel px-2.5 text-sm text-signal-ink"
                        >
                          <option value="">None</option>
                          <option value="CASH">Cash in Hand</option>
                          <option value="UCO">UCO Bank</option>
                          <option value="AXIS">Axis Bank</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Splits editor */}
                  <div className="pt-2 border-t border-signal-line space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-signal-ink">Splits ({draft.splits.length})</span>
                      <div className="flex items-center gap-2">
                        {draft.amount !== null && (
                          <span className={`text-xs font-mono tabular-nums font-medium ${splitMismatch ? 'text-signal-rose' : 'text-signal-cyan'}`}>
                            {formatINR(splitSum, true)} / {formatINR(draft.amount, true)}
                          </span>
                        )}
                        {draft.mode === 'R' && (
                          <button
                            type="button"
                            onClick={handleAddSplit}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-signal-accent hover:underline cursor-pointer"
                          >
                            <Plus className="size-3" /> Add Split
                          </button>
                        )}
                      </div>
                    </div>

                    {draft.splits.map((sp, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <select
                          aria-label={`Split ${idx + 1} kind`}
                          value={sp.kind}
                          onChange={(e) => handleSplitChange(idx, { kind: e.target.value as DraftSplit['kind'] })}
                          className="col-span-4 sm:col-span-3 min-h-10 rounded-lg border border-signal-line bg-signal-panel px-2 text-xs text-signal-ink"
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
                          className="col-span-3 min-h-10 rounded-lg border border-signal-line bg-signal-panel px-2 font-mono text-xs text-signal-ink"
                        />
                        <div className="col-span-4 sm:col-span-5">
                          {sp.kind === 'INTEREST' ? (
                            <select
                              aria-label={`Split ${idx + 1} interest treatment`}
                              value={sp.interestTreatment || (draft.mode === 'IP' ? 'EXPENSE_PAID' : 'INCOME')}
                              onChange={(e) => handleSplitChange(idx, { interestTreatment: e.target.value as InterestTreatment })}
                              className="w-full min-h-10 rounded-lg border border-signal-line bg-signal-panel px-2 text-xs text-signal-ink"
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
                              className="w-full min-h-10 rounded-lg border border-signal-line bg-signal-panel px-2 text-xs text-signal-ink"
                            >
                              {state.categories.map((cat) => (
                                <option key={cat} value={cat}>{cat}</option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs text-signal-muted px-1">—</span>
                          )}
                        </div>
                        <div className="col-span-1 flex justify-end">
                          {draft.splits.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveSplit(idx)}
                              aria-label={`Remove split ${idx + 1}`}
                              className="p-1 text-signal-muted hover:text-signal-rose cursor-pointer"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <label htmlFor="draft-remark" className="block text-xs font-medium text-signal-muted mb-1">Remark</label>
                    <input
                      id="draft-remark"
                      type="text"
                      value={draft.remark}
                      onChange={(e) => updateDraft({ remark: e.target.value })}
                      className="w-full min-h-11 rounded-lg border border-signal-line bg-signal-panel px-3 text-sm text-signal-ink"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-sm text-signal-ink">{draft.remark}</p>
              )}

              {draft.passThrough?.narrationOnly && (
                <p className="text-xs text-signal-muted mt-1.5">
                  Pass-through via {draft.passThrough.intermediaryName}: narration only — zero balance change on intermediary.
                </p>
              )}
            </div>

            {/* Compact Before / After */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2 border-t border-signal-line pt-2.5 text-[11px]">
              <div>
                <div className="text-signal-muted">Cash</div>
                <div className="font-mono tabular-nums text-signal-ink mt-0.5">
                  {formatINR(preview.liquidBefore.CASH)} → {formatINR(preview.liquidAfter.CASH)}
                </div>
              </div>
              <div>
                <div className="text-signal-muted">UCO</div>
                <div className="font-mono tabular-nums text-signal-ink mt-0.5">
                  {formatINR(preview.liquidBefore.UCO)} → {formatINR(preview.liquidAfter.UCO)}
                </div>
              </div>
              <div>
                <div className="text-signal-muted">Axis</div>
                <div className="font-mono tabular-nums text-signal-ink mt-0.5">
                  {formatINR(preview.liquidBefore.AXIS)} → {formatINR(preview.liquidAfter.AXIS)}
                </div>
              </div>
              <div>
                <div className="text-signal-muted">Net Incl. Int.</div>
                <div className={`font-mono tabular-nums mt-0.5 font-semibold ${preview.netChange < 0 ? 'text-signal-rose' : preview.netChange > 0 ? 'text-signal-cyan' : 'text-signal-ink'}`}>
                  {formatINR(preview.netInclBefore)} → {formatINR(preview.netInclAfter)}
                </div>
              </div>
            </div>

            {preview.partyBefore && preview.partyAfter && (
              <div className="text-xs text-signal-muted font-mono tabular-nums">
                {preview.partyBefore.partyName}: Rec {formatINR(preview.partyBefore.principalReceivable)} → {formatINR(preview.partyAfter.principalReceivable)} · Pay {formatINR(preview.partyBefore.principalPayable)} → {formatINR(preview.partyAfter.principalPayable)} · Int {formatINR(preview.partyBefore.interestReceivable)} → {formatINR(preview.partyAfter.interestReceivable)}
              </div>
            )}

            {preview.lines.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowDraftJournal((v) => !v)}
                  className="text-xs font-semibold text-signal-accent hover:underline cursor-pointer"
                >
                  {showDraftJournal ? 'Hide DR/CR lines' : 'Show DR/CR lines'}
                </button>
                {showDraftJournal && (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-signal-line text-signal-muted">
                          <th className="py-1.5 text-left font-medium">Account</th>
                          <th className="py-1.5 text-right font-medium w-24">Debit</th>
                          <th className="py-1.5 text-right font-medium w-24">Credit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.lines.map((line, i) => (
                          <tr key={i} className="border-b border-signal-line/50 last:border-b-0">
                            <td className="py-1.5 pr-2 text-signal-ink">{line.accountName}</td>
                            <td className="py-1.5 text-right font-mono tabular-nums text-signal-ink">
                              {line.debit > 0 ? formatINR(line.debit) : '—'}
                            </td>
                            <td className="py-1.5 text-right font-mono tabular-nums text-signal-ink">
                              {line.credit > 0 ? formatINR(line.credit) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {draft.mode === 'CLOSE' && draft.closeCounts && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-signal-line text-signal-muted">
                      <th className="py-2 text-left font-medium">Account</th>
                      <th className="py-2 text-right font-medium">Calculated</th>
                      <th className="py-2 text-right font-medium">Actual</th>
                      <th className="py-2 text-right font-medium">Diff</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.closeCounts.map((c) => (
                      <tr key={c.account} className="border-b border-signal-line/50">
                        <td className="py-2 font-medium text-signal-ink">{c.account}</td>
                        <td className="py-2 text-right font-mono tabular-nums text-signal-ink">{formatINR(c.calculated)}</td>
                        <td className="py-2 text-right font-mono tabular-nums text-signal-ink">{formatINR(c.actual)}</td>
                        <td className={`py-2 text-right font-mono tabular-nums font-semibold ${c.difference === 0 ? 'text-signal-cyan' : 'text-signal-amber'}`}>
                          {formatINR(c.difference)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {preview.errors.length > 0 && (
              <div role="alert" className="rounded-xl border border-signal-rose/40 bg-signal-rose/10 p-3 text-sm text-signal-rose space-y-1">
                {preview.errors.map((err, i) => (
                  <p key={i}>{err}</p>
                ))}
              </div>
            )}

            {/* Inline confirmation checkboxes (replaces confusing modal) */}
            {preview.warnings.length > 0 && (
              <div className="rounded-xl border border-signal-amber/40 bg-signal-amber/10 p-3.5 text-sm text-signal-amber space-y-2">
                {preview.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
                {preview.requiresNetAck && (
                  <label className="flex items-start gap-2.5 pt-1 font-semibold text-signal-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ackNet}
                      onChange={(e) => setAckNet(e.target.checked)}
                      className="mt-0.5 size-4 accent-signal-accent"
                    />
                    <span>
                      Confirm net position decrease of {formatINR(Math.abs(preview.netChange))} ({formatINR(preview.netInclBefore)} → {formatINR(preview.netInclAfter)})
                    </span>
                  </label>
                )}
                {preview.requiresNegativeAck && (
                  <label className="flex items-start gap-2.5 pt-1 font-semibold text-signal-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ackNeg}
                      onChange={(e) => setAckNeg(e.target.checked)}
                      className="mt-0.5 size-4 accent-signal-accent"
                    />
                    <span>Confirm negative cash/bank balance within limit.</span>
                  </label>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 border-t border-signal-line pt-4">
              {preview.valid && ((preview.requiresNetAck && !ackNet) || (preview.requiresNegativeAck && !ackNeg)) ? (
                <button
                  type="button"
                  onClick={() => handleConfirmPost({ net: true, neg: true })}
                  className="min-h-12 rounded-xl bg-signal-accent px-6 text-sm font-bold text-signal-action hover:bg-signal-accent-hover transition-colors cursor-pointer"
                >
                  Confirm &amp; Post
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleConfirmPost()}
                  disabled={Boolean(draftBlocker)}
                  className="min-h-12 rounded-xl bg-signal-accent px-6 text-sm font-bold text-signal-action hover:bg-signal-accent-hover disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {draft.mode === 'H' ? 'Save pending' : draft.mode === 'CLOSE' ? 'Record close' : 'Post entry'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="min-h-12 rounded-xl border border-signal-line bg-signal-base px-4 text-sm font-medium text-signal-ink hover:bg-signal-raised cursor-pointer"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={resetComposer}
                className="min-h-12 rounded-xl border border-signal-line px-4 text-sm font-medium text-signal-muted hover:bg-signal-raised cursor-pointer"
              >
                Cancel
              </button>
              {draftBlocker && !((preview.requiresNetAck && !ackNet) || (preview.requiresNegativeAck && !ackNeg)) && (
                <span className="text-xs text-signal-muted">{draftBlocker}</span>
              )}
            </div>
          </section>
        )}

              {/* Inline Success confirmation inside Prompt Book thread */}
              {successInfo && (
                <div
                  role="status"
                  className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-signal-cyan/50 bg-signal-cyan/10 px-3.5 py-2.5 text-xs text-signal-ink"
                >
                  <Check className="size-4 shrink-0 text-signal-cyan" />
                  <span className="min-w-0 flex-1">{successInfo.text}</span>
                  {successInfo.voucherId && (
                    <button
                      type="button"
                      onClick={() => handleUndoPosted(successInfo.voucherId!)}
                      className="min-h-8 rounded-lg border border-signal-line bg-signal-base px-2.5 font-semibold text-signal-ink hover:bg-signal-raised cursor-pointer"
                    >
                      Edit / Undo
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSuccessInfo(null);
                      promptInput.current?.focus();
                    }}
                    className="min-h-8 rounded-lg px-2 font-semibold text-signal-accent hover:bg-signal-raised cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}
              </div>

              {/* Pinned Bottom Composer — always fixed inside the Prompt Book with ZERO page scroll */}
                <div className="shrink-0 border-t border-signal-line bg-signal-panel p-2.5 sm:p-3 space-y-2">
                  {(question || (draft && !question) || batchItems.length > 0 || voiceNote) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]">
                      {question && draft ? (
                        <span className="font-semibold text-signal-amber">
                          Reply 1–{question.options.length}, a keyword (e.g. Cash / UCO / Received), or &ldquo;cancel&rdquo;
                        </span>
                      ) : draft && !question ? (
                        <span className="font-semibold text-signal-cyan">
                          Review open — type &ldquo;post&rdquo; to confirm, &ldquo;cancel&rdquo; to discard, or a new entry
                        </span>
                      ) : batchItems.length > 0 ? (
                        <span className="font-semibold text-signal-cyan">
                          Batch review open — type &ldquo;post&rdquo; for selected rows or &ldquo;cancel&rdquo;
                        </span>
                      ) : null}
                      {voiceNote && (
                        <span role="status" className="text-signal-muted truncate">
                          {voiceNote}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="rounded-2xl border border-signal-line bg-signal-base transition-colors focus-within:border-signal-accent focus-within:ring-2 focus-within:ring-signal-accent/20">
                    <label htmlFor="entry-prompt" className="sr-only">
                      Transaction prompt
                    </label>
                    <textarea
                      ref={promptInput}
                      id="entry-prompt"
                      rows={2}
                      value={prompt}
                      onChange={(e) => {
                        setErrorMsg(null);
                        setPrompt(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          void handleSmartSubmit();
                        }
                      }}
                      placeholder={
                        question && draft
                          ? `Reply to question (1–${question.options.length}, Cash, UCO, Received, or cancel)…`
                          : draft && !question
                            ? 'Type "post" to confirm, "cancel" to discard, or type a new entry…'
                            : batchItems.length > 0
                              ? 'Type "post" to confirm batch rows, "cancel", or a new entry…'
                              : 'Type an entry in plain words (or paste multiple lines)…'
                      }
                      className="w-full resize-none bg-transparent px-3.5 pt-2.5 pb-1 text-sm sm:text-base leading-relaxed text-signal-ink placeholder:text-signal-muted/70 focus:outline-none focus-visible:!outline-none"
                    />

                    <div className="flex items-center justify-between gap-1.5 border-t border-signal-line/60 px-2 py-1.5">
                      <div className="flex items-center gap-1 min-w-0">
                        <button
                          type="button"
                          onClick={handleToggleVoice}
                          aria-pressed={listening}
                          aria-label={listening ? 'Stop voice dictation' : 'Start voice dictation'}
                          className={`inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            listening
                              ? 'border-signal-rose/60 bg-signal-rose/10 text-signal-rose animate-pulse'
                              : 'border-signal-line bg-signal-panel text-signal-ink hover:bg-signal-raised'
                          }`}
                        >
                          {listening ? <MicOff className="size-3.5 shrink-0" /> : <Mic className="size-3.5 shrink-0 text-signal-accent" />}
                          <span className="hidden sm:inline">{listening ? 'Listening…' : 'Voice'}</span>
                        </button>

                        {(draft || question || prompt || batchItems.length > 0) && (
                          <button
                            type="button"
                            onClick={() => {
                              setPrompt('');
                              resetComposer();
                              setSuccessInfo(null);
                              setVoiceNote(null);
                              promptInput.current?.focus();
                            }}
                            className="inline-flex min-h-9 items-center justify-center rounded-lg px-2 text-xs font-medium text-signal-muted hover:text-signal-ink hover:bg-signal-raised whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}

                        {geminiAvailable && aiSignedIn ? (
                          <span
                            title="AI parsing is active when signed in, with instant offline fallback"
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-signal-cyan/40 bg-signal-cyan/10 px-2 text-[11px] font-semibold text-signal-cyan whitespace-nowrap shrink-0"
                          >
                            <Sparkles className="size-3 shrink-0" />
                            <span className="hidden sm:inline">AI + Instant</span>
                            <span className="sm:hidden">AI</span>
                          </span>
                        ) : geminiAvailable && onOpenAuth ? (
                          <button
                            type="button"
                            onClick={onOpenAuth}
                            title="Instant offline parser is active. Click to sign in for AI parsing."
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-signal-line bg-signal-panel px-2 text-[11px] font-semibold text-signal-muted hover:border-signal-accent hover:text-signal-ink whitespace-nowrap truncate cursor-pointer"
                          >
                            <span className="hidden sm:inline">Offline · Sign in for AI</span>
                            <span className="sm:hidden">Offline · AI</span>
                          </button>
                        ) : (
                          <span className="inline-flex min-h-8 items-center rounded-lg border border-signal-line bg-signal-panel px-2 text-[11px] font-medium text-signal-muted whitespace-nowrap shrink-0">
                            Offline
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleSmartSubmit()}
                        disabled={loadingGemini}
                        className="inline-flex min-h-9 sm:min-h-10 items-center justify-center gap-1.5 rounded-xl bg-signal-accent px-3.5 sm:px-4 text-xs sm:text-sm font-bold text-signal-action hover:bg-signal-accent-hover disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CornerDownLeft className="size-3.5 shrink-0" />
                        {loadingGemini
                          ? 'Reading…'
                          : question && draft
                            ? 'Reply'
                            : 'Send'}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
        </section>
      </div>

      {/* Right column: sticky live balances + recent vouchers with 1-click Correct */}
      <aside className="lg:col-span-5 space-y-5 lg:sticky lg:top-20">
        <section className="rounded-2xl border border-signal-line bg-signal-panel p-5">
          <h3 className="text-sm font-semibold text-signal-ink mb-3">Live Account Balances</h3>
          <div className="grid grid-cols-3 gap-3 pb-4 border-b border-signal-line">
            <div>
              <div className="text-xs text-signal-muted">Cash</div>
              <div className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${balances.cash < 0 ? 'text-signal-rose' : 'text-signal-ink'}`}>
                <AnimatedINR value={balances.cash} />
              </div>
            </div>
            <div>
              <div className="text-xs text-signal-muted">UCO</div>
              <div className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${balances.uco < 0 ? 'text-signal-rose' : 'text-signal-ink'}`}>
                <AnimatedINR value={balances.uco} />
              </div>
            </div>
            <div>
              <div className="text-xs text-signal-muted">Axis</div>
              <div className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${balances.axis < 0 ? 'text-signal-rose' : 'text-signal-ink'}`}>
                <AnimatedINR value={balances.axis} />
              </div>
            </div>
          </div>
          <div className="pt-3 grid grid-cols-2 gap-3 text-sm">
            <div>
              <div className="text-xs text-signal-muted">Net Excl. Interest</div>
              <div className="font-semibold font-mono tabular-nums text-signal-ink mt-0.5">
                <AnimatedINR value={balances.netExclInterest} />
              </div>
            </div>
            <div>
              <div className="text-xs text-signal-muted">Net Incl. Interest</div>
              <div className="font-semibold font-mono tabular-nums text-signal-cyan mt-0.5">
                <AnimatedINR value={balances.netInclConfirmedInterest} />
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-signal-line bg-signal-panel p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-signal-ink">Recent Entries</h3>
            <span className="text-xs text-signal-muted font-mono tabular-nums">{state.vouchers.length} total</span>
          </div>
          <div className="divide-y divide-signal-line">
            {recentVouchers.map((v) => {
              const isSplitR = v.mode === 'R' && v.principal > 0 && v.interest > 0;
              const reversible = v.mode !== 'OPENING' && !v.reversedFlag && v.mode !== 'C' && v.mode !== 'CLOSE';
              const editable = reversible && !isSplitR;
              const confirming = correctingVoucherId === v.voucherId;
              return (
                <div key={v.voucherId} className="py-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-mono text-signal-muted">
                        {v.mode === 'OPENING' ? 'Opening balance' : getModeLabel(v.mode)} · {v.date}
                        {v.reversedFlag ? ' · Reversed' : ''}
                      </div>
                      <div className="text-sm text-signal-ink mt-0.5 line-clamp-2">
                        {v.mode === 'OPENING' ? (v.aiRemark || v.userRemark) : (v.userRemark || v.aiRemark)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-sm font-mono tabular-nums font-semibold ${v.reversedFlag ? 'line-through text-signal-muted' : 'text-signal-ink'}`}>
                        {formatINR(v.totalAmount)}
                      </div>
                      {reversible && !confirming && (
                        <div className="mt-1 flex items-center justify-end gap-2.5">
                          {editable && (
                            <button
                              type="button"
                              onClick={() => setCorrectingVoucherId(v.voucherId)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-signal-accent hover:underline cursor-pointer"
                            >
                              <Pencil className="size-3" />
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onJumpToCorrection(v.voucherId)}
                            className="inline-flex items-center gap-1 text-xs text-signal-muted hover:text-signal-rose cursor-pointer"
                          >
                            <RotateCcw className="size-3" />
                            Reverse
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  {confirming && (
                    <div className="rounded-xl border border-signal-amber/40 bg-signal-amber/10 p-3 text-xs text-signal-ink space-y-2">
                      <p className="text-signal-muted">
                        To keep the audit trail safe, this reverses <span className="font-mono text-signal-ink">{v.voucherId}</span> and loads its fields in Simple form so you can edit &amp; repost.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleConfirmCorrect(v)}
                          className="min-h-10 rounded-lg bg-signal-accent px-3 text-xs font-bold text-signal-action hover:bg-signal-accent-hover cursor-pointer"
                        >
                          Reverse &amp; edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setCorrectingVoucherId(null)}
                          className="min-h-10 rounded-lg border border-signal-line px-3 text-xs text-signal-muted hover:bg-signal-raised cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </aside>
    </div>
  );
}
