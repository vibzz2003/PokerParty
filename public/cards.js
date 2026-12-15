import * as THREE from 'three';

const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
let anisotropy = 4;
export const setAnisotropy = (n) => { anisotropy = n; };

// Each deck style: face colours and a card-back design.
export const DECK_STYLES = {
  classic: { name: 'Classic', paper: '#f8f6ef', edge: '#cfc9b8', ink: '#15171c', red: '#c8202f', font: 'Georgia, "Times New Roman", serif', pip: 1,
    back: { bg: '#1d3f9a', dark: '#102765', line: '#8fb1ff', mark: '♠', pattern: 'lattice' } },
  royal: { name: 'Royal Gold', paper: '#fbf3dc', edge: '#c9a13b', ink: '#1a1f45', red: '#a31a2c', font: 'Georgia, "Times New Roman", serif', pip: 1, frame: '#c9a13b',
    back: { bg: '#14141a', dark: '#0a0a0e', line: '#e0b84c', mark: '♛', pattern: 'lattice' } },
  neon: { name: 'Neon Night', paper: '#10142a', edge: '#2d3a7a', ink: '#33e0ff', red: '#ff3d9a', font: '"Trebuchet MS", "Segoe UI", sans-serif', pip: 1, glow: true,
    back: { bg: '#0b0e22', dark: '#161c45', line: '#33e0ff', mark: '♦', pattern: 'grid' } },
  minimal: { name: 'Minimal', paper: '#ffffff', edge: '#dcdcdc', ink: '#222222', red: '#e0392d', font: '"Helvetica Neue", Arial, sans-serif', pip: 0.8,
    back: { bg: '#2b2f36', dark: '#2b2f36', line: '#ffffff', mark: '●', pattern: 'plain' } },
  vintage: { name: 'Vintage', paper: '#ecdcb4', edge: '#b59a62', ink: '#3b2a1a', red: '#a1301f', font: '"Palatino Linotype", Palatino, Georgia, serif', pip: 1, frame: '#8a6d3b',
    back: { bg: '#8c2a1e', dark: '#5c1810', line: '#f0cf8a', mark: '❖', pattern: 'dots' } },
  emerald: { name: 'Emerald', paper: '#f2f7f1', edge: '#9db8a0', ink: '#10261c', red: '#c23b3b', font: 'Georgia, serif', pip: 1,
    back: { bg: '#0f6b4a', dark: '#084231', line: '#b6f0d3', mark: '♣', pattern: 'lattice' } },
};
export const styleKey = (k) => (DECK_STYLES[k] ? k : 'classic');

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

export function drawFace(g, W, H, card, styleName) {
  const st = DECK_STYLES[styleKey(styleName)];
  g.clearRect(0, 0, W, H);
  g.fillStyle = st.paper; roundRect(g, 0, 0, W, H, W * 0.07); g.fill();
  g.strokeStyle = st.edge; g.lineWidth = W * 0.016; g.stroke();
  if (st.frame) { g.strokeStyle = st.frame; g.lineWidth = W * 0.01; roundRect(g, W * 0.045, W * 0.045, W * 0.91, H - W * 0.09, W * 0.04); g.stroke(); }
  const red = card.s === 'H' || card.s === 'D';
  const col = red ? st.red : st.ink;
  g.fillStyle = col; g.strokeStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (st.glow) { g.shadowColor = col; g.shadowBlur = W * 0.05; }
  const rankFont = `bold ${W * 0.36}px ${st.font}`, suitFont = `${W * 0.28}px "Segoe UI Symbol", "Apple Symbols", serif`;
  const corner = () => { g.font = rankFont; g.fillText(card.r, W * 0.2, H * 0.1); g.font = suitFont; g.fillText(SUIT[card.s], W * 0.2, H * 0.21); };
  corner();
  g.save(); g.translate(W, H); g.rotate(Math.PI); corner(); g.restore();
  const face = ['J', 'Q', 'K'].includes(card.r);
  g.font = `${W * (face ? 0.46 : card.r === 'A' ? 0.62 : 0.4) * st.pip}px "Segoe UI Symbol", "Apple Symbols", serif`;
  g.fillText(SUIT[card.s], W / 2, H / 2);
  if (face) {
    g.lineWidth = W * 0.012; g.strokeRect(W * 0.3, H * 0.2, W * 0.4, H * 0.6);
    g.font = `bold ${W * 0.16}px ${st.font}`; g.fillText(card.r, W / 2, H * 0.27); g.fillText(card.r, W / 2, H * 0.73);
  }
  g.shadowBlur = 0;
}

