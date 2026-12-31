const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8792, r));
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('tax-show-statemisc', '1'); localStorage.setItem('tax-show-medical', '1'); localStorage.setItem('tax-show-business', '1'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8792/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const setup = (wages, sli, extra) => page.evaluate(([w, p, x]) => { taxDoc = taxNewDoc(); for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = w; if (p != null) taxDoc.m.sli[i] = p === '' ? '' : String(p); } if (x) Object.keys(x).forEach(k => taxDoc.m[k][0] = x[k]); taxRerender(); const c = taxCompute(taxDoc); return { sli: c.A.sli, paid: c.A.sliPaid, agi: c.A.agi, magi: c.A.magi, monthly: c.R.sli[0] }; }, [wages, sli, extra]);
  const row = () => page.evaluate(() => {
    const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /^\s*.?\s*Student Loan Interest/.test(t.cells[0].textContent)); if (!tr) return null;
    const an = tr.cells[2], cell = i => tr.cells[3 + i];
    return { label: [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(), annInput: !!an.querySelector('input'), annStruck: (an.querySelector('.tax-struck') || {}).textContent || '', annText: an.textContent.replace('?', '').replace(/\s+/g, ' ').trim(),
      annDeco: an.querySelector('.tax-struck') ? getComputedStyle(an.querySelector('.tax-struck')).textDecorationLine : '',
      m0: { text: cell(0).querySelector('.tax-dual-view').textContent.replace(/\s+/g, ' ').trim(), struck: (cell(0).querySelector('.tax-struck') || {}).textContent || '', used: (cell(0).querySelector('.tax-used, .tax-zero, .tax-entered') || {}).textContent || '', inputVal: cell(0).querySelector('input').value, raw: cell(0).querySelector('input').getAttribute('data-raw'), inputColor: getComputedStyle(cell(0).querySelector('input')).color, viewDisplay: getComputedStyle(cell(0).querySelector('.tax-dual-view')).display },
      m5text: cell(5).querySelector('.tax-dual-view').textContent.replace(/\s+/g, ' ').trim(), inputs: tr.querySelectorAll('input.tax-cell').length };
  });
  // 3) label
  let a = await setup('5000', '');
  let r = await row();
  ok('renamed with the MAGI limit: "Student Loan Interest if MAGI < $205k" (married filing jointly)', r.label === 'Student Loan Interest if MAGI < $205k', r.label);
  const single = await page.evaluate(() => { taxDoc.status = 'SINGLE'; taxRerender(); const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /^\s*.?\s*Student Loan Interest/.test(t.cells[0].textContent)); return [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(); });
  ok('it follows the filing status (single: $100k)', single === 'Student Loan Interest if MAGI < $100k', single);
  await page.evaluate(() => { taxDoc.status = 'SEPARATE'; taxRerender(); });
  const sep = await row();
  ok('married filing separately (no deduction): the label says so rather than showing a limit', /Student Loan Interest/.test(sep.label) && !/\$Infinity|NaN/.test(sep.label), sep.label);
  await page.evaluate(() => { taxDoc.status = 'JOINT'; taxRerender(); });
  // 2) monthly entry: $1,000 a month -> 12,000 struck, 2,500 counts; months 1,000 struck, 208
  a = await setup('5000', '1000'); r = await row();
  ok('Est. Annual is locked: the sum struck through ($12,000), then what counts ($2,500)', !r.annInput && r.annStruck === '$12,000' && r.annDeco === 'line-through' && /\$12,000 \$2,500$/.test(r.annText) && Math.abs(a.sli - 2500) < 0.01, JSON.stringify(r));
  ok('each month shows the entry struck through ($1,000), then the amount that counts ($208)', r.m0.struck === '$1,000' && r.m0.used === '$208' && r.m0.text === '$1,000 $208', JSON.stringify(r.m0));
  ok('the month cell is still an input, showing nothing but the view until you click', r.inputs === 12 && r.m0.viewDisplay !== 'none' && r.m0.inputColor === 'rgba(0, 0, 0, 0)', JSON.stringify(r.m0));
  // click a month: only the entry is exposed
  await page.locator('#tax-month-table tr:has-text("Student Loan Interest") input.tax-cell').first().click(); await page.waitForTimeout(150);
  const f = await page.evaluate(() => { const i = document.activeElement; const td = i.closest('td'); return { val: i.value, color: getComputedStyle(i).color, viewHidden: getComputedStyle(td.querySelector('.tax-dual-view')).visibility === 'hidden' }; });
  ok('clicking the month shows only what you typed ($1000), the struck / counted view is hidden', f.val === '1000' && f.viewHidden && f.color === 'rgb(26, 79, 160)', JSON.stringify(f));
  await page.keyboard.type('1200'); await page.keyboard.press('Tab'); await page.waitForTimeout(400);
  r = await row();
  ok('committing the entry brings the calculated view back: $1,200 struck, $208 counts', await page.evaluate(() => taxDoc.m.sli[0]) === '1200' && r.m0.struck === '$1,200' && r.m0.used === '$208', JSON.stringify([r.m0]));
  ok('...and the annual total follows: 12,200 struck, then 2,500', r.annStruck === '$12,200' && /\$12,200 \$2,500$/.test(r.annText), r.annText);
  // under the cap: no strike-through
  a = await setup('5000', '150'); r = await row();
  ok('under the limits (150 a month = 1,800): the entry and what counts agree, so nothing is struck through', r.annStruck === '' && r.annText === '$1,800' && r.m0.struck === '' && r.m0.used === '$150', JSON.stringify([r.annText, r.m0]));
  // irregular entries
  a = await setup('5000', '', { sli: '600' }); r = await row();
  ok('one month only (600): the year counts 600, spread evenly = 50 a month; that month shows 600 struck then 50, other months just 50', r.annText === '$600' && r.m0.struck === '$600' && r.m0.used === '$50' && r.m5text === '$50', JSON.stringify([r.annText, r.m0, r.m5text]));
  // phased out
  a = await setup('20000', '1000'); r = await row();
  ok('MAGI over the phase-out: everything struck through, $0 counts (year and months)', r.annStruck === '$12,000' && /\$12,000 \$0$/.test(r.annText) && r.m0.struck === '$1,000' && r.m0.used === '$0' && a.sli === 0, JSON.stringify([r.annText, r.m0]));
  ok('...with the reason in the (?) beside the total', await page.evaluate(() => { const e = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /Student Loan Interest/.test(t.cells[0].textContent)).cells[2].querySelector('.tax-help'); return !!e && /so none of the \$12,000 counts/.test(taxHelpMap[e.getAttribute('data-help')]); }));
  // blank
  a = await setup('5000', ''); r = await row();
  ok('nothing entered: months show a plain $0, annual $0, no strike-through', r.annStruck === '' && r.annText === '$0' && r.m0.struck === '' && r.m0.used === '$0');
  // AGI follows the amount that counts
  a = await setup('5000', '1000');
  ok('AGI is reduced by the 2,500 that counts, not the 12,000 entered', Math.abs(a.magi - a.agi - 2500) < 0.01 && Math.abs(a.monthly - 2500 / 12) < 0.01, JSON.stringify(a));
  // expression
  await page.locator('#tax-month-table tr:has-text("Student Loan Interest") input.tax-cell').nth(1).click(); await page.keyboard.type('=100+200'); await page.keyboard.press('Tab'); await page.waitForTimeout(300);
  ok('a formula works in a month', await page.evaluate(() => taxDoc.m.sli[1]) === '=100+200' && (await page.evaluate(() => taxCompute(taxDoc).v.sli[1])) === 300);
  // migration
  const mig = await page.evaluate(() => { const d = taxNormalize({ v: 1, d: { studentLoan: '2400' }, m: { wages: Array(12).fill('5000') } }); return { m: d.m.sli, old: 'studentLoan' in d.d }; });
  ok('a copy saved with a yearly figure is spread over the months (2,400 -> 200 each)', mig.m.every(v => v === '200') && !mig.old, JSON.stringify(mig));
  // wages and the other input rows: locked annual
  const locked = await page.evaluate(() => ['Wages', 'Interest & Incentives', 'Business Income', 'FSA / HSA', 'Medical Premiums', '401(k)', 'Business Expenses', 'Giving', 'Mortgage', 'Property', 'Non-HSA', 'Misc.', '529', 'SGOV', 'Bonuses', 'Student Loan'].map(p => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim().startsWith(p)); return tr ? [p, !tr.cells[2].querySelector('input')] : [p, null]; }));
  ok('Est. Annual is locked (no input) on every monthly input row: wages, interest, business, pre-tax adjustments, deductions, 529, bonuses, student loan', locked.filter(x => x[1] !== null).every(x => x[1] === true) && locked.filter(x => x[1] === true).length >= 14, JSON.stringify(locked));
  await setup('5000', '1000');
  await page.screenshot({ path: require('./lib').shot('tax_sli_dual.png'), clip: { x: 0, y: 300, width: 1400, height: 520 } });
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); srv.close(); await b.close(); process.exit(fails ? 1 : 0);
})();
