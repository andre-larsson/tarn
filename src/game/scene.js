// Draws the lake, from above and from below.

import { rsin, rcos, matrix, mulMatrix, rotMatrix, scaleMatrix } from '../hw/gte.js';
import { TEX, uvRect, buildCluts, cyclePalette } from '../lib/tex.js';
import { OT, rgb, mulRgb, lerpRgb, winFor } from '../lib/gfx.js';
import * as W from './world.js';
import { inBoat, oar, settle, waterline, inboard, BLADE } from './boat.js';
import { Rng } from './rng.js';

const M = W.M;
const O = matrix(), MV = matrix();

export class Camera {
  constructor() { this.x = 0; this.y = -2 * M; this.z = 0; this.yaw = 0; this.pitch = 0; this.roll = 0; this.view = matrix(); this.shake = 0; }
  update() {
    const sy = rsin(this.yaw), cy = rcos(this.yaw), sp = rsin(this.pitch), cp = rcos(this.pitch), m = this.view.m, t = this.view.t;
    let r = [cy, 0, -sy], d = [-(sp * sy) >> 12, cp, -(sp * cy) >> 12];
    if (this.roll) {
      const s = rsin(this.roll), c = rcos(this.roll), a = r, b = d;
      r = a.map((v, i) => (v * c + b[i] * s) >> 12); d = a.map((v, i) => (b[i] * c - v * s) >> 12);
    }
    m[0] = r[0]; m[1] = r[1]; m[2] = r[2]; m[3] = d[0]; m[4] = d[1]; m[5] = d[2];
    m[6] = (sy * cp) >> 12; m[7] = sp; m[8] = (cy * cp) >> 12;
    const x = Math.round(this.x), y = Math.round(this.y), z = Math.round(this.z);
    for (let i = 0; i < 3; i++) t[i] = -Math.floor((m[i * 3] * x + m[i * 3 + 1] * y + m[i * 3 + 2] * z) / 4096);
    return this;
  }
  look(tx, ty, tz) {
    const dx = tx - this.x, dy = ty - this.y, dz = tz - this.z, d = Math.sqrt(dx * dx + dz * dz);
    this.yaw = Math.round((Math.atan2(dx, dz) * 2048) / Math.PI); this.pitch = Math.round((Math.atan2(dy, d) * 2048) / Math.PI);
    return this;
  }
}

const STARS = (() => { const r = new Rng(12); return Array.from({ length: 70 }, () => [r.int(4096), 60 + r.int(620), 110 + r.int(140)]); })();
const CLOUDS = (() => { const r = new Rng(8); return Array.from({ length: 9 }, (_, i) => [(i * 455 + r.int(200)) & 4095, 100 + r.int(260), 120 + r.int(110), r.int(2)]); })();
const ang = (a) => ((a + 2048) & 4095) - 2048;

const WATER_WIN = winFor(TEX.water), CAUSTIC_WIN = winFor(TEX.caustic);
const waveV = W.WATERMESH.map((m) => new Int16Array(m.v));
// Per-face scratch for the two water passes: the mirrored sky, then ripples.
const reflFaces = W.WATERMESH.map((m) => ({ v: m.v, faces: m.faces.map((f) => ({ i: f.i, tex: null, uv: null, c: [0, 0, 0, 0], semi: 0, both: true })) }));
// The ripples: cells of 2 x 4 m, each with the whole tile on it.
const CELLS = 150, ripCells = { v: new Int16Array(CELLS * 12), faces: [] }, ripPool = Array.from({ length: CELLS }, (_, k) => ({ i: [0, 1, 2, 3].map((q) => k * 4 + q), tex: TEX.water, uv: new Array(8).fill(0), c: [0, 0, 0, 0], semi: 2, both: true, cuts: 2, win: WATER_WIN }));
const rayFaces = W.WATERMESH.map((m) => ({ v: m.v, faces: m.faces.map((f) => ({ i: f.i, tex: TEX.caustic, uv: new Array(8).fill(0), c: [0, 0, 0, 0], semi: 2, both: true, cuts: f.cuts, win: CAUSTIC_WIN })) }));

// The moon as it stands in the month: all of it faintly, and the lit part in rows two
// pixels high, because a sprite cannot be cut along a curve.
export function drawMoon(g, x, y, phase, k = 1, o = {}) {
  const c = (v) => rgb(v * 0.94 * k | 0, v * 0.97 * k | 0, v * k | 0), t = Math.cos(phase * Math.PI * 2);
  g.sprite(TEX.moon, x - 16, y - 16, { semi: 2, color: c(phase === 0.5 ? 128 : 16), ...o }); if (phase === 0.5) return;
  if (Math.abs(t) > 0.94) return;               // new: nothing of it is lit
  for (let r = 0; r < 32; r += 2) {
    const h = r - 15, q = 13.4 * 13.4 - h * h; if (q <= 0) continue;
    const w = Math.sqrt(q), a = Math.round(16 + (phase < 0.5 ? w * t : -w)), b = Math.round(16 + (phase < 0.5 ? w : -w * t));
    if (b > a) g.sprite(TEX.moon, x - 16 + a, y - 16 + r, { u: a, v: r, w: b - a, h: 2, semi: 2, color: c(128), ...o });
  }
}

export class Scene {
  constructor(g) {
    this.g = g; this.cam = new Camera(); this.t = 0;
    this.rng = new Rng(77);
    this.clutKey = -1; this.clutStep = 0;
    this.puffs = [];
  }

  // Loads the palettes for this light. A big change (door, dive) rebuilds the
  // whole bank at once; the slow drift of the day redoes one step per frame.
  setEnv(e, force) {
    const g = this.g;
    this.env = e;
    g.setFog(e.near, e.far, e.fog);
    g.tint = e.tint;
    g.clearColor = e.fog;
    const mode = e.under ? 1 : 0;
    if (force || mode !== this.clutMode) { g.cpu += buildCluts(g.gpu, e.tint, e.fog); this.clutMode = mode; this.clutStep = 0; }
    else { g.cpu += buildCluts(g.gpu, e.tint, e.fog, this.clutStep); this.clutStep = (this.clutStep + 1) & 15; }
  }

