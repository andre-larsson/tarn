// Out on the lake: turns the state of the simulation into cameras, figures,
// effects, sounds and gauges. The rules themselves are in sim.js.

import { rsin, rcos } from '../hw/gte.js';
import { TEX } from '../lib/tex.js';
import { OT, rgb } from '../lib/gfx.js';
import { envAt, envUnder } from './env.js';
import { DAWN } from './night.js';
import { Angler, drawFish, drawLure } from './actor.js';
import { PAD, REEL, SINKS, TIRED, SLACK, TIGHT, RED, PERFECT as P0, GOOD as G0 } from './sim.js';
import { byId, lengthOf, nextPage, choices, cycle } from './species.js';
import { COL } from './ui.js';
import * as W from './world.js';
import { oar, swing, inBoat, SEAT, WARN } from './boat.js';
import { Rng } from './rng.js';
import { left, BAND, BEST, NEAR, FALL } from './eel.js';

const M = 128, H0 = 280, CLOSE = 326;           // a longer lens for her and the reel: less of the forest to draw
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapA = (a) => ((a + 2048) & 4095) - 2048;
const sx = (a) => rsin(a) / 4096, cx = (a) => rcos(a) / 4096;

export const clock = (h) => { const m = Math.floor((h * 60) % 1440); return `${String((m / 60) | 0).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const fishUnits = (id, kg, k = 1.3) => Math.round(lengthOf(byId[id], kg) * 1.28 * k);

// What to change when a fish turns away.
const ADVICE = { 'Too slow': 'Reel faster.', 'Too fast': 'Reel slower.', 'Too still': 'Keep it moving.', 'Too high': 'Let it sink first.', 'Too deep': 'Keep it higher.', 'Not its lure': 'Try another lure.', 'It can see you': 'It saw you.' };
const SHALLOW = 'Too shallow to fish. Turn round and cast out into the lake.';
// Said once each, while the thing is happening. {x} is drawn as the button.
const R0 = 34;                                  // the gold ring of a strike, in pixels
export const HINTS = {
  map: 'Press {select} to open the map.',
  walk: 'Walk with {up} {left} {right}. Go out on the jetty and face the water.', face: 'Good spot. Press {x} to get the rod ready.',
  ready: 'Hold {x}. Let go near the white line.', water: 'Hold {x} to reel in. Watch for a fish behind the lure.',
  boat: 'Press {o} to take the boat. Row out yourself, or be across the lake in a moment.',
  row: 'Row with {up} {left} {right}. Press {x} to stop and cast.', shore: 'Press {o} to go ashore. The boat waits for you here.',
  leak: 'The boat leaks. Go ashore to empty it before the bar is full, or it sinks.',
  worm: 'Wait. Small dips are only nibbles. When the float goes under, strike with {o}.',
  tap: 'Hold {x} to reel fast. Tap it to reel slowly. Let go to stop.',
  follow: 'It is following. Fill the bar to make it bite.',
  line: 'Line: how hard it is pulled. Hold {x} to reel, and let go before the red, or it snaps.',
  lean: 'When the fish runs, lean the way the arrow points. That tires it faster.',
  tire: 'Fish: its strength. A tight line wears it down. Below the mark, you can net it.',
};

// What the fish thinks of the bait, turned into what to do about it.
export function advice(lure, say) {
  if (lure === 'worm') return /fast|slower/.test(say) ? 'Stop reeling, let it lie' : say === 'Not its favourite' ? 'Slow to bite, wait' : say === 'It can see you' ? say : 'A fish is near, wait';
  if (!say) return 'Good, keep going';
  if (say === 'Better deeper') return lure === 'plug' ? `${say}, tap {x}` : `${say}, let it sink`;        // a plug floats, and dives deepest when reeled slowly
  return say + (/Too fast|slower/.test(say) ? ', tap {x}' : /Too slow|still|faster/.test(say) ? ', hold {x}' : '');
}

// A fight teaches one thing at a time, each long enough to read, whatever the fish does.
const LESSONS = ['line', 'lean', 'tire'], LESSON = 170;

export class Play {
  constructor(game, sim, o = {}) {
    this.game = game; this.g = game.g; this.ui = game.ui; this.snd = game.snd; this.sc = game.sc; this.sim = sim;
    this.angler = new Angler(); this.rng = new Rng(31);
    this.demo = o.demo || false;
    this.fx = []; this.toastT = 0; this.toast = ''; this.under = true; this.isUnder = false; this.force = true;
    this.camp = null; this.strikeT = 0; this.shake = 0; this.foot = 0; this.wind = 0; this.out = 0; this.zip = [0, 0, 1]; this.stop = 0; this.burst = null; this.biteAt = [160, 120]; this.beat = 0; this.jingle = 0; this.follow = 0; this.zoom = H0; this.sitYaw = 0; this.seat = sim.mode === 'row' ? 1 : 0; this.sloshIn = 60; this.dark = 0;
    this.hintKey = ''; this.hintT = 0; this.mode = '';
    this.place();
  }

  place() {
    const s = this.sim, m = this.angler;
    m.x = s.x * M | 0; m.z = s.z * M | 0; m.y = -s.floor * M | 0; m.yaw = s.yaw; this.seat = s.mode === 'row' ? 1 : 0;
    this.camp = null; this.force = true; this.fx = [];
  }

  say(text, t = 90) { this.toast = text; this.toastT = t; }
  hint(k) { if (this.sim.flags['h_' + k] || this.demo) return; if (this.hintKey !== k) { this.hintKey = k; this.hintT = 0; } }
  learned(k) { if (this.hintKey === k && this.hintT > 60) { this.sim.flags['h_' + k] = 1; this.hintKey = ''; } }

  // --- Input to simulation -----------------------------------------------------
  step(inp) {
    const s = this.sim, was = s.mode;
    if (this.burst && ++this.burst.t > 26) this.burst = null;
    if (this.stop > 0) { this.stop--; return; }                     // a perfect strike holds the picture for a moment
    let x = inp.x, y = inp.y;
    if ((was === 'walk' || was === 'row') && this.game.opts.control === 'free' && !this.demo && (Math.abs(x) > 0.3 || Math.abs(y) > 0.3)) {
      // Camera-relative steering, turned into the tank controls the rules expect.
      const want = this.sc.cam.yaw + Math.round((Math.atan2(x, y) * 2048) / Math.PI), d = wrapA(want - s.yaw), v = Math.min(1, Math.hypot(x, y));
      x = clamp(d / 160, -1.8, 1.8); y = Math.abs(d) < 800 ? v : 0;
    }
    s.step(inp.pad, x, y);
    if ((was === 'walk' || was === 'row') && s.mode === was && inp.hit(PAD.TRI) && !this.demo) this.snd.fx(otherFish(s) ? 'move' : 'no', { rev: false });
    for (const e of s.events) this.event(e);
    s.events.length = 0;
    this.animate(inp);
    this.sounds();
    for (const f of this.fx) f.t++;
    this.fx = this.fx.filter((f) => f.t < f.life);
    // A hint waits while something else is in its place, so that it is there long enough to read.
    if (!(this.toastT > 0 || this.lureT > 0 || (s.fight && this.jumping(s.fight)))) this.hintT++;
    if (this.toastT > 0) this.toastT--;
    this.teach();
    if (s.mode === 'caught' && s.timer > 0.3 && !this.demo) this.game.trophy(this);
    else if (s.mode === 'caught' && this.demo && s.timer > 4) s.done();
  }

  teach() {
    const s = this.sim, m = s.mode;
    const chased = m === 'water' && s.fish.some((f) => f.st === 'follow');
    const k = s.trip ? '' : m === 'row' ? (s.near === 'shore' && s.timer > 4 ? 'shore' : s.flags.h_row ? 'leak' : 'row') : m === 'walk' && s.near === 'boat' && !s.flags.h_boat && s.catches ? 'boat' : m === 'walk' && s.catches && !s.flags.h_map && !s.waterAhead() ? 'map' : m === 'walk' ? (s.waterAhead() ? 'face' : 'walk') : m === 'ready' || m === 'charge' ? 'ready' : chased && s.L.id !== 'worm' ? 'follow' : m === 'water' ? (s.L.id === 'worm' ? 'worm' : s.flags.h_water ? 'tap' : 'water') : m === 'fight' ? LESSONS.find((q) => !s.flags['h_' + q]) || '' : m === 'bite' && !s.bite.open ? 'worm' : '';
    if (k !== this.hintKey) { this.learned(this.hintKey); this.hintKey = ''; }       // what it was about is over
    if (k) this.hint(k);
    if ((m === 'fight' || k === 'tap' || k === 'row' || k === 'leak' || k === 'map') && this.hintT > LESSON) this.learned(k);
    if (k === 'water' && s.timer > 6) this.learned(k);
    if (k === 'worm' && s.timer > 12) this.learned('worm');
    if (m === 'walk' && s.catches > 0) for (const q of ['walk', 'face']) s.flags['h_' + q] = 1;
  }

  event(e) {
    const s = this.sim, S = this.snd, G = this.game, pan = () => (e.x === undefined ? 0 : clamp(wrapA(Math.round((Math.atan2(e.x - s.x, e.z - s.z) * 2048) / Math.PI) - this.sc.cam.yaw) / 900, -0.8, 0.8));
    switch (e.t) {
      case 'enter': G.door(true); break;
      case 'sit': S.fx('wood', { vol: 0.5 }); this.say(nextPage(s) ? 'Time goes by until something new bites. Any button to get up.' : 'Time goes by. Any button to get up.', 150); this.sitYaw = 0; this.camp = null; break;
      case 'boat': S.fx('wood', { vol: 0.4 }); G.openBoat(); break;
      case 'trip': S.fx('whoosh', { vol: 0.5, pitch: 1.4 }); S.fx('tick', { vol: 0.8, pitch: 0.6 }); this.toastT = 0; break;
      case 'board': S.fx('wood', { vol: 0.6, pitch: 0.8 }); S.fx('slosh', { vol: 0.5 }); S.fx('splash', { vol: 0.2, pitch: 0.8 }); this.toastT = 0; this.camp = null; this.ring(s.x, s.z, 150); break;
      case 'ashore': S.fx('wood', { vol: 0.5, pitch: 0.9 }); S.fx(W.onJetty(s.x, s.z) ? 'wood' : 'grass', { vol: 0.5 }); this.toastT = 0; this.camp = null; this.ring(s.boat.x, s.boat.z, 150); if (e.full) { S.fx('splash', { vol: 0.6, pitch: 0.7 }); S.fx('slosh', { vol: 0.6 }); this.say('You tip the water out of the boat.', 90); } break;
      case 'filling': S.fx('slosh', { vol: 0.8, pitch: 0.7 }); S.fx('no', { vol: e.last ? 0.6 : 0.3 }); if (e.last) { this.shake = 5; G.rumble(0.7, 300); } this.say(e.last ? 'It is about to sink! Go ashore!' : 'The boat is filling up. Go ashore to empty it.', 130); break;
      case 'sink': S.play('lost'); this.jingle = 150; S.fx('splash', { vol: 0.9, pitch: 0.6 }); S.fx('slosh', { vol: 0.9, pitch: 0.6 }); this.splash(s.x, s.z, 1.2); this.toastT = 0; this.shake = 8; G.rumble(1, 400); break;
      case 'sunk': this.place(); this.dark = 1; this.say('The boat sank. You swam ashore, and a neighbour towed it back to the jetty.', 220); break;
      case 'middle': S.fx('bell', { vol: 0.2, pitch: 1.5 }); { const n = nextPage(s), z = n && n.s.boat; this.say(z ? `The middle of the lake. ${n.now ? `Press {x} and cast for ${n.s.name.toLowerCase()}.` : `The ${n.s.name.toLowerCase()} bites from ${clock(n.from)}.`}` : 'The middle of the lake.', 130); } break;
      case 'stroke': S.fx('splash', { vol: e.hard ? 0.2 : 0.14, pitch: 1.2 + this.rng.f() * 0.2, rev: false }); S.fx('creak', { vol: 0.13, pitch: 0.55 + this.rng.f() * 0.08, rev: false }); break;
      case 'lift': S.fx('plop', { vol: 0.12, pitch: 1.35 + this.rng.f() * 0.3, rev: false }); for (const q of this.blades()) { this.ring(q[0], q[1], 46); for (let i = 0; i < 3; i++) this.fx.push({ k: 'drop', x: q[0], z: q[1], y: 0, vx: this.rng.range(-0.4, 0.4), vz: this.rng.range(-0.4, 0.4), vy: 1.2, t: 0, life: 14 }); } break;
      case 'bump': S.fx('wood', { vol: 0.5, pitch: 0.7 }); S.fx('slosh', { vol: 0.4 }); this.shake = 3; G.rumble(0.3, 80); break;
      case 'biting': S.fx('bell', { vol: 0.25, pitch: 1.5 }); this.say(`Now biting: ${e.s.name}. ${e.s.place}, ${e.s.use}.`, 150); break;
      case 'trap': S.fx('wood', { vol: 0.4 }); if (s.trap) this.say(s.hour < DAWN || s.hour > 17 ? 'It is in the water. Sleep, and lift it after dawn.' : 'It is in the water. It needs a night.', 120); else G.openTrap(); break;
      case 'keep': S.fx('wood', { vol: 0.4 }); G.openKeep(); break;
      case 'released': S.fx('plop', { vol: 0.7 }); S.fx('splash', { vol: 0.3, pitch: 0.8 }); this.splash(e.x, e.z, 0.35); this.fx.push({ k: 'eel', x: e.x, z: e.z, yaw: e.yaw, kg: e.kg, t: 0, life: 150 }); G.autosave(); break;
      case 'haul': S.fx('splash', { vol: 0.3 }); this.toastT = 0; this.live = false; this.armAt = 0; break;
      case 'eel': this.eel(e); break;
      case 'empty': S.fx('splash', { vol: 0.4 }); this.say(e.light > 0.3 ? 'Empty. The moon was out, and they stayed down.' : 'Empty. Not dark enough, and no rain.', 170); G.autosave(); break;
      case 'stand': this.force = true; this.toastT = 0; this.camp = null; break;
      case 'nowater': S.fx('no'); this.say(e.shallow ? SHALLOW : W.shoreDist(s.x, s.z) > 14 && W.OPEN(W.wedge(s.x, s.z)) ? 'Too shallow here. The fish are in the lake.' : e.far ? 'Go closer to the water to cast.' : 'Face the water to cast.'); break;
      case 'nolure': S.fx('no'); this.say(`Out of ${s.L.id === 'worm' ? 'worms' : 'those'}. Get more in the house.`); break;
      case 'lure': S.fx('tick', { vol: 0.8 }); this.lureT = 60; break;
      case 'ready': S.fx('tick', { vol: 0.4, pitch: 0.8 }); break;
      case 'cast': this.turned = this.bitten = false; S.fx('whoosh', { vol: 0.7 }); this.burst = null; if (e.perfect) { this.say('Clean cast!', 45); S.fx('bell', { vol: 0.16, pitch: 1.5 }); } break;
      case 'land': S.fx('grass', { vol: 0.9 }); this.say(e.shallow ? SHALLOW : 'It landed on dry ground.', e.shallow ? 130 : 90); break;
      case 'splash': S.fx(e.big > 0.7 ? 'splash' : 'plop', { vol: clamp(0.35 + e.big * 0.3, 0.3, 1), pitch: clamp(1.25 - e.big * 0.3, 0.55, 1.2), pan: pan() }); this.splash(e.x, e.z, e.big); if (this.isUnder && e.big < 0.7) S.fx('splash', { vol: 0.25, pitch: 0.6 }); break;
      case 'twitch': S.fx('tick', { vol: 0.35, pitch: 0.7 }); this.angler.twitch = 5; break;
      case 'nibble': S.fx('tick', { vol: 0.5, pitch: 1.4 }); G.rumble(0.15, 60); this.ring(s.lx, s.lz, 26); break;
      case 'bite': this.bitten = true; S.fx('thud', { vol: 0.8 }); S.fx('bell', { vol: 0.34, pitch: 2 }); G.rumble(0.9, 260); this.ring(s.lx, s.lz, 50); this.beat = 0; this.stop = 0; break;
      case 'miss': S.fx('no'); this.say(e.why === 'Too early' ? 'Too early. That was a nibble.' : 'Too late. Press {o} when the rings meet.', 110); break;
      case 'refuse': this.turned = true; this.say(`It lost interest. ${s.L.id === 'worm' && e.why === 'Too fast' ? 'Let the worm lie still.' : ADVICE[e.why] || ''}`.trim(), 100); break;
      case 'hooked': this.zip = [14, 0.5, 1]; S.fx('splash', { vol: 0.4 }); this.strikeT = 9; this.shake = 6; G.rumble(1, 250); S.play('fight'); S.layer = 0; this.force = true; this.fightUnder = false; this.struck(e); break;
      case 'run': G.rumble(0.5, 200); break;
      case 'rise': this.fightUnder = false; S.fx('bell', { vol: 0.2, pitch: 1.33 }); break;
      case 'jump': G.rumble(0.8, 200); break;
      case 'shake': this.say('It shook its head. The hook is loose.', 60); G.rumble(1, 300); break;
      case 'bowed': this.say('Good. The hook held.', 45); break;
      case 'dash': this.say('One last run!', 45); break;
      case 'creak': S.fx('creak', { vol: 0.5, pitch: 0.9 + this.rng.f() * 0.3, rev: false }); this.shake = 2; G.rumble(0.4, 60); break;
      case 'net': S.fx('splash', { vol: 0.6 }); S.fx('whoosh', { vol: 0.4, pitch: 0.8 }); this.splash(e.f.x, e.f.z, 0.8); break;
      case 'caught': S.play(e.first ? 'entry' : 'caught'); break;
      case 'lost': S.fx(e.lure ? 'snap' : 'plop', { vol: 0.9 }); S.play('lost'); this.jingle = 150; this.say(e.why + '.', 110); G.rumble(e.lure ? 1 : 0.4, 120); break;
      case 'redback': this.say('The red spoon drifted ashore again. It always does.', 130); break;
      case 'view': if (s.mode === 'fight') this.fightUnder = !this.fightUnder; else this.under = !this.under; S.fx('move'); break;
      case 'reset': S.fx('whoosh', { vol: 0.35, pitch: 1.3 }); S.fx('tick', { vol: 0.4, pitch: 0.8 }); this.toastT = 0; this.camp = null; break;
      case 'back': if (!this.bitten && !this.turned && !this.demo) this.nothing(); break;
      default:
    }
  }

  // The trap: what every turn of it sounds and feels like.
  eel(e) {
    const s = this.sim, S = this.snd, G = this.game, T = W.TRAP, bell = (l, v = 0.3) => l.forEach((p, i) => S.fx('bell', { vol: v - i * 0.04, pitch: p }));
    switch (e.do) {
      case 'warn': S.fx('creak', { vol: 0.5, pitch: 1.3, rev: false }); S.fx('slosh', { vol: 0.4, pitch: 1.2 }); G.rumble(0.35, 400); this.ring(T.wx, T.wz, 60); this.live = true; break;
      case 'tug': S.fx('splash', { vol: 0.6 }); S.fx('thud', { vol: 0.5 }); this.splash(T.wx, T.wz, 0.7); this.shake = 6; G.rumble(0.9, 300); break;
      case 'slip': this.zip = [18, 0.5, 0.8]; S.fx('no', { vol: 0.5 }); this.shake = 8; break;
      case 'slack': S.fx('bell', { vol: 0.24, pitch: 1.5 }); break;
      case 'heave': S.fx('whoosh', { vol: 0.5, pitch: 0.9 }); S.fx('slosh', { vol: 0.5 }); bell([1.5, 2], 0.26); G.rumble(0.5, 90); break;
      case 'out': S.fx('splash', { vol: 0.7, pitch: 0.8 }); S.fx('slosh', { vol: 0.6, pitch: 1.3 }); this.live = true; break;
      case 'one': bell([1.5, 1.88, 2.25]); S.fx('plop', { vol: 0.6, pitch: 0.8 }); this.say(e.left === 1 ? 'Into the sack! One more, the biggest.' : `Into the sack! ${e.left} more.`, 60); break;
      case 'thrash': S.fx('slosh', { vol: 0.5, pitch: 1.5 }); this.shake = 3; G.rumble(0.6, 200); break;
      case 'drop': S.fx(e.way > 0 ? 'plop' : 'slosh', { vol: 0.8, pitch: e.way > 0 ? 1.5 : 0.9 }); S.fx('whoosh', { vol: 0.4, pitch: 1.3 }); this.beat = 0; this.say(e.way > 0 ? 'Too tight! It shot out of her hands.' : 'Too loose! It slid out of her hands.', 50); G.rumble(0.7, 160); break;
      case 'got': this.struck({ grade: e.grade }, 'Got it!'); break;
      case 'early': case 'late': case 'missed': S.fx('grass', { vol: 0.9, pitch: 0.7 }); S.fx('no', { vol: 0.4 }); this.beat = 0; this.slap = 8; break;
      case 'away': S.fx('splash', { vol: 0.7 }); this.splash(s.lx, s.lz, 0.6); this.say('It slid into the water, and straight back into the trap. Haul again!', 130); break;
      default:
    }
  }

  // How well the strike went: a word where the rings were, and a sound of its own.
  struck(e, word) {
    const S = this.snd; if (!e.grade) { this.say('Barely hooked!', 60); return; }
    this.burst = { t: 0, grade: e.grade, x: this.biteAt[0], y: this.biteAt[1], word: e.grade === 3 ? 'Perfect!' : word && e.grade === 2 ? word : e.grade === 2 ? 'Good strike!' : e.late ? 'A bit late' : 'A bit early' };
    if (e.grade === 3) { this.stop = this.demo ? 0 : 7; this.shake = 10; [1, 1.26, 1.5, 2].forEach((p, i) => S.fx('bell', { vol: 0.3 - i * 0.03, pitch: p * 1.5 })); S.fx('snare', { vol: 0.5 }); if (!word) this.say('It is stunned. Reel!', 45); } else if (e.grade === 2) { this.stop = this.demo ? 0 : 3; S.fx('bell', { vol: 0.3, pitch: 1.5 }); S.fx('bell', { vol: 0.24, pitch: 2 }); } else { S.fx('thud', { vol: 0.5, pitch: 0.8 }); this.say('The hook sits loose. Take care when it jumps.', 80); }
  }

  // An empty cast: say what could be different.
  nothing() {
    const s = this.sim, n = nextPage(s);
    this.say(n && n.now && n.s.boat && !s.aboard ? `No bite. The ${n.s.name.toLowerCase()} is in the middle of the lake. Take the boat.` : n && !n.now ? `No bite. ${n.s.name} will bite from ${clock(n.from)}. Sit on a bench to pass time.` : 'No bite. Let it sink deeper, or cast another way.', 130);
  }

  splash(x, z, big) {
    const n = Math.round(3 + big * 4), r = this.rng;
    this.fx.push({ k: 'crown', x, z, y: 0, t: 0, life: 18, s: 60 + big * 90 });
    for (let i = 0; i < n; i++) this.fx.push({ k: 'drop', x, z, y: 0, vx: r.range(-1, 1) * (0.8 + big), vz: r.range(-1, 1) * (0.8 + big), vy: 2 + r.f() * (1.4 + big), t: 0, life: 26 });
    this.ring(x, z, 70 + big * 70); this.ring(x, z, 40 + big * 40);
  }
  ring(x, z, s) { this.fx.push({ k: 'ring', x, z, t: 0, life: 40, s }); }

  blades() { const b = this.sim.boat; return [1, -1].map((k) => { const [a, , q] = oar(b, k).at(1.3); return inBoat(b, a, q); }); }

  // --- The figure -----------------------------------------------------------------
  animate() {
    const s = this.sim, m = this.angler, F = s.fight;
    m.x = s.x * M | 0; m.z = s.z * M | 0; m.y = -s.floor * M | 0; m.yaw = s.yaw; m.oars = null;
    // In the boat she sits with her back to the bow, and gets up and turns round to cast.
    if (s.aboard) {
      if (s.mode !== 'sink') this.seat += ((s.mode === 'row' ? 1 : 0) - this.seat) * 0.3; const [x, z] = inBoat(s.boat, SEAT * this.seat); m.x = x * M | 0; m.z = z * M | 0; m.y += this.sc.bob; m.yaw = (s.yaw + Math.round(2048 * this.seat)) & 4095;
    }
    m.speed = 0; m.bend *= 0.7; m.bendX *= 0.7; m.showRod = s.mode !== 'caught' && s.mode !== 'sit' && s.mode !== 'haul' && s.mode !== 'row' && s.mode !== 'sink';
    let lean = 0, side = 0;
    if (this.strikeT > 0) { this.strikeT--; m.play('strike'); m.bend = 60; } else switch (s.mode) {
      case 'walk': if (Math.abs(s.speed) > 0.25) { m.speed = s.speed * 0.42; if (m.anim !== 'walk') m.at = 0; m.play('walk'); } else m.play('idle'); break;
      case 'row': m.play('row'); m.reach = 0.5 - swing(s.boat) * (s.boat.l + s.boat.r) * 0.25; break;
      case 'sink': m.play(s.timer < 0.5 && this.seat > 0.5 ? 'row' : 'float'); lean = (rsin(s.ticks * 130) * 60) >> 12; side = (rsin(s.ticks * 90) * 90) >> 12; if (s.timer > 1.4) m.y += (rsin(s.ticks * 110) * 5) >> 12; break;
      case 'ready': m.play('ready'); break;
      case 'charge': m.play('windup'); m.bend = s.power * 26; break;
      case 'cast': m.play(s.timer < 0.45 ? 'throw' : 'hold'); m.bend = s.timer < 0.2 ? -20 : 4; break;
      case 'water': m.play('hold'); m.bend = 5 + s.lv * 9 + (m.twitch > 0 ? 22 : 0); if (m.twitch > 0) m.twitch--; break;
      case 'bite': m.play('hold'); m.bend = s.bite.open ? 40 + ((s.ticks & 3) * 6) : s.bite.dip * 24; break;
      case 'fight': m.play('fight'); m.bend = F.T * 0.72 + ((s.ticks & 3) === 0 ? 3 : 0); lean = F.pull ? -160 : F.bow ? 260 : (rsin(this.pump) * 130 * Math.min(1, this.wind * 1.6)) >> 12; side = F.side * 210; m.bendX = F.dir * F.T * 0.16;
        m.yaw = F.a; s.yaw = F.a; break;
      case 'land': m.play(s.timer < 0.5 ? 'strike' : 'net'); m.bend = s.timer < 0.5 ? 46 : 10; break;
      case 'haul': [lean, side] = this.handle(m, s.haul); break;
      case 'caught': m.play('trophy'); break;
      case 'sit': m.play('sit'); break;
      case 'lost': m.play('idle'); break;
      default:
    }
    // How fast the handle turns, 0 to 1. A fish that pulls hard slows it down. While
    // she reels her shoulders go with it, and in a fight she leans back and forth.
    const to = s.mode === 'water' ? (s.reeling ? Math.max(0.3, s.lv / REEL) : 0) : F && s.mode === 'fight' && F.reel ? clamp(0.45 + F.wind * 0.15 - F.T * 0.003, 0.2, 1) : 0;
    this.wind += (Math.min(1, to) - this.wind) * (F ? 0.3 : 0.6); if (this.wind < 0.03) this.wind = 0;
    const d = F ? F.d : 0; this.out += (clamp((d - (this.lastD || d)) * 8, 0, 1) - this.out) * 0.3; this.lastD = d;
    if (this.wind) { const was = m.crank; m.crank = (m.crank + 40 + this.wind * 280) & 4095; this.pump = (this.pump || 0) + 88; this.turned0 = m.crank < was; m.bend += (rsin(m.crank) * 5 * this.wind) >> 12; lean += (rsin(m.crank) * 26) >> 12; side += (rcos(m.crank) * 44) >> 12; } else this.turned0 = false;
    m.step(lean, side);
  }

  // Her hands at the trap: one over the other on the rope, round an eel, or after it on the ground.
  handle(m, H) {
    const s = this.sim, a = m.yaw, fx = sx(a), fz = cx(a), rx = cx(a), rz = -sx(a), P = (f, r, up) => [m.x + (fx * f + rx * r) * M, m.y - up * M, m.z + (fz * f + rz * r) * M];
    if (H.part === 'rope') {
      // One turn of the hands is a seventh of the way. Each hand pulls for half of it, and reaches out again above the rope.
      m.play('idle'); const T = this.sc.trapAt(H.k), jerk = H.st === 'tug' ? 1 : 0; this.hold = (this.hold || 0) + ((H.pull ? 1 : 0) - (this.hold || 0)) * 0.3; this.arm = H.k * 7 + (H.slid && jerk ? s.ticks * 0.02 : 0);
      const from = P(0.16, 0, 0.98), to = [T.x, T.y - 30, T.z], n = Math.hypot(...to.map((v, i) => v - from[i])), dir = to.map((v, i) => (v - from[i]) / n), shake = H.st === 'warn' ? (rsin(s.ticks * 1500) * 4) >> 12 : jerk ? (rsin(s.ticks * 1100) * 8) >> 12 : 0;
      m.oars = [0, 0.5].map((o, i) => { const u = (this.arm + o) % 1, pull = u < 0.5, q = pull ? 0.56 - u * 0.8 : 0.16 + (u - 0.5) * 0.8, l = (q + jerk * 0.16) * M; return [from[0] + dir[0] * l + rx * (i ? -5 : 5), from[1] + dir[1] * l - (pull ? 0 : Math.sin((u - 0.5) * Math.PI * 2) * 12) + shake, from[2] + dir[2] * l + rz * (i ? -5 : 5)]; });
      this.rope = { from, dir, to, shake }; const beat = Math.sin(this.arm * Math.PI * 4); if (H.pull && Math.floor(this.arm * 2) !== this.armAt) { this.armAt = Math.floor(this.arm * 2); this.snd.fx('creak', { vol: 0.16, pitch: 0.7 + (this.armAt & 1) * 0.12, rev: false }); this.snd.fx('grass', { vol: 0.22, pitch: 1.4, rev: false }); }
      return [jerk ? 330 : H.st === 'slack' ? 0 : 60 - this.hold * (240 + beat * 110) | 0, jerk ? shake * 12 : (this.hold * beat * 90) | 0];
    }
    const L = H.part === 'grip' ? H.grip : H.grab, kg = H.kgs[Math.min(H.at, H.kgs.length - 1)];
    if (H.part === 'grip') {                   // across her hands: too tight it shoots out one way, too loose it slides out the other
      m.play('idle'); const wild = L.hard ? 1 : 0.45, wag = (rsin(s.ticks * 260) * 7 * wild) >> 12, C = P(0.4 + (rsin(s.ticks * 170) * wild) / 90000, 0, 1.12 + (rsin(s.ticks * 210) * wild) / 70000), at = L.slip * (L.way || 0) * 0.42 * fishUnits('eel', kg, 0.86);
      m.oars = [1, -1].map((k) => [C[0] + rx * k * 15, C[1] + wag * k, C[2] + rz * k * 15]); this.wet = { x: C[0] + rx * at, y: C[1] - 5 - Math.abs(at) * 0.12, z: C[2] + rz * at, yaw: a + 1024 + ((rsin(s.ticks * 240) * 120 * wild) >> 12), pitch: at * 5 | 0, amp: 170 + wild * 130, kg };
      return [L.hard ? (rsin(s.ticks * 300) * 90) >> 12 : -40, (rsin(s.ticks * 230) * 130 * wild) >> 12];
    }
    // On its way to the water: first through the air, then over the grass, with her hands behind it.
    const c = s.crawl(), f = clamp(1 - L.fall / FALL, 0, 1), g = -W.ground(c.x, c.z) * M - 6, high = m.y - 1.1 * M, y = L.fall > 0 ? high + (g - high) * f * f - Math.sin(f * Math.PI) * (L.way > 0 ? 60 : 16) : g; if (this.slap > 0) this.slap--;
    m.play('net'); const step = Math.min(0.5, Math.max(0, c.d - 0.8)); m.x += fx * step * M | 0; m.z += fz * step * M | 0; const k = L.fall > 0 ? 0.3 : 1, reach = this.slap > 0 ? 6 : 26 - Math.min(18, Math.max(0, 18 * (L.t / L.meet)));
    m.oars = [1, -1].map((q) => [c.x * M + rx * q * 13, y + (g - y) * (1 - k) - reach, c.z * M + rz * q * 13]); this.wet = { x: c.x * M, y, z: c.z * M, yaw: c.yaw + ((rsin(s.ticks * 150) * 420) >> 12), pitch: 0, amp: 300, kg, flat: true }; if (L.fall <= 0 && s.ticks % 7 === 0) this.snd.fx('grass', { vol: 0.25, pitch: 1.5, rev: false });
    return [L.fall > 0 ? 100 : 420, 0];
  }

  sounds() {
    const s = this.sim, S = this.snd, F = s.fight, w = s.weather(), h = s.hour, near = clamp(1 - W.shoreDist(s.x, s.z) / 14, 0.15, 1);
    // On the way across the tape whirs instead.
    const reel = s.trip ? [0.3, 1.9] : this.wind ? [this.wind * 0.25 + (this.isUnder ? 0.32 : F ? 0.65 : 0.45), 0.5 + this.wind * 0.75] : 0;
    if (this.isUnder) S.beds({ under: 0.5, reel });
    else { const b = { lap: 0.15 * near, wind: 0.07 + w.cloud * 0.06, reel }; if (w.rain > 0) b.rain = 0.32 * w.rain; if (h > 20.5 || h < 3.6) b.cricket = 0.1; if (W.stream && Math.abs(W.wedge(s.x, s.z) - 18) < 9) b.rain = Math.max(b.rain || 0, 0.12); S.beds(b); }
    // Line running out: while the fish runs, and for a moment when it is hooked. It is a loop, so somebody has to stop it.
    if (this.zip[0] > 0) { this.zip[0]--; S.bed('drag', this.zip[1], this.zip[2]); } else if (F && F.st === 'run' && F.T > 30) S.bed('drag', 0.18 + F.T * 0.002, 0.7 + F.T * 0.008);
    if (!this.isUnder) S.nature(h, w.rain);
    if (s.mode === 'sink' && s.ticks % 5 === 0 && s.timer < 2.4) { const q = () => this.rng.range(-1.1, 1.1), x = s.x + q(), z = s.z + q(); S.fx('plop', { vol: 0.35, pitch: 0.6 + this.rng.f() * 0.6 }); this.ring(x, z, 70); if (s.ticks % 15 === 0) this.splash(x, z, 0.5); }
    if (s.aboard && s.mode !== 'sink' && !this.isUnder && --this.sloshIn < 0) { this.sloshIn = 70 + this.rng.int(90); S.fx('slosh', { vol: 0.12 + s.boat.leak * 0.16 + Math.abs(s.boat.v) * 0.02, pitch: 0.85 + this.rng.f() * 0.3, pan: this.rng.range(-0.3, 0.3), rev: false }); }
    // Three rising notes lead up to the moment to strike: the third one is it.
    if (s.mode === 'bite' && s.bite.open) this.beats(s.bite, () => this.ring(s.lx, s.lz, 30));
    if (s.haul && s.haul.part === 'grab' && s.haul.grab.fall <= 0) this.beats(s.haul.grab, () => {});
    if (this.turned0) S.fx('tick', { vol: 0.16 + this.wind * 0.1, pitch: 0.8, rev: false });       // and one click for every turn of the handle
    if (s.mode === 'walk' && Math.abs(s.speed) > 0.4) { this.foot += Math.abs(s.speed); if (this.foot > 21) { this.foot = 0; S.fx(W.onJetty(s.x, s.z) ? 'wood' : 'grass', { vol: 0.34, pitch: 0.85 + this.rng.f() * 0.3 }); } }
    // Music: a cue for the fight, a jingle, and otherwise very little.
    if (s.mode === 'fight') { S.play('fight'); S.layer = F.S > 0.45 || F.T > 74 || F.f.sp.id === 'berta' ? 1 : 0; } else if (s.mode === 'haul' && this.live && s.haul.kgs.length) { S.play('fight'); S.layer = s.haul.part === 'rope' ? 0 : 1; } else if (s.mode === 'caught' || s.mode === 'land') { /* the jingle plays */ } else if (this.jingle > 0) this.jingle--; else if (!this.demo) S.play(h > 20.8 || h < 4 ? 'night' : 'day');
  }

  beats(b, more) { for (; this.beat < 3 && b.t >= b.meet - (2 - this.beat) * b.meet * 0.36; this.beat++) { this.snd.fx('bell', { vol: 0.26 + this.beat * 0.07, pitch: [1.5, 1.78, 2.25][this.beat] }); this.snd.fx('rim', { vol: 0.4 }); this.game.rumble(0.5 + this.beat * 0.2, 90); this.shake = 2; more(); } }

  // --- Cameras -------------------------------------------------------------------------
  // Every camera is a place to stand and a point to look at, in metres; the real
  // one glides there. Cuts happen only when the lens goes in or out of the water.
  camera() {
    if (this.stop > 0 && this.camp) return;                         // the picture is held
    const s = this.sim, cam = this.sc.cam, F = s.fight, y0 = s.floor, a = s.yaw;
    const fx = sx(a), fz = cx(a), rx = cx(a), rz = -sx(a);
    let p, t, zoom = H0, glide = 0.14, under = false;
    const over = (back, up, side) => [s.x - fx * back + rx * side, y0 + up, s.z - fz * back + rz * side];
    const lakeDepth = (x, z) => W.depthAt(x, z);
    // The shallowest water within half a metre: how deep the lens can go on a slope.
    const lakeRoom = (x, z) => { let d = lakeDepth(x, z); for (let i = 0; i < 8; i++) d = Math.min(d, lakeDepth(x + rcos(i * 512) / 8192, z + rsin(i * 512) / 8192)); return d; };
    switch (s.mode) {
      case 'row': p = over(5.3, 2.75, 0.5); p[1] = Math.max(p[1], W.ground(p[0], p[2]) + 1.5); t = [s.x + fx * 3.2, 0.75, s.z + fz * 3.2]; glide = s.trip ? 0.35 : 0.1; if (this.game.lookBack) { p = over(-4.6, 2, 0.4); t = [s.x, 0.9, s.z]; } break;
      case 'sink': p = [s.x - fx * 4.8 + rx * 1.1, 2.4, s.z - fz * 4.8 + rz * 1.1]; t = [s.x, 0.35, s.z]; glide = 0.08; break;
      case 'ready': case 'charge': p = over(3, 2.25, 0.85); t = [s.x + fx * 8, y0 + 0.75, s.z + fz * 8]; break;
      case 'cast': p = over(3, 2.25, 0.85); t = [s.lx, Math.max(0.2, -s.ly * 0.6), s.lz]; glide = 0.22; break;
      case 'water': case 'bite': {
        const d = Math.max(0.01, Math.hypot(s.x - s.lx, s.z - s.lz)), ux = (s.x - s.lx) / d, uz = (s.z - s.lz) / d;
        const cxp = s.lx + ux * 2.1 - uz * 1.15, czp = s.lz + uz * 2.1 + ux * 1.15, dl = lakeDepth(s.lx, s.lz), dc = lakeRoom(cxp, czp);
        if (this.under && s.L.id !== 'worm' && dl > 0.85 && dc > 0.62 && d > 3.4) { under = true; const cy = clamp(s.ly - 0.3, 0.3, Math.max(0.32, dc - 0.3)); p = [cxp, -cy, czp]; t = [s.lx - ux * 0.5, -s.ly - 0.05, s.lz - uz * 0.5]; } else if (s.L.id === 'worm') { p = [s.lx + ux * 3.7 - uz * 1, 1.9, s.lz + uz * 3.7 + ux * 1]; t = [s.lx - ux * 0.4, 0.3, s.lz - uz * 0.4]; zoom = 400; if (d < 7) { p = over(2.6, 2.2, 0.8); } } else { p = over(2.75, 2.6, -1.95); t = [s.x - ux * 2.4, y0 + 0.45, s.z - uz * 2.4]; zoom = CLOSE; }          // from her left, where the hand on the reel is
        if (s.mode === 'bite' && s.bite.open) { zoom = under ? 520 : zoom * 1.12; if (under) t = [s.lx, -s.ly, s.lz]; }           // closer, for the rings
        break;
      }
      case 'fight': {
        const f = F.f, jump = F.st === 'jump' || F.st === 'rise';
        if (this.fightUnder && !jump && lakeDepth(f.x, f.z) > 0.9) { under = true; const v = F.a + 1024 * F.dir * -1; p = [f.x + sx(v) * 2 - sx(F.a) * 1.2, -clamp(f.y - 0.2, 0.3, lakeDepth(f.x, f.z) - 0.3), f.z + cx(v) * 2 - cx(F.a) * 1.2]; t = [f.x, -f.y, f.z]; break; }
        p = over(2.75, 2.6, -1.95); const k = 0.95, n = Math.min(1, 2.4 / F.d);
        t = jump ? [s.x + (f.x - s.x) * k, 0.3 + F.jumpY * 0.7, s.z + (f.z - s.z) * k] : [s.x + (f.x - s.x) * n, y0 + 0.45, s.z + (f.z - s.z) * n]; zoom = jump ? H0 + clamp((F.d - 4) * 40, 0, 520) : CLOSE; glide = 0.18; break;
      }
      case 'haul': {
        const H = s.haul; glide = 0.12;
        if (H.part === 'rope') { p = over(1.3, 2.15, 2.75); t = [s.x + (W.TRAP.wx - s.x) * 0.42, 0.8, s.z + (W.TRAP.wz - s.z) * 0.42]; zoom = 300; } else if (H.part === 'grip') { p = over(-2.6, 1.75, -1.15); t = [s.x + fx * 0.25, y0 + 1.12, s.z + fz * 0.25]; zoom = 300; } else { const c = s.crawl(); p = over(0.2, 2.5, -2.3); t = [c.x, y0 + 0.45, c.z]; zoom = 310; }
        break;
      }
      case 'land': zoom = CLOSE; p = over(2.8, 2.6, -1.95); t = [s.x + (s.lx - s.x) * 0.5, y0 + 0.45, s.z + (s.lz - s.z) * 0.5]; break;
      case 'caught': { const v = a + 90 + Math.round(Math.sin(s.timer * 0.4) * 240); p = [s.x + sx(v) * 2.7, y0 + 1.5, s.z + cx(v) * 2.7]; t = [s.x + cx(v) * 0.62, y0 + 1.15, s.z - sx(v) * 0.62]; glide = 1; break; }
      case 'sit': { this.sitYaw += 0.4; const o = 2 + Math.sin(this.sitYaw * 0.01) * 0.5; p = over(2.7, 1.75, o); t = [s.x + fx * 5 - rx * 0.6, y0 + 0.75, s.z + fz * 5 - rz * 0.6]; glide = 0.05; break; }        // from behind her shoulder, over the lake
      default: {
        // Behind her shoulder. With the cabin in the way it swings round to the side
        // instead of closing in, or she would vanish under the lens at the door.
        const C = W.CABIN, free = (q) => !(Math.abs(q[0] - C.x) < C.w / 2 + 1.5 && Math.abs(q[2] - C.z) < C.d / 2 + 1.5) && !W.SOLIDS.some((h) => h.name === 'hut' && W.inside(h, q[0], q[2], 1.2));         // clear of the thatch
        const round = (o, back) => [s.x - sx(a + o) * back, y0 + 2.35, s.z - cx(a + o) * back];
        let o = 0; p = round(0, 3.7);
        if (!free(p)) for (o = 128; o < 2048; o += 64) { const side = this.swing || 1; if (free(p = round(o * side, 3.4))) { o *= side; break; } if (free(p = round(-o * side, 3.4))) { o *= -side; this.swing = -side; break; } } else this.swing = 0;
        if (o && !this.swing) this.swing = Math.sign(o);
        const k = Math.max(0, cx(o)); p[1] = Math.max(p[1], W.ground(p[0], p[2]) + 1.3); t = [s.x + fx * (0.4 + 2.6 * k), y0 + 1.15, s.z + fz * (0.4 + 2.6 * k)];
        if (this.game.lookBack) { p = [s.x + fx * 3.4, y0 + 2, s.z + fz * 3.4]; t = [s.x, y0 + 1.2, s.z]; }
      }
    }
    if (under !== this.isUnder) { this.isUnder = under; this.camp = null; this.force = true; if (under) this.snd.fx('plop', { vol: 0.3, pitch: 0.6 }); }
    if (!this.camp || this.camp.mode === 'caught' !== (s.mode === 'caught') || (s.L.id === 'worm' && (s.mode === 'water') !== this.camp.water)) this.camp = { p: p.slice(), t: t.slice(), z: zoom };
    this.camp.mode = s.mode; this.camp.water = s.mode === 'water' || s.mode === 'bite' ? (s.mode === 'water' || this.camp.water) : false;
    if (s.mode === 'bite') this.camp.water = true;
    const c = this.camp;
    for (let i = 0; i < 3; i++) { c.p[i] += (p[i] - c.p[i]) * glide; c.t[i] += (t[i] - c.t[i]) * Math.min(1, glide * 1.5); }
    c.z += (zoom - c.z) * (s.mode === 'fight' ? 0.24 : 0.12);
    // Its goal is clear of the bed, but the lens glides there and may meet a slope on the way.
    if (under) c.p[1] = Math.min(-0.2, Math.max(c.p[1], 0.3 - lakeRoom(c.p[0], c.p[2])));
    if (this.shake > 0) this.shake--;
    const q = this.shake ? (this.shake & 1 ? 5 : -5) : 0;
    cam.x = Math.round(c.p[0] * M) + q; cam.y = -Math.round(c.p[1] * M); cam.z = Math.round(c.p[2] * M) - q;
    cam.look(c.t[0] * M, -c.t[1] * M, c.t[2] * M);
    // Zooming changes the distance to the projection plane, a single GTE register.
    this.g.gte.H = Math.round(c.z);
  }

  // --- Drawing ---------------------------------------------------------------------------
  line(a, b, sag, c0, c1 = c0, o = {}) {
    const n = 7; let p = a;
    for (let i = 1; i <= n; i++) { const t = i / n, q = [a[0] + (b[0] - a[0]) * t | 0, a[1] + (b[1] - a[1]) * t + sag * 4 * t * (1 - t) | 0, a[2] + (b[2] - a[2]) * t | 0]; this.g.line3(p, q, c0, { c1, semi: 1, ...o }); p = q; }
  }

  draw() {
    const { g, sc, sim: s, angler: m } = this, F = s.fight, w = s.weather();
    let e = envAt(s.hour, w.cloud, s.day);
    this.camera();
    if (this.isUnder) e = envUnder(e, -sc.cam.y / M);
    if (s.mode === 'caught') {                    // a flash on the camera: the first light comes from the lens
      const dx = sc.cam.x - s.x * M, dz = sc.cam.z - s.z * M, d = Math.hypot(dx, dz) || 1, k = s.timer > 0.62 && s.timer < 0.8 ? 1.5 : 1;
      e.dirs.splice(0, 3, dx / d * 3700 | 0, -1700, dz / d * 3700 | 0); for (let i = 0; i < 3; i++) e.cols[i] = (70 + e.cols[i] * 0.55) * k;
    }
    // Reeds step aside between the lens and whatever the player is looking at.
    sc.boat = Object.assign(this.hull || (this.hull = {}), s.boat, { rowing: s.mode === 'row', surge: s.mode === 'row' ? clamp(Math.round((s.boat.v - (this.lastV || 0)) * 160), -70, 70) : 0 }); this.lastV = s.boat.v;
    if (s.mode === 'row') m.oars = [1, -1].map((k) => { const [q, up, side] = oar(s.boat, -k).hand, [x, z] = inBoat(s.boat, q, side); return [x * M, 14 + sc.bob - up * M, z * M]; });
    sc.clearing = s.mode === 'walk' || s.mode === 'sit' ? null : s.mode === 'row' ? [sc.cam.x, sc.cam.z, s.x * M, s.z * M, s.x * M, s.z * M] : [sc.cam.x, sc.cam.z, s.mode === 'caught' ? s.x * M : s.lx * M, s.mode === 'caught' ? s.z * M : s.lz * M, s.x * M, s.z * M];
    sc.setEnv(e, this.force || s.mode === 'sit'); this.force = false; sc.aside = s.haul && s.haul.part !== 'rope' ? Math.min(1, (sc.aside || 0) + 0.12) : s.haul ? Math.max(0, (sc.aside || 0) - 0.12) : 0; sc.tug = s.haul && left(s.haul) ? (s.haul.part !== 'rope' ? 0.2 : s.haul.st === 'tug' ? 1 : s.haul.st === 'warn' ? 0.45 : 0.08) : 0; sc.trap = s.trap ? (s.haul ? s.haul.k : 0) : s.mode === 'caught' ? -2 : -1;      // -2: out of the picture, behind the catch
    g.gte.setMatrix(sc.cam.view);
    const inWater = s.mode === 'water' || s.mode === 'bite';
    if (this.isUnder) {
      sc.underwater();
      for (const f of s.fish) this.fish(f);
      const lx = s.lx * M | 0, lz = s.lz * M | 0, ly = s.ly * M | 0;
      if (F) this.fish(F.f);
      else {
        const yaw = Math.round((Math.atan2(s.x - s.lx, s.z - s.lz) * 2048) / Math.PI), wob = rsin(s.ticks * 420) * Math.min(1, s.lv) / 4096;
        drawLure(sc, s.L.id, lx, ly, lz, yaw + (wob * 260 | 0), { roll: s.L.id === 'spinner' ? (s.ticks * 700 * Math.min(1, s.lv * 2)) | 0 : (wob * 500) | 0, pitch: s.falling ? -300 : 0, s: 5600 });
      }
      g.gte.setMatrix(sc.cam.view);
      const up = [s.x * M | 0, 0, s.z * M | 0], k = 0.32; this.g.line3([lx, ly, lz], [lx + (up[0] - lx) * k | 0, Math.min(0, ly - 260), lz + (up[2] - lz) * k | 0], rgb(90, 110, 100), { semi: 2 });
      sc.wobble(3);
    } else {
      sc.outdoor({ rain: w.rain });
      g.gte.setMatrix(sc.cam.view);
      if (!s.aboard) sc.flatQuad(TEX.shadow, m.x, m.y - 3, m.z, 44, rgb(70, 70, 70), OT.WORLD, { semi: 3, bias: -2, noFog: true });
      m.draw(sc, { wade: s.mode === 'sink' });
      g.gte.setMatrix(sc.cam.view);
      const tip = m.rodTip, lc = rgb(150, 156, 160);
      if (s.mode === 'ready' || s.mode === 'charge' || s.mode === 'walk' || (s.mode === 'cast' && s.timer <= 0.2)) {
        const y = tip[1] + 40; g.line3(tip, [tip[0], y, tip[2]], lc, { semi: 1 }); drawLure(sc, s.L.id, tip[0], y + 6, tip[2], m.yaw + 1024, { pitch: 1024 });
      } else if (s.mode === 'cast' || inWater || F) {
        const under = !!F || inWater, jy = F && F.st === 'jump' ? -F.jumpY * M : 0, up = s.mode === 'land' ? this.lifted(F.f) : null;
        const b = up || [s.lx * M | 0, under ? jy | 0 : s.ly * M | 0, s.lz * M | 0], sag = F ? Math.max(0, 40 - F.T) * 2 : inWater ? 70 - Math.min(60, s.lv * 60) : -30;
        this.line(tip, b, sag, lc, rgb(100, 106, 110));
        if (s.mode === 'cast') drawLure(sc, s.L.id, b[0], b[1], b[2], m.yaw, { s: 7000 });
        if (inWater && s.L.id === 'worm') this.float(b);
        else if (inWater && (s.ticks % 22) === 0 && s.ly < 0.5) this.ring(s.lx, s.lz, 18);
      }
      if (F) {
        const f = F.f, fx = f.x * M | 0, fz = f.z * M | 0;
        if (s.mode === 'land') { const u = this.lifted(f), len = fishUnits(f.sp.id, f.kg, 1.35); drawFish(sc, f.sp.id, u[0], u[1] + (len * 0.42 | 0), u[2], f.yaw, len, { ph: s.ticks * 520, amp: 210, pitch: -860 }); if (s.ticks % 2 === 0) this.fx.push({ k: 'drop', x: u[0] / M, z: u[2] / M, y: -u[1] / M - len / M * 0.4, vx: 0, vz: 0, vy: 0.2, t: 0, life: 16 }); } else if (F.st === 'jump') drawFish(sc, f.sp.id, fx, -F.jumpY * M | 0, fz, f.yaw, fishUnits(f.sp.id, f.kg, 1.6), { ph: f.ph * 2, amp: 260, pitch: Math.round((F.t / 0.85 - 0.5) * 1500), roll: (rsin(s.ticks * 260) >> 4), noFog: false });
        else { sc.flatQuad(TEX.shadow, fx, -2, fz, fishUnits(f.sp.id, f.kg, 0.7), rgb(56, 56, 56), OT.WATER, { semi: 3, rx: 26, ry: f.yaw, shift: 11, noFog: true }); if (s.ticks % 9 === 0) this.ring(f.x, f.z, F.st === 'run' ? 60 : 30); }
      } else for (const f of s.fish) if (f.st === 'follow' && this.sc.depthOf(f.x * M | 0, f.z * M | 0) < 14 * M) sc.flatQuad(TEX.shadow, f.x * M | 0, -2, f.z * M | 0, fishUnits(f.sp.id, f.kg, 0.6), rgb(40, 40, 40), OT.WATER, { semi: 3, rx: 18, ry: f.yaw, shift: 11, noFog: true });
      if (s.haul) this.eels(s.haul);
      if (s.mode === 'caught' && s.caught) this.held();
      this.effects(s);
    }
    if (s.mode === 'bite') { g.gte.setMatrix(sc.cam.view); if (g.gte.point(s.lx * M | 0, this.isUnder ? s.ly * M | 0 : -8, s.lz * M | 0)) this.biteAt = [clamp(g.gte.x, 80, 240), clamp(g.gte.y, 100, 150)]; }
    // Darkness over the way to the shore.
    const dark = s.mode === 'sink' ? clamp((s.timer - SINKS + 0.7) / 0.6, 0, 1) : (this.dark = Math.max(0, this.dark - 0.05)); if (dark > 0) this.ui.fade(dark);
    if (s.mode !== 'sink') this.hud(e);
    if (this.burst) this.hit(this.burst);
  }

  // Out of the water on the line, over the shore and into her hands: where the hook is.
  lifted(f) {
    const s = this.sim, k = clamp(s.timer / 0.85, 0, 1), e = k * k * (3 - 2 * k), x = f.x + (s.x + sx(s.yaw) * 0.55 - f.x) * e, z = f.z + (s.z + cx(s.yaw) * 0.55 - f.z) * e, long = fishUnits(f.sp.id, f.kg, 1.35) / M;
    const y = Math.max((s.floor + 1.35) * e, W.ground(x, z) + long * 0.9 * Math.min(1, k * 4), Math.sin(k * Math.PI) * 0.8);
    return [x * M | 0, -y * M | 0, z * M | 0];
  }

  // The rope and what is on it, and the eel she is holding, or was.
  eels(H) {
    const g = this.g, sc = this.sc, s = this.sim, T = sc.trapAt(H.k), n = left(H), wild = H.part === 'rope' ? (H.st === 'tug' ? 1 : H.st === 'warn' ? 0.6 : 0.25) : 0.2;
    if (H.k > 0.3) for (let i = H.part === 'rope' ? 0 : 1; i < Math.min(3, n); i++) drawFish(sc, 'eel', T.x + (i ? (i * 2 - 3) * 14 : 0), T.y + 14 - i * 7, T.z, T.ry + 1024 + i * 260 + (rsin(s.ticks * (300 + i * 70)) >> 4), fishUnits('eel', H.kgs[H.at + i], 0.9), { ph: s.ticks * (260 + wild * 260) + i * 1300, amp: 120 + wild * 160, fat: 1.6, noFog: true });
    if (H.part === 'rope') {
      const R = this.rope, c = rgb(150, 122, 76), d = rgb(92, 72, 44), at = (l, side = 0) => R.from.map((v, i) => v + R.dir[i] * l + (i === 1 ? side : 0)), end = Math.hypot(...R.to.map((v, i) => v - R.from[i])), m = this.angler; g.gte.setMatrix(sc.cam.view);
      // From the hand nearest to her to the trap, three strands wide, and the wet end down to her boots.
      let a = at(14); for (let i = 1; i <= 6; i++) { const l = 14 + ((end - 14) * i) / 6, b = at(l, i < 6 ? R.shake * Math.sin(i * 1.7) * 1.6 + (H.st === 'slack' || !H.pull ? Math.sin((i / 6) * Math.PI) * 14 : 0) : 0); for (const k of [-1, 0, 1]) g.line3([a[0], a[1] + k, a[2]].map(Math.round), [b[0], b[1] + k, b[2]].map(Math.round), k ? d : c, { sec: OT.WORLD, bias: -2 }); a = b; }
      const h = at(14), f = [h[0] - sx(m.yaw) * 14, m.y - 4, h[2] - cx(m.yaw) * 14]; for (const k of [0, 1]) g.line3([h[0] + k, h[1], h[2]].map(Math.round), [f[0] + k, f[1], f[2]].map(Math.round), k ? d : c, { sec: OT.WORLD, bias: -2 });
      const coil = 10 + H.k * 26; for (let i = 0; i < 8; i++) { const p = (q) => [f[0] + ((rcos(q * 512) * coil) >> 12), f[1], f[2] + ((rsin(q * 512) * coil) >> 12)].map(Math.round); g.line3(p(i), p(i + 1), i & 1 ? c : d, { sec: OT.WORLD, bias: -2 }); }
      return;
    }
    const q = this.wet, e = sc.env, back = e.back; if (!q) return; e.back = [104, 104, 100];
    drawFish(sc, 'eel', q.x | 0, q.y | 0, q.z | 0, q.yaw & 4095, fishUnits('eel', q.kg, q.flat ? 0.95 : 0.86), { ph: s.ticks * 420, amp: q.amp | 0, pitch: q.pitch & 4095, roll: q.flat ? 900 : 0, fat: q.flat ? 1.9 : 1.7, bias: -4, noFog: true }); e.back = back;
    if (q.flat && s.haul.grab.fall <= 0) { g.gte.setMatrix(sc.cam.view); if (g.gte.point(q.x | 0, q.y | 0, q.z | 0)) this.biteAt = [clamp(g.gte.x, 80, 240), clamp(g.gte.y, 100, 150)]; }
  }

  fish(f) {
    const st = f.st, amp = st === 'strike' || st === 'hooked' ? 170 : 60 + f.v * 60;
    drawFish(this.sc, f.sp.id, f.x * M | 0, f.y * M | 0, f.z * M | 0, f.yaw, fishUnits(f.sp.id, f.kg, 1.45), { ph: f.ph, amp, curl: -(f.bend || 0) * 0.3 });
  }

  float(b) {
    const g = this.g, s = this.sim, dip = s.bite ? s.bite.dip : 0, y = 6 + ((rsin(s.ticks * 130) * 4) >> 12) + (dip * 34 | 0);
    if (dip > 0.9 && s.bite.open) { if (s.ticks % 5 === 0) this.ring(s.lx, s.lz, 34); return; }
    const a = [b[0], y, b[2]];
    for (const dx of [0, 2]) { g.line3([a[0] + dx, y, a[2]], [a[0] + dx, y - 14, a[2]], rgb(214, 206, 190), { sec: OT.WORLD }); g.line3([a[0] + dx, y - 14, a[2]], [a[0] + dx, y - 26, a[2]], rgb(220, 40, 26), { sec: OT.WORLD }); }
    g.line3([a[0] + 1, y - 26, a[2]], [a[0] + 1, y - 36, a[2]], rgb(240, 180, 40), { sec: OT.WORLD });
  }

  held() {                                        // the fish across her hands, still arguing
    const g = this.g, s = this.sim, m = this.angler, c = s.caught, eel = c.id === 'eel', L = fishUnits(c.id, c.kg, eel ? 0.86 : 1.25), a = m.hand, b = m.handL;
    const e = this.sc.env, back = e.back; e.back = [118, 118, 112];                 // she holds it up to the flash
    const flap = eel ? 230 : s.timer < 1.6 ? 120 : 36, x = (a[0] + b[0]) >> 1, y = ((a[1] + b[1]) >> 1) - 8, z = (a[2] + b[2]) >> 1;
    drawFish(this.sc, c.id, x + sx(m.yaw) * 8 | 0, y, z + cx(m.yaw) * 8 | 0, m.yaw + 1024, L, { ph: s.ticks * (eel ? 110 : 260), amp: flap, fat: eel ? 1.6 : 1, bias: -3, noFog: true }); e.back = back;
    // Where its nose and tail are on the screen, for the glints.
    g.gte.setMatrix(this.sc.cam.view); const end = (k) => (g.gte.point(x + (cx(m.yaw) * k * L / 2) | 0, y, z - (sx(m.yaw) * k * L / 2) | 0) ? [g.gte.x, g.gte.y] : null), n0 = end(-1), n1 = end(1);
    this.catchAt = n0 && n1 ? [...n0, ...n1] : null;
  }

  effects(s) {
    const g = this.g, sc = this.sc;
    for (const r of s.rings) {
      const k = r.t / 2.2, v = Math.round(110 * (1 - k));
      if (sc.depthOf(r.x * M | 0, r.z * M | 0) > 40 * M) continue;
      sc.flatQuad(TEX.ring, r.x * M | 0, -3, r.z * M | 0, 20 + k * 150 | 0, rgb(v, v, v), OT.WATER, { semi: 2, shift: 11, noFog: true });
      if (r.jump && r.t < 0.7) { const j = r.t / 0.7; drawFish(sc, 'roach', r.x * M | 0, -Math.sin(j * Math.PI) * 46 | 0, r.z * M | 0, (r.x * 900) & 4095, 44, { ph: r.t * 9000 | 0, amp: 200, pitch: Math.round((0.5 - j) * -1300) }); if (r.t < 0.04) this.snd.fx('plop', { vol: 0.12, pitch: 1.3 }); }
    }
    g.gte.setMatrix(sc.cam.view);
    for (const f of this.fx) {
      const k = f.t / f.life;
      if (f.k === 'eel') {                         // off she goes: at the surface first, then only a shadow
        const d = f.t / 30 * 1.1, a = f.yaw + (rsin(f.t * 60) >> 5), x = (f.x + sx(f.yaw) * d) * M | 0, z = (f.z + cx(f.yaw) * d) * M | 0, L = fishUnits('eel', f.kg, 1.1), v = Math.round(90 * Math.min(1, (1 - k) * 2));
        if (f.t < 95) drawFish(sc, 'eel', x, -4, z, a, L, { ph: f.t * 330, amp: 230, fat: 1.7, roll: sx(f.yaw - sc.cam.yaw) < 0 ? -620 : 620, noFog: true }); else sc.flatQuad(TEX.shadow, x, -2, z, L >> 1, rgb(v, v, v), OT.WATER, { semi: 3, rx: 16, ry: a, shift: 11, noFog: true });
        if (f.t % 12 === 0 && f.t < 110) this.ring(x / M, z / M, 44);
        g.gte.setMatrix(sc.cam.view); continue;
      }
      if (f.k === 'ring') { const v = Math.round(130 * (1 - k)); sc.flatQuad(TEX.ring, f.x * M | 0, -3, f.z * M | 0, 12 + k * f.s | 0, rgb(v, v, v), OT.WATER, { semi: 2, shift: 11, noFog: true }); g.gte.setMatrix(sc.cam.view); } else if (f.k === 'crown') { const v = Math.round(140 * (1 - k)); g.billboard(TEX.splash, f.x * M | 0, 6, f.z * M | 0, f.s * (0.7 + k * 0.6) | 0, f.s * Math.sin(Math.min(1, k * 1.6) * 2.6) * 1.3 | 0, { semi: 2, color: rgb(v, v, v), noFog: true, bias: -4 }); } else {
        const t = f.t / 30, y = -(f.vy * t - 4.9 * t * t) * M | 0;
        if (y < 0 && g.gte.point((f.x + f.vx * t) * M | 0, y, (f.z + f.vz * t) * M | 0)) { const S = g.gte.z < 700 ? 2 : 1; g.tile(g.gte.x, g.gte.y, S, S, rgb(200, 214, 224), { sec: OT.WORLD, z: g.gte.z >> 4 }); }
      }
    }
  }

  // --- Gauges --------------------------------------------------------------------------------
  // Clock top left, tackle top right, messages above the middle, buttons at the
  // bottom. The one thing that cannot wait is in big letters.
  hud() {
    const { g, ui, sim: s } = this, F = s.fight, L = s.L, grey1 = rgb(118, 122, 126);
    if (this.game.hideHud) return;
    if (this.demo) { if ((this.game.t >> 4) & 1) ui.call('', 'DEMO', 160, 38); }
    if (s.mode === 'caught') return;
    this.clock();
    if (s.mode === 'walk' || s.mode === 'row' || s.mode === 'ready' || this.lureT > 0) this.lureBox(L);
    const btn = [];
    switch (s.mode) {
      case 'walk': if (s.waterAhead()) btn.push(['x', 'Cast']); if (s.near) btn.push(['o', s.near === 'cabin' ? 'Go in' : s.near === 'trap' ? (s.trapReady ? 'Lift the trap' : 'Eel trap') : s.near === 'keep' ? 'Keep box' : s.near === 'boat' ? 'Take the boat' : 'Sit down']); if (Math.abs(s.speed) > 0.3 && s.speed < 4) btn.push(['s', 'Run']); break;
      case 'row': {
        if (s.trip) { this.tape(s.trip); break; }
        const t = `${W.depthAt(s.x, s.z).toFixed(1)} m deep`; ui.plate(14, 190, ui.width(t) + 10, 15); ui.text(t, 18, 191, { color: grey1 });
        btn.push(['x', 'Cast']); btn.push(['o', s.near ? 'Go ashore' : 'Cross'], ['s', 'Row hard']); break;
      }
      case 'ready': btn.push(['x', 'Hold to cast'], [['left', 'right'], 'Aim'], ['o', 'Back']); break;
      case 'charge': {
        const x = 90, y = 200; ui.gauge(x, y, 140, 9, s.power, rgb(60, 150, 90), s.power > 0.93 ? rgb(255, 240, 150) : rgb(230, 170, 60)); g.tile(x + 130, y - 4, 2, 17, rgb(250, 240, 200), { z: 3 }); break;
      }
      case 'water': {
        const d = Math.hypot(s.x - s.lx, s.z - s.lz), worm = L.id === 'worm', t = worm ? '' : `${s.ly.toFixed(1)} m deep`, u = `${d.toFixed(0)} m out`;
        ui.plate(14, worm ? 190 : 177, Math.max(ui.width(t), ui.width(u)) + 10, worm ? 15 : 28);
        if (t) ui.text(t, 18, 178, { color: grey1 }); ui.text(u, 18, 191, { color: grey1 });
        if (worm) btn.push(['x', 'Reel in']); else btn.push(['x', 'Hold or tap to reel'], ['o', 'Twitch'], ['t', 'View']);
        this.pace(s); this.interest(s); this.reel(); break;
      }
      case 'bite': if (s.bite.open) this.strike(s); else this.interest(s); break;
      case 'haul': if (s.haul.part === 'grab') { if (s.haul.grab.fall <= 0) this.strike(s, s.haul.grab, BEST, NEAR); } else this.haulHud(s.haul); if (s.haul.part === 'rope') btn.push(['o', 'Back']); break;
      case 'fight': this.fightHud(F); this.reel(); break;
      default:
    }
    if (!this.demo && !(this.lureT > 0) && (s.mode === 'charge' || s.mode === 'cast' || s.mode === 'water' || (s.mode === 'bite' && !s.bite.open))) ui.prompts([['s', 'Cancel cast']], 299, 16, 2);
    if (btn.length && !this.demo) ui.prompts(btn, 160, this.game.meter ? 192 : 211);
    if ((s.mode === 'bite' && s.bite.open) || (F && this.jumping(F)) || (s.haul && s.haul.part === 'grab' && s.haul.grab.fall <= 0)) return;                   // nothing else to read now
    const top = s.mode === 'row' ? 105 : s.mode === 'walk' ? 92 : 62;                        // on foot the plate with the goals is above it
    if (this.toastT > 0) ui.note(this.toast, top, { color: this.toastT < 8 ? COL.dim : COL.text });
    else if (this.lureT > 0) ui.note(L.note, top); else if (this.hintKey && this.hintT > 20 && !s.flags['h_' + this.hintKey] && HINTS[this.hintKey] && !this.demo) ui.note(HINTS[this.hintKey], top, { color: rgb(140, 126, 86) });
  }

  // Day and hour, and while walking the page to go for next.
  clock() {
    const { ui, sim: s } = this, w = s.weather(), sky = w.rain > 0.05 ? 'Rain' : w.cloud > 0.4 ? 'Overcast' : '', a = `Day ${s.day}  ${clock(s.hour)}${sky ? '  ' + sky : ''}`, n = (s.mode === 'walk' || s.mode === 'row') && !this.demo ? goal(s) : null;
    // Afloat it also shows how full the boat is.
    const more = n && others(s), l = n ? [a, ...n, ...(more ? [more] : [])] : [a], leak = s.leaking && !this.demo, h = l.length * 13 + 4 + (more ? 1 : 0); ui.plate(14, 13, Math.max(leak ? 106 : 0, ...l.map((t) => ui.richWidth(t))) + 10, h + (leak ? 12 : 0));
    l.forEach((t, i) => ui.rich(t, 18, 15 + i * 13, { color: i === 1 ? COL.gold : i ? rgb(118, 122, 126) : COL.text }));
    if (!leak) return;
    const v = s.boat.leak, y = 12 + h, k = v >= WARN[1] ? 2 : v >= WARN[0] ? 1 : 0, on = k < 2 || s.ticks & 8;
    ui.text('Leak', 18, y, { color: [rgb(118, 122, 126), COL.gold, COL.hot][k] }); ui.gauge(46, y + 4, 76, 5, v, [rgb(50, 80, 120), rgb(150, 100, 40), rgb(150, 40, 24)][k], on ? [rgb(110, 160, 200), rgb(230, 180, 80), rgb(255, 90, 60)][k] : rgb(120, 40, 26));
  }

  // The tackle on the line, between the two buttons that change it.
  lureBox(L) {
    const { g, ui, sim: s } = this, uv = { spinner: [0, 0], spoon: [0, 16], plug: [0, 32], jig: [0, 48], worm: [32, 0], red: [32, 16] }[L.id];
    if (this.lureT > 0) this.lureT--;
    const a = ui.buttonWidth('L1'), b = ui.buttonWidth('R1'), name = `${L.name} ×${s.stock[L.id]}`, w = Math.max(a + b + 42, ui.width(name)), x = 302 - w, m = x + (w >> 1);
    ui.plate(x - 5, 13, w + 9, 33);
    ui.button('L1', m - 19 - a, 17); ui.button('R1', m + 19, 17);
    if (L.id === 'worm') g.tile(m - 6, 21, 12, 5, rgb(196, 112, 96), { z: 4 }); else g.sprite(TEX.lures, m - 16, 15, { u: uv[0], v: uv[1], w: 32, h: 16, z: 4 });
    ui.text(name, 302, 32, { align: 2, color: COL.gold });
  }

  // Fast forward: two arrows, where she is going, and the noise a tape has when it runs.
  tape(T) {
    const { g, ui, sim: s } = this, n = (i) => (Math.imul(s.ticks * 3 + i * 7 + 1, 2654435761) >>> 8) & 255, t = `To ${T.to.name}`, w = ui.width(t) + 44, x = 160 - (w >> 1);
    for (let i = 0; i < 5; i++) { const y = (n(i) + s.ticks * 11) % 240, v = 26 + (n(i + 9) >> 3); g.tile(0, y, 320, 1 + (n(i + 5) & 3), rgb(v, v, v), { semi: 2, z: 7 }); g.tile(n(i + 2), y, 20 + (n(i + 3) >> 2), 1, rgb(150, 150, 150), { semi: 2, z: 7 }); }
    ui.plate(x, 206, w, 18); if ((s.ticks >> 2) % 3) for (const k of [0, 11]) g.tri(x + 8 + k, 209, x + 8 + k, 221, x + 18 + k, 215, rgb(230, 190, 90), { z: 3 }); ui.text(t, x + 36, 208);
  }

  // Her reel, always in the same place: under water it is all there is to see of her.
  reel() { const { ui } = this; ui.plate(14, 137, 50, 39); ui.reel(39, 156, this.angler.crank, this.wind, this.out > 0.15); }

  pace(s) {                                       // how fast the lure is moving, as five pips
    if (s.L.id === 'worm') return;
    const n = Math.round(clamp(s.pace / REEL, 0, 1) * 5), { g, ui } = this;
    ui.plate(256, 177, 50, 28); ui.text('Pace', 302, 178, { align: 2, color: rgb(118, 122, 126) });
    for (let i = 0; i < 5; i++) g.tile(262 + i * 8, 199 - i, 6, 3 + i, i < n ? rgb(210, 170, 80) : rgb(70, 78, 88), { z: 5 });
    // With a fish behind the lure, a green line marks the pace it wants.
    const f = s.fish.find((q) => q.st === 'follow'); if (f) { const [a, b] = f.sp.band.map((v) => clamp(v / REEL, 0, 1) * 40), l = 261 + Math.round(a); ui.g.tile(l, 203, Math.max(6, Math.round(b - a)), 2, rgb(120, 220, 90), { z: 4 }); }
  }

  // What to do now, and how close the fish is to biting. A worm only has to lie
  // still, so there it says to wait, also before a fish comes and while it nibbles.
  interest(s) {
    const { g, ui } = this, x = 110, y = 189, worm = s.L.id === 'worm', nibble = s.mode === 'bite';
    let f = nibble ? s.bite.f : null; if (!nibble) for (const q of s.fish) if (q.st === 'follow' && (!f || q.i > f.i)) f = q;
    if (!f) { this.whyT = 0; if (worm && !s.reeling && !(s.pace > 0.2)) { const t = 'Wait for a fish', w = ui.width(t) + 16; ui.plate(160 - (w >> 1), 190, w, 15); ui.text(t, 160, 191, { align: 1 }); } return; }
    if (f !== this.whyF) { this.whyF = f; this.whyT = 0; }           // a new fish has not judged the lure yet
    this.whyT = f.good || nibble ? 0 : this.whyT + 1;
    const good = this.whyT < 8 || !f.why, tip = good && !nibble && f.tip, t = nibble ? 'Nibbling, wait' : advice(s.L.id, tip || (good ? '' : f.why)), w = Math.max(116, ui.richWidth(t) + 12), gold = tip || nibble;
    ui.plate(160 - (w >> 1), y - 16, w, 32);
    ui.rich(t, 160, y - 15, { align: 1, color: gold ? COL.gold : good ? COL.green : COL.hot });
    ui.gauge(x, y, 100, 7, nibble ? 1 : clamp(f.i, 0, 1), gold ? rgb(120, 90, 40) : good ? rgb(50, 120, 80) : rgb(110, 60, 40), gold ? rgb(230, 180, 80) : good ? rgb(150, 210, 100) : rgb(200, 110, 60));
    if (nibble) return;
    const k = this.game.t >> 2 & 1; for (let i = 0; i < 3; i++) g.tile(good ? x + 104 + k + i : x - 5 - k - i, y + i, 1, 7 - i * 2, good ? rgb(150, 210, 100) : rgb(200, 110, 60), { z: 4 });
  }

  // A bite: a ring closes on the fish. Where it meets the gold one is the moment to
  // strike; the gold is exactly as wide as that moment is long.
  strike(s, b = s.bite, PERFECT = P0, GOOD = G0) {
    const { g, ui } = this, [x, y] = this.biteAt, left = b.meet - b.t, on = (s.ticks >> 1) & 1, now = Math.abs(left) <= GOOD, best = Math.abs(left) <= PERFECT, late = left < -PERFECT;
    const far = 60 / b.meet, near = 22 / (b.window - b.meet), r = left > 0 ? R0 + left * far : Math.max(3, R0 + left * near);
    if (b.t < 0.14) { const v = (0.14 - b.t) * 600 | 0; g.tile(0, 0, 320, 240, rgb(v, v, v), { semi: 2, z: 9 }); }             // one flash, behind the rings
    const glow = best ? rgb(170, 130, 30) : now ? rgb(110, 72, 14) : rgb(50, 32, 8);
    for (const [X, Y, W2, H2] of [[0, 0, 320, 6], [0, 234, 320, 6], [0, 6, 6, 228], [314, 6, 6, 228]]) g.tile(X, Y, W2, H2, glow, { semi: 2, z: 8 });
    ui.ring(x, y, R0 - Math.max(2, PERFECT * near), R0 + PERFECT * far, best && on ? rgb(255, 250, 220) : late ? rgb(120, 84, 40) : rgb(240, 180, 50), 12);
    ui.ring(x, y, r - 1.5, r + 1.5, best ? rgb(255, 255, 255) : late ? rgb(240, 80, 50) : rgb(200, 226, 240), 11);
    const word = best ? 'Now!' : late ? 'Quick!' : 'Ready...', w = ui.bigWidth('o'), W1 = w + 102, col = best ? rgb(255, 240, 170) : late ? COL.hot : COL.gold, l = 160 - (W1 >> 1); ui.plate(l, 32, W1, 34); ui.bigButton('o', l + 8, 35 + (best ? on * 2 : 0), 3); ui.text(word, l + w + 20, 38, { big: true, color: col, z: 3 });
    if (!this.demo) ui.note('Press {o} when the rings meet', 214, { color: COL.text });
  }

  // The trap: what to do now, and one bar. On the rope it is how far up the trap is. With an eel
  // in her hands it is her grip, with the part in green that this eel wants at the moment.
  haulHud(H) {
    const { g, ui } = this, x = 90, y = 193, W1 = 140, G = H.grip, rope = H.part === 'rope', grey1 = rgb(118, 122, 126);
    const [t, c] = rope ? (H.st === 'warn' ? ['It pulls! Let go!', COL.hot] : H.st === 'tug' ? (H.slid ? ['It takes the rope! Let go!', COL.hot] : ['Good, wait...', COL.green]) : H.st === 'slack' ? ['Now! Press {x}', COL.gold] : ['Hold {x} to haul', H.pull ? COL.green : COL.text])
      : G.say > 0 ? ['Too tight, let go', COL.hot] : G.say < 0 ? ['Too loose, hold {x}', COL.hot] : ['Good, keep it there', COL.green], w = Math.max(ui.richWidth(t) + 16, W1 + 12);
    ui.plate(160 - (w >> 1), y - 21, w, 33); ui.rich(t, 160, y - 19, { align: 1, color: c });
    if (rope) { const hot = c === COL.hot; ui.gauge(x, y, W1, 7, H.k, hot ? rgb(120, 50, 30) : rgb(90, 80, 56), hot ? rgb(230, 100, 60) : rgb(206, 170, 96)); return; }
    const at = (v) => Math.round(W1 * clamp(v, 0, 1)), a = at(G.c - BAND), b = at(G.c + BAND), v = at(G.v);
    ui.gauge(x, y, W1, 7, 0, 0, 0); g.grad(x + a, y, b - a, 7, rgb(40, 110, 60), rgb(40, 110, 60), rgb(110, 200, 90), rgb(110, 200, 90), { z: 5 }); g.tile(x + v - 2, y - 4, 5, 15, rgb(20, 22, 28), { z: 4 }); g.tile(x + v - 1, y - 3, 3, 13, G.say ? rgb(255, 110, 70) : rgb(255, 250, 220), { z: 3 });
    // Which eel it is, and how close it is to giving up.
    const n = H.kgs.length, l = n > 1 ? `Eel ${H.at + 1} of ${n}` : 'The eel', W2 = Math.max(ui.width(l), 48) + 5; ui.plate(302 - W2, 177, W2 + 4, 28); ui.text(l, 302, 178, { align: 2, color: grey1 });
    for (let i = 0; i < 5; i++) g.tile(302 - 48 + i * 10, 195, 8, 5, i < Math.round(G.calm * 5) ? rgb(150, 210, 100) : rgb(70, 78, 88), { z: 5 });
  }

  // What came of it: rings that fly apart, and the word.
  hit(b) {
    const { g, ui } = this, k = b.t / 26, v = 1 - k, gold = b.grade === 3 ? [255, 214, 90] : b.grade === 2 ? [150, 220, 120] : [170, 150, 130], c = (m) => rgb(gold[0] * m | 0, gold[1] * m | 0, gold[2] * m | 0);
    if (b.grade === 3 && b.t < 6) { const f = (6 - b.t) * 24; g.tile(0, 0, 320, 240, rgb(f, f, f * 0.7 | 0), { semi: 2, z: 7 }); }
    if (b.grade > 1) for (const [at, s] of [[0, 70], [0.12, 46]]) if (k > at) { const r = R0 + (k - at) * s * 1.6; ui.ring(b.x, b.y, r, r + 1 + 4 * v, c(v), 12); }
    if (b.grade === 3) for (let i = 0; i < 12; i++) { const a = i * 341 + 90, r = 30 + k * 90, q = r + 16 * v, p = (d, f) => Math.round((f(a) * d) / 4096); g.line(b.x + p(r, rcos), b.y + p(r, rsin), b.x + p(q, rcos), b.y + p(q, rsin), c(v), { z: 12 }); }
    const w = ui.width(b.word, true) + 20, y = 38 - Math.round(Math.max(0, 5 - b.t) * (b.grade === 3 ? 3 : 1)); ui.plate(160 - (w >> 1), y - 4, w, 26); ui.text(b.word, 160, y, { big: true, align: 1, color: b.grade === 1 ? COL.text : c(0.9), z: 3 });
  }

  // The rod has to go down before the fish is out of the water. After that it is too late to say.
  jumping(F) { return F.st === 'rise' || (F.st === 'jump' && !F.jumped); }

  // Two bars, and a word for each: how much strength the fish has left, and how
  // hard the line is pulled. The mark on the first is where the net will hold it.
  fightHud(F) {
    const { g, ui, sim: s } = this, x = 62, y = 206, W1 = 100, W2 = 160, grey1 = rgb(118, 122, 126), hot = F.T > RED, slack = F.T < SLACK, tight = F.T > TIGHT, tired = F.S < TIRED, at = (v) => Math.round(W2 * v / 100), mark = Math.round(W1 * TIRED);
    ui.plate(28, y - 22, 266, 36);
    ui.text('Fish', x - 6, y - 18, { align: 2, color: grey1 });
    ui.gauge(x, y - 14, W1, 5, F.S, tired ? rgb(50, 120, 80) : rgb(120, 70, 50), tired ? rgb(150, 210, 100) : rgb(210, 120, 80)); g.tile(x + mark, y - 17, 1, 11, rgb(150, 210, 100), { z: 3 });
    ui.text(tired ? 'Tired' : F.S < 0.75 ? 'Tiring' : 'Strong', x + W1 + 8, y - 18, { color: tired ? COL.green : COL.text }); ui.text(`${F.d.toFixed(0)} m`, 288, y - 18, { align: 2, color: grey1 });
    // Blue end: too slack. Red end: about to snap. Anything between is fine.
    const c0 = slack ? rgb(70, 90, 130) : rgb(60, 140, 90), c1 = hot ? rgb(255, 60 + (s.ticks & 2) * 50, 40) : tight ? rgb(230, 170, 50) : rgb(130, 200, 90);
    ui.text('Line', x - 6, y - 2, { align: 2, color: grey1 });
    ui.gauge(x, y, W2, 9, Math.min(1, F.T / 100), c0, c1, { zones: [[0, at(SLACK), rgb(28, 44, 84)], [at(RED), W2, rgb(104, 26, 20)]] }); g.tile(x + at(RED), y - 2, 1, 13, rgb(255, 90, 60), { z: 3 }); g.tile(x + at(SLACK), y - 2, 1, 13, rgb(120, 140, 200), { z: 3 });
    ui.text(hot ? 'Too tight' : tight ? 'Tight' : slack ? 'Slack' : 'Good', x + W2 + 8, y - 2, { color: hot ? COL.hot : tight ? COL.gold : slack ? COL.blue : COL.green });
    if (this.demo) return;
    if (F.net) ui.call('o', 'Net it!', 160, 146);
    else if (hot) { if (s.ticks & 4) ui.call('', 'Stop reeling!', 160, 146, rgb(200, 80, 56)); } else if (slack && F.slack > 0.3) ui.call('x', 'Reel!', 160, 146, rgb(100, 140, 190));
    if (this.jumping(F)) ui.call('up', 'Lower the rod', 160, 58);
    else if (F.st === 'run') { const l = F.dir > 0, b = (s.ticks >> 2) & 1; ui.call(l ? 'left' : 'right', F.counter ? 'Hold it!' : 'Lean', l ? 64 - b * 3 : 256 + b * 3, 36, F.counter ? rgb(96, 160, 96) : COL.gold); }
  }
}

// What to do next, in short lines: which fish, where and with what, and when. Some things go before
// any fish, unless the player has chosen one.
const special = (s) => {
  if (s.trapReady) return ['The eel trap', 'Lift it at Gropahålet'];
  if (s.log.berta) return s.flags.feast ? null : ['The ålagille', 'Lay the table in the house'];
  if (s.entries >= 7 && !s.flags.red) return ['The last page', 'Look at the photo in the house'];
  return null;
};
export const hours = (n) => (n.now ? `now until ${clock(n.to)}` : `from ${clock(n.from)}`);
export function goal(s) {
  const n = nextPage(s), first = special(s); if (first && !(n && n.own)) return first; if (!n) return null;
  const w = hours(n), up = (t) => t[0].toUpperCase() + t.slice(1), wait = n.now || n.also.length || s.aboard ? '' : '. Sit on a bench.';
  return n.s.boat && !s.aboard ? [n.s.name, `${n.s.place}, take the boat`, `${up(n.s.use)}, ${w}${wait}`] : [n.s.name, `${n.s.place}, ${n.s.use}`, up(w) + wait];
}
// One button goes through all of them.
export const otherFish = (s) => cycle(s, !!special(s));
export function others(s) { const n = nextPage(s); return special(s) && !(n && n.own) ? (choices(s).length ? '{t} Cycle active quests' : '') : n && n.of > 1 ? `{t} Cycle active quests  ${n.at}/${n.of}` : ''; }

export { PAD };
