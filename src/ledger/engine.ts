import {
  CloseCountEntry,
  ComputedPartyBalance,
  DraftPreview,
  JournalLine,
  LedgerBalances,
  LedgerState,
  LiquidAccountCode,
  PartyRecord,
  ProposedLine,
  UnreconciledDiffRecord,
  VoucherDraft,
  VoucherRecord,
} from './types';
import { OPENING_DATE } from './seed';

export interface DateRange {
  from: string;
  to: string;
}

export type DateRangePreset = 'all' | 'today' | '7d' | '30d' | 'month';

function formatUtcIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDateRangePreset(preset: DateRangePreset, anchorDate: string): DateRange {
  if (preset === 'all') return { from: '', to: '' };
  const baseStr = /^\d{4}-\d{2}-\d{2}$/.test(anchorDate) ? anchorDate : OPENING_DATE;
  const [y, m, day] = baseStr.split('-').map(Number);
  const anchor = new Date(Date.UTC(y, m - 1, day));

  if (preset === 'today') {
    return { from: baseStr, to: baseStr };
  }
  if (preset === '7d') {
    const start = new Date(anchor.getTime());
    start.setUTCDate(start.getUTCDate() - 6);
    return { from: formatUtcIsoDate(start), to: baseStr };
  }
  if (preset === '30d') {
    const start = new Date(anchor.getTime());
    start.setUTCDate(start.getUTCDate() - 29);
    return { from: formatUtcIsoDate(start), to: baseStr };
  }
  // 'month'
  const startOfMonth = new Date(Date.UTC(y, m - 1, 1));
  return { from: formatUtcIsoDate(startOfMonth), to: baseStr };
}

export function filterByDateRange<T extends { date: string }>(items: T[], range: DateRange): T[] {
  const from = range.from?.trim() || '';
  const to = range.to?.trim() || '';
  if (!from && !to) return items;
  if (from && to && from > to) return [];
  return items.filter((item) => {
    const d = (item.date || '').slice(0, 10);
    if (!d) return false;
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  });
}

export function summarizeJournalRange(lines: JournalLine[]): {
  count: number;
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
} {
  let totalDebit = 0;
  let totalCredit = 0;
  for (const l of lines) {
    totalDebit = round2(totalDebit + l.debit);
    totalCredit = round2(totalCredit + l.credit);
  }
  return {
    count: lines.length,
    totalDebit,
    totalCredit,
    isBalanced: Math.abs(round2(totalDebit - totalCredit)) < 0.01,
  };
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (Math.abs(value) < 1e-12) return 0;
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  const str = abs.toString();
  const shifted =
    str.includes('e') || str.includes('E')
      ? Math.round(abs * 100 + 1e-10)
      : Math.round(Number(`${str}e+2`));
  const rounded = (sign * shifted) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatINR(value: number, showDecimals = false): string {
  const rounded = round2(value);
  const neg = rounded < 0;
  const abs = Math.abs(rounded);
  const hasPaise = showDecimals || Math.abs(abs - Math.round(abs)) > 0.001;
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0,
  });
  return `${neg ? '-₹' : '₹'}${formatted}`;
}

export function accountLabel(code: string): string {
  switch (code) {
    case 'CASH':
      return 'Cash in Hand';
    case 'AXIS':
      return 'Axis Bank';
    case 'UCO':
      return 'UCO Bank';
    default:
      return code;
  }
}

export function isLiquidAccount(code: string | null | undefined): code is LiquidAccountCode {
  return code === 'CASH' || code === 'AXIS' || code === 'UCO';
}

export function getLiquidLimit(code: LiquidAccountCode, state: LedgerState): number {
  if (code === 'CASH') return state.controls.cashLimit;
  if (code === 'AXIS') return state.controls.axisLimit;
  return state.controls.ucoLimit;
}

export function findPartyByCode(code: string | null | undefined, state: LedgerState): PartyRecord | undefined {
  if (!code) return undefined;
  return state.parties.find((p) => p.partyCode.toUpperCase() === code.toUpperCase());
}

export function computeBalances(state: LedgerState): LedgerBalances {
  let cash = 0;
  let axis = 0;
  let uco = 0;
  let debtorsPrincipal = 0;
  let creditorsPrincipal = 0;
  let confirmedInterestReceivable = 0;
  let interestPayable = 0;
  let interestIncome = 0;
  let interestExpense = 0;
  let totalExpenses = 0;
  let openingEquityExclInterest = 0;
  let openingEquityConfirmedInterest = 0;
  let totalJournalDebit = 0;
  let totalJournalCredit = 0;

  const partyStats = new Map<
    string,
    {
      principalReceivable: number;
      principalPayable: number;
      interestReceivable: number;
      interestPayable: number;
      lastActivity: string;
    }
  >();

  for (const p of state.parties) {
    partyStats.set(p.partyCode, {
      principalReceivable: 0,
      principalPayable: 0,
      interestReceivable: 0,
      interestPayable: 0,
      lastActivity: '',
    });
  }

  const expenseByCategory: Record<string, number> = {};

  for (const line of state.journal) {
    if (line.status !== 'POSTED') continue;
    totalJournalDebit = round2(totalJournalDebit + line.debit);
    totalJournalCredit = round2(totalJournalCredit + line.credit);

    const netDr = round2(line.debit - line.credit);
    const netCr = round2(line.credit - line.debit);

    if (line.accountCode === 'CASH') cash = round2(cash + netDr);
    else if (line.accountCode === 'AXIS') axis = round2(axis + netDr);
    else if (line.accountCode === 'UCO') uco = round2(uco + netDr);
    else if (line.accountCode === 'DEBTOR_PRIN') {
      debtorsPrincipal = round2(debtorsPrincipal + netDr);
      const st = partyStats.get(line.partyCode);
      if (st) {
        st.principalReceivable = round2(st.principalReceivable + netDr);
        if (line.date >= st.lastActivity) st.lastActivity = line.date;
      }
    } else if (line.accountCode === 'CREDITOR_PRIN') {
      creditorsPrincipal = round2(creditorsPrincipal + netCr);
      const st = partyStats.get(line.partyCode);
      if (st) {
        st.principalPayable = round2(st.principalPayable + netCr);
        if (line.date >= st.lastActivity) st.lastActivity = line.date;
      }
    } else if (line.accountCode === 'INT_REC') {
      confirmedInterestReceivable = round2(confirmedInterestReceivable + netDr);
      const st = partyStats.get(line.partyCode);
      if (st) {
        st.interestReceivable = round2(st.interestReceivable + netDr);
        if (line.date >= st.lastActivity) st.lastActivity = line.date;
      }
    } else if (line.accountCode === 'INT_PAY') {
      interestPayable = round2(interestPayable + netCr);
      const st = partyStats.get(line.partyCode);
      if (st) {
        st.interestPayable = round2(st.interestPayable + netCr);
        if (line.date >= st.lastActivity) st.lastActivity = line.date;
      }
    } else if (line.accountCode === 'INT_INC') {
      interestIncome = round2(interestIncome + netCr);
    } else if (line.accountCode === 'INT_EXP') {
      interestExpense = round2(interestExpense + netDr);
    } else if (line.accountCode === 'EXPENSE') {
      totalExpenses = round2(totalExpenses + netDr);
      const cat = line.accountName.replace(/^Expense\s*—\s*/i, '').trim() || 'Misc';
      expenseByCategory[cat] = round2((expenseByCategory[cat] || 0) + netDr);
    } else if (line.accountCode === 'OBE_EXCL') {
      openingEquityExclInterest = round2(openingEquityExclInterest + netCr);
    } else if (line.accountCode === 'OBE_INT') {
      openingEquityConfirmedInterest = round2(openingEquityConfirmedInterest + netCr);
    }
  }

  const totalLiquid = round2(cash + axis + uco);
  const netExclInterest = round2(debtorsPrincipal + totalLiquid - creditorsPrincipal);
  const netInclConfirmedInterest = round2(netExclInterest + confirmedInterestReceivable - interestPayable);

  const partyBalances: ComputedPartyBalance[] = state.parties.map((p) => {
    const st = partyStats.get(p.partyCode) ?? {
      principalReceivable: 0,
      principalPayable: 0,
      interestReceivable: 0,
      interestPayable: 0,
      lastActivity: '',
    };
    const netExposure = round2(
      st.principalReceivable + st.interestReceivable - st.principalPayable - st.interestPayable,
    );
    const derivedStatus: 'Active' | 'Settled' =
      Math.abs(st.principalReceivable) < 0.01 &&
      Math.abs(st.principalPayable) < 0.01 &&
      Math.abs(st.interestReceivable) < 0.01 &&
      Math.abs(st.interestPayable) < 0.01
        ? 'Settled'
        : 'Active';
    return {
      ...p,
      status: derivedStatus,
      principalReceivable: st.principalReceivable,
      principalPayable: st.principalPayable,
      interestReceivable: st.interestReceivable,
      interestPayable: st.interestPayable,
      netExposure,
      lastActivity: st.lastActivity || OPENING_DATE,
    };
  });

  const tbdInterestParties = state.parties.filter((p) => p.tbdInterest).map((p) => p.canonicalName);

  return {
    cash,
    axis,
    uco,
    totalLiquid,
    debtorsPrincipal,
    creditorsPrincipal,
    confirmedInterestReceivable,
    interestPayable,
    interestIncome,
    interestExpense,
    totalExpenses,
    openingEquityExclInterest,
    openingEquityConfirmedInterest,
    netExclInterest,
    netInclConfirmedInterest,
    tbdInterestParties,
    partyBalances,
    expenseByCategory,
    totalJournalDebit,
    totalJournalCredit,
    isBalanced: Math.abs(round2(totalJournalDebit - totalJournalCredit)) < 0.01,
  };
}

