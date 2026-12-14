// JPEG Run room. The server runs the race (lib/run.mjs) from each player's jump presses; the
// page only predicts its own runner so the jump feels instant. A press carries the race tick
// the player pressed at: the server accepts it up to 6 ticks (200 ms) late and re-runs that
// runner from then, so lag does not cost a jump, and the recorded inputs replay to the same finish.
//   practice: alone, starts at once, no points.
//   ranked:   needs a Verse ID; up to 8 racers; lobby closes 10 s after the first joins.
import { Room } from '@colyseus/core';
import { schema, t } from '@colyseus/schema';
import { RUN, makeCourse, newRunner, step, replay, runPoints } from '../lib/run.mjs';
import { cityHooks } from './city-room.mjs';
import { recordRun } from './games.mjs';

const TICK_MS = 1000 / RUN.TICK;
const LATE = 6;                 // ticks a press may arrive late
const LOBBY_MS = 10000, COUNT_MS = 3000;
import { inRanked } from './ranked-lock.mjs';   // Verse IDs in a ranked game now (one at a time)

export const Runner = schema({
  name: t.string(), verse: t.uint32(), nft: t.string(), skin: t.uint8(), color: t.string(),
  x: t.float32(), y: t.float32(), vy: t.float32(), safeX: t.float32(),
  ground: t.uint8(), jumps: t.uint8(), coyote: t.uint8(), buf: t.uint8(), stun: t.uint8(), immune: t.uint8(), frozen: t.uint8(), held: t.uint8(),
  fin: t.uint16(), place: t.uint8(), left: t.boolean(),
}, 'Runner');

export const RunState = schema({
  mode: t.string(), phase: t.string(),        // lobby | count | race | done
  seed: t.uint32(), tick: t.uint16(),
  lobbyEnds: t.float64(), startAt: t.float64(), // server clock (ms)
  runners: t.map(Runner),
}, 'RunState');

const FIELDS = ['x', 'y', 'vy', 'safeX', 'ground', 'jumps', 'coyote', 'buf', 'stun', 'immune', 'frozen', 'held', 'fin'];
const copyTo = (src, dst) => { for (const f of FIELDS) dst[f] = src[f]; return dst; };

export class RunRoom extends Room {
  maxClients = 8;
  maxMessagesPerSecond = 40;

  onCreate(options = {}) {
    // ranked: matchmaking, counts for the board. private: a friend's invite, no points. practice: alone.
    const mode = ['ranked', 'private'].includes(options.mode) ? options.mode : 'practice';
    if (mode === 'practice') this.maxClients = 1;
    if (mode === 'private') this.setPrivate(true);
    this.lobbyMs = mode === 'private' ? 20000 : LOBBY_MS;
    this.state = new RunState();
    this.state.mode = mode; this.state.phase = 'lobby';
    this.state.seed = (Math.random() * 2 ** 32) >>> 0; this.state.tick = 0;
    this.state.lobbyEnds = 0; this.state.startAt = 0;
    this.course = makeCourse(this.state.seed);
    this.side = new Map();      // sessionId -> { sim, log, hist, rate, flags, verse }
    this.finished = 0;
    this.setPatchRate(TICK_MS);
    this.onMessage('j', (client, m) => this.input(client, m));
    this.onMessage('*', () => {});
    this.setSimulationInterval(() => this.update(), TICK_MS);
  }

  async onJoin(client, options = {}) {
    let who = null;
    if (options.session && cityHooks.identify) who = await cityHooks.identify(options.session, options);
    if (this.state.mode === 'ranked') {
      if (!who) throw new Error('Ranked races need a Verse ID: sign in with your wallet first.');
      if (inRanked.has(who.verse)) throw new Error('You are already in a ranked game.');
      inRanked.add(who.verse);
    }
    const r = new Runner();
    r.name = who ? who.tag : 'Guest ' + String(1000 + Math.floor(Math.random() * 9000));
    r.verse = who ? who.verse : 0; r.nft = who?.nft || ''; r.color = who?.color || '';
    const skin = Number(options.skin); r.skin = Number.isInteger(skin) && skin >= 0 && skin < 5 ? skin : Math.floor(Math.random() * 5);
    r.place = 0; r.left = false;
    const sim = newRunner(0);
    copyTo(sim, r);
    this.state.runners.set(client.sessionId, r);
    this.side.set(client.sessionId, { sim, log: [], hist: new Map(), rate: { at: 0, n: 0 }, flags: 0, verse: r.verse });

    const now = Date.now();
    if (this.state.mode === 'practice') this.count(now);
    else if (!this.state.lobbyEnds) this.state.lobbyEnds = now + this.lobbyMs;
    if ((this.state.runners.size >= this.maxClients || (this.state.mode === 'private' && this.state.runners.size >= 2)) && this.state.phase === 'lobby') this.count(now);
  }

