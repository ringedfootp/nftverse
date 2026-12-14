// JPEG Wars, the arena screen (Phaser 3). The server moves everyone and decides every hit; this
// page moves your own fighter at once from your stick and eases it to the server's position.
// Art: Kenney Tiny Battle (CC0): grass, trees, buildings and the soldiers in team colours. A
// holder's NFT picture rides above their soldier and is what they throw. The ring is shown by
// tinting the tiles outside it, not by drawing.
import { WARS, LAYOUT, W, H, CX, CY, move } from '/lib/wars.mjs';

const T = WARS.T;
const SOLDIER = [[106, 107], [124, 125], [142, 143], [160, 161], [178, 179]];   // grey, green, blue, red, orange
const TREE = 94, BUILDINGS = [8, 9, 10, 26], GRASS = [0, 0, 0, 0, 0, 0, 1, 2], HEART = 195, JPEG = 191;

export class WarsScene extends Phaser.Scene {
  constructor() { super('wars'); }

  init(data) {
    this.room = data.room; this.hooks = data.hooks;
    this.views = new Map(); this.shots = new Map(); this.me = null;
    this.local = null; this.sent = { x: 0, y: 0, at: 0 }; this.dashUntil = 0; this.dashAt = 0; this.lastPhase = '';
  }

  preload() {
    this.load.image('tb-tiles', '/assets/kenney/tiny-battle/tilemap_packed.png');
    this.load.spritesheet('tb', '/assets/kenney/tiny-battle/tilemap_packed.png', { frameWidth: 16, frameHeight: 16 });
    for (const s of ['bong_001', 'click_002', 'glass_001', 'pluck_001', 'error_002', 'confirmation_002', 'tick_001', 'maximize_001', 'drop_001', 'select_001'])
      if (!this.cache.audio.exists(s)) this.load.audio(s, `/assets/kenney/interface-sounds/${s}.ogg`);
  }

  create() {
    // ground and cover, from the shared layout
    const hash = (x, y) => ((x * 73856093) ^ (y * 19349663)) >>> 0;
    const ground = LAYOUT.map((row, y) => [...row].map((_, x) => GRASS[hash(x, y) % GRASS.length]));
    const cover = LAYOUT.map((row, y) => [...row].map((ch, x) => ch === '#' ? TREE : ch === 'B' ? BUILDINGS[hash(x, y) % BUILDINGS.length] : -1));
    const m1 = this.make.tilemap({ data: ground, tileWidth: T, tileHeight: T });
    this.groundLayer = m1.createLayer(0, m1.addTilesetImage('tb-tiles', 'tb-tiles', T, T, 0, 0), 0, 0).setDepth(-10);
    const m2 = this.make.tilemap({ data: cover, tileWidth: T, tileHeight: T });
    this.coverLayer = m2.createLayer(0, m2.addTilesetImage('tb-tiles', 'tb-tiles', T, T, 0, 0), 0, 0).setDepth(-9);
    this.tinted = -1;

    const cam = this.cameras.main;
    cam.setBackgroundColor('#090910');
    cam.roundPixels = true;
    this.fitZoom();
    this.scale.on('resize', this.fitZoom, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.fitZoom, this));

    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,SHIFT');
    this.keys.SPACE.on('down', () => this.dash());
    this.keys.SHIFT.on('down', () => this.dash());

