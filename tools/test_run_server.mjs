// JPEG Run without a browser: a practice race and a 2-player ranked race driven by bot presses,
// then the board, the replay check and the refusals (guest in ranked, same player twice).
//   node tools/test_run_server.mjs     (starts its own server on :5921 with an empty database)
import fs from 'node:fs';
import path from 'node:path';
process.env.NV_BASE = 'http://localhost:5921';
const { ROOT, ensureServer, stopServer, check, summary } = await import('./qa_lib.mjs');
const DATA = path.join(ROOT, '.run', 'qa-run-data');
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
process.env.NV_DATA = DATA;
const store = await import('../server/store.mjs');
const { Client } = await import('@colyseus/sdk');
const { makeCourse, newRunner, step, RUN, groundTop, replay } = await import('../lib/run.mjs');

const a = store.createPlayer('RunnerA'), b = store.createPlayer('RunnerB');
const ta = store.newSession(a, 'bitcoin', 'bc1qtesta'), tb = store.newSession(b, 'bitcoin', 'bc1qtestb');
await ensureServer({ PORT: '5921', NV_DATA: DATA, NV_FIXTURES: 'tools/fixtures' });

function bot(course, s, skill) {
  // skill 1 jumps everything; a weaker bot does not see crates and spikes coming
  const look = s.x + 30, col = Math.floor(look / RUN.T), here = Math.floor(s.x / RUN.T);
  const want = !Number.isFinite(groundTop(course, col)) || groundTop(course, col) < groundTop(course, here) - 1 || (skill >= 1 && course.hazards.some(h => look >= h.c0 * RUN.T - 4 && s.x < (h.c1 + 1) * RUN.T));
  if (s.held) return s.vy < 0 ? 1 : 0;
  return want && s.ground ? 1 : 0;
}
// drive one racer: predict locally from the server's tick, send presses stamped with the tick
function drive(room, skill) {
  return new Promise(resolve => {
    let course = null, local = null, lt = 0, held = 0;
    room.onMessage('results', r => resolve(r));
    const iv = setInterval(() => {
      const st = room.state;
      if (!course && st.seed) course = makeCourse(st.seed);
      if (!course || st.phase !== 'race') return;
      if (!local) { local = newRunner(0); lt = 0; }
      while (lt < st.tick + 1) {
        lt++;
        const h = bot(course, local, skill);
        if (h !== held) { held = h; room.send('j', { h, t: lt }); }
        step(course, local, held, lt);
      }
    }, 10);
    room.onLeave(() => clearInterval(iv));
  });
}

const client = new Client('ws://localhost:5921');
let failed = 0;
try {
  // guests may not race ranked
  let refused = '';
  try { await client.joinOrCreate('run', { mode: 'ranked' }); } catch (e) { refused = e.message; }
  check('a guest cannot join a ranked race', /Verse ID/.test(refused), refused);

  // practice: alone, starts by itself, no points
  const t0 = Date.now();
  const p = await client.create('run', { mode: 'practice' });
  const pr = await drive(p, 1);
  check('practice race finishes in 60-90 s', pr.results[0].time > 55 && pr.results[0].time < 90, pr.results[0]);
  check('practice gives no points', pr.results[0].points === 0);
  console.log('practice took', ((Date.now() - t0) / 1000).toFixed(1), 's');
  p.leave();

  // ranked: two racers, a strong bot and a weak one
  const ra = await client.joinOrCreate('run', { mode: 'ranked', session: ta });
  const rb = await client.joinOrCreate('run', { mode: 'ranked', session: tb });
  check('two ranked racers land in the same race', ra.roomId === rb.roomId);
  let twice = '';
  try { await client.joinOrCreate('run', { mode: 'ranked', session: ta }); } catch (e) { twice = e.message; }
  check('one player cannot be in two ranked games', /already/.test(twice), twice);
  const [resA, resB] = await Promise.all([drive(ra, 1), drive(rb, 0.4)]);
  const res = resA.results;
  console.log(JSON.stringify(res));
  const A = res.find(r => r.name === 'RunnerA'), B = res.find(r => r.name === 'RunnerB');
  check('the better runner wins', A.place === 1, { A, B });
  check('ranked points are given', A.points > B.points && A.points > 0, [A.points, B.points]);
  check('both racers see the same results', JSON.stringify(resA) === JSON.stringify(resB));
  ra.leave(); rb.leave();

  // the board and the stored replay
  const bd = await fetch('http://localhost:5921/api/board?period=day').then(r => r.json());
  check('the day board lists both, best first', bd.rows.length >= 1 && bd.rows[0].tag === 'RunnerA', bd.rows.map(r => [r.tag, r.points]));
  check('the board says Season 1 has not started', bd.season.live === false && bd.prize.pool === 1000);
  const m = store.raw.one("SELECT * FROM matches WHERE mode = 'ranked' ORDER BY id DESC LIMIT 1");
  const rep = JSON.parse(m.replay);
  const course = makeCourse(rep.seed);
  const okAll = rep.racers.every(r => replay(course, r.log) === r.fin);
  check('the saved ranked replay re-runs to the same finish times', okAll);
  const me = store.player(a);
  check('XP and games played are saved', me.xp > 0 && me.games_played === 1 && me.games_won === 1, { xp: me.xp, played: me.games_played, won: me.games_won });
} catch (e) {
  check('run finished without a crash', false, String(e.stack || e).slice(0, 400));
} finally {
  failed = summary('report-run-server.json');
  stopServer();
}
process.exit(failed ? 1 : 0);
