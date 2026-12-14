// What NFTs does a wallet hold, and does it still hold this one? One interface, three chains.
//   Bitcoin: keyless (Xverse / Ordinals Wallet lookups, the creators' own lists).
//   Ethereum: Alchemy NFT API (needs the owner's free key). CryptoPunks: keyless, read from the
//             Punks contract over a public node (they are not ERC-721).
//   Solana: Helius DAS (needs the owner's free key).
// Keys are read from KEYS_DIR (alchemy.txt, helius.txt; first line). Without a key that chain's
// lookup says so plainly. NV_FIXTURES=<dir> answers from saved responses instead (tests).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, KEYS_DIR } from './config.mjs';
import { COLLECTIONS, byKey, ethByContract, solByCollection, UNLISTED } from './collections.mjs';
import { Collection, MemberList, findNfts, confirmOwner, normalizeAddress } from '../puppet-import.js';

const FIX = process.env.NV_FIXTURES ? path.resolve(ROOT, process.env.NV_FIXTURES) : null;
const ETH_RPC = process.env.NV_ETH_RPC || 'https://ethereum-rpc.publicnode.com';
const PUNKS = '0xb47e3cd837ddf8e4c57f05d70ab865de6e193bbb';
const PUNKS_DATA = '0x16f5a35647d6f03d5d3da7b35409d65ba03af3b2';

export function key(name) {
  const env = process.env[name.toUpperCase() + '_KEY'];
  if (env) return env.trim();
  try { return fs.readFileSync(path.join(KEYS_DIR, name + '.txt'), 'utf8').split(/\r?\n/)[0].trim() || null; } catch { return null; }
}
export function chainStatus() {
  return {
    bitcoin: { lookup: true, note: '' },
    ethereum: { lookup: !!(FIX || key('alchemy')), punks: true, note: FIX || key('alchemy') ? '' : 'Ethereum NFT lookup switches on when the Alchemy key is added. CryptoPunks work now, by number.' },
    solana: { lookup: !!(FIX || key('helius')), note: FIX || key('helius') ? '' : 'Solana NFT lookup switches on when the Helius key is added.' },
  };
}
const fixture = name => { try { return JSON.parse(fs.readFileSync(path.join(FIX, name), 'utf8')); } catch { return null; } };
async function getJson(url, init = {}) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// ── Bitcoin ──
let btc = null;
function btcLists() {
  if (btc) return btc;
  const read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const puppets = new Collection({ key: 'bitcoin-puppets', name: 'Bitcoin Puppets', itemName: 'Bitcoin Puppet' }, read('data/puppets.json'));
  const lists = fs.readdirSync(path.join(ROOT, 'data')).filter(f => /^col-.*\.json$/.test(f)).map(f => new MemberList(read('data/' + f)));
  btc = { puppets, lists };
  return btc;
}
const ordImage = id => 'https://ord.xverse.app/content/' + id;
function btcItem(address, x, collectionKey) {
  const col = byKey[collectionKey];
  return {
    chain: 'bitcoin', address, collection: col ? col.key : UNLISTED.key, collectionName: col ? col.name : (x.collectionName || 'Ordinal'),
    token: x.id, number: x.number ?? null, name: x.name, image: ordImage(x.id), traits: x.traits || [], confirmed: !!x.ownerConfirmed,
  };
}
async function listBitcoin(address) {
  if (FIX) { const f = fixture('btc-' + address + '.json'); return f ? { ok: true, nfts: f.nfts.map(n => ({ ...n, address })) } : { ok: true, nfts: [] }; }
  const { puppets, lists } = btcLists();
  const r = await findNfts(address, { collection: puppets, lists, maxOthers: 60 });
  if (!r.ok) return { ok: false, message: r.message };
  const nfts = [
    ...r.puppets.map(p => btcItem(address, p, 'bitcoin-puppets')),
    ...r.others.map(o => btcItem(address, o, byKey[o.collection] ? o.collection : null)),
  ];
  return { ok: true, nfts, note: r.truncated ? 'This wallet holds a lot: only the first part was read.' : '' };
}

