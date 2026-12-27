# AGENTS.md instructions for tarn

<INSTRUCTIONS>
- Primary goal: Tarn, a fishing game that runs on an emulated late-1990s console, with its quirks and the developer tricks of the time. Its address is https://a403.space/tarn/.
- Repository: project GitHub Pages site (Vite, no framework, `base: "./"`, so the build works under any path). The build is one classic script on purpose; see `vite.config.js`.
- Build: `npm run build` (output in `dist/`). Lint: `npm run lint`. Dev: `npm run dev`; `npm run preview` serves the build.
- Tests: `npm test` (about 11 s on 24 threads, no browser, groups run in parallel). It plays the whole game with a bot, looks for holes in the ground, compares the painting order with a depth buffer, and measures the text on every screen. Holes in detail: `node tools/holes.mjs out.png` (`--old` shows the drawing without near clipping). Balance: `node tools/balance.mjs 100`. Graphics budget: `node tools/budget.mjs`. Fixed views: `node tools/look.mjs out.png`. Painting order in detail: `node tools/sort.mjs out.png`. Every menu and gauge as pictures: `node tools/ui.mjs folder` (`PADS=1` for controller symbols).
- Page checks: `tools/browser.mjs` drives the build in headless Chrome.
- Layers: `src/hw` knows no game, `src/game/sim.js` and `boat.js` draw nothing, and nothing outside `src/main.js` and `src/present.js` touches the document. Keep it so; the tests depend on it.
- Terrain rule: `ground()` in `world.js` must return the surface that is drawn, fold for fold. A test compares them.
- Rendering rule: everything on screen goes through GP0 packets in `gfx.js`. Do not draw to the canvas directly. A frame should stay under two vertical blanks.
- Generated files, not to be edited by hand: `src/data/textures.js` (`tools/pack-textures.py`), `src/data/cabin.js` (`tools/render/run.mjs cabin.html`, then `tools/pack-cabin.py`), `public/intro.js` (`tools/render/run.mjs fmv.html assets-src/render/fmv`, then `tools/encode-fmv.mjs`), `public/feast.js` (`tools/render/feast.mjs`, which needs Blender 5.2, then `tools/encode-fmv.mjs feast`), `public/story.js` (`tools/render/story.mjs`, also Blender, then `tools/encode-fmv.mjs story`), `src/cover.png` (`tools/cover.mjs`).
- When a quirk or trick changes, update `TRICKS.md` and its text in `src/game/screens.js` (`TRICK_TEXT`).
- Notes: decisions, provisional calls and measurements are in `NOTES.md`.
- Source pictures: `assets-src/raw` is not in git (87 MB). `src/data` holds the packed result, so a fresh clone builds and passes the tests.
- Deploy: `.github/workflows/pages.yml` lints, tests, builds and deploys `dist/` on push to `main`.
</INSTRUCTIONS>
