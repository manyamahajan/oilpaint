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
  brushMarks: 0.35,    // how much the bristles show in the paint: 0 = smooth as butter, 1 = strongly combed
  softEdges: 0.7,      // how much a stroke melts into wet paint it crosses: 0 = every stroke shows, 1 = they all run together
  shine: 0.8,          // strength of the glossy highlights: 0 = matt, 1 = very wet
  pigmentMix: 0.65,    // how colours mix: 0 = like light (blue + yellow = grey), 1 = like pigment (green)
  pickUp: 1,           // how fast the bristles pick up colour they pass through
  vividMix: 0.22,        // how much colour mixtures keep: 0 = they go greyish, 0.4 = very vivid
  canvasTexture: 1,      // the light canvas weave behind the painting: 0 = plain, 2 = twice as strong
  blender: 1,          // how strongly the blender brush mixes: 0.3 = gentle, 1 = strong (up to 1.3)
  knifeBody: 1.35,       // how thick the palette knife lays paint on (1 = like a brush)
  shadow: 0.42,        // strength of the shadow that thick paint casts on the white
  finger: 0.9,          // how far a fingertip drags wet paint: 0.5 = a short smear, 1 = a long one
  oil: 0.6,              // how quickly linseed oil smooths out brush marks: 0.3 = gentle, 1 = at once
  pastelBody: 1,         // how much pastel goes down in one pass: 0.5 = light and grainy, 2 = heavy and solid
  pastelGrain: 0.2,      // 0 = creamy smooth, 0.2 = a little tooth, 1 = rough and sandy
  pastelSoftness: 0.75,  // how soft the light on the pastel is: 0 = crisp, like the oil paint, 1 = very soft
  waxBody: 1,            // how thick the pastel builds up: 0.5 = thin, 1 = waxy, 2 = like candle wax
  metal: 1,             // how brightly gold, silver and copper reflect
  metalTexture: 0.8,    // how much the brush marks show in the metals: 0 = perfectly flat, 2 = strong
  glitter: 1,           // how brightly glitter flashes
  volume: 0.8,          // loudness of the sounds, 0 to 1
  maxZoom: 6,            // how far you can zoom in
  spacing: 0.8,        // the brush is pressed down once per this many px
  maxPixelRatio: 2,    // sharpness limit, to keep large screens fast
  undoSteps: 40,       // most undo steps kept
  undoMemoryMB: 220    // above this, old steps are dropped (never below 10)
};

const PAINTS = [
  // in the order they sit in the box; all but ochre and brown are matched to a printed colour chart
  ['white', '#ffffff'], ['lemon yellow', '#ffe320'], ['ochre', '#e09f1e'], ['orange', '#e86e23'],
  ['warm red', '#ef432f'], ['bright red', '#ec3138'], ['crimson', '#c9232d'], ['magenta', '#cb2160'],
  ['ink black', '#050506'], ['brown', '#8f5628'], ['bright green', '#02b355'], ['emerald', '#06634e'],
  ['sky blue', '#098dd7'], ['ultramarine', '#021489'], ['violet', '#622f8e'], ['purple', '#a63d9a'],
  // the last two numbers: how much metal, and how much glitter, is in the paint
  ['gold leaf', '#dba63a', 255, 0], ['silver leaf', '#c2c7cd', 255, 0], ['copper leaf', '#c87a52', 255, 0],
  ['gold glitter', '#d9a02c', 60, 255], ['rose glitter', '#d9487e', 30, 255], ['ice glitter', '#b9cfe0', 60, 255], ['violet glitter', '#6a45b8', 30, 255]
].map(([name, hex, metal = 0, glitter = 0]) => ({
  name, hex, foil: [metal, glitter], rgb: [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
}));

// The tools. `scale` is how wide each one is next to the size on the slider.
const TOOLS = {
  flat:    { kind: 0, scale: 1, only: 'oils' },
  round:   { kind: 1, scale: 0.4, only: 'oils' },    // lines and details
  fan:     { kind: 2, scale: 1.7, only: 'oils' },    // grass, hair, clouds
  knife:   { kind: 3, scale: 1.4 },    // clean: scrapes wet paint off. Loaded: spreads flat slabs
  blender: { kind: 4, scale: 1.3 },      // no paint of its own, it only moves what is there
  oil:     { kind: 6, scale: 1.3, only: 'oils' },    // linseed oil: levels brush marks, leaves the colours where they are
  picker:  { kind: 5, scale: 1 },      // takes a colour from the painting
  stick:   { kind: 7, scale: 0.6, only: 'pastels' },   // the tip of an oil pastel
  side:    { kind: 8, scale: 1.9, only: 'pastels' },   // the same stick laid on its side
  scratch: { kind: 9, scale: 0.22, only: 'pastels' },  // a point that scratches through to the colour below
  tape:    { kind: 10, scale: 1.3 },   // masking tape
  finger:  { kind: 11, scale: 1.15 }   // a fingertip: pushes thick wet paint about
};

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

/* Averaging two colours washes them out: yellow and blue would meet in grey. Real pigments
   stay colourful, so part of the colour lost in each mix is given back, in the mixture's own hue. */
const MIX = new Float32Array(3);
function keepColourful(lost, most) {             // lost: colour strength (squared) that averaging removed; most: the limit
  const r = MIX[0], g = MIX[1], b = MIX[2], l = (r + g + b) / 3, c = r * r + g * g + b * b - 3 * l * l;
  if (c < 1 || c >= most) return;
  const k = Math.sqrt(Math.min(1 + SETTINGS.vividMix * lost / (c + 500), most / c));
  MIX[0] = clamp(l + (r - l) * k, 3, 255); MIX[1] = clamp(l + (g - l) * k, 3, 255); MIX[2] = clamp(l + (b - l) * k, 3, 255);
}
const strength = (r, g, b) => { const t = r + g + b; return r * r + g * g + b * b - t * t / 3; };
function mix3(r, g, b, r2, g2, b2, t) {
  MIX[0] = blend(r, r2, t); MIX[1] = blend(g, g2, t); MIX[2] = blend(b, b2, t);
  const lost = t * (1 - t) * strength(r - r2, g - g2, b - b2);
  if (lost > 0.5) keepColourful(lost, Math.max(strength(r, g, b), strength(r2, g2, b2)));
}

/* =====================================================================
   THE PAINT LAYER
   For every pixel: height (z), cover (a), colour (p: r, g, b) and how matt it is (m).
   ===================================================================== */
const TILE = 64;           // undo is stored in squares this big
const DIRTY = 32;          // redrawing happens in squares this big

const PLANES = [['z', 1], ['a', 1], ['p', 3], ['m', 1], ['f', 2], ['u', 4]];   // f: how much metal and glitter it holds.   // u: the colour under the top one, and whether there is one
const planesOf = from => from.u ? PLANES : PLANES.slice(0, 5);           // dry paint is one solid layer   // and how many values each keeps per pixel

function makeLayer(w, h) {
  const n = w * h;
  return { w, h, z: new Float32Array(n), a: new Float32Array(n), p: new Uint8ClampedArray(n * 3), m: new Uint8Array(n), f: new Uint8Array(n * 2), u: new Uint8Array(n * 4), stamp: new Uint8Array(n), dry: null };
}
// Paint that has dried lies under the wet layer. It is made the first time something dries.
const DZ = 4096;           // dry height is kept in whole steps of 1/4096
function makeDry(w, h) { return { z: new Uint16Array(w * h), a: new Uint8Array(w * h), p: new Uint8ClampedArray(w * h * 3), m: new Uint8Array(w * h), f: new Uint8Array(w * h * 2) }; }
function copyPlanes(from, to, fw, fh, tw) {
  for (const [k, m] of planesOf(from)) for (let y = 0; y < fh; y++) to[k].set(from[k].subarray(y * fw * m, (y + 1) * fw * m), y * tw * m);
}

let S = 1;                 // surface pixels per CSS pixel

/* There are two surfaces: the painting and the little mixing palette. The one in
   use lends its paint to the variables below. */
const painting = { canvas: $('surface') }, palette = { canvas: $('mixer') };
for (const t of [painting, palette]) Object.assign(t, { ctx: t.canvas.getContext('2d', { alpha: false }), layer: null, dirty: null, dw: 0, dh: 0, anyDirty: false, ox: 0, oy: 0, k: 1 });
let surf = painting;
let { canvas, ctx, layer, dirty, dw, dh, anyDirty } = painting;
function use(t) {
  if (t === surf) return;
  Object.assign(surf, { layer, dirty, dw, dh, anyDirty });
  surf = t;
  ({ canvas, ctx, layer, dirty, dw, dh, anyDirty } = t);
}

function pixelRatio() { return clamp(window.devicePixelRatio || 1, 1, SETTINGS.maxPixelRatio); }

// The layer only ever grows, so resizing or rotating never loses paint.
function fitSurface() {
  if (layer && S !== pixelRatio() && !undoStack.length && !redoStack.length) layer = null;
  if (!layer) { S = pixelRatio(); fitPalette(); }
  const need = v => Math.ceil(v * S / TILE) * TILE;
  const w = Math.max(need(innerWidth), layer ? layer.w : 0);
  const h = Math.max(need(innerHeight), layer ? layer.h : 0);
  if (layer && layer.w === w && layer.h === h) return;
  const old = layer;
  layer = makeLayer(w, h);
  if (old) {
    copyPlanes(old, layer, old.w, old.h, w);
    if (old.dry) { layer.dry = makeDry(w, h); copyPlanes(old.dry, layer.dry, old.w, old.h, w); }
  }
  weave = null;
  sizeSurface(w, h);
  if (!old) tapes = [];
  buildMask();
  markDirty(0, 0, w, h); redraw();
}
function fitPalette() {
  use(palette);
  const w = Math.ceil(260 * S / TILE) * TILE, h = Math.ceil(170 * S / TILE) * TILE;
  layer = makeLayer(w, h);
  sizeSurface(w, h);
  use(painting);
}
function sizeSurface(w, h) {
  canvas.width = w; canvas.height = h;
  canvas.style.width = w / S + 'px'; canvas.style.height = h / S + 'px';
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  dw = w / DIRTY; dh = h / DIRTY;
  dirty = new Uint8Array(dw * dh);
}

function markDirty(x0, y0, x1, y1) {
  // Shadows fall down and to the right, so reach further that way.
  const reach = Math.ceil(7 * S);
  const back = Math.ceil(2.2 * S) + 2;               // and the soft light on pastel looks this far around
  x0 = Math.max(0, (x0 - back) / DIRTY | 0); y0 = Math.max(0, (y0 - back) / DIRTY | 0);
  x1 = Math.min(dw - 1, (x1 + reach) / DIRTY | 0); y1 = Math.min(dh - 1, (y1 + reach) / DIRTY | 0);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) dirty[y * dw + x] = 1;
  anyDirty = true;
}

/* =====================================================================
   LIGHT: turns thickness into light, shine and shadow.
   The light comes from the top left.
   ===================================================================== */
// The bare surface and the shadow on it, for light and dark mode.
const THEMES = { light: { ground: [255, 255, 255], shade: [58, 48, 38] }, dark: { ground: [31, 33, 37], shade: [4, 4, 6] } };
let ground = THEMES.light;
// Paper for the painting. Plain is white, or dark in dark mode.
const PAPERS = [['plain', null], ['cream', [247, 237, 214]], ['kraft', [203, 170, 126]], ['blue', [176, 198, 212]], ['grey', [142, 145, 150]], ['black', [32, 31, 33]]]
  .map(([name, rgb]) => ({ name, ground: rgb, shade: rgb && rgb[0] > 100 ? rgb.map(v => v * 0.24 | 0) : THEMES.dark.shade }));
let paper = PAPERS[0];
const sheet = () => paper.ground ? paper : ground;

/* ---------- masking tape ----------
   Laying tape lifts out the paint under it and keeps it safe. New paint lands on the tape like on
   anything else. Peeling puts back what was there, which leaves a crisp edge. */
let tapes = [], mask = null;                     // the strips, and how much of each pixel they cover
const TAPE = [233, 217, 170];
function tapeCover(t, x, y) {                    // 0 to 1, with a clean edge along it and torn ends
  const dx = x - t.x0, dy = y - t.y0, along = dx * t.c + dy * t.n, across = dy * t.c - dx * t.n;
  const torn = (noise(across / S / 2.2 + t.seed, 3) - 0.5) * 7 * S;
  return clamp(Math.min(t.w / 2 - Math.abs(across), along + torn, t.len - along + torn) + 0.5, 0, 1);
}
function eachTaped(t, f) {
  const { w, h } = layer, ex = Math.abs(t.n) * t.w / 2 + 6 * S, ey = Math.abs(t.c) * t.w / 2 + 6 * S;
  const x1 = Math.min(w - 1, Math.ceil(Math.max(t.x0, t.x1) + ex)), y1 = Math.min(h - 1, Math.ceil(Math.max(t.y0, t.y1) + ey));
  for (let y = Math.max(0, Math.floor(Math.min(t.y0, t.y1) - ey)); y <= y1; y++)
    for (let x = Math.max(0, Math.floor(Math.min(t.x0, t.x1) - ex)); x <= x1; x++) {
      const c = tapeCover(t, x, y);
      if (c > 0) f(y * w + x, c, (y / TILE | 0) * 1024 + (x / TILE | 0), (y % TILE) * TILE + x % TILE);
    }
}
function buildMask() {
  mask = tapes.length ? new Uint8Array(layer.w * layer.h) : null;
  for (const t of tapes) eachTaped(t, (i, c) => { const v = Math.round(c * 255); if (v > mask[i]) mask[i] = v; });
  markDirty(0, 0, layer.w - 1, layer.h - 1);
}
function keepTile(key) {                         // remember a whole square, wet and dry
  if (step.has(key)) return;
  const tx = key % 1024, ty = key / 1024 | 0, t = { wet: copyTile(tx, ty) };
  if (layer.dry) t.dry = copyTile(tx, ty, layer.dry);
  step.set(key, t);
}
function layTape(t) {
  finishStroke();
  step = new Map(); step.tapes = tapes;
  const { a, z, u, dry } = layer;
  eachTaped(t, (i, c, key) => {
    keepTile(key);
    a[i] *= 1 - c;
    if (c === 1) a[i] = z[i] = layer.m[i] = u[i * 4 + 3] = 0;
    if (dry) { dry.a[i] *= 1 - c; if (c === 1) dry.z[i] = 0; }
  });
  if (!step.size) { step = null; return; }
  t.below = new Map(step);
  tapes = [...tapes, t];
  buildMask(); commitStep();
}
function putBack(layerPart, tile, i, k, c) {     // one pixel, from a remembered square
  const full = c > 0.5;
  planesOf(layerPart).forEach(([key, m], n) => {
    if (key === 'a') { const old = tile ? tile[n][k] : 0; layerPart.a[i] = Math.max(old, layerPart.a[i] * (1 - c) + old * c); }
    else if (full) for (let j = 0; j < m; j++) layerPart[key][i * m + j] = tile ? tile[n][k * m + j] : 0;
  });
}
function peelTape() {
  finishStroke();
  if (!tapes.length) { say('There is no tape to peel'); return; }
  step = new Map(); step.tapes = tapes;
  for (const t of tapes) for (const key of t.below.keys()) keepTile(key);
  for (const t of [...tapes].reverse()) eachTaped(t, (i, c, key, k) => {
    const old = t.below.get(key);
    putBack(layer, old && old.wet, i, k, c);
    if (layer.dry) putBack(layer.dry, old && old.dry, i, k, c);
  });
  sfx('peel', Math.max(...tapes.map(t => t.len / S)));
  for (const t of tapes) flyOff(t);
  tapes = [];
  buildMask(); commitStep();
  say('Tape peeled off');
}
// Dry paint that is under tape at the same time as everything else.
function dryTile(wet, dry) {
  if (!wet) return dry || null;
  const n = TILE * TILE, [z, a, p, m, f] = wet;
  const o = dry ? dry.map(v => v.slice()) : [new Uint16Array(n), new Uint8Array(n), new Uint8ClampedArray(n * 3), new Uint8Array(n), new Uint8Array(n * 2)];
  for (let i = 0; i < n; i++) {
    const c = a[i];
    if (c <= 0) continue;
    const old = o[1][i] / 255 * (1 - c), all = c + old;
    for (let k = i * 3; k < i * 3 + 3; k++) o[2][k] = (p[k] * c + o[2][k] * old) / all;
    for (let k = i * 2; k < i * 2 + 2; k++) o[4][k] = (f[k] * c + o[4][k] * old) / all;
    o[3][i] = (m[i] * c + o[3][i] * old) / all; o[1][i] = Math.round(all * 255); o[0][i] = Math.min(65535, o[0][i] + z[i] * 0.88 * DZ);
  }
  return o;
}

/* The canvas weave: threads going over and under each other, lit from the top left.
   One square of it is worked out once and repeated. Values run from 0 (lit) to 1 (in shade). */
let weave = null, weaveSize = 0;
function makeWeave() {
  const T = Math.max(3, Math.round(2.6 * S)), n = 64, size = weaveSize = T * n;
  const h = new Float32Array(size * size), slub = [0, 1].map(() => Float32Array.from({ length: n }, () => 0.75 + 0.5 * Math.random()));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const cx = x / T | 0, cy = y / T | 0, u = (x % T + 0.5) / T - 0.5, v = (y % T + 0.5) / T - 0.5, over = (cx + cy) & 1;
    h[y * size + x] = Math.cos(Math.PI * (over ? v : u) * 0.92) * (0.55 + 0.45 * Math.cos(Math.PI * (over ? u : v))) * slub[over][over ? cy : cx];
  }
  weave = new Float32Array(size * size);
  const at = (x, y) => h[((y + size) % size) * size + (x + size) % size];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const slope = (at(x + 1, y) - at(x - 1, y)) * 0.48 + (at(x, y + 1) - at(x, y - 1)) * 0.56;
    weave[y * size + x] = clamp(0.62 - 0.42 * at(x, y) - slope * T * 0.09, 0, 1);
  }
}
let relief = new Float32Array(0), wetRelief, coverage;
const RGB = [0, 0, 0];
/* Metal and glitter. Metal is satin, like brushed leaf, with a wide band of light across it and faint clouds in it.
   Glitter is thousands of flat flecks, each facing its own way, and only the few that face the light flash. */
function metal(r, g, b, nx, ny, X, Y, fm, fg) {
  const A = X * 0.829 + Y * 0.559, B = Y * 0.829 - X * 0.559;       // turned, so no rows or columns show
  if (fm > 0.01) {
    // smooth metal: the brush lines are only a faint hint, and real edges catch the light. A wide band of light
    // crosses it, with faint clouds where the leaf is not quite flat
    const cloud = (noise(A / 13, B / 13 + 70) - 0.5) * 0.5 + (noise(A / 5, B / 5) - 0.5) * 0.32;
    const steep = Math.sqrt(nx * nx + ny * ny), only = SETTINGS.metalTexture / (1 + steep * 0.8) + 0.4 * smooth(1.3, 3, steep);
    const mx = nx * only + cloud, my = ny * only + (noise(A / 11 + 90, B / 11) - 0.5) * 0.3, face = -(mx * 0.65 + my * 0.75);
    const sweep = 0.5 + 0.5 * Math.cos((X + Y * 0.62) / 70 + face * 0.7), band = sweep * sweep * sweep;
    const env = clamp(0.86 + 0.26 * face, 0.78, 1.1) + band * 0.24, hot = clamp(env - 1, 0, 0.8) * SETTINGS.metal;
    r += (RGB[0] * 0.12 + RGB[0] * env * 0.9 + hot * hot * 250 - r) * fm;
    g += (RGB[1] * 0.12 + RGB[1] * env * 0.9 + hot * hot * 235 - g) * fm;
    b += (RGB[2] * 0.12 + RGB[2] * env * 0.9 + hot * hot * 190 - b) * fm;
  }
  if (fg > 0.02) for (let coat = 0; coat < 2; coat++) {              // fine glitter, with bigger flecks scattered over it
    const cell = coat ? 3.1 : 1.45, P = (coat ? B + 500 : A) / cell, row = Math.floor(P), Q = (coat ? A : B) / cell + NOISE[(row * 911) & 65535] * 7, col = Math.floor(Q);
    const at = (row * 137 + col * 7919 + coat * 30011) & 65535;       // each fleck has its own numbers
    const n0 = NOISE[at], n1 = NOISE[(at + 21011) & 65535], n2 = NOISE[(at + 40009) & 65535], n3 = NOISE[(at + 9973) & 65535];
    if (n3 > fg * (coat ? 0.34 : 1.1)) continue;
    const size = coat ? 0.16 + 0.2 * n0 : 0.3 + 0.3 * n0, dx = P - row - size - (1 - 2 * size) * n1, dy = Q - col - size - (1 - 2 * size) * n2;
    const fleck = clamp((size - Math.sqrt(dx * dx + dy * dy)) * cell * 1.6, 0, 1);
    if (fleck <= 0) continue;
    const u = NOISE[(at + 5003) & 65535] * 2.6 - 1.3 - nx * 0.3, v = NOISE[(at + 33013) & 65535] * 2.6 - 1.3 - ny * 0.3;
    const flash = Math.exp(-(u * u + v * v) * (coat ? 9 : 16)) * SETTINGS.glitter, own = 0.36 + 0.95 * n0 * n0 + 0.25 * n2;
    const hue = (n1 - 0.5) * 60, k = fleck * Math.min(1, fg * 1.5);
    r += (RGB[0] * own + hue + flash * 290 - r) * k; g += (RGB[1] * own + (n2 - 0.5) * 40 + flash * 280 - g) * k; b += (RGB[2] * own - hue + flash * 285 - b) * k;
  }
  RGB[0] = r; RGB[1] = g; RGB[2] = b;
}

