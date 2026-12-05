'use strict';
// =====================================================================
//  ASCII bouquet
//  A big flower bouquet drawn with characters inside a <pre>.
//  Every frame the scene is "painted" into a grid of cells, back to
//  front; then each cell becomes a coloured character.
//  Outlines are found automatically: where two different parts touch,
//  the part in front draws an edge character ( ) / \ | - _ chosen
//  from the direction of the border.
// =====================================================================

// ---------- grid ----------
const COLS = 200;
const ROWS = 100;
const CELL_W = 0.4;            // a character is 0.4 world units wide...
const CELL_H = 0.8;            // ...and 0.8 tall (the world is 80 x 80)
const N = COLS * ROWS;

// One slot per cell. A "part" is one petal, one leaf half, one paper pleat...
const bufId = new Int32Array(N);      // which part covers the cell (0 = nothing)
const bufZ = new Int32Array(N);       // depth of that part (higher = in front)
const bufR = new Float32Array(N);
const bufG = new Float32Array(N);
const bufB = new Float32Array(N);
const bufLight = new Float32Array(N); // 0..1 shading inside the part
const bufRamp = new Uint8Array(N);    // which character ramp fills the part
const bufFlags = new Uint8Array(N);   // bit0: straight outlines, bit1: fixed char wins
const bufCh = new Uint16Array(N);     // fixed character (0 = use the ramp)

const STRAIGHT = 1;
const CHAR_WINS = 2;

// Character ramps from dark to bright (denser glyph = brighter area).
// Few glyphs per ramp: the colour does the shading, the glyphs stay calm.
const RAMPS = [
  '*@@@@',       // 0 petals
  '.,::;',       // 1 paper
  '=###',        // 2 leaves
  '=%%%',        // 3 ribbon
  '+###',        // 4 white petals
  '*%%%%',       // 5 fluffy petals (peony)
  ':;=++',       // 6 front paper
];

// ---------- small math helpers ----------
const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => 1 - Math.pow(1 - clamp(t), 3);          // fast start, soft landing
const phase = (t, start, dur) => clamp((t - start) / dur);   // 0 before start, 1 after start+dur
const mod = (a, n) => ((a % n) + n) % n;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// Deterministic pseudo-random number in [0,1) from an integer.
function hash(n) {
  n = (n ^ 61) ^ (n >>> 16);
  n = Math.imul(n, 9);
  n ^= n >>> 4;
  n = Math.imul(n, 0x27d4eb2d);
  n ^= n >>> 15;
  return (n >>> 0) / 4294967296;
}

function clearBuffers() {
  bufId.fill(0);
  bufZ.fill(-1);
  bufCh.fill(0);
}

function put(idx, id, z, col, light, ramp, flags = 0, ch = 0) {
  bufId[idx] = id;
  bufZ[idx] = z;
  bufR[idx] = col[0];
  bufG[idx] = col[1];
  bufB[idx] = col[2];
  bufLight[idx] = clamp(light);
  bufRamp[idx] = ramp;
  bufFlags[idx] = flags;
  bufCh[idx] = ch;
}

// Visit every cell whose centre lies in a world-space box.
function forCells(x0, y0, x1, y1, fn) {
  const c0 = Math.max(0, Math.floor(x0 / CELL_W));
  const c1 = Math.min(COLS - 1, Math.ceil(x1 / CELL_W));
  const r0 = Math.max(0, Math.floor(y0 / CELL_H));
  const r1 = Math.min(ROWS - 1, Math.ceil(y1 / CELL_H));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) fn(r * COLS + c, (c + 0.5) * CELL_W, (r + 0.5) * CELL_H);
  }
}

// =====================================================================
//  Layout (world units: x 0..80, y 0..80, y grows downwards)
// =====================================================================
const G = { x: 40, y: 63 };        // where all stems are tied together (under the bow)
const APEX = { x: 40, y: 75 };     // tip of the paper cone (for the pleats)
const PAPER_BOTTOM = 69;
const coneHalfWidth = (y) => 3.2 + (PAPER_BOTTOM - y) * 0.75;

const RED_ROSE = [[160, 10, 40], [190, 22, 52], [214, 36, 64], [232, 56, 80], [244, 84, 100]];
const PEACH_ROSE = [[222, 108, 74], [238, 134, 94], [248, 158, 112], [252, 178, 130], [254, 198, 154]];
const PINK_PEONY = [[215, 70, 135], [228, 96, 155], [238, 120, 172], [246, 142, 186], [250, 162, 200], [252, 180, 212], [253, 196, 222], [254, 210, 230]];

