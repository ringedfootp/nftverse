// JPEG Run, the race screen (Phaser 3). The course comes from the room's seed and the same rules
// file the server uses (lib/run.mjs). Your own runner is simulated here a tick at a time so a jump
// is instant; whenever the server's copy of you disagrees, this page takes the server's state and
// re-runs its own presses from there. Everyone else is drawn where the server says, smoothed.
// Art: Kenney Pixel Platformer (CC0) tiles, characters and backdrops. Nothing is drawn in code.
import { RUN, makeCourse, newRunner, step, groundTop } from '/lib/run.mjs';

const T = RUN.T;
const TICK_MS = 1000 / RUN.TICK;
const SKIN_FRAMES = [[0, 1], [2, 3], [4, 5], [6, 7], [9, 10]];
const FIELDS = ['x', 'y', 'vy', 'safeX', 'ground', 'jumps', 'coyote', 'buf', 'stun', 'immune', 'frozen', 'held', 'fin'];
const TILE = { grassL: 1, grass: 2, grassR: 3, grassOne: 0, dirt: 122, dirtL: 120, dirtR: 123, crate: 26, spike: 68, flagA: 111, flagB: 112, sign: 85 };

export class RunScene extends Phaser.Scene {
  constructor() { super('run'); }

  init(data) {
    this.room = data.room; this.hooks = data.hooks;
    this.views = new Map(); this.me = null;
    this.local = null; this.lt = 0; this.hist = new Map(); this.log = [];
    this.held = 0; this.serverTick = 0; this.serverAt = 0; this.lastPhase = '';
  }

  preload() {
    this.load.image('pp-tiles', '/assets/kenney/pixel-platformer/tilemap_packed.png');
    this.load.spritesheet('pp-tile', '/assets/kenney/pixel-platformer/tilemap_packed.png', { frameWidth: 18, frameHeight: 18 });
    this.load.spritesheet('pp-chars', '/assets/kenney/pixel-platformer/tilemap-characters_packed.png', { frameWidth: 24, frameHeight: 24 });
    this.load.spritesheet('pp-bg', '/assets/kenney/pixel-platformer/tilemap-backgrounds_packed.png', { frameWidth: 24, frameHeight: 24 });
    for (const s of ['pluck_001', 'error_002', 'confirmation_002', 'tick_001', 'maximize_001', 'drop_001'])
      if (!this.cache.audio.exists(s)) this.load.audio(s, `/assets/kenney/interface-sounds/${s}.ogg`);
  }

  create() {
    const course = this.course = makeCourse(this.room.state.seed);
    const W = course.cols.length, H = RUN.ROWS;

    // backdrop: one 4-tile-wide strip of Kenney's sky / hills / ground, repeated, slow parallax
    if (!this.textures.exists('pp-strip')) {
      const src = this.textures.get('pp-bg').getSourceImage();
      const ct = this.textures.createCanvas('pp-strip', 96, 72);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) ct.context.drawImage(src, c * 24, r * 24, 24, 24, c * 24, r * 24, 24, 24);
      ct.refresh();
    }
    // backdrop: hills strip just above the ground line, plain sky above it, both follow the camera
    this.bgScale = 2;
    this.bg = this.add.tileSprite(0, 0, 10, 72 * this.bgScale, 'pp-strip').setOrigin(0, 1).setDepth(-20);
    this.bg.tileScaleX = this.bg.tileScaleY = this.bgScale;
    this.sky = this.add.tileSprite(0, 0, 10, 10, 'pp-bg', 0).setOrigin(0, 1).setDepth(-21);
    this.groundY = RUN.BASE * T;

    // course tiles (the race uses the top ten rows; more dirt below fills the screen)
    const DEEP = 30;
    const data = Array.from({ length: DEEP }, () => new Array(W).fill(-1));
    for (let c = 0; c < W; c++) {
      const h = course.cols[c];
      if (!h) continue;
      const top = RUN.BASE - (h - 1);
      const left = (course.cols[c - 1] ?? h) < h, right = (course.cols[c + 1] ?? h) < h;
      data[top][c] = left && right ? TILE.grassOne : left ? TILE.grassL : right ? TILE.grassR : TILE.grass;
      for (let r = top + 1; r < DEEP; r++) data[r][c] = left ? TILE.dirtL : right ? TILE.dirtR : TILE.dirt;
    }
    for (const hz of course.hazards) {
      const top = RUN.BASE - (course.cols[hz.c0] - 1);
      for (let c = hz.c0; c <= hz.c1; c++) {
        if (hz.kind === 'spike') data[top - 1][c] = TILE.spike;
        else { data[top - 1][c] = TILE.crate; if (hz.kind === 'crate2') data[top - 2][c] = TILE.crate; }
      }
    }
    const fc = Math.floor(course.finishX / T);
    const ftop = RUN.BASE - (course.cols[fc] - 1);
    data[ftop - 1][2] = TILE.sign;
    const map = this.make.tilemap({ data, tileWidth: T, tileHeight: T });
    const ts = map.addTilesetImage('pp-tiles', 'pp-tiles', T, T, 0, 0);
    map.createLayer(0, ts, 0, 0).setDepth(-5);
    this.flag = this.add.sprite(fc * T + T / 2, ftop * T, 'pp-tile', TILE.flagA).setOrigin(0.5, 1).setDepth(-4);
    this.anims.create({ key: 'flag', frames: [{ key: 'pp-tile', frame: TILE.flagA }, { key: 'pp-tile', frame: TILE.flagB }], frameRate: 4, repeat: -1 });
    this.flag.play('flag');

