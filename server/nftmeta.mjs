// Reading NFT metadata keylessly: eth_call over a public node (with retries), ABI strings,
// tokenURI JSON in data: / https / ipfs / ar form (IPFS through gateways that still serve servers).
import { fetchAny } from './portrait.mjs';
const ETH_RPC = process.env.NV_ETH_RPC || 'https://ethereum-rpc.publicnode.com';
export const u256 = n => BigInt(n).toString(16).padStart(64, '0');
export async function ethCall(to, data, tries = 3) {
  for (let i = 1; ; i++) {
    try { const r = await ethCallOnce(to, data); if (r && r.length > 2) return r; throw new Error('empty answer'); }
    catch (e) { if (i >= tries) throw e; await new Promise(r => setTimeout(r, 800 * i)); }
  }
}
async function ethCallOnce(to, data) {
  const r = await fetch(ETH_RPC, { method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }) });
  return (await r.json()).result;
}
export function abiString(hex) {
  const b = Buffer.from(hex.slice(2), 'hex');
  const off = Number(BigInt('0x' + b.subarray(0, 32).toString('hex')));
  const len = Number(BigInt('0x' + b.subarray(off, off + 32).toString('hex')));
  return b.subarray(off + 32, off + 32 + len).toString('utf8');
}
export async function readJson(uri) {
  if (uri.startsWith('data:application/json;base64,')) return JSON.parse(Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64').toString('utf8'));
  if (uri.startsWith('data:application/json')) { const body = uri.slice(uri.indexOf(',') + 1); try { return JSON.parse(body); } catch { return JSON.parse(decodeURIComponent(body)); } }
  const url = uri.replace(/^ar:\/\//, 'https://arweave.net/');
  return fetchAny(url, async u => { const r = await fetch(u, { signal: AbortSignal.timeout(Number(process.env.NV_FETCH_MS) || 20000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
}
// tokenURI(uint256) -> metadata JSON
export async function tokenMeta(contract, token) { return readJson(abiString(await ethCall(contract, '0xc87b56dd' + u256(token)))); }
