// Minimal PNG writer, so the whole game can be looked at from Node.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function writePNG(path, w, h, rgba, scale = 1) {
  const W = w * scale, H = h * scale, raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0, o = 0; y < H; y++) { raw[o++] = 0; for (let x = 0; x < W; x++) { const i = (((y / scale) | 0) * w + ((x / scale) | 0)) * 4; raw[o++] = rgba[i]; raw[o++] = rgba[i + 1]; raw[o++] = rgba[i + 2]; } }
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
// Several frames side by side.
export class Sheet {
  constructor(cols, rows, w = 320, h = 240) { Object.assign(this, { cols, w, h, W: cols * w, H: rows * h, d: new Uint8Array(cols * w * rows * h * 4), n: 0 }); }
  add(rgba) {
    const x = (this.n % this.cols) * this.w, y = ((this.n / this.cols) | 0) * this.h; this.n++;
    for (let j = 0; j < this.h; j++) this.d.set(rgba.subarray(j * this.w * 4, (j + 1) * this.w * 4), ((y + j) * this.W + x) * 4);
  }
  save(path, scale = 1) { writePNG(path, this.W, this.H, this.d, scale); }
}