  count(now) {
    if (this.state.phase !== 'lobby') return;
    this.lock();
    this.state.phase = 'count';
    this.state.startAt = now + COUNT_MS;
  }

  onLeave(client) {
    const r = this.state.runners.get(client.sessionId);
    if (!r) return;
    if (this.state.phase === 'lobby') {
      this.state.runners.delete(client.sessionId); this.side.delete(client.sessionId);
      if (r.verse) inRanked.delete(r.verse);
      if (!this.state.runners.size) this.state.lobbyEnds = 0;
      return;
    }
    r.left = true;          // stays in the race as a did-not-finish; the Verse ID is freed when it ends
  }

  onDispose() { for (const r of this.state.runners.values()) if (r.verse && this.state.mode === 'ranked') inRanked.delete(r.verse); }

  // a press or a release, stamped with the race tick it happened at
  input(client, m) {
    const s = this.side.get(client.sessionId), r = this.state.runners.get(client.sessionId);
    if (!s || !r || r.left || this.state.phase !== 'race' || s.sim.fin) return;
    const now = Date.now();
    if (now - s.rate.at > 1000) { s.rate.at = now; s.rate.n = 0; }
    if (++s.rate.n > 20) { s.flags++; return; }                 // nobody presses 20 times a second
    const held = m && m.h ? 1 : 0;
    const cur = this.state.tick;
    let k = Math.round(Number(m && m.t));
    if (!Number.isFinite(k)) k = cur + 1;
    const lastK = s.log.length ? s.log[s.log.length - 1][0] : 1;
    k = Math.max(k, cur - LATE + 1, lastK, 1);
    if (k > cur + 1) k = cur + 1;
    if (s.log.length && s.log[s.log.length - 1][1] === held) return;
    s.log.push([k, held]);
    if (k <= cur) {                                             // arrived late: re-run from that tick
      const snap = s.hist.get(k - 1);
      if (!snap) return;
      const sim = { ...snap };
      for (let tk = k; tk <= cur; tk++) { step(this.course, sim, this.heldAt(s.log, tk), tk); s.hist.set(tk, { ...sim }); if (sim.fin) break; }
      s.sim = sim;
      if (sim.fin && !r.place) this.finish(r, sim.fin);
      copyTo(sim, r);
    }
  }

  heldAt(log, tk) { let h = 0; for (const [k, v] of log) { if (k <= tk) h = v; else break; } return h; }

  update() {
    const now = Date.now(), st = this.state;
    if (st.phase === 'lobby') { if (st.lobbyEnds && now >= st.lobbyEnds) this.count(now); return; }
    if (st.phase === 'count') {
      if (now < st.startAt) return;
      st.phase = 'race'; st.tick = 0;
      for (const s of this.side.values()) s.hist.set(0, { ...s.sim });
    }
    if (st.phase !== 'race') return;
    const want = Math.min(RUN.LIMIT * RUN.TICK, Math.floor((now - st.startAt) / TICK_MS));
    while (st.tick < want) {
      const tk = st.tick + 1;
      for (const [id, s] of this.side) {
        const r = st.runners.get(id);
        if (!r || s.sim.fin) continue;
        step(this.course, s.sim, r.left ? 0 : this.heldAt(s.log, tk), tk);
        s.hist.set(tk, { ...s.sim }); s.hist.delete(tk - LATE - 2);
        if (s.sim.fin && !r.place) this.finish(r, s.sim.fin);
      }
      st.tick = tk;
    }
    for (const [id, s] of this.side) { const r = st.runners.get(id); if (r) copyTo(s.sim, r); }
    const allDone = [...this.side.values()].every(s => s.sim.fin) || [...st.runners.values()].every(r => r.left || r.fin);
    if (allDone || st.tick >= RUN.LIMIT * RUN.TICK) this.end();
  }

  finish(r, fin) { r.fin = fin; r.place = ++this.finished; }

  end() {
    const st = this.state;
    st.phase = 'done';
    const racers = st.runners.size;
    const results = [];
    for (const [id, s] of this.side) {
      const r = st.runners.get(id);
      // the recorded presses must replay to the same finish, or the run does not count
      const check = replay(this.course, s.log);
      const ok = check === s.sim.fin && s.flags < 5;
      results.push({ id, name: r.name, verse: r.verse, fin: s.sim.fin, place: s.sim.fin ? r.place : 0, left: r.left, ok, log: s.log, flags: s.flags });
    }
    results.sort((a, b) => (a.place || 99) - (b.place || 99));
    const saved = recordRun({ mode: st.mode, seed: st.seed, startedAt: st.startAt, racers, results, points: (fin, place) => runPoints(fin, place, racers) });
    this.broadcast('results', saved);
    for (const r of st.runners.values()) if (r.verse && st.mode === 'ranked') inRanked.delete(r.verse);
    this.clock.setTimeout(() => this.disconnect(), 60000);
  }
}
