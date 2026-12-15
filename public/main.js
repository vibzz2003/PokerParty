import { createScene, SEATS } from './scene.js';
import { sfx, toggleMute, isMuted, unlock } from './audio.js';
import { DECK_STYLES, previewCanvas, drawFace, drawBack } from './cards.js';

const $ = (id) => document.getElementById(id);
const mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
const scene = createScene($('c'), { mobile });
const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const DEFAULTS = { startMoney: 1000, smallBlind: 5, bigBlind: 10, blindsUp: 0, limit: 'nolimit', timer: 30, autoDeal: true, rebuy: true, table: 'green', deckStyle: 'classic' };
const FELT_CSS = { green: '#0f6b3a', blue: '#14407a', red: '#7a1522', black: '#1f2128' };
const REACTIONS = ['👏', '😂', '😎', '😱', '🔥', '🤡', '😭', '🤔'];
const THROWABLES = ['🍅', '🌹', '🍺', '🥚', '💩', '🎯'];

// ---------- backdrop for the menu ----------
scene.sync({ settings: DEFAULTS, board: [], seats: [], winners: [], phase: 'lobby', handNo: 0, pot: 0, button: -1 }, { you: 'x', rel: (s) => s });

// ---------- settings form ----------
function settingsForm(container, values, onChange) {
  const v = { ...DEFAULTS, ...values };
  container.innerHTML = `
    <div class="grid2">
      <label>Starting chips<input data-k="startMoney" type="number" inputmode="numeric" min="100" step="100"></label>
      <label>Turn timer<select data-k="timer"><option value="0">Off (no limit)</option><option value="15">15 sec</option><option value="30">30 sec</option><option value="60">60 sec</option></select></label>
      <label>Small blind<input data-k="smallBlind" type="number" inputmode="numeric" min="1"></label>
      <label>Big blind<input data-k="bigBlind" type="number" inputmode="numeric" min="2"></label>
      <label>Blinds double<select data-k="blindsUp"><option value="0">Never</option><option value="5">Every 5 hands</option><option value="10">Every 10 hands</option><option value="20">Every 20 hands</option></select></label>
      <label>Betting<select data-k="limit"><option value="nolimit">No limit</option><option value="potlimit">Pot limit</option></select></label>
    </div>
    <label>Deck style</label>
    <div class="decks">${Object.entries(DECK_STYLES).map(([k, d]) => `<button type="button" class="dk" data-deck="${k}"><span class="pv"></span><span>${d.name}</span></button>`).join('')}</div>
    <label>Table style</label>
    <div class="swatches">${Object.entries(FELT_CSS).map(([k, c]) => `<button type="button" class="sw" data-table="${k}" style="background:${c}" title="${k}"></button>`).join('')}</div>
    <label class="check"><input data-k="autoDeal" type="checkbox"> Deal the next hand automatically</label>
    <label class="check"><input data-k="rebuy" type="checkbox"> Broke players can buy back in</label>`;
  const get = () => {
    const out = {};
    container.querySelectorAll('[data-k]').forEach((el) => {
      out[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : (el.tagName === 'SELECT' && /^\d+$/.test(el.value) ? Number(el.value) : el.value);
    });
    out.table = container.querySelector('.sw.on')?.dataset.table || 'green';
    out.deckStyle = container.querySelector('.dk.on')?.dataset.deck || 'classic';
    return out;
  };
  container.querySelectorAll('[data-k]').forEach((el) => {
    if (el.type === 'checkbox') el.checked = !!v[el.dataset.k]; else el.value = v[el.dataset.k];
    el.addEventListener('change', () => onChange?.(get()));
  });
  const pickSw = (t) => container.querySelectorAll('.sw').forEach((b) => b.classList.toggle('on', b.dataset.table === t));
  pickSw(v.table);
  const pickDk = (t) => container.querySelectorAll('.dk').forEach((b) => b.classList.toggle('on', b.dataset.deck === t));
  container.querySelectorAll('.dk').forEach((b) => { b.querySelector('.pv').appendChild(previewCanvas(b.dataset.deck)); b.addEventListener('click', () => { pickDk(b.dataset.deck); onChange?.(get()); }); });
  pickDk(v.deckStyle);
  container.querySelectorAll('.sw').forEach((b) => b.addEventListener('click', () => { pickSw(b.dataset.table); onChange?.(get()); }));
  return get;
}
const getCreateSettings = settingsForm($('createSettings'), DEFAULTS);

// ---------- connection ----------
let ws = null, you = null, state = null, leaving = false, retry = 0;
const saved = () => { try { return JSON.parse(sessionStorage.getItem('poker-session')); } catch { return null; } };

function connect(first) {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
  ws = new WebSocket(url);
  ws.onopen = () => { retry = 0; first?.(); };
  ws.onmessage = (e) => onMsg(JSON.parse(e.data));
  ws.onclose = () => {
    if (leaving || !saved()) return;
    const s = saved();
    toast('Connection lost. Reconnecting…');
    setTimeout(() => connect(() => send({ t: 'resume', code: s.code, token: s.token })), Math.min(4000, 800 + retry++ * 600));
  };
}
const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2800);
}

