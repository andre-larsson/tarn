// The sound chip: 24 voices playing 4-bit compressed samples out of 512 KB,
// with envelopes and a reverb whose echo buffer has to come out of that same
// 512 KB. Everything is mixed at 44.1 kHz in 16-bit steps.

export const SPU_RAM = 512 * 1024;

const clamp16 = (v) => (v < -32768 ? -32768 : v > 32767 ? 32767 : v);

// --- ADPCM: 28 samples in 16 bytes -------------------------------------------
const F0 = [0, 60, 115, 98, 122], F1 = [0, 0, -52, -55, -60];

// Encodes 16-bit samples. Tries every filter and shift per block and keeps the
// least bad, as the console's own encoder did. `loop` is a sample index or -1.
export function encodeADPCM(pcm, loop = -1) {
  const blocks = Math.ceil(pcm.length / 28);
  const out = new Uint8Array(blocks * 16);
  const loopBlock = loop >= 0 ? Math.floor(loop / 28) : -1;
  let p1 = 0, p2 = 0;
  const nib = new Int8Array(28), best = new Int8Array(28);
  for (let b = 0; b < blocks; b++) {
    let bestErr = Infinity, bf = 0, bs = 0, b1 = 0, b2 = 0;
    for (let f = 0; f < 5; f++) {
      if (b === 0 && f > 0) break;
      if (b === loopBlock && f > 0) break;            // a loop start must not depend on the past
      for (let s = 0; s <= 12; s++) {
        let q1 = p1, q2 = p2, err = 0;
        for (let i = 0; i < 28; i++) {
          const x = pcm[b * 28 + i] || 0;
          const pred = (q1 * F0[f] + q2 * F1[f] + 32) >> 6;
          let n = Math.round((x - pred) / (1 << (12 - s)));
          n = n < -8 ? -8 : n > 7 ? 7 : n;
          const y = clamp16(((n << 12) >> s) + pred);
          err += (x - y) * (x - y);
          if (err >= bestErr) break;
          nib[i] = n; q2 = q1; q1 = y;
        }
        if (err < bestErr) { bestErr = err; bf = f; bs = s; b1 = q1; b2 = q2; best.set(nib); }
      }
    }
    p1 = b1; p2 = b2;
    const o = b * 16;
    out[o] = (bf << 4) | bs;
    let flags = 0;
    if (b === loopBlock) flags |= 4;                                // loop start
    if (b === blocks - 1) flags |= loop >= 0 ? 3 : 1;               // end (+ repeat)
    out[o + 1] = flags;
    for (let i = 0; i < 14; i++) out[o + 2 + i] = (best[i * 2] & 15) | (best[i * 2 + 1] & 15) << 4;
  }
  return out;
}

// --- Interpolation -----------------------------------------------------------
// Four-point Gaussian filter: the soft, slightly dull top end of every PS1
// sample comes from here.
const GAUSS = new Float64Array(256 * 4);
for (let i = 0; i < 256; i++) {
  const f = i / 256, w = [];
  let sum = 0;
  for (let k = 0; k < 4; k++) { const d = k - 1 - f; const g = Math.exp(-(d * d) / 0.62); w.push(g); sum += g; }
  for (let k = 0; k < 4; k++) GAUSS[i * 4 + k] = w[k] / sum;
}

// --- Reverb presets (register values, in the chip's own order) ---------------
export const REVERB = {
  hall: { size: 0xade0, r: [0x01a5, 0x0139, 0x6000, 0x5000, 0x4c00, 0xb800, 0xbc00, 0xc000, 0x6000, 0x5c00, 0x15ba, 0x11bb, 0x14c2, 0x10bd, 0x11bc, 0x0dc1, 0x11c0, 0x0dc3, 0x0dc0, 0x09c1, 0x0bc4, 0x07c1, 0x0a00, 0x06cd, 0x09c2, 0x05c1, 0x05c0, 0x041a, 0x0274, 0x013a, 0x8000, 0x8000] },
  room: { size: 0x26c0, r: [0x007d, 0x005b, 0x6d80, 0x54b8, 0xbed0, 0x0000, 0x0000, 0xba80, 0x5800, 0x5300, 0x04d6, 0x0333, 0x03f0, 0x0227, 0x0374, 0x01ef, 0x0334, 0x01b5, 0, 0, 0, 0, 0, 0, 0, 0, 0x01b4, 0x0136, 0x00b8, 0x005c, 0x8000, 0x8000] },
  studio: { size: 0x6fe0, r: [0x00e3, 0x00a9, 0x6f60, 0x4fa8, 0xbce0, 0x4510, 0xbef0, 0xa680, 0x5680, 0x52c0, 0x0dfb, 0x0b58, 0x0d09, 0x0a3c, 0x0bd9, 0x0973, 0x0b59, 0x08da, 0x08d9, 0x05e9, 0x07ec, 0x04b0, 0x06ef, 0x03d2, 0x05ea, 0x031d, 0x031c, 0x0238, 0x0154, 0x00aa, 0x8000, 0x8000] },
};

