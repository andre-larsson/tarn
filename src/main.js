// The part that knows it is a web page: power button, clock, sound output,
// keyboard, gamepad and touch. The console and the game are in src/hw and
// src/game and never touch the document.

import { Game, PAD } from './game/game.js';
import { unpackCabin } from './game/cabin.js';
import { unpackClips } from './game/feast.js';
import { unpackMovie } from './game/movie.js';
import { b64 } from './lib/tex.js';
import { Screen } from './present.js';

const $ = (id) => document.getElementById(id);
const KEYS = {
  ArrowUp: PAD.UP, ArrowDown: PAD.DOWN, ArrowLeft: PAD.LEFT, ArrowRight: PAD.RIGHT, KeyW: PAD.UP, KeyS: PAD.DOWN, KeyA: PAD.LEFT, KeyD: PAD.RIGHT,
  KeyX: PAD.X, Space: PAD.X, KeyK: PAD.X, KeyC: PAD.CIR, KeyL: PAD.CIR, KeyZ: PAD.SQ, KeyJ: PAD.SQ, ShiftLeft: PAD.SQ, KeyV: PAD.TRI, KeyI: PAD.TRI,
  KeyQ: PAD.L1, KeyE: PAD.R1, Digit1: PAD.L2, Digit3: PAD.R2, Enter: PAD.START, Escape: PAD.START, Backspace: PAD.SELECT, KeyM: PAD.SELECT, KeyF: PAD.R2,
};
const PADMAP = [PAD.X, PAD.CIR, PAD.SQ, PAD.TRI, PAD.L1, PAD.R1, PAD.L2, PAD.R2, PAD.SELECT, PAD.START, 0, 0, PAD.UP, PAD.DOWN, PAD.LEFT, PAD.RIGHT];
const store = {                                  // may throw in private windows; the memory card copes
  getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v), removeItem: (k) => localStorage.removeItem(k),
};
const readOpts = () => { try { return JSON.parse(localStorage.getItem('tarn.opts')) || {}; } catch { return {}; } };

let keys = 0, touch = 0, game = null, screen = null, ctx = null, gain = null, audioAt = 0, last = 0, acc = 0, wait = 0;
let striking = false;

// --- Input ---------------------------------------------------------------------
const tapped = new Map();                        // a tap shorter than a frame still counts
const press = (b) => { keys |= b; tapped.set(b, 2); game.device(true); };
addEventListener('keydown', (e) => {
  const b = KEYS[e.code];
  if (!game && e.code === 'Enter' && !e.repeat && !/BUTTON/.test(e.target.tagName)) { power(); return; }
  if (!b || !game || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault(); if (!e.repeat) press(b);
});
addEventListener('keyup', (e) => { const b = KEYS[e.code]; if (b) keys &= ~b; });
addEventListener('blur', () => { keys = 0; touch = 0; });

function pads() {
  let pad = keys | touch, x = 0, y = 0;
  for (const [b, n] of tapped) { pad |= b; if (n <= 1) tapped.delete(b); else tapped.set(b, n - 1); }
  let list = []; try { list = navigator.getGamepads ? navigator.getGamepads() : []; } catch { /* not allowed in this frame */ }
  for (const p of list) {
    if (!p || !p.connected) continue;
    p.buttons.forEach((b, i) => { if (b.pressed && PADMAP[i]) { pad |= PADMAP[i]; if (game.onKeys) game.device(false); } });
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0; if (Math.hypot(ax, ay) > 0.25) { x = ax; y = -ay; }
  }
  return [pad, x, y];
}
function rumble(k, ms) {
  try {
    for (const p of navigator.getGamepads ? navigator.getGamepads() : []) if (p && p.vibrationActuator) p.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: k, weakMagnitude: k * 0.6 }).catch(() => {});
    if (navigator.vibrate && matchMedia('(pointer: coarse)').matches) navigator.vibrate(Math.round(ms * k));
  } catch { /* no motors here */ }
}

// The on-screen controller. Thumbs may slide from one button to the next.
function touchPad() {
  const at = new Map(), all = [...document.querySelectorAll('[data-b]')];
  const read = (x, y) => {
    const d = $('dpad').getBoundingClientRect(), cx = d.left + d.width / 2, cy = d.top + d.height / 2, dx = x - cx, dy = y - cy;
    if (d.width && Math.abs(dx) < d.width * 0.72 && Math.abs(dy) < d.height * 0.72) { if (Math.hypot(dx, dy) < d.width * 0.1) return 0; const a = Math.atan2(dy, dx) / Math.PI * 4; return (Math.abs(a) < 1.5 ? PAD.RIGHT : 0) | (Math.abs(a) > 2.5 ? PAD.LEFT : 0) | (a > 0.5 && a < 3.5 ? PAD.DOWN : 0) | (a < -0.5 && a > -3.5 ? PAD.UP : 0); }
    for (const el of all) { const r = el.getBoundingClientRect(), m = 8; if (x > r.left - m && x < r.right + m && y > r.top - m && y < r.bottom + m) return PAD[el.dataset.b]; }
    return 0;
  };
  const sum = () => { touch = 0; for (const v of at.values()) touch |= v; for (const el of all) el.classList.toggle('on', (touch & PAD[el.dataset.b]) !== 0); };
  const pad = $('pad');
  pad.addEventListener('click', () => { if (!game) power(); });       // any button switches it on
  pad.addEventListener('pointerdown', (e) => { if (!game) return; if (game.onKeys) game.device(false); e.preventDefault(); const b = read(e.clientX, e.clientY); at.set(e.pointerId, b); for (const v of Object.values(PAD)) if (b & v) tapped.set(v, 2); try { pad.setPointerCapture(e.pointerId); } catch { /* already gone */ } sum(); });
  pad.addEventListener('pointermove', (e) => { if (at.has(e.pointerId)) { at.set(e.pointerId, read(e.clientX, e.clientY)); sum(); } });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(t, (e) => { at.delete(e.pointerId); sum(); });
  pad.addEventListener('contextmenu', (e) => e.preventDefault());
}

