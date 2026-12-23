// Linda, the fish and the tackle.
//
// Figures are stacks of rigid pieces, one matrix each: there is no skinning,
// so knees and elbows are simply pieces that overlap. Most of Linda is untextured
// shaded polygons; only the face, hat, jacket and trousers spend texture memory.

import { matrix, mulMatrix, rotMatrix, scaleMatrix, applyMatrix, rsin, rcos } from '../hw/gte.js';
import { TEX, FISH_SHAPE, uvRect } from '../lib/tex.js';
import { OT, rgb } from '../lib/gfx.js';

const N8 = 0x808080;
const SKIN = rgb(196, 134, 98), HAIR = rgb(98, 58, 34), GLOVE = rgb(92, 70, 52);

// A lofted piece: rings of 4 to 8 corners, smooth normals pointing outwards.
class Loft {
  constructor() { this.v = []; this.n = []; this.faces = []; }
  // rings: [y, halfWidth, halfDepth, offsetZ]; y in units, down positive
  tube(rings, sides, o = {}) {
    const base = this.v.length / 3, tex = o.tex, cap = o.cap !== false, off = o.phase === undefined ? 0.5 : o.phase;
    rings.forEach(([y, w, d, z = 0, x = 0]) => {
      for (let i = 0; i < sides; i++) {
        const a = ((i + off) / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        this.v.push(Math.round(x + c * w), Math.round(y), Math.round(z + s * d));
        this.n.push(Math.round(c * 4000), 0, Math.round(s * 4000));
      }
    });
    for (let r = 0; r + 1 < rings.length; r++) {
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides, a = base + r * sides, b = a + sides;
        let uv = null, t = tex, c = o.color || N8;
        if (o.pick) { const q = o.pick(i, r); if (q.skip) continue; t = q.tex === undefined ? tex : q.tex; uv = q.uv; if (q.color !== undefined) c = q.color; }
        if (t && !uv) uv = uvRect(t, ...(o.uv || []));
        // Reading order from outside: up is -y, and going round is clockwise.
        this.faces.push({ i: [a + j, a + i, b + j, b + i], tex: t, uv, c: [c, c, c, c], both: o.both || false });
      }
    }
    const lid = (r, up) => {
      const [y, , , z = 0, x = 0] = rings[r], m = this.v.length / 3, a = base + r * sides, c = o.color || (o.capColor || N8);
      this.v.push(Math.round(x), Math.round(y), Math.round(z)); this.n.push(0, up ? -4096 : 4096, 0);
      const cc = o.capColor || c;
      for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; this.faces.push({ i: up ? [m, a + i, a + j].reverse() : [m, a + j, a + i].reverse(), tex: null, uv: null, c: [cc, cc, cc] }); }
    };
    if (cap) { lid(0, true); lid(rings.length - 1, false); }
    return this;
  }
  done() {
    const m = { v: new Int16Array(this.v), n: new Int16Array(this.n), faces: this.faces };
    // Fix any face whose winding came out inside-out.
    for (const f of m.faces) {
      const p = (i) => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]], [a, b, c] = f.i.slice(0, 3).map(p);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nx = u[1] * w[2] - u[2] * w[1], ny = u[2] * w[0] - u[0] * w[2], nz = u[0] * w[1] - u[1] * w[0];
      let ax = 0, ay = 0, az = 0;
      for (const i of f.i) { ax += m.n[i * 3]; ay += m.n[i * 3 + 1]; az += m.n[i * 3 + 2]; }
      // A front face has its corners clockwise on screen, so its cross product points away from the viewer.
      if (nx * ax + ny * ay + nz * az > 0) {
        if (f.i.length === 4) { f.i = [f.i[1], f.i[0], f.i[3], f.i[2]]; if (f.uv) f.uv = [f.uv[2], f.uv[3], f.uv[0], f.uv[1], f.uv[6], f.uv[7], f.uv[4], f.uv[5]]; }
        else f.i = [f.i[0], f.i[2], f.i[1]];
      }
    }
    return m;
  }
}

