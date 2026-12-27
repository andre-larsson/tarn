// Draws every screen the player can read, and measures the text on it.
// Usage: node tools/ui.mjs [folder for the pictures]
//   contrast  every line is drawn twice, with and without its letters, and the
//             letters are compared with what is behind them (WCAG ratio)
//   margin    text less than 14 pixels from the edge, where a television hid it
//   overlap   two lines of text on top of each other
//   leftover  pixels that show an older picture, because nothing was painted there
import { mkdirSync } from 'node:fs';
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Game } from '../src/game/game.js';
import { Play } from '../src/game/play.js';
import { Cabin, unpackCabin } from '../src/game/cabin.js';
import * as S from '../src/game/screens.js';
import { Feast, FeastPage, feastPages, invitation } from '../src/game/feast.js';
import { Sim, PAD } from '../src/game/sim.js';
import { begin, take, drop } from '../src/game/eel.js';
import { Bot, PLAN } from '../src/game/bot.js';
import { SPECIES, byId, lengthOf } from '../src/game/species.js';
import { SPOTS } from '../src/game/cabin-data.js';
import { TRAP, KEEP, BENCHES, MOORING, HOME } from '../src/game/world.js';
import { Sheet, writePNG } from './png.mjs';
import { StoryFilm, SAY } from '../src/game/story.js';
import { feastClips, storyClips } from './disc.mjs';

const cabin = await unpackCabin();
export const [feast, story] = await Promise.all([feastClips(), storyClips()]);
const LOG = (ids) => Object.fromEntries(ids.map((id, i) => [id, { n: i + 1, kg: byId[id].kg[1], cm: lengthOf(byId[id], byId[id].kg[1]), day: i + 1, hour: 6 + i * 2.3 }]));
const seven = SPECIES.slice(0, 7).map((s) => s.id);

