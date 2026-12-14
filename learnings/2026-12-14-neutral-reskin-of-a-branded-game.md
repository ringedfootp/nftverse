# Neutral reskin of a branded game (Buppets Verse -> NFT Verse)

## The problem, in one line
The owner wanted a "more neutral NFT verse" remake of a game built around one collection, keeping its fun UI and mechanics, without breaking the live original.

## The approach
1. Copied `puppetworld/` into a new folder (`nftverse/`, port 5910) and never touched the original. The live buppetsverse.xyz is unaffected.
2. Listed what carries the brand: art (crayon town, puppet arm, peace sign, bear, stickers, logo), fonts (Permanent Marker, Comic Neue), words ("bj", "world peace", "puppet", "test drive"), and features tied to the collection (prize board, CA bar, the 10,001 finder, bundled puppet pictures). Deleted those files outright so nothing could load them by accident.
3. Made all the new art in one ChatGPT chat so the style stays consistent: the ground (using the old ground as a layout reference, so roads, ring and building lots keep the same coordinates and the game's maths still works), a 3x2 building sheet, a 4x3 prop sheet and a 4x4 sheet of 16 original "locals". All on flat #FF00FF.
4. Cut the sheets with `tools/cutout.py`. Dead end: keying on "how magenta" a pixel is ate the lilac gem. The fix is a colour distance from the background colour sampled at the four corners.
5. Rewrote the game page with one Python script of asserted replacements (each `old` must occur exactly the expected number of times). It ended with a forbidden-words check (`Permanent Marker`, `ART.arm`, `BEAR`, `'bj'`, `pw.handoff`...). The front page got the same treatment (`edit_index.py`, 71 edits) plus a new HTML head.
6. Gave the hand-off a new key (`nv.handoff`, scores `nv.scores.v1`) so the two sites on one browser never read each other's notes.
7. Rewrote the QA scripts for the new page. One check scans the page text, images and loaded fonts for any Buppets leftovers.

## The judgment calls
- Kept the import of any collection, but the crowd is our own locals. Another collection's art appears only when its holder brings it in (licence line).
- Kept the stand-and-bust character shape: it is the game's identity, not Buppets'. The puppet arm became a neutral stand.
- Did not invent a name or a domain. "NFT Verse" is a working name for the owner to replace.
- Dropped the prize board instead of porting it: prizes are a money and legal decision for the owner.

## The reusable rule
To make a neutral version of a branded build, copy it to a new folder and port, delete the branded files rather than hiding them, repaint the map with the old map as the layout reference so the coordinates still hold, and add a QA check that scans for the old brand's words, images and fonts.
