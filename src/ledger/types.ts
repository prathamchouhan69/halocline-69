export type LiquidAccountCode = 'CASH' | 'AXIS' | 'UCO';

export type TransactionMode =
  | 'R'
  | 'G'
  | 'P'
  | 'B'
  | 'I'
  | 'IP'
  | 'E'
  | 'T'
  | 'X'
  | 'C'
  | 'H'
  | 'CLOSE'
  | 'OPENING';

export type ParseStatus = 'complete' | 'needs_clarification' | 'invalid' | 'pending_transfer';

export type InterestTreatment =
  | 'ACCRUED'
  | 'INCOME'
  | 'EXPENSE_PAID'
  | 'EXPENSE_ACCRUED'
  | 'ACCRUE_EQUITY'
  | 'ACCRUE_INCOME';

export type SplitKind = 'PRINCIPAL' | 'INTEREST' | 'EXPENSE' | 'TRANSFER' | 'OFFSET' | 'REVERSAL';

export interface DraftSplit {
  kind: SplitKind;
  amount: number;
  interestTreatment?: InterestTreatment | null;
  category?: string | null;
}

export interface PassThroughInfo {
  intermediaryCode: string | null;
  intermediaryName: string;
  narrationOnly: boolean;
}

export interface CloseCountEntry {
  account: LiquidAccountCode;
  calculated: number;
  actual: number;
  difference: number;
}

export interface VoucherDraft {
  draftId?: string;
  rawPrompt?: string;
  mode: Exclude<TransactionMode, 'OPENING'> | null;
  date: string;
  partyCode: string | null;
  partyName: string | null;
  fromPartyCode: string | null;
  toPartyCode: string | null;
  amount: number | null;
  source: LiquidAccountCode | null;
  destination: LiquidAccountCode | null;
  splits: DraftSplit[];
  remark: string;
  voucherModes: string[];
  passThrough: PassThroughInfo | null;
  reference: string | null;
  originalVoucherId: string | null;
  closeCounts: CloseCountEntry[] | null;
  netPositionWarning: string | null;
  missingFields: string[];
  sourceMemoId?: string | null;
  resolveTbdPartyCode?: string | null;
}

export interface ClarificationQuestion {
  field: string;
  text: string;
  options: string[];
  recommended: string;
}

export interface ParseErrorInfo {
  code:
    | 'INVALID_AMOUNT'
    | 'DIRECT_OVERRIDE_FORBIDDEN'
    | 'INVALID_TRANSFER'
    | 'MISSING_ORIGINAL_VOUCHER'
    | 'UNPARSEABLE_PROMPT'
    | 'OFF_LEDGER_MEMO'
    | 'GEMINI_ERROR';
  message: string;
}

export interface ParseResponse {
  status: ParseStatus;
  draft: VoucherDraft | null;
  question: ClarificationQuestion | null;
  error: ParseErrorInfo | null;
  engine?: 'shorthand' | 'gemini';
}

export interface QaTurn {
  field: string;
  question: string;
  answer: string;
}

export interface PartyRecord {
  partyCode: string;
  mnemonic: string;
  canonicalName: string;
  aliases: string[];
  phone: string;
  type: 'Debtor' | 'Creditor' | 'Both';
  status: 'Active' | 'Settled';
  alert: string;
  tbdInterest: boolean;
  notes: string;
  interestRateMonthly?: number | null;
  dueDay?: number | null;
}

export interface ComputedPartyBalance extends PartyRecord {
  principalReceivable: number;
  principalPayable: number;
  interestReceivable: number;
  interestPayable: number;
  netExposure: number;
  lastActivity: string;
}

export interface VoucherRecord {
  voucherId: string;
  date: string;
  time: string;
  promptId: string;
  mode: TransactionMode;
  partyCode: string;
  fromParty: string;
  toParty: string;
  totalAmount: number;
  principal: number;
  interest: number;
  expense: number;
  source: string;
  destination: string;
  status: 'POSTED' | 'REVERSED';
  aiRemark: string;
  userRemark: string;
  netBefore: number;
  netAfter: number;
  netChange: number;
  warning: string;
  reversedFlag: boolean;
  reversalOf: string;
  originalVoucherId: string;
  reference: string;
  idempotencyKey: string;
}

export interface JournalLine {
  journalLineId: string;
  voucherId: string;
  date: string;
  time: string;
  lineNo: number;
  accountCode: string;
  accountName: string;
  partyCode: string;
  debit: number;
  credit: number;
  principal: number;
  interest: number;
  expense: number;
  source: string;
  destination: string;
  remark: string;
  status: 'POSTED';
  reversalFlag: boolean;
  originalJournalLineId: string;
  reference: string;
}

