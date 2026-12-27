// Everything that is neither the lake nor the cabin: logos, menus, books.

import { TEX, INK_CLUT } from '../lib/tex.js';
import { OT, OT_TOTAL, rgb } from '../lib/gfx.js';
import { envAt } from './env.js';
import { Builder } from './world.js';
import { rsin, rcos } from '../hw/gte.js';
import * as W from './world.js';
import { drawFish, drawLure } from './actor.js';
import { PAD, Sim, SLACK, TIGHT, RED } from './sim.js';
import { FILES } from './memcard.js';
import { WARN } from './boat.js';
import { SPECIES, PAGES, LURES, byId, nextPage } from './species.js';
import { forecast, nightOf } from './night.js';
import { drawMoon } from './scene.js';
import { Menu, COL } from './ui.js';
import { Play, clock, goal, hours, others, otherFish } from './play.js';
import { Cabin } from './cabin.js';
import { Movie } from './movie.js';
import { Bot, PLAN } from './bot.js';

const M = 128;
const flatEnv = (tint = 0x808080) => ({ top: 0, hor: 0, fog: 0, near: 1e6, far: 2e6, tint, lamp: 0, dirs: [-1800, -2600, -2400, 3000, -800, 1500, 0, 4096, 0], cols: [150, 150, 146, 40, 50, 70, 20, 18, 16], back: [44, 46, 54] });
const kgText = (kg) => (kg < 1 ? `${Math.round(kg * 1000)} g` : `${kg.toFixed(kg < 10 ? 2 : 1)} kg`);

// --- Power on -----------------------------------------------------------------------
// The studio logo is also the loading screen: one sound sample is packed per
// frame while the spoon turns, and nobody notices the wait.
export class Boot {
  constructor(game) { this.game = game; this.t = 0; }
  step(inp) {
    this.t++;
    const S = this.game.snd, more = S.loadNext();
    if (this.t === 46 && S.S.bell) { S.fx('bell', { vol: 0.4, pitch: 0.5 }); S.fx('bell', { vol: 0.3, pitch: 0.75 }); }
    if (this.t === 62 && S.S.bell) S.fx('bell', { vol: 0.3, pitch: 1.12 });
    if (!more && this.t > 60 && (this.t > 130 || inp.any)) this.game.go(new CardCheck(this.game));
  }
  draw() {
    const { g, sc, ui, t } = Object.assign({ t: this.t }, { g: this.game.g, sc: this.game.sc, ui: this.game.ui }), k = Math.min(1, t / 40);
    sc.setEnv(flatEnv(), t < 2); g.gte.H = 280; g.clearColor = 0;
    Object.assign(sc.cam, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }); sc.cam.update();
    drawLure(sc, 'red', 0, -26 - ((1 - k) ** 2 * 200) | 0, 210, t * 74, { roll: 1024, s: 9200, noFog: true });
    if (t > 34) {
      const s = 'A403', c = Math.min(1, (t - 34) / 24), W2 = [...s].reduce((a, ch) => a + ui.width(ch, true) + 4, -4); let x = 160 - (W2 >> 1);
      [...s].forEach((ch, i) => { const v = Math.max(0, Math.min(1, c * 2.4 - i * 0.14)); if (v > 0) ui.text(ch, x, 142 + Math.round((1 - v) * 10), { big: true, color: rgb(130 * v, 140 * v, 150 * v) }); x += ui.width(ch, true) + 4; });
      if (t > 66) ui.text('a403.space, 2026', 160, 170, { align: 1, color: rgb(130, 140, 150) });
    }
  }
}

// --- Memory card -----------------------------------------------------------------------
export class CardCheck {
  constructor(game) { this.game = game; this.t = 0; this.state = ''; }
  step(inp) {
    this.t++;
    if (this.t === 24) { const G = this.game; this.state = G.card.check(); G.file = 0; G.savedTo = this.state === 'ok' ? G.card.latest() : 0; G.save = G.card.read(G.savedTo); }
    if (this.t > (this.state === 'none' ? 130 : 66) || (this.t > 34 && inp.any)) this.game.go(this.game.assets.film ? new MovieScreen(this.game) : new Title(this.game));
  }
  draw() {
    const ui = this.game.ui, st = this.state; this.game.g.clearColor = 0;
    ui.window(40, 84, 240, 70, { solid: true, title: 'Memory card' });
    const save = this.game.save, saves = this.game.card.used();
    if (!st) { ui.text('Checking slot 1' + '.'.repeat((this.t >> 3) & 3), 56, 104); ui.text('Do not remove the memory card.', 56, 124, { color: COL.dim }); } else if (st === 'ok') { this.game.cardIcon(56, 106, this.t); ui.text(saves > 1 ? `${saves} saves found.` : 'Save data found.', 84, 104); ui.text(`Day ${save.day}, ${fishOf(save)}`, 84, 120, { color: COL.gold }); } else if (st === 'empty') { ui.text('No save data yet.', 56, 104); ui.text('A new game takes 1 block.', 56, 120, { color: COL.dim }); } else { ui.text('No memory card.', 56, 104, { color: COL.hot }); ui.wrap('This browser does not allow saving here. You can still play.', 210).forEach((l, i) => ui.text(l, 56, 118 + i * 13, { color: COL.dim })); }
  }
}
const fishOf = (save) => `${Object.keys(save.log).length} of 8 fish`;

// The card's fifteen blocks, as the console's own card screen showed them. mode: 'load' from the
// title, 'save' from the logbook (done says how it went), 'new' when there is no free block.
export class Saves {
  constructor(game, mode, done) {
    this.game = game; this.mode = mode; this.done = done; this.t = 0; this.ask = null;
    game.card.load(); this.read();
    const used = this.files.filter(Boolean), by = (f) => (f.save && f.save.stamp) || 0, newest = used.reduce((a, f) => (!a || by(f) > by(a) ? f : a), null), oldest = used.reduce((a, f) => (!a || by(f) < by(a) ? f : a), null);
    const at = mode === 'load' ? newest && newest.block : mode === 'new' ? oldest && oldest.block : game.file || game.card.free();
    this.at = (at || 1) - 1;
  }
  read() { this.files = this.game.card.list(); }
  step(inp) {
    const G = this.game, S = G.snd; this.t++;
    if (this.ask) { if (inp.hit(PAD.CIR)) { this.ask = null; S.fx('move'); } else this.ask.menu.step(inp, S); return; }
    const d = (inp.rep(PAD.RIGHT) ? 1 : 0) - (inp.rep(PAD.LEFT) ? 1 : 0) + 5 * ((inp.rep(PAD.DOWN) ? 1 : 0) - (inp.rep(PAD.UP) ? 1 : 0));
    if (d) { this.at = (this.at + d + FILES) % FILES; S.fx('move', { rev: false }); return; }
    const f = this.files[this.at], block = this.at + 1;
    if (inp.hit(PAD.CIR)) { S.fx('move'); G.closeOverlay(); return; }
    // The answer that changes nothing is first, so that pressing twice does no harm.
    const confirm = (question, no, yes, act) => { this.ask = { question, menu: new Menu([{ label: no, act: () => { this.ask = null; } }, { label: yes, act: () => { this.ask = null; act(); } }]) }; };
    if (this.mode === 'load') {
      if (inp.hit(PAD.SQ) && f) { S.fx('ok'); confirm('Delete this save for good?', 'Keep it', 'Delete it', () => { G.erase(block); this.read(); if (this.done) this.done(); }); } else if (inp.hit(PAD.X) || inp.hit(PAD.START)) { if (f && f.save) { S.fx('ok'); G.load(block); } else S.fx('no', { rev: false }); }
    } else if (inp.hit(PAD.X) || inp.hit(PAD.START)) {
      S.fx('ok');
      const go = this.mode === 'new' ? () => G.newGame(block) : () => { G.file = block; const ok = G.autosave(); S.fx(ok ? 'ok' : 'no'); G.closeOverlay(); this.done(ok); };
      // Its own block needs no question.
      if (!f || (this.mode === 'save' && block === G.file)) go(); else confirm(this.mode === 'new' ? 'Start the new game over this one?' : 'Save over this other game?', 'Keep it', 'Replace it', go);
    }
  }
  draw() {
    const G = this.game, { g, ui } = G, f = this.files[this.at];
    ui.window(24, 26, 272, 172, { solid: true, title: { load: 'Load game', save: 'Save game', new: 'The card is full' }[this.mode] });
    this.files.forEach((q, i) => {
      const x = 52 + (i % 5) * 44, y = 40 + ((i / 5) | 0) * 30, on = i === this.at;
      if (on) g.tile(x - 2, y - 2, 44, 30, COL.gold, { z: 8 });
      g.tile(x, y, 40, 26, q ? rgb(58, 70, 92) : rgb(30, 37, 52), { z: 7 });
      if (!q) return;
      if (q.save) G.cardIcon(x + 10, y + 5, on ? this.t : 0); else ui.text('?', x + 20, y + 7, { align: 1, color: COL.hot });
      if (this.mode === 'save' && q.block === G.file) g.tile(x + 3, y + 20, 34, 3, COL.gold, { z: 3 });          // where this game is saved
    });
    if (this.ask) { ui.text(this.ask.question, 160, 134, { align: 1, color: COL.hot }); this.ask.menu.draw(ui, 104, 152, 104, { step: 15 }); } else {
      const free = FILES - this.files.filter(Boolean).length;
      ui.text(`Block ${this.at + 1}`, 40, 134, { color: COL.dim }); ui.text(`${free} of ${FILES} free`, 280, 134, { align: 2, color: COL.dim });
      if (!f) ui.text('Empty', 40, 151, { color: COL.dim }); else if (!f.save) ui.text('Damaged data', 40, 151, { color: COL.hot }); else {
        const s = f.save; ui.text(`Day ${s.day}, ${clock(s.hour)}`, 40, 151); ui.text(fishOf(s), 280, 151, { align: 2, color: COL.gold });
        const note = this.mode === 'save' && f.block === G.file ? 'This game saves here.' : s.flags.done ? 'Old Berta has been landed.' : s.flags.red ? 'Has the red spoon.' : ''; if (note) ui.text(note, 40, 168, { color: COL.dim });
      }
    }
    const act = this.ask ? 'Choose' : { load: 'Load', save: 'Save here', new: 'Choose' }[this.mode];
    ui.prompts([['x', act], ...(this.mode === 'load' && !this.ask && f ? [['s', 'Delete']] : []), ['o', 'Back']], 160, 208, 1, true);
  }
}

