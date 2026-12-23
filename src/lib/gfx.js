// The drawing library: what sits between the game and the two chips.
//
// Each frame it clears an ordering table, transforms models with the GTE,
// writes GP0 packets into main memory, links each packet into the table by
// average depth, then lets DMA walk the table from far to near.
//
// Most of the console's famous workarounds live here. The `tricks` switches
// turn each one off, so the debug menu can show what it was hiding.

import { matrix, rsin } from '../hw/gte.js';

// The table is split into sections that are always painted in this order,
// whatever the depths say. That is how a lake can lie on top of its own bed
// and its reflections without a depth buffer.
const SECTIONS = [['HUD', 16], ['FRONT', 16], ['WORLD', 1024], ['WATER', 16], ['MIRROR', 256], ['BED', 256], ['SKY', 16]];
export const OT = {};
let total = 0;
for (const [name, size] of SECTIONS) { OT[name] = { base: total, size }; total += size; }
export const OT_TOTAL = total;

const RAM_WORDS = (2 * 1024 * 1024) >> 2;
const PRIM_WORDS = 34816;                       // 136 KB per frame, two of them
const OT_AT = [0x60000, 0x60000 + OT_TOTAL];
const PRIM_AT = [0x60000 + OT_TOTAL * 2, 0x60000 + OT_TOTAL * 2 + PRIM_WORDS];

export const TICKS_PER_SEC = 33868800;

export const TRICKS = {
  snap: true, dither: true,                                 // two things the hardware does whether you like it or not
  subdivide: true, clip: true, seams: true, clutFog: true, lodFlat: true, sections: true,   // and what the developers did about the rest
  mirror: true, wobble: true, clutCycle: true,
};
// With `sections` off everything shares one table, as a first attempt would.
const ONE_TABLE = new Map([[OT.WATER, 7], [OT.MIRROR, 2], [OT.BED, 3]]);

const MAXV = 1400;
const VX = new Float64Array(MAXV), VY = new Float64Array(MAXV), VZ = new Int32Array(MAXV);
const LR = new Int32Array(MAXV), LG = new Int32Array(MAXV), LB = new Int32Array(MAXV);
// One subdivided polygon: up to 8 x 8 pieces.
const CUT = 81, GN = CUT + 12;            // the last places hold one clipped outline
const GX = new Float64Array(GN), GY = new Float64Array(GN), GZ = new Int32Array(GN);
const GU = new Uint8Array(GN), GV = new Uint8Array(GN), GC = new Uint32Array(GN);
const IX = new Int32Array(81), IY = new Int32Array(81), IZ = new Int32Array(81);   // the same corners before the divide
const NEAR_MT = matrix();
// Clipping: a corner is [x, y, z, u, v, r, g, b]. A polygon may not reach past
// 480 x 250 pixels from the middle, since the chip refuses 1024 x 512 and more.
const PLANES = [(p, H) => p[2] * 2 - H - 2, (p, H) => p[2] * 480 - p[0] * H, (p, H) => p[2] * 480 + p[0] * H, (p, H) => p[2] * 250 - p[1] * H, (p, H) => p[2] * 250 + p[1] * H];

const mul8 = (a, b) => { const v = (a * b) >> 7; return v > 255 ? 255 : v; };
export const rgb = (r, g, b) => (r | g << 8 | b << 16) >>> 0;
// Texture window word for a tile whose sides are a power of two.
export const winFor = (t) => (0xe2000000 | (~(t.w - 1) & 255) >> 3 | ((~(t.h - 1) & 255) >> 3) << 5 | (t.u >> 3) << 10 | (t.v >> 3) << 15) >>> 0;
export const mulRgb = (c, k) => (mul8(c & 255, k & 255) | mul8((c >> 8) & 255, (k >> 8) & 255) << 8 | mul8((c >> 16) & 255, (k >> 16) & 255) << 16) >>> 0;
export const lerpRgb = (a, b, t) => {        // t: 0..4096, as the GTE's depth-cue instruction
  const f = (s) => { const x = (a >> s) & 255; return (x + ((((b >> s) & 255) - x) * t >> 12)) << s; };
  return (f(0) | f(8) | f(16)) >>> 0;
};

export class Gfx {
  constructor(gpu, gte) {
    this.gpu = gpu; this.gte = gte;
    this.ram = new Uint32Array(RAM_WORDS);
    this.t = { ...TRICKS };
    this.buf = 0;
    this.pp = PRIM_AT[0]; this.pend = this.pp + PRIM_WORDS;
    this.ot = OT_AT[0];
    this.dropped = 0; this.prims = 0; this.cpu = 0;
    this.fogNear = 2560; this.fogFar = 9000; this.fogColor = rgb(120, 130, 140);
    this.clearColor = 0;
    this.tint = rgb(128, 128, 128);
    this.view = null;
    this.limit = Infinity;
    this.lodZ = 28 * 128;
    this.litFog = false;
    this.own = null;
    this.last = { cpu: 0, gpu: 0, prims: 0, words: 0, verts: 0, dropped: 0, vblanks: 2, pixels: 0 };
  }

  // --- Frame -----------------------------------------------------------------
  begin() {
    this.buf ^= 1;                            // write into the buffers that are not on screen
    this.pp = PRIM_AT[this.buf]; this.pend = this.pp + PRIM_WORDS;
    this.ot = OT_AT[this.buf];
    const R = this.ram;
    R[this.ot] = 0xffffff;                    // DMA channel 6 writes the empty table backwards
    for (let i = 1; i < OT_TOTAL; i++) R[this.ot + i] = (this.ot + i - 1) << 2;
    this.dropped = 0; this.prims = 0; this.cpu = OT_TOTAL + 9000; this.own = null;
    this.gte.ticks = 0;
    this.gte.subpixel = !this.t.snap;
  }

