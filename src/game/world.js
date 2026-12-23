// A small invented lake by the village of Yngsjö, behind the dunes on the east coast of
// Skåne. Pine forest stands on the sand all round it, with a glade for
// the house in the west. In the east the forest opens on dunes, a broad beach and the
// sea, and the lake runs out there, at Gropahålet.
//
// The ground is a wheel, not a grid. 64 spokes run out from the middle of the
// lake and the rings follow the shoreline, so the water's edge is always an
// edge between polygons. Without a depth buffer that is the only cheap way to
// get a clean shore: anything the water cuts through would sort wrongly.
//
// Units: 128 to a metre. +X east, +Y down, +Z north. Angles: 4096 to a turn.

import { rsin, rcos } from '../hw/gte.js';
import { TEX, uvRect } from '../lib/tex.js';
import { rgb, mulRgb } from '../lib/gfx.js';
import { Rng } from './rng.js';

export const M = 128;
export const SPOKES = 64;
const LAND = [0, 1.5, 4, 7.5, 12, 19, 29, 42, 90];            // metres outwards from the shore
export const SEA_RING = LAND.length - 2;                   // from here outwards it is the sea
export const BED = [0, 0.03, 0.067, 0.113, 0.175, 0.26, 0.37, 0.52, 0.72]; // fraction of the way to the middle: close together near the shore
export const WIDE = 7;
const SIZE = 1.5;                                        // times as wide as it was before there was a boat to cross it
export const YARD = (i) => i >= 28 && i <= 36;

const wrapI = (i) => (i + SPOKES * 4) % SPOKES;
const bump = (i, c, w) => { let d = Math.abs(wrapI(i) - c); d = Math.min(d, SPOKES - d); return Math.max(0, 1 - (d / w) ** 2); };
const seeded = new Rng(1997);

// --- Shape ---------------------------------------------------------------------
export const RADIUS = [];
for (let i = 0; i < SPOKES; i++) {
  const a = (i / SPOKES) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
  RADIUS.push(SIZE * ((36 * 27) / Math.sqrt((27 * c) ** 2 + (36 * s) ** 2) + 2.4 * Math.sin(2 * a + 0.7) * (1 - bump(i, 32, 6))
    + 2 * Math.sin(3 * a + 2.1) * (1 - bump(i, 32, 6)) + 1.1 * Math.sin(5 * a + 0.4)));
}
// The house, the jetty and everything by it are placed from a point 35.57 m east of the western shore.
export const HOME = Math.round((35.57 - RADIUS[32]) * 100) / 100;
export const JETTY = { x0: HOME - 39, x1: HOME - 26, z0: -1.1, z1: 1.1, tx0: HOME - 27.2, tz: 2.6, h: 0.75 };
export const CABIN = { x: HOME - 51.5, z: 5.5, w: 7, d: 5, h: 2.4, rise: 2.5, door: [HOME - 47.4, 5.5] };
export const hole = (i) => Math.min(1, bump(i, 7.5, 5.5) * 1.6);      // the deep water at Gropahålet
export const gap = (i) => Math.min(1, bump(i, 7.5, 2.6) * 1.5);       // where the dunes are cut through
export const OPEN = (i) => { const q = (wrapI(i) + 3) % SPOKES; return q <= 14; };      // spokes 61 to 11: no forest, only dunes and beach
export const stream = (i) => bump(i, 18, 2);                         // the river comes in from the north
// Dunes from the south-east round to the north, with the sea behind them.
export const dune = (i) => { const q = (wrapI(i) + 10) % SPOKES; return Math.max(0, Math.min(1, q / 3, (27 - q) / 3)); };
const HN = Array.from({ length: SPOKES }, () => LAND.map(() => seeded.range(-1, 1)));

function landHeight(i, j) {
  if (j === 0) return 0;
  let h = [0, 0.22, 0.48, 0.8, 1.05, 1.25, 1.4, 1.5, 1.5][j] + HN[i][j] * [0, 0.03, 0.05, 0.1, 0.2, 0.25, 0.2, 0.2, 0.2][j];
  if (YARD(i)) h = [0, 0.35, 0.72, 0.98, 1, 1.02, 1.1, 1.3, 1.4][j];
  // Dunes: steep towards the lake, then a broad beach down to the sea, which is as high as the lake.
  const d = dune(i), sand = [0, 0.22, 0.55, 1.5, 3, 1.35, 0.6, 0.02, 0][j] + HN[i][j] * [0, 0.03, 0.08, 0.25, 0.6, 0.2, 0.05, 0, 0][j];
  h += (sand - h) * d;
  return h * (1 - gap(i) * 0.97) * (1 - stream(i) * 0.93);
}
function bedDepth(i, j) {
  if (j === 0) return 0;
  const shallow = [0, 0.55, 1.15, 1.75, 2.5, 3.2, 3.8, 4.4, 5.4][j], deep = [0, 3.6, 6, 7.8, 8.6, 8.2, 6.8, 5.6, 5.6][j];
  const c = hole(i);
  return shallow + (deep - shallow) * c + HN[i][j] * 0.12 * j;
}
const MIDDLE = 6.2;                                     // depth where all spokes meet
export const LH = [], BD = [];
for (let i = 0; i < SPOKES; i++) {
  LH.push(LAND.map((_, j) => landHeight(i, j)));
  BD.push(BED.map((_, j) => bedDepth(i, j)));
}

// --- Queries -------------------------------------------------------------------
// Everything that asks "how high is the ground here" uses the same polygons
// that are drawn. `polar` finds the wedge and the shore distance on it.
const TWO_PI = Math.PI * 2;
function polar(x, z) {
  const r = Math.sqrt(x * x + z * z);
  // Wedge search by cross products: no atan needed.
  let a = Math.atan2(z, x); if (a < 0) a += TWO_PI;
  const fi = (a / TWO_PI) * SPOKES;
  const i = Math.floor(fi) % SPOKES;
  return { r, i, f: fi - Math.floor(fi) };
}
const SD = Math.sin(TWO_PI / SPOKES);
// Distance from the centre to the chord between two spokes.
function chord(ra, rb, f) {
  const a = (f * TWO_PI) / SPOKES, b = ((1 - f) * TWO_PI) / SPOKES;
  return (ra * rb * SD) / (ra * Math.sin(a) + rb * Math.sin(b));
}

// Metres from the shore: positive on land, negative out on the lake.
export function shoreDist(x, z) {
  const { r, i, f } = polar(x, z);
  return r - chord(RADIUS[i], RADIUS[wrapI(i + 1)], f);
}

// Height in metres above the water. Below zero is lake bed.
// Each cell between two spokes and two rings is drawn as two flat triangles, so
// the height is read from the right one of them. `out` and `inn` are the ring
// distances on the two spokes, `h` the heights: outer i, outer n, inner i, inner n.
const SPX = Array.from({ length: SPOKES }, (_, i) => Math.cos((i / SPOKES) * TWO_PI)), SPZ = Array.from({ length: SPOKES }, (_, i) => Math.sin((i / SPOKES) * TWO_PI));
function onFold(x, z, i, n, oi, on, ii, inn, h0, h1, h2, h3) {
  const ax = SPX[i] * oi, az = SPZ[i] * oi, bx = SPX[n] * inn, bz = SPZ[n] * inn;      // the fold: outer i to inner n
  const side = (px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);
  const cx = SPX[n] * on, cz = SPZ[n] * on, s = side(x, z), sc = side(cx, cz);
  const outer = s * sc >= 0 || !ii, px = outer ? cx : SPX[i] * ii, pz = outer ? cz : SPZ[i] * ii, hp = outer ? h1 : h2;
  const w = s / side(px, pz), dx = bx - ax, dz = bz - az;                              // weight of the third corner
  const v = ((x - ax - (px - ax) * w) * dx + (z - az - (pz - az) * w) * dz) / (dx * dx + dz * dz);
  return h0 + (h3 - h0) * v + (hp - h0) * w;
}
export function ground(x, z) {
  const { r, i, f } = polar(x, z), n = wrapI(i + 1);
  const ra = RADIUS[i], rb = RADIUS[n];
  const shore = chord(ra, rb, f);
  if (r >= shore) {
    let lo = shore;
    for (let j = 1; j < LAND.length; j++) {
      const hi = chord(ra + LAND[j], rb + LAND[j], f);
      if (r <= hi || j === LAND.length - 1) {
        const t = Math.min(1, (r - lo) / (hi - lo));
        if (r <= hi) return onFold(x, z, i, n, ra + LAND[j], rb + LAND[j], ra + LAND[j - 1], rb + LAND[j - 1], LH[i][j], LH[n][j], LH[i][j - 1], LH[n][j - 1]);
        const a = LH[i][j - 1] + (LH[n][j - 1] - LH[i][j - 1]) * f, b = LH[i][j] + (LH[n][j] - LH[i][j]) * f;
        return a + (b - a) * t;
      }
      lo = hi;
    }
  }
  const q = 1 - r / shore;
  for (let j = 1; j < BED.length; j++) {
    if (q <= BED[j]) {
      const o = 1 - BED[j - 1], k = 1 - BED[j];
      return -onFold(x, z, i, n, ra * o, rb * o, ra * k, rb * k, BD[i][j - 1], BD[n][j - 1], BD[i][j], BD[n][j]);
    }
  }
  const e = BED.length - 1, k = 1 - BED[e];                  // the last ring closes in one point
  return -onFold(x, z, i, n, ra * k, rb * k, 0, 0, BD[i][e], BD[n][e], MIDDLE, MIDDLE);
}
export const wedge = (x, z) => polar(x, z).i;
export const depthAt = (x, z) => Math.max(0, -ground(x, z));