function shade(L, x0, y0, w, h, out, stride) {
  const { z, a, p, m, f: foil, dry, w: W, h: H } = L, k = 1.25 * S, onSheet = L === painting.layer || (surf === painting && L === layer);
  const base = onSheet ? sheet() : ground, [g0, g1, g2] = base.ground, [hr, hg, hb] = base.shade, T = onSheet ? mask : null;
  // three taps along the light, so the shadow has a soft edge
  const s1 = Math.round(1.6 * S), t1 = Math.round(2.2 * S);
  const s0 = Math.round(0.8 * S), t0 = Math.round(1.1 * S), s2 = Math.round(2.5 * S), t2 = Math.round(3.4 * S);
  const s3 = Math.round(3.3 * S), t3 = Math.round(4.5 * S), s4 = Math.round(4.1 * S), t4 = Math.round(5.6 * S);   // only thick slabs reach this far

  // Gather the height of wet and dry paint together, with a margin for the taps.
  const near = Math.max(1, Math.round(S)), far = Math.round(2.2 * S);            // how far around the soft light looks
  const pad = t4 + 1, sw = w + pad + far + 1, shh = h + pad + far + 1;
  if (relief.length < sw * shh) { relief = new Float32Array(sw * shh); wetRelief = new Float32Array(sw * shh); coverage = new Float32Array(sw * shh); }
  const F = relief, V = wetRelief, C = coverage;
  for (let y = 0, o = 0; y < shh; y++) {
    const row = clamp(y0 - pad + y, 0, H - 1) * W;
    for (let x = 0; x < sw; x++, o++) {
      const px = x0 - pad + x, i = row + (px < 0 ? 0 : px >= W ? W - 1 : px), wet = a[i];
      F[o] = z[i]; V[o] = z[i] * wet; C[o] = wet;
      if (dry && dry.a[i]) { F[o] += dry.z[i] / DZ; C[o] = wet + dry.a[i] / 255 * (1 - wet); }
    }
  }
  const woven = onSheet ? SETTINGS.canvasTexture * (g1 > 110 ? -17 : 13) : 0;
  if (woven && !weave) makeWeave();
  const nr = near * sw, fr = far * sw, SOFT = SETTINGS.pastelSoftness;
  const o0 = t0 * sw + s0, o1 = t1 * sw + s1, o2 = t2 * sw + s2, o3 = t3 * sw + s3, o4 = t4 * sw + s4;
  for (let y = 0; y < h; y++) {
    let o = y * stride * 4, f = (y + pad) * sw + pad, i = (y0 + y) * W + x0;
    for (let x = 0; x < w; x++, o += 4, f++, i++) {
      const cover = C[f], wet = a[i];
      let sh = 0;
      if (cover < 0.996) sh = (Math.min(1, F[f - o0] * C[f - o0]) * 0.4 + Math.min(1, F[f - o1] * C[f - o1]) * 0.4 + Math.min(1, F[f - o2] * C[f - o2]) * 0.2 + clamp(F[f - o3] * C[f - o3] - 1, 0, 1) * 0.16 + clamp(F[f - o4] * C[f - o4] - 1, 0, 1) * 0.08) * SETTINGS.shadow;
      const th = woven && cover < 0.996 ? weave[(y0 + y) % weaveSize * weaveSize + (x0 + x) % weaveSize] * woven : 0;
      let gr = g0 + th, gg = g1 + th, gb = g2 + th * 1.1;
      if (T && cover < 0.996) {
        const c = T[i] / 255, X = x0 + x, Y = y0 + y;
        if (c < 1 && X >= s1 && Y >= t1) { const d = 1 - T[i - t1 * W - s1] / 255 * 0.2 * (1 - c); gr *= d; gg *= d; gb *= d; }   // the tape's thin shadow
        if (c > 0) {
          const crepe = (noise(X / S / 0.9, Y / S / 3) - 0.5) * 11 + (noise(X / S / 14, Y / S / 14) - 0.5) * 9;
          const rim = X > 0 && Y > 0 && X < W - 1 && Y < H - 1 ? (T[i + 1] - T[i - 1] + T[i + W] - T[i - W]) * 0.06 : 0;
          gr += (TAPE[0] + crepe + rim - gr) * c; gg += (TAPE[1] + crepe + rim - gg) * c; gb += (TAPE[2] + crepe + rim - gb) * c;
        }
      }
      let R = gr + (hr - gr) * sh, G = gg + (hg - gg) * sh, B = gb + (hb - gb) * sh;
      if (cover >= 0.004) {
        let nx = (F[f - 1] - F[f + 1]) * k, ny = (F[f - sw] - F[f + sw]) * k;
        // Pastel is lit by its broad shape, not by every speck, and its shaded sides stay light and clean.
        const wax = SOFT * ((wet > 0 ? m[i] * wet : 0) + (dry && dry.a[i] ? dry.m[i] * dry.a[i] / 255 * (1 - wet) : 0)) / (255 * cover);
        if (wax > 0.01) {
          const a1 = F[f - near - nr], b1 = F[f + near - nr], c1 = F[f - near + nr], d1 = F[f + near + nr];
          const a2 = F[f - far - nr], b2 = F[f + far - nr], c2 = F[f - far + nr], d2 = F[f + far + nr];
          const a3 = F[f - near - fr], b3 = F[f + near - fr], c3 = F[f - near + fr], d3 = F[f + near + fr];
          const span = k / (2 * near + 2 * far + 2 * far);
          let sx = (a1 + c1 - b1 - d1 + a2 + c2 - b2 - d2 + F[f - far] - F[f + far]) * span;
          let sy = (a1 + b1 - c1 - d1 + a3 + b3 - c3 - d3 + F[f - fr] - F[f + fr]) * span;
          const ease = 1 / Math.sqrt(1 + (sx * sx + sy * sy) * 1.4);
          nx += (sx * ease - nx) * wax; ny += (sy * ease - ny) * wax;
        }
        const l = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const lit = (-0.48 * nx - 0.56 * ny + 0.675) * l, glint = (-0.262 * nx - 0.306 * ny + 0.915) * l, q = i * 3;
        let r = wet > 0 ? p[q] : 0, g = wet > 0 ? p[q + 1] : 0, b = wet > 0 ? p[q + 2] : 0, gloss = wet > 0 ? 1 - m[i] * 0.0035 : 1;       // wax is matt
        if (dry && dry.a[i] && wet < 0.996) {   // dry paint: less shiny, and wet paint casts a shadow on it
          const under = dry.a[i] / 255 * (1 - wet), d = under / cover;
          const s = 1 - (Math.min(1, V[f - o0]) * 0.4 + Math.min(1, V[f - o1]) * 0.4 + Math.min(1, V[f - o2]) * 0.2 + clamp(V[f - o3] - 1, 0, 1) * 0.16 + clamp(V[f - o4] - 1, 0, 1) * 0.08) * SETTINGS.shadow;
          r += (dry.p[q] * s - r) * d; g += (dry.p[q + 1] * s - g) * d; b += (dry.p[q + 2] * s - b) * d;
          gloss *= 1 - d; gloss += d * 0.35 * (1 - dry.m[i] * 0.0035);
        }
        const gl = glint > 0.95 ? Math.pow(glint, 34) : 0;
        const shine = gl > 0.2 ? (gl - 0.2) * SETTINGS.shine * gloss * 150 * Math.min(1, F[f] * 1.6) : 0;
        const e = 0.42 + 0.2 * wax + (0.86 - 0.296 * wax) * (lit > 0 ? lit : 0);
        let r1 = r * e + shine, g1 = g * e + shine, b1 = b * e + shine;
        if (foiled) {
          let fm = wet > 0 ? foil[i * 2] * wet : 0, fg = wet > 0 ? foil[i * 2 + 1] * wet : 0;
          if (dry && dry.a[i]) { const under = dry.a[i] / 255 * (1 - wet); fm += dry.f[i * 2] * under; fg += dry.f[i * 2 + 1] * under; }
          if (fm + fg > 2) {
            RGB[0] = r; RGB[1] = g; RGB[2] = b;
            metal(r1, g1, b1, nx, ny, (x0 + x) / S, (y0 + y) / S, fm / cover / 255, fg / cover / 255);
            r1 = RGB[0]; g1 = RGB[1]; b1 = RGB[2];
          }
        }
        R += (r1 - R) * cover; G += (g1 - G) * cover; B += (b1 - B) * cover;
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

function copyTile(tx, ty, from = layer) {
  const { w } = layer, { a } = from;
  let blank = true;
  for (let y = 0; y < TILE && blank; y++) {
    const p = (ty * TILE + y) * w + tx * TILE;
    for (let x = 0; x < TILE; x++) if (a[p + x]) { blank = false; break; }
  }
  if (blank) return null;               // bare white costs nothing to remember
  return planesOf(from).map(([k, m]) => {
    const src = from[k], t = new src.constructor(TILE * TILE * m);
    for (let y = 0; y < TILE; y++) {
      const p = ((ty * TILE + y) * w + tx * TILE) * m;
      t.set(src.subarray(p, p + TILE * m), y * TILE * m);
    }
    return t;
  });
}
function putTile(tx, ty, tile, to = layer) {
  planesOf(to).forEach(([k, m], c) => {
    const dst = to[k];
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
      if (!step.has(key)) step.set(key, { wet: copyTile(tx, ty) });
    }
}
function commitStep() {
  if (surf !== painting) step = null;            // the palette is not part of the painting's undo
  if (step && step.size) {
    undoStack.push(step);
    redoStack.length = 0;
    const size = m => { let b = 0; for (const t of m.values()) for (const half of [t.wet, t.dry]) if (half) for (const plane of half) b += plane.byteLength; return b; };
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
    const now = { wet: copyTile(tx, ty) };
    putTile(tx, ty, t.wet);
    if ('dry' in t) { now.dry = copyTile(tx, ty, layer.dry); putTile(tx, ty, t.dry, layer.dry); }
    back.set(key, now);
  }
  if (m.tapes) { back.tapes = tapes; tapes = m.tapes; buildMask(); }
  to.push(back);
  updateButtons();
}
function wipe() {
  finishStroke();
  step = new Map();
  eachTile((tx, ty) => {
    const t = { wet: copyTile(tx, ty) };
    if (layer.dry) t.dry = copyTile(tx, ty, layer.dry);
    if (!t.wet && !t.dry) return;
    step.set(ty * 1024 + tx, t);
    putTile(tx, ty, null);
    if (t.dry) putTile(tx, ty, null, layer.dry);
  });
  if (tapes.length) { for (const key of tapes[0].below.keys()) keepTile(key); step.tapes = tapes; tapes = []; buildMask(); }
  commitStep();
}
function eachTile(f) {
  for (let ty = 0; ty < layer.h / TILE; ty++) for (let tx = 0; tx < layer.w / TILE; tx++) f(tx, ty);
}

/* Let it dry: wet paint sinks into the dry layer, so new paint covers it instead of mixing. */
function letDry() {
  finishStroke();
  step = new Map();
  const had = !!layer.dry;
  if (!had) layer.dry = makeDry(layer.w, layer.h);
  const { w, z, a, p, dry } = layer;
  eachTile((tx, ty) => {
    const wet = copyTile(tx, ty);
    if (!wet) return;
    step.set(ty * 1024 + tx, { wet, dry: copyTile(tx, ty, dry) });
    for (let y = ty * TILE; y < (ty + 1) * TILE; y++) for (let i = y * w + tx * TILE, end = i + TILE; i < end; i++) {
      const c = a[i];
      layer.u[i * 4 + 3] = 0;
      if (c <= 0) { z[i] = 0; continue; }
      const old = dry.a[i] / 255 * (1 - c), all = c + old;
      for (let k = i * 3; k < i * 3 + 3; k++) dry.p[k] = (p[k] * c + dry.p[k] * old) / all;
      if (foiled) for (let k = i * 2; k < i * 2 + 2; k++) dry.f[k] = (layer.f[k] * c + dry.f[k] * old) / all;
      dry.m[i] = (layer.m[i] * c + dry.m[i] * old) / all;
      dry.a[i] = Math.round(all * 255);
      dry.z[i] = Math.min(65535, dry.z[i] + z[i] * 0.88 * DZ);      // paint shrinks a little as it dries
      z[i] = a[i] = 0;
    }
    markDirty(tx * TILE, ty * TILE, (tx + 1) * TILE - 1, (ty + 1) * TILE - 1);
  });
  if (tapes.some(t => [...t.below.values()].some(b => b.wet))) {              // what is under the tape dries too
    for (const key of tapes[0].below.keys()) keepTile(key);
    step.tapes = tapes;
    tapes = tapes.map(t => ({ ...t, below: new Map([...t.below].map(([k, b]) => [k, { wet: null, dry: dryTile(b.wet, b.dry) }])) }));
  }
  if (step.size) say('Dry. New paint will cover it');
  else { say('There is no wet paint to dry'); if (!had) layer.dry = null; }
  commitStep();
}

// The colour at a point, averaged over a small spot. Null on bare white.
function colourAt(x, y, radius) {
  const { w, h, a, p, dry } = layer, sum = [0, 0, 0, 0, 0], R = Math.max(1, Math.round(radius));
  let n = 0;
  x = Math.round(x); y = Math.round(y);
  for (let py = Math.max(0, y - R); py <= Math.min(h - 1, y + R); py++) for (let px = Math.max(0, x - R); px <= Math.min(w - 1, x + R); px++) {
    if ((px - x) ** 2 + (py - y) ** 2 > R * R) continue;
    const i = py * w + px, wet = a[i], under = dry ? dry.a[i] / 255 * (1 - wet) : 0;
    n += wet + under;
    for (let k = 0; k < 3; k++) sum[k] += p[i * 3 + k] * wet + (under ? dry.p[i * 3 + k] * under : 0);
    if (foiled) for (let k = 0; k < 2; k++) sum[3 + k] += layer.f[i * 2 + k] * wet + (under ? dry.f[i * 2 + k] * under : 0);
  }
  if (n < 0.4 * 3 * R * R) return null;
  const mean = sum.map(v => Math.round(v / n)), rgb = mean.slice(0, 3);
  rgb.foil = mean.slice(3);
  return rgb;
}

/* =====================================================================
   THE BRUSH: 64 bristles, each with its own height, paint and colour
   ===================================================================== */
const N = 64;
const brush = { paint: null, tool: 'flat', loaded: false, left: 0, size: SETTINGS.brushWidth,
  streaks: null,          // the colour of each bristle after stirring or scraping, when they differ
  scraped: null,          // how far the paint scraped up by the knife still goes, in px
  picked: false };        // the blender has taken up a mix from the palette
//   // loaded: paint on the knife
const isWax = kind => kind === 7 || kind === 8;
const lays = tool => TOOLS[tool].kind < 3 || isWax(TOOLS[tool].kind);      // puts down colour of its own
let medium = 'oils';     // or 'pastels'
const paints = () => !!brush.paint && (lays(brush.tool) || (brush.tool === 'knife' && brush.loaded));
const holding = () => !!brush.paint || !lays(brush.tool);
const canWork = () => paints() || brush.tool === 'knife' || brush.tool === 'blender' || brush.tool === 'oil' || brush.tool === 'scratch' || brush.tool === 'tape' || brush.tool === 'finger';
function phoneFactor() { return Math.min(innerWidth, innerHeight) < 600 ? SETTINGS.phoneScale : 1; }
function brushWidth() { return brush.size * phoneFactor() * TOOLS[brush.tool].scale; }
const ENDLESS = SETTINGS.paintLasts === Infinity;
function paintLeft() { return !paints() ? 0 : brush.tool === 'knife' && brush.scraped !== null ? clamp(brush.scraped / 60, 0, 1) : ENDLESS ? 1 : brush.left / SETTINGS.paintLasts; }   // 1 = fresh dip, 0 = dry
function dip(paint) { finishStroke(); brush.paint = paint; brush.dose = 1;   // dose: fresh paint to stir into the palette
  brush.left = SETTINGS.paintLasts; brush.streaks = brush.scraped = null; brush.picked = false; }

/* Each stroke has a number. The first time it covers another colour, that colour is remembered
   underneath, ready to be scratched back into view. */
let strokeNo = 0;
function nextStroke() {
  if (++strokeNo > 255) { strokeNo = 1; for (const t of [painting, palette]) (t === surf ? layer : t.layer).stamp.fill(0); }
}
function bury(i, had, r, g, b) {
  const { p, u, stamp } = layer, q = i * 3, o = i * 4;
  stamp[i] = strokeNo;
  if (had < 0.3) { u[o + 3] = 0; return; }
  const from = Math.abs(p[q] - r) + Math.abs(p[q + 1] - g) + Math.abs(p[q + 2] - b);
  if (from < 70) return;                                                 // more of the same colour
  // A second coat over a half-mixed first one: the clean colour below both is the one to keep.
  if (u[o + 3] && from < 0.8 * (Math.abs(u[o] - r) + Math.abs(u[o + 1] - g) + Math.abs(u[o + 2] - b))) return;
  u[o] = p[q]; u[o + 1] = p[q + 1]; u[o + 2] = p[q + 2];
  u[o + 3] = 128 | (layer.f[i * 2] >> 5) << 3 | layer.f[i * 2 + 1] >> 5;          // the colour, and roughly its metal and glitter
}

let foiled = false;                               // has any metallic paint been used yet?
function gild(i, foil, share) {                   // the paint going down changes how metallic this pixel is
  const f = layer.f, k = i * 2;
  if (!foil[0] && !foil[1] && !f[k] && !f[k + 1]) return;
  const grit = Math.random();
  f[k] = f[k] + (foil[0] - f[k]) * share + grit; f[k + 1] = f[k + 1] + (foil[1] - f[k + 1]) * share + grit;
}
const PLAIN = [0, 0];

function newStroke(x, y, press) {      // x and y are in surface pixels from here on
  const rgb = paints() || brush.tool !== 'knife' && brush.paint ? brush.paint.rgb : [128, 128, 128], kind = TOOLS[brush.tool].kind, row = Math.random() * 256 | 0, width = brushWidth() / (surf === painting ? view.k : 1);
  nextStroke();
  const s = {
    x, y, px: x, py: y, mx: x, my: y, raw: null, len: 0, dir: null, press, begun: false,
    half: width / 2 * S,
    gap: SETTINGS.spacing * S * Math.max(0.7, width / 34),
    grooves: Math.pow(width / 34, 0.6),       // wide brushes get more grooves, not fatter ones
    foil: brush.paint && brush.paint.foil || PLAIN, gotFoil: [0, 0],
    seed: row, wide: 1, fat: 1, end: 0,
    hair: new Float32Array(N + 1), fine: new Float32Array(N + 1), rag: new Float32Array(N + 1),
    col: new Float32Array((N + 1) * 3), base: null,  // base: the colour each bristle was loaded with
    kind, scrapes: kind === 3 && !brush.loaded, lift: 0, taper: 1, moved: 1, tine: kind === 2 ? fanHairs() : null,
    got: kind === 3 ? new Float32Array((N + 1) * 4) : null,     // paint scraped up: r, g, b, amount
    blends: kind === 4,             // the blender: what each bristle is carrying
    held: new Float32Array(N + 1), high: new Float32Array(N + 1), clean: new Uint8Array(N + 1).fill(1)
  };
  for (let i = 0; i <= N; i++) {
    const t = kind === 0 && !(brush.paint && brush.paint.foil && brush.paint.foil[0] > 200) ? (noise(i / 11 + 60, row + 30) - 0.5) * 0.16 + (Math.random() - 0.5) * 0.03 : (Math.random() - 0.5) * (kind === 3 || brush.paint && brush.paint.foil && brush.paint.foil[0] > 200 ? 0.02 : 0.12);
    s.rag[i] = kind === 3 ? noise(i / 20, row + 90) * 1.1 - 0.55
      : noise(i / 9, row + 90) * 0.75 + noise(i / 2, row + 91) * 0.35 - 0.55;
    s.fine[i] = Math.random();
    for (let c = 0; c < 3; c++) {
      const v = brush.streaks && paints() ? brush.streaks[i * 3 + c] : rgb[c];
      s.col[i * 3 + c] = clamp(t > 0 ? v + (255 - v) * t : v * (1 + t), 3, 255);
    }
  }
  if (s.foil[0] || s.foil[1]) foiled = true;
  s.base = s.col.slice();
  if (s.blends) s.gap = Math.max(S, s.half * 0.17);      // a soft brush needs fewer presses
  if (kind === 6) s.gap = Math.max(S, s.half * 0.28);
  if (kind === 9) s.gap = Math.max(0.6 * S, s.half * 0.35);
  if (kind === 0) s.gap = Math.max(0.8 * S, s.half * 0.075);
  if (kind === 11) s.gap = Math.max(S, s.half * 0.16);
  if (isWax(kind)) s.gap = Math.max(S, waxDepth(s) * (kind === 7 ? 0.2 : 0.5));
  if (kind === 2) s.gap = SETTINGS.spacing * S * Math.max(0.8, width / 60);
  if (kind === 3) s.gap = SETTINGS.spacing * S * Math.max(0.9, width / 42);
  return s;
}

// A fan brush is a row of separate clumps, thick and thin, with gaps between.
function fanHairs() {
  const t = new Float32Array(N + 1);
  for (let c = 1 + Math.random() * 2; c < N; c += 3.2 + Math.random() * 3) {
    const wide = 0.9 + Math.random() * 1.1, strong = 0.65 + Math.random() * 0.45;
    for (let i = 0; i <= N; i++) t[i] = Math.max(t[i], strong * (1 - ((i - c) / wide / 1.7) ** 2));
  }
  return t;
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

/* The flat brush, loaded with buttery oil paint. The body of the stroke is smooth, with a few broad swells and
   only a hint of bristle. Paint squeezes out into a lip along the sides and in front, where it stays when the
   brush lifts. The sides melt into wet paint, and the brush slowly takes up the colours it passes through. */
const soft = new Float32Array(N + 1);
// Wet paint meeting wet paint: ease one pixel's height and colour towards the paint d pixels around it.
function fuse(i, px, py, d, level, melt) {
  const { w: W, h: H, z, a, p } = layer;
  let k = 0, h = 0, r = 0, g = 0, b = 0;
  for (let t = 0; t < 4; t++) {
    const x = px + (t === 0 ? d : t === 1 ? -d : 0), y = py + (t === 2 ? d : t === 3 ? -d : 0);
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const o = y * W + x;
    if (a[o] < 0.6) continue;
    k++; h += z[o]; r += p[o * 3]; g += p[o * 3 + 1]; b += p[o * 3 + 2];
  }
  if (!k) return;
  z[i] += (h / k - z[i]) * level;
  const q = i * 3;
  if (Math.abs(p[q] * k - r) + Math.abs(p[q + 1] * k - g) + Math.abs(p[q + 2] * k - b) < 6 * k) return;
  mix3(Math.max(3, p[q]), Math.max(3, p[q + 1]), Math.max(3, p[q + 2]), Math.max(3, r / k), Math.max(3, g / k), Math.max(3, b / k), melt);
  p[q] = MIX[0]; p[q + 1] = MIX[1]; p[q + 2] = MIX[2];
}
function butterDab(s, x, y) {
  bristles(s);
  const { w: W, h: H, z, a, p, m: matt, stamp } = layer, { col, base, hair: hairs } = s;
  // Every stroke is held a little differently: tilted, blunter or rounder, and it widens as the brush is pressed in.
  const one = hash(s.seed + 1), two = hash(s.seed + 300), into = Math.min(1, s.len / (s.half * (0.5 + one)));
  const R = Math.max(1.2 * Math.sqrt(S), s.half * s.wide * s.press * (0.72 + 0.28 * Math.sqrt(into))), T = Math.max(1.6 * Math.sqrt(S), R * (0.38 + 0.16 * two)), tilt = (one - 0.5) * 1.5;
  const c = Math.cos(s.dir), n = Math.sin(s.dir), t = s.len / S, way = (s.x1 || 0) * c + (s.y1 || 0) * n < 0 ? -1 : 1;
  const load = paintLeft(), grainy = load <= 0.75, fade = clamp(load * 6, 0, 1), marks = SETTINGS.brushMarks, px1 = R / S;
  for (let i = 0; i <= N; i++) {
    const at = (i / N - 0.5) * px1;                // a swell is a few pixels wide, however big the brush
    soft[i] = 0.62 * (noise(at / 4.6 + 31, s.seed + t / 46) - 0.5) + 0.34 * (noise(at / 1.9 + 90, s.seed + 80 + t / 30) - 0.5) + (hairs[i] - 0.5) * 1.1 * marks;
  }
  const lipL = 0.12 + 0.95 * noise(t / 26, s.seed + 25) ** 2, lipR = 0.12 + 0.95 * noise(t / 26, s.seed + 35) ** 2, lipF = (0.5 + 0.4 * noise(t / 9, s.seed + 45)) * (s.end ? 1 : 0.18);     // the lip in front only stays where the brush lifts
  const wideLip = clamp(1.7 * S / R, 0.05, 0.22), torn = Math.min(0.24, 2.1 * S / R), melt = Math.min(0.05 + 0.7 * clamp(SETTINGS.softEdges, 0, 1), 0.06 + 11 * SETTINGS.softEdges * S / R), young = clamp(1 - s.len / T, 0, 1), body = SETTINGS.thickness * (0.55 + 0.45 * load);
  const over = layer.over || (layer.over = new Uint8Array(W * H));       // how wet each pixel was before this stroke reached it
  const run = clamp(SETTINGS.softEdges, 0, 1), skirt = 1 + run * Math.min(0.3, 7 * S / R), near = Math.max(1, Math.round(1.2 * S)), wide = Math.max(2, Math.round(Math.min(3.2 * S, R * 0.2)));
  const reach = Math.max(skirt, 1 + torn * 0.7), long = T * (1 + Math.abs(tilt)), ex = (Math.abs(n) * R + Math.abs(c) * long) * reach, ey = (Math.abs(c) * R + Math.abs(n) * long) * reach;
  const x0 = Math.max(0, Math.floor(x - ex)), x1 = Math.min(W - 1, Math.ceil(x + ex)), y0 = Math.max(0, Math.floor(y - ey)), y1 = Math.min(H - 1, Math.ceil(y + ey));
  if (x0 > x1 || y0 > y1) return;
  remember(x0, y0, x1, y1);
  markDirty(x0, y0, x1, y1);
  SUMS.fill(0);
  const press = 1 - Math.pow(0.5, clamp(s.moved, 0.15, 1.5));
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const dx = px - x, dy = py - y, v = (dy * c - dx * n) / R, av = v < 0 ? -v : v, u = (dx * c + dy * n) * way / T + tilt * v * way, au = u < 0 ? -u : u;
    if (av >= reach || au >= reach) continue;
    let D = av * av * av + au * au * au;           // a flat brush with rounded corners
    const inner = D < 0.12;                        // well inside: none of the edge work is needed
    D = inner ? 0.49 : Math.cbrt(D);
    let rough = 0;
    if (!inner) {                                  // edges of thick paint are never quite even
      D += rough = ((noise(px / S / 5 + s.seed, py / S / 5) - 0.5) * 1.5 + (noise(px / S / 1.6, py / S / 1.6 + s.seed) - 0.5) * 0.6) * torn;
      if (D >= 1) {                                // just outside, wet paint is drawn softly into the stroke
        const i = py * W + px;
        if (D < skirt && a[i] > 0.6 && stamp[i] !== strokeNo) { const k = run * press * (skirt - D) / (skirt - 1); fuse(i, px, py, (px + py) & 1 ? near : wide, k * 0.5, k * 0.45); }
        continue;
      }
    }
    const f = clamp((v + 1) * 0.5 * N, 0, N - 0.001), j = f | 0, e = f - j, i = py * W + px, q = i * 3, had = a[i];
    const side = Math.min(1, (1 - D) * R * 0.6), hair = hairs[j] * (1 - e) + hairs[j + 1] * e;
    const grain = grainy ? noise(px / S / 1.7, py / S / 1.7) : 0.5;
    const wet = clamp((load * 1.75 + hair * 1.5 + grain * 0.45 - 1.02) * 3, 0, 1) * fade * side;
    const o = j * 3, m0 = col[o] * (1 - e) + col[o + 3] * e, m1 = col[o + 1] * (1 - e) + col[o + 4] * e, m2 = col[o + 2] * (1 - e) + col[o + 5] * e;
    if (had > 0.05) {                              // what the bristles pass through
      const k = (e < 0.5 ? j : j + 1) * 7, w = side * had;
      SUMS[k] += p[q] * w; SUMS[k + 1] += p[q + 1] * w; SUMS[k + 2] += p[q + 2] * w; SUMS[k + 4] += w;
    }
    SUMS[(e < 0.5 ? j : j + 1) * 7 + 6] += side;
    if (wet > 0) {
      if (stamp[i] !== strokeNo) over[i] = had * 255;
      const under = over[i] / 255 * run, bare = 1 - 0.92 * under;            // on wet paint there is no lip, and little texture of its own
      const l = (1 - wideLip * 1.25 - av - rough) / wideLip, l2 = (1 - wideLip * 1.25 - D) / wideLip;       // along the sides, and in front
      const lip = (l > 2.4 || l < -2.4 ? 0 : Math.exp(-l * l) * (v < 0 ? lipL : lipR)) + (u <= 0 || l2 > 2.4 ? 0 : Math.exp(-l2 * l2) * lipF * u * (1.1 - av * 0.6));
      const swell = noise(px / S / 13 + 7, py / S / 13 + s.seed) - 0.5;
      const h = body * Math.max(0.1, 0.36 + (soft[j] * (1 - e) + soft[j + 1] * e) * (1 - 0.35 * under) + swell * 0.4 + lip * 0.9 * bare) + Math.min(0.9, z[i]) * 0.26;
      // the front of the brush shapes the paint; the back only trails over it, so the presses leave no ripples
      z[i] += (h - z[i]) * wet * Math.max(young, had < 0.02 ? 1 : 0, press * smooth(-0.75, 0.35, u)) * (1 - under * (1 - smooth(0, 0.5, 1 - D)));
      a[i] = Math.max(had, Math.min(had + (1 - had) * wet, side));
      if (foiled) gild(i, s.foil, had < 0.02 ? 1 : wet);
      if (matt[i]) matt[i] *= 1 - wet;
      if (stamp[i] !== strokeNo && (wet > 0.3 || had < 0.02)) bury(i, had, m0, m1, m2);
    } else z[i] *= 1 - 0.02 * side * had;
    if (a[i] <= 0) continue;
    if (had < 0.02) { p[q] = m0; p[q + 1] = m1; p[q + 2] = m2; continue; }
    // full colour in the middle; towards the sides the two paints melt together
    const wetIn = stamp[i] === strokeNo ? over[i] / 255 * run : had * run, m = melt * (0.45 + 1.1 * hair) * (1 + 0.9 * wetIn);
    const mix = Math.max(wet * (0.035 + 0.4 * smooth(0, m, 1 - D)) * (1 - 0.35 * wetIn), had * side * 0.07 * (1 - 0.7 * wetIn));
    mix3(Math.max(3, p[q]), Math.max(3, p[q + 1]), Math.max(3, p[q + 2]), Math.max(3, m0), Math.max(3, m1), Math.max(3, m2), mix);
    p[q] = MIX[0]; p[q + 1] = MIX[1]; p[q + 2] = MIX[2];
    if (!inner && wetIn > 0.05) { const k = wetIn * press * smooth(0.45, 0.8, D); if (k > 0.02) fuse(i, px, py, (px + py) & 1 ? near : wide, k * 0.55, k * 0.45); }
  }
  // The brush takes up colour once per press, by distance, so every size and speed feels the same.
  const far = s.moved * s.gap / S, stirring = surf === palette, pull = (stirring ? 0.7 + 9 * (1 - brush.dose) : 1) * SETTINGS.pickUp, top = stirring ? 5 * brush.dose : 1;
  const took = 1 - Math.exp(-far * pull / 52), fed = 1 - Math.exp(-far * load * top / 190);
  for (let i = 0; i <= N; i++) {
    const k = i * 7, o = i * 3, w = SUMS[k + 4];
    if (w > 0) {
      mix3(col[o], col[o + 1], col[o + 2], clamp(SUMS[k] / w, 3, 255), clamp(SUMS[k + 1] / w, 3, 255), clamp(SUMS[k + 2] / w, 3, 255), took * w / SUMS[k + 6]);
      col[o] = MIX[0]; col[o + 1] = MIX[1]; col[o + 2] = MIX[2];
    }
    for (let q = o; q < o + 3; q++) col[q] = blend(col[q], base[q], fed);
  }
  const share = Math.min(0.3, far * 0.03);         // neighbouring bristles share paint, so colours do not run in threads
  for (let i = 1; i < N; i++) for (let q = i * 3; q < i * 3 + 3; q++) col[q] += ((col[q - 3] + col[q + 3]) / 2 - col[q]) * share;
}

// Press the brush down once at x, y.
function dab(s, x, y) {
  if (s.blends) { blendDab(s, x, y); return; }
  if (s.kind === 6) { oilDab(s, x, y); return; }
  if (isWax(s.kind)) { waxDab(s, x, y); return; }
  if (s.kind === 9) { scratchDab(s, x, y); return; }
  if (s.kind === 11) { fingerDab(s, x, y); return; }
  if (s.kind === 0) { butterDab(s, x, y); return; }
  bristles(s);
  const { w: W, h: H, z, a, p, m: matt, stamp } = layer, { rag, hair: hairs, col, base, kind, tine } = s;
  const round = kind === 1, fan = kind === 2, knife = kind === 3;
  const R = Math.max(1.2 * Math.sqrt(S), s.half * (round || knife ? 1 : s.wide) * s.press * s.taper);
  const T = round ? R * 0.95 : Math.max(2.2, R * (fan ? 0.09 : knife ? 0.13 : 0.2));
  const ragged = knife && !s.scrapes ? Math.min(R * 0.3, 9 * S) : T * (round ? 0 : fan ? 1.6 : knife ? 0.5 : 2.4), arc = fan ? R * 0.2 : 0;
  const c = Math.cos(s.dir), n = Math.sin(s.dir);
  const load = paintLeft(), grainy = load <= 0.75;
  const blob = (0.5 * Math.exp(-s.len / (10 * S)) + s.end) * (fan ? 0.2 : 1);   // extra paint where a stroke starts and stops
  // The knife builds up by distance, not by presses, so slowing down leaves no lines.
  const lay = knife ? 1 - Math.pow(0.45, s.moved) : 0.55;
  const thick = SETTINGS.thickness * (fan ? 0.55 : 1), full = (0.45 + 0.55 * load) * (knife ? 1 : s.fat), fade = clamp(load * 6, 0, 1);
  // Many pixels share a bristle on a big brush, so each one passes on less colour.
  const rate = Math.min(3, Math.pow(34 / s.half, 2)) * SETTINGS.pickUp;
  // On the palette a dip gives up its paint over a short distance. After that the
  // bristles only take up the mix, so stirring evens it out.
  const stirring = surf === palette, pull = stirring ? 0.5 + 8 * (1 - brush.dose) : 1, top = stirring ? 6 * brush.dose : 1;
  // A loaded knife: the edges wander, and paint squeezed out from under the blade banks up along them.
  const t = s.len / S, slab = knife && !s.scrapes, body = SETTINGS.knifeBody * SETTINGS.thickness;
  const waxy = slab && medium === 'pastels', lump = s.seed * 3.7;      // with the pastels, the knife spreads soft matt wax
  const edgeL = slab ? 1 - 0.07 * noise(t / 24, s.seed + 5) : 1;
  const edgeR = slab ? 1 - 0.07 * noise(t / 24, s.seed + 15) : 1;
  const bankL = 0.5 + 0.6 * noise(t / 30, s.seed + 25), bankR = 0.5 + 0.6 * noise(t / 30, s.seed + 35);
  const bankWide = clamp(3.2 * S / R, 0.05, 0.2), chatter = slab ? 0.10 * Math.sin(t / 17 + s.seed) + 0.08 * Math.sin(t / 41 + s.seed * 2) : 0;
  const along = T + ragged * 0.57 + arc;                       // furthest a ragged bristle can reach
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
      const f = Math.min(N - 0.001, (v + 1) * 0.5 * N), j = f | 0, e = f - j;
      const u = Math.abs(dx * c + dy * n + (rag[j] * (1 - e) + rag[j + 1] * e) * ragged + arc * v * v) / T;
      if (u >= 1) continue;
      let av = v < 0 ? -v : v, side, foot;
      let broad = 0, fray = 0;
      if (waxy) {
        broad = noise(px / S / 7 + lump, py / S / 7); fray = noise(px / S / 2.6 + 9, py / S / 2.6 + lump);
        av = Math.max(0, av + (fray - 0.35) * Math.min(0.4, 5 * S / R));                       // torn edges
      }
      if (slab) { av /= v < 0 ? edgeL : edgeR; if (av >= 1) continue; }
      if (round) {
        const d = Math.sqrt(v * v + u * u);
        if (d >= 1) continue;
        side = foot = Math.min(1, (1 - d) * R * 0.75);
      } else { side = Math.min(1, (1 - av) * R * 0.75); foot = side * Math.min(1, (1 - u) * 2.5); }
      let hair = hairs[j] * (1 - e) + hairs[j + 1] * e;
      if (fan) {                                                          // clumps lift off one by one
        const t = clamp(((tine[j] * (1 - e) + tine[j + 1] * e) - 0.22 - s.lift - (hair - 0.5) * 0.7) * 3, 0, 1);
        if (t <= 0) continue;
        side *= t; foot *= t;
      } else if (knife) {
        if (s.scrapes) { scrape(s, py * W + px, av, foot, hair, j); continue; }
        hair = 0.55 + (hair - 0.5) * (waxy ? 0.6 : 0.18);                                // a blade leaves only faint grooves
      } else if (round) hair = 0.12 + hair * 0.12 + Math.sqrt(1 - v * v) * 0.95;    // a smooth, rounded bead of paint
      const grain = grainy ? noise(px / S / 1.7, py / S / 1.7) : 0.5;     // dry-brush grain
      const i = py * W + px, had = a[i];
      // the last of the paint fades out to nothing
      const wet = clamp((load * 1.75 + hair * 1.5 + grain * 0.45 - 1.02) * 3, 0, 1) * fade * foot;
      // a brush dragged through wet paint pushes it around and mixes it, even once it is dry
      const smear = had > 0.05 ? foot * had * (0.22 + 0.3 * hair) : 0;
      if (wet <= 0 && smear < 0.01) continue;
      if (wet > 0) {
        const r = (av - 0.9) / 0.075, rim = round || fan || slab ? 0 : Math.exp(-r * r);   // slightly raised edges
        const r2 = (1 - bankWide - av) / bankWide;
        const h = waxy ? SETTINGS.waxBody * body * (0.22 + 0.85 * broad * broad + 0.75 * hair + (0.12 + 0.2 * SETTINGS.pastelGrain) * (fray - 0.3) + 0.24 * SETTINGS.pastelGrain * noise(px / S / 0.8, py / S / 0.8)
          + Math.exp(-r2 * r2) * (v < 0 ? bankL : bankR) * (0.5 + fray) * 0.8 + blob * (0.5 + broad)) + Math.min(1.2, z[i]) * 0.2
          : slab ? body * (0.62 + 0.34 * (1 - av * av) + 0.85 * (noise((px * 0.8 + py * 0.6) / S / 30, (py * 0.8 - px * 0.6) / S / 30) - 0.5) + 0.8 * (hair - 0.55) + chatter   // smooth, buttery body
          + Math.exp(-r2 * r2) * (v < 0 ? bankL : bankR) * 0.9 + blob * (0.6 + 0.5 * hairs[j])) + Math.min(1.2, z[i]) * 0.25
          : thick * (0.12 + full * (1.05 * hair + rim * 0.4 * (0.3 + hair)) + blob * (0.4 + hair)) + Math.min(0.5, z[i]) * 0.22;
        z[i] += (h - z[i]) * wet * lay;
        // cover never passes the brush's own soft edge, so the sides stay smooth
        const more = had + (1 - had) * wet;
        a[i] = Math.max(had, Math.min(more, side));
        if (foiled) gild(i, s.foil, had < 0.02 ? 1 : wet);
        if (waxy) matt[i] += (255 - matt[i]) * wet; else if (matt[i]) matt[i] *= 1 - wet;
      } else z[i] *= 1 - smear * 0.03;                                    // smudging softens the ridges
      // New paint mixes with what is under it instead of covering it, and the brush
      // picks up some of that colour and carries it along. Bare white never mixes in.
      const mix = had < 0.02 ? 1 : slab ? wet * clamp(0.35 + (hair - 0.5) * 4, 0.06, 0.8) :   // lies on top, with streaks of what was there
        Math.max(had > 0.3 ? 0.4 * wet : wet, smear * 0.4), odd = (px + py) & 1;
      const take = odd && had > 0.02 ? Math.min(0.5, (0.008 + smear * (slab && !stirring ? 0.02 : 0.06)) * rate * pull) : 0;
      const feed = odd ? Math.min(0.5, 0.008 * load * rate * top) : 0;                   // paint in the brush tops the bristles up
      if (stamp[i] !== strokeNo && (wet > 0.3 || had < 0.02)) bury(i, had, col[j * 3], col[j * 3 + 1], col[j * 3 + 2]);
      const q = i * 3, o = j * 3, m0 = col[o], m1 = col[o + 1], m2 = col[o + 2];
      if (had < 0.02) { p[q] = m0; p[q + 1] = m1; p[q + 2] = m2; }
      else {
        const t0 = Math.max(3, p[q]), t1 = Math.max(3, p[q + 1]), t2 = Math.max(3, p[q + 2]);
        mix3(t0, t1, t2, m0, m1, m2, mix);
        p[q] = MIX[0]; p[q + 1] = MIX[1]; p[q + 2] = MIX[2];
        if (take > 0) { mix3(m0, m1, m2, t0, t1, t2, take); col[o] = MIX[0]; col[o + 1] = MIX[1]; col[o + 2] = MIX[2]; }
      }
      if (feed > 0) for (let k = o; k < o + 3; k++) col[k] = blend(col[k], base[k], feed);
    }
  }
}

// A clean knife lifts wet paint off. The first pass leaves a thin stain; another takes it away.
function scrape(s, i, av, foot, hair, j) {
  const { z, a } = layer, had = a[i];
  if (had <= 0) return;
  if (av > 0.93) { if (had > 0.6) z[i] = Math.min(2.2, z[i] + 0.05 * foot); return; }   // paint pushed to the sides
  const was = had * z[i];
  const stain = Math.min(had * 0.55, clamp((hair - 0.45) * 0.5, 0, 0.16));
  a[i] = had + (stain - had) * foot * 0.5;
  z[i] *= 1 - foot * 0.45;
  if (a[i] < 0.012) a[i] = z[i] = 0;
  if (a[i] < 0.3) layer.u[i * 4 + 3] = 0;
  const got = was - a[i] * z[i], o = j * 4, q = i * 3, p = layer.p;
  if (got > 0) { s.got[o] += p[q] * got; s.got[o + 1] += p[q + 1] * got; s.got[o + 2] += p[q + 2] * got; s.got[o + 3] += got; s.gotFoil[0] += layer.f[i * 2] * got; s.gotFoil[1] += layer.f[i * 2 + 1] * got; }
}
// What came off is now on the blade, streaks and all, ready to spread somewhere else.
function loadScraped(s) {
  const sum = [0, 0, 0, 0];
  for (let i = 0; i < s.got.length; i++) sum[i & 3] += s.got[i];
  const far = sum[3] / (2 * s.half) / S * 2.5;                // paint for this many px, on the generous side
  if (far < 12) return;
  const mean = [0, 1, 2].map(k => Math.round(sum[k] / sum[3])), streaks = new Float32Array((N + 1) * 3);
  for (let i = 0; i <= N; i++) for (let k = 0; k < 3; k++) {
    let v = 0, w = sum[3] / N * 0.08;                         // neighbours run together a little
    v = mean[k] * w;
    for (let d = -3; d <= 3; d++) if (i + d >= 0 && i + d <= N) { const o = (i + d) * 4, f = 4 - Math.abs(d); v += s.got[o + k] * f; w += s.got[o + 3] * f; }
    streaks[i * 3 + k] = v / w;
  }
  mean.foil = s.gotFoil.map(v => Math.round(v / sum[3]));
  setOwn(mean, medium === 'pastels' ? 'scraped pastel' : 'scraped paint');
  brush.streaks = streaks; brush.scraped = Math.max(80, far);
}

/* Oil pastel: thick, soft, matt wax. It goes on dense and creamy, with torn edges and a few places where
   it skips and shows the colour underneath. The stick shoves wax up into lips along its sides and at the end
   of a stroke, and drags streaks of the colour below along with it. */
const waxDepth = s => s.kind === 7 ? s.half : Math.max(3 * S, s.half * 0.15);   // half the length of the mark along the stroke
let sideDir = 0;                       // which way the stick on its side was last pulled
function waxDab(s, x, y) {
  bristles(s);
  if (!weave) makeWeave();
  const { w: W, h: H, z, a, p, m: matt, stamp } = layer, { hair: hairs, col, base } = s, side = s.kind === 8;
  const hard = clamp(s.press, 0.6, 1.15), R = Math.max(1.3 * S, s.half * (side ? 1 : 0.7 + 0.3 * hard)), T = side ? waxDepth(s) : R;
  const c = Math.cos(s.dir), n = Math.sin(s.dir);
  if (side) sideDir = s.dir;
  const ex = Math.abs(n) * R + Math.abs(c) * T, ey = Math.abs(c) * R + Math.abs(n) * T;
  const x0 = Math.max(0, Math.floor(x - ex)), x1 = Math.min(W - 1, Math.ceil(x + ex));
  const y0 = Math.max(0, Math.floor(y - ey)), y1 = Math.min(H - 1, Math.ceil(y + ey));
  if (x0 > x1 || y0 > y1) return;
  remember(x0, y0, x1, y1);
  markDirty(x0, y0, x1, y1);
  // measured by distance, so speed, brush size and pauses do not change how much wax goes down
  const rate = 3.6 * SETTINGS.pastelBody * s.gap / (2 * T) * s.moved + (s.pressed ? 0 : 1.6), need = (side ? 0.43 : 0.38) - 0.4 * (hard - 1);
  s.pressed = true;                                          // the first touch is a firm press, so a stroke starts solid
  const grain = SETTINGS.pastelGrain, body = SETTINGS.waxBody * SETTINGS.thickness, drag = 0.03 * Math.min(3, Math.pow(34 / s.half, 2)) * SETTINGS.pickUp, t = s.len / S;
  // the lips: they come and go along the stroke, differently on each side
  const lipL = smooth(0.42, 0.75, noise(t / 16, s.seed + 5)), lipR = smooth(0.42, 0.75, noise(t / 16, s.seed + 35));
  const rough = s.end || s.len < 2 * T ? 1.3 : 0.35;         // ragged where the stroke starts and stops, solid in between
  const lipAt = 1 - Math.min(0.3, 3.2 * S / R), lipWide = Math.min(0.2, 2.4 * S / R) ** 2;
  const ahead = (s.x1 ?? 0) * c + (s.y1 ?? 0) * n < 0 ? -1 : 1, patch = s.seed * 3.7;
  for (let py = y0; py <= y1; py++) {
    const dy = py - y;
    let from = x0 - x, to = x1 - x;
    if (Math.abs(n) > 1e-3) { const m = dy * c / n, e = R / Math.abs(n); from = Math.max(from, m - e); to = Math.min(to, m + e); }
    if (Math.abs(c) > 1e-3) { const m = -dy * n / c, e = T / Math.abs(c); from = Math.max(from, m - e); to = Math.min(to, m + e); }
    const xb = Math.min(x1, Math.floor(x + to));
    for (let px = Math.max(x0, Math.ceil(x + from)); px <= xb; px++) {
      const dx = px - x, v = (dy * c - dx * n) / R, u = (dx * c + dy * n) / T;
      if (v <= -1 || v >= 1) continue;
      const X = px / S, Y = py / S, broad = noise(X / 5 + patch, Y / 5), fray = noise(X / 2.4 + 9, Y / 2.4 + patch);
      const av = v < 0 ? -v : v, torn = (fray - 0.35) * Math.min(0.6, 5 * S / R);
      const d = side ? Math.max(v * v + torn, u * u + (fray - 0.35) * rough) : v * v + u * u + torn;   // torn edges
      if (d >= 1) continue;
      const f = Math.min(N - 0.001, (v + 1) * 0.5 * N), j = f | 0, i = py * W + px, q = i * 3, o = j * 3, had = a[i];
      const hair = hairs[j] * (1 - f + j) + hairs[j + 1] * (f - j), sand = noise(X / 0.8, Y / 0.8);
      const tooth = 0.6 * sand + 0.4 * (1 - weave[py % weaveSize * weaveSize + px % weaveSize]);
      const grip = 0.40 * broad + 0.28 * hair + 0.16 + (0.08 + 0.24 * grain) * (tooth - 0.5) + (had > 0.97 ? 0.15 : 0.46) - 0.23 * grain;         // it slips a little on wax that is already there
      const touch = clamp((grip - need) * (5 + 4 * grain), 0, 1) * Math.min(1, (1 - d) * R / S * 0.6);
      if (touch <= 0) continue;
      const put = 1 - Math.exp(-rate * touch), cover = had + (1 - had) * put;
      if (cover < 0.004) continue;
      if (stamp[i] !== strokeNo) bury(i, had, col[o], col[o + 1], col[o + 2]);
      if (had < 0.02) { p[q] = col[o]; p[q + 1] = col[o + 1]; p[q + 2] = col[o + 2]; }
      else {
        const r0 = Math.max(3, p[q]), g0 = Math.max(3, p[q + 1]), b0 = Math.max(3, p[q + 2]), dither = sand - 0.5;
        mix3(r0, g0, b0, col[o], col[o + 1], col[o + 2], Math.min(1, put / cover) * 0.94);
        p[q] = MIX[0] + dither; p[q + 1] = MIX[1] + dither; p[q + 2] = MIX[2] + dither;
        if ((px + py) & 1) {                                     // some of the tip gets streaked with colour, then wears clean
          const streak = smooth(0.42, 0.7, hair);
          mix3(col[o], col[o + 1], col[o + 2], r0, g0, b0, Math.min(0.4, drag * had * touch * streak * 1.6));
          for (let k = 0; k < 3; k++) col[o + k] = blend(MIX[k], base[o + k], Math.min(0.3, drag * 0.4));
        }
      }
      a[i] = cover;
      if (foiled) gild(i, s.foil, had < 0.02 ? 1 : Math.min(1, put / cover));
      matt[i] += (255 - matt[i]) * put;
      const lip = Math.exp(-((av - lipAt) ** 2) / lipWide) * (v < 0 ? lipL : lipR) * (0.5 + fray);
      const pile = s.end ? s.end * smooth(0.1, 0.75, u * ahead) * (0.5 + 2 * broad) : 0;       // shoved up where the stroke stops
      const full = body * (0.24 + 0.75 * broad * broad + 0.50 * hair + (0.10 + 0.2 * grain) * (fray - 0.3) + grain * (0.24 * sand + 0.12 * tooth) + 0.95 * lip + pile);
      if (full > z[i]) z[i] += (full - z[i]) * put * 0.7;        // each pass adds to the last, up to a point
      else z[i] += (Math.max(full, z[i] * 0.88) - z[i]) * put * 0.4;
    }
  }
}

/* The scratcher: cuts through the top colour to the one under it, or to the paper if there is only one.
   A stroke goes down one layer; going over the line again goes down to the paper. */
function scratchDab(s, x, y) {
  const { w: W, h: H, z, a, p, m, u, stamp, dry } = layer, R = Math.max(1.5 * S / view.k ** 0.5, s.half * s.press), out = R * 1.45;
  const x0 = Math.max(0, Math.floor(x - out)), x1 = Math.min(W - 1, Math.ceil(x + out));
  const y0 = Math.max(0, Math.floor(y - out)), y1 = Math.min(H - 1, Math.ceil(y + out));
  if (x0 > x1 || y0 > y1) return;
  remember(x0, y0, x1, y1);
  markDirty(x0, y0, x1, y1);
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const i = py * W + px, d = Math.hypot(px - x, py - y) / R + (noise(px / S / 1.5, py / S / 1.5) - 0.5) * 0.3;
    if (a[i] <= 0) { if (dry && d < 1 && dry.a[i] > 100) s.onDry = true; continue; }
    if (stamp[i] === strokeNo) continue;
    if (d < 1) {
      s.wetted = true;
      const o = i * 4, q = i * 3;
      if (u[o + 3]) {
        p[q] = u[o]; p[q + 1] = u[o + 1]; p[q + 2] = u[o + 2];
        layer.f[i * 2] = (u[o + 3] >> 3 & 7) * 36.4; layer.f[i * 2 + 1] = (u[o + 3] & 7) * 36.4; u[o + 3] = 0;
        z[i] = Math.min(z[i] * 0.35, 0.3); stamp[i] = strokeNo;
      } else {
        a[i] = Math.min(a[i], clamp((d - 0.75) * 4, 0, 1)); z[i] *= 0.5;
        if (a[i] <= 0.01) { a[i] = z[i] = m[i] = 0; }
      }
    } else if (d < 1.4 && z[i] < 1.5) z[i] += (1.4 - d) * 0.12;            // wax curls up beside the scratch
  }
}

/* Linseed oil: the paint flows level, so grooves and ridges sink into one smooth, still thick
   layer. Fine streaks of colour even out too, but where two colours meet they stay apart. */
let flow = [], flowTmp = new Float32Array(0);
function boxBlur(from, to, w, h, r) {            // along the rows, turned on its side: run twice for both ways
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let sum = 0;
    for (let x = 0; x < r && x < w; x++) sum += from[o + x];
    for (let x = 0; x < w; x++) {
      if (x + r < w) sum += from[o + x + r];
      if (x - r - 1 >= 0) sum -= from[o + x - r - 1];
      to[x * h + y] = sum * k;
    }
  }
}
function oilDab(s, x, y) {
  const { w: W, h: H, dry } = layer, R = s.half * s.press, g = S >= 1.5 ? 2 : 1,
    r = Math.max(2, Math.round(Math.min(R * 0.3, 7 * S) / g)), pad = (2 * r + 1) * g;   // g: averages are worked out on a coarser grid
  const x0 = Math.max(0, Math.floor(x - R)), x1 = Math.min(W - 1, Math.ceil(x + R));
  const y0 = Math.max(0, Math.floor(y - R)), y1 = Math.min(H - 1, Math.ceil(y + R));
  if (x0 > x1 || y0 > y1) return;
  remember(x0, y0, x1, y1);
  markDirty(x0, y0, x1, y1);
  if (dry) for (let ty = y0 / TILE | 0; ty <= (y1 / TILE | 0); ty++) for (let tx = x0 / TILE | 0; tx <= (x1 / TILE | 0); tx++) {
    const t = step.get(ty * 1024 + tx);
    if (!('dry' in t)) t.dry = copyTile(tx, ty, dry);
  }
  const bx = Math.max(0, x0 - pad) & ~1, by = Math.max(0, y0 - pad) & ~1;
  const w = Math.ceil((Math.min(W, x1 + pad + 1) - bx) / g), h = Math.ceil((Math.min(H, y1 + pad + 1) - by) / g);
  if (flowTmp.length < w * h) { flowTmp = new Float32Array(w * h); flow = [0, 1, 2, 3, 4, 5].map(() => new Float32Array(w * h)); }
  const [fw, fz, fr, fg, fb, fs] = flow;
  for (const { z, a, p, full, tall } of dry ? [{ ...layer, full: 1, tall: 1 }, { ...dry, full: 255, tall: DZ }] : [{ ...layer, full: 1, tall: 1 }]) {
    let any = false;
    for (const f of flow) f.fill(0, 0, w * h);
    for (let py = by, ye = Math.min(H, by + h * g); py < ye; py++) for (let px = bx, xe = Math.min(W, bx + w * g), i = py * W + bx; px < xe; px++, i++) {
      if (a[i] <= 0) continue;                                   // bare canvas has no height or colour to give
      const c = a[i] / full, q = i * 3, o = ((py - by) / g | 0) * w + ((px - bx) / g | 0), cr = p[q], cg = p[q + 1], cb = p[q + 2];
      any = true;
      fw[o] += c; fz[o] += z[i] * c; fr[o] += cr * c; fg[o] += cg * c; fb[o] += cb * c; fs[o] += (cr * cr + cg * cg + cb * cb) * c;
    }
    if (!any) continue;
    s.wetted = true;
    for (const f of flow) for (let pass = 0; pass < 2; pass++) { boxBlur(f, flowTmp, w, h, r); boxBlur(flowTmp, f, h, w, r); }
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const d = ((px - x) ** 2 + (py - y) ** 2) / (R * R), i = py * W + px;
      if (d >= 1 || a[i] <= 0) continue;
      const u = clamp((px - bx + 0.5) / g - 0.5, 0, w - 1.001), v = clamp((py - by + 0.5) / g - 0.5, 0, h - 1.001);
      const o = (v | 0) * w + (u | 0), eu = u - (u | 0), ev = v - (v | 0);
      const w0 = (1 - eu) * (1 - ev), w1 = eu * (1 - ev), w2 = (1 - eu) * ev, w3 = eu * ev, o2 = o + w;
      const at = f => f[o] * w0 + f[o + 1] * w1 + f[o2] * w2 + f[o2 + 1] * w3;
      const m = at(fw);
      if (m < 0.001) continue;
      const k = Math.min(1, (1 - d) * 1.6) * SETTINGS.oil, q = i * 3;
      // Settle towards a slow, broad swell so it still looks poured and catches the light. The swell has a
      // fixed height, so going over it again never builds it up; thin films and thick slabs only get levelled.
      const mean = at(fz) / m / tall, pull = 0.2 * smooth(0.2, 0.4, mean) * (1 - smooth(0.8, 1.1, mean));
      const swell = pull > 0 ? 0.62 + 0.42 * (noise((px * 0.8 + py * 0.6) / S / 26, (py * 0.8 - px * 0.6) / S / 26) - 0.5) : 0;
      z[i] += ((mean + (swell - mean) * pull) * tall - z[i]) * k;
      const r0 = at(fr) / m, g0 = at(fg) / m, b0 = at(fb) / m;
      const c = k * (1 - smooth(300, 1400, at(fs) / m - r0 * r0 - g0 * g0 - b0 * b0));   // how mixed it is here: leave borders alone
      if (c > 0) { p[q] += (r0 - p[q]) * c; p[q + 1] += (g0 - p[q + 1]) * c; p[q + 2] += (b0 - p[q + 2]) * c; }
    }
  }
}

