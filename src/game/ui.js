// Windows, buttons, gauges and menus. Everything keeps 16 pixels away from the
// edges, because a television of the day hid them behind its frame.

import { TEX, FONT } from '../lib/tex.js';
import { rgb } from '../lib/gfx.js';
import { rsin, rcos } from '../hw/gte.js';
import { PAD } from './sim.js';

export const COL = { text: 0x808080, dim: rgb(84, 90, 96), gold: rgb(150, 118, 60), hot: rgb(160, 84, 52), blue: rgb(84, 116, 150), green: rgb(84, 140, 84), dark: rgb(40, 44, 52), paper: rgb(140, 128, 104) };
// What the buttons are called on a keyboard. Prompts follow the last thing touched.
export const KEYCAP = { x: 'X', o: 'C', s: 'Z', t: 'V', L1: 'Q', R1: 'E', start: 'Enter', select: 'M' };
const PLATE = rgb(146, 138, 124);                  // taken away from the picture, so a bright sky ends up dark in one pass
const ICON = { x: 'b_x', o: 'b_o', s: 'b_s', t: 'b_t', up: 'b_up', down: 'b_down', left: 'b_left', right: 'b_right' };

export class UI {
  constructor(g) { this.g = g; this.t = 0; this.keys = false; }
  text(s, x, y, o = {}) { return this.g.text(o.big ? FONT.big : FONT.small, s, x, y, { z: 4, ...o }); }
  width(s, big) { return this.g.textWidth(big ? FONT.big : FONT.small, s); }
  wrap(s, w, big) { return this.g.wrap(big ? FONT.big : FONT.small, s, w); }

  // A skinned box: nine pieces of one 24 x 24 texture over a see-through fill.
  window(x, y, w, h, { z = 9, title = '', solid = false } = {}) {
    const g = this.g, t = TEX.frame;
    // The fill darkens what is behind it twice: average with black, then again.
    if (solid) g.grad(x + 3, y + 3, w - 6, h - 6, rgb(26, 34, 46), rgb(20, 28, 40), rgb(12, 16, 26), rgb(8, 12, 20), { z: z + 1 });
    else { g.tile(x + 3, y + 3, w - 6, h - 6, rgb(10, 16, 28), { semi: 1, z: z + 1 }); g.tile(x + 3, y + 3, w - 6, h - 6, rgb(16, 22, 34), { semi: 1, z: z + 2 }); }
    const sp = (u, v, X, Y, W = 8, H = 8) => g.image(t, X, Y, W, H, { u, v, tw: 8, th: 8, z });
    sp(0, 0, x, y); sp(16, 0, x + w - 8, y); sp(0, 16, x, y + h - 8); sp(16, 16, x + w - 8, y + h - 8);
    sp(8, 0, x + 8, y, w - 16); sp(8, 16, x + 8, y + h - 8, w - 16); sp(0, 8, x, y + 8, 8, h - 16); sp(16, 8, x + w - 8, y + 8, 8, h - 16);
    if (title) { const tw = this.width(title) + 12; g.tile(x + 10, y - 3, tw, 14, rgb(20, 26, 36), { z: z - 1 }); this.text(title, x + 16, y - 3, { color: COL.gold, z: z - 2 }); }
  }

  // A see-through strip behind text that stands on the picture itself.
  plate(x, y, w, h, z = 8) { this.g.tile(x, y, w, h, PLATE, { semi: 3, z }); }

  cap(name) { return this.keys && KEYCAP[name] ? KEYCAP[name] : ICON[name] ? null : name === 'start' ? 'Start' : name === 'select' ? 'Select' : name; }
  buttonWidth(name) { const c = this.cap(name); return c ? Math.max(13, this.width(c) + 6) : 13; }
  button(name, x, y, z = 4) {
    const g = this.g, c = this.cap(name), w = this.buttonWidth(name);
    if (!c) { g.sprite(TEX[ICON[name]], x, y, { z }); return w; }
    g.tile(x, y, w, 12, rgb(92, 96, 108), { z: z + 1 }); g.tile(x, y + 11, w, 2, rgb(40, 42, 50), { z });   // shoulder buttons and keys
    this.text(c, x + (w >> 1), y, { z: z - 1, align: 1 });
    return w;
  }

  bigWidth(name) { const c = this.cap(name); return c ? Math.max(28, this.width(c, true) + 14) : 26; }
  // The same button at twice the size, for the one moment that cannot wait.
  bigButton(name, x, y, z = 4) {
    const g = this.g, c = this.cap(name);
    if (!c) { g.image(TEX[ICON[name]], x, y, 26, 26, { z }); return 26; }
    const w = Math.max(28, this.width(c, true) + 14); g.tile(x, y, w, 24, rgb(74, 78, 92), { z: z + 1 }); g.tile(x, y + 23, w, 4, rgb(128, 122, 112), { z });
    this.text(c, x + (w >> 1), y + 1, { big: true, align: 1, z: z - 1 }); return w;
  }

