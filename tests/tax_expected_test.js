const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8783, r));
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1400, height: 900 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('tax-show-statemisc', '1'); localStorage.setItem('tax-show-medical', '1'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8783/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const near = (x, y) => Math.abs(x - y) < 0.01;
  const rows = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [[...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(), { cls: (tr.cells[2] || {}).className, ann: (tr.cells[2] || {}).textContent, m: [...tr.cells].slice(3).map(c => c.textContent), mcls: [...tr.cells].slice(3).map(c => c.className) }])));
  const setup = (bonus, wh) => page.evaluate(([bonus, wh]) => { taxDoc = taxNewDoc(); for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '14000'; taxDoc.m.bonus[11] = bonus; taxDoc.dependents = '2'; taxDoc.d.giving = '5000'; if (wh) wh.forEach((v, i) => taxDoc.w.fed[i] = v); taxRerender(); const c = taxCompute(taxDoc); return { due: c.AN.fedDue, regDue: c.R.fedDue.reduce((a, b) => a + b, 0), bonusWh: c.AN.bonusFedWh, expected: c.AN.fedExpected, wh: c.wh.fed.any ? c.wh.fed.total : null, supp: c.L.suppRate, brk2: c.L.fedBrackets[2].rate }; }, [bonus, wh]);
  // 1) rate follows the bracket rates, for every filing status
  const rates = await page.evaluate(() => ['SINGLE', 'JOINT', 'HEAD_OF_HOUSEHOLD'].map(s => { const L = taxLaw(s); return [L.suppRate, L.fedBrackets[2].rate, L.suppHigh, L.fedBrackets[L.fedBrackets.length - 1].rate]; }));
  ok('flat bonus rate = the third-lowest bracket rate (22%) and the top rate above $1M (37%), from the figures', rates.every(r => r[0] === 0.22 && r[0] === r[1] && r[2] === 0.37 && r[2] === r[3]), JSON.stringify(rates));
  // 2) with a bonus and no paystub entries
  const a = await setup('50000', null); const r1 = await rows();
  console.log(JSON.stringify(a));
  ok('labels: Paystub Federal Withheld, then Expected Federal Tax Bill; no Bonus Federal Withheld row any more', (() => { const k = Object.keys(r1), i = k.indexOf('Paystub Federal Withheld'); return i > 0 && k[i + 1] === 'Expected Federal Tax Bill' && !('Bonus Federal Withheld' in r1) && !('Federal Withheld' in r1); })(), Object.keys(r1).join('|'));
  ok('bonus withheld = 22% x 50,000 = 11,000, noted under the Expected Federal Tax Bill label', near(a.bonusWh, 11000) && await page.evaluate(() => { const t = [...document.querySelectorAll('#tax-month-table tbody tr')].find(r => r.cells[0].textContent.includes('Expected Federal Tax Bill')); const n = t.querySelector('.tax-label-note'); return !!n && n.textContent === 'after $11,000 withheld on bonuses'; }));
  ok('no rate chip on the Expected row', await page.evaluate(() => ![...document.querySelectorAll('#tax-month-table tbody tr')].some(r => r.cells[0].textContent.includes('Expected Federal') && r.querySelector('.tax-rate'))));
  ok('expected bill = Due - paystub (nothing entered = 0) - bonus withheld', near(a.expected, a.due - 0 - 11000), JSON.stringify(a));
  ok('with no paystub entries the months are blank, the year is not', r1['Expected Federal Tax Bill'].m.every(x => x === '') && r1['Expected Federal Tax Bill'].ann !== '');
  ok('positive = orange class', /tax-owe/.test(r1['Expected Federal Tax Bill'].cls) && a.expected > 0, r1['Expected Federal Tax Bill'].cls);
  // 3) with paystub entries: the projections cover regular pay, so only the bonus true-up is left
  const wh = ['10', '10', '10', '10', '10', '10', '10', '10', '10', '10'];
  const bb = await setup('50000', wh); const r2 = await rows();
  console.log(JSON.stringify(bb));
  ok('expected bill (year) = Due - (paystub entered + projected) - bonus withheld = bonus tax - bonus withheld', near(bb.expected, bb.due - bb.wh - bb.bonusWh) && near(bb.wh, bb.regDue), JSON.stringify(bb));
  ok('months now show the YTD position: running due + bonus tax so far - running paystub withheld - bonus withheld so far; the last month meets the year', await page.evaluate(() => { const c = taxCompute(taxDoc); const run = a => { let t = 0; return a.map(x => t += x); }; const dueRun = run(c.R.fedDue), whRun = run(c.wh.fed.vals), bwRun = run(c.R.bonusFedWh); const bonusPos = c.v.bonus.reduce((a, b) => a + Math.max(0, b), 0); const btRun = run(c.v.bonus.map(b => c.AN.bonusFed * Math.max(0, b) / bonusPos)); return c.expMonths.every((v, i) => Math.abs(v - (dueRun[i] + btRun[i] - whRun[i] - bwRun[i])) < 1e-6) && Math.abs(c.expMonths[11] - c.AN.fedExpected) < 0.01; }));
  ok('Jan: due - $10 is orange; the figure is shown', r2['Expected Federal Tax Bill'].m[0] !== '' && /tax-owe/.test(r2['Expected Federal Tax Bill'].mcls[0]), JSON.stringify([r2['Expected Federal Tax Bill'].m[0], r2['Expected Federal Tax Bill'].mcls[0]]));
  // 4) overpaid -> blue
  const over = await setup('50000', ['9999', '9999', '9999', '9999', '9999', '9999', '9999', '9999', '9999', '9999', '9999', '9999']); const r3 = await rows();
  ok('withholding more than the tax: negative, blue (and the colours are the Account History ones)', over.expected < 0 && /tax-refund/.test(r3['Expected Federal Tax Bill'].cls) && await page.evaluate(() => getComputedStyle(document.querySelector('#tax-month-table td.tax-refund')).color) === 'rgb(66, 133, 244)', JSON.stringify(over));
  ok('owed is #d08609 orange', await page.evaluate(() => { taxDoc.w.fed = taxDoc.w.fed.map(() => ''); taxRerender(); return getComputedStyle(document.querySelector('#tax-month-table td.tax-owe')).color; }) === 'rgb(208, 134, 9)');
  const zero = await setup('', null); const r4 = await rows();
  ok('no bonus: no note under the Expected row, the expected bill still shown (= the full tax due)', await page.evaluate(() => { const t = [...document.querySelectorAll('#tax-month-table tbody tr')].find(r => r.cells[0].textContent.includes('Expected Federal Tax Bill')); return !t.querySelector('.tax-label-note'); }) && near(zero.expected, zero.due) && r4['Expected Federal Tax Bill'].ann !== '', JSON.stringify(zero));
  const exactly = await page.evaluate(() => { taxDoc.w.fed = taxDoc.w.fed.map(() => ''); taxDoc.m.bonus[11] = ''; for (let i = 0; i < 12; i++) taxDoc.w.fed[i] = String(taxCompute(taxDoc).R.fedDue[i]); taxRerender(); const c = taxCompute(taxDoc); return Math.round(c.AN.fedExpected); });
  ok('withholding exactly the tax: $0 expected bill, shown as zero (grey)', exactly === 0 && await page.evaluate(() => /tax-zero/.test([...document.querySelectorAll('#tax-month-table tbody tr')].find(r => r.cells[0].textContent.includes('Expected Federal Tax Bill')).cells[2].className)));
  const ops = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [[...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(), (tr.querySelector('.tax-op') || {}).textContent])));
  ok('operators: paystub −, bonus withheld −, expected =', ops['Paystub Federal Withheld'] === '−' && ops['Expected Federal Tax Bill'] === '=', JSON.stringify([ops['Paystub Federal Withheld'], ops['Expected Federal Tax Bill']]));
  await setup('50000', ['10', '10', '10', '10', '10', '10', '10', '10', '10', '10']);
  await page.evaluate(() => { const r = [...document.querySelectorAll('#tax-month-table tbody tr')].find(r => r.cells[0].textContent.includes('Paystub Federal Withheld')); const hh = document.querySelector('#tax-month-table thead').offsetHeight; window.scrollTo(0, r.getBoundingClientRect().top + scrollY - hh - 100); }); await page.waitForTimeout(250);
  await page.screenshot({ path: require('./lib').shot('tax_expected.png') });
  ok('no errors', errs.length === 0, errs.join('|'));
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
