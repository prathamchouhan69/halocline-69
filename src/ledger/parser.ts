import {
  buildCloseSummaryCounts,
  computeBalances,
  findPartyByCode,
  formatINR,
  round2,
} from './engine';
import {
  LedgerState,
  LiquidAccountCode,
  ParseResponse,
  PartyRecord,
  VoucherDraft,
} from './types';
import { OPENING_DATE } from './seed';

const ACCOUNT_MAP: Record<string, LiquidAccountCode> = {
  c: 'CASH',
  cash: 'CASH',
  a: 'AXIS',
  axis: 'AXIS',
  u: 'UCO',
  uco: 'UCO',
};

const EXPENSE_CATEGORY_HINTS: Array<{ keywords: string[]; category: string }> = [
  { keywords: ['diesel', 'petrol', 'fuel', 'gas', 'bike'], category: 'Fuel' },
  { keywords: ['food', 'lunch', 'dinner', 'breakfast', 'chai', 'tea', 'coffee', 'snack'], category: 'Food' },
  { keywords: ['travel', 'uber', 'auto', 'bus', 'train', 'flight', 'taxi', 'toll'], category: 'Travel' },
  { keywords: ['rent', 'room'], category: 'Rent' },
  { keywords: ['bill', 'electricity', 'recharge', 'wifi', 'internet', 'mobile', 'power'], category: 'Utilities' },
  { keywords: ['repair', 'service', 'maintenance'], category: 'Repairs' },
  { keywords: ['medical', 'doctor', 'medicine', 'pharmacy', 'hospital'], category: 'Medical' },
];

function detectDate(text: string, fallback = OPENING_DATE): string {
  const iso = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  const dmy = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    let year = dmy[3] || fallback.slice(0, 4);
    if (year.length === 2) year = `20${year}`;
    return `${year}-${month}-${day}`;
  }
  return fallback;
}

function matchParties(text: string, parties: PartyRecord[]): PartyRecord[] {
  const lower = text.toLowerCase();
  const hits: Array<{ party: PartyRecord; score: number }> = [];
  for (const p of parties) {
    const checks = [p.canonicalName.toLowerCase(), p.mnemonic.toLowerCase(), ...p.aliases.map((a) => a.toLowerCase())];
    let best = 0;
    for (const c of checks) {
      if (!c) continue;
      const escaped = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
      if (re.test(lower)) {
        best = Math.max(best, c.length);
      }
    }
    if (best > 0) hits.push({ party: p, score: best });
  }
  return hits.sort((a, b) => b.score - a.score).map((h) => h.party);
}

function detectExpenseCategory(text: string): string {
  const lower = text.toLowerCase();
  for (const item of EXPENSE_CATEGORY_HINTS) {
    if (item.keywords.some((k) => lower.includes(k))) return item.category;
  }
  return 'Misc';
}

function detectAccounts(text: string): LiquidAccountCode[] {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const found: LiquidAccountCode[] = [];
  for (const t of tokens) {
    const mapped = ACCOUNT_MAP[t];
    if (mapped && !found.includes(mapped)) found.push(mapped);
  }
  return found;
}

