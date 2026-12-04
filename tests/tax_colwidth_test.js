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
  const widths = () => page.evaluate(() => [...document.querySelectorAll('#tax-month-table thead th')].slice(3).map(t => Math.round(t.getBoundingClientRect().width)));
  await page.evaluate(() => { taxBonusInMonth = true; taxDoc = taxNewDoc(); taxDoc.state = 'DE'; for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '10000'; taxRerender(); });
  const w0 = await widths();
  ok('with nothing long in any month, every month column is narrow (about 78px), not stretched to a shared width', w0.every(x => x <= 90) && Math.max(...w0) - Math.min(...w0) <= 3, JSON.stringify(w0));
  await page.evaluate(() => { taxDoc.m.bonus[5] = '30000'; taxDoc.w.fed[0] = '500'; taxDoc.w.fed[5] = '1000'; taxRerender(); });
  const w1 = await widths();
  ok('a long cell widens only its own column: June (with "$1,000 $7,600") grows, the other eleven stay as narrow as before', w1[5] > w0[5] + 20 && w1.filter((x, i) => i !== 5).every((x, i) => Math.abs(x - w0[i === 5 ? 6 : i]) <= 2), JSON.stringify([w0, w1]));
  ok('the June cell\'s text is not clipped', await page.evaluate(() => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => t.cells[0].textContent.includes('Paystub Federal Withheld')); const td = tr.cells[8], v = td.querySelector('.tax-dual-view'); return v && v.scrollWidth <= v.clientWidth + 1 && td.getBoundingClientRect().width >= v.getBoundingClientRect().width; }));
  // the long section notes don't stretch any column
  ok('the long section notes (which span every column) don\'t widen the columns', w1.filter((x, i) => i !== 5).every(x => x <= 90), JSON.stringify(w1));
  // editing a dual cell still works with the input over the text
  const inp = page.locator('#tax-month-table input[data-k="wh-fed"][data-m="5"]');
  await inp.click(); await page.waitForTimeout(100);
  const ed = await page.evaluate(() => { const i = document.activeElement, td = i.closest('td'), r = i.getBoundingClientRect(), t = td.getBoundingClientRect(); return { val: i.value, covers: Math.abs(r.width - t.width) <= 6 && Math.abs(r.height - t.height) <= 6, hidden: getComputedStyle(td.querySelector('.tax-dual-view')).visibility === 'hidden' }; });
  ok('clicking a dual cell: its input covers the cell and shows the raw entry; the text underneath is hidden but keeps the width', ed.val === '1000' && ed.covers && ed.hidden, JSON.stringify(ed));
  const w2 = await widths();
  ok('the column does not shrink while editing', Math.abs(w2[5] - w1[5]) <= 2, JSON.stringify([w1[5], w2[5]]));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
