// NFT picture -> the character's portrait. The holder's real picture is never redrawn:
// it is fetched once, its flat background is made see-through, it is trimmed and scaled
// to a 48x48 pixel-crisp PNG and cached in .data/portraits/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import sharp from 'sharp';
import { DATA_DIR } from './config.mjs';
import { removeFlatBackground } from '../puppet-import.js';

export const PORTRAIT_DIR = path.join(DATA_DIR, 'portraits');
fs.mkdirSync(PORTRAIT_DIR, { recursive: true });
const SIZE = 48;
const MAX_BYTES = 8 * 1024 * 1024;
const LOCAL_OK = !!process.env.NV_FIXTURES;   // tests serve their pictures from this server

// ipfs.io and dweb.link answer 429 to servers since 2025 ("service worker gateway only"); these still serve files
export const IPFS_GATEWAYS = ['https://gateway.pinata.cloud/ipfs/', 'https://ipfs.filebase.io/ipfs/', 'https://4everland.io/ipfs/'];
const ipfsPath = u => { let m = /^ipfs:\/\/(?:ipfs\/)?(.*)$/.exec(u); if (m) return m[1]; m = /^https:\/\/[^/]+\/ipfs\/(.*)$/.exec(u); return m ? m[1] : null; };
const IPFS = u => u.replace(/^ar:\/\//, 'https://arweave.net/');
// try each gateway for ipfs:// (and ipfs.io-style) links
export async function fetchAny(url, fetchOne) {
  const p = /^ipfs:\/\//.test(url) || /^https:\/\/(ipfs\.io|dweb\.link|cloudflare-ipfs\.com)\/ipfs\//.test(url) ? ipfsPath(url) : null;
  if (!p) return fetchOne(url);
  let err;
  for (const g of IPFS_GATEWAYS) { try { return await fetchOne(g + p); } catch (e) { err = e; } }
  throw err;
}
// 24/32-bit uncompressed BMP (Moonbirds keep theirs on-chain as BMP; sharp cannot read BMP)
function decodeBmp(b) {
  const off = b.readUInt32LE(10), w = b.readInt32LE(18), hRaw = b.readInt32LE(22), bpp = b.readUInt16LE(28), comp = b.readUInt32LE(30);
  if ((bpp !== 24 && bpp !== 32) || (comp !== 0 && comp !== 3) || w <= 0 || w > 4096 || Math.abs(hRaw) > 4096) throw new Error('unsupported BMP');
  const h = Math.abs(hRaw), stride = Math.ceil(w * bpp / 32) * 4, out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = off + (hRaw > 0 ? h - 1 - y : y) * stride;
    for (let x = 0; x < w; x++) { const i = row + x * (bpp / 8), o = (y * w + x) * 4; out[o] = b[i + 2]; out[o + 1] = b[i + 1]; out[o + 2] = b[i]; out[o + 3] = 255; }
  }
  return { data: out, info: { width: w, height: h, channels: 4 } };
}
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const s = ip.toLowerCase();
  return s === '::1' || s === '::' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe80') || s.startsWith('::ffff:127.') || s.startsWith('::ffff:10.') || s.startsWith('::ffff:192.168.');
}

// Fetch a picture from the public internet only (no local or private addresses), size-capped.
export async function fetchPicture(url) { return fetchAny(url, fetchPictureOne); }
async function fetchPictureOne(url) {
  if (typeof url !== 'string' || !url) throw new Error('no picture');
  if (url.startsWith('data:image/')) {
    const m = /^data:image\/[\w.+-]+(;base64)?(;utf8)?,(.*)$/s.exec(url);
    if (!m) throw new Error('bad data url');
    return m[1] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3].startsWith('<') ? encodeURIComponent(m[3]) : m[3]), 'utf8');
  }
  let u = new URL(IPFS(url));
  for (let hop = 0; hop < 4; hop++) {
    const local = LOCAL_OK && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
    if (!local) {
      if (u.protocol !== 'https:') throw new Error('only https pictures');
      const ips = await dns.lookup(u.hostname, { all: true });
      if (!ips.length || ips.some(x => privateIp(x.address))) throw new Error('blocked address');
    }
    const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(Number(process.env.NV_FETCH_MS) || 15000), headers: { 'user-agent': 'nftverse-portrait/1' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location'), u); continue; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const type = r.headers.get('content-type') || '';
    if (!/^image\//.test(type) && !/octet-stream/.test(type)) throw new Error('not a picture');
    const len = Number(r.headers.get('content-length') || 0);
    if (len > MAX_BYTES) throw new Error('picture too big');
    const chunks = []; let n = 0;
    for await (const c of r.body) { n += c.length; if (n > MAX_BYTES) throw new Error('picture too big'); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  throw new Error('too many redirects');
}

// Returns '/portraits/<hash>.png'. Same picture URL -> same file (made once).
export async function makePortrait(url) {
  const id = crypto.createHash('sha256').update(url).digest('hex').slice(0, 32);
  const file = path.join(PORTRAIT_DIR, id + '.png');
  const pub = '/portraits/' + id + '.png';
  if (fs.existsSync(file)) return pub;
  const buf = await fetchPicture(url);
  const bmp = buf[0] === 0x42 && buf[1] === 0x4d ? decodeBmp(buf) : null;
  let img = bmp ? sharp(bmp.data, { raw: bmp.info }) : sharp(buf, { animated: false, limitInputPixels: 40e6, density: 72 });
  const meta = bmp ? { format: 'raw' } : await img.metadata();
  // vector pictures (SVG punks, Nouns) are rendered at a size that keeps their pixels whole
  if (meta.format === 'svg') img = sharp(buf, { density: Math.max(72, Math.round(72 * 240 / Math.max(meta.width || 24, meta.height || 24))) });
  let { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  // big photos are brought down first so the flood fill stays quick
  if (info.width > 512 || info.height > 512) {
    ({ data, info } = await sharp(data, { raw: info }).resize(512, 512, { fit: 'inside', kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true }));
  }
  removeFlatBackground(data, info.width, info.height, 18);
  let cut = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
  try { cut = sharp(await cut.trim({ threshold: 1 }).png().toBuffer()); } catch { /* nothing to trim */ }
  const m2 = await cut.metadata();
  const small = Math.max(m2.width, m2.height) <= 96;
  const out = await cut.resize(SIZE, SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: small ? 'nearest' : 'lanczos3' }).png({ compressionLevel: 9 }).toBuffer();
  fs.writeFileSync(file, out);
  return pub;
}
