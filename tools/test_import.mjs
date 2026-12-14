// Proves the import against the live services. Needs internet.
//   node tools/test_import.mjs
// Prints a PASS/FAIL table and exits 1 if anything failed.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import {
  loadCollection, findPuppets, listInscriptions, confirmOwner, makeLimiter, testDrive,
  normalizeAddress, imageSources, removeFlatBackground, TRUST, COLLECTIONS, OWNER_HOSTS,
  findNfts, MemberList, OTHER_COLLECTIONS, isPictureType,
} from '../puppet-import.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOLDER = 'bc1p2rpdrcjn6s0cqma6tef9glm4tldfjq8eh43aqmvk0ady8jpcx0aqca75ak';
const NO_PUPPETS = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';
const EXPECT = {
  1: 'ef731cdb550ed9792bd836045e506c2ec29032f7041abceca8f20f90de5c7b6ci0',
  4532: '00074092fbff932b63a0ec9bf56d4cd5ec74366efe829e14b2e6ea60337704b9i0',
  10001: '7346fa4c8ba69bb8842989fca34cbea68a4b72c067be32649d5efa9db80440cei0',
};

const rows = [];
function row(name, pass, detail) {
  rows.push({ name, pass, detail });
  console.log((pass ? 'PASS  ' : 'FAIL  ') + name + (detail ? '\n        ' + String(detail).split('\n').join('\n        ') : ''));
}
async function step(name, fn) {
  try { const r = await fn(); row(name, r.pass, r.detail); }
  catch (e) { row(name, false, 'threw: ' + (e && e.stack || e)); }
}
const traitLine = p => p.traits.filter(t => t.value !== 'None').map(t => `${t.type}: ${t.value}`).join(', ');
function webpSize(b) {
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
  const cc = b.toString('ascii', 12, 16);
  if (cc === 'VP8L') { const v = b.readUInt32LE(21); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
  if (cc === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (cc === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  return null;
}

console.log('PUPPETWORLD import test, ' + new Date().toISOString() + '\n');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/puppets.json'), 'utf8'));
const col = await loadCollection('bitcoin-puppets', { data });

await step('1. hashlist loads: 10,001 puppets, 6 trait types', async () => ({
  pass: col.count === 10001 && col.types.length === 6 && col.idOf(1) !== null && col.idOf(10002) === null && col.idOf(0) === null,
  detail: `count ${col.count}; types ${col.types.join(', ')}; source ${col.source}`,
}));

await step('2. number -> id -> number round trip for #1, #4532, #10001', async () => {
  const lines = []; let pass = true;
  for (const [n, id] of Object.entries(EXPECT)) {
    const got = col.idOf(Number(n)), back = col.numberOf(got);
    const ok = got === id && back === Number(n);
    pass = pass && ok;
    lines.push(`#${n} -> ${got} -> #${back} ${ok ? 'ok' : 'WRONG (expected ' + id + ')'}`);
  }
  return { pass, detail: lines.join('\n') };
});

await step('3. fake ids are rejected', async () => {
  const fakes = [
    'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffi0',   // not in the list
    EXPECT[1].slice(0, 64) + 'i1',                                           // right txid, wrong index
    EXPECT[1].slice(0, 63) + (EXPECT[1][63] === '0' ? '1' : '0') + 'i0',     // one hex digit off
    'bdb7551245897d07df9f5005905711e5b0e4621c10a2bf177219143a7b3d68b8i0',   // a real inscription from another collection
    'not-an-id', '', null,
  ];
  const res = fakes.map(f => col.numberOf(f));
  return { pass: res.every(x => x === null) && col.has(EXPECT[1]), detail: `${fakes.length} fake ids -> all rejected: ${res.every(x => x === null)}; the real #1 id is accepted: ${col.has(EXPECT[1])}` };
});

let holderResult = null;
await step('4. real holder address -> puppets found, traits read, owner confirmed (list source A, Xverse)', async () => {
  const t0 = Date.now();
  const r = await findPuppets(HOLDER, { collection: col });
  holderResult = r;
  if (!r.ok) return { pass: false, detail: JSON.stringify(r) };
  const nums = r.puppets.map(p => p.number);
  const lines = [`address ${r.address}`, `list source: ${r.source}; inscriptions held: ${r.inscriptionCount}; puppets: ${nums.map(n => '#' + n).join(', ') || 'none'}; unconfirmed: ${r.unconfirmed.length}; ${Date.now() - t0} ms`];
  for (const p of r.puppets) lines.push(`${p.name} | inscription ${p.inscriptionNumber} | owner confirmed by ${p.ownerHost} | ${traitLine(p)}`);
  const pass = r.source === 'xverse' && nums.includes(1) && nums.includes(2) && r.puppets.every(p => p.ownerConfirmed === true && p.traits.length === 6) && r.unconfirmed.length === 0;
  if (!pass && r.puppets.length && !(nums.includes(1) && nums.includes(2))) lines.push('NOTE: this address held #1 and #2 on 2026-12-08. If the holder moved them, this row fails for that reason.');
  return { pass, detail: lines.join('\n') };
});

await step('5. same address through list source B alone (Ordinals Wallet fallback)', async () => {
  const r = await findPuppets(HOLDER, { collection: col, skip: ['xverse'] });
  if (!r.ok) return { pass: false, detail: JSON.stringify(r) };
  const a = (holderResult && holderResult.ok ? holderResult.puppets : []).map(p => p.number).join(',');
  const b = r.puppets.map(p => p.number).join(',');
  return { pass: r.source === 'ordinalswallet' && b.length > 0 && a === b, detail: `list source: ${r.source}; inscriptions held: ${r.inscriptionCount}; puppets: ${b || 'none'} (source A gave ${a || 'none'})` };
});

await step('6. address with no puppets -> empty result, not an error', async () => {
  const t0 = Date.now();
  const r = await findPuppets(NO_PUPPETS, { collection: col });
  return { pass: r.ok === true && r.puppets.length === 0 && r.unconfirmed.length === 0, detail: `address ${NO_PUPPETS}\nok ${r.ok}; list source: ${r.source}; inscriptions held: ${r.inscriptionCount}; puppets: ${r.ok ? r.puppets.length : '-'}; ${Date.now() - t0} ms` };
});

await step('7. junk in the address box -> refused before any request', async () => {
  let calls = 0;
  const spy = (...a) => { calls++; return fetch(...a); };
  const bad = ['hello', 'bc1qshort', '0x52908400098527886E0F7030069857D2E4169EE7', '', HOLDER + '!'];
  const res = [];
  for (const b of bad) res.push(await findPuppets(b, { collection: col, fetch: spy }));
  return { pass: res.every(r => r.ok === false && r.code === 'bad-address') && calls === 0 && normalizeAddress('  ' + HOLDER.toUpperCase() + ' ') === HOLDER, detail: `${bad.length} bad inputs -> all "bad-address", ${calls} requests made; upper-case bech32 is normalised` };
});

await step('8. both list services down -> a plain message, no crash', async () => {
  const dead = async () => { throw new Error('network down (simulated)'); };
  const r = await findPuppets(HOLDER, { collection: col, fetch: dead });
  return { pass: r.ok === false && r.code === 'no-service' && r.errors.length === 2, detail: `message: "${r.message}"\nerrors: ${r.errors.join(' | ')}` };
});

await step('9. list service A down -> falls back to B by itself', async () => {
  const noXverse = (url, o) => String(url).includes('api.xverse.app') ? Promise.reject(new Error('A is down (simulated)')) : fetch(url, o);
  const r = await findPuppets(HOLDER, { collection: col, fetch: noXverse });
  return { pass: r.ok === true && r.source === 'ordinalswallet' && r.puppets.length > 0, detail: `source used: ${r.source}; puppets: ${r.ok ? r.puppets.map(p => '#' + p.number).join(', ') : '-'}; first error: ${r.errors && r.errors[0]}` };
});

await step('10. owner check says no when the address does not hold the puppet', async () => {
  const c = await confirmOwner(EXPECT[1], NO_PUPPETS);
  const lines = [`ask who holds #1 with the wrong address -> confirmed: ${c.confirmed}; chain says ${c.owner} (${c.host})`];
  // a listing that claims a puppet the address does not hold must not get through
  const lying = async (url, o) => String(url).includes('api.xverse.app')
    ? new Response(JSON.stringify({ limit: 60, offset: 0, total: 1, results: [{ inscriptions: [{ id: EXPECT[4532], content_type: 'image/webp' }] }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    : fetch(url, o);
  const r = await findPuppets(HOLDER, { collection: col, fetch: lying });
  lines.push(`a list service that wrongly lists #4532 for the holder -> puppets: ${r.puppets.length}, held back: ${r.unconfirmed.map(p => '#' + p.number + ' (' + p.reason + ')').join(', ')}`);
  return { pass: c.confirmed === false && r.ok && r.puppets.length === 0 && r.unconfirmed.length === 1 && r.unconfirmed[0].reason === 'moved', detail: lines.join('\n') };
});

await step('11. owner check fallback hosts answer too', async () => {
  const lines = []; let pass = true;
  for (const h of OWNER_HOSTS) {
    const c = await confirmOwner(EXPECT[1], holderResult && holderResult.ok && holderResult.puppets.some(p => p.number === 1) ? HOLDER : NO_PUPPETS, { hosts: [h] });
    const ok = c.confirmed !== null;
    pass = pass && ok;
    lines.push(`${new URL(h).host}: ${ok ? 'answered, owner ' + c.owner.slice(0, 12) + '...' : 'NO ANSWER'}`);
  }
  return { pass, detail: lines.join('\n') };
});

await step('12. owner checks are capped at 6 a second', async () => {
  const wait = makeLimiter(6);
  const t0 = Date.now();
  const stamps = [];
  await Promise.all(Array.from({ length: 13 }, async () => { await wait(); stamps.push(Date.now() - t0); }));
  const total = Date.now() - t0;
  // any 7 calls in a row must span at least a second
  const spans = stamps.slice(6).map((s, i) => s - stamps[i]);
  return { pass: Math.min(...spans) >= 950 && total >= 1900, detail: `13 calls took ${total} ms; every 7th call is at least ${Math.min(...spans)} ms after the 1st of its group` };
});

await step('13. picture: all three hosts serve #1 as image/webp 256x256, readable by a browser canvas', async () => {
  const p = col.puppet(1);
  const lines = []; let pass = true;
  for (const u of imageSources(col, p, null)) {
    try {
      const r = await fetch(u, { headers: { Origin: 'http://127.0.0.1:5870' } });
      const b = Buffer.from(await r.arrayBuffer());
      const s = webpSize(b), ct = r.headers.get('content-type'), cors = r.headers.get('access-control-allow-origin');
      const ok = r.ok && /^image\/webp/.test(ct || '') && s && s.w === 256 && s.h === 256 && (cors === '*' || cors === 'http://127.0.0.1:5870');
      pass = pass && ok;
      lines.push(`${new URL(u).host}: ${r.status} ${ct} ${s ? s.w + 'x' + s.h : '?'} ${b.length} B, cors "${cors}" ${ok ? 'ok' : 'NOT OK'}`);
    } catch (e) { pass = false; lines.push(`${new URL(u).host}: ${e.message}`); }
  }
  return { pass, detail: lines.join('\n') };
});

await step('14. no collection pictures ship; the 16 locals do, and a puppet picture comes from the chain', async () => {
  const shipped = fs.existsSync(path.join(ROOT, 'art/puppets'));
  const { LOCALS } = await import(pathToFileURL(path.join(ROOT, 'locals.js')).href);
  const missing = LOCALS.filter(l => !fs.existsSync(path.join(ROOT, l.src)));
  const src = imageSources(col, col.puppet(4532), new Set());
  return { pass: !shipped && LOCALS.length === 16 && missing.length === 0 && src.length >= 3 && src.every(u => /^https:/.test(u)),
    detail: `art/puppets folder present: ${shipped}; locals: ${LOCALS.length}, missing files: ${missing.length}; puppet #4532 picture sources: ${src.length}, all on the network: ${src.every(u => /^https:/.test(u))}` };
});

await step('15. background removal keeps same-coloured pixels inside the puppet', async () => {
  // 7x7: background 9, a closed ring of 5, and one background-coloured pixel inside the ring
  const w = 7, h = 7, px = new Uint8ClampedArray(w * h * 4);
  const set = (x, y, v) => { const i = (y * w + x) * 4; px[i] = v; px[i + 1] = v; px[i + 2] = v; px[i + 3] = 255; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, 90);
  for (let y = 2; y <= 4; y++) for (let x = 2; x <= 4; x++) set(x, y, 200);
  set(3, 3, 90);
  const r = removeFlatBackground(px, w, h, 12);
  const a = (x, y) => px[(y * w + x) * 4 + 3];
  return { pass: r.removed === 49 - 9 && a(0, 0) === 0 && a(6, 6) === 0 && a(2, 2) === 255 && a(3, 3) === 255,
    detail: `removed ${r.removed} of 49 pixels; corner alpha ${a(0, 0)}; ring alpha ${a(2, 2)}; enclosed same-colour pixel alpha ${a(3, 3)} (kept)` };
});

await step('16. test drive by number, and the three trust labels', async () => {
  const a = testDrive(col, '4532'), b = testDrive(col, '#10001'), c = testDrive(col, '10002'), d = testDrive(col, 'abc');
  const labels = [TRUST.wallet.label, TRUST.pasted.label, TRUST.test.label];
  return { pass: a.ok && a.puppet.number === 4532 && b.ok && b.puppet.number === 10001 && !c.ok && !d.ok &&
      labels.join('|') === 'Wallet connected|Address pasted (watch-only)|Test drive',
    detail: `#4532 -> ${a.ok ? a.puppet.name + ' | ' + traitLine(a.puppet) : 'fail'}\n10002 -> "${c.message}"\nlabels: ${labels.join(' / ')}` };
});

await step('17. NFT verse: six other collections load from data/col-*.json', async () => {
  const lists = OTHER_COLLECTIONS.map(d => new MemberList(JSON.parse(fs.readFileSync(path.join(ROOT, d.dataFile), 'utf8'))));
  globalThis.__lists = lists;
  const qc = lists.find(l => l.key === 'quantum_cats');
  return { pass: lists.length === 6 && lists.every(l => l.count > 1000) && qc && qc.count === 3333,
    detail: lists.map(l => l.name + ' ' + l.count).join(', ') };
});

await step('18. NFT verse (live): the holder of Puppets #1 and #2 also shows NodeMonke #1563', async () => {
  const r = await findNfts(HOLDER, { collection: col, lists: globalThis.__lists });
  const nm = r.ok && r.others.find(o => o.collection === 'nodemonkes');
  const own = nm ? await confirmOwner(nm.id, HOLDER) : null;
  const srcs = nm ? imageSources(col, nm, new Set([1563]), null) : [];
  return { pass: r.ok && r.puppets.map(p => p.number).join(',') === '1,2' && nm && nm.name === 'NodeMonke #1563' && nm.traits.length >= 4
      && own && own.confirmed === true && srcs.length === 3 && srcs.every(u => u.startsWith('https://')) && r.others.every(o => isPictureType(o.contentType)),
    detail: `via ${r.source}: puppets ${r.ok ? r.puppets.map(p => '#' + p.number).join(' ') : '-'}; others ${r.ok ? r.others.map(o => o.collectionName + ' | ' + o.name).join(' ; ') : '-'}; not pictures ${r.notPictures}; owner check ${own && own.confirmed}; picture hosts ${srcs.length} (never the bundled puppet #1563)` };
});

await step('19. NFT verse: puppets never count as "other", random ids are not members', async () => {
  const pupId = col.idOf(1), lists = globalThis.__lists;
  const fake = 'ab'.repeat(32) + 'i0';
  return { pass: lists.every(l => !l.has(pupId) && !l.item(fake)) && !isPictureType('text/html;charset=utf-8') && isPictureType('image/png'),
    detail: 'Puppet #1 is in none of the six lists; a made-up id is in none; text/html is not a picture' };
});

await step('20. see-through picture: background removal keeps a black outline at the edge', async () => {
  // 5x5: transparent black all round, one opaque black pixel touching the edge, opaque yellow inside
  const w = 5, h = 5, px = new Uint8ClampedArray(w * h * 4);
  const set = (x, y, r, g, b, a) => { const i = (y * w + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a; };
  for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) set(x, y, 250, 200, 0, 255);
  set(0, 2, 0, 0, 0, 255);
  const r = removeFlatBackground(px, w, h, 12);
  const a = (x, y) => px[(y * w + x) * 4 + 3];
  return { pass: a(0, 2) === 255 && a(2, 2) === 255 && a(0, 0) === 0, detail: `edge outline alpha ${a(0, 2)} (kept), inside ${a(2, 2)}, corner ${a(0, 0)}; ${r.removed} see-through pixels walked` };
});

const failed = rows.filter(r => !r.pass);
console.log('\n' + '-'.repeat(72));
console.log('RESULT   ' + (rows.length - failed.length) + ' of ' + rows.length + ' passed' + (failed.length ? '   FAILED: ' + failed.map(f => f.name.split('.')[0]).join(', ') : ''));
console.log('-'.repeat(72));
console.log('Not covered here: the Xverse and UniSat connect buttons (they need a live wallet extension).');
process.exit(failed.length ? 1 : 0);
