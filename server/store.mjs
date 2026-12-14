// The data store. Local: Node's built-in SQLite file in .data/ (git-ignored).
// Hosted later: the same functions over Supabase Postgres; nothing else in the server
// touches SQL, so swapping the store is one file.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from './config.mjs';

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(process.env.NV_DB || path.join(DATA_DIR, 'nftverse.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS players (
  verse_id INTEGER PRIMARY KEY AUTOINCREMENT,
  tag TEXT NOT NULL UNIQUE COLLATE NOCASE,
  skin INTEGER NOT NULL DEFAULT 0,
  xp INTEGER NOT NULL DEFAULT 0,
  games_played INTEGER NOT NULL DEFAULT 0,
  games_won INTEGER NOT NULL DEFAULT 0,
  active_nft INTEGER,
  banned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wallets (
  chain TEXT NOT NULL, address TEXT NOT NULL, verse_id INTEGER, linked_at INTEGER NOT NULL,
  PRIMARY KEY (chain, address)
);
CREATE TABLE IF NOT EXISTS nonces (nonce TEXT PRIMARY KEY, chain TEXT, address TEXT, message TEXT, created_at INTEGER, used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, verse_id INTEGER, chain TEXT, address TEXT, created_at INTEGER, expires_at INTEGER);
CREATE TABLE IF NOT EXISTS nfts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, verse_id INTEGER NOT NULL, chain TEXT NOT NULL, address TEXT NOT NULL,
  collection TEXT NOT NULL, token TEXT NOT NULL, name TEXT, number TEXT, image TEXT, portrait TEXT,
  traits TEXT, verified_at INTEGER, UNIQUE (verse_id, chain, collection, token)
);
CREATE TABLE IF NOT EXISTS matches (id INTEGER PRIMARY KEY AUTOINCREMENT, game TEXT, mode TEXT, started_at INTEGER, ended_at INTEGER, players INTEGER, replay TEXT);
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT, match_id INTEGER, verse_id INTEGER, game TEXT, mode TEXT, points INTEGER,
  place INTEGER, faction TEXT, created_at INTEGER, removed INTEGER DEFAULT 0, removed_reason TEXT
);
CREATE INDEX IF NOT EXISTS scores_at ON scores (created_at);
CREATE TABLE IF NOT EXISTS friends (a INTEGER, b INTEGER, status TEXT, created_at INTEGER, PRIMARY KEY (a, b));
CREATE TABLE IF NOT EXISTS achievements (verse_id INTEGER, key TEXT, at INTEGER, PRIMARY KEY (verse_id, key));
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, by_verse INTEGER, by_name TEXT, about_name TEXT, about_verse INTEGER, text TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS payouts (id INTEGER PRIMARY KEY AUTOINCREMENT, season INTEGER, verse_id INTEGER, rank INTEGER, amount_usdc REAL, chain TEXT, to_address TEXT, tx TEXT, paid_at INTEGER, note TEXT);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`);

// columns added after the first release of a table
for (const sql of ['ALTER TABLE scores ADD COLUMN counted INTEGER DEFAULT 0']) { try { db.exec(sql); } catch { /* already there */ } }
db.exec('CREATE INDEX IF NOT EXISTS scores_board ON scores (mode, counted, created_at)');

const now = () => Date.now();
const one = (sql, ...a) => db.prepare(sql).get(...a) || null;
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
export const raw = { one, all, run, db };

// ── nonces and sessions ──
export function newNonce(chain, address, message, nonce) {
  run('INSERT INTO nonces (nonce, chain, address, message, created_at) VALUES (?, ?, ?, ?, ?)', nonce, chain, address, message, now());
  run('DELETE FROM nonces WHERE created_at < ?', now() - 15 * 60 * 1000);
}
export function useNonce(nonce) {
  const n = one('SELECT * FROM nonces WHERE nonce = ?', nonce);
  if (!n || n.used || now() - n.created_at > 10 * 60 * 1000) return null;
  run('UPDATE nonces SET used = 1 WHERE nonce = ?', nonce);
  return n;
}
export function newSession(verseId, chain, address) {
  const token = crypto.randomBytes(32).toString('base64url');
  run('INSERT INTO sessions (token, verse_id, chain, address, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', token, verseId, chain, address, now(), now() + 30 * 24 * 3600 * 1000);
  return token;
}
export function session(token) {
  if (typeof token !== 'string' || token.length < 20) return null;
  const s = one('SELECT * FROM sessions WHERE token = ?', token);
  if (!s || s.expires_at < now()) return null;
  return s;
}
export function attachSession(token, verseId) { run('UPDATE sessions SET verse_id = ? WHERE token = ?', verseId, token); }
export function endSession(token) { run('DELETE FROM sessions WHERE token = ?', token); }

// ── wallets and players ──
export function walletOwner(chain, address) { return one('SELECT * FROM wallets WHERE chain = ? AND address = ?', chain, address); }
export function linkWallet(chain, address, verseId) {
  run('INSERT INTO wallets (chain, address, verse_id, linked_at) VALUES (?, ?, ?, ?) ON CONFLICT(chain, address) DO UPDATE SET verse_id = excluded.verse_id', chain, address, verseId, now());
}
export function walletsOf(verseId) { return all('SELECT chain, address, linked_at FROM wallets WHERE verse_id = ? ORDER BY linked_at', verseId); }
export function tagTaken(tag) { return !!one('SELECT 1 FROM players WHERE tag = ?', tag); }
export function createPlayer(tag, skin = 0) {
  const r = run('INSERT INTO players (tag, skin, created_at) VALUES (?, ?, ?)', tag, skin, now());
  return Number(r.lastInsertRowid);
}
export function player(verseId) { return one('SELECT * FROM players WHERE verse_id = ?', verseId); }
export function playerByTag(tag) { return one('SELECT * FROM players WHERE tag = ?', tag); }
export function setSkin(verseId, skin) { run('UPDATE players SET skin = ? WHERE verse_id = ?', skin, verseId); }
export function addXp(verseId, xp) { run('UPDATE players SET xp = xp + ? WHERE verse_id = ?', xp, verseId); }
export function countGame(verseId, won) { run('UPDATE players SET games_played = games_played + 1, games_won = games_won + ? WHERE verse_id = ?', won ? 1 : 0, verseId); }
export function setBanned(verseId, banned) { run('UPDATE players SET banned = ? WHERE verse_id = ?', banned ? 1 : 0, verseId); }

// ── NFTs ──
export function saveNft(verseId, n) {
  run(`INSERT INTO nfts (verse_id, chain, address, collection, token, name, number, image, portrait, traits, verified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(verse_id, chain, collection, token) DO UPDATE SET address = excluded.address, name = excluded.name, number = excluded.number, image = excluded.image, portrait = excluded.portrait, traits = excluded.traits, verified_at = excluded.verified_at`,
  verseId, n.chain, n.address, n.collection, n.token, n.name || '', n.number == null ? '' : String(n.number), n.image || '', n.portrait || '', JSON.stringify(n.traits || []), now());
  return one('SELECT * FROM nfts WHERE verse_id = ? AND chain = ? AND collection = ? AND token = ?', verseId, n.chain, n.collection, n.token);
}
export function nftsOf(verseId) { return all('SELECT * FROM nfts WHERE verse_id = ? ORDER BY verified_at DESC', verseId); }
export function nft(id) { return one('SELECT * FROM nfts WHERE id = ?', id); }
export function setActiveNft(verseId, nftId) { run('UPDATE players SET active_nft = ? WHERE verse_id = ?', nftId, verseId); }

// ── reports ──
export function addReport(r) { run('INSERT INTO reports (by_verse, by_name, about_name, about_verse, text, at) VALUES (?, ?, ?, ?, ?, ?)', r.byVerse || 0, r.byName, r.aboutName, r.aboutVerse || 0, r.text || '', now()); }
export function reports(limit = 100) { return all('SELECT * FROM reports ORDER BY at DESC LIMIT ?', limit); }

// ── settings (prize pool, owner choices) ──
export function setting(key, fallback = null) { const r = one('SELECT value FROM settings WHERE key = ?', key); return r ? JSON.parse(r.value) : fallback; }
export function setSetting(key, value) { run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value)); }
