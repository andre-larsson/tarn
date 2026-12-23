// Grandfather's rowing boat: where it floats, what a pull on the oars does to
// it, and where she can step in and out. Draws nothing.
//
// The boat is { x, z, yaw, v, w, ph, l, r, leak }: metres and angles as everywhere
// else, `v` the speed ahead, `w` the turning, `ph` how far the stroke has come, and
// `l`, `r` how hard each oar is pulled, from -1 (pushed) to 1.

import { rsin, rcos } from '../hw/gte.js';
import * as W from './world.js';

const DT = 1 / 30, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const HULL = [[-1.9, 0.5], [-0.95, 0.62], [0, 0.64], [0.95, 0.54], [2.05, 0.1]];      // metres along the boat, and half as wide there
export const PULL = 0.45;                        // the part of a stroke with the blades in the water
export const REACH = 3.1, STEP = 2.55;           // from the middle line of the boat: pulls it in by the rope, or steps out of it
// It leaks. `leak` is 0 to 1, and at 1 it goes down: out to the middle, three whole casts with a fast
// lure and home again fit in, or two shorter ones with the slow jig. The water stops rising while a fish is on the line.
export const FILLS = 150, DRY = 0.06;            // seconds until it is full, and what is always left in the bottom
export const WARN = [0.5, 0.8];                  // the last one leaves 30 s, and from the middle it is 15 to land
export const settle = (b) => 0.28 * (b.leak === undefined ? DRY : b.leak) ** 1.5 + (b.down || 0);      // metres deeper than an empty boat lies
export const waterline = (b) => 0.11 + settle(b);                                                    // the lake outside, from the keel
export const inboard = (b) => 0.05 + 0.34 * (b.leak === undefined ? DRY : b.leak);                    // the water inside, from the keel

// Where the boat can take her while the tape runs fast: the point on land where she gets out.
const shore = (spoke) => { const a = (spoke * Math.PI) / 32, r = W.RADIUS[spoke] + 1.1; return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
export const PLACES = [{ id: 'jetty', name: 'the jetty', x: W.MOORING.x, z: -0.8 }, { id: 'river', name: 'the river mouth', ...shore(16) }, { id: 'gropa', name: 'Gropahålet', ...shore(10) }, { id: 'south', name: 'the south shore', ...shore(47) }];
export const FAST = 8;                           // times as fast as rowing hard
// The stroke that takes her towards a point: which way to pull, and how hard.
export function course(b, x, z) { const d = ((Math.round((Math.atan2(x - b.x, z - b.z) * 2048) / Math.PI) - b.yaw + 2048) & 4095) - 2048; return [Math.abs(d) > 50 ? Math.sign(d) : 0, Math.abs(d) < 900 ? 1 : 0]; }
export const moored = () => ({ ...W.MOORING, v: 0, w: 0, ph: 0, l: 0, r: 0, leak: DRY, down: 0 });

// A point in the boat, `along` metres towards the bow and `side` metres to the right.
export const inBoat = (b, along, side = 0) => { const s = rsin(b.yaw) / 4096, c = rcos(b.yaw) / 4096; return [b.x + s * along + c * side, b.z + c * along - s * side]; };

// How far a place is from the middle line of the boat.
export function hullDist(b, x, z) {
  const s = rsin(b.yaw) / 4096, c = rcos(b.yaw) / 4096, dx = x - b.x, dz = z - b.z, t = clamp(dx * s + dz * c, HULL[0][0], HULL[4][0]);
  return Math.hypot(dx - s * t, dz - c * t);
}

const toRect = (x, z, x0, x1, z0, z1) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
export function pierDist(x, z) { const J = W.JETTY; return Math.min(toRect(x, z, J.x0, J.x1, J.z0, J.z1), toRect(x, z, J.tx0, J.x1, -J.tz, J.tz)); }
// The stakes for the eel nets stand too close together to row between.
const A = W.STAKES[0], B = W.STAKES[W.STAKES.length - 1], M = W.M;
const stakes = (x, z) => { const ax = A.x / M, az = A.z / M, dx = B.x / M - ax, dz = B.z / M - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); return Math.hypot(x - ax - dx * t, z - az - dz * t); };
const STONES = W.SOLIDS.filter((q) => q.name === 'rock');

export function floats(x, z, yaw) {
  const b = { x, z, yaw };
  for (const [along, half] of HULL) {
    const [px, pz] = inBoat(b, along);
    if (W.shoreDist(px, pz) > -0.3 - half * 0.6 || pierDist(px, pz) < half + 0.1 || stakes(px, pz) < half + 0.15) return false;
    if (Math.abs(px - W.KEEP.x) < 0.65 + half && Math.abs(pz - W.KEEP.z) < 0.35 + half) return false;
    if (STONES.some((q) => W.inside(q, px, pz, half) > 0)) return false;
  }
  return true;
}

