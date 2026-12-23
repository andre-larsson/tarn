// The eel trap by hand, in three parts, each on one button: the rope, the eel in her
// hands, and the eel on the ground when she drops it. Rules only, nothing is drawn here.
// A mistake costs time and never the eel: one that gets away swims straight back into the trap,
// and is a little more tired every time.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// The rope. Hold to haul, let go while they pull, and press again the moment they stop.
export const UP = 4.4, WARN = 0.6, TUG = 0.75, SLACK = 0.6;     // seconds: all the way up, the rope shakes, they pull, it is slack
const SLIP = 0.17, HEAVE = 0.12, GRACE = 0.18;                  // of the way: lost by holding on, won by a pull at the right moment
export const begin = (kgs, light) => ({ kgs: [...kgs].sort((a, b) => a - b), light, at: 0, part: 'rope', k: 0, st: 'calm', t: 0.9, idle: 0, pull: false, slips: 0, tired: 0, grip: null, grab: null });
export const left = (H) => H.kgs.length - H.at;

export function rope(H, hold, hit, dt, rng) {
  let e = null; H.t -= dt; H.pull = hold && H.st !== 'tug'; H.idle = hold ? 0 : H.idle + dt;
  if (H.st === 'tug') {
    if (hold && H.t < TUG - GRACE) { if (!H.slid) { H.slid = true; H.slips++; e = 'slip'; } H.k -= (SLIP * dt) / (TUG - GRACE); }
    if (H.t < 0) { H.st = H.slid ? 'calm' : 'slack'; H.t = H.slid ? rng.range(1, 1.6) : SLACK; if (!H.slid) e = 'slack'; }
  } else {
    if (hold) H.k += dt / (left(H) ? UP : UP * 0.7); else if (H.idle > 0.6 && H.st === 'calm') H.k -= dt / 9;       // an empty trap is light
    if (H.st === 'slack') { if (hit) { H.k += HEAVE; e = 'heave'; } if (hit || H.t < 0) { H.st = 'calm'; H.t = rng.range(0.9, 1.7); } } else if (H.t < 0) {
      if (H.st === 'warn') { H.st = 'tug'; H.t = TUG; H.slid = false; e = 'tug'; } else if (left(H) && H.k > 0.12 && H.k < 0.93) { H.st = 'warn'; H.t = WARN; e = 'warn'; }
    }
  }
  H.k = clamp(H.k, 0, 1); return H.k >= 1 ? 'up' : e;
}

// An eel in her hands. Held it squeezes harder, let go it loosens, and the eel wants now more, now less.
export const BAND = 0.19, FIRST = 3.2, NEXT = 2;              // half the green part; seconds in it until an eel gives up
const SETTLE = 0.9, HOLD = 1.5;                                 // seconds before it counts, and out of the green until she drops it
export const take = (H) => { H.part = 'grip'; H.grab = null; H.grip = { t: 0, v: 0.42, c: 0.42, hard: false, next: 1.3, slip: 0, say: 0, calm: H.tired }; };
export function squeeze(H, hold, dt, rng) {
  const G = H.grip; let e = null; G.t += dt; if (G.t < SETTLE) return null;
  if ((G.next -= dt) < 0) { G.hard = !G.hard; G.next = G.hard ? rng.range(0.6, 1) : rng.range(0.9, 1.6); if (G.hard) e = 'thrash'; }
  G.c += ((G.hard ? 0.64 : 0.4) - G.c) * Math.min(1, dt * 3); G.v = clamp(G.v + (hold ? 0.8 : -0.7) * dt, 0, 1);
  const off = G.v - G.c; G.say = Math.abs(off) <= BAND ? 0 : Math.sign(off);                         // 1: too tight, -1: too loose
  if (G.say) { G.slip += dt / HOLD; G.way = G.say; } else { G.slip = Math.max(0, G.slip - dt * 0.8); G.calm += dt / (H.at ? NEXT : FIRST); }
  if (G.calm >= 1) { H.at++; H.tired = 0; return 'safe'; }
  return G.slip >= 1 ? 'drop' : e;
}

// On the ground, off to the water. The rings meet once in every stretch of the way.
export const BEST = 0.1, NEAR = 0.32, MEET = 1, AFTER = 0.6, STRETCHES = 4, FALL = 0.45;
export const drop = (H) => { H.tired = H.grip.calm; H.part = 'grab'; H.grab = { t: 0, fall: FALL, meet: MEET + 0.25, window: MEET + 0.25 + AFTER, lap: 0, p: 0, way: H.grip.way }; };
export function snatch(H, hit, dt) {
  const B = H.grab; if (B.fall > 0) { B.fall -= dt; return null; }
  B.t += dt; const off = B.t - B.meet, o = Math.abs(off); let e = null;
  if (hit && o <= NEAR) { H.tired = Math.min(0.9, H.tired + (o <= BEST ? 0.45 : 0.25)); B.grade = o <= BEST ? 3 : 2; return 'got'; }
  if (hit || off > AFTER) { e = hit ? (off < 0 ? 'early' : 'late') : 'missed'; B.lap++; B.t = 0; B.meet = MEET; B.window = MEET + AFTER; }
  B.p = Math.min(1, (B.lap + Math.min(1, B.t / B.window)) / STRETCHES);
  if (B.lap < STRETCHES) return e;
  H.part = 'rope'; H.grip = H.grab = null; H.k = 0.55; H.st = 'calm'; H.t = 0.8; H.tired = Math.min(1, H.tired + 0.25); return 'away';
}
