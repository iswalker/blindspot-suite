const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const T = (o) => Object.assign({ metric: '', type: 'Target', text: '', section: 'Runway', amount: '', unit: '', multiplier: null, track_against: '', date_range: '', assoc_category_ids: '', past_value: 0, notes: '', old_account_ids: '', old_category_ids: '' }, o);
let rows = [
  T({ id: 1, position: 1, metric: 'Runway Goal', text: 'Retire' }),
  T({ id: 2, position: 2, metric: 'Runway Column 1', text: 'Now' }),
  T({ id: 3, position: 3, metric: 'Runway Step 1', text: 'Buy house', track_against: 'Runway Column 1', unit: '2030-06-01' }),
  T({ id: 4, position: 4, metric: 'Runway Step 2', text: 'Pay off car', track_against: 'Runway Column 1' }),
];
let patches = [];
(async () => {
  await new Promise(r => srv.listen(8791, r));
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => {
    if (r.request().method() === 'PATCH') { const body = JSON.parse(r.request().postData()); patches.push(body); (body.updates || []).forEach(u => { const row = rows.find(x => x.id === u.id); Object.assign(row, u); }); }
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows }) });
  });
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8791/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('runway')); await page.waitForTimeout(600);
  // the page's clock is pinned (tests/lib.js), so the expected years are worked out from the same day
  const yrs = d => ((new Date(d).getTime() - Date.UTC(2026, 11, 4, 12, 0, 0)) / (365.25 * 86400000)).toFixed(1) + 'y';
  const pills = () => page.evaluate(() => [...document.querySelectorAll('.runway-date-pill')].map(p => ({ t: p.textContent, title: p.title, empty: p.classList.contains('rw-pill-empty') })));
  let p = await pills();
  ok('read mode: one orange pill with years, hover shows the date', p.length === 1 && p[0].t === yrs('2030-06-01') && /Target date: Jun 1, 2030/.test(p[0].title), JSON.stringify(p));
  await page.keyboard.press('Control+e'); await page.waitForTimeout(300);
  p = await pills();
  ok('edit mode: every step shows a date pill; the empty one is faded', p.length === 2 && p[0].t === '2030-06-01 · ' + yrs('2030-06-01') && p[1].empty && !p[0].empty, JSON.stringify(p));
  const ed = page.locator('.runway-date-pill .rw-edit[data-field="unit"]').first();
  await ed.click(); await page.keyboard.press('Control+a'); await page.keyboard.type('2032-01-15');
  ok('the years update live while typing', (await page.textContent('.runway-date-pill .rw-date-yrs')) === ' · ' + yrs('2032-01-15'));
  await page.keyboard.press('Control+a'); await page.keyboard.type('soon');
  ok('an unparseable entry shows "?"', (await page.textContent('.runway-date-pill .rw-date-yrs')) === ' · ?');
  await page.keyboard.press('Control+a'); await page.keyboard.type('2032-01-15');
  // add a date to the second (empty) step
  await page.locator('.runway-date-pill .rw-edit[data-field="unit"]').nth(1).click(); await page.keyboard.type('2028-03-01');
  await page.locator('.runway-step').first().screenshot({ path: require('./lib').shot('rw_date_edit.png') });
  await page.keyboard.press('Control+s'); await page.waitForTimeout(700);
  const last = patches[patches.length - 1] || {};
  ok('save writes the Unit column for both steps', JSON.stringify((last.updates || []).map(u => [u.id, u.unit]).sort()) === JSON.stringify([[3, '2032-01-15'], [4, '2028-03-01']]), JSON.stringify(last));
  p = await pills();
  ok('after save: both pills show the recomputed years', p.length === 2 && p[0].t === yrs('2032-01-15') && p[1].t === yrs('2028-03-01'), JSON.stringify(p));
  // clear one and save: the pill goes away
  await page.keyboard.press('Control+e'); await page.waitForTimeout(300);
  await page.locator('.runway-date-pill .rw-edit[data-field="unit"]').nth(1).click(); await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+s'); await page.waitForTimeout(700);
  p = await pills();
  ok('clearing the date and saving removes the pill', p.length === 1 && rows.find(r => r.id === 4).unit === '', JSON.stringify(p));
  await page.screenshot({ path: require('./lib').shot('rw_date.png') });
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