// Plank bridges over the outlet and the river: from one bank to the other, four metres from the shore.
const bank = (s, d) => { const a = (s / SPOKES) * TWO_PI, r = RADIUS[Math.round(s)] + d; return [Math.cos(a) * r, Math.sin(a) * r]; };
export const BRIDGES = [[bank(5.2, 4), bank(9.8, 4)], [bank(16.3, 4), bank(19.7, 4)]].map(([a, b]) => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]); return { a, len, ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len, h: 0.72, half: 0.75 };
});
export const onBridge = (x, z) => BRIDGES.some((B) => { const px = x - B.a[0], pz = z - B.a[1], t = px * B.ux + pz * B.uz; return t >= 0 && t <= B.len && Math.abs(pz * B.ux - px * B.uz) <= B.half; });
export const wet = (i) => Math.min(stream(i), stream(i + 1)) > 0.2 || Math.min(gap(i), gap(i + 1)) > 0.5;   // open water beyond the shore
export function onPier(x, z) {
  const J = JETTY;
  return (x >= J.x0 && x <= J.x1 && z >= J.z0 && z <= J.z1) || (x >= J.tx0 && x <= J.x1 && z >= -J.tz && z <= J.tz);
}
export const onJetty = (x, z) => onPier(x, z) || onBridge(x, z);
export function floorAt(x, z) {
  const g = ground(x, z);
  return onPier(x, z) ? Math.max(g, JETTY.h) : onBridge(x, z) ? Math.max(g, BRIDGES[0].h) : g;
}

// --- Trees and other things standing around ---------------------------------------
// Two summer cottages among the pines on the south shore.
export const HUTS = [[41.4, 12.4], [50.6, 12]].map(([s, d]) => { const a = (s / SPOKES) * Math.PI * 2, r = RADIUS[Math.round(s)] + d; return { x: Math.cos(a) * r, z: Math.sin(a) * r, a }; });
export const TREES = [];           // { t, x, y, z (units), w, h, mir, r, d }
export const REEDS = [], WEEDS = [], LILIES = [], ROCKS = [];
{
  const rng = new Rng(4711);
  const near = (x, z) => shoreDist(x, z);
  const stand = (t, x, z, w, h, r, sink = 0.05) => TREES.push({ t: TEX[t], x: (x * M) | 0, y: (-(ground(x, z) - sink) * M) | 0, z: (z * M) | 0, w: (w * M) | 0, h: (h * M) | 0, mir: rng.f() < 0.5, d: near(x, z), r });
  // What grows where: [first spoke, last spoke, metres from the shore, how many, metres apart, kinds as name, width, height, share]
  const PINE = ['pinetall', 5.2, 11], OLD = ['pine', 4.6, 9.4], BIRCH = ['birch', 4.2, 8.2], BARE = ['birchbare', 5, 8.6], ALDER = ['alder', 4.6, 7.4], YOUNG = ['young', 3.2, 2.3], ROSE = ['rose', 1.9, 1.2];
  const MIX = [[PINE, 0.56], [OLD, 0.78], [BIRCH, 0.92], [BARE, 1]], SHORE = [[ALDER, 0.4], [BIRCH, 0.62], [BARE, 0.72], [PINE, 1]];
  const WOODS = [
    [19.6, 28, 8.4, 15, 24, 2.6, SHORE], [36.8, 54, 8.2, 15.5, 44, 2.7, MIX], [54, 61.4, 7.8, 13.6, 26, 2.3, [[PINE, 0.6], [OLD, 0.94], [BIRCH, 1]]], [11.6, 16.5, 7.8, 13.6, 18, 2.3, [[PINE, 0.6], [OLD, 0.94], [BIRCH, 1]]],
    [28, 37, 19, 24, 15, 2.8, MIX], [19.6, 28, 8, 12, 7, 2.6, [[YOUNG, 1]]], [36.8, 61, 8, 12, 17, 2.6, [[YOUNG, 1]]], [28, 37, 18.5, 23, 7, 3, [[YOUNG, 1]]], [11.6, 16.5, 8, 12, 4, 2.6, [[YOUNG, 1]]],
    [61.5, 66, 8, 17, 4, 4, [[OLD, 0.8], [YOUNG, 1]]], [59, 67, 6, 16, 6, 3.4, [[ROSE, 1]]], [10, 12.4, 5, 15, 3, 3, [[ROSE, 1]]],
  ];
  for (const [i0, i1, d0, d1, few, apart, kinds] of WOODS) for (let k = 0, made = 0, n = Math.round(few * SIZE); k < n * 30 && made < n; k++) {
    const fi = rng.range(i0, i1), a = (fi / SPOKES) * TWO_PI, i = wrapI(Math.floor(fi)), d = rng.range(d0, d1);
    if (stream(i) > 0.2 || stream(i + 1) > 0.2 || gap(i) > 0.05 || gap(i + 1) > 0.05) continue;
    const r = RADIUS[i] + (RADIUS[wrapI(i + 1)] - RADIUS[i]) * (fi - Math.floor(fi)) + d, x = Math.cos(a) * r, z = Math.sin(a) * r, C = CABIN;
    if (TREES.some((t) => (t.x / M - x) ** 2 + (t.z / M - z) ** 2 < apart * apart) || (Math.abs(x - C.x) < 6 && Math.abs(z - C.z) < 5) || HUTS.some((h) => Math.hypot(h.x - x, h.z - z) < 4 || Math.hypot(h.x * 0.9 - x, h.z * 0.9 - z) < 3)) continue;
    const q = rng.f(), [t, w, h] = kinds.find((c) => q <= c[1])[0], s = rng.range(0.82, 1.18);
    stand(t, x, z, w * s, h * s, h > 3 ? 0.45 : 0.8, 0.1); made++;
  }
  // A few on their own in the glade, and the first ones the path from the jetty passes.
  stand('birch', HOME - 53.5, -9.5, 4.4, 8.8, 0.4); stand('pinetall', HOME - 46.4, 12.6, 5.2, 11.4, 0.45); stand('pine', HOME - 45, -8.2, 4.6, 9.6, 0.4); stand('rose', HOME - 46.9, 9.4, 1.9, 1.2, 0.4);
  for (let k = 0; k < 340; k++) {                                 // marram on the dunes, bracken at the edge of the forest
    const fi = k < 60 ? rng.f() * SPOKES : rng.range(-9, 13) + SPOKES, a = (fi / SPOKES) * TWO_PI, i = wrapI(Math.floor(fi)), d = dune(i) > 0.5;
    if (YARD(i) || stream(i) > 0.1 || gap(i) > 0.3 || (!d && (i > 27 || k & 1))) continue;
    if (d && !OPEN(i) && k & 3) continue;
    // Behind the crest it grows in a belt, as it does along the whole coast.
    const r = RADIUS[i] + (d ? (k % 5 ? rng.range(11.5, 18.5) : rng.range(4.6, 11)) : rng.range(6.4, 8.5)), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (d) stand('marram', x, z, rng.range(1.2, 2.2), rng.range(0.75, 1.2), 0); else stand('fern', x, z, rng.range(1.2, 1.9), rng.range(0.8, 1.3), 0);
  }
  const water = (list, t, i0, i1, d0, d1, few, w, h) => {
    for (let k = 0; k < few * SIZE; k++) {
      const fi = rng.range(i0, i1), a = (fi / SPOKES) * TWO_PI, i = wrapI(Math.floor(fi));
      const r = RADIUS[i] - rng.range(d0, d1), x = Math.cos(a) * r, z = Math.sin(a) * r;
      const s = rng.range(0.8, 1.25);
      list.push({ t: TEX[t], x: (x * M) | 0, z: (z * M) | 0, y: Math.round(depthAt(x, z) * M), w: (w * s * M) | 0, h: (h * s * M) | 0, mir: rng.f() < 0.5, ph: rng.int(4096) });
    }
  };
  water(REEDS, 'reeds', 19.8, 27.6, 0.4, 3.4, 36, 1.9, 1.8);
  water(REEDS, 'reeds', 43.6, 50.5, 0.3, 2.6, 24, 1.8, 1.7);
  water(REEDS, 'reeds', 10.6, 12.6, 0.3, 1.6, 7, 1.6, 1.5);
  water(LILIES, 'lily', 36.5, 43.5, 1.8, 7.5, 22, 1.7, 1.7);
  water(WEEDS, 'weed', 19, 28, 2.5, 8, 21, 1.3, 2.2);
  water(WEEDS, 'weed', 36, 46, 2.5, 9, 34, 1.3, 2.4);
  water(WEEDS, 'weed', 12, 18, 3, 9, 14, 1.2, 2);
  water(WEEDS, 'weed', 30, 34, 5, 12, 14, 1.2, 2.2);
  water(WEEDS, 'weed', 56, 66, 4, 10, 14, 1.1, 1.8);
}

