// Light through the day. A handful of hand-picked moments, blended.
import { rgb, lerpRgb } from '../lib/gfx.js';
import { rsin, rcos } from '../hw/gte.js';
import { moonAt } from './night.js';

// hour, sky top, horizon, fog, tint, fog from/to (m), stars, lamps, sun glow
const KEYS = [
  [0, [8, 12, 34], [24, 38, 68], [20, 32, 54], [56, 68, 110], 9, 60, 1, 1, 0],
  [5.2, [14, 20, 50], [54, 58, 92], [42, 48, 74], [64, 74, 112], 8, 54, 0.8, 1, 0],
  [6.4, [58, 74, 124], [240, 164, 138], [190, 152, 150], [124, 108, 118], 5, 44, 0.1, 0.5, 70],
  [7.7, [92, 138, 198], [246, 218, 180], [204, 196, 186], [138, 128, 114], 8, 56, 0, 0, 40],
  [10, [66, 118, 196], [196, 212, 226], [176, 194, 204], [146, 138, 122], 18, 90, 0, 0, 14],
  [14, [60, 112, 194], [194, 210, 224], [174, 192, 204], [150, 142, 124], 20, 94, 0, 0, 10],
  [17.4, [84, 122, 192], [248, 210, 150], [212, 188, 152], [158, 134, 102], 16, 80, 0, 0, 40],
  [19.1, [66, 66, 128], [252, 138, 80], [190, 114, 92], [142, 100, 84], 12, 70, 0, 0.6, 90],
  [20.5, [20, 26, 68], [106, 76, 108], [64, 56, 86], [76, 74, 106], 10, 62, 0.6, 1, 20],
  [24, [8, 12, 34], [24, 38, 68], [20, 32, 54], [56, 68, 110], 9, 60, 1, 1, 0],
];
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => rgb(mix(a[0], b[0], t) | 0, mix(a[1], b[1], t) | 0, mix(a[2], b[2], t) | 0);

export function envAt(hour, cloud = 0, day = 0) {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (KEYS[i + 1][0] <= h) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = (h - a[0]) / (b[0] - a[0]);
  const e = {
    top: mix3(a[1], b[1], t), hor: mix3(a[2], b[2], t), fog: mix3(a[3], b[3], t), tint: mix3(a[4], b[4], t),
    near: mix(a[5], b[5], t) * 128, far: mix(a[6], b[6], t) * 128, stars: mix(a[7], b[7], t), lamp: mix(a[8], b[8], t), glow: mix(a[9], b[9], t),
    hour: h, cloud,
  };
  const up = (h - 6.4) / 12.8;                    // up in the east, over the sea
  e.sunUp = up > -0.03 && up < 1.03;
  e.sunYaw = Math.round(1010 + up * 2070) & 4095;
  e.sunPitch = Math.round(Math.max(-40, rsin(Math.round(Math.max(0, Math.min(1, up)) * 2048)) * 0.1));
  e.moon = day ? moonAt(day, h) : { up: true, phase: 0.5, yaw: 2600, pitch: 420 };     // on the title screen it is always full
  if (cloud > 0) {
    const l = (((e.fog & 255) + ((e.fog >> 8) & 255) + ((e.fog >> 16) & 255)) / 3) | 0, g = rgb(l * 0.9 | 0, l * 0.96 | 0, l);
    const k = Math.round(cloud * 3300);
    e.top = lerpRgb(e.top, g, k); e.hor = lerpRgb(e.hor, g, k); e.fog = lerpRgb(e.fog, g, k);
    const tl = (((e.tint & 255) + ((e.tint >> 8) & 255) + ((e.tint >> 16) & 255)) / 3 * (1 - cloud * 0.16)) | 0;
    e.tint = lerpRgb(e.tint, rgb(tl * 0.96 | 0, tl, tl * 1.04 | 0), k);
    e.glow *= 1 - cloud; e.stars *= 1 - cloud; e.far *= 1 - cloud * 0.2;
  }
  // Three lights for the figures: the sun or moon, the sky, and a bounce.
  const y = e.sunUp ? e.sunYaw : 2600, sp = e.sunUp ? Math.max(300, e.sunPitch) : 700;
  e.dirs = [(rsin(y) * rcos(sp)) >> 12, -rsin(sp), (rcos(y) * rcos(sp)) >> 12, 0, -4096, 0, 0, 4096, 0];
  const T = [e.tint & 255, (e.tint >> 8) & 255, (e.tint >> 16) & 255];
  const s = e.sunUp ? 0.82 - cloud * 0.4 : 0.5;
  e.cols = [T[0] * s, T[1] * s * 0.94, T[2] * s * 0.82, T[0] * 0.22, T[1] * 0.25, T[2] * 0.32, T[0] * 0.05, T[1] * 0.08, T[2] * 0.06];
  e.back = [T[0] * 0.36, T[1] * 0.37, T[2] * 0.42];
  return e;
}

// Under water: green-brown and short-sighted, darker with depth and dusk.
export function envUnder(e, depth) {
  const l = ((e.tint & 255) * 0.3 + ((e.tint >> 8) & 255) * 0.5 + ((e.tint >> 16) & 255) * 0.2) / 140;
  const k = Math.max(0.3, 1 - depth * 0.055) * (0.35 + 0.65 * l);
  const c = (r, g, b) => rgb(Math.min(255, r * k) | 0, Math.min(255, g * k) | 0, Math.min(255, b * k) | 0);
  const T = [118 * k, 142 * k, 120 * k];
  return {
    ...e, fog: c(38, 84, 78), top: c(120, 176, 150), hor: c(38, 84, 78), tint: c(118, 142, 116), near: 1.5 * 128, far: 15 * 128, under: true,
    light: k, dirs: [600, -4000, 500, 0, -4096, 0, 0, 4096, 0],
    cols: [T[0] * 0.8, T[1] * 0.8, T[2] * 0.7, T[0] * 0.2, T[1] * 0.2, T[2] * 0.2, T[0] * 0.1, T[1] * 0.1, T[2] * 0.1], back: [T[0] * 0.5, T[1] * 0.55, T[2] * 0.55],
  };
}
