// Accounts in the page: sign in with a wallet, gamer tag + Verse ID, pick your NFT, switch NFT.
import { findWallets, phoneLinks, isCancel } from '/client/wallets.js';

const $ = id => document.getElementById(id);
const CHAIN_NAME = { bitcoin: 'Bitcoin', ethereum: 'Ethereum', solana: 'Solana' };
let S, ui;

export function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json' };
  if (S.token) headers.authorization = 'Bearer ' + S.token;
  return fetch(path, { method: opts.body ? 'POST' : (opts.method || 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined })
    .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: r.status }); return j; });
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === 'text') e.textContent = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
const btn = (label, fn, cls = '') => el('button', { type: 'button', class: 'btn ' + cls, on: { click: fn } }, label);

function show(...nodes) {
  ui.closeSheets();
  const box = $('acct'); box.textContent = ''; box.append(...nodes); box.hidden = false;
  $('hero').hidden = true;
  box.scrollTop = 0;
}
function close() {
  $('acct').hidden = true;
  if (S.mode !== 'play') $('hero').hidden = false;
}
const note = (text, cls = 'fine') => el('p', { class: cls, text });
const busy = (b, label) => { b.disabled = true; b.dataset.label = b.textContent; b.textContent = label; return () => { b.disabled = false; b.textContent = b.dataset.label; }; };

export function init(state, hooks) {
  S = state; ui = hooks;
  S.token = localStorage.getItem('nv.session') || null;
  S.player = null;
  S.account = { open: openSignIn, me: openMe, refresh };
  if (S.token) refresh();
  else heroButtons();
  S.onBringNft = () => (S.player ? openNfts() : openSignIn());
}

export async function refresh() {
  if (!S.token) { S.player = null; heroButtons(); return null; }
  try {
    const r = await api('/api/me');
    S.player = r.player || null;
    if (r.needsTag) S.needsTag = true;
  } catch (e) {
    if (e.status === 401) { S.token = null; localStorage.removeItem('nv.session'); }
    S.player = null;
  }
  heroButtons();
  return S.player;
}

function heroButtons() {
  const play = $('playBtn'), nft = $('nftBtn');
  if (S.player) {
    play.textContent = `Play as ${S.player.tag}`;
    nft.textContent = S.player.nft ? 'Switch NFT' : 'Bring your NFT';
    $('heroNote').textContent = `Signed in · Verse ID #${S.player.verse}` + (S.player.nft ? ` · ${S.player.nft.name}` : '');
  } else {
    play.textContent = 'Play now, free';
    nft.textContent = 'Bring your NFT';
    $('heroNote').textContent = 'No sign-up to walk around. What you see behind this card is the live city.';
  }
  const me = $('meBtn'); if (me) me.hidden = !S.player;
  S.social?.refresh();
}

// ── 1. sign in ──
function openSignIn(linking = false) {
  const list = el('div', { class: 'walletlist' });
  const status = note('');
  const tabs = el('div', { class: 'tabs', role: 'tablist' });
  const pick = async chain => {
    tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.chain === chain)));
    list.textContent = ''; list.append(note('Looking for wallets in this browser…'));
    const ws = await findWallets(chain);
    list.textContent = '';
    for (const w of ws) {
      const b = el('button', { type: 'button', class: 'btn wallet' }, w.icon ? el('img', { src: w.icon, alt: '' }) : null, w.name);
      b.addEventListener('click', () => signIn(w, chain, b, status));
      list.append(b);
    }
    if (!ws.length) {
      list.append(note(`No ${CHAIN_NAME[chain]} wallet found in this browser.`, 'fine warn'));
      for (const l of phoneLinks(chain)) list.append(el('a', { class: 'btn ghost', href: l.href, rel: 'noopener' }, l.name));
    }
  };
  for (const c of ['bitcoin', 'ethereum', 'solana']) tabs.append(el('button', { type: 'button', class: 'tab', role: 'tab', 'data-chain': c, on: { click: () => pick(c) } }, CHAIN_NAME[c]));
  show(
    el('h2', { text: linking ? 'Link another wallet' : 'Sign in with your wallet' }),
    note('You sign one message. It proves the wallet is yours and cannot move or spend anything. Nothing is ever transferred.'),
    tabs, list, status,
    el('div', { class: 'cta' }, btn('Back', close, 'ghost')),
  );
  pick(S.lastChain || 'bitcoin');
}