export class MovieScreen {
  constructor(game) { this.game = game; this.m = new Movie(game.assets.film); this.noFade = true; game.snd.play(null); }
  // Runs outside the normal frame: no polygons, just the decoder.
  custom(inp) {
    const G = this.game;
    if (inp.hit(PAD.START) || inp.hit(PAD.X) || inp.hit(PAD.CIR) || this.m.done) { G.snd.beds({}); G.snd.spu.stopTag(6); G.reload(); G.go(new Title(G), true); return 2; }
    return this.m.frame(G.gpu, G.snd);
  }
}

// --- Title --------------------------------------------------------------------------------
const SHOTS = [[[W.HOME - 44, 2.1, 6], [W.HOME - 36, 2.3, 3], 1100, 1000], [[-9, 1.4, -21], [-4, 1.6, -17], 3300, 3420], [[-30, 0.7, 22], [-25, 0.8, 20], 1500, 1320], [[18, 6, -9], [12, 4.4, -7], 3000, 2900]];
export function lakeShot(game, t, hour, cloud = 0) {
  const sc = game.sc, n = 420, s = SHOTS[((t / n) | 0) % SHOTS.length], k = (t % n) / n, mix = (a, b) => a + (b - a) * k;
  sc.setEnv(envAt(hour, cloud), t % n < 2 || game.fresh); game.fresh = false; game.g.gte.H = 280;
  Object.assign(sc.cam, { x: mix(s[0][0], s[1][0]) * M | 0, y: -mix(s[0][1], s[1][1]) * M | 0, z: mix(s[0][2], s[1][2]) * M | 0, yaw: mix(s[2], s[3]) | 0, pitch: 70, roll: 0 });
  sc.outdoor({});
  const e = Math.min(t % n, n - 1 - (t % n)); return e < 14 && t > 14 ? 1 - e / 14 : 0;
}

export class Title {
  constructor(game) { this.game = game; this.t = 0; this.idle = 0; this.menu = null; game.fresh = true; }
  open() {
    const G = this.game;
    this.menu = new Menu(() => [
      ...(G.save ? [{ label: `Continue (day ${G.save.day})`, act: () => G.resume() }] : []),
      ...(G.card.used() ? [{ label: 'Load game', act: () => G.overlay(new Saves(G, 'load', () => { this.menu.at = 0; })) }] : []),
      { label: 'New game', act: () => { if (G.card.used() === FILES) G.overlay(new Saves(G, 'new')); else G.newGame(); } },
      { label: 'How to play', act: () => G.overlay(new HowTo(G)) },
      { label: 'Options', act: () => G.overlay(new Options(G)) },
      { label: 'Graphics workshop', act: () => G.overlay(new Workshop(G)) },
      ...(G.assets.film ? [{ label: 'Watch the intro', act: () => G.go(new MovieScreen(G)) }] : []),
    ]);
  }
  step(inp) {
    this.t++; this.idle = inp.any ? 0 : this.idle + 1;
    const S = this.game.snd; S.play('title'); S.beds({ lap: 0.12, wind: 0.05 });
    if (!this.menu) { if (inp.hit(PAD.START) || inp.hit(PAD.X)) { S.fx('ok'); this.open(); } } else { if (inp.hit(PAD.CIR)) { this.menu = null; S.fx('move'); return; } this.menu.step(inp, S); }
    if (this.idle > 30 * 26) this.game.go(new Demo(this.game));
  }
  draw() {
    const { game: G, t } = this, ui = G.ui, g = G.g, f = lakeShot(G, t, 6.3 + ((t / 2600) % 3), 0);
    if (G.hideHud) return;
    const k = Math.min(1, t / 40), y = 26 - Math.round((1 - k) ** 2 * 100);
    g.sprite(TEX.logo, 32, y, { z: 5 });
    // A glint: the same letters again, added on top through a moving window.
    const gx = (t * 5) % 520; if (gx < 256) g.sprite(TEX.logo, 32 + gx, y, { u: gx, w: Math.min(14, 256 - gx), semi: 2, z: 3, color: rgb(90, 90, 90) });
    if (!this.menu) { const tag = ui.width('Eight fish. One of them remembers.') + 12; ui.plate(160 - (tag >> 1), 103, tag, 15); ui.text('Eight fish. One of them remembers.', 160, 104, { align: 1, color: rgb(214, 206, 184) }); }
    if (!this.menu) { ui.plate(92, 162, 136, 25); ui.plate(124, 211, 72, 15); if ((t >> 4) & 1 || t < 30) ui.text(ui.keys ? 'PRESS ENTER' : 'PRESS START', 160, 164, { big: true, align: 1 }); ui.text('2026 A403', 160, 212, { align: 1, color: rgb(140, 142, 144) }); } else {
      const n = this.menu.list.length, h = n * 15 + 14; ui.window(58, 223 - h, 204, h); this.menu.draw(ui, 70, 231 - h, 180, { step: 15 });
    }
    return f;
  }
}

// The attract mode: the computer fishes until somebody picks up the controller.
let demoAt = 0;
export class Demo {
  constructor(game) {
    const id = ['pike', 'trout', 'perch', 'zander'][demoAt++ % 4], sim = new Sim(1234 + demoAt * 77);
    this.game = game; this.t = 0; sim.hour = PLAN[id].hour; sim.day = 1; Bot.stand(sim, id);
    this.play = new Play(game, sim, { demo: true }); this.bot = new Bot({ f: () => sim.rng.f(), range: (a, b) => sim.rng.range(a, b), int: (n) => sim.rng.int(n) }, 0.85, id);
  }
  step(inp) {
    this.t++;
    if (inp.any || this.t > 30 * 75) { this.game.snd.play(null); this.game.go(new Title(this.game)); return; }
    this.play.step({ pad: this.bot.pad(this.play.sim), x: 0, y: 0, hit: () => false, has: () => false });
  }
  draw() { this.play.draw(); }
}

// --- Story ----------------------------------------------------------------------------------
export class Story {
  constructor(game, pages, next, o = {}) { this.game = game; this.pages = pages; this.next = next; this.at = 0; this.n = 0; this.o = o; this.t = 0; game.snd.play(o.music || 'night'); game.snd.beds({ wind: 0.1 }); }
  step(inp) {
    this.t++;
    const s = this.pages[this.at];
    if (inp.hit(PAD.START)) { this.next(); return; }
    if (this.n < s.length) { this.n += 0.9; if (inp.hit(PAD.X)) this.n = s.length; else if ((this.n | 0) % 4 === 0) this.game.snd.fx('tick', { vol: 0.05, pitch: 1.4, rev: false }); } else if (inp.hit(PAD.X)) { this.at++; this.n = 0; this.game.snd.fx('page', { vol: 0.4 }); if (this.at >= this.pages.length) { this.at = this.pages.length - 1; this.n = 1e4; this.next(); } }
  }
  draw() {
    const G = this.game, g = G.g, ui = G.ui; g.clearColor = rgb(10, 9, 12);
    const k = Math.min(1, this.t / 50), v = 128 * k | 0; g.image(TEX.photo, 26, 52, 112, 112, { color: rgb(v, v, v), z: 6 });
    let left = Math.floor(this.n);
    ui.wrap(this.pages[this.at], 146).forEach((l, i) => { if (left > 0) ui.text(l.slice(0, left), 156, 54 + i * 15); left -= l.length + 1; });
    if (this.n >= this.pages[this.at].length) ui.prompts([['x', 'Next'], ['start', 'Skip']], 300, 206, 2, true);
  }
}

