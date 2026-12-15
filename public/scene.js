import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { faceTexture, backTexture, setAnisotropy } from './cards.js';
import { sfx } from './audio.js';

const FELT_Y = 0.36;
const CARD_Y = FELT_Y + 0.03;
const FELTS = { green: 0x0f6b3a, blue: 0x14407a, red: 0x7a1522, black: 0x1f2128 };
const DENOMS = [
  { v: 5000, c: '#d98a1d' }, { v: 500, c: '#7a3fb0' }, { v: 100, c: '#202226' }, { v: 25, c: '#1f8a3f' }, { v: 5, c: '#c62828' }, { v: 1, c: '#1f63c8' },
];
export const SEATS = 8;
const easeOut = (t) => 1 - (1 - t) ** 3;
const clamp01 = (t) => Math.min(1, Math.max(0, t));

export function createScene(canvas, { mobile }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !mobile;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  setAnisotropy(Math.min(renderer.capabilities.getMaxAnisotropy(), mobile ? 2 : 8));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0d14);
  scene.fog = new THREE.FogExp2(0x0b0d14, 0.012);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 140);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
  controls.minPolarAngle = 0.1; controls.maxPolarAngle = 1.25;
  controls.rotateSpeed = 0.6;

  // ---- lights ----
  scene.add(new THREE.HemisphereLight(0xfff0d8, 0x1b1c2e, 0.95));
  const sun = new THREE.DirectionalLight(0xffffff, 1.0);
  sun.position.set(-3, 14, 7);
  if (!mobile) {
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 40 });
    sun.shadow.bias = -0.0005;
  }
  scene.add(sun);
  const lamp = new THREE.SpotLight(0xffd9a0, 1.4, 40, 0.75, 0.6, 1);
  lamp.position.set(0, 14, 0); scene.add(lamp, lamp.target);

  // ---- floor + neon ring ----
  const floor = new THREE.Mesh(new THREE.CircleGeometry(45, 48), new THREE.MeshLambertMaterial({ color: 0x15161f }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -3; scene.add(floor);
  const neon = new THREE.Mesh(new THREE.TorusGeometry(13, 0.07, 8, 96), new THREE.MeshBasicMaterial({ color: 0xf2c14e }));
  neon.rotation.x = Math.PI / 2; neon.position.y = -2.95; scene.add(neon);

  // ---- table (oval, rebuilt when the screen changes between wide and tall) ----
  let compact = false;
  let rx = 8, rz = 5, cardScale = 1.25;
  const table = new THREE.Group(); scene.add(table);
  let felt = null;
  function oval(w, d, color, height, rough) {
    const shape = new THREE.Shape(); shape.absellipse(0, 0, w, d, 0, Math.PI * 2, false);
    const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 72 });
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05 }));
    m.castShadow = !mobile; m.receiveShadow = !mobile; table.add(m);
    return m;
  }
  function buildTable() {
    for (const m of [...table.children]) { table.remove(m); m.geometry.dispose(); }
    oval(rx + 0.8, rz + 0.8, 0x4a2a14, 0.26, 0.45);
    oval(rx + 0.4, rz + 0.4, 0x15161a, 0.32, 0.7);
    felt = oval(rx, rz, FELTS.green, FELT_Y, 0.95);
    const line = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96), new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.4, depthWrite: false }));
    line.rotation.x = -Math.PI / 2; line.scale.set(rx * 0.62, rz * 0.56, 1); line.position.y = FELT_Y + 0.006; table.add(line);
    for (const [x, z] of [[-0.6, -0.5], [0.6, -0.5], [-0.6, 0.5], [0.6, 0.5]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 3, 12), new THREE.MeshStandardMaterial({ color: 0x2a1a0e, roughness: 0.6 }));
      leg.position.set(x * rx, -1.5, z * rz); table.add(leg);
    }
  }

  // Seat k is relative to the viewer: 0 is the near side of the table.
  const seatAt = (k, f) => { const th = (k / SEATS) * Math.PI * 2; return new THREE.Vector3(-Math.sin(th) * rx * f, FELT_Y, Math.cos(th) * rz * f); };
  const potPos = () => new THREE.Vector3(0, FELT_Y, compact ? -2.1 : -1.45);
  const deckPos = () => new THREE.Vector3(compact ? -1.6 : -1.9, FELT_Y + 0.17, compact ? -2.1 : -1.5);
  const MUCK = () => new THREE.Vector3(compact ? 1.6 : 1.9, FELT_Y + 0.1, compact ? -2.1 : -1.5);

  const deck = new THREE.Group();
  deck.add(new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.3, 1.04), new THREE.MeshStandardMaterial({ color: 0xe9e4d3, roughness: 0.6 })));
  const deckTop = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.0), new THREE.MeshLambertMaterial({ map: backTexture('classic') }));
  deckTop.rotation.x = -Math.PI / 2; deckTop.position.y = 0.152; deck.add(deckTop); scene.add(deck);

  // ---- generic tween ----
  const anims = new Set();
  const now = () => performance.now() / 1000;
  function tween(obj, o) {
    obj.userData.anim = {
      t0: now() + (o.delay || 0), dur: o.dur ?? 0.45, arc: o.arc || 0,
      from: obj.position.clone(), to: o.to ? o.to.clone() : obj.position.clone(),
      rf: { x: obj.rotation.x, y: obj.rotation.y, z: obj.rotation.z }, rt: o.rot || null,
      onStart: o.onStart, onDone: o.onDone, started: false,
    };
    if (o.hide) obj.visible = false;
    anims.add(obj);
  }
  function stepAnims() {
    const t = now();
    for (const obj of anims) {
      const a = obj.userData.anim;
      if (t < a.t0) continue;
      if (!a.started) { a.started = true; obj.visible = true; a.onStart?.(); }
      const k = clamp01((t - a.t0) / a.dur), e = easeOut(k);
      obj.position.lerpVectors(a.from, a.to, e);
      obj.position.y += Math.sin(Math.PI * e) * a.arc;
      if (a.rt) {
        obj.rotation.x = a.rf.x + (a.rt.x - a.rf.x) * e;
        obj.rotation.y = a.rf.y + (a.rt.y - a.rf.y) * e;
        obj.rotation.z = a.rf.z + (a.rt.z - a.rf.z) * e;
      }
      if (k >= 1) { anims.delete(obj); obj.userData.anim = null; a.onDone?.(); }
    }
  }

  // ---- cards ----
  const cardGeo = new THREE.BoxGeometry(0.7, 0.012, 1.0);
  const sideMat = new THREE.MeshLambertMaterial({ color: 0xe9e4d3 });
  let backStyle = 'classic';
  let backMat = new THREE.MeshLambertMaterial({ map: backTexture(backStyle) });
  const cards = new Map(); // key -> mesh
  const hi = !mobile;

  function makeCard(key) {
    const m = new THREE.Mesh(cardGeo, [sideMat, sideMat, backMat, backMat, sideMat, sideMat]);
    m.castShadow = !mobile;
    m.userData = { key, face: false };
    m.position.copy(deckPos()); m.rotation.set(0, 0, Math.PI);
    scene.add(m); cards.set(key, m);
    return m;
  }
  function removeCard(m) { scene.remove(m); }
  function dropCard(key) {
    const m = cards.get(key); if (!m) return;
    cards.delete(key);
    tween(m, { to: MUCK(), rot: { x: 0, y: 0.6, z: Math.PI }, dur: 0.45, arc: 0.5, onDone: () => removeCard(m) });
  }
  // A card is "face" when this screen may see it. Face down keeps the face texture off the mesh entirely.
  function setFace(m, card) {
    if (card) m.material[2] = new THREE.MeshLambertMaterial({ map: faceTexture(card, hi, backStyle) });
  }

  function syncCards(state, view) {
    if (state.settings.deckStyle !== backStyle) {
      backStyle = state.settings.deckStyle; backMat = new THREE.MeshLambertMaterial({ map: backTexture(backStyle) });
      deckTop.material.map = backTexture(backStyle);
      for (const m of cards.values()) removeCard(m);
      cards.clear();
    }
    const wanted = [];
    const s = cardScale;
    for (const p of state.seats) {
      // my own cards are the big pair at the bottom of the screen, not on the table
      if (p.id === view.you || !p.cards.length || (p.folded && !p.public)) continue;
      const k = view.rel(p.seat);
      const base = seatAt(k, 0.77);
      for (let i = 0; i < p.cards.length; i++) {
        const up = p.cards[i] && p.public;
        wanted.push({
          key: `${state.handNo}:${p.id}:${i}`, order: i * 10 + k,
          card: up ? p.cards[i] : null, scale: s,
          pos: new THREE.Vector3(base.x + (i ? 0.39 : -0.39) * s, CARD_Y + i * 0.016, base.z),
          yaw: i ? -0.09 : 0.09,
        });
      }
    }
    const spread = compact ? 0.74 : 0.78;
    state.board.forEach((card, i) => wanted.push({
      key: `${state.handNo}:board:${i}`, order: 100 + i, card, scale: s * (compact ? 1 : 1.45),
      pos: new THREE.Vector3((i - 2) * spread * s * (compact ? 1 : 1.45), CARD_Y, compact ? -0.5 : 0), yaw: 0,
    }));
    wanted.sort((a, b) => a.order - b.order);

    const keep = new Set();
    let delay = 0;
    for (const w of wanted) {
      keep.add(w.key);
      let m = cards.get(w.key);
      const rot = { x: 0, y: w.yaw, z: w.card ? 0 : Math.PI };
      if (!m) {
        m = makeCard(w.key);
        setFace(m, w.card);
        m.userData.face = !!w.card;
        tween(m, { to: w.pos, rot, dur: 0.45, arc: 1.2, delay, hide: true, onStart: () => sfx.deal() });
        delay += 0.16;
      } else if (m.userData.face !== !!w.card) {
        setFace(m, w.card);
        m.userData.face = !!w.card;
        tween(m, { to: w.pos, rot, dur: 0.35, arc: 0.8, onStart: () => sfx.flip() });
      } else if (m.userData.anim) {
        m.userData.anim.to.copy(w.pos);
      } else if (m.position.distanceToSquared(w.pos) > 1e-4) {
        tween(m, { to: w.pos, rot, dur: 0.3 });
      }
      m.scale.setScalar(w.scale);
    }
    for (const key of [...cards.keys()]) if (!keep.has(key)) dropCard(key);
  }

  // ---- chips ----
  const chipGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.075, 28);
  const chipMats = new Map();
  function chipMat(d) {
    if (chipMats.has(d.v)) return chipMats.get(d.v);
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d'); g.fillStyle = d.c; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#fff'; g.lineWidth = 10; g.setLineDash([16, 14]); g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke();
    g.setLineDash([]); g.lineWidth = 3; g.beginPath(); g.arc(64, 64, 34, 0, 7); g.stroke();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const side = new THREE.MeshStandardMaterial({ color: d.c, roughness: 0.5 });
    const top = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 });
    const mats = [side, top, top]; chipMats.set(d.v, mats); return mats;
  }
  function buildStack(amount) {
    const grp = new THREE.Group();
    let rest = amount; const cols = [];
    for (const d of DENOMS) { const n = Math.floor(rest / d.v); rest -= n * d.v; if (n) cols.push({ d, n: Math.min(n, 12) }); }
    const used = cols.slice(0, 4);
    used.forEach((col, ci) => {
      for (let k = 0; k < col.n; k++) {
        const c = new THREE.Mesh(chipGeo, chipMat(col.d)); c.castShadow = !mobile;
        c.position.set((ci - (used.length - 1) / 2) * 0.52, 0.04 + k * 0.08, 0);
        grp.add(c);
      }
    });
    return grp;
  }
  const stacks = new Map(); // player id or 'pot' -> { amount, grp }
  function removeStack(key) { const v = stacks.get(key); if (v) { scene.remove(v.grp); stacks.delete(key); } }
  function setStack(key, amount, pos, from) {
    const cur = stacks.get(key);
    if (cur && cur.amount === amount) { if (!cur.grp.userData.anim) cur.grp.position.copy(pos); return; }
    removeStack(key);
    if (!amount) return;
    const grp = buildStack(amount);
    grp.position.copy(from || pos); scene.add(grp);
    if (from) tween(grp, { to: pos, dur: 0.4, arc: 0.7, onStart: () => sfx.chip() });
    stacks.set(key, { amount, grp });
  }
  // send a stack (bet or pot) across the table and remove it on arrival
  function fly(from, to, amount, delay = 0) {
    const grp = buildStack(amount);
    grp.position.copy(from); scene.add(grp);
    tween(grp, { to, dur: 0.6, arc: 1, delay, onStart: () => sfx.chip(), onDone: () => scene.remove(grp) });
  }

  // ---- dealer button ----
  const buttonTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#15171c'; g.font = 'bold 84px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('D', 64, 70);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const dealerChip = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.1, 32), [
    new THREE.MeshStandardMaterial({ color: 0xd8d8d8 }), new THREE.MeshStandardMaterial({ map: buttonTex }), new THREE.MeshStandardMaterial({ color: 0xd8d8d8 }),
  ]);
  dealerChip.visible = false; scene.add(dealerChip);

  // ---- seat rings ----
  const ringGeo = new THREE.RingGeometry(0.9, 1, 48);
  const rings = Array.from({ length: SEATS }, () => {
    const r = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    r.rotation.x = -Math.PI / 2; r.userData.mode = 'off'; scene.add(r); return r;
  });

  // ---- confetti ----
  const bursts = [];
  function burst(pos, colors = [0xf2c14e, 0x3ddc84, 0xffffff, 0xff5c6c]) {
    const n = mobile ? 50 : 110;
    const geo = new THREE.BufferGeometry();
    const p = new Float32Array(n * 3), c = new Float32Array(n * 3), v = [];
    for (let i = 0; i < n; i++) {
      p.set([pos.x, pos.y + 0.5, pos.z], i * 3);
      const col = new THREE.Color(colors[i % colors.length]); c.set([col.r, col.g, col.b], i * 3);
      v.push(new THREE.Vector3((Math.random() - 0.5) * 5, 3 + Math.random() * 5, (Math.random() - 0.5) * 5));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true }));
    scene.add(pts); bursts.push({ pts, v, t: 0 });
  }
  function stepBursts(dt) {
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i]; b.t += dt;
      const a = b.pts.geometry.attributes.position;
      for (let k = 0; k < b.v.length; k++) { b.v[k].y -= 9 * dt; a.setXYZ(k, a.getX(k) + b.v[k].x * dt, Math.max(0.4, a.getY(k) + b.v[k].y * dt), a.getZ(k) + b.v[k].z * dt); }
      a.needsUpdate = true; b.pts.material.opacity = Math.max(0, 1 - b.t / 2);
      if (b.t > 2) { scene.remove(b.pts); b.pts.geometry.dispose(); b.pts.material.dispose(); bursts.splice(i, 1); }
    }
  }

  // ---- state sync ----
  let last = null; // { state, view }
  let paid = '';
  function sync(state, view) {
    const prev = last?.state;
    last = { state, view };
    felt.material.color.setHex(FELTS[state.settings.table] || FELTS.green);
    syncCards(state, view);

    const bySeat = new Map(state.seats.map((p) => [view.rel(p.seat), p]));
    const results = state.phase === 'results';
    for (const p of state.seats) {
      const k = view.rel(p.seat);
      const pos = seatAt(k, k === 0 ? 0.34 : 0.5);
      // bets swept into the middle when the betting round closes
      const before = prev?.seats.find((q) => q.id === p.id);
      if (before?.bet && !p.bet && prev.handNo === state.handNo) fly(pos, potPos(), before.bet);
      setStack(p.id, p.bet, pos, seatAt(k, 0.78));
    }
    for (const key of [...stacks.keys()]) if (key !== 'pot' && !state.seats.some((p) => p.id === key)) removeStack(key);

    const onStreet = state.seats.reduce((a, p) => a + p.bet, 0);
    setStack('pot', results || state.phase === 'lobby' ? 0 : Math.max(0, state.pot - onStreet), potPos());
    if (results && state.winners.length && paid !== `${state.code}:${state.handNo}`) {
      paid = `${state.code}:${state.handNo}`;
      state.winners.forEach((w, i) => {
        const p = state.seats.find((q) => q.id === w.id); if (!p) return;
        const at = seatAt(view.rel(p.seat), 0.55);
        fly(potPos(), at, w.amount, 0.3 + i * 0.25);
        setTimeout(() => burst(at), 900 + i * 250);
      });
    }

    const b = state.seats.find((p) => p.seat === state.button);
    if (b && state.phase !== 'lobby') {
      const k = view.rel(b.seat);
      const th = ((k + 0.3) / SEATS) * Math.PI * 2;
      const to = new THREE.Vector3(-Math.sin(th) * rx * 0.68, FELT_Y + 0.05, Math.cos(th) * rz * 0.68);
      if (!dealerChip.visible) { dealerChip.visible = true; dealerChip.position.copy(to); }
      else if (!dealerChip.userData.anim && dealerChip.position.distanceToSquared(to) > 1e-3) tween(dealerChip, { to, dur: 0.6, arc: 0.6 });
    } else dealerChip.visible = false;

    rings.forEach((r, k) => {
      const p = bySeat.get(k);
      r.userData.mode = !p ? 'off' : state.turn === p.id ? 'turn' : results && state.winners.some((w) => w.id === p.id) ? 'win' : 'off';
      r.position.copy(seatAt(k, 0.77)); r.position.y = FELT_Y + 0.012;
      r.scale.set(cardScale * 1.05, cardScale * 0.85, 1);
    });
  }

  // ---- camera ----
  function resetCamera() {
    const aspect = camera.aspect || 1.6;
    const vf = THREE.MathUtils.degToRad(camera.fov);
    const hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
    const polar = compact ? 0.3 : 0.72;
    const dW = (rx + (compact ? 0.9 : 1.5)) / Math.tan(hf / 2);
    const dH = (rz * Math.cos(polar) + (compact ? 4.6 : 3.4)) / Math.tan(vf / 2);
    const dist = Math.max(dW, dH) * 1.03;
    controls.target.set(0, 0, 0);
    camera.position.set(0, dist * Math.cos(polar), dist * Math.sin(polar));
    controls.minDistance = dist * 0.55; controls.maxDistance = dist * 1.5;
    controls.update();
  }

  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // shift the table up so the hand and buttons at the bottom don't cover it
    camera.setViewOffset(w, h, 0, Math.round(h * (w / h < 0.95 ? 0.11 : 0.1)), w, h);
    camera.updateProjectionMatrix();
    const c = w / h < 0.95;
    if (c !== compact || !felt) {
      compact = c;
      rx = c ? 4.2 : 8; rz = c ? 7 : 4.8; cardScale = c ? 1.15 : 1.3;
      buildTable();
      for (const m of cards.values()) removeCard(m);
      cards.clear();
      for (const key of [...stacks.keys()]) removeStack(key);
      deck.position.copy(deckPos()); deck.scale.setScalar(cardScale);
      dealerChip.visible = false;
      if (last) sync(last.state, last.view);
    }
    resetCamera();
  }
  window.addEventListener('resize', resize);
  resize();

  // ---- frame loop ----
  const tmp = new THREE.Vector3();
  const frameCbs = [];
  let lastT = now();
  function frame() {
    const t = now(), dt = Math.min(0.05, t - lastT); lastT = t;
    stepAnims(); stepBursts(dt);
    for (const r of rings) {
      const m = r.userData.mode, mat = r.material;
      mat.opacity = m === 'turn' ? 0.6 + 0.35 * Math.sin(t * 6) : m === 'win' ? 0.9 : 0;
      mat.color.setHex(m === 'win' ? 0x3ddc84 : 0xffe08a);
    }
    neon.material.color.setHSL(0.12, 0.8, 0.5 + 0.1 * Math.sin(t * 1.5));
    controls.update();
    renderer.render(scene, camera);
    for (const cb of frameCbs) cb();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  function toScreen(v) {
    tmp.copy(v).project(camera);
    return { x: (tmp.x * 0.5 + 0.5) * canvas.clientWidth, y: (-tmp.y * 0.5 + 0.5) * canvas.clientHeight, front: tmp.z < 1 };
  }
  return {
    sync, resetCamera, toScreen,
    onFrame: (cb) => frameCbs.push(cb),
    seatLabel: (k) => seatAt(k, compact ? 1.0 : 1.04),
    seatCentre: (k) => seatAt(k, 0.82),
    potLabel: () => potPos().add(new THREE.Vector3(0, 0, -0.55)),
    isCompact: () => compact,
  };
}
