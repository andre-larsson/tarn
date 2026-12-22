// The graphics chip: 1 MB of 16-bit video memory and a 2D triangle filler.
//
// It knows nothing about depth, perspective or cameras. The game hands it a
// linked list of packets ("GP0 commands") with whole-pixel screen coordinates,
// and it paints them in list order. Everything it reads (textures, palettes)
// and writes (both frame buffers) lives in the same 1024 x 512 sheet, which is
// why a game can use its own picture as a texture.
//
// Costs are counted while drawing, in 33.87 MHz clock ticks. The per-pixel and
// set-up figures are the approximations emulators use, not bench measurements.

export const VRAM_W = 1024;
export const VRAM_H = 512;

// Added to each 8-bit channel before the low 3 bits are cut off.
const DITHER = [-4, 0, -3, 1, 2, -2, 3, -1, -3, 1, -4, 0, 3, -1, 2, -2];

// LUT[(y & 3) << 11 | (x & 3) << 9 | value 0..511] -> 5 bits, with 512 extra
// entries at 8192 for undithered output.
const LUT = new Uint8Array(8192 + 512);
for (let d = 0; d < 16; d++) {
  for (let v = 0; v < 512; v++) LUT[(d << 9) | v] = Math.max(0, Math.min(255, v + DITHER[d])) >> 3;
}
for (let v = 0; v < 512; v++) LUT[8192 + v] = Math.min(255, v) >> 3;

// The four fixed blend modes. There is no alpha value anywhere.
function blend(b, f, mode) {
  if (mode === 0) return ((b & 0x7fff) + (f & 0x7fff) - ((b ^ f) & 0x0421)) >> 1;       // B/2 + F/2
  let r, g, l;
  if (mode === 2) {                                                                     // B - F
    r = (b & 31) - (f & 31); g = (b & 0x3e0) - (f & 0x3e0); l = (b & 0x7c00) - (f & 0x7c00);
    return (r < 0 ? 0 : r) | (g < 0 ? 0 : g) | (l < 0 ? 0 : l);
  }
  if (mode === 3) f = (f >> 2) & 0x1ce7;                                                // B + F/4
  r = (b & 31) + (f & 31); g = (b & 0x3e0) + (f & 0x3e0); l = (b & 0x7c00) + (f & 0x7c00);
  return (r > 31 ? 31 : r) | (g > 0x3e0 ? 0x3e0 : g) | (l > 0x7c00 ? 0x7c00 : l);
}

const sx11 = (w) => (w << 21) >> 21;          // signed 11-bit X in the low half
const sy11 = (w) => (w << 5) >> 21;           // signed 11-bit Y in the high half

export class GPU {
  constructor() {
    this.vram = new Uint16Array(VRAM_W * VRAM_H);
    this.reset();
  }

  reset() {
    this.tpx = 0; this.tpy = 0; this.abr = 0; this.tpd = 0;      // texture page, blend, depth
    this.dither = false;
    this.twMX = 0; this.twMY = 0; this.twOX = 0; this.twOY = 0;  // texture window
    this.x0 = 0; this.y0 = 0; this.x1 = 319; this.y1 = 239;      // drawing area
    this.ox = 0; this.oy = 0;                                    // drawing offset
    this.maskSet = 0; this.maskCheck = false;
    this.disp = { x: 0, y: 0, w: 320, h: 240, depth24: false, on: true };
    this.forceNearest = true;
    this.clearStats();
  }

  clearStats() {
    this.stats = { ticks: 0, polys: 0, rects: 0, lines: 0, pixels: 0, words: 0, packets: 0 };
  }

  // DMA channel 2 in linked-list mode: follow headers until the end marker.
  // `limit` stops early, which is how the "watch it draw" debug view works.
  drawList(ram, addr, limit = Infinity) {
    let guard = 0;
    const st = this.stats;
    while (addr !== 0xffffff && guard++ < 65536) {
      const i = addr >> 2;
      const head = ram[i];
      const n = head >>> 24;
      if (n) {
        if (limit-- <= 0) return;
        st.packets++;
        st.words += n;
        let p = i + 1;
        const end = p + n;
        while (p < end) p = this.exec(ram, p, end);
      }
      addr = head & 0xffffff;
    }
  }