/* The blender: a soft mop with no paint of its own. Each press does two things.
   It softens: every pixel moves towards the paint around it, in all directions.
   It carries: the bristles pick up colour and lay it down further along the stroke. */
const SUMS = new Float32Array((N + 1) * 7);     // per bristle: r, g, b, height, paint, solid paint, weight
function blendDab(s, x, y) {
  bristles(s);
  const { w: W, h: H, z, a, p, m: matt } = layer, { col, held, high, clean, hair: hairs } = s;
  const R = s.half * 1.12 * s.press, L = Math.max(3, R * 0.62), c = Math.cos(s.dir), n = Math.sin(s.dir);
  const x0 = Math.max(0, Math.floor(x - R)), x1 = Math.min(W - 1, Math.ceil(x + R));
  const y0 = Math.max(0, Math.floor(y - R)), y1 = Math.min(H - 1, Math.ceil(y + R));
  if (x0 > x1 || y0 > y1) return;
  remember(x0, y0, x1, y1);
  markDirty(x0, y0, x1, y1);
  const wax = medium === 'pastels';                // pastel is stiffer: it smears in streaks and stays thick
  const power = SETTINGS.blender * (wax ? 0.72 : 1), G = 1 - PIG;
  // Four taps around each pixel, turned and stretched at random on every press so no pattern shows.
  const reach = Math.max(1.5, R * (0.14 + 0.36 * Math.random())), turn = Math.random() * 1.571;
  const tx = Math.round(Math.cos(turn) * reach), ty = Math.round(Math.sin(turn) * reach);
  const TX = [tx, -ty, -tx, ty], TY = [ty, tx, -ty, -tx];
  SUMS.fill(0);
  let grit = Math.random() * 65536 | 0;
  for (let py = y0; py <= y1; py++) {
    const dy = py - y;
    for (let px = x0; px <= x1; px++) {
      const dx = px - x, v = (dy * c - dx * n) / R, u = (dx * c + dy * n) / L, d = v * v + u * u;
      if (d >= 1) continue;
      const soft = Math.min(1, (1 - d) * (1 - d) * 1.35);          // feathered all the way round
      const f = Math.min(N - 0.001, (v + 1) * 0.5 * N), j = f | 0, e = f - j, j1 = j + 1, i = py * W + px, q = i * 3;
      const hair = hairs[j] * (1 - e) + hairs[j1] * e, had = a[i];

      // what is around this pixel; bare white has no colour, so it is left out
      let m = 0, sa = 0, sz = 0, r = 0, g = 0, b = 0, lr = 0, lg = 0, lb = 0, sq = 0, top = 0, f0 = 0, f1 = 0;
      for (let t = 0; t < 4; t++) {
        let ax = px + TX[t], ay = py + TY[t];
        ax = ax < 0 ? 0 : ax >= W ? W - 1 : ax; ay = ay < 0 ? 0 : ay >= H ? H - 1 : ay;
        const k = ay * W + ax, w = a[k];
        if (w < 0.02) continue;
        const o = k * 3, pr = p[o], pg = p[o + 1], pb = p[o + 2];
        m += w; sa += w; sz += z[k];
        if (foiled) { f0 += layer.f[k * 2] * w; f1 += layer.f[k * 2 + 1] * w; }
        r += pr * w; g += pg * w; b += pb * w;
        const st = strength(pr, pg, pb); sq += st * w; if (st > top) top = st;
        lr += LN[pr << 4] * w; lg += LN[pg << 4] * w; lb += LN[pb << 4] * w;
      }
      const holds = held[j] * (1 - e) + held[j1] * e;
      if (m === 0 && had < 0.02 && holds < 0.05) continue;

      // carried paint: thin film on the white, runs out quickly
      const film = Math.min(1, soft * 1.4) * clamp(holds * (0.62 + 0.75 * hair) - 0.12, 0, 0.85);
      let cover = Math.max(had, film > had ? had + (film - had) * 0.6 : 0);
      const near = sa * 0.25 * 0.9;                                // edges creep a little, then stop
      if (near > cover) cover += (near - cover) * soft * power * 0.5;
      if (cover < 0.004) continue;

      const spread = m > 0 ? soft * power * 0.75 : 0;
      const carry = clean[j] && clean[j1] ? 0 : soft * power * (wax ? 0.12 + 0.75 * hair : 0.30 + 0.3 * hair);
      const fresh = had < 0.02;
      grit = (grit + 1) & 65535;
      const dither = NOISE[grit] - 0.5;                            // keeps very soft gradients from banding
      let ar = 0, ag = 0, ab = 0;                                  // the mixture of what is around
      if (m > 0) {
        r /= m; g /= m; b /= m;
        MIX[0] = Math.max(3, G * r + PIG * Math.exp(lr / m)); MIX[1] = Math.max(3, G * g + PIG * Math.exp(lg / m)); MIX[2] = Math.max(3, G * b + PIG * Math.exp(lb / m));
        const lost = sq / m - strength(r, g, b);
        if (lost > 0.5) keepColourful(lost, top);
        ar = MIX[0]; ag = MIX[1]; ab = MIX[2];
      }
      const ja = (clean[j] ? j1 : j) * 3, jb = (clean[j1] ? j : j1) * 3;
      const mr = col[ja] * (1 - e) + col[jb] * e, mg = col[ja + 1] * (1 - e) + col[jb + 1] * e, mb = col[ja + 2] * (1 - e) + col[jb + 2] * e;
      if (fresh) {
        if (m > 0 && carry > 0) mix3(ar, ag, ab, mr, mg, mb, 0.5);
        else if (m > 0) { MIX[0] = ar; MIX[1] = ag; MIX[2] = ab; }
        else { MIX[0] = mr; MIX[1] = mg; MIX[2] = mb; }
      } else {
        MIX[0] = Math.max(3, p[q]); MIX[1] = Math.max(3, p[q + 1]); MIX[2] = Math.max(3, p[q + 2]);
        if (spread > 0) mix3(MIX[0], MIX[1], MIX[2], ar, ag, ab, spread);
        if (carry > 0) mix3(MIX[0], MIX[1], MIX[2], mr, mg, mb, carry);
      }
      p[q] = MIX[0] + dither; p[q + 1] = MIX[1] + dither; p[q + 2] = MIX[2] + dither;
      a[i] = cover;
      if (foiled && m > 0) gild(i, [f0 / m, f1 / m], fresh ? 1 : spread);
      // level the ridges, but leave faint soft bristle marks
      const level = wax ? sz * 0.25 * (0.52 + 0.95 * hair) + 0.26 * SETTINGS.pastelGrain * SETTINGS.waxBody * cover * (noise(px / S / 0.8, py / S / 0.8) - 0.35) : sz * 0.25 * (0.70 + 0.58 * hair);
      z[i] += (level - z[i]) * soft * power * (fresh ? 1 : wax ? 0.28 : 0.8);
      if (wax) matt[i] += (255 - matt[i]) * soft * 0.3;
      if (film > had) z[i] = Math.max(z[i], (high[j] * (1 - e) + high[j1] * e) * 0.35 * film);

      if (had > 0.3) {                                             // remember it for the bristle
        const o = (e < 0.5 ? j : j1) * 7, w = soft * had;
        SUMS[o] += p[q] * w; SUMS[o + 1] += p[q + 1] * w; SUMS[o + 2] += p[q + 2] * w; SUMS[o + 3] += z[i] * w; SUMS[o + 4] += w;
        if (had > 0.92) SUMS[o + 5] += soft;
      }
      SUMS[(e < 0.5 ? j : j1) * 7 + 6] += soft;
    }
  }
  // Load the bristles once per press, so every brush size and screen feels the same.
  for (let i = 0; i <= N; i++) {
    const o = i * 7, w = SUMS[o + 4], all = SUMS[o + 6];
    const solid = all > 0 ? SUMS[o + 5] / all : 0;                 // its own film does not count
    held[i] += (solid - held[i]) * (solid > held[i] ? 0.6 : 0.22);
    if (w <= 0) continue;
    const t = clean[i] ? 1 : 0.28;
    const b = i * 3, sr = clamp(SUMS[o] / w, 3, 255), sg = clamp(SUMS[o + 1] / w, 3, 255), sb = clamp(SUMS[o + 2] / w, 3, 255);
    if (t === 1) { MIX[0] = sr; MIX[1] = sg; MIX[2] = sb; } else mix3(col[b], col[b + 1], col[b + 2], sr, sg, sb, t);
    col[b] = MIX[0]; col[b + 1] = MIX[1]; col[b + 2] = MIX[2];
    high[i] += (SUMS[o + 3] / w - high[i]) * t;
    clean[i] = 0;
  }
  // Neighbouring bristles share their paint, which is what stops streaks.
  for (let pass = 0; pass < 2; pass++) for (let i = 1; i < N; i++) {
    if (clean[i] || clean[i - 1] || clean[i + 1]) continue;
    for (let k = 0; k < 3; k++) {
      const b = i * 3 + k;
      col[b] = blend(col[b], (col[b - 3] + col[b + 3]) / 2, 0.4);
    }
    held[i] = held[i] * 0.7 + (held[i - 1] + held[i + 1]) * 0.15;
  }
}

