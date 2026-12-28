# Progress

Read this first in a fresh session, then the open `v1` issues. GitHub Issues is the source of truth.

**Milestone:** 2 (Survive). Milestone 1 (Feel) is done, and Noah has played it: see #44 for the answers and #67 for what follows from them.
**Preview:** https://still-transmitting-preview.chz160.workers.dev
**Production:** not deployed. That is #43, at the end.

## What works
- One test island with day and night, a player to steer with a thumb, and a context button that chops, gathers, picks up, opens and attacks.
- The four Kept: Watcher, Caller, Breaker and Hollow, alone and in groups that circle, feint, carry off their fallen and lose their nerve.
  On the test island they come by the clock (`VISITS` in `src/data/enemies.ts`) until attention decides (#18). The player has fists and a dodge.
- Hunger, thirst and warmth, which weaken the player well before they kill. Berries and pond water are eaten and drunk with the quick button.
- The game saves by itself and comes back paused where it was left, also after the phone has closed the page. Damaged, full or missing storage is handled and
  said in plain words.
- Full screen and landscape, pausing for a call or a turned phone, recovery from a lost picture, and picture quality that adjusts itself.

**In the simulation and tested, but out of a player's reach until the bag opens (#12):** making things, and so weapons, the bow, torches and
mining (it needs a pick).

**In the simulation, drawn and tested, but without controls until #14:** building. All twelve pieces can be marked out, built with the context button,
repaired, used and taken down, but only a test can place one. Breakers break them, traps hurt the Kept, fires keep them out, and walls stop feet, sight,
blows and arrows. At night Breakers leave alone what stands in the light of a fire, until raids exist (#21).
Sleeping in a shelter works with the button too, but there is no shelter to reach before #14. Nobody attacks sleepers until attention exists (#18).

## What comes next
The bag (#12), controls for building (#14), the automated player (#16).

## Known limits
- On Noah's phone the first milestone ran well and stayed cool, but there are no numbers yet. The pause menu can show them; ask at #41 at the latest.
  Emulated numbers say nothing about a phone.
- Any change to the shape of the state now needs a version, a migration and a fixture: "Saves" in `docs/ARCHITECTURE.md` has the steps, and a test fails without them.
- Saving has only been tried in Chromium on a computer. Safari on an iPhone and a real phone call are for the playtest.
- When #18 brings attention, check the marks after waking: they must not lie under a button. #19 brings marks that keep clear of the controls.
- Every issue that adds structures or animals must add them to the heaviest scene in `tests/e2e/budgets.spec.ts`.

## To ask at the next playtest
- Nobody has listened to the new sounds yet: the warning of a low need, and a torch going out.
- Holding Attack with bare hands and never dodging costs about 60 of 100 health against one Watcher. It was about 86 before the step in that
  makes every offered blow land (#62). A player who stands still and does that while cold loses every time. Is a first fight still dangerous
  enough, and is being cold too hard on it?
- With a stone axe, holding Attack and never dodging now also beats most groups of two (#17), at the cost of about half to most of your
  health. Is that a fair price, or should it fail more often?
- After a phone call, or closing the browser and coming back: is everything as you left it?
- On the test island a Watcher is almost always within 14 m, so it has to be chased off before sleep. Is that fair, or a nuisance?

## How to work here
- One worktree and branch per issue. When approved branches overlap, merge them into one another in merge order, let CI and a different
  agent check the exact result, then merge the pull requests in that order with merge commits.
- Browser tests must pass at about one frame a second: hold and step frames (`tests/helpers/page.ts`) rather than wait for real time.
- The built site is embedded in the Worker (`scripts/embed-site.mjs`), because uploading static assets failed from the build environment.
- After `npm run deploy:preview`: `BASE_URL=https://still-transmitting-preview.chz160.workers.dev npx playwright test smoke --trace off --workers=1`.
