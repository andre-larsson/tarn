// The console, the cartridge-free game inside it, and the frame loop.
//
// frame() runs one game frame and says how many vertical blanks it took: two
// (30 pictures a second) as long as both processors finish in time, three when
// they do not. Nothing is skipped then. The whole game just gets slower, the way
// it did. No DOM in here, so tests can run the full game from the command line.

import { GPU } from '../hw/gpu.js';
import { GTE } from '../hw/gte.js';
import { SPU } from '../hw/spu.js';
import { Gfx, rgb } from '../lib/gfx.js';
import { TEX, CARD_CLUT, uploadTextures } from '../lib/tex.js';
import { Scene } from './scene.js';
import { Sound } from './sound.js';
import { UI, COL } from './ui.js';
import { MemoryCard } from './memcard.js';
import { Sim, PAD } from './sim.js';
import { Play } from './play.js';
import { Cabin } from './cabin.js';
import { Boot, Title, Story, Door, Logbook, Tackle, TrapPage, KeepPage, Bed, Pause, Trophy, Ending, Credits, INTRO_TEXT, pageOf, MapPage, Loading, HowTo } from './screens.js';
import { Feast, FeastPage } from './feast.js';
import { StoryFilm } from './story.js';
import * as W from './world.js';

const VBLANK = { ntsc: 564480, pal: 677376 };
export const DEFAULTS = { control: 'tank', output: 'composite', region: 'ntsc', music: 7, fx: 8, rumble: true, prompts: 'auto' };
const RESET = PAD.L1 | PAD.L2 | PAD.R1 | PAD.R2 | PAD.START | PAD.SELECT;

export class Game {
  // assets: { cabin, film?, story?, feast? }, store: localStorage-like, hooks: { rumble(strength, ms), opts(o) }
  constructor({ assets, store, hooks = {}, opts = {}, seed = 1 }) {
    this.gpu = new GPU(); this.gte = new GTE(); this.spu = new SPU();
    this.g = new Gfx(this.gpu, this.gte); this.sc = new Scene(this.g); this.ui = new UI(this.g); this.snd = new Sound(this.spu);
    this.assets = assets; this.hooks = hooks; this.card = new MemoryCard(store); this.seed = seed;
    // The newest save and the block it is in; and the block the game being played writes to. 0: none yet.
    this.save = null; this.savedTo = 0; this.file = 0;
    this.opts = { ...DEFAULTS, ...opts };
    this.t = 0; this.held = {}; this.prev = 0; this.over = []; this.fadeK = 1; this.fadeTo = 0; this.next = null; this.saveT = 0;
    this.meter = false; this.hideHud = false; this.slow = 0;
    uploadTextures(this.gpu); this.applyOpts(true);
    this.screen = new Boot(this);
  }
  get base() { return this.screen; }
  get hz() { return this.opts.region === 'pal' ? 50 : 60; }

  // Which device was touched last. Prompts then use its names for the buttons.
  device(keys) { this.onKeys = keys; this.ui.keys = keys && this.opts.prompts !== 'pad'; }
  applyOpts(quiet) { this.device(this.onKeys); this.snd.vol.music = this.opts.music / 8; this.snd.vol.fx = this.opts.fx / 8; if (!quiet && this.hooks.opts) this.hooks.opts(this.opts); }
  rumble(k, ms) { if (this.opts.rumble && this.hooks.rumble && !(this.screen.play)) this.hooks.rumble(k, ms); }

  // --- Moving between screens ---------------------------------------------------
  go(screen, now = false) {
    if (this.next && !now) return;
    if (now) { this.screen = screen; this.over = []; this.next = null; this.fadeK = 1; this.fadeTo = 0; this.fresh = true; if (screen.enter) screen.enter(); } else { this.next = screen; this.fadeTo = 1; }
  }
  overlay(o) {
    // The picture behind a menu, taken once more without the gauges on it.
    if (!this.over.length && !(this.screen instanceof Cabin)) { this.hideHud = true; this.g.begin(); this.screen.draw(); this.g.end({ clear: false }); this.hideHud = false; this.g.snapshot(); }
    this.over.push(o); this.snd.duckTo = 0.55; for (const l of ['reel', 'drag']) this.snd.bed(l, 0);          // nobody is reeling behind a menu
  }
  // The button that closed a page must not reach the lake as well.
  closeOverlay(all) { if (this.screen && this.screen.sim) this.screen.sim.prev = 0xffff; if (all) this.over = []; else this.over.pop(); if (!this.over.length) { this.snd.duckTo = 1; this.prev = -1; } if (this.screen) this.screen.force = true; this.fresh = true; }

