// Page wiring: starts Phaser, connects to the live city, runs the HUD (chat, joystick,
// cards, menu). The landing page and the game are the same page: the city you see
// behind the intro card is the real one, watched as a spectator until you walk in.
import { CityScene, frameOf } from '/client/scene.js';
import { SKINS, skinCss } from '/lib/world.mjs';
import { init as initAccount } from '/client/account.js';
import { initArcade } from '/client/arcade.js';
import { initSocial } from '/client/social.js';
import { serverBase } from '/client/net.js';

const $ = id => document.getElementById(id);
const S = { scene: null, room: null, client: null, mode: 'watch', me: null, skin: Number(localStorage.getItem('nv.skin') || 0), muted: new Set(JSON.parse(localStorage.getItem('nv.muted') || '[]')), chat: [], typing: false, reconnecting: false, product: 'NFTVERSE', version: '' };
window.NV = S;
const isTouch = matchMedia('(pointer: coarse)').matches;
const dpr = () => Math.min(window.devicePixelRatio || 1, 2);

// ── config: product name and version from the server (one value to rename) ──
fetch('/api/config').then(r => r.json()).then(c => {
  S.product = c.product; S.version = c.version;
  document.querySelectorAll('[data-product]').forEach(e => { e.textContent = c.product; });
  $('ver').textContent = 'v' + c.version;
}).catch(() => {});

// ── Phaser ──
const box = $('world');
const size = () => [Math.max(1, box.clientWidth), Math.max(1, box.clientHeight)];
let [w0, h0] = size();
const game = new Phaser.Game({
  type: Phaser.AUTO, parent: box, banner: false, pixelArt: true, roundPixels: true, backgroundColor: '#0a0a1f',
  scale: { mode: Phaser.Scale.NONE, width: w0 * dpr(), height: h0 * dpr(), zoom: 1 / dpr() },
  input: { activePointers: 3 },
  audio: { disableWebAudio: false },
  fps: { target: 60 },
  scene: [],
});
const hooks = {
  ready: scene => { S.scene = scene; watch(); loadDemos(); loadPlaces(); },
  dpr,
  typing: () => S.typing,
  joyActive: () => joy.active,
  sendMove: m => { if (S.room && S.mode === 'play') S.room.send('move', m); },
  openCard: id => openCard(id),
  place: name => { $('place').textContent = name || ''; if (name) toast(name); },
  door: name => {
    if (name === 'The Arcade' || name === 'The Arena') S.arcade.open();
    else if (name === 'NFT Gallery') placeCard('NFT Gallery', 'Every collection you can bring, its licence, and who plays as one.', [['Open the gallery', '/gallery'], ['Prize pool', '/prizes']]);
    else toast(`${name}: opens in a later build.`);
  },
  attachPortrait: null,
};
S.hooks = hooks;
const fontReady = Promise.race([document.fonts.load('16px "Pixelify Sans"'), new Promise(r => setTimeout(r, 2500))]);
fontReady.finally(() => game.scene.add('city', CityScene, true, { hooks }));
new ResizeObserver(() => {
  const [w, h] = size();
  game.scale.resize(w * dpr(), h * dpr());
  game.scale.setZoom(1 / dpr());
}).observe(box);

// ── network ──
S.base = await serverBase();
S.client = new Colyseus.Client(S.base || location.origin);
// the public site's machine may restart and come back on a new address: ask again before retrying
async function refreshBase() {
  const b = await serverBase();
  if (b && b !== S.base) S.client = new Colyseus.Client(b);
  S.base = b;
  return b;
}
const RESTING = 'The city is resting right now. It opens again soon: this page will join by itself.';