function onMsg(m) {
  if (m.t === 'joined') {
    you = m.you;
    sessionStorage.setItem('poker-session', JSON.stringify({ code: m.code, token: m.token }));
    $('menu').hidden = true; $('hud').hidden = false;
    $('chatLog').innerHTML = ''; m.chat.forEach((c) => addChat(c, true));
    history.replaceState(null, '', `?room=${m.code}`);
  } else if (m.t === 'state') onState(m);
  else if (m.t === 'chat') addChat(m);
  else if (m.t === 'act') (m.action === 'allin' ? sfx.bj : m.action === 'fold' ? sfx.deal : m.action === 'check' ? sfx.tick : sfx.chip)();
  else if (m.t === 'react') react(m.from, m.e);
  else if (m.t === 'throw') hurl(m.from, m.to, m.e);
  else if (m.t === 'error') {
    if (m.fatal) { sessionStorage.removeItem('poker-session'); location.href = '/'; return; }
    $('menuErr').textContent = m.msg; toast(m.msg);
  } else if (m.t === 'closed') {
    sessionStorage.removeItem('poker-session'); leaving = true; toast(m.msg); setTimeout(() => { location.href = '/'; }, 2200);
  }
}

// ---------- menu ----------
$('tabCreate').onclick = () => { $('tabCreate').classList.add('on'); $('tabJoin').classList.remove('on'); $('createBox').hidden = false; $('joinBox').hidden = true; };
$('tabJoin').onclick = () => { $('tabJoin').classList.add('on'); $('tabCreate').classList.remove('on'); $('createBox').hidden = true; $('joinBox').hidden = false; };
$('nameIn').value = localStorage.getItem('poker-name') || '';
const qRoom = new URLSearchParams(location.search).get('room');
if (qRoom && !saved()) { $('codeIn').value = qRoom.toUpperCase().slice(0, 4); $('tabJoin').click(); }

function needName() {
  const n = $('nameIn').value.trim();
  if (!n) { $('menuErr').textContent = 'Pick a name first.'; $('nameIn').focus(); return null; }
  localStorage.setItem('poker-name', n); $('menuErr').textContent = ''; unlock(); return n;
}
$('createBtn').onclick = () => { const n = needName(); if (n) connect(() => send({ t: 'create', name: n, settings: getCreateSettings() })); };
$('joinBtn').onclick = () => {
  const n = needName(); if (!n) return;
  const code = $('codeIn').value.trim().toUpperCase();
  if (code.length !== 4) { $('menuErr').textContent = 'Room codes have 4 letters.'; return; }
  connect(() => send({ t: 'join', name: n, code }));
};
$('codeIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });
$('nameIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') ($('joinBox').hidden ? $('createBtn') : $('joinBtn')).click(); });