/* Finger painting. A fingertip does three things to wet paint. It drags the paint along with it,
   some streaks further than others, so colours marble. It ploughs a groove, marked with the fine
   lines of a fingerprint. And what it digs out is squeezed up along the sides and in front. */
let lifted = new Float32Array(0);
function fingerDab(s, x, y) {
  const { w: W, h: H, z, a, p, m: matt, f } = layer, wax = medium === 'pastels', R = Math.max(2 * S, s.half * s.press), out = R * 1.42;
  const x0 = Math.max(0, Math.floor(x - out)), x1 = Math.min(W - 1, Math.ceil(x + out));
  const y0 = Math.max(0, Math.floor(y - out)), y1 = Math.min(H - 1, Math.ceil(y + out));
  if (x0 > x1 || y0 > y1) return;
  const moving = s.begun, mx = moving ? s.x1 : 0, my = moving ? s.y1 : 0, far = Math.hypot(mx, my);
  const c = far > 0 ? mx / far : 1, n = far > 0 ? my / far : 0;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, B = 8, len = w * h * B;
  if (lifted.length < len) lifted = new Float32Array(len);
  const L = lifted;
  let wet = false;
  for (let py = y0, o = 0; py <= y1; py++) for (let px = x0; px <= x1; px++, o += B) {
    const i = py * W + px, q = i * 3;
    L[o] = a[i]; L[o + 1] = z[i]; L[o + 2] = p[q]; L[o + 3] = p[q + 1]; L[o + 4] = p[q + 2]; L[o + 5] = matt[i]; L[o + 6] = f[i * 2]; L[o + 7] = f[i * 2 + 1];
    if (a[i] > 0.02) wet = true;
  }
  if (!wet) return;                                // nothing here to push
  s.wetted = true; s.mud ??= [128, 128, 128]; s.load ??= 0;
  remember(x0, y0, x1, y1);
  markDirty(x0, y0, x1, y1);
  const grip = clamp(SETTINGS.finger, 0, 1.05) * (wax ? 0.8 : 1), dig = (moving ? 1 - Math.exp(-far / R / 0.3) : 0.75) * (wax ? 0.6 : 1);
  const lines = Math.max(5, R / S / 2.4), G = 1 - PIG;
  const near = Math.max(1, Math.round(1.5 * S)), settle = 0.3 * Math.min(1, far / R / 0.16);
  let dug = 0, dr = 0, dg = 0, db = 0, dw = 0, room = 0;
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const dx = px - x, dy = py - y, d = Math.sqrt(dx * dx + dy * dy) / R;
    if (d >= 1.4) continue;
    const i = py * W + px, q = i * 3, v = (dy * c - dx * n) / R, u = (dx * c + dy * n) / R;
    if (d < 1.06) {
      // drag: this pixel takes the paint from a little way back
      if (far > 0) {
        const pull = grip * (1 - smooth(0.5, 1.06, d)) * (0.8 + 0.25 * noise(v * 5 + 40, s.seed + s.len / R / 5));
        const bx = clamp(px - mx * pull - x0, 0, w - 1.001), by = clamp(py - my * pull - y0, 0, h - 1.001), ix = bx | 0, iy = by | 0, ex = bx - ix, ey = by - iy;
        const o0 = (iy * w + ix) * B, o1 = o0 + B, o2 = o0 + w * B, o3 = o2 + B;
        const w0 = (1 - ex) * (1 - ey), w1 = ex * (1 - ey), w2 = (1 - ex) * ey, w3 = ex * ey;
        const c0 = L[o0] * w0, c1 = L[o1] * w1, c2 = L[o2] * w2, c3 = L[o3] * w3, all = c0 + c1 + c2 + c3;
        z[i] = L[o0 + 1] * w0 + L[o1 + 1] * w1 + L[o2 + 1] * w2 + L[o3 + 1] * w3;
        // wet paint has an edge: where it thins out on the canvas it breaks into streaks, it does not fade like a mist
        const edge = all > 0.004 && all < 0.996 ? 0.42 + 0.3 * (noise(v * 9 + 17, s.seed + 30) - 0.5) : 0;
        a[i] = all > 0.996 ? 1 : edge ? clamp(all + (all - edge) * 0.16, 0, 1) : all;
        if (all > 0.004) {
          const mean = k => (L[o0 + k] * c0 + L[o1 + k] * c1 + L[o2 + k] * c2 + L[o3 + k] * c3) / all;
          const r0 = mean(2), g0 = mean(3), b0 = mean(4);
          const wide = Math.abs(L[o0 + 2] - L[o3 + 2]) + Math.abs(L[o0 + 3] - L[o3 + 3]) + Math.abs(L[o0 + 4] - L[o3 + 4]) + Math.abs(L[o1 + 2] - L[o2 + 2]) + Math.abs(L[o1 + 3] - L[o2 + 3]) + Math.abs(L[o1 + 4] - L[o2 + 4]);
          if (wide > 24) {                         // two colours meet: they mix as pigment does
            const ln = k => Math.exp((LN[L[o0 + k] << 4] * c0 + LN[L[o1 + k] << 4] * c1 + LN[L[o2 + k] << 4] * c2 + LN[L[o3 + k] << 4] * c3) / all);
            const st = o => strength(L[o + 2], L[o + 3], L[o + 4]), s0 = st(o0), s1 = st(o1), s2 = st(o2), s3 = st(o3);
            MIX[0] = G * r0 + PIG * ln(2); MIX[1] = G * g0 + PIG * ln(3); MIX[2] = G * b0 + PIG * ln(4);
            const lost = (s0 * c0 + s1 * c1 + s2 * c2 + s3 * c3) / all - strength(r0, g0, b0);
            if (lost > 0.5) keepColourful(lost, Math.max(s0, s1, s2, s3));
            p[q] = MIX[0]; p[q + 1] = MIX[1]; p[q + 2] = MIX[2];
          } else { p[q] = r0; p[q + 1] = g0; p[q + 2] = b0; }
          matt[i] = mean(5);
          if (foiled) { f[i * 2] = mean(6); f[i * 2 + 1] = mean(7); }
        }
      }
      // plough: down to a thin film with the lines of a fingerprint in it
      if (d < 0.9 && a[i] > 0.01) {
        const line = 0.5 + 0.5 * Math.sin(v * lines * 3.14 + 1.6 * noise(u * 0.7 + s.len / R / 3, v * 2 + s.seed));
        const film = a[i] * (0.11 + 0.10 * line), over = z[i] - film;
        if (over > 0) {
          const cut = over * dig * (1 - smooth(0.5, 0.9, d));
          z[i] -= cut; dug += cut; dr += p[q] * cut; dg += p[q + 1] * cut; db += p[q + 2] * cut;
        }
      }
    }
    if (d > 0.75 && far > 0 && a[i] > 0.9 && px > x0 + near && px < x1 - near && py > y0 + near && py < y1 - near) {     // soft paint settles: no ripples left behind
      const o = ((py - y0) * w + px - x0) * B + 1, k = near * B, all = (L[o - k] + L[o + k] + L[o - k * w] + L[o + k * w]) / 4;
      z[i] += (all - z[i]) * settle * smooth(0.75, 0.95, d) * (1 - smooth(1.1, 1.4, d));
    }
    if (d > 0.76) room += bank(d, u) * Math.max(0, 1 - z[i] / 3.4) * (moving && a[i] < 0.3 ? 0 : 1);
  }
  if (dug > 0) {
    const t = clamp(dug / (s.load + dug) + 0.08, 0, 1), rgb = [dr / dug, dg / dug, db / dug];
    for (let k = 0; k < 3; k++) s.mud[k] = blend(Math.max(3, s.mud[k]), Math.max(3, rgb[k]), t);
    s.load += dug;
  }
  if (room <= 0 || s.load <= 0) return;
  // squeeze what was dug out up around the fingertip
  const give = s.load * (moving ? 1 - Math.exp(-far / R / 0.55) : 0.9);
  let put = 0;
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const dx = px - x, dy = py - y, d = Math.sqrt(dx * dx + dy * dy) / R;
    if (d <= 0.76 || d >= 1.4) continue;
    const i = py * W + px, q = i * 3, had = a[i], add = Math.min(0.12, give * bank(d, (dx * c + dy * n) / R) * Math.max(0, 1 - z[i] / 3.4) * (moving && had < 0.3 ? 0 : 1) / room);
    if (add < 0.0005) continue;
    const cover = Math.max(had, clamp((z[i] + add) * 14 - 0.5, 0, 1)), t = had < 0.02 ? 1 : Math.min(0.5, add / (z[i] + add + 0.05));
    if (cover < 0.02) continue;                    // too thin to cover the canvas: it stays on the finger
    if (t === 1) { p[q] = s.mud[0]; p[q + 1] = s.mud[1]; p[q + 2] = s.mud[2]; matt[i] = wax ? 255 : 0; }
    else if (t > 0.004) { mix3(Math.max(3, p[q]), Math.max(3, p[q + 1]), Math.max(3, p[q + 2]), s.mud[0], s.mud[1], s.mud[2], t); p[q] = MIX[0]; p[q + 1] = MIX[1]; p[q + 2] = MIX[2]; }
    a[i] = cover; z[i] += add; put += add;
  }
  s.load = Math.max(0, s.load - put);
}
// Where the squeezed-out paint goes: a rounded lip at the sides and in front, nothing behind.
function bank(d, u) {
  const t = (d - 1.02) / 0.2;
  return Math.exp(-t * t) * smooth(-0.75, 0.05, u / d);
}

