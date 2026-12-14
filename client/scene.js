// The city scene (Phaser 3). Draws the Tiled map and every character; moves your own
// character at once and tells the server; smooths everyone else toward the server's positions.
import { TILE, SPEED, stepMove, parseMap, placeAt, findPath, feetHit, SKINS, KENNEY_SKINS } from '/lib/world.mjs';

const CHAR_COL = 23;          // first column of the Kenney characters in the urban sheet
const SHEET_COLS = 27;
const DIR = { down: 0, left: 1, right: 2, up: 3 };
// sheet column per facing: 0 faces left, 1 front, 2 back, 3 faces right
const FACE_COL = [1, 0, 3, 2];
export const frameOf = (skin, dir, step) => skin >= KENNEY_SKINS
  ? (skin - KENNEY_SKINS) * 12 + dir * 3 + step           // our sheet: row per person, 3 steps per facing
  : (skin * 3 + step) * SHEET_COLS + CHAR_COL + FACE_COL[dir];
export const skinTex = skin => (skin >= KENNEY_SKINS ? 'chars2' : 'chars');
const skinTall = skin => (skin >= KENNEY_SKINS ? 30 : 16);

export class CityScene extends Phaser.Scene {
  constructor() { super('city'); }

  init(data) {
    this.hooks = data.hooks;            // main.js callbacks
    this.mode = 'watch';                // 'watch' (landing) or 'play'
    this.views = new Map();             // sessionId -> view
    this.demos = new Map();             // 'demo:N' -> view (local only, never players)
    this.coins = new Map();             // coin id -> sprite (Bitcoin block shower)
    this.meId = null;
    this.input2 = { x: 0, y: 0 };       // joystick / keyboard vector
    this.path = null;
    this.lastSent = 0; this.sentMoving = false; this.lastPlace = null;
    this.pathTarget = null;
  }

