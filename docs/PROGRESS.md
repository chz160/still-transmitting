# Progress

Read this first in a fresh session, then the open `v1` issues. GitHub Issues is the source of truth.

**Milestone:** 2 (Survive). Milestone 1 (Feel) is done, and Noah has played it: see #44 for the answers and #67 for what follows from them.
**Preview:** https://still-transmitting-preview.chz160.workers.dev
**Production:** not deployed. That is #43, at the end.

## What works
- The island of the game (#23): five regions, 16 landmarks, four barred cave mouths, five landing points, and a map page in the bag that fills in
  as one walks. The small test island is only for tests now (`?map=test` in preview builds).
  Each of the four sites for a base has been tested with closed walls, gates and a full camp, and with visits and raids on it.
- Day and night, a player to steer with a thumb, and a context button that chops, gathers, picks up, opens and attacks.
- The four Kept: Watcher, Caller, Breaker and Hollow, alone and in groups that circle, feint, carry off their fallen and lose their nerve.
  They come by region and hour (`src/data/regions.ts`) until attention decides (#18). On the test island they come by the clock.
- Hunger, thirst and warmth, which weaken the player well before they kill. Berries and pond water are eaten and drunk with the quick button.
- The bag: eat, drink, take in hand, set the quick item and drop. A second tab makes things, and says what is missing for the rest. So the
  player can make and use tools, weapons, a bow and torches, and break rocks with a pick. The attack button shows what is in the hand.
- The game saves by itself, also what was done in the bag, and comes back paused where it was left, after the phone has closed the page too. What is known of the
  island stays known. Damaged, full or missing storage is handled and said in plain words, and a small sign stays up while nothing can be saved.
  A preview page with `?map=test` has a game of its own and does not touch the one on the island.
- Darkness and sight: a Kept is drawn only where there is light and nothing in the way. A hidden one is heard: treading, brushing through leaves, or
  a murmur of static while it stands still. Every sound that comes from somewhere has a mark that points there, and one that makes up its mind in the
  dark shows as a shape for a moment. This holds in every region of the island: landmarks hide what is behind them, and a Kept that one of them
  covers on the screen has its mark. By day a Watcher at its post can be seen nearly all the time, also in the thick of the Pinewood.
- Full screen and landscape, pausing for a call or a turned phone, recovery from a lost picture, and picture quality that adjusts itself.

**In the simulation and tested, but out of a player's reach:** what needs a fire, a workbench or a drying rack, because nothing can be built
yet (#14), and what needs hide or meat (until #26). The craft tab already works with the real pieces.

**In the simulation, drawn and tested on both maps, but without controls until #14:** building. All twelve pieces can be marked out, built with the context button,
repaired, used and taken down, but only a test can place one. Breakers break them, traps hurt the Kept, fires keep them out, and walls stop feet, sight,
blows and arrows. Blows against them are heard and marked, also when nobody can be seen. At night Breakers leave alone what stands in the light of a fire, until raids exist (#21).
Sleeping in a shelter works with the button too, but there is no shelter to reach before #14. Nobody attacks sleepers until attention exists (#18), and a night
that is slept through brings none of those who come by region and hour. On Cinder Ridge the cold wakes whoever sleeps without a fire close by.

## The automated player
`npm run bot -- --seeds 20` plays three days on twenty seeds with the inputs of a person, prints a table, and fails if the game breaks or fewer than 18 of
them do everything and live. CI runs it. `--style all` compares three ways to play, `--map test` uses the small map, and `--seed 7` tells what one of them does.
On the island, seeds 1 to 20, when #16 was finished. The numbers are about the bot and say nothing about fun. The last three are means:

| | lived | health lost to blows | Kept put down | nights slept |
|---|---:|---:|---:|---:|
| careful | 20 | 0 | 0.1 | 3.0 |
| wakeful: careful, but never sleeps | 20 | 7 | 3.0 | 0 |
| careless | 20 | 40 | 4.3 | 1.8 |

- **Nothing threatens a careful bot in the first three days.** Watchers leave when it walks up to them, and whoever sleeps skips the night, because nobody
  attacks sleepers until #18. Look at this again with #18 and #21, and for the balance (#40).
- It does not make the club, bow, arrows, herb tea, stew, dried meat and stone walls by itself yet. All but the last two were made in a trial with those goals
  added. What needs hide has to wait for #26.
- By the second evening tools and supplies take 11 of the 14 places in its bag, which leaves little room for the parts of a bow. In that trial one of two bots
  never got one together in four days, because it did not think of leaving things in the box.
- What lies on the ground, and a storage box, get the button before plants do. Whatever is thrown out of a full bag beside a tree is then in the way of chopping
  it, and a fern beside the box can only be reached from the far side. The bot walks around. See whether people mind.

## What comes next
Controls for building (#14).

## Known limits
- On Noah's phone the first milestone ran well and stayed cool, but there are no numbers yet. The pause menu can show them; ask at #41 at the latest.
  Emulated numbers say nothing about a phone.
- Any change to the shape of the state now needs a version, a migration and a fixture: "Saves" in `docs/ARCHITECTURE.md` has the steps, and a test fails without them.
- Saving has only been tried in Chromium on a computer. Safari on an iPhone and a real phone call are for the playtest.
- When #18 brings attention, look at the marks after waking to an attack in a real game. Until then only tests bring attackers.
- Every issue that adds structures or animals must add them to the heaviest scene in `tests/e2e/budgets.spec.ts`. Whatever is tall enough to hide
  a person has to be known to `sees` and to `engine.covered` (`docs/ARCHITECTURE.md`).

## To ask at the next playtest
- The island: can you tell at a glance which region you are in, do you find your way back, and is any walk too long or too empty?
- The beacon's glow at the edge of the screen at night: does it help, or does it distract?
- The bag: is everything in reach of the thumbs, and are the pictures clear without their names?
- Was it clear that an axe or a pick works from the bag, but a weapon has to be taken in hand?
- The attack button shows the weapon only while a Kept is in reach. Is that soon enough to notice a wrong one?
- The phone's back gesture with the bag open: it should close the bag or show the pause page. Only a real phone can tell.
- Nobody has listened to the new sounds yet: the warning of a low need, a torch going out, and the three of hidden Kept: a tread, leaves that are
  brushed, and a murmur of static. Can they be told apart on the phone's speaker, and can one hear which side they come from?
- The marks at the edge of the screen: is it clear without an explanation what the pale drop, the larger one and the red one with the exclamation
  mark mean? Are there too many, and do they ever get in the way of the thumbs?
- Kept that hide behind trees or in the dark: is that tense, or does it feel unfair? Did one ever hit you without a warning that you noticed?
- Holding Attack with bare hands and never dodging costs about 60 of 100 health against one Watcher. It was about 86 before the step in that
  makes every offered blow land (#62). A player who stands still and does that while cold loses every time. Is a first fight still dangerous
  enough, and is being cold too hard on it?
- With a stone axe, holding Attack and never dodging now also beats most groups of two (#17), at the cost of about half to most of your
  health. Is that a fair price, or should it fail more often?
- After a phone call, or closing the browser and coming back: is everything as you left it?
- Nobody can lie down with a Kept within 14 m: it has to be chased off or lost first. Is that fair, or a nuisance? (Needs #14.)

## How to work here
- One worktree and branch per issue. When approved branches overlap, merge them into one another in merge order, let CI and a different
  agent check the exact result, then merge the pull requests in that order with merge commits.
- Browser tests must pass at about one frame a second: hold and step frames (`tests/helpers/page.ts`) rather than wait for real time.
- The built site is embedded in the Worker (`scripts/embed-site.mjs`), because uploading static assets failed from the build environment.
- After `npm run deploy:preview`: `BASE_URL=https://still-transmitting-preview.chz160.workers.dev npx playwright test smoke --trace off --workers=1`.
