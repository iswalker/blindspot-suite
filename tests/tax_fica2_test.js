const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8852, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8852/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8852/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const near = (x, y) => Math.abs(x - y) < 0.01;
  const rowCells = (label) => page.evaluate((label) => {
    const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim() === label);
    if (!tr) return null;
    return { ann: tr.cells[2].textContent.replace(/\s+/g, ' ').trim(), months: [...tr.cells].slice(3).map(c => c.textContent.replace(/\s+/g, ' ').trim()), tips: [...tr.cells].slice(3).map(c => c.getAttribute('data-tip') || ''), prev: tr.previousElementSibling.cells[0].textContent, hasHelp: !!tr.cells[2].querySelector('.tax-help') };
  }, label);
  await page.evaluate(() => {
    taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0'; taxDoc.payFreq = 'semimonthly';
    for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = '10000'; taxDoc.m.interest[i] = '1000'; taxDoc.m.bonus[i] = i === 5 ? '5000' : ''; }
    taxRerender();
  });
  const labels = await page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()));
  ok('Gross Income is the first row; Interest & Incentives sits right below FICA Wages (which is right below Medical Premiums)', labels[0] === 'Gross Income' && labels.indexOf('FICA Wages') === labels.indexOf('Medical Premiums') + 1 && labels.indexOf('Interest & Incentives') === labels.indexOf('FICA Wages') + 1 && labels.indexOf('Wages') === 1, labels.join('|'));
  const fw = await rowCells('FICA Wages');
  ok('FICA Wages months are one plain number (wages + bonus, interest not involved): $10,000, and $15,000 in the bonus month', fw.months.every((m, i) => m === (i === 5 ? '$15,000' : '$10,000')), JSON.stringify(fw.months));
  ok('FICA Wages annual is one plain $125,000 with no strike-through or (?)', fw.ann === '$125,000' && !fw.hasHelp && !fw.tips.some(x => x), fw.ann);
  const ss = await rowCells('Social Security'), mc = await rowCells('Medicare');
  ok('Social Security hover: a normal month shows $620 per paycheck (2 a month)', ss.months[0] === '$620' && ss.tips[0] === '$310 per paycheck', JSON.stringify([ss.months[0], ss.tips[0]]));
  ok('Social Security hover in the bonus month: $930 total, $310 of it on the $5,000 bonus, so $310 per paycheck for the remaining $620', ss.months[5] === '$930' && ss.tips[5] === '$310 per paycheck (the other $310 is on the bonus)', ss.tips[5]);
  ok('Medicare hover: $72.50 per paycheck in a bonus month ($217.50 total less $72.50 on the bonus, over 2)', mc.tips[5] === '$73 per paycheck (the other $73 is on the bonus)' || /^\$7[23] per paycheck/.test(mc.tips[5]), mc.tips[5]);
  ok('the Total Tax is the last row (the From Bonuses rows are gone)', labels[labels.length - 1] === 'Total Tax' && !labels.some(x => /From Bonuses/.test(x)));
  // 529: the in-month entries are blue, counted or not
  const cols = await page.evaluate(() => { taxDoc.m.s529[0] = '500'; taxRerender(); const q = () => { const i = document.querySelector('#tax-month-table input.tax-cell[data-k="s529"][data-m="0"]'); return [i.className, getComputedStyle(i).color]; }; const a = q(); for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '40000'; taxRerender(); const b = q(); return [a, b]; });
  ok('529 contributions in-month are the editable blue (#1a4fa0), including when the AGI limit leaves them uncounted (struck through)', cols[0][1] === 'rgb(26, 79, 160)' && cols[1][1] === 'rgb(26, 79, 160)' && /tax-void/.test(cols[1][0]), JSON.stringify(cols));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
