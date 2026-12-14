// The owner's admin page. The owner key stays in this tab's memory only (never saved).
// Remove a score, ban a player, read reports, set the season start and treasury, and write down a
// payout the owner already sent by hand. Nothing here sends money.
import { $, el, frame, fmtDate } from '/client/pages.js';
frame();
const main = $('main');
let key = '';

const call = (path, body) => fetch(path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-owner-key': key }, body: body ? JSON.stringify(body) : undefined })
  .then(r => r.json().then(j => { if (!r.ok) throw new Error(j.error || 'Failed'); return j; }));

function login(msg) {
  main.textContent = '';
  const input = el('input', { type: 'password', id: 'ownerKey', placeholder: 'Owner key', autocomplete: 'off', 'aria-label': 'Owner key' });
  const form = el('form', { class: 'addfriend', on: { submit: e => { e.preventDefault(); key = input.value.trim(); load(); } } }, input, el('button', { class: 'btn small primary', type: 'submit' }, 'Open'));
  main.append(el('h1', { text: 'Owner admin' }), el('p', { class: 'fine', text: 'The key is the line in admin.txt in your keys folder. It is kept in this tab only.' }), form, msg ? el('p', { class: 'fine warn', id: 'adminMsg', text: msg }) : null);
  input.focus();
}

async function load() {
  let d;
  try { d = await call('/api/admin/overview'); } catch (e) { return login(e.message); }
  const act = (label, fn, cls = 'small') => el('button', { class: 'btn ' + cls, type: 'button', on: { click: async ev => { ev.target.disabled = true; try { await fn(); await load(); } catch (e) { alert(e.message); ev.target.disabled = false; } } } }, label);
  const field = (id, ph, val = '') => el('input', { id, placeholder: ph, value: val, autocomplete: 'off', class: 'field' });
  main.textContent = '';
  main.append(
    el('h1', { text: 'Owner admin' }),
    el('p', { class: 'fine', text: `${d.players} players · ${d.season.live ? 'Season 1 is on' : d.settings.season_start ? 'Season 1 starts ' + fmtDate(d.settings.season_start) : 'Season 1 has no start date yet'}` }),

    el('section', { class: 'row' }, el('h2', { text: 'Season and treasury' }),
      el('p', { class: 'fine', text: 'These go on the public prize page. Leave the start empty to keep "Season 1 starts soon".' }),
      field('seasonStart', 'Season 1 start, e.g. 2027-01-05T15:00:00Z', d.settings.season_start ? new Date(d.settings.season_start).toISOString() : ''),
      field('treasury', 'Treasury Solana address', d.settings.treasury),
      el('div', { class: 'cta' }, act('Save', () => call('/api/admin/settings', { season_start: $('seasonStart').value.trim(), treasury: $('treasury').value.trim() }), 'small primary'))),

    el('section', { class: 'row' }, el('h2', { text: 'Reports' }),
      d.reports.length ? el('ul', { class: 'adminlist' }, d.reports.map(r => el('li', {},
        el('b', { text: r.about_name }), ` reported by ${r.by_name} · ${fmtDate(r.at)}`,
        el('div', { class: 'fine', text: [r.text.reason, ...(r.text.recent || []).map(t => '"' + t + '"')].filter(Boolean).join(' · ') }),
        r.about_verse ? act('Ban ' + r.about_name, () => call('/api/admin/ban', { tag: r.about_name }), 'small ghost') : null)))
        : el('p', { class: 'fine', text: 'No reports.' })),

    el('section', { class: 'row' }, el('h2', { text: 'Banned' }),
      d.banned.length ? el('ul', { class: 'adminlist' }, d.banned.map(b => el('li', {}, el('b', { text: b.tag }), ' ', act('Unban', () => call('/api/admin/ban', { tag: b.tag, undo: true }), 'small ghost'))))
        : el('p', { class: 'fine', text: 'Nobody is banned.' }),
      el('form', { class: 'addfriend', on: { submit: async e => { e.preventDefault(); try { await call('/api/admin/ban', { tag: $('banTag').value.trim() }); load(); } catch (er) { alert(er.message); } } } }, field('banTag', 'Gamer tag to ban'), el('button', { class: 'btn small', type: 'submit' }, 'Ban'))),

    el('section', { class: 'row' }, el('h2', { text: 'Recent ranked scores' }),
      d.scores.length ? el('table', { class: 'board', id: 'scores' },
        el('thead', {}, el('tr', {}, el('th', { text: 'Player' }), el('th', { text: 'Game' }), el('th', { text: 'Points' }), el('th', { class: 'hide-sm', text: 'When' }), el('th', { text: '' }))),
        el('tbody', {}, d.scores.map(s => el('tr', { class: s.removed ? 'removed' : '' },
          el('td', { text: s.tag }), el('td', { text: s.game }), el('td', { class: 'n', text: String(s.points) }), el('td', { class: 'hide-sm', text: fmtDate(s.at) }),
          el('td', {}, act(s.removed ? 'Restore' : 'Remove', () => call('/api/admin/score', { id: s.id, undo: !!s.removed }), 'small ghost'))))))
        : el('p', { class: 'fine', text: 'No ranked scores yet.' })),

    el('section', { class: 'row' }, el('h2', { text: 'Record a payout you sent' }),
      el('p', { class: 'fine', text: 'Send the USDC yourself from the treasury wallet first. Then paste the transaction here so it shows in the public payout history. This page never sends money.' }),
      field('payTag', 'Gamer tag'), field('payRank', 'Place (1 to 10)'), field('payAmount', 'Amount in USDC'), field('payTo', 'Their USDC address (Solana)'), field('payTx', 'Transaction signature'),
      el('div', { class: 'cta' }, act('Record payout', () => call('/api/admin/payout', { tag: $('payTag').value.trim(), rank: Number($('payRank').value), amount: Number($('payAmount').value), to: $('payTo').value.trim(), tx: $('payTx').value.trim() }), 'small primary')),
      d.payouts.length ? el('ul', { class: 'adminlist' }, d.payouts.map(p => el('li', { text: `${p.tag} · #${p.rank} · $${p.amount} · ${p.tx.slice(0, 10)}…` }))) : null),
  );
}
login();
