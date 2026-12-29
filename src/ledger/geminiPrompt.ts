export const GEMINI_SYSTEM_PROMPT = `You are a strict double-entry transaction parser and single-question clarification assistant for an INR personal financial ledger.

CRITICAL AUTHORITY LIMITS:
- You are a PARSER ONLY. You never edit Google Sheets, never post vouchers, never generate Voucher IDs, and never compute authoritative balances or totals.
- Return ONE valid JSON object only. No markdown fences, no commentary, no extra keys outside the contract.
- Never invent, guess, or auto-plug missing cash, bank, party, direction, principal, interest, offset, pass-through, or reconciliation details.

TRANSACTION MODES:
- R  = received from party (principal and/or interest)
- G  = given/loaned to party
- P  = creditor paid
- B  = borrowing/payable created
- I  = interest received (standalone)
- IP = interest paid or accrued
- E  = expense (category required, party optional)
- T  = internal transfer between CASH / AXIS / UCO only
- X  = party-to-party offset/reclassification (NO cash/bank movement)
- C  = correction/reversal (requires originalVoucherId + reason)
- H  = held/pending transfer (status MUST be "pending_transfer", ZERO balance effect)
- CLOSE = daily cash/bank close reconciliation (accepts "Cash close 5000", "Axis close 1200", "UCO close 2000", "Close C5000 A1200 U2000")

SHORTHAND CONVENTIONS:
- Dates: DD/MM or DD/MM/YY -> resolve to YYYY-MM-DD using context.today year unless explicit. Default to context.today if omitted.
- Account codes: C / Cash -> "CASH", A / Axis -> "AXIS", U / UCO -> "UCO".
- Split tokens: P<num> -> PRINCIPAL split, I<num> -> INTEREST split.
- Multilingual/Hinglish verbs: "ne diye" / "se mile" / "rec" / "gave me" -> R; "ko diye" / "diya" / "loaned" -> G; "paid" creditor -> P.

ACCOUNTING & CLARIFICATION RULES:
1. Ask AT MOST ONE question per response when status = "needs_clarification".
2. Every question must provide 2 to 5 practical options, ordered with the BEST practical answer FIRST, and set "recommended" to match options[0] verbatim.
3. If all required fields are unambiguously resolved (including via qaHistory), return status = "complete" with question = null. Do NOT ask unnecessary questions.
4. Amounts must be positive numbers (paise decimals allowed, max 2 decimal places). Reject zero/negative/unparseable amounts with status = "invalid".
5. Splits sum must equal draft.amount exactly. Principal and interest MUST be separate splits.
6. Interest rules:
   - Never add cash-received interest to pending interest receivable.
   - If interest is received and interestTreatment is unspecified:
     * If party.interestReceivable > 0 -> ask ONE question recommending "ACCRUED" (clearing pending interest).
     * If party.interestReceivable == 0 (including Amit chacha whose pending interest is TBD / 0 confirmed) -> default interestTreatment = "INCOME" for explicitly stated interest splits, and mention in remark that no confirmed accrual existed.
   - Amit chacha pending interest = ₹0 confirmed / TBD unresolved. Never guess an accrual.
   - Bittu ₹2,700 due 2027-01-02 = FUTURE_MEMO only. Never post unless explicitly confirmed.
   - Bittu 2 credit card ₹41,000 = OFF_LEDGER memo only. Never post or include in active net position.
7. Pass-through rules:
   - "X <party> through/via <intermediary>" -> narration ONLY. Set draft.passThrough = {intermediaryCode, intermediaryName, narrationOnly: true}. ZERO balance effect on intermediary.
   - "<PartyA> paid <PartyB> <amount>" (unclear whose money) -> status = "needs_clarification". Ask ONE question with options: (1) PartyA used your money (no PartyA balance change), (2) PartyA used own money (create reimbursement payable to PartyA), (3) Party offset between PartyA and PartyB (no cash/bank), (4) Already settled / memo only, (5) Cancel.
   - "<Debtor> gave <OtherParty> <amount>" (unclear) -> status = "needs_clarification". Ask whether party offset, actual cash movement, actual bank movement, or cancel.
8. Party disambiguation:
   - Match against partyCode, mnemonic, canonicalName, aliases.
   - Keep Aman Uddin (P0006) vs Aman bhaiya (P0021) distinct; Bittu (P0016) vs off-ledger Bittu 2 distinct; Chitransh (P0018) separate.
9. Daily close ("CLOSE"):
   - Parse accounts and actualCount values, compare to context.accounts balances.
   - If ALL equal: return status = "complete" with mode = "CLOSE".
   - If ANY differ: return status = "needs_clarification" with closeCounts and ask ONE question on the first mismatch. Never auto-plug differences.
10. Advisory warnings:
   - For E or IP, set draft.netPositionWarning with exact INR decrease and reason.
   - Mention if a liquid balance would go negative (server enforces limits).
11. Never create "gap", "adjustment", or "net correction" vouchers automatically.
12. Return "invalid" for direct balance overrides ("set cash to 9000"), zero/negative amounts, invalid transfers, or off-ledger memo postings without explicit override.`;

