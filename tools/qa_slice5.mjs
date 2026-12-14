// Slice 5 checks: prize page, owner admin (key, remove a score, ban, settings, record a payout),
// share card + Open Graph tags, the Gallery, the city's district labels and Hall of Fame, the
// Gallery door, and a Bitcoin block coin shower picked up by walking. Desktop 1280x800 + phone
// 430x932, zero console errors, nothing wider than the screen.
// Test data only: its own empty database in .run/, a throwaway owner key in .run/qa-keys.
//   node tools/make_fixtures.mjs && node tools/qa_slice5.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
process.env.NV_BASE = 'http://localhost:5921';
const { ROOT, BASE, ensureServer, stopServer, check, summary, launch, VIEWS, shot, st, waitFor, overflow } = await import('./qa_lib.mjs');
const { testWallets } = await import('./test_keys.mjs');

const DATA = path.join(ROOT, '.run', 'qa-slice5-data'), KEYS = path.join(ROOT, '.run', 'qa-keys');
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(KEYS, { recursive: true });
const OWNER = crypto.randomBytes(24).toString('hex');
fs.writeFileSync(path.join(KEYS, 'admin.txt'), OWNER + '\n');
process.env.NV_DATA = DATA;
const store = await import('../server/store.mjs');
// two players with ranked scores today (test rows), one of them to be banned
const mk = (tag, pts) => { const v = store.createPlayer(tag); store.raw.run("INSERT INTO scores (match_id, verse_id, game, mode, points, place, faction, created_at, counted) VALUES (0, ?, 'jpeg-run', 'ranked', ?, 1, '', ?, 1)", v, pts, Date.now()); store.addXp(v, 120); return v; };
const top = mk('BoardTop', 900); mk('Cheater', 5000);
// BoardTop holds a test NFT (a fixture picture standing in for a portrait), so the share card shows one
fs.mkdirSync(path.join(DATA, 'portraits'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'assets', 'fixtures', 'a.png'), path.join(DATA, 'portraits', 'a'.repeat(32) + '.png'));
store.setActiveNft(top, store.saveNft(top, { chain: 'ethereum', address: '0x' + '1'.repeat(40), collection: 'nouns', token: '101', name: 'Noun 101', portrait: '/portraits/' + 'a'.repeat(32) + '.png' }).id);
await ensureServer({ PORT: '5921', NV_FIXTURES: 'tools/fixtures', NV_DATA: DATA, KEYS_DIR: KEYS });
const browser = await launch(true);
const W1 = testWallets(1);
const owner = (p, body) => fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-owner-key': OWNER }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ http: r.status, ...(await r.json()) }));

async function page(view, url = '/', w) {
  const ctx = await browser.newContext({ ...VIEWS[view] });
  if (w) await ctx.exposeFunction('__btcSign', m => w.bitcoin.sign(m));
  const p = await ctx.newPage();
  p.errors = [];
  p.on('console', m => { if (m.type() === 'error') p.errors.push(m.text() + ' ' + ((m.location() || {}).url || '')); });
  p.on('pageerror', e => p.errors.push(String(e)));
  await p.goto(BASE + url, { waitUntil: 'load' });
  return p;
}