// Petal layers listed from the centre outwards.
// wrap    = one petal that wraps around the bud (rose heart)
// scallop = a ring of n rounded petals
const ROSE_LAYERS = [
  { r: 0.13, type: 'wrap', off: 0.0 },
  { r: 0.24, type: 'wrap', off: 2.4 },
  { r: 0.36, type: 'wrap', off: 4.4 },
  { r: 0.6, type: 'scallop', n: 3, off: 0.6, dep: 0.14 },
  { r: 1.0, type: 'scallop', n: 5, off: 0.2, dep: 0.12 },
];
const PEONY_LAYERS = [
  { r: 0.17, type: 'scallop', n: 5, off: 0.3, dep: 0.35, ruf: 0.05 },
  { r: 0.3, type: 'scallop', n: 6, off: 1.1, dep: 0.3, ruf: 0.05 },
  { r: 0.44, type: 'scallop', n: 7, off: 0.5, dep: 0.25, ruf: 0.04 },
  { r: 0.59, type: 'scallop', n: 7, off: 2.0, dep: 0.21, ruf: 0.04 },
  { r: 0.78, type: 'scallop', n: 8, off: 0.9, dep: 0.18, ruf: 0.035 },
  { r: 1.0, type: 'scallop', n: 9, off: 0.4, dep: 0.15, ruf: 0.03 },
];

// Flowers in drawing order (back to front). start = when it begins to open (s).
const FLOWERS = [
  { kind: 'tulip', cx: 10, cy: 27, R: 8.5, rot: -0.42, squash: 1, start: 4.0, dur: 2.2,
    base: [130, 50, 190], tip: [215, 160, 250] },
  { kind: 'tulip', cx: 70, cy: 26, R: 8.5, rot: 0.42, squash: 1, start: 4.3, dur: 2.2,
    base: [240, 130, 20], tip: [255, 225, 90] },
  { kind: 'tulip', cx: 40, cy: 10, R: 8.5, rot: 0.03, squash: 1, start: 4.6, dur: 2.2,
    base: [215, 30, 70], tip: [255, 140, 165] },
  { kind: 'daisy', cx: 23, cy: 15, R: 10.5, rot: -0.25, squash: 0.85, start: 4.8, dur: 2.0, off: 0.1, seed: 3 },
  { kind: 'daisy', cx: 57, cy: 14, R: 10, rot: 0.3, squash: 0.8, start: 5.1, dur: 2.0, off: 0.25, seed: 9 },
  { kind: 'layered', cx: 22, cy: 34, R: 12.5, rot: 0.2, squash: 0.9, start: 3.2, dur: 3.0,
    layers: PEONY_LAYERS, colors: PINK_PEONY, rufN: 11, ramp: 5 },
  { kind: 'layered', cx: 58, cy: 33, R: 12, rot: -0.3, squash: 0.9, start: 3.5, dur: 3.0,
    layers: ROSE_LAYERS, colors: PEACH_ROSE, rufN: 0 },
  { kind: 'layered', cx: 40, cy: 37, R: 13.5, rot: 0.1, squash: 0.92, start: 2.8, dur: 3.2,
    layers: ROSE_LAYERS, colors: RED_ROSE, rufN: 0 },
];

const LEAVES = [
  // back leaves, peeking out between the flowers at the top
  { x: 33, y: 26, ang: -1.95, len: 16, w: 3.2, bend: 0.12, col: [70, 160, 85], start: 2.6 },
  { x: 47, y: 26, ang: -1.15, len: 16, w: 3.2, bend: -0.12, col: [80, 170, 90], start: 2.8 },
  { x: 30, y: 28, ang: -2.6, len: 15, w: 3.0, bend: 0.1, col: [55, 140, 80], start: 2.9 },
  { x: 50, y: 28, ang: -0.55, len: 15, w: 3.0, bend: -0.1, col: [55, 140, 80], start: 3.0 },
  // side leaves
  { x: 26, y: 47, ang: -2.75, len: 22, w: 4.0, bend: 0.12, col: [65, 155, 80], start: 2.2 },
  { x: 54, y: 47, ang: -0.4, len: 22, w: 4.0, bend: -0.12, col: [70, 160, 82], start: 2.4 },
  { x: 20, y: 44, ang: -2.25, len: 16, w: 3.2, bend: 0.1, col: [95, 180, 95], start: 2.5 },
  { x: 60, y: 43, ang: -0.9, len: 16, w: 3.2, bend: -0.1, col: [95, 180, 95], start: 2.7 },
];

