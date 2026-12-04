const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8851, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8851/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8851/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const near = (x, y, e) => Math.abs(x - y) < (e || 1);
  const setup = (bonus) => page.evaluate((bonus) => {
    taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0';
    for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = '10000'; taxDoc.m.bonus[i] = (i === 5 && bonus) ? String(bonus) : ''; }
    taxRerender();
  }, bonus);
  const rowOf = (label) => page.evaluate((label) => {
    const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim() === label);
    if (!tr) return null;
    return { ann: tr.cells[2].textContent.replace(/\s+/g, ' ').trim(), struck: tr.cells[2].querySelector('.tax-struck') ? tr.cells[2].querySelector('.tax-struck').textContent : null, help: !!tr.cells[2].querySelector('.tax-help'), months: [...tr.cells].slice(3).map(c => c.textContent.trim()) };
  }, label);
  const num = t => parseFloat(String(t).replace(/[^0-9.\-]/g, ''));
  const keyRows = ['Gross Income', 'Modified Adjusted Gross Income (MAGI)', 'Adjusted Gross Income (AGI)', 'Federal Taxable Income', 'Federal Income Tax Due', 'State AGI', 'State Taxable Income', 'State Income Tax Due'];
  // ---- with a bonus ----
  await setup(50000);
  const R = {}; for (const k of keyRows) R[k] = await rowOf(k);
  ok('renamed: MAGI and AGI labels carry the acronym', R['Modified Adjusted Gross Income (MAGI)'] && R['Adjusted Gross Income (AGI)']);
  ok('Gross Income: months are $10,000 of regular pay; June shows the literal $60,000 (bonus included) struck through, then $10,000', R['Gross Income'].months.every((m, i) => i === 5 ? m === '$60,000 $10,000' : m === '$10,000'), JSON.stringify(R['Gross Income']));
  ok('the struck June figure has a hover explaining it', await page.evaluate(() => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => t.cells[0].textContent.includes('Gross Income')); const td = tr.cells[8]; return td.querySelector('.tax-struck') && /bonus/.test(td.getAttribute('data-tip') || ''); }));
  ok('other rows (MAGI) keep plain regular-pay months', R['Modified Adjusted Gross Income (MAGI)'].months.every(m => m === '$10,000'), JSON.stringify(R['Modified Adjusted Gross Income (MAGI)']));
  ok('Gross Income annual: the months\' total struck through ($120,000), then the year with the bonus ($170,000)', R['Gross Income'].struck === '$120,000' && num(R['Gross Income'].ann.replace('$120,000', '').replace('?', '')) === 170000, JSON.stringify(R['Gross Income']));
  ok('the same strike-then-year pattern on MAGI, AGI, State AGI, Federal / State Taxable Income, Federal Income Tax Due and State Income Tax Due', keyRows.filter(k => k !== 'Gross Income').every(k => R[k].struck && R[k].help), JSON.stringify(R));
  const nums = await page.evaluate(() => { const c = taxCompute(taxDoc), sum = a => a.reduce((x, y) => x + y, 0); return { fedTaxableMonths: sum(c.R.fedTaxable), fedTaxableYear: c.AN.fedTaxable, dueMonths: sum(c.R.fedDue), dueYear: c.AN.fedDue, stTaxMonths: sum(c.R.stateTaxable), stTaxYear: c.AN.stateTaxable }; });
  ok('the struck figure is the sum of the months and the second figure is the whole-year (bonus-inclusive) figure, for taxable income and tax due', near(num(R['Federal Taxable Income'].struck), nums.fedTaxableMonths) && near(num(R['Federal Taxable Income'].ann.split(' ').pop()), nums.fedTaxableYear) && nums.fedTaxableYear > nums.fedTaxableMonths + 40000 && near(num(R['Federal Income Tax Due'].struck), nums.dueMonths) && near(num(R['Federal Income Tax Due'].ann.split(' ').pop()), nums.dueYear) && nums.dueYear > nums.dueMonths, JSON.stringify([nums, R['Federal Income Tax Due']]));
  const labels = await page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()));
  ok('the Bonus Federal / State Withheld rows are gone', !labels.includes('Bonus Federal Withheld') && !labels.includes('Bonus State Withheld'));
  const tip = await page.evaluate(() => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => t.cells[0].textContent.includes('Gross Income')); const h = tr.cells[2].querySelector('.tax-help'); return h ? h.getAttribute('data-help') : ''; });
  ok('the annual cell carries a (?) with the explanation', tip === 'm:gross-ann', tip);
  // ---- Student loan interest: the in-month values are the editable blue ----
  const sliColors = await page.evaluate(() => { taxDoc.m.sli[0] = '1000'; taxDoc.m.sli[1] = '3000'; taxRerender(); const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => t.cells[0].textContent.includes('Student Loan Interest')); const out = []; [3, 4, 5].forEach(i => { const sp = tr.cells[i].querySelector('.tax-dual-view span:not(.tax-struck)'); out.push(sp ? getComputedStyle(sp).color : null); }); taxDoc.m.sli[0] = ''; taxDoc.m.sli[1] = ''; taxRerender(); return out; });
  ok('Student Loan Interest in-month values (entered, counted, and empty months) are #1a4fa0 blue', sliColors.length === 3 && sliColors.every(c => c === 'rgb(26, 79, 160)'), JSON.stringify(sliColors));
  // the Gross Income June cell fits its column
  ok('the June Gross Income cell does not overflow its column', await page.evaluate(() => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => t.cells[0].textContent.includes('Gross Income')); const td = tr.cells[8]; return td.scrollWidth <= td.clientWidth + 1; }));
  // ---- Show Business Income (default off) ----
  const bizRows = () => page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()));
  ok('Show Business Income defaults OFF: the Business Income and Business Expenses rows are hidden', await page.evaluate(() => taxShowBusiness === false && document.querySelector('#tax-items-panel input[data-item="1"]') && !document.querySelector('#tax-items-panel input[data-item="1"]').checked) && !(await bizRows()).includes('Business Income') && !(await bizRows()).includes('Business Expenses'));
  const bizCalc = await page.evaluate(() => { taxDoc.m.business[0] = '5000'; taxDoc.m.bizexp[0] = '1000'; taxRerender(); const off = taxCompute(taxDoc); taxShowBusiness = true; taxRerender(); const on = taxCompute(taxDoc); const rows = [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()); taxShowBusiness = false; taxDoc.m.business[0] = ''; taxDoc.m.bizexp[0] = ''; taxRerender(); return { offGross: off.AN.gross, onGross: on.AN.gross, rows: rows.includes('Business Income') && rows.includes('Business Expenses') }; });
  ok('entered business income is ignored while hidden, counts once the toggle is on, and the rows appear', bizCalc.onGross - bizCalc.offGross === 5000 && bizCalc.rows, JSON.stringify(bizCalc));
  await page.evaluate(() => { const t = document.querySelector('#tax-items-panel input[data-item="1"]'); t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); });
  ok('flipping the setting shows the rows and is remembered', (await bizRows()).includes('Business Income') && await page.evaluate(() => localStorage.getItem('tax-show-business') === '1'));
  await page.evaluate(() => { const t = document.querySelector('#tax-items-panel input[data-item="1"]'); t.checked = false; t.dispatchEvent(new Event('change', { bubbles: true })); });
  // ---- without a bonus: nothing struck ----
  await setup(0);
  const N = {}; for (const k of keyRows) N[k] = await rowOf(k);
  ok('no bonus: no strike-through, and the annual is the total of the months', keyRows.every(k => !N[k].struck && !N[k].help) && N['Gross Income'].ann === '$120,000', JSON.stringify(N));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
