# Working notes

## What was asked

"Create a fishing game, that looks and feels like it could be run on PS1. See repo ps1-gfx, include PS1 quirks as detailed as possible, including any developer tricks to work around PS1 limitations." Everything else below is a provisional call that can be overruled.

## Provisional calls

- **Own machine instead of three.js.** `ps1-gfx` runs the console's pipeline on a three.js scene. Tricks like palette fog, using the frame as a texture or ordering-table sections need the real video memory and packet lists, so the game has its own software chips. The television shader is ported from `ps1-gfx`.
- **Setting:** a small invented lake by the village of Yngsjö in Skåne, September 1998, with Linda, her grandfather's logbook, and Old Berta, a 19.4 kg pike. The lake has no name in the game. It was called Yngsjön at first, which the user corrected on 23 December: Yngsjö is the village. (The county board does use Yngsjön, for a shallow lake further inland that is now mostly reeds, in the reserve Pulken-Yngsjön. It is not the lake in the game.) Gropahålet is the real place where the river runs out to the sea, after a ditch dug there burst open in a flood (Swedish Wikipedia gives both 1775 and 1785). Today it is a nature reserve for its dunes with pines. The game's lake is far smaller than the area and its shape is invented. The names Linda and Gammelgäddan were chosen on request (first Maj and Gamla Berta). The lake was first an invented forest lake, called Svarttjärn and then Grimsjön.
- **The look follows pictures of the place** given with the second request: a broad pale beach, a narrow belt of marram, then dense pine forest that begins at once, thin olive-brown grass on sand with needles and cones, and muted colours. The first try had fields and pollarded willows, which belong further inland. The pictures were used to look at only; nothing in the game is copied from them.
- **Liberties with the place:** Stenshuvud is about 24 km down the coast and would be a pixel or two high, so it is drawn several times too large. The dunes have a real gap at Gropahålet, but the lake, the river and the sea did not meet like this. Pike, perch, zander and sea trout live in the lower Helge å; roach, bream and tench are assumed.
- **Hours follow September:** sunrise about 6:30, sunset a little after 19. The fish keep the same habits as in the first version, moved to the new dawn and dusk.
- **The eel trap** (`src/game/night.js`) is optional and open from the first day. It is set at Gropahålet, needs a night, and is lifted after 05:00. Nothing is random: a night brings eels if it rains or if there is little moonlight (one when it is only just dark enough, two in the dark, three in the dark and the rain), and a trap left out for several nights counts the best of them. One trap that catches more was chosen over several traps, which would only have meant more walking. The moon follows September 1998, with day 1 on the 10th, so the first night is too bright, the second has rain, and nights 6 to 12 are dark. Rain now also falls on every third night.
- **The eel is not one of the eight.** It has a loose page in the logbook and does not count towards Old Berta. She can keep it or let it go, on the catch screen or later at the keep box by the jetty (decided on request). `sim.eel` counts both, `box` and `free`, so that the coming feast can tell them apart. In 1998 eel fishing was allowed; the general ban came in 2007. Grandfather's falling numbers (40, 22, 6, 1) are invented but follow the real decline.
- **Lifting the trap is a game of its own** (`src/game/eel.js`, asked for after the game had been finished once, 23 December; before, it was 2.4 s of holding ✕). Three parts, each on one button, with words that say what to do: the rope (hold ✕, let go when it shakes, press again when it goes slack), the eel in her hands (keep the grip in the green), and the eel on the ground if she drops it (the rings of the strike, ✕ or ○). A mistake costs time and never an eel: one that reaches the water swims back into the trap and is more tired. That is on purpose, as a new chance would be a night away. Simulated readers need 11 to 15 s for one eel and 16 to 29 s for three; holding ✕ and nothing else takes a minute for one.
- **The ålagille ends the game** (`src/game/feast.js`), on request. After Old Berta comes a morning with a note under the door, and the feast starts when the player lays the table, so there is time to set the trap first. Sources agree on at least four dishes of eel; Slow Food's menu begins with smoked eel and ends with soup, and lists jellied eel, eel on straw, fried and "luad" eel in between. Another source calls the soup obligatory. So the soup now has a pot and a page. Recipes for fried eel do give it lemon wedges and creamed potatoes, so that lemon stays; the lemon beside the smoked eel had no source and is gone. One eel is cut in four, two or more make six dishes, and up to six are served.
- **Who brought what** (asked for): the fish from the lake were all let go, so they cannot be on the table. Britt sells the sill from the barrel in Åhus and smoked the flounder, each neighbour has a sill of their own, and Linda brings the potatoes. Names and stories are invented.
- **Grandfather at the feast** (the user's idea, instead of a place laid for him): his photograph falls off the wall, everybody turns round to look, and when they turn back the bottle of his favourite snaps is empty, with the cork still in. It is malört, which is what is drunk at an ålagille. The same close-up is shown full before and empty after. The talk before it has five versions: eels served, left in the box, let go, or none. None is the right one.
- **Pictures of the feast** are generated (Codex), with the painted room and Grandfather's photograph as references. The neighbours are invented. The falling photograph is cut out of the picture in video memory. The music is my own waltz, checked for level and tuning but not by ear.
- **The map has a button of its own** (asked for): Select, or M. L2 and R2 are still free.
- **The studio is called A403**, on request (first "Kallvatten", which was invented). The start and the title give the address and the real year, 2026, on request; the story is set in 1998. No real company's logo or boot screen is imitated.
- **Tank controls by default**, with camera steering in Options.
- **Composite video by default.** It melts the dither the way televisions did.
- **Underwater view by default** when a lure is in the water, since watching a fish follow is the best part. △ changes it.
- **Autosave** on entering the house and on every new species, besides saving in the logbook. Not period-correct, but kinder.

## Measurements (22 December 2026, this desktop)

- 1.2 to 2.3 ms per frame in a tight loop in Chrome, 30.0 frames per second. Not tested on a real phone.
- Emulated graphics time 1.5 to 1.7 of 2 vertical blanks on average; about 10% of frames go over and drop to 20 per second.
- 262 KB of 512 KB sound memory, 42 samples.
- **Hooking was too finicky** (playtest, 23 December). A follower's bar was green for any gain at all, so it could fill three times slower than it looked; now green is fast, amber is slow and says what would be better, and red falls only after a second. Pace and depth limits are wider, the strike lasts 1.7 s with a lure and 2 s with a worm (was 0.8 and 1.25), and a new press on the reel also strikes. A simulated player who needs a second to react hooks 93 to 100% of casts (was 44 to 73%). The fights did not change.
- **The meters were not explained** (playtest, 23 December). The pace meter seemed to stop at three of five: ✕ alone is three, and R1 did nothing without ✕ although the prompt called it "Fast". In the fight each bar has a word beside it (Strong, Tiring, Tired; Slack, Good, Tight, Too tight), and a mark shows how tired a fish must be for the net. The hint about the line was on the screen for about 1 s at a time, because it changed whenever the fish did, and it lay under "Lower the rod" in half of the simulated fights. Now there are three lessons of about 5 s each. The rules of the fight did not change, and the bots land exactly as many fish as before.
- **One button to reel, and faster** (asked for after a playtest, 23 December). ✕ held is 1.4 m/s, tapped is about half, and L1 and R1 only change the lure. The fish judges the average pace over about half a second, so that any speed of tapping works. Holding suits every fish but the zander, and the message by the bar says when to tap. Before, half of every fight was hauling in a fish that had given up, at 1 m/s. A tired fish now comes in two to three times as fast: that part went from 4 to 10 s down to 1.5 to 4 s, and for Berta from 20 to 7 s. Fish also find the lure sooner, because it is in the water for a shorter time. Holding ✕ until the lure is back no longer starts the next cast.
- **The box by the bar says what to do** (playtest, 23 December). With float and worm it said "It likes that" about 90% of the time, when all there is to do is wait, and it disappeared while the fish nibbled. Now it goes from "Wait for a fish" to "A fish is near, wait" to "Nibbling, wait", and the strike sign follows. With a lure it says "Good, keep going", or what to change and how. In the fight the reel eases off over the last metres, to 70% at her feet (asked for).
- **Asked for on 23 December:** □ cancels a cast at any time before the bite, and costs nothing. The prompt is in the top right corner, because the bottom row is full. On the bench time runs 40 times as fast (was 26), so an hour takes 1.1 s.
- **Less waiting** (playtest, 23 December). Whoever followed the advice had nothing to catch for 5 to 10 hours of a game, because tench and trout only bit in the morning and roach was suggested before them. Now tench and trout also bite in the evening, trout a little all day, bream from 13:00 and zander from 16:00. The advice starts with the perch and then takes the fish that will stop biting soonest. At 1.5 to 2 hours a page nothing is waited for longer than an hour or so in all. The plate and the map show everything that bites now, not only one fish. The tench only counted within 15 m of the shore, but a full cast lands at 25 m, so good casts missed it: 27 of 80 casts before, 59 to 73 now. Worse, a perfect cast from the south shore landed just past the middle of the lake, which counted as the north shore: no bream at all in 80 casts. In open water the shore she stands on now counts too.
- **Perch instead of trout** (playtest, 23 December). Perch live all along the shore, so at the river mouth an ordinary player got 83 perch in 300 casts and the trout in 53%. Now there are few perch by the river, fish that are in the book already keep back where a missing one can bite, and the shore she stands on counts until the lure is near another one. With the other pages filled an ordinary player now gets the right fish on 85 to 96% of casts at every place (was 53 to 91%). The river and the outlet are only a film of water without a bed, so nobody can fish there; the game now says so, where it said "dry ground" before.
- **Fish keep to the water** (playtest, 23 December). In a fight only the line's length was limited, to 2.9 m from her, and that is dry land from most places: 80% of the fish were netted on the shore, up to 2.7 m under it. Now one rule, `room()`, says how deep a body can be at a place, and swimming, biting and fighting all use it. A fish stops where the water no longer carries it, slides along the edge towards her, and is netted there; she lifts it over the shore. Casting needs water within about 6 m, so that it is never a long way.
- **The strike is a matter of timing** (asked for, 23 December). A ring closes on a gold one with the fish in it, and three rising notes lead up to the moment. The gold is as wide as the perfect strike is long, 0.1 s either way. Perfect stuns the fish and holds best, 0.3 s is good, and anything else still hooks, only looser, so it costs nothing to be bad at it. The first 0.2 s do not count, because that press was meant for the lure.
- **Reeling is seen and heard** (asked for, 23 December). The camera had only the back of her head, and the sound was so soft that the measured level did not change. Now the camera stands to her left, she turns a handle that is a good deal too large, and a small reel on the screen does the same, also under water. The ratchet is a loop whose pitch follows the hand. The line's own sound used to start with every fish and never stop; that hid everything else.
- **△ on foot goes through the fish that can be caught** (asked for; the screen calls them active quests), also on the map: where, with what, and from when until when. Those that bite now come first. The choice stays until that fish is caught, and after the last one the game suggests again. With a full book all of them are there.
- **Benches between the places to fish** instead of one by the house: four at first, six since the lake grew. She now sits on the bench and looks over the lake (before, she sat on nothing beside it), and gets up by herself when a missing fish begins to bite.
- **The lake is 1.5 times as wide, and the boat rows** (the user's idea, agreed on 23 December). "Deep water" for the zander could not be found, because every spot of the old lake was within an ordinary cast of some shore. Now it is 75 to 113 m across, the middle is 37 m from land, and the zander is there: an ordinary cast from land (26 m) never reaches it, a perfect one with the jig (36 m) just does. Near the shore the depths are as before.
- **The boat** (`src/game/boat.js`): she gets in at the jetty, rows at 3 m/s, or 4.2 with □ (the middle is 12 to 16 s from the jetty), and stops anywhere to fish exactly as on land. The boat cannot run aground or get stuck, and she can step out wherever there is a bank, but not on top of the eel trap or a bench, where the button means something else. It waits where she left it. It is not in the save: every morning it lies by the jetty again, so that nobody has to fetch it. It leaks (next note).
- **Straight across** (asked for): one button, R2 or F, beside the boat or in it. From the jetty it goes to Gropahålet, from anywhere else home to the jetty. There is a loading screen and no rowing to see, and the clock moves on as if she had rowed at 3 m/s, about half an hour. For a few hours there was a menu with four places and a tape running fast instead; one choice without a menu was what the player wanted. Rowing out by hand is still the only way to the middle.
- **The boat sinks** if she stays out for too long (asked for, 23 December; at first the leak was only for show). It fills in two and a half minutes (five at first, which was too long): out, three whole casts with a fast lure and home again, or two shorter ones with the slow jig. A bar shows it, with warnings at 50% and 80%. The last one leaves 30 seconds, and rowing to land from the middle takes up to 15. The water stops rising while a fish is on the line, so nobody loses one that way. Going ashore anywhere tips the water out. If it goes down, she swims ashore and the boat is back at the jetty; nothing is lost but the way out. There is still nothing to bail.
- **She sits with her back to the bow**, as one does, so the player sees her face while rowing. Her hands follow the oars, and the oars follow the same stroke that moves the boat.
- **Her knees bent backwards** in every pose, walking and on the bench too: one sign in `actor.js`. Found when she sat down in the boat.
- **Black specks in the water near the shore** were the clear-water layer without its palette. The palette for ink on paper had been given the same place in video memory. A test now checks that every palette has its own.
- Bots that follow the logbook land 89 to 100% of what they hook. A bot that only reels lands 29% of pike and never Berta. Her fight takes 27 to 38 s.

## Holes in the lake bed (22 December 2026)

A playtest showed large pieces of the lake bed missing near the camera. Measured over 348 casts around the lake, 40% of the views had holes. Causes and fixes:

- Near polygons were dropped at the chip's 1.1 m limit. Now they are scaled and clipped (see TRICKS.md).
- `ground()` was up to 1.4 m off the drawn bed in the middle of the lake, so the camera could be under it. Now they match.
- Whole wedges were skipped when the camera looked down. The visibility test now counts the depth of the bed.
- The bots had missed it because they fish in mid-water. The tests now also cast to the bottom, all around the lake.
- **Gaps on land** (playtest, 23 December): a piece of forest floor was missing behind the clearing. The ground stopped at 19 m from the shore wherever the wall of forest stood, also where the wall curves out to 25 m round the clearing. It now goes on until all of it is behind the wall. The check had only looked from where one fishes. It now also stands everywhere she can walk, 581 places and eight directions, and found a second fault: on the beach by the sea, facing away from the lake, all ground vanished, because slices were chosen by points up to 30 m from the lake and she can be 40 m out.
- **Sparks at her feet**: ground that reaches behind the camera had no plain underlay, so its edges could show a dotted line of sky. It gets one now, clipped, for 0.025 of a blank a frame.
- **The face** (same playtest: too long and large): the picture is cropped from the brows to the lips and covered the whole head. The packer now sets it into a piece of plain skin, 54 x 46 of 64 x 64, so that there is a forehead and a chin, and the head is 6% shorter.

## Graphics, gameplay and menus (22 December 2026)

A playtest found the figure and the cabin buggy, and the game confusing. `tools/sort.mjs` compares the painted picture with a real depth buffer and counts wrong pixels:

| | Before | After |
|---|---|---|
| Linda, every pose | 8.8% | 1.2%, mostly trousers on trousers |
| Jetty and yard | 3.2% | 0.02% |
| Walking round the cabin | 1.1% | 0.07% |

- Causes: body parts closer together than one sorting slot, and doors and windows lying on the wall. Also, props vanished whole near the camera, and the camera went through Linda when she left the cabin.
- **The wood pile** (playtest, 23 December): its top flickered between logs and roof, and its edge cut through Linda's head. The check above had missed it, because it gave each object one colour; it now tells surfaces apart and also walks round every object. Views of objects painted wrong: 0.64% before, 0.19% after. Nothing but the house and the trees was solid either, so she could stand in the pile. The footprints in `world.js` `SOLIDS` now stop her at the pile, the bench, the lamp, stones and the drying trap.
- Over the middle of the lake the packet buffer overflowed and polygons were lost. The narrow wedges are now cut less. Slow frames under water went from 19% to 0%.
- Prompts showed only controller symbols, also to keyboard players. They now follow the device used last (Options, Button names).
- Hints are steps: each stays until it is done. The game says why a following fish loses interest, what to try after an empty cast, and which fish to go for next.
- The first fish gives half as much time again to strike. After that it is 1.7 s, or 2 s with a worm.
- `tools/ui.mjs` draws about 100 screens and measures the text: 115 lines were hard to read (contrast under 4.5), now 6. Those are the title's tagline, the credits and the timing bars.
- The slowest place left is the pike fight in the reeds, where just under half of the frames are late.

## Pictures

32 texture sources were made with the Codex CLI's image tool; the requests are in `assets-src/wanted-images.tsv`. The cabin and the movie are rendered by the pages in `tools/render/`, on the local graphics card. Music and sounds are synthesised in `src/game/sound.js`.

## Open

- Nobody has played it from start to credits yet; only the bots have. A first playthrough should take 30 to 60 minutes (a guess).
- Nobody has listened to the music yet. Levels and tuning were only measured.
- Fight difficulty needs a human's opinion.

## The move to Yngsjö

The forest lake became a lake at Yngsjö on request. Drawing time over the whole shore in eight directions, in vertical blanks (a frame may take two):

| Hour | Forest lake (`main`), slow views | Yngsjö, slow views |
|---|---|---|
| 7 | 15.5% | 0.2% |
| 13 | 24.9% | 2.7% |
| 19 | 21.8% | 1.9% |

The forest lake was measured in 1248 views up to 7 m from the shore, the lake at Yngsjö in 1568 views that also cover the dunes and the beach. The savings are the wall of forest instead of rows of trees, trees cut in two pieces, reflections that would fall on land, and fewer reeds close to the camera. The slowest views left are across the whole lake from the dune in the south-east, and past the corner of the house.

- The old stream was a ford. The river and Gropahålet are open water, so each has a plank bridge, and Linda can no longer walk there. On both sides of Gropahålet she can cross the dunes and walk down to the sea.
- Found on the way, and also in the first version: when one fish turned away from the lure and another began to follow, the interest gauge could ask for a reason that did not exist yet, and the page reported an error. About 1% of simulated casts, all with the worm.