export function verifyOpeningBalance(state: LedgerState): {
  passed: boolean;
  checks: Array<{ label: string; expected: number | boolean; actual: number | boolean; ok: boolean }>;
} {
  const b = computeBalances(state);
  const openingLines = state.journal.filter((l) => l.voucherId === 'V-20270101-0001');
  const openDr = round2(openingLines.reduce((acc, l) => acc + l.debit, 0));
  const openCr = round2(openingLines.reduce((acc, l) => acc + l.credit, 0));

  const checks: Array<{ label: string; expected: number | boolean; actual: number | boolean; ok: boolean }> = [
    { label: 'Opening Voucher Balanced (DR === CR)', expected: true, actual: openDr === openCr, ok: openDr === openCr },
    { label: 'Opening Total Debits', expected: 470400, actual: openDr, ok: openDr === 470400 },
    { label: 'Opening Total Credits', expected: 470400, actual: openCr, ok: openCr === 470400 },
    { label: 'Debtors Principal', expected: 349700, actual: b.debtorsPrincipal, ok: b.debtorsPrincipal === 349700 },
    { label: 'Confirmed / Tracked Pending Interest', expected: 17000, actual: b.confirmedInterestReceivable, ok: b.confirmedInterestReceivable === 17000 },
    { label: 'Cash Opening', expected: 102500, actual: b.cash, ok: b.cash === 102500 },
    { label: 'Axis Opening', expected: 0, actual: b.axis, ok: b.axis === 0 },
    { label: 'UCO Opening', expected: 1200, actual: b.uco, ok: b.uco === 1200 },
    { label: 'Creditors Principal', expected: 312000, actual: b.creditorsPrincipal, ok: b.creditorsPrincipal === 312000 },
    { label: 'Net Position Excl. Interest', expected: 141400, actual: b.netExclInterest, ok: b.netExclInterest === 141400 },
    { label: 'Net Position Incl. Confirmed Interest', expected: 158400, actual: b.netInclConfirmedInterest, ok: b.netInclConfirmedInterest === 158400 },
    { label: 'Global Journal Balanced', expected: true, actual: b.isBalanced, ok: b.isBalanced },
  ];

  return { passed: checks.every((c) => c.ok), checks };
}