  setPage(tp) {
    this.tpx = (tp & 15) << 6;
    this.tpy = (tp & 16) << 4;
    this.abr = (tp >> 5) & 3;
    this.tpd = (tp >> 7) & 3;
  }

  // Runs one command and returns the index after it.
  exec(m, p, end) {
    const w = m[p];
    const op = w >>> 24;
    const st = this.stats;
    if (op >= 0x20 && op < 0x40) return this._poly(m, p, op);
    if (op >= 0x60 && op < 0x80) return this._rect(m, p, op);
    if (op >= 0x40 && op < 0x60) return this._line(m, p, op);
    switch (op) {
      case 0x02: {                                    // fill: 16-pixel steps, ignores the drawing area
        const x = m[p + 1] & 0x3f0, y = (m[p + 1] >>> 16) & 511;
        const fw = ((m[p + 2] & 0x3ff) + 15) & ~15, fh = (m[p + 2] >>> 16) & 511;
        const c = ((w & 0xff) >> 3) | (((w >> 8) & 0xff) >> 3) << 5 | (((w >> 16) & 0xff) >> 3) << 10;
        for (let j = 0; j < fh; j++) {
          const row = ((y + j) & 511) << 10;
          for (let i = 0; i < fw; i++) this.vram[row | ((x + i) & 1023)] = c;
        }
        st.ticks += 46 + ((fw >> 3) + 9) * fh;
        return p + 3;
      }
      case 0x80: {                                    // VRAM to VRAM copy
        this.copy(m[p + 1] & 1023, (m[p + 1] >>> 16) & 511, m[p + 2] & 1023, (m[p + 2] >>> 16) & 511,
          m[p + 3] & 0xffff, m[p + 3] >>> 16);
        return p + 4;
      }
      case 0xe1: this.setPage(w & 0x1ff); this.dither = (w & 0x200) !== 0; return p + 1;
      case 0xe2:
        this.twMX = (w & 31) << 3; this.twMY = ((w >> 5) & 31) << 3;
        this.twOX = ((w >> 10) & 31) << 3; this.twOY = ((w >> 15) & 31) << 3;
        return p + 1;
      case 0xe3: this.x0 = w & 1023; this.y0 = (w >> 10) & 511; return p + 1;
      case 0xe4: this.x1 = w & 1023; this.y1 = (w >> 10) & 511; return p + 1;
      case 0xe5: this.ox = sx11(w); this.oy = (w << 10) >> 21; return p + 1;
      case 0xe6: this.maskSet = (w & 1) << 15; this.maskCheck = (w & 2) !== 0; return p + 1;
      default: return op === 0 ? p + 1 : end;
    }
  }

  copy(sx, sy, dx, dy, w, h) {
    const V = this.vram;
    for (let j = 0; j < h; j++) {
      const s = ((sy + j) & 511) << 10, d = ((dy + j) & 511) << 10;
      for (let i = 0; i < w; i++) V[d | ((dx + i) & 1023)] = V[s | ((sx + i) & 1023)];
    }
    this.stats.ticks += w * h * 2;
  }

  // CPU (or CD-ROM) to VRAM transfer of 16-bit words.
  load(x, y, w, h, data, o = 0) {
    const V = this.vram;
    for (let j = 0; j < h; j++) {
      const d = ((y + j) & 511) << 10;
      for (let i = 0; i < w; i++) V[d | ((x + i) & 1023)] = data[o++];
    }
    this.stats.ticks += (w * h) >> 1;
  }

