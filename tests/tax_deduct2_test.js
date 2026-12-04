const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8809, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('tax-show-statemisc', '1'); localStorage.setItem('tax-show-medical', '1'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8809/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8809/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const run = (o, st) => page.evaluate(([o, st]) => {
    taxDoc = taxNewDoc(); taxDoc.state = st || 'DE'; taxDoc.dependents = '0';
    for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '10000';
    Object.keys(o).forEach(k => o[k].forEach((v, i) => taxDoc.m[k][i] = v === null ? '' : String(v)));
    taxRerender();
    const c = taxCompute(taxDoc); return { floor: c.fed.givingFloor, giving: c.fed.giving, paid: c.fed.givingPaid, s529: c.A.s529, s529Ok: c.A.s529Ok, barred: c.A.s529Barred };
  }, [o, st]);
  const row = (label) => page.evaluate((label) => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() === label); if (!tr) return null; const an = tr.cells[2]; return { badge: (tr.cells[0].querySelector('.tax-badge') || {}).textContent || '', badgeCls: (tr.cells[0].querySelector('.tax-badge') || {}).className || '', annInput: !!an.querySelector('input'), struck: (an.querySelector('.tax-struck') || {}).textContent || '', struckStyle: an.querySelector('.tax-struck') ? getComputedStyle(an.querySelector('.tax-struck')).textDecorationLine : '', text: an.textContent.replace('?', '').replace(/\s+/g, ' ').trim(), monthInputs: tr.querySelectorAll('input.tax-cell').length }; }, label);
  // 1) applies-to tags
  await run({ mortgage: Array(12).fill(1000) });
  const tags = {}; for (const l of ['Giving Over $600', 'Mortgage Interest', 'Property Taxes', 'Non-HSA Medical Over $9,000', 'Misc. Over $2,400', 'Federal Deductions Total', 'Delaware Deductions Total']) tags[l] = (await row(l) || {}).badge;
  ok('every Deductions line carries an Applies-to tag: Both for the shared ones, State for Misc. and the state total (the federal total carries a note instead)', tags['Giving Over $600'] === 'Both' && tags['Mortgage Interest'] === 'Both' && tags['Property Taxes'] === 'Both' && tags['Non-HSA Medical Over $9,000'] === 'Both' && tags['Misc. Over $2,400'] === 'State' && tags['Federal Deductions Total'] === '' && tags['Delaware Deductions Total'] === 'State', JSON.stringify(tags));
  const cls = await page.evaluate(() => [...document.querySelectorAll('#tax-month-table .tax-badge')].map(b => b.className.replace('tax-badge ', '')).filter((v, i, a) => a.indexOf(v) === i).sort().join());
  ok('the badges are the same coloured ones as the credits table', cls === 'tax-b-both,tax-b-fed,tax-b-state', cls);
  await run({ mortgage: Array(12).fill(3000) }, 'TX');
  const tx = await row('Mortgage Interest');
  ok('a state with no income tax shows "Federal" instead of "Both"', tx.badge === 'Federal', tx.badge);
  // 3) labels
  await run({});
  const lbl = await page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()));
  ok('Giving, medical and misc. labels carry the dollar minimum: Giving Over $600 (0.5% of 120k AGI), Non-HSA Medical Over $9,000 (the lower of 7.5% and 10%), Misc. Over $2,400 (2%)', lbl.includes('Giving Over $600') && lbl.includes('Non-HSA Medical Over $9,000') && lbl.includes('Misc. Over $2,400') && !lbl.includes('Giving') && !lbl.some(x => /Not HSA|Over 2%/.test(x)), lbl.filter(x => /Giving|Medical|Misc/.test(x)).join('|'));
  await page.evaluate(() => { taxDoc.m.wages = taxDoc.m.wages.map(() => '20000'); taxRerender(); });
  const lbl2 = await page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()).filter(x => /Giving|Medical|Misc/.test(x)));
  ok('and they follow AGI (240k: $1,200 / $18,000 / $4,800)', lbl2.includes('Giving Over $1,200') && lbl2.includes('Non-HSA Medical Over $18,000') && lbl2.includes('Misc. Over $4,800'), lbl2.join('|'));
  const tipMisc = await page.evaluate(() => { taxRerender(); const e = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /Misc\. Over/.test(t.cells[0].textContent)).querySelector('.tax-help'); return taxHelpMap[e.getAttribute('data-help')]; });
  ok('the Misc. help lists what is included: job expenses (union dues, uniforms, ...), tax preparation, investment fees (safe deposit box, advisory fees, ...), hobby expenses, appraisal fees', ['union dues', 'uniforms', 'tax preparation', 'e-filing', 'investment advisory', 'safe deposit', 'hobby', 'appraisal', 'job-search'.replace('job-search', 'looking for a new job')].every(w => tipMisc.toLowerCase().includes(w)), tipMisc.slice(0, 300));
  ok('...and gets a wider tooltip for the long list', /taxtt-wide-mark/.test(tipMisc));
  // 2) Giving annual: not editable, struck sum then counted
  await run({ giving: [null, null, 5000] });
  let g = await row('Giving Over $600');
  ok('Giving: the Est. Annual cell is not editable', !g.annInput && g.monthInputs === 12, JSON.stringify(g));
  ok('it shows the actual sum struck through, then what counts after the floor: $5,000 then $4,400', g.struck === '$5,000' && g.struckStyle === 'line-through' && /\$5,000 \$4,400$/.test(g.text), JSON.stringify(g));
  await run({ giving: [null, null, 500] }); g = await row('Giving Over $600');
  ok('under the floor nothing counts: struck $500, then $0', g.struck === '$500' && /\$500 \$0$/.test(g.text), JSON.stringify(g));
  const r0 = await run({ giving: [null, null, 400, null, null, null, 800] }); g = await row('Giving Over $600');
  ok('several months add up before the floor applies (400 + 800 = 1,200 -> 600 counts)', g.struck === '$1,200' && /\$1,200 \$600$/.test(g.text), JSON.stringify([g, r0]));
  await run({}); g = await row('Giving Over $600');
  ok('nothing entered: just $0, no strike-through', g.struck === '' && g.text === '$0', JSON.stringify(g));
  // 529: same treatment
  const r5 = await run({ s529: [null, null, 5000] }); const s5 = await row('529 Contributions');
  ok('529: not editable, shows the sum struck through then what the state subtracts', !s5.annInput && s5.struck === '$5,000' && s5.struckStyle === 'line-through' && new RegExp('\\$5,000 \\$' + Math.round(r5.s529Ok).toLocaleString('en-US') + '$').test(s5.text) && r5.s529Ok < 5000, JSON.stringify([s5, r5]));
  await page.evaluate(() => { taxDoc.m.s529 = taxDoc.m.s529.map(() => ''); taxDoc.m.s529[0] = '300'; taxRerender(); });
  const s6 = await row('529 Contributions');
  ok('529 under the cap: just the amount, no strike-through', s6.struck === '' && s6.text === '$300', JSON.stringify(s6));
  await page.evaluate(() => { taxDoc.m.wages = taxDoc.m.wages.map(() => '30000'); taxDoc.m.s529[0] = '5000'; taxRerender(); });
  const s7 = await row('529 Contributions');
  ok('529 over the AGI limit: the whole sum struck through, then $0', s7.struck === '$5,000' && /\$5,000 \$0$/.test(s7.text), JSON.stringify(s7));
  // the others keep an editable annual
  await run({ mortgage: Array(12).fill(1000) }); const mrow = await row('Mortgage Interest');
  ok('Mortgage Interest\'s Est. Annual is locked too: just the total of the months', !mrow.annInput && mrow.text === '$12,000' && mrow.monthInputs === 12, JSON.stringify(mrow));
  await page.screenshot({ path: require('./lib').shot('tax_deduct2.png'), clip: { x: 0, y: 480, width: 1400, height: 520 } });
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
