// Looks for missing ground. For every camera, only the ground is drawn, on a
// bright background. A ray through each sampled pixel says where the ground
// should be; if the background shows there, that is a hole.
// Usage: node tools/holes.mjs [--old] [out.png]     also imported by tools/test.mjs
// The work is shared out over child processes, one per kind of fish and two for the grid.
import { fork } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { Game, PAD } from '../src/game/game.js';
import { Play } from '../src/game/play.js';
import { Sim } from '../src/game/sim.js';
import { Bot, PLAN } from '../src/game/bot.js';
import { Rng } from '../src/game/rng.js';
import { OT } from '../src/lib/gfx.js';
import { envAt } from '../src/game/env.js';
import * as W from '../src/game/world.js';

const M = 128, KEY = 0x7c1f, STEP = 6;
export const game = () => { const G = new Game({ assets: { cabin: null }, store: { getItem: () => null, setItem() {}, removeItem() {} } }); G.reload(); G.sc.setEnv(envAt(12, 0), true); return G; };

// Share of the pixels that should show ground within 8 m but do not.
// `far`: look that far instead, up to the wall of forest, for a view on foot.
export function holes(G, cam, H, under, far = 0) {
  const g = G.g, sc = G.sc, y0 = () => (g.buf ? 240 : 0), was = { dither: g.t.dither, clear: g.clearColor };
  Object.assign(sc.cam, cam); sc.cam.update(); g.gte.H = H; g.t.dither = false; g.clearColor = 0xff00ff;
  g.begin();
  g.lodZ = under ? 12 * M : 24 * M;
  const list = sc.slices(under ? 1 : 30);
  if (under) for (const s of list) g.draw(W.BEDMESH_U[s], sc.cam.view, { bias: 24, sub: 1500, tint: 0x808080 });
  else for (const s of list) g.draw(W.LANDMESH[s], sc.cam.view, { sec: OT.WORLD, bias: 20, sub: 1300, tint: 0x808080 });
  g.end(); g.t.dither = was.dither; g.clearColor = was.clear;
  const V = G.gpu.vram, m = sc.cam.view.m, at = y0(); let want = 0, miss = 0;
  const step = far ? 2 * STEP : STEP;
  for (let py = 2; py < 240; py += step) for (let px = 2; px < 320; px += step) {
    const a = (px - 160) / H, b = (py - 120) / H, d = [0, 1, 2].map((c) => (m[c] * a + m[3 + c] * b + m[6 + c]) / 4096);
    for (let t = 0.02; t < (far || 8); t += far ? 0.04 + t * 0.02 : 0.04) {
      const x = cam.x / M + d[0] * t, y = cam.y / M + d[1] * t, z = cam.z / M + d[2] * t, h = W.ground(x, z);
      if (under ? y < 0 : h < 0.1) { if (under) break; if (y > 0) break; continue; }   // through the surface, or over the lake
      if (far) { const i = W.wedge(x, z), n = (i + 1) % 64, wall = W.WALLAT[i] && W.WALLAT[n] ? Math.min(W.WALLAT[i], W.WALLAT[n]) - 0.3 : 41; if (W.wet(i) || W.shoreDist(x, z) > wall) break; }
      if (y > -h + 0.12) { want++; if ((V[(at + py) * 1024 + px] & 0x7fff) === KEY) miss++; break; }
    }
  }
  return { want, miss, last: g.last };
}

