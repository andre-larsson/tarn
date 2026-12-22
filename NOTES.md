# Working notes

## What was asked

"Create a fishing game, that looks and feels like it could be run on PS1. See repo ps1-gfx, include PS1 quirks as detailed as possible, including any developer tricks to work around PS1 limitations." Everything else below is a provisional call that can be overruled.

## Provisional calls

- **Own machine instead of three.js.** `ps1-gfx` runs the console's pipeline on a three.js scene. Tricks like palette fog, using the frame as a texture or ordering-table sections need the real video memory and packet lists, so the game has its own software chips. The television shader is ported from `ps1-gfx`.
- **Setting:** the forest lake Grimsjön, Linda, her grandfather's logbook, and Old Berta, a 19.4 kg pike. The names Linda, Grimsjön and Gammelgäddan were chosen on request (first Maj, Svarttjärn and Gamla Berta). Several real lakes are called Grimsjön; this one is invented. Species and seasons are plausible for a Swedish lake; behaviour is simplified for play.
- **The studio is called A403**, on request (first "Kallvatten", which was invented). The year 1998 is invented. No real company's logo or boot screen is imitated.
- **Tank controls by default**, with camera steering in Options.
- **Composite video by default.** It melts the dither the way televisions did.
- **Underwater view by default** when a lure is in the water, since watching a fish follow is the best part. △ changes it.
- **Autosave** on entering the cabin and on every new species, besides saving in the logbook. Not period-correct, but kinder.

## Measurements (22 December 2026, this desktop)

- 1.2 to 2.3 ms per frame in a tight loop in Chrome, 30.0 frames per second. Not tested on a real phone.
- Emulated graphics time 1.5 to 1.7 of 2 vertical blanks on average; about 10% of frames go over and drop to 20 per second.
- 262 KB of 512 KB sound memory, 42 samples.
- Bots that follow the logbook land 68 to 100% of what they hook. A bot that only reels lands 22% of pike and never Berta. Her fight takes 45 to 65 s.

## Holes in the lake bed (22 December 2026)

A playtest showed large pieces of the lake bed missing near the camera. Measured over 348 casts around the lake, 40% of the views had holes. Causes and fixes:

- Near polygons were dropped at the chip's 1.1 m limit. Now they are scaled and clipped (see TRICKS.md).
- `ground()` was up to 1.4 m off the drawn bed in the middle of the lake, so the camera could be under it. Now they match.
- Whole wedges were skipped when the camera looked down. The visibility test now counts the depth of the bed.
- The bots had missed it because they fish in mid-water. The tests now also cast to the bottom, all around the lake.

## Graphics, gameplay and menus (22 December 2026)

A playtest found the figure and the cabin buggy, and the game confusing. `tools/sort.mjs` compares the painted picture with a real depth buffer and counts wrong pixels:

| | Before | After |
|---|---|---|
| Linda, every pose | 8.8% | 1.2%, mostly trousers on trousers |
| Jetty and yard | 3.2% | 0.02% |
| Walking round the cabin | 1.1% | 0.07% |

- Causes: body parts closer together than one sorting slot, and doors and windows lying on the wall. Also, props vanished whole near the camera, and the camera went through Linda when she left the cabin.
- Over the middle of the lake the packet buffer overflowed and polygons were lost. The narrow wedges are now cut less. Slow frames under water went from 19% to 0%.
- Prompts showed only controller symbols, also to keyboard players. They now follow the device used last (Options, Button names).
- Hints are steps: each stays until it is done. The game says why a following fish loses interest, what to try after an empty cast, and which fish to go for next.
- The first fish gives twice the time to strike. After that it is 0.8 s, or 1.25 s with a worm.
- `tools/ui.mjs` draws about 100 screens and measures the text: 115 lines were hard to read (contrast under 4.5), now 6. Those are the title's tagline, the credits and the timing bars.
- The slowest place left is the pike fight in the reeds, where just under half of the frames are late.

## Pictures

32 texture sources were made with the Codex CLI's image tool; the requests are in `assets-src/wanted-images.tsv`. The cabin and the movie are rendered by the pages in `tools/render/`, on the local graphics card. Music and sounds are synthesised in `src/game/sound.js`.

## Open

- Nobody has played it from start to credits yet; only the bots have. A first playthrough should take 30 to 60 minutes (a guess).
- Nobody has listened to the music yet. Levels and tuning were only measured.
- Fight difficulty needs a human's opinion.