// One step at the oars: `x` turns, `y` rows ahead or backs, `hard` puts her back into it.
// She pulls and reaches, so the boat goes ahead in surges. Returns what there is to hear.
export function row(b, x, y, hard) {
  const out = [], work = Math.min(1, Math.abs(y) + Math.abs(x) * 0.8), on = work > 0.1, was = b.ph;
  b.l += (clamp(y + x * 0.8, -1, 1) - b.l) * 0.2; b.r += (clamp(y - x * 0.8, -1, 1) - b.r) * 0.2;
  // Letting go in the middle of a stroke finishes it first.
  if (on || b.ph > 0) b.ph = (b.ph + (hard ? 0.031 : 0.0225)); if (b.ph >= 1) b.ph = on ? b.ph - 1 : 0;
  const pull = on && b.ph < PULL ? Math.sin((b.ph / PULL) * Math.PI) : 0;
  b.v += (pull * y * (y < 0 ? 5 : hard ? 13.5 : 9.4) - b.v * 0.9) * DT;
  b.w += (x * (hard ? 20 : 24) - b.w) * 0.12;
  if (on && b.ph < was) out.push('stroke');
  if (on && was < PULL && b.ph >= PULL) out.push('lift');
  glide(b, out);
  return out;
}

// The boat goes on by itself, and stops at whatever is in the way.
function glide(b, out) {
  const yaw = (b.yaw + Math.round(b.w)) & 4095;
  if (floats(b.x, b.z, yaw)) b.yaw = yaw; else {                    // no room to turn: she pushes off with an oar
    let k = 0; while (k < 16 && !floats(b.x + rsin(k * 256) * 0.05 / 4096, b.z + rcos(k * 256) * 0.05 / 4096, yaw)) k++;
    if (k < 16) { b.x += rsin(k * 256) * 0.05 / 4096; b.z += rcos(k * 256) * 0.05 / 4096; b.yaw = yaw; } else b.w = 0;
  }
  const dx = (rsin(b.yaw) * b.v * DT) / 4096, dz = (rcos(b.yaw) * b.v * DT) / 4096;
  if (Math.abs(b.v) < 0.01) { b.v = 0; return; }
  if (floats(b.x + dx, b.z + dz, b.yaw)) { b.x += dx; b.z += dz; return; }
  if (Math.abs(b.v) > 0.8) out.push('bump');
  // It glances off: the bow turns the way that is free.
  for (const t of [30, -30, 60, -60]) {
    const a = (b.yaw + t) & 4095, x = b.x + (rsin(a) * b.v * DT) / 4096, z = b.z + (rcos(a) * b.v * DT) / 4096;
    if (floats(x, z, a)) { Object.assign(b, { x, z, yaw: a }); b.v *= 0.94; return; }
  }
  if (floats(b.x + dx, b.z, b.yaw)) { b.x += dx; b.v *= 0.9; } else if (floats(b.x, b.z + dz, b.yaw)) { b.z += dz; b.v *= 0.9; } else b.v *= -0.15;
}
// While she fishes: the oars are in, and the water soon stops it.
export function rest(b) { b.l *= 0.7; b.r *= 0.7; b.ph = 0; b.v *= 0.86; b.w *= 0.6; glide(b, []); }

// Where an oar is, in metres in the boat (ahead, up, right): the hand, the rowlock and the tip of
// the blade. `side` is 1 for the right one. She sits with her back to the bow, so the hands start
// at the stern end, and end against her.
export const SEAT = 0.46, LOCK = 0.03, LOCKUP = 0.52, BLADE = 1.6;
export const swing = (b) => (b.ph < PULL ? -Math.cos((Math.PI * b.ph) / PULL) : Math.cos((Math.PI * (b.ph - PULL)) / (1 - PULL)));
export function oar(b, side) {
  const work = side > 0 ? b.r : b.l, a = 0.58 * swing(b) * work, line = waterline(b);
  const dip = b.ph < PULL && b.ph > 0 ? Math.min(1, Math.sin((Math.PI * b.ph) / PULL) * 2.4) * Math.min(1, Math.abs(work) * 1.6) : 0;
  // Between strokes the tip is 0.24 m above the water, and in a stroke the whole blade is under it.
  const low = LOCKUP - line, fall = ((low - 0.24) * (1 - dip) + (low + 0.3) * dip) / BLADE, s = Math.sin(a), c = Math.cos(a), at = (l) => [LOCK - s * l, LOCKUP - fall * l, side * (0.62 + c * l)];
  return { hand: at(-0.52), lock: at(0), blade: at(BLADE), at, wet: fall > 0 && low / fall < BLADE ? low / fall : BLADE };       // `wet`: from here to the tip it is under water
}

// The nearest place beside the boat where she can stand, or null.
export function ashore(b, stand) {
  if (W.shoreDist(b.x, b.z) < -4.6 && pierDist(b.x, b.z) > 4.6) return null;
  let best = null, least = STEP;
  for (const along of [-1.9, -0.9, 0.1, 1.1, 2.05]) for (let k = 0; k < 16; k++) for (let r = 0.8; r < least; r += 0.2) {
    const [cx, cz] = inBoat(b, along), x = cx + rsin(k * 256) * r / 4096, z = cz + rcos(k * 256) * r / 4096, d = hullDist(b, x, z);
    if (d < least && d > 0.75 && stand(x, z)) { best = [x, z]; least = d; break; }
  }
  return best;
}
// A place for the boat within reach of that point on land, for whoever cannot be rowed there.
export function berth(p, stand) {
  for (let d = 2; d < 6; d += 0.5) for (let k = 0; k < 16; k++) for (let q = 0; q < 8; q++) {
    const b = { x: p.x + (rsin(k * 256) * d) / 4096, z: p.z + (rcos(k * 256) * d) / 4096, yaw: q * 512 }, at = floats(b.x, b.z, b.yaw) && ashore(b, stand); if (at) return [b, at];
  }
  return null;
}
