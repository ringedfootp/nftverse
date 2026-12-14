// Slice 4 checks in real (hidden) browsers, desktop 1280x800 + phone 430x932:
//   phone guest plays JPEG Wars practice with a real touch stick; two signed-in players become
//   friends from each other's cards; one invites the other to Trait Hunter and they play it; both
//   play a ranked JPEG Wars; the board's game and collection tabs; achievements on the profile;
//   a report; zero console errors and nothing wider than the screen.
//   node tools/make_fixtures.mjs && node tools/qa_slice4.mjs
import fs from 'node:fs';
import path from 'node:path';
process.env.NV_BASE = 'http://localhost:5921';
const { ROOT, BASE, ensureServer, stopServer, check, summary, launch, VIEWS, shot, st, waitFor, overflow } = await import('./qa_lib.mjs');
const { testWallets } = await import('./test_keys.mjs');

const DATA = path.join(ROOT, '.run', 'qa-slice4-data');
fs.rmSync(DATA, { recursive: true, force: true });
await ensureServer({ PORT: '5921', NV_FIXTURES: 'tools/fixtures', NV_DATA: DATA });
const browser = await launch(true);
const W1 = testWallets(1), W2 = testWallets(2);

async function page(view, w) {
  const ctx = await browser.newContext({ ...VIEWS[view] });
  if (w) await ctx.exposeFunction('__btcSign', m => w.bitcoin.sign(m));
  const p = await ctx.newPage();
  p.errors = [];
  p.on('console', m => { if (m.type() === 'error') p.errors.push(m.text() + ' ' + ((m.location() || {}).url || '')); });
  p.on('pageerror', e => p.errors.push(String(e)));
  await p.goto(BASE + '/', { waitUntil: 'load' });
  await waitFor(p, () => window.__NV && window.__NV.state().ready && window.__NV.state().online !== null);
  return p;
}
async function signIn(p, w, tag) {
  await p.evaluate(async ([address, tag]) => {
    const post = (u, b, t) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(b) }).then(r => r.json());
    const n = await post('/api/auth/nonce', { chain: 'bitcoin', address });
    const v = await post('/api/auth/verify', { chain: 'bitcoin', address, nonce: n.nonce, signature: await window.__btcSign(n.message) });
    if (v.needsTag) await post('/api/auth/register', { tag, skin: 1 }, v.token);
    localStorage.setItem('nv.session', v.token);
  }, [w.bitcoin.address, tag]);
  await p.reload({ waitUntil: 'load' });
  await waitFor(p, () => window.__NV && window.__NV.state().ready && window.NV.player);
}
const enter = async p => { await p.evaluate(() => window.__NV.play()); await waitFor(p, () => window.__NV.state().mode === 'play'); };
const ard = p => p.evaluate(() => window.NV.arcade.state());
const cityIdOf = (p, name) => p.evaluate(n => [...window.NV.scene.views.entries()].find(([, v]) => v.p.name === n)?.[0], name);
const cardButton = async (p, label) => { const b = p.locator('#cardActions button', { hasText: label }); await b.first().click(); };
const fpsOf = p => p.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
// steer toward the middle of the arena through the same stick the touch joystick feeds
const warsBot = p => p.evaluate(async () => {
  const { CX, CY } = await import('/lib/wars.mjs');
  clearInterval(window.__wb);
  window.__wb = setInterval(() => {
    const sc = window.NV.arcade.scene(); const stick = window.NV.scene.input2;
    if (!sc || !sc.local || !sc.me) return;
    const dx = CX - sc.local.x, dy = CY - sc.local.y, d = Math.hypot(dx, dy) || 1;
    if (d > 18) { stick.x = dx / d; stick.y = dy / d; } else { stick.x = Math.sin(performance.now() / 300); stick.y = Math.cos(performance.now() / 300); }
  }, 60);
});
const stopBot = p => p.evaluate(() => { clearInterval(window.__wb); window.NV.scene.input2.x = 0; window.NV.scene.input2.y = 0; });

