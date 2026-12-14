// Writes tools/fixtures/*.json (saved lookup answers for the test wallets) and the test pictures
// in assets/fixtures/ (Kenney CC0 tiles on flat colour, to exercise the background cut).
// The Ethereum and Solana answers follow the shapes in Alchemy's and Helius's docs; once the
// owner adds keys, record real answers over them.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { testWallets } from './test_keys.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FX = path.join(ROOT, 'tools', 'fixtures'), IMG = path.join(ROOT, 'assets', 'fixtures');
fs.mkdirSync(FX, { recursive: true }); fs.mkdirSync(IMG, { recursive: true });
const sheet = path.join(ROOT, 'assets', 'kenney', 'tiny-dungeon', 'tilemap_packed.png');
const pics = [['a', 84, [214, 93, 93]], ['b', 85, [70, 160, 220]], ['c', 96, [240, 200, 60]], ['d', 98, [120, 200, 120]], ['e', 87, [200, 120, 220]]];
for (const [name, idx, bg] of pics) {
  const x = (idx % 12) * 16, y = Math.floor(idx / 12) * 16;
  const tile = await sharp(sheet).extract({ left: x, top: y, width: 16, height: 16 }).resize(64, 64, { kernel: 'nearest' }).png().toBuffer();
  await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: bg[0], g: bg[1], b: bg[2], alpha: 1 } } }).composite([{ input: tile }]).png().toFile(path.join(IMG, name + '.png'));
}
const base = 'http://localhost:5921/assets/fixtures/';
for (const n of [1, 2]) {
  const w = testWallets(n);
  fs.writeFileSync(path.join(FX, `btc-${w.bitcoin.address}.json`), JSON.stringify({ nfts: [
    { chain: 'bitcoin', collection: 'bitcoin-puppets', collectionName: 'Bitcoin Puppets', token: 'a'.repeat(63) + n + 'i0', number: 7 + n, name: `Bitcoin Puppet #${7 + n}`, image: base + 'a.png', traits: [{ type: 'Hats', value: 'Cap' }], confirmed: true },
    { chain: 'bitcoin', collection: 'nodemonkes', collectionName: 'NodeMonkes', token: 'b'.repeat(63) + n + 'i0', number: 1563, name: 'NodeMonke #1563', image: base + 'b.png', traits: [], confirmed: false },
  ] }, null, 1));
  fs.writeFileSync(path.join(FX, `eth-${w.ethereum.address.toLowerCase()}.json`), JSON.stringify({ totalCount: 2, pageKey: null, ownedNfts: [
    { contract: { address: '0x9C8fF314C9Bc7F6e59A9d9225Fb22946427eDC03', name: 'Nouns' }, tokenId: String(100 + n), name: `Noun ${100 + n}`, image: { cachedUrl: base + 'c.png', pngUrl: base + 'c.png' }, raw: { metadata: { attributes: [{ trait_type: 'head', value: 'test' }] } } },
    { contract: { address: '0x1111111111111111111111111111111111111111', name: 'Some Other Art' }, tokenId: '5', name: 'Other #5', image: { cachedUrl: base + 'd.png' }, raw: { metadata: {} } },
  ] }, null, 1));
  fs.writeFileSync(path.join(FX, `sol-${w.solana.address}.json`), JSON.stringify({ jsonrpc: '2.0', id: 'nv', result: { total: 1, limit: 100, page: 1, items: [
    { interface: 'ProgrammableNFT', id: 'MadLadTestAsset' + n + 'xxxxxxxxxxxxxxxxxxxxxxxxx', burnt: false, content: { metadata: { name: `Mad Lad #${4200 + n}`, attributes: [{ trait_type: 'Outfit', value: 'Hoodie' }] }, links: { image: base + 'e.png' }, files: [{ uri: base + 'e.png', cdn_uri: base + 'e.png' }] },
      grouping: [{ group_key: 'collection', group_value: 'J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w' }], ownership: { owner: w.solana.address } },
  ] } }, null, 1));
}
const punkPng = 'data:image/png;base64,' + fs.readFileSync(path.join(IMG, 'd.png')).toString('base64');
fs.writeFileSync(path.join(FX, 'punks.json'), JSON.stringify({ 42: { owner: testWallets(1).ethereum.address, image: punkPng } }, null, 1));
// demo walkers for offline tests (test pictures, test names)
fs.writeFileSync(path.join(FX, 'demo.json'), JSON.stringify(['a', 'b', 'c'].map((k, i) => ({
  collection: 'nouns', collectionName: 'Test Set', name: `Test Walker #${i + 1}`, number: i + 1, chain: 'ethereum', licence: 'CC0', color: '#ffe066', image: base + k + '.png',
})), null, 1));
console.log('fixtures written', fs.readdirSync(FX).length, 'files');
