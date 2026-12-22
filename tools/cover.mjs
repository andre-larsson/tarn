// Takes the picture on the start page from the game itself. Usage: node tools/cover.mjs
import { Game } from '../src/game/game.js';
import { lakeShot } from '../src/game/screens.js';
import { writePNG } from './png.mjs';
const G = new Game({ assets: { cabin: null }, store: { getItem: () => null, setItem() {}, removeItem() {} } });
for (let i = 0; i < 3; i++) { G.sc.t = 40 + i; G.fresh = true; G.g.begin(); lakeShot(G, 300 + i, 4.75, 0); G.g.end({ clear: false }); }
const out = new Uint8Array(320 * 240 * 4); G.gpu.scanout(out); writePNG('src/cover.png', 320, 240, out);
