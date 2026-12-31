const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8778, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('dialog', d => d.accept());
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort());
  await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8778/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  await page.evaluate(() => {
    for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = i < 6 ? '187000/12' : '215100/12'; taxDoc.m.interest[i] = '50'; taxDoc.m.hsa[i] = '8750/12'; taxDoc.m.premiums[i] = '400.83*2'; }
    taxDoc.m.bonus[11] = '11450'; taxDoc.dependents = '4'; taxDoc.m.giving[11] = '22127'; taxDoc.m.mortgage[11] = '8000'; taxDoc.m.property[11] = '2800';
    taxRerender();
  });
  await page.waitForTimeout(300);
  const ops = await page.evaluate(() => { const o = {}; document.querySelectorAll('#tax-month-table tbody tr').forEach(tr => { const op = tr.querySelector('.tax-op'); if (!op) return; const label = [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(); o[label] = [op.textContent, (tr.querySelector('.tax-rate') || {}).textContent || '']; }); return o; });
  console.log('OPS', JSON.stringify(ops));
  const opOf = l => ops[l];
  ok('+ for added income, minus for adjustments, = for the result of each group',
    opOf('Bonuses')[0] === '+' && opOf('Interest & Incentives')[0] === '+' && opOf('Gross Income')[0] === '=' && opOf('FSA / HSA Contributions')[0] === '−' && opOf('Medical Premiums')[0] === '−' &&
    opOf('Modified Adjusted Gross Income (MAGI)')[0] === '=' && ops[Object.keys(ops).find(k => k.startsWith('Student Loan Interest'))][0] === '−' && opOf('Adjusted Gross Income (AGI)')[0] === '=' && (opOf('Itemized Deduction') || opOf('Standard Deduction'))[0] === '−' &&
    opOf('Federal Taxable Income')[0] === '=' && opOf('Federal Credits')[0] === '−' && opOf('Federal Income Tax Due')[0] === '=' && opOf('FICA Total')[0] === '=' && opOf('State Income Tax Due')[0] === '=' && opOf('Total Tax')[0] === '=', JSON.stringify(ops));
  const rate = await page.evaluate(() => { const c = taxCompute(taxDoc), A = c.A; const f = (n, d) => (n / d * 100).toFixed(1).replace(/\.0$/, '') + '%'; return { fed: f(A.fedTax, A.fedTaxable), st: f(A.stTax, A.stTaxable), ss: f(c.AN.ss, c.AN.ficaWages), mc: f(c.AN.medicare, c.AN.ficaWages) }; });
  console.log('RATES', JSON.stringify(rate));
  const sp = x => x.replace(/\s/g, '');
  ok('Federal Income Tax: a × operator on the left, but no rate chip (the rate is dynamic)', opOf('Federal Income Tax')[0] === '×' && opOf('Federal Income Tax')[1] === '', JSON.stringify(opOf('Federal Income Tax')));
  ok('State Income Tax: likewise a × and no chip', opOf('State Income Tax')[0] === '×' && opOf('State Income Tax')[1] === '', JSON.stringify(opOf('State Income Tax')));
  ok('Social Security and Medicare: x their effective rates', sp(opOf('Social Security')[1]) === '×' + rate.ss && sp(opOf('Medicare')[1]) === '×' + rate.mc, JSON.stringify([opOf('Social Security'), opOf('Medicare')]));
  ok('there are no Per Paycheck rows any more (they are a hover on the Due rows)', !opOf('Federal Per Paycheck') && !opOf('State Per Paycheck'));
  ok('rows that start a chain have no symbol (paystub withholding subtracts)', opOf('Wages')[0] === '' && opOf('FICA Wages')[0] === '=' && opOf('Paystub Federal Withheld')[0] === '\u2212', JSON.stringify([opOf('Wages'), opOf('FICA Wages'), opOf('Federal Withheld')]));
  const leg = await page.textContent('.tax-legend');
  ok('legend explains the symbols, with real characters (no \\u escapes)', /add.*subtract.*apply a rate.*result/.test(leg) && leg.includes('\u2212') && leg.includes('\u00D7') && !/\u00F7 divide/.test(leg) && !/\\u[0-9a-f]{4}/i.test(leg), leg);
  // no escape sequences leaking as text anywhere on the tab
  const leak = await page.evaluate(() => (document.getElementById('taxes-panel').textContent.match(/\\u[0-9a-fA-F]{4}/g) || []).join());
  ok('no literal \\uXXXX text anywhere on the Taxes tab', leak === '', leak);
  const leakTips = await page.evaluate(() => Object.keys(taxHelpMap).filter(k => /\\u[0-9a-fA-F]{4}/.test(taxHelpMap[k])).join());
  ok('no literal \\uXXXX in any hover help either', leakTips === '', leakTips);
  // dependents: one place to edit
  ok('dependents field only at the top', await page.locator('#tax-dependents-in').count() === 1 && await page.locator('.tax-val[data-path="dependents"]').count() === 0 && await page.locator('#tax-cred-table input').evaluateAll(l => l.every(e => e.getAttribute('data-path') !== 'dependents')));
  const rows = await page.evaluate(() => [...document.querySelectorAll('#tax-cred-table tr')].filter(r => /Child Tax Credit|Delaware Personal/.test(r.cells[0].textContent)).map(r => r.cells[2].textContent));
  ok('credits rows show the count read-only (the state credit is per exemption: dependents + 2 when filing jointly)', rows.join() === '4 × $2,200,6 × $110', rows.join());
  await page.fill('#tax-dependents-in', '2'); await page.press('#tax-dependents-in', 'Tab'); await page.waitForTimeout(300);
  const rows2 = await page.evaluate(() => [...document.querySelectorAll('#tax-cred-table tr')].filter(r => /Child Tax Credit|Delaware Personal/.test(r.cells[0].textContent)).map(r => r.cells[2].textContent));
  ok('the top field drives them', rows2.join() === '2 × $2,200,4 × $110', rows2.join());
  // smoke: the numbers are sane with the built-in figures
  const A = await page.evaluate(() => taxCompute(taxDoc).A);
  ok('annual total still adds up (fed + fica + state)', Math.abs(A.total - (A.fedDue + A.fica + A.stDue)) < 0.01 && A.total > 20000, JSON.stringify(A));
  await page.evaluate(() => document.getElementById('tax-month-table').scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, 640)); await page.waitForTimeout(250);
  await page.screenshot({ path: require('./lib').shot('tax_ops_' + VW + '.png') });
  ok('no errors', errs.length === 0, errs.join('|'));
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
