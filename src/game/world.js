// Grimsjön: a small forest lake.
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
const LAND = [0, 1.5, 4, 7.5, 12, 19, 30, 48];            // metres outwards from the shore
const BED = [0, 0.045, 0.1, 0.17, 0.26, 0.38, 0.52, 0.7]; // fraction of the way to the middle
export const JETTY = { x0: -39, x1: -26, z0: -1.1, z1: 1.1, tx0: -27.2, tz: 2.6, h: 0.75 };
export const CABIN = { x: -51.5, z: 5.5, w: 7, d: 5, h: 2.7, door: [-47.4, 5.5] };
export const YARD = (i) => i >= 28 && i <= 36;

const wrapI = (i) => (i + SPOKES * 4) % SPOKES;
const bump = (i, c, w) => { let d = Math.abs(wrapI(i) - c); d = Math.min(d, SPOKES - d); return Math.max(0, 1 - (d / w) ** 2); };
const seeded = new Rng(1997);

// --- Shape ---------------------------------------------------------------------
export const RADIUS = [];
for (let i = 0; i < SPOKES; i++) {
  const a = (i / SPOKES) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
  RADIUS.push((36 * 27) / Math.sqrt((27 * c) ** 2 + (36 * s) ** 2) + 2.4 * Math.sin(2 * a + 0.7) * (1 - bump(i, 32, 6))
    + 2 * Math.sin(3 * a + 2.1) * (1 - bump(i, 32, 6)) + 1.1 * Math.sin(5 * a + 0.4));
}
export const cliff = (i) => Math.min(1, bump(i, 7.5, 5.5) * 1.6);
export const stream = (i) => bump(i, 55, 2);
const HN = Array.from({ length: SPOKES }, () => LAND.map(() => seeded.range(-1, 1)));

function landHeight(i, j) {
  if (j === 0) return 0;
  let h = [0, 0.35, 0.6, 0.95, 1.9, 4.2, 8.5, 14][j] + HN[i][j] * [0, 0.05, 0.05, 0.12, 0.35, 0.8, 1.6, 3][j];
  if (YARD(i)) h = [0, 0.4, 0.75, 0.98, 1, 1.02, 6, 13][j] + (j > 5 ? HN[i][j] : 0);
  const c = cliff(i);
  h += c * ([0, 2.9, 3.0, 2.9, 3.2, 3.5, 3, 2][j]);
  h -= stream(i) * (j < 5 ? h * 0.85 : 0.8);
  return h;
}
function bedDepth(i, j) {
  if (j === 0) return 0;
  const shallow = [0, 0.55, 1.15, 1.75, 2.5, 3.2, 3.8, 4.3][j], deep = [0, 3.6, 6, 7.8, 8.6, 8.2, 6.8, 5.4][j];
  const c = cliff(i);
  return shallow + (deep - shallow) * c + HN[i][j] * 0.12 * j;
}
const MIDDLE = 4.6;                                     // depth where all spokes meet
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
  const outer = s * sc >= 0, px = outer ? cx : SPX[i] * ii, pz = outer ? cz : SPZ[i] * ii, hp = outer ? h1 : h2;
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

export function onJetty(x, z) {
  const J = JETTY;
  return (x >= J.x0 && x <= J.x1 && z >= J.z0 && z <= J.z1) || (x >= J.tx0 && x <= J.x1 && z >= -J.tz && z <= J.tz);
}
export function floorAt(x, z) {
  const g = ground(x, z);
  return onJetty(x, z) ? Math.max(g, JETTY.h) : g;
}