export interface PromptLogEntry {
  promptId: string;
  timestamp: string;
  rawPrompt: string;
  parsedJson: string;
  status: string;
  questions: string;
  answers: string;
  warnings: string;
  confirmation: string;
  result: string;
}

export interface PendingTransferRecord {
  transferId: string;
  date: string;
  source: LiquidAccountCode | null;
  destination: LiquidAccountCode | null;
  amount: number;
  beneficiary: string;
  partyCode: string | null;
  mode: 'R' | 'G' | 'P' | 'B' | 'T';
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED';
  draftVoucherId: string;
  finalVoucherId: string;
  remark: string;
  rawPrompt: string;
}

export interface ReconciliationRecord {
  recId: string;
  date: string;
  account: LiquidAccountCode;
  calculatedClosing: number;
  actualClosing: number;
  difference: number;
  status: 'RECONCILED' | 'UNRECONCILED';
  resolutionType: string;
  linkedVoucherId: string;
  remark: string;
}

export interface UnreconciledDiffRecord {
  diffId: string;
  date: string;
  account: LiquidAccountCode;
  calculated: number;
  actual: number;
  difference: number;
  status: 'UNRESOLVED' | 'RESOLVED';
  reason: string;
  linkedVoucherId: string;
  notes: string;
}

export interface FutureMemoRecord {
  memoId: string;
  type: 'FUTURE_DUE' | 'OFF_LEDGER_CONTINGENT';
  party: string;
  amount: number;
  dueDate: string;
  billingDate?: string;
  status: 'MEMO_ONLY' | 'PROMOTED';
  promotedVoucherId?: string;
  notes: string;
}

export interface CorrectionRecord {
  correctionId: string;
  originalVoucherId: string;
  reversalVoucherId: string;
  newVoucherId: string;
  reason: string;
  timestamp: string;
  user: string;
}

export interface AuditLogEntry {
  timestamp: string;
  action: string;
  promptId: string;
  voucherId: string;
  user: string;
  details: string;
}

export interface LedgerControls {
  cashLimit: number;
  axisLimit: number;
  ucoLimit: number;
  dailyCloseRequired: boolean;
  lastVoucherSeq: number;
  lastJournalSeq: number;
  lastPromptSeq: number;
  lastTransferSeq: number;
  lastDiffSeq: number;
  lastRecSeq: number;
  lastCorrectionSeq: number;
  lastReconcileDate: string;
  dashboardRefreshedAt: string;
  openingDate: string;
}

export interface LedgerState {
  parties: PartyRecord[];
  categories: string[];
  vouchers: VoucherRecord[];
  journal: JournalLine[];
  promptLog: PromptLogEntry[];
  pendingTransfers: PendingTransferRecord[];
  reconciliations: ReconciliationRecord[];
  unreconciled: UnreconciledDiffRecord[];
  futureMemos: FutureMemoRecord[];
  corrections: CorrectionRecord[];
  auditLog: AuditLogEntry[];
  controls: LedgerControls;
  postedIdempotencyKeys: string[];
}

export interface ProposedLine {
  accountCode: string;
  accountName: string;
  partyCode: string;
  debit: number;
  credit: number;
  principal: number;
  interest: number;
  expense: number;
  source: string;
  destination: string;
  remark: string;
}

export interface DraftPreview {
  valid: boolean;
  errors: string[];
  warnings: string[];
  blockedByLimit: boolean;
  requiresNetAck: boolean;
  requiresNegativeAck: boolean;
  lines: ProposedLine[];
  totalDebit: number;
  totalCredit: number;
  partyBefore: {
    partyCode: string;
    partyName: string;
    principalReceivable: number;
    principalPayable: number;
    interestReceivable: number;
  } | null;
  partyAfter: {
    partyCode: string;
    partyName: string;
    principalReceivable: number;
    principalPayable: number;
    interestReceivable: number;
  } | null;
  liquidBefore: Record<LiquidAccountCode, number>;
  liquidAfter: Record<LiquidAccountCode, number>;
  netExclBefore: number;
  netExclAfter: number;
  netInclBefore: number;
  netInclAfter: number;
  netChange: number;
}

export interface LedgerBalances {
  cash: number;
  axis: number;
  uco: number;
  totalLiquid: number;
  debtorsPrincipal: number;
  creditorsPrincipal: number;
  confirmedInterestReceivable: number;
  interestPayable: number;
  interestIncome: number;
  interestExpense: number;
  totalExpenses: number;
  openingEquityExclInterest: number;
  openingEquityConfirmedInterest: number;
  netExclInterest: number;
  netInclConfirmedInterest: number;
  tbdInterestParties: string[];
  partyBalances: ComputedPartyBalance[];
  expenseByCategory: Record<string, number>;
  totalJournalDebit: number;
  totalJournalCredit: number;
  isBalanced: boolean;
}
