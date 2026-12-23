// The ålagille: the eel feast that ends the game. Still pictures, a waltz, and what
// was said. What is on the table depends on the eel.
import { rsin, rcos } from '../hw/gte.js';
import { b64 } from '../lib/tex.js';
import { OT, rgb } from '../lib/gfx.js';
import { FEAST_ART } from '../data/feast.js';
import { PAD } from './sim.js';
import { Menu, COL } from './ui.js';

// Unpacks the pictures, like those of the house.
export async function unpackFeast() {
  const out = {};
  for (const [k, p] of Object.entries(FEAST_ART.pics)) {
    const s = new Blob([b64(p.px)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    out[k] = { pal: p.pal, px: new Uint16Array(await new Response(s).arrayBuffer()) };
  }
  return out;
}

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'], num = (n) => NUM[n] || String(n), Num = (n) => num(n).replace(/^./, (c) => c.toUpperCase());
export const MOST = 6;                          // dishes, and so eels, at one feast
export function invitation(sim) {
  const e = sim.eel, n = e ? e.box : 0;
  return ['A note under the door, in pencil, on the back of a seed packet.',
    '"Ålagille on Saturday, the eel feast, same as every year. It was always at your grandfather\'s. We bring the food and the bottles, you lay the table. Inga, next door."',
    n === 1 ? 'There is an eel in the keep box. One.' : n ? `There are ${num(n)} eels in the keep box.` : e ? 'I let the eel go. They will have to do without, or I set the trap again.' : 'There is no hurry. If I want eel on the table, the trap still hangs at Gropahålet.'];
}

// [picture, text, what happens first]. `n` is how many eels are served. An ålagille has at least four dishes
// of eel, begins with smoked and ends with soup. The rest of the food was brought, and everybody has a reason for theirs.
export function feastPages(sim, n) {
  const e = sim.eel, guests = 'Saturday evening. Inga brought the chairs. Nils brought his accordion, and his cousin Gösta from Stockholm. Britt came straight from her fish stall in Åhus.';
  const sill = [
    ['food', `${n ? 'Then came the sill. ' : ''}Britt sells it from the barrel, and everybody has a way with it that the others are wrong about.`],
    ['food', 'In mustard: Inga, from her mother, who only wrote "some sugar". In cream: Britt. In onion: Nils, who cries every year. In tomato: Gösta. Nobody has asked him why.'],
    ['food', 'The fried sill was Nils as well. He fries it outdoors, since the year with the curtains. What is left over goes in vinegar, and is better on Sunday.'],
    ['food', 'Gösta said strömming. It is the same fish, but north of Kalmar it changes its name. That took an hour.'],
    ['food', `Britt had smoked the flounder herself. I had let ${n ? 'all the other fish' : 'all my fish'} go again, every single one, so I brought the potatoes.`],
  ];
  const eel = n === 1 ? [
    ['tableEel', 'A proper ålagille has at least four dishes of eel. We had one eel. Inga took it back to the kitchen and cut it in four.'],
    ['eel', 'Smoked, to begin with. Fried, with lemon and creamed potatoes. Halmad, which is grilled over wet straw. And the last piece went into the soup.'],
    ['eel', 'The soup comes last, said Inga, or it is only dinner. It was the best thing I have eaten. Nobody asked if there was more.'],
  ] : [
    ['tableEel', `A proper ålagille has at least four dishes of eel. I had ${num(n)} eels. Inga counted them, rolled up her sleeves, and made six.`],
    ['eels', 'Smoked, to begin with. Boiled, in mustard sauce. Halmad, grilled over wet straw. Luad, with its skin on, over alder. Fried, with lemon and creamed potatoes.'],
    ['eels', 'And last the soup, or it is only dinner, said Inga. Hers has carrots, potatoes, parsley, and something she would not tell Britt.'],
  ];
  const last = n ? `"He took forty in 1961," said Inga. "And now ${num(n)}," said Nils. We looked at our plates for a while.`
    : e && e.box > 0 ? `I told them about the ${e.box === 1 ? 'eel' : 'eels'} in the box by the jetty. "Let ${e.box === 1 ? 'it' : 'them'} wait," said Inga. "Or let ${e.box === 1 ? 'it' : 'them'} go."`
      : e ? '"And your eel?" said Inga. I pointed at the dark window. "Good," she said. "Then one of them gets there."'
        : '"No eel this year," said Nils. Inga raised her glass to the window. "To the ones that got past us."';
  return [[n ? 'tableEel' : 'table', guests], ...(n ? eel : []), ...sill,
    ['table', 'The bottles had no labels. Inga poured, and told you the name when you got one. Johannesört. Fläder. Kummin. The clear one was just potatoes.'],
    ['bottles', 'The green one is malört, she said. Wormwood. "Your grandfather\'s favourite. Nobody else can drink it." She left it standing, with the cork in.'],
    ['table', last],
    ['look', 'Nobody had been near it. The nail was still in the wall, and the string was whole. We all looked at the place where he had been.', 'fall'],
    ['empty', 'Then we turned round again.'],
    ['bottle', 'The green bottle was empty. The cork was still in it.'],
    ['empty', 'It was quiet for a long time. Then Inga raised her glass to the wall. "Skål, then," she said. "You old rascal."'],
    ['table', 'We hung him up again, and Nils played. Outside it was dark, and out past Gropahålet they were on their way to the Sargasso Sea.']];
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

const W = 352, PAN = W - 320, LOOK = 60;
// The photograph on the wall, in the picture of the table: x, y, width, height. It hangs crooked, thinks about it, and falls.
const PHOTO = [201, 6, 35, 47], CROOKED = 34, DROPS = 78, LANDS = 84, DARK = 102;            // it is dark before it would pass in front of anybody
export class Feast {
  constructor(game, sim, served, next) {
    this.game = game; this.sim = sim; this.next = next; this.pages = feastPages(sim, served); this.t = 0; this.at = 0; this.n = 0; this.slot = 0; this.pic = ''; this.shown = 0; this.k = 0; this.fall = 0;
  }
  // Two pictures fit in video memory: the next one is loaded beside the one that fades out.
  show(name) {
    const p = (this.game.assets.feast || {})[name]; this.pic = name; this.slot ^= 1; this.k = 0; this.shown = 0; this.left = !this.left;
    if (!p) { this.has = false; return; }
    const g = this.game.gpu; g.load(640 + this.slot * (W >> 1), 0, W >> 1, 240, p.px); g.load(640, 240 + this.slot, 256, 1, p.pal); this.has = true;
  }
  step(inp) {
    // Loaded only now: until the house has faded out, it still writes its fire into the same palette.
    const S = this.game.snd; if (!this.t) { this.show(this.pages[this.at][0]); S.play('feast'); } this.t++; this.shown++; S.beds({ fire: 0.12 });
    if (inp.hit(PAD.START)) { this.next(); return; }
    const want = this.pages[this.at][0];
    if (this.pages[this.at][2] === 'fall' && want !== this.pic) {           // nobody touched it
      const f = ++this.fall; if (f === 1) { S.play(null); this.shown = Math.max(this.shown, LOOK); } else if (f === CROOKED) S.fx('creak', { vol: 0.6, pitch: 0.7 }); else if (f === DROPS) S.fx('snap', { vol: 0.35, pitch: 0.7 }); else if (f === LANDS) { S.fx('thud', { vol: 1 }); S.fx('wood', { vol: 0.8, pitch: 0.6 }); S.fx('shutter', { vol: 0.5, pitch: 1.6 }); this.game.rumble(1, 260); } else if (f > DARK) { this.show(want); this.k = 1; this.fall = 0; }
      return;
    }
    if (want !== this.pic) { this.k -= 0.09; if (this.k <= 0) { this.show(want); if (this.at === this.pages.length - 1) S.play('feast'); else if (want === 'bottle') S.fx('bell', { vol: 0.2, pitch: 0.75 }); } return; }
    if (this.k < 1) { this.k = Math.min(1, this.k + 0.07); return; }
    if (this.shown < LOOK) { if (inp.hit(PAD.X)) this.shown = LOOK; return; }          // the picture alone, before the words
    const s = this.pages[this.at][1];
    if (this.n < s.length) { this.n += inp.hit(PAD.X) ? 999 : 0.9; return; }
    if (inp.hit(PAD.X)) { S.fx('page', { vol: 0.3 }); if (this.at + 1 >= this.pages.length) this.next(); else { this.at++; this.n = 0; if (this.pages[this.at][0] === 'table' || this.pages[this.at][0] === 'tableEel') S.fx('bell', { vol: 0.14, pitch: 2.6 }); } }
  }
  // The photograph is cut out of the picture in video memory and drawn once more, turned about its nail, over a piece of bare wall.
  falling(pan, v) {
    const g = this.game.g, [px, py, w, h] = PHOTO, f = this.fall, X = px - pan, tilt = f < CROOKED ? 0 : f < DROPS ? 210 + Math.round(rsin((f - CROOKED) * 190) * 90 * Math.exp(-(f - CROOKED) / 14) / 4096) : 210 + (f - DROPS) * 26, drop = f < DROPS ? 0 : (f - DROPS) ** 2 * 1.1;
    if (f >= LANDS) { g.tile(0, 0, 320, 240, 0, { z: 1 }); return; }
    const c = (r, k) => rgb(r[0] * k * v / 128 | 0, r[1] * k * v / 128 | 0, r[2] * k * v / 128 | 0), A = [150, 118, 96], B = [142, 110, 88]; g.grad(X - 2, py - 2, w + 5, h + 4, c(A, 1), c(A, 1), c(B, 1), c(B, 1), { z: 6, sec: OT.HUD }); g.grad(X + 2, py + 2, w - 4, h - 4, c(A, 1.1), c(A, 1.1), c(B, 1.1), c(B, 1.1), { z: 5, sec: OT.HUD }); g.tile(X + (w >> 1), py + 3, 2, 2, c([40, 32, 30], 1), { z: 4 });
    const sn = rsin(tilt) / 4096, cs = rcos(tilt) / 4096, at = (dx, dy) => [Math.round(X + w / 2 + dx * cs - dy * sn), Math.round(py + 2 + drop + dx * sn + dy * cs)];
    g.cutout(640 + this.slot * (W >> 1), (240 + this.slot) << 6 | 40, px, py, w, h, [at(-w / 2, -2), at(w / 2, -2), at(-w / 2, h - 2), at(w / 2, h - 2)], rgb(v, v * 0.98 | 0, v * 0.94 | 0), { z: 3 });
  }
  draw() {
    const { g, ui } = this.game; g.clearColor = rgb(10, 8, 8);
    if (this.has) {
      // Candlelight: the whole picture gets a little brighter and darker.
      const f = 122 + ((rsin(this.t * 173) + rsin(this.t * 291 + 900)) >> 10), v = Math.max(0, Math.min(255, f * this.k | 0)), q = Math.min(PAN, this.shown * 0.07), x = Math.round(this.left ? q : PAN - q);
      g.backdrop(640 + this.slot * (W >> 1), (240 + this.slot) << 6 | 40, x, 0, 320, 240, { color: rgb(v, v * 0.98 | 0, v * 0.94 | 0), at: -x, sec: OT.SKY });
      if (this.fall) { this.falling(x, v); if (this.fall >= LANDS) return; }
    }
    if (this.k < 1 || this.shown < LOOK || this.pages[this.at][0] !== this.pic) return;
    const T = this.pages[this.at][1], L = ui.wrap(T, 260), h = L.length * 14 + 30, y = this.pic === 'eel' || this.pic === 'eels' || this.pic === 'food' || this.pic === 'bottles' || this.pic === 'bottle' ? 16 : 224 - h; let left = Math.floor(this.n);      // not on top of the dishes
    ui.window(16, y, 288, h); L.forEach((l, i) => { if (left > 0) ui.text(l.slice(0, left), 28, y + 9 + i * 14, { color: COL.text }); left -= l.length + 1; });
    if (this.n >= T.length && (this.t >> 3) & 1) ui.button('x', 292 - ui.buttonWidth('x'), y + h - 18);
  }
}
