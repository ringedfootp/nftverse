// JPEG Wars room. The server moves everyone from their stick input, throws for them, moves the
// JPEGs, closes the ring and decides who is out. Teams are collections (a holder's NFT); free
// characters form the "Free agents" team. If everyone is on one team it is every player for
// themselves. Practice puts you against labelled training dummies that do not throw back.
import { schema, t } from '@colyseus/schema';
import { LobbyRoom } from './lobby-room.mjs';
import { WARS, W, H, CX, CY, move, sight, zoneR, spawns } from '../lib/wars.mjs';
import { recordMatch } from './games.mjs';
import { byKey } from './collections.mjs';

const TICK = 50;                       // ms
const COLORS = 5;                      // team colours in the Kenney sheet: grey, green, blue, red, orange

export const Fighter = schema({
  name: t.string(), verse: t.uint32(), nft: t.string(), team: t.string(), teamName: t.string(), color: t.uint8(),
  x: t.float32(), y: t.float32(), hp: t.uint8(), alive: t.boolean(), kills: t.uint8(), face: t.uint8(),
  dashing: t.boolean(), place: t.uint8(), dummy: t.boolean(), left: t.boolean(),
}, 'Fighter');
export const Shot = schema({ x: t.float32(), y: t.float32(), vx: t.float32(), vy: t.float32(), team: t.string() }, 'Shot');
export const WarsState = schema({
  mode: t.string(), phase: t.string(), lobbyEnds: t.float64(), startAt: t.float64(),
  zone: t.float32(), endsAt: t.float64(), winner: t.string(),
  players: t.map(Fighter), shots: t.map(Shot),
}, 'WarsState');

export class WarsRoom extends LobbyRoom {
  static MIN_RANKED = 2;

  onCreate(options = {}) {
    this.setupLobby(options, WarsState);
    this.state.zone = WARS.ZONE_R0; this.state.endsAt = 0; this.state.winner = '';
    this.side = new Map();             // id -> { mx, my, dashAt, dashUntil, fireAt, hurtAt, rate, flags, faction }
    this.out = [];                     // ids in the order they were knocked out
    this.shotId = 0;
    this.onMessage('in', (client, m) => this.input(client, m));
    this.onMessage('dash', client => this.dash(client));
    this.setSimulationInterval(() => this.update(), TICK);
  }

  makePlayer(client, who) {
    const p = new Fighter();
    p.name = who ? who.tag : 'Guest ' + String(1000 + Math.floor(Math.random() * 9000));
    p.verse = who ? who.verse : 0; p.nft = who?.nft || '';
    p.team = who?.faction || 'free'; p.teamName = who?.faction ? (byKey[who.faction]?.name || who.faction) : 'Free agents';
    p.hp = WARS.HP; p.alive = true; p.kills = 0; p.face = 2; p.dashing = false; p.place = 0; p.dummy = false; p.left = false; p.color = 0;
    p.x = CX; p.y = CY;
    this.state.players.set(client.sessionId, p);
    this.side.set(client.sessionId, { mx: 0, my: 0, dashAt: 0, dashUntil: 0, fireAt: 0, hurtAt: 0, rate: { at: 0, n: 0 }, flags: 0, faction: who?.faction || '' });
  }

  onLeave(client) {
    if (this.leftInLobby(client)) { this.side.delete(client.sessionId); return; }
    const p = this.state.players.get(client.sessionId);
    if (p && p.alive) { p.left = true; this.knockOut(client.sessionId, null); }
  }

  begin(now) {
    const st = this.state;
    if ([...st.players.values()].length < 2) {   // alone (practice, or an invite nobody took): three dummies, clearly named, that never throw
      for (let i = 0; i < 3; i++) {
        const d = new Fighter();
        d.name = 'Training dummy ' + (i + 1); d.verse = 0; d.nft = ''; d.team = 'dummy' + i; d.teamName = 'Training'; d.dummy = true;
        d.hp = WARS.HP; d.alive = true; d.kills = 0; d.face = 1; d.dashing = false; d.place = 0; d.left = false; d.color = 0;
        st.players.set('dummy' + i, d);
        this.side.set('dummy' + i, { mx: 0, my: 0, dashAt: 0, dashUntil: 0, fireAt: Infinity, hurtAt: 0, rate: { at: 0, n: 0 }, flags: 0, faction: '', wanderAt: 0 });
      }
    }
    // teams: collections; one team only -> everyone alone
    const real = [...st.players.entries()].filter(([, p]) => !p.dummy);
    if (new Set(real.map(([, p]) => p.team)).size < 2 && real.length > 1) for (const [id, p] of real) { p.team = 'solo:' + id; p.teamName = p.name; }
    const teams = [...new Set([...st.players.values()].map(p => p.team))];
    for (const p of st.players.values()) p.color = p.dummy ? 0 : (teams.indexOf(p.team) % (COLORS - 1)) + 1;
    const spots = spawns(st.players.size);
    [...st.players.values()].forEach((p, i) => { p.x = spots[i][0]; p.y = spots[i][1]; });
    this.t0 = now; st.endsAt = now + WARS.LIMIT_MS;
    for (const s of this.side.values()) s.fireAt = s.fireAt === Infinity ? Infinity : now + 1200;
  }

