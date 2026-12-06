// Liquid Balances and Net Worth charts: Cash / Checking / Savings accounts are always Assets, even when overdrawn.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8871, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8871/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8871/'); await page.waitForTimeout(900);

  const res = await page.evaluate(() => {
    const MK = dtKey(new Date());
    const info = { C1: { name: 'Chk', type: 'checking', balance: -500, closed: false, on_budget: true }, S1: { name: 'Sav', type: 'savings', balance: 1000, closed: false, on_budget: true },
      H1: { name: 'Cash', type: 'cash', balance: -50, closed: false, on_budget: true }, D1: { name: 'Visa', type: 'creditCard', balance: -300, closed: false, on_budget: true },
      L1: { name: 'Loan', type: 'autoLoan', balance: -2000, closed: false, on_budget: false }, P1: { name: 'Fund', type: 'otherAsset', balance: 400, closed: false, on_budget: false } };
    const list = Object.keys(info).map(id => Object.assign({ id }, info[id]));
    state.data = Object.assign({}, state.data || {}, { allAccountsInfo: info, lwAccounts: list, nwAccounts: list, acctTxns: {}, acctTxnsTracking: {}, allKeys: [MK] });
    state.lwSelectedAccounts = {}; state.nwSelectedAccounts = {}; list.forEach(a => { state.lwSelectedAccounts[a.id] = true; state.nwSelectedAccounts[a.id] = true; });
    state.lwFromKey = MK; state.lwToKey = MK; state.nwFromKey = MK; state.nwToKey = MK;
    state.lwExcludeBudgeted = false; state.lwExcludeDistribution = false; state.lwExcludeTracking = false; state.lwPipelineMode = '';
    const got = {};
    const orig = renderLwSummary;
    renderLwSummary = function(nw, a, d, ch, cp, target) { got[target || 'lw'] = [nw, a, d]; };
    renderLiquidWorth(); renderNetWorthBody();
    renderLwSummary = orig;
    return { got, side: list.map(a => [a.name, lwIsAssetSide(a, a.balance)]) };
  });
  console.log(JSON.stringify(res));
  ok('Liquid Balances: overdrawn Checking (-500) and Cash (-50) stay in Assets with Savings and the fund (Assets 1000 - 500 - 50 + 400 = 850); the credit card and loan are Debts (-2300)', res.got.lw && res.got.lw[1] === 850 && res.got.lw[2] === -2300 && res.got.lw[0] === -1450, JSON.stringify(res.got.lw));
  ok('Net Worth: the same (Assets 850; Debts -300 - 2000 = -2300)', res.got['nw-summary-card'] && res.got['nw-summary-card'][1] === 850 && res.got['nw-summary-card'][2] === -2300, JSON.stringify(res.got['nw-summary-card']));
  ok('the net figure is unchanged by where an account sits (Net Worth 850 - 2300 = -1450)', res.got['nw-summary-card'] && res.got['nw-summary-card'][0] === -1450, JSON.stringify(res.got['nw-summary-card']));
  ok('only Cash, Checking and Savings are held to Assets by type; a negative credit card or loan is not (and an asset-type account like Fund follows its sign)', res.side.filter(x => x[1]).map(x => x[0]).sort().join() === 'Cash,Chk,Fund,Sav', JSON.stringify(res.side));
  ok('an overdrawn checking account is an asset by type but a negative credit card is a debt', await page.evaluate(() => lwIsAssetSide({ type: 'checking' }, -1) && !lwIsAssetSide({ type: 'creditCard' }, -1) && lwIsAssetSide({ type: 'creditCard' }, 1) && !lwIsAssetSide({ type: 'otherAsset' }, -1)));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
