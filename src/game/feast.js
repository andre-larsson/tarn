// The ålagille: the eel feast that ends the game. Still pictures, a waltz, and what
// was said. What is on the table depends on the eel.
import { rsin } from '../hw/gte.js';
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

export function invitation(sim) {
  const e = sim.eel, box = e && e.box > 0;
  return ['A note under the door, in pencil, on the back of a seed packet.',
    '"Ålagille on Saturday, the eel feast, same as every year. It was always at your grandfather\'s. We bring the food and the bottles, you lay the table. Inga, next door."',
    box ? 'There is an eel in the keep box. One.' : e ? 'I let the eel go. They will have to do without, or I set the trap again.' : 'There is no hurry. If I want an eel on the table, the trap still hangs at Gropahålet.'];
}

const SNAPS = 'The bottles had no labels. You were told the name when you got one. Malört. Johannesört. Fläder. Kummin. The clear one was just potatoes.';
// [picture, text]
export function feastPages(sim, served) {
  const e = sim.eel, sill = [
    ['food', served ? 'Then came the sill. In mustard, in onion, in cream, in tomato. Fried, and fried and put in vinegar. Nils had only been waiting for this.' : 'Sill in mustard, in onion, in cream, in tomato. Fried sill, and fried sill in vinegar. Nils called it a light start.'],
    ['food', 'His cousin from Stockholm said strömming. It is the same fish, but north of Kalmar it changes its name. That took an hour.'],
  ];
  const food = served ? [
    ['tableEel', 'Saturday evening. Inga brought the chairs, Nils brought his accordion. The eel lay in the middle, and everybody looked at it.'],
    ['tableEel', 'A proper ålagille has at least four dishes of eel. We had one eel. Inga took it back to the kitchen and cut it in four.'],
    ['eel', 'Smoked. Fried. Halmad, which is grilled over wet straw. The last piece went into the soup.'],
    ['eel', 'It was the best thing I have eaten. Nobody asked if there was more.'],
    ...sill, ['table', SNAPS],
  ] : [
    ['table', 'Saturday evening. Inga brought the chairs. Nils brought his accordion, and promised to wait until after the food.'],
    ...sill, ['food', 'There was smoked flounder from the harbour, fried perch, potatoes with dill, and beer.'], ['table', SNAPS],
  ];
  const last = served ? '"He took forty in 1961," said Inga. "And now one," said Nils. We looked at our plates for a while.'
    : e && e.box > 0 ? 'I told them about the eel in the box by the jetty. "Let it wait," said Inga. "Or let it go."'
      : e ? '"And your eel?" said Inga. I pointed at the dark window. "Good," she said. "Then one of them gets there."'
        : '"No eel this year," said Nils. Inga raised her glass to the window. "To the ones that got past us."';
  return [...food,
    ['place', 'We had laid a place for Grandfather. Somebody filled his glass. Later it was empty, and nobody had seen a thing.'], ['place', last],
    ['table', 'Then Nils played. Outside it was dark, and out past Gropahålet they were on their way to the Sargasso Sea.']];
}

// The question before it: with the eel, or without.
export class FeastPage {
  constructor(game, sim) {
    this.game = game; const e = sim.eel, go = (served) => () => { game.closeOverlay(); game.feast(sim, served); }; this.box = e ? e.box : 0;
    this.line = this.box > 0 ? 'There is an eel in the keep box.' : e ? 'You let the eel go. The box is empty.' : 'There is no eel in the keep box.';
    this.menu = new Menu([...(this.box > 0 ? [{ label: 'Serve the eel', act: go(true) }, { label: 'Serve other fish', act: go(false) }] : [{ label: 'Ask everyone in', act: go(false) }]), { label: 'Not yet', act: () => game.closeOverlay() }]);
  }
  step(inp) { if (inp.hit(PAD.CIR)) this.game.closeOverlay(); else this.menu.step(inp, this.game.snd); }
  draw() { const ui = this.game.ui, h = 62 + this.menu.list.length * 16; ui.window(48, 60, 224, h, { title: 'Lay the table', solid: true }); ui.text(this.line, 62, 80, { color: COL.dim }); this.menu.draw(ui, 62, 104, 196); }
}

const W = 352, PAN = W - 320, LOOK = 60;
export class Feast {
  constructor(game, sim, served, next) {
    this.game = game; this.sim = sim; this.next = next; this.pages = feastPages(sim, served); this.t = 0; this.at = 0; this.n = 0; this.slot = 0; this.pic = ''; this.shown = 0; this.k = 0;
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
    if (want !== this.pic) { this.k -= 0.09; if (this.k <= 0) { this.show(want); if (want === 'place') S.play(null); else if (this.at === this.pages.length - 1) S.play('feast'); } return; }
    if (this.k < 1) { this.k = Math.min(1, this.k + 0.07); return; }
    if (this.shown < LOOK) { if (inp.hit(PAD.X)) this.shown = LOOK; return; }          // the picture alone, before the words
    const s = this.pages[this.at][1];
    if (this.n < s.length) { this.n += inp.hit(PAD.X) ? 999 : 0.9; return; }
    if (inp.hit(PAD.X)) { S.fx('page', { vol: 0.3 }); if (this.at + 1 >= this.pages.length) this.next(); else { this.at++; this.n = 0; if (this.pages[this.at][0] === 'table' || this.pages[this.at][0] === 'tableEel') S.fx('bell', { vol: 0.14, pitch: 2.6 }); } }
  }
  draw() {
    const { g, ui } = this.game; g.clearColor = rgb(10, 8, 8);
    if (this.has) {
      // Candlelight: the whole picture gets a little brighter and darker.
      const f = 122 + ((rsin(this.t * 173) + rsin(this.t * 291 + 900)) >> 10), v = Math.max(0, Math.min(255, f * this.k | 0)), q = Math.min(PAN, this.shown * 0.07), x = Math.round(this.left ? q : PAN - q);
      g.backdrop(640 + this.slot * (W >> 1), (240 + this.slot) << 6 | 40, x, 0, 320, 240, { color: rgb(v, v * 0.98 | 0, v * 0.94 | 0), at: -x, sec: OT.SKY });
    }
    if (this.k < 1 || this.shown < LOOK || this.pages[this.at][0] !== this.pic) return;
    const T = this.pages[this.at][1], L = ui.wrap(T, 260), h = L.length * 14 + 30, y = this.pic === 'eel' || this.pic === 'food' ? 16 : 224 - h; let left = Math.floor(this.n);      // not on top of the dishes
    ui.window(16, y, 288, h); L.forEach((l, i) => { if (left > 0) ui.text(l.slice(0, left), 28, y + 9 + i * 14, { color: COL.text }); left -= l.length + 1; });
    if (this.n >= T.length && (this.t >> 3) & 1) ui.button('x', 292 - ui.buttonWidth('x'), y + h - 18);
  }
}
