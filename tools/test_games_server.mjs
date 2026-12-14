// Trait Hunter, JPEG Wars, friends, invites, reports and the collection board, without a browser.
//   node tools/test_games_server.mjs     (own server on :5921, empty database)
import fs from 'node:fs';
import path from 'node:path';
process.env.NV_BASE = 'http://localhost:5921';
const { ROOT, ensureServer, stopServer, check, summary } = await import('./qa_lib.mjs');
const DATA = path.join(ROOT, '.run', 'qa-games-data');
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
process.env.NV_DATA = DATA;
const store = await import('../server/store.mjs');
const { Client } = await import('@colyseus/sdk');
const { CX, CY } = await import('../lib/wars.mjs');
const B = 'http://localhost:5921';

// three players; A and B hold a Noun and a Moonbird (factions), C is free
const mk = (tag, col) => {
  const v = store.createPlayer(tag);
  if (col) { const n = store.saveNft(v, { chain: 'ethereum', address: '0x' + tag.toLowerCase().padEnd(40, '0').slice(0, 40), collection: col, token: '1', name: tag + ' NFT', portrait: '' }); store.setActiveNft(v, n.id); }
  return { v, tag, token: store.newSession(v, 'ethereum', '0x' + tag) };
};
const A = mk('QuizA', 'nouns'), Bp = mk('QuizB', 'milady'), C = mk('QuizC', null);
await ensureServer({ PORT: '5921', NV_DATA: DATA, NV_FIXTURES: 'tools/fixtures' });
const client = new Client('ws://localhost:5921');
const api = (p, body, tok) => fetch(B + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ ...(await r.json()), http: r.status }));
const results = room => new Promise(res => room.onMessage('results', res));
const sleep = ms => new Promise(r => setTimeout(r, ms));

