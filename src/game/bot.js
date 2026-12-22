// Plays the game through the pad, using only what a player could read in the
// logbook. It drives the attract demo and the balance tests.
import { rsin, rcos } from '../hw/gte.js';
import { PAD } from './sim.js';
import { SPECIES, LURES } from './species.js';
import * as W from './world.js';

export const PLAN = {                           // where to stand (spoke), where to aim, what to use, when
  perch: { at: 'jetty', lure: 'spinner', hour: 9 }, roach: { at: 'jetty', lure: 'worm', hour: 12 }, bream: { at: 47, lure: 'worm', hour: 20 },
  tench: { at: 40, lure: 'worm', hour: 5 }, trout: { at: 55, lure: 'spinner', hour: 7 }, pike: { at: 23, lure: 'plug', hour: 13 },
  zander: { at: 8, lure: 'jig', hour: 21 }, berta: { at: 7, lure: 'red', hour: 20 },
};

export class Bot {
  // skill 0..1: reaction time, how well it reads the rod, how often it errs.
  constructor(rng, skill = 0.7, target = null, style = 'reader') { this.rng = rng; this.skill = skill; this.target = target; this.style = style; this.hold = 0; this.t = 0; this.react = 0; this.phase = 0; }

  static stand(sim, id) {                       // puts the angler on the right piece of shore
    const p = PLAN[id];
    if (p.at === 'jetty') { sim.x = -26.8; sim.z = 0; sim.yaw = 1024; }
    else {
      const a = (p.at + 0.5) * 64, r = W.RADIUS[p.at] + (W.cliff(p.at) > 0.3 ? 2 : 0.9);
      sim.x = (rcos(a) * r) / 4096; sim.z = (rsin(a) * r) / 4096;
      sim.yaw = Math.round((Math.atan2(-sim.x, -sim.z) * 2048) / Math.PI) & 4095;
    }
    sim.lure = LURES.findIndex((l) => l.id === p.lure);
  }

  pad(sim) {
    this.t++;
    const r = this.rng, sk = this.skill;
    switch (sim.mode) {
      case 'walk': return this.t % 8 === 0 ? PAD.X : 0;
      case 'ready': if (!this.goal) this.goal = r.range(0.45, 1); return sim.timer > 0.4 ? PAD.X : 0;
      case 'charge': { const go = sim.power > this.goal; if (go) this.goal = 0; return go ? 0 : PAD.X; }
      case 'water': {
        const L = sim.L.id;
        if (L === 'worm') return sim.timer > 34 ? PAD.X | PAD.R1 : 0;
        if (this.style !== 'reader') return PAD.X;                   // just winds it in
        const target = SPECIES.find((s) => s.id === this.target) || SPECIES.find((s) => PLAN[s.id].lure === L && s.hour(sim.hour) > 0.3) || SPECIES[0];
        const v = (target.band[0] + target.band[1]) / 2, k = this.t % 96;
        let p = PAD.X | (v > 1.4 ? PAD.R1 : v < 0.45 ? PAD.L1 : 0);
        if (target.pause > 0.6 && k > 62) p = 0;                 // reel, stop, reel
        if (target.twitch > 0.5 && k === 40) p |= PAD.CIR;
        this.react = 0;
        return p;
      }
      case 'bite':
        if (!sim.bite.open) { this.react = 0; return r.f() < 0.004 * (1 - sk) ? PAD.CIR : 0; }
        this.react++;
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
