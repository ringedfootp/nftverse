// Builds maps/city.tmj (a Tiled JSON map) from the Kenney RPG Urban Pack tiles.
//   node tools/build_map.mjs
// The map is level design: it places Kenney's own tiles on a grid. Nothing is drawn.
// Layers: ground, deco (under players), over (drawn above players: roofs, tree tops),
// collide (any tile = blocked), and an object layer with places, doors, spawn and lamps.
// Tiled can open the result for hand edits; re-running this script overwrites them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = 60, H = 44, T = 16;
const layers = { ground: new Array(W * H).fill(0), deco: new Array(W * H).fill(0), over: new Array(W * H).fill(0), collide: new Array(W * H).fill(0) };
const objects = [];
const put = (layer, x, y, idx) => { if (x >= 0 && y >= 0 && x < W && y < H) layers[layer][y * W + x] = idx + 1; };
const block = (x, y, w = 1, h = 1) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put('collide', x + i, y + j, 36); };
const fill = (layer, x, y, w, h, idx) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(layer, x + i, y + j, idx); };
function nine(layer, x, y, w, h, s) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const top = j === 0, bot = j === h - 1, left = i === 0, right = i === w - 1;
    const k = top ? (left ? 'tl' : right ? 'tr' : 't') : bot ? (left ? 'bl' : right ? 'br' : 'b') : (left ? 'l' : right ? 'r' : 'c');
    put(layer, x + i, y + j, s[k]);
  }
}
const set9 = a => ({ tl: a[0], t: a[1], tr: a[2], l: a[3], c: a[4], r: a[5], bl: a[6], b: a[7], br: a[8] });
const GRASS = set9([0, 1, 2, 27, 28, 29, 54, 55, 56]);
const STONE = set9([8, 9, 10, 35, 36, 37, 62, 63, 64]);
const PLAZA = set9([81, 82, 83, 108, 109, 110, 135, 136, 137]);
const ROOF = set9([89, 90, 91, 116, 117, 118, 143, 144, 145]);
const ROOF2 = set9([81, 82, 83, 108, 109, 110, 135, 136, 137]);
const WATER = set9([170, 171, 172, 197, 198, 199, 224, 225, 226]);
const ASPHALT = 460, DASH_H = 433, LINE_V = 462;

// ── props (index = Kenney tile number) ──
const tree = (x, y, kind = 'green') => { const [top, base] = kind === 'orange' ? [313, 340] : [232, 259]; put('over', x, y - 1, top); put('deco', x, y, base); block(x, y); };
const smallTree = (x, y, kind = 'green') => { put('deco', x, y, kind === 'orange' ? 341 : 260); block(x, y); };
const potTree = (x, y) => { put('over', x, y - 1, 232); put('deco', x, y, 286); block(x, y); };
const lamp = (x, y) => { put('over', x, y - 1, 165); put('deco', x, y, 192); block(x, y); objects.push({ type: 'lamp', x: x * T + 8, y: (y - 1) * T + 4 }); };
const bench = (x, y) => { put('deco', x, y, 270); block(x, y); };
const prop = (x, y, idx, solid = true) => { put('deco', x, y, idx); if (solid) block(x, y); };

// a building: flat roof (drawn over players) and a brick front with a door.
function building(name, x, y, w, roofH, wallH, opts = {}) {
  const roof = opts.roof || ROOF;
  nine('over', x, y, w, roofH, roof);
  const brick = opts.brick === 'orange' ? { tl: 124, t: 125, tr: 130, l: 151, c: 153, r: 157, bl: 205, b: 207, br: 211 } : { tl: 16, t: 18, tr: 22, l: 43, c: 45, r: 49, bl: 97, b: 99, br: 103 };
  nine('deco', x, y + roofH, w, wallH, brick);
  block(x, y, w, roofH + wallH);
  const doorX = x + Math.floor(w / 2);
  const doorY = y + roofH + wallH - 1;
  put('over', doorX, doorY, 311);
  // windows along the front, skipping the door
  for (let i = 1; i < w - 1; i++) if (Math.abs(x + i - doorX) > 1) put('over', x + i, y + roofH + (wallH > 2 ? 1 : 0), 362);
  objects.push({ type: 'door', name, x: doorX * T + 8, y: (doorY + 1) * T + 6, w: 32, h: 20 });
  objects.push({ type: 'place', name, x: x * T, y: y * T, w: w * T, h: (roofH + wallH) * T });
}

