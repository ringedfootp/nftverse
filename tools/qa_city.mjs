// Slice 1 checks: the landing page is the live city, two players see each other walk and chat,
// the server refuses a teleport, the phone joystick and desktop click-to-walk both move you.
//   node tools/qa_city.mjs
import { BASE, ensureServer, stopServer, check, summary, launch, openPage, shot, st, waitFor, overflow, touchDrag, sleep } from './qa_lib.mjs';

await ensureServer();
const browser = await launch(true);
let failed = 0;
try {
  // ── landing at both sizes ──
  for (const view of ['phone', 'desktop']) {
    const page = await openPage(browser, view);
    await waitFor(page, () => window.__NV && window.__NV.state().ready && window.__NV.state().online !== null);
    await sleep(1200);
    const s = await st(page);
    check(`${view}: landing watches the live city`, s.mode === 'watch', s.mode);
    const title = await page.title();
    check(`${view}: title names the product`, /NFTVERSE/.test(title), title);
    const canvas = await page.evaluate(() => { const c = document.querySelector('#world canvas'); const r = c.getBoundingClientRect(); return { w: r.width, h: r.height, vw: innerWidth, vh: innerHeight }; });
    check(`${view}: the world fills the first screen`, canvas.w >= canvas.vw - 1 && canvas.h >= canvas.vh * 0.98, canvas);
    const hero = await page.evaluate(() => { const r = document.getElementById('hero').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight }; });
    check(`${view}: intro card leaves most of the world visible`, hero.top > hero.h * (view === 'phone' ? 0.38 : 0.3), hero);
    check(`${view}: nothing wider than the screen`, !(await overflow(page)));
    const live = await page.textContent('#live');
    check(`${view}: live player count is shown`, /players? in the city now/.test(live), live);
    await shot(page, `s1-${view}-1-landing`);
    const fps = await page.evaluate(() => new Promise(r => { const g = window.NV.scene.game; const f0 = g.loop.frame, t0 = performance.now(); setTimeout(() => r(Math.round((g.loop.frame - f0) * 1000 / (performance.now() - t0))), 3000); }));
    const gpu = await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl'); const e = c && c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
    check(`${view}: frame rate on the real GPU >= 55`, fps >= 55, { fps, gpu: gpu.slice(0, 60) });
    check(`${view}: no console errors on landing`, page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();
  }

  // ── two players: A on desktop, B on a phone ──
  const A = await openPage(browser, 'desktop');
  const B = await openPage(browser, 'phone');
  for (const p of [A, B]) await waitFor(p, () => window.__NV && window.__NV.state().ready && window.__NV.state().online !== null);

  await A.click('#playBtn');
  await A.waitForSelector('#picker:not([hidden])');
  await shot(A, 's1-desktop-2-picker');
  await A.click('#skins .skin:nth-child(3)');
  await A.click('#goBtn');
  await waitFor(A, () => window.__NV.state().mode === 'play' && window.__NV.state().me);

  await B.tap('#playBtn');
  await B.waitForSelector('#picker:not([hidden])');
  await shot(B, 's1-phone-2-picker');
  await B.tap('#goBtn');
  await waitFor(B, () => window.__NV.state().mode === 'play' && window.__NV.state().me);
  await waitFor(A, () => window.__NV.state().players.length >= 2);
  await waitFor(B, () => window.__NV.state().players.length >= 2);
  let a = await st(A), b = await st(B);
  check('both players are in the same city', a.players.length === 2 && b.players.length === 2, [a.players.length, b.players.length]);
  check('A sees B by name', a.players.some(p => p.name === b.me.name), b.me.name);
  check('B sees A by name', b.players.some(p => p.name === a.me.name), a.me.name);
  check('guests get a guest tag and no Verse ID', /^Guest \d{4}$/.test(a.me.name) && a.players.every(p => p.verse === 0), a.me.name);

  // A walks down (south, open paving) with the keyboard for 1.2 s
  const ay0 = a.me.y;
  await A.keyboard.down('s'); await sleep(1200); await A.keyboard.up('s'); await sleep(700);
  a = await st(A); b = await st(B);
  const aOnB = b.players.find(p => p.id === a.me.id);
  check('A moved with the keyboard', a.me.y - ay0 > 40, Math.round(a.me.y - ay0));
  check('B sees A where A is (within 3 px)', aOnB && Math.abs(aOnB.x - a.me.x) < 3 && Math.abs(aOnB.y - a.me.y) < 3, { onA: [a.me.x, a.me.y], onB: aOnB && [aOnB.x, aOnB.y] });

  // B walks with the phone joystick (real touch events in the lower-left)
  const by0 = b.me.y;
  await touchDrag(B, [110, 700], [110, 770], 900);
  await sleep(700);
  b = await st(B); a = await st(A);
  const bOnA = a.players.find(p => p.id === b.me.id);
  check('B moved down with the joystick', b.me.y - by0 > 30, Math.round(b.me.y - by0));
  check('A sees B where B is (within 3 px)', bOnA && Math.abs(bOnA.x - b.me.x) < 3 && Math.abs(bOnA.y - b.me.y) < 3, { onB: [b.me.x, b.me.y], onA: bOnA && [bOnA.x, bOnA.y] });

  // chat both ways
  await A.click('#chatInput'); await A.keyboard.type('gm from the desktop'); await A.keyboard.press('Enter');
  await waitFor(B, () => window.__NV.state().chat.some(l => l.includes('gm from the desktop')));
  check('B got A\'s chat line', true);
  await B.tap('#chatBtn'); await B.waitForSelector('.chatbar input:focus');
  await B.keyboard.type('hello from the phone'); await B.keyboard.press('Enter');
  await waitFor(A, () => window.__NV.state().chat.some(l => l.includes('hello from the phone')));
  check('A got B\'s chat line', true);
  await sleep(400);
  await shot(A, 's1-desktop-3-two-players-chat');
  await shot(B, 's1-phone-3-two-players-chat');

  // the word filter
  await A.click('#chatInput'); await A.keyboard.type('this is shit'); await A.keyboard.press('Enter');
  await waitFor(B, () => window.__NV.state().chat.some(l => l.includes('this is ')));
  b = await st(B);
  check('the word filter blanks a blocked word', b.chat.some(l => /this is \*+/.test(l)) && !b.chat.some(l => l.includes('shit')), b.chat.slice(-1));

  // desktop click-to-walk: click a point 5 tiles left of A
  a = await st(A);
  const ax1 = a.me.x;
  await A.mouse.click(640 - 5 * 48, 400 + 10);
  await sleep(1800);
  a = await st(A);
  check('click-to-walk moves A', ax1 - a.me.x > 30, Math.round(ax1 - a.me.x));

  // tap a player to open their card
  b = await st(B); a = await st(A);
  const cardOk = await A.evaluate(id => { window.NV.openCard(id); return !document.getElementById('card').hidden; }, b.me.id);
  check('a player card opens with Mute', cardOk && (await A.textContent('#cardActions')).includes('Mute'));
  await shot(A, 's1-desktop-4-card');
  await A.keyboard.press('Escape');

  // the server snaps back a teleport (a cheating page)
  const snapped = await A.evaluate(() => new Promise(res => {
    const off = window.NV.room.onMessage('snap', p => { off(); res(p); });
    window.NV.room.send('move', { x: 50, y: 50, dir: 0, moving: true });
    setTimeout(() => res(null), 2000);
  }));
  check('the server refuses a teleport and snaps back', snapped && Math.abs(snapped.x - 50) > 40, snapped);

  // leaving removes you from the other screen
  await A.click('#menuBtn'); await A.click('#leaveBtn');
  await waitFor(B, () => window.__NV.state().players.length === 1);
  check('when A leaves, B sees one player', true);
  check('desktop: no console errors in play', A.errors.length === 0, A.errors.slice(0, 3));
  check('phone: no console errors in play', B.errors.length === 0, B.errors.slice(0, 3));
  check('desktop: nothing wider than the screen in play', !(await overflow(A)));
  check('phone: nothing wider than the screen in play', !(await overflow(B)));
  await A.context().close(); await B.context().close();
} catch (e) {
  check('run finished without a crash', false, String(e).slice(0, 400));
} finally {
  await browser.close();
  failed = summary('report-city.json');
  stopServer();
}
process.exit(failed ? 1 : 0);
