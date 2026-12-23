// The rules of the game, with nothing in here that draws or makes a sound.
// It runs in fixed steps of 1/30 s from a seed and the pad, so a run can be
// replayed, played by a bot, or played ten thousand times overnight.

import { rsin, rcos } from '../hw/gte.js';
import { Rng } from './rng.js';
import * as EEL from './eel.js';
import { SPECIES, LURES, byId, lengthOf, bodyOf, biting } from './species.js';
import { weatherAt, nightOf, catchOf } from './night.js';
import * as W from './world.js';
import { moored, row, rest, ashore, hullDist, REACH, FILLS, DRY, WARN, settle, PLACES, FAST, course, berth } from './boat.js';

export const DT = 1 / 30;
export const PAD = { SELECT: 1, START: 8, UP: 16, RIGHT: 32, DOWN: 64, LEFT: 128, L2: 256, R2: 512, L1: 1024, R1: 2048, TRI: 4096, CIR: 8192, X: 16384, SQ: 32768 };
export const HOUR = 45;                         // seconds of play per hour on the lake
export const BENCH = 40;                        // how much faster time goes by when she sits down
export const REEL = 1.4;                        // metres of line per second with the button held
export const TIRED = 0.45, SLACK = 14, TIGHT = 70, RED = 88;     // strength under which it can be netted; pull on the line, of 100
export const PERFECT = 0.1, GOOD = 0.3;           // seconds from the moment the two rings meet, for a strike
const ROUND = 8;                                // seconds of rowing to get clear of what is in the way
const LOST = 45;                                // and after which she is there anyway: only from the corner behind the net
export const SINKS = 3;                          // seconds from the last of it above the water until she stands on the shore
const WET = 0.1;                                // metres of water over the middle of a fish, at the least
const TIP = 1.2;                                // metres from the angler to the rod tip
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dist = (ax, az, bx, bz) => Math.sqrt((ax - bx) ** 2 + (az - bz) ** 2);
const angTo = (dx, dz) => Math.round((Math.atan2(dx, dz) * 2048) / Math.PI) & 4095;
const turn = (from, to) => ((to - from + 2048) & 4095) - 2048;

export class Sim {
  constructor(seed = 1, save = null) {
    this.rng = new Rng(seed);
    this.seed = seed;
    this.ticks = 0;
    this.day = 1; this.hour = 7.2;
    this.x = W.HOME - 40.5; this.z = 1.6; this.yaw = 1024; this.speed = 0;
    this.mode = 'walk';
    this.lure = 0;
    this.stock = { spinner: 3, spoon: 3, plug: 3, jig: 3, worm: 9, red: 0 };
    this.log = {};                              // species id -> { n, kg, cm, day, hour }
    this.flags = {};
    this.trap = null;                           // the eel trap in the water: { night, told }
    this.eel = null;                            // what it has caught: { n, kg, cm, day, hour }, in the keep box and let go: { box, free }
    this.catches = 0; this.casts = 0;
    if (save) Object.assign(this, JSON.parse(JSON.stringify(save)));
    if (this.eel && this.eel.box === undefined) Object.assign(this.eel, { box: this.eel.n, free: 0 });      // saved before she could let it go
    this.boat = moored(); this.aboard = false; this.trip = null; this.land = null;       // not in the save: in the morning it lies by the jetty again
    this.prev = 0; this.events = [];
    this.power = 0; this.aim = 0;
    this.lx = 0; this.lz = 0; this.ly = 0; this.lv = 0; this.pace = 0;
    this.fish = []; this.rings = [];
    this.fight = null; this.bite = null; this.caught = null;
    this.timer = 0; this.spawnIn = 0; this.known = [];
    this.want = null;                           // the fish the player has chosen to go for
    this.fishId = 0;
  }

  toSave() {
    const { day, hour, stock, log, flags, trap, eel, catches, casts, lure } = this;
    return JSON.parse(JSON.stringify({ day, hour, stock, log, flags, trap, eel, catches, casts, lure }));
  }

  emit(t, o = {}) { this.events.push({ t, ...o }); }
  get L() { return LURES[this.lure]; }

  weather() { return weatherAt(this.day, this.hour); }

  // --- One step ----------------------------------------------------------------
  step(pad, stickX = 0, stickY = 0) {
    const down = pad & ~this.prev;
    this.prev = pad;
    this.ticks++;
    const inp = {
      pad, down, x: stickX || (pad & PAD.RIGHT ? 1 : 0) - (pad & PAD.LEFT ? 1 : 0), y: stickY || (pad & PAD.UP ? 1 : 0) - (pad & PAD.DOWN ? 1 : 0),
      has: (b) => (pad & b) !== 0, hit: (b) => (down & b) !== 0,
    };
    this.hour += (DT / HOUR) * (this.mode === 'fight' || this.mode === 'bite' ? 0.4 : this.mode === 'sit' ? BENCH : 1);
    if (this.hour >= 24) { this.hour -= 24; this.day++; this.emit('midnight'); }
    this.ambient();
    if (this.aboard) this.afloat();
    this['_' + this.mode](inp);
  }

  ambient() {                                   // rings where something is feeding
    if (this.ticks % 20 === 0 && this.rings.length < 5) {
      const i = this.rng.int(64), r = W.RADIUS[i] * this.rng.range(0.45, 0.95), a = i * 64;
      const x = (rcos(a) * r) / 4096, z = (rsin(a) * r) / 4096;
      const w = this.placeWeights(x, z, null).reduce((s, v) => s + v, 0);
      if (this.rng.f() < w * 0.25) this.rings.push({ x, z, t: 0, jump: this.rng.f() < 0.14 });
    }
    for (const r of this.rings) r.t += DT;
    this.rings = this.rings.filter((r) => r.t < 2.2);
  }

