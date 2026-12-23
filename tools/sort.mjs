// Is everything painted in the right order? There is no depth buffer, so a door
// can end up behind the wall it hangs on. This tool draws each solid object in a
// colour of its own, draws the same scene once more with a real depth buffer,
// and counts the pixels that disagree.
// Usage: node tools/sort.mjs [picture.png]
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Game } from '../src/game/game.js';
import { Play } from '../src/game/play.js';
import { Sim } from '../src/game/sim.js';
import { OT, rgb } from '../src/lib/gfx.js';
import { BODY, FISH } from '../src/game/actor.js';
import * as W from '../src/game/world.js';
import { envAt } from '../src/game/env.js';
import { TEX } from '../src/lib/tex.js';
import { Sheet } from './png.mjs';

const M = 128, WID = 320, HEI = 240;
const NAMES = new Map(Object.entries(BODY).map(([k, m]) => [m, `Linda's ${k}`]));
for (const [k, m] of Object.entries(FISH)) NAMES.set(m, `fish (${k})`);
NAMES.set(W.BOAT, 'sunk boat'); NAMES.set(W.AFLOAT, 'boat'); NAMES.set(W.BILGE, 'water in the boat'); W.OAR.forEach((m) => NAMES.set(m, 'oar'));
W.PROPS.forEach((p) => NAMES.set(p.model, p.name));
for (const m of W.LANDMESH) NAMES.set(m, 'ground');
for (const r of W.ROCKS) NAMES.set(r.model, 'rock');
const SOLID = new Set([W.BOAT, W.AFLOAT, ...W.PROPS.map((p) => p.model)]), TEXNAME = new Map(Object.entries(TEX).map(([k, t]) => [t, k]));

export function newGame() {
  const G = new Game({ assets: {}, store: { getItem: () => null, setItem() {}, removeItem() {} }, seed: 5 });
  while (G.snd.loadNext()); G.fadeK = 0;
  const s = new Sim(77), p = new Play(G, s); G.screen = p; s.hour = 12;
  return { G, s, p };
}

// Runs `paint` with every solid model in flat colours, and rasterises the same
// models with a depth buffer. Sprites, terrain and water stay out of it.
export function compare(G, paint) {
  const g = G.g, sc = G.sc, ids = [''], seen = new Map(), zb = new Float32Array(WID * HEI).fill(Infinity), ref = new Uint16Array(WID * HEI);
  const real = { draw: g.draw, billboard: g.billboard, line3: g.line3, dither: g.t.dither, clut: g.t.clutFog };
  
  g.t.dither = false;
  g.billboard = () => {}; g.line3 = () => {};
  g.draw = function (model, mt, o = {}) {
    if ((o.sec && o.sec !== OT.WORLD) || model.faces.some((f) => f.semi)) return;
    const name = NAMES.get(model); if (!name) return;
    // On scenery every flat surface counts on its own: a roof and the logs right under it are one
    // object, but if they swap, it shows. Pieces of the same surface share a colour.
    const flat = SOLID.has(model) ? planes(model) : null;
    const faces = model.faces.map((f, n) => {
      const label = f.part ? `${name}, ${f.part}` : flat ? `${name}, ${flat[n]}` : name; let id = seen.get(label); if (!id) { id = ids.push(label) - 1; seen.set(label, id); }
      const c = rgb((id & 31) << 3 | 4, (id >> 5 & 31) << 3 | 4, 0xfc);
      raster(o.v || model.v, f, mt, id, g.gte.H, zb, ref);
      return { ...f, tex: null, uv: null, c: [c, c, c, c], lod: false };
    });
    real.draw.call(g, { v: model.v, faces }, mt, { ...o, lit: false, noFog: true, tint: 0x808080 });
  };
  try { g.begin(); g.clearColor = 0; paint(sc); g.end({ clear: true }); } finally { g.draw = real.draw; g.billboard = real.billboard; g.line3 = real.line3; g.t.dither = real.dither; }
  const V = G.gpu.vram, by = g.buf ? 240 : 0, got = new Uint16Array(WID * HEI);
  for (let y = 0; y < HEI; y++) for (let x = 0; x < WID; x++) { const v = V[(by + y) * 1024 + x]; got[y * WID + x] = (v >> 10 & 31) === 31 ? (v & 31) | (v >> 5 & 31) << 5 : 0; }
  // Edges differ by a pixel anyway; only count where the neighbours agree.
  const wrong = new Map(); let bad = 0, all = 0; const inside = (A, i) => { const v = A[i]; return A[i - 1] === v && A[i + 1] === v && A[i - WID] === v && A[i + WID] === v; };
  const marks = new Uint8Array(WID * HEI);
  for (let y = 1; y < HEI - 1; y++) for (let x = 1; x < WID - 1; x++) {
    const i = y * WID + x; if (!ref[i] || !inside(ref, i)) continue; all++;
    if (got[i] === ref[i] || !inside(got, i)) continue;
    bad++; marks[i] = 1; const k = `${ids[got[i]] || 'nothing'} over ${ids[ref[i]]}`; wrong.set(k, (wrong.get(k) || 0) + 1);
  }
  return { bad, all, wrong, ref, got, marks };
}

