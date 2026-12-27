// Renders the story film in Blender, five pieces at a time, and puts the shots after one another.
// Usage: node tools/render/story.mjs [shot ...]     about four minutes for all of it
//   TEST=first,last,step  only those frames, as a contact sheet (needs ffmpeg)
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { writeRoom } from './room.mjs';
const root = path.resolve(import.meta.dirname, '../..'), out = path.join(root, 'assets-src/render/story'), dir = path.join(import.meta.dirname, 'story'), SIZE = 320 * 176 * 3; mkdirSync(out, { recursive: true });
// The shots in order: how many frames, and over how many the shot before it dissolves into it.
const SHOTS = { door: [120, 0], book: [160, 0], fight: [46, 10], under: [45, 0], snap: [52, 0], laugh: [62, 0], photo: [76, 14], letter: [93, 0] }, PIECE = 55;
const want = process.argv.slice(2), test = process.env.TEST ? process.env.TEST.split(',').map(Number) : null, names = want.length ? want : Object.keys(SHOTS), t0 = performance.now(); let bad = 0;
writeRoom(); execFileSync('python3', [path.join(dir, 'pages.py')], { stdio: 'inherit' });
const jobs = names.flatMap((n) => (test ? [[n, ...test]] : Array.from({ length: Math.ceil(SHOTS[n][0] / PIECE) }, (_, i) => [n, i * PIECE, Math.min(SHOTS[n][0], (i + 1) * PIECE) - 1, 1]))), piece = (j) => path.join(out, `${j[0]}.${j[1]}.part`), all = [...jobs];
await Promise.all(Array.from({ length: Math.min(jobs.length, 5) }, async () => {
  while (jobs.length) {
    const j = jobs.shift(); await new Promise((ok) => execFile(process.env.BLENDER || 'blender', ['-b', '--factory-startup', '--python-exit-code', '1', '--python', path.join(dir, 'shots.py'), '--', ...j.map(String), piece(j)], { maxBuffer: 1 << 26 }, (e, o, err) => { if (e) { bad++; console.log(`FAILED: ${j}\n${(o + err).split('\n').filter((l) => !/HIP|Saved|^$/.test(l)).slice(-14).join('\n')}`); } else console.log(j.join(' '), `${((performance.now() - t0) / 1000).toFixed(0)} s`); ok(); }));
  }
}));
if (bad) process.exit(1);
for (const n of names) {
  const mine = all.filter((j) => j[0] === n), px = Buffer.concat(mine.map((j) => readFileSync(piece(j)))); for (const j of mine) rmSync(piece(j));
  if (test) { const k = px.length / SIZE; execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '320x176', '-i', '-', '-vf', `tile=4x${Math.ceil(k / 4)}`, '-frames:v', '1', path.join(out, `${n}.test.png`)], { input: px }); } else writeFileSync(path.join(out, `${n}.rgb`), px);
}
if (test) process.exit(0);
// Dissolves, in from black and out to black.
const film = [], black = Buffer.alloc(SIZE), ease = (k) => k * k * (3 - 2 * k), blend = (a, b, k) => { const o = Buffer.alloc(SIZE); for (let i = 0; i < SIZE; i++) o[i] = a[i] * (1 - k) + b[i] * k + 0.5; return o; };
for (const [n, [frames, over]] of Object.entries(SHOTS)) {
  const px = readFileSync(path.join(out, `${n}.rgb`)), from = film.length - over; if (px.length !== frames * SIZE) throw new Error(`${n} has ${px.length / SIZE} frames, not ${frames}`);
  for (let k = 0; k < frames; k++) { const f = px.subarray(k * SIZE, (k + 1) * SIZE); film[from + k] = k < over ? blend(film[from + k], f, ease((k + 1) / (over + 1))) : f; }
}
for (let k = 0; k < 8; k++) film[k] = blend(black, film[k], k / 8);
for (let k = 1; k <= 10; k++) film[film.length - 11 + k] = blend(film[film.length - 11 + k], black, k / 10);
writeFileSync(path.join(out, 'film.rgb'), Buffer.concat(film)); console.log(film.length, 'frames', film.length / 15, 's');