const BABY_BREATH = [
  { x: 32, y: 24, start: 6.4 }, { x: 48, y: 23, start: 6.6 },
  { x: 8, y: 40, start: 6.8 }, { x: 72, y: 39, start: 7.0 },
  { x: 40, y: 21, start: 6.5 },
];

// =====================================================================
//  Motion
// =====================================================================
function wind(t, ph) {
  return Math.sin(t * 0.9 + ph) * 0.7 + Math.sin(t * 2.1 + ph * 1.7) * 0.2;
}

// Current position of a flower head: taller stems sway more.
function pose(f, t) {
  const amp = phase(t, 5, 4) * (G.y - f.cy) / 40;
  const w = wind(t, f.cx * 0.05) * amp;
  return { x: f.cx + w, y: f.cy + Math.abs(w) * 0.08, rot: f.rot + w * 0.03 };
}

// World point -> flower-local coordinates (radius 1 = flower size).
function toLocal(f, p, x, y) {
  const dx = x - p.x, dy = y - p.y;
  const c = Math.cos(p.rot), s = Math.sin(p.rot);
  const lx = dx * c + dy * s;
  const ly = (-dx * s + dy * c) / f.squash;
  return [lx / f.R, ly / f.R];
}

// =====================================================================
//  Flowers
// =====================================================================

// Rose and peony: rings of petals that unfold from the centre outwards.
function drawLayered(f, t, zb, ib) {
  const b = phase(t, f.start, f.dur);
  if (b <= 0) return;
  const p = pose(f, t);
  const L = f.layers.length;
  const ext = f.R * 1.15;
  forCells(p.x - ext, p.y - ext, p.x + ext, p.y + ext, (idx, x, y) => {
    const [u, v] = toLocal(f, p, x, y);
    const r = Math.hypot(u, v);
    if (r > 1.15) return;
    const th = Math.atan2(v, u);
    let prev = 0;
    for (let j = 0; j < L; j++) {
      const ly = f.layers[j];
      const open = ease((b - 0.6 * j / (L - 1)) / 0.4);  // inner layers open first
      if (open <= 0) break;
      let target, s, k = 0;
      if (ly.type === 'wrap') {
        s = mod(th - ly.off, TAU) / TAU;                // 0..1 around the bud
        target = ly.r * (0.62 + 0.38 * s);              // a spiral: the seam is the petal's tip
      } else {
        s = Math.abs(Math.cos(ly.n * (th - ly.off) / 2)); // 1 at petal middle, 0 between petals
        target = ly.r * (1 - ly.dep * (1 - Math.sqrt(s)));
        if (ly.ruf) target += ly.ruf * ly.r * Math.sin(f.rufN * th + j * 1.7);
        k = Math.floor(mod(th - ly.off + Math.PI / ly.n, TAU) / (TAU / ly.n));
        target *= 0.92 + 0.12 * hash(k * 17 + j * 101 + f.cx | 0);   // no two petals alike
      }
      const edge = Math.max(prev, prev + (target - prev) * open);
      if (r < edge) {
        const tt = (r - prev) / Math.max(1e-4, edge - prev);  // 0 at the base, 1 at the rim
        let light = 0.1 + 0.9 * Math.pow(tt, 0.6) + 0.12 * (s - 0.5) + 0.05 * (hash(idx) - 0.5);
        if (ly.type === 'wrap') light *= 0.7 + 0.3 * s;
        const col = f.colors[Math.min(j, f.colors.length - 1)];
        put(idx, ib + j * 16 + k + 1, zb + (L - j), col, light, f.ramp || 0);
        return;
      }
      prev = edge;
    }
  });
}