  preload() {
    this.load.tilemapTiledJSON('city', '/maps/city.tmj');
    this.load.image('urban', '/assets/kenney/rpg-urban-pack/tilemap_packed.png');
    this.load.spritesheet('chars', '/assets/kenney/rpg-urban-pack/tilemap_packed.png', { frameWidth: 16, frameHeight: 16 });
    this.load.spritesheet('chars2', '/assets/art/chars-extra.png', { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('coin-sheet', '/assets/kenney/pixel-platformer/tilemap_packed.png', { frameWidth: 18, frameHeight: 18 });
    for (const s of ['click_002', 'select_001', 'open_001', 'close_001', 'confirmation_001', 'confirmation_002', 'error_002', 'pluck_001', 'tick_001', 'bong_001', 'maximize_001'])
      this.load.audio(s, `/assets/kenney/interface-sounds/${s}.ogg`);
  }

  create() {
    const map = this.make.tilemap({ key: 'city' });
    const ts = map.addTilesetImage('urban', 'urban', 16, 16, 0, 0);
    map.createLayer('ground', ts, 0, 0).setDepth(-10);
    map.createLayer('deco', ts, 0, 0).setDepth(-5);
    this.overLayer = map.createLayer('over', ts, 0, 0).setDepth(1e6);
    this.world = parseMap(this.cache.tilemap.get('city').data);
    this.cameras.main.setBounds(0, 0, this.world.pxW, this.world.pxH);
    this.cameras.main.setBackgroundColor('#0a0a1f');
    this.cameras.main.roundPixels = true;

    // dusk grade + lamp light, so the city sits in the navy / purple / electric blue palette
    if (this.renderer.type === Phaser.WEBGL) {
      const cm = this.cameras.main.postFX.addColorMatrix();
      const [b, k] = (new URLSearchParams(location.search).get('grade') || '0.56,0.32').split(',').map(Number);
      cm.set([0.95 * b, 0, 0.06 * b, 0, 0, 0, 0.86 * b, 0.05 * b, 0, 0, 0.05 * b + k * 0.15, 0.05 * b + k * 0.15, 1.08 * b, 0, 0, 0, 0, 0, 1, 0]);
      for (const o of this.world.objects.filter(o => o.type === 'lamp'))
        this.add.pointlight(o.x, o.y + 6, 0x8fd8ff, 34, 0.09, 0.06).setDepth(1e6 + 1);
      const f = this.world.objects.find(o => o.type === 'fountain');
      if (f) this.add.pointlight(f.x + 8, f.y, 0x36d6ff, 60, 0.07, 0.05).setDepth(-4);
    }
    this.fitZoom();
    this.scale.on('resize', () => this.fitZoom());

    // animations: walk = step1, idle, step2, idle
    for (let s = 0; s < SKINS; s++) for (const [name, d] of Object.entries(DIR)) {
      this.anims.create({ key: `w${s}${d}`, frames: [1, 0, 2, 0].map(st => ({ key: skinTex(s), frame: frameOf(s, d, st) })), frameRate: 8, repeat: -1 });
    }

    // keyboard
    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT', false);
    this.input.keyboard.disableGlobalCapture();

    // click / tap: a character opens its card, anywhere else walks there
    this.input.on('pointerdown', (ptr, over) => {
      if (this.mode !== 'play' || this.hooks.joyActive() || (ptr.event && ptr.event.target !== this.game.canvas)) return;
      if (over && over.length) return;
      const me = this.views.get(this.meId);
      if (!me) return;
      const path = findPath(this.world, me.x, me.y, ptr.worldX, ptr.worldY);
      if (path && path.length) { this.path = path; this.pathTarget = [ptr.worldX, ptr.worldY]; }
    });

    // landing: drift slowly over the plaza
    const spawn = this.world.objects.find(o => o.type === 'spawn');
    this.home = { x: spawn.x + 8, y: spawn.y - 40 };
    this.cameras.main.centerOn(this.home.x, this.home.y);
    this.hooks.ready(this);
  }

  fitZoom() {
    const dpr = this.hooks.dpr();
    const cssW = this.scale.width / dpr, cssH = this.scale.height / dpr;
    const base = cssW < 700 ? 2 : (cssH < 560 ? 2 : 3);
    let z = Math.max(1, Math.round(base * dpr));
    // never show past the map edge on a very wide screen
    while (this.scale.width / z > this.world.pxW || this.scale.height / z > this.world.pxH) z++;
    this.cameras.main.setZoom(z);
    this.zoomNow = z;
    for (const v of [...this.views.values(), ...this.demos.values()]) this.styleText(v);
    for (const t of (this.labels || new Map()).values()) t.setResolution(z);
  }

  styleText(v) {
    v.tag.setResolution(this.zoomNow);
    if (v.bubble) v.bubble.setResolution(this.zoomNow);
  }

  sfx(key, vol = 0.4) { try { if (this.sound.locked) return; this.sound.play(key, { volume: vol }); } catch (e) { /* no sound is fine */ } }

  // ── characters ──
  addPlayer(id, p) {
    if (this.views.has(id)) return;
    const v = this.makeView(id, p);
    this.views.set(id, v);
    if (p.nft) this.attachPortrait(v);
    return v;
  }

  makeView(id, p) {
    const spr = this.add.sprite(p.x, p.y, skinTex(p.skin), frameOf(p.skin, p.dir, 0)).setOrigin(0.5, 1);
    spr.setInteractive({ useHandCursor: true, pixelPerfect: false });
    spr.on('pointerdown', (ptr, lx, ly, ev) => { if (ptr.event && ptr.event.target !== this.game.canvas) return; ev.stopPropagation(); this.hooks.openCard(id); });
    const tag = this.add.text(p.x, p.y - skinTall(p.skin) - 1, p.name, {
      fontFamily: 'Pixelify Sans', fontSize: '7px', color: p.color || (id === this.meId ? '#36d6ff' : '#ffffff'),
      stroke: '#0a0a1f', strokeThickness: 2,
    }).setOrigin(0.5, 1).setDepth(1e6 + 10);
    const v = { id, p, spr, tag, bubble: null, bubbleUntil: 0, x: p.x, y: p.y, dir: p.dir, moving: false, portrait: null };
    this.styleText(v);
    return v;
  }

  // Demo walkers: real NFT pictures from open-licence collections, tagged DEMO, wandering the plaza.
  // They live only in this page: not in the room, not counted, not players.
  addDemos(list) {
    if (this.demos.size) return;
    const plaza = this.world.objects.find(o => o.type === 'place' && /Genesis/.test(o.name));
    const area = plaza ? { x: plaza.x, y: plaza.y, w: plaza.w, h: plaza.h } : { x: this.home.x - 150, y: this.home.y - 100, w: 300, h: 200 };
    this.demoArea = area;
    list.slice(0, 12).forEach((d, i) => {
      const at = this.randomSpot(area) || [this.home.x, this.home.y];
      const p = { name: 'DEMO · ' + d.name, nft: d.portrait, skin: i % 6, dir: 0, x: at[0], y: at[1], moving: false, color: '#c9c8ee', demo: d };
      const v = this.makeView('demo:' + i, p);
      v.wait = 500 + Math.random() * 3000; v.route = null;
      this.demos.set(v.id, v);
      this.attachPortrait(v);
    });
  }
  randomSpot(a) {
    for (let k = 0; k < 30; k++) {
      const x = a.x + 12 + Math.random() * (a.w - 24), y = a.y + 16 + Math.random() * (a.h - 24);
      if (!feetHit(this.world, x, y)) return [x, y];
    }
    return null;
  }
  wander(v, dt) {
    const p = v.p;
    if (!v.route) {
      v.wait -= dt * 1000; p.moving = false;
      if (v.wait <= 0) {
        const to = this.randomSpot(this.demoArea);
        v.route = to && findPath(this.world, p.x, p.y, to[0], to[1]);
        if (!v.route || !v.route.length) { v.route = null; v.wait = 1500; }
      }
      return;
    }
    const [tx, ty] = v.route[0];
    const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy), step = SPEED * 0.55 * dt;
    if (d <= step) { p.x = tx; p.y = ty; v.route.shift(); if (!v.route.length) { v.route = null; v.wait = 1500 + Math.random() * 5000; } }
    else { p.x += dx / d * step; p.y += dy / d * step; }
    p.moving = !!v.route;
    if (d > 0.01) p.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 2) : (dy < 0 ? 3 : 0);
  }

