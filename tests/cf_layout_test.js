// The transaction pane: closes on tab changes, outside clicks and Esc, on Cash Flow and Account Summary.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8883, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8883/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8883/'); await page.waitForTimeout(900);

  await page.evaluate(() => {
    const keys = ['2026-09', '2026-10'], piv = (o) => { const r = {}; keys.forEach((k, i) => { r[k] = o[i]; }); return r; };
    const d = Object.assign({}, state.data || {}, { allKeys: keys, incomeAcctPivot: {}, incomePayeePivot: null,
      groupPivot: { 'Daily Flow': piv([500, 500]) }, catPivot: { 'Daily Flow': { Food: piv([500, 500]) } }, activeCats: { 'Daily Flow': ['Food'] },
      reconTxns: {}, regTxns: { '2026-09': { 'Daily Flow': { Food: [{ account: 'Chk', date: '09/05/2026', payee: 'Shop', memo: 'm', outflow: 500, inflow: 0 }] } } }, pendingTxns: [], catIdAllTxns: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {} });
    keys.forEach(k => { d.incomeAcctPivot[k] = { Checking: 10000 }; });
    state.data = d; state.selectedAccounts = { Checking: true, Chk: true }; state.fromKey = keys[0]; state.toKey = keys[1]; state.expanded = {};
    switchTab('margin'); renderTable();
  });
  await page.waitForTimeout(300);
  await page.setViewportSize({ width: 1300, height: 700 });
  // Settings: the renamed shading toggle and the new Actionable Income toggle
  const st = await page.evaluate(() => {
    const block = document.querySelector('.settings-tab-block[data-tab="margin"]');
    const lab = (id) => { const e = document.getElementById(id); return e ? e.closest('label').textContent.replace(/\s+/g, ' ').trim() : null; };
    return { shade: lab('shade-toggle'), act: lab('show-actionable-toggle'), inMargin: !!block.querySelector('#show-actionable-toggle'), actChecked: document.getElementById('show-actionable-toggle').checked, any: document.getElementById('settings-panel').textContent.includes('Row Shading'), stored: localStorage.getItem('show-actionable') };
  });
  ok('"Row Shading" is now "Cell Shading", and no "Row Shading" is left in Settings', st.shade === 'Cell Shading' && !st.any, JSON.stringify(st));
  ok('Settings has "Show Actionable Income", in the Cash Flow block, off by default', st.act === 'Show Actionable Income' && st.inMargin && st.actChecked === false && st.stored === null, JSON.stringify(st));
  const rowsOf = () => page.evaluate(() => [...document.querySelectorAll('#main-table tbody tr')].map(r => r.cells[0].textContent.replace(/\s+/g, ' ').trim().replace(/^[▶▼] /, '')));
  let labels = await rowsOf();
  ok('the Actionable Income row is not in the table by default', labels.indexOf('Actionable Income') === -1, labels.join('|'));
  await page.evaluate(() => { const t = document.getElementById('show-actionable-toggle'); t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); });
  labels = await rowsOf();
  ok('switching it on shows the row, between Base Operations and Decided Expenses', labels.indexOf('Actionable Income') > labels.lastIndexOf('Base Operations') && labels.indexOf('Actionable Income') < labels.indexOf('Decided Expenses'), labels.join('|'));
  ok('and the choice is remembered', await page.evaluate(() => localStorage.getItem('show-actionable') === '1' && state.showActionable === true));
  await page.evaluate(() => { const t = document.getElementById('show-actionable-toggle'); t.checked = false; t.dispatchEvent(new Event('change', { bubbles: true })); });
  labels = await rowsOf();
  ok('switching it off removes the row again', labels.indexOf('Actionable Income') === -1 && await page.evaluate(() => localStorage.getItem('show-actionable') === '0'));

  // Summary is the top of the report
  ok('Summary is first: Net Retained is the first row and the Income section starts after it; the Reconciliation stays at the bottom, after the Margin section', labels[0] === 'Net Retained' && labels.indexOf('Income') > labels.indexOf('Flexible Cash Flow') && labels.indexOf('Total Income') > labels.indexOf('Income') && labels.indexOf('Margin') > labels.indexOf('Total Income') && labels.indexOf('Reconciliation') > labels.indexOf('Margin') && labels.indexOf('Last Month Liquid Balances') > labels.indexOf('Reconciliation'), labels.join('|'));
  const lbl = () => page.evaluate(() => { const l = document.getElementById('cf-section-label'); return { t: l.textContent, c: l.style.color }; });
  let l0 = await lbl();
  ok('at the top the pinned header says Summary, in black', l0.t === 'Summary' && /^(#000|rgb\(0, 0, 0\))$/.test(l0.c), JSON.stringify(l0));
  await page.evaluate(() => { const r = [...document.querySelectorAll('#main-table tr.sec-hdr')].find(x => x.cells[0].textContent.trim() === 'Income'); window.scrollTo(0, r.getBoundingClientRect().top + window.scrollY + 40); updateCfSectionLabel(); });
  l0 = await lbl();
  ok('scrolled to Income it follows to Income, in green', l0.t === 'Income' && /rgb\(46, 125, 50\)/.test(l0.c), JSON.stringify(l0));
  await page.evaluate(() => { const r = [...document.querySelectorAll('#main-table tr.sec-hdr')].find(x => x.cells[0].textContent.trim() === 'Distribution'); window.scrollTo(0, r.getBoundingClientRect().top + window.scrollY + 40); updateCfSectionLabel(); });
  l0 = await lbl();
  ok('...and to Distribution further down, in its own colour', l0.t === 'Distribution' && /rgb\(21, 101, 192\)/.test(l0.c), JSON.stringify(l0));
  await page.evaluate(() => { window.scrollTo(0, 0); updateCfSectionLabel(); });
  l0 = await lbl();
  ok('back at the top it is Summary again', l0.t === 'Summary', JSON.stringify(l0));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