// ── ground: sidewalk everywhere, then roads ──
fill('ground', 0, 0, W, H, 36);
// roads: one across (rows 29-31), one down (cols 39-41)
fill('ground', 0, 29, W, 3, ASPHALT); for (let i = 0; i < W; i += 2) put('ground', i, 30, DASH_H);
fill('ground', 39, 0, 3, H, ASPHALT); for (let j = 0; j < H; j += 2) put('ground', 40, j, LINE_V);
fill('ground', 39, 29, 3, 3, ASPHALT);
// crosswalks
for (let j = 29; j <= 31; j++) { put('ground', 26, j, 434); put('ground', 27, j, 434); put('ground', 28, j, 434); }
for (let i = 39; i <= 41; i++) { put('ground', i, 20, 405); put('ground', i, 21, 405); }
objects.push({ type: 'road', x: 0, y: 29 * T, w: W * T, h: 3 * T });
objects.push({ type: 'road', x: 39 * T, y: 0, w: 3 * T, h: H * T });

// ── Genesis Plaza (centre) ──
nine('ground', 15, 12, 22, 15, PLAZA);
nine('ground', 23, 16, 6, 5, WATER); block(23, 16, 6, 5);   // the fountain
prop(25, 18, 200, true); prop(26, 18, 201, true);
objects.push({ type: 'place', name: 'Genesis Plaza', x: 15 * T, y: 12 * T, w: 22 * T, h: 15 * T });
objects.push({ type: 'spawn', name: 'plaza', x: 26 * T, y: 23 * T });
objects.push({ type: 'fountain', x: 26 * T, y: 18 * T + 8 });
for (const [x, y] of [[17, 14], [34, 14], [17, 24], [34, 24]]) lamp(x, y);
for (const [x, y] of [[20, 14], [31, 14], [20, 25], [31, 25]]) bench(x, y);
for (const [x, y] of [[16, 13], [35, 13], [16, 25], [35, 25]]) potTree(x, y);
prop(22, 23, 303); prop(29, 23, 304); prop(22, 15, 330); prop(29, 15, 331);

// ── The Arcade (top left) and NFT Gallery (top right) ──
building('The Arcade', 5, 2, 12, 3, 3, { brick: 'red' });
building('NFT Gallery', 44, 2, 12, 3, 3, { brick: 'orange', roof: ROOF2 });
nine('ground', 4, 8, 14, 3, STONE); nine('ground', 43, 8, 14, 3, STONE);
lamp(4, 9); lamp(17, 9); lamp(43, 9); lamp(56, 9);
prop(7, 9, 251); prop(14, 9, 278); prop(46, 9, 305); prop(53, 9, 306);

// ── Collection District (right, below the gallery): ten faction squares ──
objects.push({ type: 'place', name: 'Collection District', x: 43 * T, y: 13 * T, w: 15 * T, h: 15 * T });
let f = 0;
for (let row = 0; row < 5; row++) for (let col = 0; col < 2; col++) {
  const x = 44 + col * 7, y = 13 + row * 3;
  if (y + 2 > 28) continue;
  nine('ground', x, y, 6, 3 - (row === 4 ? 0 : 0), STONE);
  put('over', x + 1, y, 166); put('deco', x + 1, y + 1, 193); block(x + 1, y + 1);
  objects.push({ type: 'faction', slot: f++, x: x * T, y: y * T, w: 6 * T, h: 3 * T, bannerX: (x + 1) * T + 8, bannerY: y * T + 8 });
}

// ── park (left) ──
nine('ground', 2, 13, 11, 14, GRASS);
objects.push({ type: 'place', name: 'Park', x: 2 * T, y: 13 * T, w: 11 * T, h: 14 * T });
for (const [x, y, k] of [[3, 15, 'green'], [6, 14, 'orange'], [10, 15, 'green'], [4, 19, 'orange'], [9, 20, 'green'], [3, 24, 'green'], [7, 25, 'orange'], [11, 24, 'green']]) tree(x, y, k);
for (const [x, y] of [[6, 18], [8, 23]]) bench(x, y);
smallTree(12, 18); smallTree(2, 21, 'orange');