async function signIn(w, chain, b, status) {
  const done = busy(b, 'Check your wallet…');
  status.textContent = ''; status.className = 'fine';
  try {
    const address = await w.connect();
    const { nonce, message } = await api('/api/auth/nonce', { body: { chain, address } });
    const signature = await w.sign(address, message);
    const r = await api('/api/auth/verify', { body: { chain, address, nonce, signature } });
    S.token = r.token; localStorage.setItem('nv.session', r.token); S.lastChain = chain;
    S.wallet = { chain, address };
    ui.sfx('confirmation_001');
    if (r.needsTag) return openTag(chain, address);
    S.player = r.player; heroButtons();
    if (r.linked) ui.toast(`${CHAIN_NAME[chain]} wallet linked to Verse ID #${r.player.verse}`);
    openNfts();
  } catch (e) {
    done();
    status.className = 'fine warn';
    status.textContent = isCancel(e) ? 'You closed the wallet window. Nothing was signed.' : (e.message || 'The wallet did not answer.');
    ui.sfx('error_002');
  }
}

// ── 2. gamer tag (first sign-in only) ──
function openTag() {
  const input = el('input', { class: 'field', maxlength: 16, placeholder: 'gamer tag', autocomplete: 'off', 'aria-label': 'Gamer tag', spellcheck: 'false' });
  const msg = note('3 to 16 letters, numbers or _. It is yours for good.');
  const skins = el('div', { class: 'skins' });
  let skin = S.skin || 0;
  for (let s = 0; s < 10; s++) {
    const b = el('button', { type: 'button', class: 'skin', 'aria-pressed': String(s === skin), 'aria-label': 'Character ' + (s + 1) }, ui.spriteDiv(s));
    b.addEventListener('click', () => { skin = s; skins.querySelectorAll('.skin').forEach((x, i) => x.setAttribute('aria-pressed', String(i === s))); });
    skins.append(b);
  }
  let t = 0;
  input.addEventListener('input', () => {
    clearTimeout(t);
    const v = input.value.trim();
    t = setTimeout(async () => { if (!v) return; const r = await api('/api/auth/tag?tag=' + encodeURIComponent(v)).catch(() => ({})); msg.className = r.problem ? 'fine warn' : 'fine ok'; msg.textContent = r.problem || `${v} is free.`; }, 250);
  });
  const go = btn('Get my Verse ID', async () => {
    const done = busy(go, 'Saving…');
    try {
      const r = await api('/api/auth/register', { body: { tag: input.value.trim(), skin } });
      S.player = r.player; S.skin = skin; localStorage.setItem('nv.skin', skin); heroButtons();
      ui.sfx('confirmation_002');
      ui.toast(`Welcome, ${r.player.tag}. Your Verse ID is #${r.player.verse}.`);
      openNfts(true);
    } catch (e) { done(); msg.className = 'fine warn'; msg.textContent = e.message; }
  }, 'primary');
  show(el('h2', { text: 'Pick your gamer tag' }), note('Your Verse ID number comes with it. It never changes, even when you switch NFTs.'), input, msg,
    el('p', { class: 'fine', text: 'Body under your NFT (or your look if you play without one):' }), skins, el('div', { class: 'cta' }, go));
  setTimeout(() => input.focus(), 50);
}

// ── 3. your NFTs ──
async function openNfts(first = false) {
  const p = S.player;
  const grid = el('div', { class: 'nftgrid' });
  const status = note('Reading your wallets…');
  const extra = el('div');
  show(
    el('h2', { text: first ? `Verse ID #${p.verse}: now pick your NFT` : 'Pick your NFT' }),
    note('Your NFT becomes your character. Every character has the same speed and hitbox, whatever it is worth.'),
    status, grid, extra,
    el('div', { class: 'cta' }, btn(p.nft ? 'Keep my current one' : 'Play without an NFT', () => { close(); ui.play(); }, 'ghost'), btn('Link another wallet', () => openSignIn(true), 'ghost')),
  );
  const wallets = (await api('/api/me').then(r => r.player.wallets).catch(() => [])) || [];
  let found = 0; const notes = [];
  for (const w of wallets) {
    try {
      const r = await api(`/api/nfts/scan?chain=${w.chain}&address=${encodeURIComponent(w.address)}`);
      if (r.note) notes.push(r.note);
      for (const n of r.nfts) { grid.append(nftCard(n, w)); found++; }
    } catch (e) { notes.push(`${CHAIN_NAME[w.chain]}: ${e.message}`); }
    if (w.chain === 'ethereum') extra.append(punkForm(w));
  }
  status.textContent = found ? `${found} NFT${found === 1 ? '' : 's'} found. Tap one to walk as it.` : 'No NFTs found in your linked wallets yet.';
  for (const t of notes) grid.before(note(t, 'fine warn'));
}

