// Trait Hunter: 10 quick rounds. A CC0 picture ("which collection is this?") or a trait written
// out ("which collection has Hats: Pirate Hat?"). The server holds the answers and only says which
// option was right after everyone has answered or the 10 seconds are up. Right = 100 points plus up
// to 50 for speed. Questions come from data/trait-hunter.json (tools/build_trait_bank.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { schema, t } from '@colyseus/schema';
import { ROOT } from './config.mjs';
import { LobbyRoom } from './lobby-room.mjs';
import { rng } from '../lib/run.mjs';
import { recordMatch } from './games.mjs';

export const ROUNDS = 10, ASK_MS = 10000, REVEAL_MS = 2600;
const PICTURE_ROUNDS = 4;

// the bank, minus clues that are not really traits (counts, ranges, numbers)
const BANK = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'trait-hunter.json'), 'utf8'));
const goodClue = c => { const [type, ...rest] = c.split(': '); const v = rest.join(': '); return !/count|traits|range|inscription|^#|number|^id$/i.test(type) && !/^\d+(\.\d+)?k?$/i.test(v) && v.length >= 2 && !/^(none|no|yes|true|false)$/i.test(v); };
const TRAITS = Object.fromEntries(Object.entries(BANK.traits).map(([k, v]) => [k, { name: v.name, clues: v.clues.filter(goodClue) }]).filter(([, v]) => v.clues.length >= 6));
const PIC_NAMES = BANK.pictureCollections;

export function makeQuiz(seed) {
  const r = rng(seed);
  const pick = a => a[Math.floor(r() * a.length)];
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const qs = [];
  const usedPics = new Set(), usedClues = new Set();
  for (let i = 0; i < PICTURE_ROUNDS; i++) {
    let p; do p = pick(BANK.pictures); while (usedPics.has(p.file) && usedPics.size < BANK.pictures.length);
    usedPics.add(p.file);
    const opts = shuffle(Object.keys(PIC_NAMES));
    qs.push({ kind: 'pic', prompt: 'Which collection is this?', picture: '/assets/trait-hunter/' + p.file, options: opts.map(k => PIC_NAMES[k]), answer: opts.indexOf(p.collection) });
  }
  const keys = Object.keys(TRAITS);
  for (let i = PICTURE_ROUNDS; i < ROUNDS; i++) {
    const key = pick(keys);
    let clue; do clue = pick(TRAITS[key].clues); while (usedClues.has(clue));
    usedClues.add(clue);
    const opts = shuffle([key, ...shuffle(keys.filter(k => k !== key)).slice(0, 3)]);
    qs.push({ kind: 'trait', prompt: 'Which collection has this trait?', clue, options: opts.map(k => TRAITS[k].name), answer: opts.indexOf(key) });
  }
  return shuffle(qs);
}

export const TPlayer = schema({
  name: t.string(), verse: t.uint32(), nft: t.string(), color: t.string(),
  score: t.uint16(), right: t.uint8(), answered: t.boolean(), left: t.boolean(), place: t.uint8(),
}, 'TPlayer');
export const TraitState = schema({
  mode: t.string(), phase: t.string(), lobbyEnds: t.float64(), startAt: t.float64(),
  round: t.uint8(), sub: t.string(), endsAt: t.float64(),
  players: t.map(TPlayer),
}, 'TraitState');

export class TraitRoom extends LobbyRoom {
  onCreate(options = {}) {
    this.setupLobby(options, TraitState);
    this.state.round = 0; this.state.sub = ''; this.state.endsAt = 0;
    this.seed = (Math.random() * 2 ** 32) >>> 0;
    this.quiz = makeQuiz(this.seed);
    this.answers = new Map();     // sessionId -> [{ round, pick, ms }]
    this.onMessage('a', (client, m) => this.answer(client, m));
    this.setSimulationInterval(() => this.update(), 100);
  }

  makePlayer(client, who) {
    const p = new TPlayer();
    p.name = who ? who.tag : 'Guest ' + String(1000 + Math.floor(Math.random() * 9000));
    p.verse = who ? who.verse : 0; p.nft = who?.nft || ''; p.color = who?.color || '';
    p.score = 0; p.right = 0; p.answered = false; p.left = false; p.place = 0;
    this.state.players.set(client.sessionId, p);
    this.answers.set(client.sessionId, []);
  }

  onLeave(client) { if (this.leftInLobby(client)) { this.answers.delete(client.sessionId); return; } const p = this.state.players.get(client.sessionId); if (p) p.left = true; }

  begin(now) { this.ask(now); }

  ask(now) {
    const st = this.state;
    st.round += 1; st.sub = 'ask'; st.endsAt = now + ASK_MS; this.askedAt = now;
    for (const p of st.players.values()) p.answered = false;
    const q = this.quiz[st.round - 1];
    this.broadcast('q', { round: st.round, total: ROUNDS, kind: q.kind, prompt: q.prompt, clue: q.clue || '', picture: q.picture || '', options: q.options, endsAt: st.endsAt });
  }

  answer(client, m) {
    const st = this.state, p = st.players.get(client.sessionId);
    if (!p || st.phase !== 'play' || st.sub !== 'ask' || p.answered || !m || m.round !== st.round) return;
    const pick = Number(m.pick);
    if (!Number.isInteger(pick) || pick < 0 || pick > 3) return;
    const ms = Date.now() - this.askedAt;
    p.answered = true;
    const right = pick === this.quiz[st.round - 1].answer;
    const gained = right ? 100 + Math.round(50 * Math.max(0, ASK_MS - ms) / ASK_MS) : 0;
    if (right) { p.right += 1; p.score += gained; }
    this.answers.get(client.sessionId).push({ round: st.round, pick, ms, right, gained });
    if ([...st.players.values()].every(x => x.answered || x.left)) st.endsAt = Math.min(st.endsAt, Date.now() + 400);
  }

  update() {
    if (!this.lobbyTick()) return;
    const st = this.state, now = Date.now();
    if (now < st.endsAt) return;
    if (st.sub === 'ask') {
      const q = this.quiz[st.round - 1];
      const picks = {};
      for (const [id, list] of this.answers) { const a = list.find(x => x.round === st.round); picks[id] = a ? { pick: a.pick, right: a.right, gained: a.gained } : null; }
      this.broadcast('reveal', { round: st.round, answer: q.answer, picks });
      st.sub = 'reveal'; st.endsAt = now + REVEAL_MS;
    } else if (st.sub === 'reveal') {
      if (st.round >= ROUNDS) this.end(); else this.ask(now);
    }
  }

  end() {
    const st = this.state;
    st.phase = 'done'; st.sub = '';
    const list = [...st.players.entries()].map(([id, p]) => ({ id, p, ms: this.answers.get(id).reduce((s, a) => s + (a.right ? a.ms : ASK_MS), 0) }));
    list.sort((a, b) => b.p.score - a.p.score || a.ms - b.ms);
    const n = list.length;
    list.forEach((x, i) => { x.p.place = i + 1; });
    const ranked = st.mode === 'ranked';
    const entries = list.map(({ id, p }) => {
      const a = this.answers.get(id);
      const tooFast = a.filter(x => x.ms < 150).length;        // nobody reads and taps in 0.15 s three times
      const won = p.place === 1 && n > 1 && p.score > 0;
      return {
        verse: p.verse, name: p.name, place: p.place, ok: tooFast < 3, won, left: p.left,
        xp: (ranked ? 20 : 5) + p.right * (ranked ? 2 : 1) + (won ? 15 : 0),
        points: p.score + (n > 1 ? (n - p.place) * 50 : 0),
        detail: `${p.right}/10 right · ${p.score} pts`,
        achievements: p.right === ROUNDS ? ['sharp-eye'] : [],
      };
    });
    const replay = { v: 1, seed: this.seed, quiz: this.quiz.map(q => ({ kind: q.kind, clue: q.clue, picture: q.picture, answer: q.answer })), answers: list.map(({ id, p }) => ({ verse: p.verse, name: p.name, a: this.answers.get(id) })) };
    const saved = recordMatch({ game: 'trait-hunter', mode: st.mode, startedAt: st.startAt, players: n, entries, replay });
    this.broadcast('results', saved);
    this.unlockAll();
    this.clock.setTimeout(() => this.disconnect(), 60000);
  }
}