// --- A door, and what is loaded behind it ------------------------------------------------------
const DOOR = (() => {
  const b = new Builder(), w = [128, 128, 118, 110]; b.box(0, 0, -0.04, 1, 2.06, 0.04, null, { col: rgb(52, 96, 74), shade: w });
  b.box(0.12, 1.1, -0.06, 0.88, 1.9, -0.04, null, { col: rgb(42, 82, 62), shade: w }); b.box(0.12, 0.18, -0.06, 0.88, 0.96, -0.04, null, { col: rgb(42, 82, 62), shade: w }); b.box(0.84, 1, -0.11, 0.93, 1.05, -0.06, null, { col: rgb(190, 150, 60), shade: w });
  return b.done();
})();
const FRAME = (() => { const b = new Builder(), c = { col: rgb(150, 138, 112), shade: [128, 128, 112, 100] }; b.box(-0.12, 0, -0.08, 0, 2.18, 0.08, null, c); b.box(1, 0, -0.08, 1.12, 2.18, 0.08, null, c); b.box(-0.12, 2.06, -0.08, 1.12, 2.2, 0.08, null, c); return b.done(); })();
export class Door {
  constructor(game, work, light) { this.game = game; this.work = work; this.t = 0; this.light = light; this.noFade = true; game.snd.beds({}); }
  step() {
    this.t++;
    if (this.t === 6) this.game.snd.fx('door', { vol: 0.7 });
    if (this.t === 34) this.nextScreen = this.work();                 // the slow part, while the door swings
    if (this.t > 62) this.game.go(this.nextScreen, true);
  }
  draw() {
    const { g, sc } = this.game, t = this.t, a = Math.max(0, Math.min(1, (t - 14) / 38)), sw = a * a * (3 - 2 * a), cam = sc.cam;
    sc.setEnv(flatEnv(), true); g.clearColor = 0; g.gte.H = 280;
    Object.assign(cam, { x: 64 + sw * 10 | 0, y: -150, z: -360 + Math.max(0, t - 30) * 9, yaw: 0, pitch: 0, roll: 0 }); cam.update();
    const l = this.light, v = (c, k) => rgb((c & 255) * k | 0, ((c >> 8) & 255) * k | 0, ((c >> 16) & 255) * k | 0);
    if (sw > 0 && g.gte.setMatrix(cam.view) !== null && g.gte.point(0, -264, 20)) { const x0 = g.gte.x, y0 = g.gte.y; if (g.gte.point(128, 0, 20)) g.grad(x0, y0, g.gte.x - x0, g.gte.y - y0, v(l, sw), v(l, sw), v(l, sw * 0.5), v(l, sw * 0.5), { sec: OT.SKY, z: 5 }); }
    sc.object(FRAME, 0, 0, 0, 0, { tint: 0x808080, noFog: true, sub: 500 }); sc.object(DOOR, 0, 0, 0, -(sw * 1150) & 4095, { tint: 0x808080, noFog: true, sub: 500 });
    if (t > 50) return (t - 50) / 12;
    return t < 8 ? 1 - t / 8 : 0;
  }
}

// --- Books and boxes (overlays) ------------------------------------------------------------------
export class Logbook {
  constructor(game, sim, at = 0) { this.game = game; this.sim = sim; this.at = at; this.t = 0; this.turn = 0; this.title = ''; this.saved = 0; }
  step(inp) {
    const G = this.game; this.t++; if (this.turn) this.turn -= Math.sign(this.turn);
    if (this.saved > 0) this.saved--;
    const d = (inp.rep(PAD.RIGHT) || inp.hit(PAD.R1) ? 1 : 0) - (inp.rep(PAD.LEFT) || inp.hit(PAD.L1) ? 1 : 0);
    if (d) { this.at = (this.at + d + PAGES.length) % PAGES.length; this.turn = 7 * d; G.snd.fx('page', { vol: 0.6, pitch: 0.95 + (this.t % 3) * 0.05 }); }
    // Saving asks for a block. Without a card there is none to choose, and it says so.
    if (inp.hit(PAD.SQ)) { const said = (ok) => { this.saved = 90; this.ok = ok; }; if (G.card.check() === 'none') { said(G.autosave()); G.snd.fx('no'); } else { this.saved = 0; G.snd.fx('ok'); G.overlay(new Saves(G, 'save', said)); return; } }
    if (inp.hit(PAD.CIR) || inp.hit(PAD.X) || inp.hit(PAD.START)) { G.snd.fx('page', { vol: 0.5 }); G.closeOverlay(); }
  }
  draw() {
    const G = this.game, { g, ui, sc } = G, s = PAGES[this.at], loose = s.id === 'eel', e = loose ? this.sim.eel : this.sim.log[s.id], ink = rgb(18, 14, 18), dim = rgb(36, 24, 18), sx = Math.abs(this.turn) * 5;
    // Two paper pages: plain shaded polygons, no texture at all.
    g.grad(20, 26, 140, 176, rgb(206, 190, 154), rgb(186, 168, 130), rgb(190, 172, 134), rgb(150, 132, 98), { z: 10 }); g.grad(160, 26, 140, 176, rgb(160, 142, 106), rgb(208, 192, 156), rgb(150, 132, 98), rgb(188, 170, 132), { z: 10 }); g.tile(16, 22, 288, 184, rgb(66, 34, 26), { z: 12 });
    if (sx) { const x = this.turn > 0 ? 160 + sx * 3 : 160 - sx * 3 - 30; g.grad(x, 24, 30, 180, rgb(220, 204, 170), rgb(150, 134, 100), rgb(200, 184, 150), rgb(130, 114, 84), { z: 2 }); }
    const T = (t, x, y, c = ink, o = {}) => ui.text(t, x, y, { color: c, z: 5, clut: INK_CLUT, ...o });
    const black = this.at === 7 && !this.sim.flags.red;
    T(s.sv, 30, 32, dim); T(s.name, 30, 44, rgb(44, 22, 18), { big: true });
    sc.setEnv(flatEnv(e ? 0x808080 : 0x000000), true); g.gte.H = 280; Object.assign(sc.cam, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }); sc.cam.update();
    drawFish(sc, s.id, -96, -8, 380, 3072 + (e ? Math.sin(this.t * 0.03) * 160 | 0 : 0), 158, { ph: this.t * 60, amp: e ? 60 : 0, fat: loose ? 1.4 : 1, ...(loose && !e ? { noLight: true, tint: 0 } : {}), noFog: true, sec: OT.HUD, shift: 7 });
    if (e) { T('Caught', 30, 148, dim); T(loose && e.free ? `${e.n}, ${e.free} let go` : String(e.n), 74, 148); T('Best', 30, 162, dim); T(`${kgText(e.kg)}, ${e.cm} cm`, 74, 162); T('When', 30, 176, dim); T(`Day ${e.day}, ${clock(e.hour)}`, 74, 176); } else if (black) T('Never landed.', 30, 162, dim);
    T("Grandfather's notes", 172, 34, dim); const lines = ui.wrap(s.hint, 118); lines.forEach((l, i) => T(l, 172, 52 + i * 14));
    if (loose) { const y = 60 + lines.length * 14; T('In the trap', 172, y, dim); s.tally.forEach(([a, n], i) => { const X = 172 + (i & 1) * 64, Y = y + 15 + (i >> 1) * 14; T(`${a}:`, X, Y); T(String(n), X + 37, Y); }); }
    if (!e && !black) { T('Where', 30, 148, dim); T(s.place, 74, 148); T('When', 30, 162, dim); T(s.when[0].toUpperCase() + s.when.slice(1), 74, 162); T('With', 30, 176, dim); T(s.use[0].toUpperCase() + s.use.slice(1), 74, 176); }
    T(loose ? 'Loose page' : `${this.at + 1} / 8`, 290, 184, dim, { align: 2 });
    if (this.saved > 0) ui.text(this.saved > 45 ? 'Saving… Do not remove the memory card.' : this.ok ? 'Saved' : 'Could not save here', 160, 212, { align: 1, color: this.saved > 45 || this.ok ? COL.gold : COL.hot }); else ui.prompts([[['left', 'right'], 'Turn page'], ['s', 'Save'], ['o', 'Close']], 160, 212, 1, true);
  }
}

