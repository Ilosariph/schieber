import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { CODE_LEN, newCode, Room } from '../server/rooms.js';
import { mulberry32 } from '../public/js/schieber.js';

const fakeConn = () => ({});
const sleep = ms => new Promise(r => setTimeout(r, ms));

function table(humans = 1, opts = {}) {
  const room = new Room('TEST', { rng: mulberry32(5), botDelay: 0, trickDelay: 0, offlineGrace: 0, ...opts });
  for (let k = 0; k < humans; k++) {
    const i = room.addPlayer(`p${k}`);
    room.seats[i].conn = fakeConn();
  }
  return room;
}

/** Let the humans play their turns with the first legal card until `until` holds. */
async function drive(room, until, guard = 2000) {
  for (let k = 0; k < guard && !until(); k++) {
    const g = room.game;
    if (g.phase === 'scored') room.seats.forEach((s, i) => !s.bot && room.move(i, { next: true }));
    else {
      const seat = room.seats.findIndex((s, i) => !s.bot && room.stateFor(i).myTurn);
      if (seat >= 0) {
        const v = room.stateFor(seat).game;
        room.move(seat, v.phase === 'trump' ? { trump: 4 } : { card: v.legal[0] });
      }
    }
    await sleep(0);
  }
  assert.ok(until(), 'condition reached');
}

test('newCode avoids taken codes and ambiguous characters', () => {
  const taken = new Set(['AAAA']);
  let n = 0;
  const code = newCode(taken, () => (n++ < CODE_LEN ? 0 : 0.5));
  assert.equal(code.length, CODE_LEN);
  assert.notEqual(code, 'AAAA');
  for (let i = 0; i < 200; i++) assert.match(newCode(new Set()), /^[A-HJ-NP-Z2-9]{4}$/);
});

test('four humans start automatically; a fifth is turned away', () => {
  const room = table(3);
  assert.equal(room.phase, 'wait');
  room.addPlayer('d');
  assert.equal(room.phase, 'play');
  assert.equal(room.addPlayer('e'), -1);
  room.dispose();
});

test('host configures, moves seats and starts with bots', () => {
  const room = table(2);
  assert.equal(room.configure(1, { length: 'classic' }), false, 'only the host');
  assert.ok(room.configure(0, { length: 'classic', level: 'hard' }));
  assert.equal(room.moveSeat(1, 2), 2, 'second player becomes the partner');
  assert.equal(room.moveSeat(2, 0), -1, 'seat taken');
  assert.equal(room.start(2), false);
  assert.ok(room.start(0));
  assert.deepEqual(room.seats.map(s => s.bot), [false, true, false, true]);
  assert.equal(room.game.opts.target, 2500);
  room.dispose();
});

test('only the seat on turn may move; junk is rejected', () => {
  const room = table(4);
  const turn = room.seats.findIndex((_, i) => room.stateFor(i).myTurn);
  const other = (turn + 1) % 4;
  assert.equal(room.move(other, { trump: 0 }), false);
  for (const m of [null, 'x', 3, { trump: 9 }, { card: 3 }]) assert.equal(room.move(turn, m), false);
  assert.ok(room.move(turn, { trump: 2 }));
  room.dispose();
});

test('state hides the other hands', () => {
  const room = table(4);
  const st = room.stateFor(0);
  assert.equal(st.game.hand.length, 9);
  assert.equal(JSON.stringify(st).includes('hands'), false);
  assert.equal(JSON.stringify(st).includes('token'), false);
  room.dispose();
});

test('bots play their turns, next hand waits for every human', async () => {
  const room = table(1);
  room.start(0);
  await drive(room, () => room.game.phase === 'scored');
  assert.equal(room.game.handNo, 0);
  room.move(0, { next: true });
  assert.equal(room.game.handNo, 1);
  room.dispose();
});

test('a leaver is replaced by a bot; a joiner takes over a bot', async () => {
  const room = table(2);
  room.start(0);
  room.leave(1);
  assert.equal(room.seats[1].bot, true);
  assert.equal(room.host, 0);
  const i = room.addPlayer('late');
  assert.equal(room.seats[i].bot, false);
  room.leave(0);
  assert.equal(room.host, i, 'host passes on');
  room.leave(i);
  assert.equal(room.closed, true);
});