  visible(points) {                   // any corner in front of the camera and inside the side planes?
    const v = this.cam.view, m = v.m;
    // The points lie on the water, but the bed is 5 m below it and the hills 8 m
    // above. With a tilted camera those come into view earlier.
    const tilt = Math.max(m[7] * 5 * M, m[7] * -8 * M) >> 12;
    let back = 0, left = 0, right = 0;
    for (const [x, z] of points) {
      const cx = v.t[0] + ((m[0] * x + m[2] * z) >> 12), cz = v.t[2] + tilt + ((m[6] * x + m[8] * z) >> 12);
      if (cz < 0) back++;
      if (cx < -cz * 0.62 - 200) left++;
      if (cx > cz * 0.62 + 200) right++;
    }
    const n = points.length;
    return back < n && left < n && right < n;
  }
  inWay(x, z) {                       // within a metre or so of the line of sight?
    const [ax, az, bx, bz] = this.clearing, dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2 < 170 * 170;
  }
  depthOf(x, z) { const v = this.cam.view, m = v.m; return v.t[2] + ((m[6] * x + m[8] * z) >> 12); }

  // `r1`: how far from the shore. Out on the beach she stands beyond the 30 m that are enough everywhere else.
  slices(r1) {
    if (r1 > 1 && W.shoreDist(this.cam.x / 128, this.cam.z / 128) > 12) r1 = 90;
    const out = [];
    for (let s = 0; s < W.SLICES; s++) {
      const a = s * 4, b = (a + 4) % 64, c = (a + 2) % 64;
      const p = (i, r) => [(rcos(i * 64) * r) >> 5, (rsin(i * 64) * r) >> 5];
      if (this.visible([[0, 0], p(a, W.RADIUS[a]), p(b, W.RADIUS[b]), p(c, W.RADIUS[c]), p(a, W.RADIUS[a] + r1), p(b, W.RADIUS[b] + r1), p(c, W.RADIUS[c] + r1)])) out.push(s);
    }
    return out;
  }

  object(model, x, y, z, ry, o = {}) {
    const vz = this.depthOf(x, z);
    if (vz < -500 || vz > this.g.fogFar + 1500) return;
    rotMatrix(o.rx || 0, ry, o.rz || 0, O);
    if (o.s) scaleMatrix(O, o.s, o.sy || o.s, o.s);
    O.t[0] = x; O.t[1] = y; O.t[2] = z;
    mulMatrix(this.cam.view, O, MV);
    this.g.draw(model, MV, o);
  }

  // --- The eel trap ------------------------------------------------------------
  // `trap` is -1 while it dries on the bank, 0 in the water, and up to 1 as it is hauled in.
  trapAt(k) {
    const T = W.TRAP, q = Math.max(0, k - 0.15) / 0.85, x = T.wx + (T.x - T.wx) * q * 0.45, z = T.wz + (T.z - T.wz) * q * 0.45;
    // Once it is up she pushes it aside: `aside` is how far.
    const a = this.aside || 0, dx = (T.x - T.wx) / 3.6, dz = (T.z - T.wz) / 3.6;
    return { x: (x + (dx * 0.5 - dz * 1.75) * a) * M | 0, y: -(-0.3 + q * 0.95 - 0.12 * a) * M | 0, z: (z + (dz * 0.5 + dx * 1.75) * a) * M | 0, ry: T.ry + 500 * a | 0 };
  }
  eelTrap(walls) {
    const T = W.TRAP, k = this.trap, o = { tint: 0x808080, bias: 2 };
    if (k === undefined || k < 0) { const D = T.dry; if (!this.env.under && k !== -2) this.object(T.bag, D.x * M | 0, -D.y * M | 0, D.z * M | 0, D.ry, o); return; }
    for (const P of walls) this.object(P.model, P.x, 0, P.z, 0, { ...o, sub: 700, cuts: 1 });
    const P = this.trapAt(k), w = this.tug || 0; this.object(T.bag, P.x, P.y + ((rsin(this.t * 700) * w * 10) >> 12), P.z, P.ry + ((rsin(this.t * 560) * w * 260) >> 12), o);
  }