  // --- Polygons --------------------------------------------------------------
  _poly(m, p, op) {
    const gour = (op & 0x10) !== 0, quad = (op & 8) !== 0, tex = (op & 4) !== 0;
    const semi = (op & 2) !== 0, raw = tex && (op & 1) !== 0;
    const n = quad ? 4 : 3;
    const X = this._X || (this._X = new Int32Array(4)), Y = this._Y || (this._Y = new Int32Array(4));
    const C = this._C || (this._C = new Int32Array(4));
    const U = this._U || (this._U = new Int32Array(4)), W = this._W || (this._W = new Int32Array(4));
    let col = m[p] & 0xffffff, clut = 0;
    for (let i = 0; i < n; i++) {
      if (i === 0 || gour) col = m[p++] & 0xffffff;
      C[i] = col;
      const xy = m[p++];
      X[i] = sx11(xy) + this.ox;
      Y[i] = sy11(xy) + this.oy;
      if (tex) {
        const t = m[p++];
        U[i] = t & 255; W[i] = (t >> 8) & 255;
        if (i === 0) clut = t >>> 16;
        else if (i === 1) this.setPage((t >>> 16) & 0x1ff);
      }
    }
    const st = this.stats;
    st.polys++;
    st.ticks += (gour ? (tex ? 496 : 334) : (tex ? 226 : 46)) + (quad ? 36 : 0);
    this._tri(0, 1, 2, gour, tex, semi, raw, clut);
    if (quad) this._tri(1, 2, 3, gour, tex, semi, raw, clut);   // always split along the 1-2 diagonal
    return p;
  }

