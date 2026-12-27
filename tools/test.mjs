// Checks that need no browser. Usage: npm test
// The groups do not depend on each other, so each one runs in its own process.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import assert from 'node:assert/strict';
import { GPU } from '../src/hw/gpu.js';
import { GTE, matrix, rsin, rcos, rotMatrix } from '../src/hw/gte.js';
import { SPU, encodeADPCM, adsr } from '../src/hw/spu.js';
import { MDEC } from '../src/hw/mdec.js';
import { Movie, CUES, unpackMovie } from '../src/game/movie.js';
import { TRICKS } from '../src/lib/gfx.js';
import { Game, PAD } from '../src/game/game.js';
import { MemoryCard } from '../src/game/memcard.js';
import { Play, HINTS, advice, goal, others, otherFish } from '../src/game/play.js';
import { Cabin, unpackCabin } from '../src/game/cabin.js';
import { SONGS } from '../src/game/sound.js';
import { Feast, FeastPage, feastPages, invitation } from '../src/game/feast.js';
import { Trophy, TrapPage, KeepPage, Bed, Logbook, Workshop, Pause, Options, MapPage, Tackle, Controls, Title, Loading, HowTo, Saves, HOWTO, MovieScreen, INTRO_TEXT } from '../src/game/screens.js';
import { Sim, REEL, BENCH, HOUR } from '../src/game/sim.js';
import { Bot, PLAN } from '../src/game/bot.js';
import { Rng } from '../src/game/rng.js';
import { TEX, INK_CLUT, buildCluts } from '../src/lib/tex.js';
import { SPECIES, byId, bodyOf, biting, nextPage } from '../src/game/species.js';
import { FISH as FISHES } from '../src/game/actor.js';
import { CAMS, SPOTS, SOLID, camFor } from '../src/game/cabin-data.js';
import { night, catchOf, moonAt, forecast } from '../src/game/night.js';
import { floats, ashore, hullDist, moored, REACH, DRY, FILLS, WARN, PLACES } from '../src/game/boat.js';
import { HOME, HEART, offshore, TRAP, KEEP, BENCHES, RADIUS, CABIN, SOLIDS, NETDRY, inside, solidAt, depthAt, BEDMESH_U, LANDMESH, BRIDGES, ground, floorAt, onJetty, wet, wedge } from '../src/game/world.js';
import { game, measure, PARTS } from './holes.mjs';
import { run as sorting, VIEWS } from './sort.mjs';
import { StoryFilm, SAY, STOPS, CUES as STORY_CUES } from '../src/game/story.js';
import { list, look, problems, feast, story } from './ui.mjs';
import { read } from './disc.mjs';

const SCREENS = 9, FISH = ['perch', 'roach', 'bream', 'tench', 'trout', 'pike', 'zander'];
const GROUPS = ['quick', 'game:start', ...FISH.map((f) => `game:${f}`), 'game:end', 'game:eel', 'menus', 'sorting', ...Array.from({ length: SCREENS }, (_, k) => `screens:${k}`), ...PARTS.map((p) => `ground:${p}`)], ONLY = process.argv[2];
if (!ONLY) {
  let bad = 0, done = 0; const jobs = [...GROUPS].sort((a, b) => /game|ground|screens/.test(b) - /game|ground|screens/.test(a));
  await Promise.all(Array.from({ length: Math.max(2, availableParallelism() - 2) }, async () => {
    while (jobs.length) {
      const g = jobs.shift(), c = fork(fileURLToPath(import.meta.url), [g], { silent: true }); let out = '';
      c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
      const code = await new Promise((ok) => c.on('close', ok)); process.stdout.write(out); done += (out.match(/^ok /gm) || []).length; if (code) { bad++; console.log(`FAILED: ${g}`); }
    }
  }));
  console.log(bad ? `\n${bad} of ${GROUPS.length} groups failed` : `\n${done} tests passed`);
  process.exit(bad ? 1 : 0);
}
let group = 'quick';
const test = async (name, fn) => { if (group !== ONLY) return; const t = performance.now(); await fn(); console.log(`ok  ${name}  (${(performance.now() - t).toFixed(0)} ms)`); };
const memory = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const cabin = await unpackCabin();