// --- Polygon builders ----------------------------------------------------------------
const N = 0x808080;
export class Builder {
  constructor() { this.v = []; this.n = []; this.faces = []; }
  vert(x, y, z) { this.v.push(Math.round(x), Math.round(y), Math.round(z)); return this.v.length / 3 - 1; }
  face(i, o = {}) { this.faces.push({ i, tex: o.tex || null, uv: o.uv || null, c: o.c || [N, N, N, N], semi: o.semi || 0, both: o.both || false, lod: o.lod || false, lift: o.lift || 0, cuts: o.cuts || 3, open: o.open || false }); }
  // Corners in reading order as seen from the front.
  quad(a, b, c, d, o) { this.face([this.vert(...a), this.vert(...b), this.vert(...c), this.vert(...d)], o); }
  // Box from metres, with simple baked light per side: top, front pair, side pair, bottom.
  // `skip` leaves out faces nobody should see: t(op), and the sides l(-x) r(+x) f(-z) b(+z). A face
  // under another face flickers, because nothing but the distance says which one is painted last.
  // `cut` divides long sides into lengths of about that many metres, so that each finds its place.
  box(x0, y0, z0, x1, y1, z1, tex, o = {}) {
    if (o.cut) {
      const n = Math.max(1, Math.round((x1 - x0) / o.cut)), m = Math.max(1, Math.round((z1 - z0) / o.cut)), skip = o.skip || '';
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) this.box(x0 + (x1 - x0) * i / n, y0, z0 + (z1 - z0) * j / m, x0 + (x1 - x0) * (i + 1) / n, y1, z0 + (z1 - z0) * (j + 1) / m, tex, { ...o, cut: 0, skip: skip + (i ? 'l' : '') + (i < n - 1 ? 'r' : '') + (j ? 'f' : '') + (j < m - 1 ? 'b' : '') });
      return;
    }
    const see = (k) => !o.skip || !o.skip.includes(k);
    const u = M, X0 = x0 * u, X1 = x1 * u, Y0 = -y1 * u, Y1 = -y0 * u, Z0 = z0 * u, Z1 = z1 * u;
    const g = (k) => { const c = Math.min(255, k); const m = (s) => Math.min(255, (((o.col >> s) & 255) * c) >> 7); return o.col ? rgb(m(0), m(8), m(16)) : rgb(c, c, c); };
    const sh = o.shade || [140, 112, 88, 60], uv = tex ? uvRect(tex, ...(o.uv || [])) : null;
    const f = (a, b, c, d, k, k2 = k) => this.quad(a, b, c, d, { tex, uv, c: [g(k), g(k), g(k2), g(k2)], lift: o.lift });
    if (see('t')) f([X0, Y0, Z1], [X1, Y0, Z1], [X0, Y0, Z0], [X1, Y0, Z0], sh[0]);
    if (see('f')) f([X0, Y0, Z0], [X1, Y0, Z0], [X0, Y1, Z0], [X1, Y1, Z0], sh[1], sh[1] * 0.75);
    if (see('b')) f([X1, Y0, Z1], [X0, Y0, Z1], [X1, Y1, Z1], [X0, Y1, Z1], sh[1] * 0.85, sh[1] * 0.6);
    if (see('r')) f([X1, Y0, Z0], [X1, Y0, Z1], [X1, Y1, Z0], [X1, Y1, Z1], sh[2] * 1.2, sh[2] * 0.85);
    if (see('l')) f([X0, Y0, Z1], [X0, Y0, Z0], [X0, Y1, Z1], [X0, Y1, Z0], sh[2], sh[2] * 0.75);
    if (o.bottom) f([X0, Y1, Z0], [X1, Y1, Z0], [X0, Y1, Z1], [X1, Y1, Z1], sh[3]);
  }
  done() { return { v: new Int16Array(this.v), faces: this.faces }; }
}

// --- Terrain ---------------------------------------------------------------------------
// Cut into 16 slices so that whole slices behind the camera can be skipped.
const pt = (i, r) => { const a = (i / SPOKES) * TWO_PI; return [Math.cos(a) * r * M, Math.sin(a) * r * M]; };
const clamp8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const grey = (v) => { v = clamp8(v); return rgb(v, v, v); };

function flipUV(uv, k) {                    // the same tile, turned eight ways, hides the repeats
  let [a, b, c, d] = [[uv[0], uv[1]], [uv[2], uv[3]], [uv[4], uv[5]], [uv[6], uv[7]]];
  if (k & 1) [a, b, c, d] = [b, a, d, c];
  if (k & 2) [a, b, c, d] = [c, d, a, b];
  if (k & 4) [b, c] = [c, b];
  return [...a, ...b, ...c, ...d];
}