// resume after a refresh
if (saved()) { const s = saved(); connect(() => send({ t: 'resume', code: s.code, token: s.token })); }

// ---------- peeking: which of my cards are face up on this screen (never sent anywhere) ----------
let peek = [false, false];
const me = () => state?.seats.find((s) => s.id === you);
const relSeat = (seat) => (seat - (me()?.seat ?? 0) + SEATS) % SEATS;
const viewInfo = () => ({ you, rel: relSeat });

function setPeek(next) {
  const p = me();
  if (!p?.cards.length || (next[0] === peek[0] && next[1] === peek[1])) return;
  peek = next;
  renderHand(p);
  renderControls(state, p, state.hostId === you);
  sfx.flip();
}
const togglePeek = (i) => setPeek(peek.map((v, k) => (k === i ? !v : v)));
const toggleBoth = () => setPeek(peek[0] && peek[1] ? [false, false] : [true, true]);

document.querySelectorAll('.pcard').forEach((b) => { b.onclick = () => togglePeek(Number(b.dataset.i)); });
$('peekBtn').onclick = toggleBoth;
// someone switching tabs or locking the phone puts the cards back down
document.addEventListener('visibilitychange', () => { if (document.hidden && state) setPeek([false, false]); });

let drawn = '';
function renderHand(p) {
  const box = $('myhand');
  box.hidden = !p?.cards.length || state.phase === 'lobby';
  if (box.hidden) { drawn = ''; markRank(-1, ''); return; }
  const key = `${state.handNo}|${state.settings.deckStyle}|${p.cards.map((c) => c.r + c.s).join()}`;
  if (key !== drawn) {
    const fresh = drawn.split('|')[0] !== String(state.handNo);
    drawn = key;
    box.querySelectorAll('.pcard').forEach((el, i) => {
      drawBack(el.querySelector('.back').getContext('2d'), 240, 336, state.settings.deckStyle);
      drawFace(el.querySelector('.face').getContext('2d'), 240, 336, p.cards[i], state.settings.deckStyle);
      if (fresh) { el.classList.remove('deal'); void el.offsetWidth; el.classList.add('deal'); }
    });
  }
  box.querySelectorAll('.pcard').forEach((el, i) => el.classList.toggle('open', peek[i]));
  box.classList.toggle('folded', p.folded);
  box.classList.toggle('winner', state.phase === 'results' && state.winners.some((w) => w.id === you));
  const both = peek[0] && peek[1];
  $('peekBtn').textContent = both ? '🙈 Hide' : '👁 Peek';
  $('handName').textContent = both ? p.handName : '';
  markRank(both ? p.handRank : -1, both ? p.handName : '');
}

// ---------- hand rankings panel ----------
const RANKS = [
  [9, 'Royal Flush', 'AS KS QS JS 10S'], [8, 'Straight Flush', '10H 9H 8H 7H 6H'], [7, 'Four of a Kind', 'QH QS QD QC -5D'],
  [6, 'Full House', 'AD AS AH 7C 7D'], [5, 'Flush', 'AD JD 8D 5D 7D'], [4, 'Straight', '10H 9S 8D 7C 6S'],
  [3, 'Three of a Kind', 'QH QS QD -7C -6S'], [2, 'Two Pair', 'JH JC 9D 9C -2D'], [1, 'One Pair', 'QS QH -6H -9C -2D'],
  [0, 'High Card', 'AH -QS -6S -5D -10C'],
];
const GLYPH = { S: '♠', H: '♥', D: '♦', C: '♣' };
$('rankList').innerHTML = RANKS.map(([n, name, cards]) => `<li data-rank="${n}"><span class="rn">${name}</span><span class="rc">${cards.split(' ').map((c) => {
  const dim = c[0] === '-'; if (dim) c = c.slice(1);
  const s = c.slice(-1);
  return `<i class="${s === 'H' || s === 'D' ? 'red' : ''}${dim ? ' dim' : ''}">${c.slice(0, -1)}${GLYPH[s]}</i>`;
}).join('')}</span></li>`).join('');
function markRank(rank, name) {
  $('rankList').querySelectorAll('li').forEach((li) => li.classList.toggle('on', Number(li.dataset.rank) === rank));
  $('rankNow').textContent = rank >= 0 ? `You have: ${name}` : 'Peek at both cards to see what you have';
}

