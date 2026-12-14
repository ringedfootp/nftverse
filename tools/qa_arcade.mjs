// Slice 3 checks: demo walkers on the landing page, the Arcade door, a practice race on a phone
// with real touch, a 2-player ranked JPEG Run (desktop vs phone) with results, points, XP and the
// board page, then back to the city. Zero console errors at 430x932 and 1280x800.
// Runs its own server on :5921 with saved lookup answers and an empty database.
//   node tools/make_fixtures.mjs && node tools/qa_arcade.mjs
import fs from 'node:fs';
import path from 'node:path';
process.env.NV_BASE = 'http://localhost:5921';
const { ROOT, BASE, ensureServer, stopServer, check, summary, launch, VIEWS, shot, st, waitFor, overflow, sleep } = await import('./qa_lib.mjs');
const { testWallets } = await import('./test_keys.mjs');

const DATA = path.join(ROOT, '.run', 'qa-arcade-data');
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
// sign in through the same API the wallet sheet uses (the sheet itself is checked by qa_accounts)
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
// a racer that reads the course ahead and presses jump in time; weak = does not see crates and spikes
async function startBot(p, strong) {
  await p.evaluate(async strong => {
    const { RUN, groundTop } = await import('/lib/run.mjs');
    clearInterval(window.__botIv);
    window.__botIv = setInterval(() => {
      const sc = window.NV.arcade.scene(); if (!sc || !sc.local || sc.local.fin) return;
      const s = sc.local, c = sc.course, T = RUN.T;
      const look = s.x + 30, col = Math.floor(look / T), here = Math.floor(s.x / T);
      const want = !Number.isFinite(groundTop(c, col)) || groundTop(c, col) < groundTop(c, here) - 1 || (strong && c.hazards.some(h => look >= h.c0 * T - 4 && s.x < (h.c1 + 1) * T));
      sc.setHeld(s.held ? (s.vy < 0 ? 1 : 0) : (want && s.ground ? 1 : 0));
    }, 8);
  }, strong);
}
const ard = p => p.evaluate(() => window.NV.arcade.state());