export function buildJournalLines(draft: VoucherDraft, state: LedgerState): { lines: ProposedLine[]; errors: string[] } {
  const errors: string[] = [];
  const lines: ProposedLine[] = [];

  if (!draft.mode) {
    return { lines, errors: ['Transaction mode is required.'] };
  }
  if (draft.mode === 'H' || draft.mode === 'CLOSE') {
    return { lines, errors };
  }

  const amount = round2(Number(draft.amount ?? 0));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { lines, errors: ['Amount must be a positive number (paise up to 2 decimals allowed).'] };
  }

  const remark = draft.remark?.trim() || `${draft.mode} entry ₹${amount}`;
  const party = findPartyByCode(draft.partyCode, state);
  const fromParty = findPartyByCode(draft.fromPartyCode, state);
  const toParty = findPartyByCode(draft.toPartyCode, state);
  const passSuffix = draft.passThrough?.narrationOnly
    ? ` (via ${draft.passThrough.intermediaryName} — narration only)`
    : '';

  if (draft.mode === 'R') {
    if (!isLiquidAccount(draft.source)) errors.push('Receiving account (Cash/Axis/UCO) is required.');
    if (!party) errors.push('Valid party is required for R (received) voucher.');
    if (!draft.splits.length) errors.push('At least one split (PRINCIPAL and/or INTEREST) is required.');

    if (errors.length) return { lines, errors };
    const splitSum = round2(draft.splits.reduce((s, x) => s + round2(Number(x.amount)), 0));
    if (Math.abs(splitSum - amount) > 0.009) {
      errors.push(`Split amounts (${formatINR(splitSum, true)}) do not equal voucher amount (${formatINR(amount, true)}).`);
      return { lines, errors };
    }

    lines.push({
      accountCode: draft.source!,
      accountName: accountLabel(draft.source!),
      partyCode: '',
      debit: amount,
      credit: 0,
      principal: 0,
      interest: 0,
      expense: 0,
      source: draft.source!,
      destination: '',
      remark: `${remark}${passSuffix}`,
    });

    for (const sp of draft.splits) {
      const spAmt = round2(Number(sp.amount));
      if (!Number.isFinite(spAmt) || spAmt <= 0) {
        errors.push('Every split line amount must be positive.');
        return { lines: [], errors };
      }
      if (sp.kind === 'PRINCIPAL') {
        lines.push({
          accountCode: 'DEBTOR_PRIN',
          accountName: `${party!.canonicalName} — Principal Receivable`,
          partyCode: party!.partyCode,
          debit: 0,
          credit: spAmt,
          principal: spAmt,
          interest: 0,
          expense: 0,
          source: draft.source!,
          destination: '',
          remark: `${remark}${passSuffix}`,
        });
      } else if (sp.kind === 'INTEREST') {
        const isAccrued = sp.interestTreatment === 'ACCRUED';
        lines.push({
          accountCode: isAccrued ? 'INT_REC' : 'INT_INC',
          accountName: isAccrued ? `${party!.canonicalName} — Confirmed Interest Receivable` : 'Interest Income',
          partyCode: party!.partyCode,
          debit: 0,
          credit: spAmt,
          principal: 0,
          interest: spAmt,
          expense: 0,
          source: draft.source!,
          destination: '',
          remark: `${remark}${isAccrued ? ' [Clear accrued]' : ' [Fresh income]'}`,
        });
      } else {
        errors.push(`Unsupported split kind "${sp.kind}" for mode R.`);
      }
    }
    return { lines, errors };
  }

  if (draft.mode === 'G') {
    if (!isLiquidAccount(draft.source)) errors.push('Source account (Cash/Axis/UCO) is required.');
    if (!party) errors.push('Valid party is required for G (given/loaned) voucher.');
    if (errors.length) return { lines, errors };

    lines.push(
      {
        accountCode: 'DEBTOR_PRIN',
        accountName: `${party!.canonicalName} — Principal Receivable`,
        partyCode: party!.partyCode,
        debit: amount,
        credit: 0,
        principal: amount,
        interest: 0,
        expense: 0,
        source: draft.source!,
        destination: '',
        remark: `${remark}${passSuffix}`,
      },
      {
        accountCode: draft.source!,
        accountName: accountLabel(draft.source!),
        partyCode: '',
        debit: 0,
        credit: amount,
        principal: 0,
        interest: 0,
        expense: 0,
        source: draft.source!,
        destination: '',
        remark: `${remark}${passSuffix}`,
      },
    );
    return { lines, errors };
  }

  if (draft.mode === 'P') {
    if (!isLiquidAccount(draft.source)) errors.push('Payment account (Cash/Axis/UCO) is required.');
    if (!party) errors.push('Valid creditor party is required for P (creditor paid) voucher.');
    if (errors.length) return { lines, errors };

    lines.push(
      {
        accountCode: 'CREDITOR_PRIN',
        accountName: `${party!.canonicalName} — Principal Payable`,
        partyCode: party!.partyCode,
        debit: amount,
        credit: 0,
        principal: amount,
        interest: 0,
        expense: 0,
        source: draft.source!,
        destination: '',
        remark: `${remark}${passSuffix}`,
      },
      {
        accountCode: draft.source!,
        accountName: accountLabel(draft.source!),
        partyCode: '',
        debit: 0,
        credit: amount,
        principal: 0,
        interest: 0,
        expense: 0,
        source: draft.source!,
        destination: '',
        remark: `${remark}${passSuffix}`,
      },
    );
    return { lines, errors };
  }

  if (draft.mode === 'B') {
    if (!isLiquidAccount(draft.source)) errors.push('Receiving account (Cash/Axis/UCO) is required.');
    if (!party) errors.push('Valid party is required for B (borrowing) voucher.');
    if (errors.length) return { lines, errors };

    lines.push(
      {
        accountCode: draft.source!,
        accountName: accountLabel(draft.source!),
        partyCode: '',
        debit: amount,
        credit: 0,
        principal: 0,
        interest: 0,
        expense: 0,
        source: draft.source!,
        destination: '',
        remark: `${remark}${passSuffix}`,
      },
      {
        accountCode: 'CREDITOR_PRIN',
        accountName: `${party!.canonicalName} — Principal Payable`,
        partyCode: party!.partyCode,
        debit: 0,
        credit: amount,
        principal: amount,
        interest: 0,
        expense: 0,
        source: draft.source!,
        destination: '',
        remark: `${remark}${passSuffix}`,
      },
    );
    return { lines, errors };
  }

  if (draft.mode === 'I') {
    const treatment = draft.splits[0]?.interestTreatment;
    const isAccrueNonCash = treatment === 'ACCRUE_EQUITY' || treatment === 'ACCRUE_INCOME';
    if (!isAccrueNonCash && !isLiquidAccount(draft.source)) {
      errors.push('Receiving account (Cash/Axis/UCO) is required.');
    }
    if (!party) errors.push('Valid party is required for I (interest) voucher.');
    if (
      treatment !== 'ACCRUED' &&
      treatment !== 'INCOME' &&
      treatment !== 'ACCRUE_EQUITY' &&
      treatment !== 'ACCRUE_INCOME'
    ) {
      errors.push('Interest treatment (ACCRUED, INCOME, ACCRUE_EQUITY, or ACCRUE_INCOME) must be explicitly selected.');
    }
    if (errors.length) return { lines, errors };

    if (isAccrueNonCash) {
      const toEquity = treatment === 'ACCRUE_EQUITY';
      lines.push(
        {
          accountCode: 'INT_REC',
          accountName: `${party!.canonicalName} — Confirmed Interest Receivable`,
          partyCode: party!.partyCode,
          debit: amount,
          credit: 0,
          principal: 0,
          interest: amount,
          expense: 0,
          source: '',
          destination: '',
          remark: `${remark}${toEquity ? ' [Confirm TBD interest via Opening Equity]' : ' [Confirm TBD interest as Income]'}`,
        },
        {
          accountCode: toEquity ? 'OBE_INT' : 'INT_INC',
          accountName: toEquity ? 'Opening Balance Equity (Confirmed Interest)' : 'Interest Income',
          partyCode: party!.partyCode,
          debit: 0,
          credit: amount,
          principal: 0,
          interest: amount,
          expense: 0,
          source: '',
          destination: '',
          remark: `${remark}${toEquity ? ' [Prior-period opening equity]' : ' [Fresh income]'}`,
        },
      );
      return { lines, errors };
    }

    const isAccrued = treatment === 'ACCRUED';
    lines.push(
      {
        accountCode: draft.source!,
        accountName: accountLabel(draft.source!),
        partyCode: '',
        debit: amount,
        credit: 0,
        principal: 0,
        interest: amount,
        expense: 0,
        source: draft.source!,
        destination: '',
        remark,
      },
      {
        accountCode: isAccrued ? 'INT_REC' : 'INT_INC',
        accountName: isAccrued ? `${party!.canonicalName} — Confirmed Interest Receivable` : 'Interest Income',
        partyCode: party!.partyCode,
        debit: 0,
        credit: amount,
        principal: 0,
        interest: amount,
        expense: 0,
        source: draft.source!,
        destination: '',
        remark: `${remark}${isAccrued ? ' [Clear accrued]' : ' [Fresh income]'}`,
      },
    );
    return { lines, errors };
  }

  if (draft.mode === 'IP') {
    const treatment = draft.splits[0]?.interestTreatment || 'EXPENSE_PAID';
    const isPaid = treatment !== 'EXPENSE_ACCRUED';
    if (isPaid && !isLiquidAccount(draft.source)) {
      errors.push('Payment account (Cash/Axis/UCO) is required for paid interest.');
    }
    if (!isPaid && !party) {
      errors.push('Party is required when accruing interest payable.');
    }
    if (errors.length) return { lines, errors };

    lines.push(
      {
        accountCode: 'INT_EXP',
        accountName: 'Interest Expense',
        partyCode: party?.partyCode || '',
        debit: amount,
        credit: 0,
        principal: 0,
        interest: amount,
        expense: amount,
        source: draft.source || '',
        destination: '',
        remark,
      },
      {
        accountCode: isPaid ? draft.source! : 'INT_PAY',
        accountName: isPaid ? accountLabel(draft.source!) : `${party!.canonicalName} — Interest Payable`,
        partyCode: isPaid ? '' : party!.partyCode,
        debit: 0,
        credit: amount,
        principal: 0,
        interest: amount,
        expense: 0,
        source: draft.source || '',
        destination: '',
        remark,
      },
    );
    return { lines, errors };
  }

  if (draft.mode === 'E') {
    const category = draft.splits[0]?.category?.trim();
    if (!category) errors.push('Expense category is required.');
    if (!isLiquidAccount(draft.source)) errors.push('Payment account (Cash/Axis/UCO) is required.');
    if (errors.length) return { lines, errors };

    lines.push(
      {
        accountCode: 'EXPENSE',
        accountName: `Expense — ${category}`,
        partyCode: party?.partyCode || '',
        debit: amount,
        credit: 0,
        principal: 0,
        interest: 0,
        expense: amount,
        source: draft.source!,
        destination: '',
        remark,
      },
      {
        accountCode: draft.source!,
        accountName: accountLabel(draft.source!),
        partyCode: '',
        debit: 0,
        credit: amount,
        principal: 0,
        interest: 0,
        expense: 0,
        source: draft.source!,
        destination: '',
        remark,
      },
    );
    return { lines, errors };
  }

  if (draft.mode === 'T') {
    if (!isLiquidAccount(draft.source) || !isLiquidAccount(draft.destination)) {
      errors.push('Transfer (T) requires both source and destination from Cash/Axis/UCO.');
    }
    if (draft.source && draft.destination && draft.source === draft.destination) {
      errors.push('Transfer source and destination must be different accounts.');
    }
    if (errors.length) return { lines, errors };

    lines.push(
      {
        accountCode: draft.destination!,
        accountName: accountLabel(draft.destination!),
        partyCode: '',
        debit: amount,
        credit: 0,
        principal: 0,
        interest: 0,
        expense: 0,
        source: draft.source!,
        destination: draft.destination!,
        remark,
      },
      {
        accountCode: draft.source!,
        accountName: accountLabel(draft.source!),
        partyCode: '',
        debit: 0,
        credit: amount,
        principal: 0,
        interest: 0,
        expense: 0,
        source: draft.source!,
        destination: draft.destination!,
        remark,
      },
    );
    return { lines, errors };
  }

  if (draft.mode === 'X') {
    if (!fromParty || !toParty) {
      errors.push('Party offset (X) requires both fromPartyCode and toPartyCode.');
    }
    if (fromParty && toParty && fromParty.partyCode === toParty.partyCode) {
      errors.push('Offset source and destination parties must differ.');
    }
    if (errors.length) return { lines, errors };

    const balances = computeBalances(state);
    const toBal = balances.partyBalances.find((p) => p.partyCode === toParty!.partyCode);
    const fromBal = balances.partyBalances.find((p) => p.partyCode === fromParty!.partyCode);
    const isReimbursement = /own money|reimburse/i.test(remark);
    const targetIsCreditor = Boolean(
      (toBal && toBal.principalPayable > 0 && toBal.principalReceivable === 0) ||
      (toBal && toBal.principalPayable === 0 && toBal.principalReceivable === 0 && toParty!.type === 'Creditor'),
    );
    const sourceIsCreditor = Boolean(
      isReimbursement ||
      (fromBal && fromBal.principalPayable > 0 && fromBal.principalReceivable === 0) ||
      (fromBal && fromBal.principalPayable === 0 && fromBal.principalReceivable === 0 && fromParty!.type === 'Creditor'),
    );

    lines.push(
      {
        accountCode: targetIsCreditor ? 'CREDITOR_PRIN' : 'DEBTOR_PRIN',
        accountName: `${toParty!.canonicalName} — ${targetIsCreditor ? 'Principal Payable' : 'Principal Receivable'}`,
        partyCode: toParty!.partyCode,
        debit: amount,
        credit: 0,
        principal: amount,
        interest: 0,
        expense: 0,
        source: '',
        destination: '',
        remark: `${remark} (offset — no cash/bank)`,
      },
      {
        accountCode: sourceIsCreditor ? 'CREDITOR_PRIN' : 'DEBTOR_PRIN',
        accountName: `${fromParty!.canonicalName} — ${sourceIsCreditor ? 'Principal Payable' : 'Principal Receivable'}`,
        partyCode: fromParty!.partyCode,
        debit: 0,
        credit: amount,
        principal: amount,
        interest: 0,
        expense: 0,
        source: '',
        destination: '',
        remark: `${remark} (offset — no cash/bank)`,
      },
    );
    return { lines, errors };
  }

  if (draft.mode === 'C') {
    if (!draft.originalVoucherId) {
      errors.push('Correction/reversal (C) requires Original Voucher ID.');
      return { lines, errors };
    }
    const orig = state.vouchers.find((v) => v.voucherId === draft.originalVoucherId);
    if (!orig) {
      errors.push(`Original voucher "${draft.originalVoucherId}" not found.`);
      return { lines, errors };
    }
    if (orig.reversedFlag) {
      errors.push(`Voucher "${draft.originalVoucherId}" has already been reversed.`);
      return { lines, errors };
    }
    const origLines = state.journal.filter((l) => l.voucherId === orig.voucherId);
    for (const l of origLines) {
      lines.push({
        accountCode: l.accountCode,
        accountName: l.accountName,
        partyCode: l.partyCode,
        debit: l.credit,
        credit: l.debit,
        principal: l.principal,
        interest: l.interest,
        expense: l.expense,
        source: l.source,
        destination: l.destination,
        remark: `Reversal of ${orig.voucherId}: ${remark}`,
      });
    }
    return { lines, errors };
  }

  return { lines, errors: [`Unsupported mode: ${draft.mode}`] };
}