// ---------- game rendering ----------
let timer = { at: 0, total: 0, key: '', tick: -1 };
let settingsFor = '', settingsTimer = null, raiseTo = 0, raiseKey = '';
const labels = new Map();

function onState(st) {
  const prev = state; state = st;
  const p = me();
  const isHost = st.hostId === you;
  if (prev?.handNo !== st.handNo || st.phase === 'lobby') peek = [false, false];
  scene.sync(st, viewInfo());
  $('codeTxt').textContent = st.code;
  $('roundTxt').textContent = st.handNo && st.phase !== 'lobby' ? `Hand ${st.handNo} · blinds ${st.blinds[0]}/${st.blinds[1]}` : '';

  const tkey = `${st.phase}|${st.turn}|${st.handNo}`;
  if (st.timeLeft > 0) {
    if (timer.key !== tkey || st.timeLeft > timer.total) timer.total = st.timeLeft;
    timer.key = tkey; timer.at = performance.now() + st.timeLeft;
  } else { timer.at = 0; timer.key = tkey; }

  $('popmenu').hidden = true;
  renderLobby(st, isHost);
  renderHand(p);
  renderControls(st, p, isHost);
  renderBoard(st);
  renderLabels(st);
  announce(st, prev);
}

function renderLobby(st, isHost) {
  const lob = st.phase === 'lobby';
  $('lobby').hidden = !lob;
  if (!lob) return;
  $('lobbyCode').textContent = st.code;
  $('lobbyPlayers').innerHTML = st.seats.map((s) => `<span class="chip-tag ${s.isHost ? 'host' : ''}">${s.isHost ? '♛ ' : ''}${esc(s.name)}${s.isHost ? ' (host)' : ''}${s.connected ? '' : ' …'}</span>`).join('');
  const s = st.settings;
  if (isHost) {
    if (settingsFor !== st.code) {
      settingsFor = st.code;
      $('lobbySettings').innerHTML = '<details><summary>Table settings</summary><div id="lobbyForm"></div></details>';
      settingsForm($('lobbyForm'), s, (vals) => { clearTimeout(settingsTimer); settingsTimer = setTimeout(() => send({ t: 'settings', settings: vals }), 250); });
    }
  } else {
    settingsFor = '';
    const open = $('lobbySettings').querySelector('details')?.open ? 'open' : '';
    $('lobbySettings').innerHTML = `<details ${open}><summary>Table settings</summary><div class="setlist">
      <span>Start chips <b>${money(s.startMoney)}</b></span><span>Blinds <b>${s.smallBlind}/${s.bigBlind}</b></span>
      <span>Blinds double <b>${s.blindsUp ? `every ${s.blindsUp} hands` : 'never'}</b></span><span>Betting <b>${s.limit === 'potlimit' ? 'pot limit' : 'no limit'}</b></span>
      <span>Timer <b>${s.timer ? `${s.timer}s` : 'off'}</b></span><span>Next hand <b>${s.autoDeal ? 'automatic' : 'host deals'}</b></span>
      <span>Buy back <b>${s.rebuy ? 'yes' : 'no'}</b></span><span>Deck style <b>${DECK_STYLES[s.deckStyle]?.name || s.deckStyle}</b></span></div></details>`;
  }
  $('startBtn').hidden = !isHost; $('startBtn').disabled = st.seats.length < 2;
  $('lobbyHint').textContent = isHost ? (st.seats.length >= 2 ? `Start when everyone is seated. Up to ${SEATS} players.` : 'Waiting for at least one more player to join…') : 'Waiting for the host to start the game…';
}