function nftCard(n, w) {
  const img = el('img', { src: n.image.startsWith('data:') ? n.image.replace(/#/g, '%23') : n.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => { img.replaceWith(el('span', { class: 'noimg', text: 'no preview' })); });
  const b = el('button', { type: 'button', class: 'nft' }, img,
    el('b', { text: n.name }), el('span', { class: 'col', text: n.collection === 'unlisted' ? `${n.collectionName} · unlisted` : n.collectionName, style: n.collectionColor ? `color:${n.collectionColor}` : false }));
  b.addEventListener('click', async () => {
    const done = busy(b, 'Checking the chain…');
    try {
      const r = await api('/api/nfts/use', { body: { chain: n.chain, address: w.address, token: n.token } });
      S.player = r.player; heroButtons(); ui.sfx('confirmation_002');
      close(); ui.play();
    } catch (e) { done(); ui.toast(e.message); ui.sfx('error_002'); }
  });
  return b;
}

function punkForm(w) {
  const input = el('input', { class: 'field', inputmode: 'numeric', placeholder: 'Punk number', 'aria-label': 'CryptoPunk number', maxlength: 4 });
  const go = btn('Use my Punk', async () => {
    const done = busy(go, 'Asking the Punks contract…');
    try { const r = await api('/api/nfts/punk', { body: { number: Number(input.value), address: w.address } }); S.player = r.player; heroButtons(); close(); ui.play(); }
    catch (e) { done(); ui.toast(e.message); }
  }, 'small');
  return el('div', { class: 'punk' }, el('p', { class: 'fine', text: 'Hold a CryptoPunk? They are checked straight on the Punks contract:' }), el('div', { class: 'row2' }, input, go));
}

// ── 4. my profile (in game or on the landing) ──
async function openMe() {
  await refresh();
  const p = S.player;
  if (!p) return openSignIn();
  const saved = el('div', { class: 'nftgrid small' });
  for (const n of p.nfts || []) {
    const b = el('button', { type: 'button', class: 'nft' + (p.nft && p.nft.id === n.id ? ' on' : '') }, el('img', { src: n.portrait, alt: '' }), el('b', { text: n.name }), el('span', { class: 'col', text: n.collectionName, style: n.color ? `color:${n.color}` : false }));
    b.addEventListener('click', async () => {
      const done = busy(b, 'Checking…');
      try { const r = await api('/api/nfts/active', { body: { id: n.id } }); S.player = r.player; heroButtons(); close(); ui.play(); }
      catch (e) { done(); ui.toast(e.message); }
    });
    saved.append(b);
  }
  const av = el('div', { class: 'avatar big' }, p.nft ? el('img', { src: p.nft.portrait, alt: '' }) : ui.spriteDiv(p.skin));
  show(
    el('div', { class: 'cardtop' }, av, el('div', {}, el('h2', { text: p.tag }), note(`Verse ID #${p.verse} · level ${p.level} · ${p.xp} XP · ${p.gamesWon} won of ${p.gamesPlayed}`))),
    p.nft ? note(`Walking as ${p.nft.name} (${p.nft.collectionName})`) : note('Walking as a free character.'),
    (p.nfts || []).length ? el('h3', { text: 'Your NFTs' }) : null, saved,
    el('p', { class: 'fine', text: 'Wallets: ' + (p.wallets || []).map(w => `${CHAIN_NAME[w.chain]} ${w.address.slice(0, 6)}…${w.address.slice(-4)}`).join(', ') }),
    el('div', { class: 'cta' },
      btn('Find more NFTs', () => openNfts()), btn('Link a wallet', () => openSignIn(true), 'ghost'),
      el('a', { class: 'btn ghost', href: '/u/' + encodeURIComponent(p.tag), target: '_blank', rel: 'noopener' }, 'Public profile'),
      btn('Sign out', async () => { await api('/api/auth/logout', { body: {} }).catch(() => {}); S.token = null; S.player = null; localStorage.removeItem('nv.session'); heroButtons(); close(); if (S.mode === 'play') ui.leave(); }, 'ghost'),
      btn('Close', close, 'ghost')),
  );
}