  _tri(a, b, c, gour, tex, semi, raw, clut) {
    const X = this._X, Y = this._Y, C = this._C, U = this._U, W = this._W;
    let t;
    if (Y[a] > Y[b]) { t = a; a = b; b = t; }
    if (Y[b] > Y[c]) { t = b; b = c; c = t; }
    if (Y[a] > Y[b]) { t = a; a = b; b = t; }
    const xa = X[a], ya = Y[a], xb = X[b], yb = Y[b], xc = X[c], yc = Y[c];
    const minX = Math.min(xa, xb, xc), maxX = Math.max(xa, xb, xc);
    if (yc === ya || maxX - minX > 1023 || yc - ya > 511) return;           // the chip refuses big ones
    if (maxX < this.x0 || minX > this.x1 || yc <= this.y0 || ya > this.y1) return;
    const area = (xb - xa) * (yc - ya) - (xc - xa) * (yb - ya);
    if (area === 0) return;

    // Colour and texture steps, 12 fraction bits. Linear across the screen and
    // nothing else: this is the whole reason textures swim.
    const k = 4096 / area;
    const e1x = xb - xa, e1y = yb - ya, e2x = xc - xa, e2y = yc - ya;
    let dr = 0, dg = 0, dl = 0, du = 0, dv = 0, ry = 0, gy = 0, ly = 0, uy = 0, vy = 0;
    const ca = C[a];
    const r0 = ca & 255, g0 = (ca >> 8) & 255, l0 = (ca >> 16) & 255;
    if (gour) {
      const cb = C[b], cc = C[c];
      const r1 = (cb & 255) - r0, r2 = (cc & 255) - r0;
      const g1 = ((cb >> 8) & 255) - g0, g2 = ((cc >> 8) & 255) - g0;
      const l1 = ((cb >> 16) & 255) - l0, l2 = ((cc >> 16) & 255) - l0;
      dr = Math.trunc((r1 * e2y - r2 * e1y) * k); ry = (r2 * e1x - r1 * e2x) * k;
      dg = Math.trunc((g1 * e2y - g2 * e1y) * k); gy = (g2 * e1x - g1 * e2x) * k;
      dl = Math.trunc((l1 * e2y - l2 * e1y) * k); ly = (l2 * e1x - l1 * e2x) * k;
    }
    const u0 = U[a], v0 = W[a];
    if (tex) {
      const u1 = U[b] - u0, u2 = U[c] - u0, v1 = W[b] - v0, v2 = W[c] - v0;
      du = Math.trunc((u1 * e2y - u2 * e1y) * k); uy = (u2 * e1x - u1 * e2x) * k;
      dv = Math.trunc((v1 * e2y - v2 * e1y) * k); vy = (v2 * e1x - v1 * e2x) * k;
    }

    // Edges: the long one from a to c, the short ones a-b and b-c.
    const long = (xc - xa) / (yc - ya);
    const s1 = yb > ya ? (xb - xa) / (yb - ya) : 0;
    const s2 = yc > yb ? (xc - xb) / (yc - yb) : 0;
    const longLeft = area > 0;
    const yStart = Math.max(ya, this.y0), yEnd = Math.min(yc - 1, this.y1);
    const cx0 = this.x0, cx1 = this.x1;
    let pixels = 0;

    // Polygons are dithered when shaded or when a texture is tinted.
    const dit = this.dither && (gour || (tex && !raw));
    const dxm = dit ? 3 : 0;
    const V = this.vram, abr = this.abr, chk = this.maskCheck, set = this.maskSet;
    const tpx = this.tpx, tpy = this.tpy, tpd = this.tpd;
    const mu = ~this.twMX & 255, mv = ~this.twMY & 255, ou = this.twOX & this.twMX, ov = this.twOY & this.twMY;
    const cb0 = ((clut >> 6) & 511) << 10 | (clut & 63) << 4;
    const fast = tex && tpd === 0 && !semi && !chk && !raw && set === 0;

    for (let y = yStart; y <= yEnd; y++) {
      const xl = xa + long * (y - ya);
      const xs = y < yb ? xa + s1 * (y - ya) : xb + s2 * (y - yb);
      // Top-left rule: the right and bottom edges are not drawn.
      let x = Math.ceil((longLeft ? xl : xs) - 1e-9);
      let xe = Math.ceil((longLeft ? xs : xl) - 1e-9);
      if (x < cx0) x = cx0;
      if (xe > cx1 + 1) xe = cx1 + 1;
      if (x >= xe) continue;
      pixels += xe - x;
      const ddx = x - xa, ddy = y - ya;
      let r = (r0 * 4096 + 2048 + dr * ddx + ry * ddy) | 0;
      let g = (g0 * 4096 + 2048 + dg * ddx + gy * ddy) | 0;
      let l = (l0 * 4096 + 2048 + dl * ddx + ly * ddy) | 0;
      let u = (u0 * 4096 + 2048 + du * ddx + uy * ddy) | 0;
      let v = (v0 * 4096 + 2048 + dv * ddx + vy * ddy) | 0;
      const db = dit ? (y & 3) << 11 : 8192;
      let o = (y & 511) << 10 | x;

      if (fast) {
        // 4-bit texture, tinted and opaque: most of every frame.
        for (; x < xe; x++, o++) {
          const tu = ((u >> 12) & mu) | ou, tv = ((v >> 12) & mv) | ov;
          const texel = V[cb0 + ((V[(tpy + tv) << 10 | ((tpx + (tu >> 2)) & 1023)] >> ((tu & 3) << 2)) & 15)];
          if (texel !== 0) {
            const d = db | (x & dxm) << 9;
            V[o] = LUT[d | (((texel & 31) * ((r >> 12) & 255)) >> 4)]
              | LUT[d | ((((texel >> 5) & 31) * ((g >> 12) & 255)) >> 4)] << 5
              | LUT[d | ((((texel >> 10) & 31) * ((l >> 12) & 255)) >> 4)] << 10 | (texel & 0x8000);
          }
          r += dr; g += dg; l += dl; u += du; v += dv;
        }
      } else if (tex) {
        for (; x < xe; x++, o++) {
          const tu = ((u >> 12) & mu) | ou, tv = ((v >> 12) & mv) | ov;
          const row = (tpy + tv) << 10;
          let texel;
          if (tpd === 0) texel = V[cb0 + ((V[row | ((tpx + (tu >> 2)) & 1023)] >> ((tu & 3) << 2)) & 15)];
          else if (tpd === 1) texel = V[cb0 + ((V[row | ((tpx + (tu >> 1)) & 1023)] >> ((tu & 1) << 3)) & 255)];
          else texel = V[row | ((tpx + tu) & 1023)];
          if (texel !== 0 && !(chk && V[o] & 0x8000)) {
            let c5;
            if (raw) c5 = texel & 0x7fff;
            else {
              const d = db | (x & dxm) << 9;
              c5 = LUT[d | (((texel & 31) * ((r >> 12) & 255)) >> 4)]
                | LUT[d | ((((texel >> 5) & 31) * ((g >> 12) & 255)) >> 4)] << 5
                | LUT[d | ((((texel >> 10) & 31) * ((l >> 12) & 255)) >> 4)] << 10;
            }
            // Bit 15 of the texel picks, per texel, whether blending applies.
            if (semi && texel & 0x8000) c5 = blend(V[o], c5, abr);
            V[o] = c5 | (texel & 0x8000) | set;
          }
          r += dr; g += dg; l += dl; u += du; v += dv;
        }
      } else if (gour) {
        for (; x < xe; x++, o++) {
          if (!(chk && V[o] & 0x8000)) {
            const d = db | (x & dxm) << 9;
            let c5 = LUT[d | ((r >> 12) & 255)] | LUT[d | ((g >> 12) & 255)] << 5 | LUT[d | ((l >> 12) & 255)] << 10;
            if (semi) c5 = blend(V[o], c5, abr);
            V[o] = c5 | set;
          }
          r += dr; g += dg; l += dl;
        }
      } else {
        const flat = (r0 >> 3) | (g0 >> 3) << 5 | (l0 >> 3) << 10;
        for (; x < xe; x++, o++) {
          if (!(chk && V[o] & 0x8000)) V[o] = (semi ? blend(V[o], flat, abr) : flat) | set;
        }
      }
    }
    const st = this.stats;
    st.pixels += pixels;
    st.ticks += pixels * (tex ? 2 : 1) + (semi || chk ? (pixels + 1) >> 1 : 0);
  }