  // --- Sky -------------------------------------------------------------------
  sky() {
    const g = this.g, e = this.env, cam = this.cam, S = OT.SKY;
    const hy = 120 - Math.round((g.gte.H * rsin(cam.pitch)) / Math.max(1, rcos(cam.pitch)));
    this.hy = hy;
    const mid = lerpRgb(e.hor, e.top, 1900);
    const n = 5;
    const hor = (x) => {                        // the horizon glows towards the sun
      const a = ang(cam.yaw + (((x - 160) * 652) / g.gte.H | 0) - e.sunYaw), k = Math.max(0, 1 - Math.abs(a) / 900) * e.glow;
      const c = e.hor;
      return rgb(Math.min(255, (c & 255) + k) | 0, Math.min(255, ((c >> 8) & 255) + k * 0.42) | 0, (c >> 16) & 255);
    };
    for (let i = 0; i < n; i++) {
      const x0 = i * 64, h0 = hor(x0), h1 = hor(x0 + 64), m0 = lerpRgb(mid, h0, 900), m1 = lerpRgb(mid, h1, 900);
      g.grad(x0, hy - 210, 64, 130, e.top, e.top, m0, m1, { sec: S, z: 14 });
      g.grad(x0, hy - 80, 64, 84, m0, m1, h0, h1, { sec: S, z: 14 });
    }
    if (hy - 210 > 0) g.tile(0, 0, 320, hy - 210, e.top, { sec: S, z: 14 });
    // Below the horizon it already has the water's colours. Where a polygon next
    // to the camera gets lost, this is what shows, and nobody can tell.
    if (hy + 4 < 240) { const lo = mulRgb(e.top, 0x443e36); g.grad(0, hy + 4, 320, Math.max(30, 236 - hy), e.fog, e.fog, lo, lo, { sec: S, z: 14 }); }
    const at = (yaw, pitch) => {
      const d = ang(yaw - cam.yaw);
      if (Math.abs(d) > 460) return null;
      return [160 + ((rsin(d) * g.gte.H) / rcos(d) | 0), hy - ((rsin(pitch) * g.gte.H) / rcos(pitch) | 0)];
    };
    if (e.stars > 0.05) {
      for (const [yaw, p, b] of STARS) {
        const s = at(yaw, p);
        if (!s) continue;
        const v = (b * e.stars * (0.75 + 0.25 * rsin(this.t * 60 + yaw * 7) / 4096)) | 0;
        g.tile(s[0], s[1], 1, 1, rgb(v, v, Math.min(255, v + 20)), { sec: S, z: 13, semi: 2 });
      }
      const s = e.moon.up ? at(e.moon.yaw, e.moon.pitch) : null;
      if (s) drawMoon(g, s[0], s[1], e.moon.phase, e.stars, { sec: S, z: 12 });
    }
    if (e.sunUp && e.cloud < 0.7) {
      const s = at(e.sunYaw, e.sunPitch);
      if (s) {
        const low = 1 - Math.min(1, e.sunPitch / 300), k = 1 - e.cloud;
        const c = rgb((128 * k) | 0, ((118 - 44 * low) * k) | 0, ((100 - 74 * low) * k) | 0);
        g.image(TEX.glow, s[0] - 60, s[1] - 60, 120, 120, { sec: S, z: 12, semi: 2, color: mulRgb(c, 0x505050) });
        g.image(TEX.glow, s[0] - 17, s[1] - 17, 34, 34, { sec: S, z: 11, semi: 2, color: c });
        this.sunXY = s;
      } else this.sunXY = null;
    } else this.sunXY = null;
    const ck = lerpRgb(e.hor, e.top, 600);
    for (const [yaw, p, w, mir] of CLOUDS) {
      const s = at(yaw + (this.t >> 3), p);
      const d = ang(yaw + (this.t >> 3) - cam.yaw);
      if (!s && Math.abs(d) > 640) continue;
      const q = s || [160 + (d > 0 ? 460 : -460), hy - 60];
      const k = 0.34 + e.cloud * 0.5;
      g.image(TEX.cloud, q[0] - w, q[1] - 22, w * 2, 52, { sec: S, z: 10, semi: 2, mir: !!mir, color: rgb(((ck & 255) * k) | 0, (((ck >> 8) & 255) * k) | 0, (((ck >> 16) & 255) * k) | 0) });
    }
    // The horizon, in 32 pieces round the compass: open sea in the east, forest everywhere else.
    const fog = e.far < 58 * M ? 14 : 13, z8 = { sec: S, z: 8 }, seaC = lerpRgb(mulRgb(e.top, 0x6c7050), e.hor, 1100), zoom = g.gte.H / 280;
    const first = Math.floor((cam.yaw - 420) / 128);
    for (let k = first; k < first + 8; k++) {
      const a0 = ang(k * 128 - cam.yaw), a1 = a0 + 128;
      if (a0 < -900 || a1 > 900) continue;
      const x0 = 160 + ((rsin(a0) * g.gte.H) / rcos(a0) | 0), x1 = 160 + ((rsin(a1) * g.gte.H) / rcos(a1) | 0);
      if (x1 < 0 || x0 > 320) continue;
      const q = ((k % 32) + 32) % 32, u = (k & 3) * 64;
      if (q >= 2 && q < 15) { g.grad(x0, hy, x1 - x0, 9, lerpRgb(seaC, e.hor, 700), lerpRgb(seaC, e.hor, 700), seaC, seaC, z8); continue; }
      const T = TEX.wood, cl = g.clut(T, fog), up = Math.round(13 * zoom), h = Math.round(18 * zoom);
      g.image(T, x0, hy - up, x1 - x0, h, { ...z8, u, tw: 64, th: 56, clut: cl });
      if (g.t.mirror) g.image(T, x0, hy + up + 5, x1 - x0, -h + 2, { sec: OT.MIRROR, z: 255, u, tw: 64, th: 56, clut: cl, color: 0x686460 });
    }
    // Stenshuvud, far down the coast. From here it is one pixel high, so it is drawn as people remember it.
    // The same picture, small and turned round, is the coast bending out of sight in the north.
    for (const [yaw, wide, high, mir] of [[1895, 116, 20, false], [262, 70, 9, true]]) {
      const p = at(yaw, 0); if (!p) continue;
      const w = Math.round(wide * zoom), h = Math.round(high * zoom), cl = g.clut(TEX.stens, fog - (mir ? 0 : 2));
      g.image(TEX.stens, p[0] - (w >> 1), hy - h + 3, w, h, { sec: S, z: 7, clut: cl, mir });
      if (g.t.mirror) g.image(TEX.stens, p[0] - (w >> 1), hy + h, w, -h, { sec: OT.MIRROR, z: 254, clut: cl, mir, color: 0x686460 });
    }
  }

  // A reflection is seen where the line from the lens to the upside-down tree meets
  // the surface. If that is on land for the top, middle and foot, it is not drawn.
  mirrored(T) {
    const { x, y, z } = this.cam, c = Math.max(1, -y);
    for (const h of [T.h, T.h >> 1, T.h >> 3]) { const k = c / (c + h - T.y); if (W.shoreDist((x + (T.x - x) * k) / M, (z + (T.z - z) * k) / M) < 0.8) return true; }
    return false;
  }

  // The river, the outlet and the sea take their colour from the sky, like the lake.
  sea(s) {
    const m = W.SEAMESH[s], e = this.env; if (!m.faces.length) return;
    const v = this.cam.view.t, r = this.cam.view.m, lo = mulRgb(e.top, 0x443e36), hi = lerpRgb(e.hor, e.fog, 1200);
    const f = (this._sf || (this._sf = []))[s] || (this._sf[s] = { v: m.v, faces: m.faces.map((F) => ({ ...F, ring: F.c[0], c: [0, 0, 0, 0] })) });
    const teal = mulRgb(rgb(58, 104, 98), e.tint), pale = mulRgb(rgb(146, 152, 124), e.tint);         // sand showing through, then deep water
    for (const F of f.faces) F.i.forEach((q, k) => {
      const d = v[2] + ((r[6] * m.v[q * 3] + r[8] * m.v[q * 3 + 2]) >> 12), c = lerpRgb(lo, hi, Math.max(0, Math.min(4096, ((d - 2 * M) * 4096) / (24 * M) | 0)));
      if (F.ring < W.SEA_RING) {                              // the bottom shows through close by, as it does in the lake
        const near = Math.max(0, Math.min(1, 1 - (d - 3 * M) / (11 * M))), b = TEX.bedadd.avg;
        F.c[k] = rgb(Math.min(255, (c & 255) + (b & 255) * near * 0.3), Math.min(255, (c >> 8 & 255) + (b >> 8 & 255) * near * 0.3), Math.min(255, (c >> 16 & 255) + (b >> 16 & 255) * near * 0.3)); return;
      }
      F.c[k] = k > 1 ? lerpRgb(c, pale, 2700) : lerpRgb(c, teal, 2000);
    });
    this.g.draw(f, this.cam.view, { sec: OT.WORLD, bias: 22, sub: 1300, tint: 0x808080 });
  }

