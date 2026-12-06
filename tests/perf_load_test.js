// Page load: the YNAB requests start together (not one stage after the other), the font comes from this site, and the
// Settings > Load timing readout reports what happened.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs'), path = require('path');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (/^\/fonts\/[\w.-]+\.woff2$/.test(u)) { r.setHeader('content-type', 'font/woff2'); return r.end(fs.readFileSync(path.join(__dirname, '..', u))); }
  if (u.startsWith('/logo')) { r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', 'text/html'); r.end(require('./lib').readApp());
});
const json = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
const LAT = 300;
(async () => {
  await new Promise(r => srv.listen(8876, r));
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  const external = [], local = [];
  page.on('request', q => { const u = q.url(); if (/fonts\.(googleapis|gstatic)\.com/.test(u)) external.push(u); if (/localhost:8876\/fonts\//.test(u)) local.push(u); });
  const starts = {}; const wait = (ms) => new Promise(r => setTimeout(r, ms));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.route('https://api.youneedabudget.com/**', async r => {
    const u = r.request().url(), t = Date.now();
    const name = /\/categories/.test(u) ? 'categories' : /\/months\/\d{4}-\d{2}-01/.test(u) ? 'month' : /\/months$/.test(u) ? 'months' : /\/transactions/.test(u) ? 'transactions' : /\/scheduled_transactions/.test(u) ? 'scheduled' : /\/accounts/.test(u) ? 'accounts' : 'other';
    (starts[name] = starts[name] || []).push(t);
    await wait(LAT);
    if (name === 'categories') return r.fulfill(json({ category_groups: [{ id: 'g1', name: 'Base Operations', categories: [{ id: 'c1', name: 'Rent', balance: 300000 }] }] }));
    if (name === 'month') return r.fulfill(json({ month: { categories: [{ id: 'c1', budgeted: 1000000, activity: -700000, balance: 300000 }] } }));
    if (name === 'months') return r.fulfill(json({ months: [{ month: '2026-09-01', budgeted: 1 }, { month: '2026-10-01', budgeted: 1 }, { month: '2026-11-01', budgeted: 1 }] }));
    if (name === 'transactions') return r.fulfill(json({ transactions: [] }));
    if (name === 'scheduled') return r.fulfill(json({ scheduled_transactions: [] }));
    if (name === 'accounts') return r.fulfill(json({ accounts: [{ id: 'A1', name: 'Checking', type: 'checking', on_budget: true, closed: false, balance: 1000000, deleted: false }] }));
    return r.fulfill(json({}));
  });
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8876/'); await page.waitForTimeout(1500);
  for (const k of Object.keys(starts)) delete starts[k];
  const t0 = Date.now();
  await page.goto('http://localhost:8876/');
  await page.waitForFunction(() => window.state && state.data && state.data.allAccountsInfo, null, { timeout: 30000 });
  const elapsed = Date.now() - t0;
  await page.waitForTimeout(300);
  const base = ['categories', 'months', 'transactions', 'accounts', 'scheduled'];
  const baseStarts = base.map(n => (starts[n] || [0])[0]);
  const spread = Math.max.apply(null, baseStarts) - Math.min.apply(null, baseStarts);
  console.log(JSON.stringify({ elapsed, spread, months: (starts.month || []).length }));
  ok('categories, month list, transactions, accounts and scheduled transactions all start together (within 150 ms of each other)', baseStarts.every(Boolean) && spread < 150, JSON.stringify([spread, baseStarts]));
  ok('the per-month details wait only for the month list, and go out together (3 months)', (starts.month || []).length === 3 && Math.min.apply(null, starts.month) >= starts.months[0] + LAT - 20 && Math.max.apply(null, starts.month) - Math.min.apply(null, starts.month) < 150, JSON.stringify([starts.months, starts.month]));
  ok('so the data is ready in about two request times, not six (' + LAT + ' ms each: ' + elapsed + ' ms in all)', elapsed < LAT * 3.4, String(elapsed));
  ok('the font comes from this site (no request to Google Fonts)', external.length === 0 && local.length >= 1, JSON.stringify([external, local]));
  const font = await page.evaluate(async () => {
    await document.fonts.ready;
    const loaded = [...document.fonts].filter(f => f.family.replace(/['"]/g, '') === 'IBM Plex Sans' && f.status === 'loaded').length;
    const w = (wt) => { const s = document.createElement('span'); s.style.cssText = 'position:absolute;visibility:hidden;font:' + wt + ' 20px "IBM Plex Sans"'; s.textContent = 'Net Worth 1,234.56'; document.body.appendChild(s); const x = s.getBoundingClientRect().width; s.remove(); return x; };
    return { loaded, w400: w(400), w700: w(700) };
  });
  ok('it loads and the weights differ (the one variable file covers 400-700)', font.loaded >= 1 && font.w700 > font.w400 + 1, JSON.stringify(font));
  const lt = await page.evaluate(() => ({ sum: document.getElementById('load-timing-sum').textContent, body: document.getElementById('load-timing-body').textContent, inTop: !document.getElementById('load-timing').closest('.settings-tab-block') }));
  console.log(JSON.stringify(lt));
  ok('Settings > Load timing shows the total, the stages and each request', /^Load timing · \d/.test(lt.sum) && /Page shown/.test(lt.body) && /YNAB data downloaded/.test(lt.body) && /Data processed/.test(lt.body) && /transactions/.test(lt.body) && /months\/<month> ×3/.test(lt.body) && lt.inTop, JSON.stringify(lt));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
