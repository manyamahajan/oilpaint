'use strict';

/* =====================================================================
   SETTINGS: change these to change how the paint feels.
   Lengths are in CSS pixels, so they look the same on every screen.
   ===================================================================== */
const SETTINGS = {
  brushWidth: 34,      // starting width of the flat brush (the slider changes it)
  phoneScale: 0.62,    // on phones the brush is this fraction of its size
  bristles: 64,        // number of bristles across the brush
  paintLasts: 9000,    // how far one dip of paint goes, in px of stroke
  thickness: 1.5,      // how thick the paint sits: 0.6 = thin, 1.5 = acrylic, 3 = impasto
  smoothness: 0.7,     // 0 = coarse, scratchy bristles; 1 = buttery, almost no grooves
  shine: 0.6,          // strength of the glossy highlights: 0 = matt, 1 = very wet
  shadow: 0.85,        // strength of the shadow that thick paint casts on the white
  pigmentMix: 0.65,    // how paint-like the mixing is: 0 = like light, 1 = like dense pigment
  blend: 0.42,         // how strongly new paint stirs into wet paint under it
  pickUp: 0.014,       // how fast the bristles pick up colour they pass through
  restore: 0.012,      // how fast the brush's own paint comes back
  spacing: 0.8,        // the brush is pressed down once per this many px
  maxPixelRatio: 2,    // sharpness limit, to keep large screens fast
  undoSteps: 40,       // most undo steps kept
  undoMemoryMB: 220    // above this, old steps are dropped (never below 10)
};

const PAINTS = [
  ['lemon yellow', '#f2d532'], ['ochre', '#e09f1e'], ['orange', '#e8602a'],
  ['crimson', '#c4262b'], ['magenta', '#a22c62'], ['violet', '#5b3590'],
  ['ultramarine', '#1c3fae'], ['sky blue', '#3f9ad6'], ['emerald', '#1f8264'],
  ['leaf green', '#86a83a'], ['brown', '#8f5628'], ['ink black', '#1c1d21'],
  ['white', '#fbfaf6']
].map(([name, hex]) => ({
  name, hex, rgb: [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) * 257)
}));

/* ---------- small helpers ---------- */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };

// Smooth 2D noise, 0..1. Everything irregular about the brush comes from this.
const NOISE = new Float32Array(65536);
for (let i = 0, s = 90210; i < 65536; i++) {
  s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
  NOISE[i] = ((s ^ (s >>> 15)) >>> 0) / 4294967296;
}
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = NOISE[y0 | x0], b = NOISE[y0 | x1], c = NOISE[y1 | x0], d = NOISE[y1 | x1];
  return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
}

// Natural log of a 16-bit colour channel, looked up rather than calculated.
const LN = new Float32Array(4096);
for (let i = 0; i < 4096; i++) LN[i] = Math.log(Math.max(i * 16 + 8, 700));

// Pigment mix of one channel: ordinary average blended with a * (b/a)^t.
const PIG = SETTINGS.pigmentMix;
function mixChannel(a, b, t) {
  return (1 - PIG) * (a + (b - a) * t) + PIG * a * Math.exp(t * (LN[b >> 4] - LN[a >> 4]));
}

/* =====================================================================
   THE PAINT LAYER
   For every pixel: height, colour (r, g, b) and cover, 16 bits each.
   ===================================================================== */
const TILE = 64;           // undo is stored in squares this big
const DIRTY = 32;          // redrawing happens in squares this big
const HU = 4096;           // height units per CSS px of paint thickness

function makeLayer(w, h) {
  const n = w * h;
  return { w, h, z: new Uint16Array(n), r: new Uint16Array(n), g: new Uint16Array(n), b: new Uint16Array(n), a: new Uint16Array(n) };
}

const canvas = $('surface');
const ctx = canvas.getContext('2d', { alpha: false });
let S = 1;                 // surface pixels per CSS pixel
let layer = null;
let dirty = null, dw = 0, dh = 0, anyDirty = false;

function pixelRatio() { return clamp(window.devicePixelRatio || 1, 1, SETTINGS.maxPixelRatio); }

// The layer only ever grows, so resizing or rotating never loses paint.
function fitSurface() {
  if (layer && S !== pixelRatio() && !undoStack.length && !redoStack.length) layer = null;
  if (!layer) S = pixelRatio();
  const need = v => Math.ceil(v * S / TILE) * TILE;
  const w = Math.max(need(innerWidth), layer ? layer.w : 0);
  const h = Math.max(need(innerHeight), layer ? layer.h : 0);
  if (layer && layer.w === w && layer.h === h) return;
  const old = layer;
  layer = makeLayer(w, h);
  if (old) for (const k of ['z', 'r', 'g', 'b', 'a'])
    for (let y = 0; y < old.h; y++) layer[k].set(old[k].subarray(y * old.w, (y + 1) * old.w), y * w);
  canvas.width = w; canvas.height = h;
  canvas.style.width = w / S + 'px'; canvas.style.height = h / S + 'px';
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  dw = w / DIRTY; dh = h / DIRTY;
  dirty = new Uint8Array(dw * dh);
  setLight();
  if (old) { markDirty(0, 0, old.w, old.h); redraw(); }
}

function markDirty(x0, y0, x1, y1) {
  // Shadows fall down and to the right, so reach further that way.
  const reach = Math.ceil(7 * S);
  x0 = Math.max(0, (x0 - 2) / DIRTY | 0); y0 = Math.max(0, (y0 - 2) / DIRTY | 0);
  x1 = Math.min(dw - 1, (x1 + reach) / DIRTY | 0); y1 = Math.min(dh - 1, (y1 + reach) / DIRTY | 0);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) dirty[y * dw + x] = 1;
  anyDirty = true;
}

/* =====================================================================
   LIGHT: turns height and colour into pixels. Light is at the top left.
   ===================================================================== */
