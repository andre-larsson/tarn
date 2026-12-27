# Tarn

A fishing game that looks, sounds and runs like a console disc from 1998. Linda has inherited a house by a lake behind the dunes at Yngsjö in Skåne, a boat that leaks, and her grandfather's logbook. Eight fish live in the lake. He caught seven. His eel trap still hangs by the outlet, and works on dark autumn nights.

It does not imitate the look with a filter. The game runs on an emulated machine: 1 MB of video memory, a graphics chip that only knows flat triangles, a geometry unit that answers in whole pixels, a sound chip with 512 KB, and no depth buffer. It then uses the workarounds that developers of the time used. The **Graphics workshop** in the pause menu switches each one off, draws a frame packet by packet, and shows the video memory.

Address: https://a403.space/tarn/

[TRICKS.md](TRICKS.md) lists every quirk and trick, and where it is in the code.

## Controls

The memory card holds 15 saves, one block each. **Continue** takes the newest, **Load game** shows them all and can delete one, and □ in the logbook saves to the block you pick. Autosaves go to the block the game was last saved in.

**How to play** in the title menu and the pause menu explains the game in six short pages. They also come up after the story film of a new game, where Start skips them.

| Pad | Keys | On foot | Fishing |
|---|---|---|---|
| D-pad, stick | Arrows, WASD | Walk or row, and turn | Aim, lean the rod, up lowers it |
| ✕ | X, Space, K | Take out the rod | Hold to cast. Hold to reel fast, tap to reel slowly |
| ○ | C, L | Use, sit down, get in and out of the boat | Twitch, strike when the rings meet, net |
| □ | Z, Shift, J | Run, row hard | Cancel the cast |
| △ | V, I | Cycle active quests: which fish, where, when, bait | Change view |
| L1, R1 | Q, E | Change lure | |
| R2 | F | By the boat or in it: straight across the lake | |
| Select | M | Map | Map |
| Start | Enter, Esc | Pause | Pause |

L1+L2+R1+R2+Start+Select resets the console (Q, 1, E, 3, Enter, M). Phones get an on-screen pad.

## Commands

```bash
npm install
npm run dev      # development server
npm run build    # production build in dist/, one plain script
npm run preview  # serve the build
npm run lint     # ESLint
npm test         # chips, save, painting order, every screen, and the whole game played by a bot
```

## Files

- `src/hw/`: the machine. `gpu.js`, `gte.js`, `spu.js`, `mdec.js`. No game code.
- `src/lib/`: the drawing library (`gfx.js`) and texture upload (`tex.js`).
- `src/game/`: the game. `sim.js` and `boat.js` hold the rules and draw nothing; `play.js` and `cabin.js` draw it; `game.js` runs the frames.
- `src/main.js`, `src/present.js`: the web page, input, sound output and the television.
- `tools/`: texture packing, offline renderers, tests and measurements.
- `assets-src/`: previews, and the list of source pictures. The pictures themselves (87 MB) are not in the repository. The build does not need them, only `tools/pack-textures.py` and `tools/render/` do.
