import { FutureMemoRecord, JournalLine, LedgerState, PartyRecord, VoucherRecord } from './types';

export const OPENING_DATE = '2026-12-29';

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
  { partyCode: 'P0001', mnemonic: 'PULSAR', canonicalName: 'Pulsar/Dinesh', aliases: ['pulsar', 'dinesh'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹50,000; confirmed pending interest ₹2,500' },
  { partyCode: 'P0002', mnemonic: 'RAMA', canonicalName: 'Rama bhaiya', aliases: ['rama', 'rama bhaiya'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹40,000; confirmed pending interest ₹2,000' },
  { partyCode: 'P0003', mnemonic: 'DBL', canonicalName: 'DBL Paver Block Labour', aliases: ['dbl', 'paver', 'labour', 'dbl paver'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹35,000' },
  { partyCode: 'P0004', mnemonic: 'AMIT', canonicalName: 'Amit chacha', aliases: ['amit', 'amit chacha', 'chacha'], phone: '', type: 'Debtor', status: 'Active', alert: 'Interest TBD', tbdInterest: true, notes: 'Opening principal ₹30,000; pending interest = ₹0 confirmed / TBD unresolved' },
  { partyCode: 'P0005', mnemonic: 'KITTU', canonicalName: 'Kittu', aliases: ['kittu'], phone: '', type: 'Debtor', status: 'Active', alert: 'OVERDUE', tbdInterest: false, notes: 'Overdue alert. Opening principal ₹28,000; confirmed pending interest ₹2,000' },
  { partyCode: 'P0006', mnemonic: 'AMANU', canonicalName: 'Aman Uddin', aliases: ['aman uddin', 'uddin'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹27,000; confirmed pending interest ₹3,000' },
  { partyCode: 'P0007', mnemonic: 'BILLU', canonicalName: 'Billu bhaiya', aliases: ['billu', 'billu bhaiya'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹25,000; confirmed pending interest ₹3,000' },
  { partyCode: 'P0008', mnemonic: 'ASHISH', canonicalName: 'Ashish bhaiya', aliases: ['ashish', 'ashish bhaiya'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹20,000; confirmed pending interest ₹2,000' },
  { partyCode: 'P0009', mnemonic: 'GOLU', canonicalName: 'Golu bhaiya', aliases: ['golu', 'golu bhaiya'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹20,000; confirmed pending interest ₹2,000' },
  { partyCode: 'P0010', mnemonic: 'RAJAT', canonicalName: 'Rajat', aliases: ['rajat'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹16,700' },
  { partyCode: 'P0011', mnemonic: 'MUKKU', canonicalName: 'Mukku', aliases: ['mukku'], phone: '', type: 'Debtor', status: 'Active', alert: 'OVERDUE', tbdInterest: false, notes: 'Overdue alert. Opening principal ₹10,000; confirmed pending interest ₹1,000' },
  { partyCode: 'P0012', mnemonic: 'ARPIT', canonicalName: 'Arpit', aliases: ['arpit'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹9,000' },
  { partyCode: 'P0013', mnemonic: 'RAHUL', canonicalName: 'Rahul', aliases: ['rahul'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹8,000; confirmed pending interest ₹2,000' },
  { partyCode: 'P0014', mnemonic: 'MONU', canonicalName: 'Monu bhaiya', aliases: ['monu', 'monu bhaiya'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹5,000; confirmed pending interest ₹1,000' },
  { partyCode: 'P0015', mnemonic: 'ANUBHAV', canonicalName: 'Anubhav', aliases: ['anubhav'], phone: '', type: 'Debtor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening principal ₹2,000' },
  { partyCode: 'P0016', mnemonic: 'BITTU', canonicalName: 'Bittu', aliases: ['bittu'], phone: '', type: 'Creditor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening payable ₹90,000. Separate ₹2,700 due 2027-01-02 is Future Memo only.' },
  { partyCode: 'P0017', mnemonic: 'VISHAL', canonicalName: 'Vishal bhaiya', aliases: ['vishal', 'vishal bhaiya'], phone: '', type: 'Creditor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening payable ₹79,950' },
  { partyCode: 'P0018', mnemonic: 'CHITRANSH', canonicalName: 'Chitransh', aliases: ['chitransh'], phone: '', type: 'Creditor', status: 'Active', alert: '', tbdInterest: false, notes: 'Separate person. Opening payable ₹20,000' },
  { partyCode: 'P0019', mnemonic: 'PAPA', canonicalName: 'Papa', aliases: ['papa', 'dad', 'father'], phone: '', type: 'Creditor', status: 'Active', alert: '', tbdInterest: false, notes: 'Opening payable ₹10,000' },
  { partyCode: 'P0020', mnemonic: 'SOURABH', canonicalName: 'Sourabh rathor', aliases: ['sourabh', 'sourabh rathor', 'saurabh'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Settled at ₹0 with history retained' },
  { partyCode: 'P0021', mnemonic: 'AMANB', canonicalName: 'Aman bhaiya', aliases: ['aman bhaiya'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Settled at ₹0 with history retained (distinct from Aman Uddin)' },
  { partyCode: 'P0022', mnemonic: 'HARSHIT', canonicalName: 'Harshit sahu', aliases: ['harshit', 'harshit sahu'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Settled at ₹0 with history retained' },
  { partyCode: 'P0023', mnemonic: 'MAA', canonicalName: 'Maa', aliases: ['maa', 'mom', 'mother'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Settled at ₹0 with history retained' },
  { partyCode: 'P0024', mnemonic: 'SONTU', canonicalName: 'Sontu Jain', aliases: ['sontu', 'sontu jain'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Settled at ₹0 with history retained' },
  { partyCode: 'P0025', mnemonic: 'KARM', canonicalName: 'Karm', aliases: ['karm'], phone: '', type: 'Both', status: 'Settled', alert: '', tbdInterest: false, notes: 'Settled at ₹0 with history retained' },
];

export const OPENING_DEBTORS: Array<{ partyCode: string; partyName: string; principal: number; confirmedInterest: number }> = [
  { partyCode: 'P0001', partyName: 'Pulsar/Dinesh', principal: 50000, confirmedInterest: 2500 },
  { partyCode: 'P0002', partyName: 'Rama bhaiya', principal: 40000, confirmedInterest: 2000 },
  { partyCode: 'P0003', partyName: 'DBL Paver Block Labour', principal: 35000, confirmedInterest: 0 },
  { partyCode: 'P0004', partyName: 'Amit chacha', principal: 30000, confirmedInterest: 0 },
  { partyCode: 'P0005', partyName: 'Kittu', principal: 28000, confirmedInterest: 2000 },
  { partyCode: 'P0006', partyName: 'Aman Uddin', principal: 27000, confirmedInterest: 3000 },
  { partyCode: 'P0007', partyName: 'Billu bhaiya', principal: 25000, confirmedInterest: 3000 },
  { partyCode: 'P0008', partyName: 'Ashish bhaiya', principal: 20000, confirmedInterest: 2000 },
  { partyCode: 'P0009', partyName: 'Golu bhaiya', principal: 20000, confirmedInterest: 2000 },
  { partyCode: 'P0010', partyName: 'Rajat', principal: 16700, confirmedInterest: 0 },
  { partyCode: 'P0011', partyName: 'Mukku', principal: 10000, confirmedInterest: 1000 },
  { partyCode: 'P0012', partyName: 'Arpit', principal: 9000, confirmedInterest: 0 },
  { partyCode: 'P0013', partyName: 'Rahul', principal: 8000, confirmedInterest: 2000 },
  { partyCode: 'P0014', partyName: 'Monu bhaiya', principal: 5000, confirmedInterest: 1000 },
  { partyCode: 'P0015', partyName: 'Anubhav', principal: 2000, confirmedInterest: 0 },
];

export const OPENING_CREDITORS: Array<{ partyCode: string; partyName: string; principal: number }> = [
  { partyCode: 'P0016', partyName: 'Bittu', principal: 90000 },
  { partyCode: 'P0017', partyName: 'Vishal bhaiya', principal: 79950 },
  { partyCode: 'P0018', partyName: 'Chitransh', principal: 20000 },
  { partyCode: 'P0019', partyName: 'Papa', principal: 10000 },
];

export const OPENING_LIQUID = {
  CASH: 5000,
  AXIS: 1200,
  UCO: 2000,
};

export const INITIAL_FUTURE_MEMOS: FutureMemoRecord[] = [
  {
    memoId: 'MEMO-0001',
    type: 'FUTURE_DUE',
    party: 'Bittu',
    amount: 2700,
    dueDate: '2027-01-02',
    status: 'MEMO_ONLY',
    notes: 'Future due memo only. No accrual or posting on 2026-12-29 unless explicitly confirmed later.',
  },
  {
    memoId: 'MEMO-0002',
    type: 'OFF_LEDGER_CONTINGENT',
    party: 'Bittu 2 (Credit Card)',
    amount: 41000,
    billingDate: '2027-01-06',
    dueDate: '2027-01-20',
    status: 'MEMO_ONLY',
    notes: 'Off-ledger / contingent card spend. Bittu to pay by 2027-01-20. Excluded from active net position.',
  },
];

export function createInitialLedgerState(): LedgerState {
  const voucherId = 'V-20261229-0001';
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
      reference: 'OPENING-2026-12-29',
    });
  };

  for (const d of OPENING_DEBTORS) {
    pushLine('DEBTOR_PRIN', `${d.partyName} — Principal Receivable`, d.partyCode, d.principal, 0, d.principal, 0, 'Opening debtor principal');
  }
  for (const d of OPENING_DEBTORS) {
    if (d.confirmedInterest > 0) {
      pushLine('INT_REC', `${d.partyName} — Confirmed Interest Receivable`, d.partyCode, d.confirmedInterest, 0, 0, d.confirmedInterest, 'Opening confirmed pending interest');
    }
  }

  pushLine('CASH', 'Cash in Hand', '', OPENING_LIQUID.CASH, 0, 0, 0, 'Opening cash balance');
  pushLine('AXIS', 'Axis Bank', '', OPENING_LIQUID.AXIS, 0, 0, 0, 'Opening Axis Bank balance');
  pushLine('UCO', 'UCO Bank', '', OPENING_LIQUID.UCO, 0, 0, 0, 'Opening UCO Bank balance');

  for (const c of OPENING_CREDITORS) {
    pushLine('CREDITOR_PRIN', `${c.partyName} — Principal Payable`, c.partyCode, 0, c.principal, c.principal, 0, 'Opening creditor payable');
  }

  pushLine('OBE_EXCL', 'Opening Balance Equity (Excl. Interest)', '', 0, 133950, 0, 0, 'Balanced opening net position excl. interest (no P&L claim)');
  pushLine('OBE_INT', 'Opening Balance Equity (Confirmed Interest)', '', 0, 20500, 0, 20500, 'Balanced opening confirmed pending interest (Amit TBD excluded)');

  const openingVoucher: VoucherRecord = {
    voucherId,
    date: OPENING_DATE,
    time,
    promptId: 'PR-OPENING',
    mode: 'OPENING',
    partyCode: '',
    fromParty: '',
    toParty: '',
    totalAmount: 354400,
    principal: 525650,
    interest: 20500,
    expense: 0,
    source: '',
    destination: '',
    status: 'POSTED',
    aiRemark: 'Balanced opening balance dated 2026-12-29 against Opening Balance Equity.',
    userRemark: 'Amit chacha interest TBD (₹0 confirmed). Memos excluded.',
    netBefore: 0,
    netAfter: 154450,
    netChange: 154450,
    warning: '',
    reversedFlag: false,
    reversalOf: '',
    originalVoucherId: '',
    reference: 'OPENING-2026-12-29',
    idempotencyKey: 'OPENING-2026-12-29',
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
        timestamp: '2026-12-29T00:00:00.000Z',
        action: 'SETUP_OPENING_BALANCE',
        promptId: 'PR-OPENING',
        voucherId,
        user: 'system',
        details: JSON.stringify({
          debtorsPrincipal: 325700,
          confirmedInterest: 20500,
          cash: 5000,
          axis: 1200,
          uco: 2000,
          creditorsPrincipal: 199950,
          netExclInterest: 133950,
          netInclConfirmedInterest: 154450,
          totalDebits: 354400,
          totalCredits: 354400,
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
      dashboardRefreshedAt: '2026-12-29T00:00:00.000Z',
      openingDate: OPENING_DATE,
    },
    postedIdempotencyKeys: ['OPENING-2026-12-29'],
  };
}
