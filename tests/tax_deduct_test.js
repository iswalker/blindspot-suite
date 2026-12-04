const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8808, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('tax-show-statemisc', '1'); localStorage.setItem('tax-show-medical', '1'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8808/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8808/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const near = (x, y, e) => Math.abs(x - y) < (e || 0.01);
  const run = (o, st) => page.evaluate(([o, st]) => {
    taxDoc = taxNewDoc(); taxDoc.state = st || 'DE'; taxDoc.dependents = '0';
    for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '10000';
    Object.keys(o).forEach(k => o[k].forEach((v, i) => taxDoc.m[k][i] = v === null ? '' : String(v)));
    taxRerender();
    const c = taxCompute(taxDoc);
    return { fedItem: c.fed.itemized, fedStd: c.fed.std, fedUsed: c.fed.used, itemizing: c.fed.itemizing, stItem: c.st.itemized, stStd: c.st.std, stItemizing: c.st.itemizing, giving: c.fed.giving, mortgage: c.fed.mortgage, anFedItem: c.AN.fedItemized, anStItem: c.AN.stItemized, A: c.A.fedTaxable };
  }, [o, st]);
  const rows = () => page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => tr.classList.contains('tax-sec') ? '#' + tr.cells[0].textContent : { l: [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(), chip: (tr.cells[1].querySelector('.tax-bchip') || {}).textContent || '', ann: (tr.cells[2].querySelector('input') ? tr.cells[2].querySelector('input').value : tr.cells[2].textContent.replace('\u2713', '').trim()), ck: !!tr.cells[2].querySelector('.tax-check'), inputs: tr.querySelectorAll('input.tax-cell').length, cmp: ((tr.querySelector('.tax-compare') || {}).textContent || '').replace(/\s+/g, ' ').trim() }));
  // the old pane is gone; the section sits above Federal
  let r = await run({});
  const l = await rows(); const at = n => l.findIndex(x => (typeof x === 'string' ? x : x.l) === n);
  ok('the separate Deductions table and its heading are gone', await page.evaluate(() => !document.getElementById('tax-ded-table') && ![...document.querySelectorAll('.tax-sec-title')].some(t => t.textContent === 'Deductions')));
  ok('a Deductions section sits in the main table, between Adjustments and Federal', at('#Deductions') > at('#Adjustments') && at('#Deductions') < at('#Federal'), l.map(x => typeof x === 'string' ? x : x.l).join('|'));
  const names = ['Giving Over $600', 'Mortgage Interest', 'Property Taxes', 'Non-HSA Medical Over $9,000', 'Misc. Over $2,400'];
  ok('it has Giving, Mortgage Interest, Property Taxes, Medical and Misc. rows, each with twelve month cells to type into and the Annual ÷ 12 basis', names.every(n => { const x = l[at(n)]; return x && x.inputs === 12 && x.chip === 'Annual ÷ 12' && at(n) > at('#Deductions') && at(n) < at('#Federal'); }), JSON.stringify(names.map(n => l[at(n)])));
  ok('followed by one Federal and one Delaware Deductions Total row (standard and itemized together), above the Federal section', ['Federal Deductions Total', 'Delaware Deductions Total'].every(n => at(n) > at('#Deductions') && at(n) < at('#Federal')) && ['Federal Itemized Total', 'Federal Standard Deduction', 'Delaware Itemized Total', 'Delaware Standard Deduction'].every(n => at(n) === -1));
  // entering by month
  r = await run({ mortgage: Array(12).fill(2000), giving: [null, null, 5000], property: [null, null, null, null, null, 3000, null, null, null, null, null, 3000] });
  ok('monthly entries add up: mortgage 24,000 + giving 5,000 (above its floor) + property 6,000 (within SALT) is itemized over the 32,200 standard', r.itemizing && near(r.mortgage, 24000) && r.fedItem > r.fedStd && r.fedUsed === r.fedItem, JSON.stringify(r));
  let x = await rows();
  ok('the Est. Annual of each input row is the total of its months', x[at('Mortgage Interest')].ann === '$24,000' && x[at('Giving Over $600')].ann.endsWith('$4,400') && x[at('Property Taxes')].ann === '$6,000', JSON.stringify([x[at('Mortgage Interest')].ann, x[at('Giving Over $600')].ann]));
  ok('the used deduction is the total with the green check in front ("✓ $x"); only what it beat sits in the months ("vs. $32,200 standard")', x[at('Federal Deductions Total')].ck && x[at('Delaware Deductions Total')].ck && x[at('Federal Deductions Total')].cmp === 'vs. $32,200 standard' && x[at('Delaware Deductions Total')].cmp === 'vs. $6,500 standard', JSON.stringify([x[at('Federal Deductions Total')], x[at('Delaware Deductions Total')]]));
  ok('the total shown is the larger of the two (the deduction used)', x[at('Federal Deductions Total')].ann === await page.evaluate(v => taxFmt(v), r.fedUsed) && near(r.fedUsed, r.fedItem), JSON.stringify([x[at('Federal Deductions Total')].ann, r.fedUsed]));
  // standard larger
  r = await run({ mortgage: [null, null, null, null, null, null, null, null, null, null, null, 1000] }); x = await rows();
  ok('small deductions: the standard is the total and the comparison shows what it beat (itemized)', !r.itemizing && /^vs\. \$[\d,]+ itemized$/.test(x[at('Federal Deductions Total')].cmp) && x[at('Federal Deductions Total')].ann === '$32,200', JSON.stringify([x[at('Federal Deductions Total')], r.itemizing]));
  // mixed
  r = await run({ mortgage: Array(12).fill(1500) }); x = await rows();
  ok('mixed: federal standard (32,200 > 18,000) but Delaware itemizes (18,000 > 6,500), each row on its own', !r.itemizing && r.stItemizing && x[at('Federal Deductions Total')].ann === '$32,200' && /itemized$/.test(x[at('Federal Deductions Total')].cmp) && x[at('Delaware Deductions Total')].ann === '$18,000' && /standard$/.test(x[at('Delaware Deductions Total')].cmp), JSON.stringify([x[at('Federal Deductions Total')], x[at('Delaware Deductions Total')]]));
  // typing in a month
  await run({});
  await page.locator('#tax-month-table tr:has-text("Giving Over") input.tax-cell').nth(3).click(); await page.keyboard.type('1200'); await page.keyboard.press('Tab'); await page.waitForTimeout(400);
  ok('typing into a month stores it by month with the other monthly entries', await page.evaluate(() => taxDoc.m.giving[3]) === '1200' && await page.evaluate(() => taxDoc.d.giving) === undefined);
  // the Est. Annual of an input row is locked: the total of its months
  ok('Est. Annual is not an input on any deduction row', await page.evaluate(() => ['Giving', 'Mortgage', 'Property', 'Non-HSA', 'Misc.'].every(p => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => t.cells[0].textContent.trim().replace(/^[+\u2212=\u00D7]\s*/, '').startsWith(p)); return tr && !tr.cells[2].querySelector('input'); })));
  // migration of an older copy with yearly figures
  const mig = await page.evaluate(() => { const d = taxNormalize({ v: 1, d: { giving: '22127', mortgage: '8000', property: '', studentLoan: '2000' }, m: { wages: Array(12).fill('10000') } }); return { g: d.m.giving, mort: d.m.mortgage[0], prop: d.m.property.every(x => x === ''), sli: d.m.sli[0], sliOld: 'studentLoan' in d.d, hasOld: 'giving' in d.d }; });
  ok('a copy saved with yearly deductions is spread evenly over the months (student loan interest too)', mig.g.every(v => v === '1843.92') && mig.mort === '666.67' && mig.prop && mig.sli === '166.67' && !mig.sliOld && !mig.hasOld, JSON.stringify(mig));
  // a no-income-tax state
  await run({ mortgage: Array(12).fill(3000) }, 'TX'); x = await rows();
  const at2 = n => x.findIndex(y => (typeof y === 'string' ? y : y.l) === n);
  ok('no income tax state: no Misc. row and no state totals; the federal ones remain', at2('Misc. Over $2,400') === -1 && at2('Texas Deductions Total') === -1 && at2('Federal Deductions Total') > 0 && x[at2('Federal Deductions Total')].ck && /standard$/.test(x[at2('Federal Deductions Total')].cmp));
  await run({ mortgage: Array(12).fill(3000) }, 'DE');
  // help text carries the limits
  const tip = await page.evaluate(() => { taxRerender(); const e = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /Non-HSA Medical/.test(t.cells[0].textContent)).querySelector('.tax-help'); return taxHelpMap[e.getAttribute('data-help')]; });
  ok('the row help gives the floors and what counts', /7\.5%/.test(tip) && /10%/.test(tip), tip);
  await page.screenshot({ path: require('./lib').shot('tax_deduct.png'), clip: { x: 0, y: 500, width: 1400, height: 560 } });
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