try {
  // ── landing: demo walkers ──
  const L = await page('desktop');
  await waitFor(L, () => window.__NV.state().demos >= 3, null, 20000);
  const demo = await L.evaluate(() => { const v = [...window.NV.scene.demos.values()][0]; return { n: window.NV.scene.demos.size, name: v.p.name, hasPic: !!v.portrait, online: window.__NV.state().online }; });
  check('landing: demo walkers roam the plaza, tagged DEMO', demo.n === 3 && /^DEMO · /.test(demo.name), demo);
  check('landing: demo walkers are not counted as players', demo.online === 0, demo.online);
  await L.evaluate(() => window.NV.openCard('demo:0'));
  const dc = await L.textContent('#card');
  check('landing: tapping a demo says it is a demo and offers import', /Not a player/.test(dc) && /import your NFT/.test(dc), dc.trim().slice(0, 120));
  await L.waitForTimeout(800);
  await shot(L, 's3-desktop-1-demo-card');
  await L.close();

  // ── phone guest: practice with real touch ──
  const B = await page('phone', W2);
  await B.evaluate(() => window.__NV.play());
  await waitFor(B, () => window.__NV.state().mode === 'play');
  await B.tap('#gamesBtn');
  await B.waitForSelector('#arcade:not([hidden])');
  await shot(B, 's3-phone-1-arcade');
  check('phone guest: ranked asks to sign in', /sign in/.test(await B.textContent('[data-play="run:ranked"]')));
  await B.tap('[data-play="run:practice"]');
  await waitFor(B, () => window.NV.arcade.state()?.phase === 'race', null, 15000);
  await B.waitForTimeout(600);
  const cdp = await B.context().newCDPSession(B);
  const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const jumpsBefore = await B.evaluate(() => window.NV.arcade.scene().local.jumps);
  await touch('touchStart', [{ x: 215, y: 620 }]); await B.waitForTimeout(250);
  const air = await B.evaluate(() => { const s = window.NV.arcade.scene().local; return { jumps: s.jumps, vy: s.vy, ground: s.ground }; });
  await touch('touchEnd', []);
  check('phone: holding a finger on the screen jumps', air.jumps > jumpsBefore || !air.ground, air);
  await B.waitForTimeout(1200);
  await shot(B, 's3-phone-2-practice');
  await B.tap('#runQuit');
  await waitFor(B, () => !document.body.classList.contains('running') && window.NV.scene.scene.isActive());
  check('phone: quitting a race puts you back in the city', !(await B.isHidden('#hud')));

  // ── both sign in ──
  await signIn(B, W2, 'PhoneRacer');
  const A = await page('desktop', W1);
  await signIn(A, W1, 'DeskRacer');
  await A.evaluate(() => window.__NV.play()); await waitFor(A, () => window.__NV.state().mode === 'play');
  await B.evaluate(() => window.__NV.play()); await waitFor(B, () => window.__NV.state().mode === 'play');

  // ── the Arcade door ──
  await A.evaluate(() => window.__NV.walkTo(184, 136));
  await waitFor(A, () => !document.getElementById('arcade').hidden, null, 20000);
  check('walking to the Arcade door opens the game menu', true);
  await shot(A, 's3-desktop-2-arcade-door');

  // ── ranked race, desktop vs phone ──
  await A.click('[data-play="run:ranked"]');
  await waitFor(A, () => window.NV.arcade.state()?.phase === 'lobby', null, 10000);
  await B.tap('#gamesBtn'); await B.tap('[data-play="run:ranked"]');
  await waitFor(A, () => window.NV.arcade.state()?.racers === 2, null, 10000);
  check('both racers are in the same ranked lobby', (await ard(B)).racers === 2);
  await shot(B, 's3-phone-3-lobby');
  await startBot(A, true); await startBot(B, false);
  await waitFor(A, () => window.NV.arcade.state()?.phase === 'race', null, 20000);
  await A.waitForTimeout(9000);
  const seeA = await A.evaluate(() => window.NV.arcade.scene().views.size), seeB = await B.evaluate(() => window.NV.arcade.scene().views.size);
  check('each racer sees the other on the course', seeA === 2 && seeB === 2, [seeA, seeB]);
  const fps = await A.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
  check('desktop race runs at 55+ fps on the GPU', fps >= 55, Math.round(fps));
  await shot(A, 's3-desktop-3-ranked-race');
  await shot(B, 's3-phone-4-ranked-race');
  await waitFor(A, () => !document.getElementById('results').hidden, null, 110000);
  await waitFor(B, () => !document.getElementById('results').hidden, null, 30000);
  const res = await A.evaluate(() => [...document.querySelectorAll('#resTable tr')].map(r => [...r.cells].map(c => c.textContent)));
  console.log(JSON.stringify(res));
  check('results: the stronger racer wins with more points', res[1][1] === 'DeskRacer' && res[1][0] === '#1' && Number(res[1][3]) > Number(res[2][3]), res);
  check('results: both get XP', res.slice(1).every(r => /^\+\d+/.test(r[4])));
  await shot(A, 's3-desktop-4-results');
  await shot(B, 's3-phone-5-results');

  // ── board and profile ──
  const P = await browser.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 3 });
  P.errors = []; P.on('pageerror', e => P.errors.push(String(e))); P.on('console', m => { if (m.type() === 'error') P.errors.push(m.text()); });
  await P.goto(BASE + '/board?period=day'); await P.waitForSelector('table.board');
  const brd = await P.evaluate(() => ({ rows: [...document.querySelectorAll('table.board tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ')), top: document.querySelector('.prize').innerText }));
  check('board: today shows both racers, the winner first', brd.rows.length === 2 && /DeskRacer/.test(brd.rows[0]), brd.rows);
  check('board: prize banner and "Season 1 starts soon"', /\$1,000 USDC prize pool/.test(brd.top) && /Season 1 starts soon/.test(brd.top));
  check('board page: nothing wider than the screen', !(await overflow(P)));
  await shot(P, 's3-phone-6-board');
  await P.setViewportSize({ width: 1280, height: 800 });
  await shot(P, 's3-desktop-5-board');
  check('board page: no console errors', P.errors.length === 0, P.errors);
  const prof = await (await fetch(BASE + '/api/profile/DeskRacer')).json();
  check('profile: XP and the win are saved', prof.player.xp > 0 && prof.player.gamesWon === 1, { xp: prof.player.xp, won: prof.player.gamesWon });
  await P.close();

  // ── back to the city ──
  await A.click('#resBack');
  await waitFor(A, () => !document.body.classList.contains('running') && window.NV.scene.scene.isActive());
  check('after the race you are back in the city', (await st(A)).mode === 'play' && !(await A.isHidden('#hud')));
  for (const [name, p] of [['desktop', A], ['phone', B]]) {
    check(`${name}: no console errors`, p.errors.length === 0, p.errors.slice(0, 3));
    check(`${name}: nothing wider than the screen`, !(await overflow(p)));
  }
} catch (e) {
  check('run finished without a crash', false, String(e.stack || e).slice(0, 600));
} finally {
  await browser.close();
  var failed = summary('report-arcade.json');
  stopServer();
}
process.exit(failed ? 1 : 0);
