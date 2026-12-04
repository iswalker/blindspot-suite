const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const PE = __dirname + '/fixtures/pe/';
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const LIVE = !!process.env.LIVE;
(async () => {
  await new Promise(r => srv.listen(8779, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('dialog', d => d.accept());
  const hits = [];
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/PolicyEngine/**', r => { if (!LIVE) return r.abort(); const rel = r.request().url().split('/parameters/gov/')[1]; hits.push(rel); const f = PE + rel; if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' }); r.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f, 'utf8') }); });
  await page.route('https://cdnjs.cloudflare.com/ajax/libs/js-yaml/**', r => LIVE ? r.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(__dirname + '/fixtures/js-yaml.min.js', 'utf8') }) : r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('tax-bonus-basis', 'off'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8779/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('taxes')); await page.waitForTimeout(LIVE ? 1500 : 500);
  console.log(LIVE ? 'LIVE: fetched ' + hits.length + ' files' : 'built-in figures');
  const setup = (extra) => page.evaluate((extra) => {
    taxDoc = taxNewDoc(); for (let i = 0; i < 12; i++) taxDoc.m.wages[i] = '170000/12';
    taxDoc.dependents = '4'; Object.assign(taxDoc, extra.top || {});
    Object.keys(extra.c || {}).forEach(k => Object.assign(taxDoc.c[k], extra.c[k]));
    taxRerender(); const c = taxCompute(taxDoc); return { agi: c.A.agi, items: c.cr.items, meta: c.cr.meta };
  }, extra);
  const r1 = await setup({ c: { childcare: { amount: '10000' }, college: { amount: '12000', count: '2' }, energy: { amount: '5000' }, cleanenergy: { amount: '30000' }, adoption: { amount: '20000', cap: '17000', pct: '50' } } });
  console.log('MFJ', JSON.stringify(r1.items), JSON.stringify(Object.fromEntries(Object.entries(r1.meta).map(([k, m]) => [k, { rate: m.rate, limit: m.limit, cut: m.cut, ended: m.ended }]))));
  ok('AGI 170,000', Math.round(r1.agi) === 170000, r1.agi);
  ok('childcare (MFJ 2026): rate 30% x min(10,000, 2 people x 3,000) = 1,800', Math.abs(r1.items.childcare - 1800) < 0.01 && Math.abs(r1.meta.childcare.rate - 0.30) < 1e-9 && r1.meta.childcare.limit === 6000, JSON.stringify(r1.meta.childcare));
  ok('college: 2 students x 2,500 less a 50% phase-out = 2,500', Math.abs(r1.items.college - 2500) < 0.01 && Math.abs(r1.meta.college.cut - 0.5) < 1e-9, JSON.stringify(r1.meta.college));
  ok('energy upgrades: ended for 2026 -> $0 although $5,000 entered', r1.items.energy === 0 && r1.meta.energy.ended === true);
  ok('clean energy: 0% in 2026 -> $0', r1.items.cleanenergy === 0 && r1.meta.cleanenergy.ended === true);
  ok('adoption: 100% of expenses up to the cap, whatever an old stored % says', r1.items.adoption === 17000 && (await setup({ c: { adoption: { amount: '9000', pct: '50', cap: '17000' } } })).items.adoption === 9000);
  const r2 = await setup({ top: { status: 'SINGLE' }, c: { childcare: { amount: '10000' }, college: { amount: '12000', count: '2' } } });
  ok('single: childcare rate falls to the 20% floor, college phased out completely', Math.abs(r2.meta.childcare.rate - 0.2) < 1e-9 && r2.items.college === 0, JSON.stringify([r2.meta.childcare.rate, r2.items.college]));
  const r3 = await setup({ c: { childcare: { amount: '10000', count: '1' } } });
  ok('care-qualifying people can be set below the dependents: 1 x 3,000 x 30% = 900', Math.abs(r3.items.childcare - 900) < 0.01 && r3.meta.childcare.people === 1, JSON.stringify(r3.meta.childcare));
  const r4 = await setup({ top: { dependents: '0' }, c: { childcare: { amount: '10000' } } });
  ok('no dependents and no count: no care credit', r4.items.childcare === 0);
  // the table: live rows have no % / cap inputs; adoption does
  await setup({ c: { childcare: { amount: '10000' } } });
  const ui = await page.evaluate(() => ({ paths: [...document.querySelectorAll('#tax-cred-table input')].map(i => i.getAttribute('data-path')), head: [...document.querySelectorAll('#tax-cred-table thead th')].map(t => t.textContent) }));
  console.log('UI', JSON.stringify(ui));
  ok('you only enter spending (and counts); rate and limit are not editable for the live credits', !ui.paths.some(p => /^c\.(childcare|college|energy|cleanenergy)\.(pct|cap)$/.test(p)) && ui.paths.includes('c.childcare.amount') && ui.paths.includes('c.childcare.count') && ui.paths.includes('c.college.count'));
  ok('adoption has a cap field but no editable rate', !ui.paths.includes('c.adoption.pct') && ui.paths.includes('c.adoption.cap'));
  const rows = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#tax-cred-table tbody tr')].map(r => [r.cells[0].childNodes[0].textContent.trim(), [r.cells[3] && r.cells[3].textContent.trim(), r.cells[4] && r.cells[4].textContent.trim(), r.cells[5] && r.cells[5].textContent.trim()]])));
  console.log('ROWS', JSON.stringify(rows));
  ok('no NaN anywhere in the credits table', !/NaN|undefined|Infinity/.test(await page.textContent('#tax-cred-table')), await page.textContent('#tax-cred-table'));
  ok('adoption row shows a fixed 100%', rows['Adoption'][0] === '100%', JSON.stringify(rows['Adoption']));
  ok('table shows the live rate and limit', rows['Child & Dependent Care'][0] === '30%' && /× \$3,000/.test(rows['Child & Dependent Care'][1]) && !('Energy Efficiency Upgrades' in rows) && !('Residential Clean Energy' in rows) && 'Adoption' in rows && rows['Education (College)'][0] === '100% / 25%' && /× \$2,500/.test(rows['Education (College)'][1]), JSON.stringify(rows));
  // saved copies from before this change load fine
  ok('older saved credit entries still load', await page.evaluate(() => { const d = taxNormalize({ c: { childcare: { amount: '500', pct: '20', cap: '1200' }, adoption: { amount: '9', pct: '50', cap: '100' } } }); return d.c.childcare.amount === '500' && d.c.childcare.pct === '' && d.c.adoption.cap === '100' && d.c.adoption.amount === '9'; }));
  if (LIVE) {
    // the live files give the same answer for 2026, and for an earlier year the energy credits are in effect
    const y24 = await page.evaluate(async () => { TAX_YEAR = 2024; taxParams.tried = false; taxParams.loading = false; taxFetchParams(true); await new Promise(r => setTimeout(r, 2500)); const L = taxLaw('JOINT'); return { en: L.energy, cd: { rateMax: L.cdcc.rateMax, min: L.cdcc.min, amended: L.cdcc.amended }, loaded: !!taxParams.docs && taxParams.error === '' }; });
    console.log('Y2024', JSON.stringify(y24));
    const t24 = await page.evaluate(() => { taxDoc.c.energy.amount = '5000'; taxDoc.c.cleanenergy.amount = '30000'; taxRerender(); const c = taxCompute(taxDoc); return { labels: [...document.querySelectorAll('#tax-cred-table tbody tr')].map(r => r.cells[0].childNodes[0].textContent.trim()), energy: c.cr.items.energy, clean: c.cr.items.cleanenergy }; });
    ok('in a year when they exist (2024) the energy rows come back, with real credits (30% of 5,000 capped at 1,200; 30% of 30,000)', t24.labels.includes('Energy Efficiency Upgrades') && t24.labels.includes('Residential Clean Energy') && t24.energy === 1200 && t24.clean === 9000, JSON.stringify(t24));
    ok('2024 figures: energy upgrades 30% up to 1,200; clean energy 30%; childcare 35% -> 20%, no amended structure', y24.loaded && y24.en.inEffect === true && y24.en.rate === 0.3 && y24.en.cap === 1200 && y24.en.cleanRate === 0.3 && y24.cd.rateMax === 0.35 && y24.cd.min === 0.2 && y24.cd.amended === false, JSON.stringify(y24));
  }
  await page.evaluate(() => { document.getElementById('tax-cred-table').scrollIntoView({ block: 'start' }); window.scrollBy(0, -40); }); await page.waitForTimeout(200);
  await page.screenshot({ path: require('./lib').shot('tax_credits' + (LIVE ? '_live' : '') + '.png') });
  ok('no errors', errs.length === 0, errs.join('|'));
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
