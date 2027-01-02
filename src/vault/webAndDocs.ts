import { VaultFile } from './types';

export const WEB_AND_DOCS: VaultFile[] = [
  {
    id: 'index-html',
    filename: 'Index.html',
    category: 'Web App (.html)',
    summary: 'Mobile-first Google Apps Script Web App shell with prompt box, 1-Q options, preview, close, parties, and dashboard.',
    code: `<!DOCTYPE html>
<html lang="en-GB">
<head>
  <base target="_top">
  <?!= include('Styles'); ?>
</head>
<body>
  <header class="topbar">
    <h1>ṚTA by KARM</h1>
    <span id="hdrNet" class="mono">₹—</span>
  </header>

  <main id="app">
    <div id="entryMsg" class="msg" role="status" aria-live="polite">Loading ledger…</div>
    <section id="tab-entry" class="tab active">
      <div class="card composer">
        <p class="index-label">01 / Compose</p>
        <h2>What moved?</h2>
        <label class="label" for="promptBox">Write one line. Review before posting.</label>
        <textarea id="promptBox" rows="3" placeholder="e.g. R 2500 client cash" oninput="cancelDraft()"></textarea>
        <div id="modeKeys" class="chips" aria-label="Shorthand modes"></div>
        <button id="parseButton" class="btn primary" onclick="parseEntry()">Parse entry</button>
      </div>
      <div id="questionCard" class="card draft hidden" aria-live="polite"></div>
      <div id="previewCard" class="card draft hidden" aria-live="polite"></div>
      <h2>Recent vouchers</h2>
      <div id="recentList" class="list"></div>
    </section>

    <section id="tab-dashboard" class="tab">
      <h2>Liquidity pond</h2>
      <div id="pond" class="pond" aria-label="Cash and bank balances"></div>
      <h2>Ledger position</h2>
      <div id="kpiGrid" class="kpi-grid"></div>
    </section>

    <section id="tab-parties" class="tab">
      <label class="label" for="partySearch">Search parties</label>
      <input id="partySearch" type="search" placeholder="Name or code" oninput="renderParties()">
      <div id="partyList" class="list"></div>
    </section>

    <section id="tab-close" class="tab">
      <div class="card">
        <h2>Daily Close</h2>
        <label class="label" for="closeAcct">Account</label>
        <select id="closeAcct">
          <option value="CASH">Cash</option>
          <option value="AXIS">Axis</option>
          <option value="UCO">UCO</option>
        </select>
        <label class="label" for="closeActual">Actual closing count (INR)</label>
        <input id="closeActual" type="number" step="0.01">
        <button class="btn primary" onclick="runClose()">Check Close</button>
      </div>
      <h2>Pending Transfers</h2>
      <div id="pendingList" class="list"></div>
      <h2>Unreconciled</h2>
      <div id="unrecList" class="list"></div>
    </section>
    <section id="tab-more" class="tab">
      <div class="card">
        <h2>Ledger settings</h2>
        <p id="refreshedAt" class="label">Waiting for ledger data</p>
        <button class="btn" onclick="loadBootstrap()">Refresh ledger</button>
        <button id="themeButton" class="btn" onclick="toggleDay()" aria-pressed="false">Day mode</button>
        <p class="label">On a supported browser, use Add to Home Screen to create a shortcut. Posting requires a connection.</p>
      </div>
    </section>
  </main>

  <dialog id="netDialog" aria-labelledby="netTitle">
    <h2 id="netTitle">Net position will decrease</h2>
    <p id="netDetails"></p>
    <button class="btn" onclick="document.getElementById('netDialog').close()">Back</button>
    <button class="btn primary" onclick="acknowledgeNet()">Acknowledge decrease</button>
  </dialog>
  <nav class="bottomnav" aria-label="Ledger navigation">
    <button class="active" aria-current="page" onclick="showTab('entry', this)">Entry</button>
    <button onclick="showTab('dashboard', this)">Dashboard</button>
    <button onclick="showTab('parties', this)">Parties</button>
    <button onclick="showTab('close', this)">Close</button>
    <button onclick="showTab('more', this)">More</button>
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
    summary: 'Living Pond palette, account levels, safe-area navigation and reduced-motion styles.',
    code: `<style>
  @import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500..700&family=Instrument+Sans:wght@400..700&family=JetBrains+Mono:wght@400;500;600&family=Noto+Sans:wght@400;500;600&family=Noto+Sans+Devanagari:wght@400;500;600&display=swap');
  :root { color-scheme: dark; --abyss:#070a14; --shell:#111626; --ink:#eceaf4; --muted:#b5bfd2; --lumen:#53d8fb; --on-action:#071823; --iris:#a99bff; --brass:#d4a35a; --line:#394359; --warn:#ffb347; --error:#ff9090; }
  :root.day { color-scheme: light; --abyss:#f5f1e8; --shell:#fffdf8; --ink:#171a26; --muted:#4c5160; --lumen:#00647f; --on-action:#fffdf8; --iris:#4f3fb0; --brass:#805300; --line:#bdb4a6; --warn:#8a4b00; --error:#b3261e; }
  * { box-sizing: border-box; }
  body { margin:0; font:16px/1.55 'Instrument Sans','Noto Sans','Noto Sans Devanagari',system-ui,sans-serif; background:var(--abyss); color:var(--ink); padding-bottom:calc(76px + env(safe-area-inset-bottom)); }
  .topbar { position:sticky; top:0; display:flex; flex-wrap:wrap; gap:8px; justify-content:space-between; align-items:center; padding:calc(12px + env(safe-area-inset-top)) 16px 12px; background:var(--shell); border-bottom:1px solid var(--line); z-index:20; }
  h1,h2,h3 { font-family:'Bricolage Grotesque','Noto Sans','Noto Sans Devanagari',system-ui,sans-serif; line-height:1.2; }
  .topbar h1 { margin:0; font-size:18px; }
  h2 { font-size:24px; margin:0 0 12px; }
  .mono { font-family:'JetBrains Mono',ui-monospace,monospace; font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
  main { padding:16px; max-width:760px; margin:0 auto; }
  .tab { display: none; }
  .tab.active { display: block; }
  .label, .index-label { display:block; font-size:14px; color:var(--muted); margin:0 0 7px; }
  .index-label { color:var(--brass); font-weight:700; }
  textarea, input:not([type=checkbox]), select { width:100%; min-height:48px; padding:12px; font:inherit; border:1px solid var(--line); border-radius:12px; background:var(--abyss); color:var(--ink); margin-bottom:10px; }
  textarea { resize:vertical; }
  .btn, .chips button { min-height:48px; border-radius:12px; font:600 15px 'Instrument Sans','Noto Sans',system-ui,sans-serif; border:1px solid var(--line); background:var(--shell); color:var(--ink); cursor:pointer; }
  .btn { width:100%; margin-top:6px; padding:9px 12px; }
  .btn.primary { background:var(--lumen); color:var(--on-action); border-color:var(--lumen); }
  button:disabled { opacity:.65; cursor:not-allowed; }
  :focus-visible { outline:2px solid var(--lumen); outline-offset:3px; }
  .chips { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:6px; }
  .chips button { min-width:48px; color:var(--lumen); }
  .card, dialog { background:var(--shell); color:var(--ink); border:1px solid var(--line); border-radius:16px; padding:16px; margin:12px 0; }
  .composer { background:linear-gradient(145deg,color-mix(in srgb,var(--lumen) 9%,var(--shell)),var(--shell)); }
  .draft { border-style:dashed; animation:arrive 240ms ease-out; }
  .warning { color:var(--warn); }
  .error { color:var(--error); }
  dialog { margin:auto; width:min(410px, calc(100% - 32px)); }
  dialog::backdrop { background:#0009; }
  .hidden { display: none; }
  .kpi-grid, .pond { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,115px),1fr)); gap:8px; margin-bottom:18px; }
  .kpi, .pool { min-width:0; background:var(--shell); border:1px solid var(--line); border-radius:13px; padding:12px; }
  .kpi small, .pool small { color:var(--muted); display:block; font-size:14px; }
  .basin { height:54px; border:1px solid var(--line); border-radius:14px; display:flex; align-items:end; overflow:hidden; margin-bottom:8px; }
  .basin b { width:100%; background:color-mix(in srgb,var(--lumen) 39%,var(--shell)); border-top:2px solid var(--lumen); }
  .basin.negative { background:repeating-linear-gradient(125deg,transparent 0 5px,var(--error) 5px 6px,transparent 6px 10px); }
  .kpi strong { font-size: 17px; }
  .row { background:var(--shell); border-bottom:1px solid var(--line); padding:12px 4px; display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; overflow-wrap:anywhere; }
  .bottomnav { position:fixed; bottom:0; inset-inline:0; display:grid; grid-template-columns:repeat(5,1fr); background:var(--shell); border-top:1px solid var(--line); padding-bottom:env(safe-area-inset-bottom); }
  .bottomnav button { min-height:60px; border:0; background:none; font:600 14px Inter,system-ui,sans-serif; color:var(--muted); }
  .bottomnav button.active { color:var(--lumen); box-shadow:inset 0 2px var(--lumen); }
  .msg { padding:10px 12px; border:1px solid var(--line); border-radius:10px; margin-bottom:12px; color:var(--iris); font-size:14px; }
  @keyframes arrive { from { opacity:0; transform:translateY(7px); } to { opacity:1; transform:translateY(0); } }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation:none !important; transition:none !important; } }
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
  let FLOW = 0;
  let POSTING = false;
  let NET_ACK = false;
  let NEEDS_NEGATIVE_ACK = false;
  let CLOSE_BUSY = false;

  const $ = id => document.getElementById(id);
  const currency = new Intl.NumberFormat('en-IN', { style:'currency', currency:'INR', minimumFractionDigits:0, maximumFractionDigits:2 });
  function inr(n) { return typeof n === 'number' && Number.isFinite(n) ? currency.format(n) : '—'; }
  function text(value) {
    const span = document.createElement('span');
    span.textContent = value == null ? '' : String(value);
    return span.innerHTML;
  }

  function toggleDay() {
    const active = document.documentElement.classList.toggle('day');
    $('themeButton').setAttribute('aria-pressed', String(active));
    try { localStorage.setItem('rta-pond-theme', active ? 'day' : 'night'); } catch (_) {}
  }

  ['R','G','P','B','I','IP','E','T','X','C','H'].forEach(mode => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = mode;
    button.onclick = () => {
      if (POSTING) return;
      cancelDraft();
      const prompt = $('promptBox');
      prompt.value = mode + ' ' + prompt.value.trim();
      prompt.focus();
    };
    $('modeKeys').appendChild(button);
  });
  try { if (localStorage.getItem('rta-pond-theme') === 'day') toggleDay(); } catch (_) {}

  function showTab(name, btn) {
    document.querySelectorAll('.tab').forEach(el => el.classList.remove('active'));
    document.getElementById('tab-' + name).classList.add('active');
    document.querySelectorAll('.bottomnav button').forEach(b => { b.classList.remove('active'); b.removeAttribute('aria-current'); });
    if (btn) { btn.classList.add('active'); btn.setAttribute('aria-current','page'); }
    window.scrollTo(0, 0);
  }

  function loadBootstrap(postedNotice) {
    google.script.run.withSuccessHandler(data => {
      BOOT = data;
      renderAll();
      if (typeof postedNotice === 'string') msg(postedNotice);
      else $('entryMsg').classList.add('hidden');
    }).withFailureHandler(() => msg(typeof postedNotice === 'string' ? postedNotice + ' Could not refresh balances.' : 'Could not refresh the ledger. Open More to retry.')).apiGetBootstrap();
  }

  function renderAll() {
    if (!BOOT) return;
    const d = BOOT.dashboard;
    document.getElementById('hdrNet').textContent = inr(d.netInclConfirmedInterest);
    $('refreshedAt').textContent = d.refreshedAt ? 'Last refresh: ' + new Date(d.refreshedAt).toLocaleString('en-IN', {timeZone:'Asia/Kolkata'}) + ' IST' : 'Refresh time unavailable';
    const pools = [['Cash',d.cash],['Axis',d.axis],['UCO',d.uco]];
    const max = Math.max(1, ...pools.map(pool => pool[1] || 0));
    $('pond').innerHTML = pools.map(pool =>
      '<div class="pool"><div aria-hidden="true" class="basin' + (pool[1] < 0 ? ' negative' : '') + '">' +
      (pool[1] > 0 ? '<b style="height:' + (pool[1] / max * 100) + '%"></b>' : '') +
      '</div><small>' + pool[0] + '</small><strong class="mono">' + inr(pool[1]) + '</strong>' +
      (pool[1] < 0 ? '<small class="error">Negative balance</small>' : '') + '</div>'
    ).join('');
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
    ].map(x => '<div class="kpi"><small>' + x[0] + '</small><strong class="mono">' + text(x[1]) + '</strong></div>').join('');

    renderParties();
    document.getElementById('recentList').innerHTML = (BOOT.recentVouchers || []).slice(0, 3).map(v =>
      '<div class="row"><span><strong>' + text(v.voucherId) + '</strong><br><small>' + text(v.remark) + '</small></span><span class="mono">' + inr(v.totalAmount) + '</span></div>'
    ).join('') || '<p class="label">No posted vouchers.</p>';
    document.getElementById('pendingList').innerHTML = (BOOT.pendingTransfers || []).map(p =>
      '<div class="row"><span>' + text(p.transferId) + ' · ' + text(p.beneficiary) + ' (' + text(p.status) + ')<br><small>No balance effect</small></span><span class="mono">' + inr(p.amount) + '</span></div>'
    ).join('') || '<p class="label">No pending transfers.</p>';
    document.getElementById('unrecList').innerHTML = (BOOT.unreconciled || []).map(u =>
      '<div class="row"><span>' + text(u.diffId) + ' · ' + text(u.account) + ' (' + text(u.status) + ')</span><span class="mono">' + inr(u.difference) + '</span></div>'
    ).join('') || '<p class="label">No unresolved differences.</p>';
  }

  function renderParties() {
    if (!BOOT) return;
    const q = (document.getElementById('partySearch').value || '').toLowerCase();
    const list = (BOOT.parties || []).filter(p => !q || p.canonicalName.toLowerCase().includes(q) || p.partyCode.toLowerCase().includes(q));
    document.getElementById('partyList').innerHTML = list.map(p =>
      '<div class="row"><span><strong>' + text(p.canonicalName) + '</strong><br><small>' + text(p.partyCode) + ' · ' + text(p.status) + '</small></span><span>Receivable ' + inr(p.principalReceivable) + '<br>Payable ' + inr(p.principalPayable) + (p.alert ? '<br>' + text(p.alert) : '') + '</span></div>'
    ).join('') || '<p class="label">No matching parties.</p>';
  }

  function parseEntry() {
    const prompt = document.getElementById('promptBox').value.trim();
    if (POSTING || $('parseButton').disabled) return;
    if (!prompt) return msg('Enter a transaction prompt first.');
    if (!navigator.onLine) return msg('Offline. You can type, but parsing and posting require a connection.');
    const flow = ++FLOW;
    $('parseButton').disabled = true;
    $('parseButton').textContent = 'Parsing…';
    $('questionCard').classList.add('hidden');
    $('previewCard').classList.add('hidden');
    google.script.run.withSuccessHandler(res => {
      if (flow !== FLOW) return;
      $('parseButton').disabled = false;
      $('parseButton').textContent = 'Parse entry';
      const qCard = document.getElementById('questionCard');
      const pCard = document.getElementById('previewCard');
      qCard.classList.add('hidden'); pCard.classList.add('hidden');
      if (res.status === 'needs_clarification' && res.question) {
        CURRENT_DRAFT = res.draft;
        qCard.classList.remove('hidden');
        qCard.innerHTML = '<p class="index-label">One question · No balance effect</p><p><strong>' + text(res.question.text) + '</strong></p>' +
          res.question.options.map((opt, idx) =>
            '<button class="btn ' + (idx === 0 ? 'primary' : '') + '" onclick="answerQ(' + idx + ')">' + text(opt) + (idx === 0 ? ' · Recommended' : '') + '</button>'
          ).join('') + '<button class="btn" onclick="cancelDraft()">Cancel</button>';
        window._LAST_Q = res.question;
      } else if (res.status === 'complete' || res.status === 'pending_transfer') {
        CURRENT_DRAFT = { ...res.draft, draftId: res.draft.draftId || (globalThis.crypto?.randomUUID?.() || 'D-' + Date.now()) };
        showPreview(CURRENT_DRAFT, flow);
      } else {
        msg((res.error && res.error.message) || 'Could not parse prompt.');
      }
    }).withFailureHandler(() => {
      if (flow !== FLOW) return;
      $('parseButton').disabled = false;
      $('parseButton').textContent = 'Parse entry';
      msg('Could not reach the parser. Your prompt is unchanged; try again.');
    }).apiParsePrompt(prompt, QA_HISTORY);
  }

  function answerQ(idx) {
    const q = window._LAST_Q;
    if (!q || POSTING || $('parseButton').disabled) return;
    if (/^cancel$/i.test(q.options[idx])) return cancelDraft();
    QA_HISTORY.push({ field: q.field, question: q.text, answer: q.options[idx] });
    parseEntry();
  }

  function showPreview(draft, flow) {
    google.script.run.withSuccessHandler(prev => {
      if (flow !== FLOW) return;
      const pCard = document.getElementById('previewCard');
      pCard.classList.remove('hidden');
      const lines = (prev.lines || []).map(l =>
        '<div class="row"><span>' + text(l.accountName) + '</span><span class="mono">Debit ' + inr(l.debit) + ' · Credit ' + inr(l.credit) + '</span></div>'
      ).join('');
      const warn = (prev.warnings || []).map(w => '<p class="warning">' + text(w) + '</p>').join('');
      const errors = (prev.errors || []).map(w => '<p class="error">' + text(w) + '</p>').join('');
      const ack = prev.requiresNegativeAck ? '<label><input id="ackBox" type="checkbox"> I acknowledge the negative account balance</label>' : '';
      NET_ACK = !prev.requiresNetAck;
      NEEDS_NEGATIVE_ACK = !!prev.requiresNegativeAck;
      $('netDetails').textContent = inr(Math.abs(prev.netChange)) + ' decrease. Before: ' + inr(prev.before?.netInclConfirmedInterest) +
        '. After: ' + inr(prev.after?.netInclConfirmedInterest) + '. ' + ((prev.warnings || [])[0] || '');
      pCard.innerHTML = '<p class="index-label">02 / Review · No balance effect</p><h3>Draft preview (' + text(draft.mode) + ')</h3><p>' +
        text(draft.date) + ' · ' + text(draft.partyName || draft.source || '') + '</p>' + lines + warn + errors +
        (prev.requiresNetAck ? '<button id="reviewNet" class="btn" onclick="document.getElementById(&quot;netDialog&quot;).showModal()">Review net-position decrease</button>' : '') + ack +
        '<label class="label" for="draftRemark">Remark</label><textarea id="draftRemark" rows="2">' + text(draft.remark) + '</textarea>' +
        '<button id="postButton" class="btn primary" data-invalid="' + (!prev.valid) + '" ' + (!prev.valid || !NET_ACK ? 'disabled ' : '') + 'onclick="confirmPost()">' + (draft.mode === 'H' ? 'Save pending' : 'Post') + '</button>' +
        '<button id="cancelButton" class="btn" onclick="cancelDraft()">Cancel</button>';
    }).withFailureHandler(() => { if (flow === FLOW) msg('Could not load the preview. Parse again before posting.'); }).apiPreviewDraft(draft);
  }

  function acknowledgeNet() {
    NET_ACK = true;
    $('netDialog').close();
    if ($('postButton').dataset.invalid !== 'true') $('postButton').disabled = false;
    $('reviewNet').textContent = 'Net decrease acknowledged';
  }

  function confirmPost() {
    if (POSTING || !CURRENT_DRAFT || !NET_ACK || $('postButton').disabled) return;
    if (!navigator.onLine) return msg('Offline. Your draft has not been posted.');
    const negative = !NEEDS_NEGATIVE_ACK || $('ackBox')?.checked;
    if (!negative) return msg('Acknowledge the negative account balance before posting.');
    POSTING = true;
    $('postButton').disabled = true;
    $('postButton').textContent = 'Posting…';
    $('cancelButton').disabled = true;
    $('parseButton').disabled = true;
    $('promptBox').readOnly = true;
    const draft = { ...CURRENT_DRAFT, remark: $('draftRemark').value };
    const unknown = () => {
      msg('Status unknown: check recent vouchers or pending transfers before trying again.');
      loadBootstrap('Status unknown: check recent vouchers or pending transfers before trying again.');
    };
    const timeout = setTimeout(unknown, 20000);
    google.script.run.withSuccessHandler(res => {
      clearTimeout(timeout);
      POSTING = false;
      $('promptBox').readOnly = false;
      $('parseButton').disabled = false;
      if (!res.ok) {
        $('postButton').disabled = false;
        $('cancelButton').disabled = false;
        $('postButton').textContent = draft.mode === 'H' ? 'Save pending' : 'Post';
        return msg(res.error || 'Posting was rejected.');
      }
      const receipt = res.transferId ? 'Saved pending transfer ' + res.transferId + ' · No balance effect' : 'Posted ' + res.voucherId;
      cancelDraft();
      document.getElementById('promptBox').value = '';
      msg(receipt);
      loadBootstrap(receipt);
      $('promptBox').focus();
    }).withFailureHandler(() => { clearTimeout(timeout); unknown(); }).apiPostDraft(draft, document.getElementById('promptBox').value, {
      acknowledgeNetDecrease: NET_ACK,
      acknowledgeNegativeBalance: negative
    });
  }

  function cancelDraft() {
    if (POSTING) return;
    FLOW++;
    CURRENT_DRAFT = null; QA_HISTORY = [];
    window._LAST_Q = null;
    $('parseButton').disabled = false;
    $('parseButton').textContent = 'Parse entry';
    document.getElementById('questionCard').classList.add('hidden');
    document.getElementById('previewCard').classList.add('hidden');
  }

  function runClose() {
    if (CLOSE_BUSY || !navigator.onLine) return msg('Close requires a connection.');
    const acct = document.getElementById('closeAcct').value;
    const value = $('closeActual').value.trim();
    const actual = Number(value);
    if (!value || !Number.isFinite(actual)) return msg('Enter the actual closing count.');
    const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
    CLOSE_BUSY = true;
    google.script.run.withSuccessHandler(res => {
      CLOSE_BUSY = false;
      const notice = res.account + ' close: ' + res.status + ' (difference ' + inr(res.difference) + ')';
      msg(notice);
      loadBootstrap(notice);
    }).withFailureHandler(() => { CLOSE_BUSY = false; msg('Close status unknown. Refresh and check unreconciled items before retrying.'); }).apiDailyClose(today, acct, actual);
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
    code: `# ṚTA by KARM — Google Apps Script Deployment Checklist

1. Create a new Google Sheet named "ṚTA by KARM (Master)".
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
6. Select \`setupLedger\` in the Apps Script editor and click **Run**. Authorise Google Sheets + external URL fetch permissions.
7. Confirm Execution Log outputs \`passed: true\` from \`verifyOpeningBalance()\`:
   - Debtors Principal: ₹3,49,700
   - Pending / Tracked Interest: ₹17,000
   - Cash ₹1,02,500 · Axis ₹0 · UCO ₹1,200
   - Creditors Principal: ₹3,12,000
   - Net excl. interest: ₹1,41,400
   - Net incl. tracked interest: ₹1,58,400 (off-ledger Bittu 2 Credit Card ₹41,000 & Bittu ₹2,700 due memo excluded)
8. Select \`runAllTests\` and verify 8/8 pass.
9. Click **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Only myself**
10. Open the Web App URL on your phone and add to Home Screen.
11. Run your first smoke test:
    - Parse "31/12 R Amit 12000 C P10000 I2000" -> verify preview DR=CR=₹12,000 -> POST.
    - Check Daily Close on Cash / Axis / UCO.
`,
  },
  {
    id: 'troubleshooting-md',
    filename: 'TROUBLESHOOTING.md',
    category: 'Docs',
    summary: 'Diagnostic notes for Gemini JSON errors, auth blocks, locks, duplicate posts, and reconciliation mismatches.',
    code: `# ṚTA by KARM — Troubleshooting Notes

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
