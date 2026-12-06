// The real data build (fetchYnabData) with YNAB mocked: Available of a group Cash Flow does not track must still reach the Holding keys.
const { chromium } = require('./lib').playwright;
const http = require('http');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(require('./lib').readApp()); });
const json = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
(async () => {
  await new Promise(r => srv.listen(8867, r));
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.route('https://api.youneedabudget.com/**', r => {
    const u = r.request().url();
    if (/\/categories/.test(u)) return r.fulfill(json({ category_groups: [
      { id: 'g1', name: 'Base Operations', categories: [{ id: 'c1', name: 'Rent', balance: 300000 }] },
      { id: 'g2', name: 'Footprint Exposure', categories: [{ id: 'c2', name: 'Insurance', balance: 2000000 }] },
      { id: 'g3', name: 'Hidden Categories', categories: [{ id: 'c3', name: 'Old', balance: 5000 }] }] }));
    if (/\/months\/\d{4}-\d{2}-01/.test(u)) return r.fulfill(json({ month: { categories: [
      { id: 'c1', budgeted: 1000000, activity: -700000, balance: 300000 }, { id: 'c2', budgeted: 2000000, activity: 0, balance: 2000000 }, { id: 'c3', budgeted: 0, activity: 0, balance: 5000 }] } }));
    if (/\/months$/.test(u)) return r.fulfill(json({ months: [{ month: '2026-10-01', budgeted: 3000000 }] }));
    if (/\/transactions/.test(u)) return r.fulfill(json({ transactions: [{ id: 't1', date: '2026-10-05', amount: -300000, account_id: 'AH', account_name: 'Elsewhere', category_id: 'c2', category_name: 'Insurance', payee_name: 'P', memo: '', deleted: false, flag_color: null, subtransactions: [] }, { id: 't2', date: '2026-09-02', amount: 50000, account_id: 'AH', account_name: 'Elsewhere', category_id: 'c2', category_name: 'Insurance', payee_name: 'P', memo: '', deleted: false, flag_color: null, subtransactions: [] }] }));
    if (/\/accounts/.test(u)) return r.fulfill(json({ accounts: [] }));
    return r.fulfill(json({}));
  });
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8867/'); await page.waitForTimeout(1200);
  await page.goto('http://localhost:8867/'); await page.waitForFunction(() => window.state && state.data && state.data.catAvailPivot, null, { timeout: 15000 }).catch(() => {});
  const out = await page.evaluate(() => {
    const d = state.data || {};
    return { tracked: Object.keys(d.catAvailPivot || {}), other: JSON.stringify(d.otherCatAvailPivot || null) };
  });
  console.log(JSON.stringify(out));
  ok('tracked groups keep their Available in catAvailPivot (and only those)', out.tracked.indexOf('Base Operations') !== -1 && out.tracked.indexOf('Footprint Exposure') === -1, JSON.stringify(out.tracked));
  ok('an untracked group\'s Available is kept apart, ready for a Holding key to link it (2000 for Footprint Exposure)', /"Footprint Exposure":\{"Insurance":\{"2026-10":2000\}\}/.test(out.other) && !/Hidden/.test(out.other), out.other);
  const net = await page.evaluate(() => JSON.stringify((state.data || {}).catAcctNet || null));
  ok('the data build keeps each account\'s net activity per category, all time (-300 + 50 for Insurance in account AH)', /"c2":\{"AH":-250\}/.test(net), net);
  const eff = await page.evaluate(() => {
    state.catConfig = [{ usedFor: 'Base Operations Holding', type: 'Account', id: 'ACCT-A', assocCatIds: [] }, { usedFor: 'Base Operations Holding', type: 'Category Group', id: 'Footprint Exposure' }];
    _lwHoldCache = null; state.lwExcludeBudgeted = true;
    return { reserve: lwHoldingReserve('ACCT-A', '2026-10'), map: JSON.stringify(lwHoldingMap()) };
  });
  ok('linking the untracked group deducts its 2000 from the key\'s account', eff.reserve === 2000, JSON.stringify(eff));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
