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

The bots of the first two, `careful` and `newcomer`, differ in this: the newcomer is slower to see and to decide, misses a quarter of the blows that come, carries less, comes home late, puts up a whole ring of wooden walls before it goes into any cave, hunts for hides and sits
by the fire for a minute before it goes to bed. The settler is as good as the careful one, but builds the ring in stone and hunts. In all of these the walking, the gathering, the building and the fights are measured. That somebody builds before they look for caves, and how long they sit by the fire, is **assumed**.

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

Nothing in the save has a new shape. A game that is going on takes the new numbers from the next start on. What it feels first is scouts and knocks on the walls on more evenings.

## Whole stories

Played on `cd18f32` by CI (careful, reckless) and by hand (newcomer), each to the end or for 40 days. Minutes are minutes of play on the clock of the game: nights that are slept through are not in them, and neither are pages that stop the world.

### Careful, 20 seeds

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | silence | no. 1 | 11 | 54 | 0 | - | 3 | 7 | 10 | 11 | 0 | kept 72, spores 70, warmth 24 | berries 39, cleanWater 19, cookedMeat 6 | machete 57, spear 2, torch 2 |
| 2 | transmit | no. 1 | 11 | 50 | 0 | - | 3 | 6 | 8 | 9 | 0 | spores 85, kept 50 | berries 49, cleanWater 17, cookedMeat 2 | machete 51 |
| 3 | silence | no. 1 | 12 | 55 | 0 | - | 3 | 6 | 11 | 12 | 0 | warden 48, spores 25, warmth 24, kept 14 | berries 62, cleanWater 18 | machete 56 |
| 4 | transmit | no. 1 | 10 | 43 | 0 | - | 3 | 6 | 7 | 8 | 0 | spores 80, warden 72, kept 42, warmth 3 | berries 48, cleanWater 16, cookedMeat 1 | machete 64, spear 1 |
| 5 | silence | no. 1 | 9 | 41 | 0 | - | 3 | 6 | 7 | 9 | 0 | spores 75, warden 24 | berries 48, cleanWater 14 | machete 65 |
| 6 | transmit | no. 1 | 9 | 39 | 0 | - | 3 | 5 | 6 | 7 | 0 | kept 63, spores 50, warden 24 | berries 38, cleanWater 15, cookedMeat 3 | machete 59 |
| 7 | silence | no. 1 | 8 | 37 | 0 | - | 3 | 7 | 7 | 8 | 0 | spores 65, warden 48, kept 45 | berries 44, cleanWater 13 | machete 57, torch 2 |
| 8 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 7 | 7 | 8 | 0 | kept 49, spores 35 | berries 52, cleanWater 15 | machete 48 |
| 9 | silence | no. 1 | 8 | 38 | 0 | - | 3 | 6 | 7 | 8 | 0 | spores 150, kept 69 | berries 37, cleanWater 14, cookedMeat 2 | machete 68 |
| 10 | transmit | no. 1 | 12 | 57 | 0 | - | 3 | 7 | 8 | 10 | 0 | warden 96, spores 95, warmth 50, kept 37 | berries 52, cleanWater 19, cookedMeat 3 | machete 54, spear 1 |
| 11 | silence | no. 1 | 10 | 45 | 0 | - | 3 | 7 | 9 | 10 | 0 | kept 95, spores 50, warden 48 | berries 42, cleanWater 17, cookedMeat 3 | machete 58 |
| 12 | transmit | no. 1 | 11 | 48 | 0 | - | 3 | 6 | 8 | 9 | 0 | spores 65, kept 42, warden 24 | berries 47, cleanWater 18, cookedMeat 3 | machete 52 |
| 13 | silence | no. 1 | 8 | 37 | 0 | - | 3 | 7 | 7 | 8 | 0 | warden 48, kept 47, spores 35 | berries 44, cleanWater 13 | machete 52 |
| 14 | transmit | no. 1 | 11 | 48 | 0 | - | 3 | 7 | 8 | 9 | 0 | spores 75, warden 48, kept 23 | berries 53, cleanWater 17, cookedMeat 1 | machete 59, spear 1 |
| 15 | silence | no. 1 | 7 | 35 | 0 | - | 3 | 5 | 6 | 7 | 0 | warden 96, spores 90, kept 50 | berries 37, cleanWater 12, cookedMeat 1 | machete 57, torch 2 |
| 16 | transmit | no. 1 | 10 | 45 | 0 | - | 3 | 7 | 7 | 8 | 0 | warden 72, spores 40, kept 27 | berries 53, cleanWater 15 | machete 60, hands 2 |
| 17 | silence | no. 1 | 8 | 37 | 0 | - | 3 | 6 | 7 | 8 | 0 | kept 49, warden 24, warmth 24, spores 20 | berries 44, cleanWater 13 | machete 48, torch 2, spear 1 |
| 18 | transmit | no. 1 | 11 | 51 | 0 | - | 3 | 6 | 8 | 9 | 0 | spores 100, kept 64, warmth 24, warden 24 | berries 43, cleanWater 19, cookedMeat 5 | machete 62 |
| 19 | silence | no. 1 | 10 | 47 | 0 | - | 3 | 8 | 8 | 10 | 0 | spores 85, warden 72, kept 57 | berries 48, cleanWater 16, cookedMeat 2 | machete 61 |
| 20 | transmit | no. 1 | 14 | 66 | 0 | - | 3 | 7 | 11 | 12 | 0 | warden 72, kept 63, spores 30 | berries 69, cleanWater 21, cookedMeat 1 | machete 64, torch 2 |