export function previewDraft(draft: VoucherDraft, state: LedgerState): DraftPreview {
  const before = computeBalances(state);
  const liquidBefore: Record<LiquidAccountCode, number> = {
    CASH: before.cash,
    AXIS: before.axis,
    UCO: before.uco,
  };

  if (draft.mode === 'H' || draft.mode === 'CLOSE') {
    return {
      valid: true,
      errors: [],
      warnings:
        draft.mode === 'H'
          ? ['Held/pending transfer draft creates ZERO balance effect until finalized as Succeeded.']
          : [],
      blockedByLimit: false,
      requiresNetAck: false,
      requiresNegativeAck: false,
      lines: [],
      totalDebit: 0,
      totalCredit: 0,
      partyBefore: null,
      partyAfter: null,
      liquidBefore,
      liquidAfter: { ...liquidBefore },
      netExclBefore: before.netExclInterest,
      netExclAfter: before.netExclInterest,
      netInclBefore: before.netInclConfirmedInterest,
      netInclAfter: before.netInclConfirmedInterest,
      netChange: 0,
    };
  }

  const { lines, errors } = buildJournalLines(draft, state);
  const warnings: string[] = [];

  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
  if (lines.length > 0 && Math.abs(totalDebit - totalCredit) > 0.009) {
    errors.push(`Unbalanced voucher: DR ${formatINR(totalDebit, true)} vs CR ${formatINR(totalCredit, true)}.`);
  }

  // Simulate post-state via virtual journal
  const simState: LedgerState = {
    ...state,
    journal: [
      ...state.journal,
      ...lines.map((l, idx) => ({
        ...l,
        journalLineId: `SIM-${idx + 1}`,
        voucherId: 'SIM',
        date: draft.date || OPENING_DATE,
        time: '00:00:00',
        lineNo: idx + 1,
        status: 'POSTED' as const,
        reversalFlag: false,
        originalJournalLineId: '',
        reference: '',
      })),
    ],
  };

  const after = computeBalances(simState);
  const liquidAfter: Record<LiquidAccountCode, number> = {
    CASH: after.cash,
    AXIS: after.axis,
    UCO: after.uco,
  };

  let blockedByLimit = false;
  let requiresNegativeAck = false;

  (['CASH', 'AXIS', 'UCO'] as LiquidAccountCode[]).forEach((acct) => {
    const nxt = liquidAfter[acct];
    const prv = liquidBefore[acct];
    const limit = getLiquidLimit(acct, state);
    if (nxt < 0 && nxt < prv) {
      if (nxt < limit) {
        blockedByLimit = true;
        errors.push(
          `${accountLabel(acct)} would fall to ${formatINR(nxt)}, exceeding configured limit (${formatINR(limit)}). Posting blocked.`,
        );
      } else {
        requiresNegativeAck = true;
        warnings.push(
          `${accountLabel(acct)} goes negative: ${formatINR(prv)} → ${formatINR(nxt)} (within limit ${formatINR(limit)}). Explicit confirmation required.`,
        );
      }
    }
  });

  // Check accrued interest over-clearing
  if (draft.partyCode) {
    const pAfter = after.partyBalances.find((p) => p.partyCode === draft.partyCode);
    if (pAfter && pAfter.interestReceivable < -0.009) {
      warnings.push(
        `Confirmed pending interest for ${pAfter.canonicalName} goes negative (${formatINR(pAfter.interestReceivable)}). Verify whether excess is fresh Interest Income.`,
      );
    }
    if (draft.mode === 'R' && pAfter && pAfter.principalReceivable < -0.009) {
      warnings.push(
        `${pAfter.canonicalName} principal receivable becomes negative (${formatINR(pAfter.principalReceivable)}). This indicates excess received over principal owed.`,
      );
    }
  }

  const netChange = round2(after.netInclConfirmedInterest - before.netInclConfirmedInterest);
  let requiresNetAck = false;
  if (netChange < -0.009) {
    requiresNetAck = true;
    warnings.unshift(
      `Net position decreases by ${formatINR(Math.abs(netChange))} (${formatINR(before.netInclConfirmedInterest)} → ${formatINR(after.netInclConfirmedInterest)}). Reason: ${draft.remark || draft.mode}. Explicit confirmation required.`,
    );
  }

  const pBeforeRec = draft.partyCode ? before.partyBalances.find((p) => p.partyCode === draft.partyCode) : undefined;
  const pAfterRec = draft.partyCode ? after.partyBalances.find((p) => p.partyCode === draft.partyCode) : undefined;

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    blockedByLimit,
    requiresNetAck,
    requiresNegativeAck,
    lines,
    totalDebit,
    totalCredit,
    partyBefore: pBeforeRec
      ? {
          partyCode: pBeforeRec.partyCode,
          partyName: pBeforeRec.canonicalName,
          principalReceivable: pBeforeRec.principalReceivable,
          principalPayable: pBeforeRec.principalPayable,
          interestReceivable: pBeforeRec.interestReceivable,
        }
      : null,
    partyAfter: pAfterRec
      ? {
          partyCode: pAfterRec.partyCode,
          partyName: pAfterRec.canonicalName,
          principalReceivable: pAfterRec.principalReceivable,
          principalPayable: pAfterRec.principalPayable,
          interestReceivable: pAfterRec.interestReceivable,
        }
      : null,
    liquidBefore,
    liquidAfter,
    netExclBefore: before.netExclInterest,
    netExclAfter: after.netExclInterest,
    netInclBefore: before.netInclConfirmedInterest,
    netInclAfter: after.netInclConfirmedInterest,
    netChange,
  };
}