  // How likely each species is to be here, now, and to look at this lure.
  placeWeights(x, z, lure) {
    const i = W.wedge(x, z), d = -W.shoreDist(x, z), dep = W.depthAt(x, z), rain = this.weather().rain;
    // Out in open water the shore she stands on counts as well, as in the book: a good cast lands past the middle.
    // From the boat there is no such shore, but then the water round the boat counts.
    const mid = lure && !this.aboard ? clamp((d - 5) / 7, 0, 1) : 0, home = mid ? W.wedge(this.x, this.z) : i;
    const off = W.offshore(x, z), out = lure && this.aboard ? Math.max(off, Math.min(W.offshore(this.x, this.z), off + 14)) : off;
    const all = SPECIES.map((s) => {
      if (s.id === 'berta' && (!this.flags.red || lure !== 'red')) return 0;
      if (lure && !s.lures[lure]) return 0;
      let w = Math.max(s.where(i, d, dep, out), mid && s.where(home, d, dep, out) * mid) * s.hour(this.hour) * (lure ? s.lures[lure] : 1);
      if (s.rain) w *= 1 + rain * (s.rain - 1);
      return w;
    });
    // Where a missing page can be filled, the fish that are in the book already keep back.
    return lure && SPECIES.some((s, k) => !this.log[s.id] && all[k] > 0.08) ? all.map((w, k) => (this.log[SPECIES[k].id] ? w * 0.2 : w)) : all;
  }

  // --- On foot -------------------------------------------------------------------
  canStand(x, z) {
    // Whoever is already inside something, after the trap was hung up to dry, can only walk out.
    const deep = W.solidAt(x, z, !this.trap); if (deep > 0 && deep >= W.solidAt(this.x, this.z, !this.trap) - 0.001) return false;
    if (W.onJetty(x, z)) return true;
    const d = W.shoreDist(x, z), i = W.wedge(x, z);
    if (d < 0.6 || W.wet(i) || d > (W.YARD(i) ? 17 : W.OPEN(i) && W.OPEN(i + 1) ? 40.5 : 7.6)) return false;      // over the dunes to the beach
    const C = W.CABIN;
    if (Math.abs(x - C.x) < C.w / 2 + 0.45 && Math.abs(z - C.z) < C.d / 2 + 0.45) return false;
    for (const t of W.TREES) if (t.r && (t.x / 128 - x) ** 2 + (t.z / 128 - z) ** 2 < 0.36) return false;
    return true;
  }

  _walk(inp) {
    this.yaw = (this.yaw + Math.round(inp.x * 46)) & 4095;
    const want = inp.y > 0.1 ? (inp.has(PAD.SQ) ? 5.2 : 2.5) * inp.y : inp.y < -0.1 ? 1.3 * inp.y : 0;
    this.speed += (want - this.speed) * 0.3;
    if (Math.abs(this.speed) > 0.05) {
      const s = this.speed * DT, dx = (rsin(this.yaw) * s) / 4096, dz = (rcos(this.yaw) * s) / 4096;
      if (this.canStand(this.x + dx, this.z + dz)) { this.x += dx; this.z += dz; }
      else if (this.canStand(this.x + dx, this.z)) this.x += dx;
      else if (this.canStand(this.x, this.z + dz)) this.z += dz;
      else this.speed *= 0.4;
    }
    this.near = this.spot();
    if (inp.hit(PAD.R1)) this.nextLure(1);
    if (inp.hit(PAD.L1)) this.nextLure(-1);
    if (inp.hit(PAD.CIR) && this.near) {
      if (this.near === 'cabin') this.emit('enter');
      else if (this.near === 'boat') { this.speed = 0; this.emit('boat'); }
      else if (this.near === 'trap') this.atTrap();
      else if (this.near === 'keep') { this.speed = 0; this.yaw = angTo(W.KEEP.x - this.x, W.KEEP.z - this.z); this.emit('keep'); }
      else this.sit();
      return;
    }
    if (inp.hit(PAD.X)) {
      if (!this.waterAhead()) { this.emit('nowater', { shallow: this.shallowAhead(), far: this.waterAhead([8, 12, 16]) }); return; }
      if (this.stock[this.L.id] <= 0) { this.emit('nolure'); return; }
      this.mode = 'ready'; this.held = false; this.aim = 0; this.speed = 0; this.timer = 0; this.emit('ready');
    }
  }

  spot() {
    const D = W.CABIN.door;
    if (dist(this.x, this.z, D[0] + 0.9, D[1]) < 1.7) return 'cabin';
    if (this.bench()) return 'bench';
    // At the water's edge two of these can be within reach: the nearest it is.
    const near = [['trap', dist(this.x, this.z, W.TRAP.x, W.TRAP.z), 2], ['boat', hullDist(this.boat, this.x, this.z) - 0.7, REACH - 0.7]];      // from its side
    if (this.eel && this.eel.box > 0) near.push(['keep', dist(this.x, this.z, W.KEEP.x, W.KEEP.z), 1.9]);
    const [first] = near.filter((q) => q[1] < q[2]).sort((a, b) => a[1] - b[1]);
    return first ? first[0] : null;
  }
  bench() { return W.BENCHES.find((b) => dist(this.x, this.z, b.x, b.z) < 1.5); }
  // The river and the outlet are water too, but far too shallow to fish.
  shallows(x, z) { return W.shoreDist(x, z) > -0.4 && W.wet(W.wedge(x, z)); }
  shallowAhead() { return [3, 5, 8, 12].some((r) => this.shallows(this.x + (rsin(this.yaw) * r) / 4096, this.z + (rcos(this.yaw) * r) / 4096)); }
  // Open water in front of her, and near enough to bring a fish ashore from it?
  waterAhead(reach = [4, 5.5, 7]) {
    for (const r of reach) if (W.shoreDist(this.x + (rsin(this.yaw) * r) / 4096, this.z + (rcos(this.yaw) * r) / 4096) < -0.8) return true;
    return false;
  }
  nextLure(d) {
    const n = LURES.length;
    for (let k = 1; k <= n; k++) {
      const i = (this.lure + d * k + n * k) % n;
      if (this.stock[LURES[i].id] > 0) { if (i !== this.lure) { this.lure = i; this.emit('lure'); } return; }
    }
  }

