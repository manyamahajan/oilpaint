'use strict';

/* =====================================================================
   SETTINGS: change these to change how the paint feels.
   Lengths are in CSS pixels, so they look the same on every screen.
   ===================================================================== */
const SETTINGS = {
  brushWidth: 34,      // starting width of the flat brush (the slider changes it)
  phoneScale: 0.62,    // on phones the brush is this fraction of its size
  paintLasts: Infinity, // how far one dip goes, in px of stroke. Infinity never runs out; try 9000 for a brush that dries
  thickness: 1,        // how thick the paint sits: 0.5 = thin, 1 = acrylic, 2 = impasto
  shine: 0.8,          // strength of the glossy highlights: 0 = matt, 1 = very wet
  pigmentMix: 0.65,    // how colours mix: 0 = like light (blue + yellow = grey), 1 = like pigment (green)
  pickUp: 1,           // how fast the bristles pick up colour they pass through
  blender: 0.6,        // how strongly the blender brush mixes: 0.3 = gentle, 1 = strong
  shadow: 0.42,        // strength of the shadow that thick paint casts on the white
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
  name, hex, rgb: [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
}));

// The blender is a clean brush: no paint of its own, it only moves what is there.
const BLENDER = { name: 'blender', blends: true, rgb: [128, 128, 128] };

/* ---------- small helpers ---------- */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };

// Soft random texture, used for the bristles and for the dry-brush grain.
const NOISE = new Float32Array(65536);
{
  const raw = Float32Array.from({ length: 65536 }, Math.random);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    let s = 0;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) s += raw[((y + j) & 255) << 8 | ((x + i) & 255)];
    NOISE[y << 8 | x] = clamp((s / 9 - 0.5) * 2.4 + 0.5, 0, 1);
  }
}
function noise(x, y) {                 // read it at any point, not just whole numbers
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
  const a = NOISE[y0 | x0], b = NOISE[y0 | x1], c = NOISE[y1 | x0], d = NOISE[y1 | x1];
  return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
}

// Natural log of a colour channel, looked up rather than calculated.
const LN = new Float32Array(4097);
for (let i = 0; i < 4097; i++) LN[i] = Math.log(Math.max(3, i / 16));

// Mix one channel like pigment: an ordinary average blended with a * (b/a)^t.
const PIG = SETTINGS.pigmentMix;
function blend(a, b, t) {
  if (t <= 0) return a;
  const lin = a + (b - a) * t, e = t * (LN[(b * 16) | 0] - LN[(a * 16) | 0]);
  const p = e > -0.3 && e < 0.3 ? 1 + e * (1 + e * (0.5 + e * 0.1667)) : Math.exp(e);
  return lin + (a * p - lin) * PIG;
}

/* =====================================================================
   THE PAINT LAYER
   For every pixel: height (z), cover (a) and colour (p: r, g, b).
   ===================================================================== */
const TILE = 64;           // undo is stored in squares this big
const DIRTY = 32;          // redrawing happens in squares this big

const PLANES = [['z', 1], ['a', 1], ['p', 3]];   // and how many values each keeps per pixel