- Minutes in a game, mean of 56: walking 23.9, looking for the way 9.4, gathering 2.6, building 2.2, eating and dressing wounds 0.6, fighting outside 3.2, in caves 8.2, standing 5.6. In the open and awake at night: 0.7. The bag was opened 114 times.
- What the Kept made of 222 evenings: watch 116, scout 97, probe 9, raid 0. The most interested at any dusk, middle of all games: 45 of 100. Trees felled: 28, rocks broken: 0.
- Raids: 0 in 20 games, 0 of which had one. Pieces broken by others: 0.0.

Lowest that a need fell to, middle of the 20 games and the lowest of all: hunger 66 (56), thirst 51 (49), warmth 10 (0). **Nobody died.** Health lost in a game, mean: to spores 66, the Kept 48, the Warden 42, cold 7. Before the change: 20 of 20 as well, on day 10 (8 to 11) after 45 (35 to 54) minutes, with 67, 47, 42 and 1.

### Reckless, 6 seeds

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | silence | no. 2 | 21 | 125 | 1 | day 9: warmth | 11 | 13 | 20 | 21 | 0 | spores 140, kept 121, boar 64, warden 48, warmth 36 | berries 104, cleanWater 28 | spear 57, machete 50, stoneAxe 8 |
| 2 | transmit | no. 2 | 16 | 94 | 1 | day 7: kept | 9 | 13 | 15 | 16 | 0 | kept 172, warden 48, warmth 19, spores 10 | berries 78, cleanWater 22 | machete 58, spear 55 |
| 3 | silence | no. 2 | 22 | 129 | 1 | day 10: boar | 12 | 14 | 21 | 22 | 0 | kept 179, spores 45, boar 37, warmth 30 | berries 108, cleanWater 29 | spear 55, machete 53 |
| 4 | transmit | no. 2 | 20 | 115 | 1 | day 7: kept | 10 | 16 | 17 | 18 | 1 | kept 184, spores 85, warden 48, warmth 16, boar 16 | berries 97, cleanWater 28 | machete 72, spear 49, stoneAxe 4 |
| 5 | silence | no. 2 | 17 | 98 | 1 | day 7: boar | 9 | 14 | 16 | 17 | 1 | warden 240, kept 192, spores 95, boar 39, warmth 26 | berries 83, cleanWater 24 | machete 64, spear 50 |
| 6 | transmit | no. 2 | 23 | 137 | 1 | day 11: boar | 14 | 15 | 20 | 21 | 0 | kept 186, boar 73, warden 72, spores 30, warmth 18 | berries 114, cleanWater 30 | machete 57, spear 55 |

- Minutes in a game, mean of 126: walking 61.8, looking for the way 12.1, gathering 6.5, building 3.7, eating and dressing wounds 1.2, fighting outside 8.4, in caves 8.7, standing 24.0. In the open and awake at night: 21.2. The bag was opened 254 times.
- What the Kept made of 125 evenings: watch 45, scout 58, probe 19, raid 3. The most interested at any dusk, middle of all games: 69 of 100. Trees felled: 61, rocks broken: 0.
- Raids: 2 in 6 games, 2 of which had one; the first on day 12 (11 to 12). Pieces broken by others: 0.2.

