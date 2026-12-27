// The ålagille: the eel feast that ends the game. Short clips, a waltz, and what
// was said. What is on the table depends on the eel.
import { MDEC } from '../hw/mdec.js';
import { b64 } from '../lib/tex.js';
import { rgb } from '../lib/gfx.js';
import { PAD } from './sim.js';
import { Menu, COL } from './ui.js';

// Unpacks the clips from a file the page hands over (public/feast.js, public/story.js). `from` is where the loop
// at the end of a clip begins: what comes before it is seen once.
// With -1 the clip runs to its end and backwards again: every frame is whole, so they can be decoded in any order.
export async function unpackClips({ w, h, clips }) {
  const out = {};
  await Promise.all(Object.entries(clips).map(async ([k, c]) => {
    const s = new Blob([b64(c.data)]).stream().pipeThrough(new DecompressionStream('deflate-raw')), at = [0]; for (const n of c.sizes) at.push(at[at.length - 1] + n);
    out[k] = { from: c.from, frames: c.sizes.length, at, codes: new Uint16Array(await new Response(s).arrayBuffer()) };
  }));
  return { w, h, clips: out };
}

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'], num = (n) => NUM[n] || String(n), Num = (n) => num(n).replace(/^./, (c) => c.toUpperCase());
export const MOST = 6;                          // dishes, and so eels, at one feast
export function invitation(sim) {
  const e = sim.eel, n = e ? e.box : 0;
  return ['A note under the door, in pencil, on the back of a seed packet.',
    '"Ålagille on Saturday, the eel feast, same as every year. It was always at your grandfather\'s. We bring the food and the bottles, you lay the table. Inga, next door."',
    n === 1 ? 'There is an eel in the keep box. One.' : n ? `There are ${num(n)} eels in the keep box.` : e ? 'I let the eel go. They will have to do without, or I set the trap again.' : 'There is no hurry. If I want eel on the table, the trap still hangs at Gropahålet.'];
}

// [clip, text, what happens first]. Three lines of text fit under the picture. `n` is how many eels are served. An ålagille has at least four dishes
// of eel, begins with smoked and ends with soup. The rest of the food was brought, and everybody has a reason for theirs.
export function feastPages(sim, n) {
  const e = sim.eel, first = n ? 'tableEel' : 'table';
  const sill = [
    ['food', `${n ? 'Then came the sill. ' : ''}Britt sells it from the barrel, and everybody has a way with it that the others are wrong about.`],
    ['sill', 'In mustard: Inga, from her mother, who only wrote "some sugar". In cream: Britt.'],
    ['sill', 'In onion: Nils, who cries every year. In tomato: Gösta. Nobody has asked him why.'],
    ['nils', 'The fried sill was Nils as well. He fries it outdoors, since the year with the curtains.'],
    ['nils', 'What is left over goes in vinegar, and is better on Sunday.'],
    ['gosta', 'Gösta said strömming. It is the same fish, but north of Kalmar it changes its name. That took an hour.'],
    ['food', `Britt had smoked the flounder herself. I had let ${n ? 'all the other fish' : 'all my fish'} go again, every single one, so I brought the potatoes.`],
  ];
  const eel = n === 1 ? [
    ['tableEel', 'A proper ålagille has at least four dishes of eel. We had one eel. Inga took it back to the kitchen and cut it in four.'],
    ['eel', 'Smoked, to begin with. Fried, with lemon and creamed potatoes. Halmad, which is grilled over wet straw.'],
    ['eel', 'And the last piece went into the soup.'],
    ['eel', 'The soup comes last, said Inga, or it is only dinner. It was the best thing I have eaten. Nobody asked if there was more.'],
  ] : [
    ['tableEel', `A proper ålagille has at least four dishes of eel. I had ${num(n)} eels. Inga counted them, rolled up her sleeves, and made six.`],
    ['eels', 'Smoked, to begin with. Boiled, in mustard sauce. Halmad, grilled over wet straw.'],
    ['eels', 'Luad, with its skin on, over alder. Fried, with lemon and creamed potatoes.'],
    ['eels', 'And last the soup, or it is only dinner, said Inga. Hers has carrots, potatoes, parsley, and something she would not tell Britt.'],
  ];
  const last = n ? `"He took forty in 1961," said Inga. "And now ${num(n)}," said Nils. We looked at our plates for a while.`
    : e && e.box > 0 ? `I told them about the ${e.box === 1 ? 'eel' : 'eels'} in the box by the jetty. "Let ${e.box === 1 ? 'it' : 'them'} wait," said Inga. "Or let ${e.box === 1 ? 'it' : 'them'} go."`
      : e ? '"And your eel?" said Inga. I pointed at the dark window. "Good," she said. "Then one of them gets there."'
        : '"No eel this year," said Nils. Inga raised her glass to the window. "To the ones that got past us."';
  return [[first, 'Saturday evening. Inga brought the chairs. Nils brought his accordion, and his cousin Gösta from Stockholm.'], [first, 'Britt came straight from her fish stall in Åhus.'], ...(n ? eel : []), ...sill,
    ['table', 'The bottles had no labels. Inga poured, and told you the name when you got one.'],
    ['bottles', 'Johannesört. Fläder. Kummin. The clear one was just potatoes.'],
    ['bottles', 'The green one is malört, she said. Wormwood. "Your grandfather\'s favourite. Nobody else can drink it." She left it standing, with the cork in.'],
    ['quiet', last],
    ['look', 'Nobody had been near it. The nail was still in the wall, and the string was whole. We all looked at the place where he had been.', 'fall'],
    ['turn', 'Then we turned round again.', 'cut'],
    ['bottle', 'The green bottle was empty. The cork was still in it.'],
    ['skal', 'It was quiet for a long time. Then Inga raised her glass to the wall. "Skål, then," she said. "You old rascal."'],
    ['play', 'We hung him up again, and Nils played. Outside it was dark, and out past Gropahålet they were on their way to the Sargasso Sea.']];
}

