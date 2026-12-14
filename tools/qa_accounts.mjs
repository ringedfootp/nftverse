// Slice 2 checks: wallet sign-in on all three chains with real signatures (fixed throwaway test
// keys, wallets stood in for by small page scripts), gamer tag + Verse ID, NFT pick -> portrait
// on the character, linking a second wallet, a CryptoPunk by number, switching NFT, the public
// profile, and the server refusing forged or reused requests.
// Runs its own server on :5921 with saved lookup answers (tools/fixtures) and an empty database.
//   node tools/make_fixtures.mjs && node tools/qa_accounts.mjs
import fs from 'node:fs';
import path from 'node:path';
process.env.NV_BASE = 'http://localhost:5921';
const { ROOT, BASE, ensureServer, stopServer, check, summary, launch, VIEWS, shot, st, waitFor, overflow, sleep } = await import('./qa_lib.mjs');
const { testWallets } = await import('./test_keys.mjs');

const DATA = path.join(ROOT, '.run', 'qa-data');
fs.rmSync(DATA, { recursive: true, force: true });
await ensureServer({ PORT: '5921', NV_FIXTURES: 'tools/fixtures', NV_DATA: DATA });
const browser = await launch(true);
// requests the test makes fail on purpose (the browser logs any 4xx as a console line)
const EXPECTED = ['/api/nfts/punk'];
const W1 = testWallets(1), W2 = testWallets(2);

// page scripts standing in for wallet extensions; signing happens in Node with the test keys
async function walletPage(view, w, name) {
  const ctx = await browser.newContext({ ...VIEWS[view], reducedMotion: 'reduce' });
  await ctx.exposeFunction('__btcSign', m => w.bitcoin.sign(m));
  await ctx.exposeFunction('__ethSign', h => w.ethereum.sign(h));
  await ctx.exposeFunction('__solSign', b => w.solana.sign(b));
  await ctx.addInitScript(([btc, eth, sol, label]) => {
    window.unisat = { requestAccounts: async () => [btc], signMessage: async (m, type) => window.__btcSign(m) };
    const provider = { request: async ({ method, params }) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [eth];
      if (method === 'personal_sign') return window.__ethSign(params[0]);
      throw Object.assign(new Error('unsupported'), { code: 4200 });
    }, on() {}, removeListener() {} };
    const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: 'test-' + label, name: 'Test Wallet ' + label, icon: '', rdns: 'test.wallet' }, provider }) }));
    window.addEventListener('eip6963:requestProvider', announce);
    window.phantom = { solana: { isPhantom: true, publicKey: { toString: () => sol }, connect: async () => ({ publicKey: { toString: () => sol } }), signMessage: async bytes => ({ signature: Uint8Array.from(await window.__solSign(Array.from(bytes))) }) } };
  }, [w.bitcoin.address, w.ethereum.address, w.solana.address, name]);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', m => { if (m.type() !== 'error') return; const u = (m.location() || {}).url || ''; if (/Failed to load resource/.test(m.text()) && EXPECTED.some(p => u.includes(p))) return; page.errors.push(m.text() + ' ' + u); });
  page.on('pageerror', e => page.errors.push(String(e)));
  await page.goto(BASE + '/', { waitUntil: 'load' });
  await waitFor(page, () => window.__NV && window.__NV.state().ready && window.__NV.state().online !== null);
  return page;
}
const click = (page, sel, mobile) => mobile ? page.tap(sel) : page.click(sel);
const acctBtn = (page, text) => page.locator('#acct button', { hasText: text }).first();
const meOf = async page => { const s = await st(page); return s.players.find(p => p.id === s.me?.id); };

