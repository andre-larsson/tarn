// Samples, effects and music. Everything is synthesised at start-up, squeezed
// to 4-bit ADPCM and loaded into the 512 KB of sound memory, at the low sample
// rates that made it all fit. The music driver ticks once per vertical blank.

import { encodeADPCM, adsr } from '../hw/spu.js';
import { Rng } from './rng.js';

const TAU = Math.PI * 2;
const rng = new Rng(2024);
const nz = () => rng.f() * 2 - 1;

// --- Synthesis helpers (offline: this is the "studio", not the console) --------
const make = (n, fn) => { const a = new Float64Array(n); for (let i = 0; i < n; i++) a[i] = fn(i, i / n); return a; };
function lp(a, k) { let y = 0; for (let i = 0; i < a.length; i++) { y += (a[i] - y) * (typeof k === 'function' ? k(i / a.length) : k); a[i] = y; } return a; }
function hp(a, k) { let y = 0; for (let i = 0; i < a.length; i++) { y += (a[i] - y) * k; a[i] -= y; } return a; }
function bp(a, f, q, r) {                        // two-pole resonator; f may move with time
  let y1 = 0, y2 = 0;
  for (let i = 0; i < a.length; i++) {
    const w = (TAU * (typeof f === 'function' ? f(i / a.length) : f)) / r, R = 1 - w / (2 * q), c = 2 * R * Math.cos(w);
    const y = a[i] * (1 - R) + c * y1 - R * R * y2; y2 = y1; y1 = y; a[i] = y;
  }
  return a;
}
const mixIn = (a, b, g = 1, at = 0) => { for (let i = 0; i < b.length && i + at < a.length; i++) a[i + at] += b[i] * g; return a; };
const noise = (n) => make(n, nz);
const env = (a, at, dec, r) => { for (let i = 0; i < a.length; i++) { const t = i / r; a[i] *= Math.min(1, t / at) * Math.exp(-t / dec); } return a; };
// A loop with no seam: every partial fits a whole number of times.
const periodic = (n, parts) => make(n, (i) => { let s = 0; for (const [cyc, amp, ph = 0] of parts) s += amp * Math.sin((TAU * cyc * i) / n + ph); return s; });
const loopNoise = (n, shape) => {                // noise whose end already runs into its beginning
  const m = n + 1400, a = shape(noise(m)), out = a.slice(0, n);
  for (let i = 0; i < 1400; i++) { const t = i / 1400; out[i] = a[i] * Math.sqrt(t) + a[n + i] * Math.sqrt(1 - t); }
  return out;
};