// ── The Arena (bottom) ──
building('The Arena', 18, 33, 16, 3, 3, { brick: 'red', roof: ROOF2 });
nine('ground', 17, 39, 18, 3, STONE);
lamp(17, 40); lamp(34, 40);
for (let i = 2; i < 15; i++) { put('deco', i, 34, 356); block(i, 34); }
objects.push({ type: 'place', name: 'Hall of Fame', x: 2 * T, y: 35 * T, w: 13 * T, h: 6 * T });
for (const [x, y] of [[4, 38], [8, 37], [12, 38]]) tree(x, y, 'green');
// south-east lot
nine('ground', 44, 33, 13, 8, GRASS);
for (const [x, y, k] of [[46, 35, 'orange'], [50, 36, 'green'], [54, 35, 'orange'], [48, 39, 'green'], [53, 39, 'green']]) tree(x, y, k);

// ── edges: hedges along the top and street furniture ──
for (let i = 0; i < W; i++) if (i < 39 || i > 41) { if (!(i >= 5 && i <= 16) && !(i >= 44 && i <= 55)) { put('deco', i, 0, 330); block(i, 0); } }
for (let j = 0; j < H; j++) { block(-1 + 0, j); }
block(0, 0, 1, H); block(W - 1, 0, 1, H); block(0, H - 1, W, 1);
for (let i = 1; i < W - 1; i++) if (i < 39 || i > 41) put('deco', i, H - 1, 330);
for (let j = 1; j < H - 1; j++) if (j < 29 || j > 31) { put('deco', 0, j, 330); put('deco', W - 1, j, 330); }
// parked cars on the street edge (decor, solid)
for (const [x, y, a, b] of [[6, 29, -1, 422], [13, 31, -1, 425], [33, 29, 426, 453], [50, 31, -1, 422]]) { if (a >= 0) put('deco', x, y, a); put('deco', x, y + (a >= 0 ? 1 : 0), b); block(x, y, 1, a >= 0 ? 2 : 1); }
// traffic lights at the crossing
prop(38, 28, 409); prop(42, 32, 410);

// keep the plaza spawn clear
const sp = objects.find(o => o.type === 'spawn');
for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) layers.collide[(sp.y / T + j) * W + sp.x / T + i] = 0;

const tmj = {
  type: 'map', version: '1.10', tiledversion: '1.11.0', orientation: 'orthogonal', renderorder: 'right-down', infinite: false,
  width: W, height: H, tilewidth: T, tileheight: T, nextlayerid: 6, nextobjectid: objects.length + 1,
  properties: [{ name: 'source', type: 'string', value: 'generated by tools/build_map.mjs from the Kenney RPG Urban Pack (CC0)' }],
  tilesets: [{ firstgid: 1, name: 'urban', image: '../assets/kenney/rpg-urban-pack/tilemap_packed.png', imagewidth: 432, imageheight: 288, tilewidth: 16, tileheight: 16, tilecount: 486, columns: 27, margin: 0, spacing: 0 }],
  layers: [
    ...['ground', 'deco', 'over', 'collide'].map((name, i) => ({ id: i + 1, name, type: 'tilelayer', width: W, height: H, x: 0, y: 0, opacity: 1, visible: name !== 'collide', data: layers[name] })),
    { id: 5, name: 'objects', type: 'objectgroup', x: 0, y: 0, opacity: 1, visible: true, draworder: 'topdown', objects: objects.map((o, i) => ({ id: i + 1, name: o.name || '', type: o.type, x: o.x, y: o.y, width: o.w || 0, height: o.h || 0, rotation: 0, visible: true, point: !o.w, properties: Object.entries(o).filter(([k]) => !['name', 'type', 'x', 'y', 'w', 'h'].includes(k)).map(([k, v]) => ({ name: k, type: typeof v === 'number' ? 'float' : 'string', value: v })) })) },
  ],
};
fs.mkdirSync(path.join(ROOT, 'maps'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'maps', 'city.tmj'), JSON.stringify(tmj));
console.log(`maps/city.tmj ${W}x${H}, ${objects.length} objects, ${layers.collide.filter(Boolean).length} blocked tiles`);
