// Run the LIVE city for the public site, on this machine:
//   1. the game server on 127.0.0.1:5923 with its own data folder (.data-live), so local tests never touch real players
//   2. a cloudflared quick tunnel to it (a temporary public https address)
//   3. every 45 s, tell the public site that address (POST <site>/api/door with the door key)
// Restarts either part if it stops. Stop everything with Ctrl+C (or by this process's PID).
//   node tools/public.mjs                       site https://nftverse.tech
//   SITE=http://localhost:5922 node tools/public.mjs   the local copy (tools/dist-serve.mjs)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = (process.env.SITE || 'https://nftverse.tech').replace(/\/+$/, '');
// where to report the address: the site itself, or its netlify.app name while the domain's DNS is still pointing elsewhere
const DOOR_SITE = (process.env.DOOR_SITE || SITE).replace(/\/+$/, '');
const PORT = Number(process.env.LIVE_PORT || 5923);
const KEYS_DIR = process.env.KEYS_DIR || 'C:\\Users\\User\\keys\\nftverse';
const DATA = process.env.LIVE_DATA || path.join(ROOT, '.data-live');
const KEY = fs.readFileSync(path.join(KEYS_DIR, 'door-key.txt'), 'utf8').split(/\r?\n/)[0].trim();
if (KEY.length < 32) throw new Error('door-key.txt must hold one line of 32+ characters');
fs.mkdirSync(path.join(ROOT, '.run'), { recursive: true });
const log = fs.createWriteStream(path.join(ROOT, '.run', 'public.log'), { flags: 'a' });
let said = '';
const say = t => { const line = new Date().toISOString().replace('T', ' ').slice(0, 19) + '  ' + t; if (t !== said) console.log(line); said = t; log.write(line + '\n'); };

let server = null, tunnel = null, url = null, stopping = false;
function startServer() {
  server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, windowsHide: true, env: { ...process.env, PORT: String(PORT), NV_DATA: DATA, PUBLIC_URL: SITE, KEYS_DIR } });
  server.stdout.on('data', d => log.write('[server] ' + d)); server.stderr.on('data', d => log.write('[server!] ' + d));
  server.on('exit', c => { if (stopping) return; say('game server stopped (code ' + c + '), restarting in 5 s'); setTimeout(startServer, 5000); });
  say('game server starting on 127.0.0.1:' + PORT + ' (data: ' + path.relative(ROOT, DATA) + ')');
}
function startTunnel() {
  url = null;
  tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:' + PORT], { windowsHide: true });
  const on = d => { log.write('[tunnel] ' + d); const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(d)); if (m && m[0] !== url) { url = m[0]; say('tunnel is up: ' + url); setTimeout(beat, 4000); } };
  tunnel.stdout.on('data', on); tunnel.stderr.on('data', on);
  tunnel.on('error', () => say('cloudflared could not start'));
  tunnel.on('exit', c => { if (stopping) return; url = null; say('tunnel stopped (code ' + c + '), restarting in 5 s'); setTimeout(startTunnel, 5000); });
}
async function beat() {
  if (!url) return;
  try {
    const r = await fetch(DOOR_SITE + '/api/door', { method: 'POST', headers: { 'content-type': 'application/json', 'x-door-key': KEY }, body: JSON.stringify({ url }), signal: AbortSignal.timeout(20000) });
    say(r.ok ? 'open: ' + DOOR_SITE + ' knows where the city is' : 'the site refused the address: HTTP ' + r.status);
  } catch { say('could not reach ' + DOOR_SITE + ', will try again'); }
}
function stop() { stopping = true; say('stopping'); try { server?.kill(); } catch { } try { tunnel?.kill(); } catch { } setTimeout(() => process.exit(0), 500); }
process.on('SIGINT', stop); process.on('SIGTERM', stop);

say('NFTVERSE live city for ' + SITE + ' (runner pid ' + process.pid + ')');
startServer();
setTimeout(startTunnel, 2500);
setInterval(beat, 45000);