  // Three lines of surf that run up the beach and fade, one after the other.
  surf(list) {
    const g = this.g, S = this._surf || (this._surf = W.BEACH.map((b) => ({ ...b, m: { v: new Int16Array(12), faces: [{ i: [0, 1, 2, 3], tex: null, uv: null, c: [0, 0, 0, 0], semi: 2, both: true }] } })));
    for (const b of S) if (list.includes(b.s)) for (let n = 0; n < 3; n++) {
      const p = ((this.t * 9 + n * 1365) & 4095) / 4096, d = (9 - 10.6 * p) * M, w = (0.5 + 1.1 * p) * M, k = (Math.sin(p * Math.PI) * 88 * this.env.light) | 0, v = b.m.v, f = b.m.faces[0];
      for (const [q, o, y] of [[0, d + w, 0], [1, d + w, 0], [2, d, -3], [3, d, -3]]) { const e = b.p[q & 1], j = Math.sin(b.i * 1.7 + (q & 1) * 1.7 + n * 2) * 60; v[q * 3] = e[0] + e[2] * (o + j); v[q * 3 + 1] = y; v[q * 3 + 2] = e[1] + e[3] * (o + j); }
      f.c[0] = f.c[1] = 0; f.c[2] = f.c[3] = rgb(k, k, k);
      g.draw(b.m, this.cam.view, { sec: OT.WORLD, bias: 6, tint: 0x808080, noFog: true });
    }
  }

  // The bed is added over the mirrored sky, and its vertex colours fade to black
  // with distance: clear water at your feet, a mirror further out, no seam.
  bed(s) {
    const m = W.BEDMESH[s], v = m.v, t = this.cam.view.t, r = this.cam.view.m, n = v.length / 3;
    const k = this._bk || (this._bk = new Int32Array(64));
    for (let i = 0; i < n; i++) {
      const d = t[2] + ((r[6] * v[i * 3] + r[8] * v[i * 3 + 2]) >> 12);
      k[i] = Math.max(0, Math.min(128, 128 - ((d - 3 * M) * 128) / (11 * M))) | 0;
    }
    const f = this._bf || (this._bf = []);
    if (!f[s]) f[s] = { v, faces: m.faces.map((F) => ({ ...F, c: F.c.slice() })) };
    m.faces.forEach((F, i) => F.i.forEach((q, j) => { f[s].faces[i].c[j] = mulRgb(F.c[j], rgb(k[q], k[q], k[q])); }));
    this.g.draw(f[s], this.cam.view, { sec: OT.BED, shift: 7, sub: 700, maxZ: 13 * M, noFog: true });
  }

  // --- Water from above ---------------------------------------------------------
  water(list) {
    const g = this.g, e = this.env, t = this.t;
    if (g.t.clutCycle) cyclePalette(g.gpu, TEX.water, t >> 2, 210, 226, 255);
    const near = 2 * M, far = 26 * M, V = this.cam.view, vm = V.m, vt = V.t;
    const lo = mulRgb(e.top, 0x443e36), hi = lerpRgb(e.hor, e.fog, 1200);
    for (const s of list) {
      const src = W.WATERMESH[s].v, v = waveV[s], rf = reflFaces[s].faces;
      const nv = src.length / 3, col = this._wc || (this._wc = new Uint32Array(64)), n = W.BED.length;
      for (let i = 0; i < nv; i++) {
        const x = src[i * 3], z = src[i * 3 + 2];
        const shore = i < nv - 1 && i % n === 0;
        v[i * 3 + 1] = shore ? 0 : (rsin(t * 34 + x * 3) * 3 + rsin(t * 23 + z * 4) * 3) >> 12;
        const d = Math.max(0, vt[2] + ((vm[6] * x + vm[8] * z) >> 12));
        const k = Math.max(0, Math.min(4096, ((d - near) * 4096) / (far - near) | 0));
        col[i] = lerpRgb(lo, hi, k);
      }
      for (const k of [1, 3]) for (let j = W.WIDE; j < n; j++) { const q = k * n + j; v[q * 3 + 1] = (v[(q - n) * 3 + 1] + v[(q + n) * 3 + 1]) >> 1; col[q] = lerpRgb(col[q - n], col[q + n], 2048); }
      for (const f of rf) for (let k = 0; k < f.i.length; k++) f.c[k] = col[f.i[k]];
      g.draw(reflFaces[s], V, { v, sec: OT.BED, shift: 7, bias: 128, sub: 900, clipOnly: true, noFog: true, tint: 0x808080 });
    }
  }

  // The ripples are a sheet that follows the lens, on a grid that stays where it is. As part of the
  // wheel they were pulled out of shape in the middle, where all its wedges meet.
  ripples() {
    const g = this.g, t = this.t, V = this.cam.view, m = V.m, R = 26 * M, CX = 256, CZ = 512, v = ripCells.v, ux = (t >> 1) & 63, uz = (t >> 2) & 63, side = 175 / g.gte.H; let n = 0;
    const at = (x, z) => { const d = V.t[2] + ((m[6] * x + m[8] * z) >> 12); return [d, V.t[0] + ((m[0] * x + m[2] * z) >> 12)]; };
    for (let iz = Math.floor((this.cam.z - R) / CZ); iz * CZ < this.cam.z + R; iz++) for (let ix = Math.floor((this.cam.x - R) / CX); ix * CX < this.cam.x + R && n < CELLS; ix++) {
      const x = ix * CX, z = iz * CZ, p = [[x, z + CZ], [x + CX, z + CZ], [x, z], [x + CX, z]], q = p.map(([a, b]) => at(a, b));
      if (q.every(([d]) => d < 40) || q.every(([d]) => d > R) || q.every(([d, w]) => w < -d * side) || q.every(([d, w]) => w > d * side)) continue;
      if (W.shoreDist((x + CX / 2) / M, (z + CZ / 2) / M) > 2.4) continue;         // the land will be painted over it
      const f = ripPool[n]; ripCells.faces[n] = f;
      for (let k = 0; k < 4; k++) {
        const [a, b] = p[k], w = Math.max(0, 52 - (Math.max(0, q[k][0]) * 52) / R) | 0, i = (n * 4 + k) * 3;
        v[i] = a; v[i + 1] = (rsin(t * 34 + a * 3) * 3 + rsin(t * 23 + b * 4) * 3) >> 12; v[i + 2] = b;
        f.c[k] = rgb(w, w, w); f.uv[k * 2] = ux + (k & 1) * 64; f.uv[k * 2 + 1] = uz + (k < 2 ? 64 : 0);
      }
      n++;
    }
    ripCells.faces.length = n; g.draw(ripCells, V, { sec: OT.WATER, shift: 11, sub: 560, noFog: true });
  }

