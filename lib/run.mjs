// JPEG Run: the race rules, shared by the server (which decides), the browser (which predicts its
// own runner so a jump feels instant) and tools/verify_replay.mjs (which re-runs a ranked match
// from its recorded inputs). Fixed 30 ticks a second, plain arithmetic: same inputs, same race.
//
// Everyone runs right at the same speed. The only control is jump (hold = higher, a second jump
// in the air). Crates and spikes trip you (slow for a moment), walls stop you until you jump,
// gaps drop you back a little. First over the line wins; the clock stops at 90 seconds.

export const RUN = {
  TICK: 30, T: 18,                // ticks per second, tile size (Kenney Pixel Platformer)
  ROWS: 10, BASE: 8,              // world height in tiles; normal ground top is row 8
  SPEED: 150, SLOW: 55,           // px/s running, px/s while tripped
  GRAV: 1500, JUMP: 470, JUMP2: 400, CUT: 0.5,
  COYOTE: 3, BUFFER: 4,           // ticks
  TRIP: 21, SPIKE: 30, IMMUNE: 9, // ticks slowed by a crate / spikes, ticks of no new trips after
  FALL: 30,                       // ticks frozen after falling in a gap
  W: 12, H: 18,                   // runner box
  LIMIT: 90,                      // seconds
  START_COLS: 14,
};
const { T, BASE, TICK } = RUN;
const DT = 1 / TICK;

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// The course: column heights (0 = gap, 1 = normal, 2..3 = raised), hazards on top, finish column.
export function makeCourse(seed, targetSeconds = 62) {
  const r = rng(seed);
  const cols = [];
  const hazards = [];        // { c0, c1, kind: 'crate' | 'crate2' | 'spike' }
  const push = (n, h) => { for (let i = 0; i < n; i++) cols.push(h); };
  push(RUN.START_COLS, 1);
  const total = Math.round(targetSeconds * RUN.SPEED / T);
  let level = 1;
  while (cols.length < total) {
    const k = r();
    const flat = 3 + Math.floor(r() * 4);
    if (k < 0.22) {                                   // crate
      push(2, level); hazards.push({ c0: cols.length, c1: cols.length, kind: 'crate' }); push(1, level); push(flat, level);
    } else if (k < 0.32) {                            // two crates stacked
      push(2, level); hazards.push({ c0: cols.length, c1: cols.length, kind: 'crate2' }); push(1, level); push(flat + 1, level);
    } else if (k < 0.5) {                             // spikes, 2 or 3 wide
      const w = 2 + Math.floor(r() * 2);
      push(2, level); hazards.push({ c0: cols.length, c1: cols.length + w - 1, kind: 'spike' }); push(w, level); push(flat, level);
    } else if (k < 0.72) {                            // gap, 2 or 3 wide
      const w = 2 + Math.floor(r() * 2);
      push(1, level); push(w, 0); push(flat, level);
    } else if (k < 0.86 && level < 3) {               // step up
      level += 1; push(flat + 2, level);
    } else if (level > 1) {                           // step down
      level -= 1; push(flat + 1, level);
    } else push(flat, level);
  }
  push(2, level);
  const finishCol = cols.length;
  push(16, level);                                    // run-out after the line
  return { seed, cols, hazards, finishX: finishCol * T, width: cols.length * T };
}

export const groundTop = (course, col) => {
  const h = course.cols[col];
  return h ? (BASE - (h - 1)) * T : Infinity;          // Infinity = no floor (gap or off the map)
};

export function newRunner(lane = 0) {
  return { x: 3 * T + lane * 2, y: BASE * T, vy: 0, ground: 1, jumps: 0, coyote: 0, buf: 0, stun: 0, immune: 0, frozen: 0, held: 0, fin: 0, safeX: 3 * T };
}

function floorUnder(course, x, y) {
  // highest ground top under the runner's feet span that is at or below its feet
  const c0 = Math.floor((x - RUN.W / 2) / T), c1 = Math.floor((x + RUN.W / 2 - 0.001) / T);
  let best = Infinity;
  for (let c = c0; c <= c1; c++) { const g = groundTop(course, c); if (g >= y - 0.001 && g < best) best = g; }
  return best;
}

