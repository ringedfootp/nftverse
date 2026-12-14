// The city: one persistent room everybody walks around in.
// The page moves its own character at once (so it feels instant) and reports where it is;
// the server checks every step against the same speed and walls and snaps back anything
// faster than walking or inside a wall. Chat goes through the filter and rate limit.
import fs from 'node:fs';
import path from 'node:path';
import { Room } from '@colyseus/core';
import { schema, t } from '@colyseus/schema';
import { ROOT } from './config.mjs';
import { parseMap, feetHit, SPEED, TILE, SKINS } from '../lib/world.mjs';
import { cleanText, makeBucket, take } from './chat.mjs';

export const MAP = parseMap(JSON.parse(fs.readFileSync(path.join(ROOT, 'maps', 'city.tmj'), 'utf8')));
const SPAWN = MAP.objects.find(o => o.type === 'spawn');
export { SKINS };

export const Player = schema({
  name: t.string(),
  verse: t.uint32(),          // Verse ID, 0 for a guest
  skin: t.uint8(),            // default body (Kenney character 0-5)
  nft: t.string(),            // URL of the holder's portrait, '' if none
  label: t.string(),          // e.g. "NodeMonkes #1563", '' if none
  faction: t.string(),        // collection key, '' if none
  color: t.string(),          // faction colour for the name tag
  x: t.float32(),
  y: t.float32(),
  dir: t.uint8(),             // 0 down, 1 left, 2 right, 3 up
  moving: t.boolean(),
}, 'Player');

export const CityState = schema({
  players: t.map(Player),
  online: t.uint16(),
}, 'CityState');

// hooks other parts of the server fill in (accounts, invites) without this file knowing them
export const cityHooks = { identify: null, onChat: null, onJoin: null, onMove: null, rooms: new Set() };

export class CityRoom extends Room {
  maxClients = 200;
  maxMessagesPerSecond = 40;

  onCreate() {
    this.state = new CityState();
    this.state.online = 0;
    this.history = [];
    this.side = new Map();   // sessionId -> { budget, at, bucket, verse }
    cityHooks.rooms.add(this);

    this.onMessage('move', (client, m) => this.move(client, m));
    this.onMessage('chat', (client, text) => this.chat(client, text));
    this.onMessage('*', () => {});
  }

  async onJoin(client, options = {}) {
    if (options.spectate) { client.userData = { spectator: true }; client.send('history', this.history); return; }
    let who = null;
    if (options.session && cityHooks.identify) who = await cityHooks.identify(options.session, options);
    const p = new Player();
    const skin = Number(options.skin);
    p.skin = Number.isInteger(skin) && skin >= 0 && skin < SKINS ? skin : Math.floor(Math.random() * SKINS);
    if (who) {
      p.name = who.tag; p.verse = who.verse; p.nft = who.nft || ''; p.label = who.label || '';
      p.faction = who.faction || ''; p.color = who.color || ''; if (Number.isInteger(who.skin)) p.skin = who.skin;
    } else {
      p.name = 'Guest ' + String(1000 + Math.floor(Math.random() * 9000));
      p.verse = 0; p.nft = ''; p.label = ''; p.faction = ''; p.color = '';
    }
    // spread arrivals around the spawn point so people don't stack
    let x = SPAWN.x + 8, y = SPAWN.y + 12;
    for (let k = 0; k < 20; k++) {
      const cx = SPAWN.x + 8 + (Math.random() * 6 - 3) * TILE, cy = SPAWN.y + 12 + (Math.random() * 3 - 1) * TILE;
      if (!feetHit(MAP, cx, cy)) { x = cx; y = cy; break; }
    }
    p.x = x; p.y = y; p.dir = 0; p.moving = false;
    this.state.players.set(client.sessionId, p);
    this.state.online = this.state.players.size;
    this.side.set(client.sessionId, { budget: SPEED, at: Date.now(), bucket: makeBucket(), verse: p.verse });
    client.userData = { spectator: false, verse: p.verse };
    client.send('history', this.history);
    client.send('you', { id: client.sessionId, name: p.name, verse: p.verse });
    cityHooks.onJoin?.(this, client);
  }

  onLeave(client) {
    if (client.userData?.spectator) return;
    this.state.players.delete(client.sessionId);
    this.side.delete(client.sessionId);
    this.state.online = this.state.players.size;
  }

  onDispose() { cityHooks.rooms.delete(this); }

  move(client, m) {
    const p = this.state.players.get(client.sessionId);
    const s = this.side.get(client.sessionId);
    if (!p || !s || !m || typeof m !== 'object') return;
    const x = Number(m.x), y = Number(m.y);
    const now = Date.now();
    s.budget = Math.min(SPEED * 1.0, s.budget + SPEED * 1.3 * (now - s.at) / 1000);
    s.at = now;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const dist = Math.hypot(x - p.x, y - p.y);
    if (dist > s.budget + 4 || feetHit(MAP, x, y)) {
      client.send('snap', { x: p.x, y: p.y });
      return;
    }
    s.budget -= dist;
    p.x = x; p.y = y;
    const dir = Number(m.dir);
    p.dir = dir >= 0 && dir <= 3 ? dir | 0 : 0;
    p.moving = !!m.moving;
    cityHooks.onMove?.(this, client, p);
  }

  chat(client, raw) {
    const p = this.state.players.get(client.sessionId);
    const s = this.side.get(client.sessionId);
    if (!p || !s) return;
    if (!take(s.bucket)) { client.send('notice', { text: 'Slow down a little: one message every few seconds.' }); return; }
    const text = cleanText(raw);
    if (!text) return;
    const line = { id: client.sessionId, name: p.name, verse: p.verse, color: p.color, text, t: Date.now() };
    this.history.push(line);
    if (this.history.length > 30) this.history.shift();
    this.broadcast('chat', line);
    if (cityHooks.onChat) cityHooks.onChat(line);
  }
}
