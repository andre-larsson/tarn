// The movie files are scripts for the page. This reads them without one.
import { readFileSync } from 'node:fs';
import { unpackClips } from '../src/game/feast.js';
export const read = (file, name) => { const window = {}; new Function('window', readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8'))(window); return window[name]; };
export const feastClips = () => unpackClips(read('feast.js', 'TARN_FEAST'));
export const storyClips = () => unpackClips(read('story.js', 'TARN_STORY'));