// The edge of the dense forest, as pictures on upright walls: metres from the shore for each
// spoke, or 0 where there is none. Trees of their own stand in front of it.
export const WALLAT = Array.from({ length: SPOKES }, (_, i) => (i >= 12 && i <= 16 ? 14.6 : i >= 20 && i <= 61 ? (i >= 27 && i <= 38 ? 16.8 + 8.2 * Math.min(1, (i - 26) / 3, (39 - i) / 3) : i >= 54 ? 14.6 : 16.8) : 0));
export const WOODMESH = [], WOODREFL = [];
export const SLICES = 16;
export const LANDMESH = [], SEAMESH = [], BEDMESH = [], BEDMESH_U = [], SHOREREFL = [], WATERMESH = [];   // SEAMESH: the stream, the outlet and the sea
{
  const rng = new Rng(33);
  const per = SPOKES / SLICES;
  const jit = Array.from({ length: SPOKES }, () => Array.from({ length: 10 }, () => rng.range(-12, 12)));
  for (let s = 0; s < SLICES; s++) {
    const land = new Builder(), sea = new Builder(), bed = new Builder(), bedU = new Builder(), refl = new Builder(), wat = new Builder();
    const idx = [], bi = [], bu = [], ri = [], wi = [];
    for (let k = 0; k <= per; k++) {
      const i = wrapI(s * per + k);
      idx.push(LAND.map((d, j) => { const [x, z] = pt(i, RADIUS[i] + d); return land.vert(x, -LH[i][j] * M, z); }));
      bi.push(BED.map((q, j) => { const [x, z] = pt(i, RADIUS[i] * (1 - q)); return bed.vert(x, BD[i][j] * M, z); }));
      bu.push(BED.map((q, j) => { const [x, z] = pt(i, RADIUS[i] * (1 - q)); return bedU.vert(x, BD[i][j] * M, z); }));
      // From the ring WIDE inwards the surface is made of wedges twice as wide. The points left over lie
      // on the straight line between their neighbours, so that there is no gap.
      const [xa, za] = pt(i, RADIUS[i]), [xb, zb] = pt(i - 1, RADIUS[wrapI(i - 1)]), [xc, zc] = pt(i + 1, RADIUS[wrapI(i + 1)]);
      wi.push(BED.map((q, j) => (k & 1 && j >= WIDE ? wat.vert((xb + xc) / 2 * (1 - q), 0, (zb + zc) / 2 * (1 - q)) : wat.vert(xa * (1 - q), 0, za * (1 - q)))));
      ri.push([0, 2, 4].map((j) => { const [x, z] = pt(i, RADIUS[i] + LAND[j]); return refl.vert(x, LH[i][j] * M, z); }));
    }
    const mid = [0, bedU.vert(0, MIDDLE * M, 0), wat.vert(0, 0, 0)];
    for (let k = 0; k < per; k++) {
      const i = wrapI(s * per + k), n = wrapI(i + 1), dn = Math.min(dune(i), dune(n));
      const wood = i >= 19 && i < 28, reedy = wood || (i >= 43 && i < 51), glade = YARD(i) && YARD(n);
      const L = (q, j) => {                                       // baked light per corner: dark under the trees
        let v = [96, 122, 132, 126, 104, 84, 84, 84, 84][j] + jit[q][j] * 1.2;
        if (YARD(q) && j > 2) v = [0, 0, 0, 128, 130, 126, 100, 84, 84][j] + jit[q][j] * 0.8;
        if (dune(q) > 0.5) v = OPEN(q) ? [92, 116, 122, 114, 126, 116, 122, 104, 118][j] + jit[q][j] * 1.3 : [92, 116, 120, 96, 92, 112, 122, 104, 118][j] + jit[q][j];
        return grey(v);
      };
      for (let j = 0; j < LAND.length - 1; j++) {
        const at = [idx[k + 1][j + 1], idx[k][j + 1], idx[k + 1][j], idx[k][j]], open = wet(i) || (dn > 0.99 && j === LAND.length - 2);
        // Open water beyond the shoreline. Coloured by the sky, once per frame.
        if (open) { const p = [[n, j + 1], [i, j + 1], [n, j], [i, j]].map(([q, r]) => sea.vert(...[0, 1, 2].map((c) => land.v[(q === n ? idx[k + 1] : idx[k])[r] * 3 + c]))); sea.face(p, { c: [j, j, j, j], lod: true }); continue; }
        if (WALLAT[i] && WALLAT[n] && LAND[j] >= Math.max(WALLAT[i], WALLAT[n]) && dn < 0.5) continue;          // all of it behind the wall of forest
        let tex = [reedy ? TEX.bed : TEX.sand, reedy ? TEX.path : TEX.sand, TEX.meadow, TEX.meadow, glade ? TEX.meadow : TEX.floor, TEX.floor, TEX.floor, TEX.floor][j];
        if (dn > 0.5) tex = OPEN(i) ? TEX.sand : [TEX.sand, TEX.sand, TEX.meadow, TEX.floor, TEX.meadow, TEX.sand, TEX.sand, TEX.sand][j]; else if (dn > 0) tex = [TEX.sand, TEX.sand, TEX.meadow, TEX.floor, TEX.floor, TEX.meadow, TEX.sand, TEX.sand][j];
        // The ragged border between grass and sand: at the lake, and on the back of the dunes.
        let turn = tex === TEX.path ? rng.int(2) : rng.int(8);
        if (tex === TEX.meadow && !reedy && j === 2) { tex = TEX.edge; turn &= 1; } else if (tex === TEX.meadow && dn > 0 && j === 4) { tex = TEX.edge; turn = 2 | (turn & 1); }
        const uv = flipUV(uvRect(tex), turn);
        // Seen from the lake: far corners on top.
        land.face(at, { tex, uv, lod: true, c: [L(n, j + 1), L(i, j + 1), L(n, j), L(i, j)] });
      }
      // The wedges narrow towards the middle. Cut 8 x 8 there, they would fill the packet buffer.
      const cuts = (j) => (RADIUS[i] * (1 - BED[j]) * TWO_PI / SPOKES < 1.6 ? 2 : 3);
      const above = (q, j) => { const d = BD[q][j]; return rgb(clamp8(112 - d * 27 + jit[q][j]), clamp8(116 - d * 25 + jit[q][j]), clamp8(108 - d * 22.5)); };       // nothing left to see of it at 4.8 m
      const below = (q, j) => { const d = BD[q][j], v = (172 - d * 9 + jit[q][j] * 1.2) * (1 - 0.34 * dune(q)); return rgb(clamp8(v), clamp8(v), clamp8(v)); };
      for (let j = 0; j < BED.length - 1; j++) {
        const tex = dn > 0.5 && j < 3 ? TEX.sand : TEX.bed, uv = flipUV(uvRect(TEX.bedadd), rng.int(8)), uvU = tex === TEX.bed ? uv : uvRect(tex);
        const q = [[i, j], [n, j], [i, j + 1], [n, j + 1]];
        // Black added to the picture changes nothing but takes as long to fill, so the deep parts are left out.
        const lit = [q[1], q[0], q[3], q[2]].map((p) => above(...p));
        if (lit.some((v) => v)) bed.face([bi[k][j], bi[k + 1][j], bi[k][j + 1], bi[k + 1][j + 1]].map((v, z, a) => a[[1, 0, 3, 2][z]]), { tex: TEX.bedadd, semi: 2, uv, c: lit });
        bedU.face([bu[k + 1][j], bu[k][j], bu[k + 1][j + 1], bu[k][j + 1]], { tex, uv: uvU, lod: true, cuts: cuts(j), c: [q[1], q[0], q[3], q[2]].map((p) => below(...p)) });
        if (j < WIDE) wat.face([wi[k + 1][j], wi[k][j], wi[k + 1][j + 1], wi[k][j + 1]], { tex: TEX.water, cuts: cuts(j) }); else if (!(k & 1)) wat.face([wi[k + 2][j], wi[k][j], wi[k + 2][j + 1], wi[k][j + 1]], { tex: TEX.water, cuts: 2 });
      }
      const e = BED.length - 1, uv = uvRect(TEX.bed), eb = grey(130);
      bedU.face([bu[k + 1][e], bu[k][e], mid[1]], { tex: TEX.bed, uv, lod: true, cuts: cuts(e), c: [below(n, e), below(i, e), eb] });
      if (!(k & 1)) wat.face([wi[k + 2][e], wi[k][e], mid[2]], { tex: TEX.water, cuts: 2 });
      // The far bank upside down, untextured: all a reflection needs.
      const dark = reedy ? rgb(54, 52, 36) : rgb(94, 86, 68), mossy = OPEN(i) ? rgb(82, 76, 58) : rgb(56, 54, 38);
      refl.face([ri[k][0], ri[k + 1][0], ri[k][1], ri[k + 1][1]], { c: [dark, dark, dark, dark], both: true });
      refl.face([ri[k][1], ri[k + 1][1], ri[k][2], ri[k + 1][2]], { c: [dark, dark, mossy, mossy], both: true });
    }
    const trees = new Builder(), down = new Builder(), foot = rgb(74, 74, 74), crown = rgb(126, 126, 126);
    for (let k = 0; k < per; k++) {
      const i = wrapI(s * per + k), n = wrapI(i + 1); if (!WALLAT[i] || !WALLAT[n]) continue;
      const P = [i, n].map((q) => { const [x, z] = pt(q, RADIUS[q] + WALLAT[q]); return [x, z, ground(x / M, z / M) - 0.2, (9.6 + jit[q][8] * 0.09) * ([12, 20, 61].includes(q) ? 0.42 : q === 60 || q === 13 ? 0.78 : 1)]; }), uv = uvRect(TEX.wood, (i & 3) * 64, 0, 64, TEX.wood.h);
      const c = (b, y, up) => [P[b][0], (up ? -1 : 1) * (P[b][2] + (y ? P[b][3] : 0)) * M, P[b][1]];
      trees.quad(c(1, 1, true), c(0, 1, true), c(1, 0, true), c(0, 0, true), { tex: TEX.wood, uv, both: true, cuts: 2, c: [crown, crown, foot, foot] });
      down.quad(c(1, 1, false), c(0, 1, false), c(1, 0, false), c(0, 0, false), { tex: TEX.wood, uv, both: true, cuts: 1, c: [crown, crown, foot, foot] });
    }
    WOODMESH.push(trees.done()); WOODREFL.push(down.done()); LANDMESH.push(land.done()); SEAMESH.push(sea.done()); BEDMESH.push(bed.done()); BEDMESH_U.push(bedU.done()); SHOREREFL.push(refl.done()); WATERMESH.push(wat.done());
  }
}
// The middle of each slice's forest wall, for its reflection, and the sea's edge along the beach.
export const WOODFOOT = Array.from({ length: SLICES }, (_, s) => { const i = [2, 1, 3, 0].map((k) => s * 4 + k).find((q) => WALLAT[q] && WALLAT[wrapI(q + 1)]); if (i === undefined) return null; const [x, z] = pt(i, RADIUS[i] + WALLAT[i]); return { x, z, y: -ground(x / M, z / M) * M, h: 9.6 * M }; });
// Three points on each slice's bank, to tell whether its reflection can be seen at all.
export const BANKFOOT = Array.from({ length: SLICES }, (_, s) => [0, 2, 4].map((k) => { const i = wrapI(s * 4 + k), [x, z] = pt(i, RADIUS[i] + 2); return { x, z, y: 0, h: 0.8 * M }; }));
export const BEACH = Array.from({ length: SPOKES }, (_, i) => i).filter((i) => Math.min(dune(i), dune(i + 1)) > 0.99 && !wet(i)).map((i) => ({ i, s: i >> 2, p: [i, wrapI(i + 1)].map((q) => { const [x, z] = pt(q, RADIUS[q] + LAND[7]), r = Math.hypot(x, z); return [x, z, x / r, z / r]; }) }));
// A bounding circle per slice, for the only visibility test the terrain needs.
export const SLICE_DIR = Array.from({ length: SLICES }, (_, s) => { const a = ((s + 0.5) / SLICES) * TWO_PI; return [Math.cos(a), Math.sin(a)]; });