let failed = 0;
try {
  // ── desktop: Bitcoin sign-in, new Verse ID, pick a Puppet ──
  const A = await walletPage('desktop', W1, 'A');
  await A.click('#nftBtn');
  await A.waitForSelector('#acct:not([hidden]) .walletlist button');
  await shot(A, 's2-desktop-1-signin');
  await acctBtn(A, 'UniSat').click();
  await A.waitForSelector('#acct input.field');
  await A.fill('#acct input.field', 'TestHolder1');
  await waitFor(A, () => /is free/.test(document.querySelector('#acct .fine.ok')?.textContent || ''));
  check('the tag check says the name is free', true);
  await shot(A, 's2-desktop-2-tag');
  await acctBtn(A, 'Get my Verse ID').click();
  await A.waitForSelector('#acct .nftgrid .nft');
  await waitFor(A, () => document.querySelectorAll('#acct .nftgrid .nft').length >= 2);
  const first = await A.evaluate(() => ({ h2: document.querySelector('#acct h2').textContent, n: document.querySelectorAll('#acct .nft').length, names: [...document.querySelectorAll('#acct .nft b')].map(b => b.textContent) }));
  check('new player gets Verse ID #1', /Verse ID #1/.test(first.h2), first.h2);
  check('the Bitcoin wallet\'s NFTs are listed', first.n === 2 && first.names.includes('Bitcoin Puppet #8'), first.names);
  await shot(A, 's2-desktop-3-nfts');
  await acctBtn(A, 'Bitcoin Puppet #8').click();
  await waitFor(A, () => window.__NV.state().mode === 'play' && window.__NV.state().me);
  await waitFor(A, () => { const s = window.__NV.state(); const me = s.players.find(p => p.id === s.me.id); return me && me.nft; });
  await waitFor(A, () => { const v = window.NV.scene.views.get(window.NV.room.sessionId); return v && v.portrait && v.portrait.texture.key !== '__MISSING'; });
  let me = await meOf(A);
  check('A walks as the NFT (portrait on the character)', /^\/portraits\/[0-9a-f]{32}\.png$/.test(me.nft) && me.verse === 1 && me.name === 'TestHolder1', me);
  const pr = await fetch(BASE + me.nft);
  check('the portrait is a 48x48 PNG', pr.status === 200 && pr.headers.get('content-type') === 'image/png');
  const corner = await A.evaluate(async url => { const img = new Image(); img.src = url; await img.decode(); const c = document.createElement('canvas'); c.width = 48; c.height = 48; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return { w: img.width, a: g.getImageData(0, 0, 1, 1).data[3] }; }, me.nft);
  check('the flat background was cut out (corner is see-through)', corner.w === 48 && corner.a === 0, corner);
  await sleep(500);
  await shot(A, 's2-desktop-4-walking-as-nft');

  // ── link an Ethereum wallet, use a CryptoPunk by number ──
  await A.click('#menuBtn'); await A.click('#meBtn');
  await A.waitForSelector('#acct:not([hidden]) h2');
  await shot(A, 's2-desktop-5-my-profile');
  await acctBtn(A, 'Link a wallet').click();
  await A.locator('#acct .tab', { hasText: 'Ethereum' }).click();
  await A.waitForSelector('#acct .walletlist button.wallet');
  await acctBtn(A, 'Test Wallet A').click();
  await waitFor(A, () => document.querySelectorAll('#acct .nftgrid .nft').length >= 4);
  const all = await A.evaluate(() => [...document.querySelectorAll('#acct .nft b')].map(b => b.textContent));
  check('after linking Ethereum, both wallets\' NFTs are listed', all.includes('Noun 101') && all.includes('Bitcoin Puppet #8'), all);
  check('the CryptoPunk box is offered for an Ethereum wallet', await A.locator('#acct .punk input').count() === 1);
  await A.fill('#acct .punk input', '43');
  await acctBtn(A, 'Use my Punk').click();
  await waitFor(A, () => /does not hold Punk #43/.test(document.getElementById('toast').textContent));
  check('a Punk the wallet does not hold is refused', true);
  await A.fill('#acct .punk input', '42');
  await acctBtn(A, 'Use my Punk').click();
  await waitFor(A, async () => (await fetch('/api/me', { headers: { authorization: 'Bearer ' + window.NV.token } }).then(r => r.json())).player.nft?.name === 'Punk #42', null, 20000).catch(() => {});
await waitFor(A, () => window.__NV.state().mode === 'play');
  const r1 = await A.evaluate(() => fetch('/api/me', { headers: { authorization: 'Bearer ' + window.NV.token } }).then(r => r.json()));
  check('Punk #42 is now the active NFT', r1.player.nft && r1.player.nft.name === 'Punk #42', r1.player.nft);
  check('XP and Verse ID survive the switch', r1.player.verse === 1 && r1.player.wallets.length === 2, { verse: r1.player.verse, wallets: r1.player.wallets.length });

  // ── switch back from the saved list ──
  await A.click('#menuBtn'); await A.click('#meBtn');
  await A.waitForSelector('#acct .nftgrid.small .nft');
  await A.locator('#acct .nftgrid.small .nft', { hasText: 'Bitcoin Puppet #8' }).click();
  await waitFor(A, () => window.__NV.state().mode === 'play');
  await sleep(600);
  const r2 = await A.evaluate(() => fetch('/api/me', { headers: { authorization: 'Bearer ' + window.NV.token } }).then(r => r.json()));
  check('switching NFT from My profile works', r2.player.nft && r2.player.nft.name === 'Bitcoin Puppet #8', r2.player.nft && r2.player.nft.name);

  // ── phone: Solana sign-in, Mad Lad ──
  const B = await walletPage('phone', W2, 'B');
  await B.tap('#nftBtn');
  await B.waitForSelector('#acct:not([hidden]) .tab');
  await B.locator('#acct .tab', { hasText: 'Solana' }).tap();
  await B.waitForSelector('#acct .walletlist button.wallet');
  await shot(B, 's2-phone-1-signin-solana');
  await acctBtn(B, 'Phantom').tap();
  await B.waitForSelector('#acct input.field');
  await B.fill('#acct input.field', 'TestHolder1');
  await waitFor(B, () => /taken/.test(document.querySelector('#acct .fine.warn')?.textContent || ''));
  check('a taken gamer tag is refused (any case)', true);
  await B.fill('#acct input.field', 'PhoneHolder2');
  await acctBtn(B, 'Get my Verse ID').tap();
  await B.waitForSelector('#acct .nftgrid .nft');
  await shot(B, 's2-phone-2-nfts');
  await acctBtn(B, 'Mad Lad #4202').tap();
  await waitFor(B, () => { const s = window.__NV.state(); const m = s.players.find(p => p.id === s.me?.id); return s.mode === 'play' && m && m.nft; });
  await waitFor(A, () => window.__NV.state().players.some(p => p.name === 'PhoneHolder2' && p.nft));
  const seen = (await st(A)).players.find(p => p.name === 'PhoneHolder2');
  check('A sees the phone player with their NFT and Verse ID #2', seen && seen.verse === 2 && seen.nft, seen);
  await sleep(600);
  await shot(B, 's2-phone-3-walking-as-nft');
  await shot(A, 's2-desktop-6-two-nft-players');
  const card = await A.evaluate(id => { window.NV.openCard(id); return document.getElementById('cardSub').textContent; }, seen.id);
  check('the player card shows Verse ID and the NFT name', /Verse ID #2 · Mad Lad #4202/.test(card), card);
  await A.keyboard.press('Escape');

  // ── public profile ──
  const P = await browser.newPage({ viewport: { width: 430, height: 932 } });
  P.errors = []; P.on('pageerror', e => P.errors.push(String(e))); P.on('console', m => { if (m.type() === 'error') P.errors.push(m.text()); });
  await P.goto(BASE + '/u/TestHolder1');
  await P.waitForSelector('.prof h1');
  const prof = await P.evaluate(() => ({ h1: document.querySelector('.prof h1').textContent, body: document.body.innerText }));
  check('public profile shows the tag, Verse ID and NFT', prof.h1 === 'TestHolder1' && /Verse ID #1/.test(prof.body) && /Bitcoin Puppet #8/.test(prof.body), prof.h1);
  check('public profile shortens wallet addresses', !prof.body.includes(W1.bitcoin.address), '');
  check('profile page: nothing wider than the screen', !(await overflow(P)));
  await shot(P, 's2-phone-4-public-profile');
  check('profile page: no console errors', P.errors.length === 0, P.errors);
  await P.goto(BASE + '/u/nobody_here'); await P.waitForSelector('h1');
  check('an unknown profile says so', (await P.textContent('h1')) === 'No such player');
  await P.close();

  // ── the server refuses forged and reused requests ──
  const post = (p, body, token) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  const n1 = await (await post('/api/auth/nonce', { chain: 'ethereum', address: W1.ethereum.address })).json();
  const bad = await post('/api/auth/verify', { chain: 'ethereum', address: W1.ethereum.address, nonce: n1.nonce, signature: await W2.ethereum.sign('0x' + Buffer.from(n1.message).toString('hex')) });
  check('a signature from another wallet is refused', bad.status === 401, bad.status);
  const again = await post('/api/auth/verify', { chain: 'ethereum', address: W1.ethereum.address, nonce: n1.nonce, signature: await W1.ethereum.sign('0x' + Buffer.from(n1.message).toString('hex')) });
  check('a used sign-in request cannot be replayed', again.status === 400, again.status);
  const n2 = await (await post('/api/auth/nonce', { chain: 'bitcoin', address: W1.bitcoin.address })).json();
  const good = await (await post('/api/auth/verify', { chain: 'bitcoin', address: W1.bitcoin.address, nonce: n2.nonce, signature: W1.bitcoin.sign(n2.message) })).json();
  check('signing in again with a known wallet returns the same Verse ID', good.player && good.player.verse === 1, good.player && good.player.verse);
  const other = await fetch(`${BASE}/api/nfts/scan?chain=solana&address=${W2.solana.address}`, { headers: { authorization: 'Bearer ' + good.token } });
  check('you cannot look inside someone else\'s wallet', other.status === 403, other.status);
  const fake = await post('/api/nfts/use', { chain: 'bitcoin', address: W1.bitcoin.address, token: 'f'.repeat(64) + 'i0' }, good.token);
  check('an NFT that is not in the wallet is refused', fake.status === 400, fake.status);
  const steal = await post('/api/nfts/use', { chain: 'solana', address: W2.solana.address, token: 'MadLadTestAsset2xxxxxxxxxxxxxxxxxxxxxxxxx' }, good.token);
  check('using another player\'s NFT is refused', steal.status === 403, steal.status);
  const n3 = await (await post('/api/auth/nonce', { chain: 'solana', address: W2.solana.address })).json();
  const sig3 = (await import('bs58')).default.encode(Uint8Array.from(W2.solana.sign(Array.from(new TextEncoder().encode(n3.message)))));
  const link = await post('/api/auth/verify', { chain: 'solana', address: W2.solana.address, nonce: n3.nonce, signature: sig3 }, good.token);
  check('a wallet that belongs to another Verse ID cannot be linked', link.status === 409, link.status);

  for (const [name, p] of [['desktop', A], ['phone', B]]) {
    check(`${name}: no console errors`, p.errors.length === 0, p.errors.slice(0, 3));
    check(`${name}: nothing wider than the screen`, !(await overflow(p)));
  }
} catch (e) {
  check('run finished without a crash', false, String(e).slice(0, 500));
} finally {
  await browser.close();
  failed = summary('report-accounts.json');
  stopServer();
}
process.exit(failed ? 1 : 0);
