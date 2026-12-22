// Headless playtests. Usage: node tools/balance.mjs [casts per species]
// Every kind of player runs in a process of its own.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Sim, DT } from '../src/game/sim.js';
import { Bot, PLAN } from '../src/game/bot.js';
import { Rng } from '../src/game/rng.js';
import { SPECIES } from '../src/game/species.js';
const N = +process.argv[2] || 150;
const med = (a) => a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : 0;
const PLAYERS = [[0.25, 'reader'], [0.6, 'reader'], [0.95, 'reader'], [0.5, 'masher'], [0.5, 'clueless']], ONLY = process.argv[3];
if (!ONLY) for (const out of await Promise.all(PLAYERS.map((_, i) => new Promise((ok, no) => execFile(process.execPath, [fileURLToPath(import.meta.url), String(N), String(i)], (e, so) => (e ? no(e) : ok(so))))))) process.stdout.write(out);
for (const [skill, style] of ONLY ? [PLAYERS[+ONLY]] : []) {
  console.log(`\n${style}, skill ${skill}`);
  console.log('target    casts  bite%  hook%  land%  target%  s/cast  s/catch  fight s (med, p90)  lost: snap/spool/shook/slack');
  for (const s of SPECIES) {
    let bites = 0, hooks = 0, lands = 0, right = 0, secs = 0; const fights = [], lost = { snap: 0, all: 0, shook: 0, slack: 0 };
    for (let k = 0; k < N; k++) {
      const sim = new Sim(k * 31 + 5), bot = new Bot(new Rng(k * 7 + 1), skill, s.id, style);
      sim.day = s.id === 'trout' ? 2 : 1; sim.hour = PLAN[s.id].hour; sim.flags.red = true; sim.stock.red = 1;
      Bot.stand(sim, s.id);
      if (style === 'clueless') { const q = new Rng(k * 13 + 3), at = SPECIES[q.int(7)].id; Bot.stand(sim, at); sim.lure = q.int(5); sim.hour = q.range(6, 21); }
      let done = false, thrown = false;
      for (let t = 0; t < 30 * 240 && !done; t++) {
        sim.step(bot.pad(sim)); secs += DT;
        for (const e of sim.events) {
          if (e.t === 'cast') thrown = true;
          if (e.t === 'bite') bites++;
          if (e.t === 'hooked') { hooks++; }
          if (e.t === 'caught') { lands++; if (e.id === s.id) right++; fights.push(e.time); done = true; }
          if (e.t === 'lost') { done = true; lost[/snapped/.test(e.why) ? 'snap' : /all the/.test(e.why) ? 'all' : /shook/.test(e.why) ? 'shook' : 'slack']++; }
          if (e.t === 'back' && thrown) done = true;
          if (e.t === 'nowater' || e.t === 'land') { console.log('bad stand', s.id, e.t); done = true; }
        }
        sim.events.length = 0;
      }
    }
    const p = (a, b) => (b ? (100 * a / b).toFixed(0) : '-').padStart(5);
    console.log(s.id.padEnd(9), String(N).padStart(5), p(bites, N), ' ', p(hooks, bites), ' ', p(lands, hooks), '  ', p(right, lands), '  ', (secs / N).toFixed(0).padStart(5), '  ', (lands ? secs / lands : 0).toFixed(0).padStart(5), '    ',
      med(fights).toFixed(0).padStart(4), (fights.sort((a, b) => a - b)[(fights.length * 0.9) | 0] || 0).toFixed(0).padStart(5), '              ', Object.values(lost).join(' / '));
  }
}
