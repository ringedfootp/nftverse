// NFTVERSE server: the pages, the API and the live multiplayer rooms, on one port.
//   node server.mjs            (http://localhost:5920/)
// Local only: it listens on 127.0.0.1 and forwards ::1 to it, so "localhost" works either way.
// Before listening it knocks on both addresses and refuses to start if anything answers,
// so it can never sit in front of (or behind) another project.
import http from 'node:http';
import net from 'node:net';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { PORT, HOST, PRODUCT, VERSION } from './server/config.mjs';
import { CityRoom } from './server/city-room.mjs';
import { makeHandler } from './server/http.mjs';
import { registerRooms } from './server/rooms.mjs';

function answers(host) {
  return new Promise(resolve => {
    const s = net.connect({ host, port: PORT });
    const done = v => { s.destroy(); resolve(v); };
    s.setTimeout(1500, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

const local = HOST === '127.0.0.1';
const probe = local ? ['127.0.0.1', '::1'] : [HOST];
const taken = [];
for (const h of probe) if (await answers(h)) taken.push(h);
if (taken.length) {
  console.error(`Port ${PORT} already answers on ${taken.join(' and ')}. Not starting. Find what owns it first.`);
  process.exit(1);
}

const httpServer = http.createServer();
const handler = await makeHandler();
const game = new Server({
  transport: new WebSocketTransport({ server: httpServer, pingInterval: 5000, pingMaxRetries: 3 }),
  greet: false,
  express: app => { app.disable('x-powered-by'); app.use(handler); },
});
game.define('city', CityRoom);
await registerRooms(game);
await game.listen(PORT, HOST);

if (local) {
  // ::1 forwarder, so http://localhost:5920/ reaches us whichever address the browser picks
  const fwd = net.createServer(sock => {
    const up = net.connect({ host: '127.0.0.1', port: PORT });
    sock.pipe(up).pipe(sock);
    const close = () => { sock.destroy(); up.destroy(); };
    sock.on('error', close); up.on('error', close);
  });
  fwd.on('error', e => console.error('IPv6 loopback forward off:', e.code));
  fwd.listen({ host: '::1', port: PORT, ipv6Only: true });
}
console.log(`${PRODUCT} ${VERSION} on http://localhost:${PORT}/  (pid ${process.pid})`);
