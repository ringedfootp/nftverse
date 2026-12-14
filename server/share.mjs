// Share cards: /card/<tag>.png is a 1200x630 picture of a player's card (their NFT portrait, tag,
// Verse ID, level, season rank and points, collection), made on the server from real data.
// /u/<tag> gets Open Graph tags pointing at it, so an X link unfurls. "Share on X" only opens X
// with the text filled in: nothing is ever posted for anyone.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as store from './store.mjs';
import { ROOT, DATA_DIR } from './config.mjs';
import { route } from './http.mjs';
import { board, season } from './games.mjs';
import { byKey } from './collections.mjs';
import { SKINS, KENNEY_SKINS } from '../lib/world.mjs';

const FONT = path.join(ROOT, 'fonts', 'PixelifySans.ttf');
const W = 1200, H = 630;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const levelOf = xp => Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;
const cache = new Map();          // tag -> { at, png }

async function text(markup, size, width) {
  const r = await sharp({ text: { text: markup, font: `Pixelify Sans ${size}`, fontfile: FONT, rgba: true, width, wrap: 'word', dpi: 116 } }).png().toBuffer({ resolveWithObject: true });
  return { input: r.data, h: r.info.height };
}

export async function cardPng(p) {
  const hit = cache.get(p.tag);
  if (hit && Date.now() - hit.at < 5 * 60e3) return hit.png;
  const n = p.active_nft ? store.nft(p.active_nft) : null;
  const col = n ? byKey[n.collection] : null;
  const s = season();
  const rows = board('season');
  const me = rows.find(r => r.tag === p.tag);

  const layers = [];
  // portrait: the holder's own NFT (pixel-scaled, never redrawn), else their free character's name
  const box = { x: 80, y: 115, w: 400 };
  layers.push({ input: { create: { width: box.w, height: box.w, channels: 4, background: '#17173d' } }, left: box.x, top: box.y });
  const pic = n && /^\/portraits\/[0-9a-f]{32}\.png$/.test(n.portrait) ? path.join(DATA_DIR, n.portrait.slice(1)) : null;
  if (pic && fs.existsSync(pic)) layers.push({ input: await sharp(pic).resize(384, 384, { kernel: 'nearest', fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(), left: box.x + 8, top: box.y + 8 });
  else {
    // no NFT: their free character, cut from the same sprite sheet the city uses and scaled up whole pixels
    const sk = Number.isInteger(p.skin) && p.skin >= 0 && p.skin < SKINS ? p.skin : 0;
    const src = sk >= KENNEY_SKINS
      ? { file: CHARS_EXTRA, left: 0, top: (sk - KENNEY_SKINS) * 32, size: 32 }
      : { file: CHARS_KENNEY, left: (23 + 1) * 16, top: sk * 3 * 16, size: 16 };
    const big = Math.floor(352 / src.size) * src.size;
    const spr = await sharp(src.file).extract({ left: src.left, top: src.top, width: src.size, height: src.size }).resize(big, big, { kernel: 'nearest' }).png().toBuffer();
    layers.push({ input: spr, left: box.x + (box.w - big) / 2, top: box.y + (box.w - big) / 2 });
  }

  const X = 540, RW = 600;
  const lines = [
    [`<span foreground="#36d6ff">NFTVERSE · Verse ID #${p.verse_id}</span>`, 26, 6],
    [`<span foreground="#ecebff">${esc(p.tag)}</span>`, p.tag.length > 10 ? 54 : 72, 18],
    [`<span foreground="${col ? col.color : '#a3a2cc'}">${esc(n ? (n.name || (col ? col.name : 'Unlisted')) : 'No NFT brought yet')}</span>`, 28, 14],
    [`<span foreground="#ecebff">Level ${levelOf(p.xp)} · ${p.games_won} win${p.games_won === 1 ? '' : 's'} · ${p.games_played} played</span>`, 28, 14],
    [me ? `<span foreground="#ffcf5a">#${me.rank} on the ${s.live ? 'Season 1' : 'pre-season'} board · ${me.points.toLocaleString('en-US')} pts</span>` : `<span foreground="#a3a2cc">No ranked points yet</span>`, 28, 0],
  ];
  // stacked: each line starts below the last one's real height, so wrapped lines never overlap
  const rendered = [];
  for (const [m, size, gap] of lines) rendered.push({ ...(await text(m, size, RW)), gap });
  const total = rendered.reduce((t, r) => t + r.h + r.gap, 0);
  let y = Math.max(40, Math.round(box.y + box.w / 2 - total / 2));
  for (const r of rendered) { layers.push({ input: r.input, left: X, top: y }); y += r.h + r.gap; }
  // top row: our wordmark + the fan-game line (the skyline art fills the bottom edge)
  const mark = await sharp(WORDMARK).resize({ height: 40 }).png().toBuffer({ resolveWithObject: true });
  layers.push({ input: mark.data, left: 80, top: 40 });
  const foot = await text(`<span foreground="#a3a2cc">Independent fan game · walk the city as your NFT</span>`, 20, W - 160 - mark.info.width - 24);
  layers.push({ input: foot.input, left: 80 + mark.info.width + 24, top: 60 - Math.round(foot.h / 2) });

  const base = fs.existsSync(SHARE_BG) ? sharp(SHARE_BG).resize(W, H) : sharp({ create: { width: W, height: H, channels: 4, background: '#0a0a1f' } });
  const png = await base.composite(layers).png({ compressionLevel: 9 }).toBuffer();
  cache.set(p.tag, { at: Date.now(), png });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return png;
}

route('GET', '/card/:file', async (req, res, url, params) => {
  const m = /^([A-Za-z0-9_]{1,32})\.png$/.exec(params.file);
  const p = m ? store.playerByTag(m[1]) : null;
  if (!p || p.banned) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
  const png = await cardPng(p);
  res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'public, max-age=300' });
  res.end(png);
});

