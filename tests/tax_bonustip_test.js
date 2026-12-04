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
  const setup = (o) => page.evaluate((o) => {
    taxBonusInMonth = o.mode !== 'off';
    taxDoc = taxNewDoc(); taxDoc.state = o.state || 'DE'; taxDoc.dependents = '0';
    for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = '10000'; taxDoc.m.bonus[i] = i === 5 ? '30000' : ''; }
    taxRerender();
    const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim() === 'Bonuses');
    return [...tr.cells].slice(3).map(c => c.getAttribute('data-tip') || '');
  }, o);
  const tips = await setup({});
  ok('only the month with a bonus has the hover', tips.every((t, i) => i === 5 ? t !== '' : t === ''), JSON.stringify(tips.map(t => t.length)));
  const lines = tips[5].split('\n');
  ok('the breakdown: $30,000 bonus, - Federal $6,600 (22%), - Delaware $1,980 (6.6%), - FICA $2,295 (7.65%), = $19,125', lines[0] === '$30,000 bonus' && lines[1] === '\u2212 $6,600 Federal (22% flat withholding)' && lines[2] === '\u2212 $1,980 Delaware (6.6%)' && lines[3] === '\u2212 $2,295 FICA (7.65%)' && lines[4] === '= $19,125 after withholding', JSON.stringify(lines));
  ok('a note says its actual federal tax differs from the flat withholding and settles at filing', /Its actual tax is \$5,300 federal, \$1,980 Delaware: the difference settles when you file\./.test(lines[5] || ''), JSON.stringify(lines[5]));
  const off = await setup({ mode: 'off' });
  ok('the same breakdown on Off-Cycle', off[5].split('\n')[4] === '= $19,125 after withholding' && off.every((t, i) => i === 5 ? t : !t), JSON.stringify(off[5]));
  const tx = await setup({ state: 'TX' });
  const tl = tx[5].split('\n');
  ok('no state line in a state with no income tax', !tl.some(x => /Delaware|Texas/.test(x)) && tl[3] === '= $21,105 after withholding' && /Its actual tax is \$5,300 federal: /.test(tl[4] || ''), JSON.stringify(tl));
  // the live hover
  await setup({});
  const td = page.locator('#tax-month-table tbody tr', { hasText: 'Bonuses' }).locator('td').nth(8);
  await td.scrollIntoViewIfNeeded(); await page.waitForTimeout(250);
  await td.hover(); await page.waitForTimeout(250);
  const shown = await page.evaluate(() => { const t = document.getElementById('lw-tooltip'); return { vis: getComputedStyle(t).display !== 'none', html: t.querySelector('.taxtt-tip') ? t.querySelector('.taxtt-tip').innerHTML : '' }; });
  ok('hovering the June bonus cell shows the breakdown, one figure per line', shown.vis && (shown.html.match(/<br>/g) || []).length >= 4 && /<b>\$30,000<\/b> bonus/.test(shown.html) && /= \$19,125 after withholding/.test(shown.html), JSON.stringify(shown));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