const LX = -0.50, LY = -0.60, LZ = Math.sqrt(1 - LX * LX - LY * LY);
const HL = Math.hypot(LX, LY, LZ + 1), HX = LX / HL, HY = LY / HL, HZ = (LZ + 1) / HL;
let shadowTaps = [];
function setLight() {
  shadowTaps = [0.7, 1.4, 2.2, 3.1, 4.1, 5.2, 6.4].map((d, i) => ({
    dx: Math.round(d * 0.64 * S), dy: Math.round(d * 0.77 * S), drop: d * 0.13 * HU, w: 0.27 * (1 - i / 8.5)
  }));
}

function shade(L, x0, y0, w, h, out, stride) {
  const { z, r, g, b, a, w: W, h: H } = L;
  const slope = 1.0 * S / (8 * HU), shine = SETTINGS.shine * 255, taps = shadowTaps, nt = taps.length;
  const shadowK = SETTINGS.shadow / HU;
  for (let y = y0; y < y0 + h; y++) {
    const up = y > 0 ? -W : 0, dn = y < H - 1 ? W : 0;
    let o = (y - y0) * stride * 4;
    for (let x = x0; x < x0 + w; x++, o += 4) {
      const i = y * W + x, cover = a[i], z0 = z[i];
      let R = 255, G = 255, B = 255;
      if (cover < 65000) {               // white surface, perhaps in shadow
        let sh = 0;
        for (let k = 0; k < nt; k++) {
          const t = taps[k], sx = x - t.dx, sy = y - t.dy;
          if (sx < 0 || sy < 0) break;
          const over = z[sy * W + sx] - z0 - t.drop;
          if (over > 0) sh += over * t.w;
        }
        if (sh > 0) {
          sh *= shadowK; sh = sh / (1 + sh);
          R -= sh * 118; G -= sh * 130; B -= sh * 146;   // warm grey
        }
      }
      if (cover > 0) {
        const lf = x > 0 ? -1 : 0, rt = x < W - 1 ? 1 : 0;
        const nw = z[i + up + lf], ne = z[i + up + rt], sw = z[i + dn + lf], se = z[i + dn + rt];
        const gx = (ne - nw + 2 * (z[i + rt] - z[i + lf]) + se - sw) * slope;
        const gy = (sw - nw + 2 * (z[i + dn] - z[i + up]) + se - ne) * slope;
        const inv = 1 / Math.sqrt(gx * gx + gy * gy + 1);
        let lit = (-gx * LX - gy * LY + LZ) * inv / LZ;       // 1 = flat paint
        if (lit < 0) lit = 0;
        let sp = (-gx * HX - gy * HY + HZ) * inv;
        let soft = 0, spec = 0;
        if (sp > 0) { sp *= sp; sp *= sp; sp *= sp; soft = sp; sp *= sp; sp *= sp; spec = sp * sp; }
        // soft sheen minus what flat paint already has, plus a small sharp glint
        let hi = (soft - 0.52) * 0.30; if (hi < 0) hi = 0;
        hi = (hi + (spec > 0.16 ? (spec - 0.16) * 0.62 : 0)) * shine;
        let cr = r[i] / 257, cg = g[i] / 257, cb = b[i] / 257;
        if (lit < 1) {                   // shaded sides get deeper in colour, not just greyer
          const q = 1 - lit, d = q * 1.05 / (1 + q * 0.95), e = d * 0.45 / 255;
          cr *= 1 - d - e * (255 - cr); cg *= 1 - d - e * (255 - cg); cb *= 1 - d - e * (255 - cb);
          if (cr < 0) cr = 0; if (cg < 0) cg = 0; if (cb < 0) cb = 0;
        } else {
          const d = (lit - 1) * 0.42;
          cr += (255 - cr) * d * 0.55 + cr * d * 0.3; cg += (255 - cg) * d * 0.55 + cg * d * 0.3; cb += (255 - cb) * d * 0.5 + cb * d * 0.3;
        }
        const k = cover / 65535;
        R += (cr + hi - R) * k; G += (cg + hi - G) * k; B += (cb + hi * 0.97 - B) * k;
      }
      out[o] = R; out[o + 1] = G; out[o + 2] = B; out[o + 3] = 255;
    }
  }
}

// Redraw only the squares that changed, joining neighbours into strips.
const STRIP = 16;
const strip = new ImageData(DIRTY * STRIP, DIRTY);
function redraw() {
  if (!anyDirty) return;
  anyDirty = false;
  for (let ty = 0; ty < dh; ty++) for (let tx = 0; tx < dw; tx++) {
    if (!dirty[ty * dw + tx]) continue;
    let n = 0;
    while (n < STRIP && tx + n < dw && dirty[ty * dw + tx + n]) dirty[ty * dw + tx + n++] = 0;
    shade(layer, tx * DIRTY, ty * DIRTY, n * DIRTY, DIRTY, strip.data, DIRTY * STRIP);
    ctx.putImageData(strip, tx * DIRTY, ty * DIRTY, 0, 0, n * DIRTY, DIRTY);
    tx += n - 1;
  }
}

/* =====================================================================
   UNDO: each step keeps only the squares that it changed.
   ===================================================================== */
const undoStack = [], redoStack = [];
let step = null;           // the step being recorded: Map of square -> old paint