  // Takes a free block when it is first saved, unless one was chosen for it.
  newGame(file = 0) { this.file = file; const sim = new Sim((this.seed * 7919 + this.t) | 0), First = this.assets.story ? StoryFilm : Story, play = () => this.go(new Play(this, sim)); this.go(new First(this, INTRO_TEXT, () => this.go(new HowTo(this, play)))); }
  resume() { this.file = this.savedTo; this.startGame(this.save); }
  load(block) { const save = this.card.read(block); if (save) { this.file = block; this.startGame(save); } }
  erase(block) { this.card.remove(block); this.savedTo = this.card.latest(); this.save = this.card.read(this.savedTo); }
  startGame(save) { const sim = new Sim((this.seed * 7919 + this.t) | 0, save); this.sim = sim; this.go(new Cabin(this, sim)); }
  get theSim() { return this.screen.sim || null; }
  door(into) {
    const sim = this.screen.sim;
    if (into) this.go(new Door(this, () => { this.autosave(sim); return new Cabin(this, sim); }, rgb(200, 130, 70)), true);
    else this.go(new Door(this, () => { sim.x = W.CABIN.door[0] + 1.5; sim.z = W.CABIN.door[1] - 0.2; sim.yaw = 1200; sim.speed = 0; sim.mode = 'walk'; return new Play(this, sim); }, rgb(170, 200, 220)), true);
  }
  sleep(cabin, h) { cabin.sim.sleepUntil(h); this.autosave(cabin.sim); this.go(new Cabin(this, cabin.sim)); }
  openLogbook() { this.overlay(new Logbook(this, this.screen.sim, pageOf(this.screen.sim))); }
  openTackle() { this.overlay(new Tackle(this, this.screen.sim)); }
  openTrap() { this.overlay(new TrapPage(this, this.screen)); }
  openLoading(to) { this.overlay(new Loading(this, this.screen, to)); }
  openKeep() { this.overlay(new KeepPage(this, this.screen)); }
  openBed(cabin) { this.overlay(new Bed(this, cabin)); }
  trophy(play) { this.over.push(new Trophy(this, play)); }
  // Old Berta, then a morning with a note under the door, and the feast whenever the player is ready.
  ending(sim) { sim.flags.done = true; this.autosave(sim); this.go(new Ending(this, sim, () => { sim.sleepUntil(9); this.autosave(sim); this.go(new Cabin(this, sim)); })); }
  openFeast(cabin) { this.overlay(new FeastPage(this, cabin.sim)); }
  feast(sim, served) {
    const F = new Feast(this, sim, served, () => this.go(new Credits(this, sim)));
    if (served) sim.eel.box -= served; sim.flags.feast = served ? 'eel' : 'fish'; sim.flags.eels = served; sim.hour = 20; sim.sleepUntil(10);      // the morning after
    this.autosave(sim); this.go(F);
  }
  quit() { this.over = []; this.snd.duckTo = 1; this.go(new Title(this)); }

  autosave(sim = this.theSim) {
    if (!sim) return false;
    this.save = sim.toSave();
    const n = Object.keys(this.save.log).length;
    const at = this.card.data || this.card.check() !== 'none' ? this.card.write(this.save, `Day ${sim.day} ${n} of 8`, this.gpu.vram, this.file) : 0;
    if (at) this.file = at;
    this.saveOk = at > 0; this.savedTo = this.file;
    this.saveT = 70;
    return this.saveOk;
  }
  // The picture is off while they load: the display may still be reading that memory as a movie. The next frame drawn turns it on.
  reload() { this.gpu.disp.on = false; uploadTextures(this.gpu); this.sc.clutMode = -1; this.fresh = true; }

  cardIcon(x, y, t) { this.g.image(TEX.perch, x, y + ((t >> 3) & 1), 20, 14, { z: 4, u: 0, v: 0, clut: CARD_CLUT }); }
  // --- One frame --------------------------------------------------------------------
  input(pad, x, y) {
    const H = this.held, down = this.prev === -1 ? 0 : pad & ~this.prev; this.prev = pad;
    const rep = {}; for (const b of [PAD.UP, PAD.DOWN, PAD.LEFT, PAD.RIGHT]) { H[b] = pad & b ? (H[b] || 0) + 1 : 0; rep[b] = H[b] === 1 && (down & b) || (H[b] > 11 && H[b] % 4 === 0); }
    if (!x) x = (pad & PAD.RIGHT ? 1 : 0) - (pad & PAD.LEFT ? 1 : 0); if (!y) y = (pad & PAD.UP ? 1 : 0) - (pad & PAD.DOWN ? 1 : 0);
    return { pad, down, x, y, any: down !== 0, has: (b) => (pad & b) !== 0, hit: (b) => (down & b) !== 0, rep: (b) => !!rep[b] };
  }