  // the holder's NFT picture, on top of the small pixel body
  attachPortrait(v) {
    const url = v.p.nft;
    if (!/^\/portraits\/[0-9a-f]{32}\.png$/.test(url)) return;
    const key = 'pt:' + url;
    const make = () => {
      if (!(this.views.get(v.id) === v || this.demos.get(v.id) === v) || v.portrait) return;
      v.portrait = this.add.image(v.x, v.y, key).setOrigin(0.5, 1).setDisplaySize(24, 24);
    };
    if (this.textures.exists(key)) return make();
    this.load.image(key, url);
    this.load.once('filecomplete-image-' + key, make);
    this.load.start();
  }

  removePlayer(id) {
    const v = this.views.get(id);
    if (!v) return;
    v.spr.destroy(); v.tag.destroy(); v.bubble?.destroy(); v.portrait?.destroy();
    this.views.delete(id);
  }

  clearPlayers() { for (const id of [...this.views.keys()]) this.removePlayer(id); }

  say(id, text) {
    const v = this.views.get(id);
    if (!v) return;
    v.bubble?.destroy();
    v.bubble = this.add.text(v.x, v.y - 26, text, {
      fontFamily: 'Pixelify Sans', fontSize: '7px', color: '#ecebff', backgroundColor: '#111131',
      padding: { x: 3, y: 2 }, wordWrap: { width: 96, useAdvancedWrap: true }, align: 'center',
    }).setOrigin(0.5, 1).setDepth(1e6 + 20);
    this.styleText(v);
    v.bubbleUntil = this.time.now + Math.min(9000, 3500 + text.length * 60);
  }