// a join that a newer one overtook (Play pressed while the watch join was still connecting)
// leaves its own room and returns null, so the page never holds two city connections
async function join(options) {
  const seq = S.joinSeq = (S.joinSeq || 0) + 1;
  if (S.room) { const r = S.room; S.room = null; try { await r.leave(true); } catch (e) { /* already gone */ } }
  S.scene?.clearPlayers();
  const room = await S.client.joinOrCreate('city', options);
  if (seq !== S.joinSeq) { room.leave(true).catch(() => {}); return null; }
  S.room = room;
  const cb = Colyseus.getStateCallbacks(room);
  cb(room.state).players.onAdd((p, id) => S.scene?.addPlayer(id, p));
  cb(room.state).players.onRemove((p, id) => S.scene?.removePlayer(id));
  cb(room.state).listen('online', n => setLive(n));
  room.onMessage('history', lines => { $('chatlog').textContent = ''; S.chat = []; lines.forEach(l => addLine(l, false)); });
  room.onMessage('chat', line => { addLine(line, true); if (!S.muted.has(line.name)) S.scene?.say(line.id, line.text); if (line.id !== S.me?.id) S.scene?.sfx('tick_001', 0.25); });
  room.onMessage('you', me => { S.me = me; });
  room.onMessage('snap', p => S.scene?.snap(p.x, p.y));
  room.onMessage('notice', n => toast(n.text));
  room.onMessage('invite', m => S.social?.onInvite(m));
  room.onMessage('shower', m => { if (!m) return; S.scene?.showShower(m); toast(`Bitcoin block ${m.height.toLocaleString('en-US')} was just found: coins are falling in Genesis Plaza for a minute.`); S.scene?.sfx('bong_001', 0.35); });
  room.onMessage('coin', m => S.scene?.removeCoin(m.id));
  room.onMessage('coinGot', m => { S.scene?.sfx('pluck_001', 0.4); if (m.xp) toast(`Coin! +${m.xp} XP`); else if (!S.player) toast('Coin! Sign in and coins give XP.'); });
  room.onMessage('friend', m => S.social?.onFriend(m));
  room.onMessage('*', () => {});
  room.onLeave(code => { if (S.room === room) lost(code); });
  return room;
}

function setLive(n) {
  $('live').textContent = n === 1 ? '1 player in the city now' : `${n} players in the city now`;
}

async function watch() {
  S.mode = 'watch';
  try {
    if (!S.base && !(await refreshBase())) { showConn(RESTING); return setTimeout(watch, 20000); }
    if (await join({ spectate: true })) { S.scene.setMode('watch'); hideConn(); }
  }
  catch (e) { const b = await refreshBase(); showConn(b ? 'The city is offline. Trying again…' : RESTING); setTimeout(watch, b ? 3000 : 20000); }
}

async function play(options = {}) {
  try {
    if (!(await join({ skin: S.skin, session: S.token || undefined, ...options }))) return;
    S.mode = 'play';
    // the 'you' message names our sessionId; the room's own id is the same
    S.me = S.me && S.me.id === S.room.sessionId ? S.me : { id: S.room.sessionId };
    S.scene.setMode('play', S.room.sessionId);
    const wait = () => (S.scene.views.has(S.room.sessionId) ? S.scene.follow() : requestAnimationFrame(wait));
    wait();
    document.body.classList.remove('landing'); document.body.classList.add('playing');
    $('hero').hidden = true; $('hud').hidden = false; $('menuBtn').hidden = false; $('gamesBtn').hidden = false;
    window.scrollTo(0, 0);
    hideConn();
    S.scene.sfx('confirmation_001', 0.35);
  } catch (e) {
    console.warn('join failed', e);
    toast('Could not walk in. Try again in a moment.');
    watch();
  }
}

async function leave() {
  closeSheets();
  document.body.classList.remove('playing', 'chatting'); document.body.classList.add('landing');
  $('hero').hidden = false; $('hud').hidden = true; $('menuBtn').hidden = true; $('gamesBtn').hidden = true;
  await watch();
}

function lost(code) {
  if (S.reconnecting) return;
  S.reconnecting = true;
  showConn('Connection lost. Reconnecting…');
  const wasPlaying = S.mode === 'play';
  let tries = 0;
  const again = async () => {
    tries++;
    try { if (wasPlaying) await play(); else await join({ spectate: true }); S.reconnecting = false; hideConn(); }
    catch (e) { const b = await refreshBase(); if (!b) showConn(RESTING); setTimeout(again, b ? Math.min(8000, 1000 * tries) : 20000); }
  };
  setTimeout(again, 800);
}
const showConn = t => { $('conn').textContent = t; $('conn').hidden = false; };
const hideConn = () => { $('conn').hidden = true; };

