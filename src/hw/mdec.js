// The motion decoder: the chip that made the movies possible. It turns runs
// of 16-bit codes into 8x8 blocks (dequantise, inverse DCT) and four luma plus
// two chroma blocks into one 16x16 macroblock. A frame is decoded in vertical
// strips 16 pixels wide, each uploaded to video memory as it is finished.

const ZIG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
// Quantisation matrix in zigzag order, as uploaded by the movie library.
const IQ = [2, 16, 16, 19, 16, 19, 22, 22, 22, 22, 22, 22, 26, 24, 26, 27, 27, 27, 26, 26, 26, 26, 27, 27, 27, 29, 29, 29, 34, 34, 34, 29, 29, 29, 27, 27, 29, 29, 32, 32, 34, 34, 37, 38, 37, 35, 35, 34, 35, 38, 38, 40, 40, 40, 48, 48, 46, 46, 56, 56, 58, 69, 69, 83];
export { ZIG, IQ };

const COS = new Float64Array(64);
for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) COS[u * 8 + x] = (u === 0 ? Math.SQRT1_2 : 1) * Math.cos(((2 * x + 1) * u * Math.PI) / 16) / 2;
const TMP = new Float64Array(64);
function idct(c, out, at) {
  for (let v = 0; v < 8; v++) for (let x = 0; x < 8; x++) {
    let s = 0;
    for (let u = 0; u < 8; u++) { const k = c[v * 8 + u]; if (k) s += k * COS[u * 8 + x]; }
    TMP[v * 8 + x] = s;
  }
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
    let s = 0;
    for (let v = 0; v < 8; v++) s += TMP[v * 8 + x] * COS[v * 8 + y];
    out[at + y * 8 + x] = s;
  }
}

const COEF = new Float64Array(64), BLK = new Float64Array(6 * 64);
export class MDEC {
  // codes: Uint16Array for one frame. Calls strip(x, bytes) per 16-pixel column,
  // bytes holding 24-bit pixels, 48 to a row. The chip can also give 15-bit pixels,
  // with the top bit set so that black is not taken for transparent: `short`.
  decode(codes, w, h, strip) {
    let p = 0;
    const bytes = new Uint8Array(48 * h);
    for (let mx = 0; mx < w; mx += 16) {
      for (let my = 0; my < h; my += 16) {
        for (let b = 0; b < 6; b++) {                       // Cr, Cb, then four of Y
          COEF.fill(0);
          const head = codes[p++], q = head >> 10;
          COEF[0] = (((head & 1023) << 22) >> 22) * IQ[0];
          let k = 0;
          for (;;) {
            const c = codes[p++];
            if (c === 0xfe00 || c === undefined) break;
            k += (c >> 10) + 1;
            if (k > 63) break;
            COEF[ZIG[k]] = ((((c & 1023) << 22) >> 22) * IQ[k] * q + 4) >> 3;
          }
          idct(COEF, BLK, b * 64);
        }
        for (let y = 0; y < 16; y++) {
          for (let x = 0; x < 16; x++) {
            const c = ((y >> 1) << 3) + (x >> 1), cr = BLK[c], cb = BLK[64 + c];
            const l = BLK[(2 + (y >> 3) * 2 + (x >> 3)) * 64 + (y & 7) * 8 + (x & 7)] + 128;
            const o = (my + y) * 48 + x * 3;
            const r = l + 1.402 * cr, g = l - 0.3437 * cb - 0.7143 * cr, u = l + 1.772 * cb;
            bytes[o] = r < 0 ? 0 : r > 255 ? 255 : r; bytes[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g; bytes[o + 2] = u < 0 ? 0 : u > 255 ? 255 : u;
          }
        }
      }
      strip(mx, bytes);
    }
    return p;
  }
  short(codes, w, h, strip) {
    const out = new Uint16Array(16 * h);
    return this.decode(codes, w, h, (x, b) => { for (let i = 0, o = 0; i < out.length; i++, o += 3) out[i] = b[o] >> 3 | (b[o + 1] >> 3) << 5 | (b[o + 2] >> 3) << 10 | 0x8000; strip(x, out); });
  }
}