function copyTile(tx, ty) {
  const { w, z, r, g, b, a } = layer, n = TILE * TILE;
  let blank = true;
  for (let y = 0; y < TILE && blank; y++) {
    const p = (ty * TILE + y) * w + tx * TILE;
    for (let x = 0; x < TILE; x++) if (a[p + x] | z[p + x]) { blank = false; break; }
  }
  if (blank) return null;               // bare white costs nothing to remember
  const t = new Uint16Array(n * 5);
  [z, r, g, b, a].forEach((src, c) => {
    for (let y = 0; y < TILE; y++) {
      const p = (ty * TILE + y) * w + tx * TILE;
      t.set(src.subarray(p, p + TILE), c * n + y * TILE);
    }
  });
  return t;
}
function putTile(tx, ty, t) {
  const { w, z, r, g, b, a } = layer, n = TILE * TILE;
  [z, r, g, b, a].forEach((dst, c) => {
    for (let y = 0; y < TILE; y++) {
      const p = (ty * TILE + y) * w + tx * TILE;
      if (t) dst.set(t.subarray(c * n + y * TILE, c * n + (y + 1) * TILE), p); else dst.fill(0, p, p + TILE);
    }
  });
  markDirty(tx * TILE, ty * TILE, (tx + 1) * TILE - 1, (ty + 1) * TILE - 1);
}
function remember(x0, y0, x1, y1) {
  for (let ty = y0 / TILE | 0; ty <= (x1 < 0 ? -1 : y1 / TILE | 0); ty++)
    for (let tx = x0 / TILE | 0; tx <= (x1 / TILE | 0); tx++) {
      const key = ty * 1024 + tx;
      if (!step.has(key)) step.set(key, copyTile(tx, ty));
    }
}
function commitStep() {
  if (step && step.size) {
    undoStack.push(step);
    redoStack.length = 0;
    const size = m => { let b = 0; for (const t of m.values()) if (t) b += t.byteLength; return b; };
    let total = undoStack.reduce((sum, m) => sum + size(m), 0);
    while (undoStack.length > SETTINGS.undoSteps || (undoStack.length > 10 && total > SETTINGS.undoMemoryMB * 1e6))
      total -= size(undoStack.shift());
  }
  step = null;
  updateButtons();
}
function travel(from, to) {
  finishStroke();
  const m = from.pop();
  if (!m) return;
  const back = new Map();
  for (const [key, t] of m) {
    const tx = key % 1024, ty = key / 1024 | 0;
    back.set(key, copyTile(tx, ty));
    putTile(tx, ty, t);
  }
  to.push(back);
  updateButtons();
}
function wipe() {
  finishStroke();
  step = new Map();
  for (let ty = 0; ty < layer.h / TILE; ty++) for (let tx = 0; tx < layer.w / TILE; tx++) {
    const t = copyTile(tx, ty);
    if (t) { step.set(ty * 1024 + tx, t); putTile(tx, ty, null); }
  }
  commitStep();
}

/* =====================================================================
   THE BRUSH
   ===================================================================== */
const N = SETTINGS.bristles;
const brush = {
  paint: null, left: 0, size: SETTINGS.brushWidth,
  angle: -0.9, seed: 0, run: 0,
  // per bristle: length, stickiness, tint, and what it is carrying
  len: new Float32Array(N), lift: new Float32Array(N), tint: new Float32Array(N), jut: new Float32Array(N),
  cr: new Float32Array(N), cg: new Float32Array(N), cb: new Float32Array(N),
  cz: new Float32Array(N), ca: new Float32Array(N),
  // worked out on each press
  z: new Float32Array(N), cover: new Float32Array(N), reach: new Float32Array(N), shadeOf: new Float32Array(N)
};
for (let i = 0; i < N; i++) {
  brush.len[i] = NOISE[i * 7 + 11];
  brush.lift[i] = 0.6 * noise(i / 4.5, 3.3) + 0.4 * NOISE[i * 13 + 5];
  brush.tint[i] = (NOISE[i * 5 + 77] - 0.5) * 0.035 + (noise(i / 6, 9.1) - 0.5) * 0.09;
  brush.jut[i] = (noise(i / 5, 21.7) - 0.5) * 0.9 + (NOISE[i * 3 + 400] - 0.5) * 0.35;
}

function phoneFactor() { return Math.min(innerWidth, innerHeight) < 600 ? SETTINGS.phoneScale : 1; }
function brushWidth() { return brush.size * phoneFactor(); }

function dip(paint) {
  finishStroke();
  brush.paint = paint;
  brush.left = SETTINGS.paintLasts;
  brush.cr.fill(paint.rgb[0]); brush.cg.fill(paint.rgb[1]); brush.cb.fill(paint.rgb[2]);
  brush.cz.fill(0); brush.ca.fill(0);
}

// Lookup table across the brush, finer than the pixels, so grooves stay smooth.
const MAXT = 1024;
const T = {}; for (const k of ['z', 'c', 'off', 'r', 'g', 'b', 'lr', 'lg', 'lb']) T[k] = new Float32Array(MAXT);

/* Press the brush down once, at (x, y) in surface pixels.
   press 0..1 is how firmly; sign is which way along its axis it is moving. */