function renderControls(st, p, isHost) {
  const a = st.actions;
  $('actBox').hidden = !a;
  if (a) {
    $('callBtn').innerHTML = `${a.toCall ? `Call ${money(a.toCall)}` : 'Check'} <kbd>C</kbd>`;
    $('raiseRow').hidden = $('raiseBtn').hidden = !a.canRaise;
    if (a.canRaise) {
      const key = `${st.handNo}|${st.phase}|${st.currentBet}`;
      if (key !== raiseKey) { raiseKey = key; raiseTo = a.minTo; }
      const slider = $('raiseSlider');
      slider.min = a.minTo; slider.max = a.maxTo; slider.step = 1;
      setRaise(raiseTo);
      // "pot" raise = call first, then raise by the size of the pot
      const potTo = (f) => st.currentBet + Math.round((st.pot + a.toCall) * f);
      const allIn = a.maxTo === p.bet + p.money;
      const presets = [['Min', a.minTo], ['½ pot', potTo(0.5)], ['Pot', potTo(1)], [allIn ? 'All in' : 'Max', a.maxTo]];
      $('presets').innerHTML = presets.map(([n, v]) => `<button type="button" data-v="${v}">${n}</button>`).join('');
      $('presets').querySelectorAll('button').forEach((b) => { b.onclick = () => { setRaise(Number(b.dataset.v)); sfx.chip(); }; });
    }
  }
  const results = st.phase === 'results', idle = results || st.phase === 'waiting';
  const broke = (s) => s.money === 0 && !(s.dealt && !s.folded && !idle);
  $('showBtn').hidden = !(results && p?.cards.length && !p.public);
  $('nextBtn').hidden = !(isHost && idle);
  $('rebuyBtn').hidden = !(p && st.phase !== 'lobby' && broke(p) && st.settings.rebuy);
  $('refillBtn').hidden = !(isHost && st.phase !== 'lobby' && st.seats.some(broke));
  $('lobbyBtn').hidden = !(isHost && idle);
  $('hostBox').hidden = ['showBtn', 'nextBtn', 'rebuyBtn', 'refillBtn', 'lobbyBtn'].every((i) => $(i).hidden);

  const cur = st.seats.find((s) => s.id === st.turn);
  let txt = '';
  if (st.phase === 'waiting') txt = 'Waiting for 2 players with chips…';
  else if (results) {
    txt = st.winners.map((w) => `${w.id === you ? 'You win' : `${st.seats.find((s) => s.id === w.id)?.name ?? 'A player'} wins`} ${money(w.amount)}${w.hand ? ` with ${w.hand}` : ''}`).join(' · ');
  } else if (st.phase !== 'lobby') {
    if (p && !p.dealt) txt = p.money ? 'You join from the next hand' : 'You are out of chips';
    else if (cur) txt = cur.id === you ? 'Your turn' : `${cur.name} is thinking…`;
    if (p?.dealt && p.cards.length && !peek[0] && !peek[1] && st.phase === 'preflop') txt += ' · tap your cards to peek';
  }
  $('status').textContent = txt;
}

function setRaise(v) {
  const a = state.actions; if (!a) return;
  raiseTo = Math.max(a.minTo, Math.min(a.maxTo, Math.round(v)));
  $('raiseSlider').value = raiseTo;
  $('raiseOut').textContent = money(raiseTo);
  const p = me();
  const word = raiseTo === p.bet + p.money ? 'All in' : state.currentBet ? 'Raise to' : 'Bet';
  $('raiseBtn').innerHTML = `${word} ${money(raiseTo)} <kbd>R</kbd>`;
}

function renderBoard(st) {
  const rows = [...st.seats].sort((a, b) => b.net - a.net).map((s) => `<div class="brow ${s.id === you ? 'me' : ''} ${s.connected ? '' : 'off'}"><span class="n">${s.isHost ? '♛ ' : ''}${esc(s.name)}</span><span>${money(s.money)} <span class="${s.net >= 0 ? 'pos' : 'neg'}">${s.net >= 0 ? '+' : '−'}${money(Math.abs(s.net))}</span></span></div>`).join('');
  $('board').innerHTML = `<h3>Players</h3>${rows}`;
}