export class Tackle {
  constructor(game, sim) { this.game = game; this.sim = sim; this.at = sim.lure; this.t = 0; }
  step(inp) {
    const G = this.game, n = this.sim.flags.red ? 6 : 5; this.t++;
    const d = (inp.rep(PAD.DOWN) ? 1 : 0) - (inp.rep(PAD.UP) ? 1 : 0); if (d) { this.at = (this.at + d + n) % n; G.snd.fx('move'); }
    if (inp.hit(PAD.X)) { this.sim.lure = this.at; G.snd.fx('ok'); G.closeOverlay(); } if (inp.hit(PAD.CIR) || inp.hit(PAD.START)) { G.snd.fx('move'); G.closeOverlay(); }
  }
  draw() {
    const { g, ui, sc } = this.game, list = LURES.slice(0, this.sim.flags.red ? 6 : 5), L = list[this.at];
    ui.window(16, 24, 144, 178, { title: 'Tackle box', solid: true }); ui.window(164, 24, 140, 178, { solid: true });
    list.forEach((l, i) => { const y = 42 + i * 24, on = i === this.at; if (on) g.grad(22, y - 4, 130, 20, rgb(70, 52, 20), 0, rgb(70, 52, 20), 0, { semi: 2, z: 7 }); ui.text(l.name, 30, y, { color: on ? COL.text : COL.dim }); ui.text(`×${this.sim.stock[l.id]}`, 150, y, { align: 2, color: on ? COL.gold : COL.dim }); });
    sc.setEnv(flatEnv(), true); g.gte.H = 280; Object.assign(sc.cam, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }); sc.cam.update();
    drawLure(sc, L.id, 74, -46, 270, this.t * 40, { s: 11000, noFog: true, sec: OT.HUD, shift: 7, bias: 2 });
    ui.text(L.name, 234, 104, { align: 1, color: COL.gold }); ui.wrap(L.note, 116).forEach((l, i) => ui.text(l, 176, 122 + i * 14));
    ui.text('The box is full again.', 176, 182, { color: COL.dim }); ui.prompts([['x', 'Tie it on'], ['o', 'Close']], 160, 210, 1, true);
  }
}

// Grandfather's eel trap, and the sky she sets it under.
export class TrapPage {
  constructor(game, play) {
    this.game = game; this.s = play.sim; this.sky = forecast(nightOf(this.s.day, this.s.hour));
    this.menu = new Menu([{ label: 'Set it for tonight', act: () => { game.closeOverlay(); this.s.setTrap(); game.snd.fx('splash', { vol: 0.6 }); play.say('The trap is set. Sleep, and lift it after dawn.', 170); game.autosave(); } }, { label: 'Not tonight', act: () => game.closeOverlay() }]);
  }
  step(inp) { if (inp.hit(PAD.CIR)) this.game.closeOverlay(); else this.menu.step(inp, this.game.snd); }
  draw() {
    const { g, ui } = this.game, F = this.sky; ui.window(44, 36, 232, 162, { title: "Grandfather's eel trap", solid: true });
    drawMoon(g, 78, 78, F.phase, 1, { z: 5 });
    ui.text('Tonight', 106, 58, { color: COL.gold }); ui.text(F.moon, 106, 73); ui.text(F.sky, 106, 87);
    ui.text('On the tag, in pencil:', 58, 107, { color: COL.dim }); ui.wrap('"Rain, or no moon. In moonlight, stay in bed."', 204).forEach((l, i) => ui.text(l, 58, 121 + i * 14));
    this.menu.draw(ui, 58, 159, 204);
  }
}

// Across the lake without rowing there: the picture goes dark, and the console says what consoles said.
// Nothing moves on it. Two strokes of the oars are heard, and it is some minutes later.
export class Loading {
  constructor(game, play, to) { this.game = game; this.play = play; this.to = to; this.t = 0; }
  step() {
    const S = this.game.snd, t = ++this.t; if (t === 12 || t === 32) { S.fx('creak', { vol: 0.16, pitch: 0.6 }); S.fx('splash', { vol: 0.2, pitch: 1.2 }); }
    if (t === 14) this.play.sim.cross(this.to); if (t < 52) return;
    this.game.closeOverlay(true); this.play.place(); this.play.camp = null; this.play.dark = 1; S.fx('grass', { vol: 0.5 });
  }
  draw() {
    const { g, ui } = this.game; if (this.t < 9) { ui.fade(this.t / 9); return; }
    g.tile(0, 0, 320, 240, 0, { z: 9 }); ui.text(this.to.name.replace(/^./, (c) => c.toUpperCase()), 24, 186, { big: true, color: COL.text }); ui.text('Loading...', 296, 193, { align: 2, color: COL.dim });
  }
}

// The keep box by the jetty. An eel can stay there, or go.
export class KeepPage {
  constructor(game, play) {
    this.game = game; this.s = play.sim; this.t = 0; const one = this.s.eel.box === 1;
    this.menu = new Menu([{ label: one ? 'Leave it here' : 'Leave them here', act: () => game.closeOverlay() }, { label: one ? 'Let it go' : 'Let one go', act: () => { game.closeOverlay(); this.s.release(W.KEEP.x + 0.9, W.KEEP.z + 0.9, 330); play.say('It went off towards the reeds, and was gone.', 170); } }]);
  }
  step(inp) { this.t++; if (inp.hit(PAD.CIR)) this.game.closeOverlay(); else this.menu.step(inp, this.game.snd); }
  draw() {
    const { g, ui, sc } = this.game, n = this.s.eel.box; ui.window(54, 56, 212, 124, { title: 'Keep box', solid: true });
    sc.setEnv(flatEnv(), true); g.gte.H = 280; Object.assign(sc.cam, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }); sc.cam.update();
    drawFish(sc, 'eel', 0, n > 1 ? -40 : -36, 380, 3072 + (Math.sin(this.t * 0.03) * 120 | 0), 190, { ph: this.t * 90, amp: 110, fat: 1.4, noFog: true, sec: OT.HUD, shift: 7 });
    for (let i = 1; i < Math.min(4, n); i++) drawFish(sc, 'eel', (i * 2 - 4) * 9, -40 + [0, -21, 15, -36][i], 400 + i * 14, 3072 + 2048 * (i & 1) + (Math.sin(this.t * 0.027 + i * 2) * 150 | 0), 172, { ph: this.t * (80 + i * 9) + i * 900, amp: 110, fat: 1.4, noFog: true, sec: OT.HUD, shift: 7 });
    ui.text(n === 1 ? 'One eel, alive and strong.' : `${n} eels, alive and strong.`, 160, 116, { align: 1 }); this.menu.draw(ui, 68, 139, 184);
  }
}

export class Bed {
  constructor(game, cabin) {
    this.game = game; const s = cabin.sim, go = (h) => ({ act: () => { game.closeOverlay(); game.sleep(cabin, h); } });
    this.menu = new Menu([{ label: 'Before sunrise', value: '05:30', ...go(5.5) }, { label: 'Morning', value: '07:00', ...go(7) }, { label: 'Midday', value: '12:00', ...go(12) }, { label: 'Evening', value: '17:00', ...go(17) }, { label: 'Stay up', act: () => game.closeOverlay() }]); this.s = s;
  }
  step(inp) { if (inp.hit(PAD.CIR)) this.game.closeOverlay(); else this.menu.step(inp, this.game.snd); }
  draw() { const ui = this.game.ui; ui.window(70, 66, 180, 108, { title: 'Sleep until' }); this.menu.draw(ui, 84, 82, 152); }
}

export class Pause {
  constructor(game, base) {
    this.game = game; this.sim = base.sim; const inside = base instanceof Cabin, open = (o) => () => game.overlay(o());
    this.menu = new Menu([{ label: 'Carry on', act: () => game.closeOverlay() }, { label: 'Logbook', act: open(() => new Logbook(game, base.sim, pageOf(base.sim))) }, { label: 'Map', act: open(() => new MapPage(game, base.sim, inside)) }, { label: 'How to play', act: open(() => new HowTo(game)) }, { label: 'Controls', act: open(() => new Controls(game)) }, { label: 'Options', act: open(() => new Options(game)) }, { label: 'Graphics workshop', act: open(() => new Workshop(game)) }, { label: 'Save and quit', act: () => { game.autosave(); game.quit(); } }]);
  }
  step(inp) { if (inp.hit(PAD.CIR) || inp.hit(PAD.START)) { this.game.snd.fx('move'); this.game.closeOverlay(true); } else this.menu.step(inp, this.game.snd); }
  draw() {
    const ui = this.game.ui, n = goal(this.sim), y = n ? 82 : 56;
    ui.text('PAUSED', 160, 14, { big: true, align: 1 });
    if (n) n.forEach((l, i) => ui.text(l, 160, 38 + i * 13, { align: 1, color: i ? rgb(124, 126, 128) : COL.gold }));
    ui.window(54, y, 212, 134); this.menu.draw(ui, 68, y + 9, 184, { step: 15 });
  }
}
// Opens the book on the page the game is talking about.
export const pageOf = (sim) => { const n = nextPage(sim); return n ? SPECIES.indexOf(n.s) : 0; };

