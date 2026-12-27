// Renders the clips of the feast in Blender, several at a time.
// Usage: node tools/render/feast.mjs [clip ...]
// Five at once: each takes up to 3 GB of graphics memory, and the desktop needs some too.
//   TEST=first,last,step[,scale]  only those frames, as a contact sheet (needs ffmpeg)
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOM } from '../../src/game/cabin-data.js';
const root = path.resolve(import.meta.dirname, '../..'), out = path.join(root, 'assets-src/render/feast'), py = path.join(import.meta.dirname, 'feast/shots.py'); mkdirSync(out, { recursive: true });
// The same boxes as the backgrounds of the house, read out of the page that paints them.
const src = readFileSync(path.join(import.meta.dirname, 'cabin.html'), 'utf8'); writeFileSync(path.join(out, 'room.json'), JSON.stringify(new Function('ROOM', src.slice(src.indexOf('const B = []'), src.indexOf('const FS =')) + ';return B;')(ROOM)));
export const NAMES = ['look', 'skal', 'turn', 'table', 'tableEel', 'gosta', 'food', 'sill', 'play', 'nils', 'eels', 'eel', 'quiet', 'bottles', 'bottle'];
const want = process.argv.slice(2), test = process.env.TEST ? process.env.TEST.split(',') : [], jobs = want.length ? want : [...NAMES]; let bad = 0; const t0 = performance.now();
await Promise.all(Array.from({ length: Math.min(jobs.length, 5) }, async () => {
  while (jobs.length) {
    const n = jobs.shift(); await new Promise((ok) => execFile(process.env.BLENDER || 'blender', ['-b', '--factory-startup', '--python-exit-code', '1', '--python', py, '--', n, ...test], { maxBuffer: 1 << 26 }, (e, o, err) => { if (e) { bad++; console.log(`FAILED: ${n}\n${(o + err).split('\n').filter((l) => !/HIP|Saved|^$/.test(l)).slice(-14).join('\n')}`); } else console.log(/CLIP .*/.exec(o)[0], `${((performance.now() - t0) / 1000).toFixed(0)} s`); ok(); }));
    if (test.length && !bad) { const k = +(test[3] || 1), c = Math.floor((test[1] - test[0]) / test[2]) + 1; execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${320 * k}x${176 * k}`, '-i', path.join(out, `${n}.test.rgb`), '-vf', `tile=1x${c}`, '-frames:v', '1', path.join(out, `${n}.test.png`)]); }
  }
}));
process.exit(bad ? 1 : 0);