const C = TEX.cloth;
export const BODY = {};
{
  // Six-sided pieces with a flat side to the front (+Z).
  BODY.hips = new Loft().tube([[-26, 19, 14], [2, 21, 15], [16, 20, 14]], 6, { tex: C, uv: [0, 32, 32, 16], phase: 0, capColor: rgb(50, 60, 90) }).done();
  BODY.chest = new Loft().tube([[-61, 14, 10], [-53, 24, 13], [-28, 25, 16], [4, 22, 15]], 6, {
    tex: C, phase: 0, capColor: rgb(196, 146, 64),
    pick: (i, r) => { const h = [6, 24, 34][r], v = [0, 6, 28][r]; return { uv: i < 3 ? uvRect(C, 32 + i * 10, v, 12, h) : uvRect(C, 33, v, 3, h) }; },
  }).done();
  // The collar stands up round the neck and hides where it goes into the jacket.
  BODY.collar = new Loft().tube([[-65, 9, 8.5, -1], [-59, 14, 10.5, 0]], 6, { color: rgb(196, 146, 64), cap: false, both: true, phase: 0 }).done();
  BODY.neck = new Loft().tube([[-14, 6, 6, -2], [6, 7, 7, -2]], 6, { color: SKIN, cap: false }).done();
  // The head is an eight-sided barrel. Three sides carry the face, two the hair
  // beside it, and the back is left out: the hair behind it covers that.
  const F = TEX.face, strip = [[42, 22], [16, 32], [0, 22]];
  BODY.head = new Loft().tube([[-30, 12, 13, 0], [-22, 15, 16, 0], [-9, 15, 17, 1], [2, 10, 12, 3]], 8, {
    phase: 0.5, capColor: SKIN,
    pick: (i, r) => {
      const k = [1, 2, 3].indexOf(i);        // sides facing +Z (angles 45..180)
      if (k < 0) return i === 0 || i === 4 ? { tex: null, uv: null, color: r === 2 ? SKIN : HAIR } : { skip: true };
      const v = [0, 14, 42][r], h = [14, 28, 22][r];
      return { tex: F, uv: uvRect(F, strip[k][0], v, strip[k][1], h), color: rgb(118, 128, 142) };
    },
  }).done();
  BODY.hat = new Loft().tube([[-53, 7, 7, -2], [-48, 14, 15, -2], [-35, 18, 19, -1], [-27, 18.5, 19.5, -1]], 8, {
    tex: C, phase: 0.5, capColor: rgb(226, 120, 38),
    pick: (i, r) => ({ uv: uvRect(C, (i % 2) * 16, [0, 4, 20][r], 16, [8, 18, 12][r]) }),
  }).tube([[-61, 3, 3, -2], [-57, 6, 6, -2], [-52, 5, 5, -2]], 5, { color: rgb(238, 178, 112) }).done();
  // Hair: a shell from ear to ear, open at the front, that ends in a loose tail.
  BODY.hair = new Loft().tube([[-30, 16.5, 17.5, -1], [-9, 17, 18, -1], [8, 14, 13, -6], [22, 9, 6, -14], [35, 4, 3.5, -17]], 8, {
    phase: 0.5, both: true, cap: false,
    pick: (i, r) => { if (i > 0 && i < 4) return r < 3 ? { skip: true } : { tex: null, uv: null, color: HAIR }; const k = [1.08, 1, 0.9, 0.78][r] * (i & 1 ? 1 : 0.9), c = (v) => Math.min(255, v * k | 0); return { tex: null, uv: null, color: rgb(c(98), c(58), c(34)) }; },
  }).done();
  const sleeve = rgb(76, 112, 80), cuff = rgb(196, 146, 64);
  // Both ends of the upper arm are round, so shoulder and elbow stay closed at any angle.
  BODY.upperArm = new Loft().tube([[-11, 3.5, 3.5], [-8, 7.5, 7.5], [-1, 10, 10], [12, 9.5, 9.5], [33, 8.5, 8.5], [39, 7, 7], [42, 3, 3]], 6, { color: sleeve }).done();
  BODY.foreArm = new Loft().tube([[0, 7.5, 7.5], [24, 6.5, 6.5]], 6, { color: sleeve, cap: false }).tube([[23, 7.5, 7.5], [30, 7.5, 7.5]], 6, { color: cuff }).tube([[29, 5, 6], [40, 6, 7], [48, 4, 5]], 6, { color: GLOVE }).done();
  BODY.thigh = new Loft().tube([[-4, 12, 12], [22, 11, 11.5], [52, 8.5, 9]], 6, { tex: C, uv: [0, 32, 16, 16], capColor: rgb(50, 60, 90) }).done();
  BODY.shin = new Loft().tube([[-4, 9, 9.5], [14, 10, 10.5], [46, 8, 8.5]], 6, { tex: C, uv: [0, 48, 16, 16], capColor: rgb(50, 58, 38) }).tube([[42, 8, 11, 2], [50, 9, 16, 6], [54, 9, 17, 6]], 6, { color: rgb(52, 60, 40) }).done();
}