// Every button, by name. On a keyboard both names are shown.
function buttonTable(ui) {
  const keys = ui.keys, rows = [[['up', 'down', 'left', 'right'], 'Walk, row, aim, lean', 'Arrows'], ['x', 'Cast, reel, choose', 'X, Space'], ['o', 'Strike, twitch, net, use, back', 'C'], ['s', 'Run, row hard, cancel a cast', 'Z, Shift'], ['t', 'Cycle quests, view of the lure', 'V'], [['L1', 'R1'], 'Change lure', 'Q, E'], ['R2', 'By the boat: straight across', 'F'], ['select', 'Map', 'M'], ['start', 'Pause', 'Enter']];
  ui.keys = false;                                                  // the pictures of the controller's buttons, with the key beside them
  rows.forEach(([b, what, key], i) => {
    const y = 42 + i * 17; let x = 28; for (const q of Array.isArray(b) ? b : [b]) x += ui.button(q, x, y) + 1;
    ui.text(what, 92, y); if (keys) ui.text(key, 292, y, { align: 2, color: COL.gold });
  });
  ui.keys = keys;
}

export class Controls {
  constructor(game) { this.game = game; }
  step(inp) { if (inp.any) { this.game.snd.fx('move'); this.game.closeOverlay(); } }
  draw() {
    const ui = this.game.ui; ui.window(16, 24, 288, 178, { title: 'Controls' }); buttonTable(ui);
    ui.prompts([['o', 'Close']], 160, 210, 1, true);
  }
}

// --- How to play ------------------------------------------------------------------------
// A few pages, each with the gauge it talks about, moving as it does on the lake.
let example = null;                                  // the box in the top left corner, as a new game shows it
const goalBox = () => { if (!example) { const s = new Sim(1); s.hour = 9; example = goal(s); } return example; };
export const HOWTO = [
  {
    title: 'The logbook', text: ["Catch the eight fish in grandfather's logbook.", 'The box at the top left names a fish, where it is, what to use and when it bites.', '{t} picks another fish. {select} opens the map. On a bench, {o} lets time pass.'],
    art({ ui, sc }, t) {
      const l = goalBox(); ui.plate(28, 38, Math.max(...l.map((q) => ui.width(q))) + 10, 43);
      l.forEach((q, i) => ui.text(q, 32, 40 + i * 13, { color: i ? rgb(118, 122, 126) : COL.gold }));
      drawFish(sc, 'perch', 109, -82, 380, 3072 + (Math.sin(t * 0.05) * 160 | 0), 118, { ph: t * 90, amp: 90, noFog: true, sec: OT.HUD, shift: 7 });
    },
  },
  {
    title: 'Casting', text: ['Face the water and press {x} to get the rod ready. Aim with {left} {right}.', 'Hold {x}, and let go near the white line to cast far.', '{L1} {R1} change lure. {s} calls off a cast.'],
    art({ g, ui }, t) {
      const p = (t / 32) % 2, v = p < 1 ? p : 2 - p;
      ui.gauge(90, 56, 140, 9, v, rgb(60, 150, 90), v > 0.93 ? rgb(255, 240, 150) : rgb(230, 170, 60)); g.tile(220, 52, 2, 17, rgb(250, 240, 200), { z: 3 });
    },
  },
  {
    title: 'The bite', text: ['Hold {x} to reel fast, or tap it to reel slowly. {o} twitches the lure.', 'When a fish follows, fill its bar to make it bite.', 'Press {o} when the rings meet. With the worm, wait until the float goes under.'],
    art({ ui }, t) {
      const k = (t % 60) - 36, now = Math.abs(k) < 5, r = now ? 18 : Math.max(8, 18 - k * 0.3);      // never past the text under it
      ui.ring(160, 57, 16, 20, rgb(240, 180, 50), 8); ui.ring(160, 57, r - 1.5, r + 1.5, now ? rgb(255, 255, 255) : rgb(200, 226, 240), 7);
      ui.bigButton('o', 100, 45, 3); ui.text(now ? 'Now!' : k < 0 ? 'Ready...' : 'Quick!', 198, 47, { big: true, color: now ? rgb(255, 240, 170) : k < 0 ? COL.gold : COL.hot });
    },
  },
  {
    title: 'The fight', text: ['Hold {x} to reel. Let go before the line turns red, or it snaps.', 'When the fish runs, lean the way the arrow points.', 'When it jumps, {up} lowers the rod.', 'Once it is tired and close, {o} nets it.'],
    art({ g, ui, t: clock }, t) {
      const v = 0.52 + Math.sin(t * 0.06) * 0.42, hot = v > RED / 100, slack = v < SLACK / 100, tight = v > TIGHT / 100, at = (q) => Math.round(1.6 * q);
      ui.text('Line', 74, 52, { align: 2, color: rgb(118, 122, 126) });
      ui.gauge(80, 54, 160, 9, v, slack ? rgb(70, 90, 130) : rgb(60, 140, 90), hot ? rgb(255, 60 + (clock & 2) * 50, 40) : tight ? rgb(230, 170, 50) : rgb(130, 200, 90), { zones: [[0, at(SLACK), rgb(28, 44, 84)], [at(RED), 160, rgb(104, 26, 20)]] });
      g.tile(80 + at(RED), 52, 1, 13, rgb(255, 90, 60), { z: 3 }); g.tile(80 + at(SLACK), 52, 1, 13, rgb(120, 140, 200), { z: 3 });
      ui.text(hot ? 'Too tight' : tight ? 'Tight' : slack ? 'Slack' : 'Good', 248, 52, { color: hot ? COL.hot : tight ? COL.gold : slack ? COL.blue : COL.green });
    },
  },
  {
    title: 'Boat and house', text: ['By the boat, {o} gets in and {R2} goes straight across. Row with {up} {left} {right}.', 'The boat leaks. Go ashore to empty it before the bar is full.', 'In the house: the logbook, a tackle box that is always full, and a bed.'],
    art({ ui }, t) {
      const v = (t % 150) / 150, k = v >= WARN[1] ? 2 : v >= WARN[0] ? 1 : 0;
      ui.text('Leak', 90, 52, { color: [rgb(118, 122, 126), COL.gold, COL.hot][k] }); ui.gauge(122, 56, 108, 5, v, [rgb(50, 80, 120), rgb(150, 100, 40), rgb(150, 40, 24)][k], [rgb(110, 160, 200), rgb(230, 180, 80), rgb(255, 90, 60)][k]);
    },
  },
  { title: 'Controls', table: true },
];

// From the title and the pause menu it lies over the picture, and closes again. After the story
// film it is a screen of its own, and `done` goes on to the lake.
export class HowTo {
  constructor(game, done) { this.game = game; this.done = done; this.at = 0; this.t = 0; }
  step(inp) {
    const G = this.game, last = HOWTO.length - 1; this.t++;
    if (inp.hit(PAD.CIR) || inp.hit(PAD.START) || (this.at === last && inp.hit(PAD.X))) { G.snd.fx('page', { vol: 0.5 }); if (this.done) this.done(); else G.closeOverlay(); return; }
    const d = (inp.rep(PAD.RIGHT) || inp.hit(PAD.R1) || inp.hit(PAD.X) ? 1 : 0) - (inp.rep(PAD.LEFT) || inp.hit(PAD.L1) ? 1 : 0), to = Math.max(0, Math.min(last, this.at + d));
    if (to !== this.at) { this.at = to; this.t = 0; G.snd.fx('page', { vol: 0.6 }); }
  }
  draw() {
    const G = this.game, { g, ui, sc } = G, P = HOWTO[this.at], last = this.at === HOWTO.length - 1;
    if (this.done) g.clearColor = rgb(10, 9, 12);
    ui.window(16, 24, 288, 178, { title: P.title, solid: true }); ui.text(`${this.at + 1} / ${HOWTO.length}`, 292, 29, { align: 2, color: COL.dim });
    if (P.table) buttonTable(ui); else {
      sc.setEnv(flatEnv(), true); g.gte.H = 280; Object.assign(sc.cam, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }); sc.cam.update();
      P.art(G, this.t);
      let y = 90; for (const s of P.text) { for (const l of ui.lines(s, 264)) { ui.rich(l, 28, y); y += 14; } y += 5; }
    }
    const turn = [['left', 'right'], 'Page'];
    ui.prompts(this.done ? [turn, ['x', last ? 'Start fishing' : 'Next'], ...(last ? [] : [['start', 'Skip']])] : [turn, ['x', last ? 'Done' : 'Next'], ...(last ? [] : [['o', 'Close']])], 160, 210, 1, true);
  }
}