/* =====================================================================
   STROKES: a smooth curve through the pointer positions.
   Pointer events only queue points; the work happens once per frame.
   ===================================================================== */
const queue = [];
let stroke = null, quiet = 0;

function beginStroke(e) {
  use(e.on || painting);
  if (surf === painting && brush.picked) {                    // stirred with the blender: the last brush lays the mix down
    brush.picked = false; brush.tool = lastTool; refresh();
  }
  step = new Map();
  stroke = newStroke(e.x * S, e.y * S, e.p);
  if (surf === painting && paints() && brush.paint.own) keepColour(brush.paint);
  stroke.before = { scraped: brush.scraped, left: brush.left, dose: brush.dose, loaded: brush.loaded };
  stroke.raw = { x: stroke.x, y: stroke.y };
  stroke.hx = stroke.x; stroke.hy = stroke.y;
}

// Move along the curve from the last midpoint, bending through (cx, cy), to (x, y).
function walk(s, cx, cy, x, y) {
  const L = Math.hypot(cx - s.mx, cy - s.my) + Math.hypot(x - cx, y - cy);
  if (L < 1) return false;
  const steps = Math.ceil((s.kind === 0 ? Math.max(L, 2 * Math.hypot(cx - s.mx, cy - s.my), 2 * Math.hypot(x - cx, y - cy)) : L) / s.gap);     // buttery paint needs even presses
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
    if (brush.scraped !== null && paints() && s.kind === 3) brush.scraped = Math.max(0, brush.scraped - d / S);
    if (surf === palette) brush.dose *= Math.exp(-d / S / 80);
    if (s.kind === 1) s.taper = 0.1 + 0.9 * Math.sin(1.571 * Math.min(1, s.len / (s.half * 3.2)));   // a round brush comes to a point
    if (s.kind === 2) s.lift = 0.75 * (1 - smooth(0, s.half * 0.5, s.len));
    brush.left = Math.max(0, brush.left - d / S);
    s.moved = Math.min(1.5, d / s.gap); s.x1 = qx - lx; s.y1 = qy - ly;
    dab(s, qx, qy);
    s.moved = 1;
    s.lx = lx; s.ly = ly;              // which way it was last going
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
  s.speed = (s.speed || 0) * 0.6 + Math.hypot(x - s.raw.x, y - s.raw.y) * 0.4;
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
const clean9 = s => s.clean.every(v => v);          // the blender never touched wet paint
function endStroke() {
  const s = stroke;
  if (!s.begun && (s.kind === 9 || s.kind === 11)) { s.dir = 0; dab(s, s.raw.x, s.raw.y); }
  else if (!s.begun && isWax(s.kind)) {        // a click with a pastel: one firm press
    s.dir = s.kind === 8 ? sideDir : 0;
    s.moved = 1.2 * waxDepth(s) / s.gap;
    dab(s, s.raw.x, s.raw.y);
  } else if (!s.begun) {               // a click: a small dab
    s.dir = s.kind === 2 ? -1.35 : 0.6;
    if (s.kind === 0) s.end = 1;
    if (s.kind === 1) dab(s, s.raw.x, s.raw.y), dab(s, s.raw.x, s.raw.y), dab(s, s.raw.x, s.raw.y);
    else {
      const k = Math.min(1, s.half / (17 * S)) * S, c = Math.cos(s.dir), n = Math.sin(s.dir);
      for (let i = -9; i <= 9; i++) {
        if (s.kind === 2) s.lift = Math.abs(i) / 14;
        if (s.kind === 0) { s.len = s.half + (i + 9) * k * 1.2; s.x1 = c; s.y1 = n; }
        dab(s, s.raw.x + i * k * c * 1.2, s.raw.y + i * k * n * 1.2);
      }
    }
    brush.left = Math.max(0, brush.left - 63);
  } else {
    if (s.kind === 9 && !s.wetted && s.onDry) say('That layer is dry. Only fresh pastel scratches off');
    if (s.kind === 11 && !s.wetted && surf === painting && layer.dry && colourAt(s.mx, s.my, s.half * 0.5)) say('That paint is dry. Only wet paint can be pushed');
    if (s.blends && surf === painting && clean9(s) && layer.dry && colourAt(s.mx, s.my, s.half * 0.5)) say('That paint is dry. Only wet paint blends');
    catchUp();
    if (s.kind === 1 || s.kind === 2) flick(s);
    else if (isWax(s.kind)) { s.end = 1; s.moved = 0.45 * waxDepth(s) / s.gap; dab(s, s.mx, s.my); }
    else if (s.kind === 0) { s.end = 1; for (let k = 0; k < 5; k++) { s.moved = 1.2; dab(s, s.mx, s.my); } }      // the lip in front stays where the brush lifts
    else if (s.kind < 4 && !s.scrapes) {
      s.end = s.kind === 3 ? 0.65 : 0.35;    // a little ridge where the brush lifts off
      dab(s, s.mx, s.my); dab(s, s.mx, s.my);
    }
  }
  if (s.scrapes) loadScraped(s);
  else if (s.kind === 11) { if (s.wetted) { brush.smear = s.mud.map(Math.round); refresh(); } }
  else if (surf === palette && s.kind !== 6 && brush.scraped === null) takeMix(s);
  if (brush.scraped !== null && brush.scraped <= 0) { brush.scraped = brush.streaks = null; brush.loaded = false; refresh(); }
  stroke = null;
  commitStep();
  use(painting);
}
// Round and fan brushes leave the surface gradually, so a quick stroke ends in fine points.
function flick(s) {
  const far = clamp(s.speed || 0, 0, s.half * (s.kind === 1 ? 2.4 : 1.1)), x = s.mx - (s.lx ?? s.mx), y = s.my - (s.ly ?? s.my), d = Math.hypot(x, y);
  if (far < 2 || d < 0.01) return;
  const steps = Math.ceil(far / s.gap), t0 = s.taper;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (s.kind === 1) s.taper = t0 * (0.08 + 0.92 * Math.sqrt(1 - t * t)); else s.lift = 0.85 * t;
    s.len += far / steps;
    dab(s, s.mx + x / d * far * t, s.my + y / d * far * t);
  }
}
// After stirring on the palette the brush is loaded with whatever is under it.
function takeMix(s) {
  const rgb = colourAt(s.mx, s.my, s.half * 0.55), old = brush.paint ? brush.paint.rgb : null;
  if (!rgb) return;
  if (old && (!s.blends || brush.picked) && rgb.reduce((d, v, k) => d + Math.abs(v - old[k]), 0) < 14) return;
  const dose = brush.dose, streaks = s.blends ? null : s.col.map((v, i) => blend(v, Math.max(3, rgb[i % 3]), 0.55));
  setOwn(rgb, 'your mix');
  brush.dose = Math.min(dose, 0.15); brush.streaks = streaks;
  if (s.blends) { brush.picked = true; refresh(); }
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
/* The view: how far the painting is zoomed in, and where its corner sits on the screen.
   The brush keeps its size on the screen, so zooming in gives finer marks. */
const view = { k: 1, x: 0, y: 0 };
function setView(k, x, y) {
  k = clamp(k, 1, SETTINGS.maxZoom);
  if (k < 1.03) k = 1;
  view.k = k; view.x = clamp(x, innerWidth * (1 - k), 0); view.y = clamp(y, innerHeight * (1 - k), 0);
  painting.canvas.style.transform = k === 1 ? '' : `translate(${view.x}px,${view.y}px) scale(${k})`;
  const b = $('zoom'), far = k > 1;
  b.classList.toggle('far', far);
  b.querySelector('b').textContent = far ? k.toFixed(1).replace('.0', '') + '×' : '';
  const label = far ? `Zoomed in ${Math.round(k * 100)}%. Show the whole painting` : 'Zoom in';
  b.setAttribute('aria-label', label); b.title = label + (far ? ' (0)' : ' (+), or pinch with two fingers');
}
function zoomAt(k, x, y) {                       // keep the point under x, y where it is
  k = clamp(k, 1, SETTINGS.maxZoom);
  setView(k, x - (x - view.x) * k / view.k, y - (y - view.y) * k / view.k);
}
const zoomStep = by => { finishStroke(); zoomAt(view.k * by, innerWidth / 2, innerHeight / 2); };

// Two fingers move and zoom the painting. If the first had only just touched down, its mark is taken back.
const fingers = new Map();
let pinch = null, downAt = 0, spaceHeld = false;
function fingerDown(e) {
  if (e.pointerType !== 'touch') return false;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) return true;
  if (fingers.size < 2) return false;
  if (pointer.id !== null) {
    if (!fingers.has(pointer.id) || performance.now() - downAt > 350) return true;      // a resting palm changes nothing
    cancelStroke();
  }
  startPinch([...fingers.keys()].slice(-2));
  return true;
}
function startPinch(ids) {
  const [a, b] = ids.map(id => fingers.get(id));
  pointer.inside = false;
  pinch = { ids, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), k: view.k, vx: view.x, vy: view.y };
}
function movePinch() {
  const [a, b] = pinch.ids.map(id => fingers.get(id)), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
  const k = clamp(pinch.k * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, 1, SETTINGS.maxZoom);
  setView(k, x - (pinch.x - pinch.vx) * k / pinch.k, y - (pinch.y - pinch.vy) * k / pinch.k);
}
function cancelStroke() {
  queue.length = 0;
  if (stroke && step) {
    for (const [key, t] of step) {
      const tx = key % 1024, ty = key / 1024 | 0;
      putTile(tx, ty, t.wet);
      if ('dry' in t) putTile(tx, ty, t.dry, layer.dry);
    }
    Object.assign(brush, stroke.before);
  }
  stroke = step = null; draft = null; showDraft();
  pointer.id = null;
  document.body.classList.remove('painting');
}

