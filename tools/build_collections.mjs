// Build the "other collections" membership files for the NFT verse (v0.5.0).
//
//   node tools/build_collections.mjs <folder with the downloaded legacy lists>
//
// Input: ord-net/ordinals-collections legacy/collections/<slug>.json (CC0 data, originally
// Magic Eden's lists): [{ id, meta: { name, attributes: [{ trait_type, value }] } }].
// Output: data/col-<slug>.json, compact:
//   { key, name, source, licence, count,
//     ids:   base64 of count x 32-byte txids,
//     sub:   inscription index per item (the "iN" part), omitted when every id ends in i0,
//     prefix + nums  when every name is "<prefix><number>", else names: [full names],
//     types, values, traits: per item a flat list [typeIndex, valueIndex, ...] }
// Only ids, names and traits are kept. No art is copied: pictures come from the chain
// only when a holder imports their own NFT.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2];
if (!SRC) { console.error('usage: node tools/build_collections.mjs <legacy folder>'); process.exit(1); }

// key = file slug in the repo. name = how the game shows it.
export const LIST = [
  { key: 'nodemonkes', name: 'NodeMonkes' },
  { key: 'bitcoin-frogs', name: 'Bitcoin Frogs' },
  { key: 'bitcoin-punks', name: 'Bitcoin Punks' },
  { key: 'omb', name: 'Ordinal Maxi Biz' },
  { key: 'quantum_cats', name: 'Quantum Cats' },
  { key: 'pizza-ninjas', name: 'Pizza Ninjas' },
];
const ID_RE = /^([0-9a-f]{64})i(\d+)$/;

for (const c of LIST) {
  const raw = JSON.parse(fs.readFileSync(path.join(SRC, c.key + '.json'), 'utf8'));
  if (!Array.isArray(raw)) throw new Error(c.key + ': not a list');
  const seen = new Set();
  const rows = [];
  for (const e of raw) {
    const m = ID_RE.exec(String(e && e.id || '').toLowerCase());
    if (!m || seen.has(m[0])) continue;
    seen.add(m[0]);
    const name = String(e.meta && e.meta.name || '').trim().slice(0, 80);
    const attrs = Array.isArray(e.meta && e.meta.attributes) ? e.meta.attributes : [];
    rows.push({ tx: m[1], sub: Number(m[2]), name, attrs });
  }
  // names: "<prefix><number>" for all?  (NodeMonke #1, Bitcoin Punk #0000 keeps its zeros only in names)
  const pm = rows.map(r => /^(.*?#\s*)(\d+)$/.exec(r.name));
  const prefix = pm[0] ? pm[0][1] : null;
  const usePrefix = prefix && pm.every(x => x && x[1] === prefix && String(Number(x[2])) === x[2]);
  const types = [], tIdx = new Map(), values = [], vIdx = [];
  const traits = rows.map(r => {
    const flat = [];
    for (const a of r.attrs) {
      const tt = String(a && a.trait_type || '').trim().slice(0, 40), vv = String(a && a.value != null ? a.value : '').trim().slice(0, 60);
      if (!tt || !vv) continue;
      if (!tIdx.has(tt)) { tIdx.set(tt, types.length); types.push(tt); values.push([]); vIdx.push(new Map()); }
      const t = tIdx.get(tt);
      if (!vIdx[t].has(vv)) { vIdx[t].set(vv, values[t].length); values[t].push(vv); }
      flat.push(t, vIdx[t].get(vv));
    }
    return flat;
  });
  const out = {
    key: c.key, name: c.name,
    source: `https://github.com/ord-net/ordinals-collections/blob/main/legacy/collections/${c.key}.json`,
    licence: 'CC0 1.0 (list data only)',
    count: rows.length,
    ids: Buffer.concat(rows.map(r => Buffer.from(r.tx, 'hex'))).toString('base64'),
  };
  if (rows.some(r => r.sub !== 0)) out.sub = rows.map(r => r.sub);
  if (usePrefix) { out.prefix = prefix; out.nums = pm.map(x => Number(x[2])); }
  else out.names = rows.map(r => r.name);
  Object.assign(out, { types, values, traits });
  const file = path.join(ROOT, 'data', 'col-' + c.key + '.json');
  fs.writeFileSync(file, JSON.stringify(out));
  console.log(c.key.padEnd(14), String(rows.length).padStart(6), 'items',
    (fs.statSync(file).size / 1024).toFixed(0).padStart(5), 'KB', usePrefix ? 'prefix "' + prefix + '"' : 'full names', out.sub ? 'mixed iN' : 'all i0');
}
