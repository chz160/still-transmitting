# Balance

What was measured for the balance pass (#40), what was changed for it, and why the rest stayed as it is. All of it comes from programs that play. They show whether a number is out of line with the others.
They do not show whether the game is fun, and none of them is a person: what they know, do not know and do not feel is said beside each table.

## How to measure again

| What | Command |
|---|---|
| Whole stories, somebody careful | `npm run bot -- --story --seeds 20 --patience 1500` (CI plays them on every merge, and six reckless ones) |
| Whole stories, somebody who plays for the first time | `npm run bot -- --story --seeds 12 --style newcomer --patience 1500` |
| Somebody who lives on the island and builds in stone | `npm run bot -- --days 15 --seeds 6 --style settler --need 0` |
| How dangerous it is for somebody careless | `npm run bot -- --style careless --from 21 --seeds 52 --days 10 --patience 1500` (CI plays the first 40 of them on every merge, and fails if fewer than 26 live) |
| Weapons, bases, food | `npx tsx scripts/scales.ts` |
| Raids on the bases on other nights | `npx tsx scripts/scales.ts bases 4 8 12` (some ten minutes) |

`--patience` is the time in seconds after which a game is given up. Without it a busy machine gives up some that are only slow, and prints them as broken.

The bots of the first two, `careful` and `newcomer`, differ in this: the newcomer is slower to see and to decide, misses a quarter of the blows that come, carries less, comes home late, puts up a whole ring of wooden walls before it goes into any cave, hunts for hides and sits
by the fire for a minute after dark before it goes to bed. The settler is as good as the careful one, but builds the ring in stone and hunts. In all of these the walking, the gathering, the building and the fights are measured. That somebody builds before they look for caves, and how long they sit by the fire, is **assumed**. The minute by the fire decides a lot: see "What hangs on the minute by the fire" below.

## What was changed

| Number | Before | After | Why |
|---|---:|---:|---|
| `ATTENTION.fades`, what time takes off the interest of the Kept, a minute | 3.5 | 2 | "Raids" below. These five are one change |
| `ATTENTION.fadesAway`, what distance takes off on top of that | 3.5 | 2 | far from home it still falls twice as fast |
| `ATTENTION.fire`, what a campfire adds at night, a minute | 2 | 8 | it is what tells somebody who sits up in the light from somebody who works by day and sleeps. `ATTENTION.sleep` stays at 8, or a fire that burns on would tell on those who sleep beside it |
| `ATTENTION.gains.kill` | 9 | 4 | with the rest as it is now, each raid that was beaten brought the next |
| `ATTENTION.afterRaid`, what is left after a raid | 30 | 25 | after a raid there is a night without one for nearly everybody |
| `bow`, seconds for a shot | 0.9 | 1.3 | "Weapons" |
| `driedMeat`, hunger | 30 | 50 | "Food" |
| `SPIKES.damage`, for a step on a spike trap | 35 | 30 | "Bases" |

Nothing in the save has a new shape. A game that is going on takes the new numbers from the next start on. Whoever sits up by a fire will notice it first by scouts and knocks on the walls on more evenings.

## Whole stories

Played with all of the numbers above, on the state of `1536a4e`, each to the end or for 40 days. Minutes are minutes of play on the clock of the game: nights that are slept through are not in them, and neither are pages that stop the world.

### Careful, 20 seeds

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | silence | no. 1 | 8 | 37 | 0 | - | 3 | 6 | 7 | 8 | 0 | warden 288, kept 65, warmth 25 | berries 43, cleanWater 13 | machete 60, torch 2 |
| 2 | transmit | no. 1 | 11 | 52 | 0 | - | 3 | 6 | 8 | 9 | 0 | warden 96, spores 85, kept 31 | berries 39, cleanWater 19, cookedMeat 6 | machete 57 |
| 3 | silence | no. 1 | 9 | 42 | 0 | - | 3 | 5 | 8 | 9 | 0 | warden 168, spores 72, kept 51 | berries 42, cleanWater 15, cookedMeat 2 | machete 63, torch 2 |
| 4 | transmit | no. 1 | 10 | 45 | 0 | - | 3 | 5 | 7 | 8 | 0 | spores 130, warden 72, kept 27 | berries 48, cleanWater 16, cookedMeat 1 | machete 59, spear 1 |
| 5 | silence | no. 1 | 7 | 31 | 0 | - | 3 | 5 | 6 | 7 | 0 | spores 60, kept 45, warden 24 | berries 35, cleanWater 12, cookedMeat 1 | machete 47 |
| 6 | transmit | no. 1 | 9 | 39 | 0 | - | 3 | 5 | 6 | 7 | 0 | spores 80, kept 14 | berries 38, cleanWater 14, cookedMeat 3 | machete 49 |
| 7 | silence | no. 1 | 8 | 36 | 0 | - | 3 | 6 | 7 | 8 | 0 | kept 83, spores 60, warden 24 | berries 43, cleanWater 13 | machete 52, torch 4 |
| 8 | transmit | no. 1 | 9 | 39 | 0 | - | 3 | 5 | 6 | 7 | 0 | spores 110, kept 41, warden 24 | berries 34, cleanWater 15, cookedMeat 4 | machete 71 |
| 9 | silence | no. 1 | 8 | 37 | 0 | - | 3 | 6 | 7 | 8 | 0 | spores 105, kept 69, warden 48 | berries 38, cleanWater 14, cookedMeat 2 | machete 65 |
| 10 | transmit | no. 1 | 10 | 45 | 0 | - | 3 | 6 | 7 | 8 | 0 | kept 57, spores 30, warden 24 | berries 46, cleanWater 16, cookedMeat 2 | machete 60, spear 2, torch 2 |
| 11 | silence | no. 1 | 7 | 32 | 0 | - | 3 | 5 | 6 ? | 7 | 0 | kept 135, spores 45, warden 24 | berries 37, cleanWater 11, cookedMeat 1 | machete 51 |
| 12 | transmit | no. 1 | 11 | 47 | 1 | - | 3 | 6 | 6 | 8-9 | 0 | spores 137, kept 50, warden 24 | berries 51, cleanWater 16, cookedMeat 1 | machete 63 |
| 13 | silence | no. 1 | 7 | 33 | 0 | - | 3 | 6 | 6 | 7 | 0 | kept 47, spores 40 | berries 38, cleanWater 12 | machete 61 |
| 14 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 7 | 7 | 8 | 0 | kept 75, spores 65 | berries 45, cleanWater 16, cookedMeat 2 | machete 70, spear 1 |
| 15 | silence | no. 1 | 8 | 36 | 0 | - | 3 | 6 | 7 | 8 | 0 | spores 100, warden 72, kept 64 | berries 36, cleanWater 13, cookedMeat 2 | machete 55, spear 3 |
| 16 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 5 | 7 | 8 | 0 | warden 144, spores 60, kept 36 | berries 43, cleanWater 16, cookedMeat 2 | machete 64, spear 6, hands 2 |
| 17 | silence | no. 1 | 8 | 35 | 0 | - | 3 | 5 | 7 | 8 | 0 | warden 24, spores 15, kept 14 | berries 37, cleanWater 14, cookedMeat 2 | machete 51, spear 1 |
| 18 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 5 | 7 | 8 | 0 | warden 96, spores 80, kept 59 | berries 49, cleanWater 16, cookedMeat 1 | machete 59 |
| 19 | silence | no. 1 | 8 | 36 | 0 | - | 3 | 6 | 7 | 8 | 0 | kept 162, spores 50, warden 48 | berries 40, cleanWater 14, cookedMeat 1 | machete 62 |
| 20 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 5 | 7 | 8 | 0 | kept 84, spores 20 | berries 42, cleanWater 16, cookedMeat 3 | machete 56, spear 6 |

- Minutes in a game, mean of 50: walking 18.9, looking for the way 9.3, gathering 2.7, building 2.1, eating and dressing wounds 0.6, fighting outside 3.0, in caves 8.4, standing 5.1. In the open and awake at night: 0.6. The bag was opened 96 times.
- What the Kept made of 198 evenings: watch 143, scout 50, probe 5, raid 0. The most interested at any dusk, middle of all games: 36 of 100. Trees felled: 29, rocks broken: 0.
- Raids: 0 in 20 games, 0 of which had one. Pieces broken by others: 0.0.

Lowest that a need fell to, middle of the 20 games and the lowest of all: hunger 66 (57), thirst 51 (49), warmth 10 (0). **Nobody died,** and one was taken alive and got out. Health lost in a game, mean: spores 67, the Warden 60, to the Kept 60, cold 1.
Before the change: 20 of 20 as well, on day 10 (8 to 11) after 45 (35 to 54) minutes, with 67, 42, 47 and 1.

### Reckless, 6 seeds

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | silence | no. 2 | 14 | 86 | 1 | day 8: boar | 10 | 12 | 13 | 14 | 0 | kept 123, boar 77, spores 70 | berries 68, cleanWater 20 | machete 48, spear 43, stoneAxe 8 |
| 2 | transmit | no. 2 | 17 | 102 | 1 | day 8: warmth | 10 | 13 | 14 | 15 | 0 | kept 204, warden 48, boar 26, warmth 25, spores 20 | berries 82, cleanWater 23 | machete 62, spear 51 |
| 3 | silence | no. 2 | 13 | 85 | 1 | day 8: warmth | 10 | 12 | 12 | 13 | 0 | kept 155, boar 64, spores 55, warmth 28 | berries 65, cleanWater 19 | spear 49, machete 49, stoneAxe 3 |
| 4 | transmit | no. 2 | 21 | 117 | 1 | day 8: boar | 10 | 12 | 18 | 19 | 1 | kept 176, warmth 80, spores 55, boar 24 | berries 102, cleanWater 29 | machete 70, spear 50, torch 2 |
| 5 | silence | no. 2 | 14 | 86 | 1 | day 8: kept | 10 | 12 | 13 | 14 | 0 | kept 229, boar 32, warden 24, spores 20, warmth 16 | berries 69, cleanWater 19 | machete 60, spear 47 |
| 6 | transmit | no. 2 | 17 | 103 | 1 | day 9: kept | 11 | 11 | 14 | 15 | 0 | kept 111, spores 70, boar 54, warden 24, warmth 21 | berries 83, cleanWater 23 | spear 62, machete 46 |

- Minutes in a game, mean of 107: walking 46.5, looking for the way 12.6, gathering 6.6, building 3.7, eating and dressing wounds 1.0, fighting outside 7.3, in caves 8.8, standing 20.1. In the open and awake at night: 19.3. The bag was opened 206 times.
- What the Kept made of 102 evenings: watch 71, scout 20, probe 9, raid 2. The most interested at any dusk, middle of all games: 58 of 100. Trees felled: 65, rocks broken: 0.
- Raids: 1 in 6 games, 1 of which had one; the first on day 12 (12 to 12). Pieces broken by others: 0.0.

Lowest: hunger 24, thirst 24, warmth 0. Every first survivor died, two each by a boar, by the Kept and by the cold, and **every one who came after them finished.** Before the change 6 of 6 as well, on day 21 (16 to 24) after 118 (96 to 142) minutes.

### Newcomer, 12 seeds

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | silence | no. 1 | 16 | 111 | 0 | - | 12 | 13 | 15 | 16 | 0 | boar 236, warden 90, kept 74, spores 40, warmth 4 | berries 82, cleanWater 23, cookedMeat 3 | machete 80, spear 75 |
| 2 | transmit | no. 1 | 20 | 139 | 0 | - | 12 | 14 | 16-20 | 20 | 0 | boar 252, kept 138, warden 72, spores 65 | berries 106, cleanWater 27, cookedMeat 2 | machete 111, spear 72 |
| 3 | silence | no. 1 | 18 | 121 | 1 | - | 10-13 | 14 | 15 | 18 | 0 | kept 262, boar 144, warden 48, spores 45, warmth 45 | berries 88, cleanWater 25, cookedMeat 3 | machete 89, spear 66, stoneAxe 5 |
| 4 | transmit | no. 1 | 19 | 129 | 0 | - | 5 | 12 | 14 | 17 | 0 | kept 103, boar 72, warden 54, spores 20 | berries 98, cleanWater 26, cookedMeat 2 | machete 101, spear 22, stoneAxe 3 |
| 5 | silence | no. 1 | 19 | 135 | 1 | - | 10 | 11 | 12 | 17-19 | 1 | kept 424, boar 176, warden 159, spores 35 | berries 102, cleanWater 25, cookedMeat 1 | machete 110, spear 55, stoneAxe 3 |
| 6 | transmit | no. 1 | 20 | 143 | 0 | - | 8 | 13 | 16 | 18 | 0 | kept 218, boar 128, warden 96, spores 55, warmth 40 | berries 95, cleanWater 29, cookedMeat 5 | machete 137, spear 29, stoneAxe 3 |
| 7 | silence | no. 1 | 19 | 138 | 0 | - | 11 | 12 | 17 | 19 | 1 | boar 180, kept 165, warden 144, spores 75, warmth 10 | berries 110, cleanWater 26 | machete 108, spear 74, stoneAxe 4 |
| 8 | transmit | no. 1 | 17 | 120 | 0 | - | 4 | 7 | 14 | 17 | 0 | kept 177, warden 168, boar 112, spores 30 | berries 94, cleanWater 23, cookedMeat 1 | machete 123, spear 28, stoneAxe 2 |
| 9 | silence | no. 1 | 16 | 114 | 0 | - | 10 | 13 | 15 | 16 | 1 | boar 120, warden 72, kept 57, spores 50 | berries 74, cleanWater 24, cookedMeat 5 | machete 79, spear 44, stoneAxe 4 |
| 10 | transmit | no. 1 | 17 | 118 | 0 | - | 7 | 9 | 10 | 15 | 0 | kept 198, boar 160, warden 120, spores 40, warmth 10 | berries 96, cleanWater 22 | machete 127, spear 32, torch 2 |
| 11 | silence | no. 1 | 15 | 107 | 0 | - | 11 | 12 | 13 | 15 | 1 | boar 148, kept 99, spores 80, warden 72 | berries 88, cleanWater 21 | machete 92, spear 57, stoneAxe 4 |
| 12 | transmit | no. 1 | 18 | 131 | 0 | - | 10 | 12 | 16 | 18 | 1 | kept 277, boar 144, spores 50, warden 24, warmth 17 | berries 104, cleanWater 24 | machete 107, spear 54, stoneAxe 4 |

- Minutes in a game, mean of 141: walking 53.4, looking for the way 8.7, gathering 3.7, building 2.5, eating and dressing wounds 1.2, fighting outside 8.9, in caves 7.5, standing 54.9. In the open and awake at night: 35.5. The bag was opened 233 times.
- What the Kept made of 227 evenings: watch 62, scout 86, probe 74, raid 5. The most interested at any dusk, middle of all games: 72 of 100. Trees felled: 40, rocks broken: 0.
- Raids: 5 in 12 games, 5 of which had one; the first on day 9 (8 to 11). Pieces broken by others: 0.6.

Lowest: hunger 49 (48), thirst 51 (47), warmth 0 (0). Health lost in a game, mean: the Kept 183, boars 156, the Warden 93, spores 49, cold 10. Nobody died, two were taken alive and got out.

**What hangs on the minute by the fire.** The same twelve games, but it goes to bed as soon as it is dark (`sitsUp: 0` for the newcomer in `src/data/bot.ts`):

| | With the minute | Without |
|---|---:|---:|
| Games with a raid | 5 of 12 | 0 of 12 |
| Evenings: watch, scout, probe, raid | 62, 86, 74, 5 | 175, 32, 2, 0 |
| Day at the end | 18 (15 to 20) | 17 (13 to 20) |
| Minutes, middle (from to) | 125 (107 to 143) | 77 (62 to 95) |
| Awake in the dark outside, minutes a game | 36 | 1 |

(All of this was measured before #216. What is different since then stands below.) It is not the minute itself. The first of the Kept come soon after dark, and nobody can sleep while one is near. So whoever is still up then is often up for most of the night, with the fire burning. **Nobody knows which of the two a person does,** so all that is said here about raids for "somebody who plays normally" and about the length of a game goes for those who stay up.

### Since visitors give up at a fire or closed walls (#216)

Nobody is kept awake all night any more, so the fires of those who stay up burn for less of it. What that took from the interest of the Kept, those who give up at a campfire at home give back: 10, once in a night (`ATTENTION.told`). "Before" is main with the first puzzle (`144b992`), on which the newcomer needs somewhat longer than in the tables above.

| Who | Before | Now |
|---|---|---|
| Newcomer stories, seeds 1 to 12, to the end | 12 of 12, two by a second survivor | 12 of 12, one by a second survivor |
| their evenings: watch, scout, probe, raid | 90, 76, 73, 6 | 70, 89, 51, 7 |
| games with a raid | 6 of 12 | 7 of 12 |
| the first raid, day, middle (from to) | 10 (8 to 20) | 7 (6 to 19) |
| minutes, middle (from to) | 122 (106 to 199) | 106 (81 to 137) |
| awake in the dark outside, minutes a game | 37 | 20 |
| Careless, 10 days, seeds 21 to 72 | 43 of 52 lived, eight lost to boars, one to the Kept | 41 of 52, eight and three |
| their evenings: watch, scout, probe, raid | 476, 41, 2, 0 | 442, 65, 8, 0 |
| Awake all night, 10 days, seeds 21 to 36 | 16 of 16 lived, a raid in 8 | 16 of 16, a raid in all 16, the first on day 4 to 7 |

The careless and those who are awake all night were not played again on main with the puzzle: the careless never go into a cave. The careful were played only with the version before the last changes, with 11: 15 of 16 lived ten days, and 5 of 5 stories came to the end, as before.

- **How the 10 was found.** Only going away, with nothing told: a raid in 1 of 12 newcomer stories. With 11 it was 6 of 12 before the puzzle and 9 of 12 with it. Many of them stand close to the 75 that a raid takes, so one point more or less, or a few more evenings, moves some of them over it.
- **Raids come about three days sooner for the newcomer.** Probably because every evening beside the fire now counts the same, also a short one.
- **The careless are scouted a little more often.** One that was lost to the Kept and was looked at (seed 36) was taken by day in the open, where none of this counts.
- **Whoever never sleeps pays twice:** for the fire that burns all night, as before, and for what is told.

### With the first puzzle (#205)

The tables above are from before it. The same seeds with the puzzle of the Tidewell in the way. Days and minutes are to the end, and the middle of all games:

| | Before | With it |
|---|---|---|
| Careful, seeds 1 to 20 | 20 of 20, day 9 (7 to 11), 39 (31 to 52) minutes | 20 of 20, day 9 (8 to 13), 43 (36 to 65) minutes |
| Deaths, taken alive | 0, 1 | 0, 0 |
| Health lost in a game: spores, the Warden, the Kept, cold | 67, 60, 60, 1 | 56, 48, 69, 4 |
| Reckless, seeds 1 to 6 | 6 of 6 by the second one, day 13 to 21, mean of 97 minutes | 6 of 6 by the second one, day 14 to 20, mean of 103 minutes |

A bot needs some four minutes for it and is caught a little more often in the store, because it goes there more than once. **It says nothing about how long a person looks around and thinks:** the bot knows how the steps hang together, as it knows recipes.

### With the third puzzle (#207)

The same seeds again, on the plan of #207 before anything of it was built (`ed13824`, which has the first two puzzles) and with it. Days and minutes are to the end, and the middle of all games:

| | Before | With it |
|---|---|---|
| Careful, Normal, seeds 1 to 20 | 20 of 20, day 10 (8 to 12), 44 (36 to 56) minutes | 20 of 20, day 10 (8 to 19), 44 (36 to 89) minutes |
| Careful, Easy, seeds 1 to 8 | - | 8 of 8, day 10 (8 to 11), 44 (36 to 49) minutes |
| Careful, Hard, seeds 1 to 8 | - | 8 of 8, day 11 (8 to 15), 47 (36 to 67) minutes |
| Dies for good right after one step of it, each in turn, Normal, seeds 1 to 20 | - | 20 of 20 by the second one |
| The same, Easy, seeds 21 to 26, and Hard, seeds 31 to 36 | - | 6 of 6 and 6 of 6 |

The middle of the games does not move. The one game of 19 days had boars grazing beside the mouth when the bot came back: a careful one goes near none, and did other things on the days until they had gone. Without that game the
last day is the 12th, as before. **It says nothing about how long a person looks around and thinks.**

### Three and ten days

The same seeds on main before this change (`2f3efc0`) and after it. "Lived" is without being taken alive or killed.

| Style | Days | Seeds | Lived before | Lived after | Lost after to |
|---|---:|---|---:|---:|---|
| Careful | 3 | 1 to 40 | 40 of 40 | 40 of 40 | - |
| Careless | 3 | 21 to 60 | 40 of 40 | 40 of 40 | - |
| Awake all night | 3 | 21 to 40 | - | 20 of 20 | - |
| Reckless | 3 | 21 to 130 | 108 of 110 | 107 of 110 | a boar, the Kept, the cold |
| Settler | 3 | 21 to 40 | - | 20 of 20 | - |
| Newcomer | 3 | 21 to 40 | - | 20 of 20 | - |
| Careful | 10 | 21 to 36 | 16 of 16 | 15 of 16 | the Kept |
| Careless | 10 | 21 to 72 | 43 of 52 | 43 of 52 | eight to boars, one to the Kept |
| Awake all night | 10 | 21 to 36 | 16 of 16 | 16 of 16 | - |

None of them had a raid in three days. In ten days those who stay awake beside a fire had one in 8 of 16 games, and before in none.

**The careless are the ones to look at.** They see half of the blows, treat no wound before it is late, run into boars and lose about 195 health to blows in ten days, before (197) as well as after. That is so near to the edge that a little more ends many of their games.
With the first numbers of this pass, which made interest fade by 1 a minute, only 14 of the first 26 lived, where main had 23 and now it is 22. Fire counted for less then, and work and fights by day for more. So they were scouted on half of their evenings and probed on every sixth, and were worn down:
most of them fell to a boar in the end, and lost 243 health to blows. Three days and four careful games of ten did not show it. That is why CI plays careless games of ten days now, forty since #231.

## Raids

**Before:** no raid in 20 careful stories, none in 6 of the newcomer, none in six times fifteen days of the settler. The newcomer puts up a ring, fights some 50 times, keeps a fire and is awake in the dark for half an hour and more, and at dusk the Kept were only watching, on 145 of 145 evenings. The settler had 89 of 90 like that.
That is somebody who plays normally and never sees what section 5 describes, so it was a fault of the numbers.

The reason is a sum. A tree is 2.75. A day and a night at home took about 33 off, which is twelve trees, and an hour of walking about took more than anybody can add. The newcomer added about 11 on a day, the careful bot 8. Only somebody who fells ten trees a day for days on end got anywhere, and then every kill (9) brought the next group.

**What tells people apart** is not how much they work. Somebody careless fells more trees in a day (about 4) than the newcomer (2 or 3) and fights as often. It is whether they sit by a fire when it is dark: the newcomer does for about 26 minutes in 16 days, and the careless one for 2 or 3 in ten. So the fire is what counts for more now, and time still takes off enough for a day of work.

**After:**

| Who, in whole stories | Games | At dusk before: watch, scout, probe, raid | At dusk after | Games with a raid, before and after | First raid after |
|---|---:|---|---|---|---|
| Careful | 20 | 215, 0, 0, 0 | 143, 50, 5, 0 | 0 and 0 | - |
| Reckless, dies once | 6 | 119, 4, 2, 0 | 71, 20, 9, 2 | 0 and 1 | day 12 |
| Newcomer | 6 before, 12 after | 145, 0, 0, 0 | 62, 86, 74, 5 | 0 and 5 | day 8 to 11 |
| Newcomer who goes to the caves without a ring | 6 after | - | 51, 43, 26, 3 | 3 | day 7 to 11 |
| Newcomer who goes to bed at dark | 12 after | - | 175, 32, 2, 0 | 0 | - |

The settler, 6 times 15 days: 89 watch and 1 scout before; 25 watch, 39 scout, 24 probe and 2 raids after. Careless, 52 times ten days: 476 watch, 41 scout, 2 probe and no raid after.

And people who do nothing but live in a base, fell, keep a fire and fight whoever comes, awake all night, six days on seeds 1 to 6 (`tests/helpers/lives.ts`):

| Somebody who | Raids before | Raids after | First raid after |
|---|---:|---:|---|
| fells 3 trees a day, no fire, no fights | 0 in 36 nights | 0 in 36 | - |
| fells 7 and fights, no fire | 0 | 0 | - |
| fells 7 and fights, one fire | 2 | 8 | day 4 or 5 |
| the same with two fires | 2 | 13 | day 3 or 4 |
| fells 16 and fights, three fires | 11 | 19 | day 3 or 4 |

An earlier version of this table is not to be compared with it. The game had not been told that their fires burn, so none of them counted.

- **The quiet way through is intended** (section 5: noise and fire draw them, quiet and distance lose them), and it is still there. The careful bot has no raid in 20 stories, and scouts on every fourth evening, so it learns that there is something to be quiet for.
- **Somebody who plays normally and stays up** has scouts within the first week, probes in the second, and in 5 of 12 stories one raid. Of the others most stay just below it, between 66 and 72, so one evening with more noise is enough.
- **Whoever goes to bed at dark with one fire, and is away by day, has no raid at all,** and scouts on every sixth evening. That is the price of leaving the careless in peace. What counts is how many fires burn through the night, not who is awake beside them: a night slept from dark on beside one fed fire takes interest from 20 to 27, beside two to 46, beside three to 66. In the review a player who stayed at home with two fires had raids on days 6, 10 and 14 although they went to bed at dark each time. How many fires people keep is not known, and it decides whether they see a raid.
- **Somebody who fells seven trees every day and never sleeps** has the first on day 4 or 5 with one fire, and from then on one every second night. After each there is a night without. Two fires bring them a day sooner, and once two nights in a row. **The loudest,** with sixteen trees and three fires, have one on most nights from the third or fourth on.
- **What a raid does** has the same rules as before, but often one more of them comes. How many is decided when they arrive, by the interest at that time: one more for every 9 points above 75. Between dusk and then a base with a fire used to lose three points and now gains a little, and one with three fires gains about seven.
  Somebody with 85 at dusk on day 4 met a Breaker and two Watchers, and now a Caller as well; on day 12 seven instead of six. Of the bots above nobody died in a raid. The forced raids under "Bases" are the measure of what one costs.
- **Tried and not taken.** Fading by 1 a minute with 4 for a fire and 4 for a slept night: 7 of 12 newcomers had a raid, 2 of 12 of those who go to bed, and nearly half of the careless were lost (above). The same with scouts by day who come alone and take as long to attack as those who only watch: 21 of 26 careless lived, but scouts would then be no more than Watchers.
  10 for a fire and 10 for a slept night: no better for the reckless (57 of 60 lived, and 58 with 8). Fading by 2.5 a minute at home and as much as before far away, all else as it was: the newcomer had none in 12 stories. 9 for a kill as before: each raid that is beaten brings the next. No interest left at all after a raid: then a death would be a way to get rid of them, because the next survivor begins with up to 24.
- **What is not known** is how loud people are. The one person who has played had raids under the old numbers and called them tense but fair. Whether they get more of them now or fewer hangs on their evenings. How many, and after what, is a question for the next playtest.

## Weapons

Groups of the Kept, by day in the open, all of them after one player who stands and fights. "Steady" sees most blows in time, "clumsy" is slow and misses a third. Each cell: fights won of 20, seconds, health lost.

| Weapon | Damage | Swing s | Damage a second | Reach m | Heard m |
|---|---:|---:|---:|---:|---:|
| Bare hands | 6 | 0.42 | 14 | 1.4 | 10 |
| Driftwood club | 14 | 0.5 | 28 | 1.7 | 10 |
| Stone axe | 16 | 0.55 | 29 | 1.7 | 10 |
| Spear | 22 | 0.6 | 37 | 2.4 | 10 |
| Bow | 26 | 1.3 | 20 | 11 | 4 |
| Machete | 30 | 0.45 | 67 | 1.8 | 10 |
| Steel pick | 24 | 0.6 | 40 | 1.8 | 10 |

Steady:

| Weapon | watcher | watcher, watcher | caller, watcher | breaker, watcher, watcher | breaker, watcher, watcher, caller, watcher |
|---|---:|---:|---:|---:|---:|
| Bare hands | 20, 32 s, 6 | 20, 32 s, 10 | 20, 54 s, 16 | 20, 50 s, 38 | 7, 68 s, 98 |
| Driftwood club | 20, 16 s, 4 | 20, 15 s, 5 | 20, 32 s, 8 | 19, 26 s, 18 | 20, 41 s, 38 |
| Stone axe | 20, 16 s, 4 | 20, 15 s, 4 | 20, 27 s, 7 | 20, 25 s, 14 | 20, 37 s, 33 |
| Spear | 20, 12 s, 1 | 20, 11 s, 2 | 20, 37 s, 1 | 20, 17 s, 9 | 20, 24 s, 15 |
| Bow | 20, 2 s, 0, 2 arrows | 20, 4 s, 0, 4 arrows | 20, 3 s, 0, 3 arrows | 20, 10 s, 6, 7 arrows | 20, 15 s, 8, 10 arrows |
| Machete | 20, 8 s, 2 | 20, 9 s, 2 | 20, 17 s, 4 | 20, 14 s, 9 | 20, 17 s, 10 |
| Steel pick | 20, 9 s, 2 | 20, 9 s, 2 | 20, 22 s, 5 | 20, 19 s, 10 | 20, 22 s, 19 |

Clumsy:

| Weapon | watcher | watcher, watcher | caller, watcher | breaker, watcher, watcher | breaker, watcher, watcher, caller, watcher |
|---|---:|---:|---:|---:|---:|
| Bare hands | 20, 47 s, 30 | 20, 39 s, 45 | 12, 67 s, 82 | 10, 51 s, 90 | 0, 37 s, 101 |
| Driftwood club | 20, 20 s, 13 | 20, 17 s, 22 | 20, 32 s, 27 | 20, 29 s, 47 | 14, 39 s, 81 |
| Stone axe | 20, 19 s, 13 | 20, 16 s, 19 | 20, 29 s, 23 | 20, 25 s, 45 | 16, 38 s, 77 |
| Spear | 20, 12 s, 2 | 20, 11 s, 8 | 20, 39 s, 5 | 20, 17 s, 22 | 20, 25 s, 41 |
| Bow | 20, 2 s, 0, 2 arrows | 20, 4 s, 0, 4 arrows | 20, 3 s, 0, 3 arrows | 20, 10 s, 15, 7 arrows | 20, 15 s, 28, 10 arrows |
| Machete | 20, 11 s, 6 | 20, 10 s, 10 | 20, 19 s, 13 | 20, 16 s, 25 | 20, 21 s, 37 |
| Steel pick | 20, 15 s, 11 | 20, 11 s, 12 | 20, 27 s, 21 | 20, 21 s, 33 | 17, 29 s, 55 |

| Weapon | What it is for |
|---|---|
| Driftwood club | five wood and no rope, so it can be in the hand after a minute, also of somebody who has just come ashore after a death. Twice as good as fists, and no better than the axe that follows |
| Stone axe | fells trees, which is why one has it anyway |
| Spear | the safest in the hand: its reach lets one hit first and step back. It is slow against a group and costs three stone and two rope. That a player makes it first against Watchers who have noticed them is what it is for |
| Bow | the first ones who come, and hunting. Quiet. It needs arrows: about ten for a raid of five, of which two in three can be picked up. In the dark it finds only what is in the light, and a whole raid gets to the archer |
| Machete, steel pick | come out of the caves and are better than anything that can be made. The machete is the fastest and still loses more health than the spear, because it has to go near |

**The bow was the fault.** At 0.9 s for a shot it put down two Watchers in 3 s without a scratch, and in a forced raid on a wooden ring on day 12 it lost 0 to 1 health and two pieces, where the spear lost 13 and nine. Whoever has one needs nothing else. At 1.3 s it still wins every fight by day, which is right for something that takes resin, rope and feathers, but a raid of five gets through to it:
somebody clumsy lost 11 health and now 28, and the raid on day 12 on a wooden ring costs 4 health, 14 if clumsy, three or four pieces and 50 s, where the spear loses 10 and 20 health (table under "Bases"). **By day and in the open it still loses the least health of all.** What the others have that it has not: they need no arrows and no second place in the bag, they work in the dark and around corners, and nobody can make a bow on the first day. At 1.7 s it loses 15 and 22 health there, and the spear 13 and 14 on the same ten seeds, so nobody would have a reason to make it. Its damage was left alone: still one arrow for a hare and two for a deer. The price is that an arrow leaves the bow 0.55 s after the press instead of 0.38, and that a deer takes 35 s from the first step to the last arrow instead of 22; all 20 hunters still got theirs.

**The decoy** is not a weapon and was not used by the one person who has played. `tests/sim/decoy.test.ts` shows what it does: about ten seconds in which a Hollow is elsewhere, each time, and once for each of the others. Its numbers are not the reason that nobody uses it. The caves are where it pays, and there it has to be put on the quick button first.

**The boar** was no danger for the one person who has played, only food and hide. It is one for whoever hunts and is slow: it charges the newcomer about 27 times in a story and hits 10 times, which costs 156 health, more than the Warden, and it ended eight of the nine careless who were lost in ten days. Careful players walk around it. It was left as it is.

**Vest and coat** halve what somebody loses to blows: given all 14 hides at the start, six careful bots lost 51 health in ten days, and 111 without them (measured for #28). They are paid for with the hunt. The newcomer kills 26 animals in a story and loses more health to boars than to the Warden, and even so only 7 of 12 had the vest at the end and 2 the coat. They were left as they are.

**What no table shows:** none of the bots makes a bow, stew, tea or dried meat of its own accord. What is said about those comes from the fights, raids and hunts of `scripts/scales.ts`, not from whole games.

## Food

| Food | Seconds for one | Pieces | Hunger | Hunger a minute of work | Health lost |
|---|---:|---:|---:|---:|---:|
| Berries from a berry bush | 2 | 2.5 | 25 | 982 | 0 |
| Ration from a crate | 3 | 0.6 | 27 | 530 | 0 |
| Cooked meat of a crab, with a spear (20 of 20 got one) | 11 | 1 | 38 | 209 | 0 |
| Cooked meat of a hare, with a bow (20 of 20 got one) | 13 | 2 | 76 | 339 | 0 |
| Cooked meat of a deer, with a spear (13 of 20 got one) | 87 | 2 | 76 | 52 | 10 |
| Cooked meat of a deer, with a bow (20 of 20 got one) | 35 | 2 | 76 | 129 | 0 |
| Cooked meat of a boar, with a spear (20 of 20 got one) | 38 | 3 | 114 | 180 | 4 |
| Cooked meat of a boar, with a machete (20 of 20 got one) | 32 | 3 | 114 | 216 | 2 |
| Cooked meat of a boar, with a bow (20 of 20 got one) | 26 | 3 | 114 | 262 | 4 |

Hunger falls by 7.1 a minute. The way to a plant is that from one to the next, so this is what somebody picks who stands among them. A hunt begins 22 m from the animal.

Berries are by far the quickest, and nearly all that the bots live on: two bushes a day. They do not make the rest pointless for these reasons.

- **A place in the bag.** A stack of ten berries is 100 hunger, two days. A stack of cooked meat is 380, of stew 600. Under the ground nothing grows.
- **Where they grow.** Within 40 m of the site for a base there are 29 bushes on the coast, 26 in the Pinewood, 7 in the Fen and 7 on the ridge. A picked one is bare for a day and a half.
- **Meat is there anyway.** Coat, waterskin, satchel and vest take 14 hides, and every hide comes with meat. A boar is worth four or five bushes.
- **What it does besides.** Stew gives 10 health and warmth, tea warmth, health and all stamina. Berries quench a little thirst. Rations are ready and rare.

**Dried meat was pointless:** less than cooked (30 against 38), it makes thirsty, and it takes a rack, a rope and two minutes. Now it gives 50. It is what one hangs up before going out for a day, between a meal at the fire (38, or 60 as stew with water and herbs) and carrying berries.

## Bases

One forced raid in the evening, on the same shelf in the Pinewood, by the same players. Each cell is the mean of 20 seeds: health lost, pieces lost, seconds until it was over, and on how many of the 20 they got the player. A "row" is five spike traps before each of the two gates, as far as there is room.

Night 4, when a Breaker, two Watchers and a Caller come:

| Player | no walls | wood | stone | wood, one row of spikes | wood, two rows | stone, two rows | no walls, two rows | wood, three fires |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| spear | 9, 2.4, 43 s, 0 | 7, 3.6, 83 s, 0 | 8, 2.0, 95 s, 0 | 2, 1.6, 44 s, 0 | 1, 1.2, 34 s, 0 | 0, 0.3, 27 s, 0 | 7, 1.1, 27 s, 0 | 9, 3.5, 86 s, 0 |
| spear, clumsy | 23, 2.8, 48 s, 0 | 16, 3.5, 82 s, 0 | 15, 1.6, 84 s, 0 | 7, 1.9, 48 s, 0 | 5, 1.4, 38 s, 0 | 0, 0.3, 27 s, 0 | 13, 0.9, 23 s, 0 | 20, 3.5, 81 s, 0 |
| machete | 4, 0.5, 17 s, 0 | 10, 1.6, 45 s, 0 | 8, 1.0, 53 s, 0 | 4, 1.4, 38 s, 0 | 2, 1.1, 32 s, 0 | 0, 0.3, 27 s, 0 | 3, 0.4, 16 s, 0 | 10, 1.6, 46 s, 0 |
| bow | 0, 0.2, 12 s, 0 | 4, 1.9, 50 s, 0 | 1, 1.0, 51 s, 0 | 1, 1.1, 36 s, 0 | 0, 0.9, 30 s, 0 | 0, 0.3, 27 s, 0 | 0, 0.1, 11 s, 0 | 6, 2.1, 53 s, 0 |
| bow, clumsy | 2, 0.2, 12 s, 0 | 9, 2.5, 58 s, 0 | 7, 1.1, 53 s, 0 | 4, 1.1, 36 s, 0 | 2, 0.9, 30 s, 0 | 0, 0.3, 27 s, 0 | 2, 0.1, 11 s, 0 | 21, 2.1, 56 s, 0 |
| sits there | 100, 2.5, 41 s, 20 | 100, 3.2, 68 s, 20 | 100, 1.7, 76 s, 20 | 76, 2.5, 60 s, 14 | 52, 1.9, 46 s, 9 | 35, 0.8, 42 s, 7 | 90, 2.3, 38 s, 17 | 100, 3.1, 67 s, 20 |

Night 8, one Watcher more:

| Player | no walls | wood | stone | wood, one row of spikes | wood, two rows | stone, two rows | no walls, two rows | wood, three fires |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| spear | 13, 2.0, 40 s, 0 | 9, 3.9, 86 s, 0 | 6, 1.9, 91 s, 0 | 3, 1.4, 43 s, 0 | 1, 1.1, 34 s, 0 | 0, 0.3, 27 s, 0 | 6, 1.0, 24 s, 0 | 11, 6.0, 83 s, 0 |
| spear, clumsy | 32, 3.2, 53 s, 0 | 24, 3.5, 80 s, 0 | 20, 1.9, 94 s, 0 | 9, 1.4, 43 s, 0 | 6, 1.1, 35 s, 0 | 3, 0.3, 28 s, 0 | 18, 2.0, 35 s, 0 | 27, 6.5, 86 s, 0 |
| machete | 5, 0.3, 16 s, 0 | 12, 1.8, 47 s, 0 | 12, 1.0, 58 s, 0 | 8, 1.2, 39 s, 0 | 5, 0.9, 32 s, 0 | 1, 0.3, 26 s, 0 | 4, 0.3, 14 s, 0 | 10, 3.0, 47 s, 0 |
| bow | 0, 0.2, 14 s, 0 | 3, 1.8, 49 s, 0 | 3, 1.1, 56 s, 0 | 2, 1.1, 36 s, 0 | 1, 0.8, 31 s, 0 | 0, 0.3, 26 s, 0 | 1, 0.1, 12 s, 0 | 9, 4.3, 63 s, 0 |
| bow, clumsy | 8, 0.2, 15 s, 0 | 11, 2.0, 53 s, 0 | 9, 1.0, 55 s, 0 | 5, 1.1, 36 s, 0 | 3, 0.8, 31 s, 0 | 1, 0.3, 26 s, 0 | 8, 0.1, 13 s, 0 | 32, 4.3, 64 s, 0 |
| sits there | 100, 2.4, 37 s, 20 | 100, 2.9, 64 s, 20 | 100, 1.6, 76 s, 20 | 80, 2.3, 58 s, 15 | 56, 1.8, 46 s, 10 | 35, 0.8, 42 s, 7 | 82, 1.8, 32 s, 15 | 100, 5.0, 63 s, 20 |

Night 12, seven of them:

| Player | no walls | wood | stone | wood, one row of spikes | wood, two rows | stone, two rows | no walls, two rows | wood, three fires |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| spear | 15, 3.0, 41 s, 0 | 10, 7.8, 86 s, 0 | 9, 3.7, 98 s, 0 | 2, 2.4, 38 s, 0 | 2, 1.9, 31 s, 0 | 2, 0.5, 28 s, 0 | 6, 1.5, 25 s, 0 | 8, 6.8, 82 s, 0 |
| spear, clumsy | 35, 2.8, 36 s, 0 | 20, 6.8, 77 s, 0 | 18, 3.8, 93 s, 0 | 8, 2.5, 37 s, 0 | 6, 1.9, 31 s, 0 | 5, 0.8, 34 s, 0 | 25, 1.1, 21 s, 0 | 33, 6.8, 84 s, 1 |
| machete | 8, 0.8, 16 s, 0 | 12, 3.3, 46 s, 0 | 12, 1.6, 51 s, 0 | 7, 2.0, 34 s, 0 | 5, 1.7, 30 s, 0 | 1, 0.5, 26 s, 0 | 6, 0.6, 15 s, 0 | 14, 3.0, 43 s, 0 |
| bow | 6, 0.8, 19 s, 0 | 4, 3.0, 45 s, 0 | 5, 2.0, 61 s, 0 | 1, 1.3, 30 s, 0 | 1, 1.1, 27 s, 0 | 0, 0.5, 25 s, 0 | 3, 0.6, 16 s, 0 | 14, 4.2, 60 s, 0 |
| bow, clumsy | 21, 0.8, 22 s, 0 | 14, 3.7, 52 s, 0 | 14, 2.1, 60 s, 0 | 11, 1.5, 33 s, 0 | 6, 1.3, 28 s, 0 | 3, 0.5, 25 s, 0 | 17, 0.5, 17 s, 0 | 36, 4.8, 68 s, 0 |
| sits there | 100, 3.2, 33 s, 20 | 100, 5.3, 61 s, 20 | 100, 2.8, 66 s, 20 | 70, 3.8, 49 s, 14 | 54, 3.2, 42 s, 10 | 35, 1.2, 35 s, 7 | 87, 2.5, 30 s, 17 | 100, 5.3, 62 s, 20 |

What it costs, besides what stands inside. A pine gives 4 or 5 wood and reeds 3 or 4 fibre:

| Walls, gates and spikes | no walls | wood | stone | wood, one row of spikes | wood, two rows | stone, two rows | no walls, two rows | wood, three fires |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| pieces | 0 | 44 | 44 | 54 | 63 | 63 | 19 | 44 |
| wood | 0 | 178 | 136 | 218 | 254 | 212 | 76 | 178 |
| stone | 0 | 0 | 252 | 0 | 0 | 252 | 0 | 0 |
| fibre | 0 | 8 | 8 | 88 | 160 | 160 | 152 | 8 |

| What | What it is for |
|---|---|
| No walls | the raid is over in half the time, because they come to the player at once and flee when half of them are down, and it breaks less. With the machete it costs less health than a plain ring of wood or stone, with a bow less too until night 8. With a spear it costs the most, and somebody slow loses a third of their health on nights 8 and 12 |
| Wood | what most will have: 40 pines, about all that the newcomer fells in a whole story. For somebody slow with a spear it takes off between a quarter and two fifths of the health lost, and for somebody good a few points. The raid takes twice as long. Outside of raids a closed ring halves the chance of being attacked asleep and keeps thieves from the box |
| Stone | half the pieces lost of wood, and about the same health. 42 boulders on top of 30 pines: after fifteen days three of six settlers had their 40 walls, and the others 29 to 39 (counted before the spikes were changed) |
| Spikes before the gates | the strongest thing that can be added to a ring, for everybody. With two rows somebody slow with a spear loses 5 or 6 health instead of 16 to 24, and the raid is over after 38 s instead of 82 on night 4. The better the weapon, the smaller the difference |
| Spikes without a ring | cheaper than any ring, and good for somebody slow with a spear. They walk around most of it: a trap goes off once or twice, and not four or five times |
| Three fires inside | the Kept fear light, but not on a raid, so it is no protection there. It costs somebody good with a spear or a machete about as much health as one fire does, and everybody else more, an archer up to three times as much. It draws more interest, so one more of them is there by the time that they come. It keeps those who probe away from the walls |

**Nobody who defends their base needs any one of these.** Of 2,400 raids on the five who fight, one got the player, on night 12 behind wood with three fires. Whoever does nothing at all is caught every time in the open, behind wood and behind stone.

**Spikes were the fault here.** At 35 damage a single step killed a Caller, and one who leads and falls takes the nerve of the whole raid along. Watchers have 45 health, so for them a single step was enough to limp away. On night 4 nine of ten raids on somebody who only sat there ended with a Caller on a trap: behind two rows that player lost 16 health and was never caught in ten raids,
and behind one row once. That base defended itself. Now a step takes 30. It brings nobody down, and a Watcher or a Breaker goes on after it. A Caller limps off, and the others stay. It is the largest round number for which that is so. Somebody who only sits there is caught behind one row on 14 or 15 of 20 seeds, behind two rows on 9 or 10, and behind stone with two rows on 7. 25 did no better than 30 (6 of 10 with both, on the same seeds).

**They are still the best thing to add, and do not make the rest pointless,** for these reasons.

- **They are added to a ring and do not replace one.** Without a ring somebody who only sits there is caught on 15 to 17 of 20 seeds, and somebody slow with a spear loses 13 to 25 health instead of 5 or 6.
- **What they cost.** Two rows are 76 wood and 152 fibre, 17 pines and 43 reeds more: nearly half as much wood again as the ring took. Felling 17 pines adds 47 to the interest of the Kept, and a raid begins at 75. Stone with two rows is 47 pines, 42 boulders and 46 reeds. It is what one can have after weeks, not on night 4.
- **What they save** somebody who fights is at most 18 health on a wooden ring, and up to six pieces, which are four or five wood each. That is a comfort and not what decides whether the raid is won.

That they wear out is no reason: a raid uses four or five of the 95 steps that two rows have in them.

**What is not known** is whether people build any of this. Every bot puts up one trap in its camp and no more. The one person who has played has not said anything about spikes.

## How long a first playthrough takes

**The brief asks for 3 to 5 hours. The estimate is about 2.6 hours in the middle, and between one and a half and nearly 5.** So the target is not shown to be met, and it may well be missed. Nobody's playing time has been recorded yet, and nothing here can stand in for that. **What to do about it was a question for chz160 (#198), answered with new content (#203).** The question was written with the estimate before this one, 2.7 hours. That makes no difference to it.

What was measured, in minutes of play to the end (for the newcomer without a ring take `settles` out of the newcomer in `src/data/bot.ts`, and for the one who goes to bed at dark set `sitsUp` to 0):

| Who | Games | Day at the end | Minutes, middle (from to) |
|---|---:|---:|---:|
| Careful: knows everything, goes from cave to cave | 20 | 9 (7 to 11) | 39 (31 to 52) |
| Newcomer with a ring of walls, who goes to bed at dark | 12 | 17 (13 to 20) | 77 (62 to 95) |
| Newcomer who goes to the caves without a ring, and stays up | 5 of 6 | 14 (14 to 19) | 101 (94 to 132) |
| Newcomer who builds the ring first, and stays up | 12 | 18 (15 to 20) | 125 (107 to 143) |
| Reckless, dies once and goes on as somebody else | 6 | 16 (13 to 21) | 94 (85 to 117) |

The sixth newcomer without a ring was killed on the way out of the last cave on day 15, and the one who came after them had not finished after 40 days. The modulator lay in the box at home, and there was a way to everything else as well (the bot checks that all the time). That was a fault of this bot and not of the game: it took the lantern out of the bag of the dead in the last cave, had no place left for the mask that lay under it, and forgot that bag. Without the mask it could not go back in, so it had no use for the modulator. Since #217 it throws something else away for key gear, and the same game ends on day 20, after 140 minutes. The table is as it was measured before that.

Where the minutes of a game go, mean, with two days after the end:

| | Careful | Ring, to bed at dark | No ring, stays up | Ring, stays up |
|---|---:|---:|---:|---:|
| Walking | 18.9 | 39.4 | 42.7 | 53.4 |
| Looking for the way | 9.3 | 8.4 | 9.1 | 8.7 |
| Gathering | 2.7 | 3.5 | 3.7 | 3.7 |
| Building | 2.1 | 2.5 | 2.3 | 2.5 |
| Eating, dressing wounds | 0.6 | 1.0 | 1.1 | 1.2 |
| Fighting outside | 3.0 | 8.6 | 9.4 | 8.9 |
| In caves | 8.4 | 7.7 | 7.9 | 7.5 |
| Standing: waiting, deciding, at the fire | 5.1 | 16.3 | 49.0 | 54.9 |
| Of all that, awake in the dark outside | 0.6 | 1.3 | 30.8 | 35.5 |
| Times that the bag was opened | 96 | 188 | 206 | 233 |

The third column is of the five who finished.

What a person needs, put together from that. All minutes:

| Part | Low | Middle | High | Where it comes from |
|---|---:|---:|---:|---|
| Walking, gathering, building, fighting, caves, waiting | 77 | 101 | 143 | **measured** with the three newcomers: the middle of the quickest, the middle of the one between, and the longest game. How slow it sees, decides and turns home, and how long it stays up, is **assumed** |
| In the bag and at the workbench, where the world stops | 8 | 10 | 20 | the number of times is **measured**, 3 s for each is **assumed** |
| Reading and scenes | 8 | 15 | 20 | **counted**: about 2,050 words in clues, talks and hints, and 3 minutes of scenes. How fast somebody reads, or whether at all, is **assumed** |
| Getting lost, trying things, looking at the island | 0 | 15 | 45 | **assumed.** The bot remembers every place that it has seen |
| Dying or being taken, and coming back | 0 | 15 | 60 | one death cost the reckless bot about half of its game. How often people die is **assumed** |
| **Together** | **93** | **156** | **288** | **1.5, 2.6 and 4.8 hours** |

**How wrong it may be.** The last two lines before the sum are guesses, and together they are more than what is missing to 3 hours. The first line hangs on whether somebody stays up after dark, which is 48 minutes, and somebody who likes to build needs hours more. A repair of the bot's bag alone (#172) took 30 minutes off it, so the measured part has an error of that size too.
The one person who has played was on the island for more than a day before Cinder Ridge, and that says only that people are slower than the careful bot.

**Against section 13:**

| | Expected on day | Newcomer without a ring | With a ring | Careful |
|---|---|---:|---:|---:|
| Tidewell | 3 to 4 | 4 (3 to 5) | 10 (4 to 12) | 3 |
| Rootcellar | 9 to 12 | 8 (5 to 12) | 12 (7 to 14) | 6 (5 to 7) |
| Sump | 17 to 22 | 12 (9 to 14) | 15 (10 to 17) | 7 (6 to 8) |
| Choir | 25 and later | 15 (14 to 17) | 17 (15 to 20) | 8 (7 to 9) |

The first half fits. **The second half is what is too quick:** the Sump comes two or three days after the Rootcellar and the Choir as soon again after that, where eight each were expected. The reason is plain. A cave asks for one thing, and that lies in the cave before it. Somebody who comes back from the Rootcellar with the pick in the bag, fed and armed, has nothing left to do on the island before the Sump.

**Why no number was changed for it.** Every number that would make it longer makes somebody do again what they can do already: dearer recipes, more strokes for a tree, a slower walk, more health for the Kept, longer nights. That is what section 13 calls padding. What would honestly fill those days is something new to do between the caves, and that is a decision about the game and not about its numbers. The choices are:

1. **Ask first.** On which day did somebody finish, and how many hours had they played? The day alone does not tell it: one is about 5 minutes for whoever goes to bed at dark, and 7 for whoever stays up, without the time in menus. If it was three hours or more, all is well.
2. **Let 2 to 3 hours be right** for a first playthrough, and change the brief and section 13.
3. **Give the Sump and the Choir something to prepare for on the island,** with an issue of its own.

Recommended is 1, with the playtest that is already open (#49), and 3 if people finish in clearly less than three hours. **It was asked in #198,** and chz160 decided for new content before the release: puzzles in every cave (#203). The length is estimated anew with them.

## Raids by day, now that the game is longer (#206)

Two caves have a puzzle now, so a game takes longer. Measured with the newcomer, whole stories 1 to 12. #216 is in it, in its state `80e89fa`, which differs from what came to main only in when the game asks for wood.

| | The first puzzle and #216 | Both puzzles and #216 |
|---|---|---|
| Came to the end | 12 of 12 | 12 of 12 |
| Games with a raid | 7 | 7, never more than one |
| First raid, middle | day 7 (6 to 19) | day 7 (6 to 11) |
| Evenings: watch, scout, probe, raid | 70, 89, 51, 7 | 89, 85, 49, 7 |
| Minutes, middle | 106 (81 to 137) | 113 (98 to 125) |

The careful one, measured without #216, has none in 20 games, as before. It is through by day 11.

**No number was changed.** The second puzzle has brought nobody another raid. Whether one in every second game is right is for the playtest.

## Easy, Normal and Hard (#231)

What differs between them is how much is shown, and on Easy how many come only to watch or to scout (`STAY_AWAY`). No other number depends on it. The automated player gets what its difficulty shows: without marks it knows only roughly where something is, and on Hard it takes a quarter longer to notice a blow.
**How roughly and how much longer is a guess** (`BOT.ears`, `BOT.unwarned`), so the differences between the three say in which direction they go and not how far.

**Who comes.** The newcomer, 8 days on the island on seeds 1 to 24, 192 days together. The first column is Easy before anybody stayed away.

| | Easy, today's numbers | Easy | Normal | Hard |
|---|---:|---:|---:|---:|
| Visits by day | 593 | 456 | 593 | 600 |
| Visits in the evening, to watch or to scout | 189 | 153 | 187 | 187 |
| Both, a day | 4.1 | 3.2 | 4.1 | 4.1 |
| Evenings: watch, scout, probe, raid | 79, 55, 48, 10 | 78, 63, 41, 9 | 76, 53, 54, 9 | 82, 52, 51, 7 |
| Interest at dusk, mean | 35 | 35 | 36 | 34 |
| Hit, times | 151 | 178 | 166 | 237 |
| Health lost | 2354 | 2719 | 2580 | 3544 |
| Taken alive | 1 | 2 | 0 | 2 |
| Deaths | 0 | 0 | 0 | 0 |
| Minutes of play, mean | 52 | 52 | 52 | 52 |

- **On Easy 22 % fewer come to watch or to scout, and there are as many raids,** as far as 24 games can tell: 9 or 10 is chance, and so are 41 or 48 evenings with a probe.
- **A longer pause between visits was tried first** and brought 6 raids instead of 10. Whoever comes is fought, which is heard, so fewer visits also made the Kept less interested. Now what a visit brings comes without it (`brings`). 2.5 a visit was too much (53 evenings with a probe, interest 38), 1.5 is about right.
- **Health lost goes up and down by a few hundred between two runs that differ in nothing that matters,** because one visit more or less changes everything after it. So 2354 and 2719 on Easy do not mean that it became harder.
- **Is Easy harder than it was?** The reviewer played 72 games and found 8099 health lost on Easy and 6876 on main, 17 more a game (0.3 to 34), a little more than half of it to boars. So it was measured again on 96 games of 8 days (seeds 1 to 32, 49 to 80, 97 to 128), each once with the rule and once without, which is the same as main game for game:

  | 96 games | Without the rule, as on main | Easy |
  |---|---:|---:|
  | Health lost, all | 9927 | 9896 |
  | to boars | 6104 | 6460 |
  | to the Kept | 3512 | 3225 |
  | Animals hunted down | 951 | 1032 |
  | Charges of boars, and those that hit | 1081, 382 | 1170, 408 |
  | Hours in a fight | 5.0 | 4.2 |
  | Hours with one of the Kept within 15 m | 14.8 | 12.0 |
  | Raids, deaths | 32, 0 | 30, 0 |

  In all nothing changed: 0.3 less a game, give or take 13. The 17 of the reviewer lie at the edge of that and were mostly chance. **What does change is who does it.** With fewer visitors the bot is called away from its hunt less often and brings down 0.8 more animals a game (0.3 to 1.4). Each of them costs as many charges as before, 1.1, and so boars hurt it a little more and the Kept a little less;
  both of these differences are within chance. Nothing about the boar differs between the three. A person on Easy who hunts more in the quiet will meet more boars too.
- **Hard costs this bot about 40 % more health than Normal,** and it still does not die: it runs when it is badly hurt, and it eats.

**Whole stories,** the careful one, seeds 1 to 6, with the panels of the Tidewell where they are since #235. All came to the end and nobody died:

| | Easy | Normal | Hard |
|---|---:|---:|---:|
| Came to the end | 6 of 6 | 6 of 6 | 6 of 6 |
| On day, middle | 10 (8 to 14) | 12 (9 to 18) | 11 (9 to 17) |
| Minutes, middle | 44 (37 to 61) | 53 (41 to 87) | 49 (40 to 79) |
| Taken alive | 1 | 1 | 0 |
| Raids | 0 | 0 | 0 |
| Evenings: watch, scout, probe, raid | 47, 17, 2, 0 | 59, 16, 2, 0 | 53, 21, 0, 0 |
| Health lost to the Kept and to the Warden | 513 | 1171 | 486 |

The two long games are both seed 3, and neither has to do with what is shown. On Hard a boar lived at the mouth of the Sump for eight days, and this bot keeps away from boars. On Normal it lost 720 to the Warden in one game and came back until it had him.

**The Warden,** 120 fights with the machete on each: 119 won on Easy and on Normal with the same losses, 33 in the mean, and 117 on Hard with 43.

**Somebody careless,** who sees half of the blows and treats no wound before it is late, 10 days on seeds 21 to 40. Lived: 18 of 20 on Easy, 14 on Normal, 15 on Hard. Played again with #235 it was 16 on Normal. The reviewer played seeds 21 to 80 on Normal: 14, 16 and 18 of each twenty, 48 of 60 in all. On the version that goes to main it was 33 of 40 on seeds 21 to 60 (16 and 17). CI asks for 26 of 40.

The careful one hardly fights by day, so the three are alike for it. CI plays everything on Normal.

To measure again: `npm run bot -- --story --seeds 6 --level hard --patience 1500`. **No person has played Normal or Hard yet.**
