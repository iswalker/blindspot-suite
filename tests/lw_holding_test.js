// Liquid Balances: category groups linked to a "<name> Holding" key.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8866, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8866/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8866/'); await page.waitForTimeout(900);

  const out = await page.evaluate(() => {
    const MK = '2026-10';
    const av = (v) => ({ [MK]: v });
    state.data = Object.assign({}, state.data || {}, { catAvailPivot: {
      'Base Operations': { Rent: av(300) }, 'Taxes': { Fed: av(100) }, 'Daily Flow': { Food: av(50) } },
      // groups Cash Flow does not track (Footprint Exposure here) are kept apart: only linked ones are looked at
      otherCatAvailPivot: { 'Footprint Exposure': { Insurance: av(200) }, 'Credit Card Payments': { Visa: av(999) } },
      catIdToName: {}, catIdToGroup: {} });
    const row = (usedFor, type, id) => ({ usedFor, type, id, assocCatIds: [] });
    const base = [row('Base Operations Holding', 'Account', 'ACCT-A'), row('Distribution Holding', 'Account', 'ACCT-B')];
    const run = (extra) => {
      state.catConfig = base.concat(extra); applyGroupSections(); _lwHoldCache = null;
      const m = lwHoldingMap(), o = {};
      Object.keys(m).forEach(a => { o[a] = m[a].map(e => e.grp + '/' + e.cat + ':' + e.scope).sort(); });
      return o;
    };
    const res = {};
    res.legacy = run([]);
    res.linked = run([row('Base Operations Holding', 'Category Group', 'Base Operations'), row('Base Operations Holding', 'Category Group', 'Footprint Exposure')]);
    res.onlyFootprint = run([row('Base Operations Holding', 'Category Group', 'Footprint Exposure')]);
    res.dist = run([row('Distribution Holding', 'Category Group', 'Taxes'), row('Base Operations Holding', 'Category Group', 'Footprint Exposure')]);
    res.taxUnderBase = run([row('Base Operations Holding', 'Category Group', 'Taxes')]);
    // reserves, with the toggles
    state.catConfig = base.concat([row('Base Operations Holding', 'Category Group', 'Base Operations'), row('Base Operations Holding', 'Category Group', 'Footprint Exposure'), row('Distribution Holding', 'Category Group', 'Taxes')]);
    applyGroupSections(); _lwHoldCache = null;
    state.lwExcludeDistribution = false; state.lwExcludeBudgeted = false; res.resNone = [lwHoldingReserve('ACCT-A', MK), lwHoldingReserve('ACCT-B', MK)];
    state.lwExcludeBudgeted = true; res.resBudget = [lwHoldingReserve('ACCT-A', MK), lwHoldingReserve('ACCT-B', MK)];
    state.lwExcludeDistribution = true; state.lwExcludeBudgeted = false; res.resDist = [lwHoldingReserve('ACCT-A', MK), lwHoldingReserve('ACCT-B', MK)];
    state.lwExcludeBudgeted = true; res.resBoth = [lwHoldingReserve('ACCT-A', MK), lwHoldingReserve('ACCT-B', MK)];
    res.count = lwHoldingRuleCount(); res.baseIds = baseOpsAcctIds();
    return res;
  });
  console.log(JSON.stringify(out));
  ok('without links, a key still matches by its name (Base Operations only)', JSON.stringify(out.legacy['ACCT-A']) === JSON.stringify(['Base Operations/Rent:budget']) && !out.legacy['ACCT-B'], JSON.stringify(out.legacy));
  ok('linked groups: Base Operations AND Footprint Exposure (an untracked group) both deduct from the key\'s account', JSON.stringify(out.linked['ACCT-A']) === JSON.stringify(['Base Operations/Rent:budget', 'Footprint Exposure/Insurance:budget']), JSON.stringify(out.linked));
  ok('a key with links takes exactly those groups (Base Operations is no longer assumed from the name)', JSON.stringify(out.onlyFootprint['ACCT-A']) === JSON.stringify(['Footprint Exposure/Insurance:budget']), JSON.stringify(out.onlyFootprint));
  ok('a linked group in the Cash Flow Distribution section counts under Exclude Distribution', JSON.stringify(out.dist['ACCT-B']) === JSON.stringify(['Taxes/Fed:dist']), JSON.stringify(out.dist));
  ok('a group linked under Base Operations Holding counts under Exclude Budgeted Expenses even if Cash Flow has it in Distribution (Taxes)', JSON.stringify(out.taxUnderBase['ACCT-A']) === JSON.stringify(['Taxes/Fed:budget']), JSON.stringify(out.taxUnderBase));
  ok('reserves follow the toggles: none 0/0, budgeted 500/0, distribution 0/100, both 500/100', JSON.stringify([out.resNone, out.resBudget, out.resDist, out.resBoth]) === JSON.stringify([[0, 0], [500, 0], [0, 100], [500, 100]]), JSON.stringify([out.resNone, out.resBudget, out.resDist, out.resBoth]));
  ok('an untracked group that is not linked is never picked up (Credit Card Payments stays out)', !JSON.stringify(out.linked).includes('Credit Card'), JSON.stringify(out.linked));
  ok('link rows are not mistaken for Holding keys (rule count 2, Base Operations Holding account is ACCT-A)', out.count === 2 && JSON.stringify(out.baseIds) === JSON.stringify(['ACCT-A']), JSON.stringify([out.count, out.baseIds]));

  // the popover
  const pop = await page.evaluate(() => {
    const R = (id, metric, type, text) => ({ id, metric, type, text, section: 'Usage', amount: '', unit: '', multiplier: null, track_against: '', date_range: '', assoc_category_ids: '', past_value: 0, notes: '', old_account_ids: '', old_category_ids: '', position: id || 0, _key: String(id) });
    state.data = Object.assign({}, state.data, { catIdToName: { c1: 'Rent', c2: 'Insurance', c3: 'Fed' }, catIdToGroup: { c1: 'Base Operations', c2: 'Footprint Exposure', c3: 'Taxes' }, allAccountsInfo: { 'ACCT-A': { name: 'Holding Checking', balance: 0 } } });
    dbCfg.status.all = 'ready';
    dbCfg.all = [R(1, 'Usage Migrated', 'Marker', ''), R(2, 'Base Operations Holding', 'Account', 'ACCT-A'), R(3, 'Base Operations Holding', 'Category Group', 'Base Operations')];
    openUsageModal();
    const m = document.getElementById('um-body');
    const hold = m.querySelector('.um-hold');
    const sels = [...m.querySelectorAll('.um-hold select')].map(s => s.value);
    const hint1 = hold ? hold.querySelector('.um-hint').textContent : '';
    const titles = [...m.querySelectorAll('.um-sec-t')].map(e => e.textContent);
    const asGroupRow = [...m.querySelectorAll('.um-lbl')].filter(e => /Base Operations Holding/.test(e.textContent)).length;
    // add a second group
    m.querySelector('[data-act="add-holdgroup"]').click();
    const afterAdd = [...document.querySelectorAll('.um-hold select')].map(s => s.value);
    const empty = usageSaveEdits; usageSaveEdits();
    const msgEmpty = document.getElementById('um-msg').textContent;
    const sel2 = [...document.querySelectorAll('.um-hold select')][1];
    sel2.value = 'Footprint Exposure'; sel2.dispatchEvent(new Event('change', { bubbles: true }));
    const d = usageDiff();
    return { hasHold: !!hold, sels, hint1, titles, asGroupRow, afterAdd, msgEmpty, ins: d.inserts.map(r => [r.metric, r.type, r.text]), dirty: !document.getElementById('um-save').disabled };
  });
  const st = await page.evaluate(() => {
    state.data.otherCatAvailPivot = { 'Base Operations': { Rent: { '2026-10': 2000 } } };
    state.data.catAvailPivot = {}; state.data.allKeys = ['2026-09', '2026-10'];
    state.lwExcludeBudgeted = true; state.lwSelectedAccounts = {};
    renderUsageModal();
    const notSel = [...document.querySelectorAll('.um-hold .um-hint')].map(e => e.textContent).join(' | ');
    state.lwSelectedAccounts = { 'ACCT-A': true }; renderUsageModal();
    const sel = [...document.querySelectorAll('.um-hold .um-hint')].map(e => e.textContent).join(' | ');
    return { notSel, sel };
  });
  ok('each linked group says what it amounts to and where it comes off; warns when the account is not selected on Liquid Balances', /Base Operations: \$2,000\.00 available across 1 category/.test(st.notSel) && /Holding Checking under Exclude Budgeted Expenses \(on\)/.test(st.notSel) && /not selected on Liquid Balances/.test(st.notSel) && !/not selected/.test(st.sel), JSON.stringify(st));
  const st2 = await page.evaluate(() => {
    state.data.catAvailPivot = { 'Base Operations': { Rent: { '2026-10': 2000 } } }; state.data.otherCatAvailPivot = {};
    state.lwSelectedAccounts = { 'ACCT-A': true }; renderUsageModal();
    return [...document.querySelectorAll('.um-hold .um-hint')].map(e => e.textContent).join(' | ');
  });
  ok('says so when a linked group is one Cash Flow tracks (already part of remaining budgeted, so the total will not move) and when it is not', /already taking this off Liquid Balances/.test(st2) && /does not track this group/.test(st.sel), JSON.stringify([st2, st.sel]));
  console.log(JSON.stringify(pop));
  ok('the Holding key shows its linked groups under the account', pop.hasHold && pop.sels.join() === 'Base Operations', JSON.stringify(pop.sels));
  ok('the link rows are not also listed as separate Category groups rows', pop.asGroupRow === 1 && !pop.titles.some(t => /^Category groups$/.test(t)), JSON.stringify([pop.asGroupRow, pop.titles]));
  ok('+ Add category group adds an empty choice; saving with it empty says to choose', pop.afterAdd.length === 2 && pop.afterAdd[1] === '' && /choose the category group/.test(pop.msgEmpty), JSON.stringify([pop.afterAdd, pop.msgEmpty]));
  ok('choosing a group makes a new Category Group row named after the key, and enables Save', pop.ins.length === 1 && pop.ins[0].join('|') === 'Base Operations Holding|Category Group|Footprint Exposure' && pop.dirty, JSON.stringify([pop.ins, pop.dirty]));

  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