// ── chat ──
function addLine(l, fresh) {
  S.chat.push(l); if (S.chat.length > 50) S.chat.shift();
  if (S.muted.has(l.name)) return;
  const p = document.createElement('p');
  const b = document.createElement('b'); b.textContent = l.name; if (l.color) b.style.color = l.color;
  p.append(b, document.createTextNode(l.text));
  const log = $('chatlog');
  log.append(p);
  while (log.children.length > (isTouch ? 5 : 9)) log.firstChild.remove();
  if (fresh) setTimeout(() => { if (p.isConnected && log.children.length > 3) p.style.opacity = '.75'; }, 12000);
}
function sysLine(text) { const p = document.createElement('p'); p.className = 'sys'; p.textContent = text; $('chatlog').append(p); }
S.sysLine = sysLine;

$('chatbar').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('chatInput').value.trim();
  if (v && S.room && S.mode === 'play') S.room.send('chat', v);
  $('chatInput').value = '';
  if (isTouch) { $('chatInput').blur(); document.body.classList.remove('chatting'); }
});
$('chatInput').addEventListener('focus', () => { S.typing = true; });
$('chatInput').addEventListener('blur', () => { S.typing = false; if (isTouch) setTimeout(() => { if (!S.typing) document.body.classList.remove('chatting'); }, 150); });
$('chatBtn').addEventListener('click', () => { document.body.classList.add('chatting'); $('chatInput').focus(); });
document.addEventListener('keydown', e => {
  if (S.mode !== 'play') return;
  if (e.key === 'Enter' && document.activeElement !== $('chatInput') && !document.querySelector('.sheet:not([hidden])')) { e.preventDefault(); $('chatInput').focus(); }
  else if (e.key === 'Escape') { if (document.activeElement === $('chatInput')) $('chatInput').blur(); closeSheets(); }
});

// ── joystick (phones): touch the lower-left half of the screen and drag ──
const joy = { active: false, id: null, cx: 0, cy: 0 };
const R = 48;
box.addEventListener('pointerdown', e => {
  if (S.mode !== 'play' || e.pointerType === 'mouse' || (S.arcade?.kind() && S.arcade.kind() !== 'wars')) return;
  const r = box.getBoundingClientRect();
  if (e.clientY < r.top + r.height * 0.5 || e.clientX > r.left + r.width * 0.6) return;
  joy.active = true; joy.id = e.pointerId; joy.cx = e.clientX; joy.cy = e.clientY;
  const el = $('joy'); el.hidden = false; el.style.left = (e.clientX - r.left - 64) + 'px'; el.style.top = (e.clientY - r.top - 64) + 'px';
  moveNub(0, 0);
}, { capture: true });
window.addEventListener('pointermove', e => {
  if (!joy.active || e.pointerId !== joy.id) return;
  let dx = e.clientX - joy.cx, dy = e.clientY - joy.cy;
  const d = Math.hypot(dx, dy);
  if (d > R) { dx *= R / d; dy *= R / d; }
  moveNub(dx, dy);
  if (S.scene) { S.scene.input2.x = dx / R; S.scene.input2.y = dy / R; }
});
const endJoy = e => {
  if (!joy.active || e.pointerId !== joy.id) return;
  joy.active = false; $('joy').hidden = true;
  if (S.scene) { S.scene.input2.x = 0; S.scene.input2.y = 0; }
};
window.addEventListener('pointerup', endJoy); window.addEventListener('pointercancel', endJoy);
function moveNub(dx, dy) { const n = document.querySelector('#joy .nub'); n.style.transform = `translate(${dx}px, ${dy}px)`; }

