// Sign-in with a wallet signature, gamer tags, Verse IDs, NFT picks and profiles.
// A signature only proves the wallet is yours: nothing is ever transferred or approved.
import crypto from 'node:crypto';
import { verifyMessage } from 'viem';
import { Verifier } from 'bip322-js';
import { ed25519 } from '@noble/curves/ed25519.js';
import bs58 from 'bs58';
import * as store from './store.mjs';
import { addApi, route, json, readBody, pageRoutes } from './http.mjs';
import { PRODUCT } from './config.mjs';
import { listNfts, findInWallet, punkItem, stillOwns, validAddress, chainStatus } from './indexer.mjs';
import { makePortrait } from './portrait.mjs';
import { byKey, publicList, UNLISTED } from './collections.mjs';
import { hasBlockedWord } from './chat.mjs';
import { SKINS } from '../lib/world.mjs';
import { cityHooks } from './city-room.mjs';

const CHAINS = ['bitcoin', 'ethereum', 'solana'];
export const levelOf = xp => Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;

export function signInMessage(chain, address, nonce, at) {
  return `${PRODUCT} sign-in\nWallet: ${address}\nChain: ${chain}\nNonce: ${nonce}\nIssued: ${at}\nSigning proves you own this wallet. It cannot move or spend anything.`;
}

export async function verifySignature(chain, address, message, signature) {
  try {
    if (chain === 'ethereum') return await verifyMessage({ address, message, signature });
    if (chain === 'solana') {
      const sig = /^[A-Za-z0-9+/=]+$/.test(signature) && signature.length === 88 && signature.endsWith('==') ? Buffer.from(signature, 'base64') : bs58.decode(signature);
      return sig.length === 64 && ed25519.verify(sig, new TextEncoder().encode(message), bs58.decode(address));
    }
    if (chain === 'bitcoin') return Verifier.verifySignature(address, message, signature);
  } catch { return false; }
  return false;
}

export function tagProblem(tag) {
  if (typeof tag !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(tag)) return 'Use 3 to 16 letters, numbers or _.';
  if (/^(guest|admin|mod|official|nftverse|system|support)/i.test(tag)) return 'That name is reserved.';
  if (hasBlockedWord(tag)) return 'Pick another name.';
  if (store.tagTaken(tag)) return 'That gamer tag is taken.';
  return null;
}

