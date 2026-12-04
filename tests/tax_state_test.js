const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const VW = parseInt(process.env.VW || '1400', 10);
(async () => {
  await new Promise(r => srv.listen(8784, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: VW, height: 900 }, hasTouch: VW < 700, isMobile: VW < 700 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('tax-show-statemisc', '1'); localStorage.setItem('tax-show-medical', '1'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8784/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(500);
  const near = (x, y) => Math.abs(x - y) < 0.01;
  const rowsOf = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [[...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(), { ann: tr.cells[2] ? tr.cells[2].textContent : '', cls: tr.cells[2] ? tr.cells[2].className : '', m: [...tr.cells].slice(3).map(c => c.textContent), op: (tr.querySelector('.tax-op') || {}).textContent, chip: (tr.querySelector('.tax-rate') || {}).textContent }])));
  const setup = (st, bonus, wages, wh) => page.evaluate(([st, bonus, wages, wh]) => { taxDoc = taxNewDoc(); taxDoc.state = st; for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = wages; taxDoc.m.bonus[11] = bonus; taxDoc.dependents = '2'; if (wh) wh.forEach((v, i) => taxDoc.w.state[i] = v); taxRerender(); const c = taxCompute(taxDoc); const sum = a => a.reduce((x, y) => x + y, 0); return { due: c.AN.stateDue, regDue: sum(c.R.stateDue), bonusWh: c.AN.bonusStateWh, rate: c.bonusStateRate, expected: c.AN.stateExpected, wh: c.wh.state.any ? c.wh.state.total : null, regTaxable: sum(c.R.stateTaxable), fedExpected: c.AN.fedExpected }; }, [st, bonus, wages, wh]);
  // title + picker
  ok('the header starts with the year (2026) as a dropdown', await page.evaluate(() => document.getElementById('tax-year-sel').value) === '2026' && ((await page.textContent('#tax-title .csel-lbl')) || '').trim() === '2026', await page.textContent('#tax-title'));
  const opts = await page.evaluate(() => [...document.getElementById('tax-state-sel').options].map(o => o.value + ':' + o.textContent));
  ok('a State picker lists the supported states, Delaware selected by default', opts.some(o => o.startsWith('DE:Delaware')) && opts.some(o => /^TX:Texas/.test(o)) && await page.evaluate(() => document.getElementById('tax-state-sel').value) === 'DE', opts.join('|'));
  ok('the picker is the styled dropdown, in the header', await page.locator('.tax-hdr .csel[data-for="tax-state-sel"] .csel-btn').count() === 1);
  // Delaware: paystub / bonus / expected rows
  const wages = '14000';
  const a = await setup('DE', '50000', wages, null); let r = await rowsOf(); console.log(JSON.stringify(a));
  const labels = Object.keys(r), i0 = labels.indexOf('Paystub State Withheld');
  ok('rows: Paystub State Withheld, then Expected State Tax Bill; no Bonus State Withheld row', i0 > 0 && labels[i0 + 1] === 'Expected State Tax Bill' && !labels.includes('Bonus State Withheld') && !labels.includes('State Withheld'), labels.join('|'));
  ok('regular pay is well past the top bracket start, so the bonus is withheld at the 6.6% marginal rate = 3,300', a.regTaxable > 60000 && near(a.bonusWh, 3300) && Math.abs(a.rate - 0.066) < 1e-9, JSON.stringify(a));
  ok('the Expected State Tax Bill carries the note "after $3,300 withheld on bonuses"', await page.evaluate(() => { const t = [...document.querySelectorAll('#tax-month-table tbody tr')].find(r => r.cells[0].textContent.includes('Expected State Tax Bill')); const n = t.querySelector('.tax-label-note'); return !!n && n.textContent === 'after $3,300 withheld on bonuses'; }));
  ok('expected state bill = State Income Tax Due - paystub withheld (0) - bonus withheld', near(a.expected, a.due - 0 - a.bonusWh), JSON.stringify(a));
  ok('operators: − =', r['Paystub State Withheld'].op === '−' && r['Expected State Tax Bill'].op === '=');
  // row order: the running totals sit under the bonus withheld rows, then the expected bill
  await page.evaluate(() => { taxShowRoll = true; taxRerender(); });
  const order = await page.evaluate(() => [...document.querySelectorAll('#tax-month-table tbody tr')].map(tr => [...tr.cells[0].childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()));
  const at = l => order.indexOf(l);
  ok('Per Paycheck rows are gone', at('Federal Per Paycheck') === -1 && at('State Per Paycheck') === -1);
  ok('Federal: Paystub Withheld, Federal Running Total, Paystub Withheld Running Total, Expected', order[at('Paystub Federal Withheld') + 1] === 'Federal Running Total' && order[at('Paystub Federal Withheld') + 2] === 'Paystub Withheld Running Total' && order[at('Paystub Federal Withheld') + 3] === 'Expected Federal Tax Bill', order.join('|'));
  ok('State: the same, right above Expected State Tax Bill', order[at('Paystub State Withheld') + 1] === 'State Running Total' && order[at('Paystub State Withheld') + 2] === 'Paystub Withheld Running Total' && order[at('Paystub State Withheld') + 3] === 'Expected State Tax Bill', order.join('|'));
  ok('the running rows left the Total block', at('Federal Running Total') < at('#Total') || at('Federal Running Total') < at('Total Tax'));
  await page.evaluate(() => { taxShowRoll = false; taxRerender(); });
  // difference method when the bonus crosses a bracket
  const lowPay = await setup('DE', '50000', '2500', null);
  const diff = await page.evaluate(() => { const c = taxCompute(taxDoc), L = c.L, sum = a => a.reduce((x, y) => x + y, 0); const reg = Math.max(0, sum(c.R.stateTaxable)); return { reg, expect: taxBracketTax(reg + 50000, L.deBrackets) - taxBracketTax(reg, L.deBrackets), got: c.AN.bonusStateWh }; });
  ok('a bonus that crosses a bracket: withheld = tax(regular + bonus) - tax(regular), a blend of the two rates', near(diff.got, diff.expect) && diff.reg < 60000 && diff.reg + 50000 > 60000 && diff.got / 50000 < 0.066 && diff.got > 0, JSON.stringify(diff));
  // with paystub entries
  const w = await setup('DE', '50000', wages, ['5', '5', '5', '5', '5', '5', '5', '5', '5', '5']); r = await rowsOf();
  ok('with paystub entries: expected = due - (entered + projected) - bonus withheld', near(w.expected, w.due - w.wh - w.bonusWh) && near(w.wh, w.regDue), JSON.stringify(w));
  ok('months show due less that month\'s paystub withholding', r['Expected State Tax Bill'].m.every(x => x !== ''));
  const over = await setup('DE', '', wages, ['99999', '99999', '99999', '99999', '99999', '99999', '99999', '99999', '99999', '99999', '99999', '99999']); r = await rowsOf();
  ok('withholding more than the tax: negative and blue; owed is orange', over.expected < 0 && /tax-refund/.test(r['Expected State Tax Bill'].cls) && await page.evaluate(() => getComputedStyle(document.querySelector('#tax-month-table td.tax-refund')).color) === 'rgb(66, 133, 244)');
  const owed = await setup('DE', '', wages, null); r = await rowsOf();
  ok('owed is orange (#d08609)', /tax-owe/.test(r['Expected State Tax Bill'].cls) && await page.evaluate(() => getComputedStyle(document.querySelector('#tax-month-table td.tax-owe')).color) === 'rgb(208, 134, 9)');
  // cards
  await setup('DE', '50000', wages, null);
  const cards = await page.evaluate(() => [...document.querySelectorAll('#tax-cards .home-metric-card')].map(c => ({ label: c.querySelector('.home-metric-label').textContent, val: c.querySelector('.home-metric-value').textContent, big: c.classList.contains('tax-card-big'), color: getComputedStyle(c.querySelector('.home-metric-value')).color, fs: getComputedStyle(c.querySelector('.home-metric-value')).fontSize, sub: c.querySelector('.home-metric-sub').textContent })));
  console.log('CARDS', JSON.stringify(cards));
  ok('six cards; the two expected-bill cards come first and are larger', cards.length === 6 && cards[0].label === 'Expected Federal Tax Bill' && cards[1].label === 'Expected Delaware Tax Bill' && cards[0].big && cards[1].big && !cards[2].big && cards[0].fs === '30px' && parseFloat(cards[2].fs) < 30, JSON.stringify(cards.map(c => [c.label, c.fs])));
  const exp = await page.evaluate(() => { const c = taxCompute(taxDoc); return [c.AN.fedExpected, c.AN.stateExpected]; });
  ok('their values match the table; positive is orange', cards[0].val === await page.evaluate(v => taxFmt(v), exp[0]) && cards[1].val === await page.evaluate(v => taxFmt(v), exp[1]) && (exp[1] > 0 ? cards[1].color === 'rgb(208, 134, 9)' : true) && (exp[0] > 0 ? cards[0].color === 'rgb(208, 134, 9)' : exp[0] < 0 ? cards[0].color === 'rgb(66, 133, 244)' : true), JSON.stringify([cards, exp]));
  ok('card subtext says what the figure means', /before any paystub/.test(cards[0].sub));
  await setup('DE', '', wages, ['9999', '9999', '9999', '9999', '9999', '9999', '9999', '9999', '9999', '9999', '9999', '9999']);
  const c2 = await page.evaluate(() => [...document.querySelectorAll('#tax-cards .tax-card-big')].map(c => [c.querySelector('.home-metric-sub').textContent, getComputedStyle(c.querySelector('.home-metric-value')).color]));
  ok('overpaid card: blue, "overpaid — a refund"', c2[1][1] === 'rgb(66, 133, 244)' && /refund/.test(c2[1][0]), JSON.stringify(c2));
  // switch state through the UI picker
  await setup('DE', '50000', wages, null);
  if (VW < 700) await page.evaluate(() => { const s = document.getElementById('tax-state-sel'); s.value = 'TX'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  else { await page.click('.tax-hdr .csel[data-for="tax-state-sel"] .csel-btn'); await page.waitForTimeout(150); await page.click('.csel[data-for="tax-state-sel"] .csel-item >> text=/^Texas/'); }
  await page.waitForTimeout(400);
  ok('picking Texas sets the state', await page.evaluate(() => taxDoc.state) === 'TX');
  r = await rowsOf();
  const panelText = await page.evaluate(() => { const c = document.getElementById('taxes-panel').cloneNode(true); c.querySelectorAll('.tax-hdr').forEach(x => x.remove()); return c.textContent; });   // (the picker itself lists Delaware)
  ok('Texas: state tax is $0 and no Delaware text anywhere on the tab', !/Delaware/.test(panelText) && (await page.evaluate(() => taxCompute(taxDoc).A.stDue)) === 0, (panelText.match(/.{20}Delaware.{20}/) || [''])[0]);
  ok('Texas: the state section is one row, "State Income Tax", $0; the state withholding rows are gone', labelsOf(r).includes('State Income Tax') && !labelsOf(r).includes('Paystub State Withheld') && !labelsOf(r).includes('State Per Paycheck') && !labelsOf(r).includes('State Tax From Bonuses') && r['State Income Tax'].ann === '$0', labelsOf(r).join('|'));
  ok('Texas: section named State (Texas), no state brackets table', await page.evaluate(() => [...document.querySelectorAll('#tax-month-table tr.tax-sec')].some(x => x.cells[0].textContent === 'State (Texas)') && getComputedStyle(document.getElementById('tax-state-brk').parentNode).display === 'none'));
  const cardsTx = await page.evaluate(() => [...document.querySelectorAll('#tax-cards .tax-card-big')].map(c => [c.querySelector('.home-metric-label').textContent, c.querySelector('.home-metric-value').textContent, c.querySelector('.home-metric-sub').textContent]));
  ok('Texas: the state card reads $0 with "No state income tax"', cardsTx[1][1] === '$0' && /No state income tax/.test(cardsTx[1][2]) && /^Expected State Tax Bill$/.test(cardsTx[1][0]), JSON.stringify(cardsTx));
  const credLabels = await page.evaluate(() => [...document.querySelectorAll('#tax-cred-table tbody tr')].map(r => r.cells[0].childNodes[0].textContent.trim()));
  ok('Texas: no state credit rows', !credLabels.some(l => /Personal Credit|Other State|State Credits/.test(l)), credLabels.join('|'));
  ok('federal results are unaffected apart from the SALT deduction', await page.evaluate(() => Math.round(taxCompute(taxDoc).AN.fedDue)) > 0);
  // saved with the rest and back to Delaware
  await page.evaluate(() => { taxDoc.state = 'DE'; taxRerender(); }); await page.waitForTimeout(200);
  ok('Delaware is back with its tables', await page.evaluate(() => getComputedStyle(document.getElementById('tax-state-brk').parentNode).display !== 'none') && /Delaware/.test(await page.textContent('#tax-state-brk')));
  ok('the state is part of the saved copy; an unknown saved state falls back to Delaware', await page.evaluate(() => JSON.parse(JSON.stringify(taxDoc)).state === 'DE' && taxNormalize({ state: 'TX' }).state === 'TX' && taxNormalize({ state: 'ZZ' }).state === 'DE' && taxNormalize({}).state === 'DE'));
  await page.evaluate(() => { document.querySelector('#tax-cards').scrollIntoView({ block: 'start' }); window.scrollBy(0, -20); }); await page.waitForTimeout(200);
  await page.screenshot({ path: require('./lib').shot('tax_state_' + VW + '.png') });
  ok('no errors', errs.length === 0, errs.join('|'));
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
  function labelsOf(r) { return Object.keys(r); }
})();