  // --- The boat ----------------------------------------------------------------------
  // In the boat she casts, strikes and reels as on land. Only between casts does she row.
  get floor() { return this.aboard ? Math.max(-1.02, 0.02 - settle(this.boat)) : W.floorAt(this.x, this.z); }
  idle() { this.mode = this.aboard ? 'row' : 'walk'; if (this.aboard) this.yaw = this.boat.yaw; }
  board() {
    this.aboard = true; this.land = null; this.known = null; this.mode = 'row'; this.timer = 0; this.speed = 0; this.near = null;
    Object.assign(this.boat, { v: 0, w: 0, ph: 0 }); this.x = this.boat.x; this.z = this.boat.z; this.yaw = this.boat.yaw; this.emit('board');
  }
  afloat() {
    const b = this.boat, was = b.leak;
    if (this.mode !== 'row' && this.mode !== 'fight') rest(b);
    this.x = b.x; this.z = b.z;
    if (!this.leaking) return;
    b.leak = Math.min(1, was + DT / FILLS);
    WARN.forEach((k, i) => { if (was < k && b.leak >= k) this.emit('filling', { last: i === WARN.length - 1 }); });
    if (b.leak >= 1) { this.mode = 'sink'; this.timer = 0; this.fish = []; this.bite = null; this.near = this.land = null; this.yaw = b.yaw; this.emit('sink'); }
  }
  get leaking() { return this.aboard && !this.trip && ['row', 'ready', 'charge', 'cast', 'water'].includes(this.mode); }
  // Down it goes. She swims ashore, to where she began on the first day, and nothing is lost but the way out.
  _sink() {
    this.timer += DT; this.boat.down = 0.5 * Math.max(0, this.timer - 0.3) ** 1.6;
    if (this.timer < SINKS) return;
    this.aboard = false; this.boat = moored(); this.x = W.HOME - 40.5; this.z = 1.6; this.yaw = 1024; this.speed = 0; this.mode = 'walk'; this.emit('sunk');
  }
  // She does not step out where the button would then mean something else than the boat.
  clearOf(x, z) { return dist(x, z, W.TRAP.x, W.TRAP.z) > 2 && !(this.eel && this.eel.box > 0 && dist(x, z, W.KEEP.x, W.KEEP.z) < 1.9) && !W.BENCHES.some((b) => dist(x, z, b.x, b.z) < 1.5); }
  goAshore() {
    const b = this.boat, [x, z] = this.land, full = b.leak > 0.25; this.yaw = angTo(x - b.x, z - b.z); this.x = x; this.z = z;
    this.aboard = false; this.near = null; this.mode = 'walk'; this.speed = 0; Object.assign(b, { v: 0, w: 0, ph: 0, l: 0, r: 0, leak: Math.min(b.leak, DRY) }); this.emit('ashore', { full });
  }
  // Straight across, with the tape running fast: the same boat and the same strokes, only many of them in every tick.
  // The clock runs as fast as she does, and no water comes in on the way.
  places() { return PLACES.filter((p) => dist(this.x, this.z, p.x, p.z) > 14); }
  cross(id) { if (!this.aboard) this.board(); this.trip = { to: PLACES.find((p) => p.id === id), t: 0, still: 0, round: 0 }; this.timer = 0; this.near = this.land = null; this.emit('trip'); }
  _trip() {
    const b = this.boat, T = this.trip, n = Math.min(FAST, 1 + Math.floor(this.timer * 14)); this.timer += DT; this.hour += ((n - 1) * DT) / HOUR;
    for (let i = 0; i < n && this.trip; i++) {
      // Against a net or a jetty she backs off, makes for the middle of the lake for a while, and tries again from there.
      T.round -= DT; const to = T.round > 0 ? W.HEART : T.to, [x, y] = T.round > ROUND - 1.8 ? [0, -1] : course(b, to.x, to.z);
      T.t += DT; T.still = y > 0 && b.v < 0.5 ? T.still + DT : 0; if (T.still > 1.5) { T.still = 0; T.round = ROUND; }
      for (const t of row(b, x, y, true)) if (this.ticks % 4 === 0 && t !== 'bump') this.emit(t, { hard: true });
      const late = T.t > LOST; if (!late && (i & 1 || dist(b.x, b.z, T.to.x, T.to.z) > 9)) continue;
      const good = (x, z) => this.canStand(x, z) && this.clearOf(x, z) && dist(x, z, T.to.x, T.to.z) < 6; let at = ashore(b, good); if (!at && !late) continue;
      if (!at) { const q = berth(T.to, good); Object.assign(b, q[0]); at = q[1]; }
      this.trip = null; this.land = at; if (T.to.id === 'jetty') { Object.assign(b, moored(), { leak: b.leak }); this.land = [b.x, -0.8]; }
      this.goAshore(); this.yaw = angTo(-this.x, -this.z); if (T.to.id === 'jetty') this.yaw = 1024;       // with the lake in front of her
    }
    if (this.trip) { this.x = b.x; this.z = b.z; this.yaw = b.yaw; }
  }

  _row(inp) {
    if (this.trip) { this._trip(); return; }
    const b = this.boat; this.timer += DT;
    for (const t of row(b, clamp(inp.x, -1, 1), clamp(inp.y, -1, 1), inp.has(PAD.SQ))) this.emit(t, { hard: inp.has(PAD.SQ) });
    this.x = b.x; this.z = b.z; this.yaw = b.yaw;
    if (this.ticks % 5 === 0) this.land = ashore(b, (x, z) => this.canStand(x, z) && this.clearOf(x, z));
    this.near = this.land ? 'shore' : null;
    // Said once every time she comes out there.
    const mid = W.offshore(b.x, b.z); if (mid > 30 && !this.out) { this.out = true; this.emit('middle'); } else if (mid < 24) this.out = false;
    if (inp.hit(PAD.R1)) this.nextLure(1);
    if (inp.hit(PAD.L1)) this.nextLure(-1);
    if (inp.hit(PAD.CIR)) { if (this.land) this.goAshore(); else this.emit('boat'); return; }
    if (inp.hit(PAD.X)) {
      if (this.stock[this.L.id] <= 0) { this.emit('nolure'); return; }
      this.mode = 'ready'; this.held = false; this.aim = 0; this.timer = 0; this.emit('ready');
    }
  }

  // --- The bench ---------------------------------------------------------------------
  // Time runs until she gets up, or until a fish that is still missing begins to bite.
  sit() {
    const b = this.bench();
    this.from = [this.x, this.z]; this.x = b.x; this.z = b.z; this.yaw = b.yaw;
    this.mode = 'sit'; this.timer = 0; this.speed = 0; this.known = biting(this); this.emit('sit');
  }
  _sit(inp) {
    this.timer += DT;
    const now = biting(this), fresh = now.filter((s) => !this.known.includes(s)); this.known = now;
    if (!(this.timer > 0.5 && inp.down) && !fresh.length) return;
    const x = this.x + rsin(this.yaw) * 0.9 / 4096, z = this.z + rcos(this.yaw) * 0.9 / 4096;
    [this.x, this.z] = this.canStand(x, z) ? [x, z] : this.from;
    this.mode = 'walk'; this.emit('stand'); if (fresh.length) this.emit('biting', { s: fresh[0] });
  }

