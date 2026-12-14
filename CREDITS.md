# Credits

Everything here is free to use. Nothing is drawn in code.

## Our own art (generated for NFTVERSE with ChatGPT, Dec 2026)
Prompts in `art/PROMPTS.md`; the untouched pictures are in `art/src/`; `tools/process_art.py` only cuts away the flat
magenta background, crops, scales and reduces colours (the right-facing characters are the left views mirrored).

| File | Used for |
|---|---|
| `assets/art/wordmark.png` | the NFTVERSE logo in the city and on every page, and on share cards |
| `assets/art/icon-*.png`, `apple-touch-icon.png` | the browser tab and phone home-screen icon |
| `assets/art/og.jpg` | the link preview picture for the site |
| `assets/art/cabinet.png` | the Arcade sheet |
| `assets/art/chars-extra.png` | free characters 7 to 10 |
| `assets/art/share-bg.png` | the background of player share cards |

## Art and sound (Kenney, CC0 1.0, www.kenney.nl)
| Pack | Used for | Licence file |
|---|---|---|
| RPG Urban Pack | the city tiles, props, cars and the six free characters | `assets/kenney/rpg-urban-pack/License.txt` |
| Mobile Controls | the phone joystick | `assets/kenney/mobile-controls/License.txt` |
| Interface Sounds | button and chat sounds | `assets/kenney/interface-sounds/License.txt` |
| Pixel Platformer | JPEG Run course | `assets/kenney/pixel-platformer/License.txt` |
| Tiny Town, Tiny Dungeon, Tiny Battle, Roguelike Modern City | spare tiles for the minigames | each pack's `License.txt` |

## Fonts (SIL Open Font Licence 1.1)
- Pixelify Sans, The Pixelify Sans Project Authors (`fonts/PixelifySans-OFL.txt`)
- Inter, Rasmus Andersson

## Code libraries
- Phaser 3.90 (MIT), `vendor/PHASER-LICENSE.md`
- Colyseus 0.18 server and client SDK (MIT), `vendor/COLYSEUS-LICENSE.txt`

## Data
- Bitcoin collection lists in `data/col-*.json`: ord-net/ordinals-collections (CC0 1.0), ids only.
- `data/puppets.json`: the Bitcoin Puppets creator's public hashlist, used only to recognise Puppets.

## NFT pictures
No collection's pictures ship with the game. A holder's own NFT picture is fetched when that holder brings it in.
See `LICENCES.md` for each collection.