    const cb = Colyseus.getStateCallbacks(this.room);
    cb(this.room.state).players.onAdd((p, id) => this.addFighter(id, p));
    cb(this.room.state).players.onRemove((p, id) => this.removeFighter(id));
    cb(this.room.state).shots.onAdd((s, id) => this.addShot(id, s));
    cb(this.room.state).shots.onRemove((s, id) => { const v = this.shots.get(id); if (v) { v.destroy(); this.shots.delete(id); } });
    this.room.onMessage('hurt', m => this.hurt(m));
    this.room.onMessage('ko', m => this.ko(m));
    this.hooks.ready(this);
  }

  fitZoom() {
    const sw = this.scale.width, sh = this.scale.height;
    // whole arena on wide screens; on a phone held upright, one step closer and the camera follows you
    this.follow = sh > sw * 1.2;
    const z = Math.max(1, Math.floor(Math.min(sw / (W + 8), (sh * 0.78) / (H + 8)))) + (this.follow ? 1 : 0);
    const cam = this.cameras.main;
    cam.setZoom(z);
    cam.centerOn(CX, CY);
    this.zoomNow = z;
    for (const v of this.views.values()) v.tag.setResolution(z);
  }

  addFighter(id, p) {
    if (this.views.has(id)) return;
    const mine = id === this.room.sessionId;
    const frames = SOLDIER[p.color % SOLDIER.length];
    const spr = this.add.sprite(p.x, p.y, 'tb', frames[0]).setOrigin(0.5, 1).setDepth(p.y);
    const label = p.dummy ? p.name : p.name;
    const tag = this.add.text(p.x, p.y - 17, label, { fontFamily: 'Pixelify Sans', fontSize: '7px', color: mine ? '#36d6ff' : (p.dummy ? '#a3a2cc' : '#ffffff'), stroke: '#090910', strokeThickness: 2 }).setOrigin(0.5, 1).setDepth(2000).setResolution(this.zoomNow || 1);
    const hearts = [0, 1, 2].map(i => this.add.image(p.x, p.y, 'tb', HEART).setDisplaySize(5, 5).setDepth(2000));
    const v = { id, p, spr, tag, hearts, frames, x: p.x, y: p.y, badge: null, mine, walk: 0, flash: 0, key: '' };
    this.views.set(id, v);
    if (/^\/portraits\/[0-9a-f]{32}\.png$/.test(p.nft)) {
      v.key = 'pt:' + p.nft;
      const make = () => { if (this.views.get(id) === v && !v.badge) v.badge = this.add.image(v.x, v.y, v.key).setDisplaySize(9, 9).setDepth(1999); };
      if (this.textures.exists(v.key)) make(); else { this.load.image(v.key, p.nft); this.load.once('filecomplete-image-' + v.key, make); this.load.start(); }
    }
    if (mine) { this.me = v; this.local = { x: p.x, y: p.y }; }
  }

  removeFighter(id) { const v = this.views.get(id); if (!v) return; v.spr.destroy(); v.tag.destroy(); v.badge?.destroy(); v.hearts.forEach(h => h.destroy()); this.views.delete(id); }

  addShot(id, s) {
    // the JPEG is the thrower's own NFT picture when they have one
    let key = null;
    for (const v of this.views.values()) if (v.p.team === s.team && v.key && this.textures.exists(v.key)) { key = v.key; break; }
    const img = key ? this.add.image(s.x, s.y, key).setDisplaySize(8, 8) : this.add.image(s.x, s.y, 'tb', JPEG).setDisplaySize(9, 9);
    img.setDepth(1500); img.s = s;
    this.shots.set(id, img);
    if (s.team === this.me?.p.team) this.hooks.sfx('pluck_001', 0.15);
  }

  hurt(m) {
    const v = this.views.get(m.id);
    if (!v) return;
    v.flash = 260;
    if (v.mine) { this.cameras.main.shake(120, 0.004); this.hooks.sfx('bong_001', 0.45); }
    else this.hooks.sfx('click_002', 0.3);
  }

  ko(m) {
    const v = this.views.get(m.id);
    if (v?.mine) this.hooks.sfx('error_002', 0.45); else this.hooks.sfx('drop_001', 0.35);
    if (m.by === this.room.sessionId) this.hooks.sfx('confirmation_002', 0.4);
  }

  dash() {
    const now = performance.now();
    if (this.room.state.phase !== 'play' || !this.me?.p.alive || now - this.dashAt < WARS.DASH_CD) return;
    this.dashAt = now; this.dashUntil = now + WARS.DASH_MS;
    this.room.send('dash');
    this.hooks.sfx('maximize_001', 0.25);
  }
  dashReady() { return Math.max(0, WARS.DASH_CD - (performance.now() - this.dashAt)); }

  stick() {
    const k = this.keys;
    let x = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    let y = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    if (!x && !y) { const s = this.hooks.stick(); x = s.x; y = s.y; }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }

  update(time, dt) {
    const st = this.room.state;
    if (st.phase !== this.lastPhase) { this.lastPhase = st.phase; this.hooks.phase(st.phase); }
    const playing = st.phase === 'play';
    dt = Math.min(dt, 50) / 1000;

    // your stick -> server (only when it changes, and at most ~15 times a second)
    const s = playing && this.me?.p.alive ? this.stick() : { x: 0, y: 0 };
    const now = performance.now();
    if ((Math.abs(s.x - this.sent.x) > 0.08 || Math.abs(s.y - this.sent.y) > 0.08 || (!s.x && !s.y && (this.sent.x || this.sent.y))) && now - this.sent.at > 66) {
      this.room.send('in', { x: +s.x.toFixed(2), y: +s.y.toFixed(2) }); this.sent = { x: s.x, y: s.y, at: now };
    }
    // your own fighter: moved here at once, eased toward where the server has it
    if (this.me && this.local) {
      const p = this.me.p;
      if (playing && p.alive) {
        const sp = WARS.SPEED * (now < this.dashUntil ? WARS.DASH : 1);
        [this.local.x, this.local.y] = move(this.local.x, this.local.y, s.x * sp * dt, s.y * sp * dt);
      }
      const ex = p.x - this.local.x, ey = p.y - this.local.y;
      if (Math.hypot(ex, ey) > 24 || !playing) { this.local.x = p.x; this.local.y = p.y; }
      else { this.local.x += ex * 0.08; this.local.y += ey * 0.08; }
    }

    for (const v of this.views.values()) {
      const p = v.p;
      const tx = v.mine ? this.local.x : p.x, ty = v.mine ? this.local.y : p.y;
      const moved = Math.hypot(tx - v.x, ty - v.y);
      if (v.mine) { v.x = tx; v.y = ty; } else { v.x += (tx - v.x) * 0.35; v.y += (ty - v.y) * 0.35; }
      v.walk = moved > 0.15 ? v.walk + dt : 0;
      v.spr.setPosition(Math.round(v.x), Math.round(v.y)).setDepth(v.y).setFrame(v.frames[v.walk ? Math.floor(v.walk * 6) % 2 : 0]).setFlipX(p.face === 1);
      v.flash = Math.max(0, v.flash - dt * 1000);
      if (!p.alive) v.spr.setTint(0x55556a).setAlpha(0.45);
      else if (v.flash) v.spr.setTint(0xff6b6b);
      else v.spr.clearTint().setAlpha(p.dashing ? 0.75 : 1);
      v.tag.setPosition(Math.round(v.x), Math.round(v.y) - 17).setAlpha(p.alive ? 1 : 0.45);
      v.badge?.setPosition(Math.round(v.x), Math.round(v.y) - 22 - 6).setVisible(p.alive);
      if (v.badge) v.tag.setY(Math.round(v.y) - 33);
      v.hearts.forEach((h, i) => h.setPosition(Math.round(v.x) - 6 + i * 6, Math.round(v.y) - 18 + 3).setVisible(p.alive && i < p.hp && playing));
    }
    if (this.follow && this.me) {
      const half = this.scale.width / this.zoomNow / 2;
      this.cameras.main.centerOn(half * 2 >= W ? CX : Math.min(W - half, Math.max(half, this.me.x)), CY);
    }
    for (const img of this.shots.values()) { img.x += (img.s.x - img.x) * 0.6; img.y += (img.s.y - img.y) * 0.6; img.rotation += dt * 12; }

    // the ring: tiles outside it turn dark red (re-tinted only when it moves by a tile)
    const r = st.zone || WARS.ZONE_R0;
    if (Math.abs(r - this.tinted) >= 4) {
      this.tinted = r;
      for (const layer of [this.groundLayer, this.coverLayer]) layer.forEachTile(t => {
        if (t.index < 0) return;
        t.tint = Math.hypot(t.pixelX + T / 2 - CX, t.pixelY + T / 2 - CY) > r ? 0x8a3a4a : 0xffffff;
      });
    }
    this.hooks.tick(this);
  }

  status() {
    const st = this.room.state, now = this.hooks.serverNow();
    if (!st || !st.players) return null;   // the room's first update has not arrived yet
    const all = [...st.players.values()];
    const me = this.me?.p;
    return {
      mode: st.mode, phase: st.phase, players: all.filter(p => !p.dummy).length,
      lobbyLeft: st.lobbyEnds ? Math.max(0, Math.ceil((st.lobbyEnds - now) / 1000)) : 0,
      countLeft: st.startAt ? Math.max(0, Math.ceil((st.startAt - now) / 1000)) : 0,
      left: st.endsAt ? Math.max(0, Math.ceil((st.endsAt - now) / 1000)) : 0,
      alive: all.filter(p => p.alive).length, hp: me ? me.hp : 0, out: me ? !me.alive : false, team: me ? me.teamName : '',
      teams: new Set(all.filter(p => p.alive).map(p => p.team)).size, dash: this.dashReady(),
    };
  }
}
