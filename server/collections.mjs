// The supported collections: one row each. Adding collection 11 to 100 = adding rows.
// `cc0: true` is the only case where the Gallery may show the collection's own pictures;
// every other collection is shown only when a holder brings their own NFT (see LICENCES.md).
// Faction colours are ours (not the collections' brand colours).
export const COLLECTIONS = [
  { key: 'cryptopunks', chain: 'ethereum', name: 'CryptoPunks', item: 'Punk', contract: '0xb47e3cd837ddf8e4c57f05d70ab865de6e193bbb', color: '#ffcf5a', cc0: false, licence: 'NFT License 2.0 (holder rights). Not CC0.' },
  { key: 'bayc', chain: 'ethereum', name: 'Bored Ape Yacht Club', item: 'Ape', contract: '0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d', color: '#c9a2ff', cc0: false, licence: 'Holder licence from Yuga Labs. Not CC0.' },
  { key: 'pudgy', chain: 'ethereum', name: 'Pudgy Penguins', item: 'Penguin', contract: '0xbd3531da5cf5857e7cfaa92426877b022e612cf8', color: '#8fd8ff', cc0: false, licence: 'Holder licence. Not CC0.' },
  { key: 'azuki', chain: 'ethereum', name: 'Azuki', item: 'Azuki', contract: '0xed5af388653567af2f388e6224dc7c4b3241c544', color: '#ff7a7a', cc0: false, licence: 'Azuki licence to holders. Not CC0.' },
  { key: 'milady', chain: 'ethereum', name: 'Milady Maker', item: 'Milady', contract: '0x5af0d9827e0c53e4799bb226655a1de152a425a5', color: '#ffb3e0', cc0: false, licence: 'Viral Public License. Not CC0: holder-brought only.' },
  { key: 'nouns', chain: 'ethereum', name: 'Nouns', item: 'Noun', contract: '0x9c8ff314c9bc7f6e59a9d9225fb22946427edc03', color: '#ffe066', cc0: true, licence: 'CC0 (public domain).' },
  { key: 'madlads', chain: 'solana', name: 'Mad Lads', item: 'Mad Lad', collection: 'J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w', color: '#b6ff6a', cc0: false, licence: 'Holder licence. Not CC0.' },
  { key: 'smb', chain: 'solana', name: 'SMB Gen2', item: 'Monke', collection: 'SMBtHCCC6RYRutFEPb4gZqeBLUZbMNhRKaMKZZLHi7W', color: '#ffa24d', cc0: false, licence: 'Not CC0. Chosen as the second Solana collection; holder count to re-check once the Helius key exists.' },
  { key: 'bitcoin-puppets', chain: 'bitcoin', name: 'Bitcoin Puppets', item: 'Puppet', list: 'data/puppets.json', color: '#7ef0c8', cc0: false, licence: 'Viral Public License. Not CC0: holder-brought only.' },
  { key: 'nodemonkes', chain: 'bitcoin', name: 'NodeMonkes', item: 'NodeMonke', list: 'data/col-nodemonkes.json', color: '#ff9f6a', cc0: false, licence: 'Licence not confirmed as CC0: holder-brought only.' },
];
export const UNLISTED = { key: 'unlisted', name: 'Unlisted', color: '#a3a2cc' };
export const byKey = Object.fromEntries(COLLECTIONS.map(c => [c.key, c]));
export const ethByContract = Object.fromEntries(COLLECTIONS.filter(c => c.chain === 'ethereum').map(c => [c.contract, c]));
export const solByCollection = Object.fromEntries(COLLECTIONS.filter(c => c.chain === 'solana').map(c => [c.collection, c]));
export const publicList = () => COLLECTIONS.map(({ key, chain, name, item, color, cc0, licence }) => ({ key, chain, name, item, color, cc0, licence }));