// The reel, with its axis along the rod, and a bail that shows how fast it spins.
BODY.reel = new Loft().tube([[-9, 4, 4], [-7, 8, 8], [-1, 8, 8]], 8, { color: rgb(66, 70, 82) }).tube([[-1, 5, 5], [5, 5, 5]], 8, { color: rgb(196, 170, 96), cap: false }).tube([[5, 8, 8], [8, 6, 6]], 8, { color: rgb(176, 180, 190) }).tube([[-7, 2, 2, 0, 10], [7, 2, 2, 0, 10]], 4, { color: rgb(236, 200, 110) }).done();

// Poses: joint angles in 4096ths of a turn. Key frames only; the game steps
// through them at 15 a second, half the frame rate, like most of its time.
// [hipY, lean, twist, headX, headY, lUpX, lUpZ, lLow, rUpX, rUpZ, rLow, lTh, lSh, rTh, rSh, rodX, rodZ]
const P = {
  idle: [[0, 20, 0, 0, 0, 60, 90, -200, 150, -90, -560, 0, 20, 0, 20, 640, 0], [1, 30, 0, 10, 0, 70, 96, -210, 156, -90, -570, 0, 24, 0, 24, 650, 0]],
  walk: [
    [2, 60, 40, 0, 0, 380, 60, -260, 60, -80, -620, -330, 90, 300, 330, 700, 0], [0, 60, 20, 0, 0, 200, 60, -260, 90, -80, -600, -200, 60, 120, 560, 690, 0],
    [-2, 60, 0, 0, 0, 0, 60, -240, 120, -80, -580, 0, 30, -120, 520, 680, 0], [0, 60, -20, 0, 0, -160, 60, -300, 150, -80, -560, 140, 110, -280, 220, 690, 0],
    [2, 60, -40, 0, 0, -300, 60, -380, 170, -80, -550, 300, 330, -330, 90, 700, 0], [0, 60, -20, 0, 0, -160, 60, -300, 150, -80, -560, 120, 560, -200, 60, 690, 0],
    [-2, 60, 0, 0, 0, 0, 60, -240, 120, -80, -580, -120, 520, 0, 30, 680, 0], [0, 60, 20, 0, 0, 200, 60, -260, 90, -80, -600, -280, 220, 140, 110, 690, 0]],
  ready: [[3, 40, -120, 0, 120, -420, 40, -620, -260, -120, -760, -60, 60, 120, 60, 420, 0]],
  windup: [[4, -60, -300, 20, 260, -760, 60, -900, -900, -220, -980, -60, 90, 160, 90, 1240, 0]],
  throw: [[4, 120, -80, -20, 60, -700, 40, -420, -760, -100, -300, -160, 60, 220, 60, 40, 0]],
  hold: [[2, 40, -400, 20, 320, -430, 30, -640, -350, 50, -950, -80, 70, 110, 70, 680, 0]],
  strike: [[4, -160, -160, 40, 120, -700, 40, -800, -700, -160, -900, -200, 120, 260, 160, 900, 0]],
  fight: [[6, -90, -300, 40, 220, -560, 30, -720, -300, 50, -1000, -180, 160, 220, 200, 740, 0]],
  trophy: [[0, -30, 0, -30, 0, -620, -60, -560, -620, 60, -560, 0, 20, 0, 20, 0, 0]],
  net: [[14, 300, 0, -60, 0, -700, 60, -120, -300, -90, -760, -380, 520, 160, 420, 700, 0]],
  // Both ends of a stroke: leaning out to the stern, and pulled up to her. The stroke says how far between them she is.
  row: [[51, 390, 0, -190, 0, -560, 70, -200, -560, -70, -200, -900, 640, -900, 640, 0, 0], [51, -170, 0, 70, 0, 120, 150, -900, 120, -150, -900, -900, 700, -900, 700, 0, 0]],
  // In the water, with her arms out on it.
  float: [[0, 80, 0, -60, 0, -260, 760, -160, -260, -760, -160, 0, 0, 0, 0, 0, 0]],
  sit: [[34, 60, 0, 0, 0, -260, 60, -700, -260, -60, -700, -900, 900, -900, 900, 420, 0]],
};
export const POSES = P;