export function buildIdempotencyKey(draft: VoucherDraft, rawPrompt: string): string {
  const splitSig = (draft.splits || [])
    .map((s) => `${s.kind}:${round2(Number(s.amount))}:${s.interestTreatment || ''}:${s.category || ''}`)
    .join('|');
  return [
    draft.mode || '',
    draft.date || '',
    draft.partyCode || '',
    draft.fromPartyCode || '',
    draft.toPartyCode || '',
    round2(Number(draft.amount || 0)),
    draft.source || '',
    draft.destination || '',
    splitSig,
    draft.sourceMemoId || '',
    draft.resolveTbdPartyCode || '',
    (draft.draftId || rawPrompt || '').trim().toLowerCase().replace(/\s+/g, ' '),
  ].join('::');
}

export function postDraft(
  draft: VoucherDraft,
  state: LedgerState,
  options: {
    rawPrompt: string;
    user?: string;
    acknowledgeNetDecrease?: boolean;
    acknowledgeNegativeBalance?: boolean;
    bypassIdempotencyCheck?: boolean;
    idempotencyNonce?: string;
    nowIso?: string;
  },
): { ok: boolean; error?: string; state: LedgerState; voucherId?: string; transferId?: string; recResults?: string } {
  const nowIso = options.nowIso || new Date().toISOString();
  const time = nowIso.slice(11, 19);
  const user = options.user || 'owner';

  // Handle Pending / Held Transfer (H) — ZERO balance effect
  if (draft.mode === 'H') {
    const amount = round2(Number(draft.amount || 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, error: 'Held/pending transfer requires a positive amount.', state };
    }
    const nextTransferSeq = state.controls.lastTransferSeq + 1;
    const transferId = `PT-${String(nextTransferSeq).padStart(4, '0')}`;
    const party = findPartyByCode(draft.partyCode, state);
    const nextPromptSeq = state.controls.lastPromptSeq + 1;
    const promptId = `PR-${String(nextPromptSeq).padStart(5, '0')}`;

    const nextState: LedgerState = {
      ...state,
      pendingTransfers: [
        {
          transferId,
          date: draft.date || OPENING_DATE,
          source: draft.source,
          destination: draft.destination,
          amount,
          beneficiary: party?.canonicalName || draft.partyName || draft.destination || 'Unspecified',
          partyCode: draft.partyCode,
          mode: (draft.destination && draft.source ? 'T' : 'P') as 'R' | 'G' | 'P' | 'B' | 'T',
          status: 'PENDING',
          draftVoucherId: draft.draftId || transferId,
          finalVoucherId: '',
          remark: draft.remark || 'Held / pending transfer (zero balance effect)',
          rawPrompt: options.rawPrompt,
        },
        ...state.pendingTransfers,
      ],
      promptLog: [
        {
          promptId,
          timestamp: nowIso,
          rawPrompt: options.rawPrompt,
          parsedJson: JSON.stringify(draft),
          status: 'PENDING_TRANSFER',
          questions: '',
          answers: '',
          warnings: 'Zero balance effect until finalized.',
          confirmation: 'SAVED_AS_PENDING',
          result: transferId,
        },
        ...state.promptLog,
      ],
      auditLog: [
        {
          timestamp: nowIso,
          action: 'PENDING_TRANSFER_CREATED',
          promptId,
          voucherId: '',
          user,
          details: JSON.stringify({ transferId, amount, source: draft.source, destination: draft.destination }),
        },
        ...state.auditLog,
      ],
      controls: {
        ...state.controls,
        lastTransferSeq: nextTransferSeq,
        lastPromptSeq: nextPromptSeq,
        dashboardRefreshedAt: nowIso,
      },
    };

    return { ok: true, state: nextState, transferId };
  }

  // Handle Daily Close (CLOSE)
  if (draft.mode === 'CLOSE' && draft.closeCounts?.length) {
    for (const entry of draft.closeCounts) {
      if (!Number.isFinite(Number(entry.actual))) {
        return { ok: false, error: `Invalid closing count for ${entry.account}. Enter a finite number.`, state };
      }
    }
    let nextState = state;
    const summaries: string[] = [];
    for (const entry of draft.closeCounts) {
      const res = reconcileAccount(draft.date || OPENING_DATE, entry.account, Number(entry.actual), nextState, nowIso);
      nextState = res.state;
      summaries.push(`${entry.account}: ${res.status === 'RECONCILED' ? 'Reconciled' : `Unreconciled (${formatINR(res.difference)})`}`);
    }
    return { ok: true, state: nextState, recResults: summaries.join(' · ') };
  }

  const preview = previewDraft(draft, state);
  if (!preview.valid) {
    return { ok: false, error: preview.errors.join(' '), state };
  }
  if (preview.requiresNetAck && !options.acknowledgeNetDecrease) {
    return { ok: false, error: 'Explicit confirmation required for net-position decrease before posting.', state };
  }
  if (preview.requiresNegativeAck && !options.acknowledgeNegativeBalance) {
    return { ok: false, error: 'Explicit confirmation required for negative cash/bank balance within limit.', state };
  }

  const idempotencyKey = options.idempotencyNonce
    ? `${buildIdempotencyKey(draft, options.rawPrompt)}::${options.idempotencyNonce}`
    : buildIdempotencyKey(draft, options.rawPrompt);

  if (!options.bypassIdempotencyCheck && state.postedIdempotencyKeys.includes(idempotencyKey)) {
    return {
      ok: false,
      error: 'Duplicate post blocked: this exact entry has already been posted (idempotency guard).',
      state,
    };
  }

  const nextVoucherSeq = state.controls.lastVoucherSeq + 1;
  const nextPromptSeq = state.controls.lastPromptSeq + 1;
  const dateCompact = (draft.date || OPENING_DATE).replace(/-/g, '');
  const voucherId = `V-${dateCompact}-${String(nextVoucherSeq).padStart(4, '0')}`;
  const promptId = `PR-${String(nextPromptSeq).padStart(5, '0')}`;

  let nextJournalSeq = state.controls.lastJournalSeq;
  const newJournalLines: JournalLine[] = preview.lines.map((l, idx) => {
    nextJournalSeq += 1;
    return {
      journalLineId: `J-${String(nextJournalSeq).padStart(6, '0')}`,
      voucherId,
      date: draft.date || OPENING_DATE,
      time,
      lineNo: idx + 1,
      accountCode: l.accountCode,
      accountName: l.accountName,
      partyCode: l.partyCode,
      debit: l.debit,
      credit: l.credit,
      principal: l.principal,
      interest: l.interest,
      expense: l.expense,
      source: l.source,
      destination: l.destination,
      remark: l.remark,
      status: 'POSTED',
      reversalFlag: draft.mode === 'C',
      originalJournalLineId: '',
      reference: draft.reference || draft.originalVoucherId || '',
    };
  });

  const splitPrincipal = round2(
    (draft.splits || []).filter((s) => s.kind === 'PRINCIPAL').reduce((s, x) => s + Number(x.amount), 0),
  );
  const splitInterest = round2(
    (draft.splits || []).filter((s) => s.kind === 'INTEREST').reduce((s, x) => s + Number(x.amount), 0),
  );
  const splitExpense = round2(
    (draft.splits || []).filter((s) => s.kind === 'EXPENSE').reduce((s, x) => s + Number(x.amount), 0),
  );
  const hasSplits = (draft.splits || []).length > 0;
  const principalTotal =
    draft.mode === 'X'
      ? preview.totalDebit
      : hasSplits
        ? splitPrincipal
        : draft.mode === 'G' || draft.mode === 'P' || draft.mode === 'B' || draft.mode === 'R'
          ? preview.totalDebit
          : 0;
  const interestTotal = hasSplits
    ? splitInterest
    : draft.mode === 'I' || draft.mode === 'IP'
      ? preview.totalDebit
      : 0;
  const expenseTotal = hasSplits
    ? splitExpense
    : draft.mode === 'E'
      ? preview.totalDebit
      : 0;

  const party = findPartyByCode(draft.partyCode, state);
  const fromParty = findPartyByCode(draft.fromPartyCode, state);
  const toParty = findPartyByCode(draft.toPartyCode, state);

  const newVoucher: VoucherRecord = {
    voucherId,
    date: draft.date || OPENING_DATE,
    time,
    promptId,
    mode: draft.mode!,
    partyCode: party?.partyCode || '',
    fromParty: fromParty?.canonicalName || '',
    toParty: toParty?.canonicalName || '',
    totalAmount: preview.totalDebit,
    principal: principalTotal,
    interest: interestTotal,
    expense: expenseTotal,
    source: draft.source || '',
    destination: draft.destination || '',
    status: 'POSTED',
    aiRemark: draft.remark || '',
    userRemark: draft.remark || '',
    netBefore: preview.netInclBefore,
    netAfter: preview.netInclAfter,
    netChange: preview.netChange,
    warning: preview.warnings.join(' | '),
    reversedFlag: false,
    reversalOf: draft.mode === 'C' ? draft.originalVoucherId || '' : '',
    originalVoucherId: draft.originalVoucherId || '',
    reference: draft.reference || '',
    idempotencyKey,
  };

  // Mark original voucher non-destructively if this is a reversal
  const updatedVouchers =
    draft.mode === 'C' && draft.originalVoucherId
      ? state.vouchers.map((v) =>
          v.voucherId === draft.originalVoucherId ? { ...v, reversedFlag: true, status: 'REVERSED' as const } : v,
        )
      : state.vouchers;

  // Mark TBD interest resolved if draft explicitly resolves a party's TBD interest
  const updatedParties = draft.resolveTbdPartyCode
    ? state.parties.map((p) =>
        p.partyCode === draft.resolveTbdPartyCode
          ? {
              ...p,
              tbdInterest: false,
              alert: p.alert === 'Interest TBD' ? '' : p.alert,
              notes: p.notes
                ? `${p.notes} · TBD interest confirmed via ${voucherId}`
                : `TBD interest confirmed via ${voucherId}`,
            }
          : p,
      )
    : state.parties;

  // Mark promoted future memo as PROMOTED (linking voucherId) without deleting memo history
  const updatedMemos = draft.sourceMemoId
    ? state.futureMemos.map((m) =>
        m.memoId === draft.sourceMemoId
          ? { ...m, status: 'PROMOTED' as const, promotedVoucherId: voucherId }
          : m,
      )
    : state.futureMemos;

  const nextState: LedgerState = {
    ...state,
    parties: updatedParties,
    futureMemos: updatedMemos,
    vouchers: [...updatedVouchers, newVoucher],
    journal: [...state.journal, ...newJournalLines],
    promptLog: [
      {
        promptId,
        timestamp: nowIso,
        rawPrompt: options.rawPrompt,
        parsedJson: JSON.stringify(draft),
        status: 'POSTED',
        questions: '',
        answers: '',
        warnings: preview.warnings.join(' | '),
        confirmation: 'POST_CONFIRMED',
        result: voucherId,
      },
      ...state.promptLog,
    ],
    auditLog: [
      {
        timestamp: nowIso,
        action: draft.mode === 'C' ? 'VOUCHER_REVERSED' : 'VOUCHER_POSTED',
        promptId,
        voucherId,
        user,
        details: JSON.stringify({
          mode: draft.mode,
          totalDebit: preview.totalDebit,
          totalCredit: preview.totalCredit,
          netBefore: preview.netInclBefore,
          netAfter: preview.netInclAfter,
          netChange: preview.netChange,
          passThrough: draft.passThrough || null,
        }),
      },
      ...state.auditLog,
    ],
    controls: {
      ...state.controls,
      lastVoucherSeq: nextVoucherSeq,
      lastJournalSeq: nextJournalSeq,
      lastPromptSeq: nextPromptSeq,
      dashboardRefreshedAt: nowIso,
    },
    postedIdempotencyKeys: [...state.postedIdempotencyKeys, idempotencyKey],
  };

  return { ok: true, state: nextState, voucherId };
}

