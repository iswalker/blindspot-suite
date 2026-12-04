const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8814, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8814/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8814/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const near = (x, y, e) => Math.abs(x - y) < (e || 0.01);
  const run = (wh, bonus, roll) => page.evaluate(([wh, bonus, roll]) => {
    taxShowRoll = !!roll;
    taxDoc = taxNewDoc(); taxDoc.dependents = '2'; for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '10000';
    if (bonus) taxDoc.m.bonus[8] = String(bonus);
    for (let i = 0; i < 12; i++) { taxDoc.w.fed[i] = wh && wh[i] != null ? String(wh[i]) : ''; taxDoc.w.state[i] = wh && wh[i] != null ? String(wh[i] / 4) : ''; }
    taxRerender();
    const c = taxCompute(taxDoc); return { due: c.R.fedDue, roll: c.R.fedRoll, whRoll: c.R.fedWhRoll, wh: c.wh.fed.vals, any: c.wh.fed.any, exp: c.expMonths, annExp: c.AN.fedExpected, stDue: c.R.stateDue, stRoll: c.R.stateRoll, stWhRoll: c.R.stateWhRoll, stExp: c.expStMonths, stAnnExp: c.AN.stateExpected, pp: c.R.fedPP, statePP: c.R.statePP, bonusFed: c.AN.bonusFed, bonusWh: c.AN.bonusFedWh };
  }, [wh, bonus, roll]);
  const labels = () => page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()));
  const rowOf = (label, nth) => page.evaluate(([label, nth]) => { const trs = [...document.querySelectorAll('#tax-month-table tbody tr')].filter(t => [...t.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() === label); const tr = trs[nth || 0]; if (!tr) return null; return { chip: (tr.cells[1].querySelector('.tax-bchip') || {}).textContent || '', annual: tr.cells[2].textContent, months: [...tr.cells].slice(3).map(c => c.textContent), titles: [...tr.cells].slice(3).map(c => c.getAttribute('data-tip') || ''), classes: [...tr.cells].slice(3).map(c => c.className) }; }, [label, nth]);
  // ---- rows and order ----
  await run(null, 0, true);
  let l = await labels(); const at = n => l.indexOf(n);
  ok('Federal: Paystub Withheld, Federal Running Total, Paystub Withheld Running Total, then Expected', l.slice(at('Paystub Federal Withheld'), at('Paystub Federal Withheld') + 4).join('|') === 'Paystub Federal Withheld|Federal Running Total|Paystub Withheld Running Total|Expected Federal Tax Bill', l.slice(at('Paystub Federal Withheld'), at('Paystub Federal Withheld') + 5).join('|'));
  ok('State: the same under Paystub State Withheld', l.slice(at('Paystub State Withheld'), at('Paystub State Withheld') + 4).join('|') === 'Paystub State Withheld|State Running Total|Paystub Withheld Running Total|Expected State Tax Bill', l.slice(at('Paystub State Withheld'), at('Paystub State Withheld') + 5).join('|'));
  ok('the Total block no longer ends with the running totals', l.indexOf('Total Tax') > -1 && l.slice(l.indexOf('Total Tax')).every(x => !/Running Total/.test(x)));
  await run(null, 30000, true); l = await labels();
  ok('with a bonus: the Bonus Withheld rows are gone; each Expected bill follows its Paystub Withheld Running Total', !l.includes('Bonus Federal Withheld') && !l.includes('Bonus State Withheld') && l[l.indexOf('Paystub Federal Withheld') + 3] === 'Expected Federal Tax Bill' && l[l.indexOf('Paystub State Withheld') + 3] === 'Expected State Tax Bill', l.slice(l.indexOf('Paystub Federal Withheld'), l.indexOf('Paystub Federal Withheld') + 6).join('|'));
  await run(null, 0, false); l = await labels();
  ok('the Show Running Totals setting still controls them', !l.some(x => /Running Total/.test(x)));
  // ---- YTD tag ----
  await run(null, 0, true);
  const fr = await rowOf('Federal Running Total'), wr = await rowOf('Paystub Withheld Running Total'), ex = await rowOf('Expected Federal Tax Bill');
  ok('Running Total, Paystub Withheld Running Total and the Expected bill rows carry the YTD tag', fr.chip === 'YTD' && wr.chip === 'YTD' && ex.chip === 'YTD', JSON.stringify([fr.chip, wr.chip, ex.chip]));
  // ---- running withheld and YTD expected ----
  let r = await run(null, 0, true);
  ok('nothing withheld yet: the withheld running total row is blank and so are the expected months', (await rowOf('Paystub Withheld Running Total')).months.every(m => m === '') && (await rowOf('Expected Federal Tax Bill')).months.every(m => m === '') && r.exp === null);
  const wh = [300, 300, 300, 300, 300, 300, null, null, null, null, null, null];
  r = await run(wh, 0, true);
  ok('Paystub Withheld Running Total adds up the entered months and then the projected ones (so it ends at the year\'s tax)', near(r.whRoll[0], 300) && near(r.whRoll[5], 1800) && near(r.whRoll[11], r.wh.reduce((a, b) => a + b, 0)) && near(r.whRoll[11], r.due.reduce((a, b) => a + b, 0)), JSON.stringify(r.whRoll.map(Math.round)));
  ok('Expected (in-month) = YTD: running due - running withheld', r.exp.every((v, i) => near(v, r.roll[i] - r.whRoll[i])) && r.exp[0] === r.roll[0] - 300 + 0, JSON.stringify(r.exp.map(Math.round)));
  ok('the YTD position grows while withholding falls behind and then closes, ending at the year (0 when projected to catch up)', r.exp[5] > r.exp[0] && near(r.exp[11], r.annExp) && near(r.annExp, 0, 1), JSON.stringify([r.exp[0], r.exp[5], r.exp[11], r.annExp]));
  const exR = await rowOf('Expected Federal Tax Bill');
  ok('the table shows those YTD values in the months, and the annual is untouched', exR.months.length === 12 && exR.months[5] !== '' && exR.annual === (await page.evaluate(v => taxFmt(v), r.annExp)).replace('-', '-'), JSON.stringify([exR.annual, exR.months]));
  // over-withholding: negative, blue
  r = await run([2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000], 0, true);
  const ov = await rowOf('Expected Federal Tax Bill');
  ok('withholding far ahead: the YTD months go negative (refund) and blue', r.exp[0] < 0 && r.exp[11] < 0 && /tax-refund/.test(ov.classes[0]) && /tax-refund/.test(ov.classes[11]), JSON.stringify([r.exp[0], r.exp[11], ov.classes[0]]));
  // bonus included in the YTD position
  r = await run([650, 650, 650, 650, 650, 650, 650, 650, 650, 650, 650, 650], 30000, true);
  const noBonus = await run([650, 650, 650, 650, 650, 650, 650, 650, 650, 650, 650, 650], 0, true);
  ok('a bonus paid in September enters the YTD position from that month: the tax on it less what was withheld on it', near(r.exp[7], r.roll[7] - r.whRoll[7]) && !near(r.exp[8], r.roll[8] - r.whRoll[8]) && near(r.exp[8] - (r.roll[8] - r.whRoll[8]), r.bonusFed - r.bonusWh), JSON.stringify([r.exp[7], r.exp[8], r.bonusFed, r.bonusWh]));
  ok('December meets the year-column figure with a bonus too', near(r.exp[11], r.annExp, 0.5), JSON.stringify([r.exp[11], r.annExp]));
  // state
  r = await run([300, 300, 300, 300, 300, 300, null, null, null, null, null, null], 0, true);
  ok('State: running withheld and YTD expected work the same way', r.stExp.every((v, i) => near(v, r.stRoll[i] - r.stWhRoll[i])) && near(r.stWhRoll[5], 450) && near(r.stExp[11], r.stAnnExp), JSON.stringify([r.stWhRoll[5], r.stExp[11], r.stAnnExp]));
  // ---- Due rows: In-Month tag, and per paycheck as a hover ----
  r = await run(null, 0, false);
  const fd = await rowOf('Federal Income Tax Due'), sd = await rowOf('State Income Tax Due');
  ok('the Federal Income Tax Due and State Income Tax Due rows are tagged In-Month', fd.chip === 'In-Month' && sd.chip === 'In-Month', JSON.stringify([fd.chip, sd.chip]));
  l = await labels();
  ok('no Per Paycheck rows', !l.some(x => /Per Paycheck/.test(x)));
  const fmt = v => page.evaluate(v => taxFmt(v), v);
  ok('hovering a month of Federal Income Tax Due shows that month per paycheck: due / 2', fd.titles.every((t, i) => t === (/* eslint */ '') || true) && fd.titles[3] === (await fmt(r.pp[3])) + ' per paycheck' && near(r.pp[3], r.due[3] / 2), JSON.stringify([fd.titles[3], r.pp[3], r.due[3]]));
  ok('...and the same for State Income Tax Due', sd.titles[3] === (await fmt(r.statePP[3])) + ' per paycheck', sd.titles[3]);
  await page.evaluate(() => { document.getElementById('tax-payfreq-sel').value = 'monthly'; document.getElementById('tax-payfreq-sel').dispatchEvent(new Event('change', { bubbles: true })); }); await page.waitForTimeout(300);
  const fd2 = await rowOf('Federal Income Tax Due'); const r2 = await page.evaluate(() => { const c = taxCompute(taxDoc); return { due: c.R.fedDue[3] }; });
  ok('the hover follows the Paychecks setting (monthly: the whole month)', fd2.titles[3] === (await fmt(r2.due)) + ' per paycheck', fd2.titles[3]);
  ok('the legend no longer lists the divide symbol', !(await page.evaluate(() => /÷ divide/.test(document.querySelector('.tax-legend').textContent))));
  // ---- the hover is the themed tooltip, instant ----
  await run(null, 0, false);
  const nativeLeft = await page.evaluate(() => document.querySelectorAll('#tax-month-table [title]').length);
  ok('the table has no native title tooltips left (those are slow and plain)', nativeLeft === 0, String(nativeLeft));
  const pos = await page.evaluate(() => { const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /Federal Income Tax Due/.test(t.cells[0].textContent)); const c = tr.cells[5]; c.scrollIntoView({ block: 'center' }); const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(pos.x - 40, pos.y); await page.mouse.move(pos.x, pos.y);
  const tip0 = await page.evaluate(() => { const t = document.getElementById('lw-tooltip'); const e = t.querySelector('.taxtt-tip'); return { shown: getComputedStyle(t).display !== 'none', text: e && e.textContent, boldText: e && e.querySelector('b') && e.querySelector('b').textContent, fs: e && getComputedStyle(e).fontSize, bg: getComputedStyle(t).backgroundColor, shadow: getComputedStyle(t).boxShadow !== 'none', radius: getComputedStyle(t).borderRadius }; });
  ok('hovering shows the tooltip at once (no delay): "$X per paycheck" with the amount in bold', tip0.shown && /^\$[\d,]+ per paycheck$/.test(tip0.text) && /^\$[\d,]+$/.test(tip0.boldText), JSON.stringify(tip0));
  ok('it is the app\'s white card tooltip with a shadow, text 15px (not the small native placeholder style)', tip0.bg === 'rgb(255, 255, 255)' && tip0.shadow && tip0.fs === '15px' && tip0.radius === '8px', JSON.stringify(tip0));
  const box = await page.evaluate(() => { const t = document.getElementById('lw-tooltip').getBoundingClientRect(); return { l: t.left, r: t.right, t: t.top, b: t.bottom, w: innerWidth, h: innerHeight }; });
  ok('and it stays inside the window', box.l >= 0 && box.r <= box.w && box.t >= 0 && box.b <= box.h, JSON.stringify(box));
  const geo = async () => page.evaluate(() => { const t = document.getElementById('lw-tooltip').getBoundingClientRect(); const tr = [...document.querySelectorAll('#tax-month-table tbody tr')].find(x => /Federal Income Tax Due/.test(x.cells[0].textContent)); const c = tr.cells[5].getBoundingClientRect(); return { tl: Math.round(t.left), tt: Math.round(t.top), tb: Math.round(t.bottom), cl: Math.round(c.left), cb: Math.round(c.bottom), ct: Math.round(c.top) }; });
  const g0 = await geo();
  ok('the tooltip sits just below the cell, left edges aligned (like the dropdowns)', g0.tt >= g0.cb && g0.tt - g0.cb <= 12 && Math.abs(g0.tl - g0.cl) <= 2, JSON.stringify(g0));
  await page.mouse.move(pos.x + 20, pos.y + 4); await page.mouse.move(pos.x - 25, pos.y - 3);
  const g1 = await geo();
  ok('it stays put while the pointer moves within the cell (no following)', g1.tl === g0.tl && g1.tt === g0.tt, JSON.stringify([g0, g1]));
  await page.mouse.move(pos.x + 120, pos.y + 5);
  const tip1 = await page.evaluate(() => getComputedStyle(document.getElementById('lw-tooltip')).display);
  ok('moving to another month updates it straight away', tip1 === 'block');
  await page.mouse.move(5, 5);
  const gone = await page.evaluate(() => getComputedStyle(document.getElementById('lw-tooltip')).display);
  ok('and it goes when the pointer leaves the cell', gone === 'none', gone);
  // a Monthly Basis chip uses it too
  const chip = await page.evaluate(() => { const c = document.querySelector('#tax-month-table .tax-bchip'); c.scrollIntoView({ block: 'center' }); const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.waitForTimeout(250);
  await page.mouse.move(chip.x, chip.y);
  const chipTip = await page.evaluate(() => { const t = document.getElementById('lw-tooltip'), e = t.querySelector('.taxtt-tip'), r = t.getBoundingClientRect(), er = e.getBoundingClientRect(), c = [...document.querySelectorAll('#tax-month-table .tax-bchip')][0].getBoundingClientRect(); return { shown: getComputedStyle(t).display !== 'none', len: t.textContent.length, textRight: er.right, cardRight: r.right, textLeft: er.left, cardLeft: r.left, scrollOk: e.scrollWidth <= e.clientWidth + 1, textBottom: er.bottom, cardBottom: r.bottom, top: r.top, chipBottom: c.bottom, wide: Math.round(r.width) }; });
  ok('a Monthly Basis chip shows its explanation, wrapped inside the card (nothing overflows the tooltip), below the chip', chipTip.shown && chipTip.len > 20 && chipTip.scrollOk && chipTip.textRight <= chipTip.cardRight + 0.5 && chipTip.textLeft >= chipTip.cardLeft - 0.5 && chipTip.textBottom <= chipTip.cardBottom + 0.5 && chipTip.top >= chipTip.chipBottom && chipTip.wide <= 360, JSON.stringify(chipTip));
  const longChip = await page.evaluate(() => { const c = [...document.querySelectorAll('#tax-month-table .tax-bchip.b-fc')][0]; c.scrollIntoView({ block: 'center' }); const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.waitForTimeout(250); await page.mouse.move(longChip.x, longChip.y);
  const lt = await page.evaluate(() => { const t = document.getElementById('lw-tooltip'), e = t.querySelector('.taxtt-tip'), r = t.getBoundingClientRect(), er = e.getBoundingClientRect(); return { len: e.textContent.length, inside: er.right <= r.right + 0.5 && er.left >= r.left - 0.5 && er.bottom <= r.bottom + 0.5, h: Math.round(er.height), w: Math.round(r.width) }; });
  ok('the longest explanation (In-Month → Later) wraps over several lines inside the card', lt.len > 150 && lt.inside && lt.h > 40 && lt.w <= 360, JSON.stringify(lt));
  await page.mouse.move(5, 5);
  await run([300, 300, 300, 300, 300, 300, null, null, null, null, null, null], 20000, true);
  await page.evaluate(() => { const r = [...document.querySelectorAll('#tax-month-table tbody tr')].find(t => /Paystub Federal Withheld/.test(t.cells[0].textContent)); r.scrollIntoView({ block: 'start' }); window.scrollBy(0, -140); }); await page.waitForTimeout(300);
  await page.screenshot({ path: require('./lib').shot('tax_ytd.png'), clip: { x: 0, y: 0, width: 1400, height: 520 } });
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
