// Shared by the server (Node) and the browser: world rules every player obeys.
// One speed and one hitbox for everybody, whatever NFT they bring.

export const TILE = 16;
export const SPEED = 72;              // pixels per second, same for every character
export const FEET = { w: 10, h: 6 };  // the box under a character's feet that hits walls
export const DIRS = ['down', 'left', 'right', 'up'];
export const CHAT_MAX = 140;
// free characters: 0-5 are Kenney's (16 px), 6-9 are ours (ChatGPT art, 32 px, assets/art/chars-extra.png)
export const SKINS = 10;
export const KENNEY_SKINS = 6;
// a 48 px picker/avatar crop of a character standing, facing down
export function skinCss(skin) {
  if (skin >= KENNEY_SKINS) {
    const row = skin - KENNEY_SKINS;   // 32 px frames shown at 1.5x
    return { image: "url('/assets/art/chars-extra.png')", size: '576px 192px', position: `0px -${row * 48}px` };
  }
  const f = (skin * 3) * 27 + 24;      // Kenney urban sheet, 16 px frames shown at 3x
  return { image: "url('/assets/kenney/rpg-urban-pack/tilemap_packed.png')", size: '1296px 864px', position: `-${(f % 27) * 48}px -${Math.floor(f / 27) * 48}px` };
}

// Read a Tiled map into the pieces both sides need.
export function parseMap(tmj) {
  const W = tmj.width, H = tmj.height;
  const layer = n => tmj.layers.find(l => l.name === n);
  const col = layer('collide').data;
  const blocked = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) blocked[i] = col[i] ? 1 : 0;
  const objects = (layer('objects').objects || []).map(o => {
    const props = {};
    for (const p of o.properties || []) props[p.name] = p.value;
    return { ...props, id: o.id, name: o.name, type: o.type, x: o.x, y: o.y, w: o.width, h: o.height };
  });
  return { W, H, blocked, objects, pxW: W * TILE, pxH: H * TILE };
}

export function tileBlocked(map, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= map.W || ty >= map.H) return true;
  return map.blocked[ty * map.W + tx] === 1;
}

// x, y is the point between a character's feet.
export function feetHit(map, x, y) {
  const x0 = Math.floor((x - FEET.w / 2) / TILE), x1 = Math.floor((x + FEET.w / 2 - 0.01) / TILE);
  const y0 = Math.floor((y - FEET.h) / TILE), y1 = Math.floor((y - 0.01) / TILE);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (tileBlocked(map, tx, ty)) return true;
  return false;
}

// Move with sliding along walls (x then y).
export function stepMove(map, x, y, dx, dy) {
  let nx = x + dx, ny = y;
  if (feetHit(map, nx, ny)) nx = x;
  ny = y + dy;
  if (feetHit(map, nx, ny)) ny = y;
  return [nx, ny];
}

export function placeAt(map, x, y) {
  for (const o of map.objects) if (o.type === 'place' && x >= o.x && x < o.x + o.w && y >= o.y && y < o.y + o.h) return o.name;
  return null;
}

// Grid path for click-to-walk (4-way A*, tile centres). Returns [[x,y],...] in pixels or null.
export function findPath(map, fx, fy, tx, ty, limit = 4000) {
  const sx = Math.floor(fx / TILE), sy = Math.floor((fy - 1) / TILE);
  let gx = Math.floor(tx / TILE), gy = Math.floor(ty / TILE);
  if (tileBlocked(map, gx, gy)) {
    // nearest open tile around the target
    let best = null;
    for (let r = 1; r <= 3 && !best; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (!best && !tileBlocked(map, gx + i, gy + j)) best = [gx + i, gy + j];
    if (!best) return null;
    [gx, gy] = best;
  }
  const key = (x, y) => y * map.W + x;
  const open = [[sx, sy, 0, Math.abs(gx - sx) + Math.abs(gy - sy)]];
  const came = new Map([[key(sx, sy), -1]]);
  const g = new Map([[key(sx, sy), 0]]);
  let n = 0;
  while (open.length && n++ < limit) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i][3] < open[bi][3]) bi = i;
    const [cx, cy, cg] = open.splice(bi, 1)[0];
    if (cx === gx && cy === gy) {
      const out = [];
      let k = key(cx, cy);
      while (k !== -1) { out.push([(k % map.W) * TILE + 8, Math.floor(k / map.W) * TILE + 12]); k = came.get(k); }
      out.reverse(); out.shift();
      return out;
    }
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + ox, ny = cy + oy;
      if (tileBlocked(map, nx, ny)) continue;
      const k = key(nx, ny), ng = cg + 1;
      if (g.has(k) && g.get(k) <= ng) continue;
      g.set(k, ng); came.set(k, key(cx, cy));
      open.push([nx, ny, ng, ng + Math.abs(gx - nx) + Math.abs(gy - ny)]);
    }
  }
  return null;
}
