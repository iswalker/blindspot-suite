const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8802, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8802/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8802/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const run = (wages, dep, st, extra) => page.evaluate(([w, dep, st, extra]) => { taxDoc = taxNewDoc(); taxDoc.state = st; taxDoc.dependents = dep; w.forEach((x, i) => taxDoc.m.wages[i] = String(x)); if (extra) extra(); taxRerender(); const c = taxCompute(taxDoc), R = c.R, sum = a => a.reduce((x, y) => x + y, 0); return { cr: R.fedCredits, tax: R.fedTax, due: R.fedDue, scr: R.stateCredits, sdue: R.stateDue, stax: R.stateTax, applied: c.cr.applied, sapplied: c.sc.applied, annDue: c.A.fedDue, sumDue: sum(R.fedDue), sumCr: sum(R.fedCredits), sumSDue: sum(R.stateDue), annSDue: c.A.stDue }; }, [wages, dep, st, extra]);
  const flat = (a, v) => a.every(x => Math.abs(x - v) < 0.01);
  const uneven = [8000, 8000, 8000, 8000, 9000, 14000, 13000, 13000, 13000, 12000, 12500, 11500];
  let r = await run(uneven, '2', 'DE');
  ok('uneven wages, 2 dependents: federal credits are the same every month (annual / 12)', r.applied > 0 && flat(r.cr, r.applied / 12), JSON.stringify(r.cr.map(Math.round)));
  ok('the months still add up: credits to the annual figure, due to the annual due', Math.abs(r.sumCr - r.applied) < 0.01 && Math.abs(r.sumDue - r.annDue) < 0.01, JSON.stringify([r.sumCr, r.applied, r.sumDue, r.annDue]));
  ok('monthly due = that month\'s tax - the flat credit', r.due.every((d, i) => Math.abs(d - (r.tax[i] - r.applied / 12)) < 0.01));
  ok('state credits are flat too, and add up', flat(r.scr, r.sapplied / 12) && Math.abs(r.sumSDue - r.annSDue) < 0.01, JSON.stringify(r.scr.map(Math.round)));
  // a month with no income can't use a credit: it moves to the others
  const gap = [10000, 10000, 0, 10000, 10000, 10000, 10000, 10000, 10000, 10000, 10000, 10000];
  r = await run(gap, '4', 'DE');
  ok('a month with no income takes no credit; no month takes more than its tax; none of it is lost; the months that are not limited by their tax share equally', r.cr[2] === 0 && r.cr.every((x, i) => x <= r.tax[i] + 1e-6) && Math.abs(r.sumCr - r.applied) < 0.01 && Math.abs(r.sumDue - r.annDue) < 0.01 && (() => { const free = r.cr.filter((x, i) => x < r.tax[i] - 0.01); return free.length > 0 && free.every(x => Math.abs(x - free[0]) < 0.01); })(), JSON.stringify([r.cr.map(Math.round), r.tax.map(Math.round)]));
  ok('no month\'s due is negative', r.due.every(d => d > -1e-9) && r.sdue.every(d => d > -1e-9), JSON.stringify(r.due.map(Math.round)));
  // credits larger than the tax: limited to the tax, months never negative
  r = await run([2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000], '4', 'DE');
  ok('credits bigger than the tax: annual due is 0, every month is 0 or more, nothing over-credited', r.annDue < 0.01 && r.due.every(d => d > -1e-6) && Math.abs(r.sumCr - r.applied) < 0.01 && r.cr.every((x, i) => x <= r.tax[i] + 1e-6), JSON.stringify([r.applied, r.cr.map(Math.round), r.tax.map(Math.round)]));
  // even wages: unchanged from before
  r = await run(Array(12).fill(10000), '0', 'DE');
  ok('even wages: due is flat as before', flat(r.due, r.annDue / 12) && flat(r.cr, r.applied / 12), JSON.stringify(r.due.map(Math.round)));
  // table shows it
  await run(uneven, '2', 'DE');
  const cells = await page.evaluate(() => [...[...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /Federal Credits/.test(t.cells[0].textContent)).cells].slice(3).map(c => c.textContent));
  ok('the table row shows the same figure in all twelve months', new Set(cells).size === 1 && cells.length === 12, cells.join());
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
