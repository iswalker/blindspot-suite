const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8781, r));
  const b = await chromium.launch();
  for (const VW of [1400, 390]) {
    const ctx = await b.newContext({ viewport: { width: VW, height: 700 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
    await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
    await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
    await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
    await page.goto('http://localhost:8781/'); await page.waitForTimeout(900);
    await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
    const lbl = () => page.evaluate(() => document.getElementById('tax-section-label').textContent);
    ok(VW + ': the top-left header cell starts as Income (not the year)', await lbl() === 'Income' && !/^\d{4}$/.test(await lbl()));
    ok(VW + ': the blank Income section row is gone: the first body row is Gross Income', await page.evaluate(() => document.querySelector('#tax-month-table tbody tr').cells[0].textContent.includes('Gross Income')));
    ok(VW + ': the other section rows are still there', await page.evaluate(() => [...document.querySelectorAll('#tax-month-table tr.tax-sec')].map(r => r.cells[0].textContent).join() === 'Adjustments,Deductions,Federal,State (Delaware),FICA,Total'));
    await page.evaluate(() => { document.body.style.paddingBottom = '1500px'; });   // room to scroll the last headings to the top (the page below the table is shorter than it used to be)
    const scrollToSec = async name => { await page.evaluate(n => { const row = [...document.querySelectorAll('#tax-month-table tr.tax-sec')].find(r => r.cells[0].textContent === n); const hh = document.querySelector('#tax-month-table thead').offsetHeight; window.scrollTo(0, row.getBoundingClientRect().top + scrollY - hh + 4); }, name); await page.waitForTimeout(250); };
    for (const n of ['Adjustments', 'Deductions', 'Federal', 'State (Delaware)', 'FICA', 'Total']) { await scrollToSec(n); if (false) console.log('DBG', n, JSON.stringify(await page.evaluate(n => { const row = [...document.querySelectorAll('#tax-month-table tr.tax-sec')].find(r => r.cells[0].textContent === n); const t = document.getElementById('tax-month-table'); return { rowTop: Math.round(row.getBoundingClientRect().top), tableTop: Math.round(t.getBoundingClientRect().top), hh: t.tHead.offsetHeight, sy: Math.round(scrollY), label: document.getElementById('tax-section-label').textContent }; }, n))); ok(VW + ': past the ' + n + ' heading the header says ' + n, await lbl() === n, await lbl()); }
    await page.evaluate(() => { const row = [...document.querySelectorAll('#tax-month-table tr.tax-sec')].find(r => r.cells[0].textContent === 'Federal'); const hh = document.querySelector('#tax-month-table thead').offsetHeight; window.scrollTo(0, row.getBoundingClientRect().top + scrollY - hh - 60); }); await page.waitForTimeout(250);
    ok(VW + ': scrolling back up before Federal returns to the previous section', await lbl() === 'Deductions', await lbl());
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(250);
    ok(VW + ': back at the top it says Income again', await lbl() === 'Income');
    const hs = [];
    for (const n of ['Income', 'Adjustments', 'State (Delaware)']) { await page.evaluate(n => { const row = n === 'Income' ? null : [...document.querySelectorAll('#tax-month-table tr.tax-sec')].find(r => r.cells[0].textContent === n); window.scrollTo(0, row ? row.getBoundingClientRect().top + scrollY - 20 : 0); }, n); await page.waitForTimeout(200); hs.push(await page.evaluate(() => document.querySelector('#tax-month-table thead').offsetHeight)); }
    ok(VW + ': the header keeps one height whatever the label says', new Set(hs).size === 1, hs.join());
    const hdr = await page.evaluate(() => { const t = document.getElementById('tax-section-label'); const cs = getComputedStyle(t); return { fs: cs.fontSize, tt: cs.textTransform }; });
    ok(VW + ': styled like the section headings', hdr.tt === 'none' && hdr.fs === '14px', JSON.stringify(hdr));
    await scrollToSec('FICA'); await page.screenshot({ path: require('./lib').shot('tax_section_' + VW + '.png') });
    ok(VW + ': no errors', errs.length === 0, errs.join('|'));
    await ctx.close();
  }
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
