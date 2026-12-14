// Friends, invites, reports, where people are, and the "first steps" achievement.
// Where someone is, is said in words ("In the city", "In a ranked game", "Offline"): no dots.
import * as store from './store.mjs';
import { addApi, json, readBody } from './http.mjs';
import { auth } from './accounts.mjs';
import { cityHooks } from './city-room.mjs';
import { inRanked } from './ranked-lock.mjs';
import { award } from './achievements.mjs';
import { cleanText } from './chat.mjs';

const { one, all, run } = store.raw;
const GAMES = { run: 'JPEG Run', trait: 'Trait Hunter', wars: 'JPEG Wars' };

// first steps: arriving anywhere as your own NFT
const identify = cityHooks.identify;
cityHooks.identify = async (...a) => { const who = await identify(...a); if (who && (who.nft || who.label)) award(who.verse, 'first-steps'); return who; };

function cityClientsOf(verse) {
  const out = [];
  for (const room of cityHooks.rooms) for (const c of room.clients) if (c.userData && !c.userData.spectator && c.userData.verse === verse) out.push(c);
  return out;
}
export function whereIs(verse) {
  if (inRanked.has(verse)) return 'In a ranked game';
  return cityClientsOf(verse).length ? 'In the city' : 'Offline';
}
function tell(verse, type, msg) { for (const c of cityClientsOf(verse)) c.send(type, msg); }

function nftOf(p) { const n = p.active_nft ? store.nft(p.active_nft) : null; return n ? n.portrait : ''; }
const needPlayer = (req, res) => { const a = auth(req); if (!a || !a.player) { json(res, 401, { error: 'Sign in with your wallet first.' }); return null; } return a.player; };

// ── friends ──
addApi('GET /api/friends', (req, res) => {
  const me = needPlayer(req, res); if (!me) return;
  const rows = all(`SELECT f.a, f.b, f.status, p.verse_id verse, p.tag, p.active_nft FROM friends f JOIN players p ON p.verse_id = (CASE WHEN f.a = ? THEN f.b ELSE f.a END)
    WHERE (f.a = ? OR f.b = ?) AND p.banned = 0 ORDER BY p.tag COLLATE NOCASE`, me.verse_id, me.verse_id, me.verse_id);
  json(res, 200, { friends: rows.map(r => ({
    verse: r.verse, tag: r.tag, nft: nftOf(r),
    status: r.status === 'friends' ? 'friends' : (r.a === me.verse_id ? 'sent' : 'incoming'),
    where: r.status === 'friends' ? whereIs(r.verse) : '',
  })) });
});

addApi('POST /api/friends/add', async (req, res) => {
  const me = needPlayer(req, res); if (!me) return;
  const b = await readBody(req);
  const them = store.playerByTag(String(b.tag || ''));
  if (!them || them.banned) return json(res, 404, { error: 'No player with that gamer tag.' });
  if (them.verse_id === me.verse_id) return json(res, 400, { error: 'That is you.' });
  const mine = one('SELECT * FROM friends WHERE a = ? AND b = ?', me.verse_id, them.verse_id);
  const theirs = one('SELECT * FROM friends WHERE a = ? AND b = ?', them.verse_id, me.verse_id);
  if ((mine && mine.status === 'friends') || (theirs && theirs.status === 'friends')) return json(res, 200, { status: 'friends' });
  if (theirs) {                                  // they asked first: now you are friends
    run("UPDATE friends SET status = 'friends' WHERE a = ? AND b = ?", them.verse_id, me.verse_id);
    award(me.verse_id, 'friend'); award(them.verse_id, 'friend');
    tell(them.verse_id, 'friend', { text: `${me.tag} is now your friend.` });
    return json(res, 200, { status: 'friends' });
  }
  if (!mine) run("INSERT INTO friends (a, b, status, created_at) VALUES (?, ?, 'pending', ?)", me.verse_id, them.verse_id, Date.now());
  tell(them.verse_id, 'friend', { text: `${me.tag} wants to be friends. Open their card to accept.`, from: me.tag });
  json(res, 200, { status: 'sent' });
});

addApi('POST /api/friends/remove', async (req, res) => {
  const me = needPlayer(req, res); if (!me) return;
  const b = await readBody(req);
  const them = store.playerByTag(String(b.tag || ''));
  if (them) run('DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)', me.verse_id, them.verse_id, them.verse_id, me.verse_id);
  json(res, 200, { status: 'none' });
});

// ── invites: you made a private game room; this tells the other player where it is ──
const lastInvite = new Map();
addApi('POST /api/invite', async (req, res) => {
  const me = needPlayer(req, res); if (!me) return;
  const b = await readBody(req);
  if (Date.now() - (lastInvite.get(me.verse_id) || 0) < 4000) return json(res, 429, { error: 'One invite every few seconds.' });
  const them = store.playerByTag(String(b.tag || ''));
  if (!them || them.banned) return json(res, 404, { error: 'No player with that gamer tag.' });
  if (!GAMES[b.game] || typeof b.roomId !== 'string' || !/^[\w-]{4,40}$/.test(b.roomId)) return json(res, 400, { error: 'Bad invite.' });
  if (!cityClientsOf(them.verse_id).length) return json(res, 409, { error: `${them.tag} is not in the city right now.` });
  lastInvite.set(me.verse_id, Date.now());
  tell(them.verse_id, 'invite', { from: me.tag, game: b.game, gameName: GAMES[b.game], roomId: b.roomId });
  json(res, 200, { ok: true });
});

// ── reports: kept for the owner's admin page with the reported player's recent chat ──
const reportsBy = new Map();
addApi('POST /api/report', async (req, res) => {
  const a = auth(req);
  const b = await readBody(req);
  const name = String(b.name || '').slice(0, 40);
  if (!name) return json(res, 400, { error: 'Who are you reporting?' });
  const key = a?.player ? 'v' + a.player.verse_id : 'ip' + req.socket.remoteAddress;
  const times = (reportsBy.get(key) || []).filter(t => Date.now() - t < 3600e3);
  if (times.length >= 5) return json(res, 429, { error: 'You have sent a lot of reports this hour. Thank you, we have them.' });
  reportsBy.set(key, [...times, Date.now()]);
  const lines = [];
  for (const room of cityHooks.rooms) for (const l of room.history) if (l.name === name) lines.push(l.text);
  const about = store.playerByTag(name);
  store.addReport({ byVerse: a?.player?.verse_id || 0, byName: a?.player?.tag || 'guest', aboutName: name, aboutVerse: about?.verse_id || 0, text: JSON.stringify({ reason: cleanText(String(b.reason || '')).slice(0, 140), recent: lines.slice(-5) }) });
  json(res, 200, { ok: true });
});

// presence for a profile page or card
addApi('GET /api/where', (req, res, url) => {
  const p = store.playerByTag(url.searchParams.get('tag') || '');
  json(res, 200, { where: p ? whereIs(p.verse_id) : 'Offline' });
});
