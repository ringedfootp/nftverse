// The NFT Gallery (/gallery) and the Collection District's live counts.
// Real pictures only for CC0 collections (the Trait Hunter bank's portraits). Every other
// collection shows its name, chain, licence and how many holders play, never its art.
// Counts are real: players whose chosen NFT is from that collection, and how many are in the city now.
import fs from 'node:fs';
import path from 'node:path';
import * as store from './store.mjs';
import { ROOT } from './config.mjs';
import { addApi, json } from './http.mjs';
import { COLLECTIONS } from './collections.mjs';
import { cityHooks } from './city-room.mjs';

const BANK = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'trait-hunter.json'), 'utf8'));
const levelOf = xp => Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;
const CC0_PICS = {};
for (const p of BANK.pictures) (CC0_PICS[p.collection] ||= []).push('/assets/trait-hunter/' + p.file);

function holders() {
  const rows = store.raw.all(`SELECT n.collection, COUNT(*) n FROM players p JOIN nfts n ON n.id = p.active_nft WHERE p.banned = 0 GROUP BY n.collection`);
  return Object.fromEntries(rows.map(r => [r.collection, r.n]));
}
export function inCityNow() {
  const out = {};
  for (const room of cityHooks.rooms) for (const p of room.state.players.values()) if (p.faction) out[p.faction] = (out[p.faction] || 0) + 1;
  return out;
}

addApi('GET /api/gallery', (req, res) => {
  const h = holders(), now = inCityNow();
  const collections = COLLECTIONS.map(c => ({
    key: c.key, name: c.name, chain: c.chain, color: c.color, cc0: !!c.cc0, licence: c.licence,
    holders: h[c.key] || 0, inCity: now[c.key] || 0, pictures: c.cc0 ? (CC0_PICS[c.key] || []) : [],
  }));
  // CC0 collections we show pictures of in Trait Hunter, though not yet importable as characters
  const extra = Object.entries(BANK.pictureCollections).filter(([k]) => !COLLECTIONS.some(c => c.key === k))
    .map(([k, name]) => ({ key: k, name, chain: 'ethereum', color: '#a3a2cc', cc0: true, licence: 'CC0 (public domain). Shown in Trait Hunter.', holders: 0, inCity: 0, pictures: CC0_PICS[k] || [], quizOnly: true }));
  const players = store.raw.all(`SELECT p.tag, p.xp, n.portrait nft, n.collection FROM players p LEFT JOIN nfts n ON n.id = p.active_nft WHERE p.banned = 0 AND p.tag IS NOT NULL ORDER BY p.xp DESC LIMIT 24`)
    .map(r => ({ tag: r.tag, level: levelOf(r.xp), nft: r.nft || '', collection: r.collection || '' }));
  json(res, 200, { collections: [...collections, ...extra], players });
});

// the city's district plots: name + live counts, for the labels in the world
addApi('GET /api/district', (req, res) => {
  const h = holders(), now = inCityNow();
  json(res, 200, { plots: COLLECTIONS.map(c => ({ key: c.key, name: c.name, color: c.color, holders: h[c.key] || 0, inCity: now[c.key] || 0 })) });
});