// name -> [sample rate, base note in Hz (0 for effects), envelope, loop?, generator, level]
const E = {
  keys: adsr(0.05, 0.75, 0.35, 0.62, 0.55), pad: adsr(0.62, 0.9, 0.9, -1, 0.74), bass: adsr(0.1, 0.8, 0.55, 0.6, 0.4), pluck: adsr(0.05, 0.9, 0.5, 0.55, 0.6),
  flute: adsr(0.42, 0.8, 0.85, -1, 0.5), hit: adsr(0, 1, 1, -1, 0.3), loop: adsr(0.6, 1, 1, -1, 0.66), bell: adsr(0.02, 0.9, 0.6, 0.55, 0.62), fast: adsr(0.1, 1, 1, -1, 0.35),
};
const DEFS = {
  // Instruments
  epiano: [16000, 261.63, E.keys, false, (r) => make(17920, (i) => { const t = i / r, w = TAU * 261.63 * t; return Math.sin(w + 1.5 * Math.exp(-t * 5) * Math.sin(w)) * Math.exp(-t * 2.2) + 0.32 * Math.sin(w * 14 + 0.4 * Math.sin(w)) * Math.exp(-t * 16) + 0.18 * Math.sin(w * 2) * Math.exp(-t * 3); }), 0.8],
  pluck: [16000, 217.7, E.pluck, false, (r) => {          // plucked string: a delay line that dulls as it rings
    const n = 16800, p = Math.round(r / 220), d = lp(noise(p), 0.55), a = new Float64Array(n); let j = 0, last = 0;
    for (let i = 0; i < n; i++) { const y = d[j]; const f = (y + last) * 0.498; last = y; d[j] = f; a[i] = y; j = (j + 1) % p; }
    return mixIn(a, env(bp(noise(900), 380, 4, r), 0.001, 0.012, r), 0.8);
  }, 0.85],
  pad: [16000, 261.63, E.pad, true, () => { const n = 28 * 420, c = Math.round((261.63 * n) / 16000); const P = []; for (let h = 1; h < 9; h++) for (const d of [-2, 0, 1]) P.push([c * h + d * (h > 3 ? 2 : 1), 0.6 / h ** 1.35, h * 2.1 + d]); return periodic(n, P); }, 0.6],
  choir: [16000, 261.63, E.pad, true, () => { const n = 28 * 420, c = Math.round((261.63 * n) / 16000); const F = [[620, 90], [1040, 120], [2500, 180]]; const P = []; for (let h = 1; h < 16; h++) { const f = 261.63 * h, g = F.reduce((s, [q, w]) => s + Math.exp(-(((f - q) / (w * 2.4)) ** 2)), 0.06) / h ** 0.4; for (const d of [-1, 0, 2]) P.push([c * h + d, g * (d ? 0.6 : 1), h * 1.7 + d * 2]); } return periodic(n, P); }, 0.6],
  flute: [16000, 523.25, E.flute, true, () => { const n = 28 * 320, c = Math.round((523.25 * n) / 16000); const a = periodic(n, [[c, 1], [c * 2, 0.32, 1], [c * 3, 0.12, 2], [c * 4, 0.03], [c - 3, 0.09], [c + 3, 0.09, 2]]); return mixIn(a, loopNoise(n, (x) => bp(x, 1100, 3, 16000)), 0.22); }, 0.6],
  accordion: [16000, 261.63, E.flute, true, () => { const n = 28 * 420, c = Math.round((261.63 * n) / 16000); const P = []; for (let h = 1; h < 14; h++) for (const d of [0, 2]) P.push([c * h + d * Math.ceil(h / 2), (h % 2 ? 0.8 : 0.5) / h ** 0.9, h * 1.3 + d]); return periodic(n, P); }, 0.8],
  bass: [11025, 82.41, E.bass, true, () => { const n = 28 * 134, c = Math.round((82.41 * n) / 11025); return periodic(n, [[c, 1], [c * 2, 0.5, 0.4], [c * 3, 0.24, 1], [c * 4, 0.1, 1.6], [c * 5, 0.05]]); }, 0.95],
  reese: [16000, 82.41, E.bass, true, () => { const n = 28 * 700, c = Math.round((82.41 * n) / 16000); const P = []; for (let h = 1; h < 12; h++) for (const d of [-1, 1, 2]) P.push([c * h + d * Math.ceil(h / 3), 0.8 / h ** 1.2, h + d * 2]); return periodic(n, P); }, 0.75],
  bell: [16000, 523.25, E.bell, false, (r) => make(15680, (i) => { const t = i / r, w = TAU * 523.25 * t; return Math.sin(w) * Math.exp(-t * 3) + 0.5 * Math.sin(w * 3.01) * Math.exp(-t * 6) + 0.32 * Math.sin(w * 5.43) * Math.exp(-t * 11); }), 0.7],
  // Drums
  kick: [16000, 0, E.hit, false, (r) => make(3920, (i) => { const t = i / r; return Math.sin(TAU * (46 * t + 5.2 * (1 - Math.exp(-t * 34)))) * Math.exp(-t * 13) + nz() * 0.3 * Math.exp(-t * 300); }), 1],
  snare: [16000, 0, E.hit, false, (r) => { const a = env(hp(noise(4200), 0.16), 0.0005, 0.07, r); return mixIn(a, make(1800, (i) => Math.sin(TAU * (190 * i / r + 1.1 * (1 - Math.exp(-i / r * 60)))) * Math.exp(-i / r * 26)), 0.75); }, 0.9],
  ghost: [11025, 0, E.hit, false, (r) => env(bp(noise(1400), 1500, 1.2, r), 0.001, 0.028, r), 0.55],
  hat: [22050, 0, E.hit, false, (r) => env(hp(noise(1260), 0.7), 0.0004, 0.016, r), 0.5],
  ohat: [22050, 0, E.hit, false, (r) => env(hp(noise(6160), 0.66), 0.0004, 0.1, r), 0.45],
  ride: [22050, 0, E.hit, false, (r) => env(mixIn(hp(noise(8400), 0.75), make(8400, (i) => [3170, 4210, 5330, 6890].reduce((s, f) => s + Math.sin((TAU * f * i) / r), 0) * 0.16)), 0.0005, 0.16, r), 0.42],
  shaker: [16000, 0, E.hit, false, () => { const a = hp(noise(1680), 0.55); return a.map((v, i) => v * Math.sin(Math.PI * Math.min(1, i / 1500)) ** 2); }, 0.35],
  rim: [16000, 0, E.hit, false, (r) => env(mixIn(bp(noise(980), 1700, 8, r), make(980, (i) => Math.sin((TAU * 820 * i) / r)), 0.6), 0.0004, 0.014, r), 0.7],
  // The tackle
  whoosh: [11025, 0, E.hit, false, (r) => { const a = bp(noise(4760), (t) => 420 + 1500 * Math.sin(Math.PI * t) ** 2, 2.2, r); return a.map((v, i) => v * Math.sin((Math.PI * i) / a.length) ** 2 * 3); }, 0.8],
  splash: [16000, 0, E.hit, false, (r) => { const a = env(lp(noise(14000), (t) => 0.75 - 0.6 * t), 0.004, 0.2, r); for (let k = 0; k < 26; k++) { const f = rng.range(350, 1300), at = 800 + rng.int(9500); mixIn(a, make(760, (i) => Math.sin(TAU * (f * i / r + f * 1.2 * (i / r) ** 2 * 4)) * Math.exp(-i / 190)), 0.24, at); } return a; }, 0.95],
  plop: [16000, 0, E.hit, false, (r) => { const a = make(3360, (i) => { const t = i / r; return Math.sin(TAU * (260 * t + 1500 * t * t)) * Math.exp(-t * 24); }); return mixIn(a, env(lp(noise(2400), 0.4), 0.002, 0.035, r), 0.5); }, 0.85],
  tick: [16000, 0, E.hit, false, (r) => env(mixIn(bp(noise(420), 2600, 5, r), make(420, (i) => Math.sin((TAU * 1900 * i) / r)), 0.3), 0.0003, 0.004, r), 0.6],
  drag: [16000, 0, E.fast, true, (r) => { const n = 28 * 60, a = new Float64Array(n), p = n / 12; for (let k = 0; k < 12; k++) for (let i = 0; i < 90; i++) a[(Math.round(k * p) + i) % n] += (Math.sin((TAU * 2350 * i) / r) + nz() * 0.5) * Math.exp(-i / 22); return a; }, 0.6],
  // Turning the reel: ten clicks of the ratchet over the hum of the gears. The pitch follows the hand.
  reel: [16000, 0, E.fast, true, (r) => { const n = 28 * 200, a = loopNoise(n, (x) => bp(x, 640, 2.5, r)).map((v) => v * 0.5); for (let k = 0; k < 10; k++) for (let i = 0; i < 170; i++) a[(Math.round((k * n) / 10) + i) % n] += (Math.sin((TAU * 2100 * i) / r) + 0.6 * Math.sin((TAU * 3370 * i) / r) + nz() * 0.5) * Math.exp(-i / 34) * (k & 1 ? 0.7 : 1); return a; }, 0.7],
  creak: [11025, 0, E.hit, false, (r) => { let ph = 0; return make(3080, (i, t) => { ph += (150 + 130 * t + 40 * Math.sin(t * 30)) / r; return ((ph % 1) < 0.12 ? 1 : -0.13) * Math.sin(Math.PI * t); }); }, 0.5],
  snap: [22050, 0, E.hit, false, (r) => mixIn(env(noise(1960), 0.0002, 0.008, r), make(1960, (i) => Math.sin(TAU * (1900 * i / r - 12000 * (i / r) ** 2)) * Math.exp(-i / 260)), 0.8), 0.95],
  thud: [11025, 0, E.hit, false, (r) => mixIn(make(1680, (i) => Math.sin(TAU * (88 * i / r)) * Math.exp(-i / 380)), env(lp(noise(900), 0.3), 0.001, 0.02, r), 0.7), 0.9],
  shutter: [16000, 0, E.hit, false, (r) => { const a = new Float64Array(3080); for (const [at, g] of [[0, 1], [420, 0.5], [1900, 0.8]]) mixIn(a, env(hp(noise(520), 0.4), 0.0003, 0.006, r), g, at); return a; }, 0.8],
  // The water in the bottom of the boat, from one side to the other.
  slosh: [11025, 0, E.hit, false, (r) => { const a = bp(noise(7000), (t) => 380 + 260 * Math.sin(t * 9) + 300 * t, 1.6, r); return a.map((v, i) => { const t = i / a.length; return v * (Math.sin(Math.PI * Math.min(1, t * 2.2)) ** 2 + 0.7 * Math.sin(Math.PI * Math.max(0, t * 1.8 - 0.8)) ** 2) * 2.4; }); }, 0.6],
  // Feet, door, fire
  grass: [11025, 0, E.hit, false, (r) => env(bp(noise(1540), 2300, 0.8, r), 0.012, 0.03, r), 0.4],
  wood: [11025, 0, E.hit, false, (r) => mixIn(env(bp(noise(1540), 240, 3, r), 0.001, 0.035, r), make(900, (i) => Math.sin((TAU * 128 * i) / r) * Math.exp(-i / 170)), 0.5), 0.7],
  door: [11025, 0, E.hit, false, (r) => { let ph = 0; const a = make(9800, (i, t) => { ph += (70 + 60 * Math.sin(t * 7) + 90 * t) / r; return ((ph % 1) < 0.1 ? 1 : -0.1) * Math.sin(Math.PI * Math.min(1, t * 1.3)) * 0.6; }); return mixIn(bp(a, 760, 2, r).map((v) => v * 4), make(1400, (i) => (Math.sin((TAU * 92 * i) / r) + nz() * 0.4) * Math.exp(-i / 260)), 0.9, 8300); }, 0.8],
  fire: [11025, 0, E.loop, true, () => { const n = 28 * 700, a = loopNoise(n, (x) => lp(x, 0.05)).map((v) => v * 1.2); for (let k = 0; k < 34; k++) { const at = rng.int(n - 300), g = rng.range(0.2, 1); for (let i = 0; i < 160; i++) a[at + i] += nz() * g * Math.exp(-i / 18); } return a; }, 0.6],
  // The lake
  lap: [11025, 0, E.loop, true, (r) => { const n = 28 * 1500; return loopNoise(n, (x) => bp(x, (t) => 420 + 260 * Math.sin(t * 19) + 120 * Math.sin(t * 44), 1.3, r)).map((v, i) => v * (0.45 + 0.55 * Math.sin((TAU * 3 * i) / n) ** 2 + 0.3 * Math.sin((TAU * 7 * i) / n) ** 4) * 2.4); }, 0.7],
  wind: [8000, 0, E.loop, true, (r) => { const n = 28 * 1100; return loopNoise(n, (x) => bp(x, (t) => 330 + 120 * Math.sin(t * 13), 1.6, r)).map((v, i) => v * (0.6 + 0.4 * Math.sin((TAU * 2 * i) / n)) * 2.6); }, 0.5],
  rain: [16000, 0, E.loop, true, () => loopNoise(28 * 800, (x) => hp(lp(x, 0.6), 0.12)).map((v) => v * (0.75 + rng.f() * 0.25)), 0.5],
  under: [8000, 0, E.loop, true, (r) => { const n = 28 * 1000, a = loopNoise(n, (x) => lp(lp(x, 0.07), 0.07)).map((v) => v * 6); for (let k = 0; k < 16; k++) { const f = rng.range(300, 760), at = rng.int(n - 500); for (let i = 0; i < 420; i++) a[at + i] += Math.sin(TAU * (f * i / r + 900 * (i / r) ** 2)) * Math.exp(-i / 90) * 0.24; } return a; }, 0.75],
  cricket: [16000, 0, E.loop, true, (r) => { const n = 28 * 560, a = new Float64Array(n); for (let k = 0; k < 3; k++) for (let i = 0; i < 560; i++) a[2400 + k * 760 + i] = Math.sin((TAU * 4300 * i) / r) * Math.sin((Math.PI * i) / 560) ** 2; return a; }, 0.3],
  bird1: [16000, 0, E.hit, false, (r) => { const a = new Float64Array(9800); [[0, 3300, 4300], [1700, 3900, 3200], [3300, 3500, 4700], [5200, 4300, 3600], [6800, 4300, 3500]].forEach(([at, f0, f1]) => mixIn(a, make(1250, (i, t) => Math.sin(TAU * ((f0 * i) / r + ((f1 - f0) * t * i) / r / 2)) * Math.sin(Math.PI * t) ** 1.4), 1, at)); return a; }, 0.35],
  bird2: [16000, 0, E.hit, false, (r) => { const a = new Float64Array(11200); [[0, 2350], [3300, 1950], [6400, 2350]].forEach(([at, f]) => mixIn(a, make(2700, (i, t) => Math.sin(TAU * ((f * i) / r) + 0.6 * Math.sin((TAU * 28 * i) / r)) * Math.sin(Math.PI * t) ** 0.8), 1, at)); return a; }, 0.32],
  cuckoo: [11025, 0, E.hit, false, (r) => { const a = new Float64Array(8400); [[0, 690, 2100], [3600, 550, 3000]].forEach(([at, f, n]) => mixIn(a, make(n, (i, t) => (Math.sin((TAU * f * i) / r) + 0.12 * Math.sin((TAU * f * 2 * i) / r)) * Math.sin(Math.PI * t) ** 0.6), 1, at)); return a; }, 0.45],
  loon: [16000, 0, E.hit, false, (r) => { let ph = 0; return make(33600, (i, t) => { const f = t < 0.16 ? 560 + 1500 * t : t < 0.7 ? 800 + 330 * Math.sin((t - 0.16) * 2.9) ** 0.7 : 1120 - 900 * (t - 0.7); ph += (f * (1 + 0.006 * Math.sin((TAU * 6 * i) / r))) / r; return (Math.sin(TAU * ph) + 0.18 * Math.sin(TAU * ph * 2)) * Math.min(1, t * 9) * Math.min(1, (1 - t) * 5); }); }, 0.5],
  // Interface
  move: [16000, 0, E.hit, false, (r) => make(840, (i) => Math.sin((TAU * 880 * i) / r) * Math.exp(-i / 180)), 0.4],
  ok: [16000, 0, E.hit, false, (r) => make(3080, (i) => (Math.sin((TAU * 660 * i) / r) * Math.exp(-i / 500) + (i > 900 ? Math.sin((TAU * 990 * (i - 900)) / r) * Math.exp(-(i - 900) / 600) : 0)) * 0.7), 0.45],
  no: [16000, 0, E.hit, false, (r) => make(2240, (i) => Math.sign(Math.sin((TAU * (220 - i * 0.02) * i) / r)) * 0.5 * Math.exp(-i / 700)), 0.35],
  page: [16000, 0, E.hit, false, (r) => { const a = bp(noise(4200), (t) => 1800 + 1700 * t, 1, r); return a.map((v, i) => v * Math.sin((Math.PI * i) / a.length) * 1.8); }, 0.5],
};

