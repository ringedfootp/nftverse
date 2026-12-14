# A live multiplayer game on Netlify, with the rooms on the owner's PC

**Problem:** the owner wanted NFTVERSE on Netlify. Netlify serves files and short functions; it cannot hold
WebSocket rooms, and the tunnel to the PC changes address on every restart.

**Approach that worked (first full run, 27/27 locally, 18/18 on nftverse.tech):**
1. Netlify gets the static files (built from the server's own allow-list) and ONE function, `relay.mjs`, on
   `/api/*, /portraits/*, /card/*, /u/*` with `preferStatic: true`.
2. The PC runner (`tools/public.mjs`) starts the game server on its own port and data folder, a cloudflared quick
   tunnel, and POSTs the tunnel address to `/api/door` (shared key) every 45 s. The function keeps it in Blobs and
   treats anything older than 150 s as "resting".
3. HTTP API calls go through the relay (same origin, no CORS, visitor IP forwarded and signed with the door key).
   WebSockets cannot go through a function, so the page asks `/api/door` and opens Colyseus straight on the tunnel
   (Colyseus' matchmaking routes already answer cross-origin).
4. The game server answers `/api/door` with `{url:''}` itself, so the same client runs unchanged on localhost.

**Traps found:**
- The extra distance exposed a real race: HUD code read `room.state.runners` before the first state patch.
  Locally it always arrived first. Guard every `status()` on a missing collection.
- "Resting" must not spray 503s into the console: bake `/api/config` into the function, and have the page skip
  API polling (demos, board, clock) until a base address exists.
- This PC's resolver caches the NEW trycloudflare name as missing for ~1 minute; public DNS has it at once.
  Wait (or flush) before local tests; real visitors are unaffected.
- Behind cloudflared every socket is 127.0.0.1: rate limits must read `cf-connecting-ip` (only from loopback)
  or the key-signed `x-nv-ip`, never the raw socket address.

**Rule:** a live-rooms game on a static host = static files + a keyed address book + direct WebSocket to the
machine; test it end to end through a real tunnel before publishing, including the machine-off state.