// Names the plane of each face: which way it looks, how far out it is, and its texture.
const PLANES = new Map();
function planes(model) {
  let out = PLANES.get(model); if (out) return out;
  const v = model.v, P = (i) => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]];
  out = model.faces.map((f) => {
    const [a, b, c] = f.i.slice(0, 3).map(P), u = b.map((q, i) => q - a[i]), w = c.map((q, i) => q - a[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1, m = n.map((q) => q / l);
    const way = Math.abs(m[1]) > 0.8 ? (m[1] > 0 ? 'top' : 'underside') : Math.abs(m[0]) > Math.abs(m[2]) ? (m[0] > 0 ? 'side +x' : 'side -x') : m[2] > 0 ? 'side +z' : 'side -z';
    return `${way} at ${((m[0] * a[0] + m[1] * a[1] + m[2] * a[2]) / M).toFixed(1)}${f.tex ? ` (${TEXNAME.get(f.tex) || '?'})` : ''}`;
  });
  PLANES.set(model, out); return out;
}

function raster(v, f, mt, id, H, zb, out) {
  const m = mt.m, t = mt.t, P = f.i.map((q) => { const x = v[q * 3], y = v[q * 3 + 1], z = v[q * 3 + 2]; return [t[0] + (m[0] * x + m[1] * y + m[2] * z) / 4096, t[1] + (m[3] * x + m[4] * y + m[5] * z) / 4096, t[2] + (m[6] * x + m[7] * y + m[8] * z) / 4096]; });
  const tris = P.length === 4 ? [[P[0], P[1], P[2]], [P[1], P[3], P[2]]] : [P];
  for (const tri of tris) {
    // Cut at 20 units in front of the lens.
    let q = []; tri.forEach((a, i) => { const b = tri[(i + 1) % 3], ia = a[2] > 20, ib = b[2] > 20; if (ia) q.push(a); if (ia !== ib) { const k = (20 - a[2]) / (b[2] - a[2]); q.push(a.map((c, j) => c + (b[j] - c) * k)); } });
    if (q.length < 3) continue;
    q = q.map((p) => [160 + p[0] * H / p[2], 120 + p[1] * H / p[2], 1 / p[2]]);
    for (let k = 1; k + 1 < q.length; k++) {
      const [a, b, c] = [q[0], q[k], q[k + 1]], ar = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(ar) < 1e-6 || (ar < 0 && !f.both)) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))), x1 = Math.min(WID - 1, Math.floor(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))), y1 = Math.min(HEI - 1, Math.floor(Math.max(a[1], b[1], c[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const w0 = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / ar, w1 = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / ar, w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = 1 / (w0 * a[2] + w1 * b[2] + w2 * c[2]), i = y * WID + x; if (z < zb[i]) { zb[i] = z; out[i] = id; }
      }
    }
  }
}

