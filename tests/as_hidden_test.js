// Account Summary: the Hidden assignment and the Show Hidden Accounts setting.
const { chromium } = require('./lib').playwright;
const http = require('http'), fs = require('fs');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, c ? '' : (x || '')); if (!c) fails++; };
const MOCK = `{ allKeys: ['2026-10'], incomeAcctPivot: {}, incomePayeePivot: {}, groupPivot: {}, catPivot: {}, reconTxns: {}, activeCats: {}, regTxns: {}, allAccounts: [], pendingTxns: [], recovPlanPivot: {}, otherGroupPivot: {}, otherCatPivot: {}, otherActiveCats: {}, nwAccounts: [], acctTxns: {}, acctTxnsList: {}, lwAccounts: [], catAvailPivot: {}, allAccountsInfo: {} }`;
const html = () => require('./lib').readApp().replace('function fetchYnabData(', 'function fetchYnabData_orig(').replace('</script>\n</body>', 'function fetchYnabData(k, b) { return Promise.resolve(' + MOCK + '); }\n</script>\n</body>');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/logo')) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(html()); });
(async () => {
  await new Promise(r => srv.listen(8870, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route('**/api/config*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[]}' }));
  await page.route('**/api/account-groups*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('https://api.youneedabudget.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"budgets":[]}}' }));
  await page.route('https://raw.githubusercontent.com/**', r => r.abort()); await page.route('https://cdnjs.cloudflare.com/**', r => r.abort());
  await page.addInitScript(() => { if (!sessionStorage.getItem('s')) { localStorage.setItem('ynab-api-key', 'tok'); localStorage.setItem('ynab-budget-id', 'bbbbbbbb-1111-2222-3333-444444444444'); sessionStorage.setItem('s', '1'); } });
  await page.goto('http://localhost:8870/'); await page.waitForTimeout(900);
  await page.goto('http://localhost:8870/'); await page.waitForTimeout(900);

  const setup = (extra) => page.evaluate((extra) => {
    state.data = Object.assign({}, state.data || {}, { allAccountsInfo: {
      A1: { name: 'Checking', balance: 1000 }, A2: { name: 'Savings', balance: 2000 }, A3: { name: 'Old Brokerage', balance: 50000 }, A4: { name: 'Roth IRA', balance: 9000 } }, catBalNow: {} });
    state.asSelectedAccounts = { A1: true, A2: true, A3: true, A4: true };
    state.acctGroupMap = Object.assign({ A1: 'Cash', A2: 'Savings', A3: 'Hidden', A4: 'Hidden' }, extra || {});
    state.asShowHidden = false; asFilterSig = '';
    renderAcctSummary();
    const cards = [...document.querySelectorAll('#as-cards .home-metric-card')].map(c => [c.querySelector('.home-metric-label').textContent, c.querySelector('.home-metric-sub').textContent, c.querySelector('.home-metric-value').textContent]);
    const groups = [...document.querySelectorAll('#as-body .as-gname')].map(e => e.textContent);
    return { cards, groups };
  }, extra);
  let o = await setup();
  console.log(JSON.stringify(o));
  ok('Hidden accounts are left out of the figures: Net Worth is just Checking + Savings (3,000), and says so', o.cards.find(c => c[0] === 'Net Worth')[2] === '$3,000' && /except Hidden/.test(o.cards.find(c => c[0] === 'Net Worth')[1]), JSON.stringify(o.cards));
  ok('and out of the list while Show Hidden Accounts is off (the default)', !o.groups.some(g => /Hidden/.test(g)) && o.groups.join() === 'Cash,Savings', o.groups.join());

  const on = await page.evaluate(() => {
    const t = document.getElementById('as-show-hidden');
    const initial = t.checked;
    t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true }));
    const groups = [...document.querySelectorAll('#as-body .as-gname')].map(e => e.textContent);
    const hdr = [...document.querySelectorAll('#as-body .as-group')].find(g => /Hidden/.test(g.querySelector('.as-gname').textContent));
    const rows = hdr ? [...hdr.querySelectorAll('.as-aname')].map(e => e.textContent) : [];
    const cards = [...document.querySelectorAll('#as-cards .home-metric-value')].map(e => e.textContent);
    return { initial, groups, rows, cards, stored: localStorage.getItem('as-show-hidden'), open: hdr ? hdr.classList.contains('open') : null };
  });
  console.log(JSON.stringify(on));
  ok('the toggle starts off', on.initial === false);
  ok('turning it on lists the Hidden group (closed, marked "not in the totals") with its accounts, so they can be reassigned', on.groups.some(g => /^Hidden/.test(g) && /not in the totals/.test(g)) && on.rows.length === 2 && on.open === false, JSON.stringify(on));
  ok('showing them still leaves the figures alone (Net Worth stays 3,000), and the choice is remembered', on.cards[2] === '$3,000' && on.stored === '1', JSON.stringify([on.cards, on.stored]));
  const menu = await page.evaluate(() => [...document.querySelectorAll('#as-assign-menu .as-menu-item')].map(b => b.textContent));
  ok('Hidden is one of the assignment choices (before Unassigned)', menu.indexOf('Hidden') !== -1 && menu.indexOf('Hidden') < menu.indexOf('Unassigned'), menu.join());
  const asg = await page.evaluate(() => {
    asSelected = { A1: true }; asAssignSelected('Hidden');
    const m = state.acctGroupMap.A1;
    asSelected = { A1: true }; asAssignSelected('Cash');
    return { m, back: state.acctGroupMap.A1, cards: [...document.querySelectorAll('#as-cards .home-metric-value')].map(e => e.textContent) };
  });
  ok('assigning an account to Hidden and back works; its balance leaves and rejoins the figures', asg.m === 'Hidden' && asg.back === 'Cash' && asg.cards[2] === '$3,000', JSON.stringify(asg));
  const roth = await page.evaluate(() => {
    state.data.acctTxnsContrib = { A4: { '2026-01': 100 } };
    state.asShowHidden = false; renderAcctSummary();
    return [...document.querySelectorAll('#as-cards .home-metric-value')].map(e => e.textContent);
  });
  ok('a hidden Roth account is not split into Investments (nothing of it counts)', roth[2] === '$3,000', JSON.stringify(roth));
  const allHidden = await page.evaluate(() => {
    state.acctGroupMap = { A1: 'Hidden', A2: 'Hidden', A3: 'Hidden', A4: 'Hidden' }; state.asShowHidden = false; renderAcctSummary();
    return document.getElementById('as-body').textContent;
  });
  ok('with everything hidden the tab says why it is empty', /Show Hidden Accounts/.test(allHidden), allHidden);
  // savings reserve: what Hidden accounts' transactions did to the category's Available doesn't count
  const rsv = await page.evaluate(() => {
    state.catConfig = [{ usedFor: 'Savings Reserve 1', type: 'Account', id: 'A1', assocCatIds: ['cat1'], text: 'A1' }];
    state.data.catBalNow = { cat1: 800 };
    state.data.catAcctNet = { cat1: { A3: -300, A1: -100 } };      // 300 of spending in A3 (and 100 in A1) sits inside that 800
    state.data.catIdToName = { cat1: 'Rainy Day' };
    state.acctGroupMap = { A1: 'Cash', A2: 'Savings', A3: 'Other', A4: 'Other' }; state.asShowHidden = true; renderAcctSummary();
    const reservedOf = () => { const r = [...document.querySelectorAll('#as-body .as-row')].find(e => /Checking/.test(e.textContent)); const x = r && r.querySelector('.as-reserved'); return x ? x.textContent : ''; };
    const visible = reservedOf();
    state.acctGroupMap.A3 = 'Hidden'; renderAcctSummary();
    return { visible, hidden: reservedOf() };
  });
  ok('a category\'s Available (savings reserve) leaves out transactions in Hidden accounts: 800 -> 1,100 once the 300 spent from the hidden account is not counted', /\$800\.00 reserved/.test(rsv.visible) && /\$1,100\.00 reserved/.test(rsv.hidden), JSON.stringify(rsv));

  // "~" accounts are no longer left out by default, and the old unticking is undone once
  const tilde = await page.evaluate(() => {
    state.data.allAccountsInfo.P1 = { name: 'Pipeline~', balance: 700 };
    state.asShowHidden = false; state.acctGroupMap = {}; state.data.catBalNow = {}; state.catConfig = [];
    localStorage.removeItem('as-tilde-migrated'); delete state.asSelectedAccounts.P1; asFilterSig = '';
    renderAcctSummary();
    const fresh = [...document.querySelectorAll('#as-body .as-aname')].map(e => e.textContent).indexOf('Pipeline~') !== -1;
    state.asSelectedAccounts.P1 = false; localStorage.removeItem('as-tilde-migrated'); asFilterSig = ''; renderAcctSummary();     // saved from the old default
    const migrated = state.asSelectedAccounts.P1;
    state.asSelectedAccounts.P1 = false; asFilterSig = ''; renderAcctSummary();                                                    // the user's own choice afterwards
    return { fresh, migrated, kept: state.asSelectedAccounts.P1 };
  });
  ok('"Pipeline~" is listed like any account; an old saved unticking is undone once, and later choices stick', tilde.fresh && tilde.migrated === true && tilde.kept === false, JSON.stringify(tilde));

  // clicking a number shows its transactions in the detail pane (bottom right), as on Cash Flow
  const pane = await page.evaluate(() => {
    state.data.acctTxnsList = {
      A1: [{ date: '2026-10-02', amount: -40, payee: 'Cafe', memo: 'lunch' }, { date: '2026-11-05', amount: 2000, payee: 'Employer', memo: 'pay' }],
      A2: [{ date: '2026-11-20', amount: -15.5, payee: 'Bank', memo: 'fee' }] };
    state.acctGroupMap = { A1: 'Cash', A2: 'Cash', A3: 'Hidden', A4: 'Hidden' }; state.asShowHidden = false; renderAcctSummary();
    const out = {};
    const bal = document.querySelector('.as-abal.as-click[data-ref="a:A1"]');
    out.hasClickable = !!bal && !!document.querySelector('.as-gtotal.as-click');
    out.derivedPlain = [...document.querySelectorAll('.as-row.derived .as-abal')].every(e => !e.classList.contains('as-click'));
    const chk = document.querySelector('.as-chk[data-id="A1"]'), before = chk.checked;
    bal.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const dp = document.getElementById('detail-pane');
    out.open = dp.style.display; out.title = document.getElementById('pane-title').textContent;
    out.rows = [...document.querySelectorAll('#pane-tbody tr')].map(r => [...r.cells].map(c => c.textContent.trim()).join(' | '));
    out.total = document.getElementById('pane-total').textContent; out.count = document.getElementById('pane-count').textContent;
    out.selectionUntouched = chk.checked === before && !asSelected.A1;
    out.active = bal.classList.contains('cell-active');
    bal.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));      // again: closes
    out.closedAgain = dp.style.display === 'none';
    const gt = document.querySelector('.as-group[data-grp="Cash"] .as-gtotal');
    const wasOpen = document.querySelector('.as-group[data-grp="Cash"]').classList.contains('open');
    gt.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    out.gTitle = document.getElementById('pane-title').textContent;
    out.gRows = [...document.querySelectorAll('#pane-tbody tr')].map(r => r.cells[0].textContent.trim() + ' ' + r.cells[1].textContent.trim());
    out.gTotal = document.getElementById('pane-total').textContent;
    out.groupToggled = document.querySelector('.as-group[data-grp="Cash"]').classList.contains('open') !== wasOpen;
    asToggleNumberPane(document.querySelector('.as-abal.as-click[data-ref="a:A1"]'));
    asToggleNumberPane(document.querySelector('.as-abal.as-click[data-ref="a:A1"]'));
    asToggleNumberPane(document.querySelector('.as-abal.as-click[data-ref="a:A1"]'));      // open
    const dp2 = document.getElementById('detail-pane');
    renderAcctSummary();                                                                // e.g. the data refreshed: the pane stays on the same number
    out.stays = dp2.style.display === 'flex' && document.getElementById('pane-title').textContent === 'Checking' && !!document.querySelector('.as-abal.as-click[data-ref="a:A1"].cell-active');
    state.acctGroupMap.A1 = 'Hidden'; renderAcctSummary();                              // its account disappears from the list: the pane closes
    out.closedWhenGone = dp2.style.display === 'none';
    state.acctGroupMap.A1 = 'Cash'; renderAcctSummary();
    switchTab('home');
    out.closedOnLeave = dp.style.display === 'none';
    return out;
  });
  console.log(JSON.stringify(pane));
  ok('account balances and group totals are clickable (derived lines are not)', pane.hasClickable && pane.derivedPlain, JSON.stringify(pane));
  ok('clicking an account balance opens the detail pane with that account\'s transactions, newest first, and its balance', pane.open === 'flex' && pane.title === 'Checking' && pane.rows.length === 2 && /11\/05\/2026 \| Employer \| pay/.test(pane.rows[0]) && /10\/02\/2026/.test(pane.rows[1]) && pane.total === 'Balance $1,000.00' && /2 transactions/.test(pane.count), JSON.stringify([pane.open, pane.title, pane.rows, pane.total, pane.count]));
  ok('it does not tick the row or open/close the group, and clicking it again closes the pane', pane.selectionUntouched && pane.active && pane.closedAgain, JSON.stringify([pane.selectionUntouched, pane.active, pane.closedAgain]));
  ok('a group total shows the transactions of every account in the group together (Cash: Checking and Savings)', pane.gTitle === 'Cash' && pane.gRows.length === 3 && pane.gRows[0].startsWith('Savings') && pane.gTotal === 'Balance $3,000.00' && !pane.groupToggled, JSON.stringify([pane.gTitle, pane.gRows, pane.gTotal, pane.groupToggled]));
  ok('the pane stays on the same number when the tab redraws, and closes if that number is gone', pane.stays && pane.closedWhenGone, JSON.stringify([pane.stays, pane.closedWhenGone]));
  ok('leaving the tab closes the pane', pane.closedOnLeave);
  const server = require('../lib/schema.js').ACCOUNT_GROUPS;
  ok('the database accepts Hidden as an account group', server.indexOf('Hidden') !== -1, server.join());
  ok('no page errors', errs.length === 0, errs.join('|'));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await b.close(); srv.close();
})();