  // Text with buttons in it: "Hold {x} to reel". Wrapped so that the lines come
  // out about as long as each other, instead of leaving one word on the last.
  parts(s) { return s.split(/(\{\w+\})/).filter(Boolean).map((p) => (p[0] === '{' ? { b: p.slice(1, -1) } : { s: p })); }
  richWidth(s, big) { return this.parts(s).reduce((w, p) => w + (p.b ? this.buttonWidth(p.b) + 1 : this.width(p.s, big)), 0); }
  lines(s, max, big) {
    const words = s.split(' '), cut = (w) => { const out = []; let l = ''; for (const q of words) { const n = l ? l + ' ' + q : q; if (l && this.richWidth(n, big) > w) { out.push(l); l = q; } else l = n; } return [...out, l]; };
    const n = cut(max).length; let w = max; while (n > 1 && w > 60 && cut(w - 6).length === n) w -= 6;
    return cut(w);
  }
  rich(s, x, y, o = {}) {
    const W = this.richWidth(s, o.big); x -= o.align === 1 ? W >> 1 : o.align === 2 ? W : 0;
    for (const p of this.parts(s)) x = p.b ? x + this.button(p.b, x, y + (o.big ? 4 : 0), (o.z === undefined ? 4 : o.z) + 1) + 1 : this.text(p.s, x, y, { ...o, align: 0 });
    return x;
  }
  // A message on a plate, centred. Returns the height it took.
  note(s, y, o = {}) {
    const L = this.lines(s, o.max || 252), w = Math.max(...L.map((l) => this.richWidth(l))) + 16, h = L.length * 14 + 6;
    this.plate(160 - (w >> 1), y - 3, w, h);
    L.forEach((l, i) => this.rich(l, 160, y + i * 14, { align: 1, ...o }));
    return h;
  }
  // The one thing to do right now, in big letters.
  call(button, s, x, y, color = COL.gold) {
    const w = (button ? this.buttonWidth(button) + 6 : 0) + this.width(s, true) + 16, l = Math.max(16, Math.min(304 - w, x - (w >> 1)));
    this.plate(l, y - 4, w, 26);
    const at = button ? l + 8 + this.button(button, l + 8, y + 3) + 6 : l + 8;
    this.text(s, at, y, { big: true, color });
  }

  // prompts: [[button or buttons, label], ...] centred on x, or left/right aligned
  prompts(list, x, y, align = 1, bare = false) {
    const B = (b) => (Array.isArray(b) ? b : [b]), W = (b) => B(b).reduce((w, q) => w + this.buttonWidth(q) + 2, -2);
    const full = list.reduce((s, [b, l]) => s + W(b) + 4 + this.width(l), 0) + (list.length - 1) * 11;
    x -= align === 1 ? full >> 1 : align === 2 ? full : 0;
    if (!bare) this.plate(x - 7, y - 3, full + 14, 18);
    for (const [b, l] of list) { for (const q of B(b)) x += this.button(q, x, y) + 2; x = this.text(l, x + 2, y, { color: rgb(124, 126, 128) }) + 11; }
  }

  gauge(x, y, w, h, v, c0, c1, { back = rgb(18, 20, 26), z = 5, zones = [] } = {}) {
    const g = this.g, n = Math.max(0, Math.min(w, Math.round(w * v)));
    g.tile(x - 2, y - 2, w + 4, h + 4, rgb(120, 104, 72), { z: z + 3 }); for (const [a, b, c] of zones) g.tile(x + a, y - 1, b - a, h + 2, c, { z: z + 2 }); g.tile(x - 1, y - 1, w + 2, h + 2, back, { z: z + 2 });
    if (n) { g.grad(x, y, n, h, c0, c1, c0, c1, { z: z + 1 }); g.tile(x, y, n, 1, rgb(70, 70, 70), { semi: 2, z }); }
  }

  // A filled circle, and a ring with a certain thickness: twenty-four flat pieces.
  disc(x, y, r, color, z) { this.ring(x, y, 0, r, color, z); }
  ring(x, y, r0, r1, color, z, n = 24) {
    const g = this.g, X = (r, i) => x + Math.round((rcos((i * 4096) / n) * r) / 4096), Y = (r, i) => y + Math.round((rsin((i * 4096) / n) * r) / 4096);
    for (let i = 0; i < n; i++) { g.tri(X(r1, i), Y(r1, i), X(r1, i + 1), Y(r1, i + 1), X(r0, i), Y(r0, i), color, { z }); if (r0 > 0) g.tri(X(r1, i + 1), Y(r1, i + 1), X(r0, i + 1), Y(r0, i + 1), X(r0, i), Y(r0, i), color, { z }); }
  }