function pressBrush(x, y, press, sign, widthScale) {
  const width = brushWidth() * widthScale, half = width * S / 2, SM = SETTINGS.smoothness;
  const long = Math.max(1.7, width * 0.125) * S * (0.55 + 0.45 * press);
  const vx = Math.cos(brush.angle), vy = Math.sin(brush.angle), ux = -vy, uy = vx;
  const { w: W, h: H, z, r, g, b, a } = layer;

  // --- 1. how loaded the brush is
  const f = brush.left / SETTINGS.paintLasts;
  const load = smooth(0, 0.42, f), dry = clamp(1 - f / 0.42, 0, 1);
  const cutoff = Math.pow(dry, 0.8) * 1.12 - 0.14, last = clamp(f / 0.03, 0, 1);

  // --- 2. each bristle: groove, cover, and the colour it picks up ahead
  const run = brush.run, seed = brush.seed, zoom = Math.sqrt(width / 34);
  const px = width / N;                                   // px between bristles
  const fine = Math.max(2.3, width * 0.072), broad = Math.max(4.5, width * 0.19);
  const drift = (noise(run / (95 * zoom), seed + 40) - 0.5) * 2.2;
  const own = brush.paint.rgb, pick = SETTINGS.pickUp + 0.07 * (1 - load), back = SETTINGS.restore * Math.sqrt(load);
  const begin = 1 + 0.45 * Math.exp(-run / (5 * zoom));   // a little extra paint where a stroke lands
  for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N * 2 - 1, p = i * px;
    // look just ahead of the bristle
    const ahead = sign * (long * 1.15 + S);
    const sx = Math.round(x + ux * u * half + vx * ahead), sy = Math.round(y + uy * u * half + vy * ahead);
    let under = 0, uz = 0;
    if (sx >= 0 && sy >= 0 && sx < W && sy < H) {
      const j = sy * W + sx;
      under = a[j] / 65535; uz = z[j] / HU;
      if (under > 0.04) {
        const t = pick * under * Math.min(1, 0.35 + uz * 0.6);
        brush.cr[i] = mixChannel(brush.cr[i], r[j], t); brush.cg[i] = mixChannel(brush.cg[i], g[j], t); brush.cb[i] = mixChannel(brush.cb[i], b[j], t);
      }
    }
    if (back > 0) {
      brush.cr[i] = mixChannel(brush.cr[i], own[0], back); brush.cg[i] = mixChannel(brush.cg[i], own[1], back); brush.cb[i] = mixChannel(brush.cb[i], own[2], back);
    }
    brush.cz[i] += (uz - brush.cz[i]) * 0.10;
    brush.ca[i] += (under - brush.ca[i]) * (under > brush.ca[i] ? 0.25 : 0.035);

    // grooves that swell, fade and split along the stroke
    const g1 = noise(p / fine + drift + seed, run / (46 * zoom) + seed);
    const g2 = noise(p / broad + drift * 0.4 + 60 + seed, run / (120 * zoom));
    const fade = noise(p / (broad * 1.5) + 130, run / (70 * zoom) + seed);
    const groove = (g2 - 0.5) * 0.75 + (g1 - 0.5) * (0.35 + 1.1 * fade) + (brush.len[i] - 0.5) * 0.22 * (1 - SM) * Math.min(1, px * 2);
    const rough = groove * (1.55 - 1.15 * SM) * 1.25;

    // slightly raised edges
    const e = (1 - Math.abs(u)) * width, edge = 0.34 * Math.exp(-Math.pow((e - 1.4) / Math.max(1.1, width * 0.035), 2));
    const touch = smooth(0, 0.3, press * 1.32 - brush.lift[i]);

    // dry bristles skip, leaving streaks
    const n = clamp((0.62 * noise(p / (fine * 0.8) + 200 + seed, run / (34 * zoom)) + 0.38 * noise(p / broad + 90 + drift, run / (75 * zoom) + seed) - 0.5) * 1.75 + 0.5, 0, 1);
    const fresh = smooth(cutoff - 0.12, cutoff + 0.14, n) * last;
    // a brush with no paint still drags wet paint a short way
    const drag = brush.ca[i] * smooth(0.02, 0.5, brush.ca[i] - (1 - n) * 0.55) * 0.95;
    const c = Math.max(fresh, drag) * touch;
    const wetZ = SETTINGS.thickness * (0.42 + 0.58 * load) * (0.72 + rough + edge) * begin;
    const dragZ = brush.cz[i] * (0.86 + rough * 0.55);
    brush.z[i] = Math.max(0.04, fresh * wetZ + (1 - fresh) * dragZ + brush.cz[i] * 0.16 * fresh);
    brush.cover[i] = c;
    brush.reach[i] = brush.jut[i] * long * (stroke && stroke.dab ? 0.22 : 0.55);
    brush.shadeOf[i] = 1 + brush.tint[i] + (g2 - 0.5) * 0.07;
  }

  // --- 3. spread the bristles across the table
  const nt = Math.min(MAXT, Math.ceil(half * 4) + 2), toTable = (nt - 1) / (2 * half);
  const wob0 = (noise(run / (17 * zoom), seed + 7) + 0.5 * noise(run / 5.5, seed + 17)) * Math.min(1.5, width * 0.035) * S;
  const wob1 = (noise(run / (17 * zoom), seed + 90) + 0.5 * noise(run / 5.5, seed + 97)) * Math.min(1.5, width * 0.035) * S;
  for (let t = 0; t < nt; t++) {
    const q = clamp(t / (nt - 1) * N - 0.5, 0, N - 1.001), i = q | 0, m = q - i, j = i + 1;
    const d = t / toTable;
    const rim = Math.min(d - wob0, 2 * half - d - wob1);
    const mask = smooth(0, Math.min(half, 2.3 * S), rim);        // clean, soft edge
    T.z[t] = (brush.z[i] + (brush.z[j] - brush.z[i]) * m) * HU * Math.pow(mask, 0.7);
    T.c[t] = (brush.cover[i] + (brush.cover[j] - brush.cover[i]) * m) * smooth(0, 1.3 * S, rim);
    T.off[t] = brush.reach[i] + (brush.reach[j] - brush.reach[i]) * m;
    const s = brush.shadeOf[i] + (brush.shadeOf[j] - brush.shadeOf[i]) * m;
    const R = Math.min(65535, (brush.cr[i] + (brush.cr[j] - brush.cr[i]) * m) * s);
    const G = Math.min(65535, (brush.cg[i] + (brush.cg[j] - brush.cg[i]) * m) * s);
    const B = Math.min(65535, (brush.cb[i] + (brush.cb[j] - brush.cb[i]) * m) * s);
    T.r[t] = R; T.g[t] = G; T.b[t] = B;
    T.lr[t] = LN[R >> 4]; T.lg[t] = LN[G >> 4]; T.lb[t] = LN[B >> 4];
  }

  // --- 4. lay it on the surface
  const lr = long * 1.4;
  const ex = Math.abs(ux) * half + Math.abs(vx) * lr + 1, ey = Math.abs(uy) * half + Math.abs(vy) * lr + 1;
  const x0 = Math.max(0, Math.floor(x - ex)), x1 = Math.min(W - 1, Math.ceil(x + ex));
  const y0 = Math.max(0, Math.floor(y - ey)), y1 = Math.min(H - 1, Math.ceil(y + ey));
  if (x0 > x1 || y0 > y1) return;
  remember(x0, y0, x1, y1);
  markDirty(x0, y0, x1, y1);
  const il = 1 / long, stir = SETTINGS.blend * (1 + 0.5 * (1 - load)), A1 = 1 - PIG;
  for (let py = y0; py <= y1; py++) {
    const dy = py - y;
    // only the part of this row that is under the (turned) brush
    let from = x0 - x, to = x1 - x;
    if (Math.abs(ux) > 1e-3) { const m = -dy * uy / ux, e = half / Math.abs(ux); from = Math.max(from, m - e); to = Math.min(to, m + e); }
    if (Math.abs(vx) > 1e-3) { const m = -dy * vy / vx, e = lr / Math.abs(vx); from = Math.max(from, m - e); to = Math.min(to, m + e); }
    const xa = Math.max(x0, Math.ceil(x + from)), xb = Math.min(x1, Math.floor(x + to));
    for (let qx = xa, i = py * W + xa; qx <= xb; qx++, i++) {
      const dx = qx - x, t = (dx * ux + dy * uy + half) * toTable;
      if (t < 0 || t >= nt - 1) continue;
      const tl = t | 0, tf = t - tl, ti = (t + 0.5) | 0, c = T.c[tl] + (T.c[tl + 1] - T.c[tl]) * tf;
      if (c < 0.004) continue;
      let q = (dx * vx + dy * vy - T.off[ti]) * il; q = 1 - q * q;
      if (q <= 0) continue;
      const k = q * q * 0.50;

      // cover: rises towards the bristle's cover, which keeps edges soft
      const a0 = a[i] / 65535;
      let want = c * (q > 0.55 ? 1 : q / 0.55), da = want - a0;
      da = da > 0 ? da * 0.7 : 0;
      const a2 = a0 + da;

      // height: new paint fills up to the bristle's profile; old ridges flatten slowly
      const z0 = z[i], dz = (T.z[tl] + (T.z[tl + 1] - T.z[tl]) * tf) * (0.25 + 0.75 * c) - z0;
      z[i] = z0 + (dz > 0 ? dz * k * Math.min(1, c * 1.5) : dz * k * 0.72 * c);

      // colour: bare surface takes the colour as it is, wet paint mixes with it
      if (a2 > 0) {
        let m = (da + k * c * stir * a0) / a2; if (m > 1) m = 1;
        if (m > 0.985) { r[i] = T.r[ti]; g[i] = T.g[ti]; b[i] = T.b[ti]; }
        else {
          const r0 = r[i], g0 = g[i], b0 = b[i];
          let e = m * (T.lr[ti] - LN[r0 >> 4]);
          let ge = e > -0.4 && e < 0.4 ? 1 + e * (1 + e * (0.5 + e * 0.1667)) : Math.exp(e);
          r[i] = Math.min(65535, A1 * (r0 + (T.r[ti] - r0) * m) + PIG * r0 * ge + 0.5);
          e = m * (T.lg[ti] - LN[g0 >> 4]);
          ge = e > -0.4 && e < 0.4 ? 1 + e * (1 + e * (0.5 + e * 0.1667)) : Math.exp(e);
          g[i] = Math.min(65535, A1 * (g0 + (T.g[ti] - g0) * m) + PIG * g0 * ge + 0.5);
          e = m * (T.lb[ti] - LN[b0 >> 4]);
          ge = e > -0.4 && e < 0.4 ? 1 + e * (1 + e * (0.5 + e * 0.1667)) : Math.exp(e);
          b[i] = Math.min(65535, A1 * (b0 + (T.b[ti] - b0) * m) + PIG * b0 * ge + 0.5);
        }
        a[i] = a2 * 65535;
      }
    }
  }
}