  // --- Rectangles (sprites): never dithered, never scaled --------------------
  _rect(m, p, op) {
    const tex = (op & 4) !== 0, semi = (op & 2) !== 0, raw = tex && (op & 1) !== 0;
    const col = m[p++] & 0xffffff;
    const xy = m[p++];
    let u0 = 0, v0 = 0, clut = 0, w, h;
    if (tex) { const t = m[p++]; u0 = t & 255; v0 = (t >> 8) & 255; clut = t >>> 16; }
    const size = (op >> 3) & 3;
    if (size === 0) { w = m[p] & 1023; h = (m[p++] >>> 16) & 511; } else w = h = size === 1 ? 1 : size === 2 ? 8 : 16;
    const x0 = sx11(xy) + this.ox, y0 = sy11(xy) + this.oy;
    const xs = Math.max(x0, this.x0), xe = Math.min(x0 + w - 1, this.x1);
    const ys = Math.max(y0, this.y0), ye = Math.min(y0 + h - 1, this.y1);
    const V = this.vram, abr = this.abr, chk = this.maskCheck, set = this.maskSet;
    const cr = col & 255, cg = (col >> 8) & 255, cl = (col >> 16) & 255;
    const flat = (cr >> 3) | (cg >> 3) << 5 | (cl >> 3) << 10;
    const cb0 = ((clut >> 6) & 511) << 10 | (clut & 63) << 4;
    const mu = ~this.twMX & 255, mv = ~this.twMY & 255, ou = this.twOX & this.twMX, ov = this.twOY & this.twMY;
    const tpx = this.tpx, tpy = this.tpy, tpd = this.tpd;
    for (let y = ys; y <= ye; y++) {
      let o = (y & 511) << 10 | xs;
      const tv = (((v0 + y - y0) & 255) & mv) | ov;
      const row = (tpy + tv) << 10;
      for (let x = xs; x <= xe; x++, o++) {
        if (chk && V[o] & 0x8000) continue;
        if (!tex) { V[o] = (semi ? blend(V[o], flat, abr) : flat) | set; continue; }
        const tu = (((u0 + x - x0) & 255) & mu) | ou;
        let texel;
        if (tpd === 0) texel = V[cb0 + ((V[row | ((tpx + (tu >> 2)) & 1023)] >> ((tu & 3) << 2)) & 15)];
        else if (tpd === 1) texel = V[cb0 + ((V[row | ((tpx + (tu >> 1)) & 1023)] >> ((tu & 1) << 3)) & 255)];
        else texel = V[row | ((tpx + tu) & 1023)];
        if (texel === 0) continue;
        let c5 = texel & 0x7fff;
        if (!raw) {
          c5 = LUT[8192 + (((texel & 31) * cr) >> 4)] | LUT[8192 + ((((texel >> 5) & 31) * cg) >> 4)] << 5
            | LUT[8192 + ((((texel >> 10) & 31) * cl) >> 4)] << 10;
        }
        if (semi && texel & 0x8000) c5 = blend(V[o], c5, abr);
        V[o] = c5 | (texel & 0x8000) | set;
      }
    }
    const st = this.stats;
    const px = Math.max(0, xe - xs + 1) * Math.max(0, ye - ys + 1);
    st.rects++;
    st.pixels += px;
    st.ticks += 16 + px * (tex ? 2 : 1) + (semi || chk ? (px + 1) >> 1 : 0);
    return p;
  }

