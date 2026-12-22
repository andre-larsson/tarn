// Plays the intro. The display switches to 24-bit colour, where a line of 320
// pixels takes 480 columns of video memory: it runs over the textures, so they
// are all loaded again when the movie ends. The two chips never see the picture;
// it goes from the decoder straight to the screen buffer.

import { MDEC } from '../hw/mdec.js';
const CUES = [                                 // seconds, sound, options
  [0.6, 'loon', { vol: 0.3, pan: -0.4 }], [2.3, 'bird1', { vol: 0.12, pan: 0.6 }], [3.6, 'plop', { vol: 0.5 }], [4.2, 'plop', { vol: 0.8, pitch: 0.8 }],
  [4.8, 'splash', { vol: 0.75, pitch: 0.8 }], [5.6, 'bell', { vol: 0.16, pitch: 0.75 }], [6.7, 'bell', { vol: 0.14, pitch: 0.67 }], [7.7, 'bell', { vol: 0.12, pitch: 0.6 }],
  [8.6, 'reese', { vol: 0.34, pitch: 0.5, tag: 6 }], [9.6, 'thud', { vol: 0.5 }], [10.5, 'thud', { vol: 0.6 }], [11.2, 'thud', { vol: 0.7 }], [11.7, 'thud', { vol: 0.8 }], [12.05, 'thud', { vol: 0.9 }],
  [12.36, 'snap', { vol: 0.9, pitch: 0.6 }], [12.4, 'splash', { vol: 0.9, pitch: 0.55 }],
];

export class Movie {
  constructor(film) { this.f = film; this.k = 0; this.at = 0; this.cue = 0; this.md = new MDEC(); this.buf = 0; }
  get done() { return this.k >= this.f.frames; }

  // Decodes one frame into the hidden buffer and shows it. Returns vblanks: 4.
  frame(gpu, snd) {
    const { w, h, sizes, codes } = this.f, n = sizes[this.k], by = this.buf ? 240 : 0, V = gpu.vram, sec = this.k / this.f.fps;
    if (this.k < 2) for (let y = 0; y < 240; y++) V.fill(0, (by + y) * 1024, (by + y) * 1024 + 480);
    this.md.decode(codes.subarray(this.at, this.at + n), w, h, (x, bytes) => gpu.load((x * 3) >> 1, by + ((240 - h) >> 1), 24, h, new Uint16Array(bytes.buffer), 0));
    this.at += n; this.k++;
    Object.assign(gpu.disp, { x: 0, y: by, w: 320, h: 240, depth24: true, on: true });
    this.buf ^= 1;
    while (this.cue < CUES.length && CUES[this.cue][0] <= sec) { const c = CUES[this.cue++]; snd.fx(c[1], c[2]); }
    snd.beds(sec < 4.8 ? { lap: 0.22, wind: 0.08 } : sec < 12.6 ? { under: 0.6 } : {});
    if (this.done) snd.spu.stopTag(6);
    return 4;
  }
}
// The page hands over the packed file; the browser's inflate stands in for the
// Huffman stage that ran on the CPU.
export async function unpackMovie(raw, bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return { ...raw, data: null, codes: new Uint16Array(await new Response(s).arrayBuffer()) };
}
