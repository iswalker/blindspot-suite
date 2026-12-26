// Cash Flow: the median Flexible Cash Flow cards (top right), and Income leaving out a single payee row.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8884, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8884/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8884/'); await page.waitForTimeout(900);

  // Data for 2025-01 .. 2026-12: income 10,000 a month from the payee "Employer"; Daily Flow spend rises with the month so the median is easy to work out
  const setup = (opts) => page.evaluate((opts) => {
    const months = []; for (let y = 2025; y <= 2026; y++) for (let m = 1; m <= 12; m++) months.push(y + '-' + String(m).padStart(2, '0'));
    const use = months.filter(k => !opts.dropYear || k.slice(0, 4) !== String(opts.dropYear));
    const piv = (f) => { const r = {}; use.forEach(k => { r[k] = f(k); }); return r; };
    const idx = (k) => months.indexOf(k);
    const d = Object.assign({}, state.data || {}, { allKeys: use, incomeAcctPivot: {}, incomePayeePivot: {},
      groupPivot: { 'Daily Flow': piv(k => 1000 + 100 * idx(k)) }, catPivot: { 'Daily Flow': { Food: piv(k => 1000 + 100 * idx(k)) } }, activeCats: { 'Daily Flow': ['Food'] },
      reconTxns: {}, regTxns: {}, pendingTxns: [], catIdAllTxns: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {} });
    use.forEach(k => { d.incomeAcctPivot[k] = { Checking: 10000 + (opts.extraPayee && opts.extraPayee.months.indexOf(k) !== -1 ? opts.extraPayee.amount : 0) }; d.incomePayeePivot[k] = { Employer: { Checking: 10000 } };
      if (opts.extraPayee && opts.extraPayee.months.indexOf(k) !== -1) d.incomePayeePivot[k][opts.extraPayee.name] = { Checking: opts.extraPayee.amount }; });
    state.data = d; state.selectedAccounts = { Checking: true }; state.expanded = {}; state.excludeUnknownIncome = false;
    state.fromKey = opts.from || '2026-10'; state.toKey = opts.to || '2026-12';
    switchTab('margin'); renderTable();
    const cards = [...document.querySelectorAll('#cf-cards .home-metric-card')].map(c => [c.querySelector('.home-metric-label').textContent, c.querySelector('.home-metric-value').textContent, c.querySelector('.home-metric-value').className, !!c.querySelector('.home-metric-sub'), getComputedStyle(c.querySelector('.cf-card-sfx')).color, c.getBoundingClientRect().height]);
    const rows = [...document.querySelectorAll('#main-table tbody tr')].map(r => r.cells[0].textContent.replace(/\s+/g, ' ').trim());
    const iInc = rows.indexOf('Income'), iTot = rows.indexOf('Total Income');
    return { cards, income: rows.slice(iInc + 1, iTot + 1), pos: (() => { const e = document.getElementById('expand-all-btn').getBoundingClientRect(), c = document.getElementById('cf-cards').getBoundingClientRect(), p = document.getElementById('margin-panel').getBoundingClientRect(); return { cardsRightOfButtons: c.left >= e.right - 1 && Math.abs(c.top - e.top) < 40, atRight: p.right - c.right < 60 }; })() };
  }, opts);
  // Flexible Cash Flow in month i (from 2025-01 = 0) is 10000 - (1000 + 100 i) = 9000 - 100 i
  const flex = (i) => 9000 - 100 * i, dollars = (v) => (v < 0 ? '-' : '') + '$' + Math.abs(Math.round(v)).toLocaleString('en-US');
  let o = await setup({});
  // 2026 = months 12..23 (current month 2026-12 is the 24th): median of 12 values = average of the 6th and 7th
  const med2026 = (flex(17) + flex(18)) / 2, med2025 = (flex(5) + flex(6)) / 2;
  console.log(JSON.stringify(o));
  ok('two cards: this year\'s and last year\'s median monthly Flexible Cash Flow', o.cards.length === 2 && o.cards[0][1] === dollars(med2026) + '/mo (median)' && o.cards[1][1] === dollars(med2025) + '/mo (median)', JSON.stringify(o.cards));
  ok('each is titled with its year, and has no subtext (a shorter card)', o.cards[0][0] === '2026 Flexible Cash Flow' && o.cards[1][0] === '2025 Flexible Cash Flow' && o.cards.every(c => c[3] === false && c[5] < 70), JSON.stringify(o.cards));
  ok('the figure is the big green text with a small grey "/mo (median)" after it', o.cards.every(c => /^rgb\(13[0-9], 13[0-9], 13[0-9]\)$/.test(c[4])) && /^\$[\d,]+\/mo \(median\)$/.test(o.cards[0][1]), JSON.stringify(o.cards.map(c => [c[1], c[4]])));
  ok('they sit to the right of Expand / Collapse All, at the right of the page', o.pos.cardsRightOfButtons && o.pos.atRight, JSON.stringify(o.pos));
  o = await setup({ from: '2026-01', to: '2026-03' });
  ok('the cards do not change with the date range (same figures for Jan-Mar 2026)', o.cards.length === 2 && o.cards[0][1] === dollars(med2026) + '/mo (median)' && o.cards[1][1] === dollars(med2025) + '/mo (median)', JSON.stringify(o.cards));
  o = await setup({ dropYear: 2025 });
  ok('with no months last year there is no last-year card', o.cards.length === 1 && /^2026 /.test(o.cards[0][0]), JSON.stringify(o.cards));
  o = await setup({ dropYear: 2026, from: '2025-10', to: '2025-12' });
  ok('and the current-year card is the one left out if the budget has nothing this year', o.cards.length === 1 && /^2025 /.test(o.cards[0][0]), JSON.stringify(o.cards));

  o = await setup({ from: '2030-01', to: '2030-03' });
  ok('a range with no data shows no table, but the cards still read the budget', o.cards.length === 2, JSON.stringify(o.cards));

  // Income: one payee in the filtered range is just Total Income again
  o = await setup({ from: '2026-10', to: '2026-12' });
  ok('one payee in the range: the payee row is left out, only Total Income is shown', o.income.join('|') === 'Total Income', o.income.join('|'));
  o = await setup({ from: '2026-10', to: '2026-12', extraPayee: { name: 'Side Gig', amount: 500, months: ['2026-11'] } });
  ok('two payees in the range: both are listed above Total Income', o.income.join('|') === 'Employer|Side Gig|Total Income', o.income.join('|'));
  o = await setup({ from: '2026-12', to: '2026-12', extraPayee: { name: 'Side Gig', amount: 500, months: ['2026-11'] } });
  ok('a payee that only has income outside the range does not count: back to Total Income alone', o.income.join('|') === 'Total Income', o.income.join('|'));
  o = await setup({ from: '2026-10', to: '2026-12', extraPayee: { name: 'Tiny', amount: 50, months: ['2026-11'] } });
  ok('a payee under $100 rolls into Other, which is a second row, so both show', o.income.join('|') === 'Employer|Other|Total Income', o.income.join('|'));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