// the profile page with its Open Graph tags filled in
const PROFILE = path.join(ROOT, 'client', 'profile.html');
const SHARE_BG = path.join(ROOT, 'assets', 'art', 'share-bg.png');   // ChatGPT art, see art/PROMPTS.md
const WORDMARK = path.join(ROOT, 'assets', 'art', 'wordmark.png');
const CHARS_EXTRA = path.join(ROOT, 'assets', 'art', 'chars-extra.png');
const CHARS_KENNEY = path.join(ROOT, 'assets', 'kenney', 'rpg-urban-pack', 'tilemap_packed.png');
route('GET', '/u/:tag', (req, res, url, params) => {
  const tag = /^[A-Za-z0-9_]{1,32}$/.test(params.tag) ? params.tag : '';
  const p = tag ? store.playerByTag(tag) : null;
  let html = fs.readFileSync(PROFILE, 'utf8');
  if (p && !p.banned) {
    const host = /^[\w.-]+(:\d+)?$/.test(req.headers.host || '') ? req.headers.host : 'localhost';
    const base = process.env.PUBLIC_URL || `http://${host}`;
    const title = `${p.tag} on NFTVERSE`, desc = `Verse ID #${p.verse_id} · level ${levelOf(p.xp)}. An independent fan game: walk the city as your own NFT, play, climb the board.`;
    html = html.replace('<!--OG-->', [
      `<meta property="og:title" content="${esc(title)}">`, `<meta property="og:description" content="${esc(desc)}">`,
      `<meta property="og:image" content="${esc(base + '/card/' + p.tag + '.png')}">`, `<meta property="og:url" content="${esc(base + '/u/' + p.tag)}">`,
      `<meta property="og:type" content="profile">`, `<meta name="twitter:card" content="summary_large_image">`,
      `<meta name="twitter:title" content="${esc(title)}">`, `<meta name="twitter:description" content="${esc(desc)}">`,
      `<meta name="twitter:image" content="${esc(base + '/card/' + p.tag + '.png')}">`,
    ].join('\n'));
  }
  const buf = Buffer.from(html);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : buf);
});