  // --- The eel trap ----------------------------------------------------------------
  // Set it, let a night go by, and haul it in.
  get trapReady() { return !!this.trap && nightOf(this.day, this.hour) > this.trap.night; }
  setTrap() { this.trap = { night: nightOf(this.day, this.hour), told: 0 }; }
  atTrap() {
    if (!this.trapReady) { this.emit('trap'); return; }
    this.mode = 'haul'; this.timer = 0; this.speed = 0; this.yaw = angTo(W.TRAP.wx - this.x, W.TRAP.wz - this.z);
    const c = catchOf(this.trap.night, nightOf(this.day, this.hour)); this.haul = EEL.begin(c.kgs, c.light); this.lx = W.TRAP.wx; this.lz = W.TRAP.wz; this.emit('haul');
  }
  _haul(inp) {
    const H = this.haul; this.timer += DT;
    if (H.part === 'rope') {
      if (inp.hit(PAD.CIR) && this.timer > 0.3) { this.mode = 'walk'; this.haul = null; this.emit('cancel'); return; }
      const e = EEL.rope(H, inp.has(PAD.X), inp.hit(PAD.X), DT, this.rng); if (!e) return;
      if (e !== 'up') { this.emit('eel', { do: e }); return; }
      if (!H.kgs.length) { this.trap = null; this.haul = null; this.mode = 'walk'; this.emit('empty', { light: H.light }); return; }
      EEL.take(H); this.emit('eel', { do: 'out' });
    } else if (H.part === 'grip') {
      const e = EEL.squeeze(H, inp.has(PAD.X), DT, this.rng); if (!e) return;
      if (e === 'drop') { EEL.drop(H); this.emit('eel', { do: 'drop', way: H.grab.way }); } else if (e !== 'safe') this.emit('eel', { do: e }); else if (EEL.left(H)) { EEL.take(H); this.emit('eel', { do: 'one', left: EEL.left(H) }); } else this.boxed(H.kgs);
    } else {
      const B = H.grab, e = EEL.snatch(H, inp.hit(PAD.X) || inp.hit(PAD.CIR), DT); if (!e) return;
      if (e === 'got') EEL.take(H); this.emit('eel', { do: e, grade: B.grade });
    }
  }
  // Every eel goes into the keep box; from there, or straight from her hands, she can let it go.
  release(x, z, yaw, kg = this.eel.kg) { this.eel.box--; this.eel.free++; this.emit('released', { x, z, yaw, kg }); }
  // Where the eel is on its way over the ground: from her feet to the edge of the water.
  crawl() {
    const T = W.TRAP, d = dist(this.x, this.z, T.wx, T.wz), ux = (T.wx - this.x) / d, uz = (T.wz - this.z) / d; let far = 0.8; while (far < 5 && W.shoreDist(this.x + ux * far, this.z + uz * far) > 0.1) far += 0.05;
    const q = 0.75 + Math.max(0.3, far - 0.75) * this.haul.grab.p; return { x: this.x + ux * q, z: this.z + uz * q, d: q, yaw: angTo(ux, uz) };
  }
  // All of them into the keep box. The biggest was the last one, so it is still in her hands.
  boxed(kgs) {
    this.trap = null; this.haul = null; this.timer = 0;
    const old = this.eel, kg = kgs[kgs.length - 1], n = kgs.length, cm = lengthOf(byId.eel, kg), best = !old || kg > old.kg;
    this.eel = { n: (old ? old.n : 0) + n, kg: best ? kg : old.kg, cm: best ? cm : old.cm, day: best ? this.day : old.day, hour: best ? this.hour : old.hour, box: (old ? old.box : 0) + n, free: old ? old.free : 0 };
    this.caught = { id: 'eel', kg, cm, first: !old, best, old: old ? old.kg : 0, time: 0, more: n - 1 };
    this.mode = 'caught'; this.emit('caught', this.caught);
  }

  // --- Casting ---------------------------------------------------------------------
  _ready(inp) {
    this.timer += DT;
    this.yaw = (this.yaw + Math.round(inp.x * 22)) & 4095;
    if (inp.hit(PAD.CIR) || inp.y < -0.5) { this.idle(); this.emit('cancel'); return; }
    if (inp.hit(PAD.R1)) this.nextLure(1);
    if (inp.hit(PAD.L1)) this.nextLure(-1);
    if (!inp.has(PAD.X)) this.held = false;                       // still reeling in is not a new cast
    if (this.timer > 0.2 && inp.has(PAD.X) && !this.held) { this.mode = 'charge'; this.timer = 0; this.power = 0; }
  }

  // One button takes the cast back, from winding up until a fish bites, and she
  // is ready for the next one. Nothing is lost, not even the worm.
  cancelCast(inp) {
    if (!inp.hit(PAD.SQ)) return false;
    this.mode = 'ready'; this.timer = 0; this.held = true; this.fish = []; this.bite = null; this.emit('reset');
    return true;
  }

  _charge(inp) {
    if (this.cancelCast(inp)) return;
    this.timer += DT;
    const p = (this.timer / 1.05) % 2;          // up, then back down: let go near the top
    this.power = p < 1 ? p : 2 - p;
    this.yaw = (this.yaw + Math.round(inp.x * 12)) & 4095;
    if (inp.hit(PAD.CIR)) { this.idle(); this.emit('cancel'); return; }
    if (!inp.has(PAD.X)) {
      const perfect = this.power > 0.93;
      const r = (7 + 25 * this.power) * this.L.cast * (perfect ? 1.08 : 1);
      this.castFrom = [this.x, this.z];
      this.tx = this.x + (rsin(this.yaw) * r) / 4096; this.tz = this.z + (rcos(this.yaw) * r) / 4096;
      this.mode = 'cast'; this.timer = 0; this.castT = 0.55 + r / 26; this.casts++;
      this.emit('cast', { perfect, r });
    }
  }