  input(client, m) {
    const s = this.side.get(client.sessionId);
    if (!s || !m) return;
    const now = Date.now();
    if (now - s.rate.at > 1000) { s.rate.at = now; s.rate.n = 0; }
    if (++s.rate.n > 30) { s.flags++; return; }
    let mx = Number(m.x), my = Number(m.y);
    if (!Number.isFinite(mx) || !Number.isFinite(my)) return;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    s.mx = mx; s.my = my;
  }

  dash(client) {
    const s = this.side.get(client.sessionId), p = this.state.players.get(client.sessionId), now = Date.now();
    if (!s || !p || !p.alive || this.state.phase !== 'play' || now - s.dashAt < WARS.DASH_CD) return;
    s.dashAt = now; s.dashUntil = now + WARS.DASH_MS;
  }

  knockOut(id, by) {
    const p = this.state.players.get(id);
    if (!p || !p.alive) return;
    p.alive = false; p.hp = 0;
    if (!this.out.includes(id)) this.out.push(id);
    if (by) { const k = this.state.players.get(by); if (k) k.kills += 1; }
    this.broadcast('ko', { id, by: by || '' });
  }

  update() {
    if (!this.lobbyTick()) return;
    const st = this.state, now = Date.now(), dt = TICK / 1000;
    st.zone = zoneR(now - this.t0);
    const alive = [...st.players.entries()].filter(([, p]) => p.alive);
    for (const [id, p] of alive) {
      const s = this.side.get(id);
      if (p.dummy) {                                   // wander a little
        if (now > (s.wanderAt || 0)) { const a = Math.random() * Math.PI * 2; s.mx = Math.cos(a) * 0.5; s.my = Math.sin(a) * 0.5; s.wanderAt = now + 1500 + Math.random() * 2000; }
        if (Math.hypot(p.x - CX, p.y - CY) > st.zone - 20) { const d = Math.hypot(CX - p.x, CY - p.y) || 1; s.mx = (CX - p.x) / d * 0.6; s.my = (CY - p.y) / d * 0.6; }
      }
      const sp = WARS.SPEED * (now < s.dashUntil ? WARS.DASH : 1);
      [p.x, p.y] = move(p.x, p.y, s.mx * sp * dt, s.my * sp * dt);
      p.dashing = now < s.dashUntil;
      if (s.mx < -0.1) p.face = 1; else if (s.mx > 0.1) p.face = 2;
      // the ring
      if (Math.hypot(p.x - CX, p.y - CY) > st.zone && now - s.hurtAt > WARS.ZONE_HURT_MS) { s.hurtAt = now; p.hp -= 1; this.broadcast('hurt', { id, why: 'ring' }); if (p.hp <= 0) this.knockOut(id, null); }
      // throw at the nearest enemy in sight
      if (p.alive && now >= s.fireAt) {
        let best = null, bd = WARS.RANGE;
        for (const [oid, o] of alive) {
          if (oid === id || !o.alive || o.team === p.team) continue;
          const d = Math.hypot(o.x - p.x, o.y - p.y);
          if (d < bd && sight(p.x, p.y - 4, o.x, o.y - 4)) { bd = d; best = o; }
        }
        if (best) {
          const d = Math.hypot(best.x - p.x, best.y - p.y) || 1;
          const sh = new Shot();
          sh.x = p.x; sh.y = p.y - 6; sh.vx = (best.x - p.x) / d * WARS.SHOT_SPEED; sh.vy = (best.y - p.y) / d * WARS.SHOT_SPEED; sh.team = p.team;
          const sid = 's' + (++this.shotId);
          st.shots.set(sid, sh);
          (this.shotOwner ||= new Map()).set(sid, { by: id, until: now + WARS.SHOT_LIFE });
          s.fireAt = now + WARS.FIRE_CD;
          p.face = best.x < p.x ? 1 : 2;
        }
      }
    }
    // the JPEGs in flight
    for (const [sid, sh] of [...st.shots.entries()]) {
      const own = this.shotOwner.get(sid);
      sh.x += sh.vx * dt; sh.y += sh.vy * dt;
      let gone = now > own.until || !sight(sh.x - sh.vx * dt, sh.y - sh.vy * dt, sh.x, sh.y);
      if (!gone) for (const [oid, o] of st.players.entries()) {
        if (!o.alive || o.team === sh.team) continue;
        if (Math.hypot(o.x - sh.x, (o.y - 6) - sh.y) <= WARS.HIT_R) {
          o.hp -= 1; this.broadcast('hurt', { id: oid, why: 'hit', by: own.by });
          if (o.hp <= 0) this.knockOut(oid, own.by);
          gone = true; break;
        }
      }
      if (gone) { st.shots.delete(sid); this.shotOwner.delete(sid); }
    }
    // over?
    const teamsLeft = new Set([...st.players.values()].filter(p => p.alive).map(p => p.team));
    if (teamsLeft.size <= 1 || now >= st.endsAt) this.end(teamsLeft);
  }

