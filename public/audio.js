// Tiny procedural sound effects (no asset files).
let ctx = null;
let muted = localStorage.getItem('poker-muted') === '1';

function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function tone(freq, dur, { type = 'sine', vol = 0.12, at = 0, slide = 0 } = {}) {
  const a = ac(); if (!a || muted) return;
  const t = a.currentTime + at;
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.08, at = 0) {
  const a = ac(); if (!a || muted) return;
  const n = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, n, a.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = a.createBufferSource(); s.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1800;
  const g = a.createGain(); g.gain.value = vol;
  s.connect(f).connect(g).connect(a.destination); s.start(a.currentTime + at);
}
export const sfx = {
  deal: () => noise(0.09, 0.1),
  flip: () => { noise(0.07, 0.07); tone(500, 0.06, { type: 'triangle', vol: 0.05 }); },
  chip: () => { tone(1800, 0.05, { type: 'square', vol: 0.03 }); tone(1300, 0.07, { type: 'square', vol: 0.03, at: 0.03 }); },
  turn: () => { tone(660, 0.12, { type: 'triangle' }); tone(880, 0.14, { type: 'triangle', at: 0.1 }); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: 'triangle', at: i * 0.09 })),
  lose: () => tone(220, 0.5, { type: 'sawtooth', vol: 0.07, slide: 0.5 }),
  bj: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, { type: 'square', vol: 0.06, at: i * 0.08 })),
  chat: () => tone(900, 0.08, { vol: 0.05 }),
  tick: () => tone(1000, 0.05, { type: 'square', vol: 0.04 }),
};
export const isMuted = () => muted;
export function toggleMute() { muted = !muted; localStorage.setItem('poker-muted', muted ? '1' : '0'); return muted; }
export function unlock() { ac(); }