  // The reel, seen from the side of its handle. `turn` is where the handle is, `speed`
  // 0 to 1 how fast it goes, `out` that the fish is pulling line off it.
  reel(x, y, turn, speed, out) {
    const g = this.g, c = out ? rgb(214, 116, 50) : speed > 0.05 ? rgb(210, 170, 80) : rgb(96, 104, 116), at = (r, a) => [x + Math.round((rcos(a) * r) / 4096), y + Math.round((rsin(a) * r) / 4096)];
    this.disc(x, y, 12, rgb(30, 34, 42), 6); this.ring(x, y, 9, 12, c, 5);
    for (let i = 0; i < 3; i++) { const a = (out ? -this.t * 420 : turn * 2) + i * 1365, p = at(8, a), q = at(3, a); g.line(q[0], q[1], p[0], p[1], rgb(120, 126, 138), { z: 5 }); }
    // Behind a fast handle the last two places it was in are still there.
    for (let k = speed > 0.35 ? 2 : 0; k >= 0; k--) { const [hx, hy] = at(17, turn - k * 330), v = [230, 120, 70][k], col = rgb(v, v, v * 0.94 | 0); for (const j of [0, 1]) { g.line(x + j, y, hx + j, hy, col, { z: 3 }); g.line(x, y + j, hx, hy + j, col, { z: 3 }); } g.tile(hx - 2, hy - 2, 5, 5, k ? rgb(v, v >> 1, v >> 2) : rgb(226, 104, 44), { z: k ? 3 : 2 }); }
    this.disc(x, y, 3, rgb(220, 206, 160), 2);
  }

  // Darkens or brightens the whole picture. There is no alpha, so a fade
  // subtracts the same amount from every pixel until nothing is left.
  fade(k, white = false) {
    if (k <= 0) return;
    const v = Math.min(255, Math.round(k * 255));
    this.g.tile(0, 0, 320, 240, rgb(v, v, v), { semi: white ? 2 : 3, z: 0 });
  }
  pulse(rate = 90) { return (rsin(this.t * rate) + 4096) / 8192; }
}

// A list of choices. Items: { label, act, value, turn(dir), note, off }
export class Menu {
  constructor(items, at = 0) { this.items = items; this.at = at; }
  get list() { return typeof this.items === 'function' ? this.items() : this.items; }
  step(inp, snd) {
    const L = this.list, n = L.length;
    let d = (inp.rep(PAD.DOWN) ? 1 : 0) - (inp.rep(PAD.UP) ? 1 : 0);
    if (d) { do { this.at = (this.at + d + n) % n; } while (L[this.at].off && !L[this.at].note); snd.fx('move', { rev: false }); }
    const it = L[this.at];
    d = (inp.rep(PAD.RIGHT) ? 1 : 0) - (inp.rep(PAD.LEFT) ? 1 : 0);
    if (d && it.turn) { it.turn(d); snd.fx('move', { rev: false, pitch: 1.2 }); return null; }
    if (inp.hit(PAD.X) || inp.hit(PAD.START)) {
      if (it.off) { snd.fx('no', { rev: false }); return null; }
      if (it.act) { snd.fx('ok', { rev: false }); it.act(); } else if (it.turn) { it.turn(1); snd.fx('move', { rev: false, pitch: 1.2 }); }
      return it;
    }
    return null;
  }
  draw(ui, x, y, w, { step = 16, align = 0, from = 0, rows = 99, bar = true } = {}) {
    const L = this.list;
    L.slice(from, from + rows).forEach((it, k) => {
      const i = k + from, on = i === this.at, Y = y + k * step, c = it.off ? COL.dim : on ? COL.text : rgb(108, 112, 118), tone = on ? COL.gold : rgb(108, 102, 84);
      if (on) { const p = 20 + ui.pulse(120) * 26 | 0; ui.g.grad(x - 4, Y - 1, w + 8, step - 2, rgb(p + 20, p + 8, p * 0.3 | 0), 0, rgb(p + 20, p + 8, p * 0.3 | 0), 0, { semi: 2, z: 6 }); if (!align) ui.g.sprite(TEX.b_right, x - 1, Y, { z: 4, color: rgb(150, 126, 80) }); }
      ui.text(it.label, align === 1 ? x + (w >> 1) : x + 16, Y, { color: c, align });
      if (it.value === undefined) return;
      const r = it.turn && on ? x + w - 16 : x + w;                 // arrows, where left and right do something
      let l;
      if (it.of) { l = r - it.of * 5; for (let q = 0; q < it.of; q++) ui.g.tile(l + q * 5, Y + 2, 4, 8, q < it.value ? tone : rgb(34, 40, 50), { z: 4 }); } else { ui.text(String(it.value), r, Y, { color: tone, align: 2 }); l = r - ui.width(String(it.value)); }
      if (it.turn && on) { ui.g.sprite(TEX.b_left, l - 16, Y, { z: 4 }); ui.g.sprite(TEX.b_right, x + w - 13, Y, { z: 4 }); }
    });
    if (bar && L.length > rows) { const h = rows * step - 4, n = Math.max(8, h * rows / L.length | 0), Y = y + (h - n) * from / (L.length - rows) | 0; ui.g.tile(x + w + 7, y, 2, h, rgb(34, 40, 50), { z: 5 }); ui.g.tile(x + w + 7, Y, 2, n, COL.gold, { z: 4 }); }
  }
}