const S0 = [0, 0, 0], R = matrix();
// Turns a matrix so that its own downward axis points along `y`, a unit vector, and is `long` times as long.
function along(m, y, long) {
  const f = [m.m[2], m.m[5], m.m[8]], q = (f[0] * y[0] + f[1] * y[1] + f[2] * y[2]), z = f.map((v, i) => v - q * y[i]), n = Math.hypot(...z) || 1; for (let i = 0; i < 3; i++) z[i] /= n;
  const x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
  for (let i = 0; i < 3; i++) { m.m[i * 3] = Math.round(x[i] * 4096); m.m[i * 3 + 1] = Math.round(y[i] * long * 4096); m.m[i * 3 + 2] = Math.round(z[i] * 4096); }
}
const L = matrix(), A = matrix(), B = matrix(), D = matrix(), W = matrix(), V = matrix();
const UPPER = 34, FORE = 42, CRANK = 11;          // elbow and hand along the arm; the handle of the reel, a good deal too long
const HIP = 107;                                  // hip height above the soles, units
export const HEIGHT = 230;
const TABLE = 640;                                // slots in her own sorting table, one unit each

export class Angler {
  constructor() {
    this.x = 0; this.y = 0; this.z = 0; this.yaw = 0;
    this.pose = P.idle[0].slice(); this.target = P.idle[0];
    this.anim = 'idle'; this.at = 0; this.tick = 0;
    this.rodTip = [0, 0, 0]; this.hand = [0, 0, 0]; this.handL = [0, 0, 0];
    this.crank = 0; this.grip = 0; this.bend = 0; this.bendX = 0; this.showRod = true; this.speed = 0;
    this.oars = null; this.reach = 0.5;            // where her hands are on them, and how far out she leans: 1 at the stern
  }
  play(name) { if (this.anim !== name) { this.anim = name; this.at = 0; } }

  // Runs at the game tick (30 Hz); poses advance every second tick.
  step(lean = 0, side = 0) {
    this.tick++;
    // Her left hand goes to the handle when there is a lure out, and comes back.
    this.grip += ((this.anim === 'hold' || this.anim === 'fight' || this.anim === 'strike' ? 1 : 0) - this.grip) * 0.25;
    if (this.tick & 1) return;
    const seq = P[this.anim];
    const rate = this.anim === 'walk' ? this.speed : this.anim === 'idle' ? 0.05 : 0.5;
    this.at = (this.at + rate + seq.length) % seq.length;                 // backwards when she walks backwards
    this.target = this.anim === 'row' ? seq[0].map((v, i) => seq[1][i] + (v - seq[1][i]) * this.reach) : seq[Math.floor(this.at)] || seq[0];
    const k = this.anim === 'throw' ? 0.75 : this.anim === 'walk' || this.anim === 'row' ? 0.8 : 0.42;
    for (let i = 0; i < 17; i++) {
      let t = this.target[i];
      if (i === 1) t += lean; if (i === 2) t += side; if (i === 16) t += side * 2;
      this.pose[i] += Math.round((t - this.pose[i]) * k);
    }
  }

