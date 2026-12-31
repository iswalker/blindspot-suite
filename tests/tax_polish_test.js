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
  const rowOf = (label) => page.evaluate((label) => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim() === label); return tr ? { note: tr.cells[0].querySelector('.tax-label-note') ? tr.cells[0].querySelector('.tax-label-note').textContent : '', help: (() => { const h = tr.cells[0].querySelector('.tax-help'); return h ? taxHelpMap[h.getAttribute('data-help')].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') : ''; })() } : null; }, label);
  const set = (mode) => page.evaluate((mode) => { taxBonusInMonth = mode !== 'off'; taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0'; for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = '10000'; taxDoc.m.bonus[i] = i === 5 ? '30000' : ''; } taxDoc.d.ltcg = '12000'; taxDoc.d.stcg = '2400'; taxDoc.m.sli[1] = '1000'; taxDoc.w.fed[0] = '500'; taxDoc.w.fed[5] = '1000'; taxRerender(); }, mode);
  // 1) the "after $X withheld on bonuses" subtext is only for Off-Cycle
  await set('month');
  ok('In-Month: no "withheld on bonuses" subtext under either Expected bill', (await rowOf('Expected Federal Tax Bill')).note === '' && (await rowOf('Expected State Tax Bill')).note === '');
  await set('off');
  ok('Off-Cycle keeps them', /^after \$6,600 withheld on bonuses$/.test((await rowOf('Expected Federal Tax Bill')).note) && /withheld on bonuses$/.test((await rowOf('Expected State Tax Bill')).note));
  // 2) hovering an editable dual cell keeps its numbers
  await set('month');
  const hov = async (sel) => { const loc = page.locator(sel).first(); await loc.scrollIntoViewIfNeeded(); await loc.hover(); await page.waitForTimeout(150); return page.evaluate((sel) => { const i = document.querySelector(sel), td = i.closest('td'), cs = getComputedStyle(i), v = td.querySelector('.tax-dual-view'); return { bg: cs.backgroundColor, border: cs.borderTopColor, viewVisible: v && getComputedStyle(v).visibility === 'visible' && v.textContent.trim() !== '', plain: !td.classList.contains('tax-dual') }; }, sel); };
  const sliHov = await hov('#tax-month-table input[data-k="sli"][data-m="1"]');
  ok('hovering a Student Loan Interest cell: its numbers stay visible and only the outline appears (no white fill)', sliHov.viewVisible && (sliHov.bg === 'rgba(0, 0, 0, 0)' || sliHov.bg === 'transparent') && sliHov.border !== 'rgba(0, 0, 0, 0)' && sliHov.border !== 'transparent', JSON.stringify(sliHov));
  const whHov = await hov('#tax-month-table input[data-k="wh-fed"][data-m="5"]');
  ok('hovering a bonus-withholding cell does the same', whHov.viewVisible && !whHov.plain && (whHov.bg === 'rgba(0, 0, 0, 0)' || whHov.bg === 'transparent'), JSON.stringify(whHov));
  const plainHov = await hov('#tax-month-table input[data-k="wages"][data-m="2"]');
  ok('a plain input behaves as before (outline on hover, its text in the input itself)', plainHov.plain, JSON.stringify(plainHov));
  // while typing, the raw entry shows on a white field
  const f = page.locator('#tax-month-table input[data-k="wh-fed"][data-m="5"]'); await f.click(); await page.waitForTimeout(100);
  const typing = await page.evaluate(() => { const i = document.activeElement, cs = getComputedStyle(i); return { bg: cs.backgroundColor, val: i.value, viewHidden: getComputedStyle(i.closest('td').querySelector('.tax-dual-view')).visibility === 'hidden' }; });
  ok('focused: the raw entry on a white field, with the text underneath hidden', typing.val === '1000' && typing.bg === 'rgb(255, 255, 255)' && typing.viewHidden, JSON.stringify(typing));
  await page.mouse.click(5, 5);
  // 3) Gross Income hover includes capital gains
  const g = await rowOf('Gross Income');
  ok('the Gross Income hover lists Short-Term and Long-Term Capital Gains', /Wages \+ Bonuses \+ Interest & Incentives \+ Short-Term Capital Gains \+ Long-Term Capital Gains/.test(g.help) && /short-term capital gains/.test(g.help) && /long-term gains count here/.test(g.help), g.help);
  // 4) bottom tables
  const bt = await page.evaluate(() => { const t = document.getElementById('tax-fed-brk').textContent, st = document.getElementById('tax-state-brk').textContent; return { fed: t, st }; });
  ok('the bottom tables say "Effective Tax Rate" and "Gross tax" (not "On gross income" / "Blended rate")', /Effective Tax Rate/.test(bt.fed) && /Gross tax/.test(bt.fed) && !/Blended rate|On gross income/.test(bt.fed + bt.st) && /Effective Tax Rate/.test(bt.st) && /Gross tax/.test(bt.st), bt.fed.slice(-220));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
