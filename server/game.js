import { randomBytes } from 'node:crypto';
import { makeDeck, evaluate, compare, buildPots } from './poker.js';

// 0 high card ... 8 straight flush, 9 royal flush
const rankOf = (s) => (s[0] === 8 && s[1] === 14 ? 9 : s[0]);

export const MAX_SEATS = 8;
const GRACE_MS = 60000;
const OFFLINE_TURN_MS = 15000;
const RESULTS_MS = 9000;
export const REACTIONS = ['👏', '😂', '😎', '😱', '🔥', '🤡', '😭', '🤔'];
export const THROWABLES = ['🍅', '🌹', '🍺', '🥚', '💩', '🎯'];

export const DEFAULTS = {
  startMoney: 1000,
  smallBlind: 5,
  bigBlind: 10,
  blindsUp: 0, // double the blinds every N hands, 0 = never
  limit: 'nolimit',
  timer: 30, // seconds per decision, 0 = untimed
  autoDeal: true,
  rebuy: true,
  table: 'green',
  deckStyle: 'classic',
};

const pick = (v, opts, def) => (opts.includes(v) ? v : def);
const int = (v, min, max, def) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const bool = (v, def) => (typeof v === 'boolean' ? v : def);

export function sanitizeSettings(input = {}, base = DEFAULTS) {
  const s = { ...base };
  s.startMoney = int(input.startMoney, 100, 1000000, base.startMoney);
  s.smallBlind = int(input.smallBlind, 1, Math.floor(s.startMoney / 4), Math.min(base.smallBlind, Math.floor(s.startMoney / 4)));
  s.bigBlind = int(input.bigBlind, s.smallBlind, Math.floor(s.startMoney / 2), Math.max(s.smallBlind * 2, base.bigBlind));
  s.blindsUp = pick(Number(input.blindsUp), [0, 5, 10, 20], base.blindsUp);
  s.limit = pick(input.limit, ['nolimit', 'potlimit'], base.limit);
  s.timer = pick(Number(input.timer), [0, 15, 30, 60], base.timer);
  s.autoDeal = bool(input.autoDeal, base.autoDeal);
  s.rebuy = bool(input.rebuy, base.rebuy);
  s.table = pick(input.table, ['green', 'blue', 'red', 'black'], base.table);
  s.deckStyle = pick(input.deckStyle, ['classic', 'royal', 'neon', 'minimal', 'vintage', 'emerald'], base.deckStyle);
  return s;
}

const cleanName = (n) => String(n ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14);
const id = () => randomBytes(4).toString('hex');
const STREETS = ['preflop', 'flop', 'turn', 'river'];