  // Links the packet that was just written at pp + 1 .. pp + n.
  add(sec, z, n) {
    if (!this.t.sections && ONE_TABLE.has(sec)) { z <<= ONE_TABLE.get(sec); sec = OT.WORLD; }
    const R = this.ram, L = sec === OT.WORLD ? this.own : null;
    let e;
    if (L) { z -= L.z0; e = L.at + (z < 0 ? 0 : z >= L.n ? L.n - 1 : z | 0); } else e = this.ot + sec.base + (z < 0 ? 0 : z >= sec.size ? sec.size - 1 : z | 0);
    R[this.pp] = ((n << 24) | R[e]) >>> 0;
    R[e] = this.pp << 2;
    this.pp += n + 1;
    this.prims++;
    this.cpu += 26 + n * 3;
  }

  // A figure gets a sorting table of its own. The main one has a slot per 12 cm:
  // too coarse for hair on a head. This one has a slot per unit (8 mm), lives in
  // packet memory for one frame, and is hung into the main table as one piece.
  openTable(n, z0) {
    if (this.own || !this.room(n)) return false;
    const R = this.ram, at = this.pp;
    for (let i = 1; i < n; i++) R[at + i] = (at + i - 1) << 2;
    this.pp += n; this.cpu += n;
    this.own = { at, n, z0 };
    return true;
  }
  closeTable(z) {
    const R = this.ram, L = this.own, W = OT.WORLD, e = this.ot + W.base + (z < 0 ? 0 : z >= W.size ? W.size - 1 : z | 0);
    R[L.at] = R[e]; R[e] = (L.at + L.n - 1) << 2;
    this.own = null;
  }

  room(n) {
    if (this.pp + n + 1 <= this.pend) return true;
    this.dropped++;                           // out of packet memory: the polygon is simply lost
    return false;
  }

  // Sends the frame to the graphics chip and shows the previous one.
  end({ clear = true, color = this.clearColor } = {}) {
    const gpu = this.gpu, R = this.ram, by = this.buf ? 240 : 0;
    const env = this.pp;
    let p = env + 1;
    R[p++] = 0xe3000000 | (by << 10);                       // drawing area: the hidden buffer
    R[p++] = 0xe4000000 | ((by + 239) << 10) | 319;
    R[p++] = 0xe5000000 | ((by & 0x7ff) << 11);
    R[p++] = 0xe1000000 | (this.t.dither ? 0x200 : 0);
    R[p++] = 0xe2000000; R[p++] = 0xe6000000;
    if (clear) { R[p++] = 0x02000000 | color; R[p++] = by << 16; R[p++] = (240 << 16) | 320; }
    R[env] = (((p - env - 1) << 24) | ((this.ot + OT_TOTAL - 1) << 2)) >>> 0;
    this.pp = p;

    this.listAt = env << 2;
    gpu.clearStats();
    gpu.drawList(R, env << 2, this.limit);
    const st = gpu.stats;
    // CPU and GPU work side by side; the frame takes as long as the slower one.
    const cpu = this.cpu + this.gte.ticks, busy = Math.max(cpu, st.ticks);
    this.last = {
      cpu, gpu: st.ticks, prims: this.prims, words: this.pp - PRIM_AT[this.buf], polys: st.polys,
      dropped: this.dropped, pixels: st.pixels, busy,
    };
    gpu.disp.x = 0; gpu.disp.y = by; gpu.disp.w = 320; gpu.disp.h = 240; gpu.disp.depth24 = false;
    return busy;
  }

  // --- Pictures from video memory --------------------------------------------
  // The pause menu needs the last picture behind it, but not a whole lake drawn
  // 30 times a second. So the frame is copied to the spare corner that holds the
  // cabin's backgrounds when you are indoors, and used as a 15-bit texture.
  // Black in it is colour 0, which a texture leaves out, so the screen has to be
  // cleared to black first: otherwise the picture before it shows through.
  snapshot() { this.gpu.copy(0, this.buf ? 240 : 0, 640, 0, 320, 240); }
  drawSnapshot(color = 0x404040) {
    for (const [page, x, w] of [[10, 0, 256], [14, 256, 64]]) {
      if (!this.room(5)) return;
      const R = this.ram, q = this.pp;
      let p = q + 1;
      R[p++] = 0xe1000000 | page | 2 << 7 | (this.t.dither ? 0x200 : 0);
      R[p++] = (0x64000000 | color) >>> 0; R[p++] = x; R[p++] = 0; R[p++] = 240 << 16 | w;
      this.add(OT.SKY, 15, p - q - 1);
    }
  }

  // A piece of such a background as a polygon, so that it can turn: four corners, top left, top right, bottom left, bottom right.
  cutout(vx, clut, x, y, w, h, C, color, { z = 0, sec = OT.HUD } = {}) {
    if (!this.room(9)) return;
    const at = vx + (x >> 1), page = at >> 6, u = ((at - (page << 6)) << 1) + (x & 1), R = this.ram, q = this.pp, xy = (c) => ((c[0] & 0xffff) | c[1] << 16) >>> 0; let p = q + 1;
    R[p++] = (0x2c000000 | color) >>> 0; R[p++] = xy(C[0]); R[p++] = (clut << 16 | y << 8 | u) >>> 0; R[p++] = xy(C[1]); R[p++] = ((page | 1 << 7) << 16 | y << 8 | (u + w)) >>> 0; R[p++] = xy(C[2]); R[p++] = (y + h) << 8 | u; R[p++] = xy(C[3]); R[p++] = (y + h) << 8 | (u + w);
    this.add(sec, z, p - q - 1);
  }

