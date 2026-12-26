// The Summary section: Flexible Cash Flow, Net Retained and the Reconciliation.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8865, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8865/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8865/'); await page.waitForTimeout(900);

  const run = (placements, extra) => page.evaluate(([placements, extra]) => {
    const keys = ['2026-09', '2026-10'], piv = (o) => { const r = {}; keys.forEach((k, i) => { r[k] = o[i]; }); return r; };
    state.catConfig = (state.catConfig || []).filter(c => !(c.type === 'Category Group' && cfSectionOf(c.usedFor)));
    placements.forEach(([g, key]) => state.catConfig.push({ usedFor: CF_SECTION_METRICS[key], type: 'Category Group', id: g }));
    applyGroupSections();
    const all = { 'Daily Flow': ['Food', [500, 500]], 'Stock-Ups': ['Costco', [300, 200]], 'Taxes': ['Fed', [1000, 1000]], 'Base Operations': ['Rent', [2000, 2000]], 'Non-Liquid Savings': ['Roth', [700, 700]], 'Margin Reinvestment': ['Stocks', [400, 400]] };
    const gp = {}, cp = {}, ac = {}, ogp = {}, ocp = {}, oac = {};
    Object.keys(all).forEach(g => { const [c, v] = all[g]; if (EXPENSE_GROUPS.indexOf(g) !== -1) { gp[g] = piv(v); cp[g] = { [c]: piv(v) }; ac[g] = [c]; } else { ogp[g] = piv(v); ocp[g] = { [c]: piv(v) }; oac[g] = [c]; } });
    const d = Object.assign({}, state.data || {}, { allKeys: keys, incomeAcctPivot: {}, incomePayeePivot: null, groupPivot: gp, catPivot: cp, activeCats: ac, reconTxns: {}, regTxns: {}, pendingTxns: [], catIdAllTxns: {}, otherGroupPivot: ogp, otherCatPivot: ocp, otherActiveCats: oac });
    keys.forEach(k => { d.incomeAcctPivot[k] = { Checking: 10000 }; });
    state.data = d; state.selectedAccounts = { Checking: true }; state.fromKey = keys[0]; state.toKey = keys[1];
    state.expanded = {}; state.showTotalExp = true;
    switchTab('margin'); renderTable();
    const trs = [...document.querySelectorAll('#main-table tbody tr')];
    const rows = trs.filter(r => !r.classList.contains('cat-row') && !r.classList.contains('row-spacer'));
    const lab = (r) => r.cells[0].textContent.replace(/\s+/g, ' ').trim().replace(/^[▶▼] /, '');
    const labels = rows.map(lab);
    const val = (r) => { if (!r) return null; const t = r.cells[1].textContent.replace(/\s+/g, ' ').replace(/\([^)]*%\)/g, '').trim(); const m = t.match(/(-?)\$([\d,]+(?:\.\d+)?)/); return m ? (m[1] ? -1 : 1) * parseFloat(m[2].replace(/,/g, '')) : null; };
    const iIncome = labels.indexOf('Income'), iTotalInc = labels.indexOf('Total Income');
    const after = (name, from) => { for (let i = from; i < rows.length; i++) if (lab(rows[i]) === name) return i; return -1; };
    const iFlex = after('Flexible Cash Flow', 0), iRet = after('Net Retained', 0), iRec = after('Reconciliation', 0);
    const iAfterRows = labels.map((l, i) => l === 'Free Cash Flow - After Growth' ? i : -1).filter(i => i >= 0);
    const hdr = document.getElementById('cf-section-label');
    return { labels, iIncome, iTotalInc, iFlex, iRet, iRec, iAfterRows, flex: val(rows[iFlex]), ret: val(rows[iRet]), afterMain: val(rows[iAfterRows[2]]), afterUnderRetained: val(rows[iAfterRows[0]]), afterSummary: val(rows[iAfterRows[1]]), nls: labels.map((l, i) => l === 'Non-Liquid Savings' ? i : -1).filter(i => i >= 0), nlsUnder: val(rows[labels.map((l, i) => l === 'Non-Liquid Savings' ? i : -1).filter(i => i >= 0)[0]]),
      hdrColor: hdr ? hdr.style.color : null, hdrText: hdr ? hdr.textContent : null, incomeHdrClass: iIncome >= 0 ? rows[iIncome].className : null, incomeHdrColor: iIncome >= 0 ? getComputedStyle(rows[iIncome].cells[0]).color : null, recClass: iRec >= 0 ? rows[iRec].className : null,
      flexClass: iFlex >= 0 ? rows[iFlex].className : null, retClass: iRet >= 0 ? rows[iRet].className : null, afterClass: rows[iAfterRows[2]] ? rows[iAfterRows[2]].className : null,
      iMargin: labels.indexOf('Margin'), iUntr: labels.indexOf('Untracked'), iLast: labels.indexOf('Last Month Liquid Balances'), reinv: labels.map((l, i) => l === 'Reinvestment' ? i : -1).filter(i => i >= 0) };
  }, [placements, extra || null]);

  let o = await run([]);
  console.log(JSON.stringify(o.labels.slice(o.labels.indexOf('Margin'))));
  ok('Summary is the top of the table: the pinned header names it, in black, and Net Retained is the first row', o.hdrText === 'Summary' && /^(#000|rgb\(0, 0, 0\))$/.test(o.hdrColor) && o.labels[0] === 'Net Retained', JSON.stringify([o.hdrText, o.hdrColor, o.labels.slice(0, 3)]));
  ok('Income follows it, with its own (green) section heading, and everything else after that', o.iIncome > o.iFlex && o.iTotalInc > o.iIncome && o.iMargin > o.iTotalInc && /sec-income/.test(o.incomeHdrClass) && o.incomeHdrColor === 'rgb(46, 125, 50)', JSON.stringify([o.iFlex, o.iIncome, o.iTotalInc, o.iMargin, o.incomeHdrClass, o.incomeHdrColor]));
  ok('Summary order: Net Retained, then Flexible Cash Flow; the Reconciliation is back at the bottom, after the Margin section', o.iRet < o.iFlex && o.iFlex < o.iIncome && o.iRec > o.iMargin && o.iRec > o.labels.indexOf('Ready to Assign (Liquid Balances)'), JSON.stringify([o.iRet, o.iFlex, o.iIncome, o.iMargin, o.iRec]));
  ok('Flexible Cash Flow = Gross Margin 6500 - Non-Liquid Savings 700 = 5800', o.flex === 5800, o.flex);
  ok('Net Retained = Non-Liquid Savings 700 + After Growth 5400 = 6100', o.ret === 6100 && o.afterMain === 5400, JSON.stringify([o.ret, o.afterMain]));
  ok('under Flexible Cash Flow: the Gross Margin groups repeated (Reinvestment again), then After Growth as a plain row (5400)', o.reinv.length === 2 && o.reinv[0] > o.iFlex && o.reinv[0] < o.iAfterRows[1] && o.iAfterRows.length === 3 && o.iAfterRows[1] < o.iIncome && o.afterSummary === 5400, JSON.stringify([o.reinv, o.iAfterRows, o.afterSummary]));
  ok('under Net Retained: the Operating Margin groups (Non-Liquid Savings, 700, shown as a positive amount kept) and After Growth (5400) - they add up to it', o.nls.length === 2 && o.nls[0] > o.iRet && o.nls[0] < o.iAfterRows[0] && o.iAfterRows[0] < o.iFlex && o.nlsUnder === 700 && o.afterUnderRetained === 5400 && o.nlsUnder + o.afterUnderRetained === o.ret, JSON.stringify([o.nls, o.nlsUnder, o.afterUnderRetained, o.ret, o.iAfterRows]));
  ok('Flexible Cash Flow and Net Retained are styled like the After Growth line (net-val); Reconciliation like Decided Expenses (total-row, not a section header)', o.flexClass === o.afterClass && o.retClass === o.afterClass && /net-val/.test(o.afterClass) && /total-row/.test(o.recClass) && !/sec-hdr/.test(o.recClass), JSON.stringify([o.flexClass, o.retClass, o.afterClass, o.recClass]));
  ok('Untracked section is still last', o.iUntr > o.iRec, JSON.stringify([o.iUntr, o.iRec, o.iMargin]));

  o = await run([['Stock-Ups', 'growth']]);
  ok('a group under Before Growth comes off Flexible Cash Flow too: 6500 - 700 - 300 = 5500, After Growth 5100, Net Retained 700 + 5100 = 5800', o.flex === 5500 && o.afterMain === 5100 && o.ret === 5800, JSON.stringify([o.flex, o.afterMain, o.ret]));
  o = await run([['Non-Liquid Savings', 'growth']]);
  ok('Non-Liquid Savings under Before Growth: Flexible 6500 - 0 - 700 = 5800; Net Retained 0 + 5400 = 5400', o.flex === 5800 && o.ret === 5400, JSON.stringify([o.flex, o.ret]));

  // expanding a group opens both copies
  const tg = await page.evaluate(() => {
    renderTable();
    const gi = EXPENSE_GROUPS.indexOf('Margin Reinvestment');
    const arrows = () => [...document.querySelectorAll('.grp-arrow[data-group="' + gi + '"]')].map(a => a.textContent.trim());
    const rowsOf = () => [...document.querySelectorAll('tr.cat-row[data-group="' + gi + '"]')].map(r => r.style.display);
    const before = { arrows: arrows(), rows: rowsOf() };
    toggleGroup(gi);
    const open = { arrows: arrows(), rows: rowsOf(), bordered: document.querySelectorAll('tr.exp-group.grp-bordered[data-group="' + gi + '"]').length };
    return { before, open };
  });
  ok('the repeated group has the same arrow and expands/collapses together with the original', tg.before.arrows.length === 2 && tg.open.arrows.every(a => a === '▼') && tg.open.rows.length === 2 && tg.open.rows.every(d => d === '') && tg.open.bordered === 2, JSON.stringify(tg));

  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
