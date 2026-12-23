// Renders a few fixed views of the lake to a PNG. Usage: node tools/look.mjs out.png
import { GPU } from '../src/hw/gpu.js';
import { GTE } from '../src/hw/gte.js';
import { Gfx } from '../src/lib/gfx.js';
import { uploadTextures } from '../src/lib/tex.js';
import { Scene } from '../src/game/scene.js';
import { envAt, envUnder } from '../src/game/env.js';
import { HOME } from '../src/game/world.js';
import { Sheet } from './png.mjs';
const gpu = new GPU(), gte = new GTE(), g = new Gfx(gpu, gte), sc = new Scene(g);
uploadTextures(gpu);
const M = 128, out = new Uint8Array(320 * 240 * 4), sheet = new Sheet(3, 4);
const views = [
  ['jetty dawn', 6.9, [HOME - 42, 2.9, 0], 1024, 90], ['house', 12, [HOME - 36, 2.6, -6], 3500, 60], ['jetty day', 13, [HOME - 27, 2.7, 0], 1024, 70],
  ['Gropahålet', 17.8, [9, 2.9, 12], 640, 70], ['south to Stenshuvud', 11, [32, 5.4, -12], 1830, 60], ['meadow', 15, [6, 2.7, 30], 2500, 80],
  ['river', 8, [2, 2.6, 12], 3880, 70], ['night', 22, [-30, 2.6, 30], 2400, 80], ['reeds', 18.6, [-8, 2.6, -43], 3900, 90],
  ['under hole', 12, [27, -3, 18], 900, 60, 1], ['dune top', 9, [36, 5.2, -20], 3900, 130], ['beach', 10, [57, 4.6, 6], 1700, 90],
];
for (const [name, h, p, yaw, pitch, under] of views) {
  let e = envAt(h);
  if (under) e = envUnder(e, -p[1]);
  for (let k = 0; k < 2; k++) {
    g.begin(); sc.t = 100 + k;
    sc.setEnv(e, true);
    Object.assign(sc.cam, { x: p[0] * M, y: -p[1] * M, z: p[2] * M, yaw, pitch });
    if (under) { sc.underwater(); sc.wobble(); } else sc.outdoor({});
    g.end({ clear: false });
  }
  gpu.scanout(out); sheet.add(out);
  const l = g.last;
  console.log(name.padEnd(12), 'prims', l.prims, 'words', l.words, 'gpu', (l.gpu / 564480).toFixed(2), 'cpu', (l.cpu / 564480).toFixed(2), 'vblanks; dropped', l.dropped);
}
sheet.save(process.argv[2] || 'look.png', 1);