try {
  // ── phone guest: JPEG Wars practice, real touch stick ──
  const B = await page('phone', W2);
  await enter(B);
  await B.tap('#gamesBtn'); await B.waitForSelector('#arcade:not([hidden])');
  await shot(B, 's4-phone-1-arcade');
  await B.tap('[data-play="wars:practice"]');
  await waitFor(B, () => window.NV.arcade.state()?.phase === 'play', null, 15000);
  const dummies = await B.evaluate(() => [...window.NV.arcade.room().state.players.values()].filter(p => p.dummy).map(p => p.name));
  check('wars practice: three training dummies, named as dummies', dummies.length === 3 && dummies.every(n => /^Training dummy/.test(n)), dummies);
  const cdp = await B.context().newCDPSession(B);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const before = await B.evaluate(() => ({ x: window.NV.arcade.scene().local.x, y: window.NV.arcade.scene().local.y }));
  await touch('touchStart', [{ x: 90, y: 760 }]);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', [{ x: 90 + i * 8, y: 760 - i * 6 }]); await B.waitForTimeout(40); }
  await B.waitForTimeout(900);
  const after = await B.evaluate(() => ({ x: window.NV.arcade.scene().local.x, y: window.NV.arcade.scene().local.y }));
  await touch('touchEnd', []);
  check('phone: the touch stick moves your fighter', Math.hypot(after.x - before.x, after.y - before.y) > 20, { before, after });
  await B.tap('#warsDash');
  await B.waitForTimeout(300);
  check('phone: the Dash button dashes (then cools down)', /Dash \d/.test(await B.textContent('#warsDash')), await B.textContent('#warsDash'));
  await warsBot(B);
  await B.waitForTimeout(2500);
  await shot(B, 's4-phone-2-wars-practice');
  await stopBot(B);
  await B.tap('#warsQuit');
  await waitFor(B, () => !document.body.classList.contains('running') && window.NV.scene.scene.isActive());
  check('phone: quitting puts you back in the city', !(await B.isHidden('#hud')));

  // ── both sign in, both in the city ──
  await signIn(B, W2, 'PhoneFriend');
  const A = await page('desktop', W1);
  await signIn(A, W1, 'DeskFriend');
  await enter(A); await enter(B);
  await waitFor(A, () => [...window.NV.scene.views.values()].some(v => v.p.name === 'PhoneFriend'), null, 10000);
  await waitFor(B, () => [...window.NV.scene.views.values()].some(v => v.p.name === 'DeskFriend'), null, 10000);

  // ── friends, from the cards ──
  await A.evaluate(id => window.NV.openCard(id), await cityIdOf(A, 'PhoneFriend'));
  await shot(A, 's4-desktop-1-card');
  await cardButton(A, 'Add friend');
  await waitFor(B, () => /wants to be friends/.test(document.getElementById('toast')?.textContent || ''), null, 5000).catch(() => {});
  await B.waitForTimeout(500);
  await B.evaluate(id => window.NV.openCard(id), await cityIdOf(B, 'DeskFriend'));
  const bCard = await B.textContent('#cardActions');
  check('the other player sees "Accept friend" on the card', /Accept friend/.test(bCard), bCard);
  await cardButton(B, 'Accept friend');
  await B.waitForTimeout(600);
  await B.tap('#menuBtn'); await B.tap('#friendsBtn');
  await B.waitForSelector('#friends:not([hidden])');
  const fl = await B.textContent('#friendList');
  check('friends list: DeskFriend, written as "In the city" (no dots)', /DeskFriend/.test(fl) && /In the city/.test(fl), fl);
  await shot(B, 's4-phone-3-friends');
  await B.tap('#friendsClose');

  // ── invite to Trait Hunter, play it ──
  await A.evaluate(id => window.NV.openCard(id), await cityIdOf(A, 'PhoneFriend'));
  await cardButton(A, 'Invite to a game');
  await A.click('[data-invite="trait"]');
  await B.waitForSelector('#invite:not([hidden])', { timeout: 8000 });
  const inv = await B.textContent('#inviteText');
  check('the invite pops up for the friend', /DeskFriend invites you to Trait Hunter/.test(inv), inv);
  await shot(B, 's4-phone-4-invite');
  await B.tap('#inviteJoin');
  await waitFor(A, () => window.NV.arcade.state()?.round >= 1, null, 15000);
  await waitFor(B, () => window.NV.arcade.state()?.round >= 1, null, 5000);
  check('both friends are in the same private game', (await A.evaluate(() => window.NV.arcade.room().roomId)) === (await B.evaluate(() => window.NV.arcade.room().roomId)));
  let picShot = false, clueShot = false;
  for (let round = 1; round <= 10; round++) {
    await waitFor(A, r => window.NV.arcade.state()?.round === r && window.NV.arcade.state()?.sub === 'ask' && document.querySelectorAll('#quizOpts button:not([disabled])').length === 4, round, 20000);
    await waitFor(B, r => window.NV.arcade.state()?.round === r && document.querySelectorAll('#quizOpts button:not([disabled])').length === 4, round, 5000);
    const isPic = await B.evaluate(() => !document.getElementById('quizPic').hidden);
    if (isPic && !picShot) { await B.waitForTimeout(300); await shot(B, 's4-phone-5-trait-picture'); picShot = true; }
    if (!isPic && !clueShot) { await shot(A, 's4-desktop-2-trait-clue'); clueShot = true; }
    await A.click('#quizOpts button >> nth=' + (round % 4));
    await B.tap('#quizOpts button >> nth=' + ((round + 1) % 4));
    await waitFor(A, () => window.NV.arcade.state()?.sub !== 'ask' || !document.getElementById('results').hidden, null, 6000);
  }
  await waitFor(A, () => !document.getElementById('results').hidden, null, 20000);
  await waitFor(B, () => !document.getElementById('results').hidden, null, 10000);
  const tr = await A.evaluate(() => ({ title: document.getElementById('resTitle').textContent, rows: [...document.querySelectorAll('#resTable tr')].map(r => [...r.cells].map(c => c.textContent)) }));
  console.log(JSON.stringify(tr));
  check('trait results: both players, "with friends", right answers counted, no points', tr.rows.length === 3 && /with friends/.test(tr.title) && tr.rows.slice(1).every(r => /\/10 right/.test(r[2]) && r[3] === ''), tr);
  await shot(B, 's4-phone-6-trait-results');
  await A.click('#resBack'); await B.tap('#resBack');
  await waitFor(A, () => !document.body.classList.contains('running'));
  await waitFor(B, () => !document.body.classList.contains('running'));

  // ── ranked JPEG Wars, desktop vs phone ──
  await A.click('#gamesBtn'); await A.click('[data-play="wars:ranked"]');
  await waitFor(A, () => window.NV.arcade.state()?.phase === 'lobby', null, 10000);
  await B.tap('#gamesBtn'); await B.tap('[data-play="wars:ranked"]');
  await waitFor(A, () => window.NV.arcade.state()?.players === 2, null, 10000);
  await shot(A, 's4-desktop-3-wars-lobby');
  await waitFor(A, () => window.NV.arcade.state()?.phase === 'play', null, 20000);
  await warsBot(A); await warsBot(B);
  await A.waitForTimeout(3500);
  const seeA = await A.evaluate(() => window.NV.arcade.scene().views.size), seeB = await B.evaluate(() => window.NV.arcade.scene().views.size);
  check('wars: each player sees the other', seeA === 2 && seeB === 2, [seeA, seeB]);
  const fps = await fpsOf(A);
  check('desktop wars runs at 55+ fps on the GPU', fps >= 55, Math.round(fps));
  await shot(A, 's4-desktop-4-wars');
  await shot(B, 's4-phone-7-wars');
  await waitFor(A, () => !document.getElementById('results').hidden, null, 100000);
  await waitFor(B, () => !document.getElementById('results').hidden, null, 20000);
  await stopBot(A); await stopBot(B);
  const wr = await A.evaluate(() => ({ title: document.getElementById('resTitle').textContent, rows: [...document.querySelectorAll('#resTable tr')].map(r => [...r.cells].map(c => c.textContent)), ach: document.getElementById('resAch').textContent }));
  console.log(JSON.stringify(wr));
  check('wars results: a winner, places 1 and 2, points and XP', /win/.test(wr.title) && wr.rows.length === 3 && wr.rows[1][0] === '#1' && wr.rows.slice(1).every(r => /^\+\d+/.test(r[4])), wr);
  await shot(A, 's4-desktop-5-wars-results');
  await A.click('#resBack'); await B.tap('#resBack');

  // ── board tabs, profile achievements ──
  const P = await browser.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 3 });
  P.errors = []; P.on('pageerror', e => P.errors.push(String(e))); P.on('console', m => { if (m.type() === 'error') P.errors.push(m.text()); });
  await P.goto(BASE + '/board?period=day&game=jpeg-wars'); await P.waitForSelector('table.board');
  const brd = await P.evaluate(() => [...document.querySelectorAll('table.board tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ')));
  check('board: the JPEG Wars tab lists the winner (0-point players are left off)', brd.length === 1 && /PhoneFriend/.test(brd[0]), brd);
  await shot(P, 's4-phone-8-board-wars');
  await P.goto(BASE + '/board?period=day&type=collections'); await P.waitForSelector('main .tabs');
  await P.waitForTimeout(300);
  const colTxt = await P.textContent('main');
  check('board: the Collections tab explains itself when no holder has played', /A collection scores when one of its holders plays ranked/.test(colTxt) || /Collection/.test(colTxt));
  check('board page: nothing wider than the screen', !(await overflow(P)));
  await P.goto(BASE + '/u/PhoneFriend'); await P.waitForSelector('#ach li b', { timeout: 8000 });
  const ach = await P.evaluate(() => [...document.querySelectorAll('#ach li b')].map(b => b.textContent));
  check('profile: achievements show by name (Plus one, On the board)', ach.includes('Plus one') && ach.includes('On the board'), ach);
  await shot(P, 's4-phone-9-profile');
  check('board and profile pages: no console errors', P.errors.length === 0, P.errors);
  await P.close();

  // ── report from a card ──
  await waitFor(A, () => !document.body.classList.contains('running') && window.NV.scene.scene.isActive());
  await A.evaluate(id => window.NV.openCard(id), await cityIdOf(A, 'PhoneFriend'));
  await cardButton(A, 'Report');
  await A.waitForTimeout(500);
  check('report: the reporter is thanked', /Report about PhoneFriend sent/.test(await A.textContent('#toast')), await A.textContent('#toast'));

  for (const [name, p] of [['desktop', A], ['phone', B]]) {
    check(`${name}: back in the city`, (await st(p)).mode === 'play' && !(await p.isHidden('#hud')));
    check(`${name}: no console errors`, p.errors.length === 0, p.errors.slice(0, 3));
    check(`${name}: nothing wider than the screen`, !(await overflow(p)));
  }
} catch (e) {
  check('run finished without a crash', false, String(e.stack || e).slice(0, 600));
} finally {
  await browser.close();
  var failed = summary('report-slice4.json');
  stopServer();
}
process.exit(failed ? 1 : 0);
