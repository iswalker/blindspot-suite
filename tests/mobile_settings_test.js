// Any category group can be placed in any Cash Flow section: the section's own totals follow.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8878, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8878/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8878/'); await page.waitForTimeout(900);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const keys = ['2026-09', '2026-10'], piv = (o) => { const r = {}; keys.forEach((k, i) => { r[k] = o[i]; }); return r; };
    const d = Object.assign({}, state.data || {}, { allKeys: keys, incomeAcctPivot: {}, incomePayeePivot: null,
      groupPivot: { 'Daily Flow': piv([500, 500]) }, catPivot: { 'Daily Flow': { Food: piv([500, 500]) } }, activeCats: { 'Daily Flow': ['Food'] },
      reconTxns: {}, regTxns: {}, pendingTxns: [], catIdAllTxns: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {} });
    keys.forEach(k => { d.incomeAcctPivot[k] = { Checking: 10000 }; });
    state.data = d; state.selectedAccounts = { Checking: true }; state.fromKey = keys[0]; state.toKey = keys[1]; state.expanded = {};
    switchTab('margin'); renderTable();
  });
  await page.waitForTimeout(500);
  const front = (tab) => page.evaluate((tab) => {
    switchTab(tab);
    const panel = document.getElementById('settings-panel');
    if (getComputedStyle(panel).display === 'none') document.getElementById('settings-gear-btn').click();
    const r = panel.getBoundingClientRect(), pts = [];
    for (let y = r.top + 40; y < r.bottom - 20; y += 40) { pts.push([r.left + 14, y]); pts.push([r.left + r.width - 14, y]); }
    const behind = pts.filter(([x, y]) => { const e = document.elementFromPoint(x, y); return !(e && panel.contains(e)); }).length;
    document.getElementById('settings-gear-btn').click();      // close it again
    return { shown: r.height > 50, points: pts.length, behind };
  }, tab);
  for (const [tab, name] of [['margin', 'Cash Flow'], ['taxes', 'Taxes'], ['acct-summary', 'Account Summary'], ['runway', 'Runway'], ['home', 'Current Month'], ['lw', 'Liquid Balances'], ['nw', 'Net Worth'], ['acct-history', 'Account History'], ['leverage', 'Leverage'], ['reconcile', 'Reconcile']]) {
    await page.waitForTimeout(200);
    const o = await front(tab);
    ok('on a phone the Settings panel is in front of everything on ' + name + ' (' + o.points + ' points checked, ' + o.behind + ' behind something)', o.shown && o.points > 4 && o.behind === 0, JSON.stringify(o));
  }
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
