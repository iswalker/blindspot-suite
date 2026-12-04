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
  const near = (x, y, e) => Math.abs(x - y) < (e == null ? 0.5 : e);
  const setup = (o) => page.evaluate((o) => {
    taxBonusInMonth = o.mode !== 'off';
    taxDoc = taxNewDoc(); taxDoc.state = o.state || 'DE'; taxDoc.dependents = '0'; taxDoc.payFreq = 'semimonthly';
    for (let i = 0; i < 12; i++) { taxDoc.m.wages[i] = '10000'; taxDoc.m.bonus[i] = i === 5 && o.bonus ? String(o.bonus) : ''; }
    if (o.lt) taxDoc.d.ltcg = String(o.lt);
    if (o.wh) { taxDoc.w.fed[0] = String(o.wh); taxDoc.w.state[0] = '300'; }
    taxRerender();
    const c = taxCompute(taxDoc), sum = a => a.reduce((x, y) => x + y, 0);
    return { fedDue: c.R.fedDue, stDue: c.R.stateDue, fedPP: c.R.fedPP, bonusPart: c.R.fedBonusPart, stBonusPart: c.R.stateBonusPart, annFed: c.AN.fedDue, annSt: c.AN.stateDue, annFica: c.AN.fica, sumFed: sum(c.R.fedDue), sumSt: sum(c.R.stateDue), gross: c.R.gross, grossLit: c.R.grossLit, magi: c.R.magi, expected: c.AN.fedExpected, expMonths: c.expMonths, bonusWh: c.AN.bonusFedWh, bonusStWh: c.AN.bonusStateWh, wh: c.wh.fed.vals, whTotal: c.wh.fed.total, A: c.A };
  }, o);
  const cells = (label) => page.evaluate((label) => {
    const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim() === label);
    if (!tr) return null;
    return { chip: tr.cells[1].textContent.trim(), tip: tr.cells[1].querySelector('.tax-bchip') ? (tr.cells[1].querySelector('.tax-bchip').getAttribute('data-tip') || '') : '', ann: (tr.cells[2].querySelector('input') ? tr.cells[2].querySelector('input').value : tr.cells[2].textContent).replace(/\s+/g, ' ').trim(), months: [...tr.cells].slice(3).map(c => (c.querySelector('input') ? c.querySelector('input').value : c.textContent).replace(/\s+/g, ' ').trim()), tips: [...tr.cells].slice(3).map(c => c.getAttribute('data-tip') || ''), note: tr.cells[0].querySelector('.tax-label-note') ? tr.cells[0].querySelector('.tax-label-note').textContent : '' };
  }, label);
  // ---- default and the setting ----
  ok('the default basis is In-Month, and the Bonus Basis filter says so', await page.evaluate(() => taxBonusInMonth === true && document.getElementById('tax-bonus-sel').value === 'month'));
  const hdr = await page.evaluate(() => { const h = document.querySelector('.tax-hdr'), labs = [...h.querySelectorAll('label.tax-filing')].map(l => l.querySelector('span').textContent), pay = (document.querySelector('.tax-hdr .csel[data-for="tax-payfreq-sel"]') || document.getElementById('tax-payfreq-sel')).getBoundingClientRect(), bon = (document.querySelector('.tax-hdr .csel[data-for="tax-bonus-sel"]') || document.getElementById('tax-bonus-sel')).getBoundingClientRect(); return { labs, inHdr: !!h.querySelector('#tax-bonus-sel'), right: bon.left >= pay.right - 1, sameRow: Math.abs(bon.top - pay.top) < 30, inSettings: !!document.querySelector('#settings-panel #tax-bonus-sel'), styled: !!document.querySelector('.tax-hdr .csel[data-for="tax-bonus-sel"]') }; });
  ok('Bonus Basis sits in the header right of Paychecks (same row), styled like the other filters, and is gone from Settings', hdr.labs.join('|') === 'State|Filing status|Dependents|Paychecks|Bonus Basis' && hdr.inHdr && hdr.right && hdr.sameRow && hdr.styled && !hdr.inSettings, JSON.stringify(hdr));
  // ---- In-Month: $30,000 bonus in June on $10,000 monthly wages (JOINT) ----
  const m = await setup({ bonus: 30000 });
  const bn = await cells('Bonuses');
  ok('Bonuses are tagged In-Month, and the tag explains it', bn.chip === 'In-Month' && /ounts in the month it happens/i.test(bn.tip), JSON.stringify([bn.chip, bn.tip]));
  const g = await cells('Gross Income');
  ok('Gross Income months include the bonus in June ($40,000) with nothing struck through, and the annual is a plain $150,000', g.months[5] === '$40,000' && g.months[4] === '$10,000' && g.ann === '$150,000', JSON.stringify(g));
  const mg = await cells('Modified Adjusted Gross Income (MAGI)'), tx = await cells('Federal Taxable Income');
  ok('MAGI and Federal Taxable Income months carry the bonus too', mg.months[5] === '$40,000' && !/\?/.test(mg.ann) && near(m.A.fedTaxable, 150000 - 32200), JSON.stringify([mg.months[5], mg.ann]));
  // paystub forecast: wages only going forward, the bonus counted once from June
  ok('months before the bonus are unchanged by it (the forecast does not know of a bonus until it arrives): $836.67 each for Jan-May', m.fedDue.slice(0, 5).every(x => near(x, 10040 / 12, 0.01)), JSON.stringify(m.fedDue.map(Math.round)));
  const tax = x => { const b = m.A ? null : null; return x; };
  const T150 = await page.evaluate(() => taxBracketTax(150000 - 32200, taxLaw('JOINT', 'DE').fedBrackets));
  const e5 = (T150 - 5 * 10040 / 12) / 7;
  ok('the bonus tax lands in June, all at once: the regular $836.67 + what the $30,000 adds to the years tax ($15,340 - $10,040 = $5,300) = $6,136.67', near(m.fedDue[5], 10040 / 12 + 5300, 0.01) && near(T150, 15340, 0.01), JSON.stringify([m.fedDue[5], T150]));
  ok('every other month is the regular $836.67 (July to December are back to normal, not carrying the bonus), and the year adds up to the full-year tax $15,340', m.fedDue.every((x, i) => i === 5 || near(x, 10040 / 12, 0.01)) && near(m.sumFed, m.annFed, 1) && near(m.annFed, 15340, 0.01), JSON.stringify([m.fedDue.map(Math.round), m.sumFed, m.annFed]));
  // per paycheck
  const fd = await cells('Federal Income Tax Due');
  ok('the Federal Income Tax Due hover shows per paycheck for the regular pay, apart from the bonus part in the bonus month only: "$418 per paycheck (the other $5,300 is on the bonus)" in June, plain after', fd.tips[5] === '$418 per paycheck (the other $5,300 is on the bonus)' && fd.tips[0] === '$418 per paycheck' && fd.tips[6] === '$418 per paycheck' && fd.tips[11] === '$418 per paycheck', JSON.stringify([fd.tips[0], fd.tips[5], fd.tips[6]]));
  const sd = await cells('State Income Tax Due');
  ok('and the State Income Tax Due hover does the same ($1,980 = 6.6% of the bonus, in June only)', sd.tips[5] === '$261 per paycheck (the other $1,980 is on the bonus)' && /^\$\d+ per paycheck$/.test(sd.tips[0]) && /^\$\d+ per paycheck$/.test(sd.tips[6]), JSON.stringify([sd.tips[0], sd.tips[5], sd.tips[6]]));
  ok('state months likewise: regular every month but June, and they add up to the state year', near(m.sumSt, m.annSt, 1) && m.stDue.every((x, i) => i === 5 || near(x, m.stDue[0], 0.01)) && near(m.stDue[5] - m.stDue[0], 1980, 0.01), JSON.stringify([m.sumSt, m.annSt, m.stDue.map(Math.round)]));
  // no off-cycle withholding machinery showing
  const ex = await cells('Expected Federal Tax Bill');
  ok('the bonus is still withheld automatically (flat 22% = $6,600 federal, state by the difference method) with no "withheld on bonuses" subtext on the Expected bill under In-Month; Expected = Due - paystub - bonus withholding', near(m.bonusWh, 6600) && m.bonusStWh > 1000 && ex.note === '' && near(m.expected, m.annFed - m.whTotal - 6600), JSON.stringify([m.bonusWh, m.bonusStWh, ex.note, m.expected]));
  // withholding projection reaches the paystub total incl. the bonus
  const w = await setup({ bonus: 30000, wh: 500 });
  ok('the projected paystub months cover the regular-pay tax, as in Off-Cycle: (10,040 - 500) / 11, total $10,040; Expected = 15,340 - 10,040 - 6,600 = -1,300', near(w.wh[1], (10040 - 500) / 11, 0.01) && near(w.whTotal, 10040, 0.01) && near(w.expected, -1300, 0.01), JSON.stringify([w.wh[1], w.whTotal, w.expected]));
  ok('the YTD Expected Tax Bill meets the year in December', near(w.expMonths[11], w.expected, 0.5), JSON.stringify([w.expMonths[11], w.expected]));
  // the withholding cells: entered struck through, then the total with the bonus withholding
  const dualCells = (label) => page.evaluate((label) => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => [...t.cells[0].childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim() === label); return { ann: tr.cells[2].textContent.replace(/\s+/g, ' ').trim(), months: [...tr.cells].slice(3).map(c => c.querySelector('.tax-dual-view') ? c.querySelector('.tax-dual-view').textContent.replace(/\s+/g, ' ').trim() : (c.querySelector('input') ? c.querySelector('input').value : '')), cls: [...tr.cells].slice(3).map(c => c.className), tips: [...tr.cells].slice(3).map(c => c.getAttribute('data-tip') || '') }; }, label);
  const wf = await dualCells('Paystub Federal Withheld');
  ok('In-Month: the bonus month\'s Paystub Federal Withheld cell shows the projected $867 struck through, then $867 + $6,600 = $7,467; other months are plain', wf.months[5] === '$867 $7,467' && wf.months[0] === '$500' && wf.months[4] === '$867' && /tax-dual/.test(wf.cls[5]) && !/tax-dual/.test(wf.cls[4]), JSON.stringify(wf));
  ok('its hover spells out the sum, and the annual is one plain with-bonus total: $16,640', /Projected \$867 \+ \$6,600 withheld on the bonus = \$7,467/.test(wf.tips[5]) && wf.ann === '$16,640', JSON.stringify([wf.tips[5], wf.ann]));
  const ws = await dualCells('Paystub State Withheld');
  ok('the state row does the same in June', /^\$\d[\d,]* \$\d[\d,]*$/.test(ws.months[5]) && !/tax-dual/.test(ws.cls[4]), JSON.stringify(ws.months[5]));
  // typing the bonus month's actual paystub withholding
  const inp = page.locator('#tax-month-table input[data-k="wh-fed"][data-m="5"]');
  await inp.click(); await inp.fill('1000'); await inp.press('Tab'); await page.waitForTimeout(200);
  const wf2 = await dualCells('Paystub Federal Withheld');
  ok('after entering $1,000 in June: stored as typed, shown struck through then $1,000 + $6,600 = $7,600', await page.evaluate(() => taxDoc.w.fed[5]) === '1000' && wf2.months[5] === '$1,000 $7,600' && /Entered \$1,000 \+ \$6,600/.test(wf2.tips[5]), JSON.stringify([wf2.months[5], wf2.tips[5]]));
  // both bases line up
  const annIn = (await dualCells('Paystub Federal Withheld')).ann;
  await page.evaluate(() => { const sel = document.getElementById('tax-bonus-sel'); sel.value = 'off'; sel.dispatchEvent(new Event('change', { bubbles: true })); }); await page.waitForTimeout(150);
  const wfOff = await dualCells('Paystub Federal Withheld');
  ok('QA: Off-Cycle shows the same annual paystub withholding as In-Month (the totals line up), with plain months', wfOff.ann.endsWith(annIn) && wfOff.months[5] === '$1,000' && !wfOff.cls.some(c => /tax-dual/.test(c)), JSON.stringify([annIn, wfOff.ann, wfOff.months[5]]));
  await page.evaluate(() => { const sel = document.getElementById('tax-bonus-sel'); sel.value = 'month'; sel.dispatchEvent(new Event('change', { bubbles: true })); taxDoc.w.fed[5] = ''; taxRerender(); }); await page.waitForTimeout(150);
  // ---- the switch: both models, same year ----
  const off = await setup({ bonus: 30000, mode: 'off' });
  ok('QA: the year is the same either way: federal $15,340, state and FICA equal in both models', near(off.annFed, m.annFed, 0.01) && near(off.annSt, m.annSt, 0.01) && near(off.annFica, m.annFica, 0.01), JSON.stringify([off.annFed, m.annFed, off.annSt, m.annSt]));
  ok('Off-Cycle (the earlier behavior): the months are regular pay, $836.67 every month, and a bonus withheld at the flat rate shows in the Expected bill', off.fedDue.every(x => near(x, 10040 / 12, 0.01)) && near(off.bonusWh, 6600) && near(off.gross[5], 10000) && near(off.grossLit[5], 40000), JSON.stringify([off.fedDue.map(Math.round), off.bonusWh, off.gross[5]]));
  await page.evaluate(() => { const sel = document.getElementById('tax-bonus-sel'); sel.value = 'off'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(150);
  const og = await cells('Gross Income'), ob = await cells('Bonuses');
  ok('using the setting itself: Off-Cycle shows the tag, the struck $40,000 in June and is remembered', ob.chip === 'Off-Cycle' && og.months[5] === '$40,000 $10,000' && await page.evaluate(() => localStorage.getItem('tax-bonus-basis') === 'off' && taxBonusInMonth === false), JSON.stringify([ob.chip, og.months[5]]));
  const ofd = await cells('Federal Income Tax Due');
  ok('Off-Cycle per paycheck is just the regular $418 (no bonus part)', ofd.tips[5] === '$418 per paycheck');
  await page.evaluate(() => { const sel = document.getElementById('tax-bonus-sel'); sel.value = 'month'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(150);
  const bg = await cells('Gross Income');
  ok('switching back to In-Month restores the in-month figures', bg.months[5] === '$40,000' && await page.evaluate(() => localStorage.getItem('tax-bonus-basis') === 'month'), JSON.stringify(bg.months[5]));
  // ---- with a long-term gain too ----
  const l = await setup({ bonus: 30000, lt: 12000 });
  const lg = await cells('Gross Income');
  ok('with a long-term gain: months carry the bonus but not the gain (struck $1,000 / $41,000 beside them), the annual strikes the months total', lg.months[5] === '$41,000 $40,000' && lg.months[0] === '$11,000 $10,000', JSON.stringify([lg.months[0], lg.months[5], lg.ann]));
  ok('the long-term gains tax is in the year, not in the months', l.annFed > l.sumFed + 500, JSON.stringify([l.annFed, l.sumFed]));
  ok('YTD expected still meets the year with a gain and a bonus', (await page.evaluate(() => { taxDoc.w.fed[0] = '500'; taxRerender(); const c = taxCompute(taxDoc); return Math.abs(c.expMonths[11] - c.AN.fedExpected) < 0.5; })));
  // ---- State Withholdings: annual only ----
  const swr = await cells('State Withholdings');
  ok('State Withholdings shows the annual figure only (no in-month values)', swr && swr.months.every(x => x === '') && /^\$[\d,]+$/.test(swr.ann), JSON.stringify(swr));
  // ---- Texas ----
  const tex = await setup({ bonus: 30000, state: 'TX' });
  ok('a no-income-tax state works in-month too', near(tex.sumFed, tex.annFed, 1) && tex.annSt === 0, JSON.stringify([tex.sumFed, tex.annFed]));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