// Daisy: a yellow disc and long white petals that stretch out.
function drawDaisy(f, t, zb, ib) {
  const b = phase(t, f.start, f.dur);
  if (b <= 0) return;
  const p = pose(f, t);
  const open = ease(b);
  const rc = 0.24 * (0.5 + 0.5 * ease(b * 2));    // disc grows first
  const n = 14, step = TAU / n, hwMax = 0.14;
  const ext = f.R * 1.1;
  forCells(p.x - ext, p.y - ext, p.x + ext, p.y + ext, (idx, x, y) => {
    const [u, v] = toLocal(f, p, x, y);
    const r = Math.hypot(u, v);
    if (r > 1.05) return;
    const th = Math.atan2(v, u);
    if (r < rc) {
      const q = r / rc;
      const col = mix([215, 110, 10], [255, 205, 40], q);
      const ring = Math.floor(q * 4) + Math.floor((th + Math.PI) / TAU * 13 + q * 3);
      const ch = q < 0.3 ? '.' : ring % 2 ? '@' : 'o';
      put(idx, ib + 200, zb + 10, col, 0.5 + 0.5 * (1 - q), 0, 0, ch.charCodeAt(0));
      return;
    }
    const k = mod(Math.round((th - f.off) / step), n);
    let d = th - (f.off + k * step);
    d = mod(d + Math.PI, TAU) - Math.PI;
    const along = r * Math.cos(d), perp = r * Math.sin(d);
    const base = rc * 0.8;
    const tip = lerp(rc * 1.05, 0.9 + 0.1 * hash(k * 7 + f.seed), open);
    if (along < base || along > tip) return;
    const s = (along - base) / (tip - base);
    const w = s < 0.55 ? 0.35 + 0.65 * s / 0.55 : Math.sqrt(Math.max(0, 1 - ((s - 0.55) / 0.45) ** 2));
    const hw = hwMax * w * (0.6 + 0.4 * open);
    const ap = Math.abs(perp) / hw;
    if (ap > 1) return;
    let light = (1 - 0.5 * ap * ap) * (0.55 + 0.45 * Math.min(1, s * 2.5));
    if (ap < 0.18 && s > 0.08 && s < 0.8) light -= 0.25;   // central groove of the petal
    light += 0.1 * (hash(idx) - 0.5);
    const col = mix([175, 175, 215], [250, 250, 255], clamp(light + 0.2));
    put(idx, ib + k + 1, zb + (k % 2 ? 2 : 1), col, light, 4);
  });
}

// Tulip seen from the side: a back petal and two front petals that open.
function drawTulip(f, t, zb, ib) {
  const b = phase(t, f.start, f.dur);
  if (b <= 0) return;
  const p = pose(f, t);
  const open = ease(b);
  const hs = 0.35 + 0.65 * open;
  const a = 0.04 + 0.24 * open;
  const petals = [   // front first, so the first hit is the visible one
    { bx: 0.16, by: -0.85, rot: a, w: 0.4, h: 1.6, z: 3, dark: 1.0, id: 3 },
    { bx: -0.16, by: -0.85, rot: -a, w: 0.4, h: 1.6, z: 2, dark: 0.92, id: 2 },
    { bx: 0, by: -0.8, rot: 0, w: 0.42, h: 1.75, z: 1, dark: 0.75, id: 1 },
  ];
  const ext = f.R * 1.3;
  forCells(p.x - ext, p.y - ext, p.x + ext, p.y + ext, (idx, x, y) => {
    const [u, vDown] = toLocal(f, p, x, y);
    const v = -vDown;                               // up is positive inside the tulip
    for (const pt of petals) {
      const du = u - pt.bx, dv = v - pt.by;
      const c = Math.cos(pt.rot), sn = Math.sin(pt.rot);
      const pu = du * c - dv * sn;
      const pv = du * sn + dv * c;
      const s = pv / (pt.h * hs);
      if (s < 0 || s > 1) continue;
      const width = s < 0.4
        ? pt.w * Math.sqrt(1 - ((0.4 - s) / 0.4) ** 2)          // round bottom
        : pt.w * Math.pow(Math.cos((s - 0.4) / 0.6 * Math.PI / 2), 0.8); // pointed tip
      const q = pu / Math.max(1e-4, width);
      if (Math.abs(q) > 1) continue;
      let light = (0.4 + 0.5 * s) * (1 - 0.35 * q * q) + 0.1 * Math.cos(q * Math.PI * 3);
      light = light * pt.dark + 0.1 * (hash(idx) - 0.5);
      put(idx, ib + pt.id, zb + pt.z, mix(f.base, f.tip, s), light, 0);
      return;
    }
  });
}

// =====================================================================
//  Stems, leaves, baby's breath
// =====================================================================

// Point at the bottom of a flower head, where its stem ends.
function stemEnd(f, t) {
  const p = pose(f, t);
  if (f.kind !== 'tulip') return p;
  const d = f.R * 0.8;
  return { x: p.x - Math.sin(p.rot) * d, y: p.y + Math.cos(p.rot) * d };
}