/* =====================================================================
   STROKES: a smooth curve through the pointer positions.
   Pointer events only queue points; the work happens once per frame.
   ===================================================================== */
const queue = [];
let stroke = null, quiet = 0;

function beginStroke(p) {
  step = new Map();
  brush.seed = Math.random() * 190; brush.run = 0;
  stroke = { raw: p, pt: p, mid: p, hx: p.x, hy: p.y, dx: 0, dy: 0, sign: 1, rest: 0, begun: false, press: p.p, speed: 0 };
}

function stampAt(x, y, press) {
  pressBrush(x * S, y * S, press, stroke.sign, stroke.press);
}

// Move the brush in a straight piece, pressing every `gap` px.
function lineTo(x, y, fromPress, toPress) {
  let dx = x - stroke.hx, dy = y - stroke.hy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return;
  dx /= len; dy /= len;
  const width = brushWidth(), gap = SETTINGS.spacing * Math.max(0.6, Math.pow(width / 34, 0.75));
  if (!stroke.begun) { stroke.begun = true; brush.angle = Math.atan2(dy, dx); stroke.dx = dx; stroke.dy = dy; }
  let at = gap - stroke.rest;
  const x0 = stroke.hx, y0 = stroke.hy;
  while (at <= len) {
    stroke.dx += (dx - stroke.dx) * 0.25; stroke.dy += (dy - stroke.dy) * 0.25;
    // Turn gradually to follow the stroke. A flat brush works both ways round.
    let turn = Math.atan2(stroke.dy, stroke.dx) - brush.angle;
    turn -= Math.PI * Math.round(turn / Math.PI);
    brush.angle += turn * (1 - Math.exp(-gap / (width * 0.32)));
    stroke.sign = dx * Math.cos(brush.angle) + dy * Math.sin(brush.angle) >= 0 ? 1 : -1;
    const land = smooth(-1, 5, brush.run) * (fromPress + (toPress - fromPress) * at / len);
    stampAt(x0 + dx * at, y0 + dy * at, land);
    brush.run += gap;
    brush.left = Math.max(0, brush.left - gap);
    at += gap;
  }
  stroke.rest = len - (at - gap);
  stroke.hx = x; stroke.hy = y;
}

function curveTo(p) {                  // from the last midpoint, bending through the last point
  const a = stroke.mid, c = stroke.pt, m = { x: (c.x + p.x) / 2, y: (c.y + p.y) / 2 };
  const n = Math.max(1, Math.ceil((Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(m.x - c.x, m.y - c.y)) / 2.5));
  for (let i = 1; i <= n; i++) {
    const t = i / n, s = 1 - t;
    lineTo(s * s * a.x + 2 * s * t * c.x + t * t * m.x, s * s * a.y + 2 * s * t * c.y + t * t * m.y, 1, 1);
  }
  stroke.mid = m; stroke.pt = p;
}