try {
  // ── admin: wrong key, then the owner's ──
  const AD = await page('desktop', '/admin');
  await AD.fill('#ownerKey', 'not-the-key'); await AD.press('#ownerKey', 'Enter');
  await AD.waitForSelector('#adminMsg');
  check('admin: a wrong key is refused', /Wrong owner key/.test(await AD.textContent('#adminMsg')));
  await AD.fill('#ownerKey', OWNER); await AD.press('#ownerKey', 'Enter');
  await AD.waitForSelector('#scores');
  const scoresTxt = await AD.textContent('#scores');
  check('admin: the owner sees recent ranked scores', /Cheater/.test(scoresTxt) && /BoardTop/.test(scoresTxt));
  await shot(AD, 's5-desktop-1-admin');
  // remove Cheater's score from the page
  await AD.locator('#scores tr', { hasText: 'Cheater' }).locator('button', { hasText: 'Remove' }).click();
  await AD.waitForSelector('#scores tr.removed');
  const board = await (await fetch(BASE + '/api/board?period=day')).json();
  check('admin: a removed score leaves the board', board.rows.length === 1 && board.rows[0].tag === 'BoardTop', board.rows.map(r => r.tag));
  const ban = await owner('/api/admin/ban', { tag: 'Cheater' });
  const prof = await fetch(BASE + '/api/profile/Cheater');
  check('admin: a banned player has no public profile', ban.http === 200 && prof.status === 404);
  const bad = await owner('/api/admin/settings', { treasury: 'not-an-address' });
  check('admin: a bad treasury address is refused', bad.http === 400);
  const treasury = W1.solana.address;
  const set = await owner('/api/admin/settings', { treasury });
  check('admin: the treasury address saves', set.http === 200 && set.settings.treasury === treasury);
  const nopay = await owner('/api/admin/payout', { tag: 'BoardTop', rank: 1, amount: 300, tx: 'nope' });
  check('admin: a payout without a real-looking transaction is refused', nopay.http === 400);
  const unauth = await fetch(BASE + '/api/admin/overview');
  check('admin: the API is shut without the key', unauth.status === 401);
  await AD.close();

  // ── prize page ──
  const PR = await page('phone', '/prizes');
  await PR.waitForSelector('.prize h1');
  const prTxt = await PR.textContent('main');
  check('prizes: banner, "Season 1 starts soon", rules', /\$1,000 USDC prize pool for the top players/.test(prTxt) && /Season 1 starts soon/.test(prTxt) && /Rules/.test(prTxt));
  check('prizes: the treasury address shows once the owner sets it', /solscan\.io\/account\//.test(await PR.innerHTML('main')));
  check('prizes: no payouts yet says so plainly', /No payouts yet/.test(prTxt));
  check('prizes: nothing wider than the screen', !(await overflow(PR)));
  await shot(PR, 's5-phone-1-prizes');
  await PR.setViewportSize({ width: 1280, height: 800 }); await shot(PR, 's5-desktop-2-prizes');
  check('prizes: no console errors', PR.errors.length === 0, PR.errors);
  await PR.close();

  // ── share card + Open Graph ──
  const card = await fetch(BASE + '/card/BoardTop.png');
  const png = Buffer.from(await card.arrayBuffer());
  fs.writeFileSync(path.join(ROOT, 'qa', 'shots', 's5-share-card.png'), png);
  check('share card: a 1200x630 PNG', card.status === 200 && png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630);
  const html = await (await fetch(BASE + '/u/BoardTop')).text();
  check('profile page carries Open Graph + X card tags for the share card', /og:image" content="[^"]+\/card\/BoardTop\.png"/.test(html) && /twitter:card" content="summary_large_image"/.test(html));
  check('a banned player has no share card', (await fetch(BASE + '/card/Cheater.png')).status === 404);

  // ── gallery ──
  const GA = await page('phone', '/gallery');
  await GA.waitForSelector('.colcard');
  const ga = await GA.evaluate(() => [...document.querySelectorAll('.colcard')].map(c => ({ name: c.querySelector('h3').textContent, cc0: c.classList.contains('cc0'), imgs: c.querySelectorAll('img').length })));
  check('gallery: every collection is listed', ga.length >= 10, ga.map(g => g.name));
  check('gallery: pictures only on CC0 collections', ga.every(g => g.cc0 || g.imgs === 0) && ga.some(g => g.cc0 && g.imgs > 0), ga.filter(g => g.imgs));
  check('gallery: players are listed', /BoardTop/.test(await GA.textContent('.people')));
  check('gallery: nothing wider than the screen', !(await overflow(GA)));
  await shot(GA, 's5-phone-2-gallery');
  await GA.setViewportSize({ width: 1280, height: 800 }); await shot(GA, 's5-desktop-3-gallery');
  check('gallery: no console errors', GA.errors.length === 0, GA.errors);
  await GA.close();

  // ── the city: district labels, Hall of Fame, Gallery door, coin shower ──
  for (const view of ['desktop', 'phone']) {
    const C = await page(view, '/', view === 'desktop' ? W1 : null);
    await waitFor(C, () => window.__NV && window.__NV.state().ready && window.__NV.state().online !== null);
    if (view === 'desktop') {
      await C.evaluate(async address => {
        const post = (u, b, t) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(b) }).then(r => r.json());
        const n = await post('/api/auth/nonce', { chain: 'bitcoin', address });
        const v = await post('/api/auth/verify', { chain: 'bitcoin', address, nonce: n.nonce, signature: await window.__btcSign(n.message) });
        if (v.needsTag) await post('/api/auth/register', { tag: 'CoinWalker', skin: 2 }, v.token);
        localStorage.setItem('nv.session', v.token);
      }, W1.bitcoin.address);
      await C.reload({ waitUntil: 'load' });
      await waitFor(C, () => window.__NV && window.__NV.state().ready && window.NV.player);
    }
    await C.evaluate(() => window.__NV.play()); await waitFor(C, () => window.__NV.state().mode === 'play');
    await waitFor(C, () => window.NV.scene.labels && window.NV.scene.labels.size >= 11, null, 10000);
    const lab = await C.evaluate(() => [...window.NV.scene.labels.values()].map(t => t.text));
    check(`${view}: Collection District plots show live counts in words`, lab.filter(t => /holders? · \d+ here/.test(t)).length === 10, lab.slice(0, 3));
    check(`${view}: the Hall of Fame shows the real top of the board`, lab.some(t => /Hall of Fame/.test(t) && /#1 BoardTop/.test(t)), lab.find(t => /Hall/.test(t)));
    if (view === 'desktop') {
      const xp0 = await C.evaluate(() => window.NV.player.xp);
      const sh = await (await fetch(BASE + '/api/test/block', { method: 'POST' })).json();
      await waitFor(C, () => window.NV.scene.coins.size === 24, null, 5000);
      check('coin shower: a Bitcoin block drops 24 coins in the plaza', true);
      const tl = await C.evaluate(() => (window.__toastLog || []).filter(t => /Bitcoin block [\d,]+ was just found/.test(t)));
      check('coin shower: the toast names the block, once (one city connection)', tl.length === 1, tl);
      await C.waitForTimeout(1300);
      const me = (await st(C)).me;
      const near = sh.coins.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
      await C.evaluate(([x, y]) => window.__NV.walkTo(x, y), [near.x, near.y]);
      await waitFor(C, id => !window.NV.scene.coins.has(id), near.id, 15000);
      await C.waitForTimeout(400);
      const toast = await C.textContent('#toast');
      check('coin shower: walking over a coin picks it up (+2 XP for a signed-in player)', /Coin! \+2 XP/.test(toast), toast);
      const prof2 = await (await fetch(BASE + '/api/profile/CoinWalker')).json();
      check('coin shower: the XP is saved on the server (2 per coin, every coin walked over)', prof2.player.xp > xp0 && (prof2.player.xp - xp0) % 2 === 0 && prof2.player.xp - xp0 <= 30, [xp0, prof2.player.xp]);
      await shot(C, 's5-desktop-4-coin-shower');
      await C.evaluate(() => window.__NV.walkTo(808, 136));
      await C.waitForSelector('#card:not([hidden])', { timeout: 25000 });
      const door = await C.textContent('#card');
      check('the NFT Gallery door offers the gallery and prize pages', /NFT Gallery/.test(door) && /Open the gallery/.test(door), door.trim().slice(0, 80));
      await shot(C, 's5-desktop-5-gallery-door');
      await C.evaluate(() => window.__NV.walkTo(780, 330));
      await C.waitForTimeout(2500);
      await shot(C, 's5-desktop-6-district');
    } else {
      await C.evaluate(() => window.__NV.walkTo(130, 600));
      await C.waitForTimeout(4000);
      await shot(C, 's5-phone-3-hall-of-fame');
    }
    check(`${view}: no console errors`, C.errors.length === 0, C.errors.slice(0, 3));
    check(`${view}: nothing wider than the screen`, !(await overflow(C)));
    await C.close();
  }
} catch (e) {
  check('run finished without a crash', false, String(e.stack || e).slice(0, 600));
} finally {
  await browser.close();
  var failed = summary('report-slice5.json');
  stopServer();
}
process.exit(failed ? 1 : 0);