  // Part of an 8-bit background that was uploaded at VRAM column `vx`. A texture
  // page reaches 256 texels across, so wide pieces are split at the page edge.
  backdrop(vx, clut, x, y, w, h, { color = 0x808080, sec = OT.SKY, z = 15, at: shift = 0 } = {}) {   // `at` moves it sideways on the screen
    while (w > 0) {
      const at = vx + (x >> 1), page = at >> 6, u = ((at - (page << 6)) << 1) + (x & 1), n = Math.min(w, 256 - u);
      if (!this.room(5)) return;
      const R = this.ram, q = this.pp;
      let p = q + 1;
      R[p++] = 0xe1000000 | page | 1 << 7 | (this.t.dither ? 0x200 : 0);
      R[p++] = (0x64000000 | color) >>> 0; R[p++] = (y << 16 | ((x + shift) & 0xffff)) >>> 0; R[p++] = (clut << 16 | y << 8 | u) >>> 0; R[p++] = h << 16 | n;
      this.add(sec, z, p - q - 1);
      x += n; w -= n;
    }
  }

  // Runs the last frame's list again, but stops after `n` packets.
  replay(n) {
    const by = this.buf ? 240 : 0, V = this.gpu.vram;
    for (let y = 0; y < 240; y++) V.fill(0, (by + y) * 1024, (by + y) * 1024 + 320);
    this.gpu.clearStats();
    this.gpu.drawList(this.ram, this.listAt, n);
    return this.gpu.stats.packets;
  }

  // --- Palette fog -----------------------------------------------------------
  // A textured polygon can only be darkened, not faded to a colour. So every
  // world palette is stored 16 times, each copy closer to the fog colour, and
  // a polygon far away simply points at a later copy. It costs no drawing time,
  // and the price is that the fog arrives in visible steps.
  setFog(near, far, color) {
    this.fogNear = near; this.fogFar = far; this.fogColor = color;
  }

  fogLevel(z) {
    if (z <= this.fogNear) return 0;
    const l = (((z - this.fogNear) * 16) / (this.fogFar - this.fogNear)) | 0;
    return l > 15 ? 15 : l;
  }

  fogT(z) {
    if (z <= this.fogNear) return 0;
    const t = (((z - this.fogNear) * 4096) / (this.fogFar - this.fogNear)) | 0;
    return t > 4096 ? 4096 : t;
  }

  clut(tex, level) {
    return tex.fogged ? tex.clut + ((this.t.clutFog ? level : 0) << 6) : tex.clut;
  }

  // --- Models ----------------------------------------------------------------
  // model: { v: Int16Array xyz, n?: Int16Array normals, faces: [...] }
  // face:  { i: [a, b, c, d?] in Z order, tex, uv: [u,v x 4], c: [colour x 4], semi, both }
  draw(model, mt, o = {}) {
    const gte = this.gte, faces = model.faces;
    const nv = model.v.length / 3;
    gte.setMatrix(mt);
    gte.batch(o.v || model.v, nv, VX, VY, VZ);
    const lit = o.lit && model.n;
    if (lit) {
      const n = model.n;
      for (let i = 0, k = 0; i < nv; i++, k += 3) {
        const c = gte.light(n[k], n[k + 1], n[k + 2], 128, 128, 128);
        LR[i] = c & 255; LG[i] = (c >> 8) & 255; LB[i] = (c >> 16) & 255;
      }
    }
    const sec = o.sec || OT.WORLD, bias0 = o.bias || 0, shift = o.shift === undefined ? 4 : o.shift;
    const tint = o.tint === undefined ? this.tint : o.tint;
    const sub = o.sub || 0, most = o.cuts || 3, noFog = o.noFog, maxZ = o.maxZ || 0x7fffffff, clipOnly = o.clipOnly;
    const col = [0, 0, 0, 0];
    this.cpu += faces.length * 34;
    let scaled = -1;
    for (let f = 0; f < faces.length; f++) {
      const F = faces[f], I = F.i, quad = I.length === 4, bias = bias0 - (F.lift || 0);   // lift: slots closer than it is
      const a = I[0], b = I[1], c = I[2], d = quad ? I[3] : c;
      const za = VZ[a], zb = VZ[b], zc = VZ[c], zd = VZ[d];
      const anyNear = za < 0 || zb < 0 || zc < 0 || zd < 0;
      let out = anyNear;
      if (anyNear) {
        if (za === -2 && zb === -2 && zc === -2 && zd === -2) continue;
        if (!sub || !this.t.subdivide) continue;            // not a surface that gets cut up: it vanishes
      } else {
        const x0 = VX[a], y0 = VY[a];
        const cr = (VX[b] - x0) * (VY[c] - y0) - (VX[c] - x0) * (VY[b] - y0);
        // Corners past the edge of the chip's range are bent, so they cannot tell front from back.
        out = sub > 0 && Math.max(Math.abs(x0), Math.abs(VX[b]), Math.abs(VX[c]), Math.abs(VX[d]), Math.abs(y0), Math.abs(VY[b]), Math.abs(VY[c]), Math.abs(VY[d])) >= 1023;
        if (cr <= 0 && !F.both && !out) {
          if (!quad || (VX[c] - VX[d]) * (VY[b] - VY[d]) - (VX[b] - VX[d]) * (VY[c] - VY[d]) <= 0) continue;
        }
        const mnx = Math.min(x0, VX[b], VX[c], VX[d]), mxx = Math.max(x0, VX[b], VX[c], VX[d]);
        const mny = Math.min(y0, VY[b], VY[c], VY[d]), mxy = Math.max(y0, VY[b], VY[c], VY[d]);
        if (mxx < 0 || mnx > 319 || mxy < 0 || mny > 239) continue;
        if (za > maxZ && zb > maxZ && zc > maxZ && zd > maxZ) continue;
      }
      const fc = F.c, tex = F.tex;
      for (let k = 0; k < (quad ? 4 : 3); k++) {
        let q = fc[k];
        if (lit) { const i = I[k]; q = (mul8(q & 255, LR[i]) | mul8((q >> 8) & 255, LG[i]) << 8 | mul8((q >> 16) & 255, LB[i]) << 16) >>> 0; }
        // Textured faces get their time-of-day colour from the palette.
        if (!tex || !tex.fogged) q = mulRgb(q, tint);
        col[k] = q;
      }
      if (sub && this.t.subdivide && (anyNear || !clipOnly)) {
        let mn = Math.min(za < 0 ? 0 : za, zb < 0 ? 0 : zb, zc < 0 ? 0 : zc, zd < 0 ? 0 : zd);
        const lv = Math.min(most, F.cuts || 3, mn < sub ? (mn < sub >> 1 ? (anyNear || mn < sub >> 2 ? 3 : 2) : 1) : 0);
        if (lv) {
          // The coarse polygon goes underneath first, so that the hairline
          // cracks between pieces of different sizes show its colour, not sky.
          if (!anyNear && this.t.seams && tex && !F.semi && !F.open) this.face(F, a, b, c, d, quad, col, tex, sec, (Math.max(za, zb, zc, zd) >> shift) + bias + 2, noFog, (za + zb + zc + zd) >> 2, true);
          if (scaled < 0) scaled = this.nearScale(mt);
          this.pieces(model, o.v || model.v, F, quad, col, lv, sec, bias, shift, noFog, scaled, out);
          continue;
        }
      }
      const z = quad ? (za + zb + zc + zd) >> 2 : ((za + zb + zc) * 1365) >> 12;
      this.face(F, a, b, c, d, quad, col, tex, sec, (z >> shift) + bias, noFog, z);
    }
    if (scaled > 0) gte.setMatrix(mt);
  }

