import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';

const sleep = (n) => new Promise((r) => setTimeout(r, n));

function client(port) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const c = { ws, state: null, you: null, code: null, errors: [] };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'state') c.state = m;
    if (m.t === 'joined') { c.you = m.you; c.code = m.code; }
    if (m.t === 'error') c.errors.push(m.msg);
  });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.until = async (fn) => {
    for (let i = 0; i < 600; i++) { if (c.state && fn(c.state)) return c.state; await sleep(5); }
    throw new Error(`timed out: ${JSON.stringify(c.state)}`);
  };
  c.open = new Promise((r) => ws.on('open', r));
  return c;
}

async function table(n, settings = {}) {
  const server = await startServer(0, { speed: 0.01 });
  const all = [];
  for (let i = 0; i < n; i++) {
    const c = client(server.port);
    await c.open;
    if (i === 0) c.send({ t: 'create', name: 'Host', settings: { timer: 0, autoDeal: false, ...settings } });
    else c.send({ t: 'join', name: `P${i}`, code: all[0].code });
    await c.until((s) => s.seats.length === i + 1);
    all.push(c);
  }
  const close = () => { all.forEach((c) => c.ws.close()); server.close(); };
  return { all, host: all[0], close };
}

// Play until the hand ends, everyone taking the passive (or all-in) option.
async function playOut(all, style) {
  for (let step = 0; step < 100; step++) {
    await all[0].until((s) => s.turn || s.phase === 'results');
    if (all[0].state.phase === 'results') return;
    const actor = all.find((c) => c.you === all[0].state.turn);
    const s = await actor.until((v) => v.turn === actor.you && v.actions);
    const a = s.actions;
    if (style === 'allin' && a.canRaise) actor.send({ t: 'raise', amount: a.maxTo });
    else actor.send({ t: a.toCall ? 'call' : 'check' });
    await actor.until((v) => v.turn !== actor.you || v.phase !== s.phase);
    await all[0].until((v) => v.turn !== actor.you || v.phase !== s.phase);
  }
  throw new Error('hand never ended');
}

const chips = (s) => s.seats.reduce((n, p) => n + p.money, 0);

test('a hand goes to showdown, hole cards stay private until then', async () => {
  const { all, host, close } = await table(3);
  try {
    host.send({ t: 'start' });
    for (const c of all) await c.until((s) => s.phase === 'preflop');
    for (const c of all) {
      for (const seat of c.state.seats) {
        assert.equal(seat.cards.length, 2);
        assert.equal(seat.cards.every((card) => (seat.id === c.you ? card : card === null)), true);
      }
    }
    await playOut(all);
    for (const c of all) await c.until((s) => s.phase === 'results');
    assert.equal(host.state.board.length, 5);
    assert.ok(host.state.seats.every((p) => p.cards.every(Boolean)));
    assert.equal(chips(host.state), 3000);
    assert.ok(host.state.winners.length >= 1);
  } finally { close(); }
});

test('folding wins the pot without showing cards', async () => {
  const { all, host, close } = await table(2);
  try {
    host.send({ t: 'start' });
    await host.until((s) => s.turn);
    const actor = all.find((c) => c.you === host.state.turn);
    const other = all.find((c) => c !== actor);
    actor.send({ t: 'fold' });
    const s = await actor.until((v) => v.phase === 'results');
    assert.equal(s.winners[0].id, other.you);
    assert.ok(s.seats.find((p) => p.id === other.you).cards.every((c) => c === null));
    assert.equal(chips(s), 2000);
    other.send({ t: 'show' });
    await actor.until((v) => v.seats.find((p) => p.id === other.you).cards.every(Boolean));
  } finally { close(); }
});

test('all-in runs out the board and chips are conserved', async () => {
  const { all, host, close } = await table(4);
  try {
    host.send({ t: 'start' });
    await host.until((s) => s.phase === 'preflop');
    await playOut(all, 'allin');
    const s = await host.until((v) => v.phase === 'results');
    assert.equal(s.board.length, 5);
    assert.equal(chips(s), 4000);
  } finally { close(); }
});

test('table limits, wrong-turn actions and bad raises', async () => {
  const { all, host, close } = await table(2, { startMoney: 500, smallBlind: 10, bigBlind: 20, limit: 'potlimit' });
  try {
    host.send({ t: 'start' });
    await host.until((s) => s.turn);
    const actor = all.find((c) => c.you === host.state.turn);
    const other = all.find((c) => c !== actor);
    const s = await actor.until((v) => v.actions);
    assert.equal(s.actions.toCall, 10);
    assert.equal(s.actions.minTo, 40);
    assert.equal(s.actions.maxTo, 60);
    other.send({ t: 'fold' });
    actor.send({ t: 'raise', amount: 400 });
    actor.send({ t: 'check' });
    await sleep(60);
    assert.equal(actor.state.turn, actor.you);
    assert.equal(actor.state.pot, 30);
  } finally { close(); }
});

test('the table holds eight players', async () => {
  const { all, close } = await table(8);
  try {
    const extra = client(all[0].ws.url.split(':').pop().replace('/', ''));
    await extra.open;
    extra.send({ t: 'join', name: 'Nine', code: all[0].code });
    await sleep(60);
    assert.match(extra.errors[0], /full/);
    extra.ws.close();
  } finally { close(); }
});