// --- What to look at ----------------------------------------------------------------
const ground = (x, z) => W.floorAt(x, z);
export const VIEWS = {
  'Linda, every pose': function* ({ G, p }) {
    const m = p.angler;
    for (const [name, frames] of Object.entries(G.POSES || {})) for (let f = 0; f < frames.length; f += 2) for (let a = 0; a < 16; a++) for (const lift of [0.4, 1.4]) {
      yield { name: `${name} ${f} from ${a * 22.5}`, paint: (sc) => { const yaw = a * 256, d = 2.6; m.x = 0; m.z = 0; m.y = -3 * M; m.yaw = 0; m.pose = frames[f].slice(); sc.setEnv(envAt(12), false); Object.assign(sc.cam, { x: -Math.sin(yaw * Math.PI / 2048) * d * M | 0, z: -Math.cos(yaw * Math.PI / 2048) * d * M | 0, y: -(3 + 0.6 + lift) * M | 0, yaw, pitch: Math.round(lift * 180 - 60), roll: 0 }); G.gte.H = 280; sc.cam.update(); m.draw(sc); } };
    }
  },
  'the cabin, walking round it': function* () {
    const C = W.CABIN;
    for (let a = 0; a < 48; a++) for (const d of [5.5, 8, 13]) {
      const t = a / 48 * Math.PI * 2, x = C.x + Math.cos(t) * d, z = C.z + Math.sin(t) * d;
      for (const off of [-150, 0, 150]) yield { name: `cabin from ${a * 7.5} at ${d} m`, paint: (sc) => { Object.assign(sc.cam, { x: x * M | 0, y: -(ground(x, z) + 2.1) * M | 0, z: z * M | 0, yaw: (Math.round(Math.atan2(C.x - x, C.z - z) * 2048 / Math.PI) + off) & 4095, pitch: 90, roll: 0 }); sc.setEnv(envAt(12), false); G0.gte.H = 280; sc.outdoor({}); } };
    }
  },
  // Linda stands on every side of every object on land, and the camera follows her as in the game.
  'close to every object': function* ({ s, p }) {
    const seen = new Set();
    for (const P of W.PROPS) {
      const px = P.x / M, pz = P.z / M; if (/stake|jetty|cabin/.test(P.name) || (P.name === 'bridge' && seen.has(P.name + Math.round(px / 9)))) continue; seen.add(P.name + Math.round(px / 9));
      const v = P.model.v; let far = 0, mx = 0, mz = 0; for (let i = 0; i < v.length; i += 3) { mx += v[i]; mz += v[i + 2]; } mx /= v.length / 3; mz /= v.length / 3; for (let i = 0; i < v.length; i += 3) far = Math.max(far, Math.hypot(v[i] - mx, v[i + 2] - mz) / M);
      const q = P.ry * Math.PI / 2048, cx = px + (mx * Math.cos(q) + mz * Math.sin(q)) / M, cz = pz + (mz * Math.cos(q) - mx * Math.sin(q)) / M;
      for (let a = 0; a < 16; a++) for (const d of [0.55, 1.3, 2.6]) for (const off of [-700, 0, 700, 2048]) {
        const t = a * Math.PI / 8, x = cx + Math.cos(t) * (far * 0.8 + d), z = cz + Math.sin(t) * (far * 0.8 + d); if (!s.canStand(x, z)) continue;
        yield { name: `${P.name} from ${a * 22.5}, ${d} m, turned ${off}`, paint: () => { s.x = x; s.z = z; s.yaw = (Math.round(Math.atan2(cx - x, cz - z) * 2048 / Math.PI) + off) & 4095; s.mode = 'walk'; s.speed = 0; p.camp = null; p.place(); p.angler.play('idle'); p.angler.pose = G0.POSES.idle[0].slice(); for (let i = 0; i < 3; i++) p.camera && p.camera(); p.draw(); } };
      }
    }
  },
  // In the boat, at every part of a stroke, and standing up to fish towards every side.
  'in the boat': function* ({ s, p }) {
    const at = (yaw) => { s.board(); s.events.length = 0; Object.assign(s.boat, { x: 4, z: 3, yaw, l: 1, r: 1 }); s.x = 4; s.z = 3; s.yaw = yaw; };
    for (let k = 0; k < 10; k++) for (let a = 0; a < 16; a += 2) for (const [back, up, side] of [[5.3, 2.75, 0.5], [-4.6, 2, 0.4]]) yield { name: `rowing, stroke ${k / 10}, facing ${a * 22.5}, lens at ${back}`, paint: (sc) => { at(a * 256); s.boat.ph = k / 10; p.place(); for (let i = 0; i < 8; i++) { p.animate(); p.camera(); } const f = [Math.sin(a * Math.PI / 8), Math.cos(a * Math.PI / 8)]; Object.assign(p.camp, { p: [s.x - f[0] * back + f[1] * side, up, s.z - f[1] * back - f[0] * side], t: [s.x, 0.75, s.z] }); p.camera(); p.draw(sc); } };
    for (const mode of ['ready', 'fight']) for (let b = 0; b < 16; b += 2) for (let a = 0; a < 16; a += 2) yield { name: `${mode}, boat ${b * 22.5}, facing ${a * 22.5}`, paint: () => { at(b * 256); s.yaw = a * 256; s.mode = mode; s.lx = s.x + Math.sin(a * Math.PI / 8) * 8; s.lz = s.z + Math.cos(a * Math.PI / 8) * 8; s.ly = 0.6; s.fight = mode === 'fight' ? { f: { sp: { id: 'zander' }, kg: 2, x: s.lx, z: s.lz, y: 0.6, yaw: 0, ph: 0 }, a: a * 256, near: 2.9, d: 8, T: 50, S: 0.5, st: 'rest', dir: 1, t: 9, wind: 0, jumpY: 0 } : null; p.place(); p.seat = 0; for (let i = 0; i < 10; i++) { p.animate(); p.camera(); } p.draw(); s.fight = null; s.mode = 'row'; } };
    s.aboard = false; s.mode = 'walk'; Object.assign(s.boat, W.MOORING);
  },
  'walking on the jetty and in the yard': function* ({ s, p }) {
    for (const [x, z] of [[-40.5, 1.6], [-38, 0], [-34, 0], [-30, 0.4], [-28, 1], [-43, 1], [-44, 5], [-46, 3], [-42, -4]].map(([q, r]) => [W.HOME + q, r])) for (let a = 0; a < 16; a++) {
      yield { name: `at ${x},${z} facing ${a * 22.5}`, paint: () => { s.x = x; s.z = z; s.yaw = a * 256; s.mode = 'walk'; s.speed = 0; p.place(); p.angler.play('idle'); p.angler.pose = G0.POSES.idle[0].slice(); for (let i = 0; i < 3; i++) p.camera && p.camera(); p.draw(); } };
    }
  },
};
let G0 = null;