  face(F, a, b, c, d, quad, col, tex, sec, otz, noFog, z, under = false) {
    if (!this.room(16)) return;
    const R = this.ram, q = this.pp;
    let p = q + 1;
    const semi = F.semi ? 0x02000000 : 0;
    const xy = (i) => ((VX[i] & 0xffff) | VY[i] << 16) >>> 0;
    // Far away the texture is noise anyway: swap it for its average colour,
    // which saves a third of the set-up time and half of the filling.
    const flat = tex && (under || (F.lod && this.t.lodFlat && z > this.lodZ));
    if (tex && !flat) {
      const uv = F.uv, cl = this.clut(tex, noFog ? 0 : this.fogLevel(z)) << 16, tp = (tex.tp | (F.semi ? (F.semi - 1) << 5 : 0)) << 16;
      if (F.win) R[p++] = F.win;                            // texture window: repeat a small tile
      R[p++] = ((quad ? 0x3c000000 : 0x34000000) | semi | col[0]) >>> 0; R[p++] = xy(a); R[p++] = (cl | uv[1] << 8 | uv[0]) >>> 0;
      R[p++] = col[1]; R[p++] = xy(b); R[p++] = (tp | uv[3] << 8 | uv[2]) >>> 0;
      R[p++] = col[2]; R[p++] = xy(c); R[p++] = uv[5] << 8 | uv[4];
      if (quad) { R[p++] = col[3]; R[p++] = xy(d); R[p++] = uv[7] << 8 | uv[6]; }
      if (F.win) R[p++] = 0xe2000000;
    } else {
      const k = (i, n) => {
        let v = col[n];
        // Fog first, baked light on top, the way the fogged palettes do it: so the
        // plain colour takes over from the texture without a visible edge. On land
        // the light then lets go with distance, and the hills end in clear fog.
        if (flat && !under && !noFog) {
          const z1 = VZ[i], t = this.fogT(z1);
          if (!this.litFog && z1 > this.lodZ) v = lerpRgb(v, 0x808080, Math.min(4096, ((z1 - this.lodZ) * 4096) / Math.max(1, this.fogFar - this.lodZ) | 0));
          return mulRgb(lerpRgb(mulRgb(tex.avg, this.tint), this.fogColor, this.litFog ? Math.min(3840, t) : t), v);
        }
        if (flat) v = mulRgb(mulRgb(v, tex.avg), this.tint);
        return noFog ? v : lerpRgb(v, this.fogColor, this.fogT(VZ[i]));
      };
      if (semi) R[p++] = 0xe1000000 | (this.t.dither ? 0x200 : 0) | (F.semi - 1) << 5;
      R[p++] = ((quad ? 0x38000000 : 0x30000000) | semi | k(a, 0)) >>> 0; R[p++] = xy(a);
      R[p++] = k(b, 1); R[p++] = xy(b); R[p++] = k(c, 2); R[p++] = xy(c);
      if (quad) { R[p++] = k(d, 3); R[p++] = xy(d); }
    }
    this.add(sec, otz, p - q - 1);
  }

  // The divide overflows when a point is closer than half the distance to the
  // projection plane: 1.1 m here, and three times that when zoomed in. The limit
  // counts units, not metres. So close polygons go through a matrix that is four
  // times larger: the perspective cancels out, and the limit is 0.27 m.
  nearScale(mt) {
    if (!this.t.clip) return 0;
    let k = 2, top = 0;
    for (let i = 0; i < 9; i++) top = Math.max(top, Math.abs(mt.m[i]));
    while (k > 0 && top << k > 32767) k--;                  // matrix elements are 16 bits wide
    for (let i = 0; i < 9; i++) NEAR_MT.m[i] = mt.m[i] << k;
    for (let i = 0; i < 3; i++) NEAR_MT.t[i] = mt.t[i] << k;
    this.gte.setMatrix(NEAR_MT);
    return k;
  }

