// Renders a few fixed views of the lake to a PNG. Usage: node tools/look.mjs out.png
import { GPU } from '../src/hw/gpu.js';
import { GTE } from '../src/hw/gte.js';
import { Gfx } from '../src/lib/gfx.js';
import { uploadTextures } from '../src/lib/tex.js';
import { Scene } from '../src/game/scene.js';
import { envAt, envUnder } from '../src/game/env.js';
import { Sheet } from './png.mjs';
const gpu = new GPU(), gte = new GTE(), g = new Gfx(gpu, gte), sc = new Scene(g);
uploadTextures(gpu);
const M = 128, out = new Uint8Array(320 * 240 * 4), sheet = new Sheet(3, 3);
const views = [
  ['jetty dawn', 5, [-42, 2.9, 0], 1024, 90], ['yard day', 12, [-36, 2.6, -6], 3500, 60], ['cliff eve', 19.5, [10, 3, -18], 500, 40],
  ['south dusk', 21.2, [-5, 2.6, -29], 200, 90], ['night', 23.5, [-20, 2.6, 20], 2400, 80], ['north day', 10, [4, 2.7, 31], 2048, 110],
  ['under weeds', 12, [-22, -1.2, 14], 3700, 60, 1], ['under cliff', 12, [18, -3, 12], 900, 60, 1], ['under dusk', 21, [4, -2.6, -6], 300, 80, 1],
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