  // ── Bitcoin block coin shower (Kenney Pixel Platformer coin, CC0) ──
  showShower(m) {
    this.clearCoins();
    if (!this.anims.exists('coin-spin')) this.anims.create({ key: 'coin-spin', frames: [{ key: 'coin-sheet', frame: 151 }, { key: 'coin-sheet', frame: 152 }], frameRate: 5, repeat: -1 });
    for (const c of m.coins) {
      const s = this.add.sprite(c.x, c.y - 80, 'coin-sheet', 151).setOrigin(0.5, 1).setDisplaySize(12, 12).setDepth(c.y);
      s.play({ key: 'coin-spin', startFrame: Math.random() < 0.5 ? 0 : 1 });
      this.tweens.add({ targets: s, y: c.y, duration: 500 + Math.random() * 700, ease: 'Bounce.easeOut' });
      this.coins.set(c.id, s);
    }
    clearTimeout(this.coinTimer);
    this.coinTimer = setTimeout(() => this.clearCoins(), Math.max(0, m.until - Date.now()));
  }
  removeCoin(id) {
    const s = this.coins.get(id);
    if (!s) return;
    this.coins.delete(id);
    this.tweens.add({ targets: s, y: s.y - 14, alpha: 0, scaleX: s.scaleX * 1.6, scaleY: s.scaleY * 1.6, duration: 260, onComplete: () => s.destroy() });
  }
  clearCoins() { for (const s of (this.coins || new Map()).values()) s.destroy(); this.coins = new Map(); }

  // ── words in the world: Collection District plots and the Hall of Fame (text only) ──
  worldText(key, x, y, text, color) {
    this.labels ||= new Map();
    let t = this.labels.get(key);
    if (!t) { t = this.add.text(x, y, '', { fontFamily: 'Pixelify Sans', fontSize: '7px', align: 'center', stroke: '#0a0a1f', strokeThickness: 2, lineSpacing: 1 }).setOrigin(0.5).setDepth(1e6 + 5); this.labels.set(key, t); }
    t.setText(text).setColor(color || '#ecebff').setResolution(this.zoomNow || 1);
    return t;
  }
  setDistrict(plots) {
    const spots = this.world.objects.filter(o => o.type === 'faction');
    plots.slice(0, spots.length).forEach((p, i) => {
      const o = spots[i];
      this.worldText('plot' + i, o.x + o.w / 2, o.y + o.h / 2, `${p.name}\n${p.holders} holder${p.holders === 1 ? '' : 's'} · ${p.inCity} here`, p.color);
    });
  }
  setHall(lines) {
    const o = this.world.objects.find(o => o.type === 'place' && o.name === 'Hall of Fame');
    if (o) this.worldText('hall', o.x + o.w / 2, o.y + o.h / 2, lines, '#ffcf5a');
  }

  snap(x, y) {
    const v = this.views.get(this.meId);
    if (!v) return;
    v.x = x; v.y = y; this.path = null;
  }

  setMode(mode, meId) {
    this.mode = mode; this.meId = meId || null; this.path = null;
    if (mode === 'watch') this.cameras.main.stopFollow();
  }

  follow() {
    const v = this.views.get(this.meId);
    if (!v) return;
    v.tag.setColor('#36d6ff');
    this.cameras.main.startFollow(v.spr, true, 0.15, 0.15);
  }