const bearer = req => (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
export function auth(req) {
  const s = store.session(bearer(req));
  if (!s) return null;
  const p = s.verse_id ? store.player(s.verse_id) : null;
  return { session: s, player: p, token: bearer(req) };
}

function nftPublic(n) {
  if (!n) return null;
  const col = byKey[n.collection];
  return { id: n.id, chain: n.chain, collection: n.collection, collectionName: col ? col.name : UNLISTED.name, name: n.name, number: n.number, portrait: n.portrait, color: col ? col.color : '' };
}
export function playerPublic(p, opts = {}) {
  if (!p) return null;
  const active = p.active_nft ? store.nft(p.active_nft) : null;
  const out = {
    verse: p.verse_id, tag: p.tag, skin: p.skin, xp: p.xp, level: levelOf(p.xp), gamesPlayed: p.games_played, gamesWon: p.games_won,
    since: p.created_at, nft: nftPublic(active), faction: active && byKey[active.collection] ? active.collection : '',
  };
  if (opts.private) {
    out.wallets = store.walletsOf(p.verse_id);
    out.nfts = store.nftsOf(p.verse_id).map(nftPublic);
  }
  return out;
}

// what the city needs to show a signed-in player
cityHooks.identify = async (token) => {
  const s = store.session(token);
  if (!s || !s.verse_id) return null;
  const p = store.player(s.verse_id);
  if (!p || p.banned) return null;
  let active = p.active_nft ? store.nft(p.active_nft) : null;
  // ownership is re-checked when a session starts if the last check is older than six hours
  if (active && Date.now() - active.verified_at > 6 * 3600 * 1000) {
    const own = await stillOwns({ chain: active.chain, address: active.address, collection: active.collection, token: active.token, number: active.number });
    if (own === false) { store.setActiveNft(p.verse_id, null); active = null; }
    else if (own === true) store.saveNft(p.verse_id, { ...active, traits: JSON.parse(active.traits || '[]') });
  }
  const col = active ? byKey[active.collection] : null;
  return {
    tag: p.tag, verse: p.verse_id, skin: p.skin, nft: active ? active.portrait : '',
    label: active ? active.name : '', faction: col ? col.key : '', color: col ? col.color : '',
  };
};

// ── routes ──
addApi('GET /api/collections', (req, res) => json(res, 200, { collections: publicList(), chains: chainStatus() }));

addApi('POST /api/auth/nonce', async (req, res) => {
  const b = await readBody(req);
  if (!CHAINS.includes(b.chain)) return json(res, 400, { error: 'Pick Bitcoin, Ethereum or Solana.' });
  const address = validAddress(b.chain, b.address);
  if (!address) return json(res, 400, { error: 'That wallet address does not look right.' });
  const nonce = crypto.randomBytes(12).toString('hex');
  const message = signInMessage(b.chain, b.chain === 'ethereum' ? b.address.trim() : address, nonce, new Date().toISOString());
  store.newNonce(b.chain, address, message, nonce);
  json(res, 200, { nonce, message });
});

addApi('POST /api/auth/verify', async (req, res) => {
  const b = await readBody(req);
  const n = typeof b.nonce === 'string' ? store.useNonce(b.nonce) : null;
  if (!n) return json(res, 400, { error: 'That sign-in request ran out. Try again.' });
  const address = validAddress(n.chain, b.address);
  if (address !== n.address) return json(res, 400, { error: 'The wallet changed during sign-in. Try again.' });
  const ok = await verifySignature(n.chain, n.chain === 'ethereum' ? b.address.trim() : address, n.message, String(b.signature || ''));
  if (!ok) return json(res, 401, { error: 'The signature did not match this wallet.' });
  const current = auth(req);
  const owner = store.walletOwner(n.chain, address);
  // already signed in: link this wallet to the same Verse ID (if it is not someone else's)
  if (current && current.player) {
    if (owner && owner.verse_id && owner.verse_id !== current.player.verse_id) return json(res, 409, { error: 'This wallet already belongs to another Verse ID.' });
    store.linkWallet(n.chain, address, current.player.verse_id);
    return json(res, 200, { token: current.token, player: playerPublic(store.player(current.player.verse_id), { private: true }), linked: true });
  }
  const verseId = owner && owner.verse_id ? owner.verse_id : null;
  const token = store.newSession(verseId, n.chain, address);
  if (!verseId) return json(res, 200, { token, needsTag: true });
  const p = store.player(verseId);
  if (p.banned) return json(res, 403, { error: 'This Verse ID is suspended.' });
  json(res, 200, { token, player: playerPublic(p, { private: true }) });
});

addApi('POST /api/auth/register', async (req, res) => {
  const a = auth(req);
  if (!a) return json(res, 401, { error: 'Sign in with your wallet first.' });
  if (a.player) return json(res, 200, { player: playerPublic(a.player, { private: true }) });
  const b = await readBody(req);
  const tag = String(b.tag || '').trim();
  const problem = tagProblem(tag);
  if (problem) return json(res, 400, { error: problem });
  if (store.walletOwner(a.session.chain, a.session.address)?.verse_id) return json(res, 409, { error: 'This wallet already has a Verse ID.' });
  const skin = Number.isInteger(b.skin) && b.skin >= 0 && b.skin < SKINS ? b.skin : 0;
  let verseId;
  try { verseId = store.createPlayer(tag, skin); } catch { return json(res, 409, { error: 'That gamer tag is taken.' }); }
  store.linkWallet(a.session.chain, a.session.address, verseId);
  store.attachSession(a.token, verseId);
  json(res, 200, { player: playerPublic(store.player(verseId), { private: true }) });
});

addApi('GET /api/auth/tag', (req, res, url) => json(res, 200, { problem: tagProblem(url.searchParams.get('tag') || '') }));
addApi('POST /api/auth/logout', (req, res) => { const t = bearer(req); if (t) store.endSession(t); json(res, 200, { ok: true }); });

addApi('GET /api/me', (req, res) => {
  const a = auth(req);
  if (!a) return json(res, 401, { error: 'Not signed in.' });
  if (!a.player) return json(res, 200, { needsTag: true, chain: a.session.chain, address: a.session.address });
  json(res, 200, { player: playerPublic(a.player, { private: true }) });
});

addApi('POST /api/me/skin', async (req, res) => {
  const a = auth(req);
  if (!a?.player) return json(res, 401, { error: 'Not signed in.' });
  const b = await readBody(req);
  if (!Number.isInteger(b.skin) || b.skin < 0 || b.skin >= SKINS) return json(res, 400, { error: 'Pick a character.' });
  store.setSkin(a.player.verse_id, b.skin);
  json(res, 200, { player: playerPublic(store.player(a.player.verse_id), { private: true }) });
});

const ownWallet = (a, chain, address) => store.walletsOf(a.player.verse_id).some(w => w.chain === chain && w.address === address);

addApi('GET /api/nfts/scan', async (req, res, url) => {
  const a = auth(req);
  if (!a?.player) return json(res, 401, { error: 'Not signed in.' });
  const chain = url.searchParams.get('chain');
  const address = validAddress(chain, url.searchParams.get('address'));
  if (!address || !ownWallet(a, chain, address)) return json(res, 403, { error: 'You can only look inside a wallet you signed in with.' });
  const r = await listNfts(chain, address);
  if (!r.ok) return json(res, 502, { error: r.message });
  json(res, 200, { nfts: r.nfts.map(n => ({ ...n, collectionColor: byKey[n.collection]?.color || '' })), note: r.note || '', needsKey: !!r.needsKey });
});

async function useNft(a, n, res) {
  let portrait;
  try { portrait = await makePortrait(n.image); }
  catch (e) { return json(res, 422, { error: 'Could not read that NFT picture. Pick another one.' }); }
  const saved = store.saveNft(a.player.verse_id, { ...n, portrait });
  store.setActiveNft(a.player.verse_id, saved.id);
  json(res, 200, { player: playerPublic(store.player(a.player.verse_id), { private: true }) });
}

addApi('POST /api/nfts/use', async (req, res) => {
  const a = auth(req);
  if (!a?.player) return json(res, 401, { error: 'Not signed in.' });
  const b = await readBody(req);
  const address = validAddress(b.chain, b.address);
  if (!address || !ownWallet(a, b.chain, address)) return json(res, 403, { error: 'That wallet is not linked to your Verse ID.' });
  const f = await findInWallet(b.chain, address, String(b.token || ''));
  if (!f.ok) return json(res, 400, { error: f.message });
  return useNft(a, f.nft, res);
});

addApi('POST /api/nfts/punk', async (req, res) => {
  const a = auth(req);
  if (!a?.player) return json(res, 401, { error: 'Not signed in.' });
  const b = await readBody(req);
  const number = Number(b.number);
  if (!Number.isInteger(number) || number < 0 || number > 9999) return json(res, 400, { error: 'Punk numbers go from 0 to 9999.' });
  const address = validAddress('ethereum', b.address);
  if (!address || !ownWallet(a, 'ethereum', address)) return json(res, 403, { error: 'Sign in with the Ethereum wallet that holds the Punk.' });
  const r = await punkItem(address, number);
  if (!r.ok) return json(res, 400, { error: r.message });
  return useNft(a, r.nft, res);
});

addApi('POST /api/nfts/active', async (req, res) => {
  const a = auth(req);
  if (!a?.player) return json(res, 401, { error: 'Not signed in.' });
  const b = await readBody(req);
  if (b.id === null) { store.setActiveNft(a.player.verse_id, null); return json(res, 200, { player: playerPublic(store.player(a.player.verse_id), { private: true }) }); }
  const n = store.nft(Number(b.id));
  if (!n || n.verse_id !== a.player.verse_id) return json(res, 404, { error: 'Not one of your NFTs.' });
  const own = await stillOwns(n);
  if (own === false) return json(res, 400, { error: 'The chain says your wallet no longer holds that one.' });
  store.saveNft(a.player.verse_id, { ...n, traits: JSON.parse(n.traits || '[]') });
  store.setActiveNft(a.player.verse_id, n.id);
  json(res, 200, { player: playerPublic(store.player(a.player.verse_id), { private: true }) });
});

route('GET', '/api/profile/:tag', (req, res, url, params) => {
  const p = store.playerByTag(decodeURIComponent(params.tag));
  if (!p || p.banned) return json(res, 404, { error: 'No player with that gamer tag.' });
  const out = playerPublic(p);
  out.wallets = store.walletsOf(p.verse_id).map(w => ({ chain: w.chain, address: w.address.slice(0, 6) + '…' + w.address.slice(-4) }));
  out.achievements = store.raw.all('SELECT key, at FROM achievements WHERE verse_id = ? ORDER BY at', p.verse_id);
  out.earnings = store.raw.one('SELECT COALESCE(SUM(amount_usdc), 0) AS usdc FROM payouts WHERE verse_id = ? AND tx IS NOT NULL', p.verse_id).usdc;
  json(res, 200, { player: out });
});
pageRoutes.push({ re: /^\/u\/[A-Za-z0-9_]{1,32}$/, file: 'client/profile.html' });
