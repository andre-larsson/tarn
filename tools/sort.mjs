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
import { Sheet } from './png.mjs';

const M = 128, WID = 320, HEI = 240;
const NAMES = new Map(Object.entries(BODY).map(([k, m]) => [m, `Linda's ${k}`]));
for (const [k, m] of Object.entries(FISH)) NAMES.set(m, `fish (${k})`);
NAMES.set(W.BOAT, 'boat');
W.PROPS.forEach((p) => NAMES.set(p.model, p.name));
for (const m of W.LANDMESH) NAMES.set(m, 'ground');
for (const r of W.ROCKS) NAMES.set(r.model, 'rock');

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
    const faces = model.faces.map((f) => {
      const label = f.part ? `${name}, ${f.part}` : name; let id = seen.get(label); if (!id) { id = ids.push(label) - 1; seen.set(label, id); }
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
  'walking on the jetty and in the yard': function* ({ s, p }) {
    for (const [x, z] of [[-40.5, 1.6], [-38, 0], [-34, 0], [-30, 0.4], [-28, 1], [-43, 1], [-44, 5], [-46, 3], [-42, -4]]) for (let a = 0; a < 16; a++) {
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