export function finalizePendingTransfer(
  transferId: string,
  outcome: 'SUCCEEDED' | 'FAILED',
  state: LedgerState,
  nowIso = new Date().toISOString(),
): { ok: boolean; error?: string; state: LedgerState; voucherId?: string } {
  const pt = state.pendingTransfers.find((t) => t.transferId === transferId);
  if (!pt) return { ok: false, error: 'Pending transfer not found.', state };
  if (pt.status !== 'PENDING') return { ok: false, error: `Transfer is already ${pt.status}.`, state };

  if (outcome === 'FAILED') {
    const nextState: LedgerState = {
      ...state,
      pendingTransfers: state.pendingTransfers.map((t) =>
        t.transferId === transferId ? { ...t, status: 'FAILED' as const } : t,
      ),
      auditLog: [
        {
          timestamp: nowIso,
          action: 'PENDING_TRANSFER_FAILED',
          promptId: '',
          voucherId: '',
          user: 'owner',
          details: JSON.stringify({ transferId, amount: pt.amount, note: 'Closed with zero balance effect.' }),
        },
        ...state.auditLog,
      ],
      controls: { ...state.controls, dashboardRefreshedAt: nowIso },
    };
    return { ok: true, state: nextState };
  }

  // Finalize as SUCCEEDED -> post real voucher
  const draft: VoucherDraft = {
    draftId: `${pt.transferId}-FINAL`,
    mode: pt.source && pt.destination ? 'T' : pt.partyCode ? 'P' : 'G',
    date: pt.date,
    partyCode: pt.partyCode,
    partyName: pt.beneficiary,
    fromPartyCode: null,
    toPartyCode: null,
    amount: pt.amount,
    source: pt.source || 'CASH',
    destination: pt.destination,
    splits: [
      {
        kind: pt.source && pt.destination ? 'TRANSFER' : 'PRINCIPAL',
        amount: pt.amount,
      },
    ],
    remark: `Finalized pending transfer ${pt.transferId}: ${pt.remark}`,
    voucherModes: [pt.source && pt.destination ? 'T' : 'P'],
    passThrough: null,
    reference: pt.transferId,
    originalVoucherId: null,
    closeCounts: null,
    netPositionWarning: null,
    missingFields: [],
  };

  const posted = postDraft(draft, state, {
    rawPrompt: `Finalize ${pt.transferId}: ${pt.rawPrompt}`,
    acknowledgeNetDecrease: true,
    acknowledgeNegativeBalance: true,
    nowIso,
  });

  if (!posted.ok) return { ok: false, error: posted.error, state };

  return {
    ok: true,
    voucherId: posted.voucherId,
    state: {
      ...posted.state,
      pendingTransfers: posted.state.pendingTransfers.map((t) =>
        t.transferId === transferId
          ? { ...t, status: 'SUCCEEDED' as const, finalVoucherId: posted.voucherId || '' }
          : t,
      ),
    },
  };
}