  _cast(inp) {
    if (this.cancelCast(inp)) return;
    this.timer += DT;
    const t = clamp((this.timer - 0.2) / this.castT, 0, 1);
    this.lx = this.castFrom[0] + (this.tx - this.castFrom[0]) * t; this.lz = this.castFrom[1] + (this.tz - this.castFrom[1]) * t;
    this.ly = -(this.floor + 2 + Math.sin(t * Math.PI) * 4.2) * (1 - t * t);       // up is negative
    if (t >= 1) {
      if (W.shoreDist(this.lx, this.lz) > -0.4 || W.onJetty(this.lx, this.lz)) { this.idle(); this.emit('land', { x: this.lx, z: this.lz, shallow: !W.onJetty(this.lx, this.lz) && this.shallows(this.lx, this.lz) }); return; }
      this.mode = 'water'; this.timer = 0; this.ly = 0.05; this.lv = this.pace = 0; this.fish = []; this.spawnIn = this.rng.range(0.4, 1.6); this.twitchT = 9; this.stillT = 0; this.sinceMove = 9;
      this.emit('splash', { x: this.lx, z: this.lz, big: 0.6 });
    }
  }

  // --- Working the lure ----------------------------------------------------------------
  moveLure(inp) {
    const L = this.L, dep = W.depthAt(this.lx, this.lz), worm = L.id === 'worm';
    // One button: held it reels fast, tapped it reels slowly. The reel has some
    // weight, and the pace a fish judges is the average over about half a second.
    this.reeling = inp.has(PAD.X);
    this.lv += ((this.reeling ? REEL * (worm ? 1.5 : 1) : 0) - this.lv) * 0.13;
    this.pace += (this.lv - this.pace) * 0.08;
    const d = dist(this.lx, this.lz, this.x, this.z);
    const ux = (this.x - this.lx) / d, uz = (this.z - this.lz) / d;
    if (this.lv > 0.02) {
      const side = worm ? 0 : inp.x * 0.4 * this.lv;
      this.lx += (ux * this.lv + uz * side) * DT; this.lz += (uz * this.lv - ux * side) * DT;
    }
    this.twitchT += DT;
    if (!worm && inp.hit(PAD.CIR)) {
      this.emit('twitch');
      this.spam = this.twitchT < 0.7 ? (this.spam || 0) + 1 : 0;
      this.twitchT = 0; this.jerk = 0.28;
      for (const f of this.fish) if (f.st === 'follow') f.i += this.spam > 1 ? -0.14 : f.sp.twitch * 0.2;
    }
    if (this.jerk > 0) { this.jerk -= DT; this.lx += ux * 1.9 * DT; this.lz += uz * 1.9 * DT; this.ly -= 1.1 * DT; }
    // Each lure finds its own depth.
    const bottom = Math.max(0.06, dep - 0.12);
    if (worm) { const h = Math.min(bottom, 2.3); this.ly += (h - this.ly) * 0.05; if (this.reeling) this.ly += (0.3 - this.ly) * 0.1; }
    else if (this.lv > 0.25) {
      const to = L.id === 'jig' ? Math.max(0.4, bottom - 0.25) : Math.min(bottom, L.run / Math.max(0.6, this.pace / 1.2));
      this.ly += clamp(to - this.ly, -0.6, 0.8) * DT;
    } else this.ly += L.sink * DT;
    this.ly = clamp(this.ly, 0.05, bottom);
    this.onBottom = this.ly > bottom - 0.05;
    this.falling = this.lv < 0.25 && !this.onBottom && L.sink > 0;
    if (this.lv < 0.12) this.stillT += DT; else { this.stillT = 0; this.sinceMove = 0; }
    this.sinceMove += DT;
    return dist(this.lx, this.lz, this.x, this.z);
  }

  spawn() {
    const w = this.placeWeights(this.lx, this.lz, this.L.id), sum = w.reduce((a, b) => a + b, 0);
    this.spawnIn = this.rng.range(0.9, 2.2) / clamp(sum * 1.5, 0.3, 1.3);
    if (sum < 0.03 || this.fish.length >= 3) return;
    let k = this.rng.f() * sum, s = 0;
    while (s < w.length - 1 && k > w[s]) k -= w[s++];
    if (this.rng.f() > 0.35 + w[s] * 0.75) return;
    const sp = SPECIES[s], a = this.rng.int(4096), r = this.rng.range(4.5, 7.5);
    const x = this.lx + (rsin(a) * r) / 4096, z = this.lz + (rcos(a) * r) / 4096, dep = W.depthAt(x, z);
    if (dep < 0.5) return;
    this.fish.push(this.makeFish(sp, x, z, dep));
  }

  makeFish(sp, x, z, dep) {
    // Weights lean towards the common size; a good cast far out helps a little.
    const u = this.rng.f(), [lo, mid, hi] = sp.kg;
    const kg = hi === lo ? lo : u < 0.62 ? lo + (mid - lo) * (u / 0.62) : mid + (hi - mid) * ((u - 0.62) / 0.38) ** 2.6;
    const zone = (sp.zone[0] + sp.zone[1]) / 2;
    return { id: ++this.fishId, sp, kg: Math.round(kg * 100) / 100, x, z, y: clamp(dep * zone, 0.3, dep - 0.2), yaw: this.rng.int(4096), v: 0.4, st: 'cruise', i: this.rng.range(0.34, 0.55), t: 0, ph: this.rng.int(4096), side: this.rng.f() < 0.5 ? -1 : 1 };
  }

  // How deep the middle of a fish can be at a place, so that its belly, nose and
  // tail stay off the bed. Under WET it has no business being there.
  room(f, x, z, yaw = f.yaw) {
    const b = f.body || (f.body = bodyOf(f.sp, f.kg)), ex = (rsin(yaw) * b.long * 0.9) / 4096, ez = (rcos(yaw) * b.long * 0.9) / 4096;
    return Math.min(W.depthAt(x, z) - b.belly, Math.min(W.depthAt(x + ex, z + ez), W.depthAt(x - ex, z - ez)) - b.belly * 0.5) - 0.03;
  }

