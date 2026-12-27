# Quirks and tricks

What the hardware forces on the game, and what the game does about it. Costs are counted in the emulated chip's clock ticks. One vertical blank is 564,480 ticks, and a frame may take two of them.

The numbers for the machine come from the public hardware documentation written by the emulator community, and from memory of it. They were not compared against a real console, so treat exact timings as approximate.

## The hardware's quirks

| Quirk | What you see | Where |
|---|---|---|
| Corners are whole pixels | Everything trembles when the camera moves | `gte.js` `point` |
| The perspective divide uses a small table and one correction step | Results are slightly off, always the same way | `gte.js` |
| Rotation matrices have 12 fraction bits | Slow turns move in tiny steps | `gte.js` `rotMatrix` |
| Points closer than half the projection distance overflow: 1.1 m here, more when zoomed in | Polygons next to the camera vanish whole; the chips cannot clip | `gte.js` `near` |
| The graphics chip refuses polygons wider than 1023 or taller than 511 pixels | Large pieces under the lens vanish | `gpu.js` `_tri` |
| Textures are mapped in screen space, triangle by triangle | Boards and paths bend along the diagonal of each quad | `gpu.js` `_tri` |
| No depth buffer | The CPU sorts whole polygons by average depth; some pop | `gfx.js` `add` |
| Same depth bucket: last in is drawn first | Order inside a bucket is reversed | `gfx.js` `add` |
| 15-bit colour with a fixed 4 × 4 dither | Cross-hatched gradients | `gpu.js` |
| Sprites are never dithered and never scaled | Text is clean; scaled pictures must be polygons | `gpu.js` `_rect` |
| Four blend modes, nothing else | See-through means average, add, subtract or add a quarter | `gpu.js` `blend` |
| Colour 0 is transparent, and bit 15 chooses blending per texel | One texture can be part solid and part glass | `gpu.js` |
| 4-bit textures with 16-colour palettes, in 256 × 256 pages | Few colours per surface | `tex.js`, `pack-textures.py` |
| Packets are at most 15 words and live in main memory | A full buffer means lost polygons | `gfx.js` `room` |
| Sound is 4-bit ADPCM in 512 KB | Muffled, slightly crunchy samples at 8 to 22 kHz | `spu.js`, `sound.js` |
| Notes are resampled with a soft four-point filter | High notes lose their edge | `spu.js` |
| The reverb unit runs at half rate in sound memory | The hall is dark, and it costs memory | `spu.js` `_reverb` |
| Movies are 8 × 8 blocks, decoded in 16-pixel strips | Blocky water, smeared colour | `mdec.js` |
| The movie runs in 24-bit mode, which overwrites the textures | Textures are uploaded again afterwards, with the screen switched off, or they would show as static | `movie.js`, `game.js` `reload` |
| When a frame is late, the game slows down | About 10% of frames in a full run take three blanks | `game.js` `frame` |
| 50 Hz televisions | Black bars, and everything 17% slower, music too | Options, Region |
| A memory card has 15 blocks of 8 KB with XOR checksums | Each save takes one block, so a card holds fifteen, with an animated icon and a full-width title. Load game shows the blocks as a grid | `memcard.js` |

## The developers' tricks

Those marked **W** have a switch in the Graphics workshop.

### Making a lake without a depth buffer

