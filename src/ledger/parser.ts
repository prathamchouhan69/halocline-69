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
  hand: 'CASH',
  rokda: 'CASH',
  nagad: 'CASH',
  a: 'AXIS',
  axis: 'AXIS',
  u: 'UCO',
  uco: 'UCO',
  mandideep: 'UCO',
};

const EXPENSE_CATEGORY_HINTS: Array<{ keywords: string[]; category: string }> = [
  {
    keywords: ['diesel', 'petrol', 'fuel', 'gas', 'cng', 'oil', 'puncture', 'tyre', 'wash', 'bike'],
    category: 'Fuel',
  },
  {
    keywords: [
      'food', 'lunch', 'dinner', 'breakfast', 'chai', 'tea', 'coffee', 'snack', 'snacks',
      'samosa', 'nashta', 'khana', 'hotel', 'restaurant', 'zomato', 'swiggy', 'milk', 'dudh',
      'sabzi', 'vegetable', 'vegetables', 'fruit', 'fruits', 'grocery', 'groceries', 'kirana',
      'ration', 'water', 'pani', 'juice', 'drink', 'blinkit', 'zepto',
    ],
    category: 'Food',
  },
  {
    keywords: [
      'travel', 'uber', 'ola', 'rapido', 'cab', 'auto', 'rickshaw', 'rikshaw', 'bus', 'train',
      'flight', 'taxi', 'toll', 'metro', 'ticket', 'parking', 'fare', 'kiraya', 'freight',
      'transport', 'courier', 'delivery',
    ],
    category: 'Travel',
  },
  { keywords: ['rent', 'room'], category: 'Rent' },
  {
    keywords: [
      'bill', 'electricity', 'bijli', 'light', 'recharge', 'wifi', 'internet', 'broadband',
      'mobile', 'phone', 'jio', 'airtel', 'power', 'cylinder',
    ],
    category: 'Utilities',
  },
  {
    keywords: ['repair', 'repairs', 'service', 'maintenance', 'plumber', 'electrician', 'mechanic', 'hardware', 'paint', 'cement', 'sand', 'material'],
    category: 'Repairs',
  },
  {
    keywords: ['medical', 'doctor', 'medicine', 'medicines', 'dawai', 'pharmacy', 'hospital', 'clinic', 'health'],
    category: 'Medical',
  },
  {
    keywords: [
      'shopping', 'clothes', 'kapde', 'shoes', 'haircut', 'salon', 'barber', 'gym', 'gift',
      'amazon', 'flipkart', 'stationery', 'stationary', 'personal', 'home', 'ghar', 'family',
      'subscription', 'movie', 'misc', 'other', 'fine', 'challan', 'tax', 'fee', 'fees',
    ],
    category: 'Personal',
  },
  {
    keywords: ['salary', 'wages', 'commission', 'office', 'printing', 'xerox', 'staff', 'helper'],
    category: 'Business',
  },
];

