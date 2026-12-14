// v0.7.0 art checks: our ChatGPT art is served and shown. The logo on the city and every page,
// tab icons, link preview tags, the Arcade cabinet, the 4 new free characters (picker + walking
// in the city), and the share card on the skyline background. Desktop 1280x800 + phone 430x932,
// zero console errors, nothing wider than the screen. Own empty database in .run/.
//   node tools/make_fixtures.mjs && node tools/qa_art.mjs
import fs from 'node:fs';
import path from 'node:path';
process.env.NV_BASE = 'http://localhost:5921';
const { ROOT, BASE, ensureServer, stopServer, check, summary, launch, VIEWS, shot, waitFor, overflow } = await import('./qa_lib.mjs');

const DATA = path.join(ROOT, '.run', 'qa-art-data');
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
process.env.NV_DATA = DATA;
const store = await import('../server/store.mjs');
const v = store.createPlayer('PixelPal'); store.setSkin(v, 8); store.addXp(v, 60);
await ensureServer({ PORT: '5921', NV_FIXTURES: 'tools/fixtures', NV_DATA: DATA });
const browser = await launch(true);

async function page(view, url = '/') {
  const ctx = await browser.newContext({ ...VIEWS[view] });
  const p = await ctx.newPage(); p.errors = [];
  p.on('console', m => { if (m.type() === 'error') p.errors.push(m.text() + ' ' + ((m.location() || {}).url || '')); });
  p.on('pageerror', e => p.errors.push(String(e)));
  await p.goto(BASE + url, { waitUntil: 'load' });
  return p;
}
const loaded = (p, sel) => p.evaluate(s => [...document.querySelectorAll(s)].map(i => i.complete && i.naturalWidth > 0), sel);

try {
  // every art file is served
  for (const f of ['wordmark.png', 'icon-32.png', 'icon-192.png', 'apple-touch-icon.png', 'og.jpg', 'cabinet.png', 'chars-extra.png', 'share-bg.png']) {
    const r = await fetch(BASE + '/assets/art/' + f);
    check(`served: /assets/art/${f}`, r.ok && /image\//.test(r.headers.get('content-type') || ''), r.status);
  }

  for (const view of ['desktop', 'phone']) {
    const P = await page(view);
    await waitFor(P, () => window.__NV && window.__NV.state().ready && window.__NV.state().online !== null);
    check(`${view}: the logo is our wordmark and it loads`, (await loaded(P, '.brand img')).every(Boolean) && (await P.getAttribute('.brand img', 'alt')) === 'NFTVERSE');
    const head = await P.evaluate(() => ({ icons: [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')].length, og: document.querySelector('meta[property="og:image"]')?.content, tw: document.querySelector('meta[name="twitter:card"]')?.content }));
    check(`${view}: tab icons and link preview tags`, head.icons === 3 && /\/assets\/art\/og\.jpg$/.test(head.og) && head.tw === 'summary_large_image', head);

    // picker: 10 characters, the new ones from our sheet
    await P.click('#playBtn'); await P.waitForSelector('#picker:not([hidden])');
    const skins = await P.evaluate(() => [...document.querySelectorAll('#skins .skin .sprite')].map(d => getComputedStyle(d).backgroundImage));
    check(`${view}: the picker offers 10 characters, 4 of them new`, skins.length === 10 && skins.slice(6).every(b => /chars-extra\.png/.test(b)) && skins.slice(0, 6).every(b => /tilemap_packed\.png/.test(b)), skins.length);
    await shot(P, `art-${view}-1-picker`);
    await P.click('#skins .skin:nth-child(9)'); await P.click('#goBtn');
    await waitFor(P, () => window.__NV.state().mode === 'play');
    const me = await P.evaluate(() => { const s = window.NV.scene, v = s.views.get(s.meId); return { tex: v.spr.texture.key, frame: Number(v.spr.frame.name), w: v.spr.width, skin: v.p.skin }; });
    check(`${view}: a new character walks the city from our sheet`, me.tex === 'chars2' && me.skin === 8 && me.w === 32, me);
    const from = await P.evaluate(() => { const s = window.NV.scene, v = s.views.get(s.meId); return [v.x, v.y]; });
    await P.evaluate(([x, y]) => window.__NV.walkTo(x + 96, y), from);
    const walking = await P.waitForFunction(() => { const s = window.NV.scene, v = s.views.get(s.meId); return v.spr.anims.isPlaying && { playing: true, key: v.spr.anims.currentAnim?.key, tex: v.spr.texture.key }; }, null, { timeout: 4000, polling: 30 }).then(h => h.jsonValue(), () => ({ playing: false }));
    check(`${view}: it has a walk (frames from our sheet)`, walking.playing && /^w8[0-3]$/.test(walking.key) && walking.tex === 'chars2', walking);
    await P.waitForTimeout(1600);
    await shot(P, `art-${view}-2-new-character`);

    // the Arcade sheet shows the cabinet
    await P.evaluate(() => window.NV.arcade.open());
    await P.waitForSelector('#arcade:not([hidden])');
    check(`${view}: the Arcade sheet shows our cabinet`, (await loaded(P, '.arcadehead img')).every(Boolean));
    await shot(P, `art-${view}-3-arcade`);
    check(`${view}: nothing wider than the screen`, !(await overflow(P)));
    check(`${view}: no console errors (city)`, P.errors.length === 0, P.errors.slice(0, 3));

    // the plain pages carry the wordmark and icons
    for (const url of ['/board', '/prizes', '/gallery', '/u/PixelPal']) {
      const Q = await page(view, url);
      await Q.waitForTimeout(600);
      const ok = (await loaded(Q, '.brand img')).every(Boolean) && (await Q.evaluate(() => document.querySelectorAll('link[rel~="icon"]').length)) === 2;
      check(`${view}: ${url} has the wordmark and icons`, ok);
      if (url === '/u/PixelPal') {
        const bg = await Q.evaluate(() => getComputedStyle(document.querySelector('.avatar .sprite')).backgroundImage);
        check(`${view}: a profile shows the new character`, /chars-extra\.png/.test(bg), bg);
        await shot(Q, `art-${view}-4-profile`);
      }
      check(`${view}: ${url} has no console errors`, Q.errors.length === 0, Q.errors.slice(0, 3));
      await Q.context().close();
    }
    await P.context().close();
  }

  // share card on the skyline background
  const r = await fetch(BASE + '/card/PixelPal.png');
  const png = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(path.join(ROOT, 'qa', 'shots', 'art-share-card.png'), png);
  check('share card: 1200x630 PNG on our background', r.ok && png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630 && png.length > 100000, png.length);
} catch (e) {
  check('run finished without a crash', false, String(e && e.stack || e));
} finally {
  await browser.close(); stopServer();
}
summary('art');