Lowest: hunger 25, thirst 25, warmth 0. Every first survivor died, and **every one who came after them finished.** Before the change 6 of 6 as well, on day 21 (16 to 24) after 118 (96 to 142) minutes.

### Newcomer, 12 seeds

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | silence | no. 1 | 18 | 123 | 0 | - | 14 | 16 | 17 | 18 | 0 | boar 156, kept 125, warden 72, spores 40 | berries 97, cleanWater 24, cookedMeat 1 | spear 74, machete 64 |
| 2 | transmit | no. 1 | 20 | 134 | 1 | - | 11 | 12 | 13 | 15-18 | 0 | kept 307, boar 192, warden 168, spores 155, warmth 10 | berries 108, cleanWater 25 | machete 89, spear 63, torch 2 |
| 3 | silence | no. 1 | 20 | 137 | 0 | - | 11 | 14 | 15 | 20 | 0 | boar 136, spores 80, warden 72, warmth 56, kept 34 | berries 101, cleanWater 28, cookedMeat 3 | machete 86, spear 34, stoneAxe 5 |
| 4 | transmit | no. 1 | 23 | 164 | 0 | - | 7 | 10 | 12 | 14 | 1 | kept 270, warden 144, boar 136, warmth 75, spores 35 | berries 122, cleanWater 31, cookedMeat 2 | machete 169, spear 43, stoneAxe 3 |
| 5 | silence | no. 1 | 16 | 111 | 0 | - | 10 | 12 | 13 | 16 | 0 | kept 152, boar 80, spores 70, warden 48 | berries 88, cleanWater 22, cookedMeat 1 | machete 84, spear 56, stoneAxe 3 |
| 6 | transmit | no. 1 | 18 | 123 | 0 | - | 6 | 12 | 15 | 16 | 1 | boar 128, spores 100, kept 85 | berries 89, cleanWater 25, cookedMeat 3 | machete 106, spear 22, stoneAxe 3 |
| 7 | silence | no. 1 | 17 | 118 | 0 | - | 11 | 12 | 15 | 17 | 1 | boar 192, kept 139, warden 96, spores 70 | berries 96, cleanWater 23 | machete 85, spear 53, stoneAxe 4 |
| 8 | transmit | no. 1 | 17 | 124 | 0 | - | 4 | 7 | 15 | 17 | 1 | kept 171, boar 160, warden 144, spores 55 | berries 87, cleanWater 24, cookedMeat 3 | machete 127, spear 28, stoneAxe 2 |
| 9 | silence | no. 1 | 13 | 88 | 0 | - | 8 | 8 | 12 | 13 | 0 | kept 130, boar 112, spores 50, warden 24, warmth 3 | berries 71, cleanWater 18, cookedMeat 1 | machete 82, spear 50, stoneAxe 4 |
| 10 | transmit | no. 1 | 17 | 116 | 0 | - | 12 | 13 | 14 | 15 | 0 | kept 156, warden 54, spores 50, boar 48 | berries 84, cleanWater 24, cookedMeat 3 | machete 61, spear 56 |
| 11 | silence | no. 1 | 18 | 132 | 0 | - | 10 | 11 | 17 | 18 | 1 | boar 216, kept 165, warden 126, spores 15, warmth 4 | berries 100, cleanWater 25, cookedMeat 1 | machete 124, spear 52, stoneAxe 4 |
| 12 | transmit | no. 1 | 17 | 111 | 0 | - | 11 | 12 | 13 | 15 | 0 | boar 208, kept 92, warden 72, spores 45 | berries 82, cleanWater 23, cookedMeat 3 | machete 79, spear 53, stoneAxe 4 |

- Minutes in a game, mean of 138: walking 52.5, looking for the way 8.5, gathering 3.7, building 2.6, eating and dressing wounds 1.2, fighting outside 7.9, in caves 8.1, standing 53.3. In the open and awake at night: 32.5. The bag was opened 225 times.
- What the Kept made of 226 evenings: watch 41, scout 87, probe 93, raid 5. The most interested at any dusk, middle of all games: 74 of 100. Trees felled: 41, rocks broken: 0.
- Raids: 5 in 12 games, 5 of which had one; the first on day 7 (6 to 12). Pieces broken by others: 0.4.

Lowest: hunger 50 (49), thirst 53 (49), warmth 0 (0). Health lost in a game, mean: the Kept 152, boars 147, the Warden 85, spores 64, cold 12.

