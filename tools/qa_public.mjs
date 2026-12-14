// Public-site checks: the Netlify copy (dist/, served locally by tools/dist-serve.mjs or the real site) with the live city
// on this machine behind a cloudflared tunnel (tools/public.mjs). Two players meet and chat through the tunnel, the pages
// and pictures come through the relay, and with the machine "off" the page says the city is resting.
//   NV_BASE=http://localhost:5922 node tools/qa_public.mjs [--resting]
import fs from 'node:fs';
import path from 'node:path';
import { BASE, check, summary, launch, openPage, shot, st, waitFor, overflow, sleep } from './qa_lib.mjs';

const KEY = fs.readFileSync(path.join(process.env.KEYS_DIR || 'C:\\Users\\User\\keys\\nftverse', 'door-key.txt'), 'utf8').split(/\r?\n/)[0].trim();
const browser = await launch(true);
const tag = process.env.QA_TAG || 'pub';
try {
  const door = await (await fetch(BASE + '/api/door')).json();
  check('the site knows where the live city is (a tunnel address)', /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(door.url || ''), door);
  const cfg = await (await fetch(BASE + '/api/config')).json();
  check('API answers through the relay', cfg.product === 'NFTVERSE' && !!cfg.version, cfg);
  const wrong = await fetch(BASE + '/api/door', { method: 'POST', headers: { 'content-type': 'application/json', 'x-door-key': 'x'.repeat(64) }, body: JSON.stringify({ url: 'https://evil.trycloudflare.com' }) });
  check('the door refuses a wrong key', wrong.status === 404, wrong.status);
  for (const [p, re] of [['/board', /NFTVERSE/], ['/prizes', /NFTVERSE/], ['/gallery', /NFTVERSE/], ['/assets/art/wordmark.png', null], ['/vendor/colyseus.js', null]]) {
    const r = await fetch(BASE + p); check(`${p} is served`, r.ok && (!re || re.test(await r.text())), r.status);
  }

  const A = await openPage(browser, 'desktop');
  const B = await openPage(browser, 'phone');
  for (const p of [A, B]) await waitFor(p, () => window.__NV && window.__NV.state().ready && window.__NV.state().online !== null, 30000);
  const base = await A.evaluate(() => window.NV.base);
  check('the page connects to the tunnel, not to Netlify', /trycloudflare\.com$/.test(base || ''), base);
  await shot(A, `${tag}-desktop-1-landing`); await shot(B, `${tag}-phone-1-landing`);

  await A.click('#playBtn'); await A.waitForSelector('#picker:not([hidden])'); await A.click('#goBtn');
  await waitFor(A, () => window.__NV.state().mode === 'play' && window.__NV.state().me, 30000);
  await B.tap('#playBtn'); await B.waitForSelector('#picker:not([hidden])'); await B.tap('#goBtn');
  await waitFor(B, () => window.__NV.state().mode === 'play' && window.__NV.state().me, 30000);
  await waitFor(A, () => window.__NV.state().players.length >= 2, 30000);
  await waitFor(B, () => window.__NV.state().players.length >= 2, 30000);
  const a = await st(A), b = await st(B);
  check('two players meet through the tunnel', a.players.some(p => p.name === b.me.name) && b.players.some(p => p.name === a.me.name), [a.me.name, b.me.name]);

  // A walks; B sees it
  const before = (await st(B)).players.find(p => p.name === a.me.name);
  await A.keyboard.down('s'); await sleep(1000); await A.keyboard.up('s'); await sleep(900);
  const after = (await st(B)).players.find(p => p.name === a.me.name);
  check('B sees A walk', after && before && Math.abs(after.y - before.y) > 20, { before: before?.y, after: after?.y });

  await A.fill('#chatInput', 'hello from the public site'); await A.keyboard.press('Enter');
  await waitFor(B, () => [...document.querySelectorAll('#chatlog p')].some(p => /hello from the public site/.test(p.textContent)), 15000);
  check('chat arrives through the tunnel', true);
  await sleep(600);
  await shot(A, `${tag}-desktop-2-two-players`); await shot(B, `${tag}-phone-2-two-players`);

  // the race clock comes straight from the machine (cross-site)
  const clock = await A.evaluate(async () => { const r = await fetch(window.NV.base + '/api/time'); return { ok: r.ok, j: await r.json() }; });
  check('the race clock is readable from the public page', clock.ok && clock.j.now > 0, clock);
  // a ranked game room opens through the tunnel
  await A.click('#gamesBtn'); await A.waitForSelector('#arcade:not([hidden])');
  await A.click('[data-play="run:practice"]');
  await waitFor(A, () => window.NV.arcade && window.NV.arcade.kind() === 'run' && window.NV.arcade.room(), 30000);
  check('a JPEG Run room opens through the tunnel', true);
  await sleep(1500); await shot(A, `${tag}-desktop-3-run`);
  for (const [n, p] of [['desktop', A], ['phone', B]]) {
    check(`${n}: nothing wider than the screen`, !(await overflow(p)));
    check(`${n}: no console errors`, p.errors.length === 0, p.errors.slice(0, 3));
  }
  await A.context().close(); await B.context().close();

  if (process.argv.includes('--resting')) {
    // the machine goes quiet: the site forgets its address, and a fresh page says the city is resting
    const r = await fetch(BASE + '/api/door', { method: 'POST', headers: { 'content-type': 'application/json', 'x-door-key': KEY }, body: JSON.stringify({ url: 'none' }) });
    check('the door can be closed with the key', r.ok, r.status);
    const d2 = await (await fetch(BASE + '/api/door')).json();
    check('a closed door says resting', d2.resting === true, d2);
    const api = await fetch(BASE + '/api/board?period=season'); check('API says resting (503) while closed', api.status === 503, api.status);
    const prof = await fetch(BASE + '/u/Nobody'); check('a profile link still opens while resting', prof.ok, prof.status);
    for (const view of ['phone', 'desktop']) {
      const p = await openPage(browser, view);
      await waitFor(p, () => !document.getElementById('conn').hidden && /resting/.test(document.getElementById('conn').textContent), 20000);
      check(`${view}: the page says the city is resting`, true);
      await shot(p, `${tag}-${view}-4-resting`);
      check(`${view}: no console errors while resting`, p.errors.length === 0, p.errors.slice(0, 3));
      await p.context().close();
    }
    const back = await fetch(BASE + '/api/door', { method: 'POST', headers: { 'content-type': 'application/json', 'x-door-key': KEY }, body: JSON.stringify({ url: door.url }) });
    check('the door reopens', back.ok);
  }
} catch (e) { check('run finished without a crash', false, String(e && e.stack || e).slice(0, 400)); }
finally { await browser.close(); process.exitCode = summary('report-public.json') ? 1 : 0; }
