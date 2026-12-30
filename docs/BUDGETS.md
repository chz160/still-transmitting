# Budgets

`docs/budgets.json` holds the limits that CI enforces. This page explains them. Change a limit only with a reason in `DECISIONS.md`.

| Budget | Limit | Checked by |
|---|---|---|
| First load, compressed | 8 MB hard limit from the prompt; 1.5 MB working limit | `npm run budgets` |
| Draw calls per frame | 180 | `tests/e2e/budgets.spec.ts`, heaviest scene |
| Triangles per frame, shadows included | 350,000 | `tests/e2e/budgets.spec.ts`, heaviest scene |
| Texture memory | 72 MB | `tests/e2e/budgets.spec.ts`, every quality level |
| Sim time per tick | 4 ms mean, 12 ms p99 on CI | `tests/sim/budget.test.ts`, wandering, a full raid, a raid on a base among animals on both maps, real raids at night on the island, and nights with four and seven Kept who shun the fires |
| Finding out who can be seen | 2.2 yards a tick in the wood of the test map, 2.05 at a base, 4.8 in the Pinewood; 0.4 ms mean, 1.2 ms p99 | `tests/sim/budget-sight.test.ts`, a raid of seven, in the Pinewood also 14 animals |
| Garbage of a search for a way | 100 KB in the mean | `tests/sim/budget.test.ts`, the same nights |
| Save size | 400 KB JSON | `tests/sim/budget.test.ts` on both maps, everything changed, seen and found |
| Time that a save takes out of a frame | 5 ms median on CI | `tests/sim/budget.test.ts`, a base of 60 and a raid of 7, on both maps |
| Making the island's map | 800 ms on CI, once at the start | `tests/unit/island.test.ts` |
| Memory for sounds | 16 MB, now 13.3 | `tests/e2e/listen.spec.ts`, all sounds and surroundings at once |
| Sounds at once | 14 effects, 12 notes, 3 or 4 nodes each | `tests/unit/sound.test.ts`, a minute with three sounds a frame, after which no node may be left |
| Building one piece of ground | 16 ms on CI | `tests/unit/island.test.ts`, slowest of all pieces; `tests/e2e/island.spec.ts` allows twice that for the whole frame |

**Heaviest scene.** The test looks from every second tile of the map in all four directions at the highest quality, keeps the view with the
most triangles, and adds a base of sixty pieces, a raid of seven, all animals of the region (or 14, where it has none), a fight, three falling trees, loot, arrows, decoys, a ruin of 25 pieces, what is left of twelve dead (remains, bags, journals, grave markers) and a full set of particles. New content that can be on
screen in numbers (structures, creatures) must be added to that scene.

**The island** is looked over in the same way, region by region, from every fifth tile, also in `tests/e2e/budgets.spec.ts`. Measured with a base of sixty pieces, a ruin of 25,
more footprints, flags and lids than there usually are, a raid, the animals and heavy rain in the heaviest view:

| Region | Triangles | Draw calls |
|---|---|---|
| Wreck Coast | 196,000 | 173 |
| Pinewood | 228,000 | 158 |
| Drowned Fen | 181,000 | 163 |
| Pale Orchard | 204,000 | 166 |
| Cinder Ridge | 188,000 | 162 |

The heaviest scene on the test map has 229,000 triangles and 177 draw calls, which leaves 3 calls. **Triangles are not short, draw calls are: whatever comes next that can stand at a camp in numbers has to share a call with something.**
That scene has the survivor who costs the most with all gear on, five decoys that rattle, a ruin, and what is left of the twelve who are remembered, all at one camp. Everything of ruins and of the dead is put together into the one mesh that damaged pieces
had already (`StructuresView.worn`): one draw call and one shadow, however many ruins are in the picture. It is only made anew when one of them changes: 3 ms for 25 pieces and 12 ms for 125 on the test machine, busy with other work.
Ruined pieces and what lies among them are in the queue of models like everything else (`models/queue.ts`).
Crabs and hares cast no shadow, because each shadow is one more draw call.