  flatQuad(tex, x, y, z, r, color, sec, o = {}) {      // a decal lying on the water or the ground
    const g = this.g, q = this._fq || (this._fq = { v: new Int16Array(12), faces: [{ i: [0, 1, 2, 3], tex: null, uv: null, c: [0, 0, 0, 0], semi: 0, both: true }] });
    const f = q.faces[0], rx = o.rx || r, c = rcos(o.ry || 0), s = rsin(o.ry || 0);
    const p = [[-rx, r], [rx, r], [-rx, -r], [rx, -r]];
    for (let i = 0; i < 4; i++) { q.v[i * 3] = x + ((p[i][0] * c + p[i][1] * s) >> 12); q.v[i * 3 + 1] = y; q.v[i * 3 + 2] = z + ((p[i][1] * c - p[i][0] * s) >> 12); }
    f.tex = tex; f.uv = uvRect(tex); f.c.fill(color); f.semi = o.semi || 0;
    g.draw(q, this.cam.view, { sec, bias: o.bias || 0, shift: o.shift === undefined ? 4 : o.shift, noFog: o.noFog, tint: 0x808080 });
  }

  // --- The lake from above ---------------------------------------------------------
  outdoor(st) {
    const g = this.g, e = this.env, cam = this.cam, t = this.t;
    g.lodZ = 40 * M;
    g.litFog = false;
    cam.update();
    this.sky();
    const list = this.slices(30);
    for (const s of list) g.draw(W.LANDMESH[s], cam.view, { sec: OT.WORLD, bias: 20, sub: 1300, tint: 0x808080 });
    for (const s of list) this.sea(s);
    this.surf(list);
    for (const s of list) this.bed(s);
    this.water(list);
    this.ripples();
    for (const s of list) g.draw(W.WOODMESH[s], cam.view, { sec: OT.WORLD, bias: 4, sub: 900, tint: 0x808080 });
    if (g.t.mirror) for (const s of list) {
      if (W.BANKFOOT[s].some((F) => this.mirrored(F))) g.draw(W.SHOREREFL[s], cam.view, { sec: OT.MIRROR, shift: 6 });
      const F = W.WOODFOOT[s]; if (F && this.mirrored(F)) g.draw(W.WOODREFL[s], cam.view, { sec: OT.MIRROR, shift: 6, sub: 0, bias: 6, tint: 0x5c5852 });
    }

    // Lights near the lamp are added per vertex elsewhere; the glow is a sprite.
    g.gte.setMatrix(cam.view);
    const wob = (ph) => (rsin(t * 50 + ph) * 5) >> 12;
    for (const T of W.TREES) {
      const vz = this.depthOf(T.x, T.z);
      if (vz < 190 || vz > g.fogFar || (T.h < 340 && vz > 38 * M)) continue;
      g.billboard(T.t, T.x, T.y, T.z, T.w, T.h, { mir: T.mir, sway: T.d > 3 ? (rsin(t * 18 + T.x) * 14) >> 12 : 0 });
      if (g.t.mirror && T.d < 12 && T.h > 400 && this.mirrored(T)) {
        g.billboard(T.t, T.x + wob(T.x), -T.y, T.z, T.w, T.h, { mir: T.mir, flip: true, sec: OT.MIRROR, shift: 6, color: 0x5a5650 });
      }
    }
    for (let k = 0; k < W.REEDS.length; k++) {
      // Close by, every other reed goes: they stand in front of each other, and all
      // of them have to be filled. While she fishes, those in the line of sight go too.
      const R = W.REEDS[k], C = this.clearing;
      if ((k & 1 && Math.abs(R.x - (C ? C[4] : cam.x)) < 9 * M && Math.abs(R.z - (C ? C[5] : cam.z)) < 9 * M) || (C && this.inWay(R.x, R.z))) continue;
      g.billboard(R.t, R.x, 20, R.z, R.w, R.h, { mir: R.mir, sway: (rsin(t * 30 + R.ph) * 22) >> 12 });
      if (g.t.mirror && this.depthOf(R.x, R.z) > 9 * M) g.billboard(R.t, R.x + wob(R.ph), -8, R.z, R.w, R.h, { mir: R.mir, flip: true, sec: OT.MIRROR, shift: 6, color: 0x605c56 });
    }
    for (const L of W.LILIES) {
      const vz = this.depthOf(L.x, L.z);
      if (vz > 100 && vz < 34 * M) this.flatQuad(TEX.lily, L.x, -3, L.z, L.w >> 1, 0x808080, OT.WATER, { ry: L.ph, shift: 11 });
    }
    this.eelTrap(W.TRAP.walls);
    for (const P of W.PROPS) this.object(P.model, P.x, P.y, P.z, P.ry, { rz: P.lean, sub: P.sub ? 1100 : 320, cuts: P.sub ? 3 : 1, bias: P.bias, tint: 0x808080 });
    for (const R of W.ROCKS) if (!R.under) this.object(R.model, R.x, R.y, R.z, R.ry, { s: R.s, sub: 320, cuts: 1, tint: 0x808080 });
    this.rowboat();
    this.flag();
    this.smoke();
    if (e.lamp > 0.2) this.lamps(e.lamp);
    if (st && st.rain > 0) this.rain(st.rain);
  }