// ── sheets ──
function closeSheets() { for (const id of ['picker', 'card', 'menu', 'acct', 'arcade', 'invite', 'invitePick', 'friends']) $(id).hidden = true; }
function spriteDiv(skin) {
  const d = document.createElement('div'); d.className = 'sprite';
  const c = skinCss(skin); d.style.backgroundImage = c.image; d.style.backgroundSize = c.size; d.style.backgroundPosition = c.position;
  return d;
}
function buildPicker() {
  const wrap = $('skins'); wrap.textContent = '';
  for (let s = 0; s < SKINS; s++) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'skin'; b.setAttribute('aria-label', 'Character ' + (s + 1));
    b.setAttribute('aria-pressed', String(s === S.skin)); b.append(spriteDiv(s));
    b.addEventListener('click', () => { S.skin = s; localStorage.setItem('nv.skin', s); wrap.querySelectorAll('.skin').forEach((x, i) => x.setAttribute('aria-pressed', String(i === s))); S.scene?.sfx('click_002', 0.3); });
    wrap.append(b);
  }
}
$('playBtn').addEventListener('click', () => { if (S.player) { $('hero').hidden = true; play(); return; } buildPicker(); $('hero').hidden = true; $('picker').hidden = false; S.scene?.sfx('open_001', 0.3); });
$('pickClose').addEventListener('click', () => { $('picker').hidden = true; $('hero').hidden = false; });
$('goBtn').addEventListener('click', () => { $('picker').hidden = true; play(); });
$('nftBtn').addEventListener('click', () => { S.onBringNft ? S.onBringNft() : toast('Bringing your NFT arrives in the next build.'); });
$('menuBtn').addEventListener('click', () => { closeSheets(); $('menu').hidden = false; });
$('menuClose').addEventListener('click', closeSheets);
$('leaveBtn').addEventListener('click', leave);
$('meBtn').addEventListener('click', () => { closeSheets(); S.account.me(); });
$('nftMenuBtn').addEventListener('click', () => { closeSheets(); S.onBringNft(); });
initAccount(S, { closeSheets, toast: t => toast(t), sfx: (k, v) => S.scene?.sfx(k, v ?? 0.35), spriteDiv: s => spriteDiv(s), play: () => play(), leave: () => leave() });
initArcade(S, game, { closeSheets, toast: t => toast(t), sfx: (k, v) => S.scene?.sfx(k, v ?? 0.35), dpr, refreshPlayer: () => S.account.refresh() });
initSocial(S, { closeSheets, toast: t => toast(t), sfx: (k, v) => S.scene?.sfx(k, v ?? 0.35) });

// demo walkers: real open-licence NFT pictures, read live by the server, tagged DEMO
// (a fresh server reads them in the background for ~30 s, so an empty answer is asked again)
async function loadDemos(tries = 0) {
  if (!S.base) return setTimeout(() => loadDemos(tries), 20000);   // the city is resting: ask when it is back
  try { const r = await fetch('/api/demo').then(r => r.json()); if (r.demos?.length) return S.scene.addDemos(r.demos); } catch { /* the city works without them */ }
  if (tries < 4) setTimeout(() => loadDemos(tries + 1), 15000 * (tries + 1));
}

// the Collection District's live counts and the Hall of Fame's real top three, as words in the world
async function loadPlaces() {
  if (!S.base) { clearTimeout(S.placesTimer); S.placesTimer = setTimeout(loadPlaces, 20000); return; }
  try { const d = await fetch('/api/district').then(r => r.json()); S.scene?.setDistrict(d.plots); } catch { /* try again later */ }
  try {
    const b = await fetch('/api/board?period=season').then(r => r.json());
    const top = b.rows.slice(0, 3).map(r => `#${r.rank} ${r.tag}`);
    S.scene?.setHall(`Hall of Fame\n${top.length ? top.join('\n') : 'No ranked scores yet'}\n${b.season.live ? 'Season 1' : 'Season 1 starts soon'}`);
  } catch { /* try again later */ }
  clearTimeout(S.placesTimer);
  S.placesTimer = setTimeout(loadPlaces, 30000);
}

// a door to a page outside the city (the Gallery)
function placeCard(name, sub, links) {
  closeSheets();
  $('cardName').textContent = name;
  $('cardSub').textContent = sub;
  $('cardAvatar').textContent = ''; $('cardAvatar').hidden = true;
  const acts = $('cardActions'); acts.textContent = '';
  links.forEach(([label, href], i) => { const a = document.createElement('a'); a.className = 'btn small' + (i ? '' : ' primary'); a.href = href; a.textContent = label; acts.append(a); });
  const c = document.createElement('button'); c.type = 'button'; c.className = 'btn small ghost'; c.textContent = 'Close'; c.addEventListener('click', closeSheets); acts.append(c);
  $('card').hidden = false;
}

