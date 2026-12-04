const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8862, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, hasTouch: false, isMobile: false }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8862/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8862/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const ui = () => page.evaluate(() => ({ dep: document.getElementById('tax-dependents-in').value, st: document.getElementById('tax-status-sel').value, state: document.getElementById('tax-state-sel') && document.getElementById('tax-state-sel').value, pf: document.getElementById('tax-payfreq-sel').value, doc: taxDocFrom }));
  await page.evaluate(() => {
    dbCfg.all = []; Object.keys(localStorage).filter(k => /^taxes-doc-/.test(k)).forEach(k => localStorage.removeItem(k));
    const d = taxNewDoc(); d.status = 'SINGLE'; d.state = 'AK'; d.dependents = '3'; d.payFreq = 'biweekly'; d.m.wages = Array(12).fill('5000');
    dbCfg.all = [{ id: 'r2026', section: 'Taxes', metric: 'Taxes 2026', type: 'Tax Data', text: JSON.stringify(d) }];
    taxDoc = null; taxDocFrom = ''; renderTaxes();
  });
  console.log(JSON.stringify(await ui()));
  await page.selectOption('#tax-year-sel', '2027', { force: true }).catch(() => page.evaluate(() => taxSwitchYear(2027)));
  await page.waitForTimeout(500);
  let u = await ui(); console.log(JSON.stringify(u));
  ok('2027 (nothing saved) defaults Dependents from 2026', u.dep === '3' && u.doc === 'new', JSON.stringify(u));
  ok('and Filing Status, State and Pay frequency too', u.st === 'SINGLE' && u.state === 'AK' && u.pf === 'biweekly', JSON.stringify(u));
  // 2026 changes while 2027 is still untouched: 2027 follows
  await page.evaluate(() => { const d = taxNewDoc(); d.dependents = '4'; d.status = 'SINGLE'; d.state = 'AK'; d.payFreq = 'biweekly'; d.m.wages = Array(12).fill('5000'); dbCfg.all = [{ id: 'r2026', section: 'Taxes', metric: 'Taxes 2026', type: 'Tax Data', text: JSON.stringify(d) }]; taxRerender(); });
  u = await ui(); ok('until 2027 is touched it keeps following 2026 (4)', u.dep === '4', JSON.stringify(u));
  // user edits dependents in 2027: stays
  await page.fill('#tax-dependents-in', '1'); await page.dispatchEvent('#tax-dependents-in', 'input'); await page.dispatchEvent('#tax-dependents-in', 'change'); await page.waitForTimeout(1200);
  await page.evaluate(() => { const d = taxNewDoc(); d.dependents = '9'; d.status = 'SINGLE'; d.m.wages = Array(12).fill('5000'); dbCfg.all = [{ id: 'r2026', section: 'Taxes', metric: 'Taxes 2026', type: 'Tax Data', text: JSON.stringify(d) }]; taxRerender(); });
  u = await ui(); ok('once edited, 2027 keeps its own value (1)', u.dep === '1', JSON.stringify(u));
  // untouched year with an earlier gap: 2028 pulls from latest earlier saved year
  await page.evaluate(() => { TAX_YEAR = 2028; taxDoc = null; taxDocFrom = ''; taxDocEdited = false; taxEnsureDoc(); });
  const d28 = await page.evaluate(() => ({ dep: taxDoc.dependents, from: taxDocFrom }));
  ok('2028 takes the latest earlier year that has a copy (2027: 1 dependent, saved locally)', d28.dep === '1', JSON.stringify(d28));
  // no earlier copy: defaults
  await page.evaluate(() => { dbCfg.all = []; Object.keys(localStorage).filter(k => /^taxes-doc-/.test(k)).forEach(k => localStorage.removeItem(k)); TAX_YEAR = 2027; taxDoc = null; taxDocFrom = ''; taxDocEdited = false; taxEnsureDoc(); });
  const dn = await page.evaluate(() => ({ dep: taxDoc.dependents, st: taxDoc.status, state: taxDoc.state }));
  ok('with no earlier year saved, the usual defaults', dn.dep === '0' && dn.st === 'JOINT' && dn.state === 'DE', JSON.stringify(dn));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