function stampStem(x0, y0, x1, y1, x2, y2, grow, id, z, col) {
  const len = Math.hypot(x2 - x0, y2 - y0) + 1;
  const steps = Math.ceil(len * 4 * grow);
  for (let i = 0; i <= steps; i++) {
    const tt = (i / Math.max(1, steps)) * grow;
    const m = 1 - tt;
    const x = m * m * x0 + 2 * m * tt * x1 + tt * tt * x2;
    const y = m * m * y0 + 2 * m * tt * y1 + tt * tt * y2;
    forCells(x - 0.6, y - 0.5, x + 0.6, y + 0.5, (idx, cx, cy) => {
      const dx = Math.abs(cx - x);
      if (dx > 0.6 || Math.abs(cy - y) > 0.5) return;
      const light = 0.95 - 0.6 * dx / 0.6;
      if (bufId[idx] === id && bufLight[idx] > light) return;
      put(idx, id, z, col, light, 2, STRAIGHT);
    });
  }
}

function drawStems(t, zb, ib) {
  FLOWERS.forEach((f, i) => {
    const grow = ease(phase(t, f.start - 2.0, 1.8));   // the stem reaches the head before it opens
    if (grow <= 0) return;
    const e = stemEnd(f, t);
    const x0 = G.x + (f.cx - G.x) * 0.08, y0 = G.y + 2;
    const x1 = lerp(x0, e.x, 0.3), y1 = lerp(y0, e.y, 0.6);
    stampStem(x0, y0, x1, y1, e.x, e.y, grow, ib + i + 1, zb + 1, [70, 150, 70]);
  });
  // stem ends sticking out under the paper
  const g = ease(phase(t, 0.3, 1.2));
  if (g <= 0) return;
  for (let k = -3; k <= 3; k++) {
    const x0 = G.x + k * 0.6, y0 = G.y, x2 = G.x + k * 1.5, y2 = lerp(G.y, 79.5, g);
    stampStem(x0, y0, lerp(x0, x2, 0.5), lerp(y0, y2, 0.5), x2, y2, 1, ib + 20 + k, zb + 2, [64, 140, 64]);
  }
}

function drawLeaves(list, t, zb, ib) {
  list.forEach((lf, li) => {
    const g = ease(phase(t, lf.start, 1.4));
    if (g <= 0) return;
    const ang = lf.ang + 0.05 * Math.sin(t * 1.1 + li) * phase(t, 5, 3);
    const L = lf.len * g, W = lf.w * (0.3 + 0.7 * g);
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const tx = lf.x + dx * L, ty = lf.y + dy * L;
    forCells(Math.min(lf.x, tx) - W - 2, Math.min(lf.y, ty) - W - 2,
      Math.max(lf.x, tx) + W + 2, Math.max(lf.y, ty) + W + 2, (idx, x, y) => {
        const rx = x - lf.x, ry = y - lf.y;
        const s = rx * dx + ry * dy;                // distance along the midrib
        if (s < 0 || s > L) return;
        const sn = s / L;
        const d = -rx * dy + ry * dx - lf.bend * s * sn * 1.5;  // across, with a curved midrib
        const width = W * Math.pow(Math.sin(Math.PI * Math.pow(sn, 0.8)), 0.75);
        const q = Math.abs(d) / Math.max(1e-4, width);
        if (q > 1) return;
        const half = d < 0 ? 0 : 1;               // two halves: the midrib becomes a line
        const vein = mod(sn * 7 - q * 1.2, 1) < 0.14;
        let light = (half ? 0.62 : 0.45) + 0.3 * q - (vein ? 0.3 : 0) + 0.1 * (hash(idx) - 0.5);
        put(idx, ib + li * 2 + half + 1, zb + li, lf.col, light, 2);
      });
  });
}

function drawBabyBreath(t, zb, ib) {
  BABY_BREATH.forEach((cl, ci) => {
    for (let i = 0; i < 16; i++) {
      if (t < cl.start + i * 0.05) continue;
      const a = hash(ci * 131 + i * 7) * TAU;
      const rad = Math.sqrt(hash(ci * 71 + i * 13)) * 3.2;
      const x = cl.x + Math.cos(a) * rad + wind(t, ci) * 0.15 * phase(t, 5, 4);
      const y = cl.y + Math.sin(a) * rad * 0.7;
      const c = Math.floor(x / CELL_W), r = Math.floor(y / CELL_H);
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
      const ch = i % 3 === 0 ? '*' : i % 3 === 1 ? 'o' : '.';
      put(r * COLS + c, ib + 1, zb + 5, [245, 240, 235], 1, 0, CHAR_WINS, ch.charCodeAt(0));
    }
  });
}

// =====================================================================
//  Wrapping paper and ribbon
// =====================================================================
const revealY = (t) => lerp(80, 4, ease(phase(t, 0, 1.6)));   // paper appears row by row