  // The rowing boat. `boat` is its place and its oars from the simulation; without one it lies by the
  // jetty. Between strokes and while she fishes the oars lie inside it.
  get bob() { return (rsin(this.t * 40) * 4) >> 12; }
  rowboat() {
    const g = this.g, t = this.t, B = this.boat || W.MOORING, x = B.x * M | 0, z = B.z * M | 0, y = 14 + this.bob + (settle(B) * M | 0), ry = B.yaw - 1024, far = this.depthOf(x, z); if (far > 60 * M) return;
    const o = { rx: (rsin(t * 31) * 24) >> 12, rz: ((rsin(t * 26) * 26) >> 12) + (B.surge || 0), tint: 0x808080 };
    if (B.down > 0.06) {                       // under the surface: painted before the ripples, and darker the deeper it is
      // (Textures take their colour from the palette, so it has to be mixed into the corners.)
      const k = Math.min(1, B.down / 1.5), v = (a, b) => a + (b - a) * k | 0, deep = rgb(v(78, 10), v(116, 34), v(116, 44)), S = this._sunk || (this._sunk = { v: W.BOAT.v, faces: W.BOAT.faces.map((f) => ({ ...f, c: f.c.slice() })) });
      S.faces.forEach((f, i) => W.BOAT.faces[i].c.forEach((c, q) => { f.c[q] = mulRgb(c, deep); }));
      this.object(S, x, y, z, ry, { ...o, rz: o.rz - (Math.min(1, B.down) * 260 | 0), sec: OT.MIRROR, shift: 6, sub: 320, cuts: 1 }); return;
    }
    W.sinkTo(waterline(B)); this.object(W.AFLOAT, x, y, z, ry, { ...o, sub: 320, cuts: 1 });
    // What has leaked in stands level, whatever the boat does. Above the seats it is painted after them.
    if (far < 24 * M) { const h = inboard(B); W.fillTo(h); this.object(W.BILGE, x, y, z, ry, { rx: (rsin(t * 57) * 36) >> 12, rz: (rsin(t * 47) * 20) >> 12, bias: h > 0.35 ? -3 : 0, tint: mulRgb(g.tint, 0x909090) }); }
    if (g.t.mirror) this.object(W.AFLOAT, x, -y, z, ry, { s: 4096, sy: -4096, sec: OT.MIRROR, shift: 6, tint: mulRgb(g.tint, 0x606060) });
    if (far > 30 * M) return;
    const at = ([along, up, side]) => { const [px, pz] = inBoat(B, along, side); return [px * M, y - up * M, pz * M]; };
    for (const side of [1, -1]) {
      if (!B.rowing) { const a = at([-1.05, 0.38, side * 0.4]), b = at([0.52, 0.42, side * 0.47]); this.stick(W.OAR[0], a, b, 0, 0.66); this.stick(W.OAR[1], a, b, 0.66, 1); continue; }
      // Cut where it meets the water. What is under it belongs to the picture before the ripples, and is as green as the lake.
      const q = oar(B, side), a = at(q.lock), b = at(q.blade), cut = q.wet / BLADE, wet = { sec: OT.MIRROR, shift: 6, tint: mulRgb(g.tint, 0x545a40) };
      for (const [model, from, to] of [[W.OAR[0], -0.325, 0.06], [W.OAR[0], 0.06, 0.66], [W.OAR[1], 0.66, 1]]) { if (from < cut) this.stick(model, a, b, from, Math.min(to, cut)); if (to > cut) this.stick(model, a, b, Math.max(from, cut), to, wet); }
      if (cut < 1) { const [fx, , fz] = at(q.at(q.wet)), r = 16 + (rsin(t * 300) >> 10); this.flatQuad(TEX.ring, fx | 0, -3, fz | 0, r, rgb(150, 156, 160), OT.WATER, { semi: 2, shift: 11, noFog: true }); }
    }
    if (B.rowing) { const a = at([-0.5, 0.4, 0.2]), b = at([-2.7, 1, 0.34]), c = rgb(116, 44, 32); g.gte.setMatrix(this.cam.view); g.line3(a.map(Math.round), b.map(Math.round), mulRgb(c, g.tint), {}); }        // the rod, out of the way over the stern
  }
  // A model 1 m long along +Z, laid on the line from `a` to `b`, from one part of the way to another.
  stick(model, a, b, from, to, o = {}) {
    const d = b.map((v, i) => v - a[i]), n = Math.hypot(...d) || 1, f = d.map((v) => v / n), h = Math.hypot(f[0], f[2]) || 1, r = [f[2] / h, 0, -f[0] / h], u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
    const p = a.map((v, i) => v + d[i] * from), long = (n * (to - from)) / M; if (long < 0.01 || this.depthOf(p[0] | 0, p[2] | 0) < 40) return;
    for (let i = 0; i < 3; i++) { O.m[i * 3] = r[i] * 4096 | 0; O.m[i * 3 + 1] = u[i] * 4096 | 0; O.m[i * 3 + 2] = f[i] * 4096 * long | 0; O.t[i] = p[i] | 0; }
    mulMatrix(this.cam.view, O, MV); this.g.draw(model, MV, { bias: -1, tint: 0x808080, ...o });
  }

  flag() {
    const g = this.g, t = this.t, F = W.FLAGPOLE, x = F.x * M | 0, z = F.z * M | 0, y = -(W.ground(F.x, F.z)) * M | 0;
    if (this.depthOf(x, z) < 200) return;
    const pole = this._pole || (this._pole = (() => { const b = new W.Builder(); b.box(-0.05, 0, -0.05, 0.05, 6.4, 0.05, null, { col: rgb(220, 220, 214), shade: [128, 128, 100, 90] }); return b.done(); })());
    this.object(pole, x, y, z, 0);
    const n = 4, q = this._flag || (this._flag = { v: new Int16Array((n + 1) * 6), faces: Array.from({ length: n }, (_, i) => ({ i: [i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 3], tex: TEX.parts, uv: uvRect(TEX.parts, i * 8, 32, 8, 16), c: [0, 0, 0, 0], both: true })) });
    for (let i = 0; i <= n; i++) {
      const w = (rsin(t * 110 - i * 700) * i * 9) >> 12, X = x + i * 50, k = 118 + ((rsin(t * 110 - i * 700 + 900) * 34) >> 12);
      q.v.set([X, y - 6.2 * M + ((i * i * 3) >> 0), z + w, X, y - 5.1 * M + i * i * 3, z + w + 8], i * 6);
      for (const [f, a, b] of [[i, 0, 2], [i - 1, 1, 3]]) if (q.faces[f]) { q.faces[f].c[a] = q.faces[f].c[b] = rgb(k, k, k); }
    }
    g.draw(q, this.cam.view, { tint: 0x808080 });
  }

