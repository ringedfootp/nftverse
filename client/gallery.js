// The NFT Gallery: every collection you can bring, its licence, and how many holders play.
// Real pictures only for CC0 collections; the others show their name and colour, never their art.
import { $, el, getJson, frame, CHAIN } from '/client/pages.js';
frame();
const main = $('main');

try {
  const d = await getJson('/api/gallery');
  const card = c => el('article', { class: 'colcard' + (c.cc0 ? ' cc0' : '') },
    el('header', {}, el('span', { class: 'swatch', style: `background:${c.color}` }), el('h3', { text: c.name }), el('span', { class: 'fine', text: CHAIN[c.chain] || c.chain })),
    c.pictures.length ? el('div', { class: 'pics' }, c.pictures.slice(0, 8).map(src => el('img', { src, alt: c.name, loading: 'lazy' }))) : null,
    el('p', { class: 'fine', text: c.licence }),
    c.quizOnly ? null : el('p', { class: 'counts', text: `${c.holders} holder${c.holders === 1 ? '' : 's'} play${c.holders === 1 ? 's' : ''} as one · ${c.inCity} in the city now` }));
  main.textContent = '';
  main.append(
    el('section', { class: 'row' },
      el('p', { class: 'kicker', text: 'NFT Gallery' }),
      el('h1', { text: 'The collections' }),
      el('p', { class: 'fine', text: 'Bring an NFT from any of these and it walks the city as you; its holders form a team in JPEG Wars and on the Collections board. Pictures are shown only for CC0 (public domain) collections. Any other collection\'s art appears only when its own holder brings it.' }),
    ),
    el('div', { class: 'colgrid' }, d.collections.map(card)),
    el('section', { class: 'row' },
      el('h2', { text: 'Players' }),
      d.players.length
        ? el('div', { class: 'people' }, d.players.map(p => el('a', { class: 'person', href: '/u/' + encodeURIComponent(p.tag) },
            p.nft ? el('img', { src: p.nft, alt: '' }) : el('span', { class: 'noimg' }), el('b', { text: p.tag }), el('span', { class: 'fine', text: 'Level ' + p.level }))))
        : el('div', { class: 'cardbox empty' }, el('h3', { text: 'No players yet' }), el('p', { class: 'fine', text: 'Sign in with your wallet in the city and your profile shows up here.' }), el('a', { class: 'btn small primary', href: '/' }, 'Play')),
    ),
  );
} catch (e) {
  main.textContent = '';
  main.append(el('h1', { text: 'NFT Gallery' }), el('p', { class: 'fine', text: 'The gallery could not load. Try again in a moment.' }));
}
