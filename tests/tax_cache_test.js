const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const PE = __dirname + '/fixtures/pe/';
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8780, r));
  const b = await chromium.launch();
  async function run(label, fetchedAtExpr, expectFetch, opts) {
    const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    let hits = 0;
    await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
    await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
    await page.route('https://raw.githubusercontent.com/PolicyEngine/**', r => { hits++; const rel = r.request().url().split('/parameters/gov/')[1]; const f = PE + rel; if (opts && opts.fail) return r.abort(); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); r.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f, 'utf8') }); });
    await page.route('https://cdnjs.cloudflare.com/ajax/libs/js-yaml/**', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/fixtures/js-yaml.min.js', 'utf8') }));
    // seed a saved copy (the built-in figures, marked with a sentinel value) stamped at the given time
    await page.addInitScript(([expr]) => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('tax-show-statemisc', '1'); localStorage.setItem('tax-show-medical', '1'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1');
      window.__seed = expr; } }, [fetchedAtExpr]);
    await page.goto('http://localhost:8780/'); await page.waitForTimeout(700);
    await page.evaluate(([expr]) => {
      const t = eval(expr); const docs = JSON.parse(JSON.stringify(TAX_FALLBACK)); docs['__marker'] = 1;
      localStorage.setItem('tax-params', JSON.stringify({ year: TAX_YEAR, fetchedAt: t, docs: docs }));
      taxParams.docs = null; taxParams.tried = false; taxParams.loading = false; taxParams.fetchedAt = 0;
    }, [fetchedAtExpr]);
    await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(1500);
    const st = await page.evaluate(() => ({ marker: !!(taxParams.docs && taxParams.docs.__marker), fetchedAt: taxParams.fetchedAt, now: Date.now() }));
    if (opts && opts.fail) ok(label + ': tries to read PolicyEngine', hits > 0, hits);
    else ok(label + ': ' + (expectFetch ? 'reads PolicyEngine' : 'uses the saved copy, no request'), expectFetch ? hits >= 20 && !st.marker : hits === 0 && st.marker, JSON.stringify({ hits, st }));
    if (opts && opts.fail) ok(label + ': still uses the older copy when the read fails', st.marker);
    ok(label + ': no errors', errs.length === 0, errs.join('|'));
    await ctx.close();
  }
  const first = 'new Date(new Date().getFullYear(), new Date().getMonth(), 1, 0, 5).getTime()';
  const prev = 'new Date(new Date().getFullYear(), new Date().getMonth() - 1, 28, 12).getTime()';
  await run('copy from earlier this month', first, false);
  await run('copy from 25 days ago in the same month (week limit no longer applies)', 'new Date(new Date().getFullYear(), new Date().getMonth(), 1, 0, 5).getTime()', false);
  await run('copy from last month, even if only a few days old', prev, true);
  await run('copy from last month and the read fails', prev, false, { fail: true });
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
