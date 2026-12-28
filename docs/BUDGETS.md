# Budgets

`docs/budgets.json` holds the limits that CI enforces. This page explains them. Change a limit only with a reason in `DECISIONS.md`.

| Budget | Limit | Checked by |
|---|---|---|
| First load, compressed | 8 MB hard limit from the prompt; 1.5 MB working limit | `npm run budgets` |
| Draw calls per frame | 180 | `tests/e2e/budgets.spec.ts`, heaviest scene |
| Triangles per frame, shadows included | 350,000 | `tests/e2e/budgets.spec.ts`, heaviest scene |
| Texture memory | 72 MB | `tests/e2e/budgets.spec.ts`, every quality level |
| Sim time per tick | 4 ms mean, 12 ms p99 on CI | `tests/sim/budget.test.ts`, wandering and a full raid |
| Save size | 400 KB JSON | `tests/sim/budget.test.ts`, and `tests/sim/island-play.test.ts` for the island |
| Making the island's map | 800 ms on CI, once at the start | `tests/unit/island.test.ts` |
| Building one piece of ground | 16 ms on CI | `tests/unit/island.test.ts`, slowest of all pieces; `tests/e2e/island.spec.ts` allows twice that for the whole frame |

**Heaviest scene.** The test looks from every second tile of the map in all four directions at the highest quality, keeps the view with the
most triangles, and adds a raid of seven, a fight, three falling trees, loot, arrows and a full set of particles. New content that can be on
screen in numbers (structures, animals) must be added to that scene.

**The island** is looked over in the same way, region by region, from every fifth tile, also in `tests/e2e/budgets.spec.ts`. Measured with a raid in the heaviest view:

| Region | Triangles | Draw calls |
|---|---|---|
| Wreck Coast | 115,000 | 124 |
| Pinewood | 143,000 | 103 |
| Drowned Fen | 100,000 | 120 |
| Pale Orchard | 122,000 | 117 |
| Cinder Ridge | 107,000 | 113 |

`tests/e2e/island.spec.ts` runs once around the island at 30 frames a second: no frame builds more than one piece of ground. A search for a way looks at 4,000 tiles
at most, however far the goal is. The save is 93 KB with all 1,700 things on the map changed, of which the map page takes under 1 KB.

**The two times** are the shortest of several tries on the test machine, and the limits leave a few times that, because CI is slow and busy. They catch
something that got much slower. They say nothing about a phone.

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

Frame rate is not in this table on purpose. Headless browsers render in software, so their frame rate says nothing about a phone.
Real frame rates come from the playtest phone with the on-screen readout in preview builds.

## Automatic quality

`src/render/quality.ts` picks one of four levels from measured frame times. It aims for 60 fps: two late seconds drop a level, eight good
ones try a higher one, and each failed try doubles the wait before the next (90 s to 15 min). If the lowest level cannot reach 60, or a battery
saver holds the phone at 30, it aims for a steady 30 at the best level that keeps it, and now and then checks for 60 again.

The screen hides spare time: a 3 ms frame and a 16 ms frame both arrive after 16.7 ms. So a climb also needs main-thread work below 9 ms. Time
on the graphics chip cannot be read reliably in a browser, which is why a climb is a trial that one late second ends.

The readout (pause menu, preview builds only) shows frames per second, average and longest frame time, main-thread work, draw calls, triangles,
texture memory, and the quality level.