export class MapPage {
  constructor(game, sim, inside) { this.game = game; this.sim = sim; this.inside = inside; this.t = 0; }
  step(inp) { this.t++; if (inp.hit(PAD.TRI)) { this.game.snd.fx(otherFish(this.sim) ? 'move' : 'no'); return; } if (inp.any) { this.game.snd.fx('page', { vol: 0.4 }); this.game.closeOverlay(); } }
  draw() {
    const { g, ui } = this.game, s = this.sim, cx = 160, cy = 118, k = 1.533, ink = rgb(26, 16, 14), P = (x, z) => [cx + x * k | 0, cy - z * k | 0], n = nextPage(s);
    g.grad(16, 16, 288, 208, rgb(206, 190, 154), rgb(190, 172, 134), rgb(186, 168, 130), rgb(156, 138, 104), { z: 12 });
    for (let i = 0; i < 64; i++) { const j = (i + 1) & 63, a = i * Math.PI / 32, b = j * Math.PI / 32, p = P(Math.cos(a) * W.RADIUS[i], Math.sin(a) * W.RADIUS[i]), q = P(Math.cos(b) * W.RADIUS[j], Math.sin(b) * W.RADIUS[j]); g.tri(cx, cy, q[0], q[1], p[0], p[1], rgb(126, 146, 142), { z: 10 }); g.line(p[0], p[1], q[0], q[1], rgb(50, 70, 96), { z: 8 }); g.line(p[0], p[1] + 1, q[0], q[1] + 1, rgb(50, 70, 96), { z: 8 }); }
    const at = (i, d) => { const a = i * Math.PI / 32, r = W.RADIUS[Math.round(i) & 63] + d * 1.5; return P(Math.cos(a) * r, Math.sin(a) * r); }, T = (t, x, y, o = {}) => ui.text(t, x, y, { color: ink, clut: INK_CLUT, z: 4, ...o }), note = (i, d, t, al = 1) => { const p = at(i, d); T(t, p[0], p[1] - 6, { align: al }); };
    // The river from the north, the way out to the sea, and the coast. Not to scale: the sea is further off.
    const lake = rgb(126, 146, 142), edge = rgb(50, 70, 96), band = (a, b, w) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = Math.round((b[1] - a[1]) / l * w), ny = Math.round((a[0] - b[0]) / l * w); g.tri(a[0] - nx, a[1] - ny, a[0] + nx, a[1] + ny, b[0] - nx, b[1] - ny, lake, { z: 7 }); g.tri(a[0] + nx, a[1] + ny, b[0] - nx, b[1] - ny, b[0] + nx, b[1] + ny, lake, { z: 7 }); for (const k of [-1, 1]) g.line(a[0] + nx * k, a[1] + ny * k, b[0] + nx * k, b[1] + ny * k, edge, { z: 6 }); };
    const coast = (y) => 289 + Math.round(Math.sin(y * 0.035) * 3), mouth = at(7.5, -1.5), river = at(18, -1.5);
    for (let y = 16; y < 224; y += 8) { const a = coast(y), b = coast(y + 8); g.tri(a, y, 304, y, b, y + 8, lake, { z: 9 }); g.tri(304, y, b, y + 8, 304, y + 8, lake, { z: 9 }); g.line(a, y, b, y + 8, edge, { z: 8 }); }
    band(river, [river[0] + 7, 34], 3); band([river[0] + 7, 34], [river[0] - 2, 16], 3); band(mouth, [coast(56) + 2, 56], 3);
    note(25, 6, 'Reeds'); note(38.6, 5, 'Lilies'); T('River', river[0] + 15, 28); T('Gropahålet', mouth[0] + 13, mouth[1] + 1); T('Dunes', 269, 116, { align: 1 }); T('Eel trap', 236, 94); note(50.6, 6, 'Mud');
    // The forest, a tree here and there, where no name or road is in the way.
    for (let k = 0; k < 280; k++) {
      const i = (k * 0.618 * 64) % 64, d = 9 + (k * 7.31) % 26, [x, y] = at(i, d); if (W.OPEN(i | 0) || (i > 27.5 && i < 37.5) || (i > 15.5 && i < 21) || x < 22 || x > 280 || y < 44 || y > 198 || (x < 84 && y > 96 && y < 140) || (x < 244 && y > 184)) continue;
      g.tri(x - 3, y + 3, x + 3, y + 3, x, y - 5, rgb(84, 100, 74), { z: 9 });
    }
    const c = P(W.CABIN.x - 3.5, W.CABIN.z + 2.5), J = P(W.JETTY.x0, 0), J2 = P(W.JETTY.x1, 0); g.tile(c[0], c[1], 16, 11, rgb(84, 60, 44), { z: 6 }); T('House', c[0] - 9, c[1] + 12); T('Jetty', J2[0] - 6, J2[1] + 5); g.tile(J[0], J[1] - 1, J2[0] - J[0], 3, rgb(90, 70, 50), { z: 6 });
    for (const b of W.BENCHES) { const [x, y] = P(b.x, b.z); g.tile(x - 3, y - 1, 7, 3, rgb(96, 58, 36), { z: 6 }); }
    // The boat, where she left it: a hull seen from above, with the bow the right way.
    { const b = s.boat, [x, y] = P(b.x, b.z), q = b.yaw, p = (a, r) => [x + Math.round((rsin(q) * a + rcos(q) * r) / 4096), y - Math.round((rcos(q) * a - rsin(q) * r) / 4096)], bow = p(6, 0), l = p(1, -3), r = p(1, 3), u = p(-5, -2), v = p(-5, 2), c = rgb(74, 44, 28); if (!s.aboard) { g.tri(...bow, ...l, ...r, c, { z: 5 }); g.tri(...l, ...r, ...u, c, { z: 5 }); g.tri(...r, ...u, ...v, c, { z: 5 }); if (Math.hypot(b.x - W.MOORING.x, b.z - W.MOORING.z) > 8) T('Boat', x + 9, y - 6); } }
    // The pages that can be filled now, as pins where grandfather found them. The one to go for first moves.
    // On the north shore they hang below, over the water, so that the benches there can be seen.
    if (n) for (const q of [n.s, ...n.also]) { const [x, y] = q.boat ? P(W.HEART.x, W.HEART.z) : at(q.spoke, -4), w = ui.width(q.name) + 8, l = Math.max(20, Math.min(300 - w, x - (w >> 1))), hop = q === n.s ? (this.t >> 4) & 1 : 0, low = !q.boat && q.spoke > 5 && q.spoke < 28, top = low ? y + 8 + hop : y - 22 - hop; g.tile(l, top, w, 14, rgb(28, 40, 58), { z: 3 }); if (low) g.tri(x - 4, top, x + 4, top, x, top - 7, rgb(28, 40, 58), { z: 3 }); else g.tri(x - 4, top + 14, x + 4, top + 14, x, top + 21, rgb(28, 40, 58), { z: 3 }); ui.text(q.name, l + 4, top + 1, { color: q === n.s ? COL.gold : COL.text, z: 2 }); }
    const m = this.inside ? P(W.CABIN.x + 0.5, W.CABIN.z - 1.5) : P(s.x, s.z), b = 2 + ((this.t >> 3) & 1); g.tile(m[0] - b - 1, m[1] - b - 1, b * 2 + 2, b * 2 + 2, rgb(250, 240, 220), { z: 2 }); g.tile(m[0] - b, m[1] - b, b * 2, b * 2, rgb(220, 40, 24), { z: 1 });
    T('Yngsjö', 28, 24, { big: true }); T('N', 264, 24, { align: 1 }); g.tile(263, 38, 2, 12, rgb(60, 40, 34), { z: 4 });
    g.tile(29, 209, 5, 5, rgb(220, 40, 24), { z: 4 }); T('You', 39, 205); if (n) { g.tile(72, 208, 7, 7, rgb(28, 40, 58), { z: 4 }); T(`${n.s.name}: ${hours(n)}, ${n.s.use}`, 84, 205); const o = others(s); if (o) ui.rich(o, 84, 191, { color: ink, clut: INK_CLUT, z: 4 }); }
    g.tile(28, 196, 7, 3, rgb(96, 58, 36), { z: 4 }); T('Bench', 39, 191);
  }
}

