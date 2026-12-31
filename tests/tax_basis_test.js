const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8807, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('tax-show-statemisc', '1'); localStorage.setItem('tax-show-medical', '1'); localStorage.setItem('tax-show-business', '1'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8807/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8807/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const near = (x, y, e) => Math.abs(x - y) < (e || 0.01);
  const run = (o) => page.evaluate((o) => {
    taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0';
    for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = String((o.wages || [])[i] != null ? o.wages[i] : 10000); taxDoc.m.interest[i] = (o.interest || [])[i] != null ? String(o.interest[i]) : ''; taxDoc.m.bonus[i] = (o.bonus || [])[i] != null ? String(o.bonus[i]) : ''; }
    taxRerender();
    const c = taxCompute(taxDoc), sum = a => a.reduce((x, y) => x + y, 0), L = c.L, ded = c.fed.used;
    return { fedTax: c.R.fedTax, fedDue: c.R.fedDue, stTax: c.R.stateTax, stDue: c.R.stateDue, gross: c.R.gross, fica: c.R.fica, bonusWh: c.R.bonusFedWh, annDue: c.AN.fedDue, annTax: c.AN.fedTax, aTax: c.A.fedTax, annSt: c.AN.stateDue, sumTax: sum(c.R.fedTax), sumSt: sum(c.R.stateDue), ded, annFica: c.AN.fica, sumFica: sum(c.R.fica), annGross: c.AN.gross, bonusFed: c.AN.bonusFed };
  }, o);
  const T = (agi, ded) => page.evaluate(([a, d]) => taxBracketTax(Math.max(0, a - d), taxLaw(taxDoc.status, taxDoc.state).fedBrackets), [agi, ded]);
  // ---- 1) bonuses by month ----
  let base = await run({});
  let r = await run({ bonus: [0, 0, 30000] });
  ok('a bonus entered in March does not change any month\'s expected federal or state withholding', r.fedTax.every((x, i) => near(x, base.fedTax[i])) && r.stDue.every((x, i) => near(x, base.stDue[i])), JSON.stringify([base.fedTax.map(Math.round), r.fedTax.map(Math.round)]));
  ok('...and stays out of that month\'s gross income (regular pay only), but is in the year figure', near(r.gross[2], 10000) && near(r.gross[1], 10000) && near(r.annGross, 150000), JSON.stringify([r.gross[2], r.annGross]));
  ok('the bonus has its own withholding, in the month it is paid: 22% x 30,000', near(r.bonusWh[2], 6600) && r.bonusWh.filter((x, i) => i !== 2).every(x => x === 0), JSON.stringify(r.bonusWh));
  ok('FICA lands in the month the bonus is paid, and the months add up to the year', r.fica[2] > r.fica[1] + 2000 && near(r.sumFica, r.annFica), JSON.stringify([r.fica[1], r.fica[2], r.sumFica, r.annFica]));
  const dec = await run({ bonus: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 30000] });
  ok('when in the year the bonus is paid makes no difference to the annual figures', near(dec.annDue, r.annDue) && near(dec.bonusFed, r.bonusFed) && r.bonusFed > 0, JSON.stringify([dec.annDue, r.annDue]));
  // legacy yearly bonus carried into December
  const legacy = await page.evaluate(() => { const d = taxNormalize({ v: 1, bonus: '25000', m: { wages: Array(12).fill('10000') } }); return { dec: d.m.bonus[11], others: d.m.bonus.slice(0, 11).every(x => x === ''), hasOld: 'bonus' in d }; });
  ok('a copy saved with a single yearly bonus carries it into December', legacy.dec === '25000' && legacy.others && !legacy.hasOld, JSON.stringify(legacy));
  // ---- 2) interest: counts from the 1st of its month, spread forward ----
  const none = await run({});
  const e0 = none.fedTax[0];
  r = await run({ interest: [40, 40, 1000] });
  const T0 = await T(120000, base.ded), f1 = await T(120000 + 40, base.ded), f2 = await T(120000 + 80, base.ded), f3 = await T(120000 + 1080, base.ded);
  const E0 = f1 / 12, E1 = (f2 - E0) / 11, E2 = (f3 - E0 - E1) / 10, E3 = (f3 - E0 - E1 - E2) / 9;
  ok('month 1 already reflects the $40 received in it (assumed to arrive on the 1st)', r.fedTax[0] > e0 + 0.2 && near(r.fedTax[0], E0), JSON.stringify([r.fedTax[0], e0, E0]));
  ok('each month = forecast with the interest received through THAT month, less what earlier paystubs withheld, over the months left', near(r.fedTax[0], E0) && near(r.fedTax[1], E1) && near(r.fedTax[2], E2) && near(r.fedTax[3], E3), JSON.stringify([r.fedTax.slice(0, 4).map(x => x.toFixed(2)), [E0, E1, E2, E3].map(x => x.toFixed(2))]));
  ok('the $1,000 month steps up in its own month, and stays there (caught up by year-end)', r.fedTax[2] - r.fedTax[1] > 8 && near(r.fedTax[3], r.fedTax[4]) && near(r.fedTax[3], r.fedTax[11]), JSON.stringify(r.fedTax.map(x => x.toFixed(2))));
  ok('the months add up to the whole-year tax', near(r.sumTax, r.aTax), JSON.stringify([r.sumTax, r.aTax]));
  ok('the annual tax is the full-year figure either way', near(r.annTax, await T(120000 + 1080, base.ded)), JSON.stringify([r.annTax]));
  const late = await run({ interest: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1000] });
  ok('interest received in December is covered by December\'s own paystub (assumed on the 1st), so the months add up to the year', near(late.sumTax, late.aTax) && late.fedTax.slice(0, 11).every(x => near(x, e0)) && late.fedTax[11] > e0 + 50, JSON.stringify([late.sumTax, late.aTax, late.fedTax[11]]));
  ok('the same rule drives the state months', r.stTax[0] > none.stTax[0] && r.stTax[2] > r.stTax[1] + 1, JSON.stringify(r.stTax.map(x => x.toFixed(2))));
  // ---- 3) Monthly Basis column ----
  await run({ bonus: [0, 0, 30000], interest: [40] });
  const bs = await page.evaluate(() => {
    const head = [...document.querySelectorAll('#tax-month-table thead th')].map(t => t.textContent);
    const chip = {}; document.querySelectorAll('#tax-month-table tbody tr').forEach(tr => { if (tr.classList.contains('tax-sec')) return; const l = [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(); chip[l] = (tr.cells[1].querySelector('.tax-bchip') || {}).textContent || ''; });
    const cellCounts = [...document.querySelectorAll('#tax-month-table tbody tr:not(.tax-sec)')].every(tr => [...tr.cells].reduce((n, c) => n + c.colSpan, 0) === 15);
    const secSpan = [...document.querySelectorAll('#tax-month-table tr.tax-sec')].every(tr => tr.cells[1].colSpan === 14);
    return { head, chip, cellCounts, secSpan, legend: document.querySelector('.tax-legend').textContent, title: document.querySelector('#tax-month-table .tax-bchip').getAttribute('data-tip') };
  });
  ok('a "Monthly Basis" column sits right after the label, before Est. Annual', bs.head[1] === 'Monthly Basis' && bs.head[2] === 'Est. Annual' && bs.head.length === 15, bs.head.join('|'));
  ok('every row spans 15 columns (the deductions-total rows merge their month cells); section rows span the 14 after the label', bs.cellCounts && bs.secSpan);
  ok('Wages, FSA/HSA, Medical Premiums, 401(k) = In-Month', ['Wages', 'FSA / HSA Contributions', 'Medical Premiums', '401(k) / IRA Contributions'].every(l => bs.chip[l] === 'In-Month'), JSON.stringify(bs.chip));
  ok('Bonuses = Off-Cycle; Interest & Incentives and Business Income = YTD → Later', bs.chip['Bonuses'] === 'Off-Cycle' && bs.chip['Interest & Incentives'] === 'YTD → Later' && bs.chip['Business Income'] === 'YTD → Later', JSON.stringify([bs.chip['Bonuses'], bs.chip['Interest & Incentives']]));
  ok('Federal / State Income Tax = In-Month → Later; deductions and credits = Annual ÷ 12; Bonuses = Off-Cycle', bs.chip['Federal Income Tax'] === 'In-Month \u2192 Later' && bs.chip['State Income Tax'] === 'In-Month \u2192 Later' && bs.chip['Federal Credits'] === 'Annual ÷ 12' && bs.chip[Object.keys(bs.chip).find(k => k.startsWith('Student Loan Interest'))] === 'Annual ÷ 12' && bs.chip['Bonuses'] === 'Off-Cycle', JSON.stringify(bs.chip));
  ok('subtotal rows: income / AGI / taxable / FICA Total are Actual, the Due rows In-Month, the Expected bills YTD; Total Tax (a blend of estimates and actuals) has none', ['Gross Income', 'Modified Adjusted Gross Income (MAGI)', 'Adjusted Gross Income (AGI)', 'Federal Taxable Income', 'State AGI', 'State Taxable Income', 'FICA Total'].every(k => bs.chip[k] === 'Actual') && bs.chip['Total Tax'] === '' && bs.chip['Federal Income Tax Due'] === 'In-Month' && bs.chip['State Income Tax Due'] === 'In-Month' && bs.chip['Expected Federal Tax Bill'] === 'YTD' && bs.chip['Expected State Tax Bill'] === 'YTD');
  ok('each chip explains itself on hover, and the legend lists the values', bs.title.length > 20 && /In-Month/.test(bs.legend) && /Off-Cycle/.test(bs.legend) && /YTD/.test(bs.legend) && /In-Month \u2192 Later/.test(bs.legend) && /YTD/.test(bs.legend), bs.title);
  // the Bonuses row: months editable, annual read-only
  const bon = await page.evaluate(() => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /Bonuses/.test(t.cells[0].textContent)); return { annualInput: !!tr.cells[2].querySelector('input'), monthInputs: tr.querySelectorAll('input.tax-cell').length, ann: tr.cells[2].textContent }; });
  ok('Bonuses: twelve month cells to type into, and an Est. Annual that is just the total', bon.monthInputs === 12 && !bon.annualInput && bon.ann === '$30,000', JSON.stringify(bon));
  await page.locator('#tax-month-table tr:has-text("Bonuses") input.tax-cell').nth(5).click(); await page.keyboard.type('5000'); await page.keyboard.press('Tab'); await page.waitForTimeout(400);
  ok('typing a bonus in June stores it in that month and the total follows', await page.evaluate(() => taxDoc.m.bonus[5]) === '5000' && (await page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /Bonuses/.test(t.cells[0].textContent)).cells[2].textContent)) === '$35,000');
  await page.screenshot({ path: require('./lib').shot('tax_basis.png'), clip: { x: 0, y: 220, width: 1400, height: 520 } });
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); srv.close(); process.exit(fails ? 1 : 0);
})();