  // World matrix of the whole figure, then piece by piece down each limb. All of
  // it is sorted in a table of its own; `o.inside` can add what she is holding.
  draw(sc, o = {}) {
    const g = sc.g, e = sc.env, p = this.pose, view = sc.cam.view, vm = view.m;
    const mid = view.t[2] + ((vm[6] * this.x + vm[7] * (this.y - (HEIGHT >> 1)) + vm[8] * this.z) >> 12), own = !o.sec && g.openTable(TABLE, mid - (TABLE >> 1));
    const opt = { lit: true, tint: 0x808080, sec: o.sec || OT.WORLD, noFog: o.noFog, bias: 0, shift: own ? 0 : 4 };
    const put = (model, m, closer = 0) => {
      if (o.wade && m.t[1] > 8) return;          // under the surface, which has been painted already
      g.gte.setLights(m, e.dirs, e.cols, e.back);
      // Palettes already carry the time of day, so textured pieces get white light.
      mulMatrix(view, m, V);
      opt.bias = own ? -closer : o.bias || 0;
      g.draw(model, V, opt);
    };
    const joint = (parent, x, y, z, rx, ry, rz, out) => { rotMatrix(rx & 4095, ry & 4095, rz & 4095, L); L.t[0] = x; L.t[1] = y; L.t[2] = z; return mulMatrix(parent, L, out); };
    rotMatrix(0, this.yaw, 0, W); W.t[0] = this.x; W.t[1] = this.y; W.t[2] = this.z;
    if (o.mirror) scaleMatrix(W, 4096, -4096, 4096);
    const hip = joint(W, 0, -HIP + p[0], 0, 0, 0, 0, matrix());
    put(BODY.hips, hip);
    for (const [s, th, sh] of [[-1, p[11], p[12]], [1, p[13], p[14]]]) {
      put(BODY.thigh, joint(hip, s * 11, 4, 0, -th, 0, 0, A));
      put(BODY.shin, joint(A, 0, 50, 0, -sh, 0, 0, B));
    }
    const chest = joint(hip, 0, -20, 0, -p[1], p[2], 0, matrix());
    put(BODY.chest, chest, 6); put(BODY.collar, chest, 7);
    const head = joint(chest, 0, -62, 0, -p[3], p[4], 0, D);
    put(BODY.neck, head); head.t[1] -= 6;
    put(BODY.head, head); put(BODY.hat, head, 8); put(BODY.hair, head, 7);
    const arm = (s, ux, uz, lo, hand) => {
      joint(chest, s * 24, -46, 0, -ux, 0, uz, A); joint(A, 0, UPPER, 0, -lo, 0, 0, B); applyMatrix(B, 0, FORE, 0, hand);
      if (this.oars) this.toPoint(W, this.oars[s > 0 ? 0 : 1], hand); else if (s < 0 && this.grip > 0.02 && this.showRod && !o.mirror) { const k = this.knob(W, p); this.toPoint(W, k.map((v, i) => hand[i] + (v - hand[i]) * this.grip), hand); }
      put(BODY.upperArm, A, 7); put(BODY.foreArm, B, 4);
    };
    arm(1, p[8], p[9], p[10], this.hand);
    arm(-1, p[5], p[6], p[7], this.handL);
    if (this.showRod && !o.mirror) this.reel(W, p, put);
    this.rod(sc, W, p, { sec: opt.sec, bias: own ? -4 : o.bias || 0, shift: opt.shift });
    if (o.inside) o.inside();
    if (own) g.closeTable(((o.depth === undefined ? mid : o.depth) >> 4) + (o.bias || 0));
  }

  // A point beside the rod in her right hand: to the right of it, along it and under it.
  byRod(W, p, x, along, under) {
    const c = rcos(1024 - p[15]) / 4096, s = rsin(1024 - p[15]) / 4096, y = under * c - along * s, z = along * c + under * s, m = W.m, h = this.hand;
    return [h[0] + (m[0] * x + m[2] * z) / 4096, h[1] + (m[4] * y) / 4096, h[2] + (m[6] * x + m[8] * z) / 4096];
  }
  knob(W, p) { return this.byRod(W, p, -14, 4 + (rcos(this.crank) * CRANK) / 4096, 12 + (rsin(this.crank) * CRANK) / 4096); }

