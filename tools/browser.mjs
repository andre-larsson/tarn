// Plays the built page in headless Chrome over the DevTools protocol.
// import { open } from './browser.mjs'; needs `google-chrome` and Node 22+.
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

export async function open({ root = 'dist', width = 1280, height = 800, mobile = false, scale = 1, args = [] } = {}) {
  const base = path.resolve(root), server = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x').pathname, f = path.join(base, path.normalize(u === '/' ? '/index.html' : u));
    try { if (!f.startsWith(base)) throw 0; const b = readFileSync(f); r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const dir = mkdtempSync(path.join(tmpdir(), 'tarn-page-')), url = `http://127.0.0.1:${server.address().port}/`;
  const chrome = spawn('google-chrome', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required', `--window-size=${width},${height}`, ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  process.once('exit', () => chrome.kill());                     // also when the script that uses this fails
  const ws0 = await new Promise((ok, no) => { let s = ''; chrome.stderr.on('data', (d) => { s += d; const m = /ws:\/\/\S+/.exec(s); if (m) ok(m[0]); }); setTimeout(() => no(new Error('chrome did not start')), 20000); });
  const port = new URL(ws0).port, page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok) => { ws.onopen = ok; });
  let id = 0; const wait = new Map(), log = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { const w = wait.get(d.id); wait.delete(d.id); if (d.error) w[1](new Error(d.error.message)); else w[0](d.result); } else if (d.method === 'Runtime.exceptionThrown') log.push('exception: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)); else if (d.method === 'Runtime.consoleAPICalled' && /error|warn/.test(d.params.type)) log.push(d.params.type + ': ' + d.params.args.map((a) => a.value || a.description).join(' ')); else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') log.push('log: ' + d.params.entry.text + ' ' + (d.params.entry.url || ''));
  };
  const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile }); if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate', { url }); await new Promise((ok) => setTimeout(ok, 900));
  const p = {
    log, url, send, sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    eval: async (s) => { const r = await send('Runtime.evaluate', { expression: s, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
    shot: async (f) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(f, Buffer.from(r.data, 'base64')); },
    click: async (sel) => { const r = await p.eval(`(()=>{const b=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`); if (mobile) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r[0], y: r[1] }] }); await p.sleep(80); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: r[0], y: r[1], button: 'left', clickCount: 1 }); },
    key: async (code, ms = 80) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: code }); await p.sleep(ms); await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: code }); },
    close: async () => { ws.close(); chrome.kill(); server.close(); await p.sleep(300); try { rmSync(dir, { recursive: true, force: true }); } catch { /* chrome may still hold it */ } },
  };
  return p;
}
