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
  const opts = () => page.evaluate(() => [...document.getElementById('tax-year-sel').options].map(o => o.value));
  const saved = () => page.evaluate(() => ({ y26: localStorage.getItem('taxes-doc-2026'), y27: localStorage.getItem('taxes-doc-2027') }));
  await page.evaluate(() => { dbCfg.all = []; try { Object.keys(localStorage).filter(k => /^taxes-doc-/.test(k)).forEach(k => localStorage.removeItem(k)); } catch (e) {} taxDoc = null; taxDocFrom = ''; renderTaxes(); });
  // ---- 1) the dropdown ----
  ok('the year is a dropdown that defaults to the current year (2026); with no past data it offers 2026 and next year, 2027', (await page.evaluate(() => document.getElementById('tax-year-sel').value)) === '2026' && (await opts()).join(',') === '2026,2027' && await page.evaluate(() => !!document.querySelector('#tax-title .csel')), (await opts()).join(','));
  // past years only when they hold data
  await page.evaluate(() => {
    localStorage.setItem('taxes-doc-2025', JSON.stringify(Object.assign(taxNewDoc(), { year: 2025 }, { m: Object.assign(taxNewDoc().m, { wages: Array(12).fill('9000') }) })));
    localStorage.setItem('taxes-doc-2023', JSON.stringify(taxNewDoc()));      // saved but empty: not worth listing
    const row = (y, doc) => ({ id: 'r' + y, section: 'Taxes', metric: 'Taxes ' + y, type: 'Tax Data', text: JSON.stringify(doc) });
    const d24 = taxNewDoc(); d24.m.wages = Array(12).fill('8000');
    dbCfg.all = [row(2024, d24), row(2022, taxNewDoc())];
    renderTaxes();
  });
  ok('past years with saved data are listed after the current year: 2026, 2025 (this browser), 2024 (database), then next year 2027; empty ones (2023, 2022) are left out', (await opts()).join(',') === '2026,2025,2024,2027', (await opts()).join(','));
  // ---- 2) switching ----
  await page.evaluate(() => { for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '10000'; taxChanged(); }); await page.waitForTimeout(1000);
  await page.click('#tax-title .csel-btn'); await page.waitForTimeout(150);
  await page.click('.csel-panel .csel-item:has-text("2027")'); await page.waitForTimeout(400);
  const y27 = await page.evaluate(() => ({ year: TAX_YEAR, docYear: taxDoc.year, wages: taxDoc.m.wages.every(w => w === ''), label: document.querySelector('#tax-title .csel-lbl').textContent.trim(), cur: document.querySelectorAll('#tax-month-table th.tax-cur').length, note: document.getElementById('tax-params-note').textContent, hint: getComputedStyle(document.getElementById('tax-empty-hint')).display !== 'none' }));
  ok('choosing 2027 from the dropdown opens a clean board for it (no wages, the "start with your wages" hint, no current-month highlight)', y27.year === 2027 && y27.docYear === 2027 && y27.wages && y27.label === '2027' && y27.cur === 0 && y27.hint, JSON.stringify(y27));
  ok('and says 2027 figures are not published yet, so 2026 ones are the estimate', /2027 figures aren.t published yet, so the 2026 rates and limits are used as an estimate/.test(y27.note), y27.note);
  // ---- 3) data entered under 2027 is kept separately (and goes to the database under its own row) ----
  await page.evaluate(() => { window.__commits = []; window.dbConfigWritable = function() { return true; }; window.dbCfgCommit = function(ch) { window.__commits.push(ch); return Promise.resolve(); }; for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '11000'; taxChanged(); }); await page.waitForTimeout(1300);
  const sv = await saved(), commits = await page.evaluate(() => window.__commits);
  ok('2027 figures are saved in this browser under 2027 only; 2026 is untouched', JSON.parse(sv.y27).year === 2027 && JSON.parse(sv.y27).m.wages[0] === '11000' && JSON.parse(sv.y26).m.wages[0] === '10000', JSON.stringify([sv.y27 && JSON.parse(sv.y27).m.wages[0], sv.y26 && JSON.parse(sv.y26).m.wages[0]]));
  ok('and written to the database as its own "Taxes 2027" row', commits.length === 1 && commits[0].inserts && commits[0].inserts[0].metric === 'Taxes 2027' && JSON.parse(commits[0].inserts[0].text).year === 2027, JSON.stringify(commits.map(c => c.inserts && c.inserts[0].metric)));
  // ---- 4) back to 2026: its figures are intact; a pending save follows its own year ----
  await page.evaluate(() => { const sel = document.getElementById('tax-year-sel'); sel.value = '2026'; sel.dispatchEvent(new Event('change', { bubbles: true })); }); await page.waitForTimeout(300);
  const back = await page.evaluate(() => ({ year: TAX_YEAR, w: taxDoc.m.wages[0], cur: document.querySelectorAll('#tax-month-table th.tax-cur').length }));
  ok('back on 2026 the figures are as left ($10,000 a month), and the current-month highlight is back', back.year === 2026 && back.w === '10000' && back.cur === 1, JSON.stringify(back));
  await page.evaluate(() => { taxDoc.m.wages[0] = '12345'; taxChanged(); const sel = document.getElementById('tax-year-sel'); sel.value = '2027'; sel.dispatchEvent(new Event('change', { bubbles: true })); }); await page.waitForTimeout(1500);
  const sv2 = await saved();
  ok('an edit made just before switching years is saved under the year it was made in (2026), not the one switched to', JSON.parse(sv2.y26).m.wages[0] === '12345' && JSON.parse(sv2.y27).m.wages[0] === '11000', JSON.stringify([JSON.parse(sv2.y26).m.wages[0], JSON.parse(sv2.y27).m.wages[0]]));
  ok('and 2027 still shows its own figures', await page.evaluate(() => taxDoc.year === 2027 && taxDoc.m.wages[0] === '11000'));
  // ---- 5) January: 2027 becomes the current year and 2026 a past year ----
  await page.evaluate(() => { const d24 = taxNewDoc(); d24.m.wages = Array(12).fill('8000'); dbCfg.all = [{ id: 'r2024', section: 'Taxes', metric: 'Taxes 2024', type: 'Tax Data', text: JSON.stringify(d24) }]; });      // (the page's own config load, which the test's empty mock answers, has reset the rows)
  await page.evaluate(() => { TAX_CAL_YEAR = 2027; TAX_YEAR = 2027; taxDoc = null; taxDocFrom = ''; taxParams = { docs: null, fetchedAt: 0, loading: false, error: '', tried: true }; renderTaxes(); });
  ok('once 2027 is the current year it is first, 2026 follows as a past year with data, and 2028 is next year', (await opts()).join(',') === '2027,2026,2025,2024,2028', (await opts()).join(','));
  ok('the year in play is still 2027, with its saved figures', await page.evaluate(() => TAX_YEAR === 2027 && taxDoc.m.wages[0] === '11000'));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