function drawBackPaper(t, zb, ib) {
  const top = revealY(t);
  forCells(0, 4, 80, G.y, (idx, x, y) => {
    if (y < top) return;
    const dx = x - G.x, dy = G.y - y;
    const r = Math.hypot(dx, dy);
    const phi = Math.atan2(dx, dy);               // 0 = straight up
    if (Math.abs(phi) > 0.75) return;
    if (r > 52 + 1.0 * Math.cos(phi * 16)) return; // wavy top edge
    const sheet = phi > -0.12 ? 1 : 0;             // right sheet lies over the left one
    const f = (phi + 1.2) / 0.3;
    const k = Math.floor(f);                       // pleat number
    const light = 0.35 + 0.25 * (k % 2) + 0.35 * (f - k) + 0.08 * (hash(idx) - 0.5);
    const col = sheet ? [236, 196, 204] : [236, 224, 200];
    put(idx, ib + sheet * 32 + k + 1, zb + sheet, col, light, 1, STRAIGHT);
  });
}

function drawFrontPaper(t, zb, ib) {
  const top = revealY(t);
  forCells(14, 42, 66, PAPER_BOTTOM, (idx, x, y) => {
    if (y < top || y > PAPER_BOTTOM || Math.abs(x - G.x) > coneHalfWidth(y)) return;
    const zig = 0.6 * Math.abs(mod(x * 1.2, 1) - 0.5) * 2;       // pinked edge
    const topL = 45 + (x - 18) * (10 / 34) + zig;
    const topR = 44.5 + (62 - x) * (10.5 / 34) + zig;
    let flap;
    if (y > topR) flap = 1;
    else if (y > topL) flap = 0;
    else return;
    const f = Math.atan2(x - APEX.x, APEX.y - y) / 0.22 + 50;
    const k = Math.floor(f);
    const light = 0.3 + 0.25 * (k % 2) + 0.35 * (f - k) + 0.08 * (hash(idx) - 0.5);
    const col = flap ? [244, 178, 196] : [226, 156, 178];
    put(idx, ib + flap * 64 + k + 1, zb + flap, col, light, 6, STRAIGHT);
  });
}

function drawBow(t, zb, ib) {
  const band = phase(t, 7.2, 0.5);
  const g = ease(phase(t, 7.6, 1.4));
  const satin = [205, 28, 72];
  if (band > 0) {
    forCells(G.x - 10, G.y - 1.3, G.x + 10, G.y + 1.3, (idx, x, y) => {
      const hw = coneHalfWidth(y) + 0.3;
      if (Math.abs(x - G.x) > hw * band) return;
      const light = 0.45 + 0.4 * Math.cos((x - G.x) / hw * Math.PI / 2) + 0.1 * (hash(idx) - 0.5);
      put(idx, ib + 1, zb + 1, satin, light, 3, STRAIGHT);
    });
  }
  if (g <= 0) return;
  const K = { x: G.x, y: G.y };
  forCells(K.x - 14, K.y - 7, K.x + 14, K.y + 14, (idx, x, y) => {
    // knot
    const kx = (x - K.x) / 1.9, ky = (y - K.y) / 1.4;
    if (kx * kx + ky * ky < 1) {
      put(idx, ib + 2, zb + 5, satin, 0.95 - 0.4 * (kx * kx + ky * ky), 3);
      return;
    }
    // two loops
    for (const side of [-1, 1]) {
      const cx = K.x + side * 5.6 * g, cy = K.y - 1.8 * g;
      const a = side * -0.35, c = Math.cos(a), s = Math.sin(a);
      const lx = (x - cx) * c + (y - cy) * s, ly = -(x - cx) * s + (y - cy) * c;
      const A = 5.6 * g, B = 2.9 * g;
      const e = (lx / A) ** 2 + (ly / B) ** 2;
      const hole = ((lx - side * 0.8) / (A * 0.5)) ** 2 + ((ly + 0.2) / (B * 0.42)) ** 2;
      if (e < 1 && hole >= 1) {
        const light = 0.4 + 0.45 * (1 - e) + 0.2 * Math.cos(Math.atan2(ly, lx) * 2) + 0.08 * (hash(idx) - 0.5);
        put(idx, ib + 3 + (side + 1), zb + 4, satin, light, 3);
        return;
      }
    }
    // two tails with a V cut
    for (const side of [-1, 1]) {
      const x0 = K.x + side * 1.0, y0 = K.y + 0.8;
      const x1 = K.x + side * 7.5, y1 = K.y + 11;
      const len = Math.hypot(x1 - x0, y1 - y0) * g;
      const dx = (x1 - x0) / Math.hypot(x1 - x0, y1 - y0), dy = (y1 - y0) / Math.hypot(x1 - x0, y1 - y0);
      const rx = x - x0, ry = y - y0;
      const along = rx * dx + ry * dy, d = -rx * dy + ry * dx;
      const hw = 1.2;
      if (along < 0 || Math.abs(d) > hw) continue;
      if (along > len - 1.2 + 1.2 * Math.abs(d) / hw) continue;
      const light = 0.45 + 0.35 * Math.sin(along * 0.6 + side) + 0.25 * (1 - Math.abs(d) / hw);
      put(idx, ib + 10 + side, zb + 2, satin, light, 3);
      return;
    }
  });
}