- **Fixed painting order (W).** The ordering table is cut into sections: sky, lake bed, mirror image, water, land, lens effects, gauges. A section is always painted after the one before it, whatever the depths say.
- **A mirror world (W).** Trees, reeds, the shore and the boat are drawn a second time, upside down. The water goes on top. A tree is only mirrored if the line from the lens to its reflection meets water, not land.
- **Bed on top of the mirror.** The lake bed is *added* over the reflected sky with a second palette. Its corner colours fade to black with distance, so the water is clear at your feet and a mirror further out, without a seam.
- **Cut at the waterline.** The lake is painted before everything that floats in it, and there is no depth buffer to hide what is under the surface. So the boat's sides end where the water begins, and higher up as it fills. An oar is cut in two there: the wet part is tinted green and painted before the ripples. When the boat sinks, all of it moves to that layer, and of Linda only the pieces above the surface are drawn.
- **Ripples that follow the lens.** They are a sheet of 2 × 4 m cells round the camera, on a grid that stays where it is. As part of the ground's rings they were stretched in the middle of the lake, where all the wedges meet. The land is painted afterwards and hides what lies outside the shore.
- **No black on black.** Where the lake bed is too deep to be seen it would add nothing to the picture, but take as long to fill, so those polygons are left out.
- **Palette cycling (W).** The shimmer on the water is 16 colours taking turns.
- **A sorting table per figure.** The main table has a slot per 12 cm, too coarse for hair on a head. Linda gets a table of her own with a slot per 8 mm, which is then hung into the main one as a single piece (`gfx.js` `openTable`). What she holds goes into it too.
- **Walls with real openings.** The walls of the house are cut into a grid, and the door and windows are cells of it. A door painted on top of a wall would be at the same depth, and flicker.
- **Nothing hidden under anything.** The logs of the wood pile have no top, because its roof covers them, and the ends of the planks inside the jetty and the bridges are left out. A hidden face costs time and shows through as soon as the sorting picks it (`world.js` `box`, `skip`). Long sides are cut into lengths of about 60 cm, so that a person beside them is sorted against the nearest length and not against the average of the whole side (`cut`).
- **A forest that is a wall.** Behind the first rows of trees stands a picture of dense forest on upright polygons, one per wedge of the shore. The ground behind it is never drawn, so the forest costs less than the open field it replaced. The same picture, shrunk and fogged, is the horizon.
- **Trees in two pieces.** A tree picture is mostly air beside its trunk, and the chip has to step through every empty pixel. The packer finds the best row to cut at, and the crown and the trunk are drawn as two pictures, each as narrow as it can be.
- **The horizon in pieces.** Only the nearest 90 metres are real. Behind them stand 32 flat pieces round the compass: forest, plain colour for the sea in the east, and Stenshuvud as one small picture.
- **Sea without a sea.** The river, the outlet and the sea are ordinary ground polygons without texture. They take their colour from the sky once per frame, turned towards green. The surf is three strips that slide up the beach and fade.
- **Land in rings.** The ground mesh follows the shoreline, so no polygon crosses the water's edge and sorting cannot go wrong there.

### Hiding what textures and polygons do

- **Cutting up near polygons (W).** Close polygons become 2 × 2 to 8 × 8 pieces. Textures bend less, and there is less to clip at the near limit. The pieces follow the same fold as the whole polygon. The narrow wedges in the middle of the lake stop at 4 × 4, or they would fill the packet buffer.
- **Near pieces at four times the size (W).** The near limit counts units, not metres. Close polygons go through a matrix that is four times larger. The perspective cancels out, and the limit moves from 1.1 m to 0.27 m.
- **Clipping on the CPU (W, same switch).** Pieces that still cross the limit, or are too large for the graphics chip, are trimmed before the divide. Pieces outside the picture are thrown away first, so only a few need it.
- **A lens that keeps its distance.** The underwater camera checks the bed around it on every frame, so a slope cannot come through the picture.
- **An underlay for cracks (W).** Pieces of different sizes leave gaps where they meet. A plain polygon in the average colour goes underneath.
- **A backdrop in the right colour.** Below the horizon, the sky already has the water's colour. Where a near polygon is lost, that is what shows.
- **Reeds step aside.** While she fishes, reeds between the camera and the lure are skipped, and so is every other one close by.

### Distance

