// Serve dist/ locally exactly as Netlify will: plain files first, the short page addresses from netlify.toml,
// and /api/*, /portraits/*, /card/*, /u/* through the same relay function file.
//   node tools/build-netlify.mjs && node tools/dist-serve.mjs        http://localhost:5922
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), DIST = path.join(ROOT, 'dist'), PORT = +process.env.SITE_PORT || 5922;
if (!process.env.NV_DOOR_KEY) { try { process.env.NV_DOOR_KEY = fs.readFileSync(path.join(process.env.KEYS_DIR || 'C:\\Users\\User\\keys\\nftverse', 'door-key.txt'), 'utf8').split(/\r?\n/)[0].trim(); } catch { } }
const { default: relay } = await import(pathToFileURL(path.join(DIST, 'netlify', 'functions', 'relay.mjs')).href);
const PAGES = { '/board': 'client/board.html', '/gallery': 'client/gallery.html', '/prizes': 'client/prizes.html', '/admin': 'client/admin.html' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.tmj': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.ogg': 'audio/ogg', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
const FN = /^\/(api|portraits|card|u)\//;
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost:' + PORT);
  let p; try { p = decodeURIComponent(u.pathname); } catch { res.writeHead(400); return res.end(); }
  const file = p === '/' ? 'index.html' : PAGES[p] || p.slice(1);
  const f = path.join(DIST, file);
  if (f.startsWith(DIST + path.sep) && !file.startsWith('netlify') && !/^(node_modules|package)/.test(file) && fs.existsSync(f) && fs.statSync(f).isFile()) {
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); return fs.createReadStream(f).pipe(res);
  }
  if (!FN.test(p)) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
  const chunks = []; for await (const c of req) chunks.push(c);
  const headers = {}; for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && !['host', 'connection', 'content-length'].includes(k)) headers[k] = v;
  try {
    const r = await relay(new Request(u.href, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) }), { ip: req.socket.remoteAddress });
    const h = Object.fromEntries(r.headers); delete h['netlify-cdn-cache-control']; delete h['content-encoding']; delete h['content-length'];
    res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error('relay error', e); res.writeHead(502); res.end(); }
}).listen(PORT, '127.0.0.1', () => console.log('NFTVERSE public copy on http://localhost:' + PORT));