// --- Buildings and props -------------------------------------------------------------------
// The wreck on the bottom has the same mesh as the boat by the jetty.
export let BOAT = null, AFLOAT = null, BILGE = null, sinkTo = null, fillTo = null;
export const OAR = [];
export const STAKES = [];
export let TRAP = null;
export const KEEP = { x: HOME - 31.55, z: JETTY.z1 + 0.7 };       // the middle of the keep box
export const BENCHES = [];         // { x, z, yaw }: where she sits, and which way she looks
export const PROPS = [];           // { model, x, y, z, ry, r (cull radius, units), sub }
const prop = (name, model, x, y, z, ry = 0, sub = 0) => { const p = { name, model, x: Math.round(x * M), y: Math.round(-y * M), z: Math.round(z * M), ry, sub }; PROPS.push(p); return p; };
{
  // Jetty: planks in short sections, so each sorts and warps on its own.
  for (let x = JETTY.x0; x < JETTY.x1 - 0.1; x += 2.17) {
    const b = new Builder(), top = JETTY.h, x1 = Math.min(JETTY.x1, x + 2.17);
    b.box(0, top - 0.12, JETTY.z0, x1 - x, top, JETTY.z1, TEX.plank, { skip: (x > JETTY.x0 ? 'l' : '') + (x1 < JETTY.x1 ? 'r' : '') });
    if (x > JETTY.x0 + 2.5) for (const z of [JETTY.z0 + 0.1, JETTY.z1 - 0.3]) b.box(0.9, -0.05, z, 1.1, top - 0.1, z + 0.2, TEX.bark, { shade: [120, 90, 74, 60], skip: 't' });
    prop('jetty', b.done(), x, 0, 0, 0, 1).bias = 6;
  }
  for (const z of [JETTY.z1, -JETTY.tz]) {
    const b = new Builder();
    b.box(0, JETTY.h - 0.12, 0, JETTY.x1 - JETTY.tx0, JETTY.h, JETTY.tz - JETTY.z1, TEX.plank, { skip: z > 0 ? 'f' : 'b' });
    b.box(0.9, -0.05, 0.6, 1.1, JETTY.h - 0.1, 0.8, TEX.bark, { skip: 't' });
    prop('jetty', b.done(), JETTY.tx0, 0, z, 0, 1).bias = 6;
  }
  for (const B of BRIDGES) {
    const n = Math.round(B.len / 2.1), L = B.len / n, ry = Math.round(Math.atan2(-B.uz, B.ux) * 2048 / Math.PI) & 4095;
    for (let k = 0; k < n; k++) {
      const b = new Builder(), x = B.a[0] + B.ux * k * L, z = B.a[1] + B.uz * k * L;
      b.box(0, B.h - 0.1, -B.half, L, B.h, B.half, TEX.plank, { skip: (k ? 'l' : '') + (k < n - 1 ? 'r' : '') });
      if (k) for (const q of [-B.half + 0.05, B.half - 0.2]) b.box(-0.08, -0.3, q, 0.08, B.h + (q > 0 ? 0.85 : -0.1), q + 0.15, TEX.plank, { shade: [112, 86, 72, 56] });
      if (k && k < n - 1) b.box(0, B.h + 0.72, B.half - 0.15, L, B.h + 0.8, B.half - 0.08, null, { col: rgb(150, 138, 120) });   // a rail on one side
      prop('bridge', b.done(), x, 0, z, ry, 1).bias = 6;
    }
  }
  const lamp = new Builder();
  lamp.box(-0.06, 0, -0.06, 0.06, 1.7, 0.06, TEX.bark); lamp.box(-0.12, 1.7, -0.12, 0.12, 2, 0.12, null, { col: rgb(230, 200, 120), shade: [160, 128, 128, 60] });
  lamp.box(-0.16, 2, -0.16, 0.16, 2.06, 0.16, null, { col: rgb(40, 40, 44) });
  prop('lamp', lamp.done(), JETTY.tx0 + 0.2, JETTY.h, JETTY.tz - 0.25);

  // The house: whitewash between dark timbers, red boards in the gable, a roof of
  // reed from the lake. Nothing lies on top of
  // anything else, because without a depth buffer a door on a wall flickers. The
  // walls are cut into a grid, and the door and the windows are cells of it.
  const c = new Builder(), W = CABIN.w / 2, D = CABIN.d / 2, H = CABIN.h, P = TEX.parts, red = TEX.redwall, timber = TEX.timber, RISE = CABIN.rise, EDGE = 0.14, ROWS = [-0.05, 1, 1.95, H + 0.04];
  const wall = (ax, az, bx, bz, light, cuts, holes = []) => {     // corners from left to right, seen from outside
    const len = Math.abs(bx - ax) + Math.abs(bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, k = (y) => light * (0.7 + 0.2 * Math.max(0, y) / H);
    const cols = [0, EDGE, ...cuts, len - EDGE, len], at = (s, y) => [(ax + dx * s) * M, -y * M, (az + dz * s) * M];
    for (let i = 0; i + 1 < cols.length; i++) for (let r = 0; r + 1 < ROWS.length; r++) {
      const s0 = cols[i], s1 = cols[i + 1], y0 = ROWS[r], y1 = ROWS[r + 1], tone = [grey(k(y1)), grey(k(y1)), grey(k(y0)), grey(k(y0))];
      const h = holes.find((q) => s0 >= q.s0 - 0.01 && s1 <= q.s1 + 0.01 && r >= q.r0 && r <= q.r1), o = { c: tone };
      if (h) {                                                     // this cell shows its part of a door or a window
        const [u, v, w, t] = h.uv, U = (q) => Math.round((q - h.s0) / (h.s1 - h.s0) * w), V = (q) => Math.round((ROWS[h.r1 + 1] - q) / (ROWS[h.r1 + 1] - ROWS[h.r0]) * t);
        o.tex = P; o.uv = uvRect(P, u + U(s0), v + V(y1), U(s1) - U(s0), V(y0) - V(y1)); o.c = [N, N, N, N];
      } else if (i === 0 || i === cols.length - 2) o.c = tone.map((q) => mulRgb(q, rgb(74, 60, 50))); else {
        const T = 2.5, tile = Math.floor((s0 + 0.01) / T) * T, U = (q) => Math.round((q - tile) / T * 64), V = (q) => Math.round((H - Math.max(0, q)) / H * 64);
        o.tex = timber; o.uv = uvRect(timber, U(s0), V(y1), Math.max(1, U(s1) - U(s0)), V(y0) - V(y1));
      }
      c.quad(at(s0, y1), at(s1, y1), at(s0, y0), at(s1, y0), o);
    }
  };
  const pane = [0, 0, 32, 32];
  wall(W, -D, W, D, 158, [0.55, 1.5, 1.95, 2.5, 3.05, 3.5, 4.45], [{ s0: 1.95, s1: 3.05, r0: 0, r1: 1, uv: [32, 0, 32, 64] }, { s0: 0.55, s1: 1.5, r0: 1, r1: 1, uv: pane }, { s0: 3.5, s1: 4.45, r0: 1, r1: 1, uv: pane }]);
  wall(-W, D, -W, -D, 100, [2.5]); wall(W, D, -W, D, 108, [2.5, 5]);
  wall(-W, -D, W, -D, 136, [2.5, 3, 4, 5], [{ s0: 3, s1: 4, r0: 1, r1: 1, uv: pane }]);
  const ov = 0.45, slope = RISE / D, uvR = uvRect(red), roofAt = (z) => H + RISE - Math.abs(z) * slope;
  // The top of the roof is seen only from above. The part that sticks out past the
  // walls is made of pieces of its own, painted after them and visible from below.
  const xs = [-W - ov, -W, -W / 3, W / 3, W, W + ov], zs = [0, D * 0.5, D, D + ov];
  for (const s of [1, -1]) {
    const g = [[s * W * M, -(H + RISE) * M, 0], [s * W * M, -H * M, s * -D * M], [s * W * M, -H * M, s * D * M]];
    c.face([c.vert(...g[0]), c.vert(...g[2]), c.vert(...g[1])], { tex: red, uv: [uvR[0] + 32, uvR[1], uvR[6], uvR[7], uvR[4], uvR[5]], c: [grey(130), grey(110), grey(110)], lift: -2 });
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
      const X0 = xs[i] * -s, X1 = xs[i + 1] * -s, z0 = zs[j] * s, z1 = zs[j + 1] * s, out = i === 0 || i === xs.length - 2 || j === zs.length - 2;
      const w = i === 0 || i === xs.length - 2 ? 12 : 64, h = j === zs.length - 2 ? 16 : 48, a = grey(150 - j * 14), b = grey(136 - j * 14);
      c.quad([X0 * M, -roofAt(z0) * M, z0 * M], [X1 * M, -roofAt(z0) * M, z0 * M], [X0 * M, -roofAt(z1) * M, z1 * M], [X1 * M, -roofAt(z1) * M, z1 * M], { tex: TEX.roof, uv: uvRect(TEX.roof, 0, 0, w, h), c: [a, a, b, b], both: out, lift: out ? 5 : 0 });
    }
  }
  // The chimney ends where it meets the roof; painted after that side of it.
  const cy = -(H + RISE + 0.8) * M, cw = [-1.7, -1.05], cd = [-0.95, -0.35], y = (z) => -roofAt(z) * M, brick = (k) => ({ c: [grey(k * 1.6), grey(k * 1.6), grey(k * 1.4), grey(k * 1.4)], lift: 5 });
  c.quad([cw[0] * M, cy, cd[0] * M], [cw[1] * M, cy, cd[0] * M], [cw[0] * M, y(cd[0]), cd[0] * M], [cw[1] * M, y(cd[0]), cd[0] * M], brick(118));
  c.quad([cw[1] * M, cy, cd[1] * M], [cw[0] * M, cy, cd[1] * M], [cw[1] * M, y(cd[1]), cd[1] * M], [cw[0] * M, y(cd[1]), cd[1] * M], brick(92));
  c.quad([cw[1] * M, cy, cd[0] * M], [cw[1] * M, cy, cd[1] * M], [cw[1] * M, y(cd[0]), cd[0] * M], [cw[1] * M, y(cd[1]), cd[1] * M], brick(128));
  c.quad([cw[0] * M, cy, cd[1] * M], [cw[0] * M, cy, cd[0] * M], [cw[0] * M, y(cd[1]), cd[1] * M], [cw[0] * M, y(cd[0]), cd[0] * M], brick(84));
  c.box(W, -0.05, -0.8, W + 0.8, 0.14, 0.8, TEX.plank, { lift: 3 });
  prop('cabin', c.done(), CABIN.x, ground(CABIN.x + 3, CABIN.z), CABIN.z, 0, 1);

  // A summer cottage: tarred boards, white window frames, a flat gable towards the lake (local -x).
  const hut = new Builder(), hw = 2.4, hd = 1.9, hh = 2.1, hr = 0.95, tar = (k) => rgb(k * 0.62 | 0, k * 0.5 | 0, k * 0.42 | 0);
  const boards = (a, b, light, win) => {
    const S = [0, 0.36, 0.64, 1], R = [-0.1, 0.9, 1.7, hh], at = (s, y) => [(a[0] + (b[0] - a[0]) * s) * M, -y * M, (a[1] + (b[1] - a[1]) * s) * M];
    for (let i = 0; i < 3; i++) for (let r = 0; r < 3; r++) { const w = win && i === 1 && r === 1; hut.quad(at(S[i], R[r + 1]), at(S[i + 1], R[r + 1]), at(S[i], R[r]), at(S[i + 1], R[r]), w ? { tex: P, uv: uvRect(P, ...pane) } : { tex: TEX.plank, uv: uvRect(TEX.plank, 0, 0, 40, 32), c: [tar(light), tar(light), tar(light * 0.75), tar(light * 0.75)] }); }
  };
  boards([-hw, hd], [-hw, -hd], 150, true); boards([hw, -hd], [hw, hd], 110, false); boards([-hw, -hd], [hw, -hd], 126, true); boards([hw, hd], [-hw, hd], 100, false);
  for (const s of [-1, 1]) {
    hut.face([hut.vert(s * hw * M, -(hh + hr) * M, 0), hut.vert(s * hw * M, -hh * M, s * hd * M), hut.vert(s * hw * M, -hh * M, -s * hd * M)], { c: [tar(110), tar(90), tar(90)], both: true });
    const e = hw + 0.35, zz = (hd + 0.35) * s, y = -(hh - 0.17) * M; hut.quad([-e * s * M, -(hh + hr) * M, 0], [e * s * M, -(hh + hr) * M, 0], [-e * s * M, y, zz * M], [e * s * M, y, zz * M], { tex: TEX.roof, both: true, uv: uvRect(TEX.roof), c: [rgb(84, 84, 86), rgb(84, 84, 86), rgb(70, 70, 74), rgb(70, 70, 74)], lift: 5 });
  }
  const cottage = hut.done();
  for (const h of HUTS) prop('hut', cottage, h.x, ground(h.x, h.z) - 0.05, h.z, Math.round(-h.a * 2048 / Math.PI) & 4095, 1);

  // Wood pile, bench, chopping block.
  const pile = new Builder();
  pile.box(0, -0.1, 0, 0.8, 1.1, 2.6, TEX.logs, { skip: 't', cut: 0.6, shade: [140, 126, 112, 60] }); pile.box(-0.12, 1.1, -0.12, 0.92, 1.18, 2.72, TEX.plank, { cut: 0.55, uv: [0, 0, 32, 32], lift: 1 });
  prop('wood pile', pile.done(), HOME - 48, ground(HOME - 48, 9), 9, 0);
  const bench = new Builder();
  bench.box(-0.2, 0.38, -0.8, 0.2, 0.46, 0.8, TEX.plank, { cut: 0.8, lift: 1 }); for (const z of [-0.7, 0.55]) bench.box(-0.15, -0.12, z, 0.15, 0.38, z + 0.15, TEX.plank, { skip: 't' });
  // One by the house, and one between every two places to fish. They all face the lake.
  const plank = bench.done(), seat = (x, z, ry) => { const a = ry * Math.PI / 2048; prop('bench', plank, x, ground(x, z), z, ry); BENCHES.push({ x, z, yaw: Math.round(Math.atan2(Math.cos(a), -Math.sin(a)) * 2048 / Math.PI) & 4095 }); };
  seat(HOME - 42.5, 3.4, 200);
  for (const [i, d] of [[13, 4.2], [21, 4.2], [27, 4.2], [41, 4.2], [48, 4.2]]) { const a = (i / SPOKES) * TWO_PI, r = RADIUS[i] + d; seat(Math.cos(a) * r, Math.sin(a) * r, Math.round(2048 - a * 2048 / Math.PI) & 4095); }

  // Stakes for the eel nets, out into the deep water at the mouth.
  for (let k = 0; k < 6; k++) {
    const a = (4.6 / SPOKES) * TWO_PI, r = RADIUS[5] - 1.6 - k * 1.7, x = Math.cos(a) * r, z = Math.sin(a) * r, b = new Builder(), top = 1.05 + (k * 7 % 5) * 0.09;
    b.box(-0.07, -depthAt(x, z), -0.07, 0.07, top, 0.07, TEX.plank, { shade: [128, 96, 80, 56] });
    STAKES.push(Object.assign(prop('stake', b.done(), x, 0, z, k * 300), { lean: (k * 5 % 7 - 3) * 14 }));
  }

  // His eel trap: a bag of net on hoops that get smaller, with a wall of net along the stakes to
  // lead the eels into it. It dries on the bank until it is set. `wx, wz` is its mouth in the water.
  {
    const a = (4.6 / SPOKES) * TWO_PI, ca = Math.cos(a), sa = Math.sin(a), at = (r) => [ca * r, sa * r], R0 = 60 - shoreDist(ca * 60, sa * 60), ry = Math.round(-a * 2048 / Math.PI) & 4095;
    const OUTWARD = (7.6 / SPOKES) * TWO_PI;       // the way out to the sea
    const bag = new Builder(), hoops = [[0, 0.6], [0.8, 0.52], [1.55, 0.38], [2.2, 0.2]], net = TEX.net;
    for (let k = 0; k + 1 < hoops.length; k++) for (let q = 0; q < 6; q++) {
      const P = ([x, r], j) => { const t = (j / 6) * TWO_PI + 0.3; return [x * M, -Math.cos(t) * r * M, Math.sin(t) * r * M]; }, l = [150, 128, 96, 84, 104, 138][q];
      bag.quad(P(hoops[k], q), P(hoops[k + 1], q), P(hoops[k], q + 1), P(hoops[k + 1], q + 1), { tex: net, uv: uvRect(net, 0, 0, 32, 32), c: [grey(l), grey(l * 0.9), grey(l), grey(l * 0.9)], both: true, open: true });
    }
    const s = at(R0 + 1.3), w = at(R0 - 2.3), dry = [ca * (R0 + 2.7) + sa * 2.6, sa * (R0 + 2.7) - ca * 2.6];
    TRAP = { bag: bag.done(), ry, x: s[0], z: s[1], wx: w[0], wz: w[1], out: Math.round(Math.atan2(Math.cos(OUTWARD) * (RADIUS[8] + 4) - w[0], Math.sin(OUTWARD) * (RADIUS[8] + 4) - w[1]) * 2048 / Math.PI) & 4095, dry: { x: dry[0], y: ground(...dry) + 0.5, z: dry[1], ry: (ry + 1100) & 4095 }, walls: [], deep: [] };
    for (let k = 0; k + 1 < STAKES.length; k++) {
      const p = STAKES[k], q = STAKES[k + 1], dx = q.x - p.x, dz = q.z - p.z, top = new Builder(), low = new Builder(), Y = [0, 1.1 * M, 2.2 * M];
      top.quad([0, -0.26 * M, 0], [dx, -0.26 * M, dz], [0, 0, 0], [dx, 0, dz], { tex: net, uv: uvRect(net, 32, 0, 32, 12), both: true, open: true });
      for (let j = 0; j < 2; j++) for (let h = 0; h < 2; h++) low.quad([dx * h / 2, Y[j], dz * h / 2], [dx * (h + 1) / 2, Y[j], dz * (h + 1) / 2], [dx * h / 2, Y[j + 1], dz * h / 2], [dx * (h + 1) / 2, Y[j + 1], dz * (h + 1) / 2], { tex: net, uv: uvRect(net, 32, 8, 32, 24), both: true, open: true });
      TRAP.walls.push({ x: p.x, z: p.z, model: top.done() }); TRAP.deep.push({ x: p.x, z: p.z, model: low.done() });
    }
  }
  // The keep box, where a live eel waits: planks with holes, afloat beside the jetty.
  const keep = new Builder(); keep.box(0, -0.1, 0, 1.3, 0.16, 0.7, TEX.plank, { shade: [128, 100, 80, 60] }); keep.box(0.45, 0.16, 0.18, 0.85, 0.2, 0.52, null, { col: rgb(74, 60, 46), lift: 3 });
  prop('keep box', keep.done(), KEEP.x - 0.65, 0, KEEP.z - 0.35, 60);

  // The rowing boat: tarred outside, bare wood inside, bow towards +X. For each rib: metres along the
  // boat, half the width and the height at the edge, and the same for the bottom. `lift` puts the
  // inside behind whoever is in it.
  const boat = new Builder(), ribs = [[-1.9, 0.5, 0.5, 0.3, 0.12], [-0.95, 0.62, 0.46, 0.38, 0.03], [0, 0.64, 0.45, 0.4, 0], [0.95, 0.54, 0.48, 0.28, 0.04], [1.6, 0.32, 0.54, 0.12, 0.13], [2.08, 0.03, 0.62, 0.02, 0.32]];
  const tarred = rgb(104, 76, 56), low = rgb(58, 44, 36), bare = rgb(150, 122, 92), wet0 = rgb(84, 70, 56), edge = rgb(206, 190, 160), plankUV = uvRect(TEX.plank, 0, 0, 64, 32);
  const pq = (x, y, z) => [x * M, -y * M, z * M], cuts = [], outer = () => cuts.push(boat.faces.length - 1);
  for (let i = 0; i + 1 < ribs.length; i++) {
    const [x0, w0, t0, b0, k0] = ribs[i], [x1, w1, t1, b1, k1] = ribs[i + 1];
    for (const s of [1, -1]) {
      const a = pq(x0, t0, s * w0), b = pq(x1, t1, s * w1), c = pq(x0, k0, s * b0), d = pq(x1, k1, s * b1), e = pq(x0, t0 + 0.02, s * Math.max(0, w0 - 0.06)), f = pq(x1, t1 + 0.02, s * Math.max(0, w1 - 0.06));
      const out = { tex: TEX.plank, uv: plankUV, c: [tarred, tarred, low, low] }, inn = { tex: TEX.plank, uv: plankUV, c: [bare, bare, wet0, wet0], lift: -4 }, rim = { c: [edge, edge, edge, edge], lift: 1, both: true };
if (s > 0) { boat.quad(b, a, d, c, out); outer(); boat.quad(a, b, c, d, inn); } else { boat.quad(a, b, c, d, out); outer(); boat.quad(b, a, d, c, inn); }
      boat.quad(a, b, e, f, rim);
    }
    boat.quad(pq(x0, k0 + 0.03, b0), pq(x1, k1 + 0.03, b1), pq(x0, k0 + 0.03, -b0), pq(x1, k1 + 0.03, -b1), { tex: TEX.plank, uv: plankUV, c: [wet0, wet0, wet0, wet0], lift: -7 });
    boat.quad(pq(x0, k0, -b0), pq(x1, k1, -b1), pq(x0, k0, b0), pq(x1, k1, b1), { c: [low, low, low, low], lift: -8 });      // the underside, for the fish
  }
  boat.quad(pq(-1.9, 0.5, 0.5), pq(-1.9, 0.5, -0.5), pq(-1.9, 0.12, 0.3), pq(-1.9, 0.12, -0.3), { tex: TEX.plank, uv: plankUV, c: [tarred, tarred, low, low], both: true }); outer();
  for (const [x, w, y] of [[-1.6, 0.5, 0.36], [0.32, 0.58, 0.34], [1.3, 0.38, 0.42]]) boat.box(x, y - 0.05, -w, x + 0.28, y, w, TEX.plank, { shade: [150, 100, 96, 60] });
  BOAT = boat.done();
  // As it is drawn from above: the outside is cut off at the waterline, which climbs as the boat fills.
  // The water is painted before it, so without the cut the whole side would show.
  AFLOAT = { v: new Int16Array(BOAT.v), faces: BOAT.faces.map((f, k) => (cuts.includes(k) ? { ...f, uv: f.uv.slice() } : f)) };
  sinkTo = (line) => {
    const v = BOAT.v, w = AFLOAT.v;
    for (const k of cuts) {
      const F = BOAT.faces[k];
      for (const [a, b, q] of [[F.i[0], F.i[2], 5], [F.i[1], F.i[3], 7]]) {
        const T = -v[a * 3 + 1] / M, K = -v[b * 3 + 1] / M, part = Math.max(0, Math.min(1, (T - line) / (T - K)));
        for (let n = 0; n < 3; n++) w[b * 3 + n] = Math.round(v[a * 3 + n] + (v[b * 3 + n] - v[a * 3 + n]) * part);
        AFLOAT.faces[k].uv[q] = Math.round(F.uv[q === 5 ? 1 : 3] + (F.uv[q] - F.uv[q === 5 ? 1 : 3]) * part);
      }
    }
  };
  // What has leaked in: a sheet of water in small pieces, so that those in front of her boots cover them.
  // `fillTo` spreads it as wide as the boat is at that height.
  const bilge = new Builder(), rows = 14, at = (x) => { let i = 0; while (i < ribs.length - 2 && ribs[i + 1][0] < x) i++; const t = (x - ribs[i][0]) / (ribs[i + 1][0] - ribs[i][0]); return ribs[i].map((q, n) => q + (ribs[i + 1][n] - q) * t); };
  for (let i = 0; i <= rows; i++) for (let k = 0; k < 3; k++) bilge.vert(0, 0, 0);
  for (let i = 0; i < rows; i++) for (let k = 0; k < 2; k++) { const q = [i * 3 + k + 1, i * 3 + k + 4, i * 3 + k, i * 3 + k + 3]; bilge.face(q, { c: q.map((n) => ((n % 3 === 1) !== ((n / 3 | 0) % 3 === 1) ? rgb(74, 100, 110) : rgb(48, 68, 76))), semi: 1, both: true, lift: -2 }); }
  BILGE = bilge.done();
  fillTo = (h) => {
    for (let i = 0; i <= rows; i++) {
      const x = -1.86 + (3.9 * i) / rows, [, w, t, b, k] = at(x), wide = h < k + 0.03 ? 0 : b + (w - 0.03 - b) * Math.min(1, (h - k) / (t - k));
      for (let n = 0; n < 3; n++) { const p = (i * 3 + n) * 3; BILGE.v[p] = x * M; BILGE.v[p + 1] = -h * M; BILGE.v[p + 2] = (n - 1) * wide * M; }
    }
  };
  // An oar in three pieces, each 1 m long and along +Z: they are drawn as long as they have to be, so that
  // they can be cut where the oar meets the water.
  const shaft = new Builder(), blade = new Builder();
  shaft.box(-0.02, -0.02, 0, 0.02, 0.02, 1, null, { col: rgb(186, 152, 104) });
  blade.quad(pq(0, 0.07, 0), pq(0, 0.078, 1), pq(0, -0.07, 0), pq(0, -0.078, 1), { c: [rgb(196, 164, 118), rgb(214, 204, 184), rgb(170, 138, 96), rgb(194, 184, 164)], both: true });
  OAR.push(shaft.done(), blade.done());

  // Boulders: a lumpy eight-sided pebble, reused at every size.
  const rock = new Builder(), ring = [];
  for (const [y, r] of [[0.1, 0.9], [-0.45, 1], [-0.85, 0.55]]) ring.push(Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * TWO_PI, q = r * seeded.range(0.82, 1.15); return rock.vert(Math.cos(a) * q * M, y * M * seeded.range(0.9, 1.1), Math.sin(a) * q * M); }));
  const tip = rock.vert(0.1 * M, -1.02 * M, 0), ruv = uvRect(TEX.rock, 0, 0, 64, 64);
  for (let i = 0; i < 6; i++) {
    const n = (i + 1) % 6, k = [118, 96, 84, 92, 122, 138][i];
    for (let j = 0; j < 2; j++) rock.face([ring[j + 1][n], ring[j + 1][i], ring[j][n], ring[j][i]], { tex: TEX.rock, uv: ruv, c: [grey(k + 24), grey(k + 24), grey(k * 0.7), grey(k * 0.7)] });
    rock.face([tip, ring[2][i], ring[2][n]].reverse(), { tex: TEX.rock, uv: ruv, c: [grey(150), grey(140), grey(150)] });
  }
  const R = rock.done(), rr = new Rng(99);
  const place = (i, d, s, under = false) => {
    const a = (i / SPOKES) * TWO_PI, r = RADIUS[wrapI(Math.floor(i))] + d, x = Math.cos(a) * r, z = Math.sin(a) * r;
    ROCKS.push({ model: R, x: (x * M) | 0, y: Math.round(-ground(x, z) * M), z: (z * M) | 0, ry: rr.int(4096), s: (s * 4096) | 0, under });
  };
  for (const [i, d, s] of [[13, -0.6, 0.6], [59, -0.5, 0.5], [52.2, 0.6, 0.6], [29, 0.9, 0.5], [35.4, 1, 0.45]]) place(i, d, s);
  for (let k = 0; k < 9; k++) place(rr.range(3, 12), -rr.range(2, 12), rr.range(0.5, 1.6), true);
  for (let k = 0; k < 9; k++) place(rr.range(14, 62), -rr.range(3, 16), rr.range(0.3, 0.7), true);
}
// Grandfather's old boat, on the bottom of the lake.
export const WRECK = { x: 6 * M, z: 3 * M, y: Math.round(depthAt(6, 3) * M) - 20 };
export const FLAGPOLE = { x: HOME - 43.5, z: -9.5 };
// The rowing boat, where it is tied up: beside the jetty, with the bow out.
export const MOORING = { x: HOME - 28.7, z: -3.4, yaw: 1120 };       // clear of the jetty's arm on the way to the middle
// Every half spoke along the shore and every metre of the jetty: how far a place is from the nearest
// one of them says whether a cast from land can reach it. The middle of the lake is 37 m away.
const CASTING = [];
for (let i = 0; i < SPOKES * 2; i++) { const a = (i / SPOKES) * Math.PI, r = (RADIUS[i >> 1] + RADIUS[wrapI((i + 1) >> 1)]) / 2 + 0.9; CASTING.push([Math.cos(a) * r, Math.sin(a) * r]); }
for (let x = JETTY.x0; x <= JETTY.x1; x++) CASTING.push([x, 0]); CASTING.push([JETTY.x1, JETTY.tz], [JETTY.x1, -JETTY.tz]);
export const offshore = (x, z) => { let d = 1e9; for (const [a, b] of CASTING) d = Math.min(d, (a - x) ** 2 + (b - z) ** 2); return Math.sqrt(d); };
export const HEART = { x: 1, z: 4 };                       // the farthest from land

