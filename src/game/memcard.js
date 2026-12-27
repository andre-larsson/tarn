// The memory card: 128 KB of flash, read and written 128 bytes at a time.
//
// The first of its 16 blocks is a directory; the other 15 hold saves of 8 KB
// each. A save starts with its title in full-width Shift-JIS (the console's own
// file browser only had that font), a 16-colour palette and an animated icon.
// Every directory frame ends in an XOR checksum, and so does our own data: the
// player may pull the card out at any moment.

import { TEX, b64, uvRect } from '../lib/tex.js';
const FRAME = 128, BLOCK = 8192;
export const FILES = 15;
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
    const d = this.data = new Uint8Array(BLOCK * (FILES + 1));
    d[0] = 0x4d; d[1] = 0x43; d[127] = xor(d, 0, 127);           // "MC"
    for (let i = 1; i <= FILES; i++) this.clear(i);
  }
  // A free directory frame, and nothing in its block.
  clear(n) { const d = this.data, o = n * FRAME; d.fill(0, o, o + FRAME); d[o] = 0xa0; d[o + 8] = d[o + 9] = 0xff; d[o + 127] = xor(d, o, 127); d.fill(0, n * BLOCK, (n + 1) * BLOCK); }

  // Takes the card out of storage again, so that writing one block keeps what another
  // tab has put in the others. False: the browser refuses storage.
  load() {
    let s;
    try { s = this.store.getItem(KEY); } catch { return false; }
    this.format();
    if (s) try { this.data.set(b64(s).subarray(0, this.data.length)); } catch { this.format(); }   // only the blocks in use are kept
    return true;
  }
  keep() {
    let top = 0;
    for (let n = 1; n <= FILES; n++) if (this.taken(n)) top = n;
    const used = this.data.subarray(0, BLOCK * (top + 1));
    let s = '';
    for (let i = 0; i < used.length; i += 4096) s += String.fromCharCode(...used.subarray(i, i + 4096));
    try { this.store.setItem(KEY, btoa(s)); return true; } catch { return false; }
  }

  // 'ok' | 'empty' | 'none' (no card: the browser refuses storage)
  check() {
    try { this.store.setItem(KEY + '.probe', '1'); this.store.removeItem(KEY + '.probe'); } catch { this.data = null; return 'none'; }
    if (!this.load()) { this.data = null; return 'none'; }
    return this.latest() ? 'ok' : 'empty';
  }

  // Blocks are numbered 1 to 15, and 0 stands for none.
  taken(n) { const d = this.data, o = n * FRAME; return !!d && d[o] === 0x51 && d[o + 127] === xor(d, o, 127); }
  used() { let k = 0; for (let n = 1; n <= FILES; n++) if (this.taken(n)) k++; return k; }
  free() { for (let n = 1; n <= FILES; n++) if (!this.taken(n)) return n; return 0; }
  // Fifteen entries: null for a free block, else { block, save }, with save null where the data is damaged.
  list() { return Array.from({ length: FILES }, (_, i) => (this.taken(i + 1) ? { block: i + 1, save: this.read(i + 1) } : null)); }
  latest() { let at = 0, best = -1; for (const f of this.list()) if (f && f.save && (f.save.stamp || 0) > best) { at = f.block; best = f.save.stamp || 0; } return at; }

  read(block = this.latest()) {
    if (!block || !this.taken(block)) return null;
    const d = this.data, o = block * BLOCK + 512, n = d[o] | d[o + 1] << 8;
    if (n > BLOCK - 520 || d[o + 2] !== xor(d, o + 4, n)) return null;
    try { return JSON.parse(new TextDecoder().decode(d.subarray(o + 4, o + 4 + n))); } catch { return null; }
  }

  // Into the given block, or the first free one. Says which, or 0 when it did not work.
  write(save, subtitle, vram, block = 0) {
    if (!this.load() && !this.data) this.format();
    const at = block || this.free();
    if (!at) return 0;
    // The console has no clock: a count says which save is the newest.
    const stamp = 1 + Math.max(0, ...this.list().map((f) => (f && f.save && f.save.stamp) || 0));
    this.clear(at);
    const d = this.data, b = at * BLOCK, e = at * FRAME, name = NAME + String(at).padStart(2, '0');
    d[e] = 0x51; d[e + 5] = 0x20;                                 // directory frame: in use, first and only block
    for (let i = 0; i < name.length; i++) d[e + 10 + i] = name.charCodeAt(i);
    d[e + 127] = xor(d, e, 127);
    d[b] = 0x53; d[b + 1] = 0x43; d[b + 2] = 0x13; d[b + 3] = 1;   // "SC", three icon frames, one block
    sjis(`${TITLE} ${subtitle}`.slice(0, 32), d, b + 4);
    if (vram) this.icon(vram, b);
    const body = new TextEncoder().encode(JSON.stringify({ ...save, stamp })), o = b + 512;
    d[o] = body.length & 255; d[o + 1] = body.length >> 8; d.set(body, o + 4); d[o + 2] = xor(d, o + 4, body.length);
    return this.keep() ? at : 0;
  }

  remove(block) {
    if (!this.load()) return false;
    this.clear(block);
    return this.keep();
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