export class Options {
  constructor(game) {
    this.game = game; const o = game.opts, set = (k, v) => { o[k] = v; game.applyOpts(); }, flip = (k, list) => () => set(k, list[(list.indexOf(o[k]) + 1) % list.length]), vol = (k) => (d) => set(k, Math.max(0, Math.min(10, o[k] + d)));
    this.menu = new Menu(() => [
      { label: 'Steering', value: o.control === 'tank' ? 'Tank' : 'Follow camera', turn: flip('control', ['tank', 'free']) }, { label: 'Television', value: { sharp: 'Sharp pixels', composite: 'Composite', crt: 'Tube' }[o.output], turn: flip('output', ['sharp', 'composite', 'crt']) },
      { label: 'Region', value: o.region === 'ntsc' ? '60 Hz' : '50 Hz', turn: flip('region', ['ntsc', 'pal']) }, { label: 'Music', value: o.music, of: 10, turn: vol('music') }, { label: 'Effects', value: o.fx, of: 10, turn: vol('fx') }, { label: 'Button names', value: o.prompts === 'pad' ? 'Controller' : 'Automatic', turn: flip('prompts', ['auto', 'pad']) }, { label: 'Vibration', value: o.rumble ? 'On' : 'Off', turn: flip('rumble', [true, false]) }, { label: 'Done', act: () => game.closeOverlay() }]);
  }
  step(inp) { if (inp.hit(PAD.CIR) || inp.hit(PAD.START)) { this.game.snd.fx('move'); this.game.closeOverlay(); } else this.menu.step(inp, this.game.snd); }
  draw() {
    const ui = this.game.ui, o = this.game.opts; ui.window(36, 28, 248, 150, { title: 'Options' }); this.menu.draw(ui, 50, 43, 218, { step: 16 });
    const n = ['Tank: up walks, left and right turn. Follow camera: push where you want to go.', 'How the signal reaches the screen. A tube hides the dither, as it was meant to.', o.region === 'pal' ? 'Black bars and 17% slower, music too. The full 1998 European experience.' : 'Full speed.', '', '', 'Automatic: the names of the keys while you play on a keyboard.', '', ''][this.menu.at];
    ui.lines(n, 270).forEach((l, i) => ui.text(l, 160, 184 + i * 13, { align: 1, color: rgb(118, 122, 126) })); ui.prompts([[['left', 'right'], 'Change'], ['o', 'Back']], 160, 214, 1, true);
  }
}

// --- The workshop: every trick, with a switch ---------------------------------------------------------
const TRICK_TEXT = {
  snap: ['Whole-pixel corners', 'The GTE returns corners as whole pixels. Off: corners keep their fractions, which no console could draw. The shaking stops.'],
  dither: ['4 × 4 dither', 'Shading is computed in 24 bits but stored in 15. A fixed pattern hides the steps. Off: look for bands in the sky.'],
  subdivide: ['Cut up near polygons', 'Textures bend and polygons vanish when they get close. Cutting them in pieces hides both. Off: watch the ground at your feet.'],
  clip: ['Clip near pieces', 'The chip cannot place points closer than a metre. Near pieces are enlarged, and the CPU trims the rest. Off: holes in the lake bed.'],
  seams: ['Underlay for cracks', 'Pieces of different sizes leave gaps where they meet. A plain polygon underneath fills them. Off: sparks along the edges.'],
  clutFog: ['Fog in the palettes', 'Textures cannot fade to a colour. So each palette is stored 16 times, ever foggier. Off: the far trees lose their haze.'],
  lodFlat: ['Plain colour far away', 'Beyond 40 m the ground drops its texture for its average colour. Off: noisier, and the graphics chip works harder.'],
  sections: ['Fixed painting order', 'There is no depth buffer. Bed, mirror image, water and land each get their own part of the list. Off: one list for all. Chaos.'],
  mirror: ['Mirror world', 'The reflections are the trees again, upside down, under a see-through lake. Off: about an eighth less drawing, and half the mood.'],
  wobble: ['Picture as texture', 'Under water the finished picture is copied back in strips, each a little to the side. Off: still water.'],
  clutCycle: ['Palette cycling', 'The ripples only drift. The shimmer is their 16 colours taking turns. Off: a stiffer lake.'],
};
const SEC = Object.entries(OT).sort((a, b) => a[1].base - b[1].base);

export class Workshop {
  constructor(game) { this.game = game; this.live = true; this.mode = 'menu'; this.n = 0; this.vx = 0; this.vy = 0; this.keys = Object.keys(TRICK_TEXT); this.menu = new Menu(() => this.items()); this.from = 0; }
  items() {
    const G = this.game, t = G.g.t;
    return [{ label: 'Watch one frame being drawn', act: () => { this.mode = 'arm'; } }, { label: 'Look at video memory', act: () => { this.mode = 'vram'; } }, { label: 'Timing bars', value: G.meter ? 'On' : 'Off', turn: () => { G.meter = !G.meter; } },
      ...this.keys.map((k) => ({ label: TRICK_TEXT[k][0], value: t[k] ? 'On' : 'Off', turn: () => { t[k] = !t[k]; G.fresh = true; G.base.force = true; } })), { label: 'Everything back on', act: () => { for (const k of this.keys) t[k] = true; } }];
  }
  step(inp) {
    const G = this.game;
    if (this.mode === 'menu') { if (inp.hit(PAD.CIR) || inp.hit(PAD.START)) { G.snd.fx('move'); G.closeOverlay(); return; } this.menu.step(inp, G.snd); this.from = Math.max(0, Math.min(this.menu.list.length - 4, this.menu.at - 1)); this.peek = inp.has(PAD.TRI); }
  }
  draw() {
    const G = this.game, ui = G.ui, g = G.g, at = this.menu.at;
    if (this.mode === 'arm' || this.peek) return;                      // one clean frame, then custom() takes over
    const it = this.menu.list[at];
    ui.window(16, 104, 288, 122, { title: 'Graphics workshop' }); this.menu.draw(ui, 28, 115, 258, { step: 13, from: this.from, rows: 4 });
    const k = this.keys[at - 3], s = k ? TRICK_TEXT[k][1] : ['The list for one frame, packet by packet, from the sky to the gauges.', 'All 1024 × 512 pixels of it, as the hardware sees them.', 'How long the two processors were busy. One mark is 1/60 second.'][at] || 'Switch all of them on again.';
    g.tile(24, 168, 272, 1, rgb(80, 70, 50), { z: 5 }); ui.wrap(s, 270).slice(0, 3).forEach((l, i) => ui.text(l, 24, 170 + i * 13, { color: rgb(120, 112, 90), z: 4 }));
    ui.prompts([it.turn ? [['left', 'right'], 'Switch'] : ['x', 'Choose'], ['t', 'Hold to see the picture'], ['o', 'Back']], 160, 210, 1, true);
  }
  get customOn() { return this.mode === 'vram' || this.mode === 'watch' || this.mode === 'armed'; }
  custom(inp) {
    const G = this.game, g = G.g, ui = G.ui, back = inp.hit(PAD.CIR) || inp.hit(PAD.START);
    if (this.mode === 'armed') { this.total = g.replay(1e9); this.n = 0; this.mode = 'watch'; }
    if (this.mode === 'watch') {
      if (back) { this.mode = 'menu'; G.base.force = true; return 2; }
      const v = inp.has(PAD.X) ? 9 : inp.has(PAD.SQ) ? 1 : 3; this.n = this.n > this.total + 60 ? 0 : this.n + v;
      const buf = g.buf, list = g.listAt, by = buf ? 240 : 0; g.replay(this.n); G.gpu.copy(0, by, 0, 240 - by, 320, 240);
      const name = this.section(list, Math.min(this.n, this.total)); g.begin(); ui.t++;
      g.tile(16, 14, 288, 30, rgb(12, 16, 24), { semi: 1, z: 6 }); ui.text(`Packet ${Math.min(this.n, this.total)} of ${this.total}`, 24, 16); ui.text(name, 296, 16, { align: 2, color: COL.gold }); ui.prompts([['x', 'Faster'], ['s', 'Slower'], ['o', 'Back']], 160, 30, 1, true);
      g.end({ clear: false }); g.buf = buf; g.listAt = list; return 2;
    }
    // Video memory: move the window that the display reads from. 640 x 480, interlaced.
    if (back) { this.mode = 'menu'; Object.assign(G.gpu.disp, { x: 0, y: 0, w: 320, h: 240 }); G.base.force = true; return 2; }
    this.vx = Math.max(0, Math.min(384, this.vx + inp.x * 8)); this.vy = Math.max(0, Math.min(32, this.vy - inp.y * 4));
    if (!this.cap) { this.cap = true; g.begin(); ui.window(20, 90, 280, 62, { solid: true }); ui.text('This is the screen buffer you were just', 32, 98); ui.text('looking at. Its twin is below. Right: textures,', 32, 111); ui.text('stored 4 to a pixel, hence the squeeze.', 32, 124); ui.prompts([[['left', 'right'], 'Look around'], ['o', 'Back']], 160, 137, 1, true); g.end({ clear: false }); }
    Object.assign(G.gpu.disp, { x: this.vx | 0, y: this.vy | 0, w: 640, h: 480, depth24: false }); return 2;
  }
  // Which part of the ordering table the n-th packet came from.
  section(addr, n) {
    const R = this.game.g.ram, ot = this.game.g.buf ? 0x60000 + OT_TOTAL : 0x60000; let e = OT_TOTAL - 1;
    for (let guard = 0; addr !== 0xffffff && guard < 65536; guard++) { const i = addr >> 2, h = R[i]; if (i >= ot && i < ot + OT_TOTAL) e = i - ot; if (h >>> 24 && n-- <= 0) break; addr = h & 0xffffff; }
    const s = SEC.find(([, v]) => e >= v.base && e < v.base + v.size); return { HUD: 'Gauges', FRONT: 'Lens effects', WORLD: 'Land and figures', WATER: 'Water surface', MIRROR: 'Mirror image', BED: 'Lake bed', SKY: 'Sky' }[s ? s[0] : 'SKY'];
  }
}

