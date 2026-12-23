// Moon and weather, and what a night brings into the eel trap.
//
// Grown eels leave the lake for the sea on dark autumn nights. The moon is the real
// one of September 1998: day 1 is the 10th, four nights after it was full, and it is
// new on the 20th. Rain clouds hide it as well. Nothing is left to chance: a player
// who looks at the sky can tell a good night from a bad one.
const TAU = Math.PI * 2, MONTH = 29.53, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function weatherAt(day, hour) {          // the same three days, over and over
  const d = day % 3, h = hour, bell = (a, b, x = h) => clamp(Math.min(x - a, b - x) / 1.2, 0, 1);
  const night = d === 2 ? bell(21.5, 28.6) : d === 0 ? bell(21.5, 28.6, h + 24) : 0;     // rain after ten, until dawn
  if (d === 2) return { cloud: Math.max(0.15, bell(9, 17), night), rain: Math.max(bell(10.5, 15.5), night) };
  if (d === 0) return { cloud: Math.max(0.35 + bell(5, 14) * 0.4, night), rain: night };
  return { cloud: 0, rain: 0 };
}

const RISE = 6.6;                               // hours from rising to its highest point
export function moonAt(day, hour) {
  const age = (((18.74 + day - 1 + hour / 24) % MONTH) + MONTH) % MONTH, phase = age / MONTH, top = 12.8 + phase * 24;
  const a = ((((hour - top + 12) % 24) + 24) % 24) - 12;                                 // hours past its highest point
  return { phase, lit: (1 - Math.cos(TAU * phase)) / 2, up: Math.abs(a) < RISE, yaw: Math.round(2048 + (a / RISE) * 1040) & 4095, pitch: Math.round(Math.cos((a / RISE) * Math.PI / 2) * 420), rise: (top - RISE + 48) % 24, set: (top + RISE) % 24 };
}

// A night belongs to the day it began on, and ends at five in the morning.
export const DAWN = 5;
export const nightOf = (day, hour) => (hour < DAWN ? day - 1 : day);
const hours = (n) => Array.from({ length: 19 }, (_, i) => { const h = 20 + i / 2; return h < 24 ? [n, h] : [n + 1, h - 24]; });

export function night(n) {
  let light = 0, rain = 0, cloud = 0, up = 0;
  const H = hours(n);
  for (const [d, h] of H) { const w = weatherAt(d, h), m = moonAt(d, h); rain += w.rain / H.length; cloud += w.cloud / H.length; if (m.up) { up++; light += m.lit * (1 - w.cloud * 0.8) / H.length; } }
  return { light, rain, cloud, up: up / H.length, moon: moonAt(n + 1, 0), eel: 1 - light + rain * 0.5 > 0.85 };
}

// Lifted on `now` after being set on night `from`: the best night in between counts.
export function catchOf(from, now) {
  let best = null;
  for (let n = Math.max(from, now - 20); n < now; n++) { const q = night(n); if (!best || q.light - q.rain < best.light - best.rain) best = { ...q, n }; }
  if (!best) return null;
  // One on a night that is only just dark enough, two in the dark, three in the dark and the rain.
  const score = 1 - best.light + best.rain * 0.5, count = !best.eel ? 0 : score > 1.15 ? 3 : score > 0.95 ? 2 : 1;
  const kgs = Array.from({ length: count }, (_, i) => Math.round((0.6 + (((Math.imul(best.n + 11 + i * 97, 2654435761) >>> 0) % 1000) / 1000) * 0.55 + best.rain * 0.45) * 100) / 100);
  return { kgs, kg: Math.max(0, ...kgs), light: best.light };
}

const hm = (h) => { const m = Math.round(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
// What she sees when she looks up before a night: two short lines.
export function forecast(n) {
  const q = night(n), m = q.moon, size = m.lit > 0.95 ? 'Full' : m.lit > 0.6 ? 'Large' : m.lit > 0.4 ? 'Half' : m.lit > 0.15 ? 'Small' : 'Thin';
  const moon = m.lit < 0.03 || q.up < 0.06 ? 'No moon' : q.up > 0.92 ? `${size} moon, all night` : m.phase > 0.5 ? `${size} moon from ${hm(m.rise)}` : `${size} moon until ${hm(m.set)}`;
  return { moon, sky: q.rain > 0.3 ? 'Rain until dawn' : q.cloud > 0.15 ? 'Some cloud, no rain' : 'Clear sky', phase: m.phase };
}
