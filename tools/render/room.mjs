// The house as a list of boxes for Blender: the same ones as in its backgrounds, read out of the page that paints them.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOM } from '../../src/game/cabin-data.js';
export function writeRoom() {
  const out = path.resolve(import.meta.dirname, '../../assets-src/render/feast'), src = readFileSync(path.join(import.meta.dirname, 'cabin.html'), 'utf8'); mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'room.json'), JSON.stringify(new Function('ROOM', src.slice(src.indexOf('const B = []'), src.indexOf('const FS =')) + ';return B;')(ROOM)));
}
