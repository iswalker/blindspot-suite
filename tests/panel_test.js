// The transaction pane: closes on tab changes, outside clicks and Esc, on Cash Flow and Account Summary.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8874, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8874/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8874/'); await page.waitForTimeout(900);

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
  const shown = () => page.evaluate(() => document.getElementById('detail-pane').style.display === 'flex');
  const activeCells = () => page.evaluate(() => document.querySelectorAll('td.cell-active, .as-click.cell-active').length);
  const cells = page.locator('#main-table td.clickable');
  await cells.nth(0).click();
  const total = await page.evaluate(() => document.querySelectorAll('#main-table td.clickable').length);
  ok('Cash Flow: clicking a number opens the pane and marks the cell', await shown() && await activeCells() === 1);
  // switching tab closes it
  await page.evaluate(() => switchTab('home'));
  ok('switching tabs closes the open pane (and un-focuses the cell)', !(await shown()));
  await page.evaluate(() => switchTab('margin'));
  ok('...and it is still closed when you come back', !(await shown()) && await activeCells() === 0);
  // outside click closes and un-focuses
  await cells.nth(0).click(); 
  ok('opens again', await shown());
  await page.mouse.click(5, 300);
  ok('clicking outside the pane closes it and removes the focus from the cell', !(await shown()) && await activeCells() === 0);
  // clicking inside the pane does not close it
  await cells.nth(0).click();
  await page.click('#pane-title');
  ok('clicking inside the pane leaves it open', await shown());
  // the same cell toggles; another cell switches
  await cells.nth(0).click();
  ok('clicking the same number again closes it (once, not close-then-reopen)', !(await shown()));
  await cells.nth(0).click(); await cells.nth(1).click();
  ok('clicking another number switches the pane to it', await shown() && await activeCells() === 1);
  // Esc
  await page.keyboard.press('Escape');
  ok('Esc closes it and un-focuses the cell', !(await shown()) && await activeCells() === 0);

  // Account Summary
  await page.evaluate(() => {
    state.data = Object.assign({}, state.data, { allAccountsInfo: { A1: { name: 'Checking', balance: 1960 }, A2: { name: 'Savings', balance: 2000 }, A3: { name: 'Elsewhere', balance: 5 } }, acctTxnsList: { A1: [{ date: '2026-11-05', amount: 2000, payee: 'Employer', memo: 'pay' }], A2: [], A3: [] },
      catBalNow: { cat1: 700 }, catIdToName: { cat1: 'Rainy Day' }, catAcctNet: {},
      catIdAllTxns: { cat1: { '2026-10': [{ account: 'Checking', acctId: 'A1', date: '10/02/2026', payee: 'Cafe', memo: 'lunch', outflow: 40, inflow: 0 }, { account: 'Elsewhere', acctId: 'A3', date: '10/09/2026', payee: 'Hidden shop', memo: 'x', outflow: 5, inflow: 0 }], '2026-11': [{ account: 'Savings', acctId: 'A2', date: '11/20/2026', payee: 'Transfer', memo: 'in', outflow: 0, inflow: 700 }] } } });
    state.catConfig = [{ usedFor: 'Savings Reserve 1', type: 'Account', id: 'A1', assocCatIds: ['cat1'] }];
    state.asSelectedAccounts = { A1: true, A2: true, A3: true }; state.acctGroupMap = { A1: 'Cash', A2: 'Savings', A3: 'Hidden' }; state.acctSummaryOpen = { Cash: true, Savings: true }; state.asShowHidden = false;
    switchTab('acct-summary'); renderAcctSummary();
  });
  await page.waitForTimeout(500);
  const reserved = page.locator('.as-row.derived .as-abal.as-click');
  ok('a reserved line inside Savings is clickable too', await reserved.count() === 1);
  await reserved.click();
  const rv = await page.evaluate(() => ({ title: document.getElementById('pane-title').textContent, total: document.getElementById('pane-total').textContent, rows: [...document.querySelectorAll('#pane-tbody tr')].map(r => [...r.cells].map(c => c.textContent.trim()).join(' | ')) }));
  console.log(JSON.stringify(rv));
  ok('it shows that category\'s transactions, newest first, without the ones in Hidden accounts, and the reserved amount', /Rainy Day/.test(rv.title) && rv.rows.length === 2 && /11\/20\/2026 \| Transfer/.test(rv.rows[0]) && /10\/02\/2026 \| Cafe/.test(rv.rows[1]) && rv.total === 'Reserved $700.00', JSON.stringify(rv));
  await page.mouse.click(1000, 60);
  ok('Account Summary: clicking outside closes the pane and un-focuses the number', !(await shown()) && await activeCells() === 0);
  await page.locator('.as-abal.as-click[data-ref="a:A1"]').click();
  await page.keyboard.press('Escape');
  ok('Esc does the same there', !(await shown()) && await activeCells() === 0);
  // hover: a light grey pill, no underline
  const num = page.locator('.as-abal.as-click[data-ref="a:A1"]');
  await num.hover();
  await page.waitForTimeout(300);
  const hv = await num.evaluate(e => { const c = getComputedStyle(e); return { bg: c.backgroundColor, deco: c.textDecorationLine, radius: c.borderRadius }; });
  ok('hovering a number gives a light grey pill instead of a dotted underline', hv.bg !== 'rgba(0, 0, 0, 0)' && /^rgb\(23\d, 23\d, 23\d\)$/.test(hv.bg) && hv.deco === 'none' && parseFloat(hv.radius) > 8, JSON.stringify(hv));
  // leaving the tab closes it
  await num.click();
  await page.evaluate(() => switchTab('home'));
  ok('Account Summary pane closes on a tab change too', !(await shown()));

  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