function moveStroke(p) {
  stroke.speed += (Math.hypot(p.x - stroke.raw.x, p.y - stroke.raw.y) - stroke.speed) * 0.4;
  stroke.raw = p;
  stroke.press += (p.p - stroke.press) * 0.25;
  if (!stroke.begun && Math.hypot(p.x - stroke.hx, p.y - stroke.hy) < 1.5) return;
  // take the shake out of the hand
  const q = { x: stroke.pt.x + (p.x - stroke.pt.x) * 0.65, y: stroke.pt.y + (p.y - stroke.pt.y) * 0.65 };
  curveTo(q);
}

function catchUp() {                   // pointer has paused: bring the paint right up to it
  if (!stroke.begun) return;
  const p = stroke.raw;
  lineTo(p.x, p.y, 1, 1);
  stroke.pt = stroke.mid = p;
}

function endStroke() {
  if (!stroke.begun) {                 // a click: a small dab
    const p = stroke.raw, l = brushWidth() * 0.22, a = -0.95 + Math.random() * 0.3;
    brush.angle = a; stroke.begun = true; stroke.dx = Math.cos(a); stroke.dy = Math.sin(a);
    stroke.hx = p.x - stroke.dx * l; stroke.hy = p.y - stroke.dy * l;
    brush.run = 3; stroke.dab = true;
    lineTo(p.x + stroke.dx * l, p.y + stroke.dy * l, 1, 0.9);
  } else {
    catchUp();
    // lift off: bristles leave one by one, so the end is ragged
    const l = clamp(stroke.speed * 0.6, brushWidth() * 0.07, brushWidth() * 0.4), d = Math.hypot(stroke.dx, stroke.dy) || 1;
    lineTo(stroke.hx + stroke.dx / d * l, stroke.hy + stroke.dy / d * l, 0.95, 0.05);
  }
  stroke = null;
  commitStep();
}

function drain(budget) {
  const t0 = performance.now();
  while (queue.length) {
    const e = queue.shift();
    if (e.kind === 'down') { if (stroke) endStroke(); beginStroke(e); }
    else if (stroke) { if (e.kind === 'up') endStroke(); else moveStroke(e); }
    if (performance.now() - t0 > budget) break;
  }
}
function finishStroke() {              // settle everything before undo, wipe, save, dip
  drain(Infinity);
  if (stroke) endStroke();
  pointer.id = null;
  document.body.classList.remove('painting');
}

/* =====================================================================
   POINTER INPUT: mouse, finger and pencil
   ===================================================================== */
const pointer = { id: null, x: -999, y: -999, type: 'mouse', inside: false };

function point(e, kind) {
  const pen = e.pointerType === 'pen' && e.pressure > 0;
  return { kind, x: e.clientX, y: e.clientY, p: pen ? clamp(0.6 + 0.65 * e.pressure, 0.6, 1.15) : 1 };
}
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0 || pointer.id !== null) return;
  e.preventDefault();
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  track(e);
  if (!brush.paint) { say('Pick a paint from the tin first'); return; }
  pointer.id = e.pointerId;
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  document.body.classList.add('painting');
  queue.push(point(e, 'down')); quiet = 0;
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerId !== pointer.id) return;
  const all = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const c of all.length ? all : [e]) queue.push(point(c, 'move'));
  quiet = 0;
});
function lift(e) {
  if (e.pointerId !== pointer.id) return;
  if (e.type === 'pointerup') queue.push(point(e.pointerType === 'pen' ? { ...pick4(e), pressure: 0 } : e, 'move'));
  queue.push({ kind: 'up' });
  pointer.id = null;
  document.body.classList.remove('painting');
  if (e.pointerType !== 'mouse') pointer.inside = false;
}
const pick4 = e => ({ clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType });
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('lostpointercapture', lift);

function track(e) {
  if (pointer.id !== null && e.pointerId !== pointer.id) return;
  pointer.x = e.clientX; pointer.y = e.clientY; pointer.type = e.pointerType;
  pointer.inside = pointer.id !== null || !(e.target.closest && e.target.closest('.toolbar'));
}
addEventListener('pointermove', track);
addEventListener('pointerdown', track);
document.documentElement.addEventListener('pointerleave', () => { if (pointer.id === null) pointer.inside = false; });
for (const type of ['touchstart', 'touchmove']) canvas.addEventListener(type, e => e.preventDefault(), { passive: false });
for (const type of ['contextmenu', 'gesturestart', 'dragstart']) addEventListener(type, e => e.preventDefault());

/* =====================================================================
   THE BRUSH YOU SEE: drawn in code, tip at the pointer
   ===================================================================== */
const brushBox = $('brush'), brushArt = $('brushArt');
let lean = 0.5, twist = 1, dipAt = -1e9;