export function drawBack(g, W, H, styleName) {
  const b = DECK_STYLES[styleKey(styleName)].back;
  const s = W / 160;
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#f8f6ef'; roundRect(g, 0, 0, W, H, 11 * s); g.fill();
  g.fillStyle = b.bg; roundRect(g, 9 * s, 9 * s, W - 18 * s, H - 18 * s, 7 * s); g.fill();
  g.save(); roundRect(g, 9 * s, 9 * s, W - 18 * s, H - 18 * s, 7 * s); g.clip();
  g.strokeStyle = b.line; g.fillStyle = b.line; g.lineWidth = 1.5 * s; g.globalAlpha = 0.5;
  if (b.pattern === 'lattice') {
    for (let i = -H; i < W + H; i += 16 * s) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); g.beginPath(); g.moveTo(i, H); g.lineTo(i + H, 0); g.stroke(); }
  } else if (b.pattern === 'grid') {
    for (let i = 0; i < W; i += 14 * s) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, H); g.stroke(); }
    for (let j = 0; j < H; j += 14 * s) { g.beginPath(); g.moveTo(0, j); g.lineTo(W, j); g.stroke(); }
  } else if (b.pattern === 'dots') {
    for (let i = 10 * s; i < W; i += 14 * s) for (let j = 10 * s; j < H; j += 14 * s) { g.beginPath(); g.arc(i, j, 2 * s, 0, 7); g.fill(); }
  }
  g.globalAlpha = 1;
  g.fillStyle = b.dark; g.beginPath(); g.ellipse(W / 2, H / 2, 30 * s, 44 * s, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = b.line; g.lineWidth = 2 * s; g.stroke();
  g.fillStyle = b.line; g.font = `${34 * s}px "Segoe UI Symbol", "Apple Symbols", serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b.mark, W / 2, H / 2 + 2 * s);
  g.restore();
}

const tex = (canvas) => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy; return t; };
const faceCache = new Map();
export function faceTexture(card, hi, style) {
  const key = `${styleKey(style)}${card.r}${card.s}${hi ? 'h' : 'l'}`;
  if (faceCache.has(key)) return faceCache.get(key);
  const W = hi ? 256 : 200, H = hi ? 358 : 280;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  drawFace(cv.getContext('2d'), W, H, card, style);
  const t = tex(cv); faceCache.set(key, t); return t;
}
const backCache = new Map();
export function backTexture(style) {
  const k = styleKey(style);
  if (backCache.has(k)) return backCache.get(k);
  const cv = document.createElement('canvas'); cv.width = 160; cv.height = 224;
  drawBack(cv.getContext('2d'), 160, 224, k);
  const t = tex(cv); backCache.set(k, t); return t;
}

// Small preview image of a deck style (back + K♥ + A♠), used in the settings form.
export function previewCanvas(style) {
  const w = 54, h = 76, cv = document.createElement('canvas');
  cv.width = 150; cv.height = 90;
  const g = cv.getContext('2d');
  const draw = (fn, x, rot) => {
    const c = document.createElement('canvas'); c.width = 160; c.height = 224; fn(c.getContext('2d'));
    g.save(); g.translate(x + w / 2, 48); g.rotate(rot); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 4;
    g.drawImage(c, -w / 2, -h / 2, w, h); g.restore();
  };
  draw((c) => drawBack(c, 160, 224, style), 2, -0.2);
  draw((c) => drawFace(c, 160, 224, { r: 'K', s: 'H' }, style), 36, 0);
  draw((c) => drawFace(c, 160, 224, { r: 'A', s: 'S' }, style), 70, 0.2);
  return cv;
}