function extractNumbers(text: string): number[] {
  const cleaned = text
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
    .replace(/\b[PI]\d+(?:\.\d+)?\b/gi, ' ')
    .replace(/\b[CAU]\d+(?:\.\d+)?\b/gi, ' ')
    .replace(/,/g, '');
  const matches = cleaned.match(/-?\d+(?:\.\d{1,2})?/g) || [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

function makeEmptyDraft(rawPrompt: string, date: string): VoucherDraft {
  return {
    draftId: `DR-${Date.now().toString(36).toUpperCase()}`,
    rawPrompt,
    mode: null,
    date,
    partyCode: null,
    partyName: null,
    fromPartyCode: null,
    toPartyCode: null,
    amount: null,
    source: null,
    destination: null,
    splits: [],
    remark: '',
    voucherModes: [],
    passThrough: null,
    reference: null,
    originalVoucherId: null,
    closeCounts: null,
    netPositionWarning: null,
    missingFields: [],
  };
}

export function parseShorthandPrompt(rawInput: string, state: LedgerState, today = OPENING_DATE): ParseResponse {
  const raw = rawInput.trim();
  if (!raw) {
    return {
      status: 'invalid',
      draft: null,
      question: null,
      error: { code: 'UNPARSEABLE_PROMPT', message: 'Enter a transaction prompt first.' },
      engine: 'shorthand',
    };
  }

  const lower = raw.toLowerCase();
  const date = detectDate(raw, today);
  const balances = computeBalances(state);

  // Guard: direct override forbidden
  if (/\b(set|change|edit|override|update)\s+(cash|axis|uco|balance|net|total|debtor|creditor)/i.test(raw)) {
    return {
      status: 'invalid',
      draft: null,
      question: null,
      error: {
        code: 'DIRECT_OVERRIDE_FORBIDDEN',
        message: 'Direct edits to balances or totals are forbidden. Post a verified voucher or run daily close reconciliation.',
      },
      engine: 'shorthand',
    };
  }

  // Guard: off-ledger memo protection (Bittu 2 credit card / ₹2,700 future memo)
  if (/bittu\s*2|41,?000|credit\s*card/i.test(raw)) {
    return {
      status: 'invalid',
      draft: null,
      question: null,
      error: {
        code: 'OFF_LEDGER_MEMO',
        message: 'Bittu 2 credit card (₹41,000) is tracked as an off-ledger contingent memo only. Exclude from active posting unless creating a real liability voucher explicitly.',
      },
      engine: 'shorthand',
    };
  }

  // 1. Daily Close ("Close C5000 A1200 U2000" or "Axis close 1000")
  if (/\bclose\b/i.test(raw)) {
    const entries: Array<{ account: LiquidAccountCode; actual: number }> = [];
    const cMatch = raw.match(/\bC(\d+(?:\.\d{1,2})?)\b/i);
    const aMatch = raw.match(/\bA(\d+(?:\.\d{1,2})?)\b/i);
    const uMatch = raw.match(/\bU(\d+(?:\.\d{1,2})?)\b/i);
    if (cMatch) entries.push({ account: 'CASH', actual: Number(cMatch[1]) });
    if (aMatch) entries.push({ account: 'AXIS', actual: Number(aMatch[1]) });
    if (uMatch) entries.push({ account: 'UCO', actual: Number(uMatch[1]) });

    if (!entries.length) {
      const accts = detectAccounts(raw);
      const nums = extractNumbers(raw);
      if (accts.length === 1 && nums.length >= 1) {
        entries.push({ account: accts[0], actual: nums[0] });
      }
    }

    if (!entries.length) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: {
          code: 'UNPARSEABLE_PROMPT',
          message: 'Specify account and actual closing count, e.g., "Axis close 1200" or "Close C5000 A1200 U2000".',
        },
        engine: 'shorthand',
      };
    }

    const closeCounts = buildCloseSummaryCounts(entries, state);
    const mismatch = closeCounts.find((c) => Math.abs(c.difference) > 0.009);
    const draft = makeEmptyDraft(raw, date);
    draft.mode = 'CLOSE';
    draft.voucherModes = ['CLOSE'];
    draft.closeCounts = closeCounts;
    draft.source = entries[0].account;
    draft.amount = mismatch ? Math.abs(mismatch.difference) : 0;

    if (!mismatch) {
      draft.remark = `Daily close exact match: ${closeCounts.map((c) => `${c.account} ${formatINR(c.actual)}`).join(', ')}`;
      return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
    }

    draft.remark = `Daily close mismatch on ${mismatch.account}: calculated ${formatINR(mismatch.calculated)} vs actual ${formatINR(mismatch.actual)} (diff ${formatINR(mismatch.difference)})`;
    draft.missingFields = ['reconciliationResolution'];

    return {
      status: 'needs_clarification',
      draft,
      question: {
        field: 'reconciliationResolution',
        text: `${mismatch.account} is ${mismatch.difference < 0 ? 'short' : 'over'} by ${formatINR(Math.abs(mismatch.difference))} (calculated ${formatINR(mismatch.calculated)} vs actual ${formatINR(mismatch.actual)}). How should this be handled?`,
        options: [
          'Record as Unreconciled difference draft (no silent adjustment)',
          'Omitted expense paid from this account',
          'Omitted party receipt or loan/payment',
          'Omitted bank/cash transfer',
          'Cancel',
        ],
        recommended: 'Record as Unreconciled difference draft (no silent adjustment)',
      },
      error: null,
      engine: 'shorthand',
    };
  }

  // Reject negative/zero amounts upfront
  const nums = extractNumbers(raw);
  const pSplitMatch = raw.match(/\bP(\d+(?:\.\d{1,2})?)\b/i);
  const iSplitMatch = raw.match(/\bI(\d+(?:\.\d{1,2})?)\b/i);
  const rawNegative = /(?:^|\s)-\d+(?:\.\d+)?/.test(raw);
  if (rawNegative) {
    return {
      status: 'invalid',
      draft: null,
      question: null,
      error: { code: 'INVALID_AMOUNT', message: 'Negative line amounts are rejected. Use a reversal voucher (C) or explicit mode.' },
      engine: 'shorthand',
    };
  }

  const matchedParties = matchParties(raw, state.parties);
  const accounts = detectAccounts(raw);

  // 2. Held / Pending Transfer (H)
  if (/^\s*(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+)?H\b|\bpending\b|\bheld\b/i.test(raw)) {
    const amount = nums[0];
    if (!amount || amount <= 0) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: { code: 'INVALID_AMOUNT', message: 'Pending transfer requires a positive amount.' },
        engine: 'shorthand',
      };
    }
    const draft = makeEmptyDraft(raw, date);
    draft.mode = 'H';
    draft.voucherModes = ['H'];
    draft.amount = round2(amount);
    draft.source = accounts[0] || 'AXIS';
    draft.destination = accounts[1] || null;
    draft.partyCode = matchedParties[0]?.partyCode || null;
    draft.partyName = matchedParties[0]?.canonicalName || null;
    draft.remark = `Pending transfer ${formatINR(amount)}${draft.partyName ? ` — ${draft.partyName}` : ''} (ZERO balance effect)`;
    return { status: 'pending_transfer', draft, question: null, error: null, engine: 'shorthand' };
  }

  // 3. Internal Transfer (T)
  if (/^\s*(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+)?T\b|\btransfer\b/i.test(raw)) {
    const amount = nums[0];
    if (!amount || amount <= 0) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: { code: 'INVALID_AMOUNT', message: 'Transfer requires a positive amount.' },
        engine: 'shorthand',
      };
    }
    if (accounts.length < 2) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: { code: 'INVALID_TRANSFER', message: 'Internal transfer (T) requires two distinct liquid accounts (Cash/Axis/UCO).' },
        engine: 'shorthand',
      };
    }
    const draft = makeEmptyDraft(raw, date);
    draft.mode = 'T';
    draft.voucherModes = ['T'];
    draft.amount = round2(amount);
    draft.source = accounts[0];
    draft.destination = accounts[1];
    draft.splits = [{ kind: 'TRANSFER', amount: round2(amount) }];
    draft.remark = `Internal transfer ${formatINR(amount)} from ${accounts[0]} to ${accounts[1]}`;
    return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
  }

  // 4. Expense (E)
  if (/^\s*(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+)?E\b|\bexpense\b/i.test(raw)) {
    const amount = nums[0];
    if (!amount || amount <= 0) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: { code: 'INVALID_AMOUNT', message: 'Expense requires a positive amount.' },
        engine: 'shorthand',
      };
    }
    const category = detectExpenseCategory(raw);
    const source = accounts[0] || null;
    const draft = makeEmptyDraft(raw, date);
    draft.mode = 'E';
    draft.voucherModes = ['E'];
    draft.amount = round2(amount);
    draft.source = source;
    draft.splits = [{ kind: 'EXPENSE', amount: round2(amount), category }];
    draft.remark = `${category} expense ${formatINR(amount)}${source ? ` paid by ${source}` : ''}`;
    draft.netPositionWarning = `Net position decreases by ${formatINR(amount)} (expense: ${category}).`;

    if (!source) {
      draft.missingFields = ['source'];
      return {
        status: 'needs_clarification',
        draft,
        question: {
          field: 'source',
          text: `Which account paid this ${formatINR(amount)} ${category} expense?`,
          options: ['Cash (CASH)', 'Axis Bank (AXIS)', 'UCO Bank (UCO)', 'Cancel'],
          recommended: 'Cash (CASH)',
        },
        error: null,
        engine: 'shorthand',
      };
    }
    return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
  }

  // 5. Pass-through explicit ("10000 Papa through Anubhav by Axis")
  if (/\b(through|via)\b/i.test(raw) && matchedParties.length >= 2) {
    const amount = nums[0];
    if (!amount || amount <= 0) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: { code: 'INVALID_AMOUNT', message: 'Pass-through entry requires a positive amount.' },
        engine: 'shorthand',
      };
    }
    const thruIdx = raw.toLowerCase().search(/\b(through|via)\b/);
    const beforeParties = matchParties(raw.slice(0, thruIdx), state.parties);
    const afterParties = matchParties(raw.slice(thruIdx), state.parties);
    const mainParty = beforeParties[0] || matchedParties[0];
    const intermediary = afterParties[0] || matchedParties[1];
    const source = accounts[0] || null;
    const isCreditor = mainParty.type === 'Creditor';
    const mode = isCreditor ? 'P' : 'G';
    const draft = makeEmptyDraft(raw, date);
    draft.mode = mode;
    draft.voucherModes = [mode];
    draft.partyCode = mainParty.partyCode;
    draft.partyName = mainParty.canonicalName;
    draft.amount = round2(amount);
    draft.source = source;
    draft.splits = [{ kind: 'PRINCIPAL', amount: round2(amount) }];
    draft.passThrough = {
      intermediaryCode: intermediary.partyCode,
      intermediaryName: intermediary.canonicalName,
      narrationOnly: true,
    };
    draft.remark = `${isCreditor ? 'Paid to' : 'Given to'} ${mainParty.canonicalName} via ${intermediary.canonicalName}`;

    if (!source) {
      draft.missingFields = ['source'];
      return {
        status: 'needs_clarification',
        draft,
        question: {
          field: 'source',
          text: `Which account funded this ${formatINR(amount)} payment to ${mainParty.canonicalName} via ${intermediary.canonicalName}?`,
          options: ['Cash (CASH)', 'Axis Bank (AXIS)', 'UCO Bank (UCO)', 'Cancel'],
          recommended: 'Cash (CASH)',
        },
        error: null,
        engine: 'shorthand',
      };
    }
    return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
  }

  // 6. Ambiguous "<PartyA> paid <PartyB> <amount>" (e.g. "Sourabh paid Papa 10000")
  if (matchedParties.length >= 2 && /\bpaid\b/i.test(raw) && !/\b(through|via)\b/i.test(raw)) {
    const amount = nums[0];
    if (!amount || amount <= 0) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: { code: 'INVALID_AMOUNT', message: 'Entry requires a positive amount.' },
        engine: 'shorthand',
      };
    }
    const partyA = matchParties(raw.slice(0, lower.indexOf('paid')), state.parties)[0] || matchedParties[0];
    const partyB = matchParties(raw.slice(lower.indexOf('paid')), state.parties)[0] || matchedParties[1];
    const draft = makeEmptyDraft(raw, date);
    draft.amount = round2(amount);
    draft.fromPartyCode = partyA.partyCode;
    draft.toPartyCode = partyB.partyCode;
    draft.partyCode = partyB.partyCode;
    draft.partyName = partyB.canonicalName;
    draft.source = accounts[0] || null;
    draft.passThrough = {
      intermediaryCode: partyA.partyCode,
      intermediaryName: partyA.canonicalName,
      narrationOnly: true,
    };
    draft.remark = `${partyA.canonicalName} paid ${partyB.canonicalName} ${formatINR(amount)}`;
    draft.missingFields = ['funding_arrangement'];
    return {
      status: 'needs_clarification',
      draft,
      question: {
        field: 'funding_arrangement',
        text: `${partyA.canonicalName} paid ${partyB.canonicalName} ${formatINR(amount)}. Whose money was used?`,
        options: [
          `${partyA.canonicalName} used your money (no ${partyA.canonicalName} balance change)`,
          `${partyA.canonicalName} used own money (create payable to ${partyA.canonicalName})`,
          'Party offset (no cash/bank movement)',
          'Already settled / memo only',
          'Cancel',
        ],
        recommended: `${partyA.canonicalName} used your money (no ${partyA.canonicalName} balance change)`,
      },
      error: null,
      engine: 'shorthand',
    };
  }

  // 7. Ambiguous "<PartyA> gave <PartyB> <amount>" (e.g. "Arpit gave Rama 5000")
  if (matchedParties.length >= 2 && /\bgave\b/i.test(raw)) {
    const amount = nums[0];
    if (!amount || amount <= 0) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: { code: 'INVALID_AMOUNT', message: 'Entry requires a positive amount.' },
        engine: 'shorthand',
      };
    }
    const partyA = matchParties(raw.slice(0, lower.indexOf('gave')), state.parties)[0] || matchedParties[0];
    const partyB = matchParties(raw.slice(lower.indexOf('gave')), state.parties)[0] || matchedParties[1];
    const draft = makeEmptyDraft(raw, date);
    draft.amount = round2(amount);
    draft.fromPartyCode = partyA.partyCode;
    draft.toPartyCode = partyB.partyCode;
    draft.remark = `${partyA.canonicalName} gave ${partyB.canonicalName} ${formatINR(amount)}`;
    draft.missingFields = ['mode'];
    return {
      status: 'needs_clarification',
      draft,
      question: {
        field: 'mode',
        text: `How should "${partyA.canonicalName} gave ${partyB.canonicalName} ${formatINR(amount)}" affect your ledger?`,
        options: [
          `Party offset: ${partyA.canonicalName} down ${formatINR(amount)}, ${partyB.canonicalName} up ${formatINR(amount)} (no cash/bank)`,
          'Actual Cash movement involving you',
          'Actual Bank movement (Axis/UCO)',
          'Cancel',
        ],
        recommended: `Party offset: ${partyA.canonicalName} down ${formatINR(amount)}, ${partyB.canonicalName} up ${formatINR(amount)} (no cash/bank)`,
      },
      error: null,
      engine: 'shorthand',
    };
  }

  // 8. Standalone Interest Received ("2000 interest Billu cash")
  if (/\binterest\b|\bint\b/i.test(raw) && !pSplitMatch && matchedParties.length === 1) {
    const amount = nums[0];
    if (!amount || amount <= 0) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: { code: 'INVALID_AMOUNT', message: 'Interest entry requires a positive amount.' },
        engine: 'shorthand',
      };
    }
    const party = matchedParties[0];
    const pBal = balances.partyBalances.find((p) => p.partyCode === party.partyCode);
    const pendingInt = pBal?.interestReceivable || 0;
    const source = accounts[0] || 'CASH';
    const draft = makeEmptyDraft(raw, date);
    draft.mode = 'I';
    draft.voucherModes = ['I'];
    draft.partyCode = party.partyCode;
    draft.partyName = party.canonicalName;
    draft.amount = round2(amount);
    draft.source = source;
    draft.splits = [{ kind: 'INTEREST', amount: round2(amount), interestTreatment: null }];
    draft.remark = `${formatINR(amount)} interest received in ${source} from ${party.canonicalName}`;
    draft.missingFields = ['interestTreatment'];

    const recOption =
      pendingInt > 0
        ? `Clear already-accrued pending interest (${formatINR(pendingInt)} → ${formatINR(Math.max(0, pendingInt - amount))})`
        : 'Record as fresh Interest Income (no confirmed accrual exists)';

    return {
      status: 'needs_clarification',
      draft,
      question: {
        field: 'interestTreatment',
        text:
          pendingInt > 0
            ? `${party.canonicalName} has ${formatINR(pendingInt)} confirmed pending interest. How should this ${formatINR(amount)} interest be treated?`
            : `${party.canonicalName} has ₹0 confirmed pending interest${party.tbdInterest ? ' (TBD unresolved)' : ''}. How should this ${formatINR(amount)} interest be treated?`,
        options:
          pendingInt > 0
            ? [
                recOption,
                `Record as fresh Interest Income (keep pending at ${formatINR(pendingInt)})`,
                'Cancel',
              ]
            : [
                recOption,
                'Cancel',
              ],
        recommended: recOption,
      },
      error: null,
      engine: 'shorthand',
    };
  }

  // 9. Explicit Split R shorthand ("29/12 R Amit 12000 C P10000 I2000")
  if (matchedParties.length >= 1 && (pSplitMatch || iSplitMatch)) {
    const party = matchedParties[0];
    const pAmt = pSplitMatch ? round2(Number(pSplitMatch[1])) : 0;
    const iAmt = iSplitMatch ? round2(Number(iSplitMatch[1])) : 0;
    const totalAmt = round2(nums[0] || pAmt + iAmt);
    const source = accounts[0] || null;

    if (totalAmt <= 0 || Math.abs(pAmt + iAmt - totalAmt) > 0.009) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: {
          code: 'INVALID_AMOUNT',
          message: `Split total (${formatINR(pAmt + iAmt)}) must equal voucher amount (${formatINR(totalAmt)}).`,
        },
        engine: 'shorthand',
      };
    }

    const pBal = balances.partyBalances.find((p) => p.partyCode === party.partyCode);
    const pendingInt = pBal?.interestReceivable || 0;
    const draft = makeEmptyDraft(raw, date);
    draft.mode = 'R';
    draft.voucherModes = ['R'];
    draft.partyCode = party.partyCode;
    draft.partyName = party.canonicalName;
    draft.fromPartyCode = party.partyCode;
    draft.amount = totalAmt;
    draft.source = source;
    draft.splits = [
      ...(pAmt > 0 ? [{ kind: 'PRINCIPAL' as const, amount: pAmt }] : []),
      ...(iAmt > 0
        ? [
            {
              kind: 'INTEREST' as const,
              amount: iAmt,
              interestTreatment: pendingInt >= iAmt ? ('ACCRUED' as const) : ('INCOME' as const),
            },
          ]
        : []),
    ];
    draft.remark = `Received ${formatINR(totalAmt)} ${source || ''} from ${party.canonicalName} (P ${formatINR(pAmt)} + I ${formatINR(iAmt)}${party.tbdInterest ? '; prior interest TBD/₹0 confirmed, booked as fresh income' : ''})`;

    if (!source) {
      draft.missingFields = ['source'];
      return {
        status: 'needs_clarification',
        draft,
        question: {
          field: 'source',
          text: `Which account received ${formatINR(totalAmt)} from ${party.canonicalName}?`,
          options: ['Cash (CASH)', 'Axis Bank (AXIS)', 'UCO Bank (UCO)', 'Cancel'],
          recommended: 'Cash (CASH)',
        },
        error: null,
        engine: 'shorthand',
      };
    }

    return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
  }

  // 10. Clear single-party creditor payment ("Paid Papa 10000 by UCO")
  if (matchedParties.length === 1 && /\bpaid\b|\bP\b/i.test(raw) && nums[0] > 0) {
    const party = matchedParties[0];
    const amount = round2(nums[0]);
    const source = accounts[0] || null;
    const draft = makeEmptyDraft(raw, date);
    draft.mode = 'P';
    draft.voucherModes = ['P'];
    draft.partyCode = party.partyCode;
    draft.partyName = party.canonicalName;
    draft.toPartyCode = party.partyCode;
    draft.amount = amount;
    draft.source = source;
    draft.splits = [{ kind: 'PRINCIPAL', amount }];
    draft.remark = `Paid ${formatINR(amount)} principal to ${party.canonicalName}${source ? ` by ${source}` : ''}`;

    if (!source) {
      draft.missingFields = ['source'];
      return {
        status: 'needs_clarification',
        draft,
        question: {
          field: 'source',
          text: `Which account paid ${formatINR(amount)} to ${party.canonicalName}?`,
          options: ['Cash (CASH)', 'Axis Bank (AXIS)', 'UCO Bank (UCO)', 'Cancel'],
          recommended: 'Cash (CASH)',
        },
        error: null,
        engine: 'shorthand',
      };
    }
    return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
  }

  // 11. Clear Received / Given single-party entries
  if (matchedParties.length === 1 && nums[0] > 0) {
    const party = matchedParties[0];
    const amount = round2(nums[0]);
    const source = accounts[0] || null;
    const pBal = balances.partyBalances.find((p) => p.partyCode === party.partyCode);
    const pendingInt = pBal?.interestReceivable || 0;

    const explicitR = /^\s*(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+)?R\b|\b(ne diye|se mile|gave me|rec|received)\b/i.test(raw);
    const explicitG = /^\s*(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+)?G\b|\b(ko diye|diya|loaned|lent)\b/i.test(raw);
    const explicitB = /^\s*(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+)?B\b|\b(borrowed|borrowing)\b/i.test(raw);

    if (explicitR && source) {
      const draft = makeEmptyDraft(raw, date);
      draft.mode = 'R';
      draft.voucherModes = ['R'];
      draft.partyCode = party.partyCode;
      draft.partyName = party.canonicalName;
      draft.fromPartyCode = party.partyCode;
      draft.amount = amount;
      draft.source = source;
      draft.splits = [{ kind: 'PRINCIPAL', amount }];
      draft.remark = `Received ${formatINR(amount)} principal from ${party.canonicalName} in ${source}`;
      return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
    }

    if (explicitG && source) {
      const draft = makeEmptyDraft(raw, date);
      draft.mode = 'G';
      draft.voucherModes = ['G'];
      draft.partyCode = party.partyCode;
      draft.partyName = party.canonicalName;
      draft.toPartyCode = party.partyCode;
      draft.amount = amount;
      draft.source = source;
      draft.splits = [{ kind: 'PRINCIPAL', amount }];
      draft.remark = `Given/loaned ${formatINR(amount)} principal to ${party.canonicalName} from ${source}`;
      return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
    }

    if (explicitB && source) {
      const draft = makeEmptyDraft(raw, date);
      draft.mode = 'B';
      draft.voucherModes = ['B'];
      draft.partyCode = party.partyCode;
      draft.partyName = party.canonicalName;
      draft.amount = amount;
      draft.source = source;
      draft.splits = [{ kind: 'PRINCIPAL', amount }];
      draft.remark = `Borrowed ${formatINR(amount)} from ${party.canonicalName} into ${source}`;
      return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
    }

    // Ambiguous shorthand like "5000 Billu C"
    const draft = makeEmptyDraft(raw, date);
    draft.partyCode = party.partyCode;
    draft.partyName = party.canonicalName;
    draft.amount = amount;
    draft.source = source;
    draft.remark = `${formatINR(amount)} ${source || ''} with ${party.canonicalName} (allocation pending)`;
    draft.missingFields = source ? ['mode', 'splits'] : ['mode', 'source'];

    const options: string[] = [];
    if (pendingInt > 0 && amount > pendingInt) {
      options.push(`Received ${formatINR(amount)} as Principal repayment (R)`);
      options.push(`Received ${formatINR(pendingInt)} Interest (clear accrued) + ${formatINR(round2(amount - pendingInt))} Principal (R)`);
      options.push(`Received ${formatINR(pendingInt)} Interest (clear accrued) + ${formatINR(round2(amount - pendingInt))} fresh Interest (R)`);
      options.push(`Given/loaned ${formatINR(amount)} to ${party.canonicalName} (G)`);
      options.push('Cancel');
    } else {
      options.push(`Received ${formatINR(amount)} as Principal repayment (R)`);
      options.push(`Given/loaned ${formatINR(amount)} to ${party.canonicalName} (G)`);
      options.push(`Creditor paid ${formatINR(amount)} to ${party.canonicalName} (P)`);
      options.push(`Borrowed ${formatINR(amount)} from ${party.canonicalName} (B)`);
      options.push('Cancel');
    }

    return {
      status: 'needs_clarification',
      draft,
      question: {
        field: 'mode_and_splits',
        text: `How should this ${formatINR(amount)}${source ? ` ${source}` : ''} entry with ${party.canonicalName} be recorded?${pendingInt > 0 ? ` (Confirmed pending interest: ${formatINR(pendingInt)})` : ''}`,
        options,
        recommended: options[0],
      },
      error: null,
      engine: 'shorthand',
    };
  }

  return {
    status: 'invalid',
    draft: null,
    question: null,
    error: {
      code: 'UNPARSEABLE_PROMPT',
      message:
        'Could not match a known party or valid amount. Try e.g. "31/12 R Amit 12000 C P10000 I2000", "5000 Billu C", "E 650 diesel cash", or use Parse with Gemini.',
    },
    engine: 'shorthand',
  };
}

