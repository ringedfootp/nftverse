// What every game room shares: the three modes, who you are, the ranked lock, the lobby timer and
// the 3-2-1 count. A game extends this and fills in makePlayer(), begin(), update(tickMs) and end().
//   ranked:  matchmaking, needs a Verse ID, counts for the board, lobby closes LOBBY_MS after the first joins
//   private: a friend's invite (join by room id), no points, lobby 20 s
//   practice: alone, starts at once, no points
import { Room } from '@colyseus/core';
import { cityHooks } from './city-room.mjs';
import { inRanked } from './ranked-lock.mjs';

export const COUNT_MS = 3000;

export class LobbyRoom extends Room {
  maxMessagesPerSecond = 40;
  static LOBBY_MS = 10000;
  static MIN_RANKED = 1;          // fewest players for a ranked game to start
  static MAX = 8;

  setupLobby(options, State) {
    const mode = ['ranked', 'private'].includes(options.mode) ? options.mode : 'practice';
    this.maxClients = mode === 'practice' ? 1 : this.constructor.MAX;
    if (mode === 'private') this.setPrivate(true);
    this.lobbyMs = mode === 'private' ? 20000 : this.constructor.LOBBY_MS;
    this.state = new State();
    this.state.mode = mode; this.state.phase = 'lobby'; this.state.lobbyEnds = 0; this.state.startAt = 0;
    this.heldVerses = new Set();
    this.onMessage('*', () => {});
  }

  async onJoin(client, options = {}) {
    let who = null;
    if (options.session && cityHooks.identify) who = await cityHooks.identify(options.session, options);
    if (this.state.phase !== 'lobby') throw new Error('This game has already started.');
    if (this.state.mode === 'ranked') {
      if (!who) throw new Error('Ranked games need a Verse ID: sign in with your wallet first.');
      if (inRanked.has(who.verse)) throw new Error('You are already in a ranked game.');
      inRanked.add(who.verse); this.heldVerses.add(who.verse);
    }
    this.makePlayer(client, who, options);
    const now = Date.now();
    if (this.state.mode === 'practice') this.count(now);
    else if (!this.state.lobbyEnds) this.state.lobbyEnds = now + this.lobbyMs;
    if (this.playerCount() >= this.maxClients || (this.state.mode === 'private' && this.playerCount() >= 2)) this.count(now);
  }

  playerCount() { return this.state.players ? this.state.players.size : 0; }

  count(now) {
    if (this.state.phase !== 'lobby') return;
    if (this.state.mode === 'ranked' && this.playerCount() < this.constructor.MIN_RANKED) { this.state.lobbyEnds = now + this.lobbyMs; return; }
    this.lock();
    this.state.phase = 'count';
    this.state.startAt = now + COUNT_MS;
  }

  // call from the game's simulation interval; returns true once the game is running
  lobbyTick() {
    const now = Date.now(), st = this.state;
    if (st.phase === 'lobby') { if (st.lobbyEnds && now >= st.lobbyEnds) this.count(now); return false; }
    if (st.phase === 'count') { if (now < st.startAt) return false; st.phase = 'play'; this.begin(now); }
    return st.phase === 'play';
  }

  leftInLobby(client) {
    if (this.state.phase !== 'lobby') return false;
    const p = this.state.players.get(client.sessionId);
    this.state.players.delete(client.sessionId);
    if (p && p.verse && this.heldVerses.has(p.verse)) { inRanked.delete(p.verse); this.heldVerses.delete(p.verse); }
    if (!this.state.players.size) this.state.lobbyEnds = 0;
    return true;
  }

  unlockAll() { for (const v of this.heldVerses) inRanked.delete(v); this.heldVerses.clear(); }
  onDispose() { this.unlockAll(); }
}