  smoke() {
    const g = this.g, x = (W.CABIN.x - 1.4) * M, z = (W.CABIN.z - 0.65) * M, y = -(W.ground(W.CABIN.x + 3, W.CABIN.z) + W.CABIN.h + W.CABIN.rise + 0.9) * M;
    g.gte.setMatrix(this.cam.view);
    for (let i = 0; i < 6; i++) {
      const a = (this.t + i * 22) % 132, k = 60 - (a * 60 / 132) | 0;
      g.billboard(TEX.puff, x + a * 2.1 | 0, y - a * 3 | 0, z + ((rsin(a * 40 + i * 900) * 14) >> 12) | 0, 50 + a * 2, 50 + a * 2, { semi: 2, color: rgb(k, k, k), noFog: true });
    }
  }

  lamps(k) {
    const g = this.g;
    g.gte.setMatrix(this.cam.view);
    const fl = 0.92 + 0.08 * rsin(this.t * 300) / 4096, c = (r, q, b) => rgb((r * k * fl) | 0, (q * k * fl) | 0, (b * k * fl) | 0);
    const J = W.JETTY, lx = (J.tx0 + 0.2) * M | 0, lz = (J.tz - 0.25) * M | 0, ly = -(J.h + 1.85) * M | 0;
    g.billboard(TEX.glow, lx, ly + 150, lz, 300, 300, { semi: 2, color: c(128, 92, 44), noFog: true, noTint: true, bias: -14 });
    g.billboard(TEX.glow, lx, -ly + 260, lz, 200, 420, { semi: 2, color: c(66, 44, 20), noFog: true, noTint: true, sec: OT.WATER, shift: 11 });
    const cy = -(W.ground(W.CABIN.x + 3, W.CABIN.z)) * M | 0, cx = (W.CABIN.x + W.CABIN.w / 2 + 0.1) * M | 0;
    for (const dz of [-1.47, 1.47]) g.billboard(TEX.glow, cx, cy - 1.46 * M + 100 | 0, (W.CABIN.z + dz) * M | 0, 200, 200, { semi: 2, color: c(128, 88, 36), noFog: true, noTint: true, bias: -10 });
  }

  rain(k) {
    const g = this.g, r = this.rng, n = (46 * k) | 0;
    for (let i = 0; i < n; i++) {
      const x = r.int(340), y = r.int(230) - 10, l = 10 + r.int(16);
      g.line(x, y, x - 3, y + l, 0x181410, { c1: 0x584c44, semi: 2, sec: OT.FRONT, z: 8 });
    }
  }

  // --- Below the surface ------------------------------------------------------------
  underwater() {
    const g = this.g, cam = this.cam, t = this.t, e = this.env;
    g.lodZ = g.fogNear + (g.fogFar - g.fogNear) * 0.55;      // past this the murk hides the texture anyway
    g.litFog = true;
    cam.update();
    // Backdrop: light from above, murk below. It replaces the screen clear.
    const hy = 120 - Math.round((g.gte.H * rsin(cam.pitch)) / Math.max(1, rcos(cam.pitch)));
    g.grad(0, hy - 260, 320, 200, e.top, e.top, lerpRgb(e.top, e.fog, 2600), lerpRgb(e.top, e.fog, 2600), { sec: OT.SKY, z: 14 });
    g.grad(0, hy - 60, 320, 70, lerpRgb(e.top, e.fog, 2600), lerpRgb(e.top, e.fog, 2600), e.fog, e.fog, { sec: OT.SKY, z: 14 });
    g.tile(0, Math.max(0, hy + 10), 320, 240, e.fog, { sec: OT.SKY, z: 15 });
    const list = this.slices(1);
    if (g.t.clutCycle) cyclePalette(g.gpu, TEX.caustic, t >> 2, 200, 236, 206);
    for (const s of list) g.draw(W.BEDMESH_U[s], cam.view, { bias: 24, sub: 1500, tint: 0x808080 });

    // The surface seen from below: one moving pattern, added on top.
    const vm = cam.view.m, vt = cam.view.t, lk = e.light;
    for (const s of list) {
      const src = W.WATERMESH[s].v, F = rayFaces[s].faces;
      for (const f of F) {
        const bx = (src[f.i[0] * 3] >> 3) & ~63, bz = (src[f.i[0] * 3 + 2] >> 3) & ~63;
        for (let k = 0; k < f.i.length; k++) {
          const i = f.i[k], x = src[i * 3], z = src[i * 3 + 2], d = Math.max(0, vt[2] + ((vm[6] * x + vm[8] * z) >> 12));
          const w = Math.max(0, (118 - (d >> 4)) * lk) | 0;
          f.c[k] = rgb(w, w, w);
          f.uv[k * 2] = ((x >> 3) - bx + (t >> 1) + 64) & 255; f.uv[k * 2 + 1] = ((z >> 3) - bz + (t >> 2) + 64) & 255;
        }
      }
      g.draw(rayFaces[s], cam.view, { bias: 60, sub: 1500, noFog: true });
    }

    g.gte.setMatrix(cam.view);
    for (const w of W.WEEDS) {
      const vz = this.depthOf(w.x, w.z);
      if (vz < 150 || vz > g.fogFar) continue;
      g.billboard(w.t, w.x, w.y, w.z, w.w, Math.min(w.h, w.y), { mir: w.mir, sway: (rsin(t * 22 + w.ph) * 52) >> 12 });
    }
    for (const R of W.REEDS) {
      const vz = this.depthOf(R.x, R.z);
      if (vz > 150 && vz < g.fogFar) g.billboard(TEX.reeds, R.x, R.y, R.z, R.w, R.y, { mir: R.mir, v0: 30 });
    }
    for (const L of W.LILIES) this.flatQuad(TEX.lily, L.x, 2, L.z, L.w >> 1, 0x405040, OT.WORLD, { ry: L.ph, bias: 4 });
    for (const R of W.ROCKS) if (R.under) this.object(R.model, R.x, R.y, R.z, R.ry, { s: R.s, sub: 320, cuts: 1, tint: 0x808080 });
    for (const P of W.STAKES) this.object(P.model, P.x, P.y, P.z, P.ry, { rz: P.lean, sub: 320, cuts: 1, tint: 0x808080 });
    this.eelTrap(W.TRAP.deep);
    const B = this.boat || W.MOORING; this.object(W.BOAT, B.x * M | 0, 14 + this.bob, B.z * M | 0, B.yaw - 1024, { rz: (rsin(t * 26) * 26) >> 12, sub: 320, cuts: 1, bias: -4, tint: mulRgb(e.tint, 0x586458) });       // from below: a dark shape on the light
    this.object(W.BOAT, W.WRECK.x, W.WRECK.y, W.WRECK.z, 700, { rz: 420, rx: 90, sub: 320, cuts: 1, tint: mulRgb(e.tint, 0x506058) });
    for (const z of [W.JETTY.z0 + 0.2, W.JETTY.z1 - 0.2]) for (let x = W.JETTY.x0 + 4; x < W.JETTY.x1; x += 2.17) {
      const X = x * M | 0, Z = z * M | 0;
      if (this.depthOf(X, Z) > 120) { g.gte.setMatrix(cam.view); g.billboard(TEX.bark, X, W.depthAt(x, z) * M | 0, Z, 26, W.depthAt(x, z) * M | 0); }
    }
    this.shafts(lk);
    this.motes(lk);
  }

