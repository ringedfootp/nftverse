// Buppets Verse import module (v0.1.0)
// Plain ES module. Used by index.html in the browser and by tools/test_import.mjs in Node.
// The core has no DOM dependence: fetch is passed in (or the global one is used),
// and the two wallet helpers take the window object as an argument.
//
// What "real" means here: an inscription is a real puppet only if its id is in the
// creator's own hashlist (data/puppets.json). Everything else is a lookup around that.

export const VERSION = '0.1.0';

// The three trust levels. The labels are shown on the character card exactly as written.
export const TRUST = Object.freeze({
  wallet: Object.freeze({
    key: 'wallet',
    label: 'Wallet connected',
    note: 'The address came from your wallet extension and the chain says it holds this puppet.',
  }),
  pasted: Object.freeze({
    key: 'pasted',
    label: 'Address pasted (watch-only)',
    note: 'Anyone can paste any address. Nothing is signed.',
  }),
  test: Object.freeze({
    key: 'test',
    label: 'Test drive',
    note: 'Any puppet by number, for people who hold none.',
  }),
});

// A second collection is one more entry here: a data file, its image hosts and a name.
export const COLLECTIONS = Object.freeze({
  'bitcoin-puppets': Object.freeze({
    key: 'bitcoin-puppets',
    name: 'Bitcoin Puppets',
    itemName: 'Bitcoin Puppet',
    dataFile: 'data/puppets.json',
    contentHosts: Object.freeze([
      'https://ord.xverse.app/content/',
      'https://ordiscan.com/content/',
      'https://static.unisat.io/content/',
    ]),
    bundledDir: 'art/puppets/',
    bundledIndex: 'art/puppets/index.json',
    bundledExt: '.webp',
    licence: 'Viral Public License',
  }),
});
export const DEFAULT_COLLECTION = 'bitcoin-puppets';

// ─── The NFT verse (v0.5.0): other Ordinals collections ──────────────────
// Membership lists only (ids, names, traits; CC0 data from ord-net/ordinals-collections).
// No art of theirs ships with the game: a picture is fetched from the chain only when
// its holder imports it. Puppets stay the only collection on the prize board.
export const OTHER_COLLECTIONS = Object.freeze([
  Object.freeze({ key: 'nodemonkes', name: 'NodeMonkes', dataFile: 'data/col-nodemonkes.json' }),
  Object.freeze({ key: 'bitcoin-frogs', name: 'Bitcoin Frogs', dataFile: 'data/col-bitcoin-frogs.json' }),
  Object.freeze({ key: 'bitcoin-punks', name: 'Bitcoin Punks', dataFile: 'data/col-bitcoin-punks.json' }),
  Object.freeze({ key: 'omb', name: 'Ordinal Maxi Biz', dataFile: 'data/col-omb.json' }),
  Object.freeze({ key: 'quantum_cats', name: 'Quantum Cats', dataFile: 'data/col-quantum_cats.json' }),
  Object.freeze({ key: 'pizza-ninjas', name: 'Pizza Ninjas', dataFile: 'data/col-pizza-ninjas.json' }),
]);
export const ORDINAL_KEY = 'ordinal';   // any other picture inscription
export const CONTENT_HOSTS = COLLECTIONS[DEFAULT_COLLECTION].contentHosts;
// Picture types a browser can draw onto a canvas. HTML / text inscriptions are not characters (yet).
export function isPictureType(ct) {
  return typeof ct === 'string' && /^image\/(png|webp|jpeg|jpg|gif|avif|svg\+xml)\b/i.test(ct.trim());
}
export function shortId(id) { return String(id).slice(0, 6) + '...' + String(id).slice(-4); }

// Keyless, CORS-open services. A = Xverse, B = Ordinals Wallet.
export const LIST_SOURCES = Object.freeze([
  Object.freeze({ key: 'xverse', name: 'Xverse', host: 'api.xverse.app' }),
  Object.freeze({ key: 'ordinalswallet', name: 'Ordinals Wallet', host: 'turbo.ordinalswallet.com' }),
]);
export const OWNER_HOSTS = Object.freeze([
  'https://ord.xverse.app/r/inscription/',
  'https://static.unisat.io/r/inscription/',
  'https://ordinals.unisat.io/r/inscription/',
]);
export const SATS_CONNECT_URL = 'https://esm.sh/sats-connect@4.2.1';
export const WALLET_MESSAGE = 'Buppets Verse wants to see your puppets'; // max 80 chars
export const CONFIRMS_PER_SECOND = 6;

