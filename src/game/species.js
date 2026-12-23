// The eight entries in grandfather's logbook.
//
// where(i, d, z): how much a fish likes a place. i is the spoke of the lake
// (0..63), d metres from the shore, z depth in metres, out metres from the nearest
// place to cast from on land. hour(h) likewise.

const near = (i, c, w) => { let d = Math.abs(i - c); d = Math.min(d, 64 - d); return Math.max(0, 1 - (d / w) ** 2); };
const span = (h, a, b, soft = 1.5) => {
  const x = b < a && h < a - soft ? h + 24 : h, e = b < a ? b + 24 : b;
  if (x >= a && x <= e) return 1;
  return Math.max(0, 1 - (x < a ? a - x : x - e) / soft);
};
const deep = (z, a) => Math.max(0, Math.min(1, (z - a) / 1.5));

export const LURES = [
  { id: 'spinner', name: 'Spinner', sink: 0.55, run: 0.9, cast: 0.95, note: 'Flashes when reeled. Sinks slowly.' },
  { id: 'spoon', name: 'Spoon', sink: 0.8, run: 1.6, cast: 1.1, note: 'Heavy, casts far. Wobbles deeper.' },
  { id: 'plug', name: 'Plug', sink: -0.35, run: 1.9, cast: 1, note: 'Floats at rest. Dives when reeled.' },
  { id: 'jig', name: 'Jig', sink: 1.2, run: 99, cast: 1.05, note: 'Drops to the bottom. Hop it along.' },
  { id: 'worm', name: 'Float & worm', sink: 0.9, run: 0, cast: 0.8, note: 'Cast, wait, and watch the float.' },
  { id: 'red', name: 'The red spoon', sink: 1.3, run: 5, cast: 1.1, note: 'He made two. She has the other one.' },
];