try {
  // ── Trait Hunter, ranked, two players: A answers quickly with pick 0, B waits and picks 1 ──
  const ta = await client.joinOrCreate('trait', { mode: 'ranked', session: A.token });
  const tb = await client.joinOrCreate('trait', { mode: 'ranked', session: Bp.token });
  check('trait: both players in one ranked game', ta.roomId === tb.roomId);
  let asked = 0, sawAnswerEarly = false;
  for (const [room, pick, delay] of [[ta, 0, 400], [tb, 1, 900]]) {
    room.onMessage('q', q => { if (room === ta) { asked++; if ('answer' in q) sawAnswerEarly = true; } setTimeout(() => room.send('a', { round: q.round, pick }), delay); });
    room.onMessage('reveal', () => {}); room.onMessage('*', () => {});
  }
  const tr = await results(ta);
  check('trait: 10 questions were asked', asked === 10, asked);
  check('trait: the answer is never sent with the question', !sawAnswerEarly);
  console.log(JSON.stringify(tr.results));
  check('trait: results have places, points and XP', tr.results.length === 2 && tr.results.every(r => r.place && r.xp > 0));
  ta.leave(); tb.leave();

  // ── JPEG Wars, ranked: A (Nouns) vs B (Moonbirds) vs C (free): everyone walks to the middle ──
  const wa = await client.joinOrCreate('wars', { mode: 'ranked', session: A.token });
  const wb = await client.joinOrCreate('wars', { mode: 'ranked', session: Bp.token });
  const wc = await client.joinOrCreate('wars', { mode: 'ranked', session: C.token });
  check('wars: three players in one ranked game', wa.roomId === wb.roomId && wb.roomId === wc.roomId);
  const steer = room => setInterval(() => { const me = room.state.players.get(room.sessionId); if (me && room.state.phase === 'play') { const dx = CX - me.x, dy = CY - me.y, d = Math.hypot(dx, dy) || 1; room.send('in', d > 20 ? { x: dx / d, y: dy / d } : { x: Math.sin(Date.now() / 300), y: Math.cos(Date.now() / 300) }); } }, 100);
  const ivs = [wa, wb, wc].map(steer);
  for (const r of [wa, wb, wc]) { r.onMessage('ko', () => {}); r.onMessage('hurt', () => {}); r.onMessage('*', () => {}); }
  const t0 = Date.now();
  const wr = await results(wa);
  ivs.forEach(clearInterval);
  console.log('wars took', ((Date.now() - t0) / 1000).toFixed(1), 's', JSON.stringify(wr.results), 'winner', wr.winner);
  const teams = new Set([...wa.state.players.values()].map(p => p.teamName));
  check('wars: collections are the teams', teams.has('Nouns') && teams.has('Milady Maker') && teams.has('Free agents'), [...teams]);
  check('wars: someone wins and somebody was knocked out', !!wr.winner && wr.results.some(r => /knock-out/.test(r.detail)), wr.winner);
  check('wars: places 1 to 3', wr.results.map(r => r.place).sort().join() === '1,2,3');
  wa.leave(); wb.leave(); wc.leave();

  // ── JPEG Wars practice: alone with three labelled dummies ──
  const wp = await client.create('wars', { mode: 'practice' });
  await sleep(3600);
  const names = [...wp.state.players.values()].map(p => p.name);
  check('wars practice: three training dummies, named as dummies', names.filter(n => /^Training dummy/.test(n)).length === 3, names);
  wp.leave();

  // ── boards ──
  const cb = await api('/api/board?type=collections&period=day');
  console.log(JSON.stringify(cb.rows));
  check('collection board: Nouns and Milady have points, free players are not a collection', cb.rows.length >= 1 && cb.rows.every(r => ['nouns', 'milady'].includes(r.key)), cb.rows.map(r => r.key));
  const pb = await api('/api/board?period=day');
  check('player board counts all games', pb.rows.length >= 2, pb.rows.map(r => [r.tag, r.points]));

  // ── friends ──
  const f1 = await api('/api/friends/add', { tag: 'QuizB' }, A.token);
  check('friend request is sent', f1.http === 200 && f1.status === 'sent' && (await api('/api/friends', null, Bp.token)).friends[0].status === 'incoming');
  const f2 = await api('/api/friends/add', { tag: 'QuizA' }, Bp.token);
  const fl = await api('/api/friends', null, A.token);
  check('asking back makes you friends', f2.http === 200 && f2.status === 'friends' && fl.friends[0].status === 'friends' && fl.friends[0].where === 'Offline', fl.friends);
  const ach = store.raw.all("SELECT key FROM achievements WHERE verse_id = ?", A.v).map(r => r.key);
  check('achievements: friend, first-ranked and first-steps were earned', ['friend', 'first-ranked', 'first-steps'].every(k => ach.includes(k)), ach);

  // ── invite: B is in the city, A invites B to a private Trait Hunter game ──
  const cityB = await client.joinOrCreate('city', { session: Bp.token });
  const got = new Promise(res => cityB.onMessage('invite', res));
  for (const t of ['history', 'you', 'chat', 'friend', '*']) cityB.onMessage(t, () => {});
  check('friends list says where a friend is', (await api('/api/friends', null, A.token)).friends[0].where === 'In the city');
  const priv = await client.create('trait', { mode: 'private', session: A.token });
  const inv = await api('/api/invite', { tag: 'QuizB', game: 'trait', roomId: priv.roomId }, A.token);
  const msg = await Promise.race([got, sleep(3000).then(() => null)]);
  check('invite reaches the other player in the city', inv.http === 200 && msg && msg.roomId === priv.roomId && msg.from === 'QuizA', msg);
  const joined = await client.joinById(msg.roomId, { session: Bp.token });
  await sleep(300);
  check('the invited player joins the private game', joined.roomId === priv.roomId && priv.state.players.size === 2);
  joined.leave(); priv.leave(); cityB.leave();

  // ── report ──
  const rep = await api('/api/report', { name: 'QuizC', reason: 'spam' }, A.token);
  check('a report is stored for the owner', rep.http === 200 && store.reports().length === 1);
} catch (e) {
  check('run finished without a crash', false, String(e.stack || e).slice(0, 500));
} finally {
  var failed = summary('report-games-server.json');
  stopServer();
}
process.exit(failed ? 1 : 0);