  // An arm, bent so that the hand is at T: on the handle of the reel, or on an oar. The pose says which way
  // the elbow points; two bones and a triangle do the rest. The sleeves give a
  // little when it is far away. A and B are the matrices of the arm.
  toPoint(W, T, hand) {
    const S = A.t, u = T.map((v, i) => v - S[i]);
    const far = Math.hypot(...u) || 1, give = Math.max(1, Math.min(1.25, far / (UPPER + FORE - 2))), up = UPPER * give, fore = FORE * give, d = Math.max(12, Math.min(up + fore - 1, far)); for (let i = 0; i < 3; i++) u[i] /= far;
    const a = (d * d + up * up - fore * fore) / (2 * d), h = Math.sqrt(Math.max(0, up * up - a * a));
    const e = [B.t[0] - S[0] - W.m[0] / 200, B.t[1] - S[1], B.t[2] - S[2] - W.m[6] / 200], q = e[0] * u[0] + e[1] * u[1] + e[2] * u[2], v = e.map((w, i) => w - q * u[i]), n = Math.hypot(...v) || 1;
    const E = S0.map((_, i) => S[i] + u[i] * a + (v[i] / n) * h);
    along(A, E.map((w, i) => (w - S[i]) / up), give); for (let i = 0; i < 3; i++) { hand[i] = Math.round(S[i] + u[i] * d); B.t[i] = Math.round(E[i]); }
    for (let i = 0; i < 9; i++) B.m[i] = A.m[i]; along(B, E.map((w, i) => (hand[i] - w) / fore), give);
  }

  reel(W, p, put) {
    const c = this.byRod(W, p, 0, 4, 12), up = this.byRod(W, p, 0, 0, 0).map((v, i) => (this.byRod(W, p, 0, 1, 0)[i] - v)), spin = this.crank * 4;
    // Along the rod, and turned round it four times for every turn of the handle.
    const x = W.m[0] / 4096, z = W.m[6] / 4096, co = rcos(spin) / 4096, si = rsin(spin) / 4096, w = [up[1] * z, up[2] * x - up[0] * z, -up[1] * x];
    [[x * co + w[0] * si, w[1] * si, z * co + w[2] * si], up, [w[0] * co - x * si, w[1] * co, w[2] * co - z * si]].forEach((col, k) => { for (let i = 0; i < 3; i++) R.m[i * 3 + k] = Math.round(col[i] * 4096); });
    for (let i = 0; i < 3; i++) R.t[i] = Math.round(c[i]);
    put(BODY.reel, R, 5);
  }

  // The rod: a cork handle, then sections that each bend a little more.
  rod(sc, W, p, opt) {
    const g = sc.g, n = 7, len = 48;
    if (!this.showRod) return;
    const up = 1024 - p[15], pts = [this.hand.slice()];
    // Direction in the figure's own space: +Z ahead, tilted up; bending turns it back down.
    let a = up, side = p[16];
    const base = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const h = (rcos(a) * len) >> 12, y = -(rsin(a) * len) >> 12, s = (rsin(side) * h) >> 12, f = (rcos(side) * h) >> 12;
      base[0] += s; base[1] += y; base[2] += f;
      pts.push([this.hand[0] + ((W.m[0] * base[0] + W.m[2] * base[2]) >> 12), this.hand[1] + ((W.m[4] * base[1]) >> 12), this.hand[2] + ((W.m[6] * base[0] + W.m[8] * base[2]) >> 12)]);
      a -= (this.bend * (i + 1) * 0.42) | 0; side += (this.bendX * (i + 1) * 0.3) | 0;
    }
    this.rodTip = pts[n];
    g.gte.setMatrix(sc.cam.view);
    const cork = rgb(170, 122, 74), lac = rgb(116, 44, 32), tip = rgb(210, 200, 180), o = { sec: opt.sec, bias: opt.bias - 2, shift: opt.shift };
    for (let i = 0; i < n; i++) {
      const c = i === 0 ? cork : i < 4 ? lac : tip;
      const m = g.tint, tc = (k) => { const f = (s) => Math.min(255, (((k >> s) & 255) * ((m >> s) & 255)) >> 7) << s; return (f(0) | f(8) | f(16)) >>> 0; };
      g.line3(pts[i], pts[i + 1], tc(c), o);
      if (i < 5) g.line3([pts[i][0], pts[i][1] + 2, pts[i][2]], [pts[i + 1][0], pts[i + 1][1] + 2, pts[i + 1][2]], tc(c), o);
      if (i < 2) g.line3([pts[i][0] + 2, pts[i][1], pts[i][2]], [pts[i + 1][0] + 2, pts[i + 1][1], pts[i + 1][2]], tc(c), o);
    }
    // The foot of the reel, and its handle.
    const at = (...q) => this.byRod(W, p, ...q).map(Math.round), k = this.knob(W, p).map(Math.round), hub = at(-14, 4, 12), steel = rgb(210, 214, 222), near = { ...o, bias: opt.bias - 9 };
    g.line3(at(0, 4, 0), at(0, 4, 8), rgb(60, 62, 70), o); g.line3(at(-7, 4, 12), hub, steel, near);
    for (const j of [0, 1, 2]) g.line3([hub[0], hub[1] + j, hub[2]], [k[0], k[1] + j, k[2]], steel, near);
  }
}

