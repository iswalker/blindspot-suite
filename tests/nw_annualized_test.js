// Net Worth: the annualized % beside the period's change, and the Annualized column of the Monthly Change table.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8879, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8879/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8879/'); await page.waitForTimeout(900);

  // One savings account gaining 100 a month for 24 months (2025-01 .. 2026-12), 3000 now: net worth at month m = 3000 - 100 * (months after m).
  const setup = (from, to) => page.evaluate(([from, to]) => {
    const months = []; for (let y = 2025; y <= 2026; y++) for (let m = 1; m <= 12; m++) months.push(y + '-' + String(m).padStart(2, '0'));
    const tx = {}; months.forEach(k => { tx[k] = 100; });
    const info = { N1: { name: 'Savings', type: 'savings', balance: 3000, closed: false, on_budget: true } };
    const list = [Object.assign({ id: 'N1' }, info.N1)];
    state.data = Object.assign({}, state.data || {}, { allAccountsInfo: info, lwAccounts: list, nwAccounts: list, acctTxns: { N1: tx }, acctTxnsTracking: {}, allKeys: months });
    state.nwSelectedAccounts = { N1: true }; state.lwSelectedAccounts = { N1: true }; state.nwFromKey = from; state.nwToKey = to; state.nwPipelineMode = '';
    state.lwExcludeBudgeted = false; state.lwExcludeDistribution = false; state.lwExcludeTracking = false; state.lwPipelineMode = '';
    renderNetWorthBody();
    const net = (k) => 3000 - 100 * (months.length - 1 - months.indexOf(k));
    const ann = (a, b, n) => Math.pow(b / a, 12 / n) - 1;
    const rows = {}; [...document.querySelectorAll('#nw-table tbody tr')].forEach(r => { rows[r.cells[0].textContent.trim()] = r.cells[3] ? r.cells[3].textContent.trim() : null; });
    return { top: (document.querySelector('.nw-driver-overall .nw-driver-ann') || {}).textContent, topTitle: (document.querySelector('.nw-driver-overall .nw-driver-ann') || {}).title, others: [...document.querySelectorAll('.nw-driver-row:not(.nw-driver-overall) .nw-driver-ann')].map(e => e.textContent),
      head: [...document.querySelectorAll('#nw-table thead th')].map(t => t.textContent), rows, net: { a: net('2026-01'), b: net('2026-12'), c: net('2025-12') }, exp: {
        short: ann(net('2026-01'), net('2026-12'), 11), long: ann(net('2025-12'), net('2026-12'), 12), r202506: ann(net('2025-01'), net('2025-06'), 5), r202612: ann(net('2025-12'), net('2026-12'), 12), r202606: ann(net('2025-06'), net('2026-06'), 12) } };
  }, [from, to]);
  const f = (x, approx) => (approx ? '~' : '') + (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + '%';

  // a range shorter than 12 months: all of it, with a ~
  let o = await setup('2026-01', '2026-12');
  console.log(JSON.stringify({ top: o.top, rows: o.rows, head: o.head }));
  ok('top: a range under 12 months is annualized from the whole range, with a ~', o.top === f(o.exp.short, true) + '/yr', JSON.stringify([o.top, f(o.exp.short, true)]));
  ok('the other driver rows leave the column empty (it belongs to Overall)', o.others.every(t => t === ''), JSON.stringify(o.others));
  ok('its hover explains what it is', /Annualized/.test(o.topTitle) && /compounded/.test(o.topTitle) && /fewer than 12 months/.test(o.topTitle), o.topTitle);
  // a range longer than 12 months: the latest 12, exact
  o = await setup('2025-01', '2026-12');
  ok('top: a range over 12 months uses the latest 12 months, and needs no ~ (Dec 2025 to Dec 2026)', o.top === f(o.exp.long) + '/yr' && !/~/.test(o.top), JSON.stringify([o.top, f(o.exp.long)]));
  // monthly change table
  ok('the Monthly Change table has an Annualized column next to Monthly Change', o.head.join('|') === 'Month|Net Worth|Monthly Change|Annualized' || /Monthly Change\|Annualized/.test(o.head.join('|')), o.head.join('|'));
  ok('each row is annualized over the 12 months ending at that row\'s month, whatever the filter (Dec 2026)', o.rows['December 2026'] === f(o.exp.r202612), JSON.stringify([o.rows['December 2026'], f(o.exp.r202612)]));
  ok('a row with a full 12 months behind it has no ~ (Jun 2026)', o.rows['June 2026'] === f(o.exp.r202606), JSON.stringify([o.rows['June 2026'], f(o.exp.r202606)]));
  ok('a row without 12 months of data behind it is marked with ~ and uses what there is (Jun 2025: 5 months)', o.rows['June 2025'] === f(o.exp.r202506, true), JSON.stringify([o.rows['June 2025'], f(o.exp.r202506, true)]));
  ok('the very first month has nothing to annualize from', o.rows['January 2025'] === '—', o.rows['January 2025']);
  // the filter does not cut the table's window short: a range starting mid-way still annualizes its first row from before the range
  o = await setup('2026-06', '2026-12');
  ok('a row at the start of a short filter is still annualized from the 12 months before it (Jun 2026)', o.rows['June 2026'] === f(o.exp.r202606), JSON.stringify([o.rows['June 2026'], f(o.exp.r202606)]));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
