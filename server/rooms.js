// Online table state. The server owns the game and validates every move; the rules
// live in ../public/js/schieber.js (shared with the browser).
//
// Four seats in play order; seats 0+2 and 1+3 are partners. The first human is the
// host: picks the game length and bot level, may move players between seats and
// starts the game – empty seats are then filled with bots. Later joiners take over
// a bot seat. Someone who leaves mid-game is replaced by a bot; a disconnected
// player's turns are played by a bot after a grace period.
import crypto from 'node:crypto';
import { aiMove, applyMove, LENGTHS, LEVELS, newGame, nextHand, outcome, team, turnOf, viewFor } from '../public/js/schieber.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 4;
export const SEATS = 4;
const BOT_NAMES = ['Bot Anna', 'Bot Ruedi', 'Bot Vreni', 'Bot Hans'];

export function newCode(taken, rng = Math.random) {
  for (;;) {
    let code = '';
    for (let i = 0; i < CODE_LEN; i++) code += CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)];
    if (!taken.has(code)) return code;
  }
}

export class Room {
  constructor(code, { quick = false, rng = Math.random, botDelay = 750, trickDelay = 1400, offlineGrace = 15000, length = 'short', level = 'normal', onUpdate = () => {} } = {}) {
    Object.assign(this, { code, quick, rng, botDelay, trickDelay, offlineGrace, onUpdate });
    this.length = LENGTHS[length] ? length : 'short';
    this.level = LEVELS.includes(level) ? level : 'normal';
    this.seats = Array(SEATS).fill(null); // { token, name, conn, bot, ready, rematch, offlineSince }
    this.host = -1;
    this.phase = 'wait'; // wait | play | over
    this.game = null;
    this.starter = -1;
    this.wins = [0, 0];
    this.closed = false; // nobody left – the server drops the room
    this.timer = null;
    this.touched = Date.now();
  }

  get humans() {
    return this.seats.filter(s => s && !s.bot).length;
  }

  get open() {
    return !this.closed && (this.phase === 'wait' ? this.seats.includes(null) : this.seats.some(s => s?.bot));
  }

  seatOf(token) {
    return this.seats.findIndex(s => s && !s.bot && s.token === token);
  }