**These twelve were played with pull request #175 (#172) joined by hand, because it was still open.** It mends how the bot handles a full bag. Without it 4 of 12 get stuck at that and do not finish, and the others take 152 minutes in the middle instead of 123, which is time of the bot and not of the game. Once #172 is in main, measure again with the commands above.

### Three and ten days

| Style | Seeds | Lived 3 days | Did all that is expected in 3 days | Raids |
|---|---|---:|---:|---:|
| Careful | 1 to 20 | 20 of 20 | 20 | 0 |
| Careful | 21 to 25 | 5 of 5 | 5 | 0 |
| Awake all night | 21 to 25 | 5 of 5 | 5 | 0 |
| Careless | 21 to 25 | 5 of 5 | 5 | 0 |
| Reckless | 21 to 25 | 5 of 5 (4 before) | 5 | 0 |
| Settler | 21 to 25 | 5 of 5 | 4, the other had not slept | 0 |
| Newcomer | 21 to 25 | 5 of 5 | 2, the others had not got so far | 0 |

Ten days, careful, seeds 5 to 8: 4 of 4 lived and did everything, before and after.

## Raids

**Before:** no raid in 20 careful stories, none in 6 of the newcomer, none in six times fifteen days of the settler. The newcomer puts up a ring, fights some 50 times, keeps a fire and is awake in the dark for half an hour and more, and at dusk the Kept were only watching, on 145 of 145 evenings. The settler had 89 of 90 like that.
That is somebody who plays normally and never sees what section 5 describes, so it was a fault of the numbers.

The reason is a sum. A tree is 2.75. A day and a night at home took about 33 off, which is twelve trees, and an hour of walking about took more than anybody can add. The newcomer added about 11 on a day, the careful bot 8. Only somebody who fells ten trees a day for days on end got anywhere, and then every kill (9) brought the next group.

**After:**

| Who, in whole stories | Games | At dusk before: watch, scout, probe, raid | At dusk after | Games with a raid, before and after | First raid after |
|---|---:|---|---|---|---|
| Careful | 20 | 215, 0, 0, 0 | 116, 97, 9, 0 | 0 and 0 | - |
| Reckless, dies once | 6 | 119, 4, 2, 0 | 45, 58, 19, 3 | 0 and 2 | day 11 and 12 |
| Newcomer | 6 before, 12 after | 145, 0, 0, 0 | 41, 87, 93, 5 | 0 and 5 | day 6 to 12 |

The settler, 6 times 15 days: 89 watch and 1 scout before; 25 watch, 44 scout, 20 probe and 1 raid after.

And people who do nothing but live in a base, fell, keep a fire and fight whoever comes, awake all night (`tests/helpers/lives.ts`):

| Somebody who | Raids before | Raids after | First raid |
|---|---:|---:|---|
| fells 3 trees a day, no fire, no fights | 0 in 24 nights | 0 in 32 | - |
| fells 7, one fire, fights | 0 in 36 | 12 in 48 | day 5, 5, 8 and 9 |
| fells 16, three fires, fights | 3 in 24 | 9 in 24 | day 3, 3, 3 and 4 |

- **The quiet way through is intended** (section 5: noise and fire draw them, quiet and distance lose them), and it is still there. The careful bot has no raid in 20 stories. It has scouts on nearly half of its evenings now, so it learns that there is something to be quiet for.
- **Somebody who plays normally** has scouts within the first week, probes in the second, and in 5 of 12 stories one raid. Most of the others stay just below it, between 60 and 75, so one evening with more noise is enough.
- **Somebody who fells seven trees every day and never sleeps** has the first in the first or second week, and from then on one every second or third night. That is a lot, and it is what they do every day. After each there is a night without. Only one of the loudest had two nights in a row, once.
- **What a raid does** has not changed, only how often it comes. Of those bots nobody died in one. The forced raids under "Bases" are the measure of that.
- **Tried and not taken.** Fading by 2.5 a minute at home and as much as before far away, all else as it was: the newcomer still had none in 12 stories. 3 for a fire instead of 4: 2 of 12. 9 for a kill as before: 20 raids in 48 nights for somebody who fells seven trees instead of 14, up to three nights in a row (worked out from recorded lives). No interest left at all after a raid: then a death would be a way to get rid of them, because the next survivor begins with up to 24.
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

