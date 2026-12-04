const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8782, r));
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1400, height: 900 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('tax-show-statemisc', '1'); localStorage.setItem('tax-show-medical', '1'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8782/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const run = (bonus) => page.evaluate((bonus) => {
    taxDoc = taxNewDoc(); for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '14000'; taxDoc.m.bonus[11] = bonus; taxDoc.dependents = '4'; for (let i = 0; i < 12; i++) taxDoc.m.sli[i] = '558.67';
    taxDoc.d.giving = '5000'; taxRerender();
    const c = taxCompute(taxDoc), sum = a => a.reduce((x, y) => x + y, 0);
    const sliCell = [...document.querySelectorAll('#tax-month-table tbody tr')].find(r => r.cells[0].textContent.includes('Student Loan Interest')).cells;
    return { sliAnn: c.AN.sli, sliMonths: c.R.sli.map(Math.round), sliCells: [...sliCell].slice(3).map(x => (x.querySelector('.tax-used, .tax-zero, .tax-entered') || x).textContent), magiFull: c.A.magi, magiRegMonths: sum(c.R.magi), fedDedMonths: Math.round(sum(c.R.fedDed)), fedDedAnn: Math.round(c.AN.fedDed), stDedMonths: Math.round(sum(c.R.stateDed)), stDedAnn: Math.round(c.AN.stateDed),
      regFed: sum(c.R.fedDue), annFed: c.AN.fedDue, bonusFed: c.AN.bonusFed, regSt: sum(c.R.stateDue), annSt: c.AN.stateDue, bonusSt: c.AN.bonusState, regFica: sum(c.R.fica), annFica: c.AN.fica, bonusFica: c.AN.bonusFica };
  }, bonus);
  const a = await run('50000');
  console.log('WITH BONUS', JSON.stringify({ sliAnn: a.sliAnn, sliMonths: a.sliMonths.join(), magiFull: Math.round(a.magiFull), magiRegMonths: Math.round(a.magiRegMonths) }));
  ok('the limit is passed for the year (MAGI 218,000, past 205,000), so the annual deduction is $0', Math.round(a.magiFull) === 218000 && a.sliAnn === 0, JSON.stringify(a));
  ok('and every month shows $0 too (it used to show $184-style amounts from regular pay alone)', a.sliMonths.every(x => x === 0) && a.sliCells.every(x => x === '$0'), a.sliMonths.join() + ' ' + a.sliCells.join());
  ok('the months are regular pay (MAGI by month adds up to 168,000, the bonus is only in the year figure of 218,000), and the deduction follows the year', Math.round(a.magiRegMonths) === 168000);
  ok('standard/itemized deductions also follow the year: months add up to the annual figure', a.fedDedMonths === a.fedDedAnn && a.stDedMonths === a.stDedAnn, JSON.stringify([a.fedDedMonths, a.fedDedAnn, a.stDedMonths, a.stDedAnn]));
  const near = (x, y) => Math.abs(x - y) < 0.01;
  ok('paystub-estimate months + "from bonuses" equal the year for federal and state; FICA months (bonus in the month paid) equal the year', near(a.regFed + a.bonusFed, a.annFed) && near(a.regSt + a.bonusSt, a.annSt) && near(a.regFica, a.annFica) && a.bonusFed > 0, JSON.stringify(a));
  const n = await run('');
  ok('with no bonus: the deduction is the partial one (MAGI 168,000, under 175,000 = 2,500), months match the year', Math.round(n.sliAnn) === 2500 && n.sliMonths.every(x => x === 208) && near(n.regFed, n.annFed) && n.bonusFed === 0, JSON.stringify([n.sliAnn, n.sliMonths.join()]));
  const m = await page.evaluate(() => { taxDoc.m.bonus[11] = '10000'; taxRerender(); const c = taxCompute(taxDoc); return { sli: Math.round(c.AN.sli), months: c.R.sli.map(Math.round).join(), magi: Math.round(c.A.magi) }; });
  ok('a bonus that only part-way reduces it (MAGI 178,000 -> 2,500 x (1 - 3/30)) is reflected the same in the year and the months', m.sli === 2250 && m.months === Array(12).fill(188).join(), JSON.stringify(m));
  ok('no errors', errs.length === 0, errs.join('|'));
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
