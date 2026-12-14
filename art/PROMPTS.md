# NFTVERSE art to generate with ChatGPT (one batch)

**Done 2026-12-14 (v0.7.0):** all six made in the owner's ChatGPT; originals in `art/src/`, game files made by `python tools/process_art.py`. GPT drew both side views of the characters facing left, so the right-facing frames are the left ones mirrored. The character sheet and the share background came from chatgpt.com/images (the chat stopped replying after four pictures).

Until these exist the game uses Kenney CC0 art only. Each picture is ours (generated for this project),
never copies a real collection, logo or character, and has no text unless the line says so.
House look: retro 16-bit pixel art, dark navy ground (#0a0a1f), purple (#8b6cff) and electric blue (#36d6ff),
flat, crisp pixels, no gradients, no glow-heavy "crypto" style.

Run in the owner's ChatGPT (Chrome). Save each result into `nftverse/art/src/` with the file name given.

1. **logo-wordmark.png**: "Pixel-art wordmark reading NFTVERSE in chunky 16-bit letters, white letters with a 2-pixel
   electric-blue (#36d6ff) outline and a purple (#8b6cff) drop shadow, on a plain flat magenta (#ff00ff) background,
   centered, nothing else in the picture." (magenta is cut out afterwards)
2. **logo-mark.png**: "A square pixel-art app icon: a tiny pixel city skyline at night inside a rounded square, navy
   background, purple buildings, electric-blue lit windows, 64x64 pixel look scaled up crisp, no text."
3. **key-art.png** (16:9): "Wide retro pixel-art scene of a small night-time city plaza seen from a 3/4 top-down angle,
   like a 16-bit RPG town: a fountain in the middle, an arcade building with glowing screens, little lamp posts,
   a dozen tiny generic pixel characters standing around chatting with speech bubbles (empty bubbles, no words),
   navy/purple/electric-blue palette, no logos, no real brands, no text."
4. **arcade-cabinet.png**: "One retro arcade cabinet as a 32x48 pixel sprite, front view, purple cabinet, electric-blue
   screen, on a plain flat magenta (#ff00ff) background, nothing else." (used as Arcade machines in the city)
5. **default-chars.png**: "A sprite sheet of 4 original small pixel-art characters for a top-down game, 16x16 each,
   each drawn facing down, left, right and up in a 4x4 grid, simple friendly people in hoodies and caps,
   navy/purple/blue/teal clothes, plain flat magenta (#ff00ff) background, no text." (extra free characters)
6. **share-card-bg.png** (1200x630): "Flat pixel-art banner background for a player card: dark navy night sky with a
   few pixel stars and a low purple pixel city skyline along the bottom, large empty space in the middle for text,
   no text, no logos."

After the batch: `python tools/process_art.py` cuts the magenta backgrounds and writes `assets/art/`; each file is listed in
`CREDITS.md` as "generated for NFTVERSE with ChatGPT, Dec 2026".