- **Fog in the palettes (W).** A textured polygon can be darkened but not faded to a colour. Every world palette is stored 16 times, ever closer to the fog. Far polygons point at a later copy.
- **Daylight in the palettes.** The same 640 palettes carry the time of day. One of the 16 steps is recomputed per frame.
- **Plain colour far away (W).** Beyond 40 m the ground drops its texture for its average colour. The lake bed does so where the murk hides the texture.
- **Flat trees.** Trees, reeds and weeds are single pictures that face the camera.
- **The moon in rows.** A sprite can only be cut into rectangles, so the lit part of the moon is up to 13 sprites, each two pixels high and as wide as the light is there (`scene.js`, `drawMoon`).

### Using the screen as a texture

- **Under water (W).** The finished frame is copied back over itself in strips, each shifted a little.
- **The pause menu.** The last frame is copied to the corner of video memory that holds the cabin's backgrounds indoors, and drawn as one dark picture. Black in a texture is colour 0, which means "transparent", so the screen is cleared to black first. Without that, the text from before the pause shows through in dark places.

### Figures

- **Rigid pieces.** Linda is a stack of 14 parts with no skin. Elbows and knees overlap.
- **Poses at 15 per second**, half the frame rate.
- **Netting without an underlay.** The eel trap is seen through its own holes, so the plain polygon that hides cracks elsewhere is left out for it (`open` in `world.js`).
- **Fish without bones.** The CPU bends the corners with a sine wave before the geometry unit sees them.
- **Three lights, one flash.** The trophy photo swaps the sun for a light at the camera.
- **No hidden sides.** Faces that can never be seen, such as the head inside the hat, are left out. That is faster, and they cannot show through.
- **Untextured clothes.** Most of Linda is plain shaded polygons, which are faster and save video memory.

### Inside the house

- **Painted rooms.** Two still pictures with 256 colours each, path-traced offline (`tools/render/cabin.html`).
- **Furniture in front of her.** Parts of the picture are drawn again over Linda, at the depth of the furniture (`cabin.js` `draw`).
- **A living picture.** The fire and the window are 24 palette entries. The window follows the time of day.
- **A movie with words under it.** The intro goes past the graphics chip in 24-bit colour, where nothing can be drawn over it. The story film and the clips of the feast are decoded in 15 bits to the corner of video memory that holds the rooms, and drawn as a texture, so the text and the fades are ordinary packets (`story.js`, `feast.js`, `short` in `mdec.js`, `direct` in `gfx.js`). The decoder sets the top bit of every pixel, or black would be transparent.
- **Clips that never end.** The player reads at their own pace, so every clip ends in a loop whose last frame leads into its first. The room, the camera and the light are the same in the three clips where the photograph falls, so they join without a fade.
- **Played backwards.** The movies have no frames that depend on others. Over the food the camera glides one way, and the way back is the same frames in reverse, for no data at all.
- **Doors that load.** The next room is uploaded while the door swings open.
- **Steering through a cut.** With camera steering, a held direction keeps its meaning when the camera changes.

### Time and memory

- **The logo is a loading screen.** One sound sample is packed per frame while the spoon turns.
- **Zoom is one register**: the distance to the projection plane.
- **Fades subtract.** A full-screen tile subtracts the same amount from every pixel.
- **One font, two palettes.** The second leaves out the shadow, for ink on paper.
- **Plates that subtract.** The dark strips behind the text take light away from the picture in one pass, so white letters are readable against a bright sky.
- **Safe area.** Gauges stay 16 pixels from the edge, where televisions hid the picture.
- **Music in two layers.** The fight tune adds instruments when the fish is strong. The driver ticks once per vertical blank, so it slows down at 50 Hz.

## Where it cheats

- The CPU's time is an estimate: a cost per polygon, vertex and packet, not an emulated processor.
- Graphics time ignores memory page breaks and texture cache misses, which cost real games a lot.
- The disc is not emulated: the story film and the clips of the feast lie in memory, 14 MB each, where a console would have read them as they played. The movies' Huffman stage is replaced by the browser's own inflate.
- Sound samples are synthesised in full quality and then packed, as a studio would have done.
- The page can show the picture sharp, as composite video, or on a tube. That part is a modern shader, ported from `ps1-gfx`.