export async function run(part) {
  const w = newGame(), { POSES } = await import('../src/game/actor.js'); w.G.POSES = POSES; G0 = w.G; w.G.hideHud = true;
  const sum = new Map(); let bad = 0, all = 0, n = 0; const worst = [];
  for (const v of VIEWS[part](w)) {
    const r = compare(w.G, v.paint); bad += r.bad; all += r.all; n++; for (const [k, c] of r.wrong) sum.set(k, (sum.get(k) || 0) + c);
    worst.push({ name: v.name, bad: r.bad, all: r.all, r });
    worst.sort((a, b) => b.bad - a.bad); worst.length = Math.min(worst.length, 6);
  }
  return { bad, all, n, sum, worst };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , file, only] = process.argv, parts = Object.keys(VIEWS);
  if (only === undefined) await Promise.all(parts.map((_, i) => new Promise((ok) => { const c = fork(fileURLToPath(import.meta.url), [file || '', String(i)], { silent: true }); let o = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { o += d; }); c.on('close', () => { process.stdout.write(o); ok(); }); })));
  else {
    const part = parts[only], r = await run(part);
    console.log(`\n${part}: ${(r.bad / r.all * 100).toFixed(2)}% of ${r.n} views painted wrong`);
    for (const [k, c] of [...r.sum].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`  ${(c / r.all * 100).toFixed(3)}%  ${k}`);
    console.log('  worst:', r.worst.map((w) => `${w.name} (${w.bad})`).join('; '));
    if (file) { const sh = new Sheet(3, 2), px = new Uint8Array(WID * HEI * 4); for (const w of r.worst) { for (let i = 0; i < WID * HEI; i++) { const v = w.r.got[i]; px[i * 4] = w.r.marks[i] ? 255 : (v * 83) & 127; px[i * 4 + 1] = w.r.marks[i] ? 0 : (v * 47) & 127; px[i * 4 + 2] = (v * 29) & 127; px[i * 4 + 3] = 255; } sh.add(px); } sh.save(file.replace(/\.png$/, `-${only}.png`), 1); }
  }
}
