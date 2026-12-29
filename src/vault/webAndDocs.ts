import { VaultFile } from './types';

export const WEB_AND_DOCS: VaultFile[] = [
  {
    id: 'index-html',
    filename: 'Index.html',
    category: 'Web App (.html)',
    summary: 'Mobile-first Google Apps Script Web App shell with prompt box, 1-Q options, preview, close, parties, and dashboard.',
    code: `<!DOCTYPE html>
<html>
<head>
  <base target="_top">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <?!= include('Styles'); ?>
</head>
<body>
  <header class="topbar">
    <h1>KhataLedger</h1>
    <span id="hdrNet" class="mono">₹—</span>
  </header>

  <main id="app">
    <section id="tab-entry" class="tab active">
      <label class="label" for="promptBox">Fast Entry Prompt</label>
      <textarea id="promptBox" rows="3" placeholder="e.g. 29/12 R Amit 12000 C P10000 I2000"></textarea>
      <button class="btn primary" onclick="parseEntry()">Parse Entry</button>
      <div id="questionCard" class="card hidden"></div>
      <div id="previewCard" class="card hidden"></div>
      <div id="entryMsg" class="msg hidden"></div>
      <h2>Recent Vouchers</h2>
      <div id="recentList" class="list"></div>
    </section>

    <section id="tab-dashboard" class="tab">
      <div id="kpiGrid" class="kpi-grid"></div>
    </section>

    <section id="tab-parties" class="tab">
      <input id="partySearch" type="search" placeholder="Search parties..." oninput="renderParties()">
      <div id="partyList" class="list"></div>
    </section>

    <section id="tab-close" class="tab">
      <div class="card">
        <h2>Daily Close</h2>
        <select id="closeAcct">
          <option value="CASH">Cash</option>
          <option value="AXIS">Axis</option>
          <option value="UCO">UCO</option>
        </select>
        <input id="closeActual" type="number" step="0.01" placeholder="Actual closing count (INR)">
        <button class="btn primary" onclick="runClose()">Check Close</button>
      </div>
      <h2>Pending Transfers</h2>
      <div id="pendingList" class="list"></div>
      <h2>Unreconciled</h2>
      <div id="unrecList" class="list"></div>
    </section>
  </main>

  <nav class="bottomnav">
    <button class="active" onclick="showTab('entry', this)">Entry</button>
    <button onclick="showTab('dashboard', this)">Dashboard</button>
    <button onclick="showTab('parties', this)">Parties</button>
    <button onclick="showTab('close', this)">Close</button>
  </nav>

  <?!= include('AppScript'); ?>
</body>
</html>
`,
  },
  {
    id: 'styles-html',
    filename: 'Styles.html',
    category: 'Web App (.html)',
    summary: 'Clean mobile-first stylesheet sized for thumb navigation and outdoor daylight contrast.',
    code: `<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f6f7f9; color: #0f172a; padding-bottom: 72px; }
  .topbar { position: sticky; top: 0; display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: #fff; border-bottom: 1px solid #e2e8f0; z-index: 20; }
  .topbar h1 { margin: 0; font-size: 16px; }
  .mono { font-family: ui-monospace, monospace; font-variant-numeric: tabular-nums; }
  main { padding: 16px; max-width: 720px; margin: 0 auto; }
  .tab { display: none; }
  .tab.active { display: block; }
  .label { display: block; font-size: 13px; color: #475569; margin-bottom: 6px; font-weight: 600; }
  textarea, input, select { width: 100%; padding: 12px; font-size: 16px; border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; margin-bottom: 10px; }
  .btn { width: 100%; min-height: 46px; border-radius: 10px; font-size: 15px; font-weight: 600; border: 1px solid #cbd5e1; background: #fff; cursor: pointer; }
  .btn.primary { background: #0f5132; color: #fff; border-color: #0f5132; }
  .btn.danger { background: #b91c1c; color: #fff; border-color: #b91c1c; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; margin: 12px 0; }
  .hidden { display: none; }
  .kpi-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
  .kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; }
  .kpi small { color: #64748b; display: block; font-size: 12px; }
  .kpi strong { font-size: 17px; }
  .list .row { background: #fff; border-bottom: 1px solid #e2e8f0; padding: 12px; display: flex; justify-content: space-between; gap: 8px; }
  .bottomnav { position: fixed; bottom: 0; left: 0; right: 0; display: grid; grid-template-columns: repeat(4, 1fr); background: #fff; border-top: 1px solid #e2e8f0; height: 60px; }
  .bottomnav button { border: 0; background: none; font-size: 13px; color: #64748b; font-weight: 600; }
  .bottomnav button.active { color: #0f5132; }
  .msg { padding: 10px 12px; border-radius: 8px; margin-top: 10px; background: #ecfdf5; color: #065f46; font-size: 14px; }
</style>
`,
  },
  {
    id: 'appscript-html',
    filename: 'AppScript.html',
    category: 'Web App (.html)',
    summary: 'Client JS wiring google.script.run to parse, clarify one question at a time, preview, post, close, and refresh.',
    code: `<script>
  let BOOT = null;
  let CURRENT_DRAFT = null;
  let QA_HISTORY = [];

  function inr(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }

  function showTab(name, btn) {
    document.querySelectorAll('.tab').forEach(el => el.classList.remove('active'));
    document.getElementById('tab-' + name).classList.add('active');
    document.querySelectorAll('.bottomnav button').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
  }

  function loadBootstrap() {
    google.script.run.withSuccessHandler(data => {
      BOOT = data;
      renderAll();
    }).apiGetBootstrap();
  }

  function renderAll() {
    if (!BOOT) return;
    const d = BOOT.dashboard;
    document.getElementById('hdrNet').textContent = inr(d.netInclConfirmedInterest);
    document.getElementById('kpiGrid').innerHTML = [
      ['Debtors Principal', inr(d.debtorsPrincipal)],
      ['Creditors Principal', inr(d.creditorsPrincipal)],
      ['Cash', inr(d.cash)],
      ['Axis', inr(d.axis)],
      ['UCO', inr(d.uco)],
      ['Confirmed Interest', inr(d.confirmedInterestReceivable)],
      ['Net Excl. Interest', inr(d.netExclInterest)],
      ['Net Incl. Interest', inr(d.netInclConfirmedInterest)],
      ['Pending Transfers', d.pendingTransfersCount],
      ['Unreconciled', d.unreconciledCount]
    ].map(x => '<div class="kpi"><small>' + x[0] + '</small><strong class="mono">' + x[1] + '</strong></div>').join('');

    renderParties();
    document.getElementById('recentList').innerHTML = (BOOT.recentVouchers || []).map(v =>
      '<div class="row"><span><strong>' + v.voucherId + '</strong><br><small>' + v.remark + '</small></span><span class="mono">' + inr(v.totalAmount) + '</span></div>'
    ).join('');
    document.getElementById('pendingList').innerHTML = (BOOT.pendingTransfers || []).map(p =>
      '<div class="row"><span>' + p.transferId + ' · ' + p.beneficiary + ' (' + p.status + ')</span><span class="mono">' + inr(p.amount) + '</span></div>'
    ).join('');
    document.getElementById('unrecList').innerHTML = (BOOT.unreconciled || []).map(u =>
      '<div class="row"><span>' + u.diffId + ' · ' + u.account + ' (' + u.status + ')</span><span class="mono">' + inr(u.difference) + '</span></div>'
    ).join('');
  }

  function renderParties() {
    if (!BOOT) return;
    const q = (document.getElementById('partySearch').value || '').toLowerCase();
    const list = (BOOT.parties || []).filter(p => !q || p.canonicalName.toLowerCase().includes(q) || p.partyCode.toLowerCase().includes(q));
    document.getElementById('partyList').innerHTML = list.map(p =>
      '<div class="row"><span><strong>' + p.canonicalName + '</strong><br><small>' + p.partyCode + ' · ' + p.status + (p.alert ? ' · ' + p.alert : '') + '</small></span><span class="mono">' + inr(p.principalReceivable - p.principalPayable) + '</span></div>'
    ).join('');
  }

  function parseEntry() {
    const prompt = document.getElementById('promptBox').value.trim();
    if (!prompt) return;
    google.script.run.withSuccessHandler(res => {
      const qCard = document.getElementById('questionCard');
      const pCard = document.getElementById('previewCard');
      qCard.classList.add('hidden'); pCard.classList.add('hidden');
      if (res.status === 'needs_clarification' && res.question) {
        CURRENT_DRAFT = res.draft;
        qCard.classList.remove('hidden');
        qCard.innerHTML = '<p><strong>' + res.question.text + '</strong></p>' +
          res.question.options.map((opt, idx) =>
            '<button class="btn ' + (idx === 0 ? 'primary' : '') + '" style="margin-top:6px" onclick="answerQ(' + idx + ')">' + opt + '</button>'
          ).join('');
        window._LAST_Q = res.question;
      } else if (res.status === 'complete' || res.status === 'pending_transfer') {
        CURRENT_DRAFT = res.draft;
        showPreview(res.draft);
      } else {
        msg((res.error && res.error.message) || 'Could not parse prompt.');
      }
    }).apiParsePrompt(prompt, QA_HISTORY);
  }

  function answerQ(idx) {
    const q = window._LAST_Q;
    if (!q) return;
    QA_HISTORY.push({ field: q.field, question: q.text, answer: q.options[idx] });
    parseEntry();
  }

  function showPreview(draft) {
    google.script.run.withSuccessHandler(prev => {
      const pCard = document.getElementById('previewCard');
      pCard.classList.remove('hidden');
      const lines = (prev.lines || []).map(l =>
        '<div class="row"><span>' + l.accountName + '</span><span class="mono">DR ' + inr(l.debit) + ' / CR ' + inr(l.credit) + '</span></div>'
      ).join('');
      const warn = (prev.warnings || []).map(w => '<p style="color:#b45309">' + w + '</p>').join('');
      const ack = (prev.requiresNetAck || prev.requiresNegativeAck)
        ? '<label><input id="ackBox" type="checkbox"> I confirm this warning</label>' : '';
      pCard.innerHTML = '<h3>Draft Preview (' + draft.mode + ')</h3>' + lines + warn + ack +
        '<button class="btn primary" style="margin-top:10px" onclick="confirmPost(' + Boolean(prev.requiresNetAck) + ',' + Boolean(prev.requiresNegativeAck) + ')">POST</button>' +
        '<button class="btn" style="margin-top:6px" onclick="cancelDraft()">CANCEL</button>';
    }).apiPreviewDraft(draft);
  }

  function confirmPost(reqNet, reqNeg) {
    const acked = document.getElementById('ackBox') ? document.getElementById('ackBox').checked : true;
    google.script.run.withSuccessHandler(res => {
      if (!res.ok) return msg(res.error || 'Post failed.');
      msg('Posted ' + (res.voucherId || res.transferId));
      cancelDraft();
      document.getElementById('promptBox').value = '';
      loadBootstrap();
    }).apiPostDraft(CURRENT_DRAFT, document.getElementById('promptBox').value, {
      acknowledgeNetDecrease: !reqNet || acked,
      acknowledgeNegativeBalance: !reqNeg || acked
    });
  }

  function cancelDraft() {
    CURRENT_DRAFT = null; QA_HISTORY = [];
    document.getElementById('questionCard').classList.add('hidden');
    document.getElementById('previewCard').classList.add('hidden');
  }

  function runClose() {
    const acct = document.getElementById('closeAcct').value;
    const actual = Number(document.getElementById('closeActual').value);
    const today = new Date().toISOString().slice(0, 10);
    google.script.run.withSuccessHandler(res => {
      msg(res.account + ' close: ' + res.status + ' (diff ' + inr(res.difference) + ')');
      loadBootstrap();
    }).apiDailyClose(today, acct, actual);
  }

  function msg(text) {
    const el = document.getElementById('entryMsg');
    el.textContent = text; el.classList.remove('hidden');
  }

  loadBootstrap();
</script>
`,
  },
  {
    id: 'deployment-checklist',
    filename: 'DEPLOYMENT_CHECKLIST.md',
    category: 'Docs',
    summary: 'Step-by-step setup: Sheet creation, Script Properties, setupLedger(), tests, and private Web App deployment.',
    code: `# KhataLedger — Google Apps Script Deployment Checklist

1. Create a new Google Sheet named "KhataLedger (Master)".
2. Open **Extensions → Apps Script**.
3. Create all 17 ".gs" files from the Code Vault and paste their contents verbatim:
   - Code.gs, GeminiService.gs, Parser.gs, Validator.gs, VoucherEngine.gs
   - ReversalEngine.gs, PartyEngine.gs, AccountEngine.gs, CashEngine.gs
   - ReconciliationEngine.gs, InterestEngine.gs, NetPositionEngine.gs
   - DashboardEngine.gs, AuditService.gs, LockService.gs, Setup.gs, Tests.gs
4. Create all 3 HTML files: Index.html, Styles.html, AppScript.html.
5. Open **Project Settings → Script Properties** and add:
   - GEMINI_API_KEY       = <your Gemini API key>
   - SPREADSHEET_ID       = <sheet ID from URL>
   - GEMINI_MODEL         = gemini-helium
   - CASH_LIMIT           = -5000
   - AXIS_LIMIT           = -15000
   - UCO_LIMIT            = -15000
   - DAILY_CASH_REQUIRED  = true
   - ALLOWED_EMAILS       = your.email@gmail.com
6. Select \`setupLedger\` in the Apps Script editor and click **Run**. Authorize Google Sheets + external URL fetch permissions.
7. Confirm Execution Log outputs \`passed: true\` from \`verifyOpeningBalance()\`:
   - Debtors Principal: ₹3,25,700
   - Confirmed Interest: ₹20,500
   - Cash ₹5,000 · Axis ₹1,200 · UCO ₹2,000
   - Creditors Principal: ₹1,99,950
   - Net excl. interest: ₹1,33,950
   - Net incl. confirmed interest: ₹1,54,450 (+ Amit TBD)
8. Select \`runAllTests\` and verify 8/8 pass.
9. Click **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Only myself**
10. Open the Web App URL on your phone and add to Home Screen.
11. Run your first smoke test:
    - Parse "29/12 R Amit 12000 C P10000 I2000" -> verify preview DR=CR=₹12,000 -> POST.
    - Check Daily Close on Cash / Axis / UCO.
`,
  },
  {
    id: 'troubleshooting-md',
    filename: 'TROUBLESHOOTING.md',
    category: 'Docs',
    summary: 'Diagnostic notes for Gemini JSON errors, auth blocks, locks, duplicate posts, and reconciliation mismatches.',
    code: `# KhataLedger — Troubleshooting Notes

## 1. Gemini JSON / Parsing Errors
- Symptom: \`INVALID_JSON\` or \`GEMINI_ERROR\` returned in preview.
- Cause: Upstream timeout, quota limit (429), wrong GEMINI_MODEL string, or model wrapped output in markdown.
- Safeguard: \`GeminiService.safeParseContract_()\` strips code fences, checks status allowlist, retries once with backoff, and refuses to touch Sheets on failure.
- Fix: Verify \`GEMINI_API_KEY\` and \`GEMINI_MODEL\` in Script Properties.

## 2. Authorization Errors ("Unauthorized user")
- Symptom: Web App shows \`Unauthorized user: anonymous\`.
- Cause: Deployed with "Who has access: Anyone" or logged into a different Google account than \`ALLOWED_EMAILS\`.
- Fix: Deploy with **Execute as: Me**, **Who has access: Only myself**, and ensure your email matches \`ALLOWED_EMAILS\`.

## 3. Lock Timeouts ("Ledger is busy processing another write")
- Symptom: Posting fails during rapid double-taps or concurrent requests.
- Cause: \`LedgerLock.withScriptLock()\` intentionally serializes writes for 15s using built-in \`LockService.getScriptLock()\`.
- Fix: Wait 2 seconds and check **Recent Vouchers** before retrying.

## 4. Duplicate Post Blocked (Idempotency)
- Symptom: \`Duplicate post prevented (idempotency match).\`.
- Cause: Exact same draft (mode + date + party + amount + splits + draftId) was already posted.
- Fix: Confirm the voucher exists in \`Vouchers\`. If you truly intend a second identical transaction on the same day, submit a fresh prompt to generate a new \`draftId\`.

## 5. Reconciliation Mismatch
- Symptom: Daily Close marks \`UNRECONCILED\` and creates a \`DIFF-xxxx\` row.
- Cause: Physical/bank balance disagrees with \`Opening + Debits - Credits\` from posted \`Journal\` rows.
- Rule: Never post a blind adjustment. Review today's receipts, expenses, transfers, and pending \`H\` drafts, post the verified omitted voucher first, then re-run Daily Close and link the \`VoucherID\`.
`,
  },
];
