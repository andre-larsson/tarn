// Textures: where each one sits in video memory, and the fogged palettes.

import { PACK, TEXELS } from '../data/textures.js';

export function b64(s) {
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const TEX = {};
for (const [name, m] of Object.entries(PACK.tex)) {
  TEX[name] = {
    name, w: m.w, h: m.h, u: m.u, v: m.v, clut: m.clut, fogged: m.fog === 1, pal: m.pal, o: m.o, x: m.x, y: m.y,
    cut: m.cut || null,                         // standing pictures: row, then left and right of the part above and below it
    tp: (m.x >> 6) | (m.y >> 8) << 4,           // texture page attribute, 4 bits per texel
    avg: (m.avg[0] | m.avg[1] << 8 | m.avg[2] << 16) >>> 0,
  };
}
export const FONT = {
  small: { tex: TEX.small, glyphs: PACK.fonts.small, h: 12 },
  big: { tex: TEX.big, glyphs: PACK.fonts.big, h: 20 },
};
export const FISH_SHAPE = PACK.fish;
// The same letters for writing on paper: a second palette leaves out the shadow.
export const INK_CLUT = 511 << 6 | 1008 >> 4;          // the last of the fixed ones; the packer fills them from the first

// The perch again, for the memory card: its own palette is redrawn with every change of light.
export const CARD_CLUT = 511 << 6 | 992 >> 4;

// UV corners of a sub-rectangle, in Z order.
export function uvRect(t, u = 0, v = 0, w = t.w, h = t.h) {
  const u0 = t.u + u, v0 = t.v + v, u1 = u0 + w - 1, v1 = v0 + h - 1;
  return [u0, v0, u1, v0, u0, v1, u1, v1];
}

export function uploadTextures(gpu) {
  const raw = b64(TEXELS);
  const words = new Uint16Array(raw.buffer);
  for (const t of Object.values(TEX)) {
    const w = (t.w + 3) >> 2;
    gpu.load(t.x + (t.u >> 2), t.y + t.v, w, t.h, words, t.o >> 1);
    if (!t.fogged) gpu.load((t.clut & 63) << 4, t.clut >> 6, 16, 1, t.pal);
  }
  gpu.load((INK_CLUT & 63) << 4, INK_CLUT >> 6, 16, 1, Array.from({ length: 16 }, (_, i) => (i < 11 ? 0 : 0x7fff)));
  gpu.load((CARD_CLUT & 63) << 4, CARD_CLUT >> 6, 16, 1, TEX.perch.pal);
}

// Builds all 16 steps of every world palette: tinted by the time of day, then
// mixed towards the fog. `only` limits the work to one step, so that slow
// changes of light can be spread over sixteen frames.
export function buildCluts(gpu, tint, fog, only = -1) {
  const V = gpu.vram;
  const tr = tint & 255, tg = (tint >> 8) & 255, tb = (tint >> 16) & 255;
  const fr = (fog & 255) >> 3, fg = ((fog >> 8) & 255) >> 3, fb = ((fog >> 16) & 255) >> 3;
  let n = 0;
  for (const t of Object.values(TEX)) {
    if (!t.fogged) continue;
    const x = (t.clut & 63) << 4, y = t.clut >> 6;
    for (let l = only < 0 ? 0 : only; l < (only < 0 ? 16 : only + 1); l++) {
      const o = (y + l) * 1024 + x;
      for (let i = 0; i < 16; i++) {
        const c = t.pal[i];
        if (c === 0) { V[o + i] = 0; continue; }
        let r = ((c & 31) * tr) >> 7, g = (((c >> 5) & 31) * tg) >> 7, b = (((c >> 10) & 31) * tb) >> 7;
        if (r > 31) r = 31; if (g > 31) g = 31; if (b > 31) b = 31;
        r += ((fr - r) * l) / 15; g += ((fg - g) * l) / 15; b += ((fb - b) * l) / 15;
        const q = (r + 0.5) | ((g + 0.5) | 0) << 5 | ((b + 0.5) | 0) << 10;
        V[o + i] = q === 0 ? 0x0421 : q;
        n++;
      }
    }
  }
  return n * 11;                                 // ticks, had the GTE done it three at a time
}

// Palette cycling: the water ripples by rotating colours, not by moving texels.
export function cyclePalette(gpu, t, shift, r, g, b) {
  const V = gpu.vram, o = (t.clut >> 6) * 1024 + ((t.clut & 63) << 4);
  for (let i = 1; i < 16; i++) {
    const k = Math.max(0, i - 4 + Math.abs(((i + shift) % 8) - 4) * 2) / 15;
    const c = Math.min(31, (r * k) >> 3) | Math.min(31, (g * k) >> 3) << 5 | Math.min(31, (b * k) >> 3) << 10;
    V[o + i] = c | 0x8000;
  }
}