export const SPECIES = [
  {
    id: 'perch', place: 'By the jetty', when: 'daytime', use: 'spinner', spoke: 32, name: 'Perch', sv: 'Abborre', kg: [0.15, 0.45, 1.9], cm: 38, pull: 0.85, speed: 1.6, runs: 0.8, jump: 0,
    lures: { spinner: 1, jig: 0.9, worm: 0.25, spoon: 0.4, plug: 0.25 }, band: [0.5, 1.15], zone: [0.3, 1], twitch: 1, pause: 0.3,
    where: (i, d) => Math.max(near(i, 32, 7), near(i, 58, 5) * 0.8, 0.25 - near(i, 17.5, 6) * 0.2) * (d < 16 ? 1 : 0.4), hour: (h) => span(h, 7, 18.5),
    hint: 'Always about the jetty, by daylight. A spinner at a steady pace, and a twitch now and then to annoy it.',
  },
  {
    id: 'roach', place: 'Shallow water', when: 'daytime', use: 'float & worm', spoke: 54, name: 'Roach', sv: 'Mört', kg: [0.08, 0.3, 1.1], cm: 40, pull: 0.7, speed: 1.3, runs: 0.7, jump: 0,
    lures: { worm: 1, spinner: 0.12, jig: 0.08 }, band: [0, 0.2], zone: [0, 1], twitch: -1, pause: 0,
    where: (i, d) => Math.max(near(i, 32, 7), near(i, 55, 7) * 0.7, 0.2) * (d < 18 ? 1 : 0.5), hour: (h) => span(h, 6.5, 19),
    hint: 'Float and worm, anywhere shallow. It nibbles first. Do not strike until the float goes under and stays there.',
  },
  {
    id: 'bream', place: 'South shore', when: 'from 13:00', use: 'float & worm', spoke: 47, name: 'Bream', sv: 'Braxen', kg: [0.6, 1.6, 4.6], cm: 35, pull: 0.62, speed: 0.9, runs: 0.6, jump: 0,
    lures: { worm: 1, jig: 0.08 }, band: [0, 0.15], zone: [0.4, 1], twitch: -1, pause: 0,
    where: (i, d) => near(i, 47, 9) * (d > 5 ? 1 : 0.3), hour: (h) => Math.max(span(h, 13.8, 1), span(h, 5, 9) * 0.8, 0.12),
    hint: 'Off the south shore, over mud, from the afternoon until late. Worm. Heavy as a wet coat and about as lively.',
  },
  {
    id: 'tench', place: 'By the lilies', when: 'morning, evening', use: 'float & worm', spoke: 40, name: 'Tench', sv: 'Sutare', kg: [0.5, 1.4, 3.4], cm: 36, pull: 1.05, speed: 1.2, runs: 1.2, jump: 0,
    lures: { worm: 1, jig: 0.1 }, band: [0, 0.15], zone: [0.3, 1], twitch: -1, pause: 0,
    where: (i, d) => near(i, 40, 5.5) * (d < 15 ? 1.6 : d < 27 ? 1.2 : 0.3), hour: (h) => Math.max(span(h, 5, 11.5), span(h, 16, 20.5), 0.08),
    hint: 'By the water lilies, before noon or towards evening. Lay the worm beside the pads and sit still, if you can.',
  },
  {
    id: 'trout', place: 'River mouth', when: 'daytime', use: 'spinner', spoke: 17, name: 'Brown trout', sv: 'Öring', kg: [0.35, 1.1, 4.2], cm: 42, pull: 1.1, speed: 2.4, runs: 1.1, jump: 1,
    lures: { spinner: 1, spoon: 0.8, worm: 0.15, plug: 0.3 }, band: [1.2, 2.1], zone: [0, 0.6], twitch: 0.2, pause: 0, rain: 1.6,
    where: (i, d) => Math.max(near(i, 17.5, 5), near(i, 8, 4) * 0.4) * (d < 20 ? 1 : 0.7), hour: (h) => Math.max(span(h, 5.5, 11), span(h, 16.5, 20.5), span(h, 5.5, 20.5) * 0.55, 0.15),
    hint: 'Where the river runs out into the lake. Best early, late, or in rain. Reel fast. When it jumps, lower the rod to it, or say goodbye.',
  },
  {
    id: 'pike', place: 'In the reeds', when: 'daytime', use: 'plug', spoke: 24, name: 'Pike', sv: 'Gädda', kg: [1, 3.1, 11.5], cm: 50, pull: 0.95, speed: 2, runs: 1, jump: 0.45,
    lures: { plug: 1, spoon: 0.9, spinner: 0.45, jig: 0.2 }, band: [0.5, 1.6], zone: [0.1, 0.9], twitch: 0.7, pause: 1,
    where: (i, d) => Math.max(near(i, 24.5, 6), near(i, 47, 4) * 0.6, 0.06) * (d < 14 ? 1 : 0.6), hour: (h) => Math.max(span(h, 7.5, 18.7) * 0.8, 0.15),
    hint: 'Stands in the reeds, north-west. Plug or spoon. Reel, stop, reel. It takes when you stop.',
  },
  {
    id: 'zander', place: 'Middle of the lake', when: 'from 16:00', use: 'jig', spoke: 12, boat: true, name: 'Zander', sv: 'Gös', kg: [0.8, 2.3, 7.8], cm: 48, pull: 0.9, speed: 1.5, runs: 0.9, jump: 0,
    lures: { jig: 1, plug: 0.45, spoon: 0.3 }, band: [0, 0.75], zone: [0.65, 1], twitch: 1, pause: 0.7,
    where: (i, d, z, out) => Math.max(0, Math.min(1, (out - 27) / 4)), hour: (h) => Math.max(span(h, 16.8, 5), 0.06),
    hint: 'Take the boat to the middle, late afternoon or at night. Jig on the bottom: hop, let it fall, hop. It takes on the fall.',
  },
  {
    id: 'berta', place: 'At Gropahålet', when: 'evening', use: 'red spoon', spoke: 7, name: 'Old Berta', sv: 'Gammelgäddan', kg: [19.4, 19.4, 19.4], cm: 47, pull: 0.82, speed: 1.9, runs: 1.25, jump: 0.5,
    lures: { red: 1 }, band: [0.4, 1.2], zone: [0.45, 1], twitch: 0.4, pause: 1,
    where: (i, d, z) => near(i, 7.5, 6) * deep(z, 4), hour: (h) => span(h, 17, 22, 1),
    hint: 'In the hole at Gropahålet, evenings. She has my red spoon. 1971. I was not ready.',
  },
];
// Not one of the eight: it is trapped, not fished for, and its page lies loose in the book.
export const EEL = {
  id: 'eel', place: 'At Gropahålet', when: 'dark nights', use: 'eel trap', spoke: 4.6, name: 'Eel', sv: 'Ål', cm: 82,
  hint: 'They leave for the sea when the night is dark. Rain, or no moon. In moonlight, stay in bed.', tally: [[1961, 40], [1975, 22], [1986, 6], [1997, 1]],
};
export const PAGES = [...SPECIES, EEL];
export const byId = Object.fromEntries(PAGES.map((s) => [s.id, s]));
// Half its length and half its height in metres, as large as it is drawn under water.
const TALL = { perch: 0.484, roach: 0.484, bream: 0.501, tench: 0.491, trout: 0.407, pike: 0.29, zander: 0.372, berta: 0.345 };
export const bodyOf = (sp, kg) => { const long = lengthOf(sp, kg) * 1.45 / 200; return { long, belly: long * TALL[sp.id] }; };
export const lengthOf = (s, kg) => Math.round(s.cm * Math.cbrt(kg) * (s.id === 'berta' ? 1.02 : 1));

