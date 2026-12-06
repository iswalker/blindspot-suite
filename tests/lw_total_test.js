// Liquid Balances: category groups linked to a "<name> Holding" key.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8868, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8868/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8868/'); await page.waitForTimeout(900);

  const res = await page.evaluate(() => {
    const MK = '2026-12';
    state.data = Object.assign({}, state.data || {}, {
      allAccountsInfo: { CUNJ: { name: 'Transfers+ | CUNJ', balance: 20000 } }, acctTxns: {}, acctTxnsTracking: {},
      lwAccounts: [{ id: 'CUNJ', name: 'Transfers+ | CUNJ', type: 'checking' }], allKeys: [MK],
      catIdToName: {}, catIdToGroup: {} });
    state.lwSelectedAccounts = { CUNJ: true }; state.lwExcludeBudgeted = true; state.lwExcludeDistribution = false; state.lwPipelineMode = ''; state.lwExcludeTracking = false;
    const row = (usedFor, type, id) => ({ usedFor, type, id, assocCatIds: [] });
    const bal = (links, footTracked) => {
      state.data.catAvailPivot = { 'Base Operations': { Rent: { [MK]: 6000 } }, 'Daily Flow': { Food: { [MK]: 500 } } };
      state.data.otherCatAvailPivot = {};
      const foot = { Insurance: { [MK]: 2000 } };
      if (footTracked) state.data.catAvailPivot['Footprint Exposure'] = foot; else state.data.otherCatAvailPivot['Footprint Exposure'] = foot;
      state.catConfig = [row('Base Operations Holding', 'Account', 'CUNJ')].concat(links.map(g => row('Base Operations Holding', 'Category Group', g)));
      applyGroupSections(); _lwHoldCache = null;
      return { bal: acctBalanceAt('CUNJ', MK), holder: lwPipelineBudgetHolderId(), reserve: lwHoldingReserve('CUNJ', MK), remainder: lwPipelineBudgetedAvailable(MK).total };
    };
    return { untrackedBefore: bal(['Base Operations'], false), untrackedAfter: bal(['Base Operations', 'Footprint Exposure'], false), trackedBefore: bal(['Base Operations'], true), trackedAfter: bal(['Base Operations', 'Footprint Exposure'], true) };
  });
  console.log(JSON.stringify(res));
  ok('untracked group: linking takes its 2000 off (17,500 -> 15,500)', res.untrackedBefore.bal === 20000 - 6000 - 500 && res.untrackedAfter.bal === res.untrackedBefore.bal - 2000, JSON.stringify([res.untrackedBefore, res.untrackedAfter]));
  ok('tracked group: it was already in the remaining-budgeted deduction, so linking it leaves the total as it was', res.trackedBefore.bal === 20000 - 6000 - 500 - 2000 && res.trackedAfter.bal === res.trackedBefore.bal, JSON.stringify([res.trackedBefore, res.trackedAfter]));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