  swim(f, tx, ty, tz, v, agility = 90) {
    const want = angTo(tx - f.x, tz - f.z), d = turn(f.yaw, want);
    f.yaw = (f.yaw + clamp(d, -agility, agility)) & 4095;
    f.bend = clamp(d, -500, 500);
    f.v += (v - f.v) * 0.12;
    const nx = f.x + (rsin(f.yaw) * f.v * DT) / 4096, nz = f.z + (rcos(f.yaw) * f.v * DT) / 4096, to = this.room(f, nx, nz);
    if (to >= WET || to >= this.room(f, f.x, f.z)) { f.x = nx; f.z = nz; } else f.yaw = (f.yaw + (f.side || 1) * 260) & 4095;      // too shallow: turn away
    const low = Math.max(WET, this.room(f, f.x, f.z));
    f.y += clamp(ty - f.y, -0.9, 0.9) * DT * 1.6;
    f.y = clamp(f.y, Math.min(0.22, low), low);
    f.ph = (f.ph + 90 + f.v * 260) & 4095;
  }

  _water(inp) {
    if (this.cancelCast(inp)) return;
    this.timer += DT;
    const L = this.L, worm = L.id === 'worm';
    const d = this.moveLure(inp);
    if ((this.spawnIn -= DT) <= 0) this.spawn();
    if (worm && this.stock.worm <= 0) { /* the last worm stays on until it is eaten */ }

    for (const f of this.fish) {
      f.t += DT;
      const sp = f.sp, to = dist(f.x, f.z, this.lx, this.lz), dep = Math.max(0.5, W.depthAt(this.lx, this.lz));
      if (f.st === 'cruise') {
        const a = (f.t * 700 + f.id * 1500) | 0;
        this.swim(f, this.lx + (rsin(a) * 3.4) / 4096, f.y, this.lz + (rcos(a) * 3.4) / 4096, 0.7, 40);
        if (to < 5 && f.t > 0.6 && this.rng.f() < 0.07) { f.st = 'follow'; f.t = 0; f.good = true; f.why = ''; this.emit('notice', { f }); }
        if (f.t > 14) f.st = 'leave';
      } else if (f.st === 'follow') {
        // Interest rises while the lure does what this fish likes, and falls otherwise.
        const pref = sp.lures[L.id], [a, b] = worm ? [0, 0.2] : sp.band, v = this.pace, frac = this.ly / dep;
        const near = v < a - 0.25 ? 'faster' : v > b + 0.25 ? 'slower' : '', inBand = v <= b + 0.5 && (v >= a - 0.25 || v >= Math.max(0.15, a - 0.5)), high = frac < sp.zone[0] - 0.15, low = frac > sp.zone[1] + 0.12, still = !worm && this.stillT > 2.4;
        // Right pace: it comes closer, faster still with its own lure at its own depth.
        let k = inBand ? 0.3 * (0.6 + pref * 0.4) * (high || low ? 0.55 : 1) * (near ? 0.6 : 1) : -0.16;
        if (sp.pause && this.stillT > 0.15 && this.stillT < 1.6 && this.sinceMove < 1.9) k = Math.max(k, 0.42 * sp.pause);
        if (still) k = -0.16;
        if (d < 4.5) k -= 0.12;                                    // it can see your boots
        // A short mistake costs nothing, and a fish that has nearly made up its mind waits longer.
        f.off = k > 0 ? 0 : (f.off || 0) + DT;
        if (k > 0 || f.off > (f.i > 0.75 ? 1.5 : 1)) f.i += k * DT * (worm ? 0.8 : 1.25);
        f.good = k > 0;
        f.why = k > 0 ? '' : d < 4.5 && inBand ? 'It can see you' : still ? 'Too still' : v < a ? 'Too slow' : 'Too fast';
        f.tip = near ? `Better ${near}` : high ? 'Better deeper' : low ? 'Better higher' : pref < 0.35 ? 'Not its favourite' : '';
        const back = 0.75 + (1 - Math.min(1, f.i)) * 0.9, ux = (this.lx - this.x) / d, uz = (this.lz - this.z) / d;
        this.swim(f, this.lx + ux * back + uz * f.side * 0.5, this.ly + 0.08, this.lz + uz * back - ux * f.side * 0.5, Math.max(0.35, v + (to - back) * 0.9), 120);
        if (f.i >= 1 && to < 2.4) { f.st = 'strike'; f.t = 0; }
        if (f.i <= 0) { f.st = 'leave'; f.t = 0; this.emit('refuse', { f, why: f.why }); }
      } else if (f.st === 'strike') {
        this.swim(f, this.lx, this.ly, this.lz, 5.5, 420);
        if (to < 0.35 || f.t > 0.7) { this.startBite(f); return; }
      } else {
        const a = f.yaw;
        this.swim(f, f.x + (rsin(a) * 4) / 4096, f.y + 0.6, f.z + (rcos(a) * 4) / 4096, 2.2, 30);
      }
    }
    this.fish = this.fish.filter((f) => !(f.st === 'leave' && f.t > 3.5));
    if (d < TIP + 1.5 || W.shoreDist(this.lx, this.lz) > -0.35) { this.mode = 'ready'; this.timer = 0; this.held = true; this.fish = []; this.emit('back'); return; }
    if (inp.hit(PAD.TRI)) this.emit('view');
  }

  // --- The bite --------------------------------------------------------------------------
  startBite(f) {
    const worm = this.L.id === 'worm';
    f.st = 'bite'; f.t = 0;
    // A lure is felt at once. A worm is tasted a few times first.
    const window = (worm ? 2 : 1.7) * (this.catches ? 1 : 1.5);
    this.bite = { f, nibbles: worm ? 1 + this.rng.int(3) : 0, t: 0, open: !worm, window, meet: window / 2, next: this.rng.range(0.4, 0.9), dip: 0, reeled: 0 };
    this.fish = this.fish.filter((o) => o === f);
    this.mode = 'bite';
    this.emit(worm ? 'nibble' : 'bite', { f });
  }