const XVERSE_PAGE = 60;
const XVERSE_MAX_PAGES = 250;      // 15,000 UTXOs; beyond that we say the list was cut short
const TIMEOUT_MS = 15000;
const ID_RE = /^[0-9a-f]{64}i0$/;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const getFetch = f => f || globalThis.fetch.bind(globalThis);

async function getJson(fetchFn, url) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
  try {
    const r = await fetchFn(url, ctl ? { signal: ctl.signal } : undefined);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ─── The collection (hashlist) ────────────────────────────────────────────
function b64ToBytes(b64) {
  if (typeof atob === 'function') {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64')); // very old Node only
}
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export class Collection {
  constructor(def, data) {
    this.def = def;
    this.key = def.key;
    this.name = def.name;
    this.count = data.count;
    this.types = data.types;
    this.values = data.values;
    this.nums = data.nums;
    this.source = data.source;
    this._rows = data.rows;
    this._flat = !Array.isArray(data.rows[0]);
    const bytes = b64ToBytes(data.ids);
    if (bytes.length !== this.count * 32) throw new Error('hashlist is damaged: wrong id length');
    const rowLen = this._flat ? data.rows.length / this.types.length : data.rows.length;
    if (rowLen !== this.count || this.nums.length !== this.count) throw new Error('hashlist is damaged: wrong row count');
    this._txids = new Array(this.count);
    this._index = new Map();
    for (let k = 0; k < this.count; k++) {
      let s = '';
      for (let j = k * 32, e = j + 32; j < e; j++) s += HEX[bytes[j]];
      this._txids[k] = s;
      this._index.set(s, k);
    }
  }
  // puppet number (1-based) -> inscription id, or null
  idOf(number) {
    const n = Number(number);
    if (!Number.isInteger(n) || n < 1 || n > this.count) return null;
    return this._txids[n - 1] + 'i0';
  }
  // inscription id -> puppet number, or null when the id is not in the hashlist
  numberOf(id) {
    if (typeof id !== 'string') return null;
    const s = id.trim().toLowerCase();
    if (!ID_RE.test(s)) return null;
    const k = this._index.get(s.slice(0, 64));
    return k === undefined ? null : k + 1;
  }
  has(id) { return this.numberOf(id) !== null; }
  puppet(number) {
    const id = this.idOf(number);
    if (!id) return null;
    const k = Number(number) - 1, T = this.types.length;
    const row = this._flat ? this._rows.slice(k * T, k * T + T) : this._rows[k];
    return {
      collection: this.key,
      collectionName: this.name,
      name: this.def.itemName + ' #' + (k + 1),
      number: k + 1,
      id,
      inscriptionNumber: this.nums[k],
      traits: this.types.map((type, t) => ({ type, value: this.values[t][row[t]] })),
    };
  }
}

// opts: { fetch, baseUrl, data }. Pass `data` (the parsed JSON) to skip the fetch.
export async function loadCollection(key = DEFAULT_COLLECTION, opts = {}) {
  const def = COLLECTIONS[key];
  if (!def) throw new Error('Unknown collection: ' + key);
  let data = opts.data;
  if (!data) {
    const url = opts.baseUrl ? new URL(def.dataFile, opts.baseUrl).href : def.dataFile;
    data = await getJson(getFetch(opts.fetch), url);
  }
  return new Collection(def, data);
}

// One other collection's membership list (data/col-<key>.json, see tools/build_collections.mjs).
export class MemberList {
  constructor(data) {
    this.key = data.key;
    this.name = data.name;
    this.count = data.count;
    this._d = data;
    const bytes = b64ToBytes(data.ids);
    if (bytes.length !== this.count * 32) throw new Error(this.key + ': list is damaged');
    this._index = new Map();
    for (let k = 0; k < this.count; k++) {
      let s = '';
      for (let j = k * 32, e = j + 32; j < e; j++) s += HEX[bytes[j]];
      this._index.set(s + 'i' + (data.sub ? data.sub[k] : 0), k);
    }
  }
  has(id) { return this._index.has(String(id).toLowerCase()); }
  // inscription id -> the item, or null when it is not in this collection
  item(id) {
    const s = String(id).toLowerCase();
    const k = this._index.get(s);
    if (k === undefined) return null;
    const d = this._d;
    const name = d.names ? d.names[k] : d.prefix + d.nums[k];
    const m = /#\s*0*(\d+)$/.exec(name);
    const flat = d.traits[k] || [];
    const traits = [];
    for (let i = 0; i + 1 < flat.length; i += 2) traits.push({ type: d.types[flat[i]], value: d.values[flat[i]][flat[i + 1]] });
    return {
      collection: this.key, collectionName: this.name, kind: 'member',
      name: name || (this.name + ' ' + shortId(s)),
      number: m ? Number(m[1]) : null, id: s, inscriptionNumber: null, traits,
    };
  }
}

// Loads every list in OTHER_COLLECTIONS. A list that fails to load is skipped, not fatal.
// opts: { fetch, baseUrl, keys }
export async function loadOtherCollections(opts = {}) {
  const fetchFn = getFetch(opts.fetch);
  const defs = OTHER_COLLECTIONS.filter(d => !opts.keys || opts.keys.includes(d.key));
  const got = await Promise.all(defs.map(async d => {
    try {
      const url = opts.baseUrl ? new URL(d.dataFile, opts.baseUrl).href : d.dataFile;
      return new MemberList(await getJson(fetchFn, url));
    } catch (e) { return null; }
  }));
  return got.filter(Boolean);
}

// ─── Addresses ────────────────────────────────────────────────────────────
// A shape check only (mainnet). It stops typos and pasted junk before any request is made.
export function normalizeAddress(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim();
  if (/^bc1/i.test(s)) {
    s = s.toLowerCase();
    return /^bc1[02-9ac-hj-np-z]{11,87}$/.test(s) ? s : null;
  }
  return /^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(s) ? s : null;
}

// ─── Step 1: what does the address hold ───────────────────────────────────
async function listViaXverse(fetchFn, addr) {
  const ids = [], info = new Map();
  let offset = 0, total = Infinity, pages = 0, truncated = false;
  while (offset < total) {
    if (pages >= XVERSE_MAX_PAGES) { truncated = true; break; }
    const j = await getJson(fetchFn,
      `https://api.xverse.app/v1/address/${addr}/ordinal-utxo?limit=${XVERSE_PAGE}&offset=${offset}`);
    if (!j || !Array.isArray(j.results) || typeof j.total !== 'number') throw new Error('unexpected reply');
    for (const u of j.results) for (const ins of (u.inscriptions || [])) if (ins && ins.id) {
      ids.push(String(ins.id).toLowerCase());
      info.set(String(ins.id).toLowerCase(), { contentType: typeof ins.content_type === 'string' ? ins.content_type : null });
    }
    total = j.total;                         // total counts UTXOs, not inscriptions
    offset += (j.limit || XVERSE_PAGE);
    pages++;
    if (j.results.length === 0) break;
  }
  return { ids, truncated, info };
}
async function listViaOrdinalsWallet(fetchFn, addr) {
  const j = await getJson(fetchFn, `https://turbo.ordinalswallet.com/wallet/${addr}/inscriptions`);
  if (!Array.isArray(j)) throw new Error('unexpected reply');
  const info = new Map();
  for (const x of j) if (x && x.id) info.set(String(x.id).toLowerCase(), {
    contentType: typeof x.content_type === 'string' ? x.content_type : null,
    num: Number.isInteger(x.num) ? x.num : null,
    label: x.meta && typeof x.meta.name === 'string' ? x.meta.name.slice(0, 80) : null,
    labelCollection: x.collection && typeof x.collection.name === 'string' ? x.collection.name.slice(0, 60) : null,
  });
  return { ids: j.filter(x => x && x.id).map(x => String(x.id).toLowerCase()), truncated: false, info };
}

// Returns { ok, source, ids, truncated, errors }. Never throws for a network failure.
export async function listInscriptions(address, opts = {}) {
  const fetchFn = getFetch(opts.fetch);
  const errors = [];
  const tries = [['xverse', listViaXverse], ['ordinalswallet', listViaOrdinalsWallet]];
  for (const [key, fn] of tries) {
    if (opts.skip && opts.skip.includes(key)) { errors.push(key + ': skipped'); continue; }
    try {
      const r = await fn(fetchFn, address);
      return { ok: true, source: key, ids: [...new Set(r.ids)], truncated: r.truncated, info: r.info || new Map(), errors };
    } catch (e) {
      errors.push(key + ': ' + (e && e.name === 'AbortError' ? 'timed out' : (e && e.message) || String(e)));
    }
  }
  return { ok: false, source: null, ids: [], truncated: false, info: new Map(), errors };
}

// ─── Step 3: ask the chain who holds one inscription ──────────────────────
export function makeLimiter(perSecond) {
  let next = 0;
  const gap = 1000 / perSecond;
  return async function wait() {
    const now = Date.now();
    const at = Math.max(now, next);
    next = at + gap;
    if (at > now) await sleep(at - now);
  };
}

// Returns { confirmed: true | false | null, owner, host }. null = no host could answer.
export async function confirmOwner(id, address, opts = {}) {
  const fetchFn = getFetch(opts.fetch);
  const wait = opts.limiter || (async () => {});
  for (const host of (opts.hosts || OWNER_HOSTS)) {
    await wait();
    try {
      const j = await getJson(fetchFn, host + id);
      if (j && typeof j.address === 'string') {
        return { confirmed: j.address === address, owner: j.address, host: new URL(host).host };
      }
    } catch (e) { /* try the next host */ }
  }
  return { confirmed: null, owner: null, host: null };
}

// ─── The whole flow for one address ───────────────────────────────────────
// Returns:
//  { ok:true, address, source, inscriptionCount, truncated,
//    puppets:[{...puppet, ownerConfirmed:true, ownerHost}],   // in the hashlist AND owner confirmed
//    unconfirmed:[{...puppet, reason:'moved'|'unchecked', owner}],
//    errors:[] }
//  { ok:false, code:'bad-address'|'no-service', message, errors }
export async function findPuppets(addressInput, opts = {}) {
  const r = await findNfts(addressInput, { ...opts, lists: [] });
  if (r.ok) { delete r.others; delete r.notPictures; }
  return r;
}

// The NFT verse: one scan of the address finds the puppets (owner-checked, as before) and
// every other picture inscription it holds. Those come back in `others`, members of a known
// collection first, NOT owner-checked yet: check the one the player picks with confirmOwner.
//   opts: { collection (puppets), lists (MemberList[]), onProgress, fetch, maxOthers }
//   others: [{ collection, collectionName, kind:'member'|'ordinal', name, number, id,
//              inscriptionNumber, traits, contentType, labelBy }]
export async function findNfts(addressInput, opts = {}) {
  const collection = opts.collection;
  if (!collection) throw new Error('findNfts needs opts.collection');
  const lists = opts.lists || [];
  const address = normalizeAddress(addressInput);
  if (!address) {
    return { ok: false, code: 'bad-address', message: 'That does not look like a Bitcoin address.', errors: [] };
  }
  const progress = opts.onProgress || (() => {});
  progress({ step: 'list', address });
  const listed = await listInscriptions(address, opts);
  if (!listed.ok) {
    return {
      ok: false, code: 'no-service', address,
      message: 'Could not reach Xverse or Ordinals Wallet to read this address. Try again in a minute, or test drive a puppet by number.',
      errors: listed.errors,
    };
  }
  // Step 2: puppets by the hashlist; everything else sorted into known collections or plain Ordinals
  const hits = [], members = [], ordinals = [];
  const seen = new Set();
  let notPictures = 0;
  for (const id of listed.ids) {
    const n = collection.numberOf(id);
    if (n !== null) { if (!seen.has(n)) { seen.add(n); hits.push(collection.puppet(n)); } continue; }
    const meta = listed.info.get(id) || {};
    const ct = meta.contentType || null;
    let item = null;
    for (const l of lists) { item = l.item(id); if (item) break; }
    if (ct && !isPictureType(ct)) { notPictures++; continue; }
    if (item) { members.push({ ...item, contentType: ct, labelBy: 'list' }); continue; }
    if (!ct) continue;   // unknown type and unknown collection: skip rather than guess
    ordinals.push({
      collection: ORDINAL_KEY, collectionName: meta.labelCollection || 'Ordinal', kind: 'ordinal',
      name: meta.label || (meta.num != null ? 'Inscription #' + meta.num : 'Ordinal ' + shortId(id)),
      number: null, id, inscriptionNumber: meta.num != null ? meta.num : null, traits: [],
      contentType: ct, labelBy: meta.labelCollection || meta.label ? 'ordinalswallet' : null,
    });
  }
  hits.sort((a, b) => a.number - b.number);
  members.sort((a, b) => a.collectionName.localeCompare(b.collectionName) || (a.number || 0) - (b.number || 0));
  ordinals.sort((a, b) => (a.inscriptionNumber == null) - (b.inscriptionNumber == null) || (a.inscriptionNumber || 0) - (b.inscriptionNumber || 0));
  const maxOthers = opts.maxOthers || 120;
  const allOthers = members.concat(ordinals);
  progress({ step: 'confirm', address, found: hits.length, others: allOthers.length });
  const limiter = opts.limiter || makeLimiter(CONFIRMS_PER_SECOND);
  const puppets = [], unconfirmed = [];
  let done = 0;
  await Promise.all(hits.map(async p => {
    const c = await confirmOwner(p.id, address, { fetch: opts.fetch, limiter, hosts: opts.ownerHosts });
    done++;
    progress({ step: 'confirm', address, found: hits.length, others: allOthers.length, done });
    if (c.confirmed === true) puppets.push({ ...p, ownerConfirmed: true, ownerHost: c.host });
    else unconfirmed.push({ ...p, ownerConfirmed: false, reason: c.confirmed === false ? 'moved' : 'unchecked', owner: c.owner });
  }));
  puppets.sort((a, b) => a.number - b.number);
  unconfirmed.sort((a, b) => a.number - b.number);
  return {
    ok: true, address, source: listed.source, inscriptionCount: listed.ids.length,
    truncated: listed.truncated, puppets, unconfirmed,
    others: allOthers.slice(0, maxOthers), othersCut: Math.max(0, allOthers.length - maxOthers), notPictures,
    errors: listed.errors,
  };
}

// A puppet by number, no wallet: the "Test drive" path.
export function testDrive(collection, numberInput) {
  const n = Number(String(numberInput).trim().replace(/^#/, ''));
  const p = collection.puppet(n);
  if (!p) return { ok: false, message: `Type a number from 1 to ${collection.count}.` };
  return { ok: true, puppet: p };
}

// ─── Step 4: where the picture comes from ─────────────────────────────────
// bundled: a Set (or array) of puppet numbers shipped in art/puppets/.
export function imageSources(collection, puppet, bundled, baseUrl) {
  const def = collection.def || collection;
  const out = [];
  if (puppet.collection && puppet.collection !== def.key) {   // another collection / any Ordinal: chain only
    for (const h of CONTENT_HOSTS) out.push(h + puppet.id);
    return out;
  }
  const has = bundled && (bundled.has ? bundled.has(puppet.number) : bundled.includes(puppet.number));
  if (has) {
    const rel = def.bundledDir + puppet.number + def.bundledExt;
    out.push(baseUrl ? new URL(rel, baseUrl).href : rel);
  }
  for (const h of def.contentHosts) out.push(h + puppet.id);
  return out;
}

// Turn the flat one-colour background transparent, in place, on RGBA pixel data.
// Flood fill from the four corners, 4-connected, so pixels of the same colour that
// sit inside the puppet are kept. Pure function: works on any Uint8ClampedArray.
export function removeFlatBackground(data, w, h, tolerance = 12) {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let removed = 0;
  const corners = [0, w - 1, (h - 1) * w, (h - 1) * w + (w - 1)];
  const bg = [data[0], data[1], data[2]];
  for (const start of corners) {
    if (seen[start]) continue;
    const r0 = data[start * 4], g0 = data[start * 4 + 1], b0 = data[start * 4 + 2];
    // A picture that already has a see-through background (many other collections do):
    // grow through see-through pixels only, so a solid black outline at the edge is kept.
    const clear = data[start * 4 + 3] < 16;
    let sp = 0;
    stack[sp++] = start; seen[start] = 1;
    while (sp > 0) {
      const p = stack[--sp], i = p * 4;
      if (clear) { if (data[i + 3] >= 16) continue; }
      else {
        const d = Math.abs(data[i] - r0) + Math.abs(data[i + 1] - g0) + Math.abs(data[i + 2] - b0);
        if (d > tolerance) continue;
      }
      data[i + 3] = 0; removed++;
      const x = p % w, y = (p - x) / w;
      if (x > 0 && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < w - 1 && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && !seen[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
      if (y < h - 1 && !seen[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
    }
  }
  return { removed, background: bg };
}

// ─── Wallets ──────────────────────────────────────────────────────────────
// Written from the wallets' current docs. NOT YET TRIED WITH A LIVE WALLET:
// a wallet extension cannot be driven by the headless tests.
export function detectWallets(win = globalThis) {
  return {
    xverse: !!((win.XverseProviders && win.XverseProviders.BitcoinProvider) || win.BitcoinProvider),
    unisat: typeof win.unisat !== 'undefined',
  };
}

// Returns { ok:true, address, wallet:'xverse', method } or { ok:false, code, message }.
export async function connectXverse(opts = {}) {
  const win = opts.win || globalThis;
  if (!detectWallets(win).xverse) return { ok: false, code: 'not-found', message: 'Xverse not found' };
  let request;
  try {
    ({ request } = await (opts.importer || (u => import(/* @vite-ignore */ u)))(SATS_CONNECT_URL));
    if (typeof request !== 'function') throw new Error('no request()');
  } catch (e) {
    return { ok: false, code: 'no-library', message: 'Could not load the Xverse connector. Paste your address instead.' };
  }
  const USER_REJECTION = -32000;
  let lastError = null;
  try {
    const r = await request('wallet_connect', { addresses: ['ordinals', 'payment'], message: WALLET_MESSAGE });
    if (r && r.status === 'success') {
      const list = (r.result && r.result.addresses) || [];
      const a = list.find(x => x.purpose === 'ordinals');
      if (a && a.address) return { ok: true, address: a.address, wallet: 'xverse', method: 'wallet_connect' };
      lastError = { message: 'The wallet did not share an ordinals address.' };
    } else {
      lastError = (r && r.error) || { message: 'The wallet did not connect.' };
      if (lastError.code === USER_REJECTION) return { ok: false, code: 'cancelled', message: 'You closed the wallet window. Nothing was connected.' };
    }
  } catch (e) { lastError = e; }
  // Older Xverse builds: getAccounts
  try {
    const r = await request('getAccounts', { purposes: ['ordinals'], message: WALLET_MESSAGE });
    if (r && r.status === 'success') {
      const list = Array.isArray(r.result) ? r.result : [];
      const a = list.find(x => x.purpose === 'ordinals') || list[0];
      if (a && a.address) return { ok: true, address: a.address, wallet: 'xverse', method: 'getAccounts' };
    } else if (r && r.error) {
      lastError = r.error;
      if (lastError.code === USER_REJECTION) return { ok: false, code: 'cancelled', message: 'You closed the wallet window. Nothing was connected.' };
    }
  } catch (e) { lastError = e; }
  return { ok: false, code: 'failed', message: 'Xverse did not connect' + (lastError && lastError.message ? ': ' + lastError.message : '.') };
}

export async function connectUnisat(opts = {}) {
  const win = opts.win || globalThis;
  if (typeof win.unisat === 'undefined') return { ok: false, code: 'not-found', message: 'UniSat not found' };
  try {
    const accounts = await win.unisat.requestAccounts();
    const addr = Array.isArray(accounts) ? accounts[0] : null;
    if (!addr) return { ok: false, code: 'failed', message: 'UniSat did not share an address.' };
    return { ok: true, address: addr, wallet: 'unisat', method: 'requestAccounts' };
  } catch (e) {
    if (e && e.code === 4001) return { ok: false, code: 'cancelled', message: 'You closed the wallet window. Nothing was connected.' };
    return { ok: false, code: 'failed', message: 'UniSat did not connect' + (e && e.message ? ': ' + e.message : '.') };
  }
}

// On a phone, wallets work inside the wallet's own in-app browser.
export function xverseBrowserLink(pageUrl) {
  return 'https://connect.xverse.app/browser?url=' + encodeURIComponent(pageUrl);
}