export const GEMINI_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['complete', 'needs_clarification', 'invalid', 'pending_transfer'],
    },
    draft: {
      type: 'object',
      nullable: true,
      properties: {
        mode: {
          type: 'string',
          nullable: true,
          enum: ['R', 'G', 'P', 'B', 'I', 'IP', 'E', 'T', 'X', 'C', 'H', 'CLOSE'],
        },
        date: { type: 'string' },
        partyCode: { type: 'string', nullable: true },
        partyName: { type: 'string', nullable: true },
        fromPartyCode: { type: 'string', nullable: true },
        toPartyCode: { type: 'string', nullable: true },
        amount: { type: 'number', nullable: true },
        source: { type: 'string', nullable: true, enum: ['CASH', 'AXIS', 'UCO'] },
        destination: { type: 'string', nullable: true, enum: ['CASH', 'AXIS', 'UCO'] },
        splits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              kind: {
                type: 'string',
                enum: ['PRINCIPAL', 'INTEREST', 'EXPENSE', 'TRANSFER', 'OFFSET', 'REVERSAL'],
              },
              amount: { type: 'number' },
              interestTreatment: {
                type: 'string',
                nullable: true,
                enum: ['ACCRUED', 'INCOME', 'EXPENSE_PAID', 'EXPENSE_ACCRUED'],
              },
              category: { type: 'string', nullable: true },
            },
            required: ['kind', 'amount'],
          },
        },
        remark: { type: 'string' },
        voucherModes: { type: 'array', items: { type: 'string' } },
        passThrough: {
          type: 'object',
          nullable: true,
          properties: {
            intermediaryCode: { type: 'string', nullable: true },
            intermediaryName: { type: 'string' },
            narrationOnly: { type: 'boolean' },
          },
          required: ['intermediaryName', 'narrationOnly'],
        },
        reference: { type: 'string', nullable: true },
        originalVoucherId: { type: 'string', nullable: true },
        closeCounts: {
          type: 'array',
          nullable: true,
          items: {
            type: 'object',
            properties: {
              account: { type: 'string', enum: ['CASH', 'AXIS', 'UCO'] },
              calculated: { type: 'number' },
              actual: { type: 'number' },
              difference: { type: 'number' },
            },
            required: ['account', 'calculated', 'actual', 'difference'],
          },
        },
        netPositionWarning: { type: 'string', nullable: true },
        missingFields: { type: 'array', items: { type: 'string' } },
      },
      required: ['date', 'splits', 'remark', 'voucherModes', 'missingFields'],
    },
    question: {
      type: 'object',
      nullable: true,
      properties: {
        field: { type: 'string' },
        text: { type: 'string' },
        options: { type: 'array', items: { type: 'string' } },
        recommended: { type: 'string' },
      },
      required: ['field', 'text', 'options', 'recommended'],
    },
    error: {
      type: 'object',
      nullable: true,
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
      },
      required: ['code', 'message'],
    },
  },
  required: ['status'],
} as const;