const FUZZY_STOPWORDS = new Set([
  'paid', 'pay', 'cash', 'bank', 'axis', 'uco', 'with', 'from', 'into', 'gave', 'give', 'given',
  'sent', 'send', 'back', 'date', 'note', 'help', 'this', 'that', 'have', 'were', 'what', 'when',
  'here', 'done', 'mile', 'mila', 'diye', 'diya', 'bheja', 'bheje', 'mera', 'mere', 'aaj', 'kal',
  'paisa', 'paise', 'rupee', 'rupees', 'kharcha', 'loan', 'lent', 'recv', 'received', 'receive',
  'repaid', 'returned', 'borrowed', 'interest', 'int', 'bill', 'rent', 'food', 'fuel', 'auto',
  'chai', 'lunch', 'dinner', 'milk', 'taxi', 'uber', 'bike', 'misc', 'other', 'shop', 'home',
  'ghar', 'today', 'yesterday', 'tomorrow', 'transfer', 'transferred', 'deposit', 'deposited',
  'withdraw', 'withdrew', 'moved', 'spent', 'spend', 'spending', 'expense', 'online', 'upi',
  'gpay', 'phonepe', 'paytm', 'account', 'balance', 'total', 'pending', 'held', 'close',
  'party', 'amount', 'through', 'via', 'for', 'and', 'the', 'you', 'your', 'him', 'her', 'them',
]);

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function shiftIsoDays(iso: string, deltaDays: number): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function detectDate(text: string, fallback = OPENING_DATE): string {
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (isValidCalendarDate(y, m, d)) return iso[0];
  }
  const dmy = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (dmy) {
    const dayNum = Number(dmy[1]);
    const monthNum = Number(dmy[2]);
    let yearStr = dmy[3] || fallback.slice(0, 4);
    if (yearStr.length === 2) yearStr = `20${yearStr}`;
    const yearNum = Number(yearStr);
    if (isValidCalendarDate(yearNum, monthNum, dayNum)) {
      return `${yearStr}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    }
  }
  if (/\bparso\b/i.test(text)) return shiftIsoDays(fallback, -2);
  if (/\byesterday\b|\bbeete\s+kal\b|\bkal\b/i.test(text)) return shiftIsoDays(fallback, -1);
  if (/\btoday\b|\baaj\b/i.test(text)) return fallback;
  return fallback;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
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
  if (hits.length > 0) {
    return hits.sort((a, b) => b.score - a.score).map((h) => h.party);
  }

  // Fallback 1: shared first-word match (e.g. "aman" -> Aman Uddin & Aman bhaiya)
  const words = lower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !/^\d/.test(w) && !FUZZY_STOPWORDS.has(w));
  if (words.length === 0) return [];

  const firstWordHits: PartyRecord[] = [];
  for (const p of parties) {
    const nameTokens = p.canonicalName.toLowerCase().split(/[\s/]+/).filter((t) => t.length >= 3);
    if (words.some((w) => nameTokens[0] === w)) {
      firstWordHits.push(p);
    }
  }
  if (firstWordHits.length > 0) return firstWordHits;

  // Fallback 2: gentle typo tolerance (edit distance 1 for len>=4, 2 for len>=6)
  const fuzzyHits: Array<{ party: PartyRecord; dist: number }> = [];
  for (const p of parties) {
    const targets = Array.from(
      new Set([
        p.mnemonic.toLowerCase(),
        p.canonicalName.toLowerCase().split(/[\s/]+/)[0],
        ...p.aliases.map((a) => a.toLowerCase().split(/[\s/]+/)[0]),
      ].filter((t) => t && t.length >= 4)),
    );
    let bestDist = Infinity;
    for (const w of words) {
      if (w.length < 3) continue;
      for (const t of targets) {
        if (Math.abs(w.length - t.length) > 2) continue;
        const maxDist = Math.max(w.length, t.length) >= 6 ? 2 : 1;
        const d = levenshtein(w, t);
        if (d > 0 && d <= maxDist && d < bestDist) {
          bestDist = d;
        }
      }
    }
    if (bestDist < Infinity) fuzzyHits.push({ party: p, dist: bestDist });
  }
  return fuzzyHits.sort((a, b) => a.dist - b.dist).slice(0, 3).map((h) => h.party);
}

/**
 * Ranks party suggestions for autocomplete chips when a prompt fails to match cleanly.
 * Returns `matchedFromPrompt: true` when ranked against typed words, or `false` when falling back
 * to active top parties so users always have one-tap options.
 */
export function suggestPartiesForPrompt(
  rawInput: string,
  parties: PartyRecord[],
  limit = 6,
): { parties: PartyRecord[]; matchedFromPrompt: boolean } {
  const words = rawInput
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !/^\d/.test(w) && !FUZZY_STOPWORDS.has(w));

  if (words.length > 0) {
    const scored: Array<{ party: PartyRecord; score: number }> = [];
    for (const p of parties) {
      const tokens = Array.from(
        new Set(
          [
            p.canonicalName.toLowerCase(),
            p.mnemonic.toLowerCase(),
            ...p.aliases.map((a) => a.toLowerCase()),
            ...p.canonicalName.toLowerCase().split(/[\s/]+/),
          ].filter((t) => t.length >= 2),
        ),
      );
      let best = 0;
      for (const w of words) {
        for (const t of tokens) {
          if (t === w) {
            best = Math.max(best, 100);
          } else if (t.startsWith(w) || w.startsWith(t)) {
            best = Math.max(best, 75 + Math.min(w.length, t.length));
          } else if (t.includes(w) && w.length >= 3) {
            best = Math.max(best, 55 + w.length);
          } else if (w.length >= 3 && t.length >= 3 && Math.abs(w.length - t.length) <= 2) {
            const maxDist = Math.max(w.length, t.length) >= 6 ? 2 : 1;
            const d = levenshtein(w, t);
            if (d <= maxDist) {
              best = Math.max(best, 40 - d * 8 + (t.startsWith(w[0]) ? 10 : 0));
            }
          }
        }
      }
      if (best > 0) {
        // Favor active parties slightly when scores tie
        const activeBonus = p.status === 'Active' ? 2 : 0;
        scored.push({ party: p, score: best + activeBonus });
      }
    }
    if (scored.length > 0) {
      return {
        parties: scored
          .sort((a, b) => b.score - a.score)
          .slice(0, limit)
          .map((s) => s.party),
        matchedFromPrompt: true,
      };
    }
  }

  // Fallback: top active parties for quick one-tap insertion
  const active = parties.filter((p) => p.status === 'Active');
  return {
    parties: (active.length > 0 ? active : parties).slice(0, limit),
    matchedFromPrompt: false,
  };
}

/**
 * Inserts the chosen party into the prompt, replacing the closest unmatched word token when present
 * (e.g. "Mohit gave me 5000 cash" + Rama bhaiya -> "Rama gave me 5000 cash").
 */
export function applyPartySuggestionToPrompt(rawInput: string, party: PartyRecord): string {
  const trimmed = rawInput.trim();
  const insertName = party.canonicalName.split(/[\s/]+/)[0] || party.mnemonic;
  if (!trimmed) return `${insertName} `;

  const tokens = trimmed.split(/\s+/);
  let bestIdx = -1;
  let bestScore = 0;

  const partyTokens = Array.from(
    new Set(
      [
        party.mnemonic.toLowerCase(),
        party.canonicalName.toLowerCase().split(/[\s/]+/)[0],
        ...party.aliases.map((a) => a.toLowerCase().split(/[\s/]+/)[0]),
      ].filter((t) => t.length >= 2),
    ),
  );

  // Pass 1: find the token closest to the selected party
  tokens.forEach((tok, idx) => {
    const clean = tok.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (clean.length < 2 || /^\d/.test(clean) || FUZZY_STOPWORDS.has(clean)) return;
    for (const pt of partyTokens) {
      if (pt === clean) {
        bestScore = 100;
        bestIdx = idx;
      } else if (pt.startsWith(clean) || clean.startsWith(pt)) {
        if (80 > bestScore) {
          bestScore = 80;
          bestIdx = idx;
        }
      } else if (clean.length >= 3 && pt.length >= 3 && Math.abs(clean.length - pt.length) <= 2) {
        const d = levenshtein(clean, pt);
        if (d <= 2 && 60 - d * 10 > bestScore) {
          bestScore = 60 - d * 10;
          bestIdx = idx;
        }
      }
    }
  });

  // Pass 2: if no fuzzy match, replace the first non-stopword alpha token (likely an unknown name like "Mohit")
  if (bestIdx === -1) {
    bestIdx = tokens.findIndex((tok) => {
      const clean = tok.toLowerCase().replace(/[^a-z0-9]/g, '');
      return clean.length >= 3 && /^[a-z]+$/.test(clean) && !FUZZY_STOPWORDS.has(clean);
    });
  }

  if (bestIdx !== -1) {
    const updated = [...tokens];
    updated[bestIdx] = insertName;
    return updated.join(' ');
  }

  return `${insertName} ${trimmed}`;
}

/**
 * Extracts a likely new party name from an unmatched natural-language prompt
 * (e.g. "Mohit gave me 5000 cash" -> "Mohit", "Paid Suresh Sharma 3k uco" -> "Suresh").
 */
export function extractUnknownPartyCandidate(rawInput: string): string | null {
  const raw = rawInput.trim();
  if (!raw) return null;
  const words = raw
    .replace(/[^a-zA-Z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  const candidate = words.find((w) => !FUZZY_STOPWORDS.has(w.toLowerCase()));
  if (!candidate) return null;
  return candidate.charAt(0).toUpperCase() + candidate.slice(1).toLowerCase();
}

/**
 * Splits a multi-line or semicolon-separated prompt into individual entry lines for batch review.
 * Leaves single-line inputs and multi-line bank/UPI SMS messages untouched.
 */
export function splitBatchPromptLines(rawInput: string): string[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];
  const lower = trimmed.toLowerCase();
  // Don't split multi-line bank/UPI SMS messages
  if (/(?:a\/c|acct|credited|debited|upi|neft|imps|avl\.?\s*bal|txn|ref\s*no)/i.test(lower)) {
    return [trimmed];
  }
  const hasMultipleLines = trimmed.includes('\n');
  const hasSemicolon = trimmed.includes(';');
  if (!hasMultipleLines && !hasSemicolon) return [trimmed];

  return trimmed
    .split(/[\n;]+/)
    .map((line) => line.replace(/^\s*(?:\d+[.)]\s*|[-•*]\s*)/, '').trim())
    .filter((line) => line.length > 0);
}

function detectExpenseCategory(text: string, customCategories: string[] = []): string {
  const lower = text.toLowerCase();
  for (const cat of customCategories) {
    const trimmed = cat.trim();
    if (!trimmed) continue;
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(lower)) return trimmed;
  }
  for (const item of EXPENSE_CATEGORY_HINTS) {
    if (item.keywords.some((k) => new RegExp(`\\b${k}\\b`, 'i').test(lower))) return item.category;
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
    .replace(/₹/g, ' ')
    .replace(/\brs\.?\s*/gi, ' ')
    .replace(/\binr\s*/gi, ' ')
    .replace(/\/-/g, ' ')
    .replace(/(\d)(?:\s*)(?:rs\.?)\b/gi, '$1 ')
    .replace(/,/g, '');

  const results: number[] = [];
  const re = /(-?\d+(?:\.\d{1,2})?)\s*(k|thousand|lakh|lakhs|lac|lacs|cr|crore|crores)?\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned)) !== null) {
    const base = Number(m[1]);
    if (!Number.isFinite(base)) continue;
    const unit = (m[2] || '').toLowerCase();
    let mult = 1;
    if (unit === 'k' || unit === 'thousand') mult = 1000;
    else if (unit === 'lakh' || unit === 'lakhs' || unit === 'lac' || unit === 'lacs') mult = 100000;
    else if (unit === 'cr' || unit === 'crore' || unit === 'crores') mult = 10000000;
    results.push(round2(base * mult));
  }
  return results;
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

  // Guard: off-ledger memo protection (Bittu 2 credit card / ₹41,000 contingent note)
  if (/\bbittu\s*2(?![\d.,kK])\b|\bcredit\s*card\b/i.test(raw) || (/\bbittu\b/i.test(raw) && /\b41,?000\b/.test(raw))) {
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

  // Reject negative/zero amounts and sub-paise (>2 decimal places) upfront
  const nums = extractNumbers(raw);
  const pSplitMatch = raw.match(/\bP(\d+(?:\.\d{1,2})?)\b/i);
  const iSplitMatch = raw.match(/\bI(\d+(?:\.\d{1,2})?)\b/i);
  const rawNegative = /(?:^|[\s(₹])-\d+(?:\.\d+)?/.test(raw);
  if (rawNegative) {
    return {
      status: 'invalid',
      draft: null,
      question: null,
      error: { code: 'INVALID_AMOUNT', message: 'Negative line amounts are rejected. Use a reversal voucher (C) or explicit mode.' },
      engine: 'shorthand',
    };
  }
  const hasSubPaise = /\b\d+(?:\.\d{3,})\b/.test(raw.replace(/,/g, ''));
  if (hasSubPaise) {
    return {
      status: 'invalid',
      draft: null,
      question: null,
      error: { code: 'INVALID_AMOUNT', message: 'Amounts support at most 2 decimal places (paise). Round explicitly before posting.' },
      engine: 'shorthand',
    };
  }

  const matchedParties = matchParties(raw, state.parties);
  const accounts = detectAccounts(raw);
  const datePrefix = '(?:(?:20\\d{2}-\\d{2}-\\d{2}|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?)\\s+)?';

  // 2. Held / Pending Transfer (H)
  if (new RegExp(`^\\s*${datePrefix}H\\b|\\bpending\\b|\\bheld\\b`, 'i').test(raw)) {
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

  // 3. Internal Transfer (T) — supports "T 1000 UCO to Cash", "Transferred 1000 from UCO to Cash", "Deposited 2000 cash into Axis", "Withdrew 1000 to cash from uco"
  const looksLikeTransferVerb = /\b(transfer(?:red)?|moved?|deposit(?:ed)?|withdraw(?:n)?|withdrew|shifted?)\b/i.test(raw);
  if (new RegExp(`^\\s*${datePrefix}T\\b`, 'i').test(raw) || (looksLikeTransferVerb && accounts.length >= 2) || /\btransfer(?:red)?\b/i.test(raw)) {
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
    let sourceAcct = accounts[0];
    let destAcct = accounts[1];
    // Respect explicit "to X from Y" ordering when written reversed
    const toFromMatch = raw.match(/\b(?:to|into|in)\s+(cash|axis|uco)\b.*\bfrom\s+(cash|axis|uco)\b/i);
    if (toFromMatch) {
      const destMapped = ACCOUNT_MAP[toFromMatch[1].toLowerCase()];
      const srcMapped = ACCOUNT_MAP[toFromMatch[2].toLowerCase()];
      if (destMapped && srcMapped && destMapped !== srcMapped) {
        sourceAcct = srcMapped;
        destAcct = destMapped;
      }
    }
    const draft = makeEmptyDraft(raw, date);
    draft.mode = 'T';
    draft.voucherModes = ['T'];
    draft.amount = round2(amount);
    draft.source = sourceAcct;
    draft.destination = destAcct;
    draft.splits = [{ kind: 'TRANSFER', amount: round2(amount) }];
    draft.remark = `Internal transfer ${formatINR(amount)} from ${sourceAcct} to ${destAcct}`;
    return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
  }

  // 4. Expense (E) — supports "E 650 diesel cash", "Spent 500 on fuel cash", "Fuel 500 cash", custom categories
  const explicitExpense = new RegExp(`^\\s*${datePrefix}E\\b|\\b(expense|spent|spend|spending|kharcha)\\b`, 'i').test(raw);
  const standaloneExpenseKeyword =
    matchedParties.length === 0 &&
    (EXPENSE_CATEGORY_HINTS.some((item) =>
      item.keywords.some((k) => k !== 'bike' && new RegExp(`\\b${k}\\b`, 'i').test(raw)),
    ) ||
      state.categories.some((cat) => {
        const escaped = cat.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return Boolean(escaped) && new RegExp(`\\b${escaped}\\b`, 'i').test(raw);
      }));
  if (explicitExpense || standaloneExpenseKeyword) {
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
    const category = detectExpenseCategory(raw, state.categories);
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
  if (/\b(through|via)\b/i.test(raw)) {
    const thruIdx = raw.toLowerCase().search(/\b(through|via)\b/);
    const beforeParties = matchParties(raw.slice(0, thruIdx), state.parties);
    const afterParties = matchParties(raw.slice(thruIdx), state.parties);
    if (matchedParties.length >= 2 || (beforeParties.length > 0 && afterParties.length > 0)) {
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
      const mainParty = beforeParties[0] || matchedParties[0];
      const intermediary = afterParties[0] || matchedParties[1];
      if (!mainParty || !intermediary || mainParty.partyCode === intermediary.partyCode) {
        return {
          status: 'invalid',
          draft: null,
          question: null,
          error: { code: 'UNPARSEABLE_PROMPT', message: 'Pass-through entry requires two distinct parties.' },
          engine: 'shorthand',
        };
      }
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

  // 8. Standalone Interest Paid (IP) or Interest Received (I)
  if ((/\binterest\b|\bint\b|\bIP\b/i.test(raw)) && !pSplitMatch && matchedParties.length === 1) {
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
    const isInterestPaid = new RegExp(`^\\s*${datePrefix}IP\\b|\\bpaid\\b|\\bpay\\b|\\bexpense\\b`, 'i').test(raw) || party.type === 'Creditor';
    if (isInterestPaid) {
      const source = accounts[0] || null;
      const draft = makeEmptyDraft(raw, date);
      draft.mode = 'IP';
      draft.voucherModes = ['IP'];
      draft.partyCode = party.partyCode;
      draft.partyName = party.canonicalName;
      draft.amount = round2(amount);
      draft.source = source;
      draft.splits = [{ kind: 'INTEREST', amount: round2(amount), interestTreatment: source ? 'EXPENSE_PAID' : 'EXPENSE_ACCRUED' }];
      draft.remark = `${formatINR(amount)} interest ${source ? `paid by ${source}` : 'accrued'} to ${party.canonicalName}`;
      draft.netPositionWarning = `Net position decreases by ${formatINR(amount)} (interest expense).`;
      if (!source) {
        draft.missingFields = ['source'];
        return {
          status: 'needs_clarification',
          draft,
          question: {
            field: 'source',
            text: `Which account paid ${formatINR(amount)} interest to ${party.canonicalName}?`,
            options: ['Cash (CASH)', 'Axis Bank (AXIS)', 'UCO Bank (UCO)', 'Cancel'],
            recommended: 'Cash (CASH)',
          },
          error: null,
          engine: 'shorthand',
        };
      }
      return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
    }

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
    const totalAmt = round2(nums.length > 0 ? nums[0] : pAmt + iAmt);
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

  // 10. Clear single-party creditor payment ("Paid Papa 10000 by UCO") — exclude "paid me / repaid / paid back"
  const looksLikePaidToMe = /\b(paid\s+me|paid\s+us|paid\s+back|repaid|returned)\b/i.test(raw);
  if (matchedParties.length === 1 && !looksLikePaidToMe && /\bpaid\b|\bP\b/i.test(raw) && nums[0] > 0) {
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

  // 11. Clear Received / Given single-party entries (asks 1-tap account question if missing instead of discarding intent)
  if (matchedParties.length === 1 && nums[0] > 0) {
    const party = matchedParties[0];
    const amount = round2(nums[0]);
    const source = accounts[0] || null;
    const pBal = balances.partyBalances.find((p) => p.partyCode === party.partyCode);
    const pendingInt = pBal?.interestReceivable || 0;

    const explicitR = new RegExp(
      `^\\s*${datePrefix}R\\b|\\b(ne diye|se mile|gave me|paid me|paid us|paid back|sent me|rec|received|receive|repaid|returned|got back|got)\\b|\\bse\\b.*\\b(mile|aaye|aaya|mila|liya|liye)\\b|\\bne\\b.*\\b(diye|diya|bheje|bheja)\\b|\\bfrom\\s+`,
      'i',
    ).test(raw);
    const explicitG = new RegExp(
      `^\\s*${datePrefix}G\\b|\\b(ko diye|ko diya|diya|diye|gave|give|loaned|lent|sent|send)\\b|\\bko\\b.*\\b(diye|diya|bheje|bheja)\\b|\\bto\\s+`,
      'i',
    ).test(raw);
    const explicitB = new RegExp(`^\\s*${datePrefix}B\\b|\\b(borrowed|borrowing|udhar liya|liya)\\b`, 'i').test(raw);

    if (explicitR && !/\bgave\s+(?!me\b)/i.test(raw)) {
      const draft = makeEmptyDraft(raw, date);
      draft.mode = 'R';
      draft.voucherModes = ['R'];
      draft.partyCode = party.partyCode;
      draft.partyName = party.canonicalName;
      draft.fromPartyCode = party.partyCode;
      draft.amount = amount;
      draft.source = source;
      draft.splits = [{ kind: 'PRINCIPAL', amount }];
      draft.remark = `Received ${formatINR(amount)} principal from ${party.canonicalName}${source ? ` in ${source}` : ''}`;
      if (!source) {
        draft.missingFields = ['source'];
        return {
          status: 'needs_clarification',
          draft,
          question: {
            field: 'source',
            text: `Which account received ${formatINR(amount)} from ${party.canonicalName}?`,
            options: ['Cash (CASH)', 'Axis Bank (AXIS)', 'UCO Bank (UCO)', 'Cancel'],
            recommended: 'Cash (CASH)',
          },
          error: null,
          engine: 'shorthand',
        };
      }
      return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
    }

    if (explicitG && !/\b(ne diye|se mile|gave me|sent me|paid me)\b/i.test(raw) && !/\bne\b.*\b(diye|diya|bheje|bheja)\b/i.test(raw)) {
      // Smart routing: giving money to a creditor with open payable reduces payable (mode P)
      const isCreditorPayment =
        (pBal && pBal.principalPayable > 0 && pBal.principalReceivable === 0) ||
        (party.type === 'Creditor' && !(pBal && pBal.principalReceivable > 0));
      const mode = isCreditorPayment ? 'P' : 'G';
      const draft = makeEmptyDraft(raw, date);
      draft.mode = mode;
      draft.voucherModes = [mode];
      draft.partyCode = party.partyCode;
      draft.partyName = party.canonicalName;
      draft.toPartyCode = party.partyCode;
      draft.amount = amount;
      draft.source = source;
      draft.splits = [{ kind: 'PRINCIPAL', amount }];
      draft.remark =
        mode === 'P'
          ? `Paid ${formatINR(amount)} principal to ${party.canonicalName}${source ? ` by ${source}` : ''}`
          : `Given/loaned ${formatINR(amount)} principal to ${party.canonicalName}${source ? ` from ${source}` : ''}`;
      if (!source) {
        draft.missingFields = ['source'];
        return {
          status: 'needs_clarification',
          draft,
          question: {
            field: 'source',
            text: `Which account ${mode === 'P' ? 'paid' : 'sent'} ${formatINR(amount)} to ${party.canonicalName}?`,
            options: ['Cash (CASH)', 'Axis Bank (AXIS)', 'UCO Bank (UCO)', 'Cancel'],
            recommended: 'Cash (CASH)',
          },
          error: null,
          engine: 'shorthand',
        };
      }
      return { status: 'complete', draft, question: null, error: null, engine: 'shorthand' };
    }

    if (explicitB) {
      const draft = makeEmptyDraft(raw, date);
      draft.mode = 'B';
      draft.voucherModes = ['B'];
      draft.partyCode = party.partyCode;
      draft.partyName = party.canonicalName;
      draft.amount = amount;
      draft.source = source;
      draft.splits = [{ kind: 'PRINCIPAL', amount }];
      draft.remark = `Borrowed ${formatINR(amount)} from ${party.canonicalName}${source ? ` into ${source}` : ''}`;
      if (!source) {
        draft.missingFields = ['source'];
        return {
          status: 'needs_clarification',
          draft,
          question: {
            field: 'source',
            text: `Which account received this ${formatINR(amount)} loan from ${party.canonicalName}?`,
            options: ['Cash (CASH)', 'Axis Bank (AXIS)', 'UCO Bank (UCO)', 'Cancel'],
            recommended: 'Cash (CASH)',
          },
          error: null,
          engine: 'shorthand',
        };
      }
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
      options.push(`Paid ${formatINR(amount)} to creditor ${party.canonicalName} (P)`);
      options.push(`Interest received from ${party.canonicalName} (I)`);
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

  // 12. Multiple fuzzy/first-name party matches (e.g. "Aman 5000 cash" -> Aman Uddin vs Aman bhaiya)
  if (matchedParties.length >= 2 && nums[0] > 0) {
    const amount = round2(nums[0]);
    const source = accounts[0] || null;
    const draft = makeEmptyDraft(raw, date);
    draft.amount = amount;
    draft.source = source;
    draft.remark = raw;
    draft.missingFields = ['party_choice'];
    const options = [
      ...matchedParties.slice(0, 4).map((p) => `${p.canonicalName} (${p.partyCode})`),
      'Cancel',
    ];
    return {
      status: 'needs_clarification',
      draft,
      question: {
        field: 'party_choice',
        text: `Which party did you mean for this ${formatINR(amount)} entry?`,
        options,
        recommended: options[0],
      },
      error: null,
      engine: 'shorthand',
    };
  }

  // 13. Valid amount found, but no known party or category matched — ask 1 simple question instead of error wall
  if (nums[0] > 0) {
    const amount = round2(nums[0]);
    const source = accounts[0] || null;
    const cleanedNote = raw.trim();
    const draft = makeEmptyDraft(raw, date);
    draft.amount = amount;
    draft.source = source;
    draft.remark = cleanedNote;
    draft.missingFields = ['entry_type'];
    return {
      status: 'needs_clarification',
      draft,
      question: {
        field: 'entry_type',
        text: `I found ${formatINR(amount)}${source ? ` (${source})` : ''}, but couldn't match an existing party. What kind of entry is this?`,
        options: [
          `Expense (${detectExpenseCategory(raw, state.categories)})`,
          'Received from a party (pick in form)',
          'Given / loaned to a party (pick in form)',
          'Paid a creditor (pick in form)',
          'Cancel',
        ],
        recommended: `Expense (${detectExpenseCategory(raw, state.categories)})`,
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
      message: 'Include an amount to preview an entry — e.g. "Rama gave me 5k cash", "Paid Papa 10k UCO", or "Chai 50 cash".',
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

  if (field === 'party_choice') {
    const codeMatch = answer.match(/\((P\d+)\)/);
    const chosen = codeMatch ? findPartyByCode(codeMatch[1], state) : undefined;
    if (!chosen) {
      return { status: 'invalid', draft: null, question: null, error: { code: 'UNPARSEABLE_PROMPT', message: 'Select a valid party.' } };
    }
    const basePrompt = next.rawPrompt || next.remark || '';
    const rebuiltPrompt = basePrompt.replace(/\S+/g, (tok) =>
      tok.toLowerCase().replace(/[^a-z0-9]/g, '') === chosen.canonicalName.toLowerCase().split(/[\s/]+/)[0]
        ? chosen.mnemonic
        : tok,
    );
    return parseShorthandPrompt(
      rebuiltPrompt.includes(chosen.mnemonic) ? rebuiltPrompt : `${chosen.mnemonic} ${basePrompt}`,
      state,
      next.date,
    );
  }

  if (field === 'entry_type') {
    const amount = round2(Number(next.amount || 0));
    const basePrompt = next.rawPrompt || next.remark || '';
    if (/^Expense/i.test(answer)) {
      const cat = detectExpenseCategory(basePrompt, state.categories);
      next.mode = 'E';
      next.voucherModes = ['E'];
      next.splits = [{ kind: 'EXPENSE', amount, category: cat }];
      next.remark = `${cat} expense ${formatINR(amount)}${next.source ? ` paid by ${next.source}` : ''} (${basePrompt})`;
      next.netPositionWarning = `Net position decreases by ${formatINR(amount)} (expense: ${cat}).`;
      if (!next.source) {
        next.missingFields = ['source'];
        return {
          status: 'needs_clarification',
          draft: next,
          question: {
            field: 'source',
            text: `Which account paid this ${formatINR(amount)} ${cat} expense?`,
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

    if (/^Received/i.test(answer)) next.mode = 'R';
    else if (/^Given/i.test(answer)) next.mode = 'G';
    else if (/^Paid/i.test(answer)) next.mode = 'P';
    if (next.mode) {
      next.voucherModes = [next.mode];
      next.splits = [{ kind: 'PRINCIPAL', amount }];
      next.source = next.source || 'CASH';
      next.missingFields = [];
      return { status: 'complete', draft: next, question: null, error: null, engine: 'shorthand' };
    }
  }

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
    } else if (/\(I\)/i.test(answer)) {
      next.mode = 'I';
      next.voucherModes = ['I'];
      const treatment = pendingInt >= amount ? 'ACCRUED' : 'INCOME';
      next.splits = [{ kind: 'INTEREST', amount, interestTreatment: treatment }];
      next.remark = `Interest ${formatINR(amount)} received from ${next.partyName || ''} (${treatment === 'ACCRUED' ? 'clears accrued' : 'fresh income'})`;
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
