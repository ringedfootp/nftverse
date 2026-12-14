// Achievements: earned once each, from real play only. The list is public (/api/achievements).
import * as store from './store.mjs';
import { addApi, json } from './http.mjs';
const levelOf = xp => Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;   // same formula as accounts.mjs

export const ACHIEVEMENTS = [
  { key: 'first-steps', name: 'First steps', how: 'Walk into the city as your own NFT.' },
  { key: 'first-race', name: 'Off the line', how: 'Finish a JPEG Run.' },
  { key: 'first-ranked', name: 'On the board', how: 'Score points in a ranked game.' },
  { key: 'first-win', name: 'Winner', how: 'Win a ranked game against another player.' },
  { key: 'hat-trick', name: 'Hat trick', how: 'Win 3 ranked games.' },
  { key: 'speedrun', name: 'Speedrunner', how: 'Finish JPEG Run in under 64 seconds.' },
  { key: 'sharp-eye', name: 'Sharp eye', how: 'Get 10 out of 10 in Trait Hunter.' },
  { key: 'last-standing', name: 'Last one standing', how: 'Be the last player alive in JPEG Wars.' },
  { key: 'team-win', name: 'For the collection', how: 'Win JPEG Wars with your collection\'s team.' },
  { key: 'friend', name: 'Plus one', how: 'Make a friend in the city.' },
  { key: 'level-5', name: 'Regular', how: 'Reach level 5.' },
];
const KEYS = new Set(ACHIEVEMENTS.map(a => a.key));
const { run, one } = store.raw;

// returns the achievement if it is new for this player, else null
export function award(verse, key) {
  if (!verse || !KEYS.has(key)) return null;
  const r = run('INSERT OR IGNORE INTO achievements (verse_id, key, at) VALUES (?, ?, ?)', verse, key, Date.now());
  return r.changes ? ACHIEVEMENTS.find(a => a.key === key) : null;
}
export function has(verse, key) { return !!one('SELECT 1 x FROM achievements WHERE verse_id = ? AND key = ?', verse, key); }

// after a game: the ones that depend on totals
export function checkTotals(verse) {
  const out = [];
  const p = store.player(verse);
  if (!p) return out;
  if (levelOf(p.xp) >= 5) out.push(award(verse, 'level-5'));
  const wins = one("SELECT COUNT(*) n FROM scores WHERE verse_id = ? AND mode = 'ranked' AND place = 1 AND removed = 0 AND match_id IN (SELECT id FROM matches WHERE players > 1)", verse).n;
  if (wins >= 1) out.push(award(verse, 'first-win'));
  if (wins >= 3) out.push(award(verse, 'hat-trick'));
  return out.filter(Boolean);
}

addApi('GET /api/achievements', (req, res) => json(res, 200, { list: ACHIEVEMENTS }));