// --- Sound -----------------------------------------------------------------------
// The sound chip is mixed one vertical blank at a time, a little ahead, and the
// music driver ticks once for each. On a 50 Hz console it ticks slower.
function pump() {
  if (!ctx || ctx.state !== 'running') return;
  const n = Math.round(44100 / game.hz);
  if (audioAt < ctx.currentTime + 0.01) audioAt = ctx.currentTime + 0.05;
  while (audioAt < ctx.currentTime + 0.1) {
    const buf = ctx.createBuffer(2, n, 44100), s = ctx.createBufferSource();
    game.tick(); game.spu.render(buf.getChannelData(0), buf.getChannelData(1), n);
    s.buffer = buf; s.connect(gain); s.start(audioAt); audioAt += n / 44100;
  }
}

// --- The loop ---------------------------------------------------------------------
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000); last = now; acc += dt * game.hz;
  let drew = false;
  while (acc >= 1) { acc--; if (--wait <= 0) { const [p, x, y] = pads(); wait = game.frame(p, x, y); drew = true; } }
  if (!ctx || ctx.state !== 'running') { for (let i = 0; i < dt * game.hz; i++) game.tick(); }
  pump();
  if (drew) screen.show(game.gpu);
  // On a phone the button itself says that it is time.
  const q = game.screen.sim, open = !!(q && q.mode === 'bite' && q.bite && q.bite.open); if (open !== striking) { striking = open; document.body.classList.toggle('strike', open); }
}

function applyOpts(o) { screen.mode = o.output; screen.bars = o.region === 'pal' ? 272 / 240 : 1; try { localStorage.setItem('tarn.opts', JSON.stringify(o)); } catch { /* not kept */ } }

// The movies are files of their own; the game runs without them.
const disc = (file, name, unpack) => new Promise((done) => {
  const s = document.createElement('script'); s.src = file; s.onerror = () => done(null);
  s.onload = () => { const f = window[name]; window[name] = null; (f ? unpack(f) : Promise.resolve(null)).then(done, () => done(null)); };
  document.body.append(s);
});

async function power() {
  const b = $('power'); if (b.disabled) return; b.disabled = true; $('state').textContent = 'Reading disc…';
  try { const A = window.AudioContext || window.webkitAudioContext; ctx = new A({ sampleRate: 44100 }); gain = ctx.createGain(); gain.gain.value = 1.15; gain.connect(ctx.destination); ctx.resume().catch(() => {}); } catch { ctx = null; }
  try {
    const [cabin, film] = await Promise.all([unpackCabin(), disc('intro.js', 'TARN_INTRO', (f) => unpackMovie(f, b64(f.data)))]), opts = readOpts();
    game = new Game({ assets: { cabin, film }, store, opts, seed: Date.now() % 100000, hooks: { rumble, opts: applyOpts } });
    // While the intro runs: first what a new game opens with, then 6 MB that nobody needs before the last evening.
    disc('story.js', 'TARN_STORY', unpackClips).then((f) => { game.assets.story = f; return disc('feast.js', 'TARN_FEAST', unpackClips); }).then((f) => { game.assets.feast = f; });
    game.device(!document.body.classList.contains('touch')); screen = new Screen($('tv')); applyOpts(game.opts);
    window.tarn = { game, screen, get audio() { return ctx; } };
    $('cover').hidden = true; document.body.classList.add('running'); $('tv').focus({ preventScroll: true });
    last = performance.now(); requestAnimationFrame(loop);
  } catch (e) { b.disabled = false; window.tarnFail(`The game stopped while starting: ${e.message}`); }
}
$('power').addEventListener('click', power);
$('full').addEventListener('click', (e) => { e.currentTarget.blur(); const el = $('set'); (document.fullscreenElement ? document.exitFullscreen() : (el.requestFullscreen ? el.requestFullscreen() : Promise.reject(new Error('no')))).catch(() => { $('full').hidden = true; }); });
$('full').hidden = !document.fullscreenEnabled;           // not in every frame, and not on every phone
document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else { ctx.resume(); last = performance.now(); } });
addEventListener('pointerdown', () => { if (ctx && ctx.state === 'suspended') ctx.resume(); });
if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
addEventListener('touchstart', () => document.body.classList.add('touch'), { once: true, passive: true });
touchPad();
window.tarnReady = true;
