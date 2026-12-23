// Plays the game through the pad, using only what a player could read in the
// logbook. It drives the attract demo and the balance tests.
import { rsin, rcos } from '../hw/gte.js';
import { PAD } from './sim.js';
import { SPECIES, LURES } from './species.js';
import * as W from './world.js';

export const PLAN = {                           // where to stand (spoke), where to aim, what to use, when
  perch: { at: 'jetty', lure: 'spinner', hour: 10 }, roach: { at: 'jetty', lure: 'worm', hour: 12 }, bream: { at: 47, lure: 'worm', hour: 18 },
  tench: { at: 40, lure: 'worm', hour: 6.2 }, trout: { at: 16, lure: 'spinner', hour: 7.5 }, pike: { at: 25, lure: 'plug', hour: 13 },
  zander: { at: 'boat', lure: 'jig', hour: 20 }, berta: { at: 10, lure: 'red', hour: 18.6 },
};

export class Bot {
  // skill 0..1: reaction time, how well it reads the rod, how often it errs.
  constructor(rng, skill = 0.7, target = null, style = 'reader') { this.rng = rng; this.skill = skill; this.target = target; this.style = style; this.hold = 0; this.t = 0; this.react = 0; this.phase = 0; }

  static stand(sim, id) {                       // puts the angler on the right piece of shore
    const p = PLAN[id]; sim.aboard = false; sim.trip = null; if (sim.mode === 'row') sim.mode = 'walk';
    if (p.at === 'boat') { Object.assign(sim.boat, { x: W.HEART.x - 9, z: W.HEART.z, yaw: 1024 }); sim.board(); sim.events.length = 0; } else if (p.at === 'jetty') { sim.x = W.HOME - 26.8; sim.z = 0; sim.yaw = 1024; }
    else {
      const a = (p.at + 0.5) * 64, r = (W.RADIUS[p.at] + W.RADIUS[(p.at + 1) & 63]) / 2 + 0.9;
      sim.x = (rcos(a) * r) / 4096; sim.z = (rsin(a) * r) / 4096;
      sim.yaw = Math.round((Math.atan2(-sim.x, -sim.z) * 2048) / Math.PI) & 4095;
    }
    sim.lure = LURES.findIndex((l) => l.id === p.lure);
  }

  // The eel trap, by somebody who reads the words on the screen: `slow` is how long that takes, in ticks.
  static eel(sim, slow = 8) {
    const H = sim.haul, m = sim.eelBot || (sim.eelBot = { seen: [], was: 0 }), key = H ? (H.part === 'rope' ? H.st : H.part === 'grip' ? H.grip.say || (H.grip.v < H.grip.c ? 'up' : 'down') : 'grab') : ''; m.seen.push(key); if (m.seen.length > slow + 1) m.seen.shift();
    if (!H) return 0; const k = m.seen[0]; let hold;
    if (H.part === 'grab') hold = H.grab.fall <= 0 && Math.abs(H.grab.t - H.grab.meet) < 0.05 + slow * 0.015; else if (H.part === 'rope') hold = k === 'calm' || k === 'slack'; else hold = k === 'up' || k === -1;
    m.was = hold ? PAD.X : 0; return m.was;
  }

  pad(sim) {
    this.t++;
    const r = this.rng, sk = this.skill;
    switch (sim.mode) {
      case 'walk': case 'row': return this.t % 8 === 0 ? PAD.X : 0;
      case 'ready': if (!this.goal) this.goal = r.range(0.45, 1); return sim.timer > 0.4 ? PAD.X : 0;
      case 'charge': { const go = sim.power > this.goal; if (go) this.goal = 0; return go ? 0 : PAD.X; }
      case 'water': {
        const L = sim.L.id;
        if (L === 'worm') return sim.timer > 34 ? PAD.X : 0;
        if (this.style !== 'reader') return PAD.X;                   // just winds it in
        const target = SPECIES.find((s) => s.id === this.target) || SPECIES.find((s) => PLAN[s.id].lure === L && s.hour(sim.hour) > 0.3) || SPECIES[0];
        const v = (target.band[0] + target.band[1]) / 2, k = this.t % 96;
        let p = sim.pace < v ? PAD.X : 0;                         // taps to keep the pace
        if (target.pause > 0.6 && k > 62) p = 0;                 // reel, stop, reel
        if (target.twitch > 0.5 && k === 40) p |= PAD.CIR;
        this.react = 0;
        return p;
      }
      case 'bite':
        if (!sim.bite.open) { this.react = 0; this.aim = 0; return r.f() < 0.004 * (1 - sk) ? PAD.CIR : 0; }
        this.react++;
        if (this.style === 'reader') { if (!this.aim) this.aim = sim.bite.meet + (r.f() + r.f() - 1) * (0.1 + (1 - sk) * 0.7); if (sim.bite.t < Math.max(0.25, this.aim)) return 0; this.aim = 0; return PAD.CIR; }      // watches the rings
        return this.react > 6 + (1 - sk) * 14 + r.int(5) ? PAD.CIR : 0;
      case 'fight': {
        const F = sim.fight;
        if (F.net) return this.t % 5 === 0 ? PAD.CIR : PAD.X;
        if (this.style === 'masher') return PAD.X;
        if (this.t % Math.round(4 + (1 - sk) * 12) === 0) {      // it only looks at the gauge now and then
          this.seen = F.T; this.dir = F.dir; this.what = F.st; this.side = r.f() < 0.25 + sk * 0.7 ? -F.dir : 0;
        }
        let p = this.side > 0 ? PAD.RIGHT : this.side < 0 ? PAD.LEFT : 0;
        if (this.what === 'rise' || this.what === 'jump') return p | (r.f() < 0.3 + sk * 0.7 ? PAD.UP : PAD.X);
        const limit = 66 + sk * 18;
        if (this.seen < limit && !(this.what === 'run' && this.seen > limit - 22)) p |= PAD.X;
        if (this.seen > 90) p |= PAD.UP;
        return p;
      }
      default: return 0;
    }
  }
}