// --- Fish -------------------------------------------------------------------------
// The outline comes from the photograph: a thin lens of a body, thickest along
// the middle and closing to nothing at the edge, so the fins come out flat.
export const FISH = {};
const LEN = 1024;                              // nose to tail in model units; scaled when drawn
for (const [name, sh] of Object.entries(FISH_SHAPE)) {
  const t = TEX[name], cols = [0, 3, 6, 10, 14, 18, 23, 27, 32], thick = [0.1, 0.55, 0.85, 1, 0.92, 0.7, 0.36, 0.1, 0.03];
  const H = LEN / sh.aspect, fat = { bream: 0.075, roach: 0.1, perch: 0.12, tench: 0.13, zander: 0.105, pike: 0.09, trout: 0.115, berta: 0.115, eel: 0.042 }[name] * LEN;
  const v = [], n = [], faces = [], Y = (r) => Math.round((r / 63 - 0.5) * H);
  cols.forEach((c, k) => {
    const z = Math.round(LEN / 2 - (c / 32) * LEN), top = sh.top[c], bot = sh.bot[c] + 1, w = Math.round(fat * thick[k]);
    const m = (top + bot) / 2, q = (bot - top) * 0.19;
    for (const [x, r, nx, ny] of [[0, top, 0, -4096], [w, m - q, 3700, -1700], [w, m + q, 3700, 1700], [0, bot, 0, 4096], [-w, m + q, -3700, 1700], [-w, m - q, -3700, -1700]]) { v.push(x, Y(r), z); n.push(nx, ny, 0); }
  });
  const U = (c) => Math.min(127, c * 4), uvs = cols.map((c) => { const top = sh.top[c], bot = sh.bot[c] + 1, m = (top + bot) / 2, q = (bot - top) * 0.19; return [top, m - q, m + q, bot, m + q, m - q].map((r) => [t.u + U(c), t.v + Math.max(0, Math.min(63, Math.round(r)))]); });
  for (let k = 0; k + 1 < cols.length; k++) {
    for (let s = 0; s < 6; s++) {
      const a = k * 6 + s, b = k * 6 + ((s + 1) % 6), c = a + 6, d = b + 6, e = (s + 1) % 6;
      const uv = [...uvs[k][s], ...uvs[k + 1][s], ...uvs[k][e], ...uvs[k + 1][e]];
      const sh2 = s === 0 || s === 5 ? 138 : s === 1 || s === 4 ? 128 : 112, col = rgb(sh2, sh2, sh2);
      faces.push({ i: [a, c, b, d], tex: t, uv, c: [col, col, col, col] });
    }
  }
  FISH[name] = { v: new Int16Array(v), n: new Int16Array(n), faces, stations: cols.length, H, len: LEN, scratch: new Int16Array(v.length) };
}