**The scenes** (#134) have stages of their own, and nothing of the island is drawn with them. The most that any moment of the opening takes is 105 draw calls and 119,000 triangles, shadows included, and 8.1 MB of textures at the lowest pixel density (`tests/e2e/scenes.spec.ts`).
Waking up is the game's own picture at the landing with a dozen draw calls more, on an empty beach.
Being taken alive (#135) takes at most 29 draw calls and 23,000 triangles (`tests/e2e/taken.spec.ts`).
The scene before the first raid (#137) takes at most 45 draw calls and 114,000 triangles (`tests/e2e/raid-scene.spec.ts`).
The last room (#33) takes at most 63 draw calls and 86,000 triangles in a whole fight with all of its marks, and 55 draw calls and 76,000 triangles in either entrance (`tests/e2e/warden.spec.ts`).

`tests/e2e/island.spec.ts` runs once around the island at 30 frames a second: no frame builds more than one piece of ground, and none is missing in
the middle, at the sides or in the corners of the picture. A search for a way looks at 4,000 tiles
at most, however far the goal is. The save is 93 KB with all 1,700 things on the map changed,
of which the map page takes under 1 KB, and 206 KB with 200 loose items, 60 pieces, a raid that knocks and steals, every footprint, flag and lid there can be, and all animals as well.
Writing it out takes 1.2 to 1.4 ms in the middle on this kind of computer. The first save after the page is opened also takes the fingerprint of the map: 4 to 11 ms there, once, at the tap that starts the game.
A night slept on the island is one tick of 15 to 40 ms there, with a raid and everything grown back at once, and the picture is black by then.

**Rain** is one draw call and 1,800 triangles, and nothing at all while it is dry. Its streaks cover about 2% of the picture by day and 0.5% at night, which `tests/e2e/draw-order.spec.ts` sees as 1.19 pixels worked out for each one shown
instead of 1.17. Fog and the drops on the ground have no pass of their own: they are a few more sums in shaders that run anyway. What they cost a phone has not been measured, because no phone has shown them yet.

**The ring near the blind** is one draw call and 192 triangles, and nothing at all while none of them is within earshot. The heaviest scenes have none, because Hollows stay in caves. There, beside the first Hollow of each cave, the picture
takes 23 (Tidewell), 20 (Rootcellar), 28 (Sump) and 25 draw calls (Choir) with the ring, and 82,000 triangles at most (`tests/e2e/earshot.spec.ts`).

**Sight and cover.** In the thickest part of the Pinewood it takes 0.14 ms a tick on the test machine to find out who of a raid and of 14 animals can be seen, and 0.06 ms in the wood of the
test map or behind the walls of a base, without animals. `tests/sim/budget-sight.test.ts` allows 0.4 ms as it would be on the test machine, and 1.4 times what it takes now, counted in yards: see below. Whether somebody is covered from the camera is asked only when something is heard, and takes 0.04 ms there and up to 0.03 ms beside a
landmark. The blocks of all landmarks are kept for that, 0.8 MB.

**Animals.** A raid on a base of 64 pieces with 14 animals close by, ten of them running at a time, takes 0.12 to 0.20 ms a tick on the test machine, and 1.1 ms in the slowest hundredth. The other 32 of
the island stand still, at next to nothing.

**A wall that stands or breaks** changes which patches of ground hang together, and all 43,000 tiles are numbered anew in the next tick that asks. That takes
0.7 to 1 ms on the test machine (2.3 ms before it was made for a map of this size; the very first time, about 1 ms, is spent while loading). In a raid on a base of 64 pieces in the
Pinewood the longest tick took 1.7 ms with the walls shut, 2.2 ms broken open, and 3.1 ms with a wall coming and going three times a second (`tests/sim/budget.test.ts`).

**A real raid at night**, seven Kept against a base with six fires, 14 animals around it and somebody who fights or runs, takes 0.07 to 0.09 ms a tick in the mean on the test machine and 0.5 to 0.9 ms at
the 99th percentile. The longest tick took 3.0 ms. It draws at most 109 calls and 101,000 triangles, in heavy rain too, from the player's place, with all 14 animals in the picture (`tests/e2e/attention.spec.ts`).

**A night with fires.** Kept who are not on a raid go round firelight, so each search asks for every tile whether it is lit, and a whole group may search in the same tick. Four and seven of them
around a base with three fires take 0.13 and 0.17 ms a tick in the mean on the test machine. The longest tick takes 3.7 and 7.6 ms (7.5 and 15.6 ms before the fires were worked out once for each search). A search leaves
about 50 KB of garbage in the mean (380 to 510 KB before). How busy the machine is hardly changes the garbage, so it has the closer limit: whatever is made anew for every tile shows there first.

**The two times** are the shortest of several tries on the test machine, and the limits leave a few times that, because CI is slow and busy. They catch
something that got much slower. They say nothing about a phone.

**How often a pixel is worked out.** Whatever is drawn first and covered later was work for nothing, so the ground is drawn last of all solid things (#85). In the heaviest view of each region, from all four
sides, at dusk, by day and at night, at the highest quality, without antialiasing:

| Region | Before | After | Fewer | With a raid, before | After | Fewer |
|---|---|---|---|---|---|---|
| Wreck Coast | 1.31 to 1.56 | 1.08 to 1.19 | 17 to 23% | 1.74 to 1.88 | 1.35 to 1.40 | 21 to 26% |
| Pinewood | 1.87 to 2.02 | 1.30 to 1.37 | 31 to 33% | 2.17 to 2.32 | 1.51 to 1.64 | 29 to 33% |
| Drowned Fen | 1.38 to 1.53 | 1.14 to 1.19 | 17 to 23% | 1.67 to 1.93 | 1.32 to 1.45 | 21 to 25% |
| Pale Orchard | 1.54 to 1.73 | 1.15 to 1.28 | 25 to 26% | 1.89 to 2.12 | 1.36 to 1.55 | 26 to 28% |
| Cinder Ridge | 1.42 to 1.68 | 1.14 to 1.24 | 20 to 26% | 1.74 to 2.03 | 1.33 to 1.48 | 22 to 27% |

At 200 places all over the island it is 1.48 before and 1.27 after in the mean, 14% fewer. Draw calls and triangles stay the same. These are counts for a chip that checks every pixel before it works on it. A real one works on
a few more, and what this saves on a phone in time or heat has not been measured. `tests/e2e/draw-order.spec.ts` counts one view of the wood and one raid.

**Texture memory** counts everything with pixels: the canvas with every antialiasing sample of colour and depth plus the resolved picture, both
textures of the shadow map, and data textures (the two lamp maps are 0.15 MB together). The test counts at the WebGL calls and checks that the on-screen readout agrees. It uses the
Pixel 9 Pro's screen (915×412 CSS px). The canvas grows with the screen, so a tablet needs more. The browser's own copies for display are not
visible to the page and not counted; phones that resolve antialiasing on the fly need less.

| Quality | Pixels per CSS px | Canvas | Shadow map | Total |
|---|---|---|---|---|
| lowest | 1 | 12.9 MB | – | 12.9 MB |
| low | 1.25 | 20.2 MB | – | 20.2 MB |
| medium | 1.5 | 29.1 MB | 8 MB | 37.1 MB |
| high | 2 | 51.8 MB | 18 MB | 69.8 MB |

**Sim time** takes the shortest of three identical runs for each tick, so that other programs on the machine do not count.
On the island, for making its map and the pieces of its ground, for the night that passes in one tick, and for saving, the tests count processor time (`tests/helpers/busy.ts`), which goes on only while the code itself runs.

**Yards.** Where a limit is close, a slow machine must not pass for slow code. So the test does a fixed piece of similar work in every tick as well (`tests/helpers/yardstick.ts`, 0.04 ms on the test machine), and counts how many times that the
real work takes. On the test machine seeing takes 1.6 yards in the wood, 1.5 at a base and 3.5 in the Pinewood, within 5% however busy it is. With every line walked twice it is 2.7, 2.5 and 5.8, and the limits lie between the two. Raise a limit in yards only for something that
the player gets for it, with a reason in `DECISIONS.md`.

Frame rate is not in this table on purpose. Headless browsers render in software, so their frame rate says nothing about a phone.
Real frame rates come from the playtest phone with the on-screen readout in preview builds.

## Start

Measured for #87 on 29 December, with the four caves in both versions, in Chromium on the test machine. **All of this is emulated**: processor slowed down four times, nothing really drawn, a new player on the island, 12 runs of each kind, the two
versions in turns. Browser tests and builds of other work ran on the same four cores the whole time (load 17 to 31), so the times are long. They compare two versions and say nothing about a phone.
They were taken at commit e8c0a69 of the caves and the state of #87 on top of that, and not again after the last joins with the caves, the gear (#28), the new survivors (#29) and `main`, nor after the cure for scripts of others in the page.

| From opening the page, shortest / middle / longest | Before | After |
|---|---|---|
| Title on the screen | 7.0 / 9.6 / 11.3 s | 0.7 / 1.1 / 1.9 s |
| First picture of the world, nobody taps | 5.9 / 8.9 / 10.5 s | 6.2 / 8.5 / 13.1 s |
| First picture, for a tap on Play as soon as it is there | 5.4 / 7.5 / 11.9 s | **7.5 / 10.3 / 14.8 s** |
| World moves, for that same tap | 7.8 / 11.0 / 15.3 s | 7.8 / 10.6 / 15.2 s |
| From a tap on Play, as soon as it is there, to its answer on the screen | 0.7 / 1.5 / 2.3 s | 0.1 / 0.2 / 0.5 s |
| Longest piece of work, nobody taps | 3.0 / 4.6 / 5.3 s | 0.5 / 0.8 / 1.4 s |

- **If nobody taps, the first picture comes at about the same time.** It takes a little more work: 0.40 / 0.45 s of processor time instead of 0.38 / 0.42 s (shortest / middle of 10 runs, not slowed down).
- **For whoever taps Play at once the first picture comes later than before**, by more than two seconds in these runs. All programs are built first, behind "Starting…", and before they came in the middle of play. The world begins to move no later,
  because it used to stand still after the tap while the picture was drawn for the first time.
- What does not depend on the machine: there are 39 programs (37 before the decoys), 18 for each setting of shadows and 3 for the shadow map. The first picture waits for 9 of them.
- The first picture of the island needs 54 models and pieces of ground, and none of them is made in the middle of it. The 255 models of `ModelQueue` take 6.1 MB, those of the Kept 0.5 MB of it. Before, those of the Kept, of damaged pieces,
  of the open gate and of the caves were made when they were first seen.

## Automatic quality

`src/render/quality.ts` picks one of four levels from measured frame times. It aims for 60 fps: two late seconds drop a level, eight good
ones try a higher one, and each failed try doubles the wait before the next (90 s to 15 min). If the lowest level cannot reach 60, or a battery
saver holds the phone at 30, it aims for a steady 30 at the best level that keeps it, and now and then checks for 60 again.

The screen hides spare time: a 3 ms frame and a 16 ms frame both arrive after 16.7 ms. So a climb also needs main-thread work below 9 ms. Time
on the graphics chip cannot be read reliably in a browser, which is why a climb is a trial that one late second ends.

It judges only the pictures that were drawn. Where the cap of 60 puts them farther apart than 16.7 ms (22.2 ms at 90 Hz), "late" and "in time" are counted from there, so the cap never
passes for a slow phone.

## The cap of 60

| Screen | A picture at | Pictures a second |
|---|---|---:|
| 60 Hz | every refresh | 60 |
| 72 Hz, 75 Hz | every 2nd | 36, 37.5 |
| 90 Hz | every 2nd | 45 |
| 120 Hz | every 2nd | 60 |
| 144 Hz | every 3rd | 48 |

So a screen of 67 to 80 Hz gets 34 to 40 pictures a second, fewer than one of 60 Hz. That is the price of even steps under a cap of 60.

A refresh without a picture runs no tick, no drawing and no change to the page. `tests/e2e/pace.spec.ts` counts that and logs the time: 5 to 16 µs against 1 to 2 ms for one with a
picture, without the drawing itself, in Chromium on a computer. What the cap does for the heat and the battery of a phone has not been measured.

The readout (pause menu, preview builds only) shows pictures drawn per second, average and longest frame time, main-thread work, draw calls, triangles,
texture memory, the quality level, whether the cap is on, and how often the screen asked for a picture.
