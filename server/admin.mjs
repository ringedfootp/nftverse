// The owner's admin page (/admin) and the public prize data (/api/prize).
// The owner key is the first line of KEYS_DIR/admin.txt, which the owner writes; without it the
// admin page stays shut. Nothing here moves money: "record a payout" writes down a payment the
// owner already made by hand, with its transaction id, so the payout history can show it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as store from './store.mjs';
import { KEYS_DIR } from './config.mjs';
import { addApi, json, readBody, PAGES } from './http.mjs';
import { PRIZE, season } from './games.mjs';
import { cityHooks } from './city-room.mjs';

const { one, all, run } = store.raw;
PAGES['/admin'] = 'client/admin.html';
PAGES['/prizes'] = 'client/prizes.html';

function ownerKey() {
  try { const k = fs.readFileSync(path.join(KEYS_DIR, 'admin.txt'), 'utf8').split(/\r?\n/)[0].trim(); return k.length >= 24 ? k : null; } catch { return null; }
}
const fails = new Map();                 // ip -> [times]
function owner(req, res) {
  const key = ownerKey();
  if (!key) { json(res, 503, { error: 'The admin page is shut: no owner key yet. Put one long random line (24+ characters) in admin.txt in the keys folder, then reload.' }); return false; }
  const ip = req.socket.remoteAddress || '';
  const recent = (fails.get(ip) || []).filter(t => Date.now() - t < 10 * 60e3);
  if (recent.length >= 5) { json(res, 429, { error: 'Too many wrong keys. Wait ten minutes.' }); return false; }
  const given = String(req.headers['x-owner-key'] || '');
  const a = crypto.createHash('sha256').update(given).digest(), b = crypto.createHash('sha256').update(key).digest();
  if (!given || !crypto.timingSafeEqual(a, b)) { fails.set(ip, [...recent, Date.now()]); json(res, 401, { error: 'Wrong owner key.' }); return false; }
  return true;
}

// a banned player cannot join the city or a game
const identify = cityHooks.identify;
cityHooks.identify = async (...a) => {
  const who = await identify(...a);
  if (who && store.player(who.verse)?.banned) throw new Error('This Verse ID is banned.');
  return who;
};

const isSolTx = s => /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(s);
const isSolAddr = s => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
const payoutsPublic = () => all(`SELECT y.season, y.rank, y.amount_usdc amount, y.chain, y.tx, y.paid_at, p.tag FROM payouts y LEFT JOIN players p ON p.verse_id = y.verse_id WHERE y.tx IS NOT NULL ORDER BY y.paid_at DESC`);

// ── public: the prize pool page ──
addApi('GET /api/prize', (req, res) => {
  json(res, 200, { prize: PRIZE, season: season(), treasury: store.setting('treasury', ''), payouts: payoutsPublic() });
});

// ── owner only ──
addApi('GET /api/admin/overview', (req, res) => {
  if (!owner(req, res)) return;
  json(res, 200, {
    players: one('SELECT COUNT(*) n FROM players').n,
    banned: all('SELECT tag, verse_id verse FROM players WHERE banned = 1 ORDER BY tag'),
    reports: store.reports(50).map(r => ({ ...r, text: (() => { try { return JSON.parse(r.text); } catch { return { reason: r.text }; } })() })),
    scores: all(`SELECT s.id, s.game, s.points, s.place, s.removed, s.created_at at, s.match_id, p.tag FROM scores s JOIN players p ON p.verse_id = s.verse_id
      WHERE s.mode = 'ranked' ORDER BY s.created_at DESC LIMIT 100`),
    settings: { season_start: store.setting('season_start', 0), treasury: store.setting('treasury', '') },
    season: season(), prize: PRIZE, payouts: payoutsPublic(),
  });
});

addApi('POST /api/admin/score', async (req, res) => {
  if (!owner(req, res)) return;
  const b = await readBody(req);
  const r = run('UPDATE scores SET removed = ? WHERE id = ?', b.undo ? 0 : 1, Number(b.id));
  json(res, r.changes ? 200 : 404, r.changes ? { ok: true } : { error: 'No such score.' });
});

addApi('POST /api/admin/ban', async (req, res) => {
  if (!owner(req, res)) return;
  const b = await readBody(req);
  const p = store.playerByTag(String(b.tag || ''));
  if (!p) return json(res, 404, { error: 'No player with that gamer tag.' });
  run('UPDATE players SET banned = ? WHERE verse_id = ?', b.undo ? 0 : 1, p.verse_id);
  if (!b.undo) for (const room of cityHooks.rooms) for (const c of room.clients) if (c.userData?.verse === p.verse_id) c.leave(4001);
  json(res, 200, { ok: true });
});

addApi('POST /api/admin/settings', async (req, res) => {
  if (!owner(req, res)) return;
  const b = await readBody(req);
  if ('treasury' in b) {
    const t = String(b.treasury || '').trim();
    if (t && !isSolAddr(t)) return json(res, 400, { error: 'That does not look like a Solana address.' });
    store.setSetting('treasury', t);
  }
  if ('season_start' in b) {
    const v = b.season_start ? Date.parse(b.season_start) : 0;
    if (b.season_start && !Number.isFinite(v)) return json(res, 400, { error: 'Give the start as a date and time, like 2027-01-05T15:00:00Z.' });
    store.setSetting('season_start', v || 0);
  }
  json(res, 200, { ok: true, settings: { season_start: store.setting('season_start', 0), treasury: store.setting('treasury', '') }, season: season() });
});

addApi('POST /api/admin/payout', async (req, res) => {
  if (!owner(req, res)) return;
  const b = await readBody(req);
  const p = store.playerByTag(String(b.tag || ''));
  if (!p) return json(res, 404, { error: 'No player with that gamer tag.' });
  const amount = Number(b.amount), rank = Number(b.rank) || 0;
  if (!(amount > 0 && amount <= PRIZE.pool)) return json(res, 400, { error: 'Amount must be between 0 and the pool.' });
  if (!isSolTx(String(b.tx || ''))) return json(res, 400, { error: 'Paste the Solana transaction signature of the payment you sent.' });
  if (b.to && !isSolAddr(String(b.to))) return json(res, 400, { error: 'That payout address does not look like a Solana address.' });
  if (one('SELECT 1 x FROM payouts WHERE tx = ?', b.tx)) return json(res, 409, { error: 'That transaction is already recorded.' });
  run('INSERT INTO payouts (season, verse_id, rank, amount_usdc, chain, to_address, tx, paid_at, note) VALUES (?,?,?,?,?,?,?,?,?)',
    1, p.verse_id, rank, amount, PRIZE.chain, String(b.to || ''), String(b.tx), Date.now(), String(b.note || '').slice(0, 140));
  json(res, 200, { ok: true, payouts: payoutsPublic() });
});
