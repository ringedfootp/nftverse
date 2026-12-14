// Bitcoin block coin shower: when a real Bitcoin block is found (mempool.space's public live feed),
// coins fall in Genesis Plaza for one minute. Walk over one to pick it up. Signed-in players get
// 2 XP a coin (XP only: coins never touch the prize board), at most 15 coins a block.
// The server places the coins and decides who reached each one first.
import { cityHooks } from './city-room.mjs';
import { MAP } from './city-room.mjs';
import { feetHit, TILE } from '../lib/world.mjs';
import * as store from './store.mjs';
const FIX = !!process.env.NV_FIXTURES;
import { addApi, json } from './http.mjs';

const COINS = 24, LIFE_MS = 60000, REACH = 11, XP_EACH = 2, MAX_EACH = 15;
const PLAZA = MAP.objects.find(o => o.type === 'place' && o.name === 'Genesis Plaza');
let shower = null;          // { height, until, coins: Map(id -> {x, y}), got: Map(verse|session -> n) }
let lastHeight = 0;

export function startShower(height) {
  if (shower && Date.now() < shower.until) return;
  const coins = new Map();
  let id = 0, tries = 0;
  // on tile walk points (where tap-to-walk stops), one coin per tile, so tapping a coin reaches it
  const used = new Set();
  while (coins.size < COINS && tries++ < 800) {
    const tx = Math.floor((PLAZA.x + 16 + Math.random() * (PLAZA.w - 32)) / TILE), ty = Math.floor((PLAZA.y + 16 + Math.random() * (PLAZA.h - 32)) / TILE);
    const x = tx * TILE + 8, y = ty * TILE + 12;
    if (used.has(tx + ',' + ty) || !Number.isFinite(x) || feetHit(MAP, x, y)) continue;
    used.add(tx + ',' + ty);
    coins.set('c' + (++id), { x, y });
  }
  shower = { height, until: Date.now() + LIFE_MS, coins, got: new Map() };
  for (const room of cityHooks.rooms) room.broadcast('shower', showerMsg());
}
const showerMsg = () => shower && Date.now() < shower.until ? { height: shower.height, until: shower.until, coins: [...shower.coins].map(([id, c]) => ({ id, ...c })) } : null;

// a late arrival sees the coins still on the ground
const onJoin = cityHooks.onJoin;
cityHooks.onJoin = (room, client) => { onJoin?.(room, client); const m = showerMsg(); if (m) client.send('shower', m); };

// every accepted step: did it reach a coin?
const onMove = cityHooks.onMove;
cityHooks.onMove = (room, client, p) => {
  onMove?.(room, client, p);
  if (!shower || Date.now() > shower.until || !shower.coins.size) return;
  for (const [id, c] of shower.coins) {
    if (!(Math.hypot(c.x - p.x, c.y - p.y) <= REACH)) continue;
    shower.coins.delete(id);
    const who = p.verse ? 'v' + p.verse : 's' + client.sessionId;
    const n = (shower.got.get(who) || 0) + 1;
    shower.got.set(who, n);
    const xp = p.verse && n <= MAX_EACH ? XP_EACH : 0;
    if (xp) store.addXp(p.verse, xp);
    for (const r of cityHooks.rooms) r.broadcast('coin', { id, by: client.sessionId, name: p.name });
    client.send('coinGot', { n, xp });
    break;
  }
};

// mempool.space live feed of new blocks (public, no key). Reconnects with a growing wait.
function listen(wait = 5000) {
  if (typeof WebSocket === 'undefined') return;
  let ws;
  try { ws = new WebSocket('wss://mempool.space/api/v1/ws'); } catch { return setTimeout(() => listen(Math.min(wait * 2, 300000)), wait); }
  ws.addEventListener('open', () => { wait = 5000; ws.send(JSON.stringify({ action: 'want', data: ['blocks'] })); });
  ws.addEventListener('message', e => {
    try {
      const m = JSON.parse(e.data);
      const h = m.block?.height;
      if (h && h > lastHeight) { const first = !lastHeight; lastHeight = h; if (!first) startShower(h); }
      else if (Array.isArray(m.blocks) && m.blocks.length) lastHeight = Math.max(lastHeight, ...m.blocks.map(b => b.height || 0));
    } catch { /* ignore odd frames */ }
  });
  ws.addEventListener('close', () => setTimeout(() => listen(Math.min(wait * 2, 300000)), wait));
  ws.addEventListener('error', () => { try { ws.close(); } catch { /* closing anyway */ } });
}
if (!FIX) listen();

addApi('GET /api/block', (req, res) => json(res, 200, { height: lastHeight || null, shower: showerMsg() }));
// tests only (saved-answers mode): set a block off by hand
if (FIX) addApi('POST /api/test/block', (req, res) => { startShower(900000 + Math.floor(Math.random() * 1000)); json(res, 200, showerMsg()); });