export function applyClarificationAnswer(
  draft: VoucherDraft,
  field: string,
  answer: string,
  state: LedgerState,
): ParseResponse {
  if (/^cancel$/i.test(answer.trim())) {
    return { status: 'invalid', draft: null, question: null, error: null };
  }

  const next: VoucherDraft = {
    ...draft,
    splits: draft.splits.map((s) => ({ ...s })),
    missingFields: [...draft.missingFields],
  };
  const balances = computeBalances(state);

  if (field === 'source') {
    if (answer.includes('CASH')) next.source = 'CASH';
    else if (answer.includes('AXIS')) next.source = 'AXIS';
    else if (answer.includes('UCO')) next.source = 'UCO';
    next.missingFields = [];
    return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
  }

  if (field === 'interestTreatment') {
    const isAccrued = /clear already-accrued/i.test(answer);
    next.splits = [
      {
        kind: 'INTEREST',
        amount: round2(Number(next.amount || 0)),
        interestTreatment: isAccrued ? 'ACCRUED' : 'INCOME',
      },
    ];
    next.remark = `${formatINR(Number(next.amount || 0))} interest received from ${next.partyName || ''} (${isAccrued ? 'clears accrued pending interest' : 'fresh interest income'})`;
    next.missingFields = [];
    return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
  }

  if (field === 'mode_and_splits') {
    const amount = round2(Number(next.amount || 0));
    const pBal = next.partyCode ? balances.partyBalances.find((p) => p.partyCode === next.partyCode) : undefined;
    const pendingInt = pBal?.interestReceivable || 0;

    if (/Principal repayment \(R\)/i.test(answer)) {
      next.mode = 'R';
      next.voucherModes = ['R'];
      next.splits = [{ kind: 'PRINCIPAL', amount }];
      next.remark = `Received ${formatINR(amount)} principal from ${next.partyName || ''}`;
    } else if (/clear accrued.*Principal/i.test(answer)) {
      next.mode = 'R';
      next.voucherModes = ['R'];
      const intAmt = Math.min(pendingInt, amount);
      const prinAmt = round2(amount - intAmt);
      next.splits = [
        ...(prinAmt > 0 ? [{ kind: 'PRINCIPAL' as const, amount: prinAmt }] : []),
        ...(intAmt > 0 ? [{ kind: 'INTEREST' as const, amount: intAmt, interestTreatment: 'ACCRUED' as const }] : []),
      ];
      next.remark = `Received ${formatINR(amount)} from ${next.partyName || ''} (${formatINR(prinAmt)} principal + ${formatINR(intAmt)} accrued interest)`;
    } else if (/clear accrued.*fresh Interest/i.test(answer)) {
      next.mode = 'R';
      next.voucherModes = ['R'];
      const accAmt = Math.min(pendingInt, amount);
      const incAmt = round2(amount - accAmt);
      next.splits = [
        ...(accAmt > 0 ? [{ kind: 'INTEREST' as const, amount: accAmt, interestTreatment: 'ACCRUED' as const }] : []),
        ...(incAmt > 0 ? [{ kind: 'INTEREST' as const, amount: incAmt, interestTreatment: 'INCOME' as const }] : []),
      ];
      next.remark = `Received ${formatINR(amount)} interest from ${next.partyName || ''} (${formatINR(accAmt)} accrued + ${formatINR(incAmt)} fresh)`;
    } else if (/\(G\)/i.test(answer)) {
      next.mode = 'G';
      next.voucherModes = ['G'];
      next.splits = [{ kind: 'PRINCIPAL', amount }];
      next.remark = `Given/loaned ${formatINR(amount)} principal to ${next.partyName || ''}`;
    } else if (/\(P\)/i.test(answer)) {
      next.mode = 'P';
      next.voucherModes = ['P'];
      next.splits = [{ kind: 'PRINCIPAL', amount }];
      next.remark = `Paid ${formatINR(amount)} principal to ${next.partyName || ''}`;
    } else if (/\(B\)/i.test(answer)) {
      next.mode = 'B';
      next.voucherModes = ['B'];
      next.splits = [{ kind: 'PRINCIPAL', amount }];
      next.remark = `Borrowed ${formatINR(amount)} from ${next.partyName || ''}`;
    }

    if (!next.source) {
      next.missingFields = ['source'];
      return {
        status: 'needs_clarification',
        draft: next,
        question: {
          field: 'source',
          text: `Which account (Cash/Axis/UCO) was used for this ${formatINR(amount)} entry?`,
          options: ['Cash (CASH)', 'Axis Bank (AXIS)', 'UCO Bank (UCO)', 'Cancel'],
          recommended: 'Cash (CASH)',
        },
        error: null,
        engine: 'shorthand',
      };
    }

    next.missingFields = [];
    return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
  }

  if (field === 'funding_arrangement') {
    const amount = round2(Number(next.amount || 0));
    const partyA = findPartyByCode(next.fromPartyCode, state);
    const partyB = findPartyByCode(next.toPartyCode, state);

    if (/used your money/i.test(answer)) {
      next.mode = 'P';
      next.voucherModes = ['P'];
      next.partyCode = partyB?.partyCode || next.partyCode;
      next.partyName = partyB?.canonicalName || next.partyName;
      next.splits = [{ kind: 'PRINCIPAL', amount }];
      next.passThrough = partyA
        ? { intermediaryCode: partyA.partyCode, intermediaryName: partyA.canonicalName, narrationOnly: true }
        : null;
      next.remark = `Paid to ${partyB?.canonicalName || ''} via ${partyA?.canonicalName || ''} (narration only)`;
      if (!next.source) {
        return {
          status: 'needs_clarification',
          draft: next,
          question: {
            field: 'source',
            text: `Which of your accounts funded ${partyA?.canonicalName || 'the intermediary'}?`,
            options: ['Cash (CASH)', 'Axis Bank (AXIS)', 'UCO Bank (UCO)', 'Cancel'],
            recommended: 'Cash (CASH)',
          },
          error: null,
          engine: 'shorthand',
        };
      }
      return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
    }

    if (/used own money/i.test(answer)) {
      next.mode = 'X';
      next.voucherModes = ['X'];
      next.fromPartyCode = partyA?.partyCode || null;
      next.toPartyCode = partyB?.partyCode || null;
      next.passThrough = null;
      next.splits = [{ kind: 'OFFSET', amount }];
      next.remark = `${partyA?.canonicalName || ''} paid ${partyB?.canonicalName || ''} from own money (reimbursement payable created, no cash/bank)`;
      return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
    }

    if (/Party offset/i.test(answer)) {
      next.mode = 'X';
      next.voucherModes = ['X'];
      next.passThrough = null;
      next.splits = [{ kind: 'OFFSET', amount }];
      next.remark = `Party offset ${partyA?.canonicalName || ''} → ${partyB?.canonicalName || ''} ${formatINR(amount)} (no cash/bank)`;
      return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
    }

    return {
      status: 'invalid',
      draft: null,
      question: null,
      error: { code: 'OFF_LEDGER_MEMO', message: 'Marked as already settled / memo only. Zero ledger posting performed.' },
    };
  }

  if (field === 'mode' && next.fromPartyCode && next.toPartyCode) {
    const amount = round2(Number(next.amount || 0));
    const partyA = findPartyByCode(next.fromPartyCode, state);
    const partyB = findPartyByCode(next.toPartyCode, state);
    if (/Party offset/i.test(answer)) {
      next.mode = 'X';
      next.voucherModes = ['X'];
      next.splits = [{ kind: 'OFFSET', amount }];
      next.remark = `Party offset: ${partyA?.canonicalName || ''} down ${formatINR(amount)}, ${partyB?.canonicalName || ''} up ${formatINR(amount)} (no cash/bank)`;
      return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
    }
    if (/Cash/i.test(answer) || /Bank/i.test(answer)) {
      next.mode = 'R';
      next.voucherModes = ['R'];
      next.partyCode = partyA?.partyCode || null;
      next.partyName = partyA?.canonicalName || null;
      next.source = /Cash/i.test(answer) ? 'CASH' : 'AXIS';
      next.splits = [{ kind: 'PRINCIPAL', amount }];
      next.remark = `Received ${formatINR(amount)} from ${partyA?.canonicalName || ''} via ${next.source} (handle ${partyB?.canonicalName || ''} leg as separate linked voucher)`;
      return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
    }
  }

  if (field === 'reconciliationResolution') {
    if (/Unreconciled difference draft/i.test(answer)) {
      return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
    }
    return {
      status: 'invalid',
      draft: null,
      question: null,
      error: {
        code: 'UNPARSEABLE_PROMPT',
        message: 'Post the omitted transaction first using a normal prompt (e.g. "E 200 tea axis"), then re-run daily close. Never auto-plug reconciliation differences.',
      },
    };
  }

  return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
}
