// Results, XP and the boards. Every number here comes from a real ranked race: nothing is
// seeded, and an empty board says so.
//   Board points: a player's ranked points in the period. Only the first DAILY_COUNTED ranked
//   races per game per UTC day count toward the board (more races still give XP), so the board
//   rewards skill more than hours.
//   Season: from the 'season_start' setting (the owner sets it); until then the board shows
//   the pre-season totals and says "Season 1 starts soon".
import * as store from './store.mjs';
import { byKey } from './collections.mjs';
import { addApi, json } from './http.mjs';
import { award, checkTotals } from './achievements.mjs';

export const DAILY_COUNTED = 15;
export const SEASON_DAYS = 14;
export const PRIZE = { pool: 1000, currency: 'USDC', chain: 'Solana', split: [300, 200, 150, 100, 75, 50, 40, 35, 30, 20] };
const DAY = 86400e3;
const { one, all, run } = store.raw;

export const dayStart = (t = Date.now()) => Math.floor(t / DAY) * DAY;
export const weekStart = (t = Date.now()) => { const d = dayStart(t); const dow = (new Date(d).getUTCDay() + 6) % 7; return d - dow * DAY; };   // Monday 00:00 UTC
export function season() {
  const start = Number(store.setting('season_start')) || 0;
  if (!start) return { live: false, start: 0, end: 0, label: 'Pre-season' };
  return { live: Date.now() >= start, start, end: start + SEASON_DAYS * DAY, label: 'Season 1' };
}

function countedToday(verse, game) {
  return one('SELECT COUNT(*) n FROM scores WHERE verse_id = ? AND game = ? AND mode = ? AND created_at >= ? AND counted = 1', verse, game, 'ranked', dayStart()).n;
}

// Saves a finished match of any game. Each entry: { verse, name, place, ok, points (if counted),
// xp, won, detail (shown on the results screen), extra achievements to award, faction }.
// Practice: XP only. Ranked: points too, if the replay check passed and the daily count allows.
export function recordMatch({ game, mode, startedAt, players, entries, replay }) {
  const now = Date.now();
  const m = run('INSERT INTO matches (game, mode, started_at, ended_at, players, replay) VALUES (?,?,?,?,?,?)', game, mode, Math.round(startedAt || now), now, players, mode === 'ranked' && replay ? JSON.stringify(replay) : null);
  const matchId = Number(m.lastInsertRowid);
  const out = [];
  for (const e of entries) {
    let pts = 0, counted = 0, note = '';
    const got = [];
    if (mode === 'ranked' && e.verse) {
      if (!e.ok) note = 'This game did not pass the server check, so it scores nothing.';
      else if (countedToday(e.verse, game) >= DAILY_COUNTED) note = `You have played ${DAILY_COUNTED} ranked games of this today: this one gives XP, not board points.`;
      else { pts = Math.max(0, Math.round(e.points || 0)); counted = 1; }
      run('INSERT INTO scores (match_id, verse_id, game, mode, points, place, faction, created_at, counted) VALUES (?,?,?,?,?,?,?,?,?)',
        matchId, e.verse, game, mode, pts, e.place || 0, e.faction ?? factionOf(e.verse), now, counted);
      if (pts > 0) got.push(award(e.verse, 'first-ranked'));
    }
    if (e.verse) {
      store.addXp(e.verse, e.xp || 0); store.countGame(e.verse, !!e.won);
      for (const k of e.achievements || []) got.push(award(e.verse, k));
      got.push(...checkTotals(e.verse));
    }
    out.push({ name: e.name, verse: e.verse, place: e.place, detail: e.detail || '', points: pts, xp: e.verse ? (e.xp || 0) : 0, note, left: !!e.left, team: e.team || '', new: got.filter(Boolean).map(x => x.name) });
  }
  return { match: matchId, game, mode, players, results: out };
}