const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const midi = (s) => { const m = /^([A-G])(#|b)?(\d)$/.exec(s); return NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (+m[3] + 1) * 12; };
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

// --- Songs ----------------------------------------------------------------------
// A track is a list of notes "pitch:length" in eighths (or sixteenths for the
// fight); "-" rests, "|" is only there to be read. Chords join with "+".
const A_MEL = 'A4:2 C5:1 B4:1 A4:2 | E5:3 D5:1 C5:2 | C5:2 A4:1 B4:1 C5:2 | B4:3 A4:1 G4:2 | G4:2 C5:1 D5:1 E5:2 | D5:3 C5:1 B4:2 | C5:2 B4:1 A4:1 G#4:2 | A4:4 E4:2';
const B_MEL = 'A4:1 C5:1 F5:3 E5:1 | E5:2 C5:2 G4:2 | B4:1 D5:1 G5:3 F5:1 | E5:4 C5:2 | F5:2 E5:1 D5:1 C5:2 | E5:2 D5:1 C5:1 G4:2 | B4:2 G#4:1 B4:1 E5:2 | A4:6';
const arp = (list) => list.map(([b, x, y, z]) => `${b}:1 ${x}:1 ${y}:1 ${z}:1 ${y}:1 ${x}:1`).join(' | ');
const A_ARP = arp([['A2', 'E3', 'A3', 'C4'], ['A2', 'E3', 'A3', 'C4'], ['F2', 'C3', 'A3', 'C4'], ['G2', 'D3', 'G3', 'B3'], ['C3', 'G3', 'C4', 'E4'], ['B2', 'G3', 'B3', 'D4'], ['A2', 'E3', 'A3', 'C4'], ['E2', 'E3', 'G#3', 'B3']]);
const B_ARP = arp([['F2', 'C3', 'A3', 'C4'], ['C3', 'G3', 'C4', 'E4'], ['G2', 'D3', 'G3', 'B3'], ['A2', 'E3', 'A3', 'C4'], ['F2', 'C3', 'A3', 'C4'], ['C3', 'G3', 'C4', 'E4'], ['E2', 'E3', 'G#3', 'B3'], ['A2', 'E3', 'A3', 'C4']]);
const A_PAD = 'A3+C4+E4:12 | A3+C4+F4:6 | G3+B3+D4:6 | G3+C4+E4:6 | G3+B3+D4:6 | A3+C4+E4:6 | G#3+B3+E4:6';
const B_PAD = 'A3+C4+F4:6 | G3+C4+E4:6 | G3+B3+D4:6 | A3+C4+E4:6 | A3+C4+F4:6 | G3+C4+E4:6 | G#3+B3+E4:6 | A3+C4+E4:6';
const A_BASS = 'A2:6 | A2:4 G2:2 | F2:6 | G2:6 | C3:6 | B2:6 | A2:6 | E2:6', B_BASS = 'F2:6 | C3:6 | G2:6 | A2:6 | F2:6 | C3:6 | E2:6 | A2:6';
const rest = (n) => `-:${n}`;
const DRUM = (s, inst) => ({ inst, steps: s.replace(/[| ]/g, '') });

export const SONGS = {
  title: { bpm: 104, div: 2, loop: 192, tracks: [
    { inst: 'pluck', vol: 0.3, pan: -0.25, notes: `${A_ARP} ${A_ARP} ${B_ARP} ${A_ARP}`.replace(/\| $/, '') },
    { inst: 'flute', vol: 0.3, pan: 0.15, notes: `${rest(48)} ${A_MEL} ${B_MEL} ${rest(48)}` },
    { inst: 'pad', vol: 0.12, notes: `${rest(48)} ${A_PAD} ${B_PAD} ${A_PAD}` },
    { inst: 'bass', vol: 0.34, notes: `${rest(48)} ${A_BASS} ${B_BASS} ${A_BASS}` },
    { inst: 'bell', vol: 0.12, pan: 0.4, notes: `${rest(144)} ${A_MEL}` },
  ] },
  cabin: { bpm: 84, div: 2, loop: 96, tracks: [{ inst: 'pluck', vol: 0.26, pan: -0.15, notes: `${A_ARP} ${B_ARP}` }, { inst: 'epiano', vol: 0.24, pan: 0.2, notes: `${A_MEL} ${B_MEL}` }] },
  day: { bpm: 66, div: 2, loop: 128, tracks: [
    { inst: 'pad', vol: 0.11, notes: 'F3+A3+C4+E4:16 | E3+G3+B3+D4:16 | D3+F3+A3+E4:16 | C3+G3+B3+E4:16 | F3+A3+C4+G4:16 | G3+B3+D4+E4:16 | A3+C4+E4+B4:16 | G3+B3+D4:16' },
    { inst: 'epiano', vol: 0.2, pan: 0.2, notes: `-:3 A4:1 C5:4 -:8 | -:2 B4:1 G4:1 E4:4 -:8 | -:4 F4:1 A4:1 E5:6 -:4 | -:16 | -:3 G4:1 A4:1 C5:3 E5:4 -:4 | -:4 D5:2 B4:6 -:4 | -:2 C5:1 B4:1 A4:4 -:8 | -:16` },
    { inst: 'bass', vol: 0.26, notes: 'F2:12 -:4 | E2:12 -:4 | D2:12 -:4 | C2:12 -:4 | F2:12 -:4 | G2:12 -:4 | A2:12 -:4 | G2:12 -:4' },
  ] },
  night: { bpm: 60, div: 2, loop: 96, tracks: [
    { inst: 'choir', vol: 0.09, notes: 'A2+E3+C4:24 | F2+C3+A3:24 | D3+A3+F4:24 | E3+B3+G#4:24' },
    { inst: 'epiano', vol: 0.17, pan: -0.2, notes: '-:4 E5:2 C5:2 B4:8 -:8 | -:6 A4:2 C5:10 -:6 | -:4 F5:2 E5:2 D5:8 -:8 | -:4 B4:2 D5:2 G#4:10 -:6' },
  ] },
  // The fight: sixteenth notes at 168, a chopped break over a growling bass.
  fight: { bpm: 168, div: 4, loop: 128, tracks: [
    { drum: true, vol: 0.62, parts: [DRUM('x..x......x..... x..x......x..... x..x......x..... x..x...x..x...x.', 'kick'), DRUM('....x..o.o..x..o ....x..o.o..x..o ....x..o.o..x..o ....x..o.ox.x.xx', 'snare'), DRUM('x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x.', 'hat')] },
    { inst: 'reese', vol: 0.33, notes: 'A1:6 A1:4 C2:6 | A1:6 A1:4 G1:6 | F1:6 F1:4 A1:6 | E1:6 E1:4 G1:6 | A1:6 A1:4 C2:6 | A1:6 A1:4 E2:6 | F1:6 G1:4 A1:6 | E1:8 E2:4 D2:4' },
    { inst: 'epiano', vol: 0.2, pan: -0.25, notes: '-:6 A3+C4+E4+G4:3 -:7 | -:3 A3+C4+E4+G4:3 -:10 | -:6 F3+A3+C4+E4:3 -:7 | -:3 E3+G#3+B3+D4:3 -:4 E3+G#3+B3+D4:3 -:3 | -:6 A3+C4+E4+G4:3 -:7 | -:3 A3+C4+E4+B4:3 -:10 | -:6 F3+A3+C4+E4:3 -:7 | -:3 E3+G#3+B3+D4:3 -:4 E3+G#3+B3+F4:6' },
    { inst: 'pad', vol: 0.1, notes: 'A3+C4+E4:32 | F3+A3+C4:16 | E3+G#3+B3:16 | A3+C4+E4:32 | F3+A3+C4:16 | E3+G#3+B3:16' },
    { layer: 1, drum: true, vol: 0.4, parts: [DRUM('x...x...x...x...', 'ride'), DRUM('..x...x...x...x.', 'ohat')] },
    { layer: 1, inst: 'bell', vol: 0.18, pan: 0.3, notes: 'A5:4 C6:2 B5:2 A5:4 E6:6 D6:2 C6:4 -:8 | C6:4 A5:2 B5:2 C6:4 B5:6 A5:2 G#5:4 -:8 | A5:4 C6:2 B5:2 A5:4 E6:6 D6:2 C6:4 -:8 | F6:4 E6:2 D6:2 C6:4 B5:12 -:8' },
  ] },
  caught: { bpm: 126, div: 4, once: true, loop: 32, tracks: [
    { inst: 'bell', vol: 0.24, notes: 'C5:2 E5:2 G5:2 C6:4 A5:2 C6:8' }, { inst: 'epiano', vol: 0.2, notes: 'E4+G4+C5:6 F4+A4+C5:6 E4+G4+C5+E5:16' },
    { inst: 'bass', vol: 0.27, notes: 'C3:6 F2:6 C2:14' }, { drum: true, vol: 0.34, parts: [DRUM('x.....x.....x...................', 'kick'), DRUM('......x.....x.x.................', 'snare')] }] },
  entry: { bpm: 126, div: 4, once: true, loop: 64, tracks: [
    { inst: 'bell', vol: 0.24, notes: 'C5:2 E5:2 G5:2 C6:4 A5:2 F5:2 A5:2 C6:2 F6:6 E6:2 D6:4 G5:2 B5:2 D6:2 E6:14' }, { inst: 'flute', vol: 0.18, pan: 0.2, notes: 'G4:6 C5:4 -:2 A4:6 C5:6 D5:12 E5:16' },
    { inst: 'epiano', vol: 0.2, notes: 'E4+G4+C5:12 F4+A4+C5:12 G4+B4+D5:12 E4+G4+C5+E5:20' }, { inst: 'bass', vol: 0.27, notes: 'C3:12 F2:12 G2:12 C2:20' },
    { drum: true, vol: 0.34, parts: [DRUM('x.....x.....x.....x.....x.....x.....x...........................', 'kick'), DRUM('......x...........x...........x.x.x.x...........................', 'snare')] }] },
  lost: { bpm: 100, div: 4, once: true, loop: 24, tracks: [{ inst: 'epiano', vol: 0.24, notes: 'E4+A4:3 D4+G#4:3 C4+G4:3 B3+F#4:9' }, { inst: 'bass', vol: 0.27, notes: 'A2:3 G#2:3 G2:3 F#2:9' }] },
};
// The ålagille: a waltz in C for Nils's accordion, sixteen bars.
const WALTZ = (list) => list.map(([b, c]) => [`${b}:2 -:4`, `-:2 ${c}:1 -:1 ${c}:1 -:1`]);
const DANCE = WALTZ([['C3', 'E3+G3+C4'], ['G2', 'E3+G3+C4'], ['G2', 'F3+G3+B3'], ['D3', 'F3+G3+B3'], ['G2', 'F3+G3+B3'], ['B2', 'F3+G3+B3'], ['C3', 'E3+G3+C4'], ['G2', 'E3+G3+C4'], ['F2', 'F3+A3+C4'], ['A2', 'F3+A3+C4'], ['C3', 'E3+G3+C4'], ['A2', 'E3+A3+C4'], ['D3', 'F3+A3+D4'], ['G2', 'F3+G3+B3'], ['C3', 'E3+G3+C4'], ['G2', 'E3+G3+C4']]);
SONGS.feast = { bpm: 156, div: 2, loop: 192, tracks: [
  { inst: 'accordion', vol: 0.2, pan: 0.15, notes: `G4:2 E5:2 E5:2 | E5:1 D5:1 C5:2 E5:2 | D5:2 B4:2 G4:2 | D5:4 -:2 | G4:2 D5:2 D5:2 | D5:1 C5:1 B4:2 D5:2 | C5:2 G4:2 E4:2 | C5:4 -:2 | A4:2 C5:2 F5:2 | F5:1 E5:1 D5:2 C5:2 | G4:2 C5:2 E5:2 | E5:2 D5:1 C5:1 A4:2 | D5:2 F5:2 A5:2 | G5:2 F5:1 D5:1 B4:2 | C5:2 E5:2 G5:2 | C5:4 -:2 | ${rest(96)}` },
  { inst: 'flute', vol: 0.2, pan: -0.2, notes: `${rest(96)} | E5:3 F5:1 G5:2 | G5:2 E5:2 C5:2 | F5:3 E5:1 D5:2 | B4:4 -:2 | D5:3 E5:1 F5:2 | F5:2 D5:2 B4:2 | E5:3 D5:1 C5:2 | G4:4 -:2 | A4:2 C5:2 F5:2 | A5:2 F5:2 C5:2 | G5:3 E5:1 C5:2 | A4:4 C5:2 | F5:2 E5:1 D5:1 A4:2 | B4:2 D5:2 F5:2 | E5:2 D5:2 B4:2 | C5:4 -:2` },
  { inst: 'pluck', vol: 0.2, pan: -0.1, notes: [...DANCE, ...DANCE].map((d) => d[1]).join(' | ') }, { inst: 'bass', vol: 0.26, notes: [...DANCE, ...DANCE].map((d) => d[0]).join(' | ') },
] };
SONGS.credits = { ...SONGS.title };

function parse(tr) {
  const out = [];
  let at = 0;
  for (const w of tr.notes.split(/\s+/)) {
    if (!w || w === '|') continue;
    const [p, l] = w.split(':'), len = +l;
    if (p !== '-') out.push({ at, len, keys: p.split('+').map(midi) });
    at += len;
  }
  return { ev: out, len: at };
}

export class Sound {
  constructor(spu) {
    this.spu = spu; this.S = {}; this.names = Object.keys(DEFS); this.loaded = 0;
    this.loops = {}; this.song = null; this.vol = { music: 1, fx: 1 }; this.duck = 1; this.duckTo = 1; this.layer = 0; this.frame = 0;
    this.rng = new Rng(5); this.birdIn = 60; this.loonIn = 700;
  }

  // One sample per call, so the loading screen has something to count.
  loadNext() {
    const name = this.names[this.loaded];
    if (!name) return false;
    const [rate, base, e, loop, gen, level] = DEFS[name], a = gen(rate);
    let pk = 1e-6; for (const v of a) pk = Math.max(pk, Math.abs(v));
    const n = loop ? Math.floor(a.length / 28) * 28 : a.length, pcm = new Int16Array(n);
    for (let i = 0; i < n; i++) pcm[i] = Math.round((a[i] / pk) * 30000 * level);
    this.S[name] = { name, rate, base, env: e, addr: this.spu.upload(encodeADPCM(pcm, loop ? 0 : -1)) };
    this.loaded++;
    return this.loaded < this.names.length;
  }

  fx(name, o = {}) {
    const s = this.S[name];
    if (!s) return null;
    return this.spu.key(s, { pitch: Math.round(4096 * (o.pitch || 1)), vol: (o.vol === undefined ? 0.6 : o.vol) * this.vol.fx, pan: o.pan || 0, rev: o.rev !== false, tag: o.tag || 1, env: o.env || null });
  }

  // A looped background sound with a volume that glides.
  bed(name, vol, pitch = 1, pan = 0) {
    const l = this.loops[name] || (this.loops[name] = { v: null, vol: 0 });
    l.to = vol * this.vol.fx; l.pitch = pitch; l.pan = pan;
  }
  beds(want) { for (const k of Object.keys(this.loops)) if (!(k in want)) this.bed(k, 0); for (const [k, v] of Object.entries(want)) if (Array.isArray(v)) this.bed(k, ...v); else this.bed(k, v); }

  play(name) {
    if (this.song && this.song.name === name && !this.song.done) return;
    this.stop();
    if (!name) return;
    const def = SONGS[name];
    this.song = { name, def, t: 0, step: -1, held: [], tracks: def.tracks.map((t) => (t.drum ? { ...t } : { ...t, ...parse(t) })), done: false };
  }
  stop() { this.spu.stopTag(9); this.song = null; }

  // Called once per 1/60 s from the mixer.
  tick() {
    this.frame++;
    this.duck += (this.duckTo - this.duck) * 0.04;
    for (const [name, l] of Object.entries(this.loops)) {
      l.vol += (l.to - l.vol) * (name === 'reel' ? 0.35 : name === 'drag' ? 0.2 : 0.06);      // the reel stops when the hand does
      if (l.vol > 0.004 && (!l.v || !l.v.on || l.v.sample !== this.S[name])) l.v = this.S[name] ? this.spu.key(this.S[name], { vol: 0, tag: 7, rev: false }) : null;
      if (l.v && l.v.on && l.v.sample === this.S[name]) {
        l.v.vl = l.vol * Math.min(1, 1 - l.pan); l.v.vr = l.vol * Math.min(1, 1 + l.pan);
        l.v.pitch = Math.max(1, Math.round((4096 * l.pitch * l.v.sample.rate) / 44100));
        if (l.vol <= 0.004) { l.v.on = false; l.v = null; }
      }
    }
    const s = this.song;
    if (!s || s.done) return;
    const g = this.vol.music * this.duck;
    s.t += (s.def.bpm / 60) * s.def.div / 60;
    for (const h of s.held) if (h.v.on && s.t >= h.end && !h.off) { h.off = true; this.spu.off(h.v); }
    s.held = s.held.filter((h) => !h.off);
    const step = Math.floor(s.t);
    while (s.step < step) {
      s.step++;
      const at = s.step % s.def.loop;
      if (s.def.once && s.step >= s.def.loop) { s.done = true; return; }
      for (const t of s.tracks) {
        if (t.layer && this.layer < t.layer) continue;
        if (t.drum) {
          for (const p of t.parts) { const c = p.steps[at % p.steps.length]; if (c !== '.') this.spu.key(this.S[c === 'o' ? 'ghost' : p.inst], { vol: t.vol * g * (c === 'o' ? 0.6 : p.inst === 'hat' && at % 4 ? 0.45 : 0.8), pan: p.inst === 'hat' ? 0.25 : 0, rev: p.inst === 'snare', tag: 9 }); }
          continue;
        }
        const smp = this.S[t.inst];
        for (const e of t.ev) {
          if (e.at !== at % t.len) continue;
          e.keys.forEach((k, i) => { const v = this.spu.key(smp, { pitch: (4096 * hz(k)) / smp.base, vol: t.vol * g, pan: (t.pan || 0) + (e.keys.length > 1 ? (i / (e.keys.length - 1) - 0.5) * 0.4 : 0), tag: 9 }); s.held.push({ v, end: s.step + e.len * 0.96 }); });
        }
      }
    }
  }

  // Birds by day, a loon at the edges of it.
  nature(hour, rain) {
    if (--this.birdIn <= 0) {
      this.birdIn = 90 + this.rng.int(420);
      if (hour > 6 && hour < 19 && rain < 0.4) this.fx(this.rng.f() < 0.5 ? 'bird1' : 'bird2', { vol: this.rng.range(0.1, 0.3), pan: this.rng.range(-0.8, 0.8), pitch: this.rng.range(0.85, 1.15) });
    }
    if (--this.loonIn <= 0) {
      this.loonIn = 1300 + this.rng.int(2200);
      if (hour < 7.5 || hour > 18.5) this.fx('loon', { vol: 0.26, pan: this.rng.range(-0.5, 0.5), pitch: this.rng.range(0.92, 1.06) });
    }
  }
}