// =====================================================================
//  Scene: drawing order, back to front
// =====================================================================
const SCENE = [
  (t, zb, ib) => drawBackPaper(t, zb, ib),
  (t, zb, ib) => drawLeaves(LEAVES.slice(0, 4), t, zb, ib),
  (t, zb, ib) => drawStems(t, zb, ib),
  (t, zb, ib) => drawLeaves(LEAVES.slice(4), t, zb, ib),
  ...FLOWERS.map((f) => (t, zb, ib) => {
    if (f.kind === 'layered') drawLayered(f, t, zb, ib);
    else if (f.kind === 'daisy') drawDaisy(f, t, zb, ib);
    else drawTulip(f, t, zb, ib);
  }),
  (t, zb, ib) => drawBabyBreath(t, zb, ib),
  (t, zb, ib) => drawFrontPaper(t, zb, ib),
  (t, zb, ib) => drawBow(t, zb, ib),
];

// =====================================================================
//  Turning the grid into coloured characters
// =====================================================================
const sameId = (c, r, id) => (c >= 0 && c < COLS && r >= 0 && r < ROWS && bufId[r * COLS + c] === id ? 1 : 0);

// Pick an outline character from the direction of the border (Sobel filter).
function edgeChar(c, r, id, straight) {
  const s = (dc, dr) => sameId(c + dc, r + dr, id);
  const gx = s(1, -1) + 2 * s(1, 0) + s(1, 1) - s(-1, -1) - 2 * s(-1, 0) - s(-1, 1);
  const gy = s(-1, 1) + 2 * s(0, 1) + s(1, 1) - s(-1, -1) - 2 * s(0, -1) - s(1, -1);
  // a cell is twice as tall as wide: rescale so the angle is a real one
  const nx = gx, ny = gy / 2;
  if (nx === 0 && ny === 0) return straight ? '|' : 'o';
  const sector = mod(Math.round(Math.atan2(ny, nx) / (Math.PI / 4)), 8); // where the inside is
  switch (sector) {
    case 0: return straight ? '|' : '(';
    case 1: return '/';
    case 2: return straight ? '-' : '-';
    case 3: return '\\';
    case 4: return straight ? '|' : ')';
    case 5: return '/';
    case 6: return '_';
    default: return '\\';
  }
}

const ESC = { '<': '&lt;', '>': '&gt;', '&': '&amp;' };
const q8 = (v) => Math.max(0, Math.min(255, Math.round(v / 8) * 8));
const hex = (r, g, b) => '#' + ((1 << 24) | (q8(r) << 16) | (q8(g) << 8) | q8(b)).toString(16).slice(1);

