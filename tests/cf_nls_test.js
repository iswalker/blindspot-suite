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
  const out = await page.evaluate(() => {
    const keys = ['2026-08', '2026-09', '2026-10'];
    const piv = (o) => { const r = {}; keys.forEach((k, i) => { r[k] = o[i]; }); return r; };
    const d = Object.assign({}, state.data || {}, {
      allKeys: keys, incomeAcctPivot: {}, incomePayeePivot: null,
      groupPivot: { 'Non-Liquid Savings': piv([1500, 1500, 500]) },
      catPivot: { 'Non-Liquid Savings': { 'Roth IRA': piv([1000, 1000, 500]), 'House Fund': piv([500, 500, 0]) } },
      activeCats: { 'Non-Liquid Savings': ['Roth IRA', 'House Fund'] },
      reconTxns: {}, regTxns: {}, pendingTxns: [], otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, catIdAllTxns: {}
    });
    keys.forEach((k, i) => { d.incomeAcctPivot[k] = { Checking: [10000, 10000, 5000][i] }; });
    state.data = d; state.selectedAccounts = { Checking: true }; state.fromKey = keys[0]; state.toKey = keys[2];
    state.expanded['Non-Liquid Savings'] = true;
    renderTable();
    const rows = [...document.querySelectorAll('#main-table tbody tr')];
    const find = (label) => rows.filter(r => !r.classList.contains('recon-cat-row') && !r.hasAttribute('data-recon-toggle') && r.cells[0].textContent.trim().endsWith(label)).pop();      // the main body: the Summary at the top repeats some rows
    const cells = (r) => r ? [...r.cells].slice(1).map(c => c.textContent.replace(/\s+/g, ' ').trim()) : null;
    const tips = (r) => r ? [...r.querySelectorAll('.pct-lbl')].map(x => x.getAttribute('title')) : null;
    return { grp: cells(find('Non-Liquid Savings')), roth: cells(find('Roth IRA')), house: cells(find('House Fund')), rothTips: tips(find('Roth IRA')), net: cells(find('Net Margin')) };
  });
  console.log(JSON.stringify(out));
  ok('each Non-Liquid Savings item shows its % of Remaining Income beside the amount: Roth IRA 10% / 10% / 10%', out.roth && out.roth[0].startsWith('(10.0%)') && out.roth[1].startsWith('(10.0%)') && out.roth[2].startsWith('(10.0%)'), JSON.stringify(out.roth));
  ok('House Fund: 5%, 5%, and none in the month it is $0', out.house && out.house[0].startsWith('(5.0%)') && out.house[1].startsWith('(5.0%)') && !/%/.test(out.house[2].split('$')[0]), JSON.stringify(out.house));
  ok('the group row shows its % too (15%, 15%, 10%) and each % says what it is of', out.grp && out.grp[0].startsWith('(15.0%)') && out.grp[2].startsWith('(10.0%)') && out.rothTips.every(t => t === '% of Remaining Income'), JSON.stringify([out.grp, out.rothTips]));
  ok('the AVERAGE column has it as well', out.roth[3].includes('(') && /%\)/.test(out.roth[3]), JSON.stringify(out.roth[3]));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