// One state of the game: `make` builds it on a fresh console, `hold` freezes it.
const list = [];
const add = (name, make, o = {}) => list.push({ name, make, n: 40, ...o });
const memory = (o) => { const m = new Map(Object.entries(o || {})); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const KEYS = process.env.PADS !== '1';
const console1 = (o = {}) => { const G = new Game({ assets: { cabin, feast, film: o.film || null }, store: memory(), opts: o.opts || {}, seed: 5 }); while (G.snd.loadNext()); G.fadeK = 0; G.device(KEYS); return G; };
const set = (G, s) => { G.screen = s; G.over = []; G.fadeK = 0; G.fadeTo = 0; G.next = null; };
const lake = (G, id = 'perch', o = {}) => { const s = new Sim(77); s.hour = o.hour ?? PLAN[id].hour; Bot.stand(s, id); if (o.day) s.day = o.day; if (o.log) s.log = LOG(o.log); if (o.red) { s.flags.red = true; s.stock.red = 1; } if (o.lure !== undefined) s.lure = o.lure; const p = new Play(G, s); set(G, p); p.place(); p.hintKey = ''; return [s, p]; };
const cast = (s, d = 14, deep = 1.2) => { const a = s.yaw * Math.PI / 2048; s.lx = s.x + Math.sin(a) * d; s.lz = s.z + Math.cos(a) * d; s.ly = deep; s.mode = 'water'; s.timer = 1; s.fish = []; s.spawnIn = 1e9; s.twitchT = 9; s.stillT = 0; s.sinceMove = 9; Object.defineProperty(s, 'pace', { get: () => s.lv }); };
const fish = (s, id) => ({ sp: byId[id], kg: byId[id].kg[1], x: s.lx, y: s.ly, z: s.lz, yaw: 0, v: 1, st: 'hooked', t: 0, ph: 0, id: 1, i: 1 });
const fight = (s, o) => { const f = fish(s, 'pike'); s.mode = 'fight'; s.fight = { f, a: s.yaw, near: 2.9, T: 50, S: 0.7, d: 12, st: 'rest', t: 9, dir: 1, counter: false, strain: 0, slack: 0, hold: 1, jumpY: 0, jumps: 0, net: false, last: false, time: 3, ...o }; };
// The simulation stands still so that a state lasts; everything else runs.
const freeze = (s) => { s.step = () => { s.ticks++; }; };

for (const n of [30, 80]) add(`boot ${n}`, () => {}, { n, boot: true });
// Saves in the first `n` blocks of the card, the newest last.
const saves = (G, n, o = {}) => { G.card.check(); for (let i = 1; i <= n; i++) { G.save = { day: i + 2, hour: 7.2 + (i % 12), log: LOG(seven.slice(0, i % 8)), flags: o.flags || {} }; G.card.write(G.save, 'x', G.gpu.vram); } };
for (const st of ['', 'ok', 'empty', 'none', 'bad']) add(`card ${st || 'checking'}`, (G) => { const c = new S.CardCheck(G); set(G, c); saves(G, 1); c.step = () => { c.t++; c.state = st; }; });
add('card ok, several', (G) => { const c = new S.CardCheck(G); set(G, c); saves(G, 4); c.step = () => { c.t++; c.state = 'ok'; }; });
add('title', (G) => set(G, new S.Title(G)), { n: 60 });
const title = (G, save) => { const t = new S.Title(G); if (save) saves(G, 10); set(G, t); t.open(); return t; };
add('title menu, new', (G) => { title(G); }); add('title menu, saved', (G) => { G.assets = { ...G.assets, film: {} }; title(G, true); });
// The card's blocks, in each way they are opened, with and without the question.
for (const [n, mode, count, at, ask] of [['load', 'load', 6, 5], ['load, landed', 'load', 3, 1], ['load, empty block', 'load', 3, 9], ['load, delete?', 'load', 3, 1, 'sq'], ['save', 'save', 6, 1], ['save, over another?', 'save', 6, 3, 'x'], ['full', 'new', 15, 0], ['full, over?', 'new', 15, 7, 'x']]) add(`saves, ${n}`, (G) => { title(G); saves(G, count, { flags: n.includes('landed') ? { done: true } : {} }); G.file = 2; const p = new S.Saves(G, mode, () => {}); p.at = at; G.frame(0); G.overlay(p); if (ask) p.step({ rep: () => false, hit: (b) => b === (ask === 'sq' ? PAD.SQ : PAD.X) }); }, { n: 12 });
S.INTRO_TEXT.forEach((t, i) => add(`story ${i + 1}`, (G) => { const s = new S.Story(G, S.INTRO_TEXT, () => {}); s.at = i; s.n = 1e4; set(G, s); }, { n: 60 }));
for (const [n, sec] of [['the buttons', 1.5], ...SAY.map(([, b], i) => [`page ${i + 1}`, b - 0.2])]) add(`story film, ${n}`, (G) => { G.assets = { ...G.assets, story }; const f = new StoryFilm(G, S.INTRO_TEXT, () => {}); f.t = Math.round(sec * 30); f.step = () => {}; set(G, f); }, { n: 6 });
for (const hour of [6, 12, 21, 1]) add(`walk ${hour}h`, (G) => { const [s] = lake(G, 'perch', { hour }); freeze(s); });
add('walk, first hint', (G) => { const [s] = lake(G); s.near = 'cabin'; freeze(s); }, { n: 60 }); add('walk, rain', (G) => { const [s] = lake(G, 'trout', { hour: 13, day: 2 }); s.near = 'bench'; s.speed = 2; freeze(s); });
BENCHES.forEach((b, i) => add(`bench ${i + 1}`, (G) => { const [s, p] = lake(G, 'perch', { hour: 11 + i * 3 }); s.x = b.x - Math.sin(b.yaw * Math.PI / 2048) * 0.8; s.z = b.z - Math.cos(b.yaw * Math.PI / 2048) * 0.8; s.sit(); p.place(); p.event({ t: 'sit' }); s.events.length = 0; freeze(s); }));
for (const [n, hour, ids] of [['one left, not yet', 13, SPECIES.slice(0, 6).map((q) => q.id)], ['two left', 17, SPECIES.slice(0, 5).map((q) => q.id)]]) { add(`goals, ${n}`, (G) => { const [s] = lake(G, 'perch', { hour, log: ids }); freeze(s); }); add(`map, ${n}`, (G) => { const [m] = lake(G, 'perch', { hour, log: ids }); G.frame(0); G.overlay(new S.MapPage(G, m, false)); }, { n: 12 }); add(`pause, ${n}`, (G) => { const [, p] = lake(G, 'perch', { hour, log: ids }); G.frame(0); G.overlay(new S.Pause(G, p)); }, { n: 12 }); }
for (const hour of [8, 17]) add(`map, everything at ${hour}`, (G) => { const [m] = lake(G, 'perch', { hour, red: true }); G.frame(0); G.overlay(new S.MapPage(G, m, false)); }, { n: 12 });
// The boat: on the way in, out on the lake, in the middle, and beside a shore.
const afloat = (G, o = {}, at = {}) => { const [s, p] = lake(G, 'zander', { hour: 17, ...o }); Object.assign(s.boat, at); s.x = s.boat.x; s.z = s.boat.z; s.yaw = s.boat.yaw; p.place(); return [s, p]; };
const six = SPECIES.slice(0, 6).map((q) => q.id);
add('beside the boat', (G) => { const [s, p] = lake(G, 'perch', { hour: 17, log: six }); s.x = MOORING.x; s.z = -0.8; s.yaw = 1500; s.near = 'boat'; s.catches = 6; p.place(); freeze(s); }, { n: 60 });
add('rowing', (G) => { const [s] = afloat(G, { log: six }, { x: -30, z: 2, yaw: 1024, ph: 0.2, l: 1, r: 1 }); freeze(s); }, { n: 60 });
add('rowing, by the shore', (G) => { const [s] = afloat(G, {}, { x: MOORING.x + 3, z: MOORING.z - 3, yaw: 1400 }); s.near = 'shore'; s.timer = 9; freeze(s); }, { n: 60 });
for (const [n, hour] of [['now', 17], ['too early', 12]]) add(`the middle, ${n}`, (G) => { const [s, p] = afloat(G, { hour, log: six }); p.event({ t: 'middle' }); freeze(s); });
for (const [n, leak, o] of [['filling', 0.62, {}], ['about to sink', 0.9, { last: true }]]) add(`the boat, ${n}`, (G) => { const [s, p] = afloat(G, { log: six.slice(0, 4) }, { leak }); p.event({ t: 'filling', ...o }); freeze(s); });
add('the boat, leaks', (G) => { const [s] = afloat(G, { log: six.slice(0, 4) }, { leak: 0.3 }); s.flags.h_row = 1; freeze(s); }, { n: 60 });
add('lure out, nearly full', (G) => { const [s, p] = afloat(G, {}, { leak: 0.9 }); cast(s, 18, 2); p.event({ t: 'filling', last: true }); freeze(s); });
add('by the boat', (G) => { const [s, p] = lake(G, 'perch', { log: six }); s.x = s.boat.x; s.z = -0.8; s.yaw = 2048; s.near = 'boat'; p.place(); freeze(s); });
add('straight across, loading', (G) => { const [s] = lake(G, 'perch', { log: six }); s.x = s.boat.x; s.z = -0.8; G.frame(0); G.openLoading(s.across); }, { n: 24 });
add('sunk', (G) => { const [s, p] = lake(G, 'perch', { hour: 17, log: six }); s.x = HOME - 40.5; s.z = 1.6; p.event({ t: 'sunk' }); freeze(s); }, { n: 60 });
add('fight from the boat', (G) => { const [s] = afloat(G); fight(s, { d: 7 }); freeze(s); }, { n: 60 });
add('map, boat out', (G) => { const [m] = afloat(G, { log: six }); G.frame(0); G.overlay(new S.MapPage(G, m, false)); }, { n: 12 });
add('map, boat left', (G) => { const [m] = lake(G, 'perch', { hour: 18, log: six }); Object.assign(m.boat, { x: 30, z: -28, yaw: 600 }); G.frame(0); G.overlay(new S.MapPage(G, m, false)); }, { n: 12 });
add('zander, from the shore', (G) => { const [s, p] = lake(G, 'perch', { hour: 18, log: six }); p.nothing(); freeze(s); });
add('too shallow', (G) => { const [s, p] = lake(G, 'trout'); p.event({ t: 'nowater', shallow: true }); freeze(s); });
add('now biting', (G) => { const [s, p] = lake(G, 'perch', { hour: 16, log: SPECIES.slice(0, 6).map((q) => q.id) }); p.event({ t: 'biting', s: byId.zander }); freeze(s); });
add('lure changed', (G) => { const [s, p] = lake(G); freeze(s); p.lureT = 1e6; }); add('ready', (G) => { const [s] = lake(G); s.mode = 'ready'; freeze(s); }, { n: 60 });
add('charge', (G) => { const [s] = lake(G); s.mode = 'charge'; s.power = 0.7; freeze(s); }); add('charge, perfect', (G) => { const [s] = lake(G); s.mode = 'charge'; s.power = 0.95; freeze(s); });
for (const [hour, deep] of [[12, 1.2], [21, 2], [12, 3.5]]) add(`water ${hour}h ${deep} m`, (G) => { const [s, p] = lake(G, 'zander', { hour }); cast(s, 18, deep); s.lv = 1; p.under = true; freeze(s); }, { n: 60 });
for (const [n, o] of [['likes it', { good: true, why: '' }], ['too fast', { good: false, why: 'Too fast' }], ['nearly', { good: true, why: '', tip: 'Better slower' }]]) add(`follow, ${n}`, (G) => { const [s, p] = lake(G); cast(s, 14, 1.2); s.fish = [{ ...fish(s, 'perch'), x: s.lx + 0.9, st: 'follow', i: 0.55, ...o }]; s.lv = 0.9; p.under = true; freeze(s); }, { n: 60 });
add('water from land', (G) => { const [s, p] = lake(G); cast(s); s.lv = 0.8; p.under = false; freeze(s); }); add('worm', (G) => { const [s] = lake(G, 'roach', { lure: 4 }); cast(s, 10); freeze(s); }, { n: 60 });
for (const [n, o] of Object.entries({ 'fish near': { good: true }, 'other fish': { good: true, tip: 'Not its favourite' }, reeling: { good: false, why: 'Too fast' }, nibbling: null })) add(`worm, ${n}`, (G) => { const [s] = lake(G, 'roach', { lure: 4 }); cast(s, 10); const f = { ...fish(s, 'roach'), st: 'follow', i: 0.6, ...o }; s.fish = [f]; if (!o) { s.mode = 'bite'; s.bite = { f, nibbles: 2, t: 0, open: false, window: 9, next: 9, dip: 0, reeled: 0 }; } freeze(s); }, { n: 60 });
for (const lure of [1, 2]) add(`follow, deeper ${lure}`, (G) => { const [s, p] = lake(G, 'pike', { lure }); cast(s, 12, 0.8); s.fish = [{ ...fish(s, 'pike'), st: 'follow', i: 0.55, good: true, why: '', tip: 'Better deeper' }]; s.lv = 0.9; p.under = true; freeze(s); }, { n: 60 });
const bite = (G, id, t, lure) => { const [s, p] = lake(G, id, lure === undefined ? {} : { lure }); cast(s, lure === 4 ? 10 : 14); s.mode = 'bite'; s.bite = { f: fish(s, id), nibbles: 0, t, open: true, window: 1.7, meet: 0.85, next: 9, dip: 1, reeled: 0 }; s.fish = [s.bite.f]; p.under = true; freeze(s); return [s, p]; };
for (const [n, t, lure] of [['ready', 0.3], ['now', 0.83], ['late', 1.4], ['worm, ready', 0.05, 4], ['worm, now', 0.8, 4]]) add(`strike, ${n}`, (G) => { bite(G, lure ? 'roach' : 'perch', t, lure); });
for (const [n, grade, late] of [['perfect', 3], ['good', 2], ['early', 1], ['late', 1, true]]) add(`hooked, ${n}`, (G) => { const [s, p] = bite(G, 'perch', 0.85); G.frame(0); fight(s, {}); s.fight.f = s.fish[0]; p.event({ t: 'hooked', f: s.fish[0], hold: 1, grade, late }); p.stop = 0; }, { n: 9 });
for (const id of ['perch', 'pike']) add(`landing a ${id}`, (G) => { const [s] = lake(G, id); cast(s, 4, 0.5); fight(s, { d: 4 }); s.fight.f.sp = byId[id]; s.mode = 'land'; s.timer = 0.4; freeze(s); });
for (const [n, o] of Object.entries({ calm: {}, 'run left': { st: 'run', dir: 1 }, 'run right, good': { st: 'run', dir: -1, counter: true }, tight: { T: 80 }, 'too tight': { T: 95, strain: 0.4 }, 'jump, over': { st: 'jump', jumpY: 0.4, t: 0.2, jumped: true }, tired: { S: 0.3, d: 9 }, slack: { T: 6, slack: 1 }, jump: { st: 'jump', jumpY: 0.6, t: 0.5 }, net: { net: true, d: 2 } })) add(`fight, ${n}`, (G) => { const [s] = lake(G, 'pike'); cast(s, o.d || 12, 0.8); fight(s, o); freeze(s); }, { n: 47 });
for (const k of ['tap', 'lean', 'tire']) add(`hint, ${k}`, (G) => { const [s] = lake(G, 'pike'); cast(s, 12, 0.8); s.flags = { h_water: 1, h_line: 1, ...(k === 'tire' ? { h_lean: 1 } : {}) }; if (k !== 'tap') fight(s, { st: k === 'lean' ? 'run' : 'rest' }); freeze(s); }, { n: 47 });
add('toast', (G) => { const [s, p] = lake(G); freeze(s); p.say('The red spoon drifted ashore again. It always does.', 1e6); });
for (const [n, o] of Object.entries({ first: { id: 'perch', first: true, best: true }, best: { id: 'zander', best: true }, again: { id: 'trout' }, berta: { id: 'berta', first: true, best: true } })) add(`catch, ${n}`, (G) => { const [s, p] = lake(G, o.id, { log: SPECIES.map((x) => x.id), red: true }); s.mode = 'caught'; s.caught = { kg: byId[o.id].kg[1], cm: lengthOf(byId[o.id], byId[o.id].kg[1]), first: false, best: false, old: 1, time: 20, ...o }; G.trophy(p); }, { n: 60 });
const trap = (G, o = {}) => { const [s, p] = lake(G, 'berta', o); s.x = TRAP.x; s.z = TRAP.z; s.yaw = 3000; s.near = 'trap'; p.place(); return [s, p]; }, EEL = { n: 2, kg: 1.17, cm: 86, day: 3, hour: 5.7, box: 1, free: 1 };
for (const box of [1, 3]) add(`keep box, ${box}`, (G) => { const [s, p] = lake(G); s.eel = { ...EEL, box }; s.x = KEEP.x; p.place(); G.frame(0); G.overlay(new S.KeepPage(G, p)); }, { n: 20 });
add('keep box, walking up to it', (G) => { const [s, p] = lake(G); s.eel = EEL; s.x = KEEP.x; s.z = 0.7; s.yaw = 0; s.near = 'keep'; p.place(); freeze(s); });
for (const day of [1, 2, 3, 9, 16, 26]) add(`eel trap, day ${day}`, (G) => { const [, p] = trap(G, { day }); G.frame(0); G.overlay(new S.TrapPage(G, p)); }, { n: 20 });
add('eel trap, walking up to it', (G) => { const [s] = trap(G); freeze(s); }); add('eel trap, ready to lift', (G) => { const [s] = trap(G, { day: 3, hour: 7 }); s.trap = { night: 2, told: 1 }; freeze(s); });
for (const hour of [5.3, 12]) add(`eel trap, hauling ${hour}h`, (G) => { const [s] = trap(G, { day: 3, hour }); s.trap = { night: 2, told: 1 }; s.mode = 'haul'; s.haul = { ...begin([0.9, 1, 1.2], 0), k: 0.6, pull: true }; freeze(s); });
const rope = (n, o, was) => add(`eel trap, ${n}`, (G) => { const [s, p] = trap(G, { day: 3, hour: 7 }); s.trap = { night: 2, told: 1 }; s.mode = 'haul'; const H = s.haul = begin([0.9, 1, 1.2], 0); Object.assign(H, { k: 0.6 }, o); if (was) was(H, s, p); freeze(s); });
rope('it pulls', { st: 'warn' }); rope('it takes the rope', { st: 'tug', slid: true }); rope('wait', { st: 'tug' }); rope('now', { st: 'slack' });
for (const [n, v, say] of [['good', 0.42, 0], ['too tight', 0.8, 1], ['too loose', 0.1, -1]]) rope(`grip, ${n}`, { k: 1, at: say ? 1 : 0 }, (H) => { take(H); Object.assign(H.grip, { t: 2, v, say, way: say, slip: say ? 0.5 : 0, calm: 0.4 }); });
for (const t of [0.4, 1.2]) rope(`on the ground ${t}`, { k: 1 }, (H) => { take(H); H.grip.way = 1; drop(H); Object.assign(H.grab, { fall: 0, t, p: 0.4 }); });
const supper = (G, eel) => { const s = new Sim(5); s.log = LOG(SPECIES.map((x) => x.id)); s.flags = { seenCabin: 1, invited: 1 }; s.eel = eel; return s; };
for (const f of [22, 44, 100]) add(`feast, the photograph ${f}`, (G) => { const F = new Feast(G, supper(G, EEL), 0, () => {}); F.t = 1; F.at = F.pages.findIndex((p) => p[2] === 'fall'); F.show('look', true); F.f = f - 6; set(G, F); }, { n: 6 });
add('feast, loading', (G) => { G.assets = { ...G.assets, feast: undefined }; set(G, new Feast(G, supper(G, EEL), 0, () => {})); });
add('eel trap, empty', (G) => { const [s, p] = trap(G, { day: 2, hour: 7 }); freeze(s); p.say('Empty. The moon was out, and they stayed down.', 1e6); });
for (const first of [true, false]) add(`catch, eel ${first ? 'first' : 'again'}`, (G) => { const [s, p] = trap(G, { day: 3, hour: 6 }); s.eel = EEL; s.mode = 'caught'; s.caught = { id: 'eel', kg: 0.94, cm: 80, first, best: first, old: 1, time: 0, more: first ? 0 : 2 }; G.trophy(p); }, { n: 60 });
for (const e of [null, EEL]) add(`logbook, eel ${e ? 'caught' : 'not yet'}`, (G) => { const [m] = lake(G); m.eel = e; G.frame(0); G.overlay(new S.Logbook(G, m, 8)); }, { n: 20 });
for (const [i, s] of SPECIES.entries()) add(`logbook, ${s.name}`, (G) => { const [m] = lake(G, 'perch', { log: i % 2 ? [] : SPECIES.map((x) => x.id) }); G.frame(0); G.overlay(new S.Logbook(G, m, i)); }, { n: 20 });
add('logbook, saved', (G) => { const [m] = lake(G); G.frame(0); const l = new S.Logbook(G, m); G.overlay(l); l.saved = 30; l.ok = true; const st = l.step; l.step = (i) => { st.call(l, i); l.saved = 30; }; }, { n: 20 });
for (const at of [0, 2, 5]) add(`tackle ${at}`, (G) => { const [m] = lake(G, 'perch', { red: at === 5 }); G.frame(0); const t = new S.Tackle(G, m); t.at = at; G.overlay(t); }, { n: 20 });
const room = (G, o = {}) => { const s = new Sim(5); s.hour = o.hour ?? 9; s.flags.seenCabin = 1; const c = new Cabin(G, s); set(G, c); return c; };
for (const p of SPOTS) add(`cabin, ${p.id}`, (G) => { const c = room(G, { hour: p.id === 'bed' ? 22 : 9 }); c.x = p.x; c.z = p.z; }, { n: 12 });
add('cabin, talk', (G) => { const c = room(G); c.say('"I made two. She took the first in 1934. At Gropahålet, in the evening, deep and slow. Stop now and then. Good luck. You will need the good kind."'); c.msg.n = 1e4; });
add('bed', (G) => { const c = room(G); G.frame(0); G.openBed(c); }, { n: 12 });
add('pause, dark trees', (G) => { const [s, p] = lake(G, 'perch', { hour: 21, log: seven, red: true }); Object.assign(s, { x: -27.1, z: -47, yaw: 2048 }); p.place(); G.frame(0); G.frame(0); G.overlay(new S.Pause(G, p)); }, { n: 12 });
for (let i = 0; i < S.HOWTO.length; i++) { add(`how to play ${i + 1}`, (G) => { lake(G); G.frame(0); const h = new S.HowTo(G); h.at = i; G.overlay(h); }, { n: 34 }); add(`how to play ${i + 1}, new game`, (G) => { const h = new S.HowTo(G, () => {}); h.at = i; set(G, h); }, { n: 52 }); }
add('controls', (G) => { lake(G); G.frame(0); G.overlay(new S.Controls(G)); }, { n: 12 }); add('pause', (G) => { const [, p] = lake(G); G.frame(0); G.overlay(new S.Pause(G, p)); }, { n: 12 }); add('map', (G) => { const [m] = lake(G); G.frame(0); G.overlay(new S.MapPage(G, m, false)); }, { n: 12 });
for (let i = 0; i < 8; i++) add(`options ${i}`, (G) => { lake(G); G.frame(0); const o = new S.Options(G); o.menu.at = i; G.overlay(o); }, { n: 12, opts: i === 2 ? { region: 'pal' } : {} });
for (let i = 0; i < 15; i++) add(`workshop ${i}`, (G) => { lake(G); const o = new S.Workshop(G); o.menu.at = i; G.overlay(o); }, { n: 12 });
for (const mode of ['arm', 'vram']) add(`workshop, ${mode}`, (G) => { lake(G); const o = new S.Workshop(G); G.overlay(o); o.then = mode; }, { n: 24, mode });
add('timing bars', (G) => { const [s] = lake(G); freeze(s); G.meter = true; }); add('demo', (G) => { set(G, new S.Demo(G)); }, { n: 24 });
for (let i = 0; i < 4; i++) add(`ending ${i + 1}`, (G) => { const [m] = lake(G, 'berta', { log: SPECIES.map((x) => x.id) }); const e = new S.Ending(G, m); e.at = i; e.n = 1e4; set(G, e); }, { n: 24 });
add('credits', (G) => { const [m] = lake(G, 'berta', { log: SPECIES.map((x) => x.id) }); const e = new S.Credits(G, m); e.t = 330; set(G, e); }, { n: 24 });
for (const [n, eel] of [['no eel', null], ['one in the box', EEL], ['let go', { ...EEL, box: 0 }]]) { add(`invitation, ${n}`, (G) => { const c = room(G); c.say(invitation(supper(G, eel))); c.msg.at = n === 'no eel' ? 1 : 2; c.msg.n = 1e4; }, { n: 12 }); add(`lay the table, ${n}`, (G) => { const c = room(G); G.frame(0); G.overlay(new FeastPage(G, supper(G, eel))); c.force = true; }, { n: 12 }); }
const told = new Set();          // most pages are the same whatever was served: once is enough
for (const served of [0, 1, 3]) feastPages(supper(null, EEL), served).forEach(([pic, text], i) => { if (!told.has(pic + text)) { told.add(pic + text); add(`feast with ${served} eels, ${i + 1} ${pic}`, (G) => { const f = new Feast(G, supper(G, EEL), served, () => {}); f.t = 1; f.at = i; f.show(pic, true); f.f = 400; f.shown = 400; f.n = 1e4; set(G, f); }, { n: 6 }); } });

const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
// Runs a state to its last frame, with or without letters, and returns the picture.
function render(st, letters) {
  const G = console1(st), lines = [], g = G.g, text = g.text.bind(g);
  let last = false, left = 0;
  g.text = (font, s, x, y, o = {}) => {
    const w = g.textWidth(font, s), X = o.align === 1 ? x - (w >> 1) : o.align === 2 ? x - w : x;
    if (last && s.trim()) lines.push({ s, x: X, y, w, h: font.h || (font === G.ui.bigFont ? 20 : 12), big: w / s.length > 9 });
    return letters || !last ? text(font, s, x, y, o) : X + w;
  };
  if (st.boot) { G.screen = new S.Boot(G); } else st.make(G);
  for (let i = 0; i < st.n; i++) {
    const top = G.over[G.over.length - 1]; if (st.mode && i === 6) top.mode = st.mode;
    last = i >= st.n - (st.mode ? 18 : 1); if (last && !st.mode) lines.length = 0;
    // Both pictures are filled with a colour that is in neither: what is left of it was never painted.
    const V = G.gpu.vram, D = G.gpu.disp, mark = last && letters && !st.mode && !st.boot; if (mark) for (let y = 0; y < 480; y++) V.fill(0x7c1f, y * 1024, y * 1024 + 320);
    G.frame(0);
    if (mark) for (let y = D.y; y < D.y + D.h; y++) for (let x = D.x; x < D.x + D.w; x++) if ((V[y * 1024 + x] & 0x7fff) === 0x7c1f) left++;
  }
  const { w, h } = G.gpu.disp, px = new Uint8Array(w * h * 4); G.gpu.scanout(px);
  return { px, w, h, lines, left };
}
export function look(st) {
  const a = render(st, true), b = render(st, false), out = [];
  for (const l of a.lines) {
    // Letters are the brightest or darkest quarter of the pixels that changed.
    const on = [], x0 = Math.max(0, l.x), x1 = Math.min(a.w, l.x + l.w), y1 = Math.min(a.h, l.y + (l.big ? 22 : 13));
    for (let y = Math.max(0, l.y); y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * a.w + x) * 4; if (a.px[i] !== b.px[i] || a.px[i + 1] !== b.px[i + 1] || a.px[i + 2] !== b.px[i + 2]) on.push([lum(a.px[i], a.px[i + 1], a.px[i + 2]), lum(b.px[i], b.px[i + 1], b.px[i + 2])]); }
    if (on.length < 6) continue;
    const bg = on.reduce((s, v) => s + v[1], 0) / on.length; on.sort((p, q) => Math.abs(q[0] - bg) - Math.abs(p[0] - bg));
    const core = on.slice(0, Math.max(3, on.length >> 2)), fg = core.reduce((s, v) => s + v[0], 0) / core.length;
    out.push({ ...l, contrast: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05), margin: Math.min(l.x, l.y, a.w - l.x - l.w, a.h - l.y - 11) });
  }
  return { ...a, lines: out };
}
export { list };

