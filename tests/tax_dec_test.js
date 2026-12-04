const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8858, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8858/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8858/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const near = (x, y) => Math.abs(x - y) < 1;
  const run = (o) => page.evaluate((o) => {
    taxBonusInMonth = o.mode !== 'off';
    taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0';
    for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = '10000'; taxDoc.m.interest[i] = o.interest ? String(o.interest) : ''; taxDoc.m.bonus[i] = i === 5 && o.bonus ? String(o.bonus) : ''; }
    if (o.st) taxDoc.d.stcg = String(o.st);
    if (o.lt) taxDoc.d.ltcg = String(o.lt);
    if (o.wh) { taxDoc.w.fed[0] = '500'; taxDoc.w.state[0] = '300'; }
    taxRerender();
    const c = taxCompute(taxDoc), sum = a => a.reduce((x, y) => x + y, 0);
    return { diff: c.AN.fedDue - sum(c.R.fedDue), stDiff: c.AN.stateDue - sum(c.R.stateDue), decTax: 0 };
  }, o);
  const cell = (label) => page.evaluate((label) => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim() === label); const td = tr.cells[2]; const h = td.querySelector('.tax-help'); return { text: td.textContent.replace(/\s+/g, ' ').trim(), struck: td.querySelector('.tax-struck') ? td.querySelector('.tax-struck').textContent : null, why: h ? taxHelpMap[h.getAttribute('data-help')].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') : '' }; }, label);
  // ---- 3) the small cross-out on Income Tax Due ----
  const a = await run({ interest: 100 });
  const fd = await cell('Federal Income Tax Due'), sd = await cell('State Income Tax Due');
  ok('interest received every month (December\'s included, assumed to arrive on the 1st): the months add up to the year, with nothing crossed out on Income Tax Due', Math.abs(a.diff) < 1 && Math.abs(a.stDiff) < 1 && !fd.struck && !sd.struck, JSON.stringify([a, fd.text]));
  ok('no December hint is needed any more', fd.why === '' && sd.why === '', fd.why);
  const stRun = await run({ st: 24000 });
  const fb = await cell('Federal Income Tax Due');
  ok('short-term gains the same way (their December share is counted too)', Math.abs((await run({ st: 24000 })).diff) < 1 && !(await cell('Federal Income Tax Due')).struck);
  await run({ lt: 24000 });
  const ltc = await cell('Federal Income Tax Due');
  ok('long-term gains are still the one thing the months miss (no paystub withholds on them): crossed out, with the hover saying so', !!ltc.struck && /long-term gains/.test(ltc.why), JSON.stringify(ltc));
  const noneRun = await run({});
  const fc = await cell('Federal Income Tax Due');
  ok('with nothing in December, no strike-through at all', !fc.struck && fc.why === '', JSON.stringify(fc));
  // ---- 1) In-Month: Paystub Withheld annual is a plain total ----
  await run({ bonus: 30000, wh: true });
  const wf = await cell('Paystub Federal Withheld');
  ok('In-Month: the Paystub Federal Withheld annual is one plain figure (the with-bonus total), no strike-through or (?)', !wf.struck && wf.why === '' && wf.text === '$16,640', JSON.stringify(wf));
  await run({ bonus: 30000, wh: true, mode: 'off' });
  const wo = await cell('Paystub Federal Withheld');
  ok('Off-Cycle keeps the struck paystub total then the with-bonus figure', wo.struck === '$10,040' && /\$10,040 \$16,640$/.test(wo.text), JSON.stringify(wo));
  // ---- 2) the relabel ----
  await run({});
  const labels = await page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()));
  ok('"State Tax Due" is now "State Income Tax Due"', labels.includes('State Income Tax Due') && !labels.includes('State Tax Due'), labels.join('|'));
  // ---- a bonus in November: December is not carrying it ----
  const nov = await page.evaluate(() => { taxBonusInMonth = true; taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0'; for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = i < 5 ? '10000' : '12000'; taxDoc.m.bonus[i] = i === 10 ? '32000' : ''; } taxRerender(); const c = taxCompute(taxDoc), sum = a => a.reduce((x, y) => x + y, 0); return { fed: c.R.fedDue, st: c.R.stateDue, annFed: c.AN.fedDue, annSt: c.AN.stateDue, sumFed: sum(c.R.fedDue), sumSt: sum(c.R.stateDue), fedPart: c.R.fedBonusPart }; });
  ok('a bonus in November: the tax on it is all in November, December is back to October\'s level (after a raise earlier in the year)', Math.abs(nov.fed[11] - nov.fed[9]) < 0.01 && nov.fed[10] > nov.fed[9] + 4000 && Math.abs(nov.st[11] - nov.st[9]) < 0.01 && nov.st[10] > nov.st[9] + 1500, JSON.stringify([nov.fed.map(Math.round), nov.st.map(Math.round)]));
  ok('and the months still add up to the year (federal and state)', Math.abs(nov.sumFed - nov.annFed) < 1 && Math.abs(nov.sumSt - nov.annSt) < 1, JSON.stringify([nov.sumFed, nov.annFed, nov.sumSt, nov.annSt]));
  ok('the bonus part of the month (the hover) is the November jump only', nov.fedPart.every((x, i) => i === 10 ? x > 4000 : x < 0.5), JSON.stringify(nov.fedPart.map(Math.round)));
  // business income through December: its deductions scale in step, so the months still add up
  const biz = await page.evaluate(() => { taxShowBusiness = true; taxBonusInMonth = true; taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0'; for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = '8000'; taxDoc.m.business[i] = '2000'; taxDoc.m.bizexp[i] = '300'; } taxRerender(); const c = taxCompute(taxDoc), sum = x => x.reduce((p, q) => p + q, 0); const out = { fed: sum(c.R.fedDue) - c.AN.fedDue, st: sum(c.R.stateDue) - c.AN.stateDue }; taxShowBusiness = false; taxRerender(); return out; });
  ok('with business income every month (December\'s too) the months add up to the year, federal and state', Math.abs(biz.fed) < 1 && Math.abs(biz.st) < 1, JSON.stringify(biz));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
