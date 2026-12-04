const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
const T = (o) => Object.assign({ metric: '', type: 'Target', text: '', section: 'Runway', amount: '', unit: '', multiplier: null, track_against: '', date_range: '', assoc_category_ids: '', past_value: 0, notes: '', old_account_ids: '', old_category_ids: '' }, o);
let rows = [
  T({ id: 1, position: 1, metric: 'Runway Goal', text: 'Retire' }),
  T({ id: 2, position: 2, metric: 'Runway Column 1', text: 'Now' }),
  T({ id: 3, position: 3, metric: 'Runway Step 1', text: 'Buy house', track_against: 'Runway Column 1', notes: 'Close in spring' }),
  T({ id: 4, position: 4, metric: 'Runway Step 1 Subtext', text: 'Long description of buying', track_against: 'Runway Column 1' }),
  T({ id: 5, position: 5, metric: 'Runway Step 2', text: 'Pay off car', track_against: 'Runway Column 1' }),
  T({ id: 6, position: 6, metric: 'Runway Phase 1', text: 'Build', track_against: '2026-2030', notes: 'Phase one blurb' }),
  T({ id: 7, position: 7, metric: 'Runway Phase 1 Subtext', text: 'Phase description' }),
  T({ id: 8, position: 8, metric: 'Runway Phase 2', text: 'Coast', track_against: '2031-2040' }),
];
let patches = [];
(async () => {
  await new Promise(r => srv.listen(8794, r));
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 1000 } })).newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => {
    if (r.request().method() === 'PATCH') { const body = JSON.parse(r.request().postData()); patches.push(body); (body.updates || []).forEach(u => { const row = rows.find(x => x.id === u.id); Object.assign(row, u); }); }
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows }) });
  });
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8794/'); await page.waitForTimeout(900);
  await page.evaluate(() => switchTab('runway')); await page.waitForTimeout(600);
  const st = () => page.evaluate(() => [...document.querySelectorAll('.runway-step')].map(s => { const f = s.querySelector('.rw-note-live'), ic = s.querySelector('.rw-notes-toggle'); return { field: !!f, editable: f && f.getAttribute('contenteditable'), fieldShown: f && getComputedStyle(f.closest('.rw-note-box')).display !== 'none', text: f && f.textContent, iconShown: !!ic && getComputedStyle(ic).display !== 'none', order: [...s.querySelector('.runway-step-text').children].map(c => c.className.split(' ')[0]).join(), titleHasIcon: !!s.querySelector('.runway-title .rw-notes-toggle') }; }));
  const ph = () => page.evaluate(() => [...document.querySelectorAll('.runway-phase')].map(s => { const f = s.querySelector('.rw-note-live'), ic = s.querySelector('.rw-notes-toggle'); return { text: f && f.textContent, fieldShown: f && getComputedStyle(f.closest('.rw-note-box')).display !== 'none', iconShown: !!ic && getComputedStyle(ic).display !== 'none', titleHasIcon: !!s.querySelector('.runway-phase-title .rw-notes-toggle') }; }));
  let a = await st(), p = await ph();
  ok('no edit mode needed: a step with subtext shows it as an editable field, no icon', a[0].fieldShown && a[0].text === 'Close in spring' && a[0].editable === 'true' && !a[0].iconShown, JSON.stringify(a[0]));
  ok('a step without subtext shows only the icon, right after its name', !a[1].fieldShown && a[1].iconShown && a[1].titleHasIcon, JSON.stringify(a[1]));
  ok('subtext still sits between the title and the description', a[0].order === 'runway-title,runway-blurb,runway-subtext', a[0].order);
  ok('phases behave the same', p[0].fieldShown && p[0].text === 'Phase one blurb' && !p[0].iconShown && !p[1].fieldShown && p[1].iconShown && p[1].titleHasIcon, JSON.stringify(p));
  // open the icon, type, leave
  const n0 = patches.length;
  await page.locator('.runway-step').nth(1).locator('.rw-notes-toggle').click(); await page.waitForTimeout(100);
  let focused = await page.evaluate(() => document.activeElement.className);
  a = await st();
  ok('tapping the icon opens the field and focuses it; the icon stays while it is blank', a[1].fieldShown && /rw-note-live/.test(focused) && a[1].iconShown, JSON.stringify([a[1], focused]));
  await page.keyboard.type('Before the move'); await page.locator('h1, body').first().click({ position: { x: 5, y: 5 } }); await page.waitForTimeout(600);
  const last = patches[patches.length - 1] || {};
  ok('leaving the field saves just that row\'s Notes, with no edit mode', patches.length === n0 + 1 && JSON.stringify(last.updates) === JSON.stringify([{ id: 5, notes: 'Before the move' }]), JSON.stringify(last));
  a = await st();
  ok('now it has text: field stays open, icon gone', a[1].fieldShown && a[1].text === 'Before the move' && !a[1].iconShown, JSON.stringify(a[1]));
  // blank open then leave: folds, no save
  const n1 = patches.length;
  await page.locator('.runway-phase').nth(1).locator('.rw-notes-toggle').click(); await page.waitForTimeout(100);
  p = await ph(); ok('phase: icon opens an empty field', p[1].fieldShown, JSON.stringify(p[1]));
  await page.locator('body').click({ position: { x: 5, y: 5 } }); await page.waitForTimeout(400);
  p = await ph(); ok('left blank it folds back to the icon, and nothing is saved', !p[1].fieldShown && p[1].iconShown && patches.length === n1, JSON.stringify([p[1], patches.length, n1]));
  // second tap on an open blank field collapses it
  await page.locator('.runway-phase').nth(1).locator('.rw-notes-toggle').click(); await page.waitForTimeout(100);
  await page.locator('.runway-phase').nth(1).locator('.rw-notes-toggle').click(); await page.waitForTimeout(100);
  p = await ph(); ok('tapping the icon again while blank collapses it', !p[1].fieldShown, JSON.stringify(p[1]));
  // phase: type + Enter saves
  await page.locator('.runway-phase').nth(1).locator('.rw-notes-toggle').click(); await page.waitForTimeout(150); await page.keyboard.type('Slow down'); await page.keyboard.press('Enter'); await page.waitForTimeout(600);
  ok('Enter commits a phase subtext', JSON.stringify((patches[patches.length - 1].updates)) === JSON.stringify([{ id: 8, notes: 'Slow down' }]), JSON.stringify(patches[patches.length - 1]));
  // edit existing text directly
  await page.locator('.runway-step').first().locator('.rw-note-live').click(); await page.keyboard.press('Control+a'); await page.keyboard.type('Close in summer'); await page.keyboard.press('Enter'); await page.waitForTimeout(600);
  ok('existing text is edited in place and saved', rows.find(r => r.id === 3).notes === 'Close in summer', JSON.stringify(rows.find(r => r.id === 3)));
  // Escape reverts
  const n2 = patches.length;
  await page.locator('.runway-step').first().locator('.rw-note-live').click(); await page.keyboard.type(' (draft)'); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  a = await st(); ok('Escape puts the saved text back without saving', a[0].text === 'Close in summer' && patches.length === n2, JSON.stringify([a[0].text, patches.length, n2]));
  await page.screenshot({ path: require('./lib').shot('rw_note_live.png') });
  // persists
  await page.reload(); await page.waitForTimeout(900); await page.evaluate(() => switchTab('runway')); await page.waitForTimeout(600);
  a = await st(); p = await ph();
  ok('persisted across a reload', a[0].text === 'Close in summer' && a[1].text === 'Before the move' && p[1].text === 'Slow down' && !a[1].iconShown, JSON.stringify([a.map(x => x.text), p.map(x => x.text)]));
  // clearing saves '' and folds
  await page.locator('.runway-step').nth(1).locator('.rw-note-live').click(); await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); await page.keyboard.press('Enter'); await page.waitForTimeout(600);
  a = await st(); ok('clearing it saves empty and folds back to the icon', rows.find(r => r.id === 5).notes === '' && !a[1].fieldShown && a[1].iconShown, JSON.stringify([rows.find(r => r.id === 5).notes, a[1]]));
  // edit mode: still available there, saved with the rest
  await page.keyboard.press('Control+e'); await page.waitForTimeout(300);
  const inEdit = await page.evaluate(() => ({ live: document.querySelectorAll('.rw-note-live').length, icons: document.querySelectorAll('.rw-notes-toggle').length, fields: document.querySelectorAll('.runway-blurb .rw-edit[data-field="blurb"]').length }));
  ok('in edit mode the earlier field is used instead (no icons)', inEdit.live === 0 && inEdit.icons === 0 && inEdit.fields === 2, JSON.stringify(inEdit));
  await page.locator('.runway-step').nth(1).locator('.runway-blurb .rw-edit').click(); await page.keyboard.type('From edit mode'); await page.keyboard.press('Control+s'); await page.waitForTimeout(700);
  ok('...and it saves with Ctrl+S', rows.find(r => r.id === 5).notes === 'From edit mode');
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