const s16 = (v) => (v << 16) >> 16;

class Voice {
  constructor() {
    this.on = false; this.phase = 'off'; this.level = 0; this.wait = 0;
    this.addr = 0; this.loop = 0; this.pos = 0; this.pitch = 0;
    this.vl = 0; this.vr = 0; this.rev = false;
    this.buf = new Int16Array(28 + 3); this.idx = 0;
    this.p1 = 0; this.p2 = 0; this.ended = true; this.age = 0;
    this.env = null; this.tag = 0;
  }
}

// Envelope step sizes work like the hardware's: a 7-bit rate picks a step and
// how many samples to wait between steps.
function envStep(v, rate, up, expo) {
  const shift = rate >> 2, val = rate & 3;
  let cycles = 1 << Math.max(0, shift - 11);
  let step = (up ? 7 - val : -8 + val) * (1 << Math.max(0, 11 - shift));
  if (expo && up && v.level > 0x6000) cycles *= 4;
  if (expo && !up) step = (step * v.level) / 32768;
  if (--v.wait > 0) return;
  v.wait = cycles;
  v.level = v.level + step;
  if (v.level > 32767) v.level = 32767;
  if (v.level < 0) v.level = 0;
}

export class SPU {
  constructor() {
    this.ram = new Uint8Array(SPU_RAM);
    this.top = 0x1010;                          // the first 4 KB hold capture buffers
    this.voices = Array.from({ length: 24 }, () => new Voice());
    this.clock = 0;
    this.reverbOn = true;
    this.master = 1;
    this.setReverb('studio', 0.3);
  }

  setReverb(name, depth) {
    const p = REVERB[name];
    this.rv = p.r; this.rdepth = depth; this.revSize = p.size;
    this.work = new Int16Array(p.size >> 1);    // sits at the top of sound RAM
    this.rp = 0; this.lastL = 0; this.lastR = 0; this.half = 0;
    this.inL = 0; this.inR = 0;
  }

  get used() { return this.top + this.revSize; }

  upload(bytes) {
    const at = this.top;
    if (at + bytes.length > SPU_RAM - this.revSize) throw new Error('sound RAM is full');
    this.ram.set(bytes, at);
    this.top = (at + bytes.length + 15) & ~15;
    return at;
  }

  // Key on. pitch 0x1000 plays the sample at 44.1 kHz; 0x3fff is the ceiling.
  key(sample, { pitch = 0x1000, vol = 1, pan = 0, env = null, rev = true, tag = 0, voice = -1 } = {}) {
    let v = voice >= 0 ? this.voices[voice] : null;
    if (!v) {
      for (const c of this.voices) if (!c.on) { v = c; break; }
      if (!v) {                                 // all 24 busy: steal the quietest
        v = this.voices[0];
        for (const c of this.voices) if (c.level < v.level) v = c;
      }
    }
    v.on = true; v.phase = 'attack'; v.level = 0; v.wait = 0; v.ended = false;
    v.addr = sample.addr; v.loop = sample.addr; v.pos = 28 * 4096; v.p1 = v.p2 = 0;
    v.buf.fill(0);
    v.pitch = Math.max(1, Math.min(0x3fff, Math.round(pitch * (sample.rate / 44100))));
    v.vl = vol * Math.min(1, 1 - pan); v.vr = vol * Math.min(1, 1 + pan);
    v.rev = rev; v.env = env || sample.env; v.tag = tag; v.age = this.clock;
    v.sample = sample;
    return v;
  }

  off(v) { if (v && v.on) { v.phase = 'release'; v.wait = 0; } }
  stopTag(tag) { for (const v of this.voices) if (v.on && v.tag === tag) this.off(v); }
  silence() { for (const v of this.voices) { v.on = false; v.level = 0; } }

  _block(v) {
    const R = this.ram, a = v.addr;
    if (v.ended) { v.on = false; v.buf.fill(0); return; }
    const b = v.buf;
    b[0] = b[28]; b[1] = b[29]; b[2] = b[30];
    const s = R[a] & 15, f = Math.min(4, R[a] >> 4), flags = R[a + 1];
    if (flags & 4) v.loop = a;
    let p1 = v.p1, p2 = v.p2;
    for (let i = 0; i < 28; i++) {
      const byte = R[a + 2 + (i >> 1)];
      const n = i & 1 ? byte >> 4 : byte & 15;
      const y = clamp16(((s16(n << 12)) >> s) + ((p1 * F0[f] + p2 * F1[f] + 32) >> 6));
      b[3 + i] = y; p2 = p1; p1 = y;
    }
    v.p1 = p1; v.p2 = p2;
    if (flags & 1) { v.addr = v.loop; if (!(flags & 2)) v.ended = true; } else v.addr = a + 16;
  }

