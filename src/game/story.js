// The story film, after "New game": who she is, what he left her, and the evening when he lost his spoon.
// Without its file a new game opens with the photograph instead (`Story` in screens.js).
import { MDEC } from '../hw/mdec.js';
import { rgb } from '../lib/gfx.js';
import { PAD } from './sim.js';
import { COL } from './ui.js';

const FPS = 15, TOP = 6, VX = 640;             // where the picture stands on the screen, and in video memory
const at = (frame) => frame / FPS;
// Where ✕ goes: the book, its eighth page, the lake, the photograph, the letter. Frames, as in tools/render/story.mjs.
export const STOPS = [120, 200, 280, 475, 537];
const UNDER = at(316), PULL = at(361), SNAP = PULL + 1.15, LAUGH = at(413), HOME = 30.9;
// When each page of INTRO_TEXT is under the picture, in seconds. The writing in the picture is Swedish, the words under it are not.
export const SAY = [[2.6, 7.7], [8.3, 13.3], [13.8, 17.8], [36, 41.3]];
// Seconds, sound (null: the drone stops; '>name': that music, '>' none), options.
export const CUES = [
  [0, '>'], [0.85, 'door', { vol: 0.55 }], [2.1, 'bird1', { vol: 0.16, pan: 0.3 }], [2.12, 'wood', { vol: 0.16 }], [2.69, 'wood', { vol: 0.26 }], [3.26, 'wood', { vol: 0.4 }], [3.62, 'wood', { vol: 0.34, pitch: 0.9 }], [3.9, '>night'], [5.6, 'bird1', { vol: 0.09, pan: 0.4 }],
  [8.75, 'page', { vol: 0.16, pitch: 1.3 }], [9.55, 'page', { vol: 0.5 }], [10.45, 'page', { vol: 0.12, pitch: 1.35 }], [11, 'page', { vol: 0.5, pitch: 1.07 }], [11.9, 'page', { vol: 0.14, pitch: 1.3 }], [12.35, 'page', { vol: 0.5, pitch: 0.92 }], [17.3, '>'],
  [18.5, 'creak', { vol: 0.5, pitch: 0.9 }], [19.4, 'slosh', { vol: 0.22 }], [20.3, 'creak', { vol: 0.45 }], [UNDER, 'reese', { vol: 0.3, pitch: 0.5, tag: 6 }], [UNDER + 0.3, 'thud', { vol: 0.5 }], [UNDER + 1.15, 'thud', { vol: 0.65 }], [UNDER + 2, 'thud', { vol: 0.8 }], [SNAP - 0.7, 'creak', { vol: 0.7, pitch: 0.85 }],
  [SNAP, null], [SNAP + 0.02, 'whoosh', { vol: 0.5, pitch: 1.15, rev: false }], [SNAP + 0.27, 'thud', { vol: 0.7 }], [SNAP + 0.29, 'wood', { vol: 0.6, pitch: 0.7 }], [SNAP + 0.4, 'slosh', { vol: 0.45 }], [SNAP + 1.2, 'plop', { vol: 0.3, pitch: 1.2 }],
  [LAUGH + 1.35, '>cabin'], [32, 'creak', { vol: 0.1, pitch: 1.2 }], [34.6, 'page', { vol: 0.3, pitch: 1.2 }], [40.6, 'page', { vol: 0.22, pitch: 1.1 }],
];
const LAKE = { lap: 0.22, wind: 0.07 };
// The draught that turns the pages, the lake, and the reel, which stops when the line breaks.
const beds = (s) => (s < 17.7 ? { wind: s < 1 ? 0.03 : s < 8 ? 0.11 : s < 13.2 ? 0.17 : 0.05 } : s < UNDER ? { ...LAKE, drag: [0.8, 1.05 + 0.12 * Math.sin(s * 3)] } : s < PULL ? { under: 0.45, drag: [0.35, 0.8] } : s < SNAP ? { ...LAKE, drag: [0.95, 1.1 + 0.25 * (s - PULL)] } : s < HOME ? LAKE : { wind: 0.04 });

export class StoryFilm {
  constructor(game, pages, next) { this.game = game; this.pages = pages; this.next = next; this.film = game.assets.story; this.md = new MDEC(); this.t = 0; this.cue = 0; this.on = -1; this.over = false; }
  get frame() { return Math.min(this.film.clips.film.frames - 1, this.t >> 1); }
  end() { const S = this.game.snd; this.over = true; S.spu.stopTag(6); S.beds({}); this.next(); }
  // Passed over: no sounds, but the music that should be playing.
  jump(frame) {
    const S = this.game.snd; this.t = frame * 2; S.spu.stopTag(6); let song;
    for (; this.cue < CUES.length && CUES[this.cue][0] < at(frame); this.cue++) if (CUES[this.cue][1]?.[0] === '>') song = CUES[this.cue][1];
    if (song) S.play(song.slice(1));
  }
  step(inp) {
    if (this.over) return;
    const S = this.game.snd;
    if (inp.hit(PAD.START)) { this.end(); return; }
    if (inp.hit(PAD.X)) { const to = STOPS.find((f) => f > this.frame); if (!to) { this.end(); return; } this.jump(to); }
    const s = this.t / 2 / FPS;
    for (; this.cue < CUES.length && CUES[this.cue][0] <= s; this.cue++) { const [, name, o] = CUES[this.cue]; if (!name) S.spu.stopTag(6); else if (name[0] === '>') S.play(name.slice(1)); else S.fx(name, o); }
    S.beds(beds(s)); this.t++;
    if (this.t >= this.film.clips.film.frames * 2) this.end();
  }
  draw() {
    const { g, gpu, ui } = this.game, { h, clips: { film: c } } = this.film, k = this.frame, s = this.t / 2 / FPS; g.clearColor = 0;
    if (k !== this.on) { this.on = k; g.cpu += (c.at[k + 1] - c.at[k]) * 8; this.md.short(c.codes.subarray(c.at[k], c.at[k + 1]), this.film.w, h, (x, px) => gpu.load(VX + x, 0, 16, h, px)); }
    g.direct(h, TOP, rgb(128, 128, 128));
    if (s < SAY[0][0] - 0.2) { ui.prompts([['x', 'Next'], ['start', 'Skip']], 300, 206, 2, true); return; }
    const i = SAY.findIndex(([a, b]) => s >= a && s < b); if (i < 0) return;
    let left = Math.floor((s - SAY[i][0]) * 34); ui.wrap(this.pages[i], 264).forEach((l, y) => { if (left > 0) ui.text(l.slice(0, left), 20, 187 + y * 14, { color: COL.text }); left -= l.length + 1; });
  }
}
