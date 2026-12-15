// Pure Texas Hold'em rules: no networking, easy to test.
import { randomInt } from 'node:crypto';

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const value = (r) => RANKS.indexOf(r) + 2;

export function makeDeck(rng = (n) => randomInt(n)) {
  const cards = [];
  for (const s of SUITS) for (const r of RANKS) cards.push({ r, s });
  for (let i = cards.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards; // dealt from the end
}

const ONE = { 14: 'Ace', 13: 'King', 12: 'Queen', 11: 'Jack', 10: 'Ten', 9: 'Nine', 8: 'Eight', 7: 'Seven', 6: 'Six', 5: 'Five', 4: 'Four', 3: 'Three', 2: 'Two' };
const many = (v) => (v === 6 ? 'Sixes' : `${ONE[v]}s`);

// Highest card of a straight within these values, or 0. The ace also plays low.
function straightHigh(values) {
  const set = new Set(values);
  if (set.has(14)) set.add(1);
  for (let hi = 14; hi >= 5; hi--) {
    if ([0, 1, 2, 3, 4].every((d) => set.has(hi - d))) return hi;
  }
  return 0;
}

// Best hand from 2 to 7 cards: { score: [category, ...tiebreaks], name }.
export function evaluate(cards) {
  const vals = cards.map((c) => value(c.r)).sort((a, b) => b - a);
  const flushSuit = SUITS.find((s) => cards.filter((c) => c.s === s).length >= 5);
  const flush = flushSuit ? cards.filter((c) => c.s === flushSuit).map((c) => value(c.r)).sort((a, b) => b - a) : null;

  if (flush) {
    const hi = straightHigh(flush);
    if (hi) return { score: [8, hi], name: hi === 14 ? 'Royal Flush' : `Straight Flush, ${ONE[hi]} high` };
  }
  const count = new Map();
  for (const v of vals) count.set(v, (count.get(v) || 0) + 1);
  // [value, count], biggest group first, then highest value
  const groups = [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const [a, b] = groups;
  const kickers = (used, n) => vals.filter((v) => !used.includes(v)).slice(0, n);

  if (a[1] === 4) return { score: [7, a[0], ...kickers([a[0]], 1)], name: `Four ${many(a[0])}` };
  if (a[1] === 3 && b && b[1] >= 2) return { score: [6, a[0], b[0]], name: `Full House, ${many(a[0])} over ${many(b[0])}` };
  if (flush) return { score: [5, ...flush.slice(0, 5)], name: `Flush, ${ONE[flush[0]]} high` };
  const st = straightHigh(vals);
  if (st) return { score: [4, st], name: `Straight, ${ONE[st]} high` };
  if (a[1] === 3) return { score: [3, a[0], ...kickers([a[0]], 2)], name: `Three ${many(a[0])}` };
  if (a[1] === 2 && b && b[1] === 2) return { score: [2, a[0], b[0], ...kickers([a[0], b[0]], 1)], name: `Two Pair, ${many(a[0])} and ${many(b[0])}` };
  if (a[1] === 2) return { score: [1, a[0], ...kickers([a[0]], 3)], name: `Pair of ${many(a[0])}` };
  return { score: [0, ...vals.slice(0, 5)], name: `${ONE[vals[0]]} high` };
}

export function compare(x, y) {
  for (let i = 0; i < Math.max(x.score.length, y.score.length); i++) {
    const d = (x.score[i] || 0) - (y.score[i] || 0);
    if (d) return d;
  }
  return 0;
}

// Split what everyone put in into a main pot and side pots.
// entries: [{ id, total, folded }] -> [{ amount, eligible: [id] }]
export function buildPots(entries) {
  const levels = [...new Set(entries.map((e) => e.total).filter((t) => t > 0))].sort((a, b) => a - b);
  const pots = [];
  let prev = 0;
  let carry = 0;
  for (const level of levels) {
    let amount = carry;
    for (const e of entries) amount += Math.max(0, Math.min(e.total, level) - prev);
    const eligible = entries.filter((e) => !e.folded && e.total >= level).map((e) => e.id);
    prev = level;
    carry = 0;
    const last = pots[pots.length - 1];
    if (!eligible.length) { if (last) last.amount += amount; else carry = amount; continue; }
    if (last && last.eligible.join() === eligible.join()) last.amount += amount;
    else pots.push({ amount, eligible });
  }
  return pots;
}
