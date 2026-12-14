// Friends, invites and reports, on the page. Where a friend is, is written in words: no dots.
const $ = id => document.getElementById(id);
let S, ui;
let friends = [];              // [{ verse, tag, nft, status: friends|sent|incoming, where }]
let pending = null;            // the invite on screen
let pickFor = '';              // who the game picker is inviting

export function initSocial(state, hooks) {
  S = state; ui = hooks;
  S.social = { refresh, onInvite, onFriend, list: () => friends };
  $('friendsBtn').addEventListener('click', openFriends);
  $('friendsClose').addEventListener('click', ui.closeSheets);
  $('invitePickClose').addEventListener('click', ui.closeSheets);
  $('inviteNo').addEventListener('click', () => { pending = null; ui.closeSheets(); });
  $('inviteJoin').addEventListener('click', () => { const p = pending; pending = null; ui.closeSheets(); if (p) S.arcade.start(p.game, 'private', p.roomId); });
  document.querySelectorAll('[data-invite]').forEach(b => b.addEventListener('click', () => { const tag = pickFor; ui.closeSheets(); S.arcade.invite(tag, b.dataset.invite); }));
  $('addFriend').addEventListener('submit', async e => { e.preventDefault(); const tag = $('addFriendTag').value.trim(); if (!tag) return; await add(tag); $('addFriendTag').value = ''; openFriends(); });

  // buttons on someone's card in the city
  (S.cardButtons ||= []).push((p, id, btn) => {
    if (p.verse && S.player && p.verse !== S.player.verse) {
      const f = friends.find(x => x.verse === p.verse);
      if (!f) btn('Add friend', () => add(p.name).then(ui.closeSheets));
      else if (f.status === 'incoming') btn('Accept friend', () => add(p.name).then(ui.closeSheets), 'primary');
      else if (f.status === 'sent') btn('Request sent', () => {}).disabled = true;
      btn('Invite to a game', () => openPicker(p.name));
    }
    btn('Report', () => report(p.name));
  });
}

const api = (path, body) => fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(S.token ? { authorization: 'Bearer ' + S.token } : {}) }, body: body ? JSON.stringify(body) : undefined })
  .then(r => r.json().then(j => ({ ok: r.ok, ...j })));

export async function refresh() {
  $('friendsBtn').hidden = !S.player;
  if (!S.player) { friends = []; return; }
  try { const r = await api('/api/friends'); if (r.ok) friends = r.friends; } catch { /* keep the old list */ }
}

async function add(tag) {
  const r = await api('/api/friends/add', { tag }).catch(() => ({ ok: false, error: 'Could not reach the server.' }));
  if (!r.ok) return ui.toast(r.error);
  ui.toast(r.status === 'friends' ? `You and ${tag} are friends now.` : `Friend request sent to ${tag}.`);
  ui.sfx('confirmation_002', 0.3);
  await refresh();
}

async function report(name) {
  const r = await api('/api/report', { name, reason: 'reported from their card' }).catch(() => ({ ok: false, error: 'Could not send the report.' }));
  ui.closeSheets();
  ui.toast(r.ok ? `Report about ${name} sent. Thank you: the city is moderated by hand.` : r.error);
}

function openPicker(tag) {
  ui.closeSheets();
  pickFor = tag;
  $('invitePickTitle').textContent = `Invite ${tag} to…`;
  $('invitePick').hidden = false;
}

async function openFriends() {
  ui.closeSheets();
  await refresh();
  const ul = $('friendList'); ul.textContent = '';
  if (!friends.length) { const li = document.createElement('li'); li.className = 'fine'; li.textContent = 'No friends yet. Open a player\'s card in the city and press Add friend, or add a gamer tag below.'; ul.append(li); }
  for (const f of friends) {
    const li = document.createElement('li');
    const av = document.createElement('span'); av.className = 'av';
    if (f.nft) { const img = document.createElement('img'); img.src = f.nft; img.alt = ''; av.append(img); }
    const who = document.createElement('a'); who.href = '/u/' + encodeURIComponent(f.tag); who.textContent = f.tag;
    const where = document.createElement('span'); where.className = 'fine';
    where.textContent = f.status === 'friends' ? f.where : f.status === 'sent' ? 'Request sent' : 'Wants to be friends';
    const acts = document.createElement('span'); acts.className = 'acts';
    const btn = (label, fn, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small ' + cls; b.textContent = label; b.addEventListener('click', fn); acts.append(b); return b; };
    if (f.status === 'incoming') btn('Accept', () => add(f.tag).then(openFriends), 'primary');
    if (f.status === 'friends' && f.where === 'In the city') btn('Invite', () => openPicker(f.tag));
    if (f.status === 'friends') btn('Remove', async () => { await api('/api/friends/remove', { tag: f.tag }); openFriends(); }, 'ghost');
    li.append(av, who, where, acts);
    ul.append(li);
  }
  $('friends').hidden = false;
}

function onInvite(m) {
  if (S.arcade.kind()) { ui.toast(`${m.from} invited you to ${m.gameName}. Finish this game first.`); return; }
  ui.closeSheets();
  pending = m;
  $('inviteText').textContent = `${m.from} invites you to ${m.gameName}`;
  $('invite').hidden = false;
  ui.sfx('bong_001', 0.35);
}
function onFriend(m) { ui.toast(m.text); refresh(); }