function labelEl(key) {
  let L = labels.get(key);
  if (!L) { const el = document.createElement('div'); $('labels').appendChild(el); L = { el }; labels.set(key, L); }
  return L;
}

function renderLabels(st) {
  const used = new Set();
  if (st.phase !== 'lobby') {
    for (const s of st.seats) {
      used.add(s.id);
      const L = labelEl(s.id); L.seat = relSeat(s.seat);
      const win = st.phase === 'results' && st.winners.find((w) => w.id === s.id);
      const note = win ? `+${money(win.amount)}` : st.phase === 'results' && s.public ? s.handName : s.last;
      L.el.className = `lbl ${s.id === you ? 'me' : 'other'} ${st.turn === s.id ? 'turn' : ''} ${s.connected ? '' : 'off'} ${s.folded && st.phase !== 'results' ? 'folded' : ''}`;
      const html = `<span class="nm" data-id="${s.id}">${s.isHost ? '♛ ' : ''}${esc(s.name)}</span><span class="mn">${s.money || (s.dealt && !s.folded) ? money(s.money) : 'broke'}</span><span class="st ${win ? 'win' : /All in|Raise|Bet/.test(note) ? 'hot' : ''}">${esc(note)}</span>`;
      if (L.html !== html) { L.html = html; L.el.innerHTML = html; }
    }
    if (st.pot && st.phase !== 'results') {
      used.add('pot');
      const L = labelEl('pot'); L.seat = null; L.el.className = 'lbl pot'; L.el.textContent = `Pot ${money(st.pot)}`;
    }
  }
  for (const [k, L] of [...labels]) if (!used.has(k)) { L.el.remove(); labels.delete(k); }
}

scene.onFrame(() => {
  for (const L of labels.values()) {
    const pt = scene.toScreen(L.seat === null ? scene.potLabel() : scene.seatLabel(L.seat));
    // keep every label on screen; far seats sit above their point, near seats below
    const x = Math.max(44, Math.min(innerWidth - 44, pt.x));
    const dy = L.seat === null ? '-100%' : L.seat > 2 && L.seat < 6 ? '-80%' : '-30%';
    L.el.style.transform = `translate(${x}px, ${Math.max(58, pt.y)}px) translate(-50%, ${dy})`;
    L.el.style.visibility = L.seat === 0 && !$('myhand').hidden ? 'hidden' : '';
  }
  const wrap = $('timerWrap');
  if (timer.at && state && state.phase !== 'results') {
    const left = Math.max(0, timer.at - performance.now());
    wrap.hidden = false;
    $('timerBar').style.transform = `scaleX(${Math.min(1, left / (timer.total || 1))})`;
    const sec = Math.ceil(left / 1000);
    $('timerTxt').textContent = `${sec}s`;
    $('timerBar').classList.toggle('low', sec <= 5);
    if (sec <= 5 && sec > 0 && sec !== timer.tick && state.turn === you) sfx.tick();
    timer.tick = sec;
  } else wrap.hidden = true;
});

// ---------- banners, sounds, reactions ----------
function banner(text, ms = 1800) {
  const b = $('banner'); b.textContent = text; b.classList.add('show');
  clearTimeout(banner.t); banner.t = setTimeout(() => b.classList.remove('show'), ms);
}
function announce(st, prev) {
  if (st.turn === you && prev?.turn !== you) { sfx.turn(); banner('Your turn', 1000); if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(80); }
  if (st.phase === 'results' && prev && prev.phase !== 'results' && st.winners.length) {
    const mine = st.winners.find((w) => w.id === you);
    const top = st.winners[0];
    if (mine) { sfx.win(); banner(`You win ${money(mine.amount)}!`, 2400); }
    else {
      if (me()?.dealt && !me().folded) sfx.lose();
      banner(`${st.seats.find((s) => s.id === top.id)?.name ?? 'A player'} wins`, 2000);
    }
  }
  if (st.phase !== prev?.phase && st.phase === 'flop') banner('Flop', 800);
  if (st.phase !== prev?.phase && st.phase === 'turn') banner('Turn', 800);
  if (st.phase !== prev?.phase && st.phase === 'river') banner('River', 800);
}

