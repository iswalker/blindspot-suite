const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8804, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8804/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8804/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const run = (wages, bonus, wh) => page.evaluate(([w, bonus, wh]) => {
    taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0'; taxDoc.m.bonus[11] = bonus || '';
    w.forEach((x, i) => taxDoc.m.wages[i] = x === null ? '' : String(x));
    if (wh) wh.forEach((x, i) => taxDoc.w.fed[i] = x === null ? '' : String(x));
    taxRerender();
    const c = taxCompute(taxDoc), sum = a => a.reduce((x, y) => x + y, 0), L = c.L, ded = c.fed.used + c.A.qbi;
    const T = agi => taxBracketTax(Math.max(0, agi - ded), L.fedBrackets);
    return { tax: c.R.fedTax, due: c.R.fedDue, annTax: c.AN.fedTax, annDue: c.AN.fedDue, aTax: c.A.fedTax, aDue: c.A.fedDue, aTotal: c.A.total, anTotal: c.AN.total, taxable: c.A.fedTaxable, bonusFed: c.AN.bonusFed, exp: c.expMonths, ded, T0: T(12 * w[0]), fn: null,
      tOf: null, sumTax: sum(c.R.fedTax), sumDue: sum(c.R.fedDue), regDue: c.AN.fedDue - c.AN.bonusFed, T: null };
  }, [wages, bonus, wh]);
  const T = (agi, ded) => page.evaluate(([a, d]) => taxBracketTax(Math.max(0, a - d), taxLaw(taxDoc.status, taxDoc.state).fedBrackets), [agi, ded]);
  const near = (x, y, e) => Math.abs(x - y) < (e || 0.01);
  // steady pay: same as before
  let r = await run(Array(12).fill(8000));
  ok('steady pay: every month is the year\'s tax / 12, and they add up', r.tax.every(x => near(x, r.aTax / 12)) && near(r.sumTax, r.aTax), JSON.stringify(r.tax.map(Math.round)));
  // the example: 96k pace for six months, then a raise to 144k pace
  r = await run([8000, 8000, 8000, 8000, 8000, 8000, 12000, 12000, 12000, 12000, 12000, 12000]);
  const e0 = (await T(96000, r.ded)) / 12, f6 = await T(48000 + 12000 * 6, r.ded), e6 = (f6 - 6 * e0) / 6;
  ok('before the raise each paystub reflects the 96k pace: tax(96k) / 12', r.tax.slice(0, 6).every(x => near(x, e0)), JSON.stringify([r.tax.slice(0, 6).map(Math.round), Math.round(e0)]));
  ok('after the raise the months go up: forecast (48k + 6 x 12k = 120k) less what was expected so far, over the 6 months left', r.tax.slice(6).every(x => near(x, e6)) && e6 > e0, JSON.stringify([r.tax.slice(6).map(Math.round), Math.round(e6)]));
  ok('and the months still add up to the year\'s tax', near(r.sumTax, r.aTax), JSON.stringify([r.sumTax, r.aTax]));
  // earlier months never change when later pay changes
  const before = r.tax.slice(0, 6);
  r = await run([8000, 8000, 8000, 8000, 8000, 8000, 20000, 20000, 20000, 20000, 20000, 20000]);
  ok('a bigger later raise changes only the later months; the earlier paystubs stay as they were', r.tax.slice(0, 6).every((x, i) => near(x, before[i])), JSON.stringify([before.map(Math.round), r.tax.slice(0, 6).map(Math.round)]));
  // annual untouched
  r = await run([8000, 8000, 8000, 8000, 8000, 8000, 12000, 12000, 12000, 12000, 12000, 12000]);
  ok('the annual figures are the whole-year calculation: tax(annual taxable), due, total', near(r.annTax, await T(r.taxable + r.ded, r.ded)) && near(r.annTax, r.aTax) && near(r.annDue, r.aDue) && near(r.anTotal, r.aTotal), JSON.stringify([r.annTax, r.aTax, r.annDue, r.aDue]));
  // pay cut: nothing negative
  r = await run([12000, 12000, 12000, 12000, 12000, 12000, 6000, 6000, 6000, 6000, 6000, 6000]);
  ok('a pay cut: no month goes negative', r.tax.every(x => x >= 0) && r.due.every(x => x >= -1e-6), JSON.stringify(r.tax.map(Math.round)));
  // partial year: months without income show nothing; annual unchanged by the method
  r = await run([8000, 8000, 8000, 8000, 8000, 8000, null, null, null, null, null, null]);
  ok('months not entered yet show $0; entered ones forecast the year at that pace', r.tax.slice(6).every(x => x === 0) && r.tax.slice(0, 6).every(x => near(x, e0)), JSON.stringify(r.tax.map(Math.round)));
  ok('the annual column is still the tax on what is entered (six months)', near(r.annTax, await T(48000, r.ded)) && near(r.annTax, r.aTax), JSON.stringify([r.annTax, r.aTax]));
  // bonus effect still reconciles
  r = await run([8000, 8000, 8000, 8000, 8000, 8000, 12000, 12000, 12000, 12000, 12000, 12000], '30000');
  ok('with a bonus: regular months add up to the regular-pay year, and the bonus effect is the difference', near(r.sumDue, r.regDue) && r.bonusFed > 0, JSON.stringify([r.sumDue, r.regDue, r.bonusFed]));
  // validation use: expected bill months = what it should have been less what was withheld
  r = await run([8000, 8000, 8000, 8000, 8000, 8000, 12000, 12000, 12000, 12000, 12000, 12000], '', [null, null, null, null, null, null, null, null, null, null, null, null]);
  const w = r.due.map(x => Math.round(x));
  r = await run([8000, 8000, 8000, 8000, 8000, 8000, 12000, 12000, 12000, 12000, 12000, 12000], '', w.slice(0, 6).concat([null, null, null, null, null, null]));
  ok('withholding exactly what each paystub should have gives 0 in those months', r.exp && r.exp.slice(0, 6).every(x => Math.abs(x) <= 3), JSON.stringify(r.exp && r.exp.map(Math.round)));
  const cells = await page.evaluate(() => { const row = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /^\s*.?\s*Federal Income Tax\b/.test(t.cells[0].textContent) && !/Due/.test(t.cells[0].textContent)); return [...row.cells].slice(2).map(c => c.textContent); });
  ok('the table row renders the monthly figures', cells.length === 13 && cells.slice(1).every(x => /^\$/.test(x)), cells.join());
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
