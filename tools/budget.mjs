// Where the graphics chip spends its time, per part of the ordering table and
// per situation. Usage: node tools/budget.mjs
// Every kind of fish runs in a process of its own.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Game, PAD } from '../src/game/game.js';
import { Play } from '../src/game/play.js';
import { Sim } from '../src/game/sim.js';
import { Bot, PLAN } from '../src/game/bot.js';
import { Rng } from '../src/game/rng.js';
import { OT, OT_TOTAL } from '../src/lib/gfx.js';
import * as W from '../src/game/world.js';
import { unpackCabin } from '../src/game/cabin.js';
const FISH = ['perch', 'pike', 'trout', 'zander', 'tench', 'berta', 'rowing'], ONLY = process.argv[2];
const G = new Game({ assets: { cabin: await unpackCabin() }, store: { getItem: () => null, setItem() {}, removeItem() {} } });
while (G.snd.loadNext());
const VB = 564480, SEC = Object.entries(OT), g = G.g, tot = {};
const draw = G.gpu.drawList.bind(G.gpu);
let cur = null;
G.gpu.drawList = (ram, addr, limit) => {             // same walk, but noting the time per section
  const st = G.gpu.stats, ot = g.ot; let sec = 'env';
  while (addr !== 0xffffff) { const i = addr >> 2, h = ram[i]; if (i >= ot && i < ot + OT_TOTAL) { const e = i - ot; sec = SEC.find(([, v]) => e >= v.base && e < v.base + v.size)[0]; } const t = st.ticks; if (h >>> 24) { const next = ram[i]; ram[i] = (h & 0xff000000) >>> 0 | 0xffffff; draw(ram, addr, limit); ram[i] = next; } if (cur) cur[sec] = (cur[sec] || 0) + st.ticks - t; addr = h & 0xffffff; }
};
for (const id of ONLY ? [ONLY] : []) {
  const sim = new Sim(11), rowing = id === 'rowing', out = [[W.HEART.x, W.HEART.z], [20, -20], [-20, 22], [W.MOORING.x + 4, W.MOORING.z - 3]]; sim.hour = rowing ? 9 : PLAN[id].hour; sim.flags.red = true; sim.stock.red = 1; if (rowing) sim.board(); else Bot.stand(sim, id);
  const play = new Play(G, sim); play.demo = false; G.go(play, true); G.trophy = () => sim.done();
  const bot = new Bot(new Rng(4), 0.8, id);
  for (let i = 0; i < 2400; i++) {
    const key = `${sim.mode}${play.isUnder ? ' (under)' : ''}`, T = tot[key] || (tot[key] = { n: 0, slow: 0, max: 0, cpu: 0, s: {} }); cur = T.s;
    if (sim.mode === 'walk' && !sim.waterAhead()) Bot.stand(sim, id);      // a fight can turn her away from the lake
    // Out to the middle, round the lake and home again.
    let row = PAD.UP | (i % 600 < 300 ? PAD.SQ : 0); if (rowing) { const [x, z] = out[0], d = ((Math.round(Math.atan2(x - sim.x, z - sim.z) * 2048 / Math.PI) - sim.yaw + 2048) & 4095) - 2048; if (Math.hypot(x - sim.x, z - sim.z) < 3) out.push(out.shift()); if (Math.abs(d) > 60) row |= d > 0 ? PAD.RIGHT : PAD.LEFT; }
    const pad = rowing ? row : i % 300 < 40 && sim.mode === 'walk' ? 0 : bot.pad(sim), v = G.frame(pad & ~PAD.START); T.n++; if (v > 2) T.slow++; T.max = Math.max(T.max, g.last.gpu); T.cpu += g.last.cpu;
  }
}
if (ONLY) { console.log(JSON.stringify(tot)); process.exit(0); }
const parts = await Promise.all(FISH.map((id) => new Promise((ok, no) => execFile(process.execPath, [fileURLToPath(import.meta.url), id], (e, out) => (e ? no(e) : ok(JSON.parse(out)))))));
parts.forEach((part, i) => { for (const [k, T] of Object.entries(part)) { const o = tot[k] || (tot[k] = { n: 0, slow: 0, max: 0, cpu: 0, s: {}, by: [] }); o.n += T.n; o.slow += T.slow; o.max = Math.max(o.max, T.max); o.cpu += T.cpu; for (const [q, v] of Object.entries(T.s)) o.s[q] = (o.s[q] || 0) + v; if (T.slow) o.by.push(`${FISH[i]} ${T.slow}/${T.n}`); } });
console.log('situation'.padEnd(18), 'frames  slow%   gpu   max   cpu  ', SEC.map(([k]) => k.padStart(6)).join(' '));
for (const [k, T] of Object.entries(tot)) { const s = Object.values(T.s).reduce((a, b) => a + b, 0); console.log(k.padEnd(18), String(T.n).padStart(6), (100 * T.slow / T.n).toFixed(0).padStart(5), (s / T.n / VB).toFixed(2).padStart(6), (T.max / VB).toFixed(2).padStart(5), (T.cpu / T.n / VB).toFixed(2).padStart(5), '  ', SEC.map(([n]) => ((T.s[n] || 0) / T.n / VB).toFixed(2).padStart(6)).join(' '), '  slow:', T.by.join(', ') || '-'); }