function openCard(id) {
  if (String(id).startsWith('demo:')) return openDemoCard(id);
  const v = S.scene?.views.get(id);
  if (!v) return;
  closeSheets();
  const p = v.p;
  $('cardName').textContent = p.name;
  $('cardSub').textContent = p.verse ? `Verse ID #${p.verse}${p.label ? ' · ' + p.label : ''}` : 'Guest · no Verse ID yet';
  const av = $('cardAvatar'); av.textContent = ''; av.hidden = false;
  if (p.nft) { const img = document.createElement('img'); img.src = p.nft; img.alt = ''; av.append(img); } else av.append(spriteDiv(p.skin));
  const acts = $('cardActions'); acts.textContent = '';
  const btn = (label, fn, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small ' + cls; b.textContent = label; b.addEventListener('click', fn); acts.append(b); return b; };
  if (id !== S.me?.id) {
    for (const extra of (S.cardButtons || [])) extra(p, id, btn);
    const muted = S.muted.has(p.name);
    btn(muted ? 'Unmute' : 'Mute', () => {
      if (muted) S.muted.delete(p.name); else S.muted.add(p.name);
      localStorage.setItem('nv.muted', JSON.stringify([...S.muted]));
      toast(muted ? `${p.name} unmuted` : `${p.name} muted. You will not see their chat.`); closeSheets();
    });
  } else {
    btn('This is you', () => {}, 'ghost').disabled = true;
  }
  btn('Close', closeSheets, 'ghost');
  $('card').hidden = false;
  S.scene?.sfx('select_001', 0.3);
}
S.openCard = openCard;
function openDemoCard(id) {
  const v = S.scene?.demos.get(id);
  if (!v) return;
  closeSheets();
  const d = v.p.demo;
  $('cardName').textContent = d.name;
  $('cardSub').textContent = `DEMO · ${d.collectionName} (${d.licence}). Not a player.`;
  const av = $('cardAvatar'); av.textContent = ''; av.hidden = false;
  const img = document.createElement('img'); img.src = d.portrait; img.alt = ''; av.append(img);
  const acts = $('cardActions'); acts.textContent = '';
  const note = document.createElement('p'); note.className = 'fine'; note.textContent = 'This could be yours: import your NFT and it walks the city as you.'; acts.append(note);
  const b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'btn small primary'; b1.textContent = 'Bring my NFT';
  b1.addEventListener('click', () => { closeSheets(); S.onBringNft ? S.onBringNft() : null; });
  const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'btn small ghost'; b2.textContent = 'Close'; b2.addEventListener('click', closeSheets);
  acts.append(b1, b2);
  $('card').hidden = false;
  S.scene?.sfx('select_001', 0.3);
}

let toastT = 0;
function toast(text) {
  const t = $('toast'); t.textContent = text; t.classList.add('on'); (window.__toastLog ||= []).push(text);
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600);
}
S.toast = toast;

// ── test hooks for the headless checks ──
window.__NV = {
  state: () => {
    const sc = S.scene;
    const me = sc?.views.get(S.me?.id);
    return {
      ready: !!sc, mode: S.mode, me: me ? { id: me.id, name: me.p.name, x: me.x, y: me.y } : null,
      players: sc ? [...sc.views.values()].map(v => ({ id: v.id, name: v.p.name, x: v.p.x, y: v.p.y, verse: v.p.verse, nft: v.p.nft })) : [],
      chat: S.chat.map(l => l.name + ': ' + l.text), demos: sc ? sc.demos.size : 0, zoom: sc?.zoomNow, place: $('place').textContent, online: S.room?.state?.online ?? null,
    };
  },
  walk: (dx, dy, ms) => new Promise(res => { S.scene.input2.x = dx; S.scene.input2.y = dy; setTimeout(() => { S.scene.input2.x = 0; S.scene.input2.y = 0; setTimeout(res, 150); }, ms); }),
  walkTo: (x, y) => { const me = S.scene.views.get(S.me.id); S.scene.path = window.__NVfind(me.x, me.y, x, y); return !!S.scene.path; },
  play: () => play(),
  arcade: () => S.arcade,
  hold: h => S.arcade.scene()?.setHeld(h),
};
import('/lib/world.mjs').then(m => { window.__NVfind = (a, b, c, d) => m.findPath(S.scene.world, a, b, c, d); });
