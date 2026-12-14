# JPEG Run: a race the server can trust, that still feels instant

**Problem.** A browser race where the server decides who won (no faked finishes), yet a jump on a phone with 100 ms ping must feel instant, and any ranked race must be checkable later.

**Approach.**
1. Put the whole race in one pure file, `lib/run.mjs`: fixed 30 Hz ticks, course from a seed (mulberry32), `step(course, state, held, tick)`. The server, the page and the replay checker all import the same file.
2. The page simulates its own runner tick by tick and sends only "jump held / let go" stamped with the tick it applies to (`{h, t}`).
3. The server keeps a per-tick history of each runner. A press up to 6 ticks late is applied by rewinding to that tick and re-simulating forward (lag compensation). Later than that, it applies now.
4. When the server's copy of you differs at a tick, the page takes the server state and re-runs its own later presses (reconcile). Other runners are drawn smoothed (alpha 0.7).
5. Every ranked race saves its input log. `replay()` must reproduce each finish exactly, or the race scores 0.
6. Dead ends:
   - 4-tile gaps were nearly impossible, so they're capped at 3.
   - Respawn could land in a gap, so it now searches back for solid ground.
   - A test bot that held jump forever proved nothing, so the bot now releases.

**Judgment calls.**
- Physics is not floats-over-time: integer ticks only, so replays are byte-exact.
- The server never trusts the page's position, only its presses.
- The rewind window is capped at 6 ticks, so a laggy player can't jump "in the past" across a whole hazard.

**Reusable rule.** For a server-scored action game: one pure, fixed-tick simulation file shared by server, client and replay; send inputs stamped with ticks, never positions; keep the input log and make the replay the referee.