// --- The catch ------------------------------------------------------------------------------------------
export class Trophy {
  constructor(game, play) { this.game = game; this.play = play; this.c = play.sim.caught; this.live = true; this.t = 0; }
  step(inp) {
    this.t++; const G = this.game, p = this.play; p.sim.timer += 1 / 30; p.sim.ticks++; p.animate();
    if (this.t === 20) G.snd.fx('shutter', { vol: 0.5 });
    if (this.t > 40 && (inp.hit(PAD.X) || inp.hit(PAD.CIR) || inp.hit(PAD.START))) { const b = this.c.id === 'berta' && !p.sim.flags.done; p.sim.done(); p.force = true; G.closeOverlay(true); if (b) G.ending(p.sim); else { if (this.c.id === 'eel') { if (inp.hit(PAD.CIR)) { const T = W.TRAP; p.sim.release(T.wx, T.wz, T.out, this.c.kg); p.say(`It turned once, and went out towards the sea.${this.c.more ? ` The other${this.c.more > 1 ? 's are' : ' is'} in the keep box.` : ''}`, 170); } else { G.autosave(); const n = this.c.more + 1; p.say(n > 1 ? `${n === 2 ? 'Both' : 'All three'} are in the keep box by the jetty, for now.` : this.c.first ? 'It waits in the keep box by the jetty, for now.' : 'One more in the keep box by the jetty.', 150); } } else if (this.c.first) G.autosave(); if (this.c.first && p.sim.entries === 7 && !p.sim.flags.red) p.say('Seven pages filled. Time to go inside.', 160); } }
  }
  draw() {
    const { ui, g } = this.game, c = this.c, s = byId[c.id], eel = c.id === 'eel', sim = this.play.sim, t = this.t, x = 16 - Math.max(0, 12 - t) * 16;
    if (t > 19 && t < 25) ui.fade((25 - t) / 6, true);
    ui.window(x, 128, 166, 92); ui.text(s.sv, x + 12, 134, { color: COL.dim }); ui.text(s.name, x + 12, 146, { big: true, color: COL.gold });
    const n = Math.min(1, Math.max(0, (t - 14) / 22)); ui.text(kgText(c.kg * n), x + 12, 172); ui.text(`${Math.round(c.cm * n)} cm`, x + 84, 172); if (c.more) ui.text(`+${c.more} more`, x + 154, 146, { align: 2, color: COL.text });
    if (t > 40) { ui.text(c.first ? 'New page in the logbook!' : c.best ? 'Your best yet!' : `Best: ${kgText((eel ? sim.eel : sim.log[c.id]).kg)}`, x + 12, 188, { color: c.first || c.best ? COL.green : COL.dim }); ui.prompts(eel ? [['x', c.more ? 'Keep all' : 'Keep it'], ['o', c.more ? 'Let this go' : 'Let it go']] : [['x', 'Let it go']], x + 12, 202, 0, true); }
    // Glints along the fish: single additive crosses that open and close.
    if (c.first && t > 30 && this.play.catchAt) for (let i = 0; i < 5; i++) {
      const a = (t + i * 17) % 48, q = a < 14 ? Math.sin(a / 14 * Math.PI) : 0, r = 1 + (q * 5 | 0), n = (Math.imul((t + i * 17) / 48 | 0, 73) + i * 41) & 127; if (q < 0.1) continue;
      const [x0, y0, x1, y1] = this.play.catchAt, X = x0 + (x1 - x0) * (0.12 + n / 170) | 0, Y = (y0 + (y1 - y0) * (0.12 + n / 170) | 0) - 3 + (n & 3) * 2, l = rgb(200 * q | 0, 190 * q | 0, 150 * q | 0);
      g.tile(X - r, Y, r * 2 + 1, 1, l, { semi: 2, z: 6 }); g.tile(X, Y - r, 1, r * 2 + 1, l, { semi: 2, z: 6 }); g.tile(X - 1, Y - 1, 3, 3, l, { semi: 2, z: 6 });
    }
  }
}

// --- The end ----------------------------------------------------------------------------------------------
export class Ending {                             // Old Berta's own last page
  constructor(game, sim, next) {
    this.game = game; this.sim = sim; this.next = next; this.t = 0; this.at = 0; this.n = 0; game.fresh = true; game.snd.play('credits');
    const e = sim.log.berta; this.pages = [`${e.kg.toFixed(1)} kilos. Older than I am. In the corner of her jaw, rusted thin, sat the first red spoon.`, 'I took it out. She waited, as if she had an appointment.', 'Then I let her go. Both spoons came home.', `Day ${sim.day}. I wrote it on the last page, under his handwriting: "Berta. Evening. You were right about Gropahålet."`];
  }
  step(inp) {
    this.t++; this.game.snd.beds({ lap: 0.12, wind: 0.06 });
    const s = this.pages[this.at]; if (this.n < s.length) this.n += inp.hit(PAD.X) ? 999 : 0.8; else if (inp.hit(PAD.X)) { if (this.at + 1 >= this.pages.length) this.next(); else { this.at++; this.n = 0; } }
  }
  draw() {
    const { game: G } = this, ui = G.ui, f = lakeShot(G, this.t, 19.5 + Math.min(1.6, this.t / 1400), 0);
    let left = Math.floor(this.n); const L = ui.wrap(this.pages[this.at], 252); ui.window(22, 152, 276, 32 + L.length * 14); L.forEach((l, i) => { if (left > 0) ui.text(l.slice(0, left), 34, 163 + i * 14); left -= l.length + 1; }); if (this.n >= this.pages[this.at].length && (this.t >> 3) & 1) ui.button('x', 289 - ui.buttonWidth('x'), 165 + L.length * 14);
    return f;
  }
}

// The names, over the lake at night.
const creditsOf = (sim) => ['TARN', '', 'A403', 'made this', '', 'Linda', 'as herself', '', 'Grandfather', 'in a photograph, 1970', '', 'Inga, Nils and the others', 'as the neighbours', '', 'Old Berta', 'as Old Berta', '', 'Drawn without a depth buffer', 'in two megabytes', 'at thirty pictures a second,', 'most of the time', '',
  sim.flags.feast === 'eel' || (sim.eel && sim.eel.box > 0) ? (sim.flags.eels || 0) + (sim.eel ? sim.eel.box : 0) > 1 ? 'All fish but the eels were let go' : 'All fish but the eel were let go' : 'All fish were let go', '', 'Eel fishing has been banned', 'in Sweden since 2007, except', 'for a few with a licence.', 'Not many eels are left.', '', '', 'Thank you for playing'];
export class Credits {
  constructor(game, sim) { this.game = game; this.t = 0; this.lines = creditsOf(sim); }
  step(inp) { if (!this.t) { this.game.fresh = true; this.game.snd.play('credits'); } this.t++; this.game.snd.beds({ lap: 0.12, wind: 0.06 }); if (this.t > this.lines.length * 36 + 420 || inp.hit(PAD.START)) this.game.go(new Title(this.game)); }
  draw() {
    const { game: G, lines } = this, ui = G.ui, f = lakeShot(G, this.t, 20.6 + Math.min(1.6, this.t / 1400), 0); ui.plate(58, 0, 204, 240);
    lines.forEach((l, i) => { const y = 236 + i * 18 - (this.t >> 1); if (y > -20 && y < 240 && l) ui.text(l, 160, y, { align: 1, big: i === 0 || i === lines.length - 1, color: i === 0 || lines[i - 1] === '' ? COL.gold : COL.text }); });
    return f;
  }
}

export const INTRO_TEXT = ['Yngsjö, September 1998. Grandfather left me the house, a boat that leaks, and his logbook.', 'Eight fish live in this lake. He caught seven of them and wrote down how.', 'The eighth page says only this: "Old Berta. She has my red spoon."', 'The will had one line for me. "Fill the book, Linda. And find my red spoon."'];
