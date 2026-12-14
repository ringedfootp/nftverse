# Collection licences

NFTVERSE is an independent fan game. It is not made, endorsed or sponsored by any collection below.

**Rule we follow:** a player's own NFT picture is shown only because that player proved they hold it (signed with the wallet, ownership checked on-chain), and only as their character. We never show other collections' art on our own pages. The one exception is CC0 (public domain) art: Nouns pictures may appear in the Gallery.

| Collection | Chain | Licence note | Shown by us |
|---|---|---|---|
| CryptoPunks | ethereum | NFT License 2.0 (holder rights). Not CC0. | no, holder-brought only |
| Bored Ape Yacht Club | ethereum | Holder licence from Yuga Labs. Not CC0. | no, holder-brought only |
| Pudgy Penguins | ethereum | Holder licence. Not CC0. | no, holder-brought only |
| Azuki | ethereum | Azuki licence to holders. Not CC0. | no, holder-brought only |
| Milady Maker | ethereum | Viral Public License. Not CC0: holder-brought only. | no, holder-brought only |
| Nouns | ethereum | CC0 (public domain). | yes (CC0) |
| Mad Lads | solana | Holder licence. Not CC0. | no, holder-brought only |
| SMB Gen2 | solana | Not CC0. Chosen as the second Solana collection; holder count to re-check once the Helius key exists. | no, holder-brought only |
| Bitcoin Puppets | bitcoin | Viral Public License. Not CC0: holder-brought only. | no, holder-brought only |
| NodeMonkes | bitcoin | Licence not confirmed as CC0: holder-brought only. | no, holder-brought only |

Any other NFT a player brings is shown as theirs under the same holder-brought rule, grouped as "Unlisted".

These notes are our reading of each project's public terms, not legal advice. Have them checked before going public.

## Demo walkers on the landing page

Before anyone signs in, the city shows a few **demo walkers**. These are real NFT pictures, read live by our server from each collection's own contract, IPFS, Arweave or Ordinals content, made into small portraits. Each one is tagged **DEMO** and opens a card that says it is a demo and not a player. They are not counted in "players in the city".

Shown now (open licences, checked 2026-12-14):

| Collection | Licence | Where the picture comes from |
|---|---|---|
| Nouns | CC0 | on-chain SVG (`tokenURI`) |
| Moonbirds | CC0 (Kevin Rose moved Moonbirds and Oddities to CC0 in August 2022) | on-chain image in `tokenURI` |
| mfers | CC0 (sartoshi placed the work in the public domain) | IPFS |
| CrypToadz | CC0 (Gremplin waived all rights) | Arweave |
| Milady Maker | Viral Public License | miladymaker.net, the URL in `tokenURI` |
| Bitcoin Puppets | Viral Public License | the inscription content (ord) |

Left out: **Goblintown** (CC0). Its contract metadata now points every token to an "In Memoriam" page with no picture, so there is nothing to show.

Behind a switch, **off** (`DEMO_HOLDER_LICENCE=false`): CryptoPunks, Bored Ape Yacht Club, Pudgy Penguins and Azuki. Their licences give rights to holders, not to us. Mad Lads and NodeMonkes are also holder-only and are not on the demo list at all. Turning the switch on is the owner's decision.

## Trait Hunter question bank

`data/trait-hunter.json` and `assets/trait-hunter/*.png`, made by `tools/build_trait_bank.mjs`.

- **Pictures** ("which collection is this?"): CC0 collections only: Nouns, Moonbirds, mfers, CrypToadz. 8 tokens each, read from each collection's own on-chain metadata and saved as 48 px portraits so the game works offline.
- **Trait text** ("which collection has Hats: Pirate Hat?"): only the trait name and value are shown, as words. No picture of a non-CC0 collection is ever shown. Bitcoin collections' trait lists come from the ord-net lists already in `data/`; Moonbirds, mfers and CrypToadz from their metadata. Only values that belong to exactly one collection are used, so every question has one right answer.
