// NFTVERSE public site relay (Netlify Function; also run by tools/dist-serve.mjs for the local copy).
// The pages and pictures are plain files on Netlify. The live city runs on the owner's machine, reached through a
// cloudflared tunnel whose address changes on every restart. The machine reports that address here every 45 seconds
// (POST /api/door with the door key) and this function keeps it in Netlify Blobs.
//   GET  /api/door        where the live rooms are: { url } or { resting: true }
//   /api/*, /portraits/*, /card/*, /u/*   passed on to the machine (with the visitor's address, signed by the door key)
// tools/build-netlify.mjs copies this file to dist/netlify/functions/relay.mjs.
const KEY = () => (globalThis.Netlify ? Netlify.env.get('NV_DOOR_KEY') : process.env.NV_DOOR_KEY) || '';
const FRESH_MS = 150000;
const VERSION = /*VERSION*/'dev';
const json = (code, obj, extra) => new Response(JSON.stringify(obj), { status: code, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(extra || {}) } });
const sameKey = (a, b) => { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

let _store = null;
async function store() {
  if (_store) return _store;
  if (globalThis.Netlify) {
    const { getStore } = await import('@netlify/blobs'), s = getStore({ name: 'nftverse', consistency: 'strong' });
    _store = { get: k => s.get(k, { type: 'json' }), set: (k, v) => s.setJSON(k, v) };
  } else {   // the local copy: a folder
    const fs = await import('node:fs'), path = await import('node:path');
    const dir = process.env.NV_LOCAL_STORE || path.join(process.cwd(), '.run', 'site-store'); fs.mkdirSync(dir, { recursive: true });
    const f = k => path.join(dir, k.replace(/[^a-z0-9.-]/gi, '_') + '.json');
    _store = { get: async k => { try { return JSON.parse(fs.readFileSync(f(k), 'utf8')); } catch { return null; } }, set: async (k, v) => fs.writeFileSync(f(k), JSON.stringify(v)) };
  }
  return _store;
}
let doorAt = 0, doorUrl = null;
async function door() {
  if (Date.now() - doorAt < 5000) return doorUrl;
  let d = null; try { d = await (await store()).get('door'); } catch { }
  doorAt = Date.now(); doorUrl = d && d.url && Date.now() - d.at < FRESH_MS ? d.url : null;
  return doorUrl;
}

const PASS_REQ = ['content-type', 'authorization', 'x-owner-key', 'accept'];
const PASS_RES = ['content-type', 'cache-control', 'content-language', 'retry-after'];

export default async function relay(req, ctx) {
  const u = new URL(req.url);
  if (u.pathname === '/api/door') {
    if (req.method === 'POST') {
      const k = KEY();
      if (k.length < 32 || !sameKey(req.headers.get('x-door-key') || '', k)) return json(404, { error: 'Not found.' });
      let b; try { b = await req.json(); } catch { return json(400, { error: 'Unreadable.' }); }
      const url = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(b.url || '') || (!globalThis.Netlify && /^https?:\/\/[a-z0-9.:-]+$/i.test(b.url || '')) ? b.url : null;
      await (await store()).set('door', { url, at: Date.now() }); doorAt = 0;
      return json(200, { ok: true, url });
    }
    const d = await door();
    return d ? json(200, { url: d }) : json(200, { url: null, resting: true });
  }

  const d = await door();
  if (!d) {
    if (u.pathname.startsWith('/u/')) {   // a profile link while the machine is off: the page still opens and says so
      const r = await fetch(new URL('/client/profile.html', u)); return new Response(await r.text(), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    if (u.pathname === '/api/config') return json(200, { product: 'NFTVERSE', version: VERSION, resting: true });   // the page's name and version still show
    if (u.pathname.startsWith('/api/')) return json(503, { error: 'The city is resting right now. It opens again soon.', resting: true });
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  }

  const headers = { 'x-door-key': KEY(), 'x-nv-ip': (ctx && ctx.ip) || req.headers.get('x-nf-client-connection-ip') || '' };
  for (const h of PASS_REQ) { const v = req.headers.get(h); if (v) headers[h] = v; }
  let r;
  try {
    r = await fetch(d + u.pathname + u.search, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.arrayBuffer(), redirect: 'manual', signal: AbortSignal.timeout(9000) });
  } catch {
    doorAt = 0;
    return u.pathname.startsWith('/api/') ? json(503, { error: 'The city did not answer. Try again in a moment.', resting: true }) : new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  }
  const out = {};
  for (const h of PASS_RES) { const v = r.headers.get(h); if (v) out[h] = v; }
  // a portrait's file name is the hash of its picture, so the CDN may keep it for good
  if (r.status === 200 && u.pathname.startsWith('/portraits/')) out['netlify-cdn-cache-control'] = 'public, s-maxage=31536000, durable';
  return new Response(r.body, { status: r.status, headers: out });
}
export const config = { path: ['/api/*', '/portraits/*', '/card/*', '/u/*'], preferStatic: true };
