// Indoors. The room is a painting: two pictures that took a render farm (well,
// one graphics card) far longer than a thirtieth of a second. Only Linda is made
// of polygons. To let her walk behind the chair, pieces of the painting are
// drawn again on top of her, at the depth where the furniture would have stood.

import { rsin, rcos } from '../hw/gte.js';
import { TEX, b64 } from '../lib/tex.js';
import { OT, rgb, lerpRgb } from '../lib/gfx.js';
import { CABIN_ART } from '../data/cabin.js';
import { CAMS, ROOM, SOLID, SPOTS, camFor } from './cabin-data.js';
import { envAt } from './env.js';
import { Angler } from './actor.js';
import { PAD } from './sim.js';
import { COL } from './ui.js';
import { clock } from './play.js';
import { invitation } from './feast.js';

const M = 128, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapA = (a) => ((a + 2048) & 4095) - 2048;

// Unpacks the four pictures. Done once, while the logo spins.
export async function unpackCabin() {
  const out = {};
  for (const [k, p] of Object.entries(CABIN_ART.pics)) {
    const s = new Blob([b64(p.px)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    out[k] = { pal: p.pal, px: new Uint16Array(await new Response(s).arrayBuffer()) };
  }
  return out;
}

export class Cabin {
  constructor(game, sim) {
    this.game = game; this.g = game.g; this.ui = game.ui; this.snd = game.snd; this.sc = game.sc; this.sim = sim;
    this.angler = new Angler(); this.angler.showRod = false;
    this.x = 2.75; this.z = 0; this.yaw = 3072; this.speed = 0; this.cam = 1; this.foot = 0; this.steer = null;
    this.night = envAt(sim.hour).lamp > 0.45 ? 1 : 0;
    this.load();
    this.msg = null;
    if (sim.entries >= 7 && !sim.flags.red) this.say(['Seven pages filled. Only the last one is empty.', 'The photograph on the wall hangs crooked. It did not do that yesterday.']);
    else if (sim.log.berta && !sim.flags.invited) { sim.flags.invited = 1; this.say(invitation(sim)); }
    else if (sim.trapReady && !sim.trap.told) { sim.trap.told = 1; this.say('Morning. The trap has been out all night.'); }
    else if (!sim.flags.seenCabin) { sim.flags.seenCabin = 1; this.say(['Tar, coffee, wet wool. It smells the way it did when I was eight.', 'The logbook is on the table by the window. The tackle box is on the workbench.']); }
  }

  load() {
    const V = this.g.gpu, pics = this.game.assets.cabin;
    for (let c = 0; c < 2; c++) {
      const p = pics[`${c}${this.night ? 'night' : 'day'}`];
      V.load(640 + c * 160, 0, 160, 240, p.px); V.load(640, 240 + c, 232, 1, p.pal);
    }
    this.force = true;
  }

  say(pages, then) { this.msg = { pages: Array.isArray(pages) ? pages : [pages], at: 0, n: 0, then }; }

  blocked(x, z) {
    if (Math.abs(x) > ROOM.x - 0.3 || Math.abs(z) > ROOM.z - 0.3) return true;
    for (const [x0, z0, x1, z1] of Object.values(SOLID)) if (x > x0 - 0.22 && x < x1 + 0.22 && z > z0 - 0.22 && z < z1 + 0.22) return true;
    return false;
  }

  step(inp) {
    const s = this.sim, S = this.snd, m = this.angler;
    S.play('cabin'); S.beds({ fire: 0.16, ...(s.weather().rain > 0.05 ? { rain: 0.1 } : {}) });
    s.hour += 1 / 30 / 45 * 0.5; if (s.hour >= 24) { s.hour -= 24; s.day++; }
    if (this.msg) this.talk(inp);
    else {
      let ax = inp.x, ay = inp.y;
      if (this.game.opts.control === 'free') {
        // Pushing the stick keeps its meaning through a camera cut until it is let go.
        const on = Math.hypot(ax, ay) > 0.3;
        if (!on) this.steer = null; else if (this.steer === null) this.steer = CAMS[this.cam].yaw;
        if (on) { const d = wrapA(this.steer + Math.round((Math.atan2(ax, ay) * 2048) / Math.PI) - this.yaw); ax = clamp(d / 160, -2, 2); ay = Math.abs(d) < 800 ? 1 : 0; }
      }
      this.yaw = (this.yaw + Math.round(ax * 56)) & 4095;
      const want = ay > 0.1 ? (inp.has(PAD.SQ) ? 2.7 : 1.45) * ay : ay < -0.1 ? 0.9 * ay : 0;
      this.speed += (want - this.speed) * 0.35;
      const v = this.speed / 30, dx = (rsin(this.yaw) * v) / 4096, dz = (rcos(this.yaw) * v) / 4096;
      if (!this.blocked(this.x + dx, this.z + dz)) { this.x += dx; this.z += dz; } else if (!this.blocked(this.x + dx, this.z)) this.x += dx; else if (!this.blocked(this.x, this.z + dz)) this.z += dz; else this.speed *= 0.5;
      this.near = null; let best = 0.85;
      for (const p of SPOTS) { if (p.when && !p.when(s)) continue; const d = Math.hypot(p.x - this.x, p.z - this.z); if (d < best) { best = d; this.near = p; } }
      if (inp.hit(PAD.CIR) && this.near) this.use(this.near.id);
      else if (inp.hit(PAD.X) && this.near) this.use(this.near.id);
    }
    if (this.msg) this.speed = 0;
    this.cam = camFor(this.x, this.z, this.cam);
    m.x = this.x * M | 0; m.y = 0; m.z = this.z * M | 0; m.yaw = this.yaw; m.speed = this.speed * 0.6;
    if (Math.abs(this.speed) > 0.2) { m.play('walk'); this.foot += Math.abs(this.speed); if (this.foot > 15) { this.foot = 0; const rug = this.x > -1.75 && this.x < 1.35 && Math.abs(this.z) < 1; S.fx('wood', { vol: rug ? 0.14 : 0.34, pitch: 0.8 + (this.game.t % 5) * 0.05 }); } } else m.play('idle');
    m.step();
  }

  talk(inp) {
    const T = this.msg, s = T.pages[T.at];
    if (T.n < s.length) { T.n += 1.4; if (inp.hit(PAD.X) || inp.hit(PAD.CIR)) T.n = s.length; else if (Math.floor(T.n) % 3 === 0) this.snd.fx('tick', { vol: 0.05, pitch: 1.6, rev: false }); } else if (inp.hit(PAD.X) || inp.hit(PAD.CIR)) { T.at++; T.n = 0; if (T.at >= T.pages.length) { this.msg = null; if (T.then) T.then(); } }
  }

  use(id) {
    const s = this.sim, G = this.game;
    if (id === 'door') { G.door(false); return; }
    if (id === 'log') { this.snd.fx('page'); G.openLogbook(); return; }
    if (id === 'tackle') { s.refill(); this.snd.fx('tick', { vol: 0.6 }); G.openTackle(); return; }
    if (id === 'bed') { G.openBed(this); return; }
    if (id === 'feast') { G.openFeast(this); return; }
    if (id === 'stove') { this.say(this.night ? 'Still warm. The kettle says it needs another minute. It always does.' : 'Birch burns clean. Grandfather never put anything else in it.'); return; }
    if (id === 'window') { const w = s.weather(), h = s.hour; this.say(`${clock(h)}. ${w.rain > 0.1 ? 'Rain on the lake. The trout will like that.' : h < 5.6 || h > 20.3 ? 'Dark. Something heavy rolls out at Gropahålet.' : h < 8 ? 'Mist on the water. The tench feed now, by the lilies.' : h < 18 ? 'Broad daylight. Perch by the jetty, pike in the reeds.' : 'The light is going. Zander time, out where it is deep.'}`); return; }
    if (id === 'photo') {
      if (s.entries >= 7 && !s.flags.red) {
        this.say(['Grandfather, laughing, the year before I was born.', 'There is something behind the frame. A spoon, painted red, and a note.', '"I made two. She took the first in 1971. At Gropahålet, in the evening, deep and slow. Stop now and then. Good luck. You will need the good kind."', 'You got the red spoon.'], () => { s.flags.red = true; s.stock.red = 1; s.lure = 5; this.snd.play('entry'); G.autosave(); });
      } else if (s.log.berta) this.say('Grandfather, laughing. Both spoons hang under the frame now.');
      else this.say(['Grandfather, laughing, the year before I was born.', 'On the back: "Yngsjön, 1970. Nothing biting. Best day of the summer."']);
    }
  }

  drawBack(color = 0x808080) {
    const g = this.g, c = this.cam, V = g.gpu.vram, e = envAt(this.sim.hour, this.sim.weather().cloud), t = this.game.t;
    const o = (240 + c) * 1024 + 640, p15 = (k) => ((k & 255) >> 3) | ((k >> 11) & 31) << 5 | ((k >> 19) & 31) << 10 || 0x0421;
    // The fire flickers and the window follows the sun: 24 palette entries, no new pixels.
    for (let i = 0; i < 8; i++) { const f = 150 + ((rsin(t * 190 + i * 1100) + rsin(t * 317 + i * 600)) >> 6); V[o + 232 + i] = p15(rgb(Math.min(255, f + 70), clamp(f * 0.62, 0, 255) | 0, clamp(f * 0.2, 0, 255) | 0)); }
    for (let i = 0; i < 16; i++) V[o + 240 + i] = p15(lerpRgb(i < 8 ? lerpRgb(e.top, e.hor, i * 580) : i < 10 ? lerpRgb(e.fog, rgb(20, 40, 34), 2400) : lerpRgb(e.hor, e.top, 2000 + i * 100), 0xf4f8ff, (1 - e.lamp) * 2300 | 0));
    this.vx = 640 + c * 160; this.clut = (240 + c) << 6 | 40;
    g.backdrop(this.vx, this.clut, 0, 0, 320, 240, { color });
  }

  draw() {
    const { g, sc, angler: m } = this, C = CAMS[this.cam], cam = sc.cam, day = !this.night;
    // One light from the window and one from the lamp or the stove, whichever is nearer.
    const to = (x, y, z) => { const dx = x - this.x, dy = -(y - 1.2), dz = z - this.z, d = Math.hypot(dx, dy, dz); return [dx / d * 4096 | 0, dy / d * 4096 | 0, dz / d * 4096 | 0, d]; };
    const w = to(-0.3, 1.5, -2.5), l = to(0.2, 0.95, -2.03), f = to(-2.6, 0.5, -2), q = l[3] < f[3] ? l : f, k = clamp(2.6 / (0.8 + q[3]), 0.35, 1.5), fl = 0.94 + rsin(this.game.t * 210) / 60000;
    const env = {
      top: 0, hor: 0, fog: 0, near: 1e6, far: 2e6, tint: day ? rgb(116, 108, 98) : rgb(130, 98, 70), lamp: 0,
      dirs: [w[0], w[1], w[2], q[0], q[1], q[2], 0, -4096, 0],
      cols: day ? [150, 142, 128, 60 * k, 40 * k, 20 * k, 26, 24, 22] : [10, 14, 24, 190 * k * fl, 124 * k * fl, 66 * k * fl, 22, 16, 12], back: day ? [44, 40, 38] : [34, 24, 20],
    };
    sc.setEnv(env, this.force); this.force = false;
    g.gte.H = 280;
    Object.assign(cam, { x: C.x * M | 0, y: -C.y * M | 0, z: C.z * M | 0, yaw: C.yaw, pitch: C.pitch, roll: 0 }); cam.update();
    this.drawBack();
    sc.flatQuad(TEX.shadow, m.x, -1, m.z, 46, rgb(60, 60, 60), OT.WORLD, { semi: 3, bias: 6, noFog: true });
    m.draw(sc, { noFog: true });
    // Furniture in front of her: compare depths at the corner of it nearest to her.
    const mz = sc.depthOf(m.x, m.z);
    for (const [name, list] of Object.entries(CABIN_ART.masks[this.cam])) {
      const [x0, z0, x1, z1] = SOLID[name], nx = clamp(this.x, x0, x1), nz = clamp(this.z, z0, z1);
      if (sc.depthOf(nx * M | 0, nz * M | 0) >= mz) continue;
      const z = Math.max(0, (mz - 60) >> 4);
      for (const [x, y, w2, h] of list) g.backdrop(this.vx, this.clut, x, y, w2, h, { sec: OT.WORLD, z });
    }
    if (this.game.hideHud) return;
    const ui = this.ui;
    const now = `Day ${this.sim.day}  ${clock(this.sim.hour)}`; ui.plate(14, 13, ui.width(now) + 10, 17); ui.text(now, 18, 15);
    if (this.msg) this.box(this.msg); else if (this.near) ui.prompts([['o', this.near.text]], 160, 211);
  }

  box(T) {                                        // as tall as what is said
    const ui = this.ui, L = ui.wrap(T.pages[T.at], 260), h = Math.max(48, L.length * 14 + 30), y = 224 - h; let left = Math.floor(T.n);
    ui.window(16, y, 288, h);
    L.forEach((l, i) => { if (left > 0) ui.text(l.slice(0, left), 28, y + 9 + i * 14, { color: T.pages[T.at][0] === '"' ? COL.gold : COL.text }); left -= l.length + 1; });
    if (T.n >= T.pages[T.at].length && (this.game.t >> 3) & 1) ui.button('x', 292 - ui.buttonWidth('x'), 206);
  }
}