// ── Ethereum ──
function ethItem(address, n) {
  const contract = String(n.contract?.address || '').toLowerCase();
  const col = ethByContract[contract];
  const img = n.image?.pngUrl || n.image?.cachedUrl || n.image?.thumbnailUrl || n.image?.originalUrl || '';
  const attrs = n.raw?.metadata?.attributes;
  return {
    chain: 'ethereum', address, collection: col ? col.key : UNLISTED.key, collectionName: col ? col.name : (n.contract?.name || n.contract?.openSeaMetadata?.collectionName || 'Ethereum NFT'),
    token: contract + ':' + n.tokenId, number: n.tokenId, name: n.name || ((col ? col.item : n.contract?.name || 'NFT') + ' #' + n.tokenId), image: img,
    traits: Array.isArray(attrs) ? attrs.slice(0, 12).map(a => ({ type: String(a.trait_type ?? ''), value: String(a.value ?? '') })) : [], confirmed: true,
  };
}
async function listEthereum(address) {
  let j;
  if (FIX) j = fixture('eth-' + address.toLowerCase() + '.json') || { ownedNfts: [] };
  else {
    const k = key('alchemy');
    if (!k) return { ok: true, nfts: [], note: chainStatus().ethereum.note, needsKey: true };
    j = await getJson(`https://eth-mainnet.g.alchemy.com/nft/v3/${k}/getNFTsForOwner?owner=${address}&withMetadata=true&pageSize=100&excludeFilters[]=SPAM`);
  }
  const nfts = (j.ownedNfts || []).filter(n => n.image && (n.image.cachedUrl || n.image.pngUrl || n.image.originalUrl)).map(n => ethItem(address, n));
  nfts.sort((a, b) => (a.collection === 'unlisted') - (b.collection === 'unlisted'));
  return { ok: true, nfts };
}
async function ethCall(to, data) {
  if (FIX) { const f = fixture('ethcall.json') || {}; return f[to + ':' + data] || null; }
  const j = await getJson(ETH_RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }) });
  return j.result || null;
}
const u256 = n => BigInt(n).toString(16).padStart(64, '0');
export async function punkOwner(number) {
  if (FIX) { const f = fixture('punks.json') || {}; return f[number] ? f[number].owner.toLowerCase() : '0x0000000000000000000000000000000000000000'; }
  const r = await ethCall(PUNKS, '0x58178168' + u256(number));     // punkIndexToAddress(uint256)
  return r && r.length >= 66 ? '0x' + r.slice(-40).toLowerCase() : null;
}
export async function punkImage(number) {
  if (FIX) { const f = fixture('punks.json') || {}; return f[number] ? f[number].image : null; }
  const r = await ethCall(PUNKS_DATA, '0x74beb047' + u256(number)); // punkImageSvg(uint16) -> string
  if (!r || r.length < 130) return null;
  const hex = r.slice(2);
  const len = parseInt(hex.slice(64, 128), 16);
  return Buffer.from(hex.slice(128, 128 + len * 2), 'hex').toString('utf8');   // "data:image/svg+xml;utf8,<svg ...>"
}
async function punkItem(address, number) {
  const owner = await punkOwner(number);
  if (!owner) return { ok: false, message: 'Could not read the CryptoPunks contract just now. Try again in a minute.' };
  if (owner !== address.toLowerCase()) return { ok: false, message: `This wallet does not hold Punk #${number}.` };
  const svg = await punkImage(number);
  return { ok: true, nft: { chain: 'ethereum', address, collection: 'cryptopunks', collectionName: 'CryptoPunks', token: PUNKS + ':' + number, number: String(number), name: 'Punk #' + number, image: svg || '', traits: [], confirmed: true } };
}

