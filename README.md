<p align="center"><img src="assets/art/wordmark.png" alt="NFTVERSE" height="64"></p>

<p align="center"><b>Your NFT, playable.</b><br>
A multiplayer pixel city in the browser where your own Bitcoin, Ethereum or Solana NFT walks around as you.<br>
Meet other holders live, play three server-scored minigames, climb the board for a $1,000 USDC prize pool.</p>

<p align="center"><img src="assets/art/og.jpg" alt="NFTVERSE key art: a pixel city plaza at night" width="100%"></p>

<p align="center"><i>An independent fan game. Not made by, endorsed by or partnered with any NFT collection.</i></p>

## See it

<table>
<tr>
<td width="50%"><img src="docs/screens/city-desktop.jpg" alt="Two holders walking the plaza as their NFTs"><br><sub><b>The city.</b> Holders walk as their own NFT; everyone sees everyone live.</sub></td>
<td width="50%"><img src="docs/screens/coins-desktop.jpg" alt="Coins falling in the plaza after a Bitcoin block"><br><sub><b>Bitcoin block coin shower.</b> Every real new block drops coins in the plaza for a minute.</sub></td>
</tr>
<tr>
<td><img src="docs/screens/run-desktop.jpg" alt="JPEG Run race"><br><sub><b>JPEG Run.</b> A race the server re-runs press by press; ranked races are replay-checked.</sub></td>
<td><img src="docs/screens/wars-desktop.jpg" alt="JPEG Wars arena"><br><sub><b>JPEG Wars.</b> Collection against collection inside a closing ring. You throw your own NFT.</sub></td>
</tr>
<tr>
<td><img src="docs/screens/trait-desktop.jpg" alt="Trait Hunter question"><br><sub><b>Trait Hunter.</b> Ten quick rounds: which collection is this picture, or this trait?</sub></td>
<td><img src="docs/screens/district-desktop.jpg" alt="Collection District with live holder counts"><br><sub><b>Collection District.</b> One plot per collection with live holder counts.</sub></td>
</tr>
</table>

<p align="center">
<img src="docs/screens/picker-phone.jpg" alt="Character picker on a phone" width="19%">
<img src="docs/screens/arcade-phone.jpg" alt="The Arcade on a phone" width="19%">
<img src="docs/screens/trait-phone.jpg" alt="Trait Hunter on a phone" width="19%">
<img src="docs/screens/wars-phone.jpg" alt="JPEG Wars on a phone" width="19%">
<img src="docs/screens/prizes-phone.jpg" alt="Prize page on a phone" width="19%">
<br><sub>Built phone-first: every screen works on a 430 px phone with touch controls, and on desktop with mouse and keyboard.</sub>
</p>

<p align="center"><img src="docs/screens/share-card.jpg" alt="A player's share card" width="70%"><br>
<sub>Every player gets a share card for X, drawn on the server from their own NFT or chosen character.</sub></p>

## Run it

```
npm install
npm start        # http://localhost:5920/
```

- Version: `VERSION` (0.8.0). Live at **https://nftverse.tech** (Netlify site `nftverse1`). No coin.

## How the live site works

Netlify serves the pages and pictures. The live city (rooms, chat, games, scores) runs on the owner's PC:

```
visitor ──► nftverse.tech (Netlify: pages + relay function) ──► PC tunnel ──► game server :5923 (.data-live)
   └──────────── live rooms (WebSocket) go straight to the PC tunnel ────────────┘
```

- `start-live-city.cmd` (or `node tools/public.mjs`) starts the game server, a Cloudflare quick tunnel, and tells the
  site the tunnel's address every 45 s. Restarts never need a republish.
- When the PC is off, the site stays up and says "The city is resting", then joins by itself when it is back.
- The door key is `door-key.txt` in the keys folder; Netlify holds the same value as the `NV_DOOR_KEY` secret.
- Publish: `node tools/build-netlify.mjs`, then `netlify deploy --prod --dir . --functions netlify/functions` from `dist/`
  (one publish = 15 Netlify credits). Test the copy first: `node tools/dist-serve.mjs` (:5922) and
  `SITE=http://localhost:5922 node tools/public.mjs`, then `NV_BASE=http://localhost:5922 node tools/qa_public.mjs --resting`.
- DNS (Porkbun): `ALIAS @ → apex-loadbalancer.netlify.com`, `CNAME www → nftverse1.netlify.app`.

## What is in it
- **The city** (`maps/city.tmj`, Kenney CC0 tiles): Genesis Plaza, the Arcade, the Arena, the NFT Gallery, the Collection District (one plot per collection, with live holder counts in words), the Park and the Hall of Fame (the real top three of the season). The landing page's first screen is the live city.
- **Demo walkers**: real pictures from open-licence collections (Nouns, Moonbirds, mfers, CrypToadz, Milady, Bitcoin Puppets), read live and tagged DEMO. They are never counted or shown as players. Holder-licence collections stay off (`DEMO_HOLDER_LICENCE=false`).
- **Sign-in**: sign a message with a Bitcoin, Ethereum or Solana wallet. You get a Verse ID and a gamer tag; nothing is ever transferred. Your NFT becomes your character (`server/portrait.mjs` cuts and pixel-scales the real picture; it is never redrawn).
- **Games** (Arcade door, or the Games button). Each has practice (alone, no points), ranked (matchmaking, counts for the board) and play-with-a-friend (private invite, no points):
  - **JPEG Run**: a race on a seeded course. The server re-runs every press, and ranked races are replay-checked (`lib/run.mjs`).
  - **Trait Hunter**: 10 rounds of "which collection is this picture / this trait?". The server holds the answers (`data/trait-hunter.json`).
  - **JPEG Wars**: an arena where collections are teams, inside a closing ring (`lib/wars.mjs`). Practice puts you against labelled training dummies.
