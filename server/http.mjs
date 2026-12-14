// Pages, files and the JSON API. Only files on the allow-list are served:
// tools, QA shots, data stores and source art stay private.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, PRODUCT, VERSION, DATA_DIR, KEYS_DIR } from './config.mjs';
import { cityHooks } from './city-room.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.tmj': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
};
export const PAGES = { '/': 'client/index.html', '/board': 'client/board.html', '/gallery': 'client/gallery.html' };
const ALLOW = [
  /^\/client\/[\w.-]+\.(js|mjs|css|html)$/, /^\/lib\/[\w.-]+\.mjs$/, /^\/vendor\/(phaser\.min\.js|colyseus\.js|[\w-]+LICENSE[\w.-]*)$/,
  /^\/assets\/kenney\/[\w-]+\/[\w.-]+\.(png|txt|ogg)$/, /^\/assets\/[\w-]+\/[\w.-]+\.(png|webp|jpg|ogg|mp3|wav)$/, /^\/art\/[\w.-]+\.(png|webp)$/,
  /^\/maps\/[\w-]+\.tmj$/, /^\/fonts\/[\w.-]+\.(ttf|woff2|txt)$/, /^\/data\/col-[\w-]+\.json$/,
  /^\/(VERSION|LICENSE|CREDITS\.md|LICENCES\.md)$/,
];

// API routes are added by later slices through this table: { 'GET /api/x': (req, res, url) => ... }
export const api = {};
export function json(res, code, body, extra = {}) {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(s), ...extra });
  res.end(s);
}
export function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > limit) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

api['GET /api/config'] = (req, res) => json(res, 200, { product: PRODUCT, version: VERSION });
// the race clock is read straight from this machine (not through the public site's relay), so it may be asked cross-site
api['GET /api/time'] = (req, res) => json(res, 200, { now: Date.now() }, { 'Access-Control-Allow-Origin': '*' });
// where the live rooms are. Served from this machine: "right here". The public site answers the same path with this machine's tunnel address.
api['GET /api/door'] = (req, res) => json(res, 200, { url: '' });

// The visitor's address, for rate limits. Behind the public site's relay it arrives as x-nv-ip, trusted only with the door key
// (door-key.txt in the keys folder, KEYS_DIR; the same value as the site's NV_DOOR_KEY secret). Straight through the tunnel it is
// Cloudflare's cf-connecting-ip, trusted only when the connection itself comes from this machine (cloudflared).
let doorKey;
function readDoorKey() {
  if (doorKey === undefined) { try { doorKey = fs.readFileSync(path.join(KEYS_DIR, 'door-key.txt'), 'utf8').split(/\r?\n/)[0].trim(); } catch { doorKey = ''; } if (doorKey.length < 32) doorKey = ''; }
  return doorKey;
}
export function viaDoor(req) {
  const k = readDoorKey(), given = String(req.headers['x-door-key'] || '');
  if (!k || given.length !== k.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(k));
}
export function clientIp(req) {
  const raw = req.socket?.remoteAddress || '';
  if (req.headers['x-nv-ip'] && viaDoor(req)) return 'site:' + String(req.headers['x-nv-ip']).slice(0, 64);
  if (req.headers['cf-connecting-ip'] && /^(::ffff:)?127\.|^::1$/.test(raw)) return 'cf:' + String(req.headers['cf-connecting-ip']).slice(0, 64);
  return raw;
}
api['GET /api/status'] = (req, res) => {
  let online = 0;
  for (const r of cityHooks.rooms) online += r.state.players.size;
  json(res, 200, { product: PRODUCT, version: VERSION, online });
};

export async function makeHandler() {
  return async function handler(req, res) {
    const head = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' };
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400, head); return res.end(); }
    let p;
    try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400, head); return res.end(); }

    const route = api[`${req.method} ${p}`] || matchApi(req.method, p);
    if (route) {
      try { return await route.fn(req, res, url, route.params); }
      catch (e) { console.error('api error', p, e); if (!res.headersSent) return json(res, 500, { error: 'Something went wrong on our side.' }); return; }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, head); return res.end(); }
    if (/^\/portraits\/[0-9a-f]{32}\.png$/.test(p)) return sendFile(req, res, path.join(DATA_DIR, p.slice(1)), p, head);
    let file = PAGES[p];
    if (!file && pageRoutes.some(r => r.re.test(p))) file = pageRoutes.find(r => r.re.test(p)).file;
    if (!file) {
      if (!ALLOW.some(re => re.test(p))) { res.writeHead(404, { ...head, 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
      file = p.slice(1);
    }
    const abs = path.join(ROOT, file);
    if (!abs.startsWith(ROOT + path.sep)) { res.writeHead(403, head); return res.end(); }
    sendFile(req, res, abs, p, head);
  };
}

function sendFile(req, res, abs, p, head) {
    fs.stat(abs, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { ...head, 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
      const ext = path.extname(abs).toLowerCase();
      const type = TYPES[ext] || (/(VERSION|LICENSE)$/.test(abs) ? TYPES['.txt'] : 'application/octet-stream');
      const cache = /^\/portraits\//.test(p) ? 'public, max-age=86400, immutable' : (/\.(png|ttf|woff2|ogg|mp3|wav)$/.test(ext) || /^\/vendor\//.test(p)) ? 'public, max-age=3600' : 'no-cache';
      res.writeHead(200, { ...head, 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': cache });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(abs).pipe(res);
    });
}

// pattern routes: '/u/:tag' style
export const pageRoutes = [];
const patternApi = [];
export function route(method, pattern, fn) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  patternApi.push({ method, re, keys, fn });
}
function matchApi(method, p) {
  for (const r of patternApi) {
    if (r.method !== method) continue;
    const m = r.re.exec(p);
    if (m) return { fn: r.fn, params: Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]])) };
  }
  return null;
}
// let the plain api table use the same call shape
for (const k of Object.keys(api)) { const fn = api[k]; api[k] = { fn }; }
export function addApi(key, fn) { api[key] = { fn }; }
