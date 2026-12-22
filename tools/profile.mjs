// GPU time per ordering-table section for the views in look.mjs.
import { Gfx, OT } from '../src/lib/gfx.js';
import { GPU } from '../src/hw/gpu.js';
const tag = new Map();
const add = Gfx.prototype.add;
Gfx.prototype.add = function (sec, z, n) { tag.set(this.pp << 2, sec); add.call(this, sec, z, n); };
const names = Object.fromEntries(Object.entries(OT).map(([k, v]) => [v.base, k]));
GPU.prototype.drawList = function (ram, addr) {
  const by = {};
  while (addr !== 0xffffff) {
    const i = addr >> 2, h = ram[i], n = h >>> 24;
    if (n) { const t0 = this.stats.ticks, q0 = this.stats.pixels; let p = i + 1; while (p < i + 1 + n) p = this.exec(ram, p, i + 1 + n); const s = tag.get(addr); const k = s ? names[s.base] : 'ENV'; const b = by[k] || (by[k] = [0, 0, 0]); b[0]++; b[1] += this.stats.ticks - t0; b[2] += this.stats.pixels - q0; }
    addr = h & 0xffffff;
  }
  tag.clear();
  this.prof = by;
  if (process.env.PROF && this.n++ % 2) console.log(Object.entries(by).map(([k, b]) => `${k} ${b[0]}p ${(b[1] / 564480).toFixed(2)}vb ${(b[2] / 76800).toFixed(1)}scr`).join(' | '));
};
GPU.prototype.n = 0;
await import('./look.mjs');
