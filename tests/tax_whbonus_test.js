const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8859, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8859/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8859/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const near = (x, y) => Math.abs(x - y) < 0.5;
  const setup = (o) => page.evaluate((o) => {
    taxBonusInMonth = o.mode === 'month';
    taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0'; taxDoc.payFreq = 'semimonthly';
    for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = '10000'; taxDoc.m.bonus[i] = i === 5 && o.bonus ? String(o.bonus) : ''; }
    taxDoc.w.fed[0] = '500'; taxDoc.w.state[0] = '300';
    taxRerender();
    const c = taxCompute(taxDoc);
    return { fedTotal: c.wh.fed.total, stTotal: c.wh.state.total, fedBonus: c.AN.bonusFedWh, stBonus: c.AN.bonusStateWh, stPaid: c.fed.stateTax, statePaid: c.fed.statePaid };
  }, o);
  const row = (label) => page.evaluate((label) => {
    const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim() === label);
    if (!tr) return null;
    return { ann: tr.cells[2].textContent.replace(/\s+/g, ' ').trim(), struck: tr.cells[2].querySelector('.tax-struck') ? tr.cells[2].querySelector('.tax-struck').textContent : null, help: !!tr.cells[2].querySelector('.tax-help'), note: tr.cells[0].querySelector('.tax-label-note') ? tr.cells[0].querySelector('.tax-label-note').textContent : '' };
  }, label);
  const fmt = v => page.evaluate(v => taxFmt(v), v);
  const a = await setup({ bonus: 30000, mode: 'off' });
  const fw = await row('Paystub Federal Withheld'), sw = await row('Paystub State Withheld'), sd = await row('State Withholdings');
  ok('Off-Cycle: the Paystub Federal Withheld annual strikes the paystub total, then shows it with the bonus withholding ($6,600 at the flat 22%)', near(a.fedBonus, 6600) && fw.struck === await fmt(a.fedTotal) && fw.ann.endsWith(await fmt(a.fedTotal + a.fedBonus)) && fw.help, JSON.stringify([fw, a.fedTotal, a.fedBonus]));
  ok('...and the Paystub State Withheld annual the same way', a.stBonus > 1000 && sw.struck === await fmt(a.stTotal) && sw.ann.endsWith(await fmt(a.stTotal + a.stBonus)) && sw.help, JSON.stringify([sw, a.stTotal, a.stBonus]));
  ok('State Withholdings (Deductions) now equals that with-bonus figure, with no subtext', a.statePaid && near(a.stPaid, a.stTotal + a.stBonus) && sd.ann === await fmt(a.stTotal + a.stBonus) && sd.note === '', JSON.stringify([sd, a.stPaid, a.stTotal, a.stBonus]));
  ok('the Expected bills still subtract the same with-bonus figures (Due - with-bonus withheld)', await page.evaluate(() => { const c = taxCompute(taxDoc); return Math.abs(c.AN.fedExpected - (c.AN.fedDue - c.wh.fed.total - c.AN.bonusFedWh)) < 0.01 && Math.abs(c.AN.stateExpected - (c.AN.stateDue - c.wh.state.total - c.AN.bonusStateWh)) < 0.01; }));
  const m = await setup({ bonus: 30000, mode: 'month' });
  const mfw = await row('Paystub Federal Withheld'), msd = await row('State Withholdings');
  ok('In-Month: the annual is one plain total with the bonus withholding (no strike-through), and State Withholdings matches', !mfw.struck && !mfw.help && Math.abs(parseFloat(mfw.ann.replace(/[^0-9.]/g, '')) - (m.fedTotal + m.fedBonus)) <= 1 && m.fedBonus > 6000 && Math.abs(parseFloat(msd.ann.replace(/[^0-9.]/g, '')) - (m.stTotal + m.stBonus)) <= 1 && near(m.stPaid, m.stTotal + m.stBonus), JSON.stringify([mfw, msd, m]));
  const n = await setup({ mode: 'off' });
  const nfw = await row('Paystub Federal Withheld');
  ok('Off-Cycle with no bonus: a plain annual, no strike-through', !nfw.struck && !nfw.help, JSON.stringify(nfw));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