// JPEG Run results -> recordMatch
export function recordRun({ mode, seed, startedAt, racers, results, points }) {
  const replay = { v: 1, seed, racers: results.map(r => ({ verse: r.verse, name: r.name, fin: r.fin, place: r.place, ok: r.ok, flags: r.flags, log: r.log })) };
  const entries = results.map(r => {
    const won = r.place === 1 && racers > 1;
    const xp = (mode === 'ranked' ? 20 : 5) + (r.fin ? (mode === 'ranked' ? 10 : 3) : 0) + (won ? 15 : 0);
    const ach = [];
    if (r.fin) ach.push('first-race');
    if (r.fin && r.fin / 30 < 64) ach.push('speedrun');
    return { verse: r.verse, name: r.name, place: r.place, ok: r.ok, won, xp, points: r.fin ? points(r.fin, r.place) : 0, left: r.left,
      time: r.fin ? +(r.fin / 30).toFixed(2) : null, detail: r.fin ? (r.fin / 30).toFixed(2) + ' s' : (r.left ? 'left' : 'did not finish'), achievements: ach };
  });
  const saved = recordMatch({ game: 'jpeg-run', mode, startedAt, players: racers, entries, replay });
  saved.racers = racers;
  saved.results.forEach((x, i) => { x.time = entries[i].time; });
  return saved;
}

function factionOf(verse) {
  const p = store.player(verse);
  const n = p && p.active_nft ? store.nft(p.active_nft) : null;
  return n ? n.collection : '';
}

export function board(period = 'season', game = null, limit = 100) {
  const s = season();
  const since = period === 'day' ? dayStart() : period === 'week' ? weekStart() : s.start;
  const until = period === 'season' && s.end ? s.end : Date.now() + DAY;
  const rows = all(`SELECT p.verse_id verse, p.tag, p.active_nft, SUM(s.points) points, COUNT(*) races, SUM(s.place = 1) wins
    FROM scores s JOIN players p ON p.verse_id = s.verse_id
    WHERE s.mode = 'ranked' AND s.counted = 1 AND s.removed = 0 AND p.banned = 0 AND s.created_at >= ? AND s.created_at < ? ${game ? 'AND s.game = ?' : ''}
    GROUP BY p.verse_id HAVING points > 0 ORDER BY points DESC, MIN(s.created_at) ASC LIMIT ?`, ...(game ? [since, until, game, limit] : [since, until, limit]));
  return rows.map((r, i) => {
    const n = r.active_nft ? store.nft(r.active_nft) : null;
    const col = n ? byKey[n.collection] : null;
    return { rank: i + 1, verse: r.verse, tag: r.tag, points: r.points, races: r.races, wins: r.wins, nft: n ? n.portrait : '', nftName: n ? n.name : '', collection: col ? col.name : '', color: col ? col.color : '' };
  });
}

// collections: the sum of their players' ranked points (glory only, no prize)
export function collectionBoard(period = 'season', game = null) {
  const s = season();
  const since = period === 'day' ? dayStart() : period === 'week' ? weekStart() : s.start;
  const until = period === 'season' && s.end ? s.end : Date.now() + DAY;
  const rows = all(`SELECT s.faction, SUM(s.points) points, COUNT(DISTINCT s.verse_id) players, COUNT(*) games
    FROM scores s JOIN players p ON p.verse_id = s.verse_id
    WHERE s.mode = 'ranked' AND s.counted = 1 AND s.removed = 0 AND p.banned = 0 AND s.faction != '' AND s.created_at >= ? AND s.created_at < ? ${game ? 'AND s.game = ?' : ''}
    GROUP BY s.faction HAVING points > 0 ORDER BY points DESC`, ...(game ? [since, until, game] : [since, until]));
  return rows.map((r, i) => ({ rank: i + 1, key: r.faction, name: byKey[r.faction]?.name || r.faction, color: byKey[r.faction]?.color || '#a3a2cc', points: r.points, players: r.players, games: r.games }));
}

addApi('GET /api/board', (req, res, url) => {
  const period = ['season', 'week', 'day'].includes(url.searchParams.get('period')) ? url.searchParams.get('period') : 'season';
  const game = ['jpeg-run', 'trait-hunter', 'jpeg-wars'].includes(url.searchParams.get('game')) ? url.searchParams.get('game') : null;
  const type = url.searchParams.get('type') === 'collections' ? 'collections' : 'players';
  json(res, 200, { type, period, game, season: season(), prize: PRIZE, dailyCounted: DAILY_COUNTED, rows: type === 'collections' ? collectionBoard(period, game) : board(period, game) });
});
