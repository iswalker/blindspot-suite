// Net Worth Delta target: entered as a yearly %, kept as the compounded monthly %; the table header shows the yearly one, the rows the monthly one; Preview steps in yearly points.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8881, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8881/'); await page.waitForTimeout(900);
  await page.evaluate(() => { localStorage.setItem('nw-custom-rate', '1.5'); localStorage.removeItem('nw-custom-rate-unit'); });
  await page.goto('http://localhost:8881/'); await page.waitForTimeout(900);

  // a custom rate saved when it was monthly (1.5) comes out as the yearly equivalent, once
  const cr = await page.evaluate(() => ({ rate: state.nwCustomRate, unit: localStorage.getItem('nw-custom-rate-unit'), stored: localStorage.getItem('nw-custom-rate') }));
  ok('an old custom rate of 1.5%/month is converted once to 19.56%/year', cr.rate === 19.56 && cr.unit === 'annual' && cr.stored === '19.56', JSON.stringify(cr));
  await page.reload(); await page.waitForTimeout(800);
  ok('and stays 19.56 on the next load (not converted again)', (await page.evaluate(() => state.nwCustomRate)) === 19.56);

  const render = (monthlyStored) => page.evaluate((monthlyStored) => {
    const months = []; for (let y = 2025; y <= 2026; y++) for (let m = 1; m <= 12; m++) months.push(y + '-' + String(m).padStart(2, '0'));
    const tx = {}; months.forEach(k => { tx[k] = 100; });
    const info = { N1: { name: 'Savings', type: 'savings', balance: 3000, closed: false, on_budget: true } };
    const list = [Object.assign({ id: 'N1' }, info.N1)];
    state.data = Object.assign({}, state.data || {}, { allAccountsInfo: info, lwAccounts: list, nwAccounts: list, acctTxns: { N1: tx }, acctTxnsTracking: {}, allKeys: months });
    state.nwSelectedAccounts = { N1: true }; state.nwFromKey = '2026-06'; state.nwToKey = '2026-12'; state.nwPipelineMode = '';
    state.catConfig = (state.catConfig || []).filter(c => !/net worth delta/i.test(c.usedFor || '')).concat([{ usedFor: 'Net Worth Delta', type: 'Target', id: '', amount: monthlyStored, unit: '%' }]);
    renderNetWorthBody();
    const th = [...document.querySelectorAll('#nw-table thead th')].map(t => t.textContent.replace(/\s+/g, ' ').trim());
    const row = [...document.querySelectorAll('#nw-table tbody tr')].find(r => r.cells[0].textContent.trim() === 'December 2026');
    return { th, delta: row ? row.cells[row.cells.length - 1].textContent.replace(/\s+/g, ' ').trim() : null };
  }, monthlyStored);

  let o = await render(1.5);
  console.log(JSON.stringify(o));
  ok('the Net Worth Delta header shows the yearly target (a stored 1.5%/month is 19.56%/yr)', o.th[o.th.length - 1] === 'Net Worth Delta · 19.56%/yr', JSON.stringify(o.th));
  ok('the month rows keep the monthly equivalent (1.5% of the month before: +$29 on 2,900 -> shown as +$43.50 (+1.5%))', /\(\+1\.5%\)/.test(o.delta) && /\+\$43\.50/.test(o.delta), o.delta);
  const mo = nwMonthly => nwMonthly;
  o = await render(1.530947);
  ok('a yearly 20% (kept as 1.530947%/month) shows as 20%/yr and +1.5% a month (one decimal)', o.th[o.th.length - 1] === 'Net Worth Delta · 20%/yr' && /\(\+1\.5%\)/.test(o.delta) && !/1\.53/.test(o.delta), JSON.stringify([o.th, o.delta]));
  o = await render(1.388843);
  ok('the monthly target is rounded to one decimal (18% a year is 1.39% a month -> 1.4%)', /\(\+1\.4%\)/.test(o.delta) && !/1\.39/.test(o.delta), o.delta);
  const al = await page.evaluate(() => { const th = [...document.querySelectorAll('#nw-table thead th')], r = document.querySelector('#nw-table tbody tr'); return { head: th.map(x => getComputedStyle(x).textAlign), cells: [...r.cells].map(x => getComputedStyle(x).textAlign), names: th.map(x => x.textContent.trim().slice(0, 10)) }; });
  ok('the Annualized header and its figures are right-aligned (with the Net Worth Delta column present too)', al.names[3] === 'Annualized' && al.head[3] === 'right' && al.cells[3] === 'right' && al.head[4] === 'right', JSON.stringify(al));

  // the popover: type the yearly figure, stored monthly
  const pop = await page.evaluate(() => {
    const R = (id, metric, type, text, amount) => ({ id, metric, type, text, section: 'Usage', amount: amount || '', unit: '%', multiplier: null, track_against: '', date_range: '', assoc_category_ids: '', past_value: 0, notes: '', old_account_ids: '', old_category_ids: '', position: id || 0, _key: String(id) });
    state.data.catIdToName = {}; state.data.catIdToGroup = {};
    dbCfg.status.all = 'ready';
    dbCfg.all = [R(1, 'Usage Migrated', 'Marker', ''), R(2, 'Net Worth Delta', 'Target', '', '1.5')];
    openUsageModal();
    const input = () => document.querySelector('input[aria-label="Net Worth Delta"]');
    const out = { shown: input().value, unit: input().parentNode.querySelector('.um-unit').textContent, hint: input().parentNode.querySelector('.um-hint').textContent };
    out.saveBefore = document.getElementById('um-save').disabled;
    input().value = '20'; input().dispatchEvent(new Event('input', { bubbles: true }));
    out.stored = usageWork.find(r => r.metric === 'Net Worth Delta').amount;
    out.dirty = !document.getElementById('um-save').disabled;
    renderUsageModal();
    out.shownAfter = input().value;
    input().value = 'abc'; input().dispatchEvent(new Event('input', { bubbles: true }));
    out.raw = usageWork.find(r => r.metric === 'Net Worth Delta').amount;
    usageSaveEdits(); out.msg = document.getElementById('um-msg').textContent;
    return out;
  });
  console.log(JSON.stringify(pop));
  ok('the popover shows the stored 1.5%/month as 19.56 % a year, with a yearly hint, and nothing to save yet', pop.shown === '19.56' && /year/.test(pop.unit) && /yearly/.test(pop.hint) && pop.saveBefore === true, JSON.stringify(pop));
  ok('typing 20 stores the compounded monthly figure (1.530947) and offers Save; it shows back as 20', pop.stored === '1.530947' && pop.dirty && pop.shownAfter === '20', JSON.stringify([pop.stored, pop.dirty, pop.shownAfter]));
  ok('anything that is not a number is kept as typed and refused on save', pop.raw === 'abc' && /as a number/.test(pop.msg), JSON.stringify([pop.raw, pop.msg]));

  // Preview: lines 5 and 10 points either side of the yearly target, in yearly terms
  const pv = await page.evaluate(() => {
    state.nwCustomRate = null;
    const y = computeNwOutlookSeries(10000, 20, '15y'), m = computeNwOutlookSeries(10000, 20, '12m');
    state.nwCustomRate = 12.5; const withCustom = computeNwOutlookSeries(10000, 20, '12m'); state.nwCustomRate = null;
    return { pcts: y.map(s => s.pct), labels: y.map(s => s.label), y15: y[2].vals[15], m12: m[2].vals[12], m1: m[2].vals[1], monthly: y[2].monthlyPct, hi: m[0].vals[12], custom: withCustom.filter(s => s.custom).map(s => [s.pct, s.label, s.vals[12]]) };
  });
  console.log(JSON.stringify(pv));
  ok('Preview: lines at the target and 5 and 10 points either side, labelled per year', pv.pcts.join() === '30,25,20,15,10' && pv.labels[2] === '20% / year', JSON.stringify([pv.pcts, pv.labels]));
  ok('the yearly rate compounds monthly: 20% a year takes 10,000 to 12,000 in 12 months, and 15 years to 10,000 x 1.2^15', Math.abs(pv.m12 - 12000) < 0.01 && Math.abs(pv.y15 - 10000 * Math.pow(1.2, 15)) < 0.5 && Math.abs(pv.monthly - 1.530947) < 1e-5, JSON.stringify(pv));
  ok('a custom rate is a yearly one too (12.5%: 11,250 after 12 months)', pv.custom.length === 1 && pv.custom[0][0] === 12.5 && /year/.test(pv.custom[0][1]) && Math.abs(pv.custom[0][2] - 11250) < 0.01, JSON.stringify(pv.custom));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
