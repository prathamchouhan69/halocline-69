import { VaultFile } from './types';
import { GEMINI_SYSTEM_PROMPT } from '../ledger/geminiPrompt';

export const GS_MODULES_A: VaultFile[] = [
  {
    id: 'code-gs',
    filename: 'Code.gs',
    category: 'Apps Script (.gs)',
    summary: 'Web App entry (doGet/doPost), Script Property config, Google auth allowlist, RPC handlers.',
    code: `/**
 * ṚTA by KARM — Code.gs
 * Entry point, configuration loader, auth guard, and client RPC surface.
 */

const CFG_KEYS = [
  'GEMINI_API_KEY',
  'SPREADSHEET_ID',
  'GEMINI_MODEL',
  'CASH_LIMIT',
  'AXIS_LIMIT',
  'UCO_LIMIT',
  'DAILY_CASH_REQUIRED',
  'ALLOWED_EMAILS'
];

function getConfig_() {
  const props = PropertiesService.getScriptProperties().getProperties();
  return {
    spreadsheetId: props.SPREADSHEET_ID || '',
    geminiModel: props.GEMINI_MODEL || 'gemini-helium',
    cashLimit: Number(props.CASH_LIMIT !== undefined ? props.CASH_LIMIT : -5000),
    axisLimit: Number(props.AXIS_LIMIT !== undefined ? props.AXIS_LIMIT : -15000),
    ucoLimit: Number(props.UCO_LIMIT !== undefined ? props.UCO_LIMIT : -15000),
    dailyCashRequired: String(props.DAILY_CASH_REQUIRED || 'true').toLowerCase() === 'true',
    allowedEmails: String(props.ALLOWED_EMAILS || '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
  };
}

function getSpreadsheet_() {
  const cfg = getConfig_();
  if (!cfg.spreadsheetId) {
    return SpreadsheetApp.getActiveSpreadsheet();
  }
  return SpreadsheetApp.openById(cfg.spreadsheetId);
}

function assertAuthorized_() {
  const cfg = getConfig_();
  const email = (Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (cfg.allowedEmails.length > 0 && (!email || cfg.allowedEmails.indexOf(email) === -1)) {
    throw new Error('Unauthorized user: ' + (email || 'anonymous'));
  }
  return email || 'owner';
}

function doGet() {
  assertAuthorized_();
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('ṚTA by KARM')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function doPost(e) {
  try {
    const email = assertAuthorized_();
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'parse') {
      return jsonOut_(apiParsePrompt(body.prompt, body.qaHistory || []));
    }
    if (body.action === 'post') {
      return jsonOut_(apiPostDraft(body.draft, body.rawPrompt, body.acks || {}));
    }
    if (body.action === 'dashboard') {
      return jsonOut_(DashboardEngine.getSnapshot());
    }
    return jsonOut_({ ok: false, error: 'Unknown action', user: email });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function apiGetBootstrap() {
  assertAuthorized_();
  return {
    dashboard: DashboardEngine.getSnapshot(),
    parties: PartyEngine.getAllWithBalances(),
    recentVouchers: VoucherEngine.getRecent(20),
    pendingTransfers: CashEngine.getPendingTransfers(),
    unreconciled: ReconciliationEngine.getUnreconciled(),
    memos: AccountEngine.getFutureMemos(),
    categories: AccountEngine.getCategories()
  };
}

function apiParsePrompt(rawPrompt, qaHistory) {
  assertAuthorized_();
  return Parser.parseWithContext(rawPrompt, qaHistory || []);
}

function apiPreviewDraft(draft) {
  assertAuthorized_();
  return Validator.preview(draft);
}

function apiPostDraft(draft, rawPrompt, acks) {
  const user = assertAuthorized_();
  return VoucherEngine.post(draft, rawPrompt, acks || {}, user);
}

function apiFinalizePending(transferId, outcome) {
  const user = assertAuthorized_();
  return VoucherEngine.finalizePending(transferId, outcome, user);
}

function apiReverseVoucher(originalVoucherId, reason, correctedDraft) {
  const user = assertAuthorized_();
  return ReversalEngine.reverseAndOptionallyCorrect(originalVoucherId, reason, correctedDraft || null, user);
}

function apiDailyClose(dateStr, account, actualCount) {
  const user = assertAuthorized_();
  return ReconciliationEngine.closeAccount(dateStr, account, Number(actualCount), user);
}

function apiResolveDiff(diffId, reason, linkedVoucherId) {
  const user = assertAuthorized_();
  return ReconciliationEngine.resolveDifference(diffId, reason, linkedVoucherId, user);
}

function apiCreateParty(payload) {
  const user = assertAuthorized_();
  return PartyEngine.createParty(payload, user);
}
`,
  },
  {
    id: 'lockservice-gs',
    filename: 'LockService.gs',
    category: 'Apps Script (.gs)',
    summary: 'Safe wrapper around global LockService (named LedgerLock to avoid shadowing built-in LockService).',
    code: `/**
 * ṚTA by KARM — LockService.gs
 * Exports LedgerLock so global built-in LockService is never shadowed.
 */

const LedgerLock = {
  withScriptLock(fn, timeoutMs) {
    const lock = LockService.getScriptLock();
    const acquired = lock.tryLock(timeoutMs || 15000);
    if (!acquired) {
      throw new Error('Ledger is busy processing another write. Wait 2 seconds and retry.');
    }
    try {
      return fn();
    } finally {
      lock.releaseLock();
    }
  }
};
`,
  },
  {
    id: 'auditservice-gs',
    filename: 'AuditService.gs',
    category: 'Apps Script (.gs)',
    summary: 'Append-only audit, prompt, change, and backup logging helpers.',
    code: `/**
 * ṚTA by KARM — AuditService.gs
 * Preserves full immutable audit trail (never logs API keys or secrets).
 */

const AuditService = {
  log(action, promptId, voucherId, user, detailsObj) {
    const sh = getSpreadsheet_().getSheetByName('Audit_Log');
    if (!sh) return;
    sh.appendRow([
      new Date().toISOString(),
      String(action || ''),
      String(promptId || ''),
      String(voucherId || ''),
      String(user || 'owner'),
      JSON.stringify(detailsObj || {})
    ]);
  },

  logPrompt(promptId, rawPrompt, parsedObj, status, question, answer, warnings, confirmation, result) {
    const sh = getSpreadsheet_().getSheetByName('Prompt_Log');
    if (!sh) return;
    sh.appendRow([
      promptId,
      new Date().toISOString(),
      String(rawPrompt || ''),
      JSON.stringify(parsedObj || {}),
      String(status || ''),
      String(question || ''),
      String(answer || ''),
      String(warnings || ''),
      String(confirmation || ''),
      String(result || '')
    ]);
  },

  logChange(area, key, oldValue, newValue, user, reason) {
    const sh = getSpreadsheet_().getSheetByName('Change_Log');
    if (!sh) return;
    sh.appendRow([
      new Date().toISOString(),
      area,
      key,
      JSON.stringify(oldValue),
      JSON.stringify(newValue),
      user || 'owner',
      reason || ''
    ]);
  },

  logBackup(label, fileId, notes) {
    const sh = getSpreadsheet_().getSheetByName('Backup_Log');
    if (!sh) return;
    sh.appendRow([new Date().toISOString(), label, fileId, notes || '']);
  }
};
`,
  },
  {
    id: 'accountengine-gs',
    filename: 'AccountEngine.gs',
    category: 'Apps Script (.gs)',
    summary: 'Controls reader/writer, Chart of Accounts, categories, future memos, and sequential counters.',
    code: `/**
 * ṚTA by KARM — AccountEngine.gs
 * Manages Accounts, Categories, Future_Memos, and Controls key-value table.
 */

const AccountEngine = {
  LIQUID_ACCOUNTS: ['CASH', 'AXIS', 'UCO'],

  isLiquid(code) {
    return this.LIQUID_ACCOUNTS.indexOf(String(code || '').toUpperCase()) !== -1;
  },

  getControl(key, fallback) {
    const sh = getSpreadsheet_().getSheetByName('Controls');
    if (!sh || sh.getLastRow() < 2) return fallback;
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][0]) === String(key)) return rows[i][1];
    }
    return fallback;
  },

  setControl(key, value) {
    const sh = getSpreadsheet_().getSheetByName('Controls');
    if (!sh) return;
    const last = sh.getLastRow();
    if (last >= 2) {
      const rows = sh.getRange(2, 1, last - 1, 2).getValues();
      for (let i = 0; i < rows.length; i++) {
        if (String(rows[i][0]) === String(key)) {
          sh.getRange(i + 2, 2).setValue(value);
          return;
        }
      }
    }
    sh.appendRow([key, value]);
  },

  nextSequence(key) {
    const current = Number(this.getControl(key, 0)) || 0;
    const next = current + 1;
    this.setControl(key, next);
    return next;
  },

  getCategories() {
    const sh = getSpreadsheet_().getSheetByName('Categories');
    if (!sh || sh.getLastRow() < 2) {
      return ['Fuel', 'Food', 'Travel', 'Rent', 'Utilities', 'Repairs', 'Medical', 'Business', 'Personal', 'Misc'];
    }
    return sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0])).filter(Boolean);
  },

  getFutureMemos() {
    const sh = getSpreadsheet_().getSheetByName('Future_Memos');
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().map(r => ({
      memoId: String(r[0]),
      type: String(r[1]),
      party: String(r[2]),
      amount: Number(r[3]) || 0,
      dueDate: String(r[4]),
      status: String(r[5])
    }));
  },

  getLiquidLimit(code) {
    const cfg = getConfig_();
    const upper = String(code || '').toUpperCase();
    if (upper === 'CASH') return cfg.cashLimit;
    if (upper === 'AXIS') return cfg.axisLimit;
    if (upper === 'UCO') return cfg.ucoLimit;
    return 0;
  },

  round2(num) {
    const val = Number(num);
    if (!isFinite(val) || Math.abs(val) < 1e-12) return 0;
    const sign = val < 0 ? -1 : 1;
    const abs = Math.abs(val);
    const str = abs.toString();
    const shifted = (str.indexOf('e') !== -1 || str.indexOf('E') !== -1)
      ? Math.round(abs * 100 + 1e-10)
      : Math.round(Number(str + 'e+2'));
    const rounded = (sign * shifted) / 100;
    return Object.is(rounded, -0) ? 0 : rounded;
  }
};
`,
  },
  {
    id: 'partyengine-gs',
    filename: 'PartyEngine.gs',
    category: 'Apps Script (.gs)',
    summary: 'Party_Master CRUD, alias matching, duplicate prevention, and journal-derived party balances.',
    code: `/**
 * ṚTA by KARM — PartyEngine.gs
 * All balances are computed strictly from posted Journal rows — never hand-edited.
 */

const PartyEngine = {
  getRawParties() {
    const sh = getSpreadsheet_().getSheetByName('Party_Master');
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, 14).getValues().map(r => ({
      partyCode: String(r[0]),
      mnemonic: String(r[1]),
      canonicalName: String(r[2]),
      aliases: String(r[3] || '').split(',').map(s => s.trim()).filter(Boolean),
      phone: String(r[4] || ''),
      type: String(r[5] || 'Both'),
      status: String(r[10] || 'Active'),
      alert: String(r[11] || ''),
      lastActivity: String(r[12] || ''),
      notes: String(r[13] || '')
    }));
  },

  findByCode(code) {
    if (!code) return null;
    const upper = String(code).toUpperCase();
    const list = this.getRawParties();
    for (let i = 0; i < list.length; i++) {
      if (list[i].partyCode.toUpperCase() === upper) return list[i];
    }
    return null;
  },

  getAllWithBalances() {
    const parties = this.getRawParties();
    const map = {};
    parties.forEach(p => {
      map[p.partyCode] = {
        ...p,
        principalReceivable: 0,
        principalPayable: 0,
        interestReceivable: 0,
        interestPayable: 0
      };
    });

    const jSh = getSpreadsheet_().getSheetByName('Journal');
    if (jSh && jSh.getLastRow() >= 2) {
      const rows = jSh.getRange(2, 1, jSh.getLastRow() - 1, 17).getValues();
      rows.forEach(r => {
        if (String(r[16]) !== 'POSTED') return;
        const pCode = String(r[7] || '');
        if (!pCode || !map[pCode]) return;
        const acct = String(r[5]);
        const dr = Number(r[8]) || 0;
        const cr = Number(r[9]) || 0;
        const dt = String(r[2]);
        if (acct === 'DEBTOR_PRIN') map[pCode].principalReceivable = AccountEngine.round2(map[pCode].principalReceivable + dr - cr);
        if (acct === 'CREDITOR_PRIN') map[pCode].principalPayable = AccountEngine.round2(map[pCode].principalPayable + cr - dr);
        if (acct === 'INT_REC') map[pCode].interestReceivable = AccountEngine.round2(map[pCode].interestReceivable + dr - cr);
        if (acct === 'INT_PAY') map[pCode].interestPayable = AccountEngine.round2(map[pCode].interestPayable + cr - dr);
        if (dt && dt >= map[pCode].lastActivity) map[pCode].lastActivity = dt;
      });
    }

    return Object.keys(map).map(k => {
      const p = map[k];
      const settled = Math.abs(p.principalReceivable) < 0.01 &&
        Math.abs(p.principalPayable) < 0.01 &&
        Math.abs(p.interestReceivable) < 0.01 &&
        Math.abs(p.interestPayable) < 0.01;
      p.status = settled ? 'Settled' : 'Active';
      return p;
    });
  },

  refreshDerivedSheets() {
    const list = this.getAllWithBalances();
    const pm = getSpreadsheet_().getSheetByName('Party_Master');
    if (pm && list.length > 0) {
      const values = list.map(p => [
        p.partyCode, p.mnemonic, p.canonicalName, p.aliases.join(', '), p.phone, p.type,
        p.principalReceivable, p.principalPayable, p.interestReceivable, p.interestPayable,
        p.status, p.alert, p.lastActivity, p.notes
      ]);
      pm.getRange(2, 1, values.length, 14).setValues(values);
    }

    const ps = getSpreadsheet_().getSheetByName('Parties');
    if (ps) {
      if (ps.getLastRow() >= 2) ps.getRange(2, 1, ps.getLastRow() - 1, 7).clearContent();
      if (list.length > 0) {
        const view = list.map(p => [
          p.partyCode, p.canonicalName, p.type, p.principalReceivable,
          p.principalPayable, p.interestReceivable, p.status
        ]);
        ps.getRange(2, 1, view.length, 7).setValues(view);
      }
    }
  },

  createParty(payload, user) {
    return LedgerLock.withScriptLock(() => {
      const existing = this.getRawParties();
      const name = String(payload.canonicalName || '').trim();
      const mnemonic = String(payload.mnemonic || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const phone = String(payload.phone || '').trim();
      if (!name || !mnemonic) throw new Error('Canonical name and mnemonic are required.');
      if (existing.some(p => p.canonicalName.toLowerCase() === name.toLowerCase())) {
        throw new Error('Duplicate party name: ' + name);
      }
      if (existing.some(p => p.mnemonic.toUpperCase() === mnemonic)) {
        throw new Error('Duplicate mnemonic: ' + mnemonic);
      }
      if (phone && existing.some(p => p.phone && p.phone === phone)) {
        throw new Error('Duplicate phone: ' + phone);
      }
      const nextNum = existing.length + 1;
      const partyCode = 'P' + String(nextNum).padStart(4, '0');
      const pm = getSpreadsheet_().getSheetByName('Party_Master');
      pm.appendRow([
        partyCode, mnemonic, name, String(payload.aliases || name.toLowerCase()),
        phone, payload.type || 'Both', 0, 0, 0, 0, 'Settled', '', '', String(payload.notes || '')
      ]);
      AuditService.log('PARTY_CREATED', '', '', user, { partyCode, name });
      return { ok: true, partyCode };
    });
  }
};
`,
  },
  {
    id: 'interestengine-gs',
    filename: 'InterestEngine.gs',
    category: 'Apps Script (.gs)',
    summary: 'Separates confirmed pending interest receivable, cash interest income, interest expense, and TBD notes.',
    code: `/**
 * ṚTA by KARM — InterestEngine.gs
 * Ensures cash-received interest is never added to pending interest receivable
 * and confirmed interest is never double-counted.
 */

const InterestEngine = {
  getSummary() {
    let confirmedReceivable = 0;
    let interestPayable = 0;
    let interestIncome = 0;
    let interestExpense = 0;
    const jSh = getSpreadsheet_().getSheetByName('Journal');
    if (jSh && jSh.getLastRow() >= 2) {
      const rows = jSh.getRange(2, 1, jSh.getLastRow() - 1, 17).getValues();
      rows.forEach(r => {
        if (String(r[16]) !== 'POSTED') return;
        const acct = String(r[5]);
        const dr = Number(r[8]) || 0;
        const cr = Number(r[9]) || 0;
        if (acct === 'INT_REC') confirmedReceivable += dr - cr;
        if (acct === 'INT_PAY') interestPayable += cr - dr;
        if (acct === 'INT_INC') interestIncome += cr - dr;
        if (acct === 'INT_EXP') interestExpense += dr - cr;
      });
    }
    return {
      confirmedReceivable: AccountEngine.round2(confirmedReceivable),
      interestPayable: AccountEngine.round2(interestPayable),
      interestIncome: AccountEngine.round2(interestIncome),
      interestExpense: AccountEngine.round2(interestExpense),
      tbdInterestConfirmed: 0,
      tbdParties: ['Amit chacha']
    };
  },

  refreshInterestSheet() {
    const sh = getSpreadsheet_().getSheetByName('Interest');
    if (!sh) return;
    if (sh.getLastRow() >= 2) sh.getRange(2, 1, sh.getLastRow() - 1, 6).clearContent();
    const parties = PartyEngine.getAllWithBalances().filter(p => p.interestReceivable > 0 || p.interestPayable > 0 || p.canonicalName === 'Amit chacha');
    if (!parties.length) return;
    const rows = parties.map(p => [
      p.partyCode, p.canonicalName, p.interestReceivable, p.interestPayable,
      p.canonicalName === 'Amit chacha' ? 'TBD_UNRESOLVED' : 'CONFIRMED',
      p.canonicalName === 'Amit chacha' ? '₹0 confirmed; awaiting verification' : ''
    ]);
    sh.getRange(2, 1, rows.length, 6).setValues(rows);
  }
};
`,
  },
  {
    id: 'netpositionengine-gs',
    filename: 'NetPositionEngine.gs',
    category: 'Apps Script (.gs)',
    summary: 'Authoritative Journal-only calculation of liquid totals, debtors, creditors, and net position.',
    code: `/**
 * ṚTA by KARM — NetPositionEngine.gs
 * Computes exact Net Position exclusively from posted Journal rows.
 */

const NetPositionEngine = {
  calculate(extraLines) {
    let cash = 0, axis = 0, uco = 0;
    let debtors = 0, creditors = 0;
    let intRec = 0, intPay = 0;
    let expenses = 0;

    const consume = (acct, dr, cr) => {
      if (acct === 'CASH') cash += dr - cr;
      else if (acct === 'AXIS') axis += dr - cr;
      else if (acct === 'UCO') uco += dr - cr;
      else if (acct === 'DEBTOR_PRIN') debtors += dr - cr;
      else if (acct === 'CREDITOR_PRIN') creditors += cr - dr;
      else if (acct === 'INT_REC') intRec += dr - cr;
      else if (acct === 'INT_PAY') intPay += cr - dr;
      else if (acct === 'EXPENSE') expenses += dr - cr;
    };

    const jSh = getSpreadsheet_().getSheetByName('Journal');
    if (jSh && jSh.getLastRow() >= 2) {
      const rows = jSh.getRange(2, 1, jSh.getLastRow() - 1, 17).getValues();
      rows.forEach(r => {
        if (String(r[16]) !== 'POSTED') return;
        consume(String(r[5]), Number(r[8]) || 0, Number(r[9]) || 0);
      });
    }

    if (Array.isArray(extraLines)) {
      extraLines.forEach(l => consume(String(l.accountCode), Number(l.debit) || 0, Number(l.credit) || 0));
    }

    cash = AccountEngine.round2(cash);
    axis = AccountEngine.round2(axis);
    uco = AccountEngine.round2(uco);
    debtors = AccountEngine.round2(debtors);
    creditors = AccountEngine.round2(creditors);
    intRec = AccountEngine.round2(intRec);
    intPay = AccountEngine.round2(intPay);
    expenses = AccountEngine.round2(expenses);

    const totalLiquid = AccountEngine.round2(cash + axis + uco);
    const netExcl = AccountEngine.round2(debtors + totalLiquid - creditors);
    const netIncl = AccountEngine.round2(netExcl + intRec - intPay);

    return {
      cash, axis, uco, totalLiquid,
      debtorsPrincipal: debtors,
      creditorsPrincipal: creditors,
      confirmedInterestReceivable: intRec,
      interestPayable: intPay,
      totalExpenses: expenses,
      netExclInterest: netExcl,
      netInclConfirmedInterest: netIncl
    };
  }
};
`,
  },
  {
    id: 'cashengine-gs',
    filename: 'CashEngine.gs',
    category: 'Apps Script (.gs)',
    summary: 'Maintains derived Cash, Axis, UCO running passbooks and Pending_Transfers view.',
    code: `/**
 * ṚTA by KARM — CashEngine.gs
 * Rebuilds Cash, Axis, and UCO sheets strictly from posted Journal rows.
 */

const CashEngine = {
  refreshLiquidSheets() {
    const jSh = getSpreadsheet_().getSheetByName('Journal');
    const rows = (jSh && jSh.getLastRow() >= 2)
      ? jSh.getRange(2, 1, jSh.getLastRow() - 1, 17).getValues()
      : [];

    ['Cash', 'Axis', 'UCO'].forEach(sheetName => {
      const code = sheetName.toUpperCase();
      const sh = getSpreadsheet_().getSheetByName(sheetName);
      if (!sh) return;
      if (sh.getLastRow() >= 2) sh.getRange(2, 1, sh.getLastRow() - 1, 11).clearContent();
      let running = 0;
      const out = [];
      rows.forEach(r => {
        if (String(r[16]) !== 'POSTED' || String(r[5]) !== code) return;
        const dr = Number(r[8]) || 0;
        const cr = Number(r[9]) || 0;
        const opening = running;
        running = AccountEngine.round2(running + dr - cr);
        out.push([r[2], r[3], r[1], opening, dr, cr, running, '', '', 'CALCULATED', r[15]]);
      });
      if (out.length > 0) sh.getRange(2, 1, out.length, 11).setValues(out);
    });
  },

  getPendingTransfers() {
    const sh = getSpreadsheet_().getSheetByName('Pending_Transfers');
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, 10).getValues().map(r => ({
      transferId: String(r[0]),
      date: String(r[1]),
      source: String(r[2]),
      destination: String(r[3]),
      amount: Number(r[4]) || 0,
      beneficiary: String(r[5]),
      status: String(r[6]),
      draftVoucherId: String(r[7]),
      finalVoucherId: String(r[8]),
      remark: String(r[9])
    }));
  }
};
`,
  },
  {
    id: 'geminiservice-gs',
    filename: 'GeminiService.gs',
    category: 'Apps Script (.gs)',
    summary: 'Server-side Gemini API adapter using Script Properties GEMINI_API_KEY, retry & safe JSON guard.',
    code: `/**
 * ṚTA by KARM — GeminiService.gs
 * Parser & clarification assistant ONLY. Key stored in Script Properties.
 */

const GEMINI_SYSTEM_PROMPT = ${JSON.stringify(GEMINI_SYSTEM_PROMPT)};

const GeminiService = {
  callParser(rawPrompt, runtimeContext) {
    const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
    if (!apiKey) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: { code: 'MISSING_API_KEY', message: 'GEMINI_API_KEY is not set in Script Properties.' }
      };
    }

    const model = PropertiesService.getScriptProperties().getProperty('GEMINI_MODEL') || 'gemini-helium';
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';

    const payload = {
      systemInstruction: { parts: [{ text: GEMINI_SYSTEM_PROMPT }] },
      contents: [{
        role: 'user',
        parts: [{ text: 'Context:\\n' + JSON.stringify(runtimeContext) + '\\n\\nPrompt:\\n' + rawPrompt }]
      }],
      generationConfig: {
        temperature: 0.0,
        responseMimeType: 'application/json',
        maxOutputTokens: 1024
      }
    };

    const options = {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': apiKey },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    };

    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = UrlFetchApp.fetch(url, options);
        const code = res.getResponseCode();
        if (code >= 200 && code < 300) {
          const json = JSON.parse(res.getContentText());
          const text = (((json.candidates || [])[0] || {}).content || {}).parts;
          const outText = text && text[0] ? String(text[0].text || '') : '';
          return this.safeParseContract_(outText);
        }
        lastErr = 'HTTP ' + code;
        if (code >= 400 && code < 500 && code !== 429) break;
      } catch (err) {
        lastErr = String(err && err.message ? err.message : err);
      }
      Utilities.sleep(400 * (attempt + 1));
    }

    return {
      status: 'invalid',
      draft: null,
      question: null,
      error: { code: 'GEMINI_ERROR', message: 'Parser error: ' + (lastErr || 'unknown') }
    };
  },

  safeParseContract_(rawText) {
    try {
      const cleaned = rawText.replace(/^\`\`\`json\\s*/i, '').replace(/\`\`\`\\s*$/, '').trim();
      const obj = JSON.parse(cleaned);
      const allowed = ['complete', 'needs_clarification', 'invalid', 'pending_transfer'];
      if (!obj || allowed.indexOf(obj.status) === -1) {
        return {
          status: 'invalid',
          draft: null,
          question: null,
          error: { code: 'INVALID_CONTRACT', message: 'Parser returned unsupported status.' }
        };
      }
      return obj;
    } catch (e) {
      return {
        status: 'invalid',
        draft: null,
        question: null,
        error: { code: 'INVALID_JSON', message: 'Gemini returned invalid JSON. Safely rejected with zero sheet effect.' }
      };
    }
  }
};
`,
  },
  {
    id: 'parser-gs',
    filename: 'Parser.gs',
    category: 'Apps Script (.gs)',
    summary: 'Assembles minimal runtime context, logs raw prompts & drafts, invokes GeminiService.',
    code: `/**
 * ṚTA by KARM — Parser.gs
 * Orchestrates context assembly, Gemini parsing, and Draft_Vouchers staging.
 */

const Parser = {
  parseWithContext(rawPrompt, qaHistory) {
    const prompt = String(rawPrompt || '').trim();
    if (!prompt) {
      return { status: 'invalid', draft: null, question: null, error: { code: 'EMPTY_PROMPT', message: 'Enter a prompt.' } };
    }

    const net = NetPositionEngine.calculate();
    const parties = PartyEngine.getAllWithBalances().map(p => ({
      partyCode: p.partyCode,
      mnemonic: p.mnemonic,
      canonicalName: p.canonicalName,
      aliases: p.aliases,
      type: p.type,
      principalReceivable: p.principalReceivable,
      principalPayable: p.principalPayable,
      interestReceivable: p.interestReceivable,
      status: p.status,
      alert: p.alert
    }));

    const context = {
      today: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'),
      accounts: {
        CASH: { balance: net.cash },
        AXIS: { balance: net.axis },
        UCO: { balance: net.uco }
      },
      parties: parties,
      categories: AccountEngine.getCategories(),
      qaHistory: qaHistory || []
    };

    const result = GeminiService.callParser(prompt, context);
    const draftId = 'DR-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    if (result.draft) result.draft.draftId = draftId;

    const dSh = getSpreadsheet_().getSheetByName('Draft_Vouchers');
    if (dSh) {
      dSh.appendRow([
        draftId,
        new Date().toISOString(),
        prompt,
        JSON.stringify(result),
        result.status.toUpperCase(),
        result.draft ? (result.draft.missingFields || []).join(', ') : '',
        result.question ? result.question.text : '',
        qaHistory && qaHistory.length ? JSON.stringify(qaHistory) : '',
        result.draft ? (result.draft.netPositionWarning || '') : '',
        result.error ? result.error.message : '',
        'PENDING'
      ]);
    }

    return result;
  }
};
`,
  },
];
