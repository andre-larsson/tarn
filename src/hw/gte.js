// The geometry coprocessor. Fixed point only: 16-bit vertices, a 3x3 matrix
// where 4096 means 1.0, and a table-driven divide. It returns whole pixels,
// so everything that moves slowly crawls from pixel to pixel.
//
// Axes: +X right, +Y down, +Z into the screen. A full turn is 4096.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// --- Trigonometry tables -----------------------------------------------------
// The CPU has no floating point, so games shipped a sine table.
const SIN = new Int16Array(4096);
for (let i = 0; i < 4096; i++) SIN[i] = Math.round(Math.sin((i * Math.PI) / 2048) * 4096);
export const rsin = (a) => SIN[a & 4095];
export const rcos = (a) => SIN[(a + 1024) & 4095];

const ATAN = new Int16Array(1025);
for (let i = 0; i <= 1024; i++) ATAN[i] = Math.round((Math.atan(i / 1024) * 2048) / Math.PI);
export function ratan2(y, x) {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x), ay = Math.abs(y);
  let a = ax >= ay ? ATAN[Math.floor((ay * 1024) / ax)] : 1024 - ATAN[Math.floor((ax * 1024) / ay)];
  if (x < 0) a = 2048 - a;
  return y < 0 ? -a : a;
}

// --- Divide ------------------------------------------------------------------
// H / SZ from a 257-entry reciprocal table and one Newton-Raphson step.
const UNR = new Uint8Array(257);
for (let i = 0; i <= 256; i++) UNR[i] = Math.max(0, ((Math.floor(0x40000 / (i + 0x100)) + 1) >> 1) - 0x101);

function divide(h, sz) {
  if (h >= sz * 2) return 0x1ffff;
  const z = Math.clz32(sz) - 16;
  const n = h * (1 << z);
  let d = sz << z;
  const u = UNR[(d - 0x7fc0) >> 7] + 0x101;
  d = (0x2000080 - d * u) >> 8;
  d = (0x0000080 + d * u) >> 8;
  return Math.min(0x1ffff, Math.floor((n * d + 0x8000) / 65536));
}

// --- Matrices: { m: 9 x 4.12, t: 3 x whole units } ---------------------------
export const matrix = () => ({ m: new Int16Array([4096, 0, 0, 0, 4096, 0, 0, 0, 4096]), t: new Int32Array(3) });

// Rotation as Y * X * Z, the order a camera or a standing figure wants.
export function rotMatrix(rx, ry, rz, out = matrix()) {
  const sx = rsin(rx), cx = rcos(rx), sy = rsin(ry), cy = rcos(ry), sz = rsin(rz), cz = rcos(rz);
  const m = out.m;
  const sxsy = (sx * sy) >> 12, sxcy = (sx * cy) >> 12;
  m[0] = ((cy * cz) >> 12) + ((sxsy * sz) >> 12); m[1] = ((sxsy * cz) >> 12) - ((cy * sz) >> 12); m[2] = (cx * sy) >> 12;
  m[3] = (cx * sz) >> 12; m[4] = (cx * cz) >> 12; m[5] = -sx;
  m[6] = ((sxcy * sz) >> 12) - ((sy * cz) >> 12); m[7] = ((sy * sz) >> 12) + ((sxcy * cz) >> 12); m[8] = (cx * cy) >> 12;
  return out;
}

// out = a * b, each element cut to 12 fraction bits. Long joint chains lose a
// little accuracy at every step, which is part of why limbs shiver.
const T9 = new Int32Array(9);
export function mulMatrix(a, b, out) {
  const p = a.m, q = b.m;
  for (let r = 0; r < 9; r += 3) {
    for (let c = 0; c < 3; c++) T9[r + c] = (p[r] * q[c] + p[r + 1] * q[3 + c] + p[r + 2] * q[6 + c]) >> 12;
  }
  const x = b.t[0], y = b.t[1], z = b.t[2];
  const tx = a.t[0] + Math.floor((p[0] * x + p[1] * y + p[2] * z) / 4096);
  const ty = a.t[1] + Math.floor((p[3] * x + p[4] * y + p[5] * z) / 4096);
  const tz = a.t[2] + Math.floor((p[6] * x + p[7] * y + p[8] * z) / 4096);
  for (let i = 0; i < 9; i++) out.m[i] = clamp(T9[i], -32768, 32767);
  out.t[0] = tx; out.t[1] = ty; out.t[2] = tz;
  return out;
}

export function scaleMatrix(a, sx, sy, sz) {
  const m = a.m;
  for (let r = 0; r < 9; r += 3) {
    m[r] = clamp((m[r] * sx) >> 12, -32768, 32767);
    m[r + 1] = clamp((m[r + 1] * sy) >> 12, -32768, 32767);
    m[r + 2] = clamp((m[r + 2] * sz) >> 12, -32768, 32767);
  }
  return a;
}