// Every part draws its own share of the states, in its own process.
const ME = fileURLToPath(import.meta.url), PER = 12;
export function problems(st, r) {
  const out = r.left ? [`leftover ${String(r.left).padStart(4)}  ${st.name}`] : [];
  for (const l of r.lines) {
    if (l.contrast < 4.5) out.push(`contrast ${l.contrast.toFixed(1).padStart(4)}  ${st.name}: ${l.s}`);
    if (l.margin < 14) out.push(`margin   ${String(l.margin).padStart(4)}  ${st.name}: ${l.s}`);
    for (const m of r.lines) if (m !== l && m.y >= l.y && (m.y > l.y || m.x > l.x) && m.y < l.y + 10 && m.x < l.x + l.w && l.x < m.x + m.w) out.push(`overlap        ${st.name}: "${l.s}" and "${m.s}"`);
  }
  return out;
}
if (process.argv[1] === ME) {
  const [, , dir = '', part] = process.argv, small = list.filter((s) => !s.mode), pages = Math.ceil(small.length / PER);
  if (part === undefined) {
    if (dir) mkdirSync(dir, { recursive: true });
    const jobs = [...Array(pages).keys(), 'other']; let at = 0;
    await Promise.all(Array.from({ length: Math.min(jobs.length, Math.max(1, availableParallelism() - 2), 8) }, async () => {
      while (at < jobs.length) { const j = jobs[at++]; await new Promise((ok) => { const c = fork(ME, [dir, String(j)], { silent: true }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; }); c.on('close', (code) => { process.stdout.write(out); if (code) process.exitCode = 1; ok(); }); }); }
    }));
  } else {
    const mine = part === 'other' ? list.filter((s) => s.mode) : small.slice(part * PER, part * PER + PER), sheet = new Sheet(4, 3);
    for (const st of mine) {
      const r = look(st); for (const l of problems(st, r)) console.log(l);
      if (part !== 'other') sheet.add(r.px); else if (dir) writePNG(path.join(dir, `${st.name.replace(/\W+/g, '-')}.png`), r.w, r.h, r.px);
    }
    if (dir && part !== 'other') sheet.save(path.join(dir, `sheet-${String(+part + 1).padStart(2, '0')}.png`), 1);
    console.log(`page ${part === 'other' ? 'other' : +part + 1}: ${mine.map((s) => s.name).join(' | ')}`);
  }
}