  // ── per frame ──
  update(time, delta) {
    const dt = Math.min(delta, 250) / 1000;
    const me = this.views.get(this.meId);

    if (this.mode === 'play' && me) {
      let vx = this.input2.x, vy = this.input2.y;
      const k = this.keys;
      const typing = this.hooks.typing();
      if (!typing) {
        if (k.A.isDown || k.LEFT.isDown) vx -= 1;
        if (k.D.isDown || k.RIGHT.isDown) vx += 1;
        if (k.W.isDown || k.UP.isDown) vy -= 1;
        if (k.S.isDown || k.DOWN.isDown) vy += 1;
      }
      if (vx || vy) this.path = null;
      else if (this.path && this.path.length) {
        const [tx, ty] = this.path[0];
        const dx = tx - me.x, dy = ty - me.y, d = Math.hypot(dx, dy);
        if (d < 2) { this.path.shift(); }
        else { vx = dx / d; vy = dy / d; }
        if (!this.path.length) this.path = null;
      }
      const len = Math.hypot(vx, vy);
      let moving = false;
      if (len > 0.15) {
        const s = Math.min(1, len) / len;
        vx *= s; vy *= s;
        const [nx, ny] = stepMove(this.world, me.x, me.y, vx * SPEED * dt, vy * SPEED * dt);
        moving = nx !== me.x || ny !== me.y;
        me.x = nx; me.y = ny;
        me.dir = Math.abs(vx) > Math.abs(vy) ? (vx < 0 ? 1 : 2) : (vy < 0 ? 3 : 0);
        if (!moving && this.path) this.path = null;
      }
      me.moving = moving;
      if ((moving && time - this.lastSent > 66) || (!moving && this.sentMoving)) {
        this.hooks.sendMove({ x: Math.round(me.x * 10) / 10, y: Math.round(me.y * 10) / 10, dir: me.dir, moving });
        this.lastSent = time; this.sentMoving = moving;
      }
      // standing at a door opens what is inside (once per visit)
      const door = this.world.objects.find(o => o.type === 'door' && Math.abs(me.x - o.x) < 14 && Math.abs(me.y - o.y) < 12);
      if (door && door !== this.atDoor) { this.atDoor = door; this.path = null; this.hooks.door?.(door.name); }
      else if (!door && this.atDoor && Math.hypot(me.x - this.atDoor.x, me.y - this.atDoor.y) > 28) this.atDoor = null;
      const place = placeAt(this.world, me.x, me.y);
      if (place !== this.lastPlace) { this.lastPlace = place; this.hooks.place(place); }
      this.hooks.tick?.(me, time);
    } else if (this.mode === 'watch') {
      const t = time / 1000;
      // the intro card covers the lower part of the screen: keep the fountain in the part above it
      const cam = this.cameras.main, viewH = cam.height / cam.zoom, tall = cam.height > cam.width;
      const f = this.world.objects.find(o => o.type === 'fountain');
      const cy = f.y + (tall ? viewH * 0.22 : viewH * 0.08);
      cam.centerOn(f.x + 8 + Math.sin(t * 0.07) * (tall ? 40 : 90), cy + Math.sin(t * 0.05) * 20);
    }

    for (const v of this.demos.values()) this.wander(v, dt);
    for (const v of [...this.views.values(), ...this.demos.values()]) {
      if (v.id !== this.meId || this.mode !== 'play') {
        // smooth toward the server's position
        const dx = v.p.x - v.x, dy = v.p.y - v.y;
        if (Math.abs(dx) > 48 || Math.abs(dy) > 48) { v.x = v.p.x; v.y = v.p.y; }
        else { const a = Math.min(1, dt * 12); v.x += dx * a; v.y += dy * a; }
        v.dir = v.p.dir; v.moving = v.p.moving || Math.hypot(dx, dy) > 1.5;
      }
      const rx = Math.round(v.x), ry = Math.round(v.y);
      v.spr.setPosition(rx, ry).setDepth(ry);
      const key = `w${v.p.skin}${v.dir}`;
      if (v.moving) { if (v.spr.anims.currentAnim?.key !== key || !v.spr.anims.isPlaying) v.spr.play(key); }
      else { v.spr.stop(); if (v.spr.texture.key !== skinTex(v.p.skin)) v.spr.setTexture(skinTex(v.p.skin)); v.spr.setFrame(frameOf(v.p.skin, v.dir, 0)); }
      const headY = v.portrait ? ry - 31 : ry - skinTall(v.p.skin);
      if (v.portrait) {
        v.portrait.setPosition(rx, ry - 6 + (v.moving ? Math.round(Math.sin(time / 70)) : 0)).setDepth(ry + 0.5);
        if (v.dir === 1) v.portrait.setFlipX(true); else if (v.dir === 2) v.portrait.setFlipX(false);
      }
      v.tag.setPosition(rx, headY);
      if (v.bubble) {
        v.bubble.setPosition(rx, headY - 9);
        if (time > v.bubbleUntil) { v.bubble.destroy(); v.bubble = null; }
      }
    }
  }
}