// Cameras from a bot's real fishing, and a grid of casts all around the lake.
const FISH = ['perch', 'pike', 'trout', 'zander', 'tench', 'berta'];
export const PARTS = [...FISH, 'grid0', 'grid1', 'walk0', 'walk1', 'walk2'];
export function* views(G, part, { frames = 1500, every = 5, step = 2 } = {}) {
  const pose = (p, kind) => ({ kind, under: p.isUnder, H: G.g.gte.H, cam: { x: G.sc.cam.x, y: G.sc.cam.y, z: G.sc.cam.z, yaw: G.sc.cam.yaw, pitch: G.sc.cam.pitch }, sim: p.sim });
  for (const id of FISH) {
    if (id !== part) continue;
    const sim = new Sim(11); sim.hour = PLAN[id].hour; sim.flags.red = true; sim.stock.red = 1; Bot.stand(sim, id);
    const p = new Play(G, sim), bot = new Bot(new Rng(4), 0.8, id); G.go(p, true); G.trophy = () => sim.done();
    for (let i = 0; i < frames; i++) { sim.step(bot.pad(sim) & ~PAD.START); if (sim.mode === 'caught') sim.done(); p.camera(); if (i % every === 0) yield pose(p, `${sim.mode}${p.isUnder ? ' (under)' : ''}`); }
  }
  // On foot, everywhere she can stand, looking in eight directions.
  if (part.startsWith('walk')) { const sim = new Sim(1), p = new Play(G, sim); let i = 0; for (let x = -92; x < 96; x += 3) for (let z = -92; z < 96; z += 3) { if (!sim.canStand(x, z) || i++ % 3 !== +part[4]) continue; for (let k = 0; k < 8; k++) { Object.assign(sim, { x, z, yaw: (k * 512 + i * 170) & 4095, mode: 'walk', speed: 0 }); p.camp = null; p.camera(); yield { ...pose(p, 'on foot'), far: 26, at: [x, z] }; } } }
  if (part.startsWith('grid')) for (let k = +part[4]; k < 32; k += step) for (const out of [6, 12, 20, 32]) for (const f of [0.3, 0.7, 1]) {
    const sim = new Sim(1), p = new Play(G, sim), i = k * 2, a = k * Math.PI / 16, r = W.RADIUS[i] + 1; sim.x = Math.cos(a) * r; sim.z = Math.sin(a) * r;
    sim.lx = Math.cos(a) * (r - out); sim.lz = Math.sin(a) * (r - out); const dep = W.depthAt(sim.lx, sim.lz); if (dep < 0.86) continue;
    sim.mode = 'water'; sim.ly = Math.max(0.1, dep * f - 0.05); p.camera(); if (p.isUnder) yield pose(p, 'cast grid (under)');
  }
}

const ALL = Math.ceil(240 / STEP) * Math.ceil(320 / STEP);
export function measure(G, part, o) {
  const T = {}, bad = [];
  for (const v of views(G, part, o)) {
    const r = holes(G, v.cam, v.H, v.under, v.far), t = T[v.kind] || (T[v.kind] = { n: 0, hit: 0, want: 0, miss: 0, worst: 0, drop: 0, gpu: 0, cpu: 0 });
    t.n++; t.want += r.want; t.miss += r.miss; const share = r.miss / (v.far ? ALL / 4 : ALL); if (share > 0.01) t.hit++; t.worst = Math.max(t.worst, share); t.drop += r.last.dropped; t.gpu += r.last.gpu; t.cpu += r.last.cpu;
    bad.push([r.miss, { kind: v.kind, cam: v.cam, H: v.H, under: v.under, at: v.at }]);
  }
  return { T, bad: bad.sort((a, b) => b[0] - a[0]).slice(0, 40) };
}

// `--old` leaves out the two things that keep near ground whole, to compare.
const OLD = process.argv.includes('--old'), start = () => { const G = game(); if (OLD) { G.g.nearScale = () => 0; G.g.clipped = () => {}; } return G; };
if (process.send && process.argv[2] === '--part') process.send(measure(start(), process.argv[3]), () => process.disconnect());
else if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await Promise.all(PARTS.map((p) => new Promise((ok, no) => { const c = fork(fileURLToPath(import.meta.url), ['--part', p, ...(OLD ? ['--old'] : [])]); let r = null; c.on('message', (m) => { r = m; }); c.on('exit', () => (r ? ok(r) : no(new Error(`part ${p} failed`)))); })));
  const T = {}, bad = res.flatMap((r) => r.bad);
  for (const r of res) for (const [k, t] of Object.entries(r.T)) { const o = T[k] || (T[k] = { n: 0, hit: 0, want: 0, miss: 0, worst: 0, drop: 0, gpu: 0, cpu: 0 }); for (const f of Object.keys(t)) o[f] = f === 'worst' ? Math.max(o[f], t[f]) : o[f] + t[f]; }
  console.log('situation'.padEnd(20), ' views  with holes  ground missing  worst (of screen)  ground gpu   cpu');
  for (const [k, t] of Object.entries(T)) console.log(k.padEnd(20), String(t.n).padStart(6), (100 * t.hit / t.n).toFixed(1).padStart(10) + '%', (100 * t.miss / Math.max(1, t.want)).toFixed(2).padStart(14) + '%', (100 * t.worst).toFixed(1).padStart(17) + '%', (t.gpu / t.n / 564480).toFixed(2).padStart(11), (t.cpu / t.n / 564480).toFixed(2).padStart(5), t.drop ? `${t.drop} dropped` : '');
  const file = process.argv.slice(2).find((a) => a.endsWith('.png'));
  if (file) {
    const { Sheet } = await import('./png.mjs'), G = start(), sheet = new Sheet(4, 3), out = new Uint8Array(320 * 240 * 4); bad.sort((a, b) => b[0] - a[0]);
    for (const [, v] of bad.filter((_, i) => i % 9 === 0).slice(0, 12)) { holes(G, v.cam, v.H, v.under); G.gpu.scanout(out); sheet.add(out); }
    sheet.save(file);
  }
}