// screen point for a player: above my own cards, or their seat on the table
function spot(id) {
  const s = state?.seats.find((x) => x.id === id); if (!s) return null;
  if (id === you && !$('myhand').hidden) { const r = $('handCards').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top }; }
  return scene.toScreen(scene.seatCentre(relSeat(s.seat)));
}
function floater(x, y, text, cls = '', life = 2300) {
  const d = document.createElement('div'); d.className = `float ${cls}`; d.textContent = text;
  d.style.left = `${x}px`; d.style.top = `${y}px`; $('floaters').appendChild(d); setTimeout(() => d.remove(), life);
}
function react(from, e) {
  const p = spot(from); if (!p) return;
  floater(p.x, p.y - 30, e, 'react');
  sfx.chat();
}
function hurl(from, to, e) {
  const a = spot(from), b = spot(to); if (!a || !b) return;
  const d = document.createElement('div'); d.className = 'thrown'; d.textContent = e; $('floaters').appendChild(d);
  const at = (p, lift, rot, scale) => `translate(${p.x - 18}px, ${p.y - 24 - lift}px) rotate(${rot}deg) scale(${scale})`;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const flight = d.animate([{ transform: at(a, 0, 0, 0.6) }, { transform: at(mid, 140, 360, 1.3) }, { transform: at(b, 0, 720, 1) }], { duration: 800, easing: 'ease-in-out', fill: 'forwards' });
  flight.onfinish = () => {
    e === '🌹' || e === '🍺' ? sfx.chat() : sfx.lose();
    d.animate([{ transform: at(b, 0, 0, 1) }, { transform: at(b, 0, 0, 2.2), opacity: 0 }], { duration: 650, delay: e === '🌹' || e === '🍺' ? 600 : 0, fill: 'forwards' }).onfinish = () => d.remove();
    if (e === '🍅' || e === '🥚' || e === '💩') floater(b.x, b.y - 20, 'SPLAT!');
  };
}

$('emoteList').innerHTML = REACTIONS.map((e) => `<button type="button">${e}</button>`).join('');
$('emoteList').querySelectorAll('button').forEach((b) => { b.onclick = () => { send({ t: 'react', e: b.textContent }); $('emoteList').hidden = true; }; });
$('emoteBtn').onclick = () => { $('emoteList').hidden = !$('emoteList').hidden; };

// tap another player's name to throw something at them
$('labels').addEventListener('click', (e) => {
  const tag = e.target.closest('.nm'); const to = tag?.dataset.id;
  if (!to || to === you) return;
  const r = tag.getBoundingClientRect(), pop = $('popmenu');
  pop.innerHTML = THROWABLES.map((x) => `<button type="button">${x}</button>`).join('');
  pop.hidden = false;
  const half = pop.offsetWidth / 2;
  pop.style.left = `${Math.max(half + 6, Math.min(innerWidth - half - 6, r.left + r.width / 2))}px`;
  pop.style.top = `${r.bottom + 40}px`;
  pop.querySelectorAll('button').forEach((b) => { b.onclick = () => { send({ t: 'throw', to, e: b.textContent }); pop.hidden = true; }; });
});
addEventListener('pointerdown', (e) => { if (!e.target.closest('#popmenu, .nm')) $('popmenu').hidden = true; if (!e.target.closest('#emotes')) $('emoteList').hidden = true; });

