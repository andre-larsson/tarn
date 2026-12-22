// The memory card: 128 KB of flash, read and written 128 bytes at a time.
//
// The first of its 16 blocks is a directory; the other 15 hold saves of 8 KB
// each. A save starts with its title in full-width Shift-JIS (the console's own
// file browser only had that font), a 16-colour palette and an animated icon.
// Every directory frame ends in an XOR checksum, and so does our own data: the
// player may pull the card out at any moment.

import { TEX, b64, uvRect } from '../lib/tex.js';
const FRAME = 128, BLOCK = 8192;
const NAME = 'BE-TARN-01971', TITLE = 'TARN';
const KEY = 'tarn.card';
const xor = (d, a, n) => { let c = 0; for (let i = a; i < a + n; i++) c ^= d[i]; return c; };

// ASCII to the two-byte codes of the full-width characters.
function sjis(s, out, at) {
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    let v = 0x8140;                                             // anything unknown becomes a space
    if (c >= 48 && c <= 57) v = 0x824f + c - 48;
    else if (c >= 65 && c <= 90) v = 0x8260 + c - 65;
    else if (c >= 97 && c <= 122) v = 0x8281 + c - 97;
    out[at++] = v >> 8; out[at++] = v & 255;
  }
}

export class MemoryCard {
  constructor(store) { this.store = store; this.data = null; }

  format() {
    const d = this.data = new Uint8Array(BLOCK * 16);
    d[0] = 0x4d; d[1] = 0x43; d[127] = xor(d, 0, 127);           // "MC"
    for (let i = 1; i < 16; i++) { const o = i * FRAME; d[o] = 0xa0; d[o + 8] = d[o + 9] = 0xff; d[o + 127] = xor(d, o, 127); }
  }

  // 'ok' | 'empty' | 'none' (no card: the browser refuses storage)
  check() {
    let s;
    try { s = this.store.getItem(KEY); this.store.setItem(KEY + '.probe', '1'); this.store.removeItem(KEY + '.probe'); } catch { this.data = null; return 'none'; }
    this.format();
    if (!s) return 'empty';
    try {
      const used = b64(s);                                       // only the blocks in use are kept
      this.data.set(used.subarray(0, BLOCK * 2));
    } catch { this.format(); return 'empty'; }
    return this.read() ? 'ok' : 'empty';
  }

  read() {
    const d = this.data;
    if (!d || d[FRAME] !== 0x51 || d[FRAME + 127] !== xor(d, FRAME, 127)) return null;
    const o = BLOCK + 512, n = d[o] | d[o + 1] << 8;
    if (n > BLOCK - 520 || d[o + 2] !== xor(d, o + 4, n)) return null;
    try { return JSON.parse(new TextDecoder().decode(d.subarray(o + 4, o + 4 + n))); } catch { return null; }
  }

  write(save, subtitle, vram) {
    if (!this.data) this.format();
    const d = this.data, b = BLOCK;
    d.fill(0, FRAME, FRAME * 2);                                 // directory frame: in use, first and only block
    d[FRAME] = 0x51; d[FRAME + 5] = 0x20; d[FRAME + 8] = d[FRAME + 9] = 0xff;
    for (let i = 0; i < NAME.length; i++) d[FRAME + 10 + i] = NAME.charCodeAt(i);
    d[FRAME + 127] = xor(d, FRAME, 127);
    d.fill(0, b, b + BLOCK);
    d[b] = 0x53; d[b + 1] = 0x43; d[b + 2] = 0x13; d[b + 3] = 1;   // "SC", three icon frames, one block
    sjis(`${TITLE} ${subtitle}`.slice(0, 32), d, b + 4);
    if (vram) this.icon(vram, b);
    const body = new TextEncoder().encode(JSON.stringify(save)), o = b + 512;
    d[o] = body.length & 255; d[o + 1] = body.length >> 8; d.set(body, o + 4); d[o + 2] = xor(d, o + 4, body.length);
    let s = '';
    const used = d.subarray(0, BLOCK * 2);
    for (let i = 0; i < used.length; i += 4096) s += String.fromCharCode(...used.subarray(i, i + 4096));
    try { this.store.setItem(KEY, btoa(s)); return true; } catch { return false; }
  }

  // The icon is the perch, shrunk to 16 x 16 and wagging over three frames.
  icon(V, b) {
    const t = TEX.perch, d = this.data, [u0, v0] = uvRect(t);
    for (let i = 0; i < 16; i++) { d[b + 96 + i * 2] = t.pal[i] & 255; d[b + 97 + i * 2] = t.pal[i] >> 8; }
    for (let f = 0; f < 3; f++) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dy = x > 10 ? f - 1 : 0, u = u0 + x * 8 + 4, v = v0 + Math.max(0, Math.min(63, (y + dy) * 4 + 2));
      const w = V[(t.y + v) * 1024 + t.x + (u >> 2)], c = (w >> ((u & 3) * 4)) & 15, o = b + 128 + f * 128 + y * 8 + (x >> 1);
      d[o] |= x & 1 ? c << 4 : c;
    }
  }
}
