// Wallet connectors for the three chains. Each wallet offers connect() -> address and
// sign(address, message) -> signature. Only a message is signed: nothing can move.
// Wallets are found when asked (never cached at load): phone wallets inject late.

const ALPH = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58(bytes) {
  let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b);
  let s = ''; while (n > 0n) { s = ALPH[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b === 0) s = '1' + s; else break; }
  return s;
}
const utf8 = s => new TextEncoder().encode(s);
const hex = s => '0x' + [...utf8(s)].map(b => b.toString(16).padStart(2, '0')).join('');
const cancelled = e => e && (e.code === 4001 || e.code === -32000 || /reject|cancel|denied|closed/i.test(e.message || ''));
export const isCancel = cancelled;

// ── Ethereum: EIP-6963 announcements, window.ethereum as a fallback ──
const eth = new Map();
window.addEventListener('eip6963:announceProvider', e => {
  const d = e.detail; if (!d || !d.info || !d.provider) return;
  const icon = typeof d.info.icon === 'string' && d.info.icon.startsWith('data:image/') ? d.info.icon : '';
  eth.set(d.info.rdns || d.info.uuid, { id: 'eth:' + (d.info.rdns || d.info.uuid), name: d.info.name || 'Wallet', icon, provider: d.provider, rdns: d.info.rdns || '' });
});
function askEth() { window.dispatchEvent(new Event('eip6963:requestProvider')); }
askEth();
function ethWallet(w) {
  return {
    id: w.id, name: w.name, icon: w.icon, chain: 'ethereum',
    connect: async () => { const a = await w.provider.request({ method: 'eth_requestAccounts' }); if (!a || !a[0]) throw new Error('No account shared.'); return a[0]; },
    sign: async (address, message) => w.provider.request({ method: 'personal_sign', params: [hex(message), address] }),
  };
}

// ── Solana: Wallet Standard, legacy injected providers as a fallback ──
const sol = new Map();
function registerStd(wallet) {
  try {
    const f = wallet.features || {};
    if (!(wallet.chains || []).some(c => String(c).startsWith('solana:')) || !f['standard:connect'] || !f['solana:signMessage']) return;
    sol.set('std:' + wallet.name, { id: 'sol:' + wallet.name, name: wallet.name, icon: typeof wallet.icon === 'string' && wallet.icon.startsWith('data:image/') ? wallet.icon : '', std: wallet });
  } catch (e) { /* a wallet that registers badly is skipped */ }
}
window.addEventListener('wallet-standard:register-wallet', e => { try { e.detail({ register: (...ws) => { ws.forEach(registerStd); return () => {}; } }); } catch (err) { /* skip */ } });
try { window.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: { register: (...ws) => { ws.forEach(registerStd); return () => {}; } } })); } catch (e) { /* skip */ }
function solWallets() {
  const out = [];
  for (const w of sol.values()) out.push({
    id: w.id, name: w.name, icon: w.icon, chain: 'solana',
    connect: async () => { const r = await w.std.features['standard:connect'].connect(); const acc = (r && r.accounts && r.accounts[0]) || w.std.accounts[0]; if (!acc) throw new Error('No account shared.'); w.acc = acc; return acc.address; },
    sign: async (address, message) => {
      const acc = w.acc || w.std.accounts.find(a => a.address === address);
      const [r] = await w.std.features['solana:signMessage'].signMessage({ account: acc, message: utf8(message) });
      return b58(r.signature);
    },
  });
  const legacy = [['Phantom', () => window.phantom && window.phantom.solana], ['Solflare', () => window.solflare], ['Backpack', () => window.backpack]];
  for (const [name, get] of legacy) {
    const p = get();
    if (!p || out.some(w => w.name.toLowerCase().includes(name.toLowerCase()))) continue;
    out.push({
      id: 'sol:' + name, name, icon: '', chain: 'solana',
      connect: async () => { const r = await p.connect(); const pk = (r && r.publicKey) || p.publicKey; return pk.toString(); },
      sign: async (address, message) => { const r = await p.signMessage(utf8(message), 'utf8'); return b58(r.signature || r); },
    });
  }
  return out;
}

// ── Bitcoin: Xverse (sats-connect) and UniSat ──
const SATS = 'https://esm.sh/sats-connect@4.2.1';
function btcWallets() {
  const out = [];
  if (window.unisat) out.push({
    id: 'btc:unisat', name: 'UniSat', icon: '', chain: 'bitcoin',
    connect: async () => { const a = await window.unisat.requestAccounts(); if (!a || !a[0]) throw new Error('No address shared.'); return a[0]; },
    sign: async (address, message) => window.unisat.signMessage(message, 'bip322-simple'),
  });
  if ((window.XverseProviders && window.XverseProviders.BitcoinProvider) || window.BitcoinProvider) {
    let req = null;
    const lib = async () => { if (!req) ({ request: req } = await import(/* @vite-ignore */ SATS)); return req; };
    out.push({
      id: 'btc:xverse', name: 'Xverse', icon: '', chain: 'bitcoin',
      connect: async () => {
        const request = await lib();
        const r = await request('wallet_connect', { addresses: ['ordinals', 'payment'], message: 'NFTVERSE: sign in with your Bitcoin wallet' });
        if (r.status !== 'success') throw Object.assign(new Error(r.error?.message || 'Xverse did not connect.'), { code: r.error?.code });
        const a = (r.result.addresses || []).find(x => x.purpose === 'ordinals');
        if (!a) throw new Error('Xverse did not share an Ordinals address.');
        return a.address;
      },
      sign: async (address, message) => {
        const request = await lib();
        const r = await request('signMessage', { address, message, protocol: 'BIP322' });
        if (r.status !== 'success') throw Object.assign(new Error(r.error?.message || 'Xverse did not sign.'), { code: r.error?.code });
        return r.result.signature;
      },
    });
  }
  return out;
}

export async function findWallets(chain) {
  if (chain === 'ethereum') {
    askEth();
    await new Promise(r => setTimeout(r, 350));
    const list = [...eth.values()].sort((a, b) => (b.rdns === 'io.metamask') - (a.rdns === 'io.metamask')).map(ethWallet);
    if (!list.length && window.ethereum) list.push(ethWallet({ id: 'eth:injected', name: window.ethereum.isMetaMask ? 'MetaMask' : 'Browser wallet', icon: '', provider: window.ethereum }));
    return list;
  }
  await new Promise(r => setTimeout(r, 150));
  return chain === 'solana' ? solWallets() : btcWallets();
}

// on a phone with no extension: open this page inside the wallet's own browser
export function phoneLinks(chain) {
  const here = location.href;
  if (chain === 'bitcoin') return [{ name: 'Open in Xverse', href: 'https://connect.xverse.app/browser?url=' + encodeURIComponent(here) }];
  if (chain === 'ethereum') return [{ name: 'Open in MetaMask', href: 'https://metamask.app.link/dapp/' + here.replace(/^https?:\/\//, '') }];
  return [
    { name: 'Open in Phantom', href: `https://phantom.app/ul/browse/${encodeURIComponent(here)}?ref=${encodeURIComponent(location.origin)}` },
    { name: 'Open in Solflare', href: `https://solflare.com/ul/v1/browse/${encodeURIComponent(here)}?ref=${encodeURIComponent(location.origin)}` },
  ];
}