**The bow was the fault.** At 0.9 s for a shot it put down two Watchers in 3 s without a scratch, and in a forced raid on a base it lost no health and two pieces on day 12, where the spear lost twelve points and ten pieces. Whoever has one needs nothing else. At 1.3 s it still wins every fight by day, which is right for something that takes resin, rope and feathers, but a raid of five gets through to it:
somebody clumsy lost 11 health and now 28, and the raid on day 12 costs 5 to 13 health, five pieces and a minute, like the machete. **By day and in the open it still loses the least health of all.** What the others have that it has not: they need no arrows and no second place in the bag, they work in the dark and around corners, and nobody can make a bow on the first day. At 1.7 s it would be worse than the spear in every raid and no reason to make it. Its damage was left alone: still one arrow for a hare and two for a deer. The price is that an arrow leaves the bow 0.55 s after the press instead of 0.38, and that a deer takes 35 s from the first step to the last arrow instead of 22; all 20 hunters still got theirs.

**The decoy** is not a weapon and was not used by the one person who has played. `tests/sim/decoy.test.ts` shows what it does: about ten seconds in which a Hollow is elsewhere, each time, and once for each of the others. Its numbers are not the reason that nobody uses it. The caves are where it pays, and there it has to be put on the quick button first.

**The boar** was no danger for the one person who has played, only food and hide. It is one for whoever hunts and is slow: it charges the newcomer about 26 times in a story and hits 9 times, which costs 147 health, more than the Warden, and it ended three of the six reckless survivors. Careful players walk around it. It was left as it is.

