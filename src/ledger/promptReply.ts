export type TypedReplyResult =
  | { kind: 'cancel' }
  | { kind: 'confirm' }
  | { kind: 'option'; option: string; index: number }
  | { kind: 'free_reply'; text: string }
  | { kind: 'new_prompt'; text: string };

const CANCEL_RE = /^(cancel|stop|abort|discard|nevermind|never mind|nahi|no|nah|mat karo|band karo|clear|x)$/i;
const CONFIRM_RE = /^(post|confirm|yes|yup|yep|ok|okay|done|save|submit|haan|han|ha|theek|thik|kar do|kardo|post it|confirm and post|confirm & post)$/i;

export function isCancelCommand(text: string): boolean {
  return CANCEL_RE.test(text.trim());
}

export function isConfirmCommand(text: string): boolean {
  return CONFIRM_RE.test(text.trim());
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const KEYWORD_ALIASES: Array<{ match: RegExp; testOption: RegExp }> = [
  { match: /^(cash|c|nakad|rokad)$/i, testOption: /\bcash\b/i },
  { match: /^(uco|uco bank)$/i, testOption: /\buco\b/i },
  { match: /^(axis|axis bank)$/i, testOption: /\baxis\b/i },
  { match: /^(r|rec|received|receive|mila|mili|aaya|aya|in)$/i, testOption: /\(R\)|\breceived?\b/i },
  { match: /^(g|given|give|lend|lent|diya|diye|out)$/i, testOption: /\(G\)|\bgiven\b|\blent\b/i },
  { match: /^(p|paid|pay|repay|repaid|chukaya|bhara)$/i, testOption: /\(P\)|\bpaid\b|\brepay\b/i },
  { match: /^(b|borrow|borrowed|udhar)$/i, testOption: /\(B\)|\bborrow/i },
  { match: /^(i|int|interest|byaj|byaaj)$/i, testOption: /\(I\)|\binterest\b/i },
  { match: /^(ip|interest paid|byaj diya)$/i, testOption: /\(IP\)|\binterest paid\b/i },
  { match: /^(e|exp|expense|kharcha)$/i, testOption: /\(E\)|\bexpense\b/i },
  { match: /^(t|transfer|contra)$/i, testOption: /\(T\)|\btransfer\b/i },
  { match: /^(x|offset|adjust|settlement)$/i, testOption: /\(X\)|\boffset\b/i },
  { match: /^(h|pending|hold|memo)$/i, testOption: /\(H\)|\bpending\b|\bmemo\b/i },
  { match: /^(principal|prin|mool)$/i, testOption: /\bprincipal\b/i },
  { match: /^(accrued|pending interest|clear interest)$/i, testOption: /\baccrued\b|\bpending interest\b/i },
  { match: /^(income|new interest|interest income)$/i, testOption: /\bincome\b|\bnew interest\b/i },
  { match: /^(rec|recommended|first|default)$/i, testOption: /.*/ },
];

/**
 * Interprets a message typed into the Prompt Book composer while a clarification
 * question is open. Returns the matched option, cancel, free-text AI answer,
 * or signals a brand-new entry prompt when the user types an amount/multi-line prompt.
 */
export function resolveTypedQuestionReply(input: string, options: string[]): TypedReplyResult {
  const trimmed = input.trim();
  if (!trimmed) return { kind: 'free_reply', text: '' };

  if (isCancelCommand(trimmed)) {
    return { kind: 'cancel' };
  }

  // Exact option index: "1", "2.", "#3", "option 2"
  const numMatch = trimmed.match(/^(?:option\s+|#)?([1-9])(?:\.|\))?$/i);
  if (numMatch) {
    const idx = Number(numMatch[1]) - 1;
    if (idx >= 0 && idx < options.length) {
      return { kind: 'option', option: options[idx], index: idx };
    }
  }

  // "yes" / "recommended" / "ok" selects option 0 (Recommended) when a question is active
  if (/^(recommended|yes|ok|okay|haan|ha)$/i.test(trimmed) && options.length > 0) {
    return { kind: 'option', option: options[0], index: 0 };
  }

  // Multi-line or fresh prompt containing a multi-digit amount (e.g. "Fuel 500 cash")
  // should replace the question cleanly as a new prompt.
  if (trimmed.includes('\n') || /\b\d{2,}\b/.test(trimmed)) {
    return { kind: 'new_prompt', text: trimmed };
  }

  const normInput = normalize(trimmed);

  // Exact normalized option match
  const exactIdx = options.findIndex((opt) => normalize(opt) === normInput);
  if (exactIdx !== -1) {
    return { kind: 'option', option: options[exactIdx], index: exactIdx };
  }

  // Keyword / Hinglish / shorthand alias match
  for (const alias of KEYWORD_ALIASES) {
    if (alias.match.test(trimmed)) {
      const idx = options.findIndex((opt) => alias.testOption.test(opt));
      if (idx !== -1) {
        return { kind: 'option', option: options[idx], index: idx };
      }
    }
  }

  // Unambiguous substring match across options
  if (normInput.length >= 2) {
    const hits = options
      .map((opt, index) => ({ opt, index, norm: normalize(opt) }))
      .filter(({ norm }) => norm.includes(normInput));
    if (hits.length === 1) {
      return { kind: 'option', option: hits[0].opt, index: hits[0].index };
    }
  }

  return { kind: 'free_reply', text: trimmed };
}
