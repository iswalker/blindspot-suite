// Any category group can be placed in any Cash Flow section: the section's own totals follow.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8863, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8863/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8863/'); await page.waitForTimeout(900);

  // Income 10,000 every month; Daily Flow 500; Stock-Ups 300 (Sep) / 200 (Oct); a stand-in group "Pool" shown under Net Liquid.
  const run = (placements, withPool) => page.evaluate(([placements, withPool]) => {
    const keys = ['2026-09', '2026-10'], piv = (o) => { const r = {}; keys.forEach((k, i) => { r[k] = o[i]; }); return r; };
    state.catConfig = (state.catConfig || []).filter(c => !(c.type === 'Category Group' && cfSectionOf(c.usedFor)));
    placements.forEach(([g, key]) => state.catConfig.push({ usedFor: CF_SECTION_METRICS[key], type: 'Category Group', id: g }));
    applyGroupSections();
    const all = { 'Daily Flow': ['Food', [500, 500]], 'Stock-Ups': ['Costco', [300, 200]], 'Taxes': ['Fed', [1000, 1000]], 'Base Operations': ['Rent', [2000, 2000]], 'Non-Liquid Savings': ['Roth', [700, 700]], 'Margin Reinvestment': ['Stocks', [400, 400]] };
    if (withPool) all['Deployable Cash Pools'] = ['Pool', [300, 300]];
    const gp = {}, cp = {}, ac = {}, ogp = {}, ocp = {}, oac = {};
    Object.keys(all).forEach(g => {
      const [c, v] = all[g];
      if (EXPENSE_GROUPS.indexOf(g) !== -1) { gp[g] = piv(v); cp[g] = { [c]: piv(v) }; ac[g] = [c]; }
      else { ogp[g] = piv(v); ocp[g] = { [c]: piv(v) }; oac[g] = [c]; }
    });
    const d = Object.assign({}, state.data || {}, { allKeys: keys, incomeAcctPivot: {}, incomePayeePivot: null, groupPivot: gp, catPivot: cp, activeCats: ac, reconTxns: {}, regTxns: {}, pendingTxns: [], catIdAllTxns: {}, otherGroupPivot: ogp, otherCatPivot: ocp, otherActiveCats: oac });
    keys.forEach(k => { d.incomeAcctPivot[k] = { Checking: 10000 }; });
    state.data = d; state.selectedAccounts = { Checking: true }; state.fromKey = keys[0]; state.toKey = keys[1];
    state.expanded = {}; state.showTotalExp = true; state.showActionable = true;
    renderTable();
    const rows = [...document.querySelectorAll('#main-table tbody tr')].filter(r => !r.classList.contains('cat-row'));
    const labels = rows.map(r => r.cells[0].textContent.replace(/\s+/g, ' ').trim());
    const num = (label) => { const i = labels.findIndex(l => l.replace(/^[▶▼] /, '') === label); if (i < 0) return null; const t = rows[i].cells[1].textContent.replace(/\s+/g, ' ').replace(/\([^)]*%\)/g, '').trim(); const m = t.match(/(-?)\$([\d,]+(?:\.\d+)?)/); return m ? (m[1] ? -1 : 1) * parseFloat(m[2].replace(/,/g, '')) : null; };
    const at = (label) => labels.map(l => l.replace(/^[▶▼] /, '')).lastIndexOf(label);      // the main body: the Summary at the top repeats some rows
    return { labels: labels.map(l => l.replace(/^[▶▼] /, '')), remaining: num('Remaining Income'), actionable: num('Actionable Income'), decided: num('Decided Expenses'), gross: num('Gross Margin'), net: num('Operating Margin'), liquid: num('Free Cash Flow - Before Growth'), after: num('Free Cash Flow - After Growth'), ready: num('Ready to Assign (Liquid Balances)'), at: { stock: at('Stock-Ups'), daily: at('Daily Flow'), grossHdr: at('Gross Margin'), netHdr: at('Operating Margin'), liqHdr: at('Free Cash Flow - Before Growth'), afterHdr: at('Free Cash Flow - After Growth'), readyHdr: at('Ready to Assign (Liquid Balances)'), distHdr: at('Distribution'), remain: at('Remaining Income'), decHdr: at('Decided Expenses'), act: at('Actionable Income'), untr: at('Untracked'), total: at('Total Expenses') }, eg: EXPENSE_GROUPS.slice() };
  }, [placements, withPool]);

  // baseline: Sep. Income 10000 - Taxes 1000 = Remaining 9000; Base 2000 -> Actionable 7000; Decided = Daily 500 (+ Stock-Ups when placed)
  let o = await run([]);
  ok('default layout: Remaining 9000, Actionable 7000, Gross Margin 6500, Operating Margin 6100, Free Cash Flow Before and After Growth 5400', o.remaining === 9000 && o.actionable === 7000 && o.gross === 6500 && o.net === 6100 && o.liquid === 5400 && o.after === 5400 && o.ready === 5400, JSON.stringify(o));
  ok('default layout: Stock-Ups is Untracked (listed under the Untracked header, not subtracted)', o.at.untr > 0 && o.at.stock > o.at.untr, JSON.stringify(o.at));

  o = await run([['Stock-Ups', 'decided']]);
  ok('Decided Expenses: counts toward Total Expenses and Gross Margin (6200), after the Decided Expenses total', o.gross === 6200 && o.at.stock > o.at.decHdr && o.at.stock < o.at.total, JSON.stringify([o.gross, o.at]));
  o = await run([['Stock-Ups', 'dist']]);
  ok('Distribution: comes off Total Income first (Remaining 8700), shown above Remaining Income', o.remaining === 8700 && o.at.stock > o.at.distHdr && o.at.stock < o.at.remain, JSON.stringify([o.remaining, o.at]));
  o = await run([['Stock-Ups', 'base']]);
  ok('Base Operations: comes off before Actionable Income (6700), above it', o.actionable === 6700 && o.at.stock < o.at.act && o.at.stock > o.at.remain, JSON.stringify([o.actionable, o.at]));
  o = await run([['Stock-Ups', 'gross']]);
  ok('Gross Margin: Gross Margin itself is untouched (6500) and Net Margin drops by it (5800), listed between them', o.gross === 6500 && o.net === 5800 && o.at.stock > o.at.grossHdr && o.at.stock < o.at.netHdr, JSON.stringify([o.gross, o.net, o.at]));
  o = await run([['Stock-Ups', 'net']]);
  ok('Net Margin: Net Margin untouched (6100), Net Liquid drops by it (5100), listed between them', o.net === 6100 && o.liquid === 5100 && o.at.stock > o.at.netHdr && o.at.stock < o.at.liqHdr, JSON.stringify([o.net, o.liquid, o.at]));
  o = await run([['Stock-Ups', 'liquid']]);
  ok('under After Growth: listed between After Growth (5400) and Ready to Assign, which is After Growth less it (5100)', o.liquid === 5400 && o.after === 5400 && o.ready === 5100 && o.at.stock > o.at.afterHdr && o.at.stock < o.at.readyHdr, JSON.stringify([o.liquid, o.after, o.ready, o.at]));
  o = await run([['Stock-Ups', 'growth']]);
  ok('Before Growth: comes off Free Cash Flow - Before Growth (5400) to give After Growth (5100), listed between the two', o.liquid === 5400 && o.after === 5100 && o.at.stock > o.at.liqHdr && o.at.stock < o.at.afterHdr, JSON.stringify([o.liquid, o.after, o.at]));
  o = await run([['Non-Liquid Savings', 'growth']]);
  ok('moving Non-Liquid Savings under Before Growth: Before Growth becomes 6100 and After Growth 5400 (same bottom line)', o.net === 6100 && o.liquid === 6100 && o.after === 5400, JSON.stringify([o.net, o.liquid, o.after]));

  ok('Ready to Assign is laid out like the Decided Expenses row (total-row), not as a boxed line', await page.evaluate(() => { const r = [...document.querySelectorAll('#main-table tbody tr')]; const cls = (l) => (r.find(x => x.cells[0].textContent.trim() === l) || {}).className; return cls('Ready to Assign (Liquid Balances)') === cls('Decided Expenses') && /total-row/.test(cls('Ready to Assign (Liquid Balances)')); }));
  // Deployable Cash Pools sits under After Growth by default: it comes off to give Ready to Assign
  o = await run([], true);
  ok('Deployable Cash Pools (300) is listed under Free Cash Flow - After Growth and comes off it: After Growth 5400, Ready to Assign 5100', o.after === 5400 && o.ready === 5100 && o.labels.indexOf('Deployable Cash Pools') > o.at.afterHdr && o.labels.indexOf('Deployable Cash Pools') < o.at.readyHdr, JSON.stringify([o.after, o.ready, o.labels.slice(o.at.afterHdr - 1, o.at.readyHdr + 2)]));
  const rec = await page.evaluate(() => [...document.querySelectorAll('#main-table tbody tr')].map(r => r.cells[0].textContent.replace(/\s+/g, ' ').trim()).filter(t => /Deployable Cash Pools/.test(t)));
  ok('the Reconciliation covers it as a tracked group (assigned vs spend), with no separate transfers line', rec.some(t => /assigned vs spend/.test(t)) && !rec.some(t => /transfers in\/out/i.test(t)), JSON.stringify(rec));
  o = await run([['Deployable Cash Pools', 'untracked']], true);
  ok('moved to Untracked it no longer comes off (Ready to Assign 5400)', o.ready === 5400 && o.after === 5400, JSON.stringify([o.after, o.ready]));

  // built-in groups can move too
  o = await run([['Daily Flow', 'untracked']]);
  ok('a built-in group can be made Untracked: Daily Flow stops being subtracted (Net Liquid 5900) and moves under Untracked', o.liquid === 5900 && o.at.daily > o.at.untr && o.at.untr > 0, JSON.stringify([o.liquid, o.at]));
  o = await run([['Daily Flow', 'net']]);
  ok('Daily Flow under Net Margin: Net Margin 6600, Net Liquid 5400 as before (same money, different line)', o.net === 6600 && o.liquid === 5400, JSON.stringify([o.net, o.liquid]));
  o = await run([['Taxes', 'decided']]);
  ok('Taxes out of Distribution: Remaining Income is the full 10000, Total Expenses carry it instead', o.remaining === 10000 && o.gross === 6500, JSON.stringify([o.remaining, o.gross]));
  o = await run([['Base Operations', 'gross']]);
  ok('Base Operations placed under Gross Margin: Actionable Income is no longer reduced (9000); Gross Margin 8500, Net Margin 6100', o.actionable === 9000 && o.gross === 8500 && o.net === 6100, JSON.stringify([o.actionable, o.gross, o.net]));
  o = await run([['Margin Reinvestment', 'decided'], ['Non-Liquid Savings', 'untracked']]);
  ok('Reinvestment under Decided Expenses keeps its "Reinvestment" label (Gross Margin 6100); Non-Liquid Savings untracked is no longer subtracted (Net Liquid 6100)', o.labels.indexOf('Reinvestment') !== -1 && o.gross === 6100 && o.liquid === 6100, JSON.stringify([o.labels, o.gross, o.liquid]));

  // only configured placements are saved; default placements save nothing
  const saved = await page.evaluate(() => {
    dbCfg.status.all = 'ready';
    dbCfg.all = [{ id: 1, metric: 'Usage Migrated', type: 'Marker', section: 'Usage', text: '', amount: '', unit: '', multiplier: null, track_against: '', date_range: '', assoc_category_ids: '', past_value: 0, notes: '', old_account_ids: '', old_category_ids: '' }];
    openUsageModal();
    usageSetGroupSection('Daily Flow', 'decided');           // its default: nothing to save
    const a = usageWork.filter(r => r.type === 'Category Group').length;
    usageSetGroupSection('Daily Flow', 'untracked');
    const b2 = usageWork.filter(r => r.text === 'Daily Flow').map(r => r.metric);
    usageSetGroupSection('Daily Flow', 'decided');
    const c2 = usageWork.filter(r => r.text === 'Daily Flow').length;
    usageSetGroupSection('Taxes', 'liquid');
    const t = usageWork.filter(r => r.text === 'Taxes').map(r => r.metric);
    return { a, b2, c2, t, sec: usageGroupSection('Taxes') };
  });
  ok('putting a group back where the built-in layout has it saves nothing, other moves save "<section> Group"', saved.a === 0 && saved.b2.join() === 'Untracked Group' && saved.c2 === 0 && saved.t.join() === 'Net Liquid Group' && saved.sec === 'liquid', JSON.stringify(saved));

  const names = await page.evaluate(() => ({ labels: CF_SECTIONS.map(x => x.label), opts: (() => { const t = document.createElement('div'); t.innerHTML = umSectionsHtml({ groups: ['Some Group'] }); return [...t.querySelector('select').options].map(o => o.textContent); })(), saved: [CF_SECTION_METRICS.net, CF_SECTION_METRICS.liquid, CF_SECTION_METRICS.growth] }));
  ok('sections are labelled Operating Margin and Free Cash Flow - Before / After Growth on screen, while saved rows keep their original Metric names', names.opts.join() === 'Distribution,Base Operations,Decided Expenses,Gross Margin,Operating Margin,Free Cash Flow - Before Growth,Free Cash Flow - After Growth,Untracked' && names.saved.join() === 'Net Margin Group,Net Liquid Group,Before Growth Group', JSON.stringify(names));
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