export function reverseVoucher(
  originalVoucherId: string,
  reason: string,
  state: LedgerState,
  nowIso = new Date().toISOString(),
): { ok: boolean; error?: string; state: LedgerState; reversalVoucherId?: string } {
  if (!reason.trim()) return { ok: false, error: 'Reason is required for reversal.', state };
  const orig = state.vouchers.find((v) => v.voucherId === originalVoucherId);
  if (!orig) return { ok: false, error: 'Original voucher not found.', state };
  if (orig.mode === 'OPENING') return { ok: false, error: 'Opening balance voucher cannot be reversed directly.', state };
  if (orig.reversedFlag) return { ok: false, error: 'This voucher is already reversed.', state };

  const draft: VoucherDraft = {
    draftId: `REV-${originalVoucherId}`,
    mode: 'C',
    date: nowIso.slice(0, 10),
    partyCode: orig.partyCode || null,
    partyName: null,
    fromPartyCode: null,
    toPartyCode: null,
    amount: orig.totalAmount,
    source: isLiquidAccount(orig.source) ? orig.source : null,
    destination: isLiquidAccount(orig.destination) ? orig.destination : null,
    splits: [{ kind: 'REVERSAL', amount: orig.totalAmount }],
    remark: reason.trim(),
    voucherModes: ['C'],
    passThrough: null,
    reference: originalVoucherId,
    originalVoucherId,
    closeCounts: null,
    netPositionWarning: null,
    missingFields: [],
  };

  const res = postDraft(draft, state, {
    rawPrompt: `Reversal of ${originalVoucherId}: ${reason}`,
    acknowledgeNetDecrease: true,
    acknowledgeNegativeBalance: true,
    nowIso,
  });

  if (!res.ok) return { ok: false, error: res.error, state };

  const nextCorrectionSeq = res.state.controls.lastCorrectionSeq + 1;
  const correctionId = `COR-${String(nextCorrectionSeq).padStart(4, '0')}`;

  return {
    ok: true,
    reversalVoucherId: res.voucherId,
    state: {
      ...res.state,
      corrections: [
        {
          correctionId,
          originalVoucherId,
          reversalVoucherId: res.voucherId || '',
          newVoucherId: '',
          reason: reason.trim(),
          timestamp: nowIso,
          user: 'owner',
        },
        ...res.state.corrections,
      ],
      controls: {
        ...res.state.controls,
        lastCorrectionSeq: nextCorrectionSeq,
      },
    },
  };
}

export function reconcileAccount(
  date: string,
  account: LiquidAccountCode,
  actualCount: number,
  state: LedgerState,
  nowIso = new Date().toISOString(),
): { status: 'RECONCILED' | 'UNRECONCILED'; difference: number; state: LedgerState; diffId?: string } {
  if (!Number.isFinite(actualCount)) {
    throw new Error(`Invalid actual closing count for ${account}: must be a finite number.`);
  }
  const balances = computeBalances(state);
  const calculated = account === 'CASH' ? balances.cash : account === 'AXIS' ? balances.axis : balances.uco;
  const actual = round2(actualCount);
  const difference = round2(actual - calculated);
  const matched = Math.abs(difference) < 0.01;

  const nextRecSeq = state.controls.lastRecSeq + 1;
  const recId = `REC-${String(nextRecSeq).padStart(4, '0')}`;
  let nextDiffSeq = state.controls.lastDiffSeq;
  let diffId: string | undefined;

  const newUnreconciled: UnreconciledDiffRecord[] = [...state.unreconciled];
  if (!matched) {
    nextDiffSeq += 1;
    diffId = `DIFF-${String(nextDiffSeq).padStart(4, '0')}`;
    newUnreconciled.unshift({
      diffId,
      date,
      account,
      calculated,
      actual,
      difference,
      status: 'UNRESOLVED',
      reason: 'Awaiting source confirmation (no silent adjustment posted)',
      linkedVoucherId: '',
      notes: `Short/Excess of ${formatINR(difference)} on ${account}`,
    });
  }

  const nextState: LedgerState = {
    ...state,
    reconciliations: [
      {
        recId,
        date,
        account,
        calculatedClosing: calculated,
        actualClosing: actual,
        difference,
        status: matched ? 'RECONCILED' : 'UNRECONCILED',
        resolutionType: matched ? 'Exact Match' : 'Pending Resolution',
        linkedVoucherId: '',
        remark: matched ? 'Actual equals calculated closing from posted Journal' : `Difference draft ${diffId} created`,
      },
      ...state.reconciliations,
    ],
    unreconciled: newUnreconciled,
    auditLog: [
      {
        timestamp: nowIso,
        action: matched ? 'DAILY_CLOSE_RECONCILED' : 'DAILY_CLOSE_UNRECONCILED_DRAFT',
        promptId: '',
        voucherId: '',
        user: 'owner',
        details: JSON.stringify({ account, calculated, actual, difference, diffId: diffId || null }),
      },
      ...state.auditLog,
    ],
    controls: {
      ...state.controls,
      lastRecSeq: nextRecSeq,
      lastDiffSeq: nextDiffSeq,
      lastReconcileDate: date,
      dashboardRefreshedAt: nowIso,
    },
  };

  return { status: matched ? 'RECONCILED' : 'UNRECONCILED', difference, state: nextState, diffId };
}

export function resolveUnreconciledDiff(
  diffId: string,
  reason: string,
  linkedVoucherId: string,
  state: LedgerState,
  nowIso = new Date().toISOString(),
): LedgerState {
  return {
    ...state,
    unreconciled: state.unreconciled.map((d) =>
      d.diffId === diffId
        ? {
            ...d,
            status: 'RESOLVED' as const,
            reason,
            linkedVoucherId: linkedVoucherId.trim(),
            notes: `${d.notes} · Resolved: ${reason}`,
          }
        : d,
    ),
    auditLog: [
      {
        timestamp: nowIso,
        action: 'UNRECONCILED_RESOLVED',
        promptId: '',
        voucherId: linkedVoucherId.trim(),
        user: 'owner',
        details: JSON.stringify({ diffId, reason, linkedVoucherId }),
      },
      ...state.auditLog,
    ],
    controls: { ...state.controls, dashboardRefreshedAt: nowIso },
  };
}

