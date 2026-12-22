// The "workstation": renders a page in headless Chrome and collects what it
// posts back. Usage: node tools/render/run.mjs page.html [outdir] [timeout s]
import http from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../..'), page = process.argv[2], out = path.resolve(process.argv[3] || 'assets-src/render'), limit = +(process.argv[4] || 900);
mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json' };
let chrome; const dir = mkdtempSync(path.join(tmpdir(), 'tarn-chrome-'));
const stop = (code) => { chrome.kill(); server.close(); setTimeout(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* chrome may still hold it */ } process.exit(code); }, 400); };
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  if (q.method === 'POST') {
    const c = []; q.on('data', (d) => c.push(d)); q.on('end', () => {
      const b = Buffer.concat(c); r.end('ok');
      if (u.pathname === '/log') console.log(b.toString());
      else if (u.pathname === '/done') { console.log('done'); stop(0); }
      else { const f = path.join(out, path.basename(u.pathname)); writeFileSync(f, b); }
    });
    return;
  }
  const f = path.join(root, path.normalize(u.pathname));
  if (!f.startsWith(root)) { r.writeHead(403).end(); return; }
  try { const b = readFileSync(f); r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404).end(); }
}).listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/tools/render/${page}`;
  chrome = spawn('google-chrome', ['--headless=new', `--user-data-dir=${dir}`, '--no-first-run', '--use-angle=' + (process.env.ANGLE || 'gl-egl'), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', url], { stdio: 'ignore' });
  setTimeout(() => { console.log('timed out'); stop(1); }, limit * 1000);
});