await test('GTE: sine table, whole-pixel output, near limit', () => {
  assert.equal(rsin(1024), 4096); assert.equal(rcos(2048), -4096);
  const g = new GTE(), m = rotMatrix(0, 0, 0, matrix()); g.setMatrix(m);
  assert.ok(g.point(100, 50, 1000)); assert.equal(g.x, 187, '27.999 pixels right of the middle, cut off, not rounded'); assert.equal(g.y, 133); assert.equal(g.z, 1000);
  assert.ok(!g.point(0, 0, 100), 'closer than H/2 overflows the divide');
});
await test('GPU: affine quad, transparency, blending, 15-bit output', () => {
  const gpu = new GPU(), V = gpu.vram, ram = new Uint32Array(64);
  gpu.load(640, 0, 1, 1, [0x3210]); gpu.load(0, 500, 16, 1, [0, 0x801f, 0x03e0, 0x7c00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const run = (w) => { ram.fill(0); ram[0] = (w.length << 24 | 0xffffff) >>> 0; w.forEach((v, i) => { ram[i + 1] = v >>> 0; }); gpu.drawList(ram, 0); };
  run([0x60ff0000, 0, 1 << 16 | 4]); assert.equal(V[0], 0x7c00);
  run([0xe100000a, 0x64808080, 0, (500 << 6 | 0) << 16, 1 << 16 | 4]);
  assert.equal(V[0], 0x7c00, 'palette entry 0 leaves the pixel alone'); assert.equal(V[1] & 0x7fff, 0x1f); assert.equal(V[2], 0x3e0);
  run([0xe1000020, 0x620000ff, 0, 1 << 16 | 1]); assert.equal(V[0], 0x7c1f, 'additive');
});
await test('SPU: ADPCM survives the round trip; a key-on makes sound', () => {
  const s = new SPU(), pcm = new Int16Array(2800).map((_, i) => Math.sin(i * 0.1) * 20000), bytes = encodeADPCM(pcm, 0);
  assert.equal(bytes.length, 1600); s.key({ addr: s.upload(bytes), rate: 44100, env: adsr(0, 1, 1, -1, 0.3) }, { rev: false });
  const L = new Float32Array(2000), R = new Float32Array(2000); s.render(L, R, 2000);
  let e = 0; for (let i = 600; i < 1800; i++) e = Math.max(e, Math.abs(L[i])); assert.ok(e > 0.4 && e < 0.8, `peak ${e}`);
});
await test('MDEC: a flat grey frame', () => { let ok = 0; const codes = []; for (let i = 0; i < 6; i++) codes.push(1 << 10, 0xfe00); new MDEC().decode(Uint16Array.from(codes), 16, 16, (x, b) => { ok = b.every((v) => v === 128); }); assert.ok(ok); });
await test('songs: every track fills its loop', () => {
  for (const [k, s] of Object.entries(SONGS)) for (const t of s.tracks) if (t.notes) { let l = 0; for (const w of t.notes.split(/\s+/)) if (w && w !== '|') l += +w.split(':')[1]; assert.ok(s.once ? l <= s.loop : l === s.loop || s.loop % l === 0 , `${k} ${t.inst}: ${l} of ${s.loop}`); }
});
await test('memory card: write, read, damage, no storage', () => {
  const st = memory(), a = new MemoryCard(st); assert.equal(a.check(), 'empty'); assert.equal(a.write({ day: 3, log: { pike: { kg: 4.2 } } }, 'Day 3'), 1);
  const b = new MemoryCard(st); assert.equal(b.check(), 'ok'); assert.equal(b.read().log.pike.kg, 4.2); assert.equal(String.fromCharCode(b.data[0], b.data[1]), 'MC');
  b.data[8192 + 530] ^= 1; assert.equal(b.read(), null, 'checksum catches a flipped bit');
  assert.deepEqual([b.latest(), b.used(), b.free()], [0, 1, 2], 'a damaged save is not offered, and its block is not given away');
  const bad = new MemoryCard({ getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() {} }); assert.equal(bad.check(), 'none'); assert.equal(bad.write({}, 'x'), 0);
});
await test('memory card: fifteen blocks, the newest, deleting, two tabs', () => {
  const st = memory(), a = new MemoryCard(st), b = new MemoryCard(st); a.check(); b.check();
  assert.equal(a.write({ day: 1 }, 'x'), 1); assert.equal(b.write({ day: 2 }, 'x'), 2, 'the other tab keeps what the first one wrote');
  for (let n = 3; n <= 15; n++) assert.equal(a.write({ day: n }, 'x'), n);
  assert.deepEqual([a.used(), a.free()], [15, 0]); assert.equal(a.write({ day: 99 }, 'x'), 0, 'full');
  assert.equal(a.write({ day: 20 }, 'x', null, 4), 4); assert.deepEqual([a.latest(), a.read().day, a.read(5).day], [4, 20, 5]);
  assert.ok(a.remove(4)); assert.ok(a.remove(15)); assert.deepEqual([a.latest(), a.free(), a.read(4)], [14, 4, null]);
  const c = new MemoryCard(st); assert.equal(c.check(), 'ok'); assert.deepEqual(c.list().map((f) => f && f.save.day), [1, 2, 3, null, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, null]);
});
await test('the card icon keeps its colours: at power-on, and after a page of silhouettes', () => {
  const G = new Game({ assets: { cabin }, store: memory() });
  const bright = () => { G.g.begin(); G.cardIcon(40, 40, 0); G.g.end({ color: 0 }); const d = G.gpu.disp; let n = 0; for (let y = 40; y < 54; y++) for (let x = 40; x < 60; x++) { const v = G.gpu.vram[(d.y + y) * 1024 + d.x + x]; if (Math.max(v & 31, (v >> 5) & 31, (v >> 10) & 31) > 8) n++; } return n; };
  const fresh = bright(); assert.ok(fresh > 40, `${fresh} pixels at power-on`); buildCluts(G.gpu, 0, 0); assert.equal(bright(), fresh);
});
await test('cabin: every spot can be reached and is on camera', () => {
  const free = (x, z) => Math.abs(x) < 3.2 && Math.abs(z) < 2.2 && !Object.values(SOLID).some(([a, b, c, d]) => x > a - 0.22 && x < c + 0.22 && z > b - 0.22 && z < d + 0.22);
  const seen = new Set(), q = [[28, 0]]; while (q.length) { const [i, j] = q.pop(), k = `${i},${j}`; if (seen.has(k) || !free(i / 10, j / 10)) continue; seen.add(k); q.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]); }
  for (const p of SPOTS) {
    const at = [...seen].map((k) => k.split(',').map((v) => v / 10)).filter(([x, z]) => Math.hypot(x - p.x, z - p.z) < 0.6 && SPOTS.every((o) => o === p || Math.hypot(x - o.x, z - o.z) > Math.hypot(x - p.x, z - p.z)));
    assert.ok(at.length, `${p.id} cannot be reached`);
    for (const [x, z] of at) for (const was of [0, 1]) { const C = CAMS[camFor(x, z, was)], a = C.yaw * Math.PI / 2048, dx = x - C.x, dz = z - C.z, d = dx * Math.sin(a) + dz * Math.cos(a), s = dx * Math.cos(a) - dz * Math.sin(a); assert.ok(d > 1 && Math.abs(s / d) < 0.6, `${p.id} out of the picture at ${x},${z}`); }
  }
});
await test('lake: what the game stands and swims on is what is drawn', () => {
  for (const [mesh, name] of [[BEDMESH_U, 'bed'], [LANDMESH, 'land']]) for (const m of mesh) for (const f of m.faces) for (const t of f.i.length === 4 ? [[0, 1, 2], [1, 2, 3]] : [[0, 1, 2]]) for (const w of [[0.34, 0.33, 0.33], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8]]) {
    const [x, y, z] = [0, 1, 2].map((k) => t.reduce((a, c, q) => a + m.v[f.i[c] * 3 + k] * w[q], 0) / 128); assert.ok(Math.abs(-y - ground(x, z)) < 0.05, `${name} at ${x.toFixed(1)},${z.toFixed(1)}: drawn ${(-y).toFixed(2)}, used ${ground(x, z).toFixed(2)}`);
  }
  assert.ok(Math.abs(depthAt(0, 0) - 6.2) < 0.01);
});
await test('lake: every fishing spot, the bench and the cabin can be walked to', () => {
  const sim = new Sim(1), k = 0.3, seen = new Set(), q = [[Math.round(sim.x / k), Math.round(sim.z / k)]];
  while (q.length) { const [i, j] = q.pop(), key = `${i},${j}`; if (seen.has(key) || !sim.canStand(i * k, j * k)) continue; seen.add(key); q.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]); }
  const near = (x, z, r) => [...seen].some((v) => { const [i, j] = v.split(',').map(Number); return Math.hypot(i * k - x, j * k - z) < r; });
  for (const id of Object.keys(PLAN)) { const t = new Sim(1); Bot.stand(t, id); assert.ok(t.aboard ? PLAN[id].at === 'boat' && floats(t.x, t.z, t.yaw) : near(t.x, t.z, 0.6), `${id} spot`); assert.ok(t.waterAhead(), `${id} has no water ahead`); }
  assert.ok(near(HOME - 42.5, 3.4, 1.4), 'bench'); assert.ok(near(TRAP.x, TRAP.z, 0.5), 'eel trap'); { const t = new Sim(1); t.x = TRAP.x; t.z = TRAP.z; assert.equal(t.spot(), 'trap'); assert.ok(depthAt(TRAP.wx, TRAP.wz) > 1); } assert.ok(near(HOME - 46.5, 5.5, 1.6), 'cabin door');
  for (const B of BRIDGES) for (const k of [0.05, 0.5, 0.95]) assert.ok(near(B.a[0] + B.ux * B.len * k, B.a[1] + B.uz * B.len * k, 0.4), 'bridge');
  for (const v of seen) { const [i, j] = v.split(',').map(Number); const x = i * k, z = j * k; assert.ok(onJetty(x, z) || (ground(x, z) > 0 && !wet(wedge(x, z))), `she stands on the water at ${x.toFixed(1)},${z.toFixed(1)}`); }
  assert.ok([...seen].some((v) => { const [i, j] = v.split(',').map(Number); return floorAt(i * k, j * k) > 3; }), 'the top of the dune');
});
await test('eel trap: the moon of September 1998, and rain or darkness brings an eel', () => {
  assert.ok(moonAt(11, 19).lit < 0.01, 'new on the 20th'); assert.ok(moonAt(26, 22).lit > 0.99, 'full on 5 October'); assert.ok(moonAt(4, 15).phase > 0.75, 'waning at the start');
  assert.ok(!night(1).eel, 'the first night is too bright'); assert.ok(night(2).eel, 'the second has rain');
  for (let n = 1; n < 60; n++) { const q = night(n), f = forecast(n); if (q.rain > 0.3 || f.moon === 'No moon') assert.ok(q.eel, `night ${n}: ${f.moon}, ${f.sky}`); if (/^(Full|Large)/.test(f.moon) && q.rain === 0) assert.ok(!q.eel, `night ${n}`); }
  assert.equal(catchOf(1, 1), null); assert.equal(catchOf(1, 2).kg, 0); const e = catchOf(1, 4); assert.ok(e.kg > 0.5 && e.kg < 2, 'left out for three nights, the best one counts'); assert.deepEqual(e, catchOf(2, 3));
  const s = new Sim(1); s.hour = 2; s.day = 2; s.setTrap(); assert.equal(s.trap.night, 1, 'after midnight it is still the same night'); s.hour = 4.9; assert.ok(!s.trapReady); s.hour = 5; assert.ok(s.trapReady);
  const old = new Sim(1, { day: 4, log: {} }); assert.equal(old.trap, null); assert.equal(old.eel, null); assert.equal(new Sim(1, { eel: { n: 2, kg: 1, cm: 82, day: 2, hour: 5 } }).eel.box, 2, 'a save from before eels could be let go'); s.eel = { n: 1, kg: 1, cm: 82, day: 2, hour: 5, box: 1, free: 0 }; assert.deepEqual(new Sim(1, s.toSave()).trap, s.trap); assert.deepEqual(new Sim(1, s.toSave()).eel, s.eel);
});
await test('the eel trap by hand: readers are quick, every way of playing gets there, and no eel is ever lost', () => {
  const go = (seed, night, pad, limit = 200) => { const s = new Sim(seed * 7919 + 13), n = { drop: 0, away: 0, got: 0, slip: 0, heave: 0 }; Object.assign(s, { x: TRAP.x, z: TRAP.z, day: night + 1, hour: 7, trap: { night, told: 1 } }); s.atTrap(); const want = s.haul.kgs.length; let t = 0; while (s.mode === 'haul' && t++ < limit * 30) { s.step(pad(s)); for (const e of s.events) if (e.t === 'eel' && e.do in n) n[e.do]++; s.events.length = 0; } assert.notEqual(s.mode, 'haul', `not up in ${limit} s`); if (want) { assert.equal(s.mode, 'caught'); assert.equal(s.eel.box, want); assert.equal(s.caught.kg, s.eel.kg, 'the biggest one is in her hands'); assert.equal(s.trap, null); } return { t: t / 30, want, ...n }; };
  assert.deepEqual([1, 6, 9, 2].map((n) => go(1, n, (s) => Bot.eel(s)).want), [0, 1, 2, 3], 'too bright, dark enough, dark, dark and wet');
  for (let i = 0; i < 12; i++) {
    const a = go(i, 6, (s) => Bot.eel(s, 8)), b = go(i, 2, (s) => Bot.eel(s, 12)); assert.ok(a.t > 7 && a.t < 20 && a.away === 0, `one eel: ${a.t.toFixed(0)} s`); assert.ok(b.t < 40 && b.away === 0, `three eels, slow reader: ${b.t.toFixed(0)} s`); assert.ok(a.heave > 0 && a.slip === 0);
    const hold = go(i, 6, () => PAD.X), tap = go(i, 6, (s) => (s.ticks % 8 < 4 ? PAD.X : 0)); assert.ok(hold.slip > 0 && hold.t > a.t * 2, 'only holding on is the slow way'); assert.ok(tap.t > a.t);
  }
  const s = new Sim(3); Object.assign(s, { x: TRAP.x, z: TRAP.z, day: 3, hour: 7, trap: { night: 2, told: 1 } }); s.atTrap(); for (let i = 0; i < 40; i++) s.step(0); s.step(PAD.CIR); assert.equal(s.mode, 'walk'); assert.ok(s.trap, 'let down again');
});
await test('the map: Select or M, on foot, afloat and indoors, and the same button closes it', () => {
  const G = new Game({ assets: { cabin }, store: memory() }), s = new Sim(3), press = (b) => { G.frame(0); G.frame(b); G.frame(0); }; while (G.snd.loadNext()); Bot.stand(s, 'perch'); G.go(new Play(G, s), true); G.fadeK = 0; G.fadeTo = 0; const open = () => G.over.length === 1 && G.over[0] instanceof MapPage;
  for (const id of ['perch', 'zander']) { Bot.stand(s, id); const mode = s.mode; press(PAD.SELECT); assert.ok(open(), id); press(PAD.SELECT); assert.equal(G.over.length, 0); assert.equal(s.mode, mode); }
  Object.assign(s, { mode: 'water', lx: s.x + 9, lz: s.z, ly: 1, timer: 1, fish: [], twitchT: 9, stillT: 0, sinceMove: 9 }); press(PAD.SELECT); assert.ok(open()); press(PAD.CIR); assert.equal(s.mode, 'water', 'the lure is still out');
  s.aboard = false; s.mode = 'walk'; G.go(new Cabin(G, s), true); G.fadeK = 0; G.fadeTo = 0; for (let i = 0; i < 400 && G.screen.msg; i++) G.frame(i % 6 < 3 ? PAD.X : 0); press(PAD.SELECT); assert.ok(open(), 'indoors'); press(PAD.START); assert.equal(G.over.length, 0);
});
await test('intro: every sound exists and is heard, and it ends dark and silent', async () => {
  const raw = read('intro.js', 'TARN_INTRO'), film = await unpackMovie(raw, Buffer.from(raw.data, 'base64')), G = new Game({ assets: { cabin, film }, store: memory() }); while (G.snd.loadNext());
  let n = 0, blocks = 0; for (const v of film.codes) if (v === 0xfe00) blocks++; assert.equal(blocks, film.frames * 20 * 11 * 6); assert.equal(film.sizes.reduce((a, b) => a + b), film.codes.length);
  const m = new Movie(film), fx = G.snd.fx.bind(G.snd), drag = []; G.snd.fx = (name, o) => { assert.ok(G.snd.S[name], name); n++; return fx(name, o); };
  while (!m.done) { assert.equal(m.frame(G.gpu, G.snd), 4); drag.push(G.snd.loops.drag?.to || 0); for (let i = 0; i < 4; i++) G.snd.tick(); }
  assert.equal(m.cue, CUES.length); assert.equal(n, CUES.filter((c) => c[1]).length); assert.ok(Math.max(...drag) > 0.5, 'the reel screams'); assert.ok(Object.values(G.snd.loops).every((l) => l.to === 0), 'silent at the end');
  const V = G.gpu.vram, y = G.gpu.disp.y; let lit = 0; for (let r = 0; r < 240; r++) for (let x = 0; x < 480; x++) if (V[(y + r) * 1024 + x] & 0xf0f0) lit++; assert.equal(lit, 0, 'black');
});
await test('intro: nothing of the textures shows on the way to the title, watched to the end or skipped', async () => {
  const raw = read('intro.js', 'TARN_INTRO'), film = await unpackMovie(raw, Buffer.from(raw.data, 'base64'));
  for (const skip of [false, true]) {
    const G = new Game({ assets: { cabin, film }, store: memory() }), px = new Uint8Array(320 * 240 * 4), dark = () => { G.gpu.scanout(px); return px.every((v, i) => (i & 3) === 3 || v === 0); }; while (G.snd.loadNext()); G.go(new MovieScreen(G), true);
    for (let i = 0; i < (skip ? 40 : film.frames); i++) G.frame(0);
    assert.equal(dark(), !skip, 'the film ends on black, and is skipped from a picture'); G.frame(skip ? PAD.START : 0);
    assert.ok(G.screen instanceof Title); assert.ok(dark(), 'the frame in which the textures are loaded'); G.frame(0); assert.ok(G.gpu.disp.on && !G.gpu.disp.depth24, 'the title is drawn');
  }
});
await test('the story film: whole frames, every sound, words that can be read, and a dark end', () => {
  const c = story.clips.film, G = new Game({ assets: { cabin, story }, store: memory() }); while (G.snd.loadNext()); assert.equal(c.at.length, c.frames + 1); assert.equal(c.at[c.frames], c.codes.length); assert.equal(SAY.length, INTRO_TEXT.length);
  for (let i = 0; i < c.frames; i++) { let blocks = 0; for (let j = c.at[i]; j < c.at[i + 1]; j++) if (c.codes[j] === 0xfe00) blocks++; assert.equal(blocks, 20 * 11 * 6, `frame ${i}`); }
  SAY.forEach(([a, b], i) => { const t = INTRO_TEXT[i]; assert.ok(G.ui.wrap(t, 264).length <= 3, t); assert.ok(b - a > t.length / 20, `time to read: ${t}`); assert.ok(b * 15 < c.frames && (!i || a > SAY[i - 1][1])); });
  let over = 0, n = 0; const F = new StoryFilm(G, INTRO_TEXT, () => { over++; }), fx = G.snd.fx.bind(G.snd), drag = []; G.snd.fx = (name, o) => { assert.ok(G.snd.S[name], name); n++; return fx(name, o); }; G.go(F, true); G.fadeK = 0; G.fadeTo = 0;
  for (let i = 0; i < c.frames * 2 + 30; i++) { assert.equal(G.frame(0), 2, `on time at ${i}`); G.tick(); G.tick(); drag.push(G.snd.loops.drag?.to || 0); }
  assert.equal(over, 1); assert.equal(n, STORY_CUES.filter((q) => q[1] && q[1][0] !== '>').length); assert.ok(!STORY_CUES.some((q) => q[1] === 'snap'), 'no gunshot'); const snap = STORY_CUES.find((q) => q[1] === null)[0] * 30; assert.ok(drag[Math.floor(snap) - 3] > 0.5 && drag.slice(Math.ceil(snap) + 1).every((v) => v === 0), 'the reel stops when the line breaks'); assert.equal(G.snd.song.name, 'cabin');
  const V = G.gpu.vram; for (let y = 0; y < 176; y += 5) for (let x = 0; x < 320; x += 7) assert.equal(V[y * 1024 + 640 + x] & 0x6318, 0, 'black');
});
await test('the story film: one button to the next part, one past it all, and the photograph if there is no film', () => {
  const start = (assets) => { const G = new Game({ assets: { cabin, ...assets }, store: memory() }); while (G.snd.loadNext()); G.go(new Title(G), true); G.newGame(); for (let i = 0; i < 40; i++) G.frame(0); return G; };
  for (const none of [undefined, null]) assert.equal(start({ story: none }).screen.constructor.name, 'Story');
  const G = start({ story }), F = G.screen, press = (b) => { G.frame(0); G.frame(b); }; assert.ok(F instanceof StoryFilm); for (const f of STOPS) { press(PAD.X); assert.equal(F.frame, f); } assert.equal(G.snd.song.name, 'cabin', 'the music of the part it lands in');
  press(PAD.X); for (let i = 0; i < 60; i++) G.frame(0); assert.ok(G.screen instanceof HowTo); for (let i = 0; i < HOWTO.length; i++) press(PAD.X); for (let i = 0; i < 60; i++) G.frame(0); assert.ok(G.screen instanceof Play); assert.equal(G.screen.sim.day, 1);
  const H = start({ story }); H.frame(PAD.START); for (let i = 0; i < 60; i++) H.frame(0); assert.ok(H.screen instanceof HowTo); H.frame(PAD.START); for (let i = 0; i < 60; i++) H.frame(0); assert.ok(H.screen instanceof Play); assert.ok(!H.snd.loops.drag?.to);
});
await test('the feast: a clip for every page, and the words fit the eel', () => {
  const s = new Sim(1), eel = { n: 1, kg: 1, cm: 82, day: 2, hour: 6 }, last = (served) => feastPages(s, served).at(-6)[1], seen = new Set(), used = new Set(), ui = new Game({ assets: { cabin }, store: memory() }).ui;
  for (const [e, served] of [[null, 0], [{ ...eel, box: 1, free: 0 }, 0], [{ ...eel, box: 0, free: 1 }, 0], [{ ...eel, box: 1, free: 0 }, 1], [{ ...eel, box: 4, free: 0 }, 4]]) { s.eel = e; seen.add(last(served)); assert.equal(invitation(s).length, 3); for (const [pic, text] of feastPages(s, served)) { assert.ok(feast.clips[pic], pic); used.add(pic); assert.ok(ui.wrap(text, 264).length <= 3, text); } }
  assert.equal(seen.size, 5, 'five different endings'); assert.deepEqual([...used].sort(), Object.keys(feast.clips).sort(), 'no clip on the disc that nobody sees');
  for (const [k, c] of Object.entries(feast.clips)) { assert.ok(c.from < c.frames && c.at.length === c.frames + 1 && c.at[c.frames] === c.codes.length, k); for (let i = 0; i < c.frames; i++) { let blocks = 0; for (let j = c.at[i]; j < c.at[i + 1]; j++) if (c.codes[j] === 0xfe00) blocks++; assert.equal(blocks, 20 * 11 * 6, `${k}, frame ${i}`); } }
  const p1 = (n) => feastPages(s, n); for (const n of [1, 2, 6]) { const all = feastPages(s, n).map((p) => p[1]).join(' '), at = (w) => all.search(w); assert.ok(at(/Smoked/) > 0 && at(/Smoked/) < at(/soup/i), 'smoked first, soup last'); assert.ok(p1(n)[p1(n).findIndex((q) => /malört/.test(q[1]))][0] === 'bottles', 'his bottle is seen full first'); assert.ok(at(/Fried/) > 0 && at(/Halmad/) > 0); }
  for (const n of [0, 2]) { const p = feastPages(s, n), i = p.findIndex((q) => q[2] === 'fall'); assert.equal(p[i - 1][0], 'quiet', 'the photograph falls in the same room, seen from the same place'); assert.deepEqual(p.slice(i).map((q) => q[0]), ['look', 'turn', 'bottle', 'skal', 'play']); }
});
await test('the feast: clips that loop, and clips that run to and fro', () => {
  const G = new Game({ assets: { cabin, feast }, store: memory() }), F = new Feast(G, new Sim(3), 0, () => {}), run = (n, k) => { F.show(n); return Array.from({ length: k }, () => { const d = F.due; F.f += 2; return d; }); };
  for (const [n, c] of Object.entries(feast.clips)) { const k = run(n, c.frames * 4); assert.ok(k.every((v) => v >= 0 && v < c.frames), n); assert.deepEqual(k.slice(0, c.frames), [...Array(c.frames).keys()], n); if (c.from < 0) { assert.ok(k.every((v, i) => !i || Math.abs(v - k[i - 1]) === 1), `${n} never jumps`); assert.equal(k[2 * c.frames - 2], 0); } else assert.equal(k[c.frames], c.from, n); }
});
await test('the feast: waits for its file, and goes on without it', () => {
  const G = new Game({ assets: { cabin }, store: memory() }), s = new Sim(3); while (G.snd.loadNext()); let over = 0; const F = new Feast(G, s, 0, () => { over++; }); G.go(F, true); for (let i = 0; i < 90; i++) G.frame(i % 8 < 2 ? PAD.X : 0); assert.ok(F.t === 0 && F.wait > 80 && F.n === 0, 'loading');
  G.assets.feast = null; for (let i = 0; i < 200; i++) G.frame(0); assert.ok(F.n > 40, 'the words alone'); for (let i = 0; i < 9000 && !over; i++) G.frame(i % 8 < 2 ? PAD.X : 0); assert.equal(over, 1, 'to the end');
});
await test('biting: green fills quickly, nearly right fills slowly, a short mistake is forgiven, and there is time to strike', () => {
  const at = (id, lure, v, deep, secs = 1, i = 0.5) => { const s = new Sim(2); Bot.stand(s, id); s.catches = 1; s.lure = ['spinner', 'spoon', 'plug', 'jig', 'worm', 'red'].indexOf(lure); s.mode = 'water'; s.timer = 1; s.spawnIn = 1e9; const a = s.yaw * Math.PI / 2048; s.lx = s.x + Math.sin(a) * 14; s.lz = s.z + Math.cos(a) * 14; const f = s.makeFish(byId[id], s.lx + 1, s.lz, 3); s.fish = [f]; f.st = 'follow'; f.i = i; s.moveLure = () => { s.lv = s.pace = v; s.stillT = 0; s.sinceMove = 9; s.ly = deep * depthAt(s.lx, s.lz); return 14; }; for (let t = 0; t < 30 * secs && f.st === 'follow'; t++) s._water({ pad: 0, down: 0, x: 0, y: 0, has: () => false, hit: () => false }); return f; };
  const best = at('perch', 'spinner', 0.9, 0.6), deep = at('pike', 'plug', 1, 0.99, 1), slow = at('trout', 'spinner', 0.9, 0.3), bad = at('perch', 'spinner', 1.75, 0.6, 3), oops = at('perch', 'spinner', 1.75, 0.6, 0.8);
  assert.ok(best.good && !best.tip && best.i > 0.8, `${best.i}`); assert.ok(slow.good && slow.tip === 'Better faster' && slow.i > 0.6 && slow.i < best.i, `${slow.i} ${slow.tip}`); assert.ok(deep.good); assert.ok(!bad.good && bad.why === 'Too fast' && bad.i < 0.5); assert.equal(oops.i, 0.5, 'a short mistake');
  for (const b of [PAD.CIR, PAD.X]) { const s = new Sim(2); Bot.stand(s, 'perch'); s.catches = 3; s.mode = 'water'; s.lx = s.x + 12; s.lz = s.z; s.ly = 1; const f = s.makeFish(byId.perch, s.lx, s.lz, 3); s.fish = [f]; s.startBite(f); assert.ok(s.bite.window >= 1.7); s.prev = PAD.X; for (let i = 0; i < 42; i++) s.step(PAD.X); assert.equal(s.mode, 'bite', 'still time after 1.4 s, and holding the reel is not a strike'); s.step(0); s.step(b); assert.equal(s.mode, 'fight'); }
});
await test('the strike: rings that meet, four ways to hit them, and no press by accident', () => {
  const at = (when, o = {}) => { const s = new Sim(2); Bot.stand(s, 'perch'); s.catches = o.catches ?? 3; s.mode = 'water'; s.lx = s.x + 12; s.lz = s.z; s.ly = 1; const f = s.makeFish(byId.perch, s.lx, s.lz, 3); s.fish = [f]; s.startBite(f); const b = s.bite, t = when(b); s.events.length = 0; while (s.mode === 'bite' && b.t < t - 0.02) s.step(0); s.step(o.pad || PAD.CIR); return [s, b, s.events.find((e) => e.t === 'hooked')]; };
  const [p, , hp] = at((b) => b.meet), [g, , hg] = at((b) => b.meet - 0.22), [e, , he] = at((b) => b.meet - 0.5), [l, , hl] = at((b) => b.meet + 0.5);
  assert.deepEqual([hp, hg, he, hl].map((h) => h.grade), [3, 2, 1, 1]); assert.ok(!he.late && hl.late); assert.ok(p.fight.hold > g.fight.hold && g.fight.hold > e.fight.hold && e.fight.hold === l.fight.hold && e.fight.hold > 0.6, 'every strike hooks it');
  assert.ok(p.fight.S < g.fight.S && p.fight.st === 'rest', 'a perfect one stuns it'); assert.equal(at((b) => b.meet, { pad: PAD.X })[2].grade, 3, 'the reel button does it too');
  assert.equal(at(() => 0.1)[0].mode, 'bite', 'a press meant for the lure does not count'); assert.ok(at((b) => b.meet, { catches: 0 })[1].meet > at((b) => b.meet)[1].meet * 1.4, 'more time for the first fish');
});
await test('fish keep to the water: chasing, biting, fighting and in the net, from places all round the lake', () => {
  const sunk = (f) => { const b = bodyOf(f.sp, f.kg), a = f.yaw * Math.PI / 2048; let d = f.y + b.belly * 0.7 + ground(f.x, f.z); for (const e of [-0.76, 0.76]) d = Math.max(d, f.y + b.belly * 0.2 + ground(f.x + Math.sin(a) * e * b.long, f.z + Math.cos(a) * e * b.long)); return d; };
  for (const f of SPECIES) assert.ok(Math.abs(bodyOf(f, f.kg[2]).belly / bodyOf(f, f.kg[2]).long - FISHES[f.id].H / FISHES[f.id].len) < 0.01, `${f.id} is as tall as it is drawn`);
  let nets = 0, n = 0, deep = 0;
  for (let k = 0; k < 160; k++) {
    const q = new Rng(k * 13 + 7), f0 = SPECIES[k % 8], s = new Sim(k * 31 + 5), b = new Bot(new Rng(k * 7 + 1), 0.6, f0.id); let ok = false; Bot.stand(s, f0.id);
    for (let t = 0; t < 60 && !ok; t++) { const i = q.range(0, 64), a = i / 64 * Math.PI * 2, r = RADIUS[Math.floor(i) & 63] + q.range(0.4, 5), x = Math.cos(a) * r, z = Math.sin(a) * r; if (!s.canStand(x, z)) continue; s.x = x; s.z = z; s.yaw = (Math.round(Math.atan2(-x, -z) * 2048 / Math.PI) + q.range(-500, 500)) & 4095; ok = s.waterAhead(); }
    const L = q.range(5, 19), fx = Math.sin(s.yaw * Math.PI / 2048), fz = Math.cos(s.yaw * Math.PI / 2048); Object.assign(s, { mode: 'water', timer: 1, lx: s.x + fx * L, lz: s.z + fz * L, ly: 0.5, lv: 0, pace: 0, spawnIn: 1e9, twitchT: 9, stillT: 0, sinceMove: 9, catches: 1 }); if (depthAt(s.lx, s.lz) < 0.6) continue;
    const f = s.makeFish(f0, s.lx + fx, s.lz + fz, depthAt(s.lx, s.lz)); s.fish = [f]; if (k & 1) s.startFight(f, 1); else Object.assign(f, { st: 'follow', good: true, why: '', i: 0.6 });
    for (let t = 0; t < 30 * 90 && !['walk', 'ready', 'caught', 'lost'].includes(s.mode); t++) {
      if (s.mode === 'water' && t < 200) f.i = Math.min(f.i, 0.9); const was = s.mode; s.step(s.mode === 'water' ? PAD.X : b.pad(s)); s.events.length = 0; if (!['water', 'bite', 'fight', 'land'].includes(s.mode) || (s.fight && s.fight.st === 'jump')) continue;
      n++; assert.ok(ground(f.x, f.z) < -0.1, `${f0.id} on land, ${s.mode}`); assert.ok(Number.isFinite(f.y)); if (sunk(f) > 0.03) deep++; if (s.mode === 'land' && was === 'fight') { nets++; assert.ok(Math.hypot(f.x - s.x, f.z - s.z) < 9.8, 'within reach'); }
    }
  }
  assert.ok(nets > 60 && n > 20000, `${nets} ${n}`); assert.ok(deep < n * 0.004, `in the bed ${deep} of ${n}`);
  // On the exact lines between two wedges, too, the bed has a depth.
  for (let k = 0; k < 64; k++) for (let r = 0; r < 90; r += 0.37) assert.ok(Number.isFinite(ground(Math.cos(k / 32 * Math.PI) * r, Math.sin(k / 32 * Math.PI) * r))); for (let x = -50; x < 50; x += 0.5) for (const z of [0, 1e-15, -1e-15]) assert.ok(Number.isFinite(ground(x, z)));
});
await test('the reel: her hand is on the handle, it turns and sounds as fast as she reels, and it stops', () => {
  const G = new Game({ assets: { cabin, feast }, store: memory() }), s = new Sim(3); while (G.snd.loadNext()); Bot.stand(s, 'perch'); const p = new Play(G, s); G.go(p, true); G.fadeK = 0; p.place(); const m = p.angler, bed = (k) => (G.snd.loops[k] ? G.snd.loops[k].to : 0), run = (pad, n) => { const a = []; for (let i = 0; i < n; i++) { const c = m.crank; G.frame(typeof pad === 'function' ? pad(i) : pad); a.push((m.crank - c) & 4095); } return a.slice(n >> 1).reduce((x, y) => x + y, 0) / (n - (n >> 1)); };
  for (let i = 0; i < 20; i++) G.frame(0); Object.assign(s, { mode: 'water', timer: 1, lx: s.x + 24, lz: s.z, ly: 1, fish: [], spawnIn: 1e9, twitchT: 9, stillT: 0, sinceMove: 9, lv: 0, pace: 0 });
  for (const under of [true, false]) { p.under = under; s.lx = s.x + 24; const none = run(0, 40); assert.equal(none, 0); assert.equal(bed('reel'), 0); const slow = run((i) => (i % 10 < 4 ? PAD.X : 0), 60), fast = run(PAD.X, 40); assert.ok(fast > slow * 1.4 && slow > 60, `${slow} ${fast}`); assert.ok(bed('reel') > 0.4, 'heard under water too'); assert.equal(p.isUnder, under); }
  // The hand meets the handle, whatever she does with her body.
  const w = matrix(); for (let i = 0; i < 40; i++) { G.frame(PAD.X); rotMatrix(0, m.yaw, 0, w); const k = m.knob(w, m.pose); assert.ok(Math.hypot(...k.map((v, j) => v - m.handL[j])) < 7, `${k} ${m.handL}`); }
  G.overlay(new Tackle(G, s)); assert.equal(bed('reel'), 0, 'silent behind a menu'); G.closeOverlay();
  // The line only sings while it runs out. It used to go on for the rest of the day.
  s.startFight(s.makeFish(byId.pike, s.lx, s.lz, 3), 1); G.frame(0); G.frame(0); assert.ok(bed('drag') > 0.3); for (let i = 0; i < 60; i++) { Object.assign(s.fight, { st: 'rest', t: 9 }); G.frame(0); G.tick(); G.tick(); } assert.ok(!G.spu.voices.some((v) => v.on && v.sample.name === 'drag'), 'silent again');
});
await test('reeling: one button, held for fast and tapped for slow, and a tired fish comes in faster', () => {
  const out = () => { const s = new Sim(3); Bot.stand(s, 'perch'); s.catches = 3; Object.assign(s, { mode: 'water', timer: 1, lx: s.x + 24, lz: s.z, ly: 1, fish: [], spawnIn: 1e9, twitchT: 9, stillT: 0, sinceMove: 9 }); return s; };
  const run = (pad, secs = 4) => { const s = out(); let lo = 9, hi = 0; for (let i = 0; i < 30 * secs; i++) { s.step(pad(i / 30)); if (i > 75) { lo = Math.min(lo, s.pace); hi = Math.max(hi, s.pace); } } return [lo, hi]; };
  assert.ok(run(() => PAD.X)[0] > REEL * 0.98); for (const b of [0, PAD.L1, PAD.R1]) assert.equal(run(() => b)[1], 0, 'nothing else reels');
  for (const hz of [2, 3, 4, 5]) { const [lo, hi] = run((t) => ((t * hz) % 1 < 0.4 ? PAD.X : 0)); assert.ok(lo > 0.4 && hi < 0.8 && hi - lo < 0.25, `${hz} taps a second: ${lo} to ${hi}`); }
  { const s = out(); s.lx = s.x + 6; for (let i = 0; i < 200; i++) s.step(PAD.X); assert.equal(s.mode, 'ready', 'reeling all the way in does not start a new cast'); s.step(0); for (let i = 0; i < 9; i++) s.step(PAD.X); assert.equal(s.mode, 'charge'); }
  // Holding is right for every fish that follows a lure but one, and tapping is right for that one.
  for (const f of SPECIES) if (f.lures.worm !== 1) assert.equal(REEL <= f.band[1] + 0.25 && REEL >= f.band[0] - 0.25, f.id !== 'zander', f.id); assert.ok(byId.zander.band[1] >= 0.7);
  const wind = (S, id = 'perch') => { const s = out(); s.startFight(s.makeFish(byId[id], s.lx, s.lz, 3), 1); Object.assign(s.fight, { S, st: 'rest', t: 9, d: 14 }); const d = s.fight.d; for (let i = 0; i < 15; i++) { s.fight.S = S; s.step(PAD.X); } return (d - s.fight.d) * 2; };
  for (const id of ['perch', 'berta']) assert.ok(wind(0.2, id) > wind(1, id) * 2, `${id}: ${wind(1, id)} ${wind(0.2, id)}`); assert.ok(wind(0.2) > 4);
  const near = (d) => { const s = out(); s.startFight(s.makeFish(byId.perch, s.lx, s.lz, 3), 1); Object.assign(s.fight, { S: 0.2, st: 'rest', t: 9, d, last: true }); s.step(PAD.X); return s.fight.wind; }; assert.ok(near(4) > near(12) * 0.65 && near(4) < near(12) * 0.8, 'a bit slower at her feet');
});
await test('cancel: one button takes a cast back at any time before the bite, costs nothing, and does not throw again', () => {
  for (const lure of [0, 4]) for (const when of ['charge', 'cast', 'water', 'bite']) {
    if (when === 'bite' && lure !== 4) continue;                  // only a worm is tasted first
    const s = new Sim(3); Bot.stand(s, 'roach'); s.lure = lure; const stock = JSON.stringify(s.stock); s.step(PAD.X); for (let i = 0; i < 12; i++) s.step(PAD.X); assert.equal(s.mode, 'charge');
    if (when !== 'charge') { for (let i = 0; i < 10; i++) s.step(PAD.X); s.step(0); assert.equal(s.mode, 'cast'); } if (when === 'water' || when === 'bite') { for (let i = 0; i < 90 && s.mode === 'cast'; i++) s.step(0); assert.equal(s.mode, 'water'); }
    const f = s.makeFish(byId.roach, s.lx, s.lz, 3); if (when === 'water') { f.st = 'follow'; s.fish = [f]; } if (when === 'bite') { s.fish = [f]; s.startBite(f); } assert.equal(s.mode, when); s.events.length = 0;
    s.step(PAD.X | PAD.SQ); assert.equal(s.mode, 'ready', `${when}, lure ${lure}`); assert.deepEqual(s.events.map((e) => e.t), ['reset']); assert.ok(!s.fish.length && !s.bite); assert.equal(JSON.stringify(s.stock), stock);
    for (let i = 0; i < 20; i++) s.step(PAD.X); assert.equal(s.mode, 'ready', 'still held is not a new cast'); s.step(0); for (let i = 0; i < 9; i++) s.step(PAD.X); assert.equal(s.mode, 'charge');
  }
  const s = new Sim(3), f = s.makeFish(byId.perch, 0, 0, 3); s.lure = 0; s.fish = [f]; s.startBite(f); s.step(PAD.SQ); assert.equal(s.mode, 'bite', 'not after the bite');
});
await test('hints: one that is about reeling goes away when the cast is cancelled', () => {
  const G = new Game({ assets: { cabin }, store: memory() }), sim = new Sim(1); while (G.snd.loadNext()); Bot.stand(sim, 'perch'); sim.flags.h_ready = sim.flags.h_water = 1; const play = new Play(G, sim), ui = G.ui, N = ui.note; let note = ''; ui.note = function (t, ...o) { note = t; return N.call(this, t, ...o); }; G.go(play, true); for (let i = 0; i < 12; i++) G.frame(0);
  Object.assign(sim, { mode: 'water', timer: 1, lx: sim.x + 14, lz: sim.z, ly: 1, fish: [], spawnIn: 1e9, twitchT: 9, stillT: 0, sinceMove: 9 }); for (let i = 0; i < 40; i++) G.frame(PAD.X); assert.equal(note, HINTS.tap);
  G.frame(PAD.SQ); note = ''; for (let i = 0; i < 40; i++) G.frame(0); assert.equal(sim.mode, 'ready'); assert.equal(note, '');
});
await test('bench: an hour goes by in about a second, and any button gets her up', () => {
  const s = new Sim(1); s.x = BENCHES[0].x + 1; s.z = BENCHES[0].z; s.hour = 10; s.sit(); for (let i = 0; i < 30; i++) s.step(0); assert.ok(Math.abs(s.hour - 10 - BENCH / HOUR) < 0.01 && s.hour > 10.8, `${s.hour}`); s.step(PAD.X); assert.equal(s.mode, 'walk');
});
await test('benches: one near every fishing spot, she sits on it, and gets up when something new bites', () => {
  assert.equal(BENCHES.length, 6); for (const id of Object.keys(PLAN)) { const s = new Sim(1); Bot.stand(s, id); const at = s.aboard ? moored() : s; assert.ok(BENCHES.some((b) => Math.hypot(b.x - at.x, b.z - at.z) < 17), id); }
  for (const b of BENCHES) {
    const s = new Sim(1); for (const id of FISH) if (id !== 'zander') s.log[id] = { n: 1 }; s.hour = 11; s.x = b.x - Math.sin(b.yaw * Math.PI / 2048); s.z = b.z - Math.cos(b.yaw * Math.PI / 2048); assert.equal(s.spot(), 'bench'); s.step(PAD.CIR); assert.equal(s.mode, 'sit'); assert.ok(s.x === b.x && s.z === b.z); assert.ok(s.waterAhead([8, 12, 16]), 'it faces the lake');
    s.events.length = 0; let t = 0; while (s.mode === 'sit' && t < 900) { s.step(0); t++; } assert.ok(s.hour > 15 && s.hour < 16.1, `up at ${s.hour}`); assert.ok(t < 30 * 7); assert.deepEqual(s.events.map((e) => e.t), ['stand', 'biting']); assert.equal(s.events[1].s.id, 'zander'); assert.ok(solidAt(s.x, s.z) === 0 && s.canStand(s.x, s.z), 'on her feet beside it');
    s.sit(); for (let i = 0; i < 60; i++) s.step(0); assert.equal(s.mode, 'sit', 'she may stay for longer');
  }
});
// --- The boat -------------------------------------------------------------------------------
const steer = (s, x, z, near = 2, most = 30 * 90, hard = true) => { let t = 0; while (Math.hypot(x - s.x, z - s.z) > near && t++ < most) { const d = ((Math.round(Math.atan2(x - s.x, z - s.z) * 2048 / Math.PI) - s.yaw + 2048) & 4095) - 2048; s.step((Math.abs(d) < 900 ? PAD.UP : 0) | (hard ? PAD.SQ : 0) | (Math.abs(d) > 50 ? (d > 0 ? PAD.RIGHT : PAD.LEFT) : 0)); } return t / 30; };
await test('the boat: she gets in at the jetty, rows to the middle, and lands on any side of the lake', () => {
  const s = new Sim(4), press = (b) => { s.boat.leak = 0; s.step(0); s.step(b); s.step(0); }; assert.ok(floats(s.boat.x, s.boat.z, s.boat.yaw)); s.x = s.boat.x; s.z = -0.8; s.step(0); assert.equal(s.near, 'boat'); press(PAD.CIR); assert.equal(s.mode, 'row'); assert.ok(s.aboard);
  for (const hard of [false, true]) { const q = new Sim(4); q.board(); const t = steer(q, HEART.x, HEART.z, 2, 2700, hard); assert.ok(t < 24, `straight for the middle takes ${t.toFixed(0)} s`); }
  const out = steer(s, HEART.x, HEART.z); assert.ok(out > 6 && out < 22, `out in ${out.toFixed(0)} s`); assert.ok(offshore(s.x, s.z) > 34); assert.ok(s.events.some((e) => e.t === 'middle')); assert.ok(s.events.filter((e) => e.t === 'stroke').length > 4);
  for (const i of [47, 40, 17, 24, 11, 54]) {
    const a = i / 32 * Math.PI, r = RADIUS[i] - 2.4; steer(s, Math.cos(a) * r, Math.sin(a) * r, 1.4); for (let k = 0; k < 150 && !s.land; k++) steer(s, Math.cos(a) * (r + 3), Math.sin(a) * (r + 3), 1, 1, false); assert.ok(s.land, `no landing at ${i}`);
    press(PAD.CIR); assert.equal(s.mode, 'walk', `ashore at ${i}`); assert.ok(!s.aboard && s.canStand(s.x, s.z)); assert.equal(s.spot(), 'boat', 'and in again from the same place'); press(PAD.CIR); assert.equal(s.mode, 'row');
  }
  assert.ok(floats(s.boat.x, s.boat.z, s.boat.yaw));
});
await test('the boat: it never runs aground, and wherever she lands she can walk home and reach it again', () => {
  const k = 0.3, base = new Sim(1), seen = new Set(), q = [[Math.round(base.x / k), Math.round(base.z / k)]];
  while (q.length) { const [i, j] = q.pop(), key = `${i},${j}`; if (seen.has(key) || !base.canStand(i * k, j * k)) continue; seen.add(key); q.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]); }
  const linked = (x, z) => { for (let a = -2; a < 3; a++) for (let b = -2; b < 3; b++) if (seen.has(`${Math.round(x / k) + a},${Math.round(z / k) + b}`)) return true; return false; }, spokes = new Set();
  for (const seed of [1, 2]) { const r = new Rng(seed), s = new Sim(2); s.board(); let pad = 0, still = 0;
    for (let t = 0; t < 30 * 400; t++) {
      if (t % 40 === 0) pad = (r.f() < 0.85 ? PAD.UP : r.f() < 0.6 ? PAD.DOWN : 0) | (r.f() < 0.3 ? PAD.LEFT : r.f() < 0.4 ? PAD.RIGHT : 0) | (r.f() < 0.5 ? PAD.SQ : 0);
      const { x, z, yaw } = s; s.boat.leak = 0; s.step(pad); s.events.length = 0; assert.ok(floats(s.boat.x, s.boat.z, s.boat.yaw), `aground at ${s.x},${s.z}`); still = pad && x === s.x && z === s.z && yaw === s.yaw ? still + 1 : 0; assert.ok(still < 30 * 9, `stuck at ${s.x},${s.z}`);
      if (s.land && t % 25 === 0) { const [a, b] = s.land; spokes.add(wedge(a, b)); assert.ok(linked(a, b), `cut off at ${a},${b}`); const w = new Sim(3); w.eel = { n: 1, box: 1 }; if (Math.hypot(a - KEEP.x, b - KEEP.z) > 1.9) { Object.assign(w.boat, s.boat); w.x = a; w.z = b; assert.equal(w.spot(), 'boat', `no way back in at ${a},${b}`); } assert.ok(hullDist(s.boat, a, b) < REACH); }
    } }
  assert.ok(spokes.size > 30, `lands at ${spokes.size}`);
});
await test('the boat: the zander is in the middle, a perfect cast from land just reaches it, and an ordinary one does not', () => {
  const Z = SPECIES.indexOf(byId.zander), best = (r) => { let w = 0; const s = new Sim(1, { log: Object.fromEntries(FISH.filter((f) => f !== 'zander').map((f) => [f, { n: 1 }])) }); s.hour = 20; for (let i = 0; i < 64; i++) { const a = i / 32 * Math.PI, R = RADIUS[i] + 0.9; s.x = Math.cos(a) * R; s.z = Math.sin(a) * R; for (const t of [-0.3, -0.15, 0, 0.15, 0.3]) w = Math.max(w, s.placeWeights(s.x - Math.cos(a + t) * r, s.z - Math.sin(a + t) * r, 'jig')[Z]); } return w; };
  assert.equal(best(26), 0); assert.ok(best(32 * 1.05 * 1.08) > 0.9);
  const s = new Sim(1); s.hour = 20; Bot.stand(s, 'zander'); assert.ok(s.aboard); for (let k = 0; k < 8; k++) for (const r of [12, 20]) assert.ok(s.placeWeights(s.x + Math.sin(k * 0.785) * r, s.z + Math.cos(k * 0.785) * r, 'jig')[Z] > 0.5, `${k}, ${r} m`);
  assert.deepEqual(goal({ ...new Sim(1), log: Object.fromEntries(FISH.filter((f) => f !== 'zander').map((f) => [f, 1])), hour: 17, want: null, aboard: false }), ['Zander', 'Middle of the lake, take the boat', 'Jig, now until 06:00']);
});
await test('the boat: after a cast, a catch or a lost fish she is back at the oars, and in the morning it lies by the jetty', () => {
  const s = new Sim(8); s.hour = 20; Bot.stand(s, 'zander'); const tap = (b) => { s.step(0); s.step(b); };
  tap(PAD.X); assert.equal(s.mode, 'ready'); tap(PAD.CIR); assert.equal(s.mode, 'row'); tap(PAD.X); for (let i = 0; i < 12; i++) s.step(0); for (let i = 0; i < 25; i++) s.step(PAD.X); while (s.mode !== 'water') s.step(0); const { x, z } = s; tap(PAD.SQ); assert.equal(s.mode, 'ready'); tap(PAD.CIR); assert.equal(s.mode, 'row'); assert.ok(Math.hypot(s.x - x, s.z - z) < 0.01, 'the boat stays where it is');
  s.lx = s.x + 6; s.lz = s.z; s.startFight(s.makeFish(byId.zander, s.lx, s.lz, 5), 1); s.lose('gone', false); for (let i = 0; i < 60; i++) s.step(0); assert.equal(s.mode, 'row');
  s.startFight(s.makeFish(byId.zander, s.lx, s.lz, 5), 1); s.mode = 'land'; s.timer = 1; s._land(); assert.equal(s.mode, 'caught'); s.done(); assert.equal(s.mode, 'row');
  const save = s.toSave(); assert.ok(!('boat' in save) && !('aboard' in save)); const n = new Sim(1, save); assert.deepEqual(n.boat, moored()); assert.ok(!n.aboard); s.aboard = false; s.sleepUntil(6); assert.deepEqual(s.boat, moored());
  assert.ok(ashore(moored(), (a, b) => s.canStand(a, b)), 'she can step out at the jetty');
});
await test('straight across: one button by the boat, no menu, a loading screen, and the boat goes with her', () => {
  const G = new Game({ assets: { cabin }, store: memory() }), s = new Sim(3); while (G.snd.loadNext()); s.hour = 12; s.x = s.boat.x; s.z = -0.8; G.go(new Play(G, s), true); G.fadeK = 0; G.fadeTo = 0;
  const go = (place) => { for (let i = 0; i < 20; i++) G.frame(0); assert.equal(s.across.id, place); const h = s.hour, near = s.near; if (!s.aboard) assert.equal(near, 'boat', `beside it before ${place}`); G.frame(PAD.R2); assert.ok(G.over[0] instanceof Loading); let t = 0; while (G.over.length && t++ < 90) G.frame(t % 3 ? PAD.X : 0); assert.ok(t < 60, 'two seconds'); const p = PLACES.find((q) => q.id === place); assert.equal(s.mode, 'walk'); assert.ok(!s.aboard && s.canStand(s.x, s.z)); assert.ok(Math.hypot(s.x - p.x, s.z - p.z) < 5); assert.ok(floats(s.boat.x, s.boat.z, s.boat.yaw)); assert.equal(s.boat.leak, DRY); assert.equal(s.spot(), 'boat', 'and it lies beside her'); assert.ok(s.hour > h + 0.05 && s.hour < h + 0.9, `${((s.hour - h) * 60).toFixed(0)} minutes`); };
  go('gropa'); go('jetty'); s.board(); Object.assign(s.boat, { x: HEART.x, z: HEART.z, leak: 0.9 }); s.x = HEART.x; s.z = HEART.z; go('jetty'); s.board(); go('gropa');
  for (let k = 0; k < 64; k += 5) { const q = new Sim(2), a = k * Math.PI / 32, r = RADIUS[k] - 6; q.board(); Object.assign(q.boat, { x: Math.cos(a) * r, z: Math.sin(a) * r }); q.x = q.boat.x; q.z = q.boat.z; q.cross(); assert.ok(q.canStand(q.x, q.z)); assert.equal(q.spot(), 'boat'); }
  const w = new Sim(2); w.x = HOME - 45; w.z = 1.6; w.events.length = 0; w.step(0); w.step(PAD.R2); assert.ok(!w.events.some((e) => e.t === 'across'), 'not without the boat'); w.x = w.boat.x; w.z = -0.8; w.step(0); w.step(PAD.CIR); assert.equal(w.mode, 'row', 'and the other button gets in without asking');
});
await test('the boat leaks: three fast casts or two slow ones and the way there and back fit in, and it sinks if she stays for longer', () => {
  const dry = () => { const s = new Sim(6); s.hour = 12; s.board(); s.lure = 3; return s; }, quiet = (s) => { s.spawnIn = 99; };
  // Out to the middle, some casts with nothing on, and in to the nearest shore.
  const cast = (s, power, duty) => { for (let i = 0; i < 20; i++) s.step(0); s.step(PAD.X); for (let i = 0; i < 20; i++) s.step(0); while (s.mode !== 'charge' || s.power < power) s.step(PAD.X); s.step(0); assert.equal(s.mode, 'cast'); while (s.mode === 'cast') s.step(0); for (let i = 0; i < 75; i++) { quiet(s); s.step(0); } for (let k = 0; s.mode === 'water' && k < 6000; k++) { quiet(s); s.step(k % 12 < duty ? PAD.X : 0); } assert.equal(s.mode, 'ready'); s.step(PAD.CIR); assert.equal(s.mode, 'row'); };
  const stock = { ...new Sim(1).stock };
  for (const [n, power, duty] of [[3, 0.9, 12], [2, 0.5, 5]]) { const s = dry(); steer(s, HEART.x, HEART.z, 2, 2700, false); for (let k = 0; k < n; k++) cast(s, power, duty); assert.ok(s.boat.leak > WARN[0] && s.boat.leak < 0.85, `after ${n} casts ${s.boat.leak.toFixed(2)}`);
  for (let k = 0; k < 900 && !s.land; k++) steer(s, 0, -RADIUS[48] - 3, 1, 1, false); assert.ok(s.land && s.mode === 'row', 'home in time'); s.events.length = 0; s.step(0); s.step(PAD.CIR); assert.equal(s.mode, 'walk'); assert.equal(s.boat.leak, DRY); assert.ok(s.events.find((e) => e.t === 'ashore').full, 'she tips it out'); }
  // The last warning leaves time to reach land from the middle, without hurrying.
  const w = dry(); steer(w, HEART.x, HEART.z); w.boat.leak = WARN[1]; for (let k = 0; k < 2000 && !w.land && w.mode === 'row'; k++) steer(w, 0, -RADIUS[48] - 3, 1, 1, false); assert.ok(w.land, `sank at ${w.x.toFixed(0)},${w.z.toFixed(0)}`);
  // A fish on the line stops the clock.
  const f = dry(); f.boat.leak = 0.999; f.lx = f.x + 6; f.lz = f.z; f.startFight(f.makeFish(byId.perch, f.lx, f.lz, 3), 1); f.fight.t = 1e9; f.fight.st = 'rest'; for (let i = 0; i < 300; i++) { f.fight.hold = 1; f.step(0); } assert.equal(f.mode, 'fight'); assert.equal(f.boat.leak, 0.999);
  // Staying: two warnings, down it goes, and she is on the shore with everything but the boat ride.
  for (const mode of ['row', 'water']) { const q = dry(); steer(q, HEART.x, HEART.z); if (mode === 'water') Object.assign(q, { mode, timer: 1, lx: q.x + 20, lz: q.z, ly: 1, fish: [], twitchT: 9, stillT: 0, sinceMove: 9 }); const seen = [], t0 = q.ticks; for (let i = 0; i < 30 * (FILLS + 20) && !seen.includes('sunk'); i++) { quiet(q); q.step(0); for (const e of q.events) if (/filling|sink|sunk/.test(e.t)) seen.push(e.t); q.events.length = 0; }
    assert.deepEqual(seen, ['filling', 'filling', 'sink', 'sunk']); assert.ok((q.ticks - t0) / 30 > FILLS * 0.8); assert.equal(q.mode, 'walk'); assert.ok(!q.aboard && q.canStand(q.x, q.z)); assert.deepEqual(q.boat, moored()); assert.deepEqual(q.stock, stock); assert.equal(q.fish.length, 0); }
});
await test('palettes: every one has a place of its own in video memory', () => {
  const used = new Map([[INK_CLUT, 'ink']]); for (const t of Object.values(TEX)) for (let l = 0; l < (t.fogged ? 16 : 1); l++) { const c = t.clut + (l << 6); assert.ok(!used.has(c), `${t.name} and ${used.get(c)}`); used.set(c, t.name); }
});
await test('a day at the lake: there is nearly always something to catch, and the advice wastes no time', () => {
  for (let h = 6; h < 24; h += 0.5) assert.ok(biting({ log: {}, flags: {}, hour: h }).length >= (h < 20 ? 3 : 2), `at ${h}`);
  for (const f of SPECIES.slice(0, 7)) for (let h = 7; h <= 17; h += 0.5) { let w = 0; while (f.hour(h + w) <= 0.4) w += 0.5; assert.ok(w <= (f.id === 'zander' ? 9 : 3.5), `${f.id} at ${h}: ${w} h`); }
  // A full cast from the place in the book lands where that fish is the likeliest one.
  for (const [id, h] of [['tench', 9], ['tench', 18], ['bream', 15], ['zander', 17]]) { const s = new Sim(1); Bot.stand(s, id); s.hour = h; for (const r of [22, 26, 30, 34.5].map((q) => q * s.L.cast)) { const a = s.yaw * Math.PI / 2048, w = s.placeWeights(s.x + Math.sin(a) * r, s.z + Math.cos(a) * r, s.L.id); assert.equal(SPECIES[w.indexOf(Math.max(...w))].id, id, `${id} at ${h}, ${r} m`); } }
  // Seven pages in a row, at different speeds, always going for the one the game suggests.
  for (const [pace, most] of [[1, 3.5], [1.5, 1], [2, 1], [2.5, 1]]) { let h = 7.2, wait = 0; const sim = { log: {}, flags: {}, get hour() { return h % 24; } }, order = []; for (let n; (n = nextPage(sim));) { if (!n.now) { h += 0.1; wait += 0.1; continue; } order.push(n.s.id); sim.log[n.s.id] = 1; h += pace; } assert.equal(order[0], 'perch'); assert.equal(order.length, 7); assert.ok(wait < most, `${pace} h a page: waits ${wait.toFixed(1)} h, ${order}`); }
  for (const h of [10.1, 11, 12.4, 13.3]) { const n = nextPage({ log: Object.fromEntries(FISH.filter((f) => f !== 'zander').map((f) => [f, 1])), flags: {}, hour: h }); assert.equal(n.now, false); assert.equal(n.from, 16, 'the same time, whenever she asks'); }
});
await test('the river: trout bite where it runs out, not perch, and the river itself says that it is too shallow', () => {
  const at = (i, d) => { const a = i / 64 * Math.PI * 2, r = RADIUS[Math.floor(i)] + d; return [Math.cos(a) * r, Math.sin(a) * r]; }, T = SPECIES.indexOf(byId.trout), P = SPECIES.indexOf(byId.perch);
  // From either bank, morning to evening. With the perch in the book trout lead clearly, however far the cast; before that, up to 20 m, because beyond it is the perch's own water.
  for (const log of [{}, { perch: { n: 1 } }]) for (const i of [15.5, 20.5]) for (const h of [7, 9, 12.5, 15, 19]) for (const far of log.perch ? [8, 14, 20, 26, 30] : [8, 14, 20]) for (const turn of [-0.2, 0, 0.2]) {
    const s = new Sim(1, { log }); s.hour = h; [s.x, s.z] = at(i, 1); const a = Math.atan2(-s.x, -s.z) + turn, w = s.placeWeights(s.x + Math.sin(a) * far, s.z + Math.cos(a) * far, 'spinner'); assert.ok(w[T] > w[P] * (log.perch ? 3 : 1), `${i}, ${h} h, ${far} m, ${turn}: trout ${w[T].toFixed(2)}, perch ${w[P].toFixed(2)}`);
  }
  const all = Object.fromEntries(SPECIES.map((f) => [f.id, { n: 1 }])), w = (log) => { const s = new Sim(1, { log }); s.hour = 10; Bot.stand(s, 'perch'); return s.placeWeights(s.x + 14, s.z, 'spinner')[P]; }; assert.equal(w(all), w({}), 'with a full book nothing keeps back');
  const s = new Sim(1), B = BRIDGES[1]; s.x = B.a[0] + B.ux * B.len / 2; s.z = B.a[1] + B.uz * B.len / 2; const out = Math.round(Math.atan2(s.x, s.z) * 2048 / Math.PI) & 4095, press = () => { s.mode = 'walk'; s.events.length = 0; s.step(0); s.events.length = 0; s.step(PAD.X); return s.events.find((e) => e.t === 'nowater' || e.t === 'ready'); };
  s.yaw = out; assert.deepEqual(press(), { t: 'nowater', shallow: true, far: false }); s.yaw = (out + 2048) & 4095; assert.equal(press().t, 'ready', 'the other way is the lake'); s.x = HOME - 44; s.z = 0; s.yaw = 3072; assert.deepEqual(press(), { t: 'nowater', shallow: false, far: false }); s.yaw = 1024; s.x = -RADIUS[32] - 9; s.z = -2; assert.deepEqual(press(), { t: 'nowater', shallow: false, far: true }, 'too far back to land a fish');
  const [x, z] = at(18, 9), c = new Sim(1); [c.x, c.z] = at(20.5, 4); Object.assign(c, { mode: 'cast', timer: 0, castT: 0.5, castFrom: [c.x, c.z], tx: x, tz: z }); for (let k = 0; k < 40 && c.mode === 'cast'; k++) c.step(0); assert.equal(c.events.find((e) => e.t === 'land').shallow, true, 'a cast into the river');
});
await test('active quests: one button goes through every fish that can be caught, with where, what and when', () => {
  const s = new Sim(1); s.hour = 11; const seen = [], look = () => { const g = goal(s); seen.push(g[0]); assert.equal(g.length, 3); const f = SPECIES.find((q) => g[0] === q.name), all = `${g[1]}, ${g[2]}`.toLowerCase(); assert.match(g[2], /(now until|from) \d\d:\d\d/i); assert.ok(all.includes(f.place.toLowerCase()) && all.includes(f.use), all); assert.equal(all.includes('take the boat'), !!f.boat); assert.equal(/now until/i.test(g[2]), f.hour(11) > 0.4, `${f.id}: ${g[2]}`); return f; };
  const first = look(); assert.equal(first.id, 'perch'); assert.equal(others(s), '{t} Cycle active quests  1/7'); let later = false; for (let i = 1; i < 7; i++) { assert.ok(otherFish(s)); const f = look(), now = f.hour(11) > 0.4; assert.ok(!(later && now), 'those that bite now come first'); later = later || !now; assert.equal(others(s), `{t} Cycle active quests  ${i + 1}/7`); }
  assert.equal(new Set(seen).size, 7); assert.ok(later); otherFish(s); assert.equal(s.want, null, 'round to the suggestion'); assert.equal(look().id, 'perch');
  // The hours it gives are the hours it keeps.
  for (const f of SPECIES) for (let h = 0; h < 24; h += 0.7) { const n = nextPage({ log: {}, flags: { red: true }, hour: h, want: f.id }); assert.equal(n.s, f); assert.equal(n.now, f.hour(h) > 0.4); if (!n.now) assert.ok(f.hour(n.from) > 0.4 && f.hour((n.from + 23.4) % 24) <= 0.4, `${f.id} from ${n.from}`); else assert.ok(f.hour(n.to) <= 0.4 && f.hour((n.to + 23.4) % 24) > 0.4, `${f.id} until ${n.to}`); }
  assert.equal(nextPage({ log: {}, flags: {}, hour: 11, want: 'bream' }).from, 13, 'as the logbook says'); assert.equal(nextPage({ log: {}, flags: {}, hour: 11, want: 'zander' }).from, 16);
  // The choice stays until that fish is caught. Berta is not there before the red spoon is.
  s.want = 'zander'; s.hour = 12; assert.equal(goal(s)[0], 'Zander'); s.lure = 3; s.startFight(s.makeFish(byId.zander, 5, 5, 3), 1); s.mode = 'land'; s.timer = 1; s._land(); assert.equal(s.want, null); assert.ok(!goal(s)[0].includes('Zander'));
  const last = new Sim(1); for (const id of FISH) last.log[id] = { n: 1 }; assert.equal(goal(last)[0], 'The last page'); assert.equal(others(last), '{t} Cycle active quests'); assert.ok(otherFish(last)); assert.match(others(last), /1\/7$/); for (let i = 0; i < 7; i++) otherFish(last); assert.equal(goal(last)[0], 'The last page'); last.flags.red = true; assert.equal(goal(last)[0], 'Old Berta'); assert.equal(others(last), ''); assert.ok(!otherFish(last), 'only one is left');
});
await test('a first fight: three lessons, each long enough to read, and nothing on top of "Lower the rod"', () => {
  const G = new Game({ assets: { cabin }, store: memory() }), sim = new Sim(1); while (G.snd.loadNext()); Bot.stand(sim, 'trout'); const play = new Play(G, sim), ui = G.ui, time = {}; G.go(play, true); for (let i = 0; i < 12; i++) G.frame(0);
  sim.mode = 'water'; sim.lx = sim.x * 0.5; sim.lz = sim.z * 0.5; sim.startFight(sim.makeFish(byId.trout, sim.lx, sim.lz, 3), 1); const F = sim.fight, on = {}; let jumps = 0;
  const N = ui.note, C = ui.call; ui.note = function (t, ...o) { on.note = t; return N.call(this, t, ...o); }; ui.call = function (b, t, ...o) { if (t === 'Lower the rod') on.call = t; return C.call(this, b, t, ...o); };
  for (let i = 0; i < 30 * 70 && !sim.flags.h_tire; i++) { Object.assign(F, { S: 0.8, d: 14, T: 50, hold: 1, strain: 0 }); if (F.jumps > 3) F.jumps = 0; on.note = on.call = ''; G.frame(i % 30 < 15 ? PAD.X : 0); assert.equal(sim.mode, 'fight'); if (on.call) { jumps++; assert.equal(on.note, ''); } if (on.note) time[on.note] = (time[on.note] || 0) + 1 / 30; }
  assert.ok(jumps > 10, 'it jumped'); for (const k of ['line', 'lean', 'tire']) assert.ok(time[HINTS[k]] > 3.5, `${k}: ${time[HINTS[k]]} s`); assert.ok(sim.flags.h_line && sim.flags.h_lean && sim.flags.h_tire);
});
await test('solid things: she cannot walk into them, the camera stays out of the cottages, and every place can be reached', () => {
  const s = new Sim(1), step = 0.25, key = (i, j) => i * 1000 + j, seen = new Set(), todo = [[Math.round((HOME - 40.5) / step), Math.round(1.6 / step)]], at = (x, z) => { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (seen.has(key(Math.round(x / step) + i, Math.round(z / step) + j))) return true; return false; };
  seen.add(key(...todo[0]));
  while (todo.length) { const [i, j] = todo.pop(); for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (!seen.has(key(a, b)) && s.canStand(a * step, b * step)) { seen.add(key(a, b)); todo.push([a, b]); } }
  for (const f of SPECIES) { const q = new Sim(1); Bot.stand(q, f.id); assert.ok(q.aboard || at(q.x, q.z), `${f.id}: its place cannot be reached`); }
  for (const [n, x, z] of [['door', CABIN.door[0] + 0.9, CABIN.door[1]], ['bench', HOME - 41.9, 3.4], ['trap', TRAP.x, TRAP.z], ['keep box', KEEP.x, 0.6]]) assert.ok(at(x, z), `${n} cannot be reached`);
  for (const q of SOLIDS) for (const k of seen) assert.equal(inside(q, Math.round(k / 1000) * step, (k - Math.round(k / 1000) * 1000) * step), 0, q.name);
  // Hung up to dry around her, the net lets her out again.
  s.trap = null; s.x = NETDRY.x; s.z = NETDRY.z; s.yaw = 0; for (let i = 0; i < 60; i++) s.step(PAD.UP); assert.equal(inside(NETDRY, s.x, s.z), 0, 'she is caught in the net');
});
await test('the box by the bar says what to do: wait with a worm, and which way to change with a lure', () => {
  for (const say of ['', 'Not its favourite', 'Better deeper', 'Better higher']) assert.match(advice('worm', say), /wait$/, say); for (const say of ['Too fast', 'Better slower']) assert.match(advice('worm', say), /^Stop reeling/);
  assert.equal(advice('plug', ''), 'Good, keep going'); assert.match(advice('plug', 'Better deeper'), /tap/); assert.match(advice('spoon', 'Better deeper'), /sink/); assert.match(advice('jig', 'Too fast'), /tap/); assert.match(advice('spinner', 'Better faster'), /hold/);
  const deep = (pad) => { const s = new Sim(3); Bot.stand(s, 'zander'); s.lure = 2; const a = s.yaw * Math.PI / 2048; Object.assign(s, { mode: 'water', timer: 1, lx: s.x + Math.sin(a) * 18, lz: s.z + Math.cos(a) * 18, ly: 1, fish: [], spawnIn: 1e9, twitchT: 9, stillT: 0, sinceMove: 9 }); for (let i = 0; i < 150; i++) s.step(pad(i)); return s.ly; };
  assert.ok(deep((i) => (i % 9 < 4 ? PAD.X : 0)) > deep(() => PAD.X) + 0.3, 'tapping takes a plug deeper');
  // The whole wait for a roach: the box is there from the first second to the strike, and never praises her for sitting still.
  const G = new Game({ assets: { cabin }, store: memory() }), sim = new Sim(36); while (G.snd.loadNext()); Bot.stand(sim, 'roach'); sim.hour = 12; const play = new Play(G, sim), ui = G.ui, seen = []; G.go(play, true); for (let i = 0; i < 12; i++) G.frame(0);
  sim.mode = 'water'; Object.assign(sim, { timer: 0, lx: sim.x + 10, lz: sim.z, ly: 0.05, lv: 0, pace: 0, fish: [], spawnIn: 1, twitchT: 9, stillT: 0, sinceMove: 9 }); let on = 0, all = 0;
  const R = ui.rich, T = ui.text, box = (t) => { if (/wait|Wait for/.test(t) && !/dips/.test(t)) { on++; if (seen.at(-1) !== t) seen.push(t); } }; ui.rich = function (t, ...o) { if (o[1] === 174) box(t); return R.call(this, t, ...o); }; ui.text = function (t, ...o) { if (o[1] === 191) box(t); return T.call(this, t, ...o); };
  for (let i = 0; i < 30 * 60 && !(sim.bite && sim.bite.open); i++) { G.frame(0); if (!(sim.bite && sim.bite.open)) all++; } assert.ok(sim.bite && sim.bite.open, 'a bite'); assert.ok(on >= all - 1, `${on} of ${all} frames`); assert.equal(seen[0], 'Wait for a fish'); assert.equal(seen.at(-1), 'Nibbling, wait');
});
await test('gauges: a fish that has only just begun to follow has a reason to show', () => {
  const G = new Game({ assets: { cabin }, store: memory() }), sim = new Sim(1); Bot.stand(sim, 'roach'); const play = new Play(G, sim); play.demo = false; G.go(play, true);
  const s = { L: sim.L, fish: [{ st: 'follow', i: 0.5, good: false, why: 'Too deep' }] };
  G.g.begin(); for (let i = 0; i < 20; i++) play.interest(s);
  s.fish = [{ st: 'follow', i: 0.6 }]; play.interest(s); assert.equal(play.whyT, 1);
  for (let i = 0; i < 20; i++) play.interest(s);
});
await test('simulation: same seed, same day', () => {
  const run = () => { const s = new Sim(9), b = new Bot(new Rng(2), 0.7, 'perch'); Bot.stand(s, 'perch'); for (let i = 0; i < 4000; i++) { s.step(b.pad(s)); if (s.mode === 'caught') s.done(); } return JSON.stringify([s.toSave(), s.x, s.rng]); };
  assert.equal(run(), run());
});