function render(t) {
  clearBuffers();
  SCENE.forEach((draw, i) => draw(t, i * 64, (i + 1) * 256));

  const out = [];
  let current = null;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const idx = r * COLS + c;
      const id = bufId[idx];
      let ch = ' ', color = null;
      if (id === 0) {
        // twinkling stars in the empty background
        const h = hash(idx * 3 + 1);
        if (h < 0.012 && t > 1) {
          const tw = 0.5 + 0.5 * Math.sin(t * (1.5 + h * 150) + h * 900);
          if (tw > 0.35) {
            ch = tw > 0.85 ? '*' : tw > 0.6 ? '+' : '.';
            color = hex(255 * tw * 0.8, 225 * tw * 0.8, 160 * tw * 0.8);
          }
        }
      } else {
        const z = bufZ[idx];
        const flags = bufFlags[idx];
        let edge = false, silhouette = false;
        const nb = [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]];
        for (const [nc, nr] of nb) {
          const inside = nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS;
          const nid = inside ? bufId[nr * COLS + nc] : 0;
          if (nid === id) continue;
          const nz = nid ? bufZ[nr * COLS + nc] : -1;
          if (nz < z || (nz === z && nid < id)) {
            edge = true;
            if (nid === 0) silhouette = true;
          }
        }
        const light = bufLight[idx];
        let k;
        if (bufCh[idx] && (flags & CHAR_WINS || !edge)) {
          ch = String.fromCharCode(bufCh[idx]);
          k = 0.5 + 0.6 * light;
        } else if (edge) {
          ch = edgeChar(c, r, id, flags & STRAIGHT);
          k = flags & STRAIGHT ? 0.75 : -0.3;     // petal rims catch the light
        } else {
          const glyphs = RAMPS[bufRamp[idx]];
          ch = glyphs[Math.min(glyphs.length - 1, Math.floor(light * glyphs.length))];
          const ramp = bufRamp[idx];
          if (ramp === 1) k = 0.25 + 0.35 * light;                                  // back paper recedes
          else if (ramp === 6) k = 0.45 + 0.5 * light;
          else if (ramp === 4) k = 0.55 + 0.5 * light;                              // white petals stay white
          else k = 0.22 + 0.9 * light;
        }
        // k < 0 means "lighten towards white" instead of "darken"
        if (k < 0) color = hex(lerp(bufR[idx], 255, -k), lerp(bufG[idx], 255, -k), lerp(bufB[idx], 255, -k));
        else color = hex(bufR[idx] * k, bufG[idx] * k, bufB[idx] * k);
      }
      if (color !== current && ch !== ' ') {
        if (current) out.push('</span>');
        out.push('<span style="color:' + color + '">');
        current = color;
      }
      out.push(ESC[ch] || ch);
    }
    out.push('\n');
  }
  if (current) out.push('</span>');
  return out.join('');
}

// =====================================================================
//  Page: fit the grid to the window, animate, replay
// =====================================================================
if (typeof document !== 'undefined') {
const art = document.getElementById('art');
const caption = document.getElementById('caption');
const message = new URLSearchParams(location.search).get('msg') || 'rozza';

function fit() {
  const probe = document.createElement('span');
  probe.style.cssText = 'font: 100px ' + getComputedStyle(art).fontFamily + '; position: absolute; visibility: hidden; white-space: pre';
  probe.textContent = 'M'.repeat(50);
  document.body.appendChild(probe);
  const ratio = probe.getBoundingClientRect().width / 50 / 100;   // char width / font size
  probe.remove();
  const lines = ROWS + 3;
  const size = Math.min(innerWidth * 0.97 / (COLS * ratio), innerHeight * 0.96 / (lines * 2 * ratio));
  art.style.fontSize = size + 'px';
  art.style.lineHeight = 2 * ratio * size + 'px';                 // cell exactly twice as tall as wide
  caption.style.fontSize = size * 1.8 + 'px';
}

// For testing: ?t=12 freezes the animation at that second.
const frozenParam = new URLSearchParams(location.search).get('t');
const frozen = frozenParam === null ? null : parseFloat(frozenParam);

let t0 = performance.now();
let lastFrame = 0;
function frame(now) {
  if (frozen === null) requestAnimationFrame(frame);
  if (frozen === null && now - lastFrame < 33) return;   // about 30 frames per second is plenty
  lastFrame = now;
  const t = frozen === null ? (now - t0) / 1000 : frozen;
  art.innerHTML = render(t);
  const typed = Math.floor(Math.max(0, t - 9) * 12);
  const cursor = typed < message.length && t > 9 && (t * 3) % 1 < 0.5 ? '_' : '';
  caption.textContent = message.slice(0, typed) + cursor;
}

// ---------- start and music ----------
// Browsers only allow sound after the visitor clicks, taps or presses a key,
// so the page waits for that first gesture and then starts flowers and music
// together. Later gestures restart both from the beginning.
const song = document.getElementById('song');
const hint = document.getElementById('hint');
const startButton = document.getElementById('start');   // transparent, covers the screen
let started = false;

function start() {
  t0 = performance.now();
  if (started) {
    song.load();                       // rewind: load() works even where seeking does not
  } else {
    started = true;
    startButton.classList.add('started');
    hint.textContent = 'tocca o spazio: ricomincia';
    requestAnimationFrame(frame);
  }
  song.play().catch(() => {});         // a missing song.mp3 just means silence
}

// detail === 0 means the click came from the keyboard: keydown below handles that
startButton.addEventListener('click', (e) => { if (e.detail !== 0) start(); });
addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter' || e.key === 'r') { e.preventDefault(); start(); }
});
addEventListener('resize', fit);
fit();
if (frozen !== null) {
  startButton.hidden = true;
  requestAnimationFrame(frame);        // test mode: draw the still frame, no music
}
}

if (typeof module !== 'undefined') module.exports = { render, COLS, ROWS };