/* Laying tape: drag a line. It snaps when it is nearly straight up or across. */
let draft = null;
function stripOf(d) {                              // from where the drag began to where it is, in CSS pixels on the surface
  let x = d.x1 - d.x0, y = d.y1 - d.y0;
  if (Math.abs(y) < Math.abs(x) * 0.06) y = 0; else if (Math.abs(x) < Math.abs(y) * 0.06) x = 0;
  return { x0: d.x0, y0: d.y0, len: Math.hypot(x, y), angle: Math.atan2(y, x), w: d.w };
}
function placeStrip(el, t) {
  el.style.cssText = `width:${t.len * view.k}px;height:${t.w * view.k}px;transform:translate(${view.x + t.x0 * view.k}px,${view.y + (t.y0 - t.w / 2) * view.k}px) rotate(${t.angle}rad);transform-origin:0 50%`;
}
function showDraft() { $('ghost').hidden = !draft; if (draft) placeStrip($('ghost'), stripOf(draft)); }
function dropTape() {
  const t = draft && stripOf(draft);
  draft = null; showDraft();
  if (!t || t.len < 12) { if (t) say('Drag a line to lay the tape'); return; }
  const c = Math.cos(t.angle), n = Math.sin(t.angle);
  sfx('snap');
  layTape({ x0: t.x0 * S, y0: t.y0 * S, x1: (t.x0 + c * t.len) * S, y1: (t.y0 + n * t.len) * S, len: t.len * S, w: t.w * S, c, n, seed: Math.random() * 200 });
}
function flyOff(t) {                             // the strip lifts away
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = document.createElement('div');
  el.className = 'strip';
  placeStrip(el, { x0: t.x0 / S, y0: t.y0 / S, len: t.len / S, w: t.w / S, angle: Math.atan2(t.n, t.c) });
  document.body.append(el);
  const at = el.style.transform;
  el.animate([{ transform: at, opacity: 1 }, { transform: at + ' translateY(-40px) rotate(-7deg)', opacity: 0 }], { duration: 480, easing: 'ease-in' }).onfinish = () => el.remove();
}

const pointer = { id: null, x: -999, y: -999, type: 'mouse', inside: false };

function point(e, kind, t) {
  const pen = e.pointerType === 'pen' && e.pressure > 0;
  return { kind, on: t, x: (e.clientX - t.ox) / t.k, y: (e.clientY - t.oy) / t.k, p: pen ? clamp(0.6 + 0.65 * e.pressure, 0.6, 1.15) : 1 };
}
for (const t of [painting, palette]) {
  const el = t.canvas;
  el.addEventListener('pointerdown', e => {
    if (t === painting) {
      $('papers').hidden = true; $('paper').setAttribute('aria-expanded', false);
      if (fingerDown(e)) { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (_) {} return; }
      if (pointer.id === null && !pinch && (e.button === 1 || (e.button === 0 && spaceHeld))) {      // drag the painting about
        e.preventDefault(); el.setPointerCapture(e.pointerId);
        pinch = { pan: e.pointerId, x: e.clientX - view.x, y: e.clientY - view.y };
        return;
      }
    }
    if (e.button !== 0 || pointer.id !== null || pinch) return;
    e.preventDefault();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    track(e);
    if (!canWork() && brush.tool !== 'picker' && t === palette) {        // an empty brush takes paint straight from the palette
      const rgb = colourUnderPointer();
      if (rgb) { setOwn(rgb, 'your mix'); brush.dose = 0.15; }
    }
    if (!canWork() && brush.tool !== 'picker') { say(medium === 'pastels' ? 'Pick a pastel from the box first' : 'Pick a paint from the tin first'); return; }
    pointer.id = e.pointerId; downAt = performance.now();
    const box = el.getBoundingClientRect();
    t.ox = box.left; t.oy = box.top; t.k = t === painting ? view.k : 1;
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
    document.body.classList.add('painting');
    if (brush.tool === 'picker') return;
    if (brush.tool === 'tape') {
      if (t !== painting) return;
      const q = point(e, '', t); draft = { x0: q.x, y0: q.y, x1: q.x, y1: q.y, w: brushWidth() / view.k }; showDraft();
      return;
    }
    queue.push(point(e, 'down', t)); quiet = 0;
  });
  el.addEventListener('pointermove', e => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      if (pinch.pan === e.pointerId) setView(view.k, e.clientX - pinch.x, e.clientY - pinch.y);
      else if (pinch.ids && pinch.ids.includes(e.pointerId)) movePinch();
      return;
    }
    if (e.pointerId !== pointer.id || brush.tool === 'picker') return;
    if (brush.tool === 'tape') { if (draft) { const q = point(e, '', t); draft.x1 = q.x; draft.y1 = q.y; showDraft(); } return; }
    const all = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const c of all.length ? all : [e]) queue.push(point(c, 'move', t));
    quiet = 0;
  });
  const lift = e => {
    fingers.delete(e.pointerId);
    if (pinch && (pinch.pan === e.pointerId || (pinch.ids && pinch.ids.includes(e.pointerId)))) { pinch = null; pointer.inside = false; return; }
    if (e.pointerId !== pointer.id) return;
    pointer.id = null;
    document.body.classList.remove('painting');
    if (brush.tool === 'picker') { if (e.type === 'pointerup') takeColour(); }
    else if (brush.tool === 'tape') { if (e.type !== 'pointerup') draft = null; dropTape(); }
    else {
      if (e.type === 'pointerup') queue.push(point({ clientX: e.clientX, clientY: e.clientY, pointerType: 'end' }, 'move', t));
      queue.push({ kind: 'up' });
    }
    if (e.pointerType !== 'mouse') pointer.inside = false;
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, lift);
  for (const type of ['touchstart', 'touchmove']) el.addEventListener(type, e => e.preventDefault(), { passive: false });
}

// The eyedropper reads whichever surface is under the pointer.
function colourUnderPointer() {
  const over = document.elementsFromPoint(pointer.x, pointer.y).find(el => el === painting.canvas || el === palette.canvas);
  if (!over) return null;
  const was = surf, box = over.getBoundingClientRect();
  use(over === palette.canvas ? palette : painting);
  const k = surf === painting ? view.k : 1;
  const rgb = colourAt((pointer.x - box.left) / k * S, (pointer.y - box.top) / k * S, 3 * S / k);
  use(was);
  return rgb;
}
function takeColour() {
  const rgb = colourUnderPointer();
  if (!rgb) { say('No paint there. Tap a colour'); return; }
  sfx('drip');
  setTool(lastTool);
  setOwn(rgb, 'your colour'); brush.dose = 1;
}

function track(e) {
  if (pointer.id !== null && e.pointerId !== pointer.id) return;
  pointer.x = e.clientX; pointer.y = e.clientY; pointer.type = e.pointerType;
  pointer.inside = pointer.id !== null || !(e.target.closest && e.target.closest('.toolbar, .tools button, .medium, .side, .tab, .palette header, .mixes'));
}
addEventListener('pointermove', track);
addEventListener('pointerdown', track);
document.documentElement.addEventListener('pointerleave', () => { if (pointer.id === null) pointer.inside = false; });
for (const type of ['contextmenu', 'gesturestart', 'dragstart']) addEventListener(type, e => e.preventDefault());

/* =====================================================================
   THE BRUSH YOU SEE: brush.webp with its bristles tinted, tip at the pointer
   ===================================================================== */
const brushBox = $('brush'), brushArt = $('brushArt');
const TIP = [0.88, 0.162];             // where the tip is in the picture
const brushImage = new Image();
brushImage.onload = () => { drawBrush(); drawShelf(); };
brushImage.src = 'assets/brush.webp';
let dipAt = -1e9;

function drawBrush() {
  if (!holding() || brush.tool === 'picker' || brush.tool === 'tape') return;
  brushArt.style.transform = '';
  if (lays(brush.tool) && medium === 'pastels' || brush.tool === 'blender' && medium === 'pastels' || brush.tool === 'scratch' || brush.tool === 'finger') { drawPastelCursor(); return; }
  if (!brushImage.naturalWidth) return;
  const iw = brushImage.naturalWidth, ih = brushImage.naturalHeight, f = brush.size * phoneFactor() / 34;
  const w = Math.max(150, 300 * (f < 1 ? Math.sqrt(f) : Math.pow(f, 0.4))), h = w * ih / iw, tool = brush.tool;
  brushArt.width = iw; brushArt.height = ih;
  brushArt.style.cssText = `width:${w}px;height:${h}px;left:${-w * TIP[0]}px;top:${-h * TIP[1]}px`;
  drawTool(brushArt.getContext('2d'), tool, onBrush());
}
const OIL = [214, 158, 52];
// The colour on the tool in your hand, or null when it is clean.
function onBrush() { return brush.tool === 'oil' ? OIL : brush.tool === 'finger' ? brush.smear || null : brush.paint && (paints() || brush.picked) ? brush.paint.rgb : null; }
function drawTool(c, tool, rgb) {
  if (tool === 'knife') { drawKnife(c, brushImage.naturalWidth * TIP[0], brushImage.naturalHeight * TIP[1], rgb); return; }
  if (tool === 'fan' || tool === 'blender') { drawTuft(c, tool === 'fan', rgb); return; }
  c.drawImage(brushImage, 0, 0);
  if (!rgb) return;
  // Wet the bristles: colour them, but let the hairs show through.
  c.beginPath(); c.moveTo(727, 118); c.lineTo(752, 106); c.lineTo(790, 97); c.lineTo(840, 82); c.lineTo(840, 91);
  c.lineTo(806, 112); c.lineTo(775, 143); c.lineTo(745, 160); c.closePath(); c.clip();
  c.globalCompositeOperation = 'source-atop';
  const wet = c.createLinearGradient(732, 142, 775, 122), [r, g, b] = rgb;
  wet.addColorStop(0, `rgba(${r},${g},${b},0)`); wet.addColorStop(0.5, `rgba(${r},${g},${b},.74)`); wet.addColorStop(1, `rgba(${r},${g},${b},.86)`);
  c.fillStyle = wet; c.fillRect(700, 60, 160, 120);
}

/* ---------- oil pastels: drawn at their true width, so the tip covers exactly what it marks ---------- */
const tone = (rgb, k) => `rgb(${rgb.map(v => Math.round(clamp(k > 0 ? v + (255 - v) * k : v * (1 + k), 0, 255)))})`;
function round3(c, wide, stops) { const g = c.createLinearGradient(0, -wide / 2, 0, wide / 2); stops.forEach(([t, v]) => g.addColorStop(t, v)); c.fillStyle = g; }
const waxStops = rgb => [[0, tone(rgb, -0.22)], [.16, tone(rgb, 0.16)], [.3, tone(rgb, 0.42)], [.44, tone(rgb, 0.08)], [.75, tone(rgb, -0.14)], [1, tone(rgb, -0.42)]];
// A stick lying along the x axis with the middle of its worn tip at 0,0. `wide` across, `long` from end to end.
function drawStick(c, wide, long, rgb) {
  const h = wide / 2, cut = -wide * 1.15;
  c.shadowColor = 'rgba(40,32,24,.36)'; c.shadowBlur = wide * 0.35 + 4; c.shadowOffsetX = wide * 0.16 + 2; c.shadowOffsetY = wide * 0.3 + 4;
  round3(c, wide, waxStops(rgb));
  c.beginPath(); c.moveTo(cut - 2, -h); c.lineTo(-h * 0.2, -h * 0.97); c.bezierCurveTo(h * 0.75, -h * 0.9, h * 1.02, -h * 0.3, h * 0.9, h * 0.25); c.bezierCurveTo(h * 0.75, h * 0.85, h * 0.2, h, -h * 0.3, h * 0.98); c.lineTo(cut - 2, h); c.closePath(); c.fill();
  round3(c, wide * 1.08, [[0, '#b9ad98'], [.16, '#efe7d8'], [.32, '#fffdf8'], [.6, '#efe6d5'], [1, '#a2957e']]);
  c.beginPath(); c.roundRect(-long, -h * 1.06, long + cut, wide * 1.06, wide * 0.1); c.fill();
  c.shadowColor = 'transparent';
  c.save(); c.clip();
  round3(c, wide * 1.08, waxStops(rgb));
  c.fillRect(cut - wide * 0.62, -h * 1.1, wide * 0.3, wide * 1.2);
  c.fillRect(-long + wide * 0.35, -h * 1.1, wide * 0.8, wide * 1.2);
  c.fillStyle = 'rgba(50,30,10,.22)'; c.fillRect(cut - wide * 0.05, -h * 1.1, wide * 0.05, wide * 1.2);
  c.restore();
  // worn facets and a waxy glint on the tip
  c.fillStyle = tone(rgb, 0.3); c.globalAlpha = 0.45; c.beginPath(); c.ellipse(h * 0.28, -h * 0.28, h * 0.42, h * 0.26, 0.5, 0, 7); c.fill(); c.globalAlpha = 1;
}
// The bare stick on its side, centred on 0,0 and as long as the mark it makes.
function drawBar(c, long, thick, rgb) {
  c.shadowColor = 'rgba(40,32,24,.36)'; c.shadowBlur = 8; c.shadowOffsetX = 4; c.shadowOffsetY = 7;
  round3(c, thick, waxStops(rgb));
  c.beginPath(); c.roundRect(-long / 2, -thick / 2, long, thick, thick * 0.32); c.fill();
  c.shadowColor = 'transparent';
  c.fillStyle = tone(rgb, -0.3); c.globalAlpha = 0.35;
  for (let i = 0; i < 9; i++) c.fillRect((hash(i + 3) - 0.5) * long * 0.9, (hash(i + 60) - 0.5) * thick * 0.7, long * 0.03 + 2, 1);
  c.globalAlpha = 1;
}
// A paper stump: tightly rolled grey paper with a point, stained by what it has touched.
function drawStump(c, wide, long) {
  const h = wide / 2, neck = -wide * 1.7;
  c.shadowColor = 'rgba(40,32,24,.36)'; c.shadowBlur = wide * 0.35 + 4; c.shadowOffsetX = wide * 0.16 + 2; c.shadowOffsetY = wide * 0.3 + 4;
  round3(c, wide, [[0, '#a7a49d'], [.18, '#e3e0d8'], [.34, '#fbf9f4'], [.6, '#dcd8ce'], [1, '#8f8b82']]);
  c.beginPath(); c.moveTo(-long, -h); c.lineTo(neck, -h); c.quadraticCurveTo(-h * 0.2, -h * 0.42, h * 0.24, 0); c.quadraticCurveTo(-h * 0.2, h * 0.42, neck, h); c.lineTo(-long, h); c.closePath(); c.fill();
  c.shadowColor = 'transparent'; c.save(); c.clip();
  c.strokeStyle = 'rgba(90,84,74,.35)'; c.lineWidth = Math.max(0.6, wide * 0.03);
  for (let i = 0; i < 4; i++) { const x = neck * (0.35 + i * 0.32); c.beginPath(); c.moveTo(x, -h); c.quadraticCurveTo(x + wide * 0.2, 0, x - wide * 0.1, h); c.stroke(); }
  const g = c.createLinearGradient(h * 0.3, 0, neck * 0.8, 0); g.addColorStop(0, 'rgba(96,84,92,.75)'); g.addColorStop(1, 'rgba(96,84,92,0)');
  c.fillStyle = g; c.fillRect(neck, -h, -neck + h, wide);
  c.restore();
}
// A wooden handle with a steel point.
function drawStylus(c, wide, long) {
  const h = wide / 2, neck = -wide * 2.6;
  c.shadowColor = 'rgba(40,32,24,.36)'; c.shadowBlur = wide * 0.35 + 4; c.shadowOffsetX = wide * 0.16 + 2; c.shadowOffsetY = wide * 0.3 + 4;
  round3(c, wide, [[0, '#8a5a2c'], [.2, '#d9a566'], [.36, '#f6d9a8'], [.6, '#c98f4e'], [1, '#6e4420']]);
  c.beginPath(); c.moveTo(-long + h, -h * 0.8); c.quadraticCurveTo(-long * 0.55, -h * 1.15, neck, -h * 0.62); c.lineTo(neck, h * 0.62); c.quadraticCurveTo(-long * 0.55, h * 1.15, -long + h, h * 0.8); c.quadraticCurveTo(-long - h * 0.4, 0, -long + h, -h * 0.8); c.closePath(); c.fill();
  round3(c, wide * 0.8, [[0, '#6f767c'], [.3, '#f4f7f8'], [.55, '#b3bac0'], [1, '#5b6268']]);
  c.beginPath(); c.moveTo(neck - wide * 0.7, -h * 0.68); c.lineTo(neck + wide * 0.4, -h * 0.5); c.lineTo(0, -0.6); c.lineTo(0, 0.6); c.lineTo(neck + wide * 0.4, h * 0.5); c.lineTo(neck - wide * 0.7, h * 0.68); c.closePath(); c.fill();
  c.shadowColor = 'transparent';
}
// A jointed wooden finger, like an artist's mannequin, with whatever paint is on its tip.
function drawFinger(c, wide, long, rgb) {
  const h = wide / 2, wood = [[0, '#8a5f30'], [.14, '#c8965a'], [.3, '#f6e0b8'], [.55, '#dcb077'], [.8, '#b98348'], [1, '#6f4a22']];
  // one piece of wood, waisted at the joints and full in the middle
  const part = (from, to, k0, k, k1, tip) => {
    const l = to - from;
    c.beginPath(); c.moveTo(from + h * 0.12, -h * k0);
    c.bezierCurveTo(from + l * 0.3, -h * k, from + l * 0.6, -h * k, tip ? to - h * 0.95 : to - h * 0.12, -h * k1);
    if (tip) c.bezierCurveTo(to + h * 0.3, -h * k1 * 0.92, to + h * 0.3, h * k1 * 0.92, to - h * 0.95, h * k1);
    else c.quadraticCurveTo(to + h * 0.12, 0, to - h * 0.12, h * k1);
    c.bezierCurveTo(from + l * 0.6, h * k, from + l * 0.3, h * k, from + h * 0.12, h * k0);
    c.quadraticCurveTo(from - h * 0.12, 0, from + h * 0.12, -h * k0); c.closePath();
  };
  c.shadowColor = 'rgba(40,32,24,.36)'; c.shadowBlur = wide * 0.35 + 4; c.shadowOffsetX = wide * 0.16 + 2; c.shadowOffsetY = wide * 0.3 + 4;
  const a = h * 0.55, j1 = -wide * 1.4, j2 = -wide * 3;
  for (const j of [j2, j1]) {                      // the ball in each joint
    const g = c.createRadialGradient(j - h * 0.2, -h * 0.3, h * 0.05, j, 0, h * 0.8);
    g.addColorStop(0, '#f1d3a2'); g.addColorStop(0.5, '#bd8a4e'); g.addColorStop(1, '#6a4520');
    c.fillStyle = g; c.beginPath(); c.arc(j, 0, h * 0.8, 0, 7); c.fill();
  }
  round3(c, wide * 1.1, wood);
  part(-long, j2 - h * 0.3, 1.02, 1.06, 0.88); c.fill();
  part(j2 + h * 0.3, j1 - h * 0.3, 0.88, 1.02, 0.84); c.fill();
  part(j1 + h * 0.3, a, 0.84, 1, 0.8, true); c.fill();
  c.shadowColor = 'transparent';
  c.save(); part(j1 + h * 0.3, a, 0.84, 1, 0.8, true); c.clip();
  if (rgb) {                                       // paint on the fingertip, with a ragged edge
    c.fillStyle = tone(rgb, -0.12); c.beginPath(); c.moveTo(a + h, -h * 1.2); c.lineTo(-h * 0.7, -h * 1.2);
    for (let k = 0; k <= 8; k++) c.lineTo(-h * (0.55 + 0.6 * hash(k + 5)), -h + k * h / 4);
    c.lineTo(-h * 0.7, h * 1.2); c.lineTo(a + h, h * 1.2); c.closePath(); c.fill();
    c.fillStyle = tone(rgb, 0.45); c.globalAlpha = 0.7; c.beginPath(); c.ellipse(-h * 0.1, -h * 0.36, h * 0.4, h * 0.13, 0.12, 0, 7); c.fill(); c.globalAlpha = 1;
  } else { c.fillStyle = 'rgba(255,248,230,.5)'; c.beginPath(); c.ellipse(-h * 0.2, -h * 0.36, h * 0.6, h * 0.12, 0.08, 0, 7); c.fill(); }
  c.restore();
}
function drawPastelCursor() {
  const c = brushArt.getContext('2d'), wide = brushWidth(), side = brush.tool === 'side', stump = brush.tool === 'blender';
  if (brush.tool === 'scratch') {
    brushArt.width = brushArt.height = 640; brushArt.style.cssText = 'width:320px;height:320px;left:-160px;top:-160px';
    c.scale(2, 2); c.translate(160, 160); c.rotate(-0.62); drawStylus(c, 11, 145); return;
  }
  if (brush.tool === 'finger') {
    const body = clamp(wide, 13, 62), long = body * 4.6, half = Math.ceil(long + body + 20), k = 2;
    brushArt.width = brushArt.height = half * 2 * k;
    brushArt.style.cssText = `width:${half * 2}px;height:${half * 2}px;left:${-half}px;top:${-half}px`;
    c.scale(k, k); c.translate(half, half); c.rotate(-0.62); drawFinger(c, body, long, onBrush()); return;
  }
  const body = stump ? clamp(wide * 0.6, 12, 34) : Math.max(7, wide), long = side ? wide : clamp(body * 6, 110, 260);
  const half = Math.ceil(side ? wide / 2 + 20 : long + body + 20), k = half > 200 ? 1.5 : 2;
  brushArt.width = brushArt.height = half * 2 * k;
  brushArt.style.cssText = `width:${half * 2}px;height:${half * 2}px;left:${-half}px;top:${-half}px`;
  c.scale(k, k); c.translate(half, half);
  if (side) { c.rotate(Math.PI / 2); drawBar(c, long, Math.max(9, wide * 0.15), onBrush()); return; }
  c.rotate(-0.62);
  if (stump) drawStump(c, body, long); else drawStick(c, body, long, onBrush());
}