// ── Solana ──
function solItem(address, a) {
  const g = (a.grouping || []).find(x => x.group_key === 'collection');
  const col = g ? solByCollection[g.group_value] : null;
  const files = a.content?.files || [];
  const img = files[0]?.cdn_uri || a.content?.links?.image || files[0]?.uri || '';
  const name = a.content?.metadata?.name || (col ? col.item : 'Solana NFT');
  const m = /#\s*0*(\d+)\s*$/.exec(name);
  const attrs = a.content?.metadata?.attributes;
  return {
    chain: 'solana', address, collection: col ? col.key : UNLISTED.key, collectionName: col ? col.name : (g?.collection_metadata?.name || 'Solana NFT'),
    token: a.id, number: m ? m[1] : null, name, image: img,
    traits: Array.isArray(attrs) ? attrs.slice(0, 12).map(x => ({ type: String(x.trait_type ?? ''), value: String(x.value ?? '') })) : [], confirmed: true,
  };
}
async function heliusRpc(method, params) {
  const k = key('helius');
  const j = await getJson(`https://mainnet.helius-rpc.com/?api-key=${k}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 'nv', method, params }) });
  return j.result;
}
async function listSolana(address) {
  let res;
  if (FIX) res = (fixture('sol-' + address + '.json') || { result: { items: [] } }).result;
  else {
    if (!key('helius')) return { ok: true, nfts: [], note: chainStatus().solana.note, needsKey: true };
    res = await heliusRpc('getAssetsByOwner', { ownerAddress: address, page: 1, limit: 100, displayOptions: { showCollectionMetadata: true } });
  }
  const nfts = (res.items || []).filter(a => !a.burnt && (a.interface || '').match(/NFT|ProgrammableNFT|V1_NFT|MplCoreAsset/i)).map(a => solItem(address, a)).filter(n => n.image);
  nfts.sort((a, b) => (a.collection === 'unlisted') - (b.collection === 'unlisted'));
  return { ok: true, nfts };
}

// ── the interface ──
export async function listNfts(chain, address) {
  try {
    if (chain === 'bitcoin') return await listBitcoin(address);
    if (chain === 'ethereum') return await listEthereum(address);
    if (chain === 'solana') return await listSolana(address);
  } catch (e) {
    return { ok: false, message: 'The NFT lookup did not answer. Try again in a minute.', error: String(e.message || e) };
  }
  return { ok: false, message: 'Unknown chain.' };
}
export { punkItem };

// Does this wallet still hold this NFT? true / false / null (could not check).
export async function stillOwns(n) {
  try {
    if (FIX) {
      if (n.chain === 'ethereum' && n.collection === 'cryptopunks') return (await punkOwner(n.number)) === n.address.toLowerCase();
      const name = { bitcoin: 'btc-' + n.address, ethereum: 'eth-' + n.address.toLowerCase(), solana: 'sol-' + n.address }[n.chain] + '.json';
      const f = fixture(name);
      if (!f) return false;
      if (n.chain === 'bitcoin') return f.nfts.some(x => x.token === n.token);
      if (n.chain === 'ethereum') return (f.ownedNfts || []).some(x => (String(x.contract.address).toLowerCase() + ':' + x.tokenId) === n.token);
      return (f.result.items || []).some(x => x.id === n.token);
    }
    if (n.chain === 'bitcoin') return (await confirmOwner(n.token, n.address)).confirmed;
    if (n.chain === 'ethereum') {
      const [contract, tokenId] = n.token.split(':');
      if (contract === PUNKS) return (await punkOwner(tokenId)) === n.address.toLowerCase();
      const k = key('alchemy'); if (!k) return null;
      const j = await getJson(`https://eth-mainnet.g.alchemy.com/nft/v3/${k}/getOwnersForNFT?contractAddress=${contract}&tokenId=${tokenId}`);
      return (j.owners || []).map(x => x.toLowerCase()).includes(n.address.toLowerCase());
    }
    if (n.chain === 'solana') {
      if (!key('helius')) return null;
      const a = await heliusRpc('getAsset', { id: n.token });
      return a?.ownership?.owner === n.address;
    }
  } catch { return null; }
  return null;
}

// Check that a pick the page sends back is one the lookup really returned for this wallet.
export async function findInWallet(chain, address, token) {
  const r = await listNfts(chain, address);
  if (!r.ok) return { ok: false, message: r.message };
  const n = r.nfts.find(x => x.token === token);
  if (!n) return { ok: false, message: 'That NFT is not in this wallet.' };
  if (!n.confirmed) {
    const own = await stillOwns(n);
    if (own !== true) return { ok: false, message: own === false ? 'The chain says this wallet no longer holds that one.' : 'Could not confirm the owner just now. Try again in a minute.' };
  }
  return { ok: true, nft: n };
}
export function validAddress(chain, a) {
  if (typeof a !== 'string') return null;
  a = a.trim();
  if (chain === 'bitcoin') return normalizeAddress(a);
  if (chain === 'ethereum') return /^0x[0-9a-fA-F]{40}$/.test(a) ? a.toLowerCase() : null;
  if (chain === 'solana') return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) ? a : null;
  return null;
}
export { COLLECTIONS };