**Vest and coat** halve what somebody loses to blows: given all 14 hides at the start, six careful bots lost 51 health in ten days, and 111 without them (measured for #28). They are paid for with the hunt. The newcomer kills 25 animals in a story and loses more health to boars than to the Warden, and even so only 7 of 12 had the vest at the end and 4 the coat. They were left as they are.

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

One forced raid of four on the evening of day 4, on the same shelf in the Pinewood, by the same player. Each cell: health lost, pieces lost, seconds until it was over, and on how many of ten seeds they got the player.

| Player | no walls | wooden ring | stone ring | wooden ring, spikes at the gates | wooden ring, three fires |
|---|---:|---:|---:|---:|---:|
| spear | 12, 2.3, 37 s, 0 | 1, 4.7, 96 s, 0 | 0, 2.6, 111 s, 0 | 0, 1.4, 49 s, 0 | 13, 3.8, 92 s, 0 |
| spear, clumsy | 14, 1.4, 27 s, 0 | 8, 4.8, 98 s, 0 | 1, 2.4, 103 s, 0 | 3, 1.5, 50 s, 0 | 21, 3.7, 85 s, 0 |
| machete | 7, 0.6, 18 s, 0 | 8, 1.5, 42 s, 0 | 9, 1.0, 48 s, 0 | 6, 1.2, 47 s, 0 | 13, 1.8, 47 s, 0 |
| bow | 0, 0.2, 11 s, 0 | 0, 1.1, 39 s, 0 | 0, 1.0, 45 s, 0 | 0, 0.9, 45 s, 0 | 8, 2.4, 59 s, 0 |
| sits there | 100, 3.2, 46 s, 10 | 101, 3.7, 80 s, 10 | 100, 2.0, 83 s, 10 | 80, 2.9, 78 s, 8 | 100, 3.1, 69 s, 10 |

| What | What it is for |
|---|---|
| No walls | the raid is over soonest, because they come to the player at once and flee when half of them are down. It is the way for somebody who fights well, and costs the most health with a spear |
| Wood | less health than in an open camp for somebody with a spear. The walls themselves are what gets broken, and it takes much longer |
| Stone | nearly no health and half the pieces. It costs six stone for each wall: after fifteen days three of six settlers had their 40 walls, and the others 29 to 39 |
| Wood with spikes at the gates | the cheapest answer to a raid: over in half the time, a third of the pieces. They wear out and have to be mended |
| Three fires inside | the Kept fear light, but not on a raid, so it is no protection there and costs more health than the same ring with one fire. It keeps those who probe away from the walls, and draws more interest |

Whoever sits in the middle and does nothing is caught in every one of them, on 8 to 10 of 10 seeds. So a base helps somebody who defends it and replaces nobody.

## How long a first playthrough takes

**The brief asks for 3 to 5 hours. The estimate is a little under 3 hours in the middle, and between not quite 2 and a little over 5.** So the target is not shown to be met, and it may well be missed. Nobody's playing time has been recorded yet, and nothing here can stand in for that.

What was measured, in minutes of play to the end (the newcomers with #172 joined, see above; for the one without a ring, take `settles` out of the newcomer in `src/data/bot.ts`):

| Who | Games | Day at the end | Minutes, middle (from to) |
|---|---:|---:|---:|
| Careful: knows everything, goes from cave to cave | 20 | 10 (7 to 14) | 45 (35 to 66) |
| Newcomer who goes to the caves without a ring of walls | 6 | 15 (13 to 19) | 102 (89 to 127) |
| Newcomer who builds the ring first | 12 | 18 (13 to 23) | 123 (88 to 164) |
| Reckless, dies once and goes on as somebody else | 6 | 21 (16 to 23) | 125 (94 to 137) |

Where the minutes of a game go, mean, with two days after the end:

| | Careful | Newcomer | Newcomer with a ring |
|---|---:|---:|---:|
| Walking | 23.9 | 41.1 | 52.5 |
| Looking for the way | 9.4 | 9.2 | 8.5 |
| Gathering | 2.6 | 3.4 | 3.7 |
| Building | 2.2 | 2.4 | 2.6 |
| Eating, dressing wounds | 0.6 | 1.0 | 1.2 |
| Fighting outside | 3.2 | 8.1 | 7.9 |
| In caves | 8.2 | 7.9 | 8.1 |
| Standing: waiting, deciding, at the fire | 5.6 | 44.9 | 53.3 |
| Of all that, awake in the dark outside | 0.7 | 27.6 | 32.5 |
| Times that the bag was opened | 114 | 197 | 225 |

What a person needs, put together from that. All minutes:

| Part | Low | Middle | High | Where it comes from |
|---|---:|---:|---:|---|
| Walking, gathering, building, fighting, caves, waiting | 89 | 115 | 164 | **measured** with the newcomer, with and without the ring. How slow it sees, decides and turns home is **assumed** |
| In the bag and at the workbench, where the world stops | 8 | 10 | 20 | the number of times is **measured**, 3 s for each is **assumed** |
| Reading and scenes | 8 | 15 | 20 | **counted**: about 2,050 words in clues, talks and hints, and 3 minutes of scenes. How fast somebody reads, or whether at all, is **assumed** |
| Getting lost, trying things, looking at the island | 0 | 15 | 45 | **assumed.** The bot remembers every place that it has seen |
| Dying or being taken, and coming back | 0 | 15 | 60 | one death cost the reckless bot about half of its game. How often people die is **assumed** |
| **Together** | **105** | **170** | **309** | **1.8, 2.8 and 5.2 hours** |

**How wrong it may be.** The last two lines before the sum are guesses, and together they are three times what is missing to 3 hours. The first line hangs on the newcomer standing still for 45 minutes: somebody quicker is through in 90, somebody who likes to build needs hours. A repair of the bot's bag alone (#172) took 30 minutes off it, so the measured part has an error of that size too.
The one person who has played was on the island for more than a day before Cinder Ridge, and that says only that people are slower than the careful bot.

**Against section 13:**

| | Expected on day | Newcomer | Newcomer with a ring | Careful |
|---|---|---:|---:|---:|
| Tidewell | 3 to 4 | 4 (3 to 5) | 11 (4 to 14) | 3 |
| Rootcellar | 9 to 12 | 9 (5 to 13) | 12 (7 to 16) | 7 (5 to 8) |
| Sump | 17 to 22 | 12 (10 to 15) | 15 (12 to 17) | 8 (6 to 11) |
| Choir | 25 and later | 14 (13 to 17) | 16 (13 to 20) | 9 (7 to 12) |

The first half fits. **The second half is what is too quick:** the Sump comes three days after the Rootcellar and the Choir two after that, where eight each were expected. The reason is plain. A cave asks for one thing, and that lies in the cave before it. Somebody who comes back from the Rootcellar with the pick in the bag, fed and armed, has nothing left to do on the island before the Sump.

**Why no number was changed for it.** Every number that would make it longer makes somebody do again what they can do already: dearer recipes, more strokes for a tree, a slower walk, more health for the Kept, longer nights. That is what section 13 calls padding. What would honestly fill those days is something new to do between the caves, and that is a decision about the game and not about its numbers. The choices are:

1. **Ask first.** The day on which somebody finished is enough: a day is about 7 minutes. If it is 25 or later, all is well.
2. **Let 2 to 3 hours be right** for a first playthrough, and change the brief and section 13.
3. **Give the Sump and the Choir something to prepare for on the island,** with an issue of its own.

Recommended is 1 at the next playtest, and 3 if people finish before day 20.