  // --- Lines -----------------------------------------------------------------
  _line(m, p, op) {
    const gour = (op & 0x10) !== 0, poly = (op & 8) !== 0, semi = (op & 2) !== 0;
    let c0 = m[p++] & 0xffffff, a = m[p++];
    for (;;) {
      let c1 = c0;
      if (gour) c1 = m[p++] & 0xffffff;
      const b = m[p++];
      this._seg(sx11(a) + this.ox, sy11(a) + this.oy, c0, sx11(b) + this.ox, sy11(b) + this.oy, c1, gour, semi);
      if (!poly) return p;
      if (((m[p] & 0xf000f000) >>> 0) === 0x50005000) return p + 1;   // polyline terminator
      a = b; c0 = c1;
    }
  }

  _seg(xa, ya, ca, xb, yb, cb, gour, semi) {
    const dx = xb - xa, dy = yb - ya;
    const n = Math.max(Math.abs(dx), Math.abs(dy));
    if (Math.abs(dx) > 1023 || Math.abs(dy) > 511) return;
    const V = this.vram, dit = this.dither;
    const ix = n ? dx / n : 0, iy = n ? dy / n : 0;
    const r0 = ca & 255, g0 = (ca >> 8) & 255, l0 = (ca >> 16) & 255;
    const f = n ? 1 / n : 0;
    const dr = ((cb & 255) - r0) * f, dg = (((cb >> 8) & 255) - g0) * f, dl = (((cb >> 16) & 255) - l0) * f;
    for (let i = 0; i <= n; i++) {
      const x = Math.floor(xa + ix * i + 0.5), y = Math.floor(ya + iy * i + 0.5);
      if (x < this.x0 || x > this.x1 || y < this.y0 || y > this.y1) continue;
      const o = (y & 511) << 10 | x;
      if (this.maskCheck && V[o] & 0x8000) continue;
      const d = dit ? (y & 3) << 11 | (x & 3) << 9 : 8192;
      let c5 = gour
        ? LUT[d | (r0 + dr * i)] | LUT[d | (g0 + dg * i)] << 5 | LUT[d | (l0 + dl * i)] << 10
        : LUT[d | r0] | LUT[d | g0] << 5 | LUT[d | l0] << 10;
      if (semi) c5 = blend(V[o], c5, this.abr);
      V[o] = c5 | this.maskSet;
    }
    this.stats.lines++;
    this.stats.ticks += 16 + n;
    this.stats.pixels += n;
  }

  // --- Video output ----------------------------------------------------------
  // Copies the displayed part of VRAM to RGBA. In 24-bit mode three bytes per
  // pixel are packed straight through the 16-bit words.
  scanout(out) {
    const { x, y, w, h, depth24, on } = this.disp;
    const V = this.vram;
    let o = 0;
    if (!on) { out.fill(0); for (let i = 3; i < w * h * 4; i += 4) out[i] = 255; return; }
    for (let j = 0; j < h; j++) {
      const row = ((y + j) & 511) << 10;
      if (depth24) {
        for (let i = 0; i < w; i++) {
          const b = i * 3;
          const at = (n) => (V[row | ((x + (n >> 1)) & 1023)] >> ((n & 1) << 3)) & 255;
          out[o++] = at(b); out[o++] = at(b + 1); out[o++] = at(b + 2); out[o++] = 255;
        }
      } else {
        for (let i = 0; i < w; i++) {
          const c = V[row | ((x + i) & 1023)];
          const r = c & 31, g = (c >> 5) & 31, b = (c >> 10) & 31;
          out[o++] = r << 3 | r >> 2; out[o++] = g << 3 | g >> 2; out[o++] = b << 3 | b >> 2; out[o++] = 255;
        }
      }
    }
  }
}
