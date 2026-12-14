// JPEG Wars: the arena and its rules, shared by the server (which decides) and the page (which
// predicts its own movement). Collections are teams. You move and dash; your character throws a
// JPEG at the nearest enemy it can see, on its own, every 0.9 s. A ring closes in; standing outside
// it hurts. Last team standing wins. Tiles: Kenney Tiny Battle (CC0).
export const WARS = {
  T: 16, COLS: 26, ROWS: 18,
  SPEED: 70, DASH: 3.2, DASH_MS: 170, DASH_CD: 2200,
  HP: 3, FIRE_CD: 900, RANGE: 120, SHOT_SPEED: 170, SHOT_LIFE: 900, HIT_R: 8,
  BODY: 10,                       // feet box
  ZONE_R0: 230, ZONE_R1: 34, ZONE_MS: 70000, ZONE_HURT_MS: 2000,
  LIMIT_MS: 90000,
};
const { T, COLS, ROWS } = WARS;

// '#' tree wall, 'B' building (cover: blocks walking and throws), '.' grass. Mirrored both ways.
const QUARTER = [
  '#############',
  '#............',
  '#............',
  '#..BB........',
  '#..B.........',
  '#.......B....',
  '#.......B....',
  '#............',
  '#.....BB.....',
];
export const LAYOUT = (() => {
  const top = QUARTER.map(r => r + [...r].reverse().join(''));
  return [...top, ...[...top].reverse()];
})();
export const W = COLS * T, H = ROWS * T, CX = W / 2, CY = H / 2;

export const blocked = (tx, ty) => tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS || LAYOUT[ty][tx] !== '.';
export function boxHit(x, y) {
  const h = WARS.BODY / 2;
  for (const [px, py] of [[x - h, y - h], [x + h, y - h], [x - h, y + h], [x + h, y + h]]) if (blocked(Math.floor(px / T), Math.floor(py / T))) return true;
  return false;
}
// move with sliding along walls
export function move(x, y, dx, dy) {
  let nx = x + dx, ny = y;
  if (boxHit(nx, ny)) nx = x;
  ny = y + dy;
  if (boxHit(nx, ny)) ny = y;
  return [nx, ny];
}
// can a throw from a reach b? (walks the line in 4 px steps)
export function sight(ax, ay, bx, by) {
  const d = Math.hypot(bx - ax, by - ay), n = Math.ceil(d / 4);
  for (let i = 1; i < n; i++) { const x = ax + (bx - ax) * i / n, y = ay + (by - ay) * i / n; if (blocked(Math.floor(x / T), Math.floor(y / T))) return false; }
  return true;
}
export const zoneR = ms => WARS.ZONE_R0 - (WARS.ZONE_R0 - WARS.ZONE_R1) * Math.min(1, Math.max(0, ms) / WARS.ZONE_MS);

// start spots: around the edge, spread out
export function spawns(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.4;
    let x = CX + Math.cos(a) * (W / 2 - 40), y = CY + Math.sin(a) * (H / 2 - 40);
    for (let k = 0; k < 40 && boxHit(x, y); k++) { x += (CX - x) * 0.1; y += (CY - y) * 0.1; }
    out.push([x, y]);
  }
  return out;
}