const AXIS = -0.448;                   // the angle the brush lies at in the picture
const hash = i => { const v = Math.sin(i * 127.1 + 3.7) * 43758.5453; return v - Math.floor(v); };

// The same handle with a different head: a spread fan, or the blender's soft mop.
function drawTuft(c, fan, rgb) {
  c.save();
  c.translate(724, 139); c.rotate(AXIS);
  c.save(); c.beginPath(); c.rect(-900, -400, 902, 900); c.clip();
  c.rotate(-AXIS); c.drawImage(brushImage, -724, -139); c.rotate(AXIS);
  // the picture's shadow stops at the new head, so let it fade out there
  const fade = c.createLinearGradient(-70, 0, 0, 0); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, '#000');
  c.globalCompositeOperation = 'destination-out'; c.fillStyle = fade; c.fillRect(-70, 19, 80, 200); c.restore();
  const long = 121, spread = fan ? 0.66 : 0.30, count = fan ? 150 : 260;
  c.shadowColor = 'rgba(40,32,24,.28)'; c.shadowBlur = 3; c.shadowOffsetX = 3; c.shadowOffsetY = 5;
  for (let i = 0; i < count; i++) {
    const u = hash(i) * 2 - 1, a = u * spread, root = u * 16, n = hash(i + 500);
    const reach = long * (fan ? 0.93 + 0.08 * n : (1 - 0.26 * u * u) * (0.9 + 0.1 * n)), light = hash(i + 900);
    const ex = Math.cos(a) * reach, ey = Math.sin(a) * reach + root * 0.7;
    const g = c.createLinearGradient(0, 0, long, 0), hair = fan ? [150 + light * 70, 108 + light * 60, 52 + light * 40] : [196 + light * 50, 176 + light * 54, 146 + light * 60];
    const wet = rgb ? rgb.map(v => clamp(v * (0.72 + 0.5 * light), 0, 255)) : hair;
    g.addColorStop(0, '#4a2f18'); g.addColorStop(0.16, `rgb(${hair})`); g.addColorStop(0.42, `rgb(${hair})`); g.addColorStop(0.66, `rgb(${wet})`); g.addColorStop(1, `rgb(${wet})`);
    c.strokeStyle = g; c.lineWidth = fan ? 1.3 + n : 1.6 + n * 1.4; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-2, root); c.quadraticCurveTo(long * 0.45, root + (ey - root) * (fan ? 0.3 : 0.62), ex, ey); c.stroke();
    if (i === 30) c.shadowColor = 'transparent';
  }
  c.restore();
}
function drawKnife(c, x, y, rgb) {
  c.save(); c.translate(x, y); c.rotate(AXIS);           // the tip is at 0,0 and the handle runs to the left
  const shadow = on => { c.shadowColor = on ? 'rgba(40,32,24,.36)' : 'transparent'; c.shadowBlur = 9; c.shadowOffsetX = 7; c.shadowOffsetY = 12; };
  const across = (h, stops) => { const g = c.createLinearGradient(0, -h, 0, h); stops.forEach(([t, v]) => g.addColorStop(t, v)); return g; };
  shadow(true);
  c.lineWidth = 9; c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = '#8d9297';
  c.beginPath(); c.moveTo(-186, 0); c.lineTo(-226, 0); c.lineTo(-262, 14); c.lineTo(-330, 14); c.stroke();
  c.beginPath(); c.moveTo(-322, 2); c.bezierCurveTo(-400, -8, -520, -10, -690, 4); c.quadraticCurveTo(-712, 14, -690, 26);
  c.bezierCurveTo(-520, 40, -400, 38, -322, 27); c.closePath();
  const wood = c.createLinearGradient(0, -6, 0, 38);
  [[0, '#6d1512'], [.2, '#b52a22'], [.32, '#f0a79c'], [.4, '#b8291f'], [.75, '#861712'], [1, '#4f0c0a']].forEach(([t, v]) => wood.addColorStop(t, v));
  c.fillStyle = wood; c.fill();
  const blade = () => { c.beginPath(); c.moveTo(4, 0); c.quadraticCurveTo(-26, -26, -78, -29); c.quadraticCurveTo(-140, -28, -194, -4); c.lineTo(-194, 4); c.quadraticCurveTo(-140, 28, -78, 29); c.quadraticCurveTo(-26, 26, 4, 0); c.closePath(); };
  blade(); c.fillStyle = across(29, [[0, '#7d8388'], [.25, '#dfe3e6'], [.45, '#fafbfb'], [.6, '#b9bfc4'], [1, '#737980']]); c.fill();
  shadow(false);
  c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.moveTo(-200, -1.5); c.lineTo(-226, -1.5); c.lineTo(-262, 12); c.stroke();
  if (rgb) {                                              // a load of paint on the blade
    c.save(); blade(); c.clip();
    const tone = k => `rgb(${rgb.map(v => Math.round(clamp(k > 0 ? v + (255 - v) * k : v * (1 + k), 0, 255)))})`;
    c.fillStyle = across(29, [[0, tone(0.25)], [.3, tone(0.08)], [.7, tone(0)], [1, tone(-0.35)]]);
    c.beginPath(); c.moveTo(10, -40); c.lineTo(-92, -40);
    for (let i = 0; i <= 10; i++) c.lineTo(-100 + hash(i + 40) * 30, -40 + i * 8);
    c.lineTo(10, 40); c.closePath(); c.fill();
    c.lineWidth = 2;
    for (let i = 0; i < 7; i++) { c.strokeStyle = i % 2 ? tone(0.35) : tone(-0.22); c.beginPath(); c.moveTo(-6, -18 + i * 6); c.quadraticCurveTo(-40, -22 + i * 7, -76 - hash(i) * 14, -20 + i * 6.6); c.stroke(); }
    c.restore();
  }
  c.restore();
}

/* ---------- the shelf: every tool standing up, in the last colour it held ---------- */
const lastColour = { flat: [196, 38, 43], round: [28, 63, 174], fan: [134, 168, 58], knife: null, blender: null, finger: null, stick: [196, 38, 43], side: [63, 154, 214] }, drawn = {};
function drawShelf() {
  if (!brushImage.naturalWidth) return;             // it draws everything again when the picture arrives
  const t = brush.tool;
  if (t in lastColour) { const rgb = onBrush(); if (rgb || t === 'knife' || t === 'blender' || t === 'finger') lastColour[t] = rgb; }
  for (const art of document.querySelectorAll('.art canvas')) {
    const tool = art.dataset.art, key = String(lastColour[tool]);
    if (drawn[tool] === key) continue;
    drawn[tool] = key;
    art.width = 220; art.height = 520;                       // twice its size on screen
    const c = art.getContext('2d');
    c.scale(2, 2);
    if (tool === 'picker') { standDropper(c); continue; }
    if (tool === 'oil') { standBottle(c); continue; }
    if (tool === 'finger') { c.translate(55, 62); c.rotate(-Math.PI / 2); drawFinger(c, 29, 260, lastColour.finger); continue; }
    if (tool === 'scratch') { c.translate(55, 36); c.rotate(-Math.PI / 2); drawStylus(c, 19, 290); continue; }
    if (tool === 'stick' || tool === 'side' || tool === 'stump') {
      c.translate(55, tool === 'side' ? 40 : 30); c.rotate(-Math.PI / 2);
      if (tool === 'side') { c.translate(-110, 0); drawBar(c, 230, 34, lastColour.side); }
      else if (tool === 'stump') { c.translate(18, 0); drawStump(c, 25, 280); }
      else drawStick(c, 27, 280, lastColour.stick);
      continue;
    }
    if (tool === 'palette') { standPalette(c); continue; }
    const big = document.createElement('canvas'), iw = big.width = brushImage.naturalWidth, ih = big.height = brushImage.naturalHeight;
    drawTool(big.getContext('2d'), tool, lastColour[tool]);
    const k = (tool === 'round' ? 225 : 290) / iw;
    c.translate(55, tool === 'round' ? 34 : 14); c.rotate(-Math.PI / 2 - AXIS); c.scale(k, k);
    c.imageSmoothingQuality = 'high';
    c.drawImage(big, -iw * TIP[0], -ih * TIP[1]);
  }
}
const fillBy = (c, x0, x1, stops) => { const g = c.createLinearGradient(x0, 0, x1, 0); stops.forEach(([t, v]) => g.addColorStop(t, v)); c.fillStyle = g; };
const softShadow = (c, on) => { c.shadowColor = on ? 'rgba(30,24,18,.38)' : 'transparent'; c.shadowBlur = 8; c.shadowOffsetX = 9; c.shadowOffsetY = 5; };
function standDropper(c) {
  softShadow(c, true);
  fillBy(c, 48, 62, [[0, '#6d1512'], [.3, '#d2483c'], [.42, '#f3b0a6'], [.55, '#b8291f'], [1, '#5a0f0c']]);
  c.beginPath(); c.roundRect(47.5, 74, 15, 42, [8, 8, 5, 5]); c.fill();
  c.beginPath(); c.roundRect(44, 114, 22, 8, 3); c.fill();
  fillBy(c, 50, 60, [[0, '#a9b6c0'], [.25, '#f4f8fa'], [.6, '#d3dde4'], [1, '#8a98a4']]);
  c.beginPath(); c.roundRect(50, 122, 10, 170, 3); c.fill();
  softShadow(c, false);
  c.fillStyle = 'rgba(28,63,174,.8)'; c.fillRect(52, 164, 6, 130);
  c.fillStyle = 'rgba(255,255,255,.65)'; c.fillRect(52.6, 125, 1.6, 160);
}
function standBottle(c) {
  const body = () => { c.beginPath(); c.moveTo(47, 84); c.lineTo(47, 104); c.bezierCurveTo(46, 116, 31, 116, 31, 132); c.lineTo(31, 262); c.lineTo(79, 262); c.lineTo(79, 132); c.bezierCurveTo(79, 116, 64, 116, 63, 104); c.lineTo(63, 84); c.closePath(); };
  softShadow(c, true);
  fillBy(c, 31, 79, [[0, '#8a5410'], [.16, '#dc9a2c'], [.5, '#f0b94a'], [.82, '#cf861f'], [1, '#774509']]);
  body(); c.fill();
  fillBy(c, 47, 63, [[0, '#a97c4e'], [.4, '#dcb487'], [1, '#94683c']]);
  c.beginPath(); c.roundRect(47.5, 70, 15, 18, 3); c.fill();
  softShadow(c, false);
  c.save(); body(); c.clip();
  c.fillStyle = 'rgba(255,248,225,.62)'; c.fillRect(31, 84, 48, 30);          // empty glass above the oil
  c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(36, 124, 3.5, 130); c.fillRect(50, 88, 2, 18);
  c.restore();
  fillBy(c, 31, 79, [[0, '#d8cbae'], [.3, '#fbf4e2'], [.75, '#f4ead2'], [1, '#c9ba99']]);
  c.fillRect(31, 134, 48, 34);
  c.strokeStyle = 'rgba(120,80,30,.55)'; c.lineWidth = 0.8; c.strokeRect(34, 137, 42, 28);
  c.fillStyle = '#5b3a14'; c.textAlign = 'center'; c.font = '700 8.5px Figtree, sans-serif'; c.fillText('LINSEED', 55, 149.5); c.fillText('OIL', 55, 160.5);
}
function standPalette(c) {
  c.save(); c.translate(55, 146); c.rotate(-0.22);
  softShadow(c, true);
  fillBy(c, -40, 40, [[0, '#e6c594'], [.5, '#d4a86e'], [1, '#b98849']]);
  c.beginPath();
  c.moveTo(-6, -46); c.bezierCurveTo(26, -50, 42, -22, 38, 6); c.bezierCurveTo(35, 30, 16, 30, 14, 40); c.bezierCurveTo(12, 58, -20, 54, -32, 32); c.bezierCurveTo(-48, 2, -38, -42, -6, -46); c.closePath();
  c.moveTo(20, 9); c.ellipse(13, 9, 7, 9, 0.2, 0, 7); c.fill('evenodd');
  softShadow(c, false);
  [['#c4262b', -8, -32, 8], ['#f2d532', 16, -27, 7.5], ['#1c3fae', -25, -14, 8], ['#1f8264', -24, 10, 7.5], ['#fbfaf6', -10, 31, 7]].forEach(([v, x, y, q]) => {
    c.fillStyle = 'rgba(60,34,10,.35)'; c.beginPath(); c.ellipse(x + 1.2, y + 1.8, q, q * 0.86, 0.4, 0, 7); c.fill();
    c.fillStyle = v; c.beginPath(); c.ellipse(x, y, q, q * 0.86, 0.4, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,255,255,.5)'; c.beginPath(); c.ellipse(x - q * 0.3, y - q * 0.32, q * 0.3, q * 0.17, -0.6, 0, 7); c.fill();
  });
  c.restore();
}

const ring = $('ring');
function moveBrush(now) {
  const picking = brush.tool === 'picker', near = pointer.inside || !!stroke;
  const taping = brush.tool === 'tape', show = holding() && !picking && !taping && near && !pinch;
  brushBox.classList.toggle('on', show);
  ring.classList.toggle('on', picking && near);
  document.body.classList.toggle('holding', holding() && !picking && !taping);
  document.body.classList.toggle('picking', picking || taping);
  if (picking && near) {
    const rgb = colourUnderPointer();
    ring.style.transform = `translate3d(${pointer.x}px,${pointer.y}px,0)`;
    ring.style.setProperty('--c', rgb ? `rgb(${rgb})` : '#fff');
    ring.classList.toggle('none', !rgb);
  }
  if (!show) return;
  const busy = stroke && stroke.begun;
  const x = busy ? stroke.hx / S * surf.k + surf.ox : pointer.x, y = busy ? stroke.hy / S * surf.k + surf.oy : pointer.y;
  if (brush.tool === 'side') brushArt.style.transform = `rotate(${busy ? stroke.dir : sideDir}rad)`;
  const sink = Math.sin(clamp((now - dipAt) / 260, 0, 1) * Math.PI) * 9;
  brushBox.style.transform = `translate3d(${x}px,${y + sink}px,0)`;
}

/* =====================================================================
   SOUND: everything is made here from noise and a few tones, no files
   ===================================================================== */
const sound = { on: true, ac: null, out: null, hiss: null, grit: null, voice: null, x: 0, y: 0, at: 0, from: null };
try { sound.on = localStorage.getItem('paint-sound') !== 'off'; } catch (_) {}
$('sound').setAttribute('aria-pressed', sound.on);

function wakeSound() {                           // browsers only allow sound after a touch or a key
  if (!sound.on) return;
  if (sound.ac) { if (sound.ac.state !== 'running') sound.ac.resume().catch(() => {}); return; }
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  const ac = sound.ac = new Audio(), rate = ac.sampleRate, n = rate * 2;
  const make = fill => { const b = ac.createBuffer(1, n, rate); fill(b.getChannelData(0)); return b; };
  sound.hiss = make(d => { let low = 0; for (let i = 0; i < n; i++) { const v = Math.random() * 2 - 1; low += (v - low) * 0.25; d[i] = low * 1.3 + v * 0.18; } });
  // grit: small dry grains with gaps between them, like wax catching on paper
  sound.grit = make(d => { let level = 0; for (let i = 0; i < n; i++) { if (Math.random() < 420 / rate) level = Math.random() ** 2; level *= 1 - 260 / rate; d[i] = (Math.random() * 2 - 1) * (level * 1.5 + 0.05); } });
  sound.out = ac.createGain(); sound.out.gain.value = SETTINGS.volume;
  const guard = ac.createDynamicsCompressor(); sound.out.connect(guard); guard.connect(ac.destination);
  const layerOf = buffer => {
    const src = ac.createBufferSource(), tone = ac.createBiquadFilter(), gain = ac.createGain();
    src.buffer = buffer; src.loop = true; tone.type = 'bandpass'; gain.gain.value = 0;
    src.connect(tone); tone.connect(gain); gain.connect(sound.out); src.start(0, Math.random());
    return { src, tone, gain };
  };
  sound.voice = { soft: layerOf(sound.hiss), rough: layerOf(sound.grit) };
  if (ac.state !== 'running') ac.resume().catch(() => {});
}
for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, wakeSound, true);
document.addEventListener('visibilitychange', () => { if (sound.ac) document.hidden ? sound.ac.suspend() : sound.on && sound.ac.resume().catch(() => {}); });

/* What each tool sounds like as it moves: a soft part and a gritty part, each as [pitch, narrowness, loudness]. */
const RUBS = {
  flat: [[850, 0.6, 0.55], [2200, 0.7, 0.05]], round: [[1300, 0.8, 0.42], [2600, 0.8, 0.02]], fan: [[1900, 0.5, 0.40], [3400, 0.7, 0.07]],
  blender: [[620, 0.5, 0.46], [1500, 0.7, 0]], oil: [[420, 0.7, 0.34], [900, 0.8, 0]],
  knife: [[2900, 2.2, 0.15], [4200, 1.6, 0.22]], spread: [[520, 0.8, 0.5], [1700, 1, 0.05]],
  stick: [[1500, 0.7, 0.07], [2700, 0.7, 0.62]], side: [[900, 0.6, 0.14], [1900, 0.6, 0.66]], stump: [[560, 0.6, 0.44], [1300, 0.7, 0.10]],
  scratch: [[4200, 1.5, 0.07], [5200, 1.2, 0.34]], finger: [[360, 0.7, 0.62], [1100, 1.4, 0.05]], tape: [[1500, 1, 0.05], [1700, 0.9, 0.55]]
};
function rub(now) {                              // once a frame: louder and brighter the faster the hand moves
  const { ac, voice } = sound, dt = Math.max(4, now - sound.at);
  let key = null, x = 0, y = 0;
  if (stroke) {
    key = brush.tool === 'knife' ? stroke.scrapes ? 'knife' : 'spread' : brush.tool === 'blender' && medium === 'pastels' ? 'stump' : brush.tool;
    x = stroke.hx / S * surf.k; y = stroke.hy / S * surf.k;
  } else if (draft) { key = 'tape'; x = draft.x1 * view.k; y = draft.y1 * view.k; }
  const speed = key && sound.from === key ? Math.hypot(x - sound.x, y - sound.y) / dt : 0;
  sound.x = x; sound.y = y; sound.at = now; sound.from = key;
  if (!ac || !sound.on || ac.state !== 'running') return;
  const parts = key && RUBS[key], loud = parts ? Math.min(1, speed / 1.3) ** 0.65 : 0, t = ac.currentTime;
  if (loud === 0 && sound.quiet) return;
  sound.quiet = loud === 0;
  [voice.soft, voice.rough].forEach((v, k) => {
    v.gain.gain.setTargetAtTime(parts ? parts[k][2] * loud * (stroke ? 0.6 + 0.4 * stroke.press : 1) : 0, t, loud ? 0.03 : 0.05);
    if (!parts || !loud) return;
    v.tone.frequency.setTargetAtTime(parts[k][0] * (0.75 + 0.5 * loud), t, 0.04);
    v.tone.Q.value = parts[k][1];
    v.src.playbackRate.setTargetAtTime(0.8 + 0.45 * loud, t, 0.05);
  });
}