// The question before it: with the eel, or without.
export class FeastPage {
  constructor(game, sim) {
    this.game = game; const e = sim.eel, go = (served) => () => { game.closeOverlay(); game.feast(sim, served); }; this.box = e ? e.box : 0; const n = Math.min(MOST, this.box);
    this.line = this.box > 1 ? `${Num(this.box)} eels in the keep box.` : this.box > 0 ? 'There is an eel in the keep box.' : e ? 'You let the eel go. The box is empty.' : 'There is no eel in the keep box.';
    this.menu = new Menu([...(this.box > 0 ? [{ label: n === 1 ? 'Serve the eel' : n < this.box ? `Serve ${num(n)} of the eels` : 'Serve the eels', act: go(n) }, { label: 'Serve other fish', act: go(0) }] : [{ label: 'Ask everyone in', act: go(0) }]), { label: 'Not yet', act: () => game.closeOverlay() }]);
  }
  step(inp) { if (inp.hit(PAD.CIR)) this.game.closeOverlay(); else this.menu.step(inp, this.game.snd); }
  draw() { const ui = this.game.ui, h = 62 + this.menu.list.length * 16; ui.window(48, 60, 224, h, { title: 'Lay the table', solid: true }); ui.text(this.line, 62, 80, { color: COL.dim }); this.menu.draw(ui, 62, 104, 196); }
}