function drawBrush() {
  if (!brush.paint) return;
  const w = brushWidth(), hair = 16 + w * 0.95, metal = 14 + w * 0.62, wood = 210 + w * 0.9;
  const pad = 26, cw = w * 1.15 + pad * 2, ch = hair + metal + wood + pad * 2, k = Math.min(2, window.devicePixelRatio || 1);
  brushArt.width = cw * k; brushArt.height = ch * k;
  brushArt.style.cssText = `width:${cw}px;height:${ch}px;left:${-cw / 2}px;top:${-(ch - pad)}px`;
  const c = brushArt.getContext('2d');
  c.scale(k, k); c.translate(cw / 2, ch - pad);          // (0,0) is the tip, up is negative
  const ferruleTop = -hair - metal, top = ferruleTop - wood;
  const neck = w * 0.40, belly = 5 + w * 0.15, endR = 3 + w * 0.035;
  const across = (x0, x1, stops) => { const g = c.createLinearGradient(x0, 0, x1, 0); stops.forEach(([t, s]) => g.addColorStop(t, s)); return g; };

  // handle: lacquered wood
  c.save();
  c.shadowColor = 'rgba(70,52,34,.30)'; c.shadowBlur = 9 * k; c.shadowOffsetX = 7 * k; c.shadowOffsetY = 9 * k;
  c.beginPath(); c.moveTo(-neck, ferruleTop + 2);
  c.bezierCurveTo(-neck, ferruleTop - 26, -belly * 0.72, ferruleTop - 24, -belly, ferruleTop - wood * 0.36);
  c.bezierCurveTo(-belly, ferruleTop - wood * 0.55, -endR, top + wood * 0.2, -endR, top + endR);
  c.arc(0, top + endR, endR, Math.PI, 0);
  c.bezierCurveTo(endR, top + wood * 0.2, belly, ferruleTop - wood * 0.55, belly, ferruleTop - wood * 0.36);
  c.bezierCurveTo(belly * 0.72, ferruleTop - 24, neck, ferruleTop - 26, neck, ferruleTop + 2); c.closePath();
  const hw = Math.max(belly, neck * 0.7);
  c.fillStyle = across(-hw, hw, [[0, '#7a4a22'], [.22, '#c98d4e'], [.36, '#f0c78e'], [.5, '#cf9250'], [.8, '#96602e'], [1, '#5f3817']]);
  c.fill(); c.restore();
  c.save(); c.clip();
  c.lineWidth = 0.7;
  for (let i = 0; i < 16; i++) {                         // grain
    const gx = (NOISE[i + 900] - 0.5) * hw * 2;
    c.strokeStyle = `rgba(84,46,16,${0.08 + NOISE[i + 950] * 0.16})`;
    c.beginPath(); c.moveTo(gx, ferruleTop); c.bezierCurveTo(gx * 0.7 + 1, ferruleTop - wood * 0.3, gx * 1.1, ferruleTop - wood * 0.6, gx * 0.5, top); c.stroke();
  }
  c.fillStyle = 'rgba(28,29,33,.92)'; c.fillRect(-hw * 2, top - 2, hw * 4, wood * 0.10);   // dipped end
  c.restore();

  // bristles: natural at the root, wet with paint towards the tip
  const [pr, pg, pb] = brush.paint.rgb.map(v => v / 257), hw0 = w * 0.47;
  const tone = (m, a = 1) => { const f = v => Math.round(clamp(m < 0 ? v * (1 + m) : v + (255 - v) * m, 0, 255)); return `rgba(${f(pr)},${f(pg)},${f(pb)},${a})`; };
  c.save();
  c.shadowColor = 'rgba(70,52,34,.32)'; c.shadowBlur = 5 * k; c.shadowOffsetX = 3 * k; c.shadowOffsetY = 3 * k;
  c.beginPath(); c.moveTo(-hw0, -hair - 1);
  c.quadraticCurveTo(-hw0 * 1.14, -hair * 0.5, -hw0 * 0.99, -1);
  for (let i = 0; i <= 24; i++) c.lineTo(hw0 * 0.99 * (i / 12 - 1), -1.6 + NOISE[i + 300] * 2.6);
  c.quadraticCurveTo(hw0 * 1.14, -hair * 0.5, hw0, -hair - 1); c.closePath();
  const wet = c.createLinearGradient(0, -hair, 0, 0);
  wet.addColorStop(0, '#6d5638'); wet.addColorStop(.14, '#a88a5e'); wet.addColorStop(.34, tone(-0.08)); wet.addColorStop(1, tone(0));
  c.fillStyle = wet; c.fill(); c.restore();
  c.save(); c.clip();
  const hairs = Math.round(clamp(w * 2.4, 26, 150));
  for (let i = 0; i < hairs; i++) {
    const u = (i + NOISE[i + 500]) / hairs * 2 - 1, n = NOISE[i + 1200];
    const start = -hair * (0.98 - 0.36 * n * n);
    c.strokeStyle = n > 0.6 ? tone(0.34, 0.5) : tone(-0.34, 0.34);
    c.lineWidth = 0.5 + NOISE[i + 1500] * 0.8;
    c.beginPath(); c.moveTo(u * hw0, start); c.quadraticCurveTo(u * hw0 * 1.13, -hair * 0.45, u * hw0 + (NOISE[i + 1800] - 0.5) * 3, 1); c.stroke();
  }
  const roll = across(-hw0, hw0, [[0, 'rgba(0,0,0,.30)'], [.2, 'rgba(0,0,0,0)'], [.34, 'rgba(255,255,255,.26)'], [.5, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,.34)']]);
  c.fillStyle = roll; c.fillRect(-w, -hair - 2, w * 2, hair + 4);
  c.restore();

  // ferrule: crimped nickel
  c.beginPath(); c.moveTo(-neck, ferruleTop); c.lineTo(neck, ferruleTop); c.lineTo(hw0 + 0.8, -hair + 1); c.lineTo(-hw0 - 0.8, -hair + 1); c.closePath();
  c.fillStyle = across(-hw0, hw0, [[0, '#55585c'], [.12, '#a6aaad'], [.27, '#fafbfb'], [.4, '#c3c7ca'], [.62, '#83878b'], [.82, '#c9cdd0'], [1, '#4d5054']]);
  c.fill();
  for (const t of [.16, .28, .80]) {
    const y = ferruleTop + metal * t, ww = neck + (hw0 - neck) * t + 0.5;
    c.fillStyle = 'rgba(30,32,36,.42)'; c.fillRect(-ww, y, ww * 2, 1.3);
    c.fillStyle = 'rgba(255,255,255,.65)'; c.fillRect(-ww, y + 1.3, ww * 2, 1);
  }
}

function moveBrush(now) {
  const show = !!brush.paint && (pointer.inside || !!stroke);
  brushBox.classList.toggle('on', show);
  document.body.classList.toggle('holding', !!brush.paint);
  if (!show) return;
  const busy = stroke && stroke.begun;
  const x = busy ? stroke.hx : pointer.x, y = busy ? stroke.hy : pointer.y;
  // The handle leans with the stroke; a flat brush seen edge-on looks narrower.
  const wantLean = 0.5 - (busy ? stroke.dx * 0.13 : 0);
  const wantTwist = busy ? 0.42 + 0.58 * Math.abs(Math.sin(brush.angle - wantLean)) : 1;
  lean += (wantLean - lean) * 0.12; twist += (wantTwist - twist) * 0.14;
  const d = clamp((now - dipAt) / 260, 0, 1), sink = Math.sin(d * Math.PI) * 9;
  brushBox.style.transform = `translate3d(${x}px,${y + sink}px,0) rotate(${lean}rad) scaleX(${twist})`;
}

/* =====================================================================
   TIN, TOOLBAR AND KEYBOARD
   ===================================================================== */
// Each pan is a little lump of real paint, lit the same way as the painting.
function drawPan(cv, paint, index, tall) {
  const w = 88, h = tall ? 184 : 88, L = makeLayer(w, h), keep = S, taps = shadowTaps;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, s = index * 17.3;
    const wx = noise(x / 52 + s, y / 52) * 2, wy = noise(x / 52, y / 52 + s) * 2;
    const swirl = noise(x / 46 + wx + s, y / 27 + wy), ridge = noise(x / 13 + wx * 2 + s, y / 8 + wy * 2);
    L.z[i] = (4 + swirl * 4.2 + ridge * 0.25) * HU;
    const m = 0.93 + 0.13 * swirl;
    L.r[i] = Math.min(65535, paint.rgb[0] * m); L.g[i] = Math.min(65535, paint.rgb[1] * m); L.b[i] = Math.min(65535, paint.rgb[2] * m);
    L.a[i] = 65535;
  }
  cv.width = w; cv.height = h;
  const img = new ImageData(w, h);
  S = 2; shade(L, 0, 0, w, h, img.data, w); S = keep; shadowTaps = taps;
  cv.getContext('2d').putImageData(img, 0, 0);
}
function buildTin() {
  PAINTS.forEach((paint, i) => {
    const b = document.createElement('button'), cv = document.createElement('canvas');
    const label = paint.name[0].toUpperCase() + paint.name.slice(1);
    b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', 'false');
    const tall = paint.name === 'white';
    if (tall) b.className = 'tall';
    b.append(cv); drawPan(cv, paint, i, tall);
    b.addEventListener('click', () => {
      dip(paint); dipAt = performance.now();
      [...$('tin').children].forEach(o => o.setAttribute('aria-pressed', o === b));
      drawBrush(); updateButtons(); shown.text = '';
    });
    $('tin').append(b);
  });
}
function putDown() {
  finishStroke();
  brush.paint = null; brush.left = 0;
  [...$('tin').children].forEach(o => o.setAttribute('aria-pressed', 'false'));
  updateButtons(); shown.text = '';
}

const shown = { text: '', left: -1 };
let notice = '', noticeUntil = 0;
function say(text) { notice = text; noticeUntil = performance.now() + 2200; }
function updateStatus(now) {
  const f = brush.left / SETTINGS.paintLasts;
  let text = 'Pick a paint from the tin';
  if (brush.paint) text = f <= 0 ? 'Out of paint. The brush still blends' : (f < 0.25 ? 'Running low on ' : 'Painting with ') + brush.paint.name;
  if (now < noticeUntil) text = notice;
  if (text !== shown.text) $('status').textContent = shown.text = text;
  const left = Math.ceil(f * 200) / 2;
  if (left !== shown.left || brush.paint !== shown.paint) {
    shown.left = left; shown.paint = brush.paint;
    $('gaugeFill').style.transform = `scaleX(${left / 100})`;
    if (brush.paint) $('gaugeFill').style.background = brush.paint.hex;
    $('gauge').setAttribute('aria-valuenow', Math.round(left));
  }
}
function updateButtons() {
  $('undo').disabled = !undoStack.length; $('redo').disabled = !redoStack.length;
  $('down').disabled = !brush.paint;
}
function setSize(v) {
  finishStroke();
  brush.size = clamp(v, +$('size').min, +$('size').max);
  $('size').value = brush.size;
  $('sizeOut').textContent = Math.round(brushWidth()) + ' px';
  $('size').setAttribute('aria-valuetext', Math.round(brushWidth()) + ' pixels');
  drawBrush();
}

function save() {
  finishStroke(); redraw();
  // What is on screen, plus any paint outside it after a resize.
  let w = Math.min(layer.w, Math.round(innerWidth * S)), h = Math.min(layer.h, Math.round(innerHeight * S));
  for (let y = 0, i = 0; y < layer.h; y++) for (let x = 0; x < layer.w; x++, i++) if (layer.a[i] > 600) { if (x >= w) w = x + 1; if (y >= h) h = y + 1; }
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const c = out.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.drawImage(canvas, 0, 0);
  out.toBlob(blob => {
    if (!blob) { say('The painting could not be saved'); return; }
    const link = document.createElement('a'), d = new Date(), two = n => String(n).padStart(2, '0');
    link.href = URL.createObjectURL(blob);
    link.download = `painting-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.png`;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    say('Painting saved');
  }, 'image/png');
}

$('undo').addEventListener('click', () => travel(undoStack, redoStack));
$('redo').addEventListener('click', () => travel(redoStack, undoStack));
$('wipe').addEventListener('click', wipe);
$('save').addEventListener('click', save);
$('down').addEventListener('click', putDown);
$('size').addEventListener('input', e => setSize(+e.target.value));
addEventListener('keydown', e => {
  const cmd = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.key === 'Escape') putDown();
  else if (cmd && k === 'z') { e.preventDefault(); e.shiftKey ? travel(redoStack, undoStack) : travel(undoStack, redoStack); }
  else if (cmd && k === 'y') { e.preventDefault(); travel(redoStack, undoStack); }
  else if (cmd && k === 's') { e.preventDefault(); save(); }
  else if (!cmd && (k === '[' || k === ']')) setSize(brush.size + (k === ']' ? 4 : -4));
});
addEventListener('resize', () => { finishStroke(); fitSurface(); setSize(brush.size); });

/* ---------- once per frame ---------- */
function frame(now) {
  drain(11);
  if (stroke && !queue.length && ++quiet > 2) catchUp();
  redraw();
  moveBrush(now);
  updateStatus(now);
  requestAnimationFrame(frame);
}
fitSurface();
buildTin();
setSize(SETTINGS.brushWidth);
updateButtons();
requestAnimationFrame(frame);
