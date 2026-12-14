# Coin shower: NaN positions that "worked"

**Problem.** Bitcoin-block coins never showed in the city, yet the test said walking picked one up and gave XP (in fact 8 coins, 16 XP, for one short walk).

**Approach.**
1. Probe the live sprites instead of trusting the pass: `x: NaN, y: NaN, depth: NaN`.
2. Trace back: the server read `PLAZA.width` / `PLAZA.height`, but `lib/world.mjs` `parseMap` names them `w` / `h`, so every coin spawned at NaN.
3. Why pickups still happened: `if (Math.hypot(...) > REACH) continue;`. Every comparison with NaN is false, so the guard never skipped and every step "reached" a coin.
4. The city labels had the same `width`/`height` bug (labels at NaN, invisible), and their test still passed because it checked the text, not the position.
5. Fixes:
   - Use `o.w` / `o.h`.
   - Write the guard as `if (!(dist <= REACH)) continue;`, so NaN fails closed.
   - Skip non-finite coins.
   - Put coins on tile walk points (`tx*16+8, ty*16+12`), because tap-to-walk stops there; a coin anywhere else in a tile could be 14 px away, out of reach.

**Judgment calls.** I didn't rename parseMap's fields to `width`/`height`: the map code and tests already use `w`/`h`. The new code was wrong, not the old.

**Reusable rule.**
- Write distance and limit guards so NaN fails closed: `!(d <= R)`, not `d > R`.
- When a check passes but the screenshot shows nothing, probe the real object's numbers before believing the pass.