test('offline humans get a bot stand-in after the grace period', async () => {
  const room = table(2, { offlineGrace: 30 });
  room.start(0);
  room.seats[1].conn = null;
  room.connChanged(1);
  // Seat 1 is offline: its turns get played anyway.
  await drive(room, () => room.game.tricks.length >= 2);
  room.dispose();
});

test('a full game ends and the rematch needs everyone', async () => {
  const room = table(2);
  room.start(0);
  room.game.opts.target = 150; // short game
  await drive(room, () => room.phase === 'over', 5000);
  assert.ok(room.wins[0] + room.wins[1] === 1);
  const w = room.stateFor(0).winner;
  assert.ok(w === 'me' || w === 'opp');
  room.rematch(0);
  assert.equal(room.phase, 'over');
  room.rematch(1);
  assert.equal(room.phase, 'play');
  room.dispose();
});

// ── End to end over a real WebSocket ──

function client(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const queue = [];
  const waiters = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    const w = waiters.findIndex(x => x.pred(m));
    if (w >= 0) {
      queue.length = 0;
      waiters.splice(w, 1)[0].resolve(m);
    } else queue.push(m);
  };
  return {
    ws,
    open: new Promise(res => { ws.onopen = res; }),
    send: m => ws.send(JSON.stringify(m)),
    next(pred) {
      const i = queue.findIndex(pred);
      if (i >= 0) return Promise.resolve(queue.splice(0, i + 1)[i]);
      return new Promise(resolve => waiters.push({ pred, resolve }));
    },
  };
}

test('create, join, start with bots, play a hand, reconnect with token', async t => {
  const port = 5600 + Math.floor(Math.random() * 300);
  const env = { ...process.env, PORT: port, BOT_DELAY: 0, TRICK_DELAY: 0 };
  const srv = spawn(process.execPath, ['server/server.js'], { env, stdio: 'pipe' });
  t.after(() => srv.kill());
  await new Promise(res => srv.stdout.once('data', res));

  const a = client(port);
  const b = client(port);
  t.after(() => { a.ws.close(); b.ws.close(); });
  await Promise.all([a.open, b.open]);
  a.send({ t: 'create', name: 'Alice', length: 'short' });
  const { code, token } = await a.next(m => m.t === 'room');
  assert.equal(code.length, CODE_LEN);
  b.send({ t: 'join', code: code.toLowerCase(), name: 'Bob' });
  await b.next(m => m.t === 'room');
  let sa = await a.next(m => m.t === 'state' && m.players[1]);
  assert.equal(sa.players[1].name, 'Bob');
  b.send({ t: 'start' }); // not the host: ignored
  a.send({ t: 'start' });
  sa = await a.next(m => m.t === 'state' && m.phase === 'play');
  assert.deepEqual(sa.players.map(p => p.bot), [false, false, true, true]);

  // Both humans play the first legal card until the hand is scored.
  const players = [a, b];
  const done = Promise.all(players.map(async p => {
    // Alice's start snapshot was already consumed above.
    let s = p === a ? sa : null;
    for (;;) {
      s ??= await p.next(m => m.t === 'state' && m.game);
      if (s.game.phase === 'scored' || s.game.handNo > 0) return s;
      if (s.myTurn) p.send({ t: 'move', m: s.game.phase === 'trump' ? { trump: 4 } : { card: s.game.legal[0] } });
      s = null;
    }
  }));
  const [ea] = await done;
  assert.ok(ea.game.log.length >= 1);

  // Reconnect with the token gets the same seat back.
  a.ws.close();
  const a2 = client(port);
  t.after(() => a2.ws.close());
  await a2.open;
  a2.send({ t: 'join', code, token });
  await a2.next(m => m.t === 'room');
  const back = await a2.next(m => m.t === 'state');
  assert.equal(back.seat, 0);
  assert.equal(back.players[0].name, 'Alice');

  // Unknown room.
  a2.send({ t: 'join', code: 'ZZZZ' });
  const err = await a2.next(m => m.t === 'error');
  assert.equal(err.gone, true);
});