  _bite(inp) {
    const b = this.bite, f = b.f;
    b.t += DT;
    b.dip = Math.max(0, b.dip - DT * 3);
    // It holds the lure where it can swim, and takes it along out of the shallows.
    if (this.room(f, this.lx, this.lz) >= WET) { f.x = this.lx; f.z = this.lz; } else { this.lx = f.x; this.lz = f.z; }
    f.y = this.ly = Math.min(this.ly, Math.max(WET, this.room(f, f.x, f.z))); f.ph = (f.ph + 500) & 4095;
    if (inp.has(PAD.X)) b.reeled += DT;
    if (!b.open) {
      if (this.cancelCast(inp)) return;
      if (inp.hit(PAD.CIR)) { this.miss('Too early', f); return; }
      if (b.t > b.next) {
        b.t = 0;
        if (b.nibbles-- > 0) { b.dip = 0.6; b.next = this.rng.range(0.5, 1.2); this.emit('nibble', { f }); }
        else { b.open = true; b.dip = 1; this.emit('bite', { f }); }
      }
      return;
    }
    b.dip = 1;
    // The strike button, a pull back, or a new press on the reel: all of them lift the rod.
    // Any of them hooks the fish. When the rings meet it is hooked best, and the shock tires it.
    // The first moment does not count: that press was meant for the lure.
    if (b.t > 0.2 && (inp.hit(PAD.CIR | PAD.X) || (inp.y < -0.5 && !this.wasDown))) {
      const off = Math.abs(b.t - b.meet), grade = off <= PERFECT ? 3 : off <= GOOD ? 2 : 1;
      this.startFight(f, [0, 0.72, 0.95, 1.1][grade], grade, b.t > b.meet); return;
    }
    this.wasDown = inp.y < -0.5;
    if (b.t > b.window) {
      // Reeling through a bite sometimes hooks the fish by itself, badly.
      if (b.reeled > 0.3 && this.L.id !== 'worm' && this.rng.f() < 0.7) this.startFight(f, 0.45);
      else this.miss('Too late', f);
    }
  }

  miss(why, f) {
    this.emit('miss', { why, f });
    if (this.L.id === 'worm') this.stock.worm--;
    f.st = 'leave'; f.t = 0; f.v = 3;
    this.bite = null; this.mode = 'water'; this.spawnIn = this.rng.range(2, 4);
    if (this.L.id === 'worm' && this.stock.worm <= 0) { this.idle(); this.fish = []; this.nextLure(1); this.emit('nolure'); }
  }

  // --- The fight -------------------------------------------------------------------------
  startFight(f, hold, grade = 0, late = false) {
    const sp = f.sp;
    this.bite = null; this.mode = 'fight'; this.timer = 0;
    this.fish = [f]; f.st = 'hooked';
    this.fight = {
      f, hold, T: 45, S: 1, P: Math.min(96, (26 + 29 * Math.pow(f.kg, 0.4)) * sp.pull), strain: 0, slack: 0,
      d: Math.max(5, dist(this.lx, this.lz, this.x, this.z)), a: angTo(this.lx - this.x, this.lz - this.z), dir: this.rng.f() < 0.5 ? -1 : 1,
      st: 'run', t: this.rng.range(1, 1.8), jumpY: 0, jumps: 0, last: false, time: 0, maxT: 0, counter: false, near: 2.9, flip: 0,
    };
    if (grade === 3) Object.assign(this.fight, { S: 0.85, st: 'rest', t: 1.2 });
    this.emit('hooked', { f, hold, grade, late });
  }

