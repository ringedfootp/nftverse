// Builds the Trait Hunter question bank (data/trait-hunter.json + assets/trait-hunter/*.png).
//   Picture questions: only CC0 collections (Nouns, Moonbirds, mfers, CrypToadz). Their real
//     pictures are read from the chain / IPFS / Arweave and saved as 48 px portraits: CC0 art may
//     be copied, so the game runs without the network.
//   Trait questions: text only ("Hats: Pirate Hat"), from metadata. Bitcoin collections come from
//     the ord-net lists already in data/ (CC0 list data); Ethereum CC0 ones from their metadata.
//     Only trait values found in exactly one collection are used, so every question has one answer.
//   node tools/build_trait_bank.mjs        (needs the internet; run again any time)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.NV_DATA = process.env.NV_DATA || path.join(ROOT, '.run', 'bank-data');
const { tokenMeta } = await import('../server/nftmeta.mjs');
const { makePortrait } = await import('../server/portrait.mjs');

const PIC = [
  { key: 'nouns', name: 'Nouns', contract: '0x9c8ff314c9bc7f6e59a9d9225fb22946427edc03', tokens: [3, 58, 101, 222, 404, 555, 777, 1001] },
  { key: 'moonbirds', name: 'Moonbirds', contract: '0x23581767a106ae21c074b2276d25e5c3e136a68b', tokens: [11, 222, 1234, 2345, 4567, 6789, 8080, 9001] },
  { key: 'mfers', name: 'mfers', contract: '0x79fcdef22feed20eddacbb2587640e45491b757f', tokens: [12, 333, 1500, 2600, 4200, 6000, 7777, 9500] },
  { key: 'cryptoadz', name: 'CrypToadz', contract: '0x1cb1a5e65610aeff2551a50f76a87a7d3fb649c6', tokens: [21, 300, 1111, 2222, 3333, 4444, 5555, 6666] },
];
const OUT_IMG = path.join(ROOT, 'assets', 'trait-hunter');
fs.mkdirSync(OUT_IMG, { recursive: true });

// NV_BANK_ONLY=cryptoadz re-reads one collection and keeps the rest of the existing bank
const ONLY = process.env.NV_BANK_ONLY || '';
const BANK = path.join(ROOT, 'data', 'trait-hunter.json');
const old = ONLY && fs.existsSync(BANK) ? JSON.parse(fs.readFileSync(BANK, 'utf8')) : null;
const pictures = old ? old.pictures.filter(p => p.collection !== ONLY) : [];
const traitSets = {};          // key -> { name, clues: Set("Type: Value") }
const addClue = (key, name, type, value) => {
  if (!type || value == null || value === '' || /^none$/i.test(String(value))) return;
  (traitSets[key] ||= { name, clues: new Set() }).clues.add(`${String(type).trim()}: ${String(value).trim()}`);
};

for (const set of PIC.filter(s => !ONLY || s.key === ONLY)) {
  for (const token of set.tokens) await (async () => {
    for (let attempt = 1; attempt <= 2; attempt++) try {
      const meta = await tokenMeta(set.contract, token);
      const img = meta.image || meta.image_url;
      if (!img) throw new Error('no image');
      const pub = await makePortrait(img);
      const file = `${set.key}-${token}.png`;
      fs.copyFileSync(path.join(process.env.NV_DATA, pub), path.join(OUT_IMG, file));
      pictures.push({ collection: set.key, token, file });
      for (const a of meta.attributes || []) addClue(set.key, set.name, a.trait_type, a.value);
      console.log('ok', set.key, token);
      return;
    } catch (e) { if (attempt === 2) console.warn('skip', set.key, token, e.message); }
  })();
}

// Bitcoin lists already in data/
const lists = [['bitcoin-puppets', 'Bitcoin Puppets', 'data/puppets.json'], ...fs.readdirSync(path.join(ROOT, 'data')).filter(f => /^col-.*\.json$/.test(f)).map(f => [null, null, 'data/' + f])];
for (const [k, n, f] of lists) {
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const key = k || j.key, name = n || j.name;
  if (!j.types || !j.values) continue;
  j.types.forEach((type, i) => (j.values[i] || []).forEach(v => addClue(key, name, type, v)));
}

// keep only trait values that belong to exactly one collection
const owners = new Map();
for (const [key, s] of Object.entries(traitSets)) for (const c of s.clues) { const v = c.split(': ').slice(1).join(': ').toLowerCase(); owners.set(v, (owners.get(v) || new Set()).add(key)); }
const traits = old ? Object.fromEntries(Object.entries(old.traits).filter(([k]) => k !== ONLY)) : {};
for (const [key, s] of Object.entries(traitSets)) {
  if (old && key !== ONLY) continue;
  const clues = [...s.clues].filter(c => owners.get(c.split(': ').slice(1).join(': ').toLowerCase()).size === 1 && c.length <= 48);
  if (clues.length >= 6) traits[key] = { name: s.name, clues: clues.sort() };
}
pictures.sort((a, b) => a.collection.localeCompare(b.collection) || a.token - b.token);
const bank = {
  built: new Date().toISOString(),
  note: 'Pictures: CC0 collections only, read from each collection\'s own metadata. Traits: text from metadata and the ord-net lists (CC0 list data).',
  pictureCollections: Object.fromEntries(PIC.map(p => [p.key, p.name])),
  pictures, traits,
};
fs.writeFileSync(path.join(ROOT, 'data', 'trait-hunter.json'), JSON.stringify(bank, null, 1));
console.log('pictures', pictures.length, 'trait collections', Object.keys(traits).length, Object.entries(traits).map(([k, v]) => k + ':' + v.clues.length).join(' '));
