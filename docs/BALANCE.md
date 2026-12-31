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
| `ATTENTION.fades`, what time takes off the interest of the Kept, a minute | 3.5 | 2.5 | "Raids" below |
| `ATTENTION.fadesAway`, what distance takes off on top of that | 3.5 | 4.5 | so that far from home it is 7 as before: whoever keeps away and quiet is left alone as before |
| `bow`, seconds for a shot | 0.9 | 1.3 | "Weapons" |
| `driedMeat`, hunger | 30 | 50 | "Food" |

Nothing in the save has a new shape. A game that is going on takes the new numbers from the next start on.

## Raids

The careful bot had no raid in 20 stories before the change, and neither had the newcomer in 6, or the settler in six times fifteen days: on 450 evenings the Kept had made up their mind to come nearer than watching on one. So the question was whether it is the bots that are quiet or the numbers that are deaf.

Interest is a sum: a tree is about 2.75, a kill 9, a fire that burns all night 5, and a whole day and night at home took about 33 off. That is twelve trees a day before anything is left of it the next evening. The settler, who builds in stone, picks up loose stones and driftwood, which nobody hears, fells two or three trees a day and kills one of
the Kept every other day. Bots that do nothing but live, fell and fight in a base (`tests/helpers/lives.ts`) show where the line was:

| Somebody who | Nights | Raids before | Raids after | First |
|---|---:|---:|---:|---|
| fells 3 trees a day, no fire, no fights | 24, then 8 | 0 | 0 | - |
| fells 7, one fire all night, fights whoever comes | 36, then 48 | 0 | 6 | days 6 and 12, two of four seeds never |
| fells 11, otherwise the same | 20 | 4 | 5 | day 4 on one seed, never on the other |
| fells 16, three fires, fights | 12, then 24 | 2 | 5 | day 4 or 5, one of four seeds never |

Seven trees a day are what a ring of 45 wooden walls (180 wood) takes over five or six days. That is somebody who plays normally, and they never had a raid. Now one of two gets one within twelve days, and on many other evenings scouts or those who probe the walls come first, as signs: interest was at 25 or more on 27 of 48 dusks, instead of 7 of 36.
Two a minute (with 5 far away) was tried as well: the same person had raids in six of nine nights on one seed. That is not tension but siege.

- **The quiet way through is intended.** Section 5 of `GAME_DESIGN.md` says that noise and fire draw them and that distance and quiet lose them, and the careful bot does exactly that. It goes from cave to cave and never stays. It still has none, and should have none.
- **What a raid does** did not change, only how often it comes. The forced raids below are the measure of that.
- **What is not known** is how many trees people fell. The one person who has played had raids and called them tense but fair. How many, and after how much felling, is not on record. That is a question for the next playtest.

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

**The boar** costs the newcomer about as much health in a story as the Warden, over some 50 charges, and a careful player nothing. It is met where one hunts, and hides are what one hunts for. It was left as it is.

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
| Stone | nearly no health and half the pieces. It costs six stone for each wall and in fifteen days the settler had not finished the ring |
| Wood with spikes at the gates | the cheapest answer to a raid: over in half the time, a third of the pieces. They wear out and have to be mended |
| Three fires inside | the Kept fear light, but not on a raid, so it is no protection there and costs more health than the same ring with one fire. It keeps those who probe away from the walls, and draws more interest |

Whoever sits in the middle and does nothing is caught in every one of them, on 8 to 10 of 10 seeds. So a base helps somebody who defends it and replaces nobody.