// Draws a fish at a world position. `len` is its length in units; `ph` the
// phase of the swimming wave and `amp` its size. The CPU bends the vertices
// before the GTE sees them: no bones.
export function drawFish(sc, name, x, y, z, yaw, len, o = {}) {
  const g = sc.g, e = sc.env, F = FISH[name], v = F.scratch, src = F.v;
  const amp = o.amp === undefined ? 90 : o.amp, ph = o.ph || 0, curl = o.curl || 0;
  for (let k = 0; k < F.stations; k++) {
    const zz = src[k * 18 + 2], back = (LEN / 2 - zz) / LEN;                      // 0 nose .. 1 tail
    const dx = ((rsin(ph - (back * 2600 | 0)) * amp * (0.12 + back * back)) >> 12) + (curl * back * back | 0);
    for (let s = 0; s < 6; s++) { const i = (k * 6 + s) * 3; v[i] = src[i] + dx; v[i + 1] = src[i + 1]; v[i + 2] = src[i + 2]; }
  }
  g.cpu += F.stations * 60;
  const m = rotMatrix((o.pitch || 0) & 4095, yaw & 4095, (o.roll || 0) & 4095);
  m.t[0] = x; m.t[1] = y; m.t[2] = z;
  if (!o.noLight) g.gte.setLights(m, e.dirs, e.cols, e.back);
  const s = Math.round((len * 4096) / LEN);
  { const w = s * (o.fat || 1) | 0; scaleMatrix(m, w, o.flip ? -w : w, s); }
  mulMatrix(sc.cam.view, m, V);
  g.draw(F, V, { v, lit: !o.noLight, tint: o.tint === undefined ? 0x808080 : o.tint, bias: o.bias || 0, sec: o.sec || OT.WORLD, noFog: o.noFog, shift: o.shift });
}

// --- Lures --------------------------------------------------------------------------
const L_ = TEX.lures;
const lens = (uv, w, len, h) => {
  const b = { v: [], n: [], faces: [] }, st = [[len / 2, 0.1], [len / 5, 1], [-len / 5, 0.9], [-len / 2, 0.15]];
  for (const [z, k] of st) for (const [x, y, nx, ny] of [[0, -h * k, 0, -4096], [w * k, 0, 4096, 0], [0, h * k, 0, 4096], [-w * k, 0, -4096, 0]]) { b.v.push(x, y, z); b.n.push(nx, ny, 0); }
  for (let k = 0; k < 3; k++) for (let s = 0; s < 4; s++) {
    const e = (s + 1) % 4, a = k * 4 + s, q = k * 4 + e, u = [L_.u + uv[0] + k * 10, L_.u + uv[0] + k * 10 + 10], yv = (r) => L_.v + uv[1] + [1, 7, 14, 7][r];
    b.faces.push({ i: [a, a + 4, q, q + 4], tex: L_, uv: [u[0], yv(s), u[1], yv(s), u[0], yv(e), u[1], yv(e)], c: [N8, N8, N8, N8], both: true });
  }
  return { v: new Int16Array(b.v), n: new Int16Array(b.n), faces: b.faces };
};
export const LURE_MODEL = {
  spinner: lens([0, 0], 3, 22, 7), spoon: lens([0, 16], 3, 26, 7), plug: lens([0, 32], 6, 30, 7),
  jig: lens([0, 48], 5, 26, 6), worm: lens([32, 0], 8, 18, 8), red: lens([32, 16], 3, 34, 9),
};
export function drawLure(sc, kind, x, y, z, yaw, o = {}) {
  const g = sc.g, m = rotMatrix((o.pitch || 0) & 4095, yaw & 4095, (o.roll || 0) & 4095);
  m.t[0] = x; m.t[1] = y; m.t[2] = z;
  if (o.s) scaleMatrix(m, o.s, o.s, o.s);
  mulMatrix(sc.cam.view, m, V);
  g.draw(LURE_MODEL[kind], V, { tint: 0x808080, bias: o.bias === undefined ? -4 : o.bias, sec: o.sec || OT.WORLD, shift: o.shift, noFog: o.noFog });
}
