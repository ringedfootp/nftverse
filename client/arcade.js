// The Arcade: the game menu, the three games and the shared results screen. You stay in the city
// room while you play (your character waits where you left it); the city scene sleeps meanwhile.
//   JPEG Run and JPEG Wars are Phaser scenes; Trait Hunter is a page sheet (questions and buttons).
//   Modes: practice (alone, no points), ranked (matchmaking, the board), private (a friend's invite).
import { RunScene } from '/client/run-scene.js';
import { WarsScene } from '/client/wars-scene.js';

const $ = id => document.getElementById(id);
const NAMES = { run: 'JPEG Run', trait: 'Trait Hunter', wars: 'JPEG Wars' };
const SCENES = { run: RunScene, wars: WarsScene };
let S, ui, game;
let clockOffset = 0;          // server clock - this clock, ms
let cur = null;               // { kind, room, scene, mode, results }
let keyDown, keyUp, padDown, padUp;

export function initArcade(state, phaserGame, hooks) {
  S = state; game = phaserGame; ui = hooks;
  syncClock();
  $('arcadeClose').addEventListener('click', ui.closeSheets);
  document.querySelectorAll('[data-play]').forEach(b => b.addEventListener('click', () => { const [k, m] = b.dataset.play.split(':'); start(k, m); }));
  for (const id of ['runQuit', 'quizQuit', 'warsQuit', 'resBack']) $(id).addEventListener('click', () => exit());
  $('resAgain').addEventListener('click', () => { const k = cur?.kind || 'run', m = cur?.mode === 'ranked' ? 'ranked' : 'practice'; exit(true).then(() => start(k, m)); });
  $('gamesBtn').addEventListener('click', open);
  $('arcadeMenuBtn').addEventListener('click', open);
  $('warsDash').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); cur?.scene?.dash?.(); });
  S.arcade = { open, start, exit, invite, state: () => cur && cur.scene && cur.scene.status ? cur.scene.status() : null, scene: () => (cur && cur.scene) || null, kind: () => cur?.kind || null, room: () => cur?.room || null };
}

async function syncClock() {
  if (!S.base) return setTimeout(syncClock, 20000);   // the city is resting: read its clock once it is back
  try { const t0 = Date.now(); const r = await fetch((S.base || '') + '/api/time').then(r => r.json()); const t1 = Date.now(); clockOffset = r.now - (t0 + t1) / 2; } catch { /* keep 0 */ }
}
const serverNow = () => Date.now() + clockOffset;

export function open() {
  ui.closeSheets();
  document.querySelectorAll('[data-play$=":ranked"]').forEach(b => { b.textContent = S.player ? 'Ranked' : 'Ranked (sign in)'; });
  $('arcade').hidden = false;
  ui.sfx('open_001', 0.3);
}

// start a game. For an invite you make: mode 'private' and no roomId; to accept one: the roomId.
export async function start(kind, mode, roomId) {
  ui.closeSheets();
  if (cur) return null;
  if (mode === 'ranked' && !S.player) {
    ui.toast('Ranked games need a Verse ID. Sign in with your wallet first: it is free.');
    S.onBringNft?.();
    return null;
  }
  let room;
  try {
    const opts = { mode, skin: S.skin % 5, session: S.token || undefined };
    room = roomId ? await S.client.joinById(roomId, opts) : mode === 'ranked' ? await S.client.joinOrCreate(kind, opts) : await S.client.create(kind, opts);
  } catch (e) {
    ui.toast(e.message && e.message.length < 120 ? e.message : 'Could not start the game. Try again.');
    return null;
  }
  cur = { kind, room, mode, scene: null, results: null };
  document.body.classList.add('running');
  $('results').hidden = true; $('resAch').hidden = true;
  room.onMessage('results', r => showResults(r));
  room.onLeave(() => { if (cur && cur.room === room && !cur.results) { ui.toast('The game connection closed.'); exit(); } });
  game.scene.sleep('city');
  if (kind === 'trait') startQuiz(room);
  else startScene(kind, room);
  room.onMessage('*', () => {});
  ui.sfx('confirmation_001', 0.3);
  return room;
}