// One tick. `held` = is jump held this tick. `tick` = the race tick being simulated (1-based).
export function step(course, s, held, tick) {
  if (s.fin) return s;
  const pressed = held && !s.held;
  s.held = held ? 1 : 0;
  if (s.frozen > 0) {
    s.frozen--;
    if (!s.frozen) {                                     // back on the last solid ground behind you
      let c = Math.floor(s.safeX / T);
      while (c > 0 && !Number.isFinite(groundTop(course, c))) c--;
      s.x = c * T + T / 2; s.y = groundTop(course, c); s.vy = 0; s.ground = 1; s.jumps = 0; s.coyote = RUN.COYOTE;
    }
    return s;
  }

  // jump: on the ground (or just left it), or once more in the air; a press just before landing counts
  if (pressed) s.buf = RUN.BUFFER;
  if (s.buf > 0) {
    if (s.ground || s.coyote > 0) { s.vy = -RUN.JUMP; s.ground = 0; s.coyote = 0; s.jumps = 1; s.buf = 0; }
    else if (pressed && s.jumps < 2) { s.vy = -RUN.JUMP2; s.jumps = 2; s.buf = 0; }
    else s.buf--;
  }
  if (!held && s.vy < -120) s.vy *= RUN.CUT;           // let go early = lower jump

  // forward
  const speed = s.stun > 0 ? RUN.SLOW : RUN.SPEED;
  if (s.stun > 0) s.stun--; if (s.immune > 0) s.immune--;
  let nx = s.x + speed * DT;
  const front = Math.floor((nx + RUN.W / 2 - 0.001) / T);
  const g = groundTop(course, front);
  if (g < s.y - 0.5) nx = front * T - RUN.W / 2;        // a wall: stopped until you jump over it
  s.x = nx;

  // up and down
  s.vy += RUN.GRAV * DT;
  let ny = s.y + s.vy * DT;
  const fl = floorUnder(course, s.x, s.y);
  if (s.vy >= 0 && ny >= fl) { ny = fl; s.vy = 0; if (!s.ground) s.jumps = 0; s.ground = 1; s.coyote = RUN.COYOTE; }
  else if (s.ground) s.ground = 0;                     // jumped, or ran off an edge (coyote ticks start)
  else if (s.coyote > 0) s.coyote--;
  s.y = ny;
  if (s.ground && Number.isFinite(fl)) s.safeX = Math.max(s.safeX, s.x - 2 * T);

  // fell in a gap
  if (s.y > (RUN.ROWS + 1) * T) { s.frozen = RUN.FALL; s.stun = 0; return s; }

  // hazards (a trip makes you slow; a short grace stops the same obstacle tripping you twice)
  if (!s.immune) {
    for (const h of course.hazards) {
      const hx0 = h.c0 * T, hx1 = (h.c1 + 1) * T;
      if (s.x + RUN.W / 2 <= hx0 + 2 || s.x - RUN.W / 2 >= hx1 - 2) continue;
      const top = groundTop(course, h.c0) - (h.kind === 'crate2' ? 2 * T : h.kind === 'crate' ? T : T * 0.5);
      if (s.y > top + 1) { const n = h.kind === 'spike' ? RUN.SPIKE : RUN.TRIP; s.stun = n; s.immune = n + RUN.IMMUNE; break; }
    }
  }

  if (s.x >= course.finishX) s.fin = tick;
  return s;
}

// A whole race from a recorded input log: [[tick, held], ...] (changes only). Returns the finish
// tick (0 = did not finish within the limit). Used to check ranked results after the fact.
export function replay(course, log, lane = 0) {
  const s = newRunner(lane);
  let i = 0, held = 0;
  for (let t = 1; t <= RUN.LIMIT * TICK; t++) {
    while (i < log.length && log[i][0] <= t) held = log[i++][1];
    step(course, s, held, t);
    if (s.fin) return s.fin;
  }
  return 0;
}

// Ranked points for one race: faster = more, plus a bonus per racer beaten.
export function runPoints(finTick, place, racers) {
  if (!finTick) return 0;
  const secs = finTick / TICK;
  return Math.max(0, Math.round((RUN.LIMIT - secs) * 20)) + (racers > 1 ? (racers - place) * 50 : 0);
}