// --- Trees and other things standing around ---------------------------------------
export const TREES = [];           // { t, x, y, z (units), w, h, mir, r, d }
export const REEDS = [], WEEDS = [], LILIES = [], ROCKS = [];
{
  const rng = new Rng(4711);
  const kinds = [['spruce', 5.2, 10.4], ['spruce', 4.4, 8.4], ['pine', 5.4, 11.5], ['birch', 4.8, 8.6]];
  for (let k = 0; k < 4200 && TREES.length < 330; k++) {
    const a = rng.f() * TWO_PI, i = Math.floor((a / TWO_PI) * SPOKES);
    const d = k < 1500 ? rng.range(6.8, 13) : rng.range(12, 34);
    if (YARD(i) && d < 24) continue;
    if (stream(i) > 0.2 && d < 30) continue;
    if (cliff(i) > 0.3 && d < 8.5) continue;
    const r = RADIUS[i] + (RADIUS[wrapI(i + 1)] - RADIUS[i]) * ((a / TWO_PI) * SPOKES - i) + d;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const gap = d < 13 ? 3.1 : 4.6;
    if (TREES.some((t) => (t.x / M - x) ** 2 + (t.z / M - z) ** 2 < gap * gap)) continue;
    const birchy = i > 38 && i < 52;
    const [t, w, h] = birchy && rng.f() < 0.7 ? kinds[3] : rng.f() < 0.06 ? kinds[3] : cliff(i) > 0.2 ? kinds[2] : kinds[rng.int(3)];
    const s = rng.range(0.8, 1.25);
    TREES.push({ t: TEX[t], x: (x * M) | 0, y: (-(ground(x, z) - 0.1) * M) | 0, z: (z * M) | 0, w: (w * s * M) | 0, h: (h * s * M) | 0, mir: rng.f() < 0.5, d, r: 0.45 });
  }
  const near = (x, z) => shoreDist(x, z);
  const stand = (t, x, z, w, h, r, sink = 0.05) => TREES.push({ t: TEX[t], x: (x * M) | 0, y: (-(ground(x, z) - sink) * M) | 0, z: (z * M) | 0, w: (w * M) | 0, h: (h * M) | 0, mir: rng.f() < 0.5, d: near(x, z), r });
  stand('dead', 5.2, 32.5, 4.2, 7.5, 0.4);
  stand('dead', 40.5, 19.5, 3.6, 6.6, 0.4);
  stand('birch', -44.6, -5.6, 5.2, 9.4, 0.4); stand('birch', -56, 1, 5, 9, 0.4); stand('spruce', -47.5, 13, 5.4, 11, 0.5);
  for (let k = 0; k < 90; k++) {                                  // undergrowth along the path
    const a = rng.f() * TWO_PI, i = Math.floor((a / TWO_PI) * SPOKES);
    if (YARD(i) || stream(i) > 0.1) continue;
    const r = RADIUS[i] + rng.range(5.2, 8.5), x = Math.cos(a) * r, z = Math.sin(a) * r;
    stand('fern', x, z, rng.range(1.2, 1.9), rng.range(0.8, 1.3), 0);
  }
  const water = (list, t, i0, i1, d0, d1, n, w, h) => {
    for (let k = 0; k < n; k++) {
      const fi = rng.range(i0, i1), a = (fi / SPOKES) * TWO_PI, i = wrapI(Math.floor(fi));
      const r = RADIUS[i] - rng.range(d0, d1), x = Math.cos(a) * r, z = Math.sin(a) * r;
      const s = rng.range(0.8, 1.25);
      list.push({ t: TEX[t], x: (x * M) | 0, z: (z * M) | 0, y: Math.round(depthAt(x, z) * M), w: (w * s * M) | 0, h: (h * s * M) | 0, mir: rng.f() < 0.5, ph: rng.int(4096) });
    }
  };
  water(REEDS, 'reeds', 19.5, 27, 0.4, 3.4, 40, 1.9, 1.7);
  water(REEDS, 'reeds', 44, 49, 0.3, 2.4, 18, 1.8, 1.6);
  water(LILIES, 'lily', 36.5, 43.5, 1.8, 7.5, 22, 1.7, 1.7);
  water(WEEDS, 'weed', 19, 28, 2.5, 8, 34, 1.3, 2.2);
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
  face(i, o = {}) { this.faces.push({ i, tex: o.tex || null, uv: o.uv || null, c: o.c || [N, N, N, N], semi: o.semi || 0, both: o.both || false, lod: o.lod || false, lift: o.lift || 0, cuts: o.cuts || 3 }); }
  // Corners in reading order as seen from the front.
  quad(a, b, c, d, o) { this.face([this.vert(...a), this.vert(...b), this.vert(...c), this.vert(...d)], o); }
  // Box from metres, with simple baked light per side: top, front pair, side pair, bottom.
  box(x0, y0, z0, x1, y1, z1, tex, o = {}) {
    const u = M, X0 = x0 * u, X1 = x1 * u, Y0 = -y1 * u, Y1 = -y0 * u, Z0 = z0 * u, Z1 = z1 * u;
    const g = (k) => { const c = Math.min(255, k); const m = (s) => Math.min(255, (((o.col >> s) & 255) * c) >> 7); return o.col ? rgb(m(0), m(8), m(16)) : rgb(c, c, c); };
    const sh = o.shade || [140, 112, 88, 60], uv = tex ? uvRect(tex, ...(o.uv || [])) : null;
    const f = (a, b, c, d, k, k2 = k) => this.quad(a, b, c, d, { tex, uv, c: [g(k), g(k), g(k2), g(k2)], lift: o.lift });
    f([X0, Y0, Z1], [X1, Y0, Z1], [X0, Y0, Z0], [X1, Y0, Z0], sh[0]);
    f([X0, Y0, Z0], [X1, Y0, Z0], [X0, Y1, Z0], [X1, Y1, Z0], sh[1], sh[1] * 0.75);
    f([X1, Y0, Z1], [X0, Y0, Z1], [X1, Y1, Z1], [X0, Y1, Z1], sh[1] * 0.85, sh[1] * 0.6);
    f([X1, Y0, Z0], [X1, Y0, Z1], [X1, Y1, Z0], [X1, Y1, Z1], sh[2] * 1.2, sh[2] * 0.85);
    f([X0, Y0, Z1], [X0, Y0, Z0], [X0, Y1, Z1], [X0, Y1, Z0], sh[2], sh[2] * 0.75);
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

export const SLICES = 16;
export const LANDMESH = [], BEDMESH = [], BEDMESH_U = [], SHOREREFL = [], WATERMESH = [];
{
  const rng = new Rng(33);
  const per = SPOKES / SLICES;
  const jit = Array.from({ length: SPOKES }, () => Array.from({ length: 10 }, () => rng.range(-12, 12)));
  for (let s = 0; s < SLICES; s++) {
    const land = new Builder(), bed = new Builder(), bedU = new Builder(), refl = new Builder(), wat = new Builder();
    const idx = [], bi = [], bu = [], ri = [], wi = [];
    for (let k = 0; k <= per; k++) {
      const i = wrapI(s * per + k);
      idx.push(LAND.map((d, j) => { const [x, z] = pt(i, RADIUS[i] + d); return land.vert(x, -LH[i][j] * M, z); }));
      bi.push(BED.map((q, j) => { const [x, z] = pt(i, RADIUS[i] * (1 - q)); return bed.vert(x, BD[i][j] * M, z); }));
      bu.push(BED.map((q, j) => { const [x, z] = pt(i, RADIUS[i] * (1 - q)); return bedU.vert(x, BD[i][j] * M, z); }));
      wi.push(BED.map((q) => { const [x, z] = pt(i, RADIUS[i] * (1 - q)); return wat.vert(x, 0, z); }));
      ri.push([0, 2, 4].map((j) => { const [x, z] = pt(i, RADIUS[i] + LAND[j]); return refl.vert(x, LH[i][j] * M, z); }));
    }
    const mid = [bed.vert(0, MIDDLE * M, 0), bedU.vert(0, MIDDLE * M, 0), wat.vert(0, 0, 0)];
    for (let k = 0; k < per; k++) {
      const i = wrapI(s * per + k), n = wrapI(i + 1), yard = YARD(i) && YARD(n), cl = Math.min(cliff(i), cliff(n)), st = Math.max(stream(i), stream(n));
      const L = (q, j) => {                                       // baked light per corner
        let v = [84, 124, 134, 122, 92, 74, 66, 62][j] + jit[q][j];
        if (YARD(q) && j > 2 && j < 6) v = 130 + jit[q][j] * 0.6;
        if (cliff(q) > 0.3 && j === 0) v = 70;
        return grey(v);
      };
      for (let j = 0; j < LAND.length - 1; j++) {
        let tex = [TEX.bed, TEX.path, TEX.grass, TEX.moss, TEX.moss, TEX.moss, TEX.moss][j];
        if (yard) tex = [TEX.bed, TEX.path, TEX.grass, TEX.grass, TEX.grass, TEX.moss, TEX.moss][j];
        if (cl > 0.25) tex = [TEX.rock, TEX.rock, TEX.moss, TEX.moss, TEX.moss, TEX.moss, TEX.moss][j];
        if (st > 0.5) tex = j < 5 ? TEX.bed : TEX.moss;
        const uv = flipUV(uvRect(tex), tex === TEX.path ? rng.int(2) : rng.int(8));
        // Seen from the lake: far corners on top.
        land.face([idx[k + 1][j + 1], idx[k][j + 1], idx[k + 1][j], idx[k][j]], { tex, uv, lod: true, c: [L(n, j + 1), L(i, j + 1), L(n, j), L(i, j)] });
      }
      // The wedges narrow towards the middle. Cut 8 x 8 there, they would fill the packet buffer.
      const cuts = (j) => (RADIUS[i] * (1 - BED[j]) * TWO_PI / SPOKES < 1.6 ? 2 : 3);
      const above = (q, j) => { const d = BD[q][j]; return rgb(clamp8(112 - d * 26 + jit[q][j]), clamp8(116 - d * 21 + jit[q][j]), clamp8(108 - d * 17)); };
      const below = (q, j) => { const d = BD[q][j], v = 172 - d * 9 + jit[q][j] * 1.6; return rgb(clamp8(v), clamp8(v), clamp8(v)); };
      for (let j = 0; j < BED.length - 1; j++) {
        const tex = cl > 0.3 && j < 3 ? TEX.rock : TEX.bed, uv = flipUV(uvRect(TEX.bedadd), rng.int(8)), uvU = tex === TEX.bed ? uv : uvRect(tex);
        const q = [[i, j], [n, j], [i, j + 1], [n, j + 1]];
        bed.face([bi[k][j], bi[k + 1][j], bi[k][j + 1], bi[k + 1][j + 1]].map((v, z, a) => a[[1, 0, 3, 2][z]]), { tex: TEX.bedadd, semi: 2, uv, c: [q[1], q[0], q[3], q[2]].map((p) => above(...p)) });
        bedU.face([bu[k + 1][j], bu[k][j], bu[k + 1][j + 1], bu[k][j + 1]], { tex, uv: uvU, lod: true, cuts: cuts(j), c: [q[1], q[0], q[3], q[2]].map((p) => below(...p)) });
        wat.face([wi[k + 1][j], wi[k][j], wi[k + 1][j + 1], wi[k][j + 1]], { tex: TEX.water, cuts: cuts(j) });
      }
      const e = BED.length - 1, uv = uvRect(TEX.bed), ea = rgb(20, 28, 36), eb = grey(130);
      bed.face([bi[k + 1][e], bi[k][e], mid[0]], { tex: TEX.bedadd, semi: 2, uv, c: [above(n, e), above(i, e), ea] });
      bedU.face([bu[k + 1][e], bu[k][e], mid[1]], { tex: TEX.bed, uv, lod: true, cuts: cuts(e), c: [below(n, e), below(i, e), eb] });
      wat.face([wi[k + 1][e], wi[k][e], mid[2]], { tex: TEX.water, cuts: cuts(e) });
      // The far bank upside down, untextured: all a reflection needs.
      const dark = cl > 0.25 ? rgb(66, 66, 62) : rgb(40, 52, 34), mossy = rgb(26, 38, 26);
      refl.face([ri[k][0], ri[k + 1][0], ri[k][1], ri[k + 1][1]], { c: [dark, dark, dark, dark], both: true });
      refl.face([ri[k][1], ri[k + 1][1], ri[k][2], ri[k + 1][2]], { c: [dark, dark, mossy, mossy], both: true });
    }
    LANDMESH.push(land.done()); BEDMESH.push(bed.done()); BEDMESH_U.push(bedU.done()); SHOREREFL.push(refl.done()); WATERMESH.push(wat.done());
  }
}
// A bounding circle per slice, for the only visibility test the terrain needs.
export const SLICE_DIR = Array.from({ length: SLICES }, (_, s) => { const a = ((s + 0.5) / SLICES) * TWO_PI; return [Math.cos(a), Math.sin(a)]; });

// --- Buildings and props -------------------------------------------------------------------
// Grandfather's old boat has the same mesh as the one by the jetty.
export let BOAT = null;
export const PROPS = [];           // { model, x, y, z, ry, r (cull radius, units), sub }
const prop = (name, model, x, y, z, ry = 0, sub = 0) => { const p = { name, model, x: Math.round(x * M), y: Math.round(-y * M), z: Math.round(z * M), ry, sub }; PROPS.push(p); return p; };
{
  // Jetty: planks in short sections, so each sorts and warps on its own.
  for (let x = JETTY.x0; x < JETTY.x1 - 0.1; x += 2.17) {
    const b = new Builder(), top = JETTY.h, x1 = Math.min(JETTY.x1, x + 2.17);
    b.box(0, top - 0.12, JETTY.z0, x1 - x, top, JETTY.z1, TEX.plank);
    if (x > -36.5) for (const z of [JETTY.z0 + 0.1, JETTY.z1 - 0.3]) b.box(0.9, -0.05, z, 1.1, top - 0.1, z + 0.2, TEX.bark, { shade: [120, 90, 74, 60] });
    prop('jetty', b.done(), x, 0, 0, 0, 1).bias = 6;
  }
  for (const z of [JETTY.z1, -JETTY.tz]) {
    const b = new Builder();
    b.box(0, JETTY.h - 0.12, 0, JETTY.x1 - JETTY.tx0, JETTY.h, JETTY.tz - JETTY.z1, TEX.plank);
    b.box(0.9, -0.05, 0.6, 1.1, JETTY.h - 0.1, 0.8, TEX.bark);
    prop('jetty', b.done(), JETTY.tx0, 0, z, 0, 1).bias = 6;
  }
  const lamp = new Builder();
  lamp.box(-0.06, 0, -0.06, 0.06, 1.7, 0.06, TEX.bark); lamp.box(-0.12, 1.7, -0.12, 0.12, 2, 0.12, null, { col: rgb(230, 200, 120), shade: [160, 128, 128, 60] });
  lamp.box(-0.16, 2, -0.16, 0.16, 2.06, 0.16, null, { col: rgb(40, 40, 44) });
  prop('lamp', lamp.done(), JETTY.tx0 + 0.2, JETTY.h, JETTY.tz - 0.25);

  // The cabin: red boards, white corners, moss on the roof. Nothing lies on top of
  // anything else, because without a depth buffer a door on a wall flickers. The
  // walls are cut into a grid, and the door and the windows are cells of it.
  const c = new Builder(), W = CABIN.w / 2, D = CABIN.d / 2, H = CABIN.h, P = TEX.parts, red = TEX.redwall, EDGE = 0.14, ROWS = [-0.05, 1, 1.95, H + 0.04];
  const wall = (ax, az, bx, bz, light, cuts, holes = []) => {     // corners from left to right, seen from outside
    const len = Math.abs(bx - ax) + Math.abs(bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, k = (y) => light * (0.7 + 0.2 * Math.max(0, y) / H);
    const cols = [0, EDGE, ...cuts, len - EDGE, len], at = (s, y) => [(ax + dx * s) * M, -y * M, (az + dz * s) * M];
    for (let i = 0; i + 1 < cols.length; i++) for (let r = 0; r + 1 < ROWS.length; r++) {
      const s0 = cols[i], s1 = cols[i + 1], y0 = ROWS[r], y1 = ROWS[r + 1], tone = [grey(k(y1)), grey(k(y1)), grey(k(y0)), grey(k(y0))];
      const h = holes.find((q) => s0 >= q.s0 - 0.01 && s1 <= q.s1 + 0.01 && r >= q.r0 && r <= q.r1), o = { c: tone };
      if (h) {                                                     // this cell shows its part of a door or a window
        const [u, v, w, t] = h.uv, U = (q) => Math.round((q - h.s0) / (h.s1 - h.s0) * w), V = (q) => Math.round((ROWS[h.r1 + 1] - q) / (ROWS[h.r1 + 1] - ROWS[h.r0]) * t);
        o.tex = P; o.uv = uvRect(P, u + U(s0), v + V(y1), U(s1) - U(s0), V(y0) - V(y1)); o.c = [N, N, N, N];
      } else if (i === 0 || i === cols.length - 2) o.c = tone.map((q) => mulRgb(q, rgb(200, 194, 180))); else {
        const T = 2.5, tile = Math.floor((s0 + 0.01) / T) * T, U = (q) => Math.round((q - tile) / T * 64), V = (q) => Math.round((H - Math.max(0, q)) / H * 64);
        o.tex = red; o.uv = uvRect(red, U(s0), V(y1), Math.max(1, U(s1) - U(s0)), V(y0) - V(y1));
      }
      c.quad(at(s0, y1), at(s1, y1), at(s0, y0), at(s1, y0), o);
    }
  };
  const pane = [0, 0, 32, 32];
  wall(W, -D, W, D, 158, [0.55, 1.5, 1.95, 2.5, 3.05, 3.5, 4.45], [{ s0: 1.95, s1: 3.05, r0: 0, r1: 1, uv: [32, 0, 32, 64] }, { s0: 0.55, s1: 1.5, r0: 1, r1: 1, uv: pane }, { s0: 3.5, s1: 4.45, r0: 1, r1: 1, uv: pane }]);
  wall(-W, D, -W, -D, 100, [2.5]); wall(W, D, -W, D, 108, [2.5, 5]);
  wall(-W, -D, W, -D, 136, [2.5, 3, 4, 5], [{ s0: 3, s1: 4, r0: 1, r1: 1, uv: pane }]);
  const ov = 0.45, slope = 1.9 / D, uvR = uvRect(red), roofAt = (z) => H + 1.9 - Math.abs(z) * slope;
  // The top of the roof is seen only from above. The part that sticks out past the
  // walls is made of pieces of its own, painted after them and visible from below.
  const xs = [-W - ov, -W, -W / 3, W / 3, W, W + ov], zs = [0, D * 0.5, D, D + ov];
  for (const s of [1, -1]) {
    const g = [[s * W * M, -(H + 1.9) * M, 0], [s * W * M, -H * M, s * -D * M], [s * W * M, -H * M, s * D * M]];
    c.face([c.vert(...g[0]), c.vert(...g[2]), c.vert(...g[1])], { tex: red, uv: [uvR[0] + 32, uvR[1], uvR[6], uvR[7], uvR[4], uvR[5]], c: [grey(130), grey(110), grey(110)], lift: -2 });
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
      const X0 = xs[i] * -s, X1 = xs[i + 1] * -s, z0 = zs[j] * s, z1 = zs[j + 1] * s, out = i === 0 || i === xs.length - 2 || j === zs.length - 2;
      const w = i === 0 || i === xs.length - 2 ? 12 : 64, h = j === zs.length - 2 ? 16 : 48, a = grey(150 - j * 14), b = grey(136 - j * 14);
      c.quad([X0 * M, -roofAt(z0) * M, z0 * M], [X1 * M, -roofAt(z0) * M, z0 * M], [X0 * M, -roofAt(z1) * M, z1 * M], [X1 * M, -roofAt(z1) * M, z1 * M], { tex: TEX.roof, uv: uvRect(TEX.roof, 0, 0, w, h), c: [a, a, b, b], both: out, lift: out ? 5 : 0 });
    }
  }
  // The chimney ends where it meets the roof; painted after that side of it.
  const cy = -(H + 2.7) * M, cw = [-1.7, -1.05], cd = [-0.95, -0.35], y = (z) => -roofAt(z) * M, brick = (k) => ({ tex: TEX.rock, uv: uvRect(TEX.rock, 0, 0, 48, 48), c: [grey(k), grey(k), grey(k * 0.8), grey(k * 0.8)], lift: 5 });
  c.quad([cw[0] * M, cy, cd[0] * M], [cw[1] * M, cy, cd[0] * M], [cw[0] * M, y(cd[0]), cd[0] * M], [cw[1] * M, y(cd[0]), cd[0] * M], brick(118));
  c.quad([cw[1] * M, cy, cd[1] * M], [cw[0] * M, cy, cd[1] * M], [cw[1] * M, y(cd[1]), cd[1] * M], [cw[0] * M, y(cd[1]), cd[1] * M], brick(92));
  c.quad([cw[1] * M, cy, cd[0] * M], [cw[1] * M, cy, cd[1] * M], [cw[1] * M, y(cd[0]), cd[0] * M], [cw[1] * M, y(cd[1]), cd[1] * M], brick(128));
  c.quad([cw[0] * M, cy, cd[1] * M], [cw[0] * M, cy, cd[0] * M], [cw[0] * M, y(cd[1]), cd[1] * M], [cw[0] * M, y(cd[0]), cd[0] * M], brick(84));
  c.box(W, -0.05, -0.8, W + 0.8, 0.14, 0.8, TEX.plank, { lift: 3 });
  prop('cabin', c.done(), CABIN.x, ground(CABIN.x + 3, CABIN.z), CABIN.z, 0, 1);

  // Wood pile, bench, chopping block.
  const pile = new Builder();
  pile.box(0, 0, 0, 0.8, 1.1, 2.6, TEX.birchbark); pile.box(-0.1, 1.1, -0.1, 0.95, 1.2, 2.7, TEX.roof);
  prop('wood pile', pile.done(), -48, ground(-48, 9), 9, 0);
  const bench = new Builder();
  bench.box(-0.2, 0.38, -0.8, 0.2, 0.46, 0.8, TEX.plank); bench.box(-0.15, 0, -0.7, 0.15, 0.4, -0.55, TEX.plank); bench.box(-0.15, 0, 0.55, 0.15, 0.4, 0.7, TEX.plank);
  prop('bench', bench.done(), -42.5, ground(-42.5, 3.4), 3.4, 200);

  // Rowing boat, tied up beside the jetty.
  const boat = new Builder(), st = [[-1.9, 0.5, 0.3], [-0.9, 0.62, 0.02], [0.4, 0.62, 0], [1.4, 0.42, 0.06], [2.1, 0.04, 0.36]];
  const wood = rgb(150, 108, 66), dark = rgb(84, 62, 44), inner = rgb(116, 88, 58);
  for (let i = 0; i < st.length - 1; i++) {
    const [x0, w0, k0] = st[i], [x1, w1, k1] = st[i + 1], t = 0.46;
    for (const s of [1, -1]) {
      const a = [x0 * M, -t * M, s * w0 * M], b = [x1 * M, -(t + (i === 3 ? 0.12 : 0)) * M, s * w1 * M], cc = [x0 * M, k0 * -M, s * w0 * 0.5 * M], d = [x1 * M, -k1 * M, s * w1 * 0.5 * M];
      const o = { c: [wood, wood, dark, dark] }, q = { c: [inner, inner, dark, dark] };
      if (s > 0) { boat.quad(b, a, d, cc, o); boat.quad(a, b, cc, d, q); } else { boat.quad(a, b, cc, d, o); boat.quad(b, a, d, cc, q); }
    }
    boat.quad([x0 * M, -k0 * M - 6, w0 * 0.5 * M], [x1 * M, -k1 * M - 6, w1 * 0.5 * M], [x0 * M, -k0 * M - 6, -w0 * 0.5 * M], [x1 * M, -k1 * M - 6, -w1 * 0.5 * M], { c: [inner, inner, inner, inner] });
  }
  boat.quad([-1.9 * M, -0.46 * M, 0.5 * M], [-1.9 * M, -0.46 * M, -0.5 * M], [-1.9 * M, -0.3 * M, 0.25 * M], [-1.9 * M, -0.3 * M, -0.25 * M], { c: [wood, wood, dark, dark], both: true });
  for (const x of [-1.1, 0.3]) boat.box(x, 0.3, -0.56, x + 0.26, 0.35, 0.56, null, { col: rgb(170, 128, 82) });
  BOAT = boat.done();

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
  for (const [i, d, s] of [[10.5, 1, 0.8], [13, -0.6, 0.7], [14.2, 0.9, 0.6], [2.6, 1.2, 0.9], [59, -0.5, 0.6], [58.2, 0.8, 0.7], [52.2, 0.6, 0.7], [17.5, 1, 0.5], [29, 0.9, 0.5], [35.4, 1, 0.45]]) place(i, d, s);
  for (let k = 0; k < 16; k++) place(rr.range(3, 12), -rr.range(2, 12), rr.range(0.5, 1.6), true);
  for (let k = 0; k < 14; k++) place(rr.range(14, 62), -rr.range(3, 16), rr.range(0.3, 0.7), true);
}
// Grandfather's old boat, on the bottom of the lake.
export const WRECK = { x: 9 * M, z: 3 * M, y: Math.round(depthAt(9, 3) * M) - 20 };
export const FLAGPOLE = { x: -43.5, z: -9.5 };

export { rsin, rcos };
