// The leaderboard page: real ranked scores only, with the prize pool rules beside it.
import { $, el, getJson, frame, fmtDate } from '/client/pages.js';
frame();
const main = $('main');
const PERIODS = [['season', 'Season'], ['week', 'This week'], ['day', 'Today']];
const GAMES = [['', 'All games'], ['jpeg-run', 'JPEG Run'], ['trait-hunter', 'Trait Hunter'], ['jpeg-wars', 'JPEG Wars']];
const TYPES = [['players', 'Players'], ['collections', 'Collections']];
const q = new URLSearchParams(location.search);
let period = PERIODS.some(p => p[0] === q.get('period')) ? q.get('period') : 'season';
let game = GAMES.some(g => g[0] === q.get('game')) ? q.get('game') : '';
let type = q.get('type') === 'collections' ? 'collections' : 'players';
const qs = () => `period=${period}${game ? '&game=' + game : ''}${type === 'collections' ? '&type=collections' : ''}`;
const money = n => '$' + n.toLocaleString('en-US');

async function show() {
  let d;
  try { d = await getJson('/api/board?' + qs()); }
  catch (e) { main.textContent = ''; main.append(el('h1', { text: 'Leaderboard' }), el('p', { class: 'fine', text: 'The board could not load. Try again in a moment.' })); return; }
  history.replaceState(null, '', '/board?' + qs());
  const s = d.season;
  const tabs = (list, cur, set) => el('div', { class: 'tabs page', role: 'tablist' }, list.map(([k, label]) =>
    el('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(k === cur), on: { click: () => { set(k); show(); } } }, label)));
  const rows = d.rows;
  const colTable = () => el('table', { class: 'board' },
        el('thead', {}, el('tr', {}, el('th', { text: '#' }), el('th', { text: 'Collection' }), el('th', { class: 'hide-sm', text: 'Players' }), el('th', { class: 'hide-sm', text: 'Games' }), el('th', { text: 'Points' }))),
        el('tbody', {}, rows.map(r => el('tr', {},
          el('td', { class: 'n', text: String(r.rank) }),
          el('td', {}, el('span', { class: 'swatch', style: `background:${r.color}` }), r.name),
          el('td', { class: 'n hide-sm', text: String(r.players) }),
          el('td', { class: 'n hide-sm', text: String(r.games) }),
          el('td', { class: 'n', text: r.points.toLocaleString('en-US') })))));
  const table = rows.length && type === 'collections' ? colTable() : rows.length
    ? el('table', { class: 'board' },
        el('thead', {}, el('tr', {}, el('th', { text: '#' }), el('th', { text: 'Player' }), el('th', { class: 'hide-sm', text: 'Collection' }), el('th', { class: 'hide-sm', text: 'Games' }), el('th', { text: 'Points' }))),
        el('tbody', {}, rows.map(r => el('tr', {},
          el('td', { class: 'n', text: String(r.rank) }),
          el('td', { class: 'who' }, r.nft ? el('img', { src: r.nft, alt: '' }) : null, el('a', { href: '/u/' + encodeURIComponent(r.tag), text: r.tag })),
          el('td', { class: 'hide-sm' }, r.collection ? el('span', {}, el('span', { class: 'swatch', style: `background:${r.color}` }), r.collection) : el('span', { class: 'fine', text: 'free character' })),
          el('td', { class: 'n hide-sm', text: String(r.races) }),
          el('td', { class: 'n', text: r.points.toLocaleString('en-US') })))))
    : el('div', { class: 'cardbox empty' }, el('h3', { text: 'No ranked scores yet' }), el('p', { class: 'fine', text: (period === 'day' ? 'Nobody has played ranked today.' : 'Nobody has played ranked in this period yet.') + (type === 'collections' ? ' A collection scores when one of its holders plays ranked.' : ' The first ranked game puts a name here.') }), el('a', { class: 'btn small primary', href: '/' }, 'Play in the Arcade'));
  main.textContent = '';
  main.append(
    el('section', { class: 'prize' },
      el('p', { class: 'kicker', text: s.live ? `${s.label} · ends ${fmtDate(s.end)}` : 'Season 1 starts soon' }),
      el('h1', { text: `${money(d.prize.pool)} ${d.prize.currency} prize pool for the top players` }),
      el('p', { class: 'fine', text: s.live ? `Season 1 runs ${fmtDate(s.start)} to ${fmtDate(s.end)}.` : 'Scores below are real ranked races. The season dates are announced here when Season 1 starts; until then this is the pre-season board.' }),
      el('ol', { class: 'split' }, d.prize.split.map((a, i) => el('li', {}, el('b', { text: '#' + (i + 1) }), ' ' + money(a)))),
    ),
    tabs(TYPES, type, k => { type = k; }),
    tabs(PERIODS, period, k => { period = k; }),
    tabs(GAMES, game, k => { game = k; }),
    table,
    el('section', { class: 'row rules' },
      el('h2', { text: 'How the board works' }),
      el('ul', {},
        el('li', { text: 'Only ranked games count. Practice and games with friends are free play and score nothing.' }),
        el('li', { text: 'JPEG Run: faster finishes score more. Trait Hunter: 100 per right answer plus up to 50 for speed. JPEG Wars: 60 per knock-out and 150 for the winning team. In every game, each player you beat adds points.' }),
        el('li', { text: `The first ${d.dailyCounted} ranked games of each game a day count for the board; after that they give XP only.` }),
        el('li', { text: 'Every ranked game is run on the server and kept, so any result can be checked again.' }),
        el('li', { text: 'The Collections board adds up the points of each collection\'s holders. It is for glory: the prize pool goes to players.' }),
        el('li', { text: `Prizes go to the season's top ${d.prize.split.length}, paid by hand in ${d.prize.currency} on ${d.prize.chain}. A winner proves they still hold their wallet and gives a payout address. Entry is free.` }),
      ),
    ),
  );
}
show();