    const cam = this.cameras.main;
    cam.setBounds(0, -2000, W * T, 2000 + DEEP * T);
    cam.setBackgroundColor('#0a0a1f');
    cam.roundPixels = true;
    if (this.renderer.type === Phaser.WEBGL) {
      const cm = cam.postFX.addColorMatrix();
      const b = 0.62, k = 0.32;
      cm.set([0.95 * b, 0, 0.06 * b, 0, 0, 0, 0.86 * b, 0.05 * b, 0, 0, 0.05 * b + k * 0.15, 0.05 * b + k * 0.15, 1.08 * b, 0, 0, 0, 0, 0, 1, 0]);
    }
    this.fitZoom();
    this.scale.on('resize', this.fitZoom, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.fitZoom, this));

    const cb = Colyseus.getStateCallbacks(this.room);
    cb(this.room.state).runners.onAdd((r, id) => this.addRunner(id, r));
    cb(this.room.state).runners.onRemove((r, id) => this.removeRunner(id));
    this.room.onStateChange(st => { if (st.tick !== this.serverTick) { this.serverTick = st.tick; this.serverAt = performance.now(); } this.reconcile(); });
    this.hooks.ready(this);
  }

  fitZoom() {
    const dpr = this.hooks.dpr();
    const cssW = this.scale.width / dpr;
    const view = cssW < 700 ? 300 : 470;             // world pixels across: enough to see what is coming
    let z = Math.max(1, Math.round(this.scale.width / view));
    while (z > 1 && RUN.ROWS * T * z > this.scale.height * 0.9) z--;
    this.cameras.main.setZoom(z);
    this.zoomNow = z;
    const vw = this.scale.width / z + 4, vh = this.scale.height / z;
    this.bg.setSize(vw, 72 * this.bgScale);
    this.sky.setSize(vw, Math.max(24, vh));
    for (const v of this.views.values()) v.tag.setResolution(z);
  }

  addRunner(id, r) {
    if (this.views.has(id)) return;
    const mine = id === this.room.sessionId;
    const frames = SKIN_FRAMES[r.skin % SKIN_FRAMES.length];
    const spr = this.add.sprite(r.x, r.y, 'pp-chars', frames[0]).setOrigin(0.5, 1).setDepth(mine ? 10 : 5);
    if (!mine) spr.setAlpha(0.7);
    const tag = this.add.text(r.x, r.y - 26, r.name, { fontFamily: 'Pixelify Sans', fontSize: '7px', color: mine ? '#36d6ff' : (r.color || '#ffffff'), stroke: '#0a0a1f', strokeThickness: 2 }).setOrigin(0.5, 1).setDepth(20).setResolution(this.zoomNow || 1);
    const v = { id, r, spr, tag, frames, x: r.x, y: r.y, portrait: null, mine };
    this.views.set(id, v);
    if (/^\/portraits\/[0-9a-f]{32}\.png$/.test(r.nft)) {
      const key = 'pt:' + r.nft;
      const make = () => { if (this.views.get(id) === v && !v.portrait) v.portrait = this.add.image(v.x, v.y, key).setOrigin(0.5, 1).setDisplaySize(16, 16).setDepth(mine ? 11 : 6).setAlpha(mine ? 1 : 0.8); };
      if (this.textures.exists(key)) make(); else { this.load.image(key, r.nft); this.load.once('filecomplete-image-' + key, make); this.load.start(); }
    }
    if (mine) this.me = v;
  }

  removeRunner(id) { const v = this.views.get(id); if (!v) return; v.spr.destroy(); v.tag.destroy(); v.portrait?.destroy(); this.views.delete(id); }

  // jump held / let go (keyboard, touch, mouse); stamped with the tick it applies to
  setHeld(h) {
    h = h ? 1 : 0;
    if (h === this.held) return;
    this.held = h;
    if (this.room.state.phase !== 'race' || !this.local || this.local.fin) return;
    const k = this.lt + 1;
    this.log.push([k, h]);
    this.room.send('j', { h, t: k });
  }

  heldAt(tk) { let h = 0; for (const [k, v] of this.log) { if (k <= tk) h = v; else break; } return h; }

  // the server's copy of me at its tick vs mine at that tick: if they differ, take the server's
  reconcile() {
    if (!this.local || !this.me) return;
    const r = this.room.state.runners.get(this.room.sessionId);
    const st = this.room.state.tick;
    const mine = this.hist.get(st);
    if (!r || !mine) return;
    if (Math.abs(mine.x - r.x) < 1.5 && Math.abs(mine.y - r.y) < 1.5 && mine.frozen === r.frozen && mine.stun === r.stun) return;
    const s = {}; for (const f of FIELDS) s[f] = r[f];
    this.hist.set(st, { ...s });
    for (let tk = st + 1; tk <= this.lt; tk++) { step(this.course, s, this.heldAt(tk), tk); this.hist.set(tk, { ...s }); }
    this.local = s;
  }

  update(time, delta) {
    const st = this.room.state;
    if (st.phase !== this.lastPhase) { this.lastPhase = st.phase; this.hooks.phase(st.phase); }
    if (st.phase === 'race' && !this.local) { this.local = newRunner(0); this.lt = 0; this.hist.set(0, { ...this.local }); this.log = this.held ? [[1, 1]] : []; if (this.held) this.room.send('j', { h: 1, t: 1 }); }

    // my runner: step it up to where the server's clock is now
    if (this.local && st.phase === 'race') {
      const est = Math.min(RUN.LIMIT * RUN.TICK, this.serverTick + Math.floor((performance.now() - this.serverAt) / TICK_MS) + 1);
      let n = 0;
      while (this.lt < est && n++ < 12) {
        this.lt++;
        const before = { stun: this.local.stun, frozen: this.local.frozen, ground: this.local.ground, jumps: this.local.jumps };
        step(this.course, this.local, this.heldAt(this.lt), this.lt);
        this.hist.set(this.lt, { ...this.local }); this.hist.delete(this.lt - 90);
        if (this.local.jumps > before.jumps) this.hooks.sfx('pluck_001', 0.25);
        if (this.local.stun > before.stun) this.hooks.sfx('error_002', 0.3);
        if (this.local.frozen > before.frozen) this.hooks.sfx('drop_001', 0.35);
        if (this.local.fin) { this.hooks.sfx('confirmation_002', 0.4); break; }
      }
    }

    const dt = Math.min(delta, 250) / 1000;
    for (const v of this.views.values()) {
      const r = v.r;
      let x, y, running, stun, frozen;
      if (v.mine && this.local) { x = this.local.x; y = this.local.y; running = this.local.ground && !this.local.fin; stun = this.local.stun; frozen = this.local.frozen; }
      else {
        if (Math.abs(r.x - v.x) > 60) { v.x = r.x; v.y = r.y; }
        const a = Math.min(1, dt * 15); v.x += (r.x - v.x) * a; v.y += (r.y - v.y) * a;
        x = v.x; y = v.y; running = r.ground && !r.fin && st.phase === 'race'; stun = r.stun; frozen = r.frozen;
      }
      if (st.phase !== 'race' && !(v.mine && this.local)) running = false;
      const rx = Math.round(x), ry = Math.round(y);
      v.spr.setPosition(rx, ry).setVisible(!frozen || Math.floor(time / 100) % 2 === 0);
      v.spr.setFrame(v.frames[running ? Math.floor(time / (stun ? 160 : 90)) % 2 : (y < groundTop(this.course, Math.floor(x / T)) - 1 ? 1 : 0)]);
      v.spr.setAngle(stun ? Math.sin(time / 40) * 8 : 0);
      const top = ry - 22;
      if (v.portrait) { v.portrait.setPosition(rx, top + 6).setVisible(v.spr.visible); }
      v.tag.setPosition(rx, (v.portrait ? top - 10 : top));
    }
    // camera: you sit a third of the way across, the ground line about two thirds down
    const cam = this.cameras.main, vw = cam.width / cam.zoom, vh = cam.height / cam.zoom;
    const mx = this.me ? (this.local ? this.local.x : this.me.x) : 3 * T;
    const tall = cam.height > cam.width;
    cam.setScroll(Math.round(Math.max(0, mx - vw * (tall ? 0.22 : 0.3)) - (cam.width - vw) / 2), Math.round(this.groundY - vh * (tall ? 0.56 : 0.64) - (cam.height - vh) / 2));
    const left = cam.worldView.x - 2;
    this.bg.setPosition(left, this.groundY + 36);
    this.sky.setPosition(left, this.groundY + 36 - 72 * this.bgScale + 2);
    this.bg.tilePositionX = (left * 0.75) / this.bgScale;
    this.hooks.tick?.(this);
  }

  // what the HUD shows
  status() {
    const st = this.room.state;
    if (!st || !st.runners) return null;   // the room's first update has not arrived yet (a slow connection)
    const mine = this.local || st.runners.get(this.room.sessionId);
    const list = [...st.runners.values()];
    const myX = mine ? mine.x : 0;
    const ahead = list.filter(r => r !== st.runners.get(this.room.sessionId) && (r.fin ? 1 : 0) * 1e6 + r.x > ((mine?.fin ? 1 : 0) * 1e6 + myX)).length;
    return {
      phase: st.phase, mode: st.mode, racers: list.length, place: ahead + 1,
      secs: this.lt / RUN.TICK, progress: Math.min(1, myX / this.course.finishX), fin: mine?.fin || 0,
      lobbyLeft: Math.max(0, Math.ceil((st.lobbyEnds - this.hooks.serverNow()) / 1000)),
      countLeft: Math.max(0, Math.ceil((st.startAt - this.hooks.serverNow()) / 1000)),
    };
  }
}