// ---------- chat ----------
let unread = 0;
function addChat(m, quiet) {
  const el = document.createElement('div');
  el.className = `msg ${m.system ? 'sys' : ''} ${m.host ? 'dealer' : ''}`;
  el.innerHTML = m.system ? esc(m.text) : `<b>${esc(m.name)}</b> ${esc(m.text)}`;
  const log = $('chatLog'); const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 30;
  log.appendChild(el); if (stick) log.scrollTop = log.scrollHeight;
  while (log.children.length > 80) log.firstChild.remove();
  if (quiet) return;
  if (m.from !== you && !m.system) {
    sfx.chat();
    if (mobile && $('chat').classList.contains('closed')) { unread++; $('chatBadge').textContent = unread; $('chatBadge').hidden = false; }
  }
}
$('chatBtn').onclick = () => { $('chat').classList.remove('closed'); unread = 0; $('chatBadge').hidden = true; setTimeout(() => $('chatIn').focus(), 260); $('chatLog').scrollTop = 1e6; };
$('chatClose').onclick = () => $('chat').classList.add('closed');
$('chatForm').onsubmit = (e) => { e.preventDefault(); const t = $('chatIn').value.trim(); if (t) send({ t: 'chat', text: t }); $('chatIn').value = ''; };

// ---------- buttons ----------
$('foldBtn').onclick = () => {
  if (state.actions && !state.actions.toCall && !confirm('You can check for free. Fold anyway?')) return;
  send({ t: 'fold' });
};
$('callBtn').onclick = () => send({ t: state.actions?.toCall ? 'call' : 'check' });
$('raiseBtn').onclick = () => send({ t: 'raise', amount: raiseTo });
$('raiseSlider').oninput = (e) => setRaise(Number(e.target.value));
$('startBtn').onclick = () => { unlock(); send({ t: 'start' }); };
for (const [btn, t] of [['showBtn', 'show'], ['nextBtn', 'next'], ['rebuyBtn', 'rebuy'], ['refillBtn', 'refill'], ['lobbyBtn', 'lobby']]) $(btn).onclick = () => send({ t });
$('camBtn').onclick = () => scene.resetCamera();
$('board').hidden = mobile || innerWidth < 1000;
$('boardBtn').onclick = () => { $('board').hidden = !$('board').hidden; };
$('ranks').hidden = mobile || innerWidth < 1000 || innerHeight < 760;
$('helpBtn').onclick = () => { $('ranks').hidden = !$('ranks').hidden; };
$('soundBtn').onclick = () => { $('soundBtn').textContent = toggleMute() ? '🔇' : '🔊'; };
$('soundBtn').textContent = isMuted() ? '🔇' : '🔊';
$('leaveBtn').onclick = () => {
  if (!confirm(state && state.hostId === you ? 'Leaving closes the table for everyone. Leave?' : 'Leave this table?')) return;
  leaving = true; send({ t: 'leave' }); sessionStorage.removeItem('poker-session'); setTimeout(() => { location.href = '/'; }, 150);
};
async function copyLink() {
  const url = `${location.origin}/?room=${state.code}`;
  try { await navigator.clipboard.writeText(url); toast('Invite link copied'); } catch { prompt('Copy this invite link:', url); }
}
$('codeBtn').onclick = copyLink; $('linkBtn').onclick = copyLink;
addEventListener('keydown', (e) => {
  if (!state || e.repeat || e.metaKey || e.ctrlKey || e.target.tagName === 'SELECT' || (e.target.tagName === 'INPUT' && e.target.type !== 'range')) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); document.activeElement?.blur(); toggleBoth(); }
  else if (k === '1' || k === '2') togglePeek(Number(k) - 1);
  else if (!$('actBox').hidden && k === 'f') $('foldBtn').click();
  else if (!$('actBox').hidden && k === 'c') $('callBtn').click();
  else if (!$('actBox').hidden && k === 'r' && !$('raiseBtn').hidden) $('raiseBtn').click();
});
addEventListener('pointerdown', unlock, { once: true });
