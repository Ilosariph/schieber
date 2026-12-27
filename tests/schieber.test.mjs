import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aiMove, applyMove, findWeis, legalFor, LENGTHS, mulberry32, newGame, nextHand, outcome, points, trickWinner, turnOf, viewFor,
} from '../public/js/schieber.js';

const c = (s, r) => s * 9 + r; // suit, rank index (0=6 … 4=10, 5=U, 6=O, 7=K, 8=A)
const E = 0, S = 1, R = 2, SCH = 3;

/** Play a whole game with one level per team. */
function playGame(levels, seed, opts = LENGTHS.short) {
  const rng = mulberry32(seed);
  const g = newGame(seed % 4, rng, opts);
  for (let guard = 0; guard < 5000 && outcome(g) === null; guard++) {
    if (g.phase === 'scored') { nextHand(g, rng); continue; }
    const seat = turnOf(g);
    const m = aiMove(g, seat, levels[seat % 2], rng);
    assert.ok(applyMove(g, seat, m), `illegal ai move ${JSON.stringify(m)}`);
  }
  return g;
}

test('every deck card counts: 157 per hand without weis', () => {
  for (let mode = 0; mode < 6; mode++) {
    let sum = 0;
    for (let x = 0; x < 36; x++) sum += points(x, mode);
    assert.equal(sum + 5, 157, `mode ${mode}`);
  }
});

test('trick winner: trumps, Puur and Nell, Obenabe and Undenufe', () => {
  const t = cards => cards.map((card, seat) => ({ seat, card }));
  assert.equal(trickWinner(t([c(E, 8), c(E, 4), c(R, 0), c(E, 7)]), R), 2); // small trump wins
  assert.equal(trickWinner(t([c(R, 8), c(R, 3), c(R, 5), c(R, 7)]), R), 2); // Puur > Nell > Ass
  assert.equal(trickWinner(t([c(R, 8), c(R, 3), c(E, 5), c(R, 7)]), R), 1);
  assert.equal(trickWinner(t([c(E, 2), c(S, 8), c(E, 6), c(E, 0)]), 4), 2); // Obenabe: off-suit Ass loses
  assert.equal(trickWinner(t([c(E, 2), c(E, 8), c(E, 6), c(E, 0)]), 5), 3); // Undenufe: 6 wins
});

test('following rules: must follow, may trump, no undertrumping, Puur exception', () => {
  // Lead Eicheln, holding Eicheln + Rosen trumps: follow or trump.
  const hand = [c(E, 0), c(R, 1), c(S, 8)];
  const trick = [{ seat: 0, card: c(E, 8) }];
  assert.deepEqual(legalFor(hand, trick, R).sort(), [c(E, 0), c(R, 1)].sort());
  // Someone trumped with the Ober: the 7 of trumps would undertrump.
  const trumped = [...trick, { seat: 1, card: c(R, 6) }];
  assert.deepEqual(legalFor(hand, trumped, R), [c(E, 0)]);
  // Only trumps left: undertrumping is allowed.
  assert.deepEqual(legalFor([c(R, 1), c(R, 2)], trumped, R).sort(), [c(R, 1), c(R, 2)]);
  // Trumps led and the only trump is the Puur: anything goes.
  const puurOnly = [c(R, 5), c(E, 0), c(S, 1)];
  assert.equal(legalFor(puurOnly, [{ seat: 0, card: c(R, 8) }], R).length, 3);
  // Obenabe: plain follow suit.
  assert.deepEqual(legalFor(hand, trick, 4), [c(E, 0)]);
});

test('weis: sequences and four of a kind', () => {
  const melds = findWeis([c(E, 0), c(E, 1), c(E, 2), c(E, 3), c(S, 5), c(R, 5), c(SCH, 5), c(E, 5), c(R, 8)]);
  assert.deepEqual(melds.map(m => [m.kind, m.points]), [['four', 200], ['seq', 50]]);
  assert.equal(findWeis([c(R, 4), c(R, 5), c(R, 6), c(R, 7), c(R, 8)])[0].points, 100);
  assert.equal(findWeis([c(R, 0), c(R, 1), c(S, 2)]).length, 0);
});

test('pushing hands the choice to the partner, who cannot push back', () => {
  const g = newGame(1, mulberry32(3));
  assert.equal(turnOf(g), 1);
  assert.equal(applyMove(g, 0, { push: true }), false);
  assert.ok(applyMove(g, 1, { push: true }));
  assert.equal(turnOf(g), 3);
  assert.equal(applyMove(g, 3, { push: true }), false);
  assert.ok(applyMove(g, 3, { trump: 4 }));
  assert.equal(turnOf(g), 1, 'the original chooser still leads');
});