// The missing pages, and those of them that can be filled at this hour.
const BITES = 0.4, bites = (s, h) => s.hour(h % 24) > BITES;
const missing = (sim) => SPECIES.filter((s) => !sim.log[s.id] && (s.id !== 'berta' || sim.flags.red));
export const biting = (sim) => missing(sim).filter((s) => bites(s, sim.hour));
const until = (s, h, on) => { for (let t = 0; t < 24; t += 0.25) if (bites(s, h + t) === on) return t; return 24; };

// What to go for, best first. The perch by the jetty comes first of all, to learn on. After that the
// fish that will stop biting soonest, so that those that bite all day are left for noon, and then
// those that do not bite yet. With a full book all of them are there, to beat the best.
export function choices(sim) {
  const h = sim.hour, left = missing(sim), first = !Object.keys(sim.log).length;
  const rank = (s) => { if (!bites(s, h)) return 100 + until(s, h, true); if (first && s.id === 'perch') return -1; const t = until(s, h, false); return t < 0.5 ? 99 : t; };
  return (left.length ? left : SPECIES.filter((s) => s.id !== 'berta' || sim.log.berta)).map((s) => [rank(s), s]).sort((a, b) => a[0] - b[0]).map((q) => q[1]);
}
// The one on the plate: the player's own choice (`want`), or else the first of them. `from` and `to` are
// when it begins and stops to bite, by the half hour.
export function nextPage(sim) {
  const h = sim.hour, all = choices(sim), own = all.find((s) => s.id === sim.want), s = own || all[0];
  if (!own && !missing(sim).length) return null;
  const now = bites(s, h), turn = (on) => { let t = Math.ceil(h * 2 + 0.01) / 2; for (let k = 0; k < 48 && bites(s, t) !== on; k++) t += 0.5; return t % 24; };
  return { s, now, own: !!own, also: biting(sim).filter((q) => q !== s), from: now ? h : turn(true), to: now ? turn(false) : 0, at: all.indexOf(s) + 1, of: all.length };
}
// Shows the next of them, and after the last one the game's own suggestion again. `other`: that is not a fish now.
export function cycle(sim, other = false) {
  const all = choices(sim), i = all.findIndex((s) => s.id === sim.want), next = all[i < 0 && !other ? 1 : i + 1];
  if (!next && i < 0) return false;
  sim.want = next ? next.id : null; return true;
}