function makeLayer(w, h) {
  const n = w * h;
  return { w, h, z: new Float32Array(n), a: new Float32Array(n), p: new Uint8ClampedArray(n * 3) };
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
  if (old) for (const [k, m] of PLANES)
    for (let y = 0; y < old.h; y++) layer[k].set(old[k].subarray(y * old.w * m, (y + 1) * old.w * m), y * w * m);
  canvas.width = w; canvas.height = h;
  canvas.style.width = w / S + 'px'; canvas.style.height = h / S + 'px';
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  dw = w / DIRTY; dh = h / DIRTY;
  dirty = new Uint8Array(dw * dh);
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
   LIGHT: turns thickness into light, shine and shadow.
   The light comes from the top left.
   ===================================================================== */
const SHADE = [58, 48, 38];            // warm shadow
function shade(L, x0, y0, w, h, out, stride) {
  const { z, a, p, w: W, h: H } = L, k = 1.25 * S;
  // three taps along the light, so the shadow has a soft edge
  const s1 = Math.round(1.6 * S), t1 = Math.round(2.2 * S);
  const s0 = Math.round(0.8 * S), t0 = Math.round(1.1 * S), s2 = Math.round(2.5 * S), t2 = Math.round(3.4 * S);
  for (let y = y0; y < y0 + h; y++) {
    const up = y > 0 ? W : 0, dn = y < H - 1 ? W : 0;
    let o = (y - y0) * stride * 4;
    for (let x = x0; x < x0 + w; x++, o += 4) {
      const i = y * W + x, cover = a[i];
      let sh = 0;
      if (cover < 0.996 && x >= s2 && y >= t2) {
        const i0 = i - t0 * W - s0, i1 = i - t1 * W - s1, i2 = i - t2 * W - s2;
        sh = (Math.min(1, z[i0] * a[i0]) * 0.4 + Math.min(1, z[i1] * a[i1]) * 0.4 + Math.min(1, z[i2] * a[i2]) * 0.2) * SETTINGS.shadow;
      }
      let R = 255 + (SHADE[0] - 255) * sh, G = 255 + (SHADE[1] - 255) * sh, B = 255 + (SHADE[2] - 255) * sh;
      if (cover >= 0.004) {
        const nx = (z[x > 0 ? i - 1 : i] - z[x < W - 1 ? i + 1 : i]) * k, ny = (z[i - up] - z[i + dn]) * k;
        const l = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const lit = (-0.48 * nx - 0.56 * ny + 0.675) * l, glint = (-0.262 * nx - 0.306 * ny + 0.915) * l;
        const g = glint > 0.95 ? Math.pow(glint, 34) : 0;
        const shine = g > 0.2 ? (g - 0.2) * SETTINGS.shine * 150 * Math.min(1, z[i] * 1.6) : 0;
        const b = 0.42 + 0.86 * (lit > 0 ? lit : 0), q = i * 3;
        R += (p[q] * b + shine - R) * cover; G += (p[q + 1] * b + shine - G) * cover; B += (p[q + 2] * b + shine - B) * cover;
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
  const { w, a } = layer;
  let blank = true;
  for (let y = 0; y < TILE && blank; y++) {
    const p = (ty * TILE + y) * w + tx * TILE;
    for (let x = 0; x < TILE; x++) if (a[p + x]) { blank = false; break; }
  }
  if (blank) return null;               // bare white costs nothing to remember
  return PLANES.map(([k, m]) => {
    const src = layer[k], t = new src.constructor(TILE * TILE * m);
    for (let y = 0; y < TILE; y++) {
      const p = ((ty * TILE + y) * w + tx * TILE) * m;
      t.set(src.subarray(p, p + TILE * m), y * TILE * m);
    }
    return t;
  });
}
function putTile(tx, ty, tile) {
  PLANES.forEach(([k, m], c) => {
    const dst = layer[k];
    for (let y = 0; y < TILE; y++) {
      const p = ((ty * TILE + y) * layer.w + tx * TILE) * m;
      if (tile) dst.set(tile[c].subarray(y * TILE * m, (y + 1) * TILE * m), p); else dst.fill(0, p, p + TILE * m);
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
    const size = m => { let b = 0; for (const t of m.values()) if (t) for (const plane of t) b += plane.byteLength; return b; };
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
   THE BRUSH: 64 bristles, each with its own height, paint and colour
   ===================================================================== */
const N = 64;
const brush = { paint: null, left: 0, size: SETTINGS.brushWidth };
function phoneFactor() { return Math.min(innerWidth, innerHeight) < 600 ? SETTINGS.phoneScale : 1; }
function brushWidth() { return brush.size * phoneFactor(); }
const ENDLESS = SETTINGS.paintLasts === Infinity;
function paintLeft() { return !brush.paint || brush.paint.blends ? 0 : ENDLESS ? 1 : brush.left / SETTINGS.paintLasts; }   // 1 = fresh dip, 0 = dry
function dip(paint) { finishStroke(); brush.paint = paint; brush.left = SETTINGS.paintLasts; }

function newStroke(x, y, press) {      // x and y are in surface pixels from here on
  const rgb = brush.paint.rgb, row = Math.random() * 256 | 0, width = brushWidth();
  const s = {
    x, y, px: x, py: y, mx: x, my: y, raw: null, len: 0, dir: null, press, begun: false,
    half: width / 2 * S,
    gap: SETTINGS.spacing * S * Math.max(0.7, width / 34),
    grooves: Math.pow(width / 34, 0.6),       // wide brushes get more grooves, not fatter ones
    seed: row, wide: 1, fat: 1, end: 0,
    hair: new Float32Array(N + 1), fine: new Float32Array(N + 1), rag: new Float32Array(N + 1),
    col: new Float32Array((N + 1) * 3), base: null,  // base: the colour each bristle was loaded with
    blends: !!brush.paint.blends,             // the blender: what each bristle is carrying
    held: new Float32Array(N + 1), high: new Float32Array(N + 1), clean: new Uint8Array(N + 1).fill(1)
  };
  for (let i = 0; i <= N; i++) {
    const t = (Math.random() - 0.5) * 0.12;
    s.rag[i] = noise(i / 9, row + 90) * 0.75 + noise(i / 2, row + 91) * 0.35 - 0.55;
    s.fine[i] = Math.random();
    for (let c = 0; c < 3; c++) s.col[i * 3 + c] = clamp(t > 0 ? rgb[c] + (255 - rgb[c]) * t : rgb[c] * (1 + t), 3, 255);
  }
  s.base = s.col.slice();
  return s;
}

// Bristles wander as the brush travels, so grooves swell, fade and split.
function bristles(s) {
  const t = s.len / S, sway = (noise(t / 70, s.seed + 40) - 0.5) * 5;
  for (let i = 0; i <= N; i++) {
    const u = (i + sway) * s.grooves;
    s.hair[i] = 0.42 * noise(u / 7 + 11, s.seed + t / 60) +
      0.36 * noise(u / 2.6 + 70, s.seed + 20 + t / 34) +
      0.22 * (s.fine[i] * 0.5 + 0.5 * noise(u / 1.1 + 150, s.seed + 50 + t / 22));
  }
  s.wide = 0.9 + 0.2 * noise(t / 45, s.seed + 60);
  s.fat = 0.7 + 0.6 * noise(t / 38, s.seed + 70);
}

// Press the flat brush down once at x, y.
function dab(s, x, y) {
  bristles(s);
  const { w: W, h: H, z, a, p } = layer, { rag, hair: hairs, col, base } = s;
  const R = s.half * s.wide * s.press, T = Math.max(2.2, R * 0.2), c = Math.cos(s.dir), n = Math.sin(s.dir);
  const load = paintLeft(), grainy = load <= 0.75;
  const blob = 0.5 * Math.exp(-s.len / (10 * S)) + s.end;      // extra paint where a stroke starts and stops
  const thick = SETTINGS.thickness, full = (0.45 + 0.55 * load) * s.fat, fade = clamp(load * 6, 0, 1);
  // Many pixels share a bristle on a big brush, so each one passes on less colour.
  const rate = Math.min(3, Math.pow(34 / s.half, 2)) * SETTINGS.pickUp;
  const along = T * 2.35;                                      // furthest a ragged bristle can reach
  const ex = Math.abs(n) * R + Math.abs(c) * along, ey = Math.abs(c) * R + Math.abs(n) * along;
  const x0 = Math.max(0, Math.floor(x - ex)), x1 = Math.min(W - 1, Math.ceil(x + ex));
  const y0 = Math.max(0, Math.floor(y - ey)), y1 = Math.min(H - 1, Math.ceil(y + ey));
  if (x0 > x1 || y0 > y1) return;
  remember(x0, y0, x1, y1);
  markDirty(x0, y0, x1, y1);
  for (let py = y0; py <= y1; py++) {
    const dy = py - y;
    // only the part of this row that is under the (turned) brush
    let from = x0 - x, to = x1 - x;
    if (Math.abs(n) > 1e-3) { const m = dy * c / n, e = R / Math.abs(n); from = Math.max(from, m - e); to = Math.min(to, m + e); }
    if (Math.abs(c) > 1e-3) { const m = -dy * n / c, e = along / Math.abs(c); from = Math.max(from, m - e); to = Math.min(to, m + e); }
    const xb = Math.min(x1, Math.floor(x + to));
    for (let px = Math.max(x0, Math.ceil(x + from)); px <= xb; px++) {
      const dx = px - x, v = (dy * c - dx * n) / R;
      if (v <= -1 || v >= 1) continue;
      const f = (v + 1) * 0.5 * N, j = f | 0, e = f - j;
      const u = Math.abs(dx * c + dy * n + (rag[j] * (1 - e) + rag[j + 1] * e) * T * 2.4) / T;
      if (u >= 1) continue;
      const av = v < 0 ? -v : v, side = Math.min(1, (1 - av) * R * 0.75), foot = side * Math.min(1, (1 - u) * 2.5);
      const hair = hairs[j] * (1 - e) + hairs[j + 1] * e;
      const grain = grainy ? noise(px / S / 1.7, py / S / 1.7) : 0.5;     // dry-brush grain
      const i = py * W + px, had = a[i];
      if (s.blends) { stir(s, i, j, foot, had, hair, rate); continue; }
      // the last of the paint fades out to nothing
      const wet = clamp((load * 1.75 + hair * 1.5 + grain * 0.45 - 1.02) * 3, 0, 1) * fade * foot;
      // a brush dragged through wet paint pushes it around and mixes it, even once it is dry
      const smear = had > 0.05 ? foot * had * (0.22 + 0.3 * hair) : 0;
      if (wet <= 0 && smear < 0.01) continue;
      if (wet > 0) {
        const r = (av - 0.9) / 0.075, rim = Math.exp(-r * r);             // slightly raised edges
        const h = thick * (0.12 + full * (1.05 * hair + rim * 0.4 * (0.3 + hair)) + blob * (0.4 + hair)) + Math.min(0.5, z[i]) * 0.22;
        z[i] += (h - z[i]) * wet * 0.55;
        // cover never passes the brush's own soft edge, so the sides stay smooth
        const more = had + (1 - had) * wet;
        a[i] = Math.max(had, Math.min(more, side));
      } else z[i] *= 1 - smear * 0.03;                                    // smudging softens the ridges
      // New paint mixes with what is under it instead of covering it, and the brush
      // picks up some of that colour and carries it along. Bare white never mixes in.
      const mix = had < 0.02 ? 1 : Math.max(had > 0.3 ? 0.4 * wet : wet, smear * 0.4), odd = (px + py) & 1;
      const take = odd && had > 0.02 ? (0.008 + smear * 0.06) * rate : 0;
      const feed = odd ? 0.008 * load * rate : 0;                         // paint in the brush tops the bristles up
      for (let k = 0, q = i * 3, b = j * 3; k < 3; k++, q++, b++) {
        const mine = col[b], there = p[q] < 3 ? 3 : p[q];
        p[q] = had < 0.02 ? mine : blend(there, mine, mix);
        if (take > 0) col[b] = blend(blend(mine, there, take), base[b], feed);
        else if (feed > 0) col[b] = blend(mine, base[b], feed);
      }
    }
  }
}

// The blender, for one pixel i under bristle j.
function stir(s, i, j, foot, had, hair, rate) {
  const { z, a, p } = layer, { col, held, high } = s, q = i * 3, b = j * 3;
  if (had > 0.5) {
    if (s.clean[j]) {                  // first touch: the bristle takes on the colour it lands in
      s.clean[j] = 0; high[j] = z[i];
      for (let k = 0; k < 3; k++) col[b + k] = Math.max(3, p[q + k]);
    }
    const mix = foot * had * SETTINGS.blender * (0.10 + 0.22 * hair), take = Math.max(foot, 0.6) * 0.011 * rate;
    for (let k = 0; k < 3; k++) {
      const mine = col[b + k], there = Math.max(3, p[q + k]);
      p[q + k] = blend(there, mine, mix) + 0.5 * (mine > there);
      col[b + k] = blend(mine, there, take);
    }
    high[j] += (z[i] - high[j]) * take;
    if (had > 0.9) held[j] += (1 - held[j]) * 0.03 * rate;           // only real paint loads it, not its own film
    z[i] += (high[j] * (0.7 + 0.6 * hair) - z[i]) * mix * 0.7;       // level the ridges, leave soft brush marks
  }
  if (had < 0.9) {
    // drag a thin film a little way onto the white; it runs out quickly
    held[j] -= held[j] * 0.004 * rate;
    const film = foot * clamp(held[j] * (0.55 + 0.9 * hair) - 0.35, 0, 0.85);
    if (film <= had) return;
    const more = (film - had) * 0.5, t = more / (had + more);
    for (let k = 0; k < 3; k++) p[q + k] = had < 0.02 ? col[b + k] : blend(Math.max(3, p[q + k]), col[b + k], t);
    a[i] = had + more;
    z[i] = Math.max(z[i], high[j] * 0.45 * a[i]);
  }
}

/* =====================================================================
   STROKES: a smooth curve through the pointer positions.
   Pointer events only queue points; the work happens once per frame.
   ===================================================================== */
const queue = [];
let stroke = null, quiet = 0;

function beginStroke(e) {
  step = new Map();
  stroke = newStroke(e.x * S, e.y * S, e.p);
  stroke.raw = { x: stroke.x, y: stroke.y };
  stroke.hx = stroke.x; stroke.hy = stroke.y;
}

// Move along the curve from the last midpoint, bending through (cx, cy), to (x, y).
function walk(s, cx, cy, x, y) {
  const L = Math.hypot(cx - s.mx, cy - s.my) + Math.hypot(x - cx, y - cy);
  if (L < 1) return false;
  const steps = Math.ceil(L / s.gap);
  let lx = s.mx, ly = s.my;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, r = 1 - t;
    const qx = r * r * s.mx + 2 * r * t * cx + t * t * x, qy = r * r * s.my + 2 * r * t * cy + t * t * y;
    const d = Math.hypot(qx - lx, qy - ly);
    if (d > 0.01) {                    // turn gradually; a flat brush works both ways round
      const to = Math.atan2(qy - ly, qx - lx);
      s.dir ??= to;
      const turn = Math.atan2(Math.sin(2 * (to - s.dir)), Math.cos(2 * (to - s.dir))) / 2;
      s.dir += turn * Math.min(1, d / (s.half * 0.45));
    }
    s.len += d;
    brush.left = Math.max(0, brush.left - d / S);
    dab(s, qx, qy);
    lx = qx; ly = qy;
  }
  s.mx = s.hx = x; s.my = s.hy = y; s.begun = true;
  return true;
}
function moveTo(s, x, y) {
  if (walk(s, s.px, s.py, (s.px + x) / 2, (s.py + y) / 2)) { s.px = x; s.py = y; }
}
function moveStroke(e) {
  const s = stroke, x = e.x * S, y = e.y * S;
  s.raw = { x, y };
  s.press += (e.p - s.press) * 0.25;
  if (!s.begun && Math.hypot(x - s.x, y - s.y) < 1.5 * S) return;
  // take the shake out of the hand
  moveTo(s, s.px + (x - s.px) * 0.7, s.py + (y - s.py) * 0.7);
}
function catchUp() {                   // pointer has paused: bring the paint right up to it
  const s = stroke;
  if (!s.begun) return;
  walk(s, (s.mx + s.raw.x) / 2, (s.my + s.raw.y) / 2, s.raw.x, s.raw.y);
  s.px = s.mx; s.py = s.my;
}
function endStroke() {
  const s = stroke;
  if (!s.begun) {                      // a click: a small dab
    s.dir = 0.6;
    const k = Math.min(1, s.half / (17 * S)) * S;
    for (let i = -9; i <= 9; i++) dab(s, s.raw.x + i * k, s.raw.y + i * 0.5 * k);
    brush.left = Math.max(0, brush.left - 63);
  } else {
    catchUp();
    s.end = 0.35;                      // a little ridge where the brush lifts off
    dab(s, s.mx, s.my); dab(s, s.mx, s.my);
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
   THE BRUSH YOU SEE: brush.webp with its bristles tinted, tip at the pointer
   ===================================================================== */
const brushBox = $('brush'), brushArt = $('brushArt');
const TIP = [0.88, 0.162];             // where the tip is in the picture
const brushImage = new Image();
brushImage.onload = drawBrush;
brushImage.src = 'assets/brush.webp';
let dipAt = -1e9;

function drawBrush() {
  if (!brush.paint || !brushImage.naturalWidth) return;
  const iw = brushImage.naturalWidth, ih = brushImage.naturalHeight, f = brushWidth() / 34;
  const w = Math.max(130, 300 * (f < 1 ? f : Math.sqrt(f))), h = w * ih / iw;
  brushArt.width = iw; brushArt.height = ih;
  brushArt.style.cssText = `width:${w}px;height:${h}px;left:${-w * TIP[0]}px;top:${-h * TIP[1]}px`;
  const c = brushArt.getContext('2d');
  c.drawImage(brushImage, 0, 0);
  if (brush.paint.blends) return;      // the blender's bristles stay clean
  // Wet the bristles: colour them, but let the hairs show through.
  c.beginPath(); c.moveTo(727, 118); c.lineTo(752, 106); c.lineTo(790, 97); c.lineTo(840, 82); c.lineTo(840, 91);
  c.lineTo(806, 112); c.lineTo(775, 143); c.lineTo(745, 160); c.closePath(); c.clip();
  c.globalCompositeOperation = 'source-atop';
  const wet = c.createLinearGradient(732, 142, 775, 122), [r, g, b] = brush.paint.rgb;
  wet.addColorStop(0, `rgba(${r},${g},${b},0)`); wet.addColorStop(0.5, `rgba(${r},${g},${b},.74)`); wet.addColorStop(1, `rgba(${r},${g},${b},.86)`);
  c.fillStyle = wet; c.fillRect(700, 60, 160, 120);
}

function moveBrush(now) {
  const show = !!brush.paint && (pointer.inside || !!stroke);
  brushBox.classList.toggle('on', show);
  document.body.classList.toggle('holding', !!brush.paint);
  if (!show) return;
  const busy = stroke && stroke.begun;
  const x = busy ? stroke.hx / S : pointer.x, y = busy ? stroke.hy / S : pointer.y;
  const sink = Math.sin(clamp((now - dipAt) / 260, 0, 1) * Math.PI) * 9;
  brushBox.style.transform = `translate3d(${x}px,${y + sink}px,0)`;
}

/* =====================================================================
   TIN, TOOLBAR AND KEYBOARD
   ===================================================================== */
// The 12 colours are clear buttons over pans.webp; white has a pan of its own beside it.
function buildTin() {
  const pans = $('pans');
  PAINTS.forEach((paint, i) => {
    const b = document.createElement('button'), label = paint.name[0].toUpperCase() + paint.name.slice(1);
    b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', 'false');
    if (i < 12) { b.style.left = 2.3 + 16.08 * (i % 6) + '%'; b.style.top = (i < 6 ? 3.48 : 52.32) + '%'; pans.append(b); }
    else { b.className = 'white'; $('tin').append(b); }
    b.addEventListener('click', () => {
      dipAt = performance.now(); lastPaint = b;
      pick(paint, b);
    });
  });
}
let lastPaint = null;
function pick(paint, button) {
  dip(paint); pressed(button); drawBrush(); updateButtons(); shown.text = '';
}
function toggleBlender() {             // a second press goes back to the last paint
  if (!brush.paint || !brush.paint.blends) pick(BLENDER, null);
  else if (lastPaint) lastPaint.click();
  else putDown();
}
function pressed(button) {
  for (const b of $('tin').querySelectorAll('button')) b.setAttribute('aria-pressed', b === button);
}
function putDown() {
  finishStroke();
  brush.paint = null; brush.left = 0;
  pressed(null);
  updateButtons(); shown.text = '';
}

const shown = { text: '', left: -1 };
let notice = '', noticeUntil = 0;
function say(text) { notice = text; noticeUntil = performance.now() + 2200; }
function updateStatus(now) {
  const f = paintLeft();
  let text = 'Pick a paint from the tin';
  if (brush.paint && brush.paint.blends) text = 'Blending wet paint';
  else if (brush.paint) text = f <= 0 ? 'Out of paint. The brush still blends' : (f < 0.25 ? 'Running low on ' : 'Painting with ') + brush.paint.name;
  if (now < noticeUntil) text = notice;
  if (text !== shown.text) $('status').textContent = shown.text = text;
  const left = Math.ceil(f * 200) / 2;
  if (left !== shown.left || brush.paint !== shown.paint) {
    shown.left = left; shown.paint = brush.paint;
    $('gaugeFill').style.transform = `scaleX(${left / 100})`;
    if (brush.paint && brush.paint.hex) $('gaugeFill').style.background = brush.paint.hex;
    $('gauge').setAttribute('aria-valuenow', Math.round(left));
  }
}
function updateButtons() {
  $('undo').disabled = !undoStack.length; $('redo').disabled = !redoStack.length;
  $('down').disabled = !brush.paint;
  $('blend').setAttribute('aria-pressed', !!brush.paint && !!brush.paint.blends);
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
  for (let y = 0, i = 0; y < layer.h; y++) for (let x = 0; x < layer.w; x++, i++) if (layer.a[i] > 0.01) { if (x >= w) w = x + 1; if (y >= h) h = y + 1; }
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
$('blend').addEventListener('click', toggleBlender);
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
  else if (!cmd && !e.altKey && k === 'b') toggleBlender();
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
$('gauge').hidden = ENDLESS;       // nothing to measure when the paint never runs out
buildTin();
setSize(SETTINGS.brushWidth);
updateButtons();
requestAnimationFrame(frame);