  shafts(lk) {                 // sunbeams: tall shaded triangles, added to the picture
    const g = this.g, cam = this.cam, t = this.t;
    g.gte.setMatrix(cam.view);
    const bx = Math.round(cam.x / 700), bz = Math.round(cam.z / 700);
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
      const gx = bx + i, gz = bz + j, h = (Math.imul(gx * 73 + gz * 151, 2654435761) >>> 20) & 4095;
      if (h > 900) continue;
      const x = gx * 700 + (h & 255), z = gz * 700 + (h >> 4), k = ((rsin(t * 16 + h * 5) + 4096) * 30 * lk) >> 13;
      if (k < 3 || !g.gte.point(x, 0, z)) continue;
      const x0 = g.gte.x, y0 = Math.max(-300, g.gte.y), sz = g.gte.z, w = (70 * g.gte.scale(sz)) >> 16;
      if (sz > g.fogFar || !g.gte.point(x + 260, 5 * M, z + 120)) continue;
      const x1 = g.gte.x, y1 = Math.min(500, g.gte.y), c = rgb(k * 0.8 | 0, k, k * 0.76 | 0);
      if (!g.room(10)) return;
      const R = g.ram, q = g.pp, xy = (X, Y) => ((X & 0xffff) | Y << 16) >>> 0;
      let p = q + 1;
      R[p++] = 0xe1000000 | (g.t.dither ? 0x200 : 0) | 1 << 5;
      R[p++] = (0x3a000000 | c) >>> 0; R[p++] = xy(x0 - w, y0); R[p++] = c; R[p++] = xy(x0 + w, y0);
      R[p++] = 0; R[p++] = xy(x1 - w * 2, y1); R[p++] = 0; R[p++] = xy(x1 + w * 2, y1);
      g.add(OT.WORLD, sz >> 4, p - q - 1);
    }
  }

  motes(lk) {                  // drifting specks: single pixels, wrapped round the camera
    const g = this.g, cam = this.cam, t = this.t;
    g.gte.setMatrix(cam.view);
    for (let i = 0; i < 46; i++) {
      const wrap = (v, c) => c + (((v - c) % 1000) + 1500) % 1000 - 500;
      const x = wrap(i * 377 + (t >> 1), cam.x), y = cam.y + ((i * 211 + (t >> 2)) % 600) - 300, z = wrap(i * 613 - (t >> 2), cam.z);
      if (y < 0 || !g.gte.point(x | 0, y | 0, z | 0)) continue;
      const k = (Math.max(30, 150 - (g.gte.z >> 3)) * lk) | 0, s = g.gte.z < 260 ? 2 : 1;
      g.tile(g.gte.x, g.gte.y, s, s, rgb(k * 0.8 | 0, k, k * 0.8 | 0), { sec: OT.WORLD, z: g.gte.z >> 4, semi: 2 });
    }
  }

  // The picture is used as its own texture: narrow strips of the frame that was
  // just drawn are copied back a few pixels to one side, by a travelling wave.
  // Reading ahead of the write position keeps the copy from eating itself.
  wobble(amount = 3) {
    const g = this.g, R = g.ram, by = g.buf ? 240 : 0, t = this.t;
    if (!g.t.wobble) return;
    const tp0 = (by >> 8) << 4 | 2 << 7, H = 4;
    for (let y = 0; y < 240; y += H) {
      const s = ((rsin(y * 46 + t * 80) + 4096) * amount) >> 13;
      if (!s || !g.room(10)) continue;
      const q = g.pp, vy = by + y, page = (vy >> 8) << 4 | 2 << 7;
      let p = q + 1;
      R[p++] = 0xe1000000 | page;
      R[p++] = 0x65808080; R[p++] = y << 16; R[p++] = ((vy & 255) << 8 | s) >>> 0; R[p++] = H << 16 | (256 - s);
      R[p++] = 0xe1000000 | page | 4;
      R[p++] = 0x65808080; R[p++] = (y << 16) | (256 - s); R[p++] = (vy & 255) << 8; R[p++] = H << 16 | (64 - s);
      g.add(OT.FRONT, 15, p - q - 1);
    }
    return tp0;
  }

  // Blends the previous frame over this one: cheap motion blur.
  ghost() {
    const g = this.g, R = g.ram, py = g.buf ? 0 : 240;
    if (!g.room(20)) return;
    for (const [x, u, w] of [[0, 0, 256], [256, 4, 64]]) {
      for (let y = 0; y < 240;) {
        const vy = py + y, h = Math.min(240 - y, 256 - (vy & 255)), q = g.pp;
        let p = q + 1;
        R[p++] = 0xe1000000 | (vy >> 8) << 4 | 2 << 7 | u;
        R[p++] = 0x66808080; R[p++] = y << 16 | x; R[p++] = (vy & 255) << 8; R[p++] = h << 16 | w;
        g.add(OT.FRONT, 14, p - q - 1);
        y += h;
      }
    }
  }
}
