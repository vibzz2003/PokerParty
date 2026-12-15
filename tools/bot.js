// A simple computer player, for trying the game alone: node tools/bot.js CODE [name] [port]
import WebSocket from 'ws';

const [code, name = 'Bot', port = '3000'] = process.argv.slice(2);
if (!code) { console.error('Usage: node tools/bot.js CODE [name] [port]'); process.exit(1); }

const ws = new WebSocket(`ws://localhost:${port}`);
let you = null, pending = false;
const send = (o) => ws.send(JSON.stringify(o));

ws.on('open', () => send({ t: 'join', name, code }));
ws.on('message', (raw) => {
  const m = JSON.parse(raw);
  if (m.t === 'joined') you = m.you;
  if (m.t === 'closed' || (m.t === 'error' && !you)) { console.log(m.msg); process.exit(); }
  if (m.t !== 'state') return;
  const mine = m.seats.find((s) => s.id === you);
  if (mine && !mine.money && !mine.dealt && m.settings.rebuy && m.phase !== 'lobby') send({ t: 'rebuy' });
  if (!m.actions || pending) return;
  pending = true;
  setTimeout(() => {
    pending = false;
    const a = m.actions, roll = Math.random();
    if (a.canRaise && roll > 0.85) send({ t: 'raise', amount: a.minTo });
    else if (!a.toCall) send({ t: 'check' });
    else send({ t: roll < 0.2 ? 'fold' : 'call' });
    if (roll > 0.93) send({ t: 'react', e: '😎' });
  }, 1200 + Math.random() * 1500);
});
ws.on('close', () => process.exit());
