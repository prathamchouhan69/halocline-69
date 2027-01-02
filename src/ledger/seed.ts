import { FutureMemoRecord, JournalLine, LedgerState, PartyRecord, VoucherRecord } from './types';

export const OPENING_DATE = '2027-01-01';
export const OPENING_VOUCHER_ID = 'V-20270101-0001';
export const OPENING_REF = 'OPENING-2027-01-01';

export const DEFAULT_CATEGORIES: string[] = [
  'Fuel',
  'Food',
  'Travel',
  'Rent',
  'Utilities',
  'Repairs',
  'Medical',
  'Business',
  'Personal',
  'Misc',
];

export const OPENING_PARTIES: PartyRecord[] = [
  { partyCode: 'P0001', mnemonic: 'PULSAR', canonicalName: 'Pulsar/Dinesh', aliases: ['pulsar', 'dinesh', 'dinesh bhaiya', 'pulsar bike'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Pulsar Bike / Dinesh bhaiya · Principal ₹10,000 (−₹40k cash Dec 31)' },
  { partyCode: 'P0002', mnemonic: 'RAMA', canonicalName: 'Rama bhaiya', aliases: ['rama', 'rama bhaiya'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹50,000 (+₹10k cash Dec 31; after +₹1k Dec 29)' },
  { partyCode: 'P0003', mnemonic: 'DBL', canonicalName: 'DBL Paver Block Labour', aliases: ['dbl', 'paver', 'labour', 'dbl paver'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹37,000 (+₹2k Dec 31 — Paver Block Labour)' },
  { partyCode: 'P0004', mnemonic: 'AMIT', canonicalName: 'Amit chacha', aliases: ['amit', 'amit chacha', 'chacha'], phone: '', type: 'Debtor', status: 'Active', alert: 'Mode pending (−₹10k)', tbdInterest: true, notes: 'Principal ₹30,000 (−₹10k mode pending: cash vs. bank vs. write-off); ₹1k interest received cash' },
  { partyCode: 'P0005', mnemonic: 'KITTU', canonicalName: 'Kittu', aliases: ['kittu'], phone: '', type: 'Debtor', status: 'Active', alert: 'OVERDUE', tbdInterest: false, notes: 'Alert · Principal ₹28,000 as of 01 Jan 2027' },
  { partyCode: 'P0006', mnemonic: 'AMANU', canonicalName: 'Aman Uddin', aliases: ['aman uddin', 'uddin'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹27,000 as of 01 Jan 2027' },
  { partyCode: 'P0007', mnemonic: 'BILLU', canonicalName: 'Billu bhaiya', aliases: ['billu', 'billu bhaiya'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹50,000 (₹3k interest received cash; after +₹10k cash, +₹15k Dec 31 & −₹5k Dec 28)' },
  { partyCode: 'P0008', mnemonic: 'ASHISH', canonicalName: 'Ashish bhaiya', aliases: ['ashish', 'ashish bhaiya'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹20,000 as of 01 Jan 2027' },
  { partyCode: 'P0009', mnemonic: 'GOLU', canonicalName: 'Golu bhaiya', aliases: ['golu', 'golu bhaiya'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹20,000 as of 01 Jan 2027' },
  { partyCode: 'P0010', mnemonic: 'RAJAT', canonicalName: 'Rajat', aliases: ['rajat'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹16,700 as of 01 Jan 2027' },
  { partyCode: 'P0011', mnemonic: 'MUKKU', canonicalName: 'Mukku', aliases: ['mukku'], phone: '', type: 'Debtor', status: 'Active', alert: 'OVERDUE', tbdInterest: false, notes: 'Alert · Principal ₹10,000 as of 01 Jan 2027' },
  { partyCode: 'P0012', mnemonic: 'ARPIT', canonicalName: 'Arpit', aliases: ['arpit'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹30,000 (−₹10k cash repaid; was ₹40k. Creditor side settled −₹30k cash Dec 28)' },
  { partyCode: 'P0013', mnemonic: 'RAHUL', canonicalName: 'Rahul', aliases: ['rahul'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹8,000; ₹2,000 interest pending' },
  { partyCode: 'P0014', mnemonic: 'MONU', canonicalName: 'Monu bhaiya', aliases: ['monu', 'monu bhaiya'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹5,000 as of 01 Jan 2027' },
  { partyCode: 'P0015', mnemonic: 'ANUBHAV', canonicalName: 'Anubhav', aliases: ['anubhav'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Principal ₹2,000 (−₹2k into UCO Bank Dec 27)' },
  { partyCode: 'P0026', mnemonic: 'SCOOTY', canonicalName: 'Scooty', aliases: ['scooty', 'scooter'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'New debtor; ₹6,000 funded from UCO Bank (Mandideep)' },
  { partyCode: 'P0016', mnemonic: 'BITTU', canonicalName: 'Bittu', aliases: ['bittu'], phone: '', type: 'Creditor', status: 'Active', alert: '', tbdInterest: false, interestRateMonthly: 3, dueDay: 2, notes: 'Payable ₹90,000 (3%/mo = ₹2,700/mo — due 02 Jan 2027, covered from Cash in Hand -> ₹99,800 remaining). Off-ledger: Bittu 2 Credit Card ₹41,000.' },
  { partyCode: 'P0017', mnemonic: 'VISHAL', canonicalName: 'Vishal bhaiya', aliases: ['vishal', 'vishal bhaiya'], phone: '', type: 'Creditor', status: 'Active', alert: '', tbdInterest: false, notes: 'Payable ₹1,60,000 (+₹5k creditor adjustment; was ₹1,55,000)' },
  { partyCode: 'P0018', mnemonic: 'CHITRANSH', canonicalName: 'Chitransh', aliases: ['chitransh'], phone: '', type: 'Creditor', status: 'Active', alert: '', tbdInterest: false, notes: 'Separate person. Payable ₹20,000 as of 01 Jan 2027' },
  { partyCode: 'P0019', mnemonic: 'PAPA', canonicalName: 'Papa', aliases: ['papa', 'baba', 'dad', 'father'], phone: '', type: 'Creditor', status: 'Active', alert: '', tbdInterest: false, notes: 'Papa (Baba) · Payable ₹40,000 (−₹10k via Shibu bhaiya; after +₹25k Dec 31)' },
  { partyCode: 'P0025', mnemonic: 'KARM', canonicalName: 'Karm Enterprises', aliases: ['karm', 'karm enterprises'], phone: '', type: 'Creditor', status: 'Active', alert: '', tbdInterest: false, notes: 'Payable ₹2,000 (added Dec 31 +₹2k creditor)' },
  { partyCode: 'P0020', mnemonic: 'SOURABH', canonicalName: 'Sourabh rathor', aliases: ['sourabh', 'sourabh rathor', 'saurabh'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Moved to Debtor & settled −₹5k cash Dec 29 (₹0 balance)' },
  { partyCode: 'P0021', mnemonic: 'AMANB', canonicalName: 'Aman bhaiya', aliases: ['aman bhaiya', 'aman baba'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Aman baba · Settled at ₹0 with history retained (distinct from Aman Uddin)' },
  { partyCode: 'P0022', mnemonic: 'HARSHIT', canonicalName: 'Harshit sahu', aliases: ['harshit', 'harshit sahu'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Transferred −₹9k to Arpit Dec 29; settled at ₹0' },
  { partyCode: 'P0023', mnemonic: 'MAA', canonicalName: 'Maa', aliases: ['maa', 'mom', 'mother'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Settled/removed at ₹0 with history retained' },
  { partyCode: 'P0024', mnemonic: 'SONTU', canonicalName: 'Sontu Jain', aliases: ['sontu', 'sontu jain'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Settled at ₹0 with history retained' },
  { partyCode: 'P0027', mnemonic: 'CC', canonicalName: 'Credit Card', aliases: ['settled credit card'], phone: '', type: 'Creditor', status: 'Settled', alert: '', tbdInterest: false, notes: 'Settled −₹30k cash Dec 28 (₹0 balance; distinct from off-ledger Bittu 2 Credit Card ₹41,000)' },
];

export const OPENING_DEBTORS: Array<{ partyCode: string; partyName: string; principal: number; confirmedInterest: number }> = [
  { partyCode: 'P0002', partyName: 'Rama bhaiya', principal: 50000, confirmedInterest: 0 },
  { partyCode: 'P0007', partyName: 'Billu bhaiya', principal: 50000, confirmedInterest: 0 },
  { partyCode: 'P0003', partyName: 'DBL Paver Block Labour', principal: 37000, confirmedInterest: 0 },
  { partyCode: 'P0004', partyName: 'Amit chacha', principal: 30000, confirmedInterest: 0 },
  { partyCode: 'P0012', partyName: 'Arpit', principal: 30000, confirmedInterest: 0 },
  { partyCode: 'P0005', partyName: 'Kittu', principal: 28000, confirmedInterest: 0 },
  { partyCode: 'P0006', partyName: 'Aman Uddin', principal: 27000, confirmedInterest: 0 },
  { partyCode: 'P0008', partyName: 'Ashish bhaiya', principal: 20000, confirmedInterest: 0 },
  { partyCode: 'P0009', partyName: 'Golu bhaiya', principal: 20000, confirmedInterest: 0 },
  { partyCode: 'P0010', partyName: 'Rajat', principal: 16700, confirmedInterest: 0 },
  { partyCode: 'P0001', partyName: 'Pulsar/Dinesh', principal: 10000, confirmedInterest: 0 },
  { partyCode: 'P0011', partyName: 'Mukku', principal: 10000, confirmedInterest: 0 },
  { partyCode: 'P0013', partyName: 'Rahul', principal: 8000, confirmedInterest: 2000 },
  { partyCode: 'P0026', partyName: 'Scooty', principal: 6000, confirmedInterest: 0 },
  { partyCode: 'P0014', partyName: 'Monu bhaiya', principal: 5000, confirmedInterest: 0 },
  { partyCode: 'P0015', partyName: 'Anubhav', principal: 2000, confirmedInterest: 0 },
];

/**
 * Total tracked/pending interest as of 01 Jan 2027 is ₹17,000.
 * Rahul's ₹2,000 is explicitly itemized above; the remaining ₹15,000 is carried
 * honestly as an aggregate INT_REC line until per-party allocation is confirmed.
 */
export const UNALLOCATED_TRACKED_INTEREST = 15000;

export const OPENING_CREDITORS: Array<{ partyCode: string; partyName: string; principal: number }> = [
  { partyCode: 'P0017', partyName: 'Vishal bhaiya', principal: 160000 },
  { partyCode: 'P0016', partyName: 'Bittu', principal: 90000 },
  { partyCode: 'P0019', partyName: 'Papa', principal: 40000 },
  { partyCode: 'P0018', partyName: 'Chitransh', principal: 20000 },
  { partyCode: 'P0025', partyName: 'Karm Enterprises', principal: 2000 },
];

export const OPENING_LIQUID = {
  CASH: 102500,
  AXIS: 0,
  UCO: 1200,
};

export const INITIAL_FUTURE_MEMOS: FutureMemoRecord[] = [
  {
    memoId: 'MEMO-0001',
    type: 'FUTURE_DUE',
    party: 'Bittu',
    amount: 2700,
    dueDate: '2027-01-02',
    status: 'MEMO_ONLY',
    notes: 'Monthly interest (3%/mo on ₹90,000) due tomorrow, 02 Jan 2027 (covered from Cash in Hand -> ₹99,800 remaining).',
  },
  {
    memoId: 'MEMO-0002',
    type: 'OFF_LEDGER_CONTINGENT',
    party: 'Bittu 2 Credit Card',
    amount: 41000,
    billingDate: '2027-01-06',
    dueDate: '2027-01-20',
    status: 'MEMO_ONLY',
    notes: 'Off-ledger note (excluded from net position). Billing date 06 Jan 2027; expected repayment from Bittu 20 Jan 2027.',
  },
];

export function createInitialLedgerState(): LedgerState {
  const voucherId = OPENING_VOUCHER_ID;
  const time = '00:00:00';
  const journal: JournalLine[] = [];
  let lineNo = 0;

  const pushLine = (
    accountCode: string,
    accountName: string,
    partyCode: string,
    debit: number,
    credit: number,
    principal: number,
    interest: number,
    remark: string,
  ) => {
    lineNo += 1;
    journal.push({
      journalLineId: `J-${String(lineNo).padStart(6, '0')}`,
      voucherId,
      date: OPENING_DATE,
      time,
      lineNo,
      accountCode,
      accountName,
      partyCode,
      debit,
      credit,
      principal,
      interest,
      expense: 0,
      source: '',
      destination: '',
      remark,
      status: 'POSTED',
      reversalFlag: false,
      originalJournalLineId: '',
      reference: OPENING_REF,
    });
  };

  const partyNoteByCode = new Map(OPENING_PARTIES.map((p) => [p.partyCode, p.notes]));
  for (const d of OPENING_DEBTORS) {
    const note = partyNoteByCode.get(d.partyCode);
    pushLine(
      'DEBTOR_PRIN',
      `${d.partyName} — Principal Receivable`,
      d.partyCode,
      d.principal,
      0,
      d.principal,
      0,
      note ? `Opening 01 Jan 2027 · ${note}` : 'Opening debtor principal (01 Jan 2027)',
    );
  }
  for (const d of OPENING_DEBTORS) {
    if (d.confirmedInterest > 0) {
      pushLine(
        'INT_REC',
        `${d.partyName} — Pending Interest Receivable`,
        d.partyCode,
        d.confirmedInterest,
        0,
        0,
        d.confirmedInterest,
        `Pending interest itemised on 01 Jan 2027 summary (${d.partyName})`,
      );
    }
  }
  if (UNALLOCATED_TRACKED_INTEREST > 0) {
    pushLine(
      'INT_REC',
      'Tracked Pending Interest (Aggregate — Party Breakdown Pending)',
      '',
      UNALLOCATED_TRACKED_INTEREST,
      0,
      0,
      UNALLOCATED_TRACKED_INTEREST,
      'Includes Billu (+₹3k cash int.) & Amit chacha (+₹1k cash int.) history; carried in aggregate to match ₹17,000 total tracked interest',
    );
  }

  pushLine('CASH', 'Cash in Hand', '', OPENING_LIQUID.CASH, 0, 0, 0, 'Opening cash balance (includes +₹10k Arpit repayment; cash override)');
  pushLine('AXIS', 'Axis Bank', '', OPENING_LIQUID.AXIS, 0, 0, 0, 'Opening Axis Bank balance (direct override; was ₹300)');
  pushLine('UCO', 'UCO Bank', '', OPENING_LIQUID.UCO, 0, 0, 0, 'Opening UCO Bank (Mandideep) balance (−₹6k for Scooty)');

  for (const c of OPENING_CREDITORS) {
    const note = partyNoteByCode.get(c.partyCode);
    pushLine(
      'CREDITOR_PRIN',
      `${c.partyName} — Principal Payable`,
      c.partyCode,
      0,
      c.principal,
      c.principal,
      0,
      note ? `Opening 01 Jan 2027 · ${note}` : 'Opening creditor payable (01 Jan 2027)',
    );
  }

  pushLine('OBE_EXCL', 'Opening Balance Equity (Excl. Interest)', '', 0, 141400, 0, 0, 'Balanced opening net position excl. interest (no P&L claim)');
  pushLine('OBE_INT', 'Opening Balance Equity (Tracked Interest)', '', 0, 17000, 0, 17000, 'Balanced opening pending/tracked interest (Rahul ₹2,000 + ₹15,000 aggregate)');

  const openingVoucher: VoucherRecord = {
    voucherId,
    date: OPENING_DATE,
    time,
    promptId: 'PR-OPENING',
    mode: 'OPENING',
    partyCode: '',
    fromParty: '',
    toParty: '',
    totalAmount: 470400,
    principal: 661700,
    interest: 17000,
    expense: 0,
    source: '',
    destination: '',
    status: 'POSTED',
    aiRemark: 'Balanced full ledger summary dated 2027-01-01 against Opening Balance Equity.',
    userRemark: 'Pending confirmation: Amit chacha −₹10,000 mode (cash vs. bank vs. write-off). Off-ledger Bittu 2 Credit Card (₹41,000) & Bittu interest memo (₹2,700) excluded. Settled Credit Card (−₹30k cash Dec 28) retained at ₹0.',
    netBefore: 0,
    netAfter: 158400,
    netChange: 158400,
    warning: '',
    reversedFlag: false,
    reversalOf: '',
    originalVoucherId: '',
    reference: OPENING_REF,
    idempotencyKey: OPENING_REF,
  };

  return {
    parties: OPENING_PARTIES.map((p) => ({ ...p, aliases: [...p.aliases] })),
    categories: [...DEFAULT_CATEGORIES],
    vouchers: [openingVoucher],
    journal,
    promptLog: [],
    pendingTransfers: [],
    reconciliations: [],
    unreconciled: [],
    futureMemos: INITIAL_FUTURE_MEMOS.map((m) => ({ ...m })),
    corrections: [],
    auditLog: [
      {
        timestamp: '2027-01-01T00:00:00.000Z',
        action: 'SETUP_OPENING_BALANCE',
        promptId: 'PR-OPENING',
        voucherId,
        user: 'system',
        details: JSON.stringify({
          asOf: OPENING_DATE,
          debtorsPrincipal: 349700,
          confirmedInterest: 17000,
          cash: 102500,
          axis: 0,
          uco: 1200,
          totalLiquid: 103700,
          creditorsPrincipal: 312000,
          netExclInterest: 141400,
          netInclConfirmedInterest: 158400,
          totalDebits: 470400,
          totalCredits: 470400,
          offLedgerBittuCardMemo: 41000,
          bittuInterestDueMemo: 2700,
        }),
      },
    ],
    controls: {
      cashLimit: -5000,
      axisLimit: -15000,
      ucoLimit: -15000,
      dailyCloseRequired: true,
      lastVoucherSeq: 1,
      lastJournalSeq: lineNo,
      lastPromptSeq: 0,
      lastTransferSeq: 0,
      lastDiffSeq: 0,
      lastRecSeq: 0,
      lastCorrectionSeq: 0,
      lastReconcileDate: '',
      dashboardRefreshedAt: '2027-01-01T00:00:00.000Z',
      openingDate: OPENING_DATE,
    },
    postedIdempotencyKeys: [OPENING_REF],
  };
}