test('applyMove rejects junk', () => {
  const g = newGame(0, mulberry32(1));
  for (const m of [null, 5, 'x', {}, { trump: 6 }, { trump: '1' }, { trump: 1.5 }]) assert.equal(applyMove(g, 0, m), false);
  applyMove(g, 0, { trump: 0 });
  assert.equal(applyMove(g, 0, { card: g.hands[1][0] }), false, 'card from another hand');
  assert.equal(applyMove(g, 1, { card: g.hands[1][0] }), false, 'not your turn');
  assert.equal(applyMove(g, 0, { card: 99 }), false);
});

test('a full hand adds up to 157 (257 with a match) plus weis and stöck', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rng = mulberry32(seed);
    const g = newGame(0, rng);
    while (g.phase !== 'scored' && g.phase !== 'over') {
      const s = turnOf(g);
      applyMove(g, s, aiMove(g, s, 'normal', rng));
    }
    if (g.phase === 'over') continue;
    const l = g.log[0];
    const sum = l.tricks[0] + l.tricks[1];
    assert.ok(sum === 157 || sum === 257, `seed ${seed}: ${sum}`);
    assert.deepEqual(g.score, l.total);
    assert.ok(l.weis[0] === 0 || l.weis[1] === 0, 'only one team scores weis');
  }
});

test('weis counts only when declared with the first card', () => {
  // Find a deal where the chooser holds a meld.
  for (let seed = 1; seed < 200; seed++) {
    const g = newGame(0, mulberry32(seed));
    applyMove(g, 0, { trump: 4 });
    const opts = viewFor(g, 0).weisOptions;
    if (!opts.length) continue;
    const card = viewFor(g, 0).legal[0];
    assert.equal(applyMove(g, 0, { card, weis: [opts.length] }), false, 'index out of range');
    assert.equal(applyMove(g, 0, { card, weis: [0, 0] }), false, 'duplicate');
    assert.equal(applyMove(g, 0, { card, weis: 'all' }), false);
    assert.ok(applyMove(g, 0, { card, weis: [0] }));
    assert.equal(viewFor(g, 1).weisCall[0], opts[0].points);
    assert.deepEqual(viewFor(g, 1).weis[0], [], 'cards hidden until the trick is done');
    assert.deepEqual(viewFor(g, 0).weisOptions, [], 'no second chance');
    for (let s = 1; s < 4; s++) applyMove(g, s, { card: viewFor(g, s).legal[0] }); // no weis from others
    assert.equal(g.weisTeam, 0);
    assert.equal(g.weisPts[0], opts[0].points);
    return;
  }
  assert.fail('no deal with a weis');
});

test('undeclared weis scores nothing', () => {
  const g = newGame(0, mulberry32(4));
  applyMove(g, 0, { trump: 4 });
  for (let s = 0; s < 4; s++) applyMove(g, s, { card: viewFor(g, s).legal[0] });
  assert.equal(g.weisTeam, -1);
  assert.deepEqual(g.weisPts, [0, 0]);
});

test('views hide other hands and unrevealed weis', () => {
  const g = newGame(0, mulberry32(9));
  const v = viewFor(g, 2);
  assert.deepEqual(v.hand, g.hands[2]);
  assert.equal(JSON.stringify(v).includes('"hands"'), false);
  applyMove(g, 0, { trump: 2 });
  const v2 = viewFor(g, 1);
  for (const s of [0, 2, 3]) assert.deepEqual(v2.weis[s], []);
});

test('classic counting multiplies and reaches 2500', () => {
  const g = playGame(['normal', 'normal'], 77, LENGTHS.classic);
  assert.ok(Math.max(...g.score) >= 2500);
  for (const l of g.log) assert.equal(l.mult, l.mode >= 4 ? 3 : l.mode % 2 ? 2 : 1);
});

test('games always finish and AI moves are legal', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const g = playGame([['easy', 'normal', 'hard'][seed % 3], seed % 2 ? 'hard' : 'normal'], seed);
    assert.notEqual(outcome(g), null);
    assert.ok(Math.max(...g.score) >= 1000);
  }
});

// Swap sides every game so seat luck evens out.
function duel(strong, weak, n, offset) {
  let wins = 0;
  for (let seed = 1; seed <= n; seed++) {
    const side = seed % 2;
    if (outcome(playGame(side ? [weak, strong] : [strong, weak], seed + offset)) === side) wins++;
  }
  return wins;
}

test('normal bots beat easy ones', () => {
  const w = duel('normal', 'easy', 40, 0);
  assert.ok(w >= 30, `normal won ${w}/40`);
});

test('hard bots beat normal ones', () => {
  const w = duel('hard', 'normal', 30, 500);
  assert.ok(w >= 17, `hard won ${w}/30`);
});
