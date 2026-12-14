// Demo walkers: real NFT pictures read live (chain / IPFS / Arweave / ord) by this server, made into
// portraits, and walked around the landing-page world tagged DEMO. They are never players: they are
// not in the room, not counted online, and the client labels each one "DEMO".
// Only open-licence collections are shown. Holder-licence collections sit behind DEMO_HOLDER_LICENCE,
// off until the owner says otherwise (their art is not ours to show).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA_DIR } from './config.mjs';
import { makePortrait } from './portrait.mjs';
import { ethCall, abiString, readJson, u256 } from './nftmeta.mjs';
import { Collection } from '../puppet-import.js';
import { addApi, json } from './http.mjs';

export const DEMO_HOLDER_LICENCE = process.env.DEMO_HOLDER_LICENCE === 'true';
const FIX = !!process.env.NV_FIXTURES;
const CACHE = path.join(DATA_DIR, 'demo.json');
const DAY = 24 * 3600e3;

// tokens chosen once at random; any token would do
export const DEMO_SETS = [
  { key: 'nouns', name: 'Nouns', item: 'Noun', chain: 'ethereum', contract: '0x9c8ff314c9bc7f6e59a9d9225fb22946427edc03', tokens: [7, 420], licence: 'CC0', color: '#ffe066' },
  { key: 'moonbirds', name: 'Moonbirds', item: 'Moonbird', chain: 'ethereum', contract: '0x23581767a106ae21c074b2276d25e5c3e136a68b', tokens: [7, 2142], licence: 'CC0 (since Aug 2022)', color: '#9ee6b0' },
  { key: 'mfers', name: 'mfers', item: 'mfer', chain: 'ethereum', contract: '0x79fcdef22feed20eddacbb2587640e45491b757f', tokens: [7, 3100], licence: 'CC0', color: '#d6d6d6' },
  { key: 'cryptoadz', name: 'CrypToadz', item: 'Toad', chain: 'ethereum', contract: '0x1cb1a5e65610aeff2551a50f76a87a7d3fb649c6', tokens: [7, 1500], licence: 'CC0', color: '#b6ff6a' },
  { key: 'milady', name: 'Milady Maker', item: 'Milady', chain: 'ethereum', contract: '0x5af0d9827e0c53e4799bb226655a1de152a425a5', tokens: [7, 5555], licence: 'Viral Public License', color: '#ffb3e0' },
  { key: 'bitcoin-puppets', name: 'Bitcoin Puppets', item: 'Bitcoin Puppet', chain: 'bitcoin', tokens: [1, 2], licence: 'Viral Public License', color: '#7ef0c8' },
  // holder-licence: shown only with DEMO_HOLDER_LICENCE=true
  { key: 'cryptopunks', name: 'CryptoPunks', item: 'Punk', chain: 'ethereum', punks: true, tokens: [1, 2], licence: 'NFT License 2.0 (holders)', holder: true, color: '#ffcf5a' },
  { key: 'bayc', name: 'Bored Ape Yacht Club', item: 'Ape', chain: 'ethereum', contract: '0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d', tokens: [7], licence: 'Yuga holder licence', holder: true, color: '#c9a2ff' },
  { key: 'pudgy', name: 'Pudgy Penguins', item: 'Penguin', chain: 'ethereum', contract: '0xbd3531da5cf5857e7cfaa92426877b022e612cf8', tokens: [7], licence: 'holder licence', holder: true, color: '#8fd8ff' },
  { key: 'azuki', name: 'Azuki', item: 'Azuki', chain: 'ethereum', contract: '0xed5af388653567af2f388e6224dc7c4b3241c544', tokens: [7], licence: 'Azuki holder licence', holder: true, color: '#ff7a7a' },
];
// Goblintown (CC0) was on the list, but its contract metadata now says "In Memoriam" with no picture.

async function imageOf(set, token) {
  if (set.chain === 'bitcoin') {
    const read = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/puppets.json'), 'utf8'));
    const id = new Collection({ key: set.key, name: set.name, itemName: set.item }, read).idOf(token);
    return 'https://ord.xverse.app/content/' + id;
  }
  if (set.punks) {
    const r = await ethCall('0x16f5a35647d6f03d5d3da7b35409d65ba03af3b2', '0x74beb047' + u256(token));
    return abiString(r);
  }
  const uri = abiString(await ethCall(set.contract, '0xc87b56dd' + u256(token)));   // tokenURI(uint256)
  const meta = await readJson(uri);
  return meta.image || meta.image_url || null;
}

let demos = [];
let busy = null;
export async function refreshDemos() {
  if (FIX) {                      // tests run offline: pictures from the test server itself
    try {
      const list = JSON.parse(fs.readFileSync(path.join(ROOT, process.env.NV_FIXTURES, 'demo.json'), 'utf8'));
      demos = [];
      for (const d of list) demos.push({ ...d, image: undefined, portrait: await makePortrait(d.image) });
    } catch (e) { console.warn('[demo] fixtures', e.message); }
    return demos;
  }
  if (busy) return busy;
  busy = (async () => {
    const sets = DEMO_SETS.filter(s => !s.holder || DEMO_HOLDER_LICENCE);
    const lists = await Promise.all(sets.map(async set => {
      const out = [];
      for (const token of set.tokens) {
        try {
          const img = await imageOf(set, token);
          if (!img) throw new Error('no image in metadata');
          const portrait = await makePortrait(img);
          out.push({ collection: set.key, collectionName: set.name, name: `${set.item} #${token}`, number: token, chain: set.chain, portrait, licence: set.licence, color: set.color });
        } catch (e) { console.warn('[demo]', set.key, token, e.message); }
      }
      return out;
    }));
    demos = lists.flat();
    fs.writeFileSync(CACHE, JSON.stringify({ at: Date.now(), holder: DEMO_HOLDER_LICENCE, demos }));
    return demos;
  })().finally(() => { busy = null; });
  return busy;
}
if (FIX) setTimeout(refreshDemos, 1500);   // after the server is listening (the pictures come from it)
else try {
  const c = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  if (c.holder === DEMO_HOLDER_LICENCE && c.demos.every(d => fs.existsSync(path.join(DATA_DIR, d.portrait)))) demos = c.demos;
  if (Date.now() - c.at > DAY) refreshDemos();
} catch { refreshDemos(); }
setInterval(refreshDemos, DAY).unref();

addApi('GET /api/demo', (req, res) => json(res, 200, { demos }));