export function addParty(
  input: {
    mnemonic: string;
    canonicalName: string;
    aliases?: string;
    phone?: string;
    type: 'Debtor' | 'Creditor' | 'Both';
    notes?: string;
    interestRateMonthly?: number | null;
    dueDay?: number | null;
  },
  state: LedgerState,
): { ok: boolean; error?: string; state: LedgerState; party?: PartyRecord } {
  const name = input.canonicalName.trim();
  const mnemonic = input.mnemonic.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const phone = (input.phone || '').trim();

  if (!name) return { ok: false, error: 'Canonical name is required.', state };
  if (!mnemonic) return { ok: false, error: 'Short mnemonic is required.', state };

  if (state.parties.some((p) => p.canonicalName.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: `A party named "${name}" already exists.`, state };
  }
  if (state.parties.some((p) => p.mnemonic.toUpperCase() === mnemonic)) {
    return { ok: false, error: `Mnemonic "${mnemonic}" is already in use.`, state };
  }
  if (phone && state.parties.some((p) => p.phone && p.phone === phone)) {
    return { ok: false, error: `Phone "${phone}" is already registered to another party.`, state };
  }

  let interestRateMonthly: number | null = null;
  if (input.interestRateMonthly !== undefined && input.interestRateMonthly !== null) {
    const rate = Number(input.interestRateMonthly);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      return { ok: false, error: 'Monthly interest rate must be between 0% and 100%.', state };
    }
    interestRateMonthly = round2(rate);
  }

  let dueDay: number | null = null;
  if (input.dueDay !== undefined && input.dueDay !== null) {
    const day = Math.trunc(Number(input.dueDay));
    if (!Number.isFinite(day) || day < 1 || day > 31) {
      return { ok: false, error: 'Due day must be between 1 and 31.', state };
    }
    dueDay = day;
  }

  const maxCode = state.parties.reduce((max, p) => {
    const n = Number(p.partyCode.replace(/^P/, ''));
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
  const partyCode = `P${String(maxCode + 1).padStart(4, '0')}`;
  const aliasList = (input.aliases || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (!aliasList.includes(name.toLowerCase())) aliasList.push(name.toLowerCase());

  const party: PartyRecord = {
    partyCode,
    mnemonic,
    canonicalName: name,
    aliases: aliasList,
    phone,
    type: input.type,
    status: 'Settled',
    alert: '',
    tbdInterest: false,
    notes: input.notes?.trim() || '',
    interestRateMonthly,
    dueDay,
  };

  return {
    ok: true,
    party,
    state: {
      ...state,
      parties: [...state.parties, party],
      auditLog: [
        {
          timestamp: new Date().toISOString(),
          action: 'PARTY_CREATED',
          promptId: '',
          voucherId: '',
          user: 'owner',
          details: JSON.stringify({ partyCode, canonicalName: name, type: input.type }),
        },
        ...state.auditLog,
      ],
    },
  };
}

export function updateParty(
  partyCode: string,
  input: {
    mnemonic: string;
    canonicalName: string;
    aliases?: string;
    phone?: string;
    type: 'Debtor' | 'Creditor' | 'Both';
    notes?: string;
    interestRateMonthly?: number | null;
    dueDay?: number | null;
  },
  state: LedgerState,
): { ok: boolean; error?: string; state: LedgerState; party?: PartyRecord } {
  const existing = state.parties.find((p) => p.partyCode === partyCode);
  if (!existing) {
    return { ok: false, error: `Party "${partyCode}" not found.`, state };
  }

  const name = input.canonicalName.trim();
  const mnemonic = input.mnemonic.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const phone = (input.phone || '').trim();

  if (!name) return { ok: false, error: 'Canonical name is required.', state };
  if (!mnemonic) return { ok: false, error: 'Short mnemonic is required.', state };

  if (state.parties.some((p) => p.partyCode !== partyCode && p.canonicalName.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: `A party named "${name}" already exists.`, state };
  }
  if (state.parties.some((p) => p.partyCode !== partyCode && p.mnemonic.toUpperCase() === mnemonic)) {
    return { ok: false, error: `Mnemonic "${mnemonic}" is already in use.`, state };
  }
  if (phone && state.parties.some((p) => p.partyCode !== partyCode && p.phone && p.phone === phone)) {
    return { ok: false, error: `Phone "${phone}" is already registered to another party.`, state };
  }

  let interestRateMonthly: number | null = null;
  if (input.interestRateMonthly !== undefined && input.interestRateMonthly !== null) {
    const rate = Number(input.interestRateMonthly);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      return { ok: false, error: 'Monthly interest rate must be between 0% and 100%.', state };
    }
    interestRateMonthly = round2(rate);
  }

  let dueDay: number | null = null;
  if (input.dueDay !== undefined && input.dueDay !== null) {
    const day = Math.trunc(Number(input.dueDay));
    if (!Number.isFinite(day) || day < 1 || day > 31) {
      return { ok: false, error: 'Due day must be between 1 and 31.', state };
    }
    dueDay = day;
  }

  const aliasList = Array.from(
    new Set(
      (input.aliases || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .concat(name.toLowerCase()),
    ),
  );

  const updated: PartyRecord = {
    ...existing,
    mnemonic,
    canonicalName: name,
    aliases: aliasList,
    phone,
    type: input.type,
    notes: input.notes?.trim() ?? existing.notes,
    interestRateMonthly,
    dueDay,
  };

  return {
    ok: true,
    party: updated,
    state: {
      ...state,
      parties: state.parties.map((p) => (p.partyCode === partyCode ? updated : p)),
      auditLog: [
        {
          timestamp: new Date().toISOString(),
          action: 'PARTY_UPDATED',
          promptId: '',
          voucherId: '',
          user: 'owner',
          details: JSON.stringify({
            partyCode,
            canonicalName: name,
            mnemonic,
            phone,
            type: input.type,
            interestRateMonthly,
            dueDay,
          }),
        },
        ...state.auditLog,
      ],
    },
  };
}

export function updateControls(
  input: {
    cashLimit: number;
    axisLimit: number;
    ucoLimit: number;
    dailyCloseRequired: boolean;
  },
  state: LedgerState,
): { ok: boolean; error?: string; state: LedgerState } {
  const cashLimit = round2(Number(input.cashLimit));
  const axisLimit = round2(Number(input.axisLimit));
  const ucoLimit = round2(Number(input.ucoLimit));

  if (![cashLimit, axisLimit, ucoLimit].every((v) => Number.isFinite(v))) {
    return { ok: false, error: 'All account limits must be valid numbers.', state };
  }
  if (cashLimit > 0 || axisLimit > 0 || ucoLimit > 0) {
    return { ok: false, error: 'Negative balance limits must be ₹0 or negative (e.g. -5000).', state };
  }

  return {
    ok: true,
    state: {
      ...state,
      controls: {
        ...state.controls,
        cashLimit,
        axisLimit,
        ucoLimit,
        dailyCloseRequired: Boolean(input.dailyCloseRequired),
      },
      auditLog: [
        {
          timestamp: new Date().toISOString(),
          action: 'CONTROLS_UPDATED',
          promptId: '',
          voucherId: '',
          user: 'owner',
          details: JSON.stringify({
            cashLimit,
            axisLimit,
            ucoLimit,
            dailyCloseRequired: Boolean(input.dailyCloseRequired),
          }),
        },
        ...state.auditLog,
      ],
    },
  };
}

export function updateCategories(
  categories: string[],
  state: LedgerState,
): { ok: boolean; error?: string; state: LedgerState } {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of categories) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
  }
  if (cleaned.length === 0) {
    return { ok: false, error: 'Keep at least one expense category.', state };
  }

  return {
    ok: true,
    state: {
      ...state,
      categories: cleaned,
      auditLog: [
        {
          timestamp: new Date().toISOString(),
          action: 'CATEGORIES_UPDATED',
          promptId: '',
          voucherId: '',
          user: 'owner',
          details: JSON.stringify({ count: cleaned.length, categories: cleaned }),
        },
        ...state.auditLog,
      ],
    },
  };
}

export function exportSheetCsv(rows: Array<Record<string, unknown>>): string {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
}

export function buildCloseSummaryCounts(
  entries: Array<{ account: LiquidAccountCode; actual: number }>,
  state: LedgerState,
): CloseCountEntry[] {
  const b = computeBalances(state);
  return entries.map((e) => {
    const calculated = e.account === 'CASH' ? b.cash : e.account === 'AXIS' ? b.axis : b.uco;
    return {
      account: e.account,
      calculated,
      actual: round2(e.actual),
      difference: round2(e.actual - calculated),
    };
  });
}