  // Mixes n stereo frames into two Float32Arrays.
  render(L, R, n) {
    const w = this.work, len = w.length;
    for (let i = 0; i < n; i++) {
      let l = 0, r = 0, el = 0, er = 0;
      for (let k = 0; k < 24; k++) {
        const v = this.voices[k];
        if (!v.on) continue;
        while (v.pos >= 28 * 4096) { v.pos -= 28 * 4096; this._block(v); if (!v.on) break; }
        if (!v.on) continue;
        const e = v.env;
        if (v.phase === 'attack') { envStep(v, e.a, true, e.ax); if (v.level >= 32767) { v.phase = 'decay'; v.wait = 0; } }
        else if (v.phase === 'decay') { envStep(v, e.d << 2, false, true); if (v.level <= e.s) { v.phase = 'sustain'; v.wait = 0; } }
        else if (v.phase === 'sustain') { if (e.sr < 127) envStep(v, e.sr, false, true); }
        else { envStep(v, e.r << 2, false, true); if (v.level < 24) { v.on = false; continue; } }
        const at = v.pos >> 12, g = ((v.pos >> 4) & 255) << 2, b = v.buf;
        const s = (b[at] * GAUSS[g] + b[at + 1] * GAUSS[g + 1] + b[at + 2] * GAUSS[g + 2] + b[at + 3] * GAUSS[g + 3]) * v.level / 32768;
        v.pos += v.pitch;
        const a = s * v.vl, c = s * v.vr;
        l += a; r += c;
        if (v.rev) { el += a; er += c; }
      }
      // The reverb unit runs at half rate.
      if (this.reverbOn) {
        this.inL += el; this.inR += er;
        if ((this.half ^= 1) === 0) { this._reverb(w, len, clamp16(this.inL * 0.5), clamp16(this.inR * 0.5)); this.inL = this.inR = 0; }
        l += this.lastL * this.rdepth; r += this.lastR * this.rdepth;
      }
      L[i] = clamp16(Math.round(l)) / 32768 * this.master;
      R[i] = clamp16(Math.round(r)) / 32768 * this.master;
      this.clock++;
    }
  }

  // Two reflections per side into four comb filters and two all-pass filters.
  _reverb(w, len, inL, inR) {
    const r = this.rv, p = this.rp;
    const at = (o) => (p + o * 4) % len;
    const V = (i) => s16(r[i]) / 32768;
    const back = (o) => (p + o * 4 - 1 + len) % len;
    const iir = V(2), wall = V(7);
    const L = inL * V(30), Rr = inR * V(31);
    const refl = (dst, src, input) => {
      const prev = w[back(dst)];
      w[at(dst)] = clamp16((input + w[at(src)] * wall - prev) * iir + prev);
    };
    refl(r[10], r[16], L); refl(r[11], r[17], Rr);
    refl(r[18], r[25], L); refl(r[19], r[24], Rr);
    let ol = V(3) * w[at(r[12])] + V(4) * w[at(r[14])] + V(5) * w[at(r[20])] + V(6) * w[at(r[22])];
    let or = V(3) * w[at(r[13])] + V(4) * w[at(r[15])] + V(5) * w[at(r[21])] + V(6) * w[at(r[23])];
    const apf = (x, m, d, g) => {
      const j = (p + (m - d) * 4 + len * 4) % len;
      const y = clamp16(x - g * w[j]);
      w[at(m)] = y;
      return y * g + w[j];
    };
    ol = apf(ol, r[26], r[0], V(8)); or = apf(or, r[27], r[0], V(8));
    ol = apf(ol, r[28], r[1], V(9)); or = apf(or, r[29], r[1], V(9));
    this.lastL = clamp16(ol); this.lastR = clamp16(or);
    this.rp = (p + 1) % len;
  }
}

// Envelope from friendly numbers: attack/decay/release 0 (instant) .. 1 (slow).
export function adsr(a, d, s, sr, r) {
  return {
    a: Math.round(a * 100), ax: false,
    d: Math.round(d * 15), s: Math.round(s * 32767),
    sr: sr < 0 ? 127 : Math.round(sr * 100), r: Math.round(r * 24),
  };
}