  end(teamsLeft) {
    const st = this.state;
    if (st.phase === 'done') return;
    st.phase = 'done';
    for (const id of [...st.shots.keys()]) st.shots.delete(id);
    // winners: the last team; at the time limit, the team with the most health left
    let win = teamsLeft.size === 1 ? [...teamsLeft][0] : '';
    if (!win) {
      const hp = new Map();
      for (const p of st.players.values()) if (p.alive) hp.set(p.team, (hp.get(p.team) || 0) + p.hp);
      win = [...hp.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    }
    // nobody left (the last two knocked each other out in the same instant): the one who went down last wins
    if (!win) {
      const lastOut = [...this.out].reverse().map(id => st.players.get(id)).find(p => p && !p.dummy);
      win = lastOut ? lastOut.team : '';
    }
    st.winner = win;
    // places: winners first (most kills first), then by how long they lasted
    const all = [...st.players.entries()].filter(([, p]) => !p.dummy);
    const order = [
      ...all.filter(([, p]) => p.team === win).sort((a, b) => b[1].kills - a[1].kills),
      ...all.filter(([, p]) => p.team !== win && p.alive),
      ...[...this.out].reverse().map(id => [id, st.players.get(id)]).filter(([, p]) => p && !p.dummy && p.team !== win && !p.alive),
    ];
    const seen = new Set(); const ranked = st.mode === 'ranked';
    const list = order.filter(([id]) => !seen.has(id) && seen.add(id));
    const n = list.length;
    const teamSize = all.filter(([, p]) => p.team === win).length;
    const entries = list.map(([id, p], i) => {
      p.place = i + 1;
      const s = this.side.get(id);
      const onWin = p.team === win;
      const lastAlive = onWin && p.alive && [...st.players.values()].filter(q => q.alive && !q.dummy).length === 1 && n > 1;
      const ach = [];
      if (lastAlive) ach.push('last-standing');
      if (onWin && teamSize >= 2 && s.faction) ach.push('team-win');
      return {
        verse: p.verse, name: p.name, place: p.place, ok: s.flags < 5, won: onWin && n > 1, left: p.left, team: p.teamName, faction: s.faction,
        xp: (ranked ? 20 : 5) + p.kills * 5 + (onWin && n > 1 ? 15 : 0),
        points: p.kills * 60 + (onWin ? 150 : 0) + (n - p.place) * 30,
        detail: `${p.kills} knock-out${p.kills === 1 ? '' : 's'}${onWin ? ' · winning team' : ''}`,
        achievements: ach,
      };
    });
    const saved = recordMatch({ game: 'jpeg-wars', mode: st.mode, startedAt: st.startAt, players: n, entries, replay: { v: 1, winner: win, order: this.out, kills: list.map(([, p]) => ({ verse: p.verse, kills: p.kills })) } });
    saved.winner = list.find(([, p]) => p.team === win)?.[1].teamName || '';
    this.broadcast('results', saved);
    this.unlockAll();
    this.clock.setTimeout(() => this.disconnect(), 60000);
  }
}
