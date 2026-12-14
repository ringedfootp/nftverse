import { $, el, getJson, frame, CHAIN, fmtDate, spriteDiv } from '/client/pages.js';
frame();
const tag = decodeURIComponent(location.pathname.split('/').pop());
const main = $('main');
try {
  const { player: p } = await getJson('/api/profile/' + encodeURIComponent(tag));
  document.title = `${p.tag} · Verse ID #${p.verse} · NFTVERSE`;
  const stat = (k, v) => el('div', { class: 'stat' }, el('b', { text: String(v) }), el('span', { text: k }));
  const share = `${p.tag} on NFTVERSE: Verse ID #${p.verse}, level ${p.level}, ${p.gamesWon} games won.`;
  main.textContent = '';
  main.append(
    el('section', { class: 'prof' },
      el('div', { class: 'avatar huge' }, p.nft ? el('img', { src: p.nft.portrait, alt: p.nft.name }) : spriteDiv(p.skin)),
      el('div', {},
        el('h1', { text: p.tag }),
        el('p', { class: 'kicker', text: `Verse ID #${p.verse}` }),
        p.nft ? el('p', {}, 'Walking as ', el('b', { text: p.nft.name }), ' · ', el('span', { style: p.nft.color ? `color:${p.nft.color}` : false, text: p.nft.collectionName })) : el('p', { class: 'fine', text: 'Walking as a free character.' }),
        el('p', { class: 'fine', text: `Joined ${fmtDate(p.since)}` + (p.wallets.length ? ' · ' + p.wallets.map(w => `${CHAIN[w.chain]} ${w.address}`).join(' · ') : '') }),
      ),
    ),
    el('section', { class: 'stats' }, stat('level', p.level), stat('XP', p.xp), stat('games won', p.gamesWon), stat('games played', p.gamesPlayed), stat('earned (USDC, paid)', '$' + Number(p.earnings || 0).toFixed(2))),
    el('section', { class: 'row' }, el('h2', { text: 'Achievements' }),
      p.achievements.length ? el('ul', { class: 'ach', id: 'ach' }, p.achievements.map(a => el('li', { 'data-key': a.key, text: a.key }))) : el('p', { class: 'fine', text: 'None yet.' })),
    el('section', { class: 'cta' },
      el('a', { class: 'btn primary', href: '/' }, 'Play NFTVERSE'),
      el('a', { class: 'btn', href: 'https://x.com/intent/post?text=' + encodeURIComponent(share) + '&url=' + encodeURIComponent(location.href), target: '_blank', rel: 'noopener' }, 'Share on X')),
  );
  const names = p.achievements.length ? await getJson('/api/achievements').catch(() => null) : null;
  if (names) document.querySelectorAll('#ach li').forEach(li => { const a = names.list.find(x => x.key === li.dataset.key); if (a) { li.textContent = ''; li.append(el('b', { text: a.name }), ' ', el('span', { class: 'fine', text: a.how })); } });
} catch (e) {
  main.textContent = '';
  main.append(el('h1', { text: 'No such player' }), el('p', { class: 'fine', text: e.message }), el('a', { class: 'btn primary', href: '/' }, 'Back to the city'));
}