// Short sounds. A burst is filtered noise that slides from one pitch to another; a note is a plain tone.
function burst(buffer, at, long, from, to, loud, q = 1, rise = 0.004) {
  const { ac, out } = sound, t = ac.currentTime + at, src = ac.createBufferSource(), tone = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = buffer; src.loop = true; tone.type = 'bandpass'; tone.Q.value = q;
  tone.frequency.setValueAtTime(from, t); tone.frequency.exponentialRampToValueAtTime(to, t + long);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(loud, t + rise); g.gain.exponentialRampToValueAtTime(0.0008, t + long);
  src.connect(tone); tone.connect(g); g.connect(out); src.start(t, Math.random()); src.stop(t + long + 0.02);
}
function note(at, long, from, to, loud, type = 'sine') {
  const { ac, out } = sound, t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + long);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(loud, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + long);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + long + 0.02);
}
const SFX = {
  dip() { note(0, 0.13, 190, 420, 0.22); burst(sound.hiss, 0, 0.16, 500, 1100, 0.35, 0.8, 0.02); },                       // a wet blip
  stick() { note(0, 0.05, 900, 620, 0.16, 'triangle'); burst(sound.grit, 0, 0.07, 2600, 1800, 0.5); },                       // a stick knocking in its box
  metal() { for (const [f, l] of [[1760, 0.09], [2637, 0.06], [4186, 0.035]]) note(0, 0.7, f, f * 0.998, l); },              // a thin ting
  glitter() { for (let i = 0; i < 9; i++) note(i * 0.035 + Math.random() * 0.02, 0.28, 2400 + Math.random() * 3600, 2400 + Math.random() * 3600, 0.035); burst(sound.hiss, 0, 0.35, 6000, 8500, 0.12, 0.7, 0.03); },
  wood() { note(0, 0.07, 420, 260, 0.24, 'triangle'); burst(sound.hiss, 0, 0.04, 1500, 700, 0.3); },
  tick() { note(0, 0.035, 1300, 900, 0.10, 'triangle'); },
  cloth() { burst(sound.hiss, 0, 0.26, 900, 2200, 0.5, 0.6, 0.07); burst(sound.hiss, 0.22, 0.3, 2000, 700, 0.42, 0.6, 0.06); },
  blow() { burst(sound.hiss, 0, 0.9, 500, 1300, 0.55, 0.5, 0.3); },
  paper() { burst(sound.grit, 0, 0.22, 1800, 4200, 0.7, 0.6, 0.03); burst(sound.hiss, 0.05, 0.25, 2500, 1400, 0.25, 0.6, 0.05); },
  drip() { note(0, 0.09, 520, 1250, 0.2); note(0.1, 0.07, 700, 1500, 0.08); },
  chime() { [784, 988, 1319].forEach((f, i) => note(i * 0.09, 0.6, f, f, 0.11)); },
  snap() { burst(sound.grit, 0, 0.05, 2200, 3800, 1.3, 0.8); note(0, 0.05, 260, 130, 0.3, 'triangle'); },
  peel(long = 300) {                                                                                                         // little rips, faster and higher, and a pop at the end
    const time = clamp(long / 900, 0.35, 0.9);
    for (let t = 0; t < time; t += 0.02 + Math.random() * 0.022) { const k = t / time; burst(sound.grit, t, 0.05, 1100 + 1900 * k, 1500 + 2600 * k, 0.55 + 0.5 * Math.random(), 1.1, 0.003); }
    burst(sound.hiss, 0, time, 900, 3200, 0.28, 0.9, 0.06);
    note(time, 0.07, 300, 720, 0.26); burst(sound.grit, time, 0.06, 3000, 5000, 0.9);
  }
};
function sfx(name, ...more) { if (sound.on && sound.ac) SFX[name](...more); }        // returns nothing, so it can go before ||
function toggleSound() {
  sound.on = !sound.on;
  $('sound').setAttribute('aria-pressed', sound.on);
  try { localStorage.setItem('paint-sound', sound.on ? 'on' : 'off'); } catch (_) {}
  if (sound.on) { wakeSound(); sfx('drip'); }
  if (sound.ac && !sound.on) for (const v of Object.values(sound.voice)) v.gain.gain.setTargetAtTime(0, sound.ac.currentTime, 0.02);
  say(sound.on ? 'Sounds on' : 'Sounds off');
}

/* =====================================================================
   TIN, TOOLBAR AND KEYBOARD
   ===================================================================== */
// Each well shows its own piece of paints.webp: the brush marks from the original tin, in the exact paint colour.
function buildTin() {
  const pans = $('pans');
  PAINTS.forEach((paint, i) => {
    const b = document.createElement('button'), label = paint.name[0].toUpperCase() + paint.name.slice(1);
    b.style.setProperty('--c', paint.hex);
    b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', 'false');
    if (paint.foil[0]) b.className = paint.foil[1] ? 'foil glitter' : 'foil';
    else b.style.setProperty('--at', i / 15 * 100 + '%');
    pans.append(b);
    b.addEventListener('click', () => {
      dipAt = performance.now();
      choose(paint, b);
    });
  });
}
// Take up a paint. The knife is loaded with it; the blender and eyedropper hand over to the last brush.
let lastTool = 'flat', beforeBlender = 'flat';
function choose(paint, button) {
  dip(paint);
  sfx(paint.foil && paint.foil[1] > 60 ? 'glitter' : paint.foil && paint.foil[0] > 60 ? 'metal' : medium === 'pastels' ? 'stick' : 'dip');
  if (brush.tool === 'knife') brush.loaded = true;
  else if (!lays(brush.tool)) brush.tool = lastTool;
  pressed(button); refresh();
}
function refresh() {
  $('sizeOut').textContent = Math.round(brushWidth()) + ' px';
  $('size').setAttribute('aria-valuetext', Math.round(brushWidth()) + ' pixels');
  drawBrush(); drawShelf(); updateButtons(); shown.text = '';
  const rgb = onBrush();
  const held = document.querySelector(`.tools [data-tool="${brush.tool}"]:not([data-only="${medium === 'oils' ? 'pastels' : 'oils'}"]) span`);
  $('showTools').firstElementChild.textContent = held ? held.textContent : 'Tools';
  document.body.style.setProperty('--now', rgb ? `rgb(${rgb})` : 'transparent');
}
function setTool(tool) {
  finishStroke();
  brush.picked = false;
  if (tool === 'knife' || brush.scraped !== null) { brush.loaded = false; brush.scraped = null; }      // picked up clean, and wiped clean by a second press
  if (TOOLS[tool].only && TOOLS[tool].only !== medium) setMedium(TOOLS[tool].only);
  if (lays(tool)) lastTool = tool;
  if (tool === 'finger') brush.smear = null;       // wiped clean by a second press
  brush.tool = tool;
  refresh();
}
/* Oil paints or oil pastels: each has its own tools and box. The picture, the colour in your
   hand and everything else stay the same, so the two can be used together. */
const lastOf = { oils: 'flat', pastels: 'stick' };
let paletteOpen = false;
function setMedium(m) {
  if (m === medium) return;
  finishStroke();
  lastOf[medium] = lastTool;
  if (medium === 'oils') { paletteOpen = !$('palette').hidden; togglePalette(false); }
  medium = m;
  brush.loaded = brush.picked = false; brush.scraped = brush.streaks = null;
  brush.tool = lastTool = beforeBlender = lastOf[m];
  brush.left = brush.paint ? SETTINGS.paintLasts : 0;
  dressMedium();
  if (m === 'oils') togglePalette(paletteOpen);
  refresh();
}
function dressMedium() {
  const wax = medium === 'pastels', down = wax ? 'Put the pastel down' : 'Put the brush down';
  document.documentElement.dataset.medium = medium;
  for (const b of document.querySelectorAll('[data-set]')) b.setAttribute('aria-pressed', b.dataset.set === medium);
  $('tin').setAttribute('aria-label', wax ? 'Box of oil pastels' : 'Paint tin');
  document.querySelector('.word').textContent = wax ? 'Pastel size' : 'Brush size';
  $('down').setAttribute('aria-label', down); $('down').title = down + ' (Esc)';
}
function toggleBlender() {                         // a second press goes back to the last tool
  if (brush.tool === 'blender') setTool(beforeBlender);
  else { beforeBlender = brush.tool === 'picker' ? lastTool : brush.tool; setTool('blender'); }
}

/* Your own colours: mixed on the palette or taken with the eyedropper. */
function setOwn(rgb, name) {
  brush.paint = { name, rgb, own: true, foil: rgb.foil || PLAIN, hex: '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('') };
  brush.left = SETTINGS.paintLasts; brush.streaks = brush.scraped = null;
  if (brush.tool === 'knife') brush.loaded = true;
  pressed(null); refresh();
}
const kept = [];
function keepColour(paint) {                       // the last few that were used stay as small dabs
  if (kept[0] && kept[0].hex === paint.hex) return;
  const at = kept.findIndex(k => k.hex === paint.hex);
  if (at >= 0) kept.splice(at, 1);
  kept.unshift(paint); kept.length = Math.min(kept.length, 7);
  $('mixes').replaceChildren(...kept.map(k => {
    const b = document.createElement('button');
    b.type = 'button'; b.style.background = k.hex; b.title = 'Use this colour again'; b.setAttribute('aria-label', 'Your colour ' + k.hex);
    b.addEventListener('click', () => { dipAt = performance.now(); choose(k, null); });
    return b;
  }));
}
function togglePalette(open = $('palette').hidden) {
  finishStroke();
  $('palette').hidden = !open;
  $('showPalette').setAttribute('aria-pressed', open);
}
function cleanPalette() {
  finishStroke();
  use(palette);
  layer.z.fill(0); layer.a.fill(0); layer.p.fill(0); layer.m.fill(0); layer.f.fill(0); layer.u.fill(0);
  markDirty(0, 0, layer.w, layer.h);
  use(painting);
}
function pressed(button) {
  for (const b of $('tin').querySelectorAll('button')) b.setAttribute('aria-pressed', b === button);
}
function putDown() {
  finishStroke();
  brush.paint = null; brush.left = 0; brush.tool = lastTool = medium === 'oils' ? 'flat' : 'stick'; brush.loaded = false;
  pressed(null); refresh();
}

const shown = { text: '', left: -1 };
let notice = '', noticeUntil = 0;
function say(text) { notice = text; noticeUntil = performance.now() + 2200; }
function updateStatus(now) {
  const f = paintLeft();
  const wax = medium === 'pastels';
  let text = wax ? 'Pick a pastel from the box' : 'Pick a paint from the tin';
  if (brush.tool === 'blender') text = wax ? 'Smudging with a paper stump' : brush.picked ? 'Your mix is ready to paint with' : 'Blending wet paint';
  else if (brush.tool === 'scratch') text = 'Scratching back a layer';
  else if (brush.tool === 'tape') text = 'Drag to lay tape';
  else if (brush.tool === 'oil') text = 'Smoothing with linseed oil';
  else if (brush.tool === 'finger') text = wax ? 'Pushing pastel with a finger' : 'Pushing wet paint with a finger';
  else if (brush.tool === 'picker') text = 'Tap a colour to pick it up';
  else if (brush.tool === 'knife') text = brush.loaded ? 'Spreading ' + brush.paint.name : wax ? 'Scraping off pastel' : 'Scraping off wet paint';
  else if (brush.paint && wax) text = 'Drawing with ' + brush.paint.name;
  else if (brush.paint) text = f <= 0 ? 'Out of paint. The brush still blends' : (f < 0.25 ? 'Running low on ' : 'Painting with ') + brush.paint.name;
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
  $('peel').hidden = !tapes.length;
  $('tape').setAttribute('aria-pressed', brush.tool === 'tape');
  $('undo').disabled = !undoStack.length; $('redo').disabled = !redoStack.length;
  $('down').disabled = !holding();
  for (const b of toolButtons) b.setAttribute('aria-pressed', b.dataset.tool === brush.tool);
}
function setSize(v) {
  finishStroke();
  brush.size = clamp(v, +$('size').min, +$('size').max);
  $('size').value = brush.size;
  refresh();
}

function save() {
  finishStroke(); redraw();
  // What is on screen, plus any paint outside it after a resize.
  let w = Math.min(layer.w, Math.round(innerWidth * S)), h = Math.min(layer.h, Math.round(innerHeight * S));
  const dry = layer.dry;
  for (let y = 0, i = 0; y < layer.h; y++) for (let x = 0; x < layer.w; x++, i++) if (layer.a[i] > 0.01 || (dry && dry.a[i] > 2)) { if (x >= w) w = x + 1; if (y >= h) h = y + 1; }
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const c = out.getContext('2d'); c.fillStyle = `rgb(${sheet().ground})`; c.fillRect(0, 0, w, h); c.drawImage(canvas, 0, 0);
  out.toBlob(blob => {
    if (!blob) { say('The painting could not be saved'); return; }
    const link = document.createElement('a'), d = new Date(), two = n => String(n).padStart(2, '0');
    link.href = URL.createObjectURL(blob);
    link.download = `painting-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.png`;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    say('Painting saved'); sfx('chime');
  }, 'image/png');
}

$('undo').addEventListener('click', () => sfx('tick') || travel(undoStack, redoStack));
$('redo').addEventListener('click', () => sfx('tick') || travel(redoStack, undoStack));
const toolButtons = [...document.querySelectorAll('[data-tool]')];
for (const b of toolButtons) b.addEventListener('click', () => b.dataset.tool === 'blender' ? toggleBlender() : setTool(b.dataset.tool));
for (const b of document.querySelectorAll('.tools button, [data-set]')) b.addEventListener('click', () => sfx('wood'));
/* ---------- dark mode ---------- */
function setTheme(dark) {
  finishStroke();
  ground = dark ? THEMES.dark : THEMES.light;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]').content = dark ? '#1f2125' : '#ffffff';
  $('theme').setAttribute('aria-pressed', dark);
  $('theme').title = (dark ? 'Light' : 'Dark') + ' mode (D)';
  try { localStorage.setItem('paint-theme', dark ? 'dark' : 'light'); } catch (_) {}
  for (const t of [painting, palette]) { use(t); markDirty(0, 0, layer.w, layer.h); }
  use(painting);
}
const isDark = () => ground === THEMES.dark;
$('theme').addEventListener('click', () => sfx('tick') || setTheme(!isDark()));
$('dry').addEventListener('click', () => { sfx('blow'); letDry(); });
$('showPalette').addEventListener('click', () => togglePalette());
$('cleanPalette').addEventListener('click', () => { sfx('cloth'); cleanPalette(); });
$('wipe').addEventListener('click', () => { sfx('cloth'); wipe(); });
$('save').addEventListener('click', save);
$('down').addEventListener('click', putDown);
$('size').addEventListener('input', e => setSize(+e.target.value));
for (const b of document.querySelectorAll('[data-set]')) b.addEventListener('click', () => setMedium(b.dataset.set));
/* ---------- paper, tape and zoom ---------- */
function setPaper(name) {
  finishStroke();
  paper = PAPERS.find(p => p.name === name) || PAPERS[0];
  for (const b of $('papers').children) b.setAttribute('aria-pressed', b.dataset.paper === paper.name);
  try { localStorage.setItem('paint-paper', paper.name); } catch (_) {}
  if (layer) markDirty(0, 0, layer.w - 1, layer.h - 1);
}
/* ---------- minimise ----------
   The shelf and the paint box fold down into small tabs, together or one at a time. */
const folded = { tools: false, paints: false };
function fold(what) {
  Object.assign(folded, what);
  document.body.classList.toggle('fold-tools', folded.tools);
  document.body.classList.toggle('fold-paints', folded.paints);
  $('showTools').hidden = !folded.tools; $('showPaints').hidden = !folded.paints;
  const both = folded.tools && folded.paints, label = (both ? 'Bring back' : 'Minimise') + ' the paints and tools';
  $('fold').setAttribute('aria-pressed', both); $('fold').setAttribute('aria-label', label); $('fold').title = label + ' (H)';
  try { localStorage.setItem('paint-folded', JSON.stringify(folded)); } catch (_) {}
}
function toggleFold() { const both = !(folded.tools && folded.paints); sfx('wood'); fold({ tools: both, paints: both }); }
$('fold').addEventListener('click', toggleFold);
$('showTools').addEventListener('click', () => { sfx('wood'); fold({ tools: false }); toolButtons.find(b => b.dataset.tool === brush.tool && b.offsetParent)?.focus({ preventScroll: true }); });
$('showPaints').addEventListener('click', () => { sfx('wood'); fold({ paints: false }); $('tin').querySelector('button').focus({ preventScroll: true }); });
try { const was = JSON.parse(localStorage.getItem('paint-folded')); if (was) fold({ tools: !!was.tools, paints: !!was.paints }); } catch (_) {}
function openPapers(open = $('papers').hidden) { $('papers').hidden = !open; $('paper').setAttribute('aria-expanded', open); }
for (const p of PAPERS) {
  const b = document.createElement('button'), label = p.name[0].toUpperCase() + p.name.slice(1) + ' paper';
  b.type = 'button'; b.dataset.paper = p.name; b.title = label; b.setAttribute('aria-label', label);
  b.style.background = p.ground ? `rgb(${p.ground})` : 'var(--surface)';
  b.addEventListener('click', () => { sfx('paper'); setPaper(p.name); openPapers(false); say(label); });
  $('papers').append(b);
}
{ let was = 'plain'; try { was = localStorage.getItem('paint-paper') || was; } catch (_) {} setPaper(was); }
$('paper').addEventListener('click', () => openPapers());
function toggleTape() { setTool(brush.tool === 'tape' ? lastTool : 'tape'); }
$('tape').addEventListener('click', toggleTape);
$('peel').addEventListener('click', peelTape);
$('sound').addEventListener('click', toggleSound);

$('zoom').addEventListener('click', () => view.k > 1 ? setView(1, 0, 0) : zoomStep(2));
addEventListener('wheel', e => {
  const over = e.target === painting.canvas, zooms = e.ctrlKey || e.metaKey;
  if (over || zooms) e.preventDefault();
  if (!over || stroke || pinch || pointer.id !== null) return;
  if (zooms) zoomAt(view.k * Math.exp(-clamp(e.deltaY, -60, 60) * 0.01), e.clientX, e.clientY);
  else if (view.k > 1) setView(view.k, view.x - e.deltaX, view.y - e.deltaY);
}, { passive: false });
addEventListener('keyup', e => { if (e.key === ' ') spaceHeld = false; });
addEventListener('blur', () => { spaceHeld = false; });

const KEYS = { x: 'scratch', t: 'stick', s: 'side', f: 'flat', r: 'round', g: 'fan', k: 'knife', o: 'oil', i: 'picker', n: 'finger' };
addEventListener('keydown', e => {
  const cmd = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.key === 'Escape') { openPapers(false); putDown(); }
  else if (e.key === ' ' && document.activeElement === document.body) { e.preventDefault(); spaceHeld = true; }
  else if (!cmd && (k === '+' || k === '=')) zoomStep(1.5);
  else if (!cmd && k === '-') zoomStep(1 / 1.5);
  else if (!cmd && k === '0') setView(1, 0, 0);
  else if (!cmd && !e.altKey && k === 'a') toggleTape();
  else if (!cmd && !e.altKey && k === 'q') toggleSound();
  else if (!cmd && !e.altKey && k === 'h') toggleFold();
  else if (cmd && k === 'z') { e.preventDefault(); e.shiftKey ? travel(redoStack, undoStack) : travel(undoStack, redoStack); }
  else if (cmd && k === 'y') { e.preventDefault(); travel(redoStack, undoStack); }
  else if (cmd && k === 's') { e.preventDefault(); save(); }
  else if (!cmd && !e.altKey && k === 'b') toggleBlender();
  else if (!cmd && !e.altKey && KEYS[k]) setTool(KEYS[k]);
  else if (!cmd && !e.altKey && k === 'm') { if (medium === 'oils') { if (folded.tools) { fold({ tools: false }); togglePalette(true); } else togglePalette(); } }
  else if (!cmd && !e.altKey && k === 'p') setMedium(medium === 'oils' ? 'pastels' : 'oils');
  else if (!cmd && !e.altKey && k === 'd') setTheme(!isDark());
  else if (!cmd && (k === '[' || k === ']')) setSize(brush.size + (k === ']' ? 4 : -4));
});
addEventListener('resize', () => { finishStroke(); fitSurface(); setSize(brush.size); setView(view.k, view.x, view.y); });

/* ---------- once per frame ---------- */
function frame(now) {
  drain(11);
  if (stroke && !queue.length && ++quiet > 2) catchUp();
  const was = surf;
  for (const t of [painting, palette]) { use(t); redraw(); }
  use(was);
  moveBrush(now);
  rub(now);
  updateStatus(now);
  requestAnimationFrame(frame);
}
fitSurface();
if (document.documentElement.dataset.theme === 'dark') setTheme(true);
$('gauge').hidden = ENDLESS;       // nothing to measure when the paint never runs out
buildTin();
setSize(SETTINGS.brushWidth);
updateButtons();
togglePalette(innerWidth > 900 && innerHeight > 620);
requestAnimationFrame(frame);