export function applyMatrix(a, x, y, z, out = [0, 0, 0]) {
  const p = a.m;
  out[0] = a.t[0] + Math.floor((p[0] * x + p[1] * y + p[2] * z) / 4096);
  out[1] = a.t[1] + Math.floor((p[3] * x + p[4] * y + p[5] * z) / 4096);
  out[2] = a.t[2] + Math.floor((p[6] * x + p[7] * y + p[8] * z) / 4096);
  return out;
}

export class GTE {
  constructor() {
    this.H = 280;
    this.ofx = 160; this.ofy = 120;
    this.r = new Int16Array(9);
    this.tx = 0; this.ty = 0; this.tz = 0;
    this.ticks = 0;
    // Debug switches: what the picture would be without the chip's limits.
    this.subpixel = false;
    // Lighting: three directions (object space) and their colours.
    this.lights = new Int32Array(9);
    this.lcol = new Float64Array(9);
    this.back = [40, 40, 40];
    // Results of the last transform.
    this.x = 0; this.y = 0; this.z = 0; this.near = false;
    this.ix = 0; this.iy = 0; this.iz = 0;      // the point before the divide, for clipping on the CPU
  }

  setMatrix(mt) {
    this.r.set(mt.m);
    this.tx = mt.t[0]; this.ty = mt.t[1]; this.tz = mt.t[2];
    this.ticks += 40;
  }

  // RTPS: rotate, translate, divide.
  point(x, y, z) {
    const r = this.r;
    const vx = clamp(this.tx + Math.floor((r[0] * x + r[1] * y + r[2] * z) / 4096), -32768, 32767);
    const vy = clamp(this.ty + Math.floor((r[3] * x + r[4] * y + r[5] * z) / 4096), -32768, 32767);
    const mz = this.tz + Math.floor((r[6] * x + r[7] * y + r[8] * z) / 4096), vz = clamp(mz, 0, 65535);
    this.ix = vx; this.iy = vy; this.iz = mz;
    this.z = vz;
    this.near = vz * 2 <= this.H;
    if (this.near) { this.x = vx < 0 ? -1024 : 1023; this.y = vy < 0 ? -1024 : 1023; return !this.near; }
    if (this.subpixel) {
      this.x = this.ofx + (vx * this.H) / vz; this.y = this.ofy + (vy * this.H) / vz;
      return true;
    }
    const q = divide(this.H, vz);
    this.x = clamp(Math.floor((q * vx) / 65536) + this.ofx, -1024, 1023);
    this.y = clamp(Math.floor((q * vy) / 65536) + this.ofy, -1024, 1023);
    return true;
  }

  // The divide alone, for a corner that the CPU has made by clipping.
  project(x, y, z) {
    this.ticks += 24;
    if (this.subpixel) return [this.ofx + (x * this.H) / z, this.ofy + (y * this.H) / z];
    const q = divide(this.H, z);
    return [clamp(Math.floor((q * x) / 65536) + this.ofx, -1024, 1023), clamp(Math.floor((q * y) / 65536) + this.ofy, -1024, 1023)];
  }

  // Transforms `n` packed vertices into the scratch arrays. Z is -1 for a point
  // too close to divide, and -2 when even four times the scale would not help.
  batch(v, n, X, Y, Z) {
    for (let i = 0, o = 0; i < n; i++, o += 3) {
      this.point(v[o], v[o + 1], v[o + 2]);
      X[i] = this.x; Y[i] = this.y; Z[i] = this.near ? (this.z * 8 <= this.H ? -2 : -1) : this.z;
    }
    this.ticks += n * 22;      // RTPT is 23 cycles for three, plus loads and stores
  }

  scale(z) { return divide(this.H, Math.max(1, z)); }

  // Points the lights at a model: world directions into object space.
  setLights(mt, dirs, cols, back) {
    const m = mt.m;
    for (let i = 0; i < 3; i++) {
      const x = dirs[i * 3], y = dirs[i * 3 + 1], z = dirs[i * 3 + 2];
      for (let c = 0; c < 3; c++) this.lights[i * 3 + c] = (m[c] * x + m[3 + c] * y + m[6 + c] * z) >> 12;
      for (let c = 0; c < 3; c++) this.lcol[i * 3 + c] = cols[i * 3 + c];
    }
    this.back = back;
    this.ticks += 90;
  }

  // NCCS: one normal in, one 24-bit colour out. `r g b` is the surface colour.
  light(nx, ny, nz, r, g, b) {
    const L = this.lights, K = this.lcol;
    let lr = this.back[0], lg = this.back[1], lb = this.back[2];
    for (let i = 0; i < 9; i += 3) {
      const d = (L[i] * nx + L[i + 1] * ny + L[i + 2] * nz) / 16777216;
      if (d > 0) { lr += K[i] * d; lg += K[i + 1] * d; lb += K[i + 2] * d; }
    }
    this.ticks += 19;
    return (clamp((lr * r) >> 7, 0, 255) | clamp((lg * g) >> 7, 0, 255) << 8 | clamp((lb * b) >> 7, 0, 255) << 16) >>> 0;
  }
}