// The whole game in parts that hand over a save: the start, each fish, the end.
const player = (seed) => {
  const store = memory(), G = new Game({ assets: { cabin, feast }, store }), seen = new Set(), out = new Uint8Array(320 * 240 * 4), L = new Float32Array(735), R = new Float32Array(735), n = { frames: 0, slow: 0, dropped: 0, worst: 0 };
  const step = (pad = 0) => { const v = G.frame(pad); n.frames++; if (v > 2) n.slow++; n.worst = Math.max(n.worst, v); n.dropped += G.g.last.dropped; seen.add(G.screen.constructor.name); for (let k = 0; k < v; k++) G.tick(); if (n.frames % 40 === 0) G.spu.render(L, R, 735); if (n.frames % 200 === 0) { G.gpu.scanout(out); assert.ok(out.some((x, i) => i % 4 !== 3 && x > 20) || G.fadeK > 0.5 || (G.screen.constructor.name === 'Door' && (G.screen.t < 10 || G.screen.t > 54)) || G.screen.constructor.name === 'Boot', 'black picture on ' + G.screen.constructor.name); } };
  const until = (f, pad = () => 0, max = 4000) => { for (let i = 0; i < max; i++) { if (f()) return; step(pad(i)); } assert.fail(`stuck on ${G.screen.constructor.name} (${G.over.map((o) => o.constructor.name)}), ${G.screen.sim ? G.screen.sim.mode + ' near ' + G.screen.sim.near + ' at ' + [G.screen.sim.x, G.screen.sim.z, G.screen.sim.speed] : ''}: ${f}`); };
  const press = (b) => (i) => (i % 8 < 2 ? b : 0), is = (C) => () => G.screen.constructor === C || G.screen.constructor.name === C, bot = new Bot(new Rng(seed), 0.9);
  const fishFor = (id) => {
    const sim = G.screen.sim; sim.hour = PLAN[id].hour; sim.mode = 'walk'; Bot.stand(sim, id); G.screen.place(); bot.target = id; if (id === 'trout') sim.day += (5 - sim.day % 3) % 3;
    for (let i = 0; i < 30 * 60 * 14 && !sim.log[id]; i++) { if (G.over[0] instanceof Trophy) step(press(PAD.X)(i)); else { if (sim.mode === 'walk' && !G.over.length) { sim.refill(); if (Math.abs(sim.hour - PLAN[id].hour) > 1.5) sim.hour = PLAN[id].hour; if (sim.L.id !== PLAN[id].lure || (PLAN[id].at === 'boat' && !sim.aboard)) Bot.stand(sim, id); } step(bot.pad(sim) & ~PAD.START); } }
    assert.ok(sim.log[id], `no ${id} in 14 minutes`); until(() => sim.mode !== 'caught', press(PAD.X));
  };
  const report = () => { assert.equal(n.dropped, 0, 'polygons lost to a full packet buffer'); console.log(`    ${n.frames} frames, ${(100 * n.slow / n.frames).toFixed(1)}% slow, worst ${n.worst} vblanks, screens: ${[...seen].join(' ')}`); };
  return { G, store, step, until, press, is, fishFor, report };
};
group = 'game:start';
await test('the game, start: power on, title, story, lake', async () => {
  const { G, until, press, is, report } = player(6);
  until(is('Title')); until(() => G.screen.menu, press(PAD.START)); until(is('Story'), press(PAD.X)); until(is('HowTo'), press(PAD.X)); until(is(Play), press(PAD.X)); assert.equal(G.screen.sim.entries, 0); report();
});
for (const id of FISH) {
  group = `game:${id}`;
  await test(`the game: ${id}`, async () => { const { G, fishFor, report } = player(6 + FISH.indexOf(id)); while (G.snd.loadNext()); G.go(new Play(G, new Sim(41 + FISH.indexOf(id))), true); fishFor(id); report(); });
}
group = 'game:end';
await test('the game, end: seven pages, red spoon, Old Berta, credits', async () => {
  const { G, store, step, until, press, is, fishFor, report } = player(6); while (G.snd.loadNext()); assert.equal(G.card.check(), 'empty');
  const sim = new Sim(48); for (const id of FISH) sim.log[id] = { n: 1, kg: 1, cm: 40, day: 1, hour: 9 }; assert.equal(sim.entries, 7); sim.x = HOME - 46.5; sim.z = 5.5; G.go(new Play(G, sim), true);
  until(is(Cabin), press(PAD.CIR)); until(() => !G.screen.msg && !G.next && G.fadeK === 0, press(PAD.X));
  Object.assign(G.screen, { x: -0.7, z: 1.8 }); until(() => sim.flags.red, press(PAD.CIR)); until(() => !G.screen.msg, press(PAD.X));
  Object.assign(G.screen, { x: 1.25, z: 1.5 }); until(() => G.over[0] instanceof Tackle, press(PAD.CIR)); until(() => !G.over.length, press(PAD.X)); assert.equal(sim.L.id, 'red');
  Object.assign(G.screen, { x: -0.75, z: -1.2 }); until(() => G.over[0] instanceof Logbook, press(PAD.CIR)); until(() => !G.over.length, press(PAD.CIR), 60);
  Object.assign(G.screen, { x: 2.9, z: 0 }); until(is(Play), press(PAD.CIR)); fishFor('berta');
  until(is('Ending')); assert.ok(G.card.read().flags.done); until(is(Cabin), press(PAD.X)); until(() => G.screen.msg && !G.next && G.fadeK === 0); assert.match(G.screen.msg.pages[1], /Ålagille/);
  until(() => !G.screen.msg, press(PAD.X)); const table = SPOTS.find((q) => q.id === 'feast'), sit = () => { Object.assign(G.screen, { x: table.x, z: table.z }); until(() => G.over[0] instanceof FeastPage, press(PAD.CIR)); };
  sit(); until(() => !G.over.length, press(PAD.CIR)); assert.ok(is(Cabin)() && !sim.flags.feast, 'not yet'); for (let i = 0; i < 9; i++) step(0);
  sit(); until(is('Feast'), press(PAD.X)); assert.equal(sim.flags.feast, 'fish');
  // The frame that is due arrives whole in video memory, 15 of them a second, and the loop never runs past its end.
  const md = new MDEC(), whole = () => { const F = G.screen, c = feast.clips[F.pic], V = G.gpu.vram; assert.equal(F.on, F.due, 'the frame that is due'); md.short(c.codes.subarray(c.at[F.on], c.at[F.on + 1]), 320, 176, (x, px) => { for (let y = 0; y < 176; y += 7) for (let i = 0; i < 16; i += 3) assert.equal(V[y * 1024 + 640 + x + i], px[y * 16 + i], `${F.pic} ${F.on} at ${x + i},${y}`); }); };
  const to = (pic) => { until(() => G.screen.pic === pic && G.screen.k === 1, press(PAD.X)); for (let i = 0; i < 3; i++) step(0); whole(); };
  for (let i = 0; i < 90; i++) step(0); whole(); assert.equal(G.snd.song.name, 'feast'); for (const pic of ['food', 'sill', 'nils', 'gosta', 'bottles', 'quiet']) to(pic);
  until(() => G.screen.pic === 'look', press(PAD.X)); assert.equal(G.screen.k, 1, 'a cut, not a fade'); assert.equal(G.snd.song, null, 'the music stops'); for (let i = 0; i < 40; i++) step(press(PAD.X)(i)); assert.equal(G.screen.n, 0, 'nobody can skip the fall'); until(() => G.screen.n > 0); const { from, frames } = feast.clips.look; for (let i = 0; i < 120; i++) { step(0); assert.ok(G.screen.on >= from - 1 && G.screen.on < frames, 'they keep looking'); } whole();
  for (const pic of ['turn', 'bottle', 'skal']) { to(pic); assert.equal(G.snd.song, null, 'nobody plays'); } to('play'); assert.equal(G.snd.song.name, 'feast'); until(is('Credits'), press(PAD.X), 9000); for (let i = 0; i < 9; i++) step(0); assert.equal(G.snd.song.name, 'credits'); until(is('Title'), () => 0, 9000);
  assert.equal(new MemoryCard(store).check(), 'ok'); assert.equal(G.card.read().flags.feast, 'fish');
  // Again from the save, now with an eel in the box.
  const day = G.card.read().day; G.startGame({ ...G.card.read(), eel: { n: 1, kg: 1, cm: 82, day: 2, hour: 6, box: 1, free: 0 } }); until(() => is(Cabin)() && !G.next && G.fadeK === 0); assert.ok(!G.screen.msg || !/Ålagille/.test(G.screen.msg.pages.join()), 'invited only once'); until(() => !G.screen.msg, (i) => (G.screen.msg ? press(PAD.X)(i) : 0));
  sit(); until(is('Feast'), press(PAD.X)); assert.equal(G.save.flags.feast, 'eel'); assert.equal(G.save.eel.box, 0); assert.equal(G.save.day, day + 1); until(is('Title'), press(PAD.START), 9000); report();
});
group = 'game:eel';
await test('the game: the eel trap, a bright night, a wet night, into the keep box', async () => {
  const { G, until, press, is, report, step } = player(9); while (G.snd.loadNext()); const sim = new Sim(5); sim.hour = 18; G.go(new Play(G, sim), true);
  const go = (x, z) => { sim.x = x; sim.z = z; sim.speed = 0; G.screen.place(); for (let i = 0; i < 12; i++) step(0); }, quiet = () => sim.mode === 'walk' && !G.over.length;
  const set = () => { until(() => G.over[0] instanceof TrapPage, press(PAD.CIR)); until(() => !G.over.length, press(PAD.X)); for (let i = 0; i < 20; i++) step(i < 6 ? PAD.X : 0); assert.ok(sim.trap && quiet(), 'set, and the same press did not cast'); };
  const sleep = () => {
    go(HOME - 46.5, 5.5); until(is(Cabin), press(PAD.CIR)); const read = (i) => (G.screen.msg ? press(PAD.X)(i) : 0); until(() => !G.screen.msg && !G.next && G.fadeK === 0, read); const day = sim.day;
    const p = SPOTS.find((q) => q.id === 'bed'); Object.assign(G.screen, { x: p.x, z: p.z }); until(() => G.over[0] instanceof Bed, press(PAD.CIR)); until(() => sim.day > day, press(PAD.X)); until(() => is(Cabin)() && !G.next && G.screen.msg);
    until(() => !G.screen.msg && !G.next && G.fadeK === 0, read); Object.assign(G.screen, { x: 2.9, z: 0 }); until(is(Play), press(PAD.CIR)); go(TRAP.x, TRAP.z);
  };
  const haul = () => { until(() => sim.mode === 'haul', press(PAD.CIR)); until(() => sim.mode !== 'haul', () => Bot.eel(sim)); };
  go(TRAP.x, TRAP.z); set(); until(() => G.screen.sim.near === 'trap'); step(PAD.CIR); step(0); assert.ok(quiet() && sim.trap, 'nothing to lift yet');
  sleep(); assert.ok(sim.trapReady); haul(); assert.ok(quiet() && !sim.trap && !sim.eel, 'moonlight: empty');
  set(); sleep(); haul(); assert.equal(sim.mode, 'caught'); until(() => G.over[0] instanceof Trophy); until(() => !G.over.length, press(PAD.X)); for (let i = 0; i < 20; i++) step(i < 6 ? PAD.X : 0);
  assert.ok(quiet(), 'putting the eel away did not cast'); assert.equal(sim.eel.n, 3); assert.equal(sim.entries, 0, 'the eel is not one of the eight'); const s = G.card.read(); assert.equal(s.eel.n, 3); assert.equal(s.eel.box, 3); assert.equal(s.trap, null);
  go(KEEP.x, 0.7); assert.equal(sim.spot(), 'keep'); until(() => G.over[0] instanceof KeepPage, press(PAD.CIR)); until(() => !G.over.length, press(PAD.X)); assert.equal(sim.eel.box, 3, 'the first answer leaves them there');
  for (let i = 0; i < 9; i++) step(0); until(() => G.over[0] instanceof KeepPage, press(PAD.CIR)); step(0); step(PAD.DOWN); step(0); until(() => !G.over.length, press(PAD.X)); step(0); assert.deepEqual([sim.eel.box, sim.eel.free, G.card.read().eel.free], [2, 1, 1]); for (let k = 0; k < 2; k++) sim.release(sim.x, sim.z, 0); for (let i = 0; i < 160; i++) step(0); assert.ok(quiet() && sim.near !== 'keep', 'nothing left in the box');
  sim.trap = { night: 4, told: 1 }; sim.day = 6; sim.hour = 7; go(TRAP.x, TRAP.z); haul(); assert.equal(sim.mode, 'caught'); until(() => G.over[0] instanceof Trophy); for (let i = 0; i < 50; i++) step(0); until(() => !G.over.length, press(PAD.CIR)); for (let i = 0; i < 160; i++) step(i < 6 ? PAD.CIR : 0);
  assert.ok(quiet(), 'letting it go did not open the trap again'); assert.deepEqual([sim.eel.n, sim.eel.box, sim.eel.free], [6, 2, 4], 'one let go from her hands, two in the box'); report();
});
group = 'menus';
await test('packet buffer: room to spare with the lure high over the middle of the lake', () => {
  const G = new Game({ assets: { cabin }, store: memory() }), s = new Sim(3); while (G.snd.loadNext()); s.x = HOME - 28; s.z = 0; const p = new Play(G, s); G.go(p, true); for (let i = 0; i < 12; i++) G.frame(0);
  s.step = () => { s.ticks++; }; Object.assign(s, { mode: 'water', timer: 1, fish: [], twitchT: 9, stillT: 0, sinceMove: 9 }); p.under = true; let most = 0;
  for (const x of [-6, -3, -1, 0, 1, 3]) for (const z of [-3, 0, 3]) for (const y of [0.3, 0.6, 2]) { s.lx = x; s.lz = z; s.ly = y; for (let i = 0; i < 12; i++) { G.frame(0); most = Math.max(most, G.g.last.words); assert.equal(G.g.last.dropped, 0); } }
  assert.ok(most < 31000, `${most} of 34816 words`); console.log(`    fullest frame: ${most} of 34816 words`);
});
// A console with `n` saves on its card, on the title screen with the menu open.
const titled = (n, store = memory()) => {
  const G = new Game({ assets: { cabin }, store }); while (G.snd.loadNext()); G.card.check();
  for (let i = 1; i <= n; i++) { const s = new Sim(i); s.day = i + 1; G.file = 0; G.autosave(s); }
  G.file = 0; const t = new Title(G); G.go(t, true); t.open();
  const tap = (b) => { G.frame(b); G.frame(0); }, wait = (k = 20) => { for (let i = 0; i < k; i++) G.frame(0); }, top = () => G.over.at(-1), days = () => G.card.list().filter(Boolean).map((f) => f.save.day), labels = () => t.menu.list.map((i) => i.label);
  wait(); return { G, t, tap, wait, top, days, labels };
};
await test('saves: a new game leaves the others alone, and asks for a block only when the card is full', () => {
  const none = titled(0); assert.ok(!none.labels().includes('Load game') && !none.labels().includes('Continue (day 1)'));
  const { G, tap, wait, days, labels } = titled(2); assert.deepEqual(labels().slice(0, 3), ['Continue (day 3)', 'Load game', 'New game']);
  tap(PAD.DOWN); tap(PAD.DOWN); tap(PAD.X); assert.equal(G.over.length, 0, 'no question'); assert.equal(G.next.constructor.name, 'Story');
  wait(60); G.go(new Play(G, new Sim(9)), true); G.autosave(); G.screen.sim.day = 8; G.autosave(); assert.deepEqual([G.file, days()], [3, [2, 3, 8]], 'the first free block, and the same one from then on');
  const full = titled(15); full.tap(PAD.DOWN); full.tap(PAD.DOWN); full.tap(PAD.X); const page = full.top(); assert.ok(page instanceof Saves); assert.equal(page.at, 0, 'starts on the oldest');
  full.tap(PAD.RIGHT); full.tap(PAD.X); assert.ok(page.ask, 'asks'); full.tap(PAD.X); assert.ok(!page.ask && !full.G.next, 'the first answer keeps it');
  full.tap(PAD.X); full.tap(PAD.DOWN); full.tap(PAD.X); assert.equal(full.G.next.constructor.name, 'Story'); assert.equal(full.G.file, 2); assert.equal(full.days().length, 15, 'nothing is gone before the new game saves');
});
await test('saves: load, delete and continue from the title', () => {
  const { G, t, tap, wait, top, days, labels } = titled(3);
  tap(PAD.DOWN); tap(PAD.X); let page = top(); assert.ok(page instanceof Saves && page.mode === 'load'); assert.equal(page.at, 2, 'starts on the newest');
  tap(PAD.SQ); tap(PAD.X); assert.deepEqual(days(), [2, 3, 4], 'the first answer keeps it'); tap(PAD.SQ); tap(PAD.DOWN); tap(PAD.X); assert.deepEqual(days(), [2, 3]); assert.equal(G.save.day, 3, 'continue goes to the newest that is left'); assert.ok(labels().includes('Continue (day 3)'));
  tap(PAD.X); assert.ok(!page.ask && !G.next, 'an empty block loads nothing'); tap(PAD.CIR); assert.equal(G.screen, t); assert.ok(!top() && t.menu);
  tap(PAD.DOWN); tap(PAD.X); page = top(); page.at = 0; tap(PAD.X); wait(60); assert.equal(G.screen.constructor.name, 'Cabin'); assert.deepEqual([G.screen.sim.day, G.file], [2, 1]);
  const one = titled(1); one.tap(PAD.DOWN); one.tap(PAD.X); one.tap(PAD.SQ); one.tap(PAD.DOWN); one.tap(PAD.X); one.tap(PAD.CIR); assert.deepEqual(one.labels()[0], 'New game', 'the last one gone, the menu has nothing to load');
});
await test('saves: from the logbook, into its own block or another', () => {
  const { G, tap, wait, top, days } = titled(2), sim = new Sim(5); sim.day = 6; G.file = 2;
  G.go(new Play(G, sim), true); wait(); G.overlay(new Logbook(G, sim)); tap(PAD.SQ); let page = top(); assert.ok(page instanceof Saves && page.mode === 'save'); assert.equal(page.at, 1, 'starts on its own block');
  tap(PAD.X); assert.ok(top() instanceof Logbook && top().ok, 'no question for its own'); assert.deepEqual(days(), [2, 6]);
  sim.day = 7; tap(PAD.SQ); page = top(); tap(PAD.LEFT); tap(PAD.X); assert.ok(page.ask, 'asks before another game is lost'); tap(PAD.CIR); assert.ok(!page.ask && top() === page); tap(PAD.RIGHT); tap(PAD.RIGHT); tap(PAD.X);
  assert.deepEqual([G.file, days()], [3, [2, 6, 7]], 'a free block takes it, and the old one stays as it was'); sim.day = 9; G.autosave(); assert.deepEqual(days(), [2, 6, 9], 'and the autosave follows');
});
await test('how to play: from the title and from the pause menu, and back to where it was opened', () => {
  const G = new Game({ assets: { cabin }, store: memory() }); while (G.snd.loadNext()); const t = new Title(G); G.go(t, true); t.open();
  const tap = (b) => { G.frame(b); G.frame(0); }, top = () => G.over.at(-1), read = () => { const h = top(); assert.ok(h instanceof HowTo); tap(PAD.LEFT); assert.equal(h.at, 0, 'the first page is the first'); for (let i = 1; i < HOWTO.length; i++) { tap(i & 1 ? PAD.RIGHT : PAD.X); assert.equal(h.at, i); } tap(PAD.RIGHT); assert.equal(top(), h, 'right does not leave the last page'); assert.equal(h.at, HOWTO.length - 1); tap(PAD.X); };
  for (let i = 0; i < 20; i++) G.frame(0); tap(PAD.DOWN); tap(PAD.X); read(); assert.equal(G.over.length, 0); assert.equal(G.screen, t); assert.ok(t.menu && !G.next, 'the title menu is still open');
  G.go(new Play(G, new Sim(3)), true); for (let i = 0; i < 20; i++) G.frame(0); tap(PAD.START); const pause = top(); assert.ok(pause instanceof Pause); tap(PAD.DOWN); tap(PAD.DOWN); tap(PAD.DOWN); tap(PAD.X); read(); assert.equal(top(), pause, 'back in the pause menu');
  tap(PAD.X); tap(PAD.CIR); assert.equal(top(), pause, 'closed from the first page');
});
await test('menus, every trick switched off, soft reset, 50 Hz', () => {
  const G = new Game({ assets: { cabin }, store: memory(), opts: { region: 'pal' } }); while (G.snd.loadNext());
  const sim = new Sim(3); sim.x = HOME - 28; sim.z = 0; G.go(new Play(G, sim), true); assert.equal(G.hz, 50);
  for (const C of [Pause, Options, MapPage, Logbook, Tackle, Workshop, Controls, HowTo]) { G.overlay(new C(G, C === Pause ? G.screen : sim)); for (let i = 0; i < 90; i++) G.frame(i % 6 < 2 ? [PAD.DOWN, PAD.RIGHT, PAD.UP][(i / 6 | 0) % 3] : 0); G.closeOverlay(true); G.frame(0); }
  for (const k of Object.keys(TRICKS)) { G.g.t[k] = false; for (let i = 0; i < 6; i++) G.frame(0); } for (const k of Object.keys(TRICKS)) G.g.t[k] = true;
  const w = new Workshop(G); G.overlay(w); for (const m of ['arm', 'vram']) { w.mode = m; for (let i = 0; i < 120; i++) G.frame(0); assert.ok(m === 'vram' ? G.gpu.disp.w === 640 : w.mode === 'watch' && w.n > 0); G.frame(PAD.CIR); G.frame(0); assert.equal(w.mode, 'menu'); }
  G.over = []; G.frame(PAD.L1 | PAD.L2 | PAD.R1 | PAD.R2 | PAD.START | PAD.SELECT); assert.equal(G.screen.constructor.name, 'Boot');
});