export function attachGame(wss, options = {}) {
  const speed = options.speed ?? 1; // tests use a small number to run fast
  const mkDeck = options.makeDeck || makeDeck; // tests can inject a fixed card order
  const ms = (n) => Math.max(1, Math.round(n * speed));
  const rooms = new Map();

  const send = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const everyone = (room) => [...room.people.values()];
  const players = (room) => everyone(room).sort((a, b) => a.seat - b.seat);
  const inPlay = (room) => STREETS.includes(room.phase);

  function newCode() {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += letters[Math.floor(Math.random() * letters.length)];
      if (!rooms.has(c)) return c;
    }
  }

  // ---------- timers ----------
  function clearTimer(room) {
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
    room.deadline = 0;
  }
  function schedule(room, delay, fn, visible = false) {
    clearTimer(room);
    if (visible) room.deadline = Date.now() + delay;
    room.timer = setTimeout(() => { room.timer = null; room.deadline = 0; fn(); }, delay);
  }

  // ---------- views ----------
  const potTotal = (room) => room.hand.reduce((a, p) => a + p.total, 0);
  const isPublic = (room, p) => p.shown || (room.reveal && !p.folded);

  function options_(room, p) {
    const toCall = Math.min(p.money, room.currentBet - p.bet);
    let max = p.bet + p.money;
    if (room.settings.limit === 'potlimit') max = Math.min(max, room.currentBet + potTotal(room) + (room.currentBet - p.bet));
    const min = Math.min(max, room.currentBet ? room.currentBet + room.minRaise : room.blinds[1]);
    const others = room.hand.some((q) => q !== p && !q.folded && !q.allIn);
    const canRaise = !p.acted && others && p.bet + p.money > room.currentBet;
    return { toCall, canRaise, minTo: min, maxTo: max };
  }

  // Each player gets their own view: other people's cards are never sent until they are public.
  function view(room, viewer) {
    const mine = inPlay(room) && room.turnId === viewer.id;
    return {
      t: 'state',
      code: room.code,
      hostId: room.hostId,
      phase: room.phase,
      handNo: room.handNo,
      settings: room.settings,
      blinds: room.blinds,
      timeLeft: room.deadline ? Math.max(0, room.deadline - Date.now()) : 0,
      turn: room.turnId,
      button: room.button,
      board: room.board,
      pot: potTotal(room),
      currentBet: room.currentBet,
      winners: room.winners,
      actions: mine ? options_(room, viewer) : null,
      seats: players(room).map((p) => {
        const dealt = room.hand.includes(p);
        const pub = isPublic(room, p);
        const own = p === viewer;
        return {
          id: p.id, name: p.name, seat: p.seat, isHost: p.isHost, connected: p.connected,
          money: p.money, net: p.money + (inPlay(room) && dealt ? p.total : 0) - p.invested,
          dealt, folded: dealt && p.folded, allIn: dealt && p.allIn, bet: dealt ? p.bet : 0,
          last: p.last, public: dealt && pub,
          cards: dealt ? p.cards.map((c) => (own || pub ? c : null)) : [],
          handName: dealt && (own || (pub && room.board.length >= 3)) && p.cards.length ? evaluate([...p.cards, ...room.board]).name : '',
          handRank: own && dealt && p.cards.length ? rankOf(evaluate([...p.cards, ...room.board]).score) : -1,
        };
      }),
    };
  }

  function broadcast(room) {
    for (const p of everyone(room)) send(p.ws, view(room, p));
  }

  const toAll = (room, msg) => { for (const p of everyone(room)) send(p.ws, msg); };
  function say(room, text) {
    const msg = { t: 'chat', system: true, text, ts: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > 50) room.chat.shift();
    toAll(room, msg);
  }

  // ---------- hand flow ----------
  const eligible = (room) => players(room).filter((p) => p.money > 0 && p.connected);
  // players of `list` in seating order, starting just after `seat`
  const after = (list, seat) => [...list].sort((a, b) => ((a.seat - seat - 1 + MAX_SEATS) % MAX_SEATS) - ((b.seat - seat - 1 + MAX_SEATS) % MAX_SEATS));

  function clearHand(room) {
    room.hand = [];
    room.board = [];
    room.winners = [];
    room.reveal = false;
    room.turnId = null;
    room.currentBet = 0;
    for (const p of everyone(room)) Object.assign(p, { cards: [], bet: 0, total: 0, folded: false, allIn: false, acted: false, shown: false, last: '' });
  }

  function post(p, amount) {
    const n = Math.min(p.money, amount);
    p.money -= n;
    p.bet += n;
    p.total += n;
    if (p.money === 0) p.allIn = true;
    return n;
  }

  function startHand(room) {
    clearTimer(room);
    clearHand(room);
    const list = eligible(room);
    if (list.length < 2) {
      room.phase = 'waiting';
      broadcast(room);
      return;
    }
    const s = room.settings;
    room.handNo++;
    const level = s.blindsUp ? Math.floor((room.handNo - 1) / s.blindsUp) : 0;
    const blinds = [s.smallBlind, s.bigBlind].map((b) => b * 2 ** Math.min(level, 12));
    if (s.blindsUp && room.handNo > 1 && blinds[1] !== room.blinds[1]) say(room, `Blinds are now ${blinds[0]} / ${blinds[1]}.`);
    room.blinds = blinds;

    room.button = after(list, room.button)[0].seat;
    const order = after(list, room.button); // first left of the button, button last
    room.hand = order;
    room.deck = mkDeck();
    for (let i = 0; i < 2; i++) for (const p of order) p.cards.push(room.deck.pop());

    const headsUp = order.length === 2;
    const sb = headsUp ? order[1] : order[0]; // heads-up: the button posts the small blind
    const bb = headsUp ? order[0] : order[1];
    post(sb, blinds[0]);
    post(bb, blinds[1]);
    sb.last = 'Small blind';
    bb.last = 'Big blind';
    room.phase = 'preflop';
    room.currentBet = blinds[1];
    room.minRaise = blinds[1];
    broadcast(room);
    const from = bb.seat;
    schedule(room, ms(900 + 250 * order.length * 2), () => advance(room, from));
  }

  // Find who acts next after `seat`, or close the betting round.
  function advance(room, seat) {
    clearTimer(room);
    room.turnId = null;
    const live = room.hand.filter((p) => !p.folded);
    if (live.length === 1) return winUncontested(room, live[0]);
    const able = live.filter((p) => !p.allIn);
    const next = after(able, seat).find((p) => p.bet < room.currentBet || (!p.acted && able.length > 1));
    if (!next) return endStreet(room);
    room.turnId = next.id;
    armTurn(room, next);
    broadcast(room);
  }

  function armTurn(room, p) {
    const auto = () => act(room, p, p.bet >= room.currentBet ? 'check' : 'fold');
    const limit = room.settings.timer * 1000;
    if (!p.connected) schedule(room, Math.min(limit || Infinity, ms(OFFLINE_TURN_MS)), auto, true);
    else if (limit) schedule(room, limit, auto, true);
    else clearTimer(room);
  }

  function act(room, p, action, amount) {
    if (!inPlay(room) || room.turnId !== p.id) return;
    const o = options_(room, p);
    if (action === 'fold') {
      p.folded = true;
      p.last = 'Fold';
    } else if (action === 'check') {
      if (p.bet < room.currentBet) return;
      p.last = 'Check';
    } else if (action === 'call') {
      if (o.toCall <= 0) return;
      post(p, o.toCall);
      p.last = p.allIn ? 'All in' : `Call ${p.bet}`;
    } else if (action === 'raise') {
      const to = Math.round(Number(amount));
      if (!o.canRaise || !Number.isFinite(to) || to <= room.currentBet || to > o.maxTo || to < o.minTo) return;
      const by = to - room.currentBet;
      const opening = room.currentBet === 0;
      post(p, to - p.bet);
      // a full raise reopens the betting; a short all-in does not
      if (by >= room.minRaise) {
        room.minRaise = by;
        for (const q of room.hand) if (q !== p) q.acted = false;
      }
      room.currentBet = to;
      p.last = p.allIn ? `All in ${to}` : `${opening ? 'Bet' : 'Raise'} ${to}`;
    } else return;
    p.acted = true;
    toAll(room, { t: 'act', from: p.id, action: p.allIn && action !== 'fold' ? 'allin' : action });
    room.turnId = null;
    clearTimer(room);
    broadcast(room);
    const seat = p.seat;
    schedule(room, ms(500), () => advance(room, seat));
  }

  function collectBets(room) {
    room.currentBet = 0;
    room.minRaise = room.blinds[1];
    for (const p of room.hand) {
      p.bet = 0;
      p.acted = false;
      if (!p.folded && !p.allIn) p.last = '';
    }
  }

  function dealStreet(room) {
    const next = STREETS[STREETS.indexOf(room.phase) + 1];
    room.phase = next;
    room.deck.pop(); // burn
    for (let i = 0; i < (next === 'flop' ? 3 : 1); i++) room.board.push(room.deck.pop());
  }

  function endStreet(room) {
    const live = room.hand.filter((p) => !p.folded);
    // no more betting possible: turn the hands over and run out the board
    const runOut = live.filter((p) => !p.allIn).length <= 1;
    collectBets(room);
    if (room.phase === 'river') return showdown(room);
    if (runOut && !room.reveal) {
      room.reveal = true;
      broadcast(room);
      schedule(room, ms(1500), () => endStreet(room));
      return;
    }
    dealStreet(room);
    broadcast(room);
    if (room.reveal) schedule(room, ms(1800), () => endStreet(room));
    else schedule(room, ms(1400), () => advance(room, room.button));
  }

  function winUncontested(room, p) {
    const amount = potTotal(room);
    collectBets(room);
    p.money += amount;
    room.winners = [{ id: p.id, amount, hand: '' }];
    say(room, `${p.name} takes the pot of ${amount}.`);
    finishHand(room);
  }

  function showdown(room) {
    room.reveal = true;
    const hands = new Map(room.hand.filter((p) => !p.folded).map((p) => [p.id, evaluate([...p.cards, ...room.board])]));
    const byId = new Map(room.hand.map((p) => [p.id, p]));
    const won = new Map();
    for (const pot of buildPots(room.hand.map((p) => ({ id: p.id, total: p.total, folded: p.folded })))) {
      let best = [];
      for (const pid of pot.eligible) {
        const d = best.length ? compare(hands.get(pid), hands.get(best[0])) : 1;
        if (d > 0) best = [pid]; else if (d === 0) best.push(pid);
      }
      const share = Math.floor(pot.amount / best.length);
      let odd = pot.amount - share * best.length;
      for (const p of room.hand) { // room.hand starts left of the button
        if (!best.includes(p.id)) continue;
        const n = share + (odd-- > 0 ? 1 : 0);
        byId.get(p.id).money += n;
        // a pot only one player could win is just their uncalled chips coming back
        if (pot.eligible.length > 1) won.set(p.id, (won.get(p.id) || 0) + n);
      }
    }
    room.winners = [...won].map(([pid, amount]) => ({ id: pid, amount, hand: hands.get(pid).name }));
    for (const w of room.winners) say(room, `${byId.get(w.id).name} wins ${w.amount} with ${w.hand}.`);
    finishHand(room);
  }

  function finishHand(room) {
    room.phase = 'results';
    room.turnId = null;
    clearTimer(room);
    const left = players(room).filter((p) => p.money > 0);
    if (left.length === 1 && players(room).length > 1) say(room, `${left[0].name} has all the chips!`);
    if (room.settings.autoDeal && eligible(room).length >= 2) schedule(room, ms(RESULTS_MS), () => startHand(room), true);
    broadcast(room);
  }

  // Someone became able to play while the table was stalled.
  function wake(room) {
    if (room.phase === 'waiting' && eligible(room).length >= 2) schedule(room, ms(1500), () => startHand(room), true);
  }

  function rebuy(room, p) {
    p.money += room.settings.startMoney;
    p.invested += room.settings.startMoney;
    say(room, `${p.name} bought back in.`);
    wake(room);
  }
  // all-in players have no chips but are still playing the current hand
  const isBroke = (room, p) => p.money === 0 && !(inPlay(room) && room.hand.includes(p) && !p.folded);

  // ---------- people ----------
  function foldOut(room, p) {
    if (!inPlay(room) || !room.hand.includes(p) || p.folded) return;
    const wasTurn = room.turnId === p.id;
    p.folded = true;
    p.last = 'Fold';
    const live = room.hand.filter((q) => !q.folded);
    if (live.length === 1) { clearTimer(room); room.turnId = null; winUncontested(room, live[0]); }
    else if (wasTurn) advance(room, p.seat);
  }

  function removePerson(room, p) {
    if (p.dropTimer) clearTimeout(p.dropTimer);
    if (p.isHost) {
      toAll(room, { t: 'closed', msg: 'The host left, so the table was closed.' });
      clearTimer(room);
      rooms.delete(room.code);
      return;
    }
    // the player stays in room.hand so the chips they put in remain in the pot
    room.people.delete(p.id);
    say(room, `${p.name} left the table.`);
    foldOut(room, p);
    broadcast(room);
  }

  function onClose(ws) {
    const { room, pid } = ws.ctx || {};
    if (!room) return;
    const p = room.people.get(pid);
    if (!p || p.ws !== ws) return;
    p.ws = null;
    p.connected = false;
    p.dropTimer = setTimeout(() => removePerson(room, p), ms(GRACE_MS));
    if (inPlay(room) && room.turnId === p.id) armTurn(room, p);
    broadcast(room);
  }

  function attach(ws, room, p) {
    p.ws = ws;
    p.connected = true;
    if (p.dropTimer) { clearTimeout(p.dropTimer); p.dropTimer = null; }
    ws.ctx = { room, pid: p.id };
    send(ws, { t: 'joined', you: p.id, token: p.token, code: room.code, chat: room.chat });
  }

  function newPerson(room, name, isHost) {
    const taken = new Set(everyone(room).map((p) => p.name.toLowerCase()));
    let nm = cleanName(name) || 'Player';
    for (let i = 2; taken.has(nm.toLowerCase()); i++) nm = `${cleanName(name).slice(0, 11) || 'Player'} ${i}`;
    const used = new Set(players(room).map((p) => p.seat));
    let seat = 0;
    while (used.has(seat)) seat++;
    const money = room.settings.startMoney;
    const p = {
      id: id(), token: randomBytes(8).toString('hex'), name: nm, isHost, seat,
      ws: null, connected: false, dropTimer: null, money, invested: money,
      cards: [], bet: 0, total: 0, folded: false, allIn: false, acted: false, shown: false, last: '',
      lastChat: 0, lastFun: 0,
    };
    room.people.set(p.id, p);
    return p;
  }

  // ---------- messages ----------
  function handle(ws, m) {
    if (m.t === 'create') {
      if (ws.ctx?.room) return;
      const room = {
        code: newCode(), hostId: '', settings: sanitizeSettings(m.settings), people: new Map(),
        phase: 'lobby', handNo: 0, hand: [], board: [], deck: [], winners: [], reveal: false, turnId: null,
        button: -1, currentBet: 0, minRaise: 0, blinds: [0, 0], timer: null, deadline: 0, chat: [],
      };
      room.blinds = [room.settings.smallBlind, room.settings.bigBlind];
      rooms.set(room.code, room);
      const host = newPerson(room, m.name, true);
      room.hostId = host.id;
      attach(ws, room, host);
      broadcast(room);
      return;
    }
    if (m.t === 'join') {
      if (ws.ctx?.room) return;
      const room = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!room) return send(ws, { t: 'error', msg: 'No table with that code.' });
      if (players(room).length >= MAX_SEATS) return send(ws, { t: 'error', msg: `That table is full (${MAX_SEATS} players).` });
      const p = newPerson(room, m.name, false);
      attach(ws, room, p);
      say(room, `${p.name} sat down.`);
      wake(room);
      broadcast(room);
      return;
    }
    if (m.t === 'resume') {
      if (ws.ctx?.room) return;
      const room = rooms.get(String(m.code || '').toUpperCase());
      const p = room && everyone(room).find((q) => q.token === m.token);
      if (!p) return send(ws, { t: 'error', msg: 'Could not rejoin: the table is gone.', fatal: true });
      if (p.ws && p.ws !== ws) { p.ws.ctx = null; p.ws.close(); }
      attach(ws, room, p);
      if (inPlay(room) && room.turnId === p.id) armTurn(room, p);
      wake(room);
      broadcast(room);
      return;
    }

    const { room, pid } = ws.ctx || {};
    if (!room) return;
    const p = room.people.get(pid);
    if (!p) return;
    const s = room.settings;
    const err = (msg) => send(ws, { t: 'error', msg });
    const fun = () => { const now = Date.now(); if (now - p.lastFun < ms(1200)) return false; p.lastFun = now; return true; };

    switch (m.t) {
      case 'chat': {
        const text = String(m.text ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);
        const now = Date.now();
        if (!text || now - p.lastChat < ms(400)) return;
        p.lastChat = now;
        const msg = { t: 'chat', from: p.id, name: p.name, host: p.isHost, text, ts: now };
        room.chat.push(msg);
        if (room.chat.length > 50) room.chat.shift();
        toAll(room, msg);
        break;
      }
      case 'react':
        if (REACTIONS.includes(m.e) && fun()) toAll(room, { t: 'react', from: p.id, e: m.e });
        break;
      case 'throw':
        if (THROWABLES.includes(m.e) && room.people.has(m.to) && m.to !== p.id && fun()) toAll(room, { t: 'throw', from: p.id, to: m.to, e: m.e });
        break;
      case 'leave':
        ws.ctx = null;
        removePerson(room, p);
        break;
      case 'settings':
        if (!p.isHost || room.phase !== 'lobby') return err('Settings can only be changed in the lobby.');
        room.settings = sanitizeSettings(m.settings, s);
        room.blinds = [room.settings.smallBlind, room.settings.bigBlind];
        for (const q of players(room)) { q.money = room.settings.startMoney; q.invested = room.settings.startMoney; }
        broadcast(room);
        break;
      case 'start':
        if (!p.isHost || room.phase !== 'lobby') return;
        if (eligible(room).length < 2) return err('You need at least 2 players to start.');
        room.handNo = 0;
        room.button = -1;
        for (const q of players(room)) { q.money = s.startMoney; q.invested = s.startMoney; }
        startHand(room);
        break;
      case 'fold': case 'check': case 'call': case 'raise':
        act(room, p, m.t, m.amount);
        break;
      case 'show':
        if (room.phase !== 'results' || !room.hand.includes(p) || p.shown) return;
        p.shown = true;
        say(room, `${p.name} shows their cards.`);
        broadcast(room);
        break;
      case 'next':
        if (!p.isHost || !['results', 'waiting'].includes(room.phase)) return;
        if (eligible(room).length < 2) return err('Need 2 players with chips.');
        startHand(room);
        break;
      case 'rebuy':
        if (!s.rebuy || room.phase === 'lobby' || !isBroke(room, p)) return;
        rebuy(room, p);
        broadcast(room);
        break;
      case 'refill':
        if (!p.isHost || room.phase === 'lobby') return;
        for (const q of players(room)) if (isBroke(room, q)) rebuy(room, q);
        broadcast(room);
        break;
      case 'lobby':
        if (!p.isHost || room.phase === 'lobby') return;
        if (inPlay(room)) for (const q of room.hand) q.money += q.total; // hand is cancelled, chips go back
        clearTimer(room);
        clearHand(room);
        room.phase = 'lobby';
        room.blinds = [s.smallBlind, s.bigBlind];
        broadcast(room);
        break;
      default:
    }
  }

  wss.on('connection', (ws) => {
    ws.ctx = null;
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m.t !== 'string') return;
      try { handle(ws, m); } catch (e) { console.error(e); }
    });
    ws.on('close', () => onClose(ws));
  });

  const hb = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, 25000);

  return () => {
    clearInterval(hb);
    for (const room of rooms.values()) {
      clearTimer(room);
      for (const p of everyone(room)) if (p.dropTimer) clearTimeout(p.dropTimer);
    }
    rooms.clear();
  };
}