function startScene(kind, room) {
  const hud = kind === 'run' ? 'runHud' : 'warsHud';
  $(hud).hidden = false;
  $(kind === 'run' ? 'runMsg' : 'warsMsg').textContent = '';
  $(kind === 'run' ? 'runHint' : 'warsHint').hidden = false;
  for (const k of Object.keys(SCENES)) if (game.scene.getScene(k)) game.scene.remove(k);
  game.scene.add(kind, SCENES[kind], true, {
    room,
    hooks: {
      dpr: ui.dpr,
      sfx: (k, v) => ui.sfx(k, v),
      serverNow,
      stick: () => S.scene?.input2 || { x: 0, y: 0 },
      ready: scene => { if (cur) cur.scene = scene; },
      phase: p => onPhase(kind, p),
      tick: scene => (kind === 'run' ? runHud : warsHud)(scene),
    },
  });
  if (kind === 'run') {
    // jump: Space / W / Up, or hold anywhere on the screen
    const isJump = e => e.code === 'Space' || e.code === 'KeyW' || e.code === 'ArrowUp';
    keyDown = e => { if (isJump(e)) { e.preventDefault(); cur?.scene?.setHeld(1); } };
    keyUp = e => { if (isJump(e)) { e.preventDefault(); cur?.scene?.setHeld(0); } };
    padDown = e => { if (e.target.closest('button, a, .sheet')) return; e.preventDefault(); cur?.scene?.setHeld(1); };
    padUp = () => cur?.scene?.setHeld(0);
    window.addEventListener('keydown', keyDown); window.addEventListener('keyup', keyUp);
    $('stage').addEventListener('pointerdown', padDown); window.addEventListener('pointerup', padUp); window.addEventListener('pointercancel', padUp);
  }
}

const lastCount = {};
function countdown(el, n) {
  el.className = 'runmsg big'; el.textContent = String(n || 1);
  if (n !== lastCount.n) { lastCount.n = n; ui.sfx('tick_001', 0.35); }
}
function onPhase(kind, p) {
  const el = $(kind === 'run' ? 'runMsg' : 'warsMsg');
  if (p === 'race' || p === 'play') {
    el.textContent = kind === 'wars' ? 'FIGHT' : 'GO'; el.className = 'runmsg big'; ui.sfx('maximize_001', 0.4);
    setTimeout(() => { if (el.textContent === 'GO' || el.textContent === 'FIGHT') el.textContent = ''; }, 700);
    setTimeout(() => { $(kind === 'run' ? 'runHint' : 'warsHint').hidden = true; }, 6000);
  }
}
const lobbyText = (s, what) => s.mode === 'ranked' ? `Ranked ${what} · ${s.players ?? s.racers} of 8 · starts in ${s.lobbyLeft}` : s.mode === 'private' ? `Waiting for your friend · starts in ${s.lobbyLeft}` : 'Getting ready…';

function runHud(scene) {
  const s = scene.status();
  if (!s) return;
  if (s.phase === 'lobby') { $('runMsg').className = 'runmsg'; $('runMsg').textContent = lobbyText(s, 'race'); }
  else if (s.phase === 'count') countdown($('runMsg'), s.countLeft);
  const ord = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');
  $('runPlace').textContent = s.phase === 'race' || s.phase === 'done' ? (s.racers > 1 ? `${ord(s.place)} of ${s.racers}` : (s.mode === 'ranked' ? 'Ranked, solo' : 'Practice')) : (s.mode === 'ranked' ? 'Ranked' : s.mode === 'private' ? 'With friends' : 'Practice');
  $('runTime').textContent = s.fin ? (s.fin / 30).toFixed(2) + ' s' : s.secs.toFixed(1) + ' s';
  $('runProg').style.width = (s.progress * 100).toFixed(1) + '%';
  if (s.fin && s.phase === 'race') { $('runMsg').className = 'runmsg'; $('runMsg').textContent = 'Finished! Waiting for the others…'; }
}

