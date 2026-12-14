// The prize pool page: rules, the treasury, and payouts that really happened (none until they do).
import { $, el, getJson, frame, fmtDate } from '/client/pages.js';
frame();
const main = $('main');
const money = n => '$' + Number(n).toLocaleString('en-US');
const short = s => s.slice(0, 6) + '…' + s.slice(-6);

try {
  const d = await getJson('/api/prize');
  const s = d.season, P = d.prize;
  main.textContent = '';
  main.append(
    el('section', { class: 'prize' },
      el('p', { class: 'kicker', text: s.live ? `Season 1 · ${fmtDate(s.start)} to ${fmtDate(s.end)}` : 'Season 1 starts soon' }),
      el('h1', { text: `${money(P.pool)} ${P.currency} prize pool for the top players` }),
      el('p', { class: 'fine', text: `Free to enter, skill only. The season's top ${P.split.length} on the player board share the pool, paid by hand in ${P.currency} on ${P.chain}.` }),
      el('ol', { class: 'split' }, P.split.map((a, i) => el('li', {}, el('b', { text: '#' + (i + 1) }), ' ' + money(a)))),
      el('div', { class: 'cta' }, el('a', { class: 'btn small primary', href: '/board' }, 'See the board'), el('a', { class: 'btn small', href: '/' }, 'Play')),
    ),
    el('section', { class: 'row rules' },
      el('h2', { text: 'Rules' }),
      el('ul', {},
        el('li', { text: s.live ? `Season 1 runs 14 days: ${fmtDate(s.start)} to ${fmtDate(s.end)}.` : 'Season 1 runs 14 days. Its start date is announced here and on the board. Until then the board is the pre-season board and wins no prizes.' }),
        el('li', { text: 'Only ranked games count: JPEG Run, Trait Hunter and JPEG Wars. Practice and games with friends score nothing.' }),
        el('li', { text: 'The first 15 ranked games of each game a day count. Every ranked game is run on the server and kept, so results can be checked again.' }),
        el('li', { text: 'One player per wallet. Cheating, botting or sharing accounts removes the scores and can ban the Verse ID.' }),
        el('li', { text: 'To be paid, a winner signs in again with the same wallet (to prove they still hold it) and gives a USDC address on Solana.' }),
        el('li', { text: 'The Collections board is for glory: the prize pool goes to players, not collections. Daily and weekly challenges give XP only.' }),
        el('li', { text: 'NFTVERSE is an independent fan game, not made by or partnered with any NFT collection.' }),
      ),
    ),
    el('section', { class: 'row' },
      el('h2', { text: 'Treasury' }),
      d.treasury
        ? el('p', {}, 'The pool is held in this Solana wallet, so anyone can check it: ', el('a', { href: 'https://solscan.io/account/' + encodeURIComponent(d.treasury), target: '_blank', rel: 'noopener', text: short(d.treasury) }))
        : el('p', { class: 'fine', text: 'The treasury wallet address is published here before Season 1 starts.' }),
    ),
    el('section', { class: 'row' },
      el('h2', { text: 'Payout history' }),
      d.payouts.length
        ? el('table', { class: 'board' },
            el('thead', {}, el('tr', {}, el('th', { text: 'Season' }), el('th', { text: 'Player' }), el('th', { class: 'hide-sm', text: 'Place' }), el('th', { text: 'Paid' }), el('th', { text: 'Transaction' }))),
            el('tbody', {}, d.payouts.map(p => el('tr', {},
              el('td', { class: 'n', text: String(p.season) }),
              el('td', {}, p.tag ? el('a', { href: '/u/' + encodeURIComponent(p.tag), text: p.tag }) : '–'),
              el('td', { class: 'n hide-sm', text: p.rank ? '#' + p.rank : '' }),
              el('td', { class: 'n', text: money(p.amount) }),
              el('td', {}, el('a', { href: 'https://solscan.io/tx/' + encodeURIComponent(p.tx), target: '_blank', rel: 'noopener', text: short(p.tx) }))))))
        : el('div', { class: 'cardbox empty' }, el('h3', { text: 'No payouts yet' }), el('p', { class: 'fine', text: 'Payouts appear here, each with its Solana transaction, once Season 1 ends and the winners are paid.' })),
    ),
  );
} catch (e) {
  main.textContent = '';
  main.append(el('h1', { text: 'Prize pool' }), el('p', { class: 'fine', text: 'This page could not load. Try again in a moment.' }));
}
