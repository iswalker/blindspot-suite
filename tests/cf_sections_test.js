const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {}, catIdToName: {c1:'Costco', c2:'Pantry', c3:'Food', c4:'Fed', c5:'Roth', c6:'Inflow: Ready to Assign'}, catIdToGroup: {c1:'Stock-Ups', c2:'Stock-Ups', c3:'Daily Flow', c4:'Taxes', c5:'Non-Liquid Savings', c6:'Internal Master Category'} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const row = (id, metric, type, text) => ({ id, metric, type, text, section: 'Usage', amount: '', unit: '', multiplier: null, track_against: '', date_range: '', assoc_category_ids: '', past_value: 0, notes: '', old_account_ids: '', old_category_ids: '', position: id });
let CFG = [row(1, 'Usage Migrated', 'Marker', ''), row(2, 'Messup', 'Tag', '#oops'), row(3, 'Decided Expenses Group', 'Category Group', 'Stock-Ups')];
(async () => {
  await new Promise(r => srv.listen(8861, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: CFG }) }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8861/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8861/'); await page.waitForTimeout(1200);

  const render = (mapped) => page.evaluate((mapped) => {
    const keys = ['2026-09', '2026-10'], piv = (o) => { const r = {}; keys.forEach((k, i) => { r[k] = o[i]; }); return r; };
    const sg = { 'Stock-Ups': piv([300, 200]) }, sc = { 'Stock-Ups': { Costco: piv([200, 100]), Pantry: piv([100, 100]) } };
    const d = Object.assign({}, state.data || {}, {
      allKeys: keys, incomeAcctPivot: {}, incomePayeePivot: null,
      groupPivot: Object.assign({ 'Daily Flow': piv([500, 500]) }, mapped ? sg : {}),
      catPivot: Object.assign({ 'Daily Flow': { Food: piv([500, 500]) } }, mapped ? sc : {}),
      activeCats: Object.assign({ 'Daily Flow': ['Food'] }, mapped ? { 'Stock-Ups': ['Costco', 'Pantry'] } : {}),
      reconTxns: {}, regTxns: {}, pendingTxns: [], catIdAllTxns: {},
      otherGroupPivot: mapped ? {} : sg, otherCatPivot: mapped ? {} : sc, otherActiveCats: mapped ? {} : { 'Stock-Ups': ['Costco', 'Pantry'] }
    });
    keys.forEach((k, i) => { d.incomeAcctPivot[k] = { Checking: [10000, 10000][i] }; });
    state.data = d; state.selectedAccounts = { Checking: true }; state.fromKey = keys[0]; state.toKey = keys[1];
    renderTable();
    const rows = [...document.querySelectorAll('#main-table tbody tr')];
    const idx = (t) => rows.findIndex(r => r.cells[0].textContent.trim().endsWith(t));
    const cells = (i) => i < 0 ? null : [...rows[i].cells].slice(1).map(c => c.textContent.replace(/\s+/g, ' ').trim());
    return { eg: EXPENSE_GROUPS.slice(), dist: DIST_GROUPS.slice(), cfg: (state.catConfig || []).filter(c => c.type === 'Category Group').map(c => c.usedFor + '=' + c.id),
      decided: idx('Decided Expenses'), stock: idx('Stock-Ups'), other: rows.findIndex(r => /^Untracked/.test(r.cells[0].textContent.trim())), dcells: cells(idx('Decided Expenses')), scells: cells(idx('Stock-Ups')), daily: idx('Daily Flow'), base: idx('Base Operations'), net: idx('Net Margin') };
  }, mapped);

  let o = await render(true); console.log(JSON.stringify(o));
  ok('config row reached state.catConfig', o.cfg.indexOf('Decided Expenses Group=Stock-Ups') !== -1, JSON.stringify(o.cfg));
  ok('Stock-Ups joins the tracked groups, listed with the other Decided Expenses groups', o.eg.length === 14 && o.eg.indexOf('Stock-Ups') === o.eg.indexOf('Business') + 1 && o.eg.indexOf('Taxes') === 0, o.eg.join('|'));
  ok('Stock-Ups row sits in the Decided Expenses section, after the Decided Expenses total', o.decided >= 0 && o.stock > o.decided && (o.base < 0 || o.stock < o.base || o.base < o.decided), JSON.stringify([o.decided, o.stock, o.base]));
  ok('Decided Expenses total includes Stock-Ups (500 + 300 = 800 in Sep)', o.dcells && /800/.test(o.dcells[0]), JSON.stringify(o.dcells));
  ok('Stock-Ups shows its own amounts', o.scells && /300/.test(o.scells[0]) && /200/.test(o.scells[1]), JSON.stringify(o.scells));

  // not mapped: back in Untracked and out of the total
  await page.evaluate(() => { state.catConfig = state.catConfig.filter(c => !(c.type === 'Category Group' && /decided expenses group/i.test(c.usedFor))); });
  o = await render(false);
  ok('unmapped: EXPENSE_GROUPS back to the 13 built-in', o.eg.length === 13 && o.dist.length === 3, o.eg.length + '/' + o.dist.length);
  ok('unmapped: Decided Expenses total excludes it (500)', o.dcells && /500/.test(o.dcells[0]) && !/800/.test(o.dcells[0]), JSON.stringify(o.dcells));
  ok('unmapped: group lands under Untracked', o.other >= 0 && o.stock > o.other, JSON.stringify([o.other, o.stock]));

  // popover
  await page.evaluate(() => { dbCfgApplyAll(window.__cfg || dbCfg.all); applyConfigOverlays(); });
  const pop = await page.evaluate(() => {
    openUsageModal();
    const sec = document.getElementById('um-sec-cfsections');
    const sels = sec ? [...sec.querySelectorAll('select[data-cfgroup]')].map(s => ({ g: s.getAttribute('data-cfgroup'), v: s.value })) : null;
    const catGroupSection = [...document.querySelectorAll('#um-body .um-sec-t')].map(e => e.textContent);
    return { has: !!sec, sels, titles: catGroupSection, text: sec ? sec.textContent : '' };
  });
  console.log(JSON.stringify(pop));
  ok('popover has a Cash Flow sections block', pop.has, JSON.stringify(pop.titles));
  ok('Stock-Ups listed and preselected to Decided Expenses', pop.sels && pop.sels.some(s => s.g === 'Stock-Ups' && s.v === 'decided'), JSON.stringify(pop.sels));
  ok('every group is offered, built-in ones too, at their default section', pop.sels && pop.sels.some(s => s.g === 'Daily Flow' && s.v === 'decided') && pop.sels.some(s => s.g === 'Taxes' && s.v === 'dist') && pop.sels.some(s => s.g === 'Non-Liquid Savings' && s.v === 'net'), JSON.stringify(pop.sels));
  ok("YNAB's own Internal Master Category is not offered", pop.sels && !pop.sels.some(s => s.g === 'Internal Master Category'), JSON.stringify(pop.sels));
  ok('the mapping row is not duplicated in the generic Category groups block', !pop.titles.some(t => /^Category groups$/.test(t)), JSON.stringify(pop.titles));

  const ed = await page.evaluate(() => {
    const out = {};
    const sel = document.querySelector('select[data-cfgroup="Stock-Ups"]');
    out.saveInitial = document.getElementById('um-save').disabled;
    sel.value = 'dist'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    out.afterDist = usageWork.filter(r => r.text === 'Stock-Ups').map(r => r.metric);
    out.saveDirty = !document.getElementById('um-save').disabled;
    out.diff1 = JSON.stringify(usageDiff().updates.map(u => [u.id, u.metric]));
    sel.value = 'untracked'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    out.afterOther = usageWork.filter(r => r.text === 'Stock-Ups').length; out.diff2 = usageDiff().deletes.length;
    sel.value = 'decided'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    out.back = usageWork.filter(r => r.text === 'Stock-Ups').map(r => r.metric); out.diff3 = usageDiff();
    return out;
  });
  console.log(JSON.stringify(ed));
  ok('save disabled until something changes', ed.saveInitial === true);
  ok('choosing Distribution updates the existing row (keeps its id) and enables Save', ed.afterDist.length === 1 && ed.afterDist[0] === 'Distribution Group' && ed.saveDirty && ed.diff1 === '[[3,"Distribution Group"]]', JSON.stringify([ed.afterDist, ed.diff1]));
  ok('choosing Untracked (its default) deletes the row', ed.afterOther === 0 && ed.diff2 === 1);
  ok('re-choosing Decided Expenses adds it back as a new row', ed.back.length === 1 && ed.back[0] === 'Decided Expenses Group' && ed.diff3.inserts.length === 1 && ed.diff3.deletes.length === 1, JSON.stringify(ed.diff3));

  // distribution mapping renders in the Distribution section
  await page.evaluate(() => { closeUsageModal && (usageWork = null, document.getElementById('usage-modal').style.display = 'none'); });
  await page.evaluate(() => { state.catConfig = state.catConfig.filter(c => !/decided expenses group/i.test(c.usedFor)).concat([{ usedFor: 'Distribution Group', type: 'Category Group', id: 'Stock-Ups' }]); });
  o = await render(true);
  ok('Distribution mapping: tracked, and last in the Distribution list', o.eg.indexOf('Stock-Ups') !== -1 && o.dist.length === 4 && o.dist[3] === 'Stock-Ups', JSON.stringify([o.eg.length, o.dist]));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
