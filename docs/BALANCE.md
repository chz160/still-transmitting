# Balance

What was measured for the balance pass (#40), what was changed for it, and why the rest stayed as it is. All of it comes from programs that play. They show whether a number is out of line with the others.
They do not show whether the game is fun, and none of them is a person: what they know, do not know and do not feel is said beside each table.

## How to measure again

| What | Command |
|---|---|
| Whole stories, somebody careful | `npm run bot -- --story --seeds 20` (CI plays them on every merge, and six reckless ones) |
| Whole stories, somebody who plays for the first time | `npm run bot -- --story --seeds 12 --style newcomer --patience 1500` |
| Somebody who lives on the island and builds in stone | `npm run bot -- --days 15 --seeds 6 --style settler --need 0` |
| Weapons, bases, food | `npx tsx scripts/scales.ts` |
| Raids on the bases on other nights | `npx tsx scripts/scales.ts bases 4 8 12` (some ten minutes) |

The bots of the first two, `careful` and `newcomer`, differ in this: the newcomer is slower to see and to decide, misses a quarter of the blows that come, carries less, comes home late, puts up a whole ring of wooden walls before it goes into any cave, hunts for hides and sits
by the fire for a minute after dark before it goes to bed. The settler is as good as the careful one, but builds the ring in stone and hunts. In all of these the walking, the gathering, the building and the fights are measured. That somebody builds before they look for caves, and how long they sit by the fire, is **assumed**. The minute by the fire decides a lot: see "What hangs on the minute by the fire" below.

## What was changed

| Number | Before | After | Why |
|---|---:|---:|---|
| `ATTENTION.fades`, what time takes off the interest of the Kept, a minute | 3.5 | 1 | "Raids" below. These six are one change |
| `ATTENTION.fadesAway`, what distance takes off on top of that | 3.5 | 2 | distance still counts for more than time |
| `ATTENTION.sleep`, what a night slept takes off besides | 8 | 4 | |
| `ATTENTION.fire`, what a campfire adds at night, a minute | 2 | 4 | it is what tells somebody who lives there from somebody who passes |
| `ATTENTION.gains.kill` | 9 | 4 | with the rest as it is now, each raid that was beaten brought the next |
| `ATTENTION.afterRaid`, what is left after a raid | 30 | 25 | after a raid there is a night without one for nearly everybody |
| `bow`, seconds for a shot | 0.9 | 1.3 | "Weapons" |
| `driedMeat`, hunger | 30 | 50 | "Food" |
| `SPIKES.damage`, for a step on a spike trap | 35 | 30 | "Bases" |

Nothing in the save has a new shape. A game that is going on takes the new numbers from the next start on. What it feels first is scouts and knocks on the walls on more evenings.

## Whole stories

Played with all of the numbers above and with #172 (what is put down stays down) in, on the state of `7dd8a8f`, each to the end or for 40 days. Minutes are minutes of play on the clock of the game: nights that are slept through are not in them, and neither are pages that stop the world.

### Careful, 20 seeds

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | silence | no. 1 | 8 | 36 | 0 | - | 3 | 6 | 7 | 8 | 0 | kept 118, warden 72, spores 65 | berries 36, cleanWater 14, cookedMeat 2 | machete 47, torch 2 |
| 2 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 5 | 6 | 8 | 0 | kept 98, warden 48 | berries 40, cleanWater 17, cookedMeat 4 | machete 56 |
| 3 | silence | no. 1 | 9 | 41 | 0 | - | 3 | 5 | 8 | 9 | 0 | warden 144, kept 61, spores 30 | berries 42, cleanWater 15, cookedMeat 2 | machete 58, torch 2 |
| 4 | transmit | no. 1 | 10 | 45 | 0 | - | 3 | 5 | 7 | 8 | 0 | spores 85, kept 23 | berries 42, cleanWater 16, cookedMeat 3 | machete 59, spear 1 |
| 5 | silence | no. 1 | 7 | 34 | 0 | - | 3 | 5 | 6 | 7 | 0 | kept 141, spores 40, warden 24 | berries 40, cleanWater 11 | machete 59 |
| 6 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 6 | 7 | 8 | 0 | warden 96, spores 35, kept 23 | berries 41, cleanWater 17, cookedMeat 3 | machete 48 |
| 7 | silence | no. 1 | 8 | 36 | 0 | - | 3 | 6 | 7 | 8 | 0 | warden 144, kept 105, spores 55 | berries 43, cleanWater 13 | machete 53, torch 4 |
| 8 | transmit | no. 1 | 10 | 43 | 0 | - | 3 | 5 | 6 | 8 | 0 | spores 55 | berries 35, cleanWater 17, cookedMeat 5 | machete 50 |
| 9 | silence | no. 1 | 8 | 39 | 0 | - | 3 | 5 | 7 | 8 | 0 | spores 105, warden 24, warmth 23 | berries 34, cleanWater 14, cookedMeat 3 | machete 56 |
| 10 | transmit | no. 1 | 10 | 43 | 0 | - | 3 | 6 | 7 | 8 | 0 | kept 59, warden 48, spores 45 | berries 35, cleanWater 17, cookedMeat 5 | machete 61, spear 2, torch 2 |
| 11 | silence | no. 1 | 7 | 32 | 0 | - | 3 | 5 | 6 ? | 7 | 0 | kept 135, spores 45, warden 24 | berries 37, cleanWater 12, cookedMeat 1 | machete 50 |
| 12 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 6 | 7 | 8 | 0 | spores 135, warden 72, kept 58 | berries 51, cleanWater 16 | machete 56 |
| 13 | silence | no. 1 | 7 | 35 | 0 | - | 3 | 6 | 6 | 7 | 0 | kept 55, warden 24, spores 20 | berries 40, cleanWater 12 | machete 52, spear 2 |
| 14 | transmit | no. 1 | 10 | 43 | 0 | - | 3 | 5 | 7 | 8 | 0 | spores 75, warden 72, kept 69 | berries 39, cleanWater 16, cookedMeat 4 | machete 61, torch 2, spear 1 |
| 15 | silence | no. 1 | 8 | 36 | 0 | - | 3 | 6 | 7 | 8 | 0 | kept 56, warden 48 | berries 34, cleanWater 13, cookedMeat 3 | machete 52, spear 3 |
| 16 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 7 | 7 | 8 | 0 | kept 131, warden 72, spores 20 | berries 45, cleanWater 16, cookedMeat 2 | machete 64, hands 2, spear 2 |
| 17 | silence | no. 1 | 10 | 48 | 1 | - | 3 | 5 | 7 | 8-10 | 0 | warden 253, spores 70, thirst 41, kept 18 | berries 45, cleanWater 14, cookedMeat 1 | machete 64, spear 1 |
| 18 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 6 | 7 | 8 | 0 | kept 107, warden 72, spores 45 | berries 49, cleanWater 16, cookedMeat 1 | machete 56 |
| 19 | silence | no. 1 | 8 | 36 | 0 | - | 3 | 6 | 7 | 8 | 0 | kept 162, warden 72, spores 45 | berries 40, cleanWater 13, cookedMeat 1 | machete 57 |
| 20 | transmit | no. 1 | 8 | 38 | 0 | - | 3 | 5 | 8 | 8 | 0 | warden 72, kept 50, spores 50 | berries 36, cleanWater 15, cookedMeat 3 | machete 56, torch 2 |

- Minutes in a game, mean of 50: walking 19.2, looking for the way 9.5, gathering 2.7, building 2.1, eating and dressing wounds 0.5, fighting outside 2.4, in caves 8.8, standing 5.2. In the open and awake at night: 0.7. The bag was opened 97 times.
- What the Kept made of 199 evenings: watch 91, scout 89, probe 19, raid 0. The most interested at any dusk, middle of all games: 47 of 100. Trees felled: 30, rocks broken: 0.
- Raids: 0 in 20 games, 0 of which had one. Pieces broken by others: 0.0.

Lowest that a need fell to, middle of the 20 games and the lowest of all: hunger 66 (13), thirst 51 (0), warmth 10 (0). **Nobody died,** and one was taken alive and got out. Health lost in a game, mean: to the Kept 73, the Warden 69, spores 51, thirst 2, cold 1.
Before the change: 20 of 20 as well, on day 10 (8 to 11) after 45 (35 to 54) minutes, with 47, 42, 67, 0 and 1.

### Reckless, 6 seeds

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | silence | no. 2 | 22 | 128 | 1 | day 10: boar | 12 | 15 | 21 | 22 | 1 | kept 145, warden 96, boar 81, spores 40 | berries 107, cleanWater 30 | machete 64, spear 61 |
| 2 | transmit | no. 2 | 20 | 112 | 1 | day 7: boar | 9 | 12 | 17 | 18 | 0 | warden 120, kept 117, spores 95, warmth 24, boar 18 | berries 96, cleanWater 27 | machete 63, spear 41, stoneAxe 2 |
| 3 | silence | no. 2 | 18 | 121 | 1 | day 12: boar | 14 | 14 | 15 | 18 | 1 | kept 96, spores 80, boar 80, warden 72, warmth 10 | berries 92, cleanWater 26 | spear 79, machete 52 |
| 4 | transmit | no. 2 | 18 | 104 | 1 | day 7: kept | 10 | 14 | 15 | 16 | 1 | kept 146, warden 72, spores 70, boar 32, warmth 14 | berries 86, cleanWater 25 | machete 83, spear 49 |
| 5 | silence | no. 2 | 17 | 105 | 1 | day 10: boar | 12 | 14 | 16 | 17 | 1 | kept 188, spores 40, boar 37, warden 24, warmth 14 | berries 84, cleanWater 23 | spear 64, machete 56, torch 1 |
| 6 | transmit | no. 2 | 17 | 99 | 1 | day 7: kept | 9 | 13 | 14 | 15 | 1 | kept 101, spores 80, warmth 76, boar 64, warden 24 | berries 62, cleanWater 26, cookedMeat 6 | machete 62, spear 51 |

- Minutes in a game, mean of 123: walking 56.8, looking for the way 12.1, gathering 7.5, building 4.0, eating and dressing wounds 1.1, fighting outside 8.4, in caves 8.5, standing 24.2. In the open and awake at night: 23.0. The bag was opened 227 times.
- What the Kept made of 118 evenings: watch 36, scout 50, probe 24, raid 8. The most interested at any dusk, middle of all games: 99 of 100. Trees felled: 83, rocks broken: 0.
- Raids: 5 in 6 games, 5 of which had one; the first on day 13 (10 to 15). Pieces broken by others: 0.2.

Lowest: hunger 25, thirst 25, warmth 0. Every first survivor died, four of them by a boar, and **every one who came after them finished.** Before the change 6 of 6 as well, on day 21 (16 to 24) after 118 (96 to 142) minutes.

### Newcomer, 12 seeds

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | silence | no. 1 | 18 | 123 | 0 | - | 14 | 16 | 17 | 18 | 0 | boar 156, kept 125, warden 72, spores 40 | berries 97, cleanWater 24, cookedMeat 1 | spear 74, machete 64 |
| 2 | transmit | no. 1 | 20 | 134 | 1 | - | 11 | 12 | 13 | 15-18 | 0 | kept 307, boar 192, warden 168, spores 155, warmth 10 | berries 108, cleanWater 25 | machete 89, spear 63, torch 2 |
| 3 | silence | no. 1 | 20 | 146 | 0 | - | 12 | 14 | 16 | 20 | 1 | boar 136, kept 93, warmth 41, warden 36, spores 25 | berries 115, cleanWater 27 | machete 100, spear 58, stoneAxe 5 |
| 4 | transmit | no. 1 | 23 | 164 | 0 | - | 7 | 10 | 12 | 14 | 1 | kept 280, warden 144, boar 124, warmth 75, spores 35 | berries 118, cleanWater 31, cookedMeat 3 | machete 176, spear 43, stoneAxe 3 |
| 5 | silence | no. 1 | 17 | 112 | 1 | - | 11 | 13 | 15 | 16-17 | 0 | kept 325, boar 160, warden 159, spores 50 | berries 89, cleanWater 22, cookedMeat 1 | machete 98, spear 44, stoneAxe 3 |
| 6 | transmit | no. 1 | 18 | 123 | 0 | - | 6 | 12 | 15 | 16 | 1 | boar 128, spores 100, kept 85 | berries 89, cleanWater 25, cookedMeat 3 | machete 106, spear 22, stoneAxe 3 |
| 7 | silence | no. 1 | 15 | 104 | 0 | - | 10 | 11 | 12 | 15 | 1 | boar 160, kept 142, warden 96, warmth 31, spores 25 | berries 86, cleanWater 20 | machete 73, spear 43, stoneAxe 4 |
| 8 | transmit | no. 1 | 19 | 137 | 0 | - | 4 | 7 | 17 | 19 | 1 | boar 160, kept 156, spores 75, warden 48, warmth 5 | berries 110, cleanWater 26 | machete 142, spear 28, stoneAxe 2 |
| 9 | silence | no. 1 | 13 | 88 | 0 | - | 8 | 8 | 12 | 13 | 0 | kept 130, boar 112, spores 50, warden 24, warmth 3 | berries 71, cleanWater 18, cookedMeat 1 | machete 82, spear 50, stoneAxe 4 |
| 10 | transmit | no. 1 | 16 | 112 | 0 | - | 7 | 9 | 10 | 13 | 1 | boar 192, kept 172, warden 72, warmth 29 | berries 91, cleanWater 21 | machete 118, spear 32, torch 2 |
| 11 | silence | no. 1 | 18 | 129 | 0 | - | 10 | 14 | 16 | 18 | 1 | kept 231, boar 224, spores 55, warden 24, warmth 17 | berries 87, cleanWater 26, cookedMeat 4 | machete 103, spear 55, stoneAxe 4 |
| 12 | transmit | no. 1 | 16 | 106 | 0 | - | 11 | 12 | 13 | 14 | 0 | boar 176, kept 136, spores 75, warden 48 | berries 90, cleanWater 21 | machete 85, spear 53, stoneAxe 4 |

- Minutes in a game, mean of 137: walking 51.0, looking for the way 8.9, gathering 3.8, building 2.6, eating and dressing wounds 1.2, fighting outside 8.5, in caves 7.9, standing 53.1. In the open and awake at night: 32.0. The bag was opened 227 times.
- What the Kept made of 226 evenings: watch 45, scout 90, probe 84, raid 7. The most interested at any dusk, middle of all games: 76 of 100. Trees felled: 41, rocks broken: 0.
- Raids: 7 in 12 games, 7 of which had one; the first on day 8 (6 to 16). Pieces broken by others: 1.0.

Lowest: hunger 50 (49), thirst 50 (47), warmth 0 (0). Health lost in a game, mean: the Kept 182, boars 160, the Warden 74, spores 57, cold 17. Nobody died, two were taken alive and got out.

**What hangs on the minute by the fire.** The same twelve games, but it goes to bed as soon as it is dark (`sitsUp: 0` for the newcomer in `src/data/bot.ts`):

| | With the minute | Without |
|---|---:|---:|
| Games with a raid | 7 of 12 | 2 of 12 |
| Evenings: watch, scout, probe, raid | 45, 90, 84, 7 | 108, 75, 20, 3 |
| Day at the end | 18 (13 to 23) | 16 (13 to 20) |
| Minutes, middle (from to) | 123 (88 to 164) | 75 (61 to 94) |
| Awake in the dark outside, minutes a game | 32 | 1 |

It is not the minute itself. The first of the Kept come soon after dark, and nobody can sleep while one is near. So whoever is still up then is often up for most of the night, with the fire burning. **Nobody knows which of the two a person does,** so all that is said here about raids for "somebody who plays normally" and about the length of a game goes for those who stay up.

### Three and ten days

| Style | Seeds | Lived 3 days | Did all that is expected in 3 days | Raids |
|---|---|---:|---:|---:|
| Careful | 1 to 20 | 20 of 20 | 20 | 0 |
| Careful | 21 to 25 | 5 of 5 | 5 | 0 |
| Awake all night | 21 to 25 | 5 of 5 | 5 | 0 |
| Careless | 21 to 25 | 5 of 5 | 5 | 0 |
| Reckless | 21 to 45 | 21 of 25 | 21 | 0 |
| Settler | 21 to 25 | 5 of 5 | 2, the others had not slept | 0 |
| Newcomer | 21 to 25 | 5 of 5 | 2, the others had not slept | 0 |

Ten days, careful, seeds 5 to 8: 4 of 4 lived and did everything, before and after. The reckless one lived in 24 of the same 25 games before #172 was in, and in 20 of 25 with it and the old spikes. So it is not the spikes, and three games in 25 may be chance.

## Raids

**Before:** no raid in 20 careful stories, none in 6 of the newcomer, none in six times fifteen days of the settler. The newcomer puts up a ring, fights some 50 times, keeps a fire and is awake in the dark for half an hour and more, and at dusk the Kept were only watching, on 145 of 145 evenings. The settler had 89 of 90 like that.
That is somebody who plays normally and never sees what section 5 describes, so it was a fault of the numbers.

The reason is a sum. A tree is 2.75. A day and a night at home took about 33 off, which is twelve trees, and an hour of walking about took more than anybody can add. The newcomer added about 11 on a day, the careful bot 8. Only somebody who fells ten trees a day for days on end got anywhere, and then every kill (9) brought the next group.

**After:**

| Who, in whole stories | Games | At dusk before: watch, scout, probe, raid | At dusk after | Games with a raid, before and after | First raid after |
|---|---:|---|---|---|---|
| Careful | 20 | 215, 0, 0, 0 | 91, 89, 19, 0 | 0 and 0 | - |
| Reckless, dies once | 6 | 119, 4, 2, 0 | 36, 50, 24, 8 | 0 and 5 | day 10 to 15 |
| Newcomer | 6 before, 12 after | 145, 0, 0, 0 | 45, 90, 84, 7 | 0 and 7 | day 6 to 16 |
| Newcomer who goes to bed at dark | 12 after | - | 108, 75, 20, 3 | 2 | day 9 and 10 |

The settler, 6 times 15 days: 89 watch and 1 scout before; 19 watch, 43 scout, 26 probe and 2 raids after.

And people who do nothing but live in a base, fell, keep a fire and fight whoever comes, awake all night (`tests/helpers/lives.ts`):

| Somebody who | Raids before | Raids after | First raid |
|---|---:|---:|---|
| fells 3 trees a day, no fire, no fights | 0 in 24 nights | 0 in 32 | - |
| fells 7, one fire, fights | 0 in 36 | 12 in 48 | day 5, 5, 8 and 9 |
| fells 16, three fires, fights | 3 in 24 | 9 in 24 | day 3, 3, 3 and 4 |

- **The quiet way through is intended** (section 5: noise and fire draw them, quiet and distance lose them), and it is still there. The careful bot has no raid in 20 stories. It has scouts on nearly half of its evenings now, so it learns that there is something to be quiet for.
- **Somebody who plays normally and stays up** has scouts within the first week, probes in the second, and in 7 of 12 stories one raid. The others stay just below it, between 66 and 75, so one evening with more noise is enough. **Whoever goes to bed at dark** has scouts on every third evening and one raid in 2 of 12 stories. A fire that burns at night is the strongest thing there is, so this hangs on how long people stay up.
- **Somebody who fells seven trees every day and never sleeps** has the first in the first or second week, and from then on one every second or third night. That is a lot, and it is what they do every day. After each there is a night without. Only one of the loudest had two nights in a row, once.
- **What a raid does** has the same rules as before, but often one more of them comes. How many is decided when they arrive, by the interest at that time: one more for every 9 points above 75. Between dusk and then a base with a fire used to lose three points and now gains a little.
  Somebody with 85 at dusk on day 4 met a Breaker and two Watchers, and now a Caller as well; on day 12 seven instead of six. Of the bots above nobody died in a raid. The forced raids under "Bases" are the measure of what one costs.
- **Tried and not taken.** Fading by 2.5 a minute at home and as much as before far away, all else as it was: the newcomer still had none in 12 stories. 3 for a fire instead of 4: 2 of 12, where 4 made it 5 (both before #172 was in). 9 for a kill as before: 20 raids in 48 nights for somebody who fells seven trees instead of 14, up to three nights in a row (worked out from recorded lives). No interest left at all after a raid: then a death would be a way to get rid of them, because the next survivor begins with up to 24.
- **What is not known** is how loud people are. The one person who has played had raids under the old numbers and called them tense but fair. They will have more of them now. How many, and after what, is a question for the next playtest.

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

**The boar** was no danger for the one person who has played, only food and hide. It is one for whoever hunts and is slow: it charges the newcomer about 25 times in a story and hits 10 times, which costs 160 health, twice as much as the Warden, and it ended four of the six reckless survivors. Careful players walk around it. It was left as it is.

**Vest and coat** halve what somebody loses to blows: given all 14 hides at the start, six careful bots lost 51 health in ten days, and 111 without them (measured for #28). They are paid for with the hunt. The newcomer kills 25 animals in a story and loses more health to boars than to the Warden, and even so only 4 of 12 had the vest at the end and 3 the coat. They were left as they are.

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
| spear | 9, 2.4, 43 s, 0 | 7, 3.6, 83 s, 0 | 8, 2.0, 95 s, 0 | 2, 1.6, 44 s, 0 | 1, 1.2, 34 s, 0 | 0, 0.3, 27 s, 0 | 7, 1.1, 27 s, 0 | 9, 3.1, 80 s, 0 |
| spear, clumsy | 23, 2.8, 48 s, 0 | 16, 3.5, 82 s, 0 | 15, 1.6, 84 s, 0 | 7, 1.9, 48 s, 0 | 5, 1.4, 38 s, 0 | 0, 0.3, 27 s, 0 | 13, 0.9, 23 s, 0 | 20, 3.4, 79 s, 0 |
| machete | 4, 0.5, 17 s, 0 | 10, 1.6, 45 s, 0 | 8, 1.0, 53 s, 0 | 4, 1.4, 38 s, 0 | 2, 1.1, 32 s, 0 | 0, 0.3, 27 s, 0 | 3, 0.4, 16 s, 0 | 8, 1.6, 44 s, 0 |
| bow | 0, 0.2, 12 s, 0 | 4, 1.9, 50 s, 0 | 1, 1.0, 51 s, 0 | 1, 1.1, 36 s, 0 | 0, 0.9, 30 s, 0 | 0, 0.3, 27 s, 0 | 0, 0.1, 11 s, 0 | 6, 2.1, 57 s, 0 |
| bow, clumsy | 2, 0.2, 12 s, 0 | 9, 2.5, 58 s, 0 | 7, 1.1, 53 s, 0 | 4, 1.1, 36 s, 0 | 2, 0.9, 30 s, 0 | 0, 0.3, 27 s, 0 | 2, 0.1, 11 s, 0 | 15, 2.2, 57 s, 0 |
| sits there | 100, 2.5, 41 s, 20 | 100, 3.2, 68 s, 20 | 100, 1.7, 76 s, 20 | 76, 2.5, 60 s, 14 | 52, 1.9, 46 s, 9 | 35, 0.8, 42 s, 7 | 90, 2.3, 38 s, 17 | 100, 3.1, 69 s, 20 |

Night 8, one Watcher more:

| Player | no walls | wood | stone | wood, one row of spikes | wood, two rows | stone, two rows | no walls, two rows | wood, three fires |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| spear | 13, 2.0, 40 s, 0 | 9, 3.9, 86 s, 0 | 6, 1.9, 91 s, 0 | 3, 1.4, 43 s, 0 | 1, 1.1, 34 s, 0 | 0, 0.3, 27 s, 0 | 6, 1.0, 24 s, 0 | 10, 3.4, 80 s, 0 |
| spear, clumsy | 32, 3.2, 53 s, 0 | 24, 3.5, 80 s, 0 | 20, 1.9, 94 s, 0 | 9, 1.4, 43 s, 0 | 6, 1.1, 35 s, 0 | 3, 0.3, 28 s, 0 | 18, 2.0, 35 s, 0 | 20, 3.9, 84 s, 0 |
| machete | 5, 0.3, 16 s, 0 | 12, 1.8, 47 s, 0 | 12, 1.0, 58 s, 0 | 8, 1.2, 39 s, 0 | 5, 0.9, 32 s, 0 | 1, 0.3, 26 s, 0 | 4, 0.3, 14 s, 0 | 9, 1.6, 45 s, 0 |
| bow | 0, 0.2, 14 s, 0 | 3, 1.8, 49 s, 0 | 3, 1.1, 56 s, 0 | 2, 1.1, 36 s, 0 | 1, 0.8, 31 s, 0 | 0, 0.3, 26 s, 0 | 1, 0.1, 12 s, 0 | 6, 2.0, 55 s, 0 |
| bow, clumsy | 8, 0.2, 15 s, 0 | 11, 2.0, 53 s, 0 | 9, 1.0, 55 s, 0 | 5, 1.1, 36 s, 0 | 3, 0.8, 31 s, 0 | 1, 0.3, 26 s, 0 | 8, 0.1, 13 s, 0 | 25, 2.5, 63 s, 0 |
| sits there | 100, 2.4, 37 s, 20 | 100, 2.9, 64 s, 20 | 100, 1.6, 76 s, 20 | 80, 2.3, 58 s, 15 | 56, 1.8, 46 s, 10 | 35, 0.8, 42 s, 7 | 82, 1.8, 32 s, 15 | 100, 3.0, 65 s, 20 |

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
| Three fires inside | the Kept fear light, but not on a raid, so it is no protection there. It costs somebody with a spear or a machete about as much health as one fire does, and an archer more, and it draws more interest. It keeps those who probe away from the walls |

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

**The brief asks for 3 to 5 hours. The estimate is a little under 3 hours in the middle, and between one and a half and a little over 5.** So the target is not shown to be met, and it may well be missed. Nobody's playing time has been recorded yet, and nothing here can stand in for that. **What to do about it is a question for chz160: #198.**

What was measured, in minutes of play to the end (for the newcomer without a ring take `settles` out of the newcomer in `src/data/bot.ts`, and for the one who goes to bed at dark set `sitsUp` to 0):

| Who | Games | Day at the end | Minutes, middle (from to) |
|---|---:|---:|---:|
| Careful: knows everything, goes from cave to cave | 20 | 10 (7 to 10) | 42 (32 to 48) |
| Newcomer with a ring of walls, who goes to bed at dark | 12 | 16 (13 to 20) | 75 (61 to 94) |
| Newcomer who goes to the caves without a ring, and stays up | 6 | 16 (13 to 24) | 108 (89 to 157) |
| Newcomer who builds the ring first, and stays up | 12 | 18 (13 to 23) | 123 (88 to 164) |
| Reckless, dies once and goes on as somebody else | 6 | 18 (17 to 22) | 108 (99 to 128) |

Where the minutes of a game go, mean, with two days after the end:

| | Careful | Ring, to bed at dark | No ring, stays up | Ring, stays up |
|---|---:|---:|---:|---:|
| Walking | 19.2 | 39.5 | 45.5 | 51.0 |
| Looking for the way | 9.5 | 8.2 | 9.1 | 8.9 |
| Gathering | 2.7 | 3.5 | 3.7 | 3.8 |
| Building | 2.1 | 2.5 | 2.5 | 2.6 |
| Eating, dressing wounds | 0.5 | 0.9 | 1.1 | 1.2 |
| Fighting outside | 2.4 | 7.1 | 9.0 | 8.5 |
| In caves | 8.8 | 8.1 | 9.1 | 7.9 |
| Standing: waiting, deciding, at the fire | 5.2 | 16.6 | 51.0 | 53.1 |
| Of all that, awake in the dark outside | 0.7 | 1.3 | 30.6 | 32.0 |
| Times that the bag was opened | 97 | 186 | 218 | 227 |

What a person needs, put together from that. All minutes:

| Part | Low | Middle | High | Where it comes from |
|---|---:|---:|---:|---|
| Walking, gathering, building, fighting, caves, waiting | 75 | 108 | 164 | **measured** with the three newcomers: the middle of the quickest, the middle of the one between, and the longest game. How slow it sees, decides and turns home, and how long it stays up, is **assumed** |
| In the bag and at the workbench, where the world stops | 8 | 10 | 20 | the number of times is **measured**, 3 s for each is **assumed** |
| Reading and scenes | 8 | 15 | 20 | **counted**: about 2,050 words in clues, talks and hints, and 3 minutes of scenes. How fast somebody reads, or whether at all, is **assumed** |
| Getting lost, trying things, looking at the island | 0 | 15 | 45 | **assumed.** The bot remembers every place that it has seen |
| Dying or being taken, and coming back | 0 | 15 | 60 | one death cost the reckless bot about half of its game. How often people die is **assumed** |
| **Together** | **91** | **163** | **309** | **1.5, 2.7 and 5.2 hours** |

**How wrong it may be.** The last two lines before the sum are guesses, and together they are nearly twice what is missing to 3 hours. The first line hangs on whether somebody stays up after dark, which is 48 minutes, and somebody who likes to build needs hours more. A repair of the bot's bag alone (#172) took 30 minutes off it, so the measured part has an error of that size too.
The one person who has played was on the island for more than a day before Cinder Ridge, and that says only that people are slower than the careful bot.

**Against section 13:**

| | Expected on day | Newcomer without a ring | With a ring | Careful |
|---|---|---:|---:|---:|
| Tidewell | 3 to 4 | 4 (3 to 5) | 10 (4 to 14) | 3 |
| Rootcellar | 9 to 12 | 9 (5 to 13) | 12 (7 to 16) | 6 (5 to 7) |
| Sump | 17 to 22 | 12 (10 to 15) | 14 (10 to 17) | 7 (6 to 8) |
| Choir | 25 and later | 15 (13 to 16) | 16 (13 to 20) | 8 (7 to 9) |

The first half fits. **The second half is what is too quick:** the Sump comes two or three days after the Rootcellar and the Choir as soon again after that, where eight each were expected. The reason is plain. A cave asks for one thing, and that lies in the cave before it. Somebody who comes back from the Rootcellar with the pick in the bag, fed and armed, has nothing left to do on the island before the Sump.

**Why no number was changed for it.** Every number that would make it longer makes somebody do again what they can do already: dearer recipes, more strokes for a tree, a slower walk, more health for the Kept, longer nights. That is what section 13 calls padding. What would honestly fill those days is something new to do between the caves, and that is a decision about the game and not about its numbers. The choices are:

1. **Ask first.** On which day did somebody finish, and how many hours had they played? The day alone does not tell it: one is about 5 minutes for whoever goes to bed at dark, and 7 for whoever stays up, without the time in menus. If it was three hours or more, all is well.
2. **Let 2 to 3 hours be right** for a first playthrough, and change the brief and section 13.
3. **Give the Sump and the Choir something to prepare for on the island,** with an issue of its own.

Recommended is 1, with the playtest that is already open (#49), and 3 if people finish in clearly less than three hours. **It is asked in #198,** which stays open until chz160 has answered.