  #human(name) {
    return { token: crypto.randomUUID(), name, conn: null, bot: false, ready: false, rematch: false, offlineSince: Date.now() };
  }

  /** A new player: a free seat while waiting, else takes over a bot. Returns the seat or -1. */
  addPlayer(name) {
    if (this.closed) return -1;
    const i = this.phase === 'wait' ? this.seats.indexOf(null) : this.seats.findIndex(s => s?.bot);
    if (i < 0) return -1;
    this.seats[i] = this.#human(name);
    if (this.host < 0) this.host = i;
    if (this.phase === 'wait' && !this.seats.includes(null)) this.#start(Math.floor(this.rng() * SEATS));
    return i;
  }

  /** Host only, while waiting. */
  configure(i, { length, level } = {}) {
    if (i !== this.host || this.phase !== 'wait') return false;
    if (LENGTHS[length]) this.length = length;
    if (LEVELS.includes(level)) this.level = level;
    return true;
  }

  /** While waiting a player may move to an empty seat (to pick a partner). Returns the new seat or -1. */
  moveSeat(i, to) {
    if (this.phase !== 'wait' || !Number.isInteger(to) || to < 0 || to >= SEATS || this.seats[to] || !this.seats[i]) return -1;
    this.seats[to] = this.seats[i];
    this.seats[i] = null;
    if (this.host === i) this.host = to;
    return to;
  }

  /** Host starts; empty seats get bots. */
  start(i) {
    if (i !== this.host || this.phase !== 'wait') return false;
    this.#start(Math.floor(this.rng() * SEATS));
    return true;
  }

  #fillBots() {
    this.seats.forEach((s, k) => {
      if (!s) this.seats[k] = { token: null, name: BOT_NAMES[k], conn: null, bot: true, ready: true, rematch: true, offlineSince: 0 };
    });
  }

  #start(starter) {
    this.#fillBots();
    this.starter = starter;
    this.phase = 'play';
    this.game = newGame(starter, this.rng, LENGTHS[this.length]);
    for (const s of this.seats) Object.assign(s, { ready: false, rematch: false });
    this.schedule();
  }

  /** Seat i plays a move (untrusted). `{ next: true }` confirms the hand summary. */
  move(i, m) {
    if (this.phase !== 'play' || !this.seats[i] || !m || typeof m !== 'object') return false;
    if (m.next === true) {
      if (this.game.phase !== 'scored') return false;
      this.seats[i].ready = true;
      this.#maybeNextHand();
      return true;
    }
    if (turnOf(this.game) !== i || !applyMove(this.game, i, m)) return false;
    this.#afterMove();
    return true;
  }

  #afterMove() {
    const res = outcome(this.game);
    if (res !== null) {
      this.phase = 'over';
      this.wins[res]++;
      for (const s of this.seats) s.rematch = false;
    } else if (this.game.phase === 'scored') {
      for (const s of this.seats) s.ready = false;
      this.#maybeNextHand();
    }
    this.schedule();
  }

  // Next hand once every connected human has seen the summary.
  #maybeNextHand() {
    if (this.phase !== 'play' || this.game.phase !== 'scored') return;
    const waiting = this.seats.filter(s => !s.bot && s.conn && !s.ready);
    if (waiting.length || !this.seats.some(s => !s.bot && s.conn)) return;
    nextHand(this.game, this.rng);
    this.schedule();
  }

  /** Every connected human asked for a new game: the next seat starts. */
  rematch(i) {
    if (this.phase !== 'over' || !this.seats[i]) return;
    this.seats[i].rematch = true;
    this.#maybeRematch();
  }

  #maybeRematch() {
    if (this.phase !== 'over' || !this.seats.some(s => !s.bot && s.conn && s.rematch)) return;
    if (this.seats.every(s => s.bot || !s.conn || s.rematch)) this.#start((this.starter + 1) % SEATS);
  }

  /** Server calls this whenever a seat's connection changes. */
  connChanged(i) {
    const s = this.seats[i];
    if (s && !s.bot) s.offlineSince = s.conn ? 0 : Date.now();
    this.#maybeNextHand();
    this.#maybeRematch();
    this.schedule();
  }

  /** A player left for good: their seat empties (lobby) or a bot takes over (game). */
  leave(i) {
    const s = this.seats[i];
    if (!s || s.bot) return;
    if (this.phase === 'wait') this.seats[i] = null;
    else Object.assign(s, { token: null, name: BOT_NAMES[i], conn: null, bot: true, ready: true, rematch: true });
    if (this.host === i) this.host = this.seats.findIndex(x => x && !x.bot);
    if (!this.humans) {
      this.closed = true;
      this.dispose();
      return;
    }
    this.#maybeNextHand();
    this.#maybeRematch();
    this.schedule();
  }

  dispose() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  /** Arrange the next bot move (bot seat, or an offline human after the grace period). */
  schedule() {
    clearTimeout(this.timer);
    this.timer = null;
    // Nobody watching: pause until someone reconnects.
    if (this.closed || this.phase !== 'play' || !this.seats.some(x => !x.bot && x.conn)) return;
    const seat = turnOf(this.game);
    if (seat < 0) return;
    const s = this.seats[seat];
    const pace = this.game.trick.length === 4 ? this.trickDelay : this.botDelay;
    let delay;
    if (s.bot) delay = pace;
    else if (!s.conn) delay = Math.max(pace, s.offlineSince + this.offlineGrace - Date.now());
    else return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.phase !== 'play' || turnOf(this.game) !== seat) return;
      const m = aiMove(this.game, seat, s.bot ? this.level : 'normal', this.rng);
      if (m && applyMove(this.game, seat, m)) this.#afterMove();
      this.onUpdate(this);
    }, delay);
  }

  /** Full snapshot for one seat. Sent after every change; clients just render it. */
  stateFor(i) {
    const over = this.phase === 'over';
    const res = this.game ? outcome(this.game) : null;
    return {
      t: 'state',
      code: this.code,
      phase: this.phase,
      seat: i,
      host: this.host,
      length: this.length,
      level: this.level,
      players: this.seats.map(s => (s ? { name: s.name, bot: s.bot, connected: s.bot || !!s.conn, ready: s.ready, rematch: s.rematch } : null)),
      game: this.game ? viewFor(this.game, i) : null,
      myTurn: this.phase === 'play' && turnOf(this.game) === i,
      wins: team(i) === 0 ? this.wins.slice() : [this.wins[1], this.wins[0]],
      winner: over && res !== null ? (res === team(i) ? 'me' : 'opp') : null,
    };
  }
}