export { rsin, rcos };

// --- What stands in the way ---------------------------------------------------------
// The footprint of every solid object, from its own corners: the middle, half the size along
// its own axes, and the way it is turned. `keep` is how near the middle of a person can come.
const footprint = (p, keep, low = 1.7) => {
  const v = p.model.v, k = p.s ? p.s / 4096 : 1; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < v.length; i += 3) if (-v[i + 1] * k < low * M) { x0 = Math.min(x0, v[i]); x1 = Math.max(x1, v[i]); z0 = Math.min(z0, v[i + 2]); z1 = Math.max(z1, v[i + 2]); }
  const a = p.ry * Math.PI / 2048, c = Math.cos(a), s = Math.sin(a), mx = (x0 + x1) / 2 * k, mz = (z0 + z1) / 2 * k;
  return { name: p.name || 'rock', x: (p.x + mx * c + mz * s) / M, z: (p.z + mz * c - mx * s) / M, w: (x1 - x0) / 2 * k / M, d: (z1 - z0) / 2 * k / M, c, s, keep };
};
const KEEPS = { 'wood pile': 0.45, bench: 0.32, lamp: 0.26, hut: 0.5 };
export const SOLIDS = [...PROPS.filter((p) => KEEPS[p.name]).map((p) => footprint(p, KEEPS[p.name])), ...ROCKS.filter((r) => !r.under).map((r) => footprint(r, 0.3))];
export const NETDRY = footprint({ name: 'trap', model: { v: TRAP.bag.v }, x: TRAP.dry.x * M, z: TRAP.dry.z * M, ry: TRAP.dry.ry }, 0.2);
// How deep a point is inside something solid, in metres. 0 when it is clear of everything.
export function inside(q, x, z, keep = q.keep) {
  const dx = x - q.x, dz = z - q.z; if (Math.abs(dx) + Math.abs(dz) > 8) return 0;
  const lx = dx * q.c - dz * q.s, lz = dx * q.s + dz * q.c;
  return Math.max(0, Math.min(q.w + keep - Math.abs(lx), q.d + keep - Math.abs(lz)));
}
export function solidAt(x, z, dry = false) { let d = dry ? inside(NETDRY, x, z) : 0; for (const q of SOLIDS) d = Math.max(d, inside(q, x, z)); return d; }
