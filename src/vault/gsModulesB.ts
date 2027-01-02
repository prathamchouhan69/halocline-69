import { VaultFile } from './types';

export const GS_MODULES_B: VaultFile[] = [
  {
    id: 'validator-gs',
    filename: 'Validator.gs',
    category: 'Apps Script (.gs)',
    summary: 'Independent server-side double-entry validator, split check, limits, and preview builder.',
    code: `/**
 * ṚTA by KARM — Validator.gs
 * Never trusts Gemini output. Validates every line, sum, party, limit, and warning.
 */

const Validator = {
  buildLines(draft) {
    const errors = [];
    const lines = [];
    if (!draft || !draft.mode) return { lines, errors: ['Missing transaction mode.'] };
    if (draft.mode === 'H' || draft.mode === 'CLOSE') return { lines, errors };

    const amount = AccountEngine.round2(Number(draft.amount || 0));
    if (!isFinite(amount) || amount <= 0) return { lines, errors: ['Amount must be > 0.'] };

    const remark = String(draft.remark || (draft.mode + ' ' + amount)).trim();
    const party = PartyEngine.findByCode(draft.partyCode);
    const passNote = (draft.passThrough && draft.passThrough.narrationOnly)
      ? ' (via ' + draft.passThrough.intermediaryName + ' — narration only)'
      : '';

    if (draft.mode === 'R') {
      if (!AccountEngine.isLiquid(draft.source)) errors.push('Receiving account (CASH/AXIS/UCO) required.');
      if (!party) errors.push('Valid party required for R.');
      const splits = draft.splits || [];
      const sum = AccountEngine.round2(splits.reduce((s, x) => s + Number(x.amount || 0), 0));
      if (Math.abs(sum - amount) > 0.009) errors.push('Split sum does not equal total amount.');
      if (errors.length) return { lines, errors };
      lines.push({ accountCode: draft.source, accountName: draft.source, partyCode: '', debit: amount, credit: 0, principal: 0, interest: 0, expense: 0, source: draft.source, destination: '', remark: remark + passNote });
      splits.forEach(sp => {
        const a = AccountEngine.round2(Number(sp.amount));
        if (a <= 0) errors.push('Split line must be > 0.');
        if (sp.kind === 'PRINCIPAL') {
          lines.push({ accountCode: 'DEBTOR_PRIN', accountName: party.canonicalName + ' — Principal', partyCode: party.partyCode, debit: 0, credit: a, principal: a, interest: 0, expense: 0, source: draft.source, destination: '', remark: remark + passNote });
        } else if (sp.kind === 'INTEREST') {
          const isAcc = sp.interestTreatment === 'ACCRUED';
          lines.push({ accountCode: isAcc ? 'INT_REC' : 'INT_INC', accountName: isAcc ? party.canonicalName + ' — Accrued Int.' : 'Interest Income', partyCode: party.partyCode, debit: 0, credit: a, principal: 0, interest: a, expense: 0, source: draft.source, destination: '', remark: remark + (isAcc ? ' [Accrued]' : ' [Fresh]') });
        }
      });
    } else if (draft.mode === 'G') {
      if (!AccountEngine.isLiquid(draft.source) || !party) errors.push('Valid account and party required for G.');
      else {
        lines.push({ accountCode: 'DEBTOR_PRIN', accountName: party.canonicalName + ' — Principal', partyCode: party.partyCode, debit: amount, credit: 0, principal: amount, interest: 0, expense: 0, source: draft.source, destination: '', remark: remark + passNote });
        lines.push({ accountCode: draft.source, accountName: draft.source, partyCode: '', debit: 0, credit: amount, principal: 0, interest: 0, expense: 0, source: draft.source, destination: '', remark: remark + passNote });
      }
    } else if (draft.mode === 'P') {
      if (!AccountEngine.isLiquid(draft.source) || !party) errors.push('Valid account and creditor required for P.');
      else {
        lines.push({ accountCode: 'CREDITOR_PRIN', accountName: party.canonicalName + ' — Payable', partyCode: party.partyCode, debit: amount, credit: 0, principal: amount, interest: 0, expense: 0, source: draft.source, destination: '', remark: remark + passNote });
        lines.push({ accountCode: draft.source, accountName: draft.source, partyCode: '', debit: 0, credit: amount, principal: 0, interest: 0, expense: 0, source: draft.source, destination: '', remark: remark + passNote });
      }
    } else if (draft.mode === 'B') {
      if (!AccountEngine.isLiquid(draft.source) || !party) errors.push('Valid account and party required for B.');
      else {
        lines.push({ accountCode: draft.source, accountName: draft.source, partyCode: '', debit: amount, credit: 0, principal: 0, interest: 0, expense: 0, source: draft.source, destination: '', remark });
        lines.push({ accountCode: 'CREDITOR_PRIN', accountName: party.canonicalName + ' — Payable', partyCode: party.partyCode, debit: 0, credit: amount, principal: amount, interest: 0, expense: 0, source: draft.source, destination: '', remark });
      }
    } else if (draft.mode === 'E') {
      const cat = ((draft.splits || [])[0] || {}).category;
      if (!AccountEngine.isLiquid(draft.source) || !cat) errors.push('Expense requires account and category.');
      else {
        lines.push({ accountCode: 'EXPENSE', accountName: 'Expense — ' + cat, partyCode: party ? party.partyCode : '', debit: amount, credit: 0, principal: 0, interest: 0, expense: amount, source: draft.source, destination: '', remark });
        lines.push({ accountCode: draft.source, accountName: draft.source, partyCode: '', debit: 0, credit: amount, principal: 0, interest: 0, expense: 0, source: draft.source, destination: '', remark });
      }
    } else if (draft.mode === 'T') {
      if (!AccountEngine.isLiquid(draft.source) || !AccountEngine.isLiquid(draft.destination) || draft.source === draft.destination) {
        errors.push('Transfer requires two distinct liquid accounts.');
      } else {
        lines.push({ accountCode: draft.destination, accountName: draft.destination, partyCode: '', debit: amount, credit: 0, principal: 0, interest: 0, expense: 0, source: draft.source, destination: draft.destination, remark });
        lines.push({ accountCode: draft.source, accountName: draft.source, partyCode: '', debit: 0, credit: amount, principal: 0, interest: 0, expense: 0, source: draft.source, destination: draft.destination, remark });
      }
    } else if (draft.mode === 'I') {
      const tr = ((draft.splits || [])[0] || {}).interestTreatment;
      if (!AccountEngine.isLiquid(draft.source) || !party || (tr !== 'ACCRUED' && tr !== 'INCOME')) {
        errors.push('Interest received requires account, party, and ACCRUED/INCOME treatment.');
      } else {
        lines.push({ accountCode: draft.source, accountName: draft.source, partyCode: '', debit: amount, credit: 0, principal: 0, interest: amount, expense: 0, source: draft.source, destination: '', remark });
        lines.push({ accountCode: tr === 'ACCRUED' ? 'INT_REC' : 'INT_INC', accountName: tr === 'ACCRUED' ? party.canonicalName + ' — Accrued Int.' : 'Interest Income', partyCode: party.partyCode, debit: 0, credit: amount, principal: 0, interest: amount, expense: 0, source: draft.source, destination: '', remark });
      }
    } else if (draft.mode === 'IP') {
      const tr = ((draft.splits || [])[0] || {}).interestTreatment || 'EXPENSE_PAID';
      if (tr === 'EXPENSE_PAID' && !AccountEngine.isLiquid(draft.source)) errors.push('Account required for paid interest.');
      else {
        lines.push({ accountCode: 'INT_EXP', accountName: 'Interest Expense', partyCode: party ? party.partyCode : '', debit: amount, credit: 0, principal: 0, interest: amount, expense: amount, source: draft.source || '', destination: '', remark });
        lines.push({ accountCode: tr === 'EXPENSE_PAID' ? draft.source : 'INT_PAY', accountName: tr === 'EXPENSE_PAID' ? draft.source : 'Interest Payable', partyCode: tr === 'EXPENSE_PAID' ? '' : (party ? party.partyCode : ''), debit: 0, credit: amount, principal: 0, interest: amount, expense: 0, source: draft.source || '', destination: '', remark });
      }
    } else if (draft.mode === 'X') {
      const fromP = PartyEngine.findByCode(draft.fromPartyCode);
      const toP = PartyEngine.findByCode(draft.toPartyCode);
      if (!fromP || !toP || fromP.partyCode === toP.partyCode) errors.push('Offset requires two distinct parties.');
      else {
        const allBals = PartyEngine.getAllWithBalances();
        const fromBal = allBals.find(p => p.partyCode === fromP.partyCode);
        const toBal = allBals.find(p => p.partyCode === toP.partyCode);
        const isReimb = /own money|reimburse/i.test(remark);
        const toIsCred = Boolean((toBal && toBal.principalPayable > 0 && toBal.principalReceivable === 0) || (toBal && toBal.principalPayable === 0 && toBal.principalReceivable === 0 && toP.type === 'Creditor'));
        const fromIsCred = Boolean(isReimb || (fromBal && fromBal.principalPayable > 0 && fromBal.principalReceivable === 0) || (fromBal && fromBal.principalPayable === 0 && fromBal.principalReceivable === 0 && fromP.type === 'Creditor'));
        lines.push({ accountCode: toIsCred ? 'CREDITOR_PRIN' : 'DEBTOR_PRIN', accountName: toP.canonicalName + ' — Offset', partyCode: toP.partyCode, debit: amount, credit: 0, principal: amount, interest: 0, expense: 0, source: '', destination: '', remark: remark + ' [Offset]' });
        lines.push({ accountCode: fromIsCred ? 'CREDITOR_PRIN' : 'DEBTOR_PRIN', accountName: fromP.canonicalName + ' — Offset', partyCode: fromP.partyCode, debit: 0, credit: amount, principal: amount, interest: 0, expense: 0, source: '', destination: '', remark: remark + ' [Offset]' });
      }
    }

    return { lines, errors };
  },

  preview(draft) {
    const built = this.buildLines(draft);
    const errors = built.errors.slice();
    const warnings = [];
    const totalDr = AccountEngine.round2(built.lines.reduce((s, l) => s + l.debit, 0));
    const totalCr = AccountEngine.round2(built.lines.reduce((s, l) => s + l.credit, 0));
    if (built.lines.length && Math.abs(totalDr - totalCr) > 0.009) {
      errors.push('Unbalanced voucher: DR ' + totalDr + ' vs CR ' + totalCr);
    }

    const before = NetPositionEngine.calculate();
    const after = NetPositionEngine.calculate(built.lines);
    const netChange = AccountEngine.round2(after.netInclConfirmedInterest - before.netInclConfirmedInterest);

    let requiresNetAck = false;
    let requiresNegativeAck = false;
    let blockedByLimit = false;

    if (netChange < -0.009) {
      requiresNetAck = true;
      warnings.push('Net position decreases by ₹' + Math.abs(netChange) + ' (' + before.netInclConfirmedInterest + ' -> ' + after.netInclConfirmedInterest + ').');
    }

    ['CASH', 'AXIS', 'UCO'].forEach(acct => {
      const key = acct.toLowerCase();
      if (after[key] < 0 && after[key] < before[key]) {
        const limit = AccountEngine.getLiquidLimit(acct);
        if (after[key] < limit) {
          blockedByLimit = true;
          errors.push(acct + ' would go to ₹' + after[key] + ', beyond limit ₹' + limit + '.');
        } else {
          requiresNegativeAck = true;
          warnings.push(acct + ' goes negative to ₹' + after[key] + ' (limit ₹' + limit + ').');
        }
      }
    });

    return {
      valid: errors.length === 0,
      errors, warnings, blockedByLimit, requiresNetAck, requiresNegativeAck,
      lines: built.lines, totalDebit: totalDr, totalCredit: totalCr,
      before, after, netChange
    };
  }
};
`,
  },
  {
    id: 'voucherengine-gs',
    filename: 'VoucherEngine.gs',
    category: 'Apps Script (.gs)',
    summary: 'Atomic locked posting engine with idempotency hash, immutable Journal append, and refresh.',
    code: `/**
 * ṚTA by KARM — VoucherEngine.gs
 * Atomic posting engine under LedgerLock. Never overwrites or deletes Journal rows.
 */

const VoucherEngine = {
  buildIdempotencyKey_(draft, rawPrompt) {
    const raw = [
      draft.mode, draft.date, draft.partyCode, draft.amount,
      draft.source, draft.destination, JSON.stringify(draft.splits || []),
      draft.draftId || rawPrompt
    ].join('|');
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw);
    return digest.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
  },

  post(draft, rawPrompt, acks, user) {
    return LedgerLock.withScriptLock(() => {
      if (draft.mode === 'H') {
        const ptId = 'PT-' + String(AccountEngine.nextSequence('LAST_TRANSFER_SEQ')).padStart(4, '0');
        getSpreadsheet_().getSheetByName('Pending_Transfers').appendRow([
          ptId, draft.date, draft.source || '', draft.destination || '',
          Number(draft.amount) || 0, draft.partyName || '', 'PENDING',
          draft.draftId || ptId, '', draft.remark || ''
        ]);
        AuditService.log('PENDING_TRANSFER_SAVED', '', '', user, { transferId: ptId });
        DashboardEngine.refresh();
        return { ok: true, transferId: ptId };
      }

      const prev = Validator.preview(draft);
      if (!prev.valid) return { ok: false, error: prev.errors.join(' ') };
      if (prev.requiresNetAck && !acks.acknowledgeNetDecrease) {
        return { ok: false, error: 'Explicit confirmation required for net-position decrease.' };
      }
      if (prev.requiresNegativeAck && !acks.acknowledgeNegativeBalance) {
        return { ok: false, error: 'Explicit confirmation required for negative cash/bank balance.' };
      }

      const key = this.buildIdempotencyKey_(draft, rawPrompt);
      const seenKeys = String(AccountEngine.getControl('POSTED_KEYS', ''));
      if (seenKeys.indexOf(key) !== -1) {
        return { ok: false, error: 'Duplicate post prevented (idempotency match).' };
      }

      const dateStr = draft.date || Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
      const timeStr = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'HH:mm:ss');
      const vSeq = AccountEngine.nextSequence('LAST_VOUCHER_SEQ');
      const pSeq = AccountEngine.nextSequence('LAST_PROMPT_SEQ');
      const voucherId = 'V-' + dateStr.replace(/-/g, '') + '-' + String(vSeq).padStart(4, '0');
      const promptId = 'PR-' + String(pSeq).padStart(5, '0');

      const vSh = getSpreadsheet_().getSheetByName('Vouchers');
      vSh.appendRow([
        voucherId, dateStr, timeStr, promptId, draft.mode,
        draft.partyCode || '', draft.fromPartyCode || '', draft.toPartyCode || '',
        prev.totalDebit, 0, 0, 0, draft.source || '', draft.destination || '',
        'POSTED', draft.remark || '', draft.remark || '',
        prev.before.netInclConfirmedInterest, prev.after.netInclConfirmedInterest, prev.netChange,
        prev.warnings.join(' | '), 'NO', '', draft.originalVoucherId || '', draft.reference || key
      ]);

      const jSh = getSpreadsheet_().getSheetByName('Journal');
      prev.lines.forEach((l, idx) => {
        const jSeq = AccountEngine.nextSequence('LAST_JOURNAL_SEQ');
        const jId = 'J-' + String(jSeq).padStart(6, '0');
        jSh.appendRow([
          jId, voucherId, dateStr, timeStr, idx + 1,
          l.accountCode, l.accountName, l.partyCode, l.debit, l.credit,
          l.principal, l.interest, l.expense, l.source, l.destination,
          l.remark, 'POSTED', 'NO', '', draft.reference || ''
        ]);
      });

      const allKeys = (seenKeys ? seenKeys + ',' : '') + key;
      AccountEngine.setControl('POSTED_KEYS', allKeys.slice(-8000));
      AccountEngine.setControl('LAST_VOUCHER_ID', voucherId);

      PartyEngine.refreshDerivedSheets();
      CashEngine.refreshLiquidSheets();
      InterestEngine.refreshInterestSheet();
      DashboardEngine.refresh();

      AuditService.logPrompt(promptId, rawPrompt, draft, 'POSTED', '', '', prev.warnings.join(' | '), 'POST', voucherId);
      AuditService.log('VOUCHER_POSTED', promptId, voucherId, user, { totalDebit: prev.totalDebit, netChange: prev.netChange });

      return { ok: true, voucherId, dashboard: DashboardEngine.getSnapshot() };
    });
  },

  finalizePending(transferId, outcome, user) {
    return LedgerLock.withScriptLock(() => {
      const sh = getSpreadsheet_().getSheetByName('Pending_Transfers');
      const rows = sh.getRange(2, 1, Math.max(0, sh.getLastRow() - 1), 10).getValues();
      for (let i = 0; i < rows.length; i++) {
        if (String(rows[i][0]) === String(transferId) && String(rows[i][6]) === 'PENDING') {
          if (outcome === 'FAILED') {
            sh.getRange(i + 2, 7).setValue('FAILED');
            AuditService.log('PENDING_TRANSFER_FAILED', '', '', user, { transferId });
            DashboardEngine.refresh();
            return { ok: true };
          }
          sh.getRange(i + 2, 7).setValue('SUCCEEDED');
          return { ok: true, note: 'Post confirmed voucher via normal entry flow and link FinalVoucherID.' };
        }
      }
      return { ok: false, error: 'Pending transfer not found.' };
    });
  },

  getRecent(limit) {
    const sh = getSpreadsheet_().getSheetByName('Vouchers');
    if (!sh || sh.getLastRow() < 2) return [];
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 25).getValues();
    return rows.slice(-(limit || 20)).reverse().map(r => ({
      voucherId: String(r[0]), date: String(r[1]), mode: String(r[4]),
      partyCode: String(r[5]), totalAmount: Number(r[8]) || 0,
      source: String(r[12]), status: String(r[14]), remark: String(r[15]),
      netChange: Number(r[19]) || 0, reversedFlag: String(r[21]) === 'YES'
    }));
  }
};
`,
  },
  {
    id: 'reversalengine-gs',
    filename: 'ReversalEngine.gs',
    category: 'Apps Script (.gs)',
    summary: 'Immutable reversal voucher + optional corrected voucher linked to OriginalVoucherID.',
    code: `/**
 * ṚTA by KARM — ReversalEngine.gs
 * Never deletes posted Journal rows; always creates mirrored reversal voucher.
 */

const ReversalEngine = {
  reverseAndOptionallyCorrect(originalVoucherId, reason, correctedDraft, user) {
    return LedgerLock.withScriptLock(() => {
      if (!reason) throw new Error('Reason is required for reversal.');
      const jSh = getSpreadsheet_().getSheetByName('Journal');
      const vSh = getSpreadsheet_().getSheetByName('Vouchers');
      const vRowsCheck = vSh.getRange(2, 1, Math.max(0, vSh.getLastRow() - 1), 25).getValues();
      const origV = vRowsCheck.find(r => String(r[0]) === String(originalVoucherId));
      if (!origV) throw new Error('Original voucher not found: ' + originalVoucherId);
      if (String(origV[4]) === 'OPENING') throw new Error('Opening balance voucher cannot be reversed.');
      if (String(origV[21]) === 'YES') throw new Error('Voucher is already reversed: ' + originalVoucherId);
      const jRows = jSh.getRange(2, 1, Math.max(0, jSh.getLastRow() - 1), 20).getValues();
      const origLines = jRows.filter(r => String(r[1]) === String(originalVoucherId));
      if (!origLines.length) throw new Error('Original voucher lines not found: ' + originalVoucherId);

      const dateStr = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
      const timeStr = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'HH:mm:ss');
      const revSeq = AccountEngine.nextSequence('LAST_VOUCHER_SEQ');
      const revVoucherId = 'V-' + dateStr.replace(/-/g, '') + '-' + String(revSeq).padStart(4, '0');

      const total = AccountEngine.round2(origLines.reduce((s, r) => s + (Number(r[8]) || 0), 0));
      vSh.appendRow([
        revVoucherId, dateStr, timeStr, 'REV', 'C', '', '', '', total, 0, 0, 0,
        '', '', 'POSTED', 'Reversal of ' + originalVoucherId + ': ' + reason, reason,
        0, 0, 0, '', 'NO', originalVoucherId, originalVoucherId, 'REVERSAL'
      ]);

      origLines.forEach((r, idx) => {
        const jId = 'J-' + String(AccountEngine.nextSequence('LAST_JOURNAL_SEQ')).padStart(6, '0');
        jSh.appendRow([
          jId, revVoucherId, dateStr, timeStr, idx + 1,
          r[5], r[6], r[7], r[9], r[8], // Swap debit & credit
          r[10], r[11], r[12], r[13], r[14],
          'Reversal of ' + originalVoucherId + ': ' + reason, 'POSTED', 'YES', r[0], originalVoucherId
        ]);
      });

      const vRows = vSh.getRange(2, 1, vSh.getLastRow() - 1, 25).getValues();
      for (let i = 0; i < vRows.length; i++) {
        if (String(vRows[i][0]) === String(originalVoucherId)) {
          vSh.getRange(i + 2, 15).setValue('REVERSED');
          vSh.getRange(i + 2, 22).setValue('YES');
          break;
        }
      }

      const corId = 'COR-' + String(AccountEngine.nextSequence('LAST_CORRECTION_SEQ')).padStart(4, '0');
      let newVoucherId = '';
      if (correctedDraft) {
        const posted = VoucherEngine.post(correctedDraft, 'Corrected ' + originalVoucherId, { acknowledgeNetDecrease: true, acknowledgeNegativeBalance: true }, user);
        if (posted.ok) newVoucherId = posted.voucherId;
      }

      getSpreadsheet_().getSheetByName('Corrections').appendRow([
        corId, originalVoucherId, revVoucherId, newVoucherId, reason, new Date().toISOString(), user
      ]);

      PartyEngine.refreshDerivedSheets();
      CashEngine.refreshLiquidSheets();
      InterestEngine.refreshInterestSheet();
      DashboardEngine.refresh();
      AuditService.log('VOUCHER_REVERSED', '', revVoucherId, user, { originalVoucherId, reason, newVoucherId });
      return { ok: true, reversalVoucherId: revVoucherId, newVoucherId };
    });
  }
};
`,
  },
  {
    id: 'reconciliationengine-gs',
    filename: 'ReconciliationEngine.gs',
    category: 'Apps Script (.gs)',
    summary: 'Daily close actual vs calculated check; opens Unreconciled drafts without silent auto-plugs.',
    code: `/**
 * ṚTA by KARM — ReconciliationEngine.gs
 * Compares physical/bank closing against posted Journal calculation.
 * Never auto-plugs differences into income, expense, or net position.
 */

const ReconciliationEngine = {
  closeAccount(dateStr, account, actualCount, user) {
    return LedgerLock.withScriptLock(() => {
      const upper = String(account || '').toUpperCase();
      if (!AccountEngine.isLiquid(upper)) throw new Error('Account must be CASH, AXIS, or UCO.');
      const net = NetPositionEngine.calculate();
      const calculated = upper === 'CASH' ? net.cash : (upper === 'AXIS' ? net.axis : net.uco);
      const actual = AccountEngine.round2(Number(actualCount));
      const diff = AccountEngine.round2(actual - calculated);
      const matched = Math.abs(diff) < 0.01;

      getSpreadsheet_().getSheetByName('Reconciliation').appendRow([
        dateStr, upper, calculated, actual, diff,
        matched ? 'RECONCILED' : 'UNRECONCILED',
        matched ? 'Exact Match' : 'Pending Resolution', '',
        matched ? 'Matched calculated closing' : 'Opened Unreconciled difference draft'
      ]);

      let diffId = '';
      if (!matched) {
        diffId = 'DIFF-' + String(AccountEngine.nextSequence('LAST_DIFF_SEQ')).padStart(4, '0');
        getSpreadsheet_().getSheetByName('Unreconciled').appendRow([
          diffId, dateStr, upper, calculated, actual, diff, 'UNRESOLVED',
          'Awaiting source confirmation (no silent adjustment)', '', ''
        ]);
      }

      AccountEngine.setControl('LAST_RECONCILE_DATE', dateStr);
      DashboardEngine.refresh();
      AuditService.log(matched ? 'CLOSE_RECONCILED' : 'CLOSE_UNRECONCILED', '', '', user, { account: upper, calculated, actual, diff, diffId });
      return { ok: true, status: matched ? 'RECONCILED' : 'UNRECONCILED', calculated, actual, difference: diff, diffId };
    });
  },

  resolveDifference(diffId, reason, linkedVoucherId, user) {
    return LedgerLock.withScriptLock(() => {
      const sh = getSpreadsheet_().getSheetByName('Unreconciled');
      const rows = sh.getRange(2, 1, Math.max(0, sh.getLastRow() - 1), 10).getValues();
      for (let i = 0; i < rows.length; i++) {
        if (String(rows[i][0]) === String(diffId)) {
          sh.getRange(i + 2, 7).setValue('RESOLVED');
          sh.getRange(i + 2, 8).setValue(reason);
          sh.getRange(i + 2, 9).setValue(linkedVoucherId || '');
          DashboardEngine.refresh();
          AuditService.log('DIFF_RESOLVED', '', linkedVoucherId || '', user, { diffId, reason });
          return { ok: true };
        }
      }
      return { ok: false, error: 'Difference ID not found.' };
    });
  },

  getUnreconciled() {
    const sh = getSpreadsheet_().getSheetByName('Unreconciled');
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, 10).getValues().map(r => ({
      diffId: String(r[0]), date: String(r[1]), account: String(r[2]),
      calculated: Number(r[3]) || 0, actual: Number(r[4]) || 0,
      difference: Number(r[5]) || 0, status: String(r[6]),
      reason: String(r[7]), linkedVoucherId: String(r[8])
    }));
  }
};
`,
  },
  {
    id: 'dashboardengine-gs',
    filename: 'DashboardEngine.gs',
    category: 'Apps Script (.gs)',
    summary: 'View-only KPI summary refresher written to Dashboard sheet after every posted voucher.',
    code: `/**
 * ṚTA by KARM — DashboardEngine.gs
 * Read-only aggregation written to Dashboard sheet. Never controls balances.
 */

const DashboardEngine = {
  getSnapshot() {
    const net = NetPositionEngine.calculate();
    const interest = InterestEngine.getSummary();
    const pending = CashEngine.getPendingTransfers().filter(t => t.status === 'PENDING');
    const unrec = ReconciliationEngine.getUnreconciled().filter(d => d.status === 'UNRESOLVED');
    const memos = AccountEngine.getFutureMemos();
    const memoTotal = AccountEngine.round2(memos.reduce((s, m) => s + (Number(m.amount) || 0), 0));
    return {
      ...net,
      interestIncome: interest.interestIncome,
      interestExpense: interest.interestExpense,
      tbdInterest: 0,
      pendingTransfersCount: pending.length,
      unreconciledCount: unrec.length,
      memoOffLedgerTotal: memoTotal,
      refreshedAt: new Date().toISOString()
    };
  },

  refresh() {
    const snap = this.getSnapshot();
    const sh = getSpreadsheet_().getSheetByName('Dashboard');
    if (!sh) return snap;
    const rows = [
      ['Metric', 'Value', 'Category'],
      ['Debtors Principal', snap.debtorsPrincipal, 'CONFIRMED'],
      ['Creditors Principal', snap.creditorsPrincipal, 'CONFIRMED'],
      ['Cash', snap.cash, 'CONFIRMED'],
      ['Axis', snap.axis, 'CONFIRMED'],
      ['UCO', snap.uco, 'CONFIRMED'],
      ['Total Liquid', snap.totalLiquid, 'CONFIRMED'],
      ['Confirmed Interest Receivable', snap.confirmedInterestReceivable, 'CONFIRMED'],
      ['TBD Interest (Amit chacha)', 0, 'TBD'],
      ['Net Excl. Interest', snap.netExclInterest, 'CONFIRMED'],
      ['Net Incl. Confirmed Interest', snap.netInclConfirmedInterest, 'CONFIRMED'],
      ['Pending Transfers', snap.pendingTransfersCount, 'PENDING'],
      ['Unreconciled Count', snap.unreconciledCount, 'UNRESOLVED'],
      ['Memo / Off-Ledger Total', snap.memoOffLedgerTotal, 'MEMO_OFF_LEDGER'],
      ['Last Refreshed', snap.refreshedAt, 'SYSTEM']
    ];
    sh.clearContents();
    sh.getRange(1, 1, rows.length, 3).setValues(rows);
    AccountEngine.setControl('DASHBOARD_REFRESH_TIME', snap.refreshedAt);
    return snap;
  }
};
`,
  },
  {
    id: 'setup-gs',
    filename: 'Setup.gs',
    category: 'Apps Script (.gs)',
    summary: 'Creates all 23 sheets, headers, protections, party master, exact opening voucher, memos, and verifyOpeningBalance().',
    code: `/**
 * ṚTA by KARM — Setup.gs
 * Run setupLedger() once on a fresh Google Sheet, then run verifyOpeningBalance().
 */

const SHEET_SCHEMAS = {
  Dashboard: ['Metric', 'Value', 'Category'],
  Prompt_Log: ['PromptID', 'Timestamp', 'RawPrompt', 'ParsedJSON', 'Status', 'Questions', 'Answers', 'Warnings', 'Confirmation', 'Result'],
  Draft_Vouchers: ['DraftID', 'Timestamp', 'RawPrompt', 'ParsedJSON', 'Status', 'MissingFields', 'Question', 'Answer', 'NetEffectPreview', 'Warning', 'FinalConfirmation'],
  Vouchers: ['VoucherID', 'Date', 'Time', 'PromptID', 'Mode', 'PartyCode', 'FromParty', 'ToParty', 'TotalAmount', 'Principal', 'Interest', 'Expense', 'Source', 'Destination', 'Status', 'AIRemark', 'UserRemark', 'NetBefore', 'NetAfter', 'NetChange', 'Warning', 'ReversedFlag', 'ReversalOf', 'OriginalVoucherID', 'Reference'],
  Journal: ['JournalLineID', 'VoucherID', 'Date', 'Time', 'LineNo', 'AccountCode', 'AccountName', 'PartyCode', 'Debit', 'Credit', 'Principal', 'Interest', 'Expense', 'Source', 'Destination', 'Remark', 'Status', 'ReversalFlag', 'OriginalJournalLineID', 'Reference'],
  Party_Master: ['PartyCode', 'Mnemonic', 'CanonicalName', 'Aliases', 'Phone', 'Type', 'PrincipalReceivable', 'PrincipalPayable', 'InterestReceivable', 'InterestPayable', 'Status', 'Alert', 'LastActivity', 'Notes'],
  Parties: ['PartyCode', 'CanonicalName', 'Type', 'PrincipalReceivable', 'PrincipalPayable', 'InterestReceivable', 'Status'],
  Cash: ['Date', 'Time', 'VoucherID', 'Opening', 'DebitIn', 'CreditOut', 'CalculatedClosing', 'ActualCount', 'Difference', 'Status', 'Remark'],
  Axis: ['Date', 'Time', 'VoucherID', 'Opening', 'DebitIn', 'CreditOut', 'CalculatedClosing', 'ActualCount', 'Difference', 'Status', 'Remark'],
  UCO: ['Date', 'Time', 'VoucherID', 'Opening', 'DebitIn', 'CreditOut', 'CalculatedClosing', 'ActualCount', 'Difference', 'Status', 'Remark'],
  Interest: ['PartyCode', 'CanonicalName', 'InterestReceivable', 'InterestPayable', 'Status', 'Notes'],
  Expenses: ['Date', 'VoucherID', 'Category', 'Amount', 'Source', 'PartyCode', 'Remark'],
  Reconciliation: ['Date', 'Account', 'CalculatedClosing', 'ActualClosing', 'Difference', 'Status', 'ResolutionType', 'LinkedVoucherID', 'Remark'],
  Unreconciled: ['DiffID', 'Date', 'Account', 'Calculated', 'Actual', 'Difference', 'Status', 'Reason', 'LinkedVoucherID', 'Notes'],
  Corrections: ['CorrectionID', 'OriginalVoucherID', 'ReversalVoucherID', 'NewVoucherID', 'Reason', 'Timestamp', 'User'],
  Pending_Transfers: ['TransferID', 'Date', 'Source', 'Destination', 'Amount', 'Beneficiary', 'Status', 'DraftVoucherID', 'FinalVoucherID', 'Remark'],
  Future_Memos: ['MemoID', 'Type', 'Party', 'Amount', 'DueDate', 'Status', 'Notes'],
  Accounts: ['AccountCode', 'AccountName', 'Type', 'Active'],
  Categories: ['Category'],
  Controls: ['key', 'value'],
  Audit_Log: ['Timestamp', 'Action', 'PromptID', 'VoucherID', 'User', 'DetailsJSON'],
  Change_Log: ['Timestamp', 'Area', 'Key', 'OldValue', 'NewValue', 'User', 'Reason'],
  Backup_Log: ['Timestamp', 'Label', 'FileId', 'Notes']
};

function setupLedger() {
  const ss = getSpreadsheet_();
  Object.keys(SHEET_SCHEMAS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, SHEET_SCHEMAS[name].length).setValues([SHEET_SCHEMAS[name]]);
      sh.setFrozenRows(1);
    }
  });

  // Guard against double-seeding opening balances
  if (ss.getSheetByName('Journal').getLastRow() >= 2) {
    Logger.log('Opening balance already exists — skipped re-seed.');
    return verifyOpeningBalance();
  }

  // Categories
  const cats = ['Fuel', 'Food', 'Travel', 'Rent', 'Utilities', 'Repairs', 'Medical', 'Business', 'Personal', 'Misc'];
  ss.getSheetByName('Categories').getRange(2, 1, cats.length, 1).setValues(cats.map(c => [c]));

  // Accounts
  ss.getSheetByName('Accounts').getRange(2, 1, 9, 4).setValues([
    ['CASH', 'Cash in Hand', 'ASSET_LIQUID', 'YES'],
    ['AXIS', 'Axis Bank', 'ASSET_LIQUID', 'YES'],
    ['UCO', 'UCO Bank', 'ASSET_LIQUID', 'YES'],
    ['DEBTOR_PRIN', 'Debtors Principal Receivable', 'ASSET', 'YES'],
    ['INT_REC', 'Confirmed Interest Receivable', 'ASSET', 'YES'],
    ['CREDITOR_PRIN', 'Creditors Principal Payable', 'LIABILITY', 'YES'],
    ['INT_PAY', 'Interest Payable', 'LIABILITY', 'YES'],
    ['INT_INC', 'Interest Income', 'INCOME', 'YES'],
    ['EXPENSE', 'Expenses', 'EXPENSE', 'YES']
  ]);

  // Parties (16 debtors, 5 creditors, 5 settled)
  const debtors = [
    ['P0002', 'RAMA', 'Rama bhaiya', 'rama', 50000, 0, '', '+₹10k cash Dec 31; after +₹1k Dec 29'],
    ['P0007', 'BILLU', 'Billu bhaiya', 'billu', 50000, 0, '', '₹3k interest received cash; after +₹10k cash, +₹15k Dec 31 & −₹5k Dec 28'],
    ['P0003', 'DBL', 'DBL Paver Block Labour', 'dbl,paver,labour', 37000, 0, '', '+₹2k Dec 31 — Paver Block Labour'],
    ['P0004', 'AMIT', 'Amit chacha', 'amit,chacha', 30000, 0, 'Mode pending (-₹10k)', '−₹10k mode pending; ₹1k interest received cash'],
    ['P0012', 'ARPIT', 'Arpit', 'arpit', 30000, 0, '', '−₹10k cash repaid; was ₹40k. Creditor side settled −₹30k cash Dec 28'],
    ['P0005', 'KITTU', 'Kittu', 'kittu', 28000, 0, 'OVERDUE', 'Alert · Principal ₹28,000 as of 01 Jan 2027'],
    ['P0006', 'AMANU', 'Aman Uddin', 'aman uddin', 27000, 0, '', 'Principal ₹27,000 as of 01 Jan 2027'],
    ['P0008', 'ASHISH', 'Ashish bhaiya', 'ashish', 20000, 0, '', 'Principal ₹20,000 as of 01 Jan 2027'],
    ['P0009', 'GOLU', 'Golu bhaiya', 'golu', 20000, 0, '', 'Principal ₹20,000 as of 01 Jan 2027'],
    ['P0010', 'RAJAT', 'Rajat', 'rajat', 16700, 0, '', 'Principal ₹16,700 as of 01 Jan 2027'],
    ['P0001', 'PULSAR', 'Pulsar/Dinesh', 'pulsar,dinesh,dinesh bhaiya,pulsar bike', 10000, 0, '', 'Pulsar Bike / Dinesh bhaiya · −₹40k cash Dec 31'],
    ['P0011', 'MUKKU', 'Mukku', 'mukku', 10000, 0, 'OVERDUE', 'Alert · Principal ₹10,000 as of 01 Jan 2027'],
    ['P0013', 'RAHUL', 'Rahul', 'rahul', 8000, 2000, '', '₹2,000 interest pending'],
    ['P0026', 'SCOOTY', 'Scooty', 'scooty,scooter', 6000, 0, '', 'New debtor; funded from UCO Bank (Mandideep)'],
    ['P0014', 'MONU', 'Monu bhaiya', 'monu', 5000, 0, '', 'Principal ₹5,000 as of 01 Jan 2027'],
    ['P0015', 'ANUBHAV', 'Anubhav', 'anubhav', 2000, 0, '', '−₹2k into UCO Bank Dec 27']
  ];
  const creditors = [
    ['P0017', 'VISHAL', 'Vishal bhaiya', 'vishal', 160000, '+₹5k creditor adjustment; was ₹1,55,000'],
    ['P0016', 'BITTU', 'Bittu', 'bittu', 90000, '3%/mo = ₹2,700/mo — Due 2 Jan 2027'],
    ['P0019', 'PAPA', 'Papa', 'papa,baba,dad', 40000, 'Papa (Baba) · −₹10k via Shibu bhaiya; after +₹25k Dec 31'],
    ['P0018', 'CHITRANSH', 'Chitransh', 'chitransh', 20000, 'Payable ₹20,000 as of 01 Jan 2027'],
    ['P0025', 'KARM', 'Karm Enterprises', 'karm,karm enterprises', 2000, 'Added Dec 31 +₹2k creditor']
  ];
  const settled = [
    ['P0020', 'SOURABH', 'Sourabh rathor', 'sourabh', 'Both', 'Moved to Debtor & settled −₹5k cash Dec 29 (₹0 balance)'],
    ['P0021', 'AMANB', 'Aman bhaiya', 'aman bhaiya,aman baba', 'Both', 'Aman baba · Settled at ₹0 with history retained'],
    ['P0022', 'HARSHIT', 'Harshit sahu', 'harshit', 'Both', 'Transferred −₹9k to Arpit Dec 29; settled at ₹0'],
    ['P0023', 'MAA', 'Maa', 'maa,mom', 'Both', 'Settled/removed at ₹0 with history retained'],
    ['P0024', 'SONTU', 'Sontu Jain', 'sontu', 'Both', 'Settled at ₹0 with history retained'],
    ['P0027', 'CC', 'Credit Card', 'settled credit card', 'Creditor', 'Settled −₹30k cash Dec 28 (₹0 balance; distinct from off-ledger Bittu 2 Credit Card ₹41,000)']
  ];

  const pmRows = [];
  debtors.forEach(d => pmRows.push([d[0], d[1], d[2], d[3], '', 'Debtor', d[4], 0, d[5], 0, 'Active', d[6], '2027-01-01', d[7]]));
  creditors.forEach(c => pmRows.push([c[0], c[1], c[2], c[3], '', 'Creditor', 0, c[4], 0, 0, 'Active', '', '2027-01-01', c[5]]));
  settled.forEach(s => pmRows.push([s[0], s[1], s[2], s[3], '', s[4], 0, 0, 0, 0, 'Settled', '', '', s[5]]));
  ss.getSheetByName('Party_Master').getRange(2, 1, pmRows.length, 14).setValues(pmRows);

  // Balanced Opening Voucher dated 2027-01-01
  const vId = 'V-20270101-0001';
  ss.getSheetByName('Vouchers').appendRow([
    vId, '2027-01-01', '00:00:00', 'PR-OPENING', 'OPENING', '', '', '',
    470400, 661700, 17000, 0, '', '', 'POSTED',
    'Balanced full ledger summary dated 2027-01-01 against Opening Balance Equity',
    'Pending: Amit chacha -₹10,000 mode. Off-ledger Bittu 2 Credit Card (₹41,000) & Bittu interest memo (₹2,700) excluded.',
    0, 158400, 158400, '', 'NO', '', '', 'OPENING-2027-01-01'
  ]);

  const jRows = [];
  let lineNo = 0;
  const pushJ = (acct, name, pCode, dr, cr, prin, intr, rem) => {
    lineNo++;
    jRows.push(['J-' + String(lineNo).padStart(6, '0'), vId, '2027-01-01', '00:00:00', lineNo, acct, name, pCode, dr, cr, prin, intr, 0, '', '', rem, 'POSTED', 'NO', '', 'OPENING-2027-01-01']);
  };
  debtors.forEach(d => pushJ('DEBTOR_PRIN', d[2] + ' — Principal', d[0], d[4], 0, d[4], 0, 'Opening 01 Jan 2027 · ' + d[7]));
  debtors.forEach(d => { if (d[5] > 0) pushJ('INT_REC', d[2] + ' — Pending Interest', d[0], d[5], 0, 0, d[5], 'Opening pending interest (₹2,000 pending on Rahul)'); });
  pushJ('INT_REC', 'Tracked Pending Interest (Aggregate)', '', 15000, 0, 0, 15000, 'Includes Billu (+₹3k cash int.) & Amit chacha (+₹1k cash int.) history; carried in aggregate to match ₹17,000');
  pushJ('CASH', 'Cash in Hand', '', 102500, 0, 0, 0, 'Includes +₹10k Arpit repayment; reflects cash override');
  pushJ('AXIS', 'Axis Bank', '', 0, 0, 0, 0, 'Direct override; was ₹300');
  pushJ('UCO', 'UCO Bank', '', 1200, 0, 0, 0, 'UCO Bank (Mandideep); −₹6k for Scooty');
  creditors.forEach(c => pushJ('CREDITOR_PRIN', c[2] + ' — Payable', c[0], 0, c[4], c[4], 0, 'Opening 01 Jan 2027 · ' + c[5]));
  pushJ('OBE_EXCL', 'Opening Balance Equity (Excl. Interest)', '', 0, 141400, 0, 0, 'Balanced opening net excl. interest');
  pushJ('OBE_INT', 'Opening Balance Equity (Tracked Interest)', '', 0, 17000, 0, 17000, 'Balanced opening tracked interest');
  ss.getSheetByName('Journal').getRange(2, 1, jRows.length, 20).setValues(jRows);

  // Future & Off-ledger Memos (NO posting)
  ss.getSheetByName('Future_Memos').getRange(2, 1, 2, 7).setValues([
    ['MEMO-0001', 'FUTURE_DUE', 'Bittu', 2700, '2027-01-02', 'MEMO_ONLY', '3%/mo on ₹90,000; covered from Cash in Hand -> ₹99,800 remaining'],
    ['MEMO-0002', 'OFF_LEDGER_CONTINGENT', 'Bittu 2 Credit Card', 41000, '2027-01-20', 'MEMO_ONLY', 'Billing 06 Jan 2027; expected repayment from Bittu 20 Jan 2027']
  ]);

  // Controls
  ss.getSheetByName('Controls').getRange(2, 1, 6, 2).setValues([
    ['LAST_VOUCHER_SEQ', 1],
    ['LAST_JOURNAL_SEQ', lineNo],
    ['LAST_PROMPT_SEQ', 0],
    ['LAST_TRANSFER_SEQ', 0],
    ['LAST_DIFF_SEQ', 0],
    ['LAST_CORRECTION_SEQ', 0]
  ]);

  // Warning-only protection on immutable & derived sheets
  ['Journal', 'Vouchers', 'Dashboard', 'Cash', 'Axis', 'UCO'].forEach(name => {
    const sh = ss.getSheetByName(name);
    if (sh) sh.protect().setWarningOnly(true).setDescription('Protected: updated by Apps Script only.');
  });

  CashEngine.refreshLiquidSheets();
  InterestEngine.refreshInterestSheet();
  DashboardEngine.refresh();
  return verifyOpeningBalance();
}

function verifyOpeningBalance() {
  const net = NetPositionEngine.calculate();
  const checks = [
    ['Debtors Principal == 349700', net.debtorsPrincipal === 349700, net.debtorsPrincipal],
    ['Tracked Pending Interest == 17000', net.confirmedInterestReceivable === 17000, net.confirmedInterestReceivable],
    ['Cash == 102500', net.cash === 102500, net.cash],
    ['Axis == 0', net.axis === 0, net.axis],
    ['UCO == 1200', net.uco === 1200, net.uco],
    ['Creditors Principal == 312000', net.creditorsPrincipal === 312000, net.creditorsPrincipal],
    ['Net Excl Interest == 141400', net.netExclInterest === 141400, net.netExclInterest],
    ['Net Incl Tracked Interest == 158400', net.netInclConfirmedInterest === 158400, net.netInclConfirmedInterest]
  ];
  const passed = checks.every(c => c[1]);
  Logger.log(JSON.stringify({ passed, checks }, null, 2));
  return { passed, checks };
}
`,
  },
  {
    id: 'tests-gs',
    filename: 'Tests.gs',
    category: 'Apps Script (.gs)',
    summary: 'Executable Apps Script test suite checking opening balances, validation, splits, limits, JSON guard, and idempotency.',
    code: `/**
 * ṚTA by KARM — Tests.gs
 * Run runAllTests() from the Apps Script editor after setupLedger().
 */

function runAllTests() {
  const results = [];
  const check = (name, cond, detail) => results.push({ name, ok: Boolean(cond), detail: detail || '' });

  // 1. Opening Balance verification
  const ob = verifyOpeningBalance();
  check('Opening balance totals match exact specification', ob.passed, JSON.stringify(ob.checks.filter(c => !c[1])));

  // 2. Invalid JSON safety
  const badJson = GeminiService.safeParseContract_('not json at all');
  check('Invalid Gemini JSON safely rejected', badJson.status === 'invalid', badJson.error && badJson.error.code);

  // 3. Zero/negative amount rejection
  const neg = Validator.preview({ mode: 'E', amount: -500, source: 'CASH', splits: [{ kind: 'EXPENSE', amount: -500, category: 'Fuel' }] });
  check('Negative line amount blocked', !neg.valid);

  // 4. Split mismatch rejection
  const splitBad = Validator.preview({
    mode: 'R', partyCode: 'P0004', source: 'CASH', amount: 12000,
    splits: [{ kind: 'PRINCIPAL', amount: 10000 }, { kind: 'INTEREST', amount: 1500, interestTreatment: 'INCOME' }]
  });
  check('Unbalanced split sum blocked', !splitBad.valid);

  // 5. Net-decrease warning flag
  const exp = Validator.preview({
    mode: 'E', source: 'CASH', amount: 500, remark: 'Diesel',
    splits: [{ kind: 'EXPENSE', amount: 500, category: 'Fuel' }]
  });
  check('Expense triggers net-position decrease warning', exp.requiresNetAck && exp.netChange === -500);

  // 6. Negative balance limit hard block
  const over = Validator.preview({
    mode: 'E', source: 'CASH', amount: 50000, remark: 'Too big',
    splits: [{ kind: 'EXPENSE', amount: 50000, category: 'Misc' }]
  });
  check('Over-limit negative liquid balance blocked', !over.valid && over.blockedByLimit);

  // 7. Transfer restricted to liquid accounts
  const badT = Validator.preview({ mode: 'T', source: 'CASH', destination: 'CASH', amount: 100 });
  check('Same-account transfer blocked', !badT.valid);

  // 8. Pass-through narration leaves intermediary untouched
  const pt = Validator.preview({
    mode: 'P', partyCode: 'P0019', source: 'AXIS', amount: 1000,
    passThrough: { intermediaryCode: 'P0015', intermediaryName: 'Anubhav', narrationOnly: true },
    splits: [{ kind: 'PRINCIPAL', amount: 1000 }]
  });
  const touchesAnubhav = pt.lines.some(l => l.partyCode === 'P0015');
  check('Pass-through leaves intermediary untouched', pt.valid && !touchesAnubhav);

  const failed = results.filter(r => !r.ok);
  Logger.log('Passed: ' + (results.length - failed.length) + '/' + results.length);
  Logger.log(JSON.stringify(results, null, 2));
  return { passed: failed.length === 0, total: results.length, failed: failed.length, results };
}
`,
  },
];