const LOOK = 60, TOP = 6, VX = 640;             // the clip alone, before the words; where it stands on the screen and in video memory
// The photograph, in frames of the game: the nail gives, the string slips, it hits the floor, and four chairs turn.
const FALL = { 14: ['creak', { vol: 0.6, pitch: 0.7 }], 36: ['snap', { vol: 0.35, pitch: 0.7 }], 50: ['thud', { vol: 1 }], 51: ['wood', { vol: 0.8, pitch: 0.6 }], 52: ['shutter', { vol: 0.5, pitch: 1.6 }], 60: ['creak', { vol: 0.3, pitch: 1.1 }], 66: ['wood', { vol: 0.2, pitch: 0.8 }] };
export class Feast {
  constructor(game, sim, served, next) {
    this.game = game; this.sim = sim; this.next = next; this.pages = feastPages(sim, served); this.md = new MDEC(); this.t = 0; this.wait = 0; this.at = 0; this.n = 0; this.pic = ''; this.shown = 0; this.k = 0; this.f = 0; this.on = -1;
  }
  // `cut`: the next clip goes on where this one ends, so nothing fades.
  show(name, cut = false) { const A = this.game.assets.feast; this.pic = name; this.clip = A ? A.clips[name] : null; this.f = 0; this.on = -1; this.k = cut ? 1 : 0; this.shown = 0; }
  // Which frame of the clip is due: 15 a second, half as many as the game draws.
  get due() { const c = this.clip, k = this.f >> 1, n = c.frames - 1; if (c.from < 0) return n - Math.abs(n - k % (2 * n)); return k < c.frames ? k : c.from + (k - c.from) % (c.frames - c.from); }
  step(inp) {
    const S = this.game.snd, G = this.game;
    if (inp.hit(PAD.START)) { this.next(); return; }
    // The clips are a file of their own, fetched while the game is played: undefined until they are here, null if they never come.
    if (!this.t) { if (G.assets.feast === undefined) { this.wait++; return; } this.show(this.pages[0][0]); S.play('feast'); }
    this.t++; this.f++; this.shown++; S.beds({ fire: 0.12 });
    const [want, s, how] = this.pages[this.at];
    if (want !== this.pic) {
      if (how) { this.show(want, true); if (how === 'fall') S.play(null); return; }
      this.k -= 0.09; if (this.k <= 0) { this.show(want); if (this.at === this.pages.length - 1) S.play('feast'); else if (want === 'bottle') S.fx('bell', { vol: 0.2, pitch: 0.75 }); }
      return;
    }
    if (how === 'fall') { const q = FALL[this.f]; if (q) S.fx(...q); if (this.f === 50) G.rumble(1, 260); if (this.clip && this.f < this.clip.from * 2) return; this.shown = Math.max(this.shown, LOOK); }          // nobody touched it
    if (this.k < 1) { this.k = Math.min(1, this.k + 0.07); return; }
    if (this.shown < LOOK) { if (inp.hit(PAD.X)) this.shown = LOOK; return; }
    if (this.n < s.length) { this.n += inp.hit(PAD.X) ? 999 : 0.9; return; }
    if (inp.hit(PAD.X)) { S.fx('page', { vol: 0.3 }); if (this.at + 1 >= this.pages.length) this.next(); else { this.at++; this.n = 0; if (/^table/.test(this.pages[this.at][0])) S.fx('bell', { vol: 0.14, pitch: 2.6 }); if (this.pages[this.at][0] === this.pic) this.shown = LOOK; } }
  }
  draw() {
    const { g, gpu, ui, assets } = this.game; g.clearColor = 0;
    if (!this.t) { if (this.wait > 8) ui.text('Loading...', 296, 193, { align: 2, color: COL.dim }); return; }
    if (this.clip) {
      const { w, h } = assets.feast, c = this.clip, k = this.due, v = Math.round(128 * Math.max(0, Math.min(1, this.k)));
      if (k !== this.on) { this.on = k; g.cpu += (c.at[k + 1] - c.at[k]) * 8; this.md.short(c.codes.subarray(c.at[k], c.at[k + 1]), w, h, (x, px) => gpu.load(VX + x, 0, 16, h, px)); }
      g.direct(h, TOP, rgb(v, v, v));
    }
    if (this.k < 1 || this.shown < LOOK || this.pages[this.at][0] !== this.pic) return;
    const T = this.pages[this.at][1], L = ui.wrap(T, 264); let left = Math.floor(this.n);
    L.forEach((l, i) => { if (left > 0) ui.text(l.slice(0, left), 20, 187 + i * 14, { color: COL.text }); left -= l.length + 1; });
    if (this.n >= T.length && (this.t >> 3) & 1) ui.button('x', 304 - ui.buttonWidth('x'), 187 + (L.length - 1) * 14);
  }
}