// Near ground must be cut and clipped, never dropped. See holes.mjs.
for (const part of PARTS) {
  group = `ground:${part}`;
  await test(`no holes in the ground: ${part}`, () => {
    const G = game(), { T } = measure(G, part); let views = 0;
    for (const [k, t] of Object.entries(T)) { views += t.n; assert.equal(t.hit, 0, `${k}: ${t.hit} of ${t.n} views with holes, worst ${(100 * t.worst).toFixed(1)}% of the screen`); assert.equal(t.drop, 0); }
    assert.ok(views > 100, `only ${views} views`);
  });
}
group = 'sorting';
for (const [part, most] of [['Linda, every pose', 2], ['the cabin, walking round it', 0.2], ['close to every object', 0.25], ['walking on the jetty and in the yard', 0.1], ['in the boat', 0.8]]) await test(`painted in the right order: ${part}`, async () => {
  assert.ok(VIEWS[part]); const r = await sorting(part), k = r.bad / r.all * 100; assert.ok(k < most, `${k.toFixed(2)}% wrong: ${[...r.sum].sort((a, b) => b[1] - a[1]).slice(0, 3)}`);
});
for (let k = 0; k < SCREENS; k++) {
  group = `screens:${k}`;
  await test(`screens, part ${k + 1}: text inside the television margin, readable, not overlapping`, () => {
    const mine = list.filter((q) => !q.mode && !/^(boot|credits|timing)/.test(q.name)).filter((_, i) => i % SCREENS === k); assert.ok(mine.length > 10);
    for (const st of mine) for (const p of problems(st, look(st))) assert.ok(/^contrast/.test(p) && Number(p.slice(8, 13)) >= 3, p);
  });
}