  _fight(inp) {
    const F = this.fight, f = F.f, sp = f.sp, r = this.rng;
    F.time += DT; F.t -= DT;
    const reel = inp.has(PAD.X) ? 1 : 0;
    const side = Math.abs(inp.x) > 0.3 ? Math.sign(inp.x) : 0, bow = inp.y > 0.4, pull = inp.y < -0.4;
    F.reel = reel; F.side = side; F.bow = bow; F.pull = pull;
    const run = F.st === 'run', jump = F.st === 'jump', rise = F.st === 'rise';

    // What the fish does next.
    if (F.t <= 0) {
      if (F.st === 'rise') { F.st = 'jump'; F.t = 0.85; F.jumped = false; F.jumps++; this.emit('jump', { f }); this.emit('splash', { x: f.x, z: f.z, big: 0.5 + f.kg * 0.06 }); }
      else if (F.st === 'jump') { F.st = 'rest'; F.t = r.range(0.7, 1.3); F.jumpY = 0; this.emit('splash', { x: f.x, z: f.z, big: 0.8 + f.kg * 0.08 }); }
      else if (F.st === 'run') { F.st = 'rest'; F.t = r.range(0.8, 1.5) + (1 - F.S) * 1.4; }
      else if (sp.jump && F.S > 0.25 && F.d > 5 && F.jumps < 5 && r.f() < 0.42 * sp.jump) { F.st = 'rise'; F.t = 0.75; this.emit('rise', { f }); }
      else { F.st = 'run'; F.t = r.range(0.9, 2.1) * sp.runs * (0.55 + 0.45 * F.S); if (r.f() < 0.62) F.dir = -F.dir; this.emit('run', { f }); }
    }

    // Forces. Tension follows them with a little lag, which is the warning.
    F.counter = side !== 0 && side === -F.dir;
    const wrong = side !== 0 && side === F.dir;
    const force = F.P * (0.34 + 0.66 * F.S) * (run ? 1 : jump ? 0.7 : 0.45);
    let tt = force * (F.counter ? 0.9 : wrong ? 1.24 : 1.04) + reel * (run ? 36 : 17) + (pull ? 12 : 0) - (bow ? 34 : 0);
    if (!reel) tt = Math.min(tt, pull ? 78 : 62);                   // the drag slips
    F.T += (clamp(tt, 0, 118) - F.T) * 0.13;
    F.maxT = Math.max(F.maxT, F.T);

    // Line in, line out.
    const heavy = f.kg / (f.kg + 7), spent = clamp((0.65 - F.S) / 0.45, 0, 1), ease = 0.7 + 0.3 * clamp((F.d - F.near - 1.1) / 7, 0, 1);
    F.wind = reel * (2.1 + 2.9 * spent) * (1 - heavy * 0.45) * ease;       // a tired fish comes in fast, a little slower over the last metres
    let dv = 0;
    if (run) dv = sp.speed * (0.45 + 0.55 * F.S) * (reel ? 0.4 : 1) * (F.counter ? 0.55 : 1) - reel * 0.5 - F.wind * 0.4 * spent;
    else if (!jump) dv = -F.wind - (pull ? 0.35 : 0) + 0.05;
    // It stays where the water carries it: it stops at the edge, slides along it
    // to the nearest place in front of her, and turns round before a shore.
    const room = (a, d) => this.room(f, this.x + (rsin(a) * d) / 4096, this.z + (rcos(a) * d) / 4096, a), ok = (a, d) => { const to = room(a, d); return to >= WET || to >= room(F.a, F.d); };
    const back = () => { if (run && F.flip <= 0) { F.dir = -F.dir; F.flip = 0.6; } };
    F.flip -= DT;
    if (ok(F.a, F.d + dv * DT)) F.d += dv * DT; else if (dv > 0) back(); else { const l = room(F.a - 40, F.d), q = room(F.a + 40, F.d); if (Math.abs(l - q) > 0.004) F.a = (F.a + (q > l ? 10 : -10)) & 4095; }
    const na = (F.a + Math.round(F.dir * (run ? 13 : 3) * (F.counter ? 0.45 : 1) * (12 / Math.max(8, F.d)))) & 4095;
    if (ok(na, F.d)) F.a = na; else if (run && F.d < 12 && ok(na, F.d + 0.06)) { F.a = na; F.d += 0.06; } else back();
    // How near she can get it along this line.
    F.near = 2.9; if (F.d < 14) { let n = F.d; while (n - 0.15 >= 2.9 && room(F.a, n - 0.15) >= WET) n -= 0.15; F.near = n - 0.15 < 2.9 ? 2.9 : n; }

    // Tiring it out: steady pressure, and leaning against its runs.
    const big = 0.5 + 0.27 * Math.pow(f.kg, 0.68);
    F.S = Math.max(0, F.S - (DT * (0.016 + (F.T / 100) * 0.052 + (F.counter && run ? 0.055 : 0))) / big);

    F.hold -= DT * (run && !F.counter ? 0.0022 + f.kg * 0.0002 : 0.0006);          // every run works the hook loose
    if (F.T > RED) { F.strain += DT * (0.5 + (F.T - RED) / 14); if (this.ticks % 6 === 0) this.emit('creak'); } else F.strain = Math.max(0, F.strain - DT * 0.6);
    if (F.T < SLACK && !jump) { F.slack += DT; if (F.slack > 0.9) F.hold -= DT * 0.5; } else F.slack = 0;
    if (jump) {
      const k = 1 - F.t / 0.85;
      F.jumpY = Math.sin(k * Math.PI) * (0.5 + Math.min(1, f.kg * 0.05) + 0.2 * sp.jump);
      if (!F.jumped && k > 0.4) { F.jumped = true; if (!bow && (F.T > 44 || reel)) { F.hold -= reel ? 0.42 : 0.24; this.emit('shake', { f }); } else this.emit('bowed', { f }); }
    }

    // Where that puts the fish.
    const x = this.x + (rsin(F.a) * F.d) / 4096, z = this.z + (rcos(F.a) * F.d) / 4096;
    const ox = f.x, oz = f.z;
    f.x = x; f.z = z;
    const ty = rise || jump ? 0.1 : run ? 0.7 + F.S * 1.6 : 0.5;
    f.y += (ty - f.y) * 0.08;
    const mv = angTo(f.x - ox + (rsin(F.a + F.dir * 700) * 0.01) / 4096, f.z - oz + (rcos(F.a + F.dir * 700) * 0.01) / 4096);
    f.yaw = (f.yaw + clamp(turn(f.yaw, run ? mv : (F.a + 2048) & 4095), -160, 160)) & 4095;
    f.ph = (f.ph + (run ? 620 : 260)) & 4095;
    f.y = Math.min(f.y, Math.max(WET, this.room(f, x, z)));
    this.lx = f.x; this.lz = f.z; this.ly = f.y;

    if (F.strain >= 1) return this.lose('The line snapped', true);
    if (F.d > 62) return this.lose('It took all the line', true);
    if (F.hold <= 0) return this.lose(F.slack > 1 ? 'Slack line. It spat the hook' : 'It shook the hook', false);
    // At your feet: one last dash if there is any fight left in it, then the net.
    if (F.d < F.near + 2.1 && !F.last && F.S > 0.12) { F.last = true; F.st = 'run'; F.t = 1.1 + F.S; F.S = Math.max(F.S, 0.3); this.emit('dash', { f }); }
    if (F.d < 2.9) F.d = 2.9;
    F.net = F.d < F.near + 0.7 && F.near < 9 && F.st !== 'run' && F.S < TIRED;
    if (F.net && inp.hit(PAD.CIR)) { this.mode = 'land'; this.timer = 0; this.emit('net', { f }); }
    if (inp.hit(PAD.TRI)) this.emit('view');
  }

  lose(why, lure) {
    const f = this.fight.f;
    if (lure || this.L.id === 'worm') this.stock[this.L.id]--;
    this.emit('lost', { why, f, lure });
    this.mode = 'lost'; this.timer = 0; this.fight = null; this.fish = [];
  }
  _lost() {
    this.timer += DT;
    if (this.timer > 1.6) {
      if (this.stock.red < 0) this.stock.red = 0;
      if (this.flags.red && this.stock.red === 0) { this.stock.red = 1; this.emit('redback'); }   // it always drifts ashore
      if (this.stock[this.L.id] <= 0) { this.nextLure(1); }
      this.idle();
    }
  }

  _land() {
    this.timer += DT;
    if (this.timer < 0.9) return;
    const f = this.fight.f, id = f.sp.id, old = this.log[id], cm = lengthOf(f.sp, f.kg);
    const first = !old, best = !old || f.kg > old.kg;
    if (this.L.id === 'worm') this.stock.worm--;
    this.catches++; if (this.want === id) this.want = null;
    this.log[id] = { n: (old ? old.n : 0) + 1, kg: best ? f.kg : old.kg, cm: best ? cm : old.cm, day: best ? this.day : old.day, hour: best ? this.hour : old.hour };
    this.caught = { id, kg: f.kg, cm, first, best, old: old ? old.kg : 0, time: this.fight.time };
    this.fight = null; this.fish = []; this.mode = 'caught'; this.timer = 0;
    this.emit('caught', this.caught);
  }
  _caught() { this.timer += DT; }               // the game shows the trophy, then calls done()
  done() { this.caught = null; this.idle(); if (this.stock[this.L.id] <= 0) this.nextLure(1); }

  refill() { for (const l of LURES) if (l.id !== 'red') this.stock[l.id] = l.id === 'worm' ? 9 : 3; }
  sleepUntil(h) { if (h <= this.hour) this.day++; this.hour = h; this.refill(); this.boat = moored(); }
  get entries() { return SPECIES.filter((s) => s.id !== 'berta' && this.log[s.id]).length; }
}
export { byId };