function warsHud(scene) {
  const s = scene.status(), el = $('warsMsg');
  if (!s) return;
  if (s.phase === 'lobby') { el.className = 'runmsg'; el.textContent = lobbyText(s, 'battle') + (s.mode === 'ranked' && s.players < 2 ? ' · needs 2 players' : ''); }
  else if (s.phase === 'count') countdown(el, s.countLeft);
  else if (s.phase === 'play' && s.out) { el.className = 'runmsg'; el.textContent = 'You are out. Watching the rest…'; }
  $('warsInfo').textContent = s.phase === 'play' || s.phase === 'done' ? `${s.team} · ${s.alive} standing` : (s.mode === 'ranked' ? 'Ranked' : s.mode === 'private' ? 'With friends' : 'Practice');
  $('warsTime').textContent = s.phase === 'play' ? s.left + ' s' : '';
  const d = $('warsDash');
  d.disabled = s.phase !== 'play' || s.out || s.dash > 0;
  d.textContent = s.dash > 0 ? 'Dash ' + (s.dash / 1000).toFixed(1) : 'Dash';
}

// ── Trait Hunter: a sheet of questions; the server says what was right after each round ──
let quiz = null;
function startQuiz(room) {
  quiz = { room, q: null, picked: -1, timer: 0 };
  cur.scene = { status: quizStatus };
  $('quiz').hidden = false; $('quizQ').hidden = true; $('quizOpts').textContent = '';
  $('quizMsg').textContent = 'Getting ready…'; $('quizRound').textContent = room.state.mode === 'ranked' ? 'Ranked' : room.state.mode === 'private' ? 'With friends' : 'Practice';
  room.onMessage('q', q => ask(q));
  room.onMessage('reveal', r => reveal(r));
  quiz.timer = setInterval(quizTick, 100);
  keyDown = e => { const n = '1234'.indexOf(e.key); if (n >= 0 && !$('quiz').hidden) pick(n); };
  window.addEventListener('keydown', keyDown);
}
function quizStatus() {
  const st = quiz?.room.state; if (!st) return null;
  const me = st.players.get(quiz.room.sessionId);
  return { mode: st.mode, phase: st.phase, round: st.round, sub: st.sub, score: me ? me.score : 0, right: me ? me.right : 0, players: st.players.size, picked: quiz.picked, options: quiz.q ? quiz.q.options : [] };
}
function quizTick() {
  if (!quiz) return;
  const st = quiz.room.state, now = serverNow();
  const me = st.players.get(quiz.room.sessionId);
  if (st.phase === 'lobby') $('quizMsg').textContent = lobbyText({ mode: st.mode, players: st.players.size, lobbyLeft: Math.max(0, Math.ceil((st.lobbyEnds - now) / 1000)) }, 'game');
  else if (st.phase === 'count') { const n = Math.max(1, Math.ceil((st.startAt - now) / 1000)); $('quizMsg').textContent = 'Starting in ' + n; if (n !== lastCount.n) { lastCount.n = n; ui.sfx('tick_001', 0.35); } }
  if (st.sub === 'ask' && st.endsAt) $('quizTime').style.width = Math.max(0, Math.min(100, (st.endsAt - now) / 100)).toFixed(1) + '%';
  $('quizScore').textContent = me ? me.score + ' pts' : '';
  const b = $('quizBoard'); b.textContent = '';
  if (st.players.size > 1) [...st.players.values()].sort((a, c) => c.score - a.score).forEach(p => { const li = document.createElement('li'); li.textContent = `${p.name} · ${p.score}${p.answered && st.sub === 'ask' ? ' · answered' : ''}`; if (p === me) li.className = 'me'; b.append(li); });
}
function ask(q) {
  quiz.q = q; quiz.picked = -1;
  $('quizMsg').textContent = '';
  $('quizRound').textContent = `Round ${q.round} of ${q.total}`;
  $('quizQ').hidden = false;
  $('quizPrompt').textContent = q.prompt;
  $('quizPic').hidden = !q.picture; if (q.picture) $('quizPic').src = q.picture;
  $('quizClue').hidden = !q.clue; $('quizClue').textContent = q.clue;
  const o = $('quizOpts'); o.textContent = '';
  q.options.forEach((label, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn opt'; b.textContent = label; b.addEventListener('click', () => pick(i)); o.append(b); });
  ui.sfx('select_001', 0.3);
}
function pick(i) {
  if (!quiz?.q || quiz.picked >= 0 || quiz.room.state.sub !== 'ask') return;
  quiz.picked = i;
  quiz.room.send('a', { round: quiz.q.round, pick: i });
  [...$('quizOpts').children].forEach((b, j) => { b.disabled = true; if (j === i) b.classList.add('picked'); });
  ui.sfx('click_002', 0.3);
}
function reveal(r) {
  const btns = [...$('quizOpts').children];
  btns.forEach((b, j) => { b.disabled = true; if (j === r.answer) b.classList.add('right'); else if (j === quiz.picked) b.classList.add('wrong'); });
  const mine = r.picks[quiz.room.sessionId];
  $('quizMsg').textContent = mine?.right ? `Right! +${mine.gained}` : quiz.picked < 0 ? 'Too slow.' : 'Not this time.';
  ui.sfx(mine?.right ? 'confirmation_002' : 'error_002', 0.35);
}

// ── results (all games) ──
function showResults(r) {
  if (!cur) return;
  cur.results = r;
  for (const id of ['runMsg', 'warsMsg']) $(id).textContent = '';
  $('quiz').hidden = true;
  const t = $('resTable'); t.textContent = '';
  const myVerse = S.player?.verse;
  const head = t.insertRow();
  const ranked = r.mode === 'ranked';
  for (const h of ['', 'Player', cur.kind === 'run' ? 'Time' : 'Result', ranked ? 'Points' : '', 'XP']) { const c = head.insertCell(); c.textContent = h; c.className = 'n'; }
  const myId = cur.room.sessionId;
  for (const x of r.results) {
    const row = t.insertRow();
    const mine = myVerse ? x.verse === myVerse : x.name === (cur.room.state.players || cur.room.state.runners)?.get(myId)?.name;
    if (mine) row.className = 'me';
    const cells = [x.place ? '#' + x.place : '–', x.name, x.detail || '', ranked ? String(x.points) : '', x.xp ? '+' + x.xp : ''];
    cells.forEach((v, i) => { const c = row.insertCell(); c.textContent = v; if (i !== 1 && i !== 2) c.className = 'n'; });
  }
  const mine = r.results.find(x => myVerse && x.verse === myVerse);
  $('resTitle').textContent = (r.winner ? `${r.winner} win · ` : '') + NAMES[cur.kind] + (ranked ? ' · ranked' : cur.mode === 'private' ? ' · with friends' : ' · practice');
  $('resNote').textContent = mine?.note || (ranked ? 'Points count for the day, week and season boards.' : (S.player ? 'Practice and games with friends give a little XP and no points. Ranked counts for the board.' : 'Sign in to play ranked for the board and the prize pool.'));
  if (mine?.new?.length) { $('resAch').hidden = false; $('resAch').textContent = 'New achievement: ' + mine.new.join(', '); }
  $('resAgain').textContent = cur.kind === 'run' ? 'Race again' : 'Play again';
  $('results').hidden = false;
  ui.sfx('confirmation_002', 0.4);
  if (S.player) ui.refreshPlayer?.();
}

// invite someone: make a private room for that game, then tell them where it is
export async function invite(tag, kind) {
  const room = await start(kind, 'private');
  if (!room) return;
  const r = await fetch('/api/invite', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.token }, body: JSON.stringify({ tag, game: kind, roomId: room.roomId }) }).then(r => r.json().then(j => ({ ok: r.ok, ...j }))).catch(() => ({ ok: false, error: 'Could not send the invite.' }));
  ui.toast(r.ok ? `Invite sent to ${tag}. The game starts when they join, or in 20 seconds.` : r.error);
  if (!r.ok) exit(true);
}

export async function exit(quiet) {
  const r = cur; cur = null;
  if (keyDown) window.removeEventListener('keydown', keyDown);
  if (keyUp) window.removeEventListener('keyup', keyUp);
  if (padDown) { $('stage').removeEventListener('pointerdown', padDown); window.removeEventListener('pointerup', padUp); window.removeEventListener('pointercancel', padUp); }
  keyDown = keyUp = padDown = padUp = null;
  if (quiz) { clearInterval(quiz.timer); quiz = null; }
  document.body.classList.remove('running');
  for (const id of ['runHud', 'warsHud', 'quiz', 'results']) $(id).hidden = true;
  for (const k of Object.keys(SCENES)) if (game.scene.getScene(k)) game.scene.remove(k);
  game.scene.wake('city');
  if (r) { try { await r.room.leave(true); } catch { /* gone */ } }
  if (!quiet) ui.sfx('close_001', 0.3);
}
