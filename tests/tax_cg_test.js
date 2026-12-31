const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8853, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8853/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8853/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const near = (x, y) => Math.abs(x - y) < 0.01;
  const setup = (o) => page.evaluate((o) => {
    taxDoc = taxNewDoc(); taxDoc.state = o.state || 'DE'; taxDoc.dependents = '0'; taxDoc.status = o.status || 'JOINT';
    for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = '10000'; taxDoc.m.bonus[i] = (o.bonus || {})[i] != null ? String(o.bonus[i]) : ''; }
    taxDoc.d.stcg = o.st != null ? String(o.st) : ''; taxDoc.d.ltcg = o.lt != null ? String(o.lt) : '';
    taxRerender();
    const c = taxCompute(taxDoc), sum = a => a.reduce((x, y) => x + y, 0);
    return { A: c.A, AN: { fedDue: c.AN.fedDue, stateDue: c.AN.stateDue, fedExpected: c.AN.fedExpected, gross: c.AN.gross, agi: c.AN.agi }, R: { fedTax: c.R.fedTax, fedDue: c.R.fedDue, gross: c.R.gross, agi: c.R.agi, grossLit: c.R.grossLit }, sumDue: sum(c.R.fedDue), brk: c.L.fedBrackets, L: { z: c.L.cgZeroTop, f: c.L.cgFifteenTop, lim: c.L.cgLossLimit } };
  }, o);
  const ordTax = (x, brk) => { let t = 0; for (let i = 0; i < brk.length; i++) { const lo = brk[i].from, hi = i + 1 < brk.length ? brk[i + 1].from : Infinity; if (x <= lo) break; t += (Math.min(x, hi) - lo) * brk[i].rate; } return t; };
  const rowOf = (label) => page.evaluate((label) => {
    const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim() === label);
    if (!tr) return null;
    return { op: tr.cells[0].querySelector('.tax-op').textContent, chip: tr.cells[1].textContent.trim(), ann: (tr.cells[2].querySelector('input') ? tr.cells[2].querySelector('input').value : tr.cells[2].textContent).replace(/\s+/g, ' ').trim(), months: [...tr.cells].slice(3).map(c => (c.querySelector('input') ? c.querySelector('input').value : c.textContent).replace(/\s+/g, ' ').trim()) };
  }, label);
  // ---- the figures come from the tax data ----
  const base = await setup({});
  ok('2026 married-filing-jointly figures: 0% to $98,900, 15% to $613,700, $3,000 loss limit', base.L.z === 98900 && base.L.f === 613700 && base.L.lim === 3000, JSON.stringify(base.L));
  // ---- $50,000 long-term gain in June on $120,000 of wages (JOINT) ----
  const a = await setup({ lt: 50000 });
  // taxable = 170,000 - 32,200 = 137,800; ordinary 87,800; 11,100 of the gain at 0% (to 98,900), 38,900 at 15%
  ok('long-term gain stacks on top: $11,100 at 0%, $38,900 at 15%, none at 20%', near(a.A.fedTaxable, 137800) && near(a.A.cg.pref, 50000) && near(a.A.fedOrdTaxable, 87800) && near(a.A.cg.amt0, 11100) && near(a.A.cg.amt15, 38900) && near(a.A.cg.amt20, 0), JSON.stringify(a.A.cg));
  ok('federal tax = ordinary brackets on $87,800 + $5,835 on the gain', near(a.A.fedOrdTax, ordTax(87800, a.brk)) && near(a.A.cg.tax, 5835) && near(a.A.fedTax, ordTax(87800, a.brk) + 5835), JSON.stringify([a.A.fedOrdTax, a.A.cg.tax, a.A.fedTax]));
  const st = await setup({ st: 50000 });
  ok('the same amount short-term is ordinary income, through the brackets', st.A.cg.pref === 0 && near(st.A.fedTax, ordTax(137800, st.brk)) && st.A.fedTax > a.A.fedTax + 3000, JSON.stringify([st.A.fedTax, a.A.fedTax]));
  ok('short-term raises the annual and the paystub months (like interest); long-term only the annual', st.sumDue > base.sumDue + 100 && near(a.sumDue, base.sumDue) && a.AN.fedDue > base.AN.fedDue + 5000, JSON.stringify([base.sumDue, st.sumDue, a.sumDue, a.AN.fedDue]));
  ok('Expected Federal Tax Bill carries the gain tax with nothing withheld: it equals the year\'s Income Tax Due', near(a.AN.fedExpected, a.AN.fedDue), JSON.stringify(a.AN));
  // 20% above the second threshold
  const big = await setup({ lt: 900000 });
  ok('a large gain reaches the 20% band: 0% to $98,900, 15% to $613,700, 20% above', near(big.A.cg.amt0, 98900 - big.A.fedOrdTaxable) && near(big.A.cg.amt15, 613700 - 98900) && big.A.cg.amt20 > 100000 && near(big.A.cg.amt0 + big.A.cg.amt15 + big.A.cg.amt20, big.A.cg.pref), JSON.stringify(big.A.cg));
  // Netting
  const m1 = await setup({ st: -10000, lt: 30000 });
  ok('a short-term loss nets against a long-term gain: $20,000 is taxed at the long-term rates', near(m1.A.cg.net, 20000) && near(m1.A.cg.pref, 20000), JSON.stringify(m1.A.cg));
  const m2 = await setup({ st: 10000, lt: -4000 });
  ok('a long-term loss nets against a short-term gain: $6,000 of ordinary income, no long-term gain', near(m2.A.cg.net, 6000) && m2.A.cg.pref === 0 && near(m2.A.fedTaxable, 120000 + 6000 - 32200), JSON.stringify(m2.A.cg));
  const lo = await setup({ lt: -5000 });
  ok('a $5,000 net loss lowers income by only $3,000: AGI = $120,000 - $3,000', near(lo.A.cg.disallowed, 2000) && near(lo.AN.agi, 117000), JSON.stringify([lo.A.cg, lo.AN.agi]));
  const sep = await setup({ lt: -5000, status: 'SEPARATE' });
  ok('married filing separately: the loss limit is $1,500', sep.L.lim === 1500 && near(sep.A.cg.disallowed, 3500), JSON.stringify([sep.L, sep.A.cg]));
  // ---- the table ----
  await setup({ lt: 50000, st: 1000 });
  const labels = await page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()));
  ok('Short-Term and Long-Term Capital Gains sit right under Interest & Incentives, in that order', labels.indexOf('Short-Term Capital Gains') === labels.indexOf('Interest & Incentives') + 1 && labels.indexOf('Long-Term Capital Gains') === labels.indexOf('Interest & Incentives') + 2, labels.join('|'));
  const sr = await rowOf('Short-Term Capital Gains'), lr = await rowOf('Long-Term Capital Gains');
  ok('both are annual entries with a + operator: the year in Est. Annual (an input), the months its read-only even shares', sr.op === '+' && lr.op === '+' && sr.ann === '$1,000' && lr.ann === '$50,000' && sr.months.every(m => m === '$83') && lr.months.every(m => m === '$4,167') && await page.evaluate(() => ['stcg', 'ltcg'].every(k => document.querySelectorAll('#tax-month-table input[data-k="' + k + '"]').length === 1 && document.querySelector('#tax-month-table input[data-k="' + k + '"]').getAttribute('data-m') === 'A')), JSON.stringify([sr, lr]));
  ok('both are tagged Annual ÷ 12', sr.chip === 'Annual ÷ 12' && lr.chip === 'Annual ÷ 12', JSON.stringify([sr.chip, lr.chip]));
  const g = await rowOf('Gross Income');
  ok('Gross Income includes both: each month shows $14,250 (wages + both gains) struck through then $10,083 (regular pay + short-term)', g.months.every(m => m === '$14,250 $10,083') && /\$121,000 \$171,000$/.test(g.ann), JSON.stringify(g));
  const mg = await rowOf('Modified Adjusted Gross Income (MAGI)');
  ok('MAGI months leave the long-term gain out ($10,083), the annual has it (struck months total, then the year)', mg.months.every(m => m === '$10,083') && /\$121,000 \$171,000$/.test(mg.ann), JSON.stringify(mg));
  ok('no FICA on gains: FICA Wages stay wages only', (await rowOf('FICA Wages')).months.every(m => m === '$10,000'));
  // help text
  const tip = await page.evaluate(() => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => t.cells[0].textContent.includes('Federal Income Tax') && !t.cells[0].textContent.includes('Due')); const h = tr.cells[0].querySelector('.tax-help'); return taxHelpMap[h.getAttribute('data-help')].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); });
  ok('the Federal Income Tax help explains the two parts and the long-term bands', /of ordinary income through the federal brackets/.test(tip) && /of long-term capital gains at 0% \/ 15% \/ 20%/.test(tip) && /falls under the \$98,900 limit for 0%/.test(tip) && /is taxed at 15% \(up to \$613,700/.test(tip) && /Short-term gains are ordinary income/.test(tip), tip);
  const fed = await rowOf('Federal Income Tax Due'), fedtax = await rowOf('Federal Income Tax');
  ok('Federal Income Tax Due annual: the months\' total struck through, then the year with the long-term tax', /^\? \$\d[\d,]* \$\d[\d,]*$/.test(fed.ann) || /\$[\d,]+ \$[\d,]+$/.test(fed.ann), fed.ann);
  ok('Federal Income Tax and State Income Tax rows keep the × operator', fedtax.op === '×');
  // no gains: nothing new shows
  await setup({});
  const t0 = await page.evaluate(() => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => t.cells[0].textContent.includes('Federal Income Tax') && !t.cells[0].textContent.includes('Due')); const h = tr.cells[0].querySelector('.tax-help'); return taxHelpMap[h.getAttribute('data-help')].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); });
  ok('without gains the Federal Income Tax help stays the plain brackets sentence', !/long-term capital gains at/.test(t0) && /through the federal brackets below/.test(t0), t0);
  // the figures panel lists the rates
  ok('the tax figures list shows the long-term rates', await page.evaluate(() => /Long-term capital gains/.test(document.getElementById('tax-figures').textContent)));
  // Texas: no state tax, gains still taxed federally
  const tx = await setup({ state: 'TX', lt: 50000 });
  ok('a no-income-tax state still taxes the long-term gain federally', near(tx.A.cg.tax, 5835) && tx.AN.stateDue === 0, JSON.stringify([tx.A.cg.tax, tx.AN.stateDue]));
  // Delaware taxes it as ordinary income
  const de = await setup({ state: 'DE', lt: 50000 }), de0 = await setup({ state: 'DE' });
  ok('Delaware taxes the gain like ordinary income: State Taxable Income up by the gain, tax by the 6.6% bracket', near(de.AN.stateDue - de0.AN.stateDue, 50000 * 0.066), JSON.stringify([de.AN.stateDue, de0.AN.stateDue]));
  // The YTD Expected Tax Bill still meets the year by December with a long-term gain in the mix
  const ytd = await page.evaluate(() => { taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0'; for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '10000'; taxDoc.d.ltcg = '50000'; taxDoc.m.bonus[3] = '20000'; taxDoc.w.fed[0] = '500'; taxDoc.w.state[0] = '300'; taxRerender(); const c = taxCompute(taxDoc); return { fed: [c.expMonths[11], c.AN.fedExpected], st: [c.expStMonths[11], c.AN.stateExpected] }; });
  ok('Expected Tax Bill: December of the YTD months meets the year (federal and state) with a gain and a bonus', near(ytd.fed[0], ytd.fed[1]) && near(ytd.st[0], ytd.st[1]), JSON.stringify(ytd));
  // typing into the annual cell: it takes math, is kept for the year, and the months follow
  await page.evaluate(() => { taxDoc = taxNewDoc(); taxDoc.state = 'DE'; taxDoc.dependents = '0'; for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '10000'; taxRerender(); });
  const inp = page.locator('#tax-month-table input[data-k="ltcg"][data-m="A"]');
  await inp.click(); await inp.fill('40000+20000'); await inp.press('Tab'); await page.waitForTimeout(150);
  const typed = await page.evaluate(() => ({ raw: taxDoc.d.ltcg, ann: taxCompute(taxDoc).AN.ltcg, m: taxCompute(taxDoc).v.ltcg[0] }));
  ok('typing 40000+20000 in the Long-Term annual cell stores the entry, counts $60,000 and spreads $5,000 a month', typed.raw === '40000+20000' && near(typed.ann, 60000) && near(typed.m, 5000), JSON.stringify(typed));
  ok('the cell shows the formatted figure when not focused', await page.evaluate(() => document.querySelector('#tax-month-table input[data-k="ltcg"][data-m="A"]').value) === '$60,000');
  // a copy saved while gains were entered by month carries its total over to the year
  const mig = await page.evaluate(() => { const d = taxNewDoc(); d.m.ltcg = ['','','','','','50000','','','','','','']; d.m.stcg = ['1000','1000','','','','','','','','','','']; const n = taxNormalize(JSON.parse(JSON.stringify(d))); return [n.d.ltcg, n.d.stcg]; });
  ok('a copy saved with monthly gains carries the totals to the yearly figures ($50,000 and $2,000)', mig[0] === '50000' && mig[1] === '2000', JSON.stringify(mig));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
