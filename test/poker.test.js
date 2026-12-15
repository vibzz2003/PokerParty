import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, compare, buildPots, makeDeck } from '../server/poker.js';

const cards = (s) => s.split(' ').map((c) => ({ r: c.slice(0, -1), s: c.slice(-1) }));
const ev = (s) => evaluate(cards(s));

test('hand names, best five of seven', () => {
  assert.equal(ev('AS KS QS JS 10S 2D 3C').name, 'Royal Flush');
  assert.equal(ev('AH 2H 3H 4H 5H 9C 9D').name, 'Straight Flush, Five high');
  assert.equal(ev('9S 9H 9D 9C 2D 3C 4H').name, 'Four Nines');
  assert.equal(ev('KS KH KD 2C 2D 3C 4H').name, 'Full House, Kings over Twos');
  assert.equal(ev('AS 9S 7S 4S 2S KD KC').name, 'Flush, Ace high');
  assert.equal(ev('AS 2H 3D 4C 5D KD KC').name, 'Straight, Five high');
  assert.equal(ev('6S 6H 6D 2C 9D JC 4H').name, 'Three Sixes');
  assert.equal(ev('AS AH KD KC QD QC 2H').name, 'Two Pair, Aces and Kings');
});

test('hand ranking and kickers', () => {
  assert.ok(compare(ev('AS AH KD 7C 3D'), ev('AD AC QD 7H 3C')) > 0);
  assert.ok(compare(ev('2S 3H 4D 5C 6D'), ev('AS 2H 3D 4C 5D')) > 0);
  assert.equal(compare(ev('AS KH QD JC 9D 2C 3H'), ev('AD KC QH JS 9C 4C 5H')), 0);
});

test('side pots', () => {
  const pots = buildPots([
    { id: 'a', total: 100, folded: false },
    { id: 'b', total: 300, folded: false },
    { id: 'c', total: 500, folded: false },
    { id: 'd', total: 50, folded: true },
  ]);
  assert.deepEqual(pots, [
    { amount: 350, eligible: ['a', 'b', 'c'] },
    { amount: 400, eligible: ['b', 'c'] },
    { amount: 200, eligible: ['c'] },
  ]);
  assert.equal(pots.reduce((n, p) => n + p.amount, 0), 950);
});

test('a deck has 52 different cards', () => {
  assert.equal(new Set(makeDeck().map((c) => c.r + c.s)).size, 52);
});