  frame(pad = 0, sx = 0, sy = 0) {
    if ((pad & RESET) === RESET && !(this.screen instanceof Boot)) { this.spu.silence(); this.snd.stop(); this.snd.beds({}); this.reload(); this.prev = pad; this.go(new Boot(this), true); return 2; }
    const g = this.g, ui = this.ui, busyFade = this.next !== null, inp = this.input(pad, sx, sy), quiet = busyFade ? { pad: 0, down: 0, x: 0, y: 0, any: false, has: () => false, hit: () => false, rep: () => false } : inp;
    this.t++; this.sc.t++; ui.t++;
    if (this.saveT > 0) this.saveT--;
    let scr = this.screen, top = this.over[this.over.length - 1];
    if (!top && scr.custom) return scr.custom(quiet);
    if (top && top.customOn) return top.custom(quiet);

    // Start pauses, but only where there is something to pause. Select opens the map there.
    if (!top && !busyFade && (scr instanceof Play || scr instanceof Cabin) && inp.hit(PAD.START) && !scr.msg && this.fadeK < 0.05) { this.snd.fx('ok', { rev: false }); this.overlay(new Pause(this, scr)); } else if (!top && !busyFade && (scr instanceof Play || scr instanceof Cabin) && inp.hit(PAD.SELECT) && !scr.msg && this.fadeK < 0.05) { this.snd.fx('page', { vol: 0.4 }); scr.sim.flags.h_map = 1; this.overlay(new MapPage(this, scr.sim, scr instanceof Cabin)); } else if (top) top.step(quiet); else scr.step(quiet);
    scr = this.screen; top = this.over[this.over.length - 1];
    if (scr.custom) return 2;

    g.begin();
    let f = 0, clear, color;
    const arm = top && top.mode === 'arm';
    if (top && !top.live) { if (scr instanceof Cabin) { this.sc.setEnv(this.sc.env, false); scr.drawBack(0x383838); } else { g.gte.H = 280; g.drawSnapshot(); color = 0; } clear = color === 0; } else {
      this.hideHud = !!top; f = scr.draw() || 0; this.hideHud = false; clear = !(scr instanceof Play || scr instanceof Cabin || scr instanceof Title || scr.play || scr instanceof Ending);
    }
    if (top) top.draw();
    if (this.fadeTo !== this.fadeK) this.fadeK = Math.max(0, Math.min(1, this.fadeK + (this.fadeTo ? 0.12 : -0.1)));
    if (!arm) ui.fade(Math.max(f, scr.noFade ? 0 : this.fadeK));
    if (this.saveT > 0 && !top) { this.cardIcon(278, 206, this.t); ui.text(this.saveOk === false ? 'Not saved' : 'Saving', 272, 207, { align: 2, color: COL.dim }); }
    if (this.meter && !arm) this.bars();
    const busy = g.end({ clear, color });
    if (arm) top.mode = 'armed';
    if (this.next && this.fadeK >= 1) { const n = this.next; this.next = null; this.screen = n; this.over = []; this.snd.duckTo = 1; this.fadeTo = 0; this.fresh = true; n.force = true; }
    const v = Math.max(2, Math.ceil(busy / VBLANK[this.opts.region]));
    this.slow = v > 2 ? this.slow + 1 : 0;
    return Math.min(v, 6);
  }

  bars() {
    const g = this.g, L = g.last, u = 120, vb = VBLANK[this.opts.region], bar = (y, v, c) => { g.tile(20, y, Math.min(284, (v / vb) * u | 0), 4, c, { z: 1 }); };
    g.tile(18, 216, 288, 16, rgb(10, 12, 16), { semi: 1, z: 3 }); bar(219, L.cpu, rgb(80, 130, 230)); bar(225, L.gpu, L.gpu > vb * 2 ? rgb(230, 70, 40) : rgb(90, 200, 90));
    for (let i = 1; i < 3; i++) g.tile(20 + i * u, 217, 1, 14, rgb(230, 220, 180), { z: 0 });
    this.ui.text(`${L.prims} packets  ${(L.words / 256).toFixed(0)} KB  ${L.dropped ? L.dropped + ' lost' : ''}`, 302, 203, { align: 2, z: 1, color: COL.gold });
  }
  tick() { this.snd.tick(); }                       // once per vertical blank, from the sound mixer
}
export { PAD };