  // Cuts a polygon that is close to the camera into 2x2, 4x4 or 8x8 pieces.
  // Each piece is mapped on its own, so textures bend less. Pieces that cross
  // the near limit, or are too large for the graphics chip, are clipped.
  pieces(model, V, F, quad, col, lv, sec, bias, shift, noFog, k, near) {
    const cull = near && !F.both;
    const n = 1 << lv, n2 = lv * 2, gte = this.gte, I = F.i, tex = F.tex, uv = F.uv;
    const a = I[0] * 3, b = I[1] * 3, c = I[2] * 3, d = (quad ? I[3] : I[2]) * 3;
    const c0 = col[0], c1 = col[1], c2 = col[2], c3 = quad ? col[3] : col[2];
    const w = n + 1;
    if (near && this.outside([a, b, c, d].map((g) => { gte.point(V[g], V[g + 1], V[g + 2]); return [gte.ix, gte.iy, gte.iz]; }))) return;
    for (let j = 0, g = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++, g++) {
        const k0 = (n - i) * (n - j), k1 = i * (n - j), k2 = (n - i) * j, k3 = i * j;
        const mix = (p0, p1, p2, p3) => (p0 * k0 + p1 * k1 + p2 * k2 + p3 * k3) >> n2;
        // Corners stay on the two triangles that the chip makes of a whole quad.
        // On a smooth curve instead, the underlay would stick out in places.
        const s = i + j - n, on = quad ? (o) => (s <= 0 ? V[a + o] * -s + V[b + o] * i + V[c + o] * j : V[d + o] * s + V[b + o] * (n - j) + V[c + o] * (n - i)) >> lv : (o) => mix(V[a + o], V[b + o], V[c + o], V[d + o]);
        gte.point(on(0), on(1), on(2));
        GX[g] = gte.x; GY[g] = gte.y; GZ[g] = gte.near ? -1 : gte.z; IX[g] = gte.ix; IY[g] = gte.iy; IZ[g] = gte.iz;
        if (tex) { GU[g] = mix(uv[0], uv[2], uv[4], quad ? uv[6] : uv[4]); GV[g] = mix(uv[1], uv[3], uv[5], quad ? uv[7] : uv[5]); }
        GC[g] = (mix(c0 & 255, c1 & 255, c2 & 255, c3 & 255) | mix((c0 >> 8) & 255, (c1 >> 8) & 255, (c2 >> 8) & 255, (c3 >> 8) & 255) << 8
          | mix((c0 >> 16) & 255, (c1 >> 16) & 255, (c2 >> 16) & 255, (c3 >> 16) & 255) << 16) >>> 0;
      }
    }
    gte.ticks += w * w * 34;
    // Ground that reaches behind the camera gets its underlay here, as the two clipped triangles it is made of.
    if (near && quad && F.lod && tex && this.t.seams) {
      const e = [0, n, n * w, n * w + n], was = e.map((g) => GC[g]), under = { tex: null, both: F.both }, back = bias + 2 + ((Math.max(...e.map((g) => IZ[g])) >> k) >> shift);
      e.forEach((g) => { GC[g] = mulRgb(mulRgb(GC[g], tex.avg), this.tint); });
      this.clipped(under, e[0], e[1], e[2], e[2], sec, back, shift, noFog, k, cull); this.clipped(under, e[1], e[3], e[2], e[2], sec, back, shift, noFog, k, cull);
      e.forEach((g, q) => { GC[g] = was[q]; });
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const p0 = j * w + i, p1 = p0 + 1, p2 = p0 + w, p3 = p2 + 1;
        const near = GZ[p0] < 0 || GZ[p1] < 0 || GZ[p2] < 0 || GZ[p3] < 0;
        if (near && GZ[p0] < 0 && GZ[p1] < 0 && GZ[p2] < 0 && GZ[p3] < 0) continue;
        const mnx = Math.min(GX[p0], GX[p1], GX[p2], GX[p3]), mxx = Math.max(GX[p0], GX[p1], GX[p2], GX[p3]);
        const mny = Math.min(GY[p0], GY[p1], GY[p2], GY[p3]), mxy = Math.max(GY[p0], GY[p1], GY[p2], GY[p3]);
        if (!near && (mxx < 0 || mnx > 319 || mxy < 0 || mny > 239)) continue;
        if (near || mnx <= -1024 || mxx >= 1023 || mny <= -1024 || mxy >= 1023 || mxx - mnx > 1000 || mxy - mny > 500) { this.clipped(F, p0, p1, p3, p2, sec, bias, shift, noFog, k, cull); continue; }
        if (cull && (GX[p1] - GX[p0]) * (GY[p2] - GY[p0]) - (GX[p2] - GX[p0]) * (GY[p1] - GY[p0]) <= 0 && (GX[p2] - GX[p3]) * (GY[p1] - GY[p3]) - (GX[p1] - GX[p3]) * (GY[p2] - GY[p3]) <= 0) continue;
        this.piece(F, p0, p1, p2, p3, (GZ[p0] + GZ[p1] + GZ[p2] + GZ[p3]) >> (2 + k), sec, bias, shift, noFog, k);
      }
    }
  }

  // One packet from corners in the G arrays. `p3` is -1 for a triangle.
  piece(F, p0, p1, p2, p3, z, sec, bias, shift, noFog, k) {
    if (!this.room(16)) return;
    const R = this.ram, q = this.pp, tex = F.tex, semi = (F.semi ? 0x02000000 : 0) | (p3 < 0 ? 0 : 0x08000000);
    let p = q + 1;
    const xy = (g) => ((GX[g] & 0xffff) | GY[g] << 16) >>> 0;
    if (tex) {
      const cl = this.clut(tex, noFog ? 0 : this.fogLevel(z)) << 16, tp = (tex.tp | (F.semi ? (F.semi - 1) << 5 : 0)) << 16;
      if (F.win) R[p++] = F.win;
      R[p++] = (0x34000000 | semi | GC[p0]) >>> 0; R[p++] = xy(p0); R[p++] = (cl | GV[p0] << 8 | GU[p0]) >>> 0;
      R[p++] = GC[p1]; R[p++] = xy(p1); R[p++] = (tp | GV[p1] << 8 | GU[p1]) >>> 0;
      R[p++] = GC[p2]; R[p++] = xy(p2); R[p++] = GV[p2] << 8 | GU[p2];
      if (p3 >= 0) { R[p++] = GC[p3]; R[p++] = xy(p3); R[p++] = GV[p3] << 8 | GU[p3]; }
      if (F.win) R[p++] = 0xe2000000;
    } else {
      const c = (g) => (noFog ? GC[g] : lerpRgb(GC[g], this.fogColor, this.fogT(GZ[g] >> k)));
      if (F.semi) R[p++] = 0xe1000000 | (this.t.dither ? 0x200 : 0) | (F.semi - 1) << 5;
      R[p++] = (0x30000000 | semi | c(p0)) >>> 0; R[p++] = xy(p0); R[p++] = c(p1); R[p++] = xy(p1); R[p++] = c(p2); R[p++] = xy(p2);
      if (p3 >= 0) { R[p++] = c(p3); R[p++] = xy(p3); }
    }
    this.add(sec, (z >> shift) + bias, p - q - 1);
  }

  // Are all corners past the same edge of the screen? Then nothing of it shows.
  // This also holds behind the camera, where projecting is impossible.
  outside(P) {
    const H = this.gte.H;
    this.cpu += 70;
    return P.every((p) => p[2] * 2 <= H) || P.every((p) => p[0] * H > p[2] * 161) || P.every((p) => p[0] * H < p[2] * -161) || P.every((p) => p[1] * H > p[2] * 121) || P.every((p) => p[1] * H < p[2] * -121);
  }

  // The graphics chip cannot clip, so the CPU does it, before the divide: walk
  // around the outline, and where an edge crosses a plane, put a corner there.
  // It is slow, but only a handful of pieces per frame need it.
  clipped(F, a, b, c, d, sec, bias, shift, noFog, k, cull) {
    if (!this.t.clip) return;
    const H = this.gte.H;
    let P = [a, b, c, d].map((g) => [IX[g], IY[g], IZ[g], GU[g], GV[g], GC[g] & 255, (GC[g] >> 8) & 255, (GC[g] >> 16) & 255]);
    if (this.outside(P)) return;
    this.cpu += 260;
    for (const side of PLANES) {
      const D = P.map((p) => side(p, H));
      this.cpu += P.length * 12;
      if (D.every((v) => v >= 0)) continue;
      const Q = [];
      for (let i = 0; i < P.length; i++) {
        const j = (i + 1) % P.length;
        if (D[i] >= 0) Q.push(P[i]);
        if (D[i] >= 0 === D[j] >= 0) continue;
        const [p, q, t] = D[i] >= 0 ? [P[i], P[j], D[i] / (D[i] - D[j])] : [P[j], P[i], D[j] / (D[j] - D[i])];   // from the inside out, so neighbours agree
        Q.push(p.map((v, m) => Math.trunc(v + (q[m] - v) * t)));
        this.cpu += 130;
      }
      P = Q;
      if (P.length < 3) return;
    }
    // Back through the chip, with the matrix left out. The first corners of the
    // scratch arrays are in use, so a clipped outline gets its own at the end.
    let area = 0, z = 0;
    P.forEach((p, i) => {
      const g = CUT + i, q = this.gte.project(p[0], p[1], p[2]);
      GX[g] = q[0]; GY[g] = q[1]; GZ[g] = p[2]; GU[g] = p[3]; GV[g] = p[4]; GC[g] = (p[5] | p[6] << 8 | p[7] << 16) >>> 0; z += p[2];
    });
    const n = P.length, z4 = Math.floor(z / n) >> k;
    for (let i = 0; i < n; i++) { const p = CUT + i, q = CUT + (i + 1) % n; area += GX[p] * GY[q] - GX[q] * GY[p]; }
    if (cull && area <= 0) return;
    for (let i = 1; i + 1 < n; i += 2) {                   // a fan of quads, and a triangle if one is left
      if (i + 2 < n) this.piece(F, CUT, CUT + i, CUT + i + 2, CUT + i + 1, z4, sec, bias, shift, noFog, k);
      else this.piece(F, CUT, CUT + i, CUT + i + 1, -1, z4, sec, bias, shift, noFog, k);
    }
  }

  // --- Billboards ------------------------------------------------------------
  // A flat picture that always faces the camera: one transform and one polygon
  // for a whole tree. (x, y, z) is the middle of its bottom edge in world space
  // and the GTE must already hold the view matrix.
  billboard(tex, x, y, z, w, h, o = {}) {
    const gte = this.gte;
    this.cpu += 60;
    gte.ticks += 30;
    if (!gte.point(x, y, z)) return false;
    const sz = gte.z, s = gte.scale(sz);
    if (o.far && sz > o.far) return false;
    const hw = (w * s) >> 17, ph = (h * s) >> 16;
    if (hw < 1 && ph < 2) return false;
    const x0 = gte.x - hw, x1 = gte.x + hw, yb = gte.y, yt = o.flip ? gte.y + ph : gte.y - ph;
    if (x1 < 0 || x0 > 319 || Math.max(yb, yt) < 0 || Math.min(yb, yt) > 239 || !this.room(20)) return false;
    const sway = o.sway ? (o.sway * s) >> 16 : 0;
    const sec = o.sec || OT.WORLD, shift = o.shift === undefined ? 4 : o.shift;
    const R = this.ram, q = this.pp;
    let p = q + 1;
    let c = o.color === undefined ? 0x808080 : o.color;
    if (!tex.fogged && !o.noTint) c = mulRgb(c, this.tint);
    const cl = this.clut(tex, o.noFog ? 0 : this.fogLevel(sz)) << 16;
    const u0 = tex.u + (o.mir ? tex.w - 1 : 0), u1 = tex.u + (o.mir ? 0 : tex.w - 1), v0 = tex.v + (o.v0 || 0), v1 = tex.v + tex.h - 1;
    const xy = (X, Y) => ((X & 0xffff) | Y << 16) >>> 0;
    const lim = (v) => (v < -1024 ? -1024 : v > 1023 ? 1023 : v);
    if (tex.cut && !o.semi && !o.v0) {              // crown and trunk apart: see tools/pack-textures.py
      const [row, a0, a1, b0, b1] = tex.cut, W = x1 - x0, H = yb - yt, cy = yt + Math.round(H * row / tex.h), cs = Math.round(sway * (1 - row / tex.h));
      const X = (t) => (o.mir ? x1 - Math.round(W * t / tex.w) : x0 + Math.round(W * t / tex.w)), page = tex.tp << 16;
      for (const [l, r, y0, y1, s0, s1, w0, w1] of [[a0, a1, yt, cy, sway, cs, 0, row], [b0, b1, cy, yb, cs, 0, row, tex.h]]) {
        const ul = tex.u + l, ur = tex.u + r - 1, vt = (tex.v + w0) << 8, vb = (tex.v + w1 - 1) << 8;
        R[p++] = (0x2c000000 | c) >>> 0;
        R[p++] = xy(lim(X(l) + s0), lim(y0)); R[p++] = (cl | vt | ul) >>> 0; R[p++] = xy(lim(X(r) + s0), lim(y0)); R[p++] = (page | vt | ur) >>> 0;
        R[p++] = xy(lim(X(l) + s1), lim(y1)); R[p++] = vb | ul; R[p++] = xy(lim(X(r) + s1), lim(y1)); R[p++] = vb | ur;
      }
      this.add(sec, (sz >> shift) + (o.bias || 0), p - q - 1);
      return true;
    }
    R[p++] = ((o.semi ? 0x2e000000 : 0x2c000000) | c) >>> 0;
    R[p++] = xy(lim(x0 + sway), lim(yt)); R[p++] = (cl | v0 << 8 | u0) >>> 0;
    R[p++] = xy(lim(x1 + sway), lim(yt)); R[p++] = ((tex.tp | (o.semi ? (o.semi - 1) << 5 : 0)) << 16 | v0 << 8 | u1) >>> 0;
    R[p++] = xy(lim(x0), lim(yb)); R[p++] = v1 << 8 | u0;
    R[p++] = xy(lim(x1), lim(yb)); R[p++] = v1 << 8 | u1;
    this.add(sec, (sz >> shift) + (o.bias || 0), p - q - 1);
    return true;
  }

  // --- 2D --------------------------------------------------------------------
  tile(x, y, w, h, color, { semi = 0, z = 0, sec = OT.HUD } = {}) {
    if (!this.room(4)) return;
    const R = this.ram, q = this.pp;
    let p = q + 1;
    if (semi) R[p++] = 0xe1000000 | (this.t.dither ? 0x200 : 0) | (semi - 1) << 5;
    R[p++] = ((semi ? 0x62000000 : 0x60000000) | color) >>> 0;
    R[p++] = ((x & 0xffff) | y << 16) >>> 0; R[p++] = (h << 16 | (w & 0xffff)) >>> 0;
    this.add(sec, z, p - q - 1);
  }

  // Shaded rectangle: colours for top-left, top-right, bottom-left, bottom-right.
  grad(x, y, w, h, c0, c1, c2, c3, { semi = 0, z = 0, sec = OT.HUD } = {}) {
    if (!this.room(9)) return;
    const R = this.ram, q = this.pp;
    let p = q + 1;
    const xy = (X, Y) => ((X & 0xffff) | Y << 16) >>> 0;
    if (semi) R[p++] = 0xe1000000 | (this.t.dither ? 0x200 : 0) | (semi - 1) << 5;
    R[p++] = ((semi ? 0x3a000000 : 0x38000000) | c0) >>> 0; R[p++] = xy(x, y);
    R[p++] = c1; R[p++] = xy(x + w, y); R[p++] = c2; R[p++] = xy(x, y + h); R[p++] = c3; R[p++] = xy(x + w, y + h);
    this.add(sec, z, p - q - 1);
  }

  sprite(tex, x, y, { color = 0x808080, semi = 0, z = 0, sec = OT.HUD, u = 0, v = 0, w = tex.w, h = tex.h, clut } = {}) {
    if (!this.room(5)) return;
    const R = this.ram, q = this.pp;
    let p = q + 1;
    R[p++] = 0xe1000000 | (this.t.dither ? 0x200 : 0) | tex.tp | (semi ? (semi - 1) << 5 : 0);
    R[p++] = ((semi ? 0x66000000 : 0x64000000) | color) >>> 0;
    R[p++] = ((x & 0xffff) | y << 16) >>> 0;
    R[p++] = ((clut === undefined ? tex.clut : clut) << 16 | (tex.v + v) << 8 | (tex.u + u)) >>> 0;
    R[p++] = (h << 16 | w) >>> 0;
    this.add(sec, z, p - q - 1);
  }

  // A picture at any size: the sprite unit cannot scale, so this is a polygon.
  image(tex, x, y, w, h, { color = 0x808080, semi = 0, z = 0, sec = OT.HUD, mir = false, u = 0, v = 0, tw = tex.w, th = tex.h, clut, skew = 0 } = {}) {
    if (!this.room(9)) return;
    const R = this.ram, q = this.pp;
    let p = q + 1;
    const xy = (X, Y) => ((X & 0xffff) | Y << 16) >>> 0;
    const u0 = tex.u + u + (mir ? tw - 1 : 0), u1 = tex.u + u + (mir ? 0 : tw - 1), v0 = tex.v + v, v1 = tex.v + v + th - 1;
    R[p++] = ((semi ? 0x2e000000 : 0x2c000000) | color) >>> 0;
    R[p++] = xy(x, y); R[p++] = ((clut === undefined ? tex.clut : clut) << 16 | v0 << 8 | u0) >>> 0;
    R[p++] = xy(x + w, y + skew); R[p++] = ((tex.tp | (semi ? (semi - 1) << 5 : 0)) << 16 | v0 << 8 | u1) >>> 0;
    R[p++] = xy(x, y + h); R[p++] = v1 << 8 | u0;
    R[p++] = xy(x + w, y + h + skew); R[p++] = v1 << 8 | u1;
    this.add(sec, z, p - q - 1);
  }

  tri(x0, y0, x1, y1, x2, y2, color, { z = 0, sec = OT.HUD } = {}) {
    if (!this.room(4)) return;
    const R = this.ram, q = this.pp, xy = (X, Y) => ((X & 0xffff) | Y << 16) >>> 0;
    R[q + 1] = (0x20000000 | color) >>> 0; R[q + 2] = xy(x0, y0); R[q + 3] = xy(x1, y1); R[q + 4] = xy(x2, y2);
    this.add(sec, z, 4);
  }

  line(x0, y0, x1, y1, c0, { c1 = c0, semi = 0, z = 0, sec = OT.HUD } = {}) {
    if (!this.room(5)) return;
    const R = this.ram, q = this.pp;
    let p = q + 1;
    const xy = (X, Y) => ((X & 0xffff) | Y << 16) >>> 0;
    if (semi) R[p++] = 0xe1000000 | (this.t.dither ? 0x200 : 0) | (semi - 1) << 5;
    R[p++] = ((semi ? 0x52000000 : 0x50000000) | c0) >>> 0; R[p++] = xy(x0, y0); R[p++] = c1; R[p++] = xy(x1, y1);
    this.add(sec, z, p - q - 1);
  }

  // World-space line. Used for fishing line, rain and the thin end of the rod.
  line3(a, b, c0, o = {}) {
    const g = this.gte;
    if (!g.point(a[0], a[1], a[2])) return;
    const x0 = g.x, y0 = g.y, z0 = g.z;
    if (!g.point(b[0], b[1], b[2])) return;
    g.ticks += 30;
    if (Math.max(x0, g.x) < 0 || Math.min(x0, g.x) > 319 || Math.max(y0, g.y) < 0 || Math.min(y0, g.y) > 239) return;
    this.line(x0, y0, g.x, g.y, c0, { c1: o.c1 === undefined ? c0 : o.c1, semi: o.semi || 0, sec: o.sec || OT.WORLD, z: ((z0 + g.z) >> (1 + (o.shift === undefined ? 4 : o.shift))) + (o.bias || 0) });
  }

  // --- Text ------------------------------------------------------------------
  textWidth(font, s) {
    let w = 0;
    for (const ch of s) { const g = font.glyphs[ch] || font.glyphs['?']; w += g[4]; }
    return w;
  }

  // One packet per line of text: a texture-page command, then a sprite per letter.
  text(font, s, x, y, { color = 0x808080, align = 0, z = 0, sec = OT.HUD, wave = 0, semi = 0, clut = font.tex.clut } = {}) {
    if (align) x -= align === 1 ? this.textWidth(font, s) >> 1 : this.textWidth(font, s);
    const R = this.ram;
    const chars = [...s];
    for (let at = 0; at < chars.length; at += 48) {
      const part = chars.slice(at, at + 48);
      if (!this.room(part.length * 4 + 1)) return x;
      const q = this.pp;
      let p = q + 1;
      R[p++] = 0xe1000000 | (this.t.dither ? 0x200 : 0) | font.tex.tp | (semi ? (semi - 1) << 5 : 0);
      part.forEach((ch, i) => {
        const g = font.glyphs[ch] || font.glyphs['?'];
        if (g[2]) {
          const oy = wave ? (rsin((wave + (at + i) * 5) * 90) * 3) >> 12 : 0;
          R[p++] = ((semi ? 0x66000000 : 0x64000000) | color) >>> 0;
          R[p++] = ((x & 0xffff) | (y + oy) << 16) >>> 0;
          R[p++] = (clut << 16 | (font.tex.v + g[1]) << 8 | (font.tex.u + g[0])) >>> 0;
          R[p++] = (g[3] << 16 | g[2]) >>> 0;
        }
        x += g[4];
      });
      this.add(sec, z, p - q - 1);
    }
    return x;
  }

  // Word wrap to a pixel width.
  wrap(font, s, width) {
    const out = [];
    for (const para of s.split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        const next = line ? line + ' ' + word : word;
        if (line && this.textWidth(font, next) > width) { out.push(line); line = word; } else line = next;
      }
      out.push(line);
    }
    return out;
  }
}