- **Social**: player cards (add friend, invite to a game, mute, report). The friends list says where people are in words ("In the city", "In a ranked game", "Offline"). Achievements.
- **Boards and prizes**:
  - `/board`: players or collections; season, week or today; each game or all.
  - `/prizes`: rules, treasury, payout history. It says "Season 1 starts soon" until the owner sets a start date.
  - Only real ranked scores count, with an empty state until someone plays.
- **Profiles and sharing**: `/u/<tag>`. Its Open Graph tags point to a server-made share card at `/card/<tag>.png`, so an X link unfurls. "Share on X" only opens X with the text filled in.
- **Gallery** (`/gallery`): every collection, its licence and its live holder count. Pictures appear only for CC0 collections.
- **Bitcoin block coin shower**: each new real Bitcoin block (mempool.space public feed) drops coins in Genesis Plaza for a minute. Coins give XP only, never board points.
- **Owner admin** (`/admin`): remove a score, ban or unban, read reports, set the season start and the treasury address, and record a payout already sent by hand. It opens only with the owner key (see below). Nothing here sends money.

## Keys (the owner fills these; nothing secret lives in this folder)
A folder outside the project, named by the `KEYS_DIR` environment variable. One value per file, first line only:
- `admin.txt`: the owner key for `/admin`. Any long random line, 24+ characters. Without it the admin page stays shut.
- `alchemy.txt`: Ethereum NFT lookups.
- `helius.txt`: Solana NFT lookups.

Without the Ethereum and Solana keys those chains' lookups say so plainly. Bitcoin works without a key.

## Prize defaults (labelled as defaults until the owner confirms)
- $1,000 in USDC on Solana. Season 1 lasts 14 days.
- The top 10 split it 300 / 200 / 150 / 100 / 75 / 50 / 40 / 35 / 30 / 20.
- The Collections board is for glory only. Daily and weekly play gives XP only.
- The first 15 ranked games of each game per day count for the board.
- Payouts are made by hand, then recorded in `/admin` with their transaction.

## Checks (headless Chromium on the real GPU; phone 430x932 and desktop 1280x800)
Run `node tools/make_fixtures.mjs` once. Then each check starts its own server on :5921 with saved answers and an empty database (`qa_city` uses :5920).

| Command | What it covers |
|---|---|
| `node tools/qa_city.mjs` | the live plaza, two players, chat (35 checks) |
| `node tools/qa_accounts.mjs` | wallet sign-in on all three chains, Verse ID, NFT portraits, profiles (31) |
| `node tools/test_run_server.mjs` | JPEG Run on the server, ranked/practice, replays (12) |
| `node tools/qa_arcade.mjs` | demo walkers, the Arcade, a 2-player ranked race, the board (22) |
| `node tools/test_games_server.mjs` | Trait Hunter, JPEG Wars, friends, invites, reports, collection board (18) |
| `node tools/qa_slice4.mjs` | touch stick, friends from cards, an invite into Trait Hunter, ranked JPEG Wars (24) |
| `node tools/qa_slice5.mjs` | prizes, admin, share card + OG tags, gallery, district, Hall of Fame, coin shower (34) |
| `node tools/qa_art.mjs` | our ChatGPT art: logo, icons, link previews, Arcade cabinet, the 4 new characters, share card (43) |
| `NV_BASE=<site> node tools/qa_public.mjs --resting` | the public site: two players meet, walk and chat through the tunnel, a game room opens, pages and pictures come through the relay, and with the PC off the page says the city is resting (27 locally; 18 on the real site without the resting step) |

Screenshots land in `qa/shots/`; reports in `qa/report-*.json`.

## Rebuilding data
- `node tools/build_trait_bank.mjs`: the Trait Hunter question bank, read live from CC0 collections' own metadata. If Arweave is slow, use `NV_BANK_ONLY=<collection> NV_FETCH_MS=70000`.
- `node tools/build_map.mjs`: the city map.
- `python tools/process_art.py`: the game's art files from the ChatGPT originals in `art/src/`.

## What is ours, what is not
- Art: Kenney CC0 packs (`assets/kenney/`) and our own ChatGPT art (`assets/art/`: logo, icons, link preview, Arcade cabinet, characters 7 to 10, share-card background; prompts in `art/PROMPTS.md`, originals in `art/src/`, made into game files by `python tools/process_art.py`). Credits in `CREDITS.md`. Nothing is drawn in code.
- Licences for every collection are checked in `LICENCES.md`. No collection's pictures ship with the site except CC0 ones. A holder's own picture is shown because the holder brought it.
- Collection lists in `data/col-*.json` come from ord-net/ordinals-collections (CC0).
