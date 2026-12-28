# Progress

Read this first in a fresh session, then the open `v1` issues. GitHub Issues is the source of truth.

**Milestone:** 2 (Survive). Milestone 1 (Feel) is done, and Noah has played it: see #44 for the answers and #67 for what follows from them.
**Preview:** https://still-transmitting-preview.chz160.workers.dev
**Production:** not deployed. That is #43, at the end.

## What works
- One test island with day and night, a player to steer with a thumb, and a context button that chops, gathers, picks up, opens and attacks.
- A Watcher that stalks, feints and strikes behind a raised arm. The player has fists and a dodge.
- Hunger, thirst and warmth, which weaken the player well before they kill.
- The bag: eat, drink, take in hand, set the quick item and drop. A second tab makes things, and says what is missing for the rest.
- Full screen and landscape, pausing for a call or a turned phone, recovery from a lost picture, and picture quality that adjusts itself.

**In the simulation and tested, but out of a player's reach until #13 and #14:** everything that needs a fire, a workbench or a drying rack.

## What comes next
Building (#13, #14), sleep and saves (#15), the automated player (#16).
The other Kept (#17) are being built early because they depend on nothing else.

## Known limits
- On Noah's phone the first milestone ran well and stayed cool, but there are no numbers yet. The pause menu can show them; ask at #41 at the latest.
  Emulated numbers say nothing about a phone.
- There are no saves until #15. State fields may change shape without a migration until then, and not after
  (`docs/DECISIONS.md`).
- Every issue that adds structures or animals must add them to the heaviest scene in `tests/e2e/budgets.spec.ts`.

## To ask at the next playtest
- The bag: is everything in reach of the thumbs, and are the pictures clear without their names?
- The phone's back gesture with the bag open: it should close the bag or show the pause page. Only a real phone can tell.
- Nobody has listened to the new sounds yet: the warning of a low need, and a torch going out.
- Holding Attack with bare hands and never dodging costs about 60 of 100 health against one Watcher. It was about 86 before the step in that
  makes every offered blow land (#62). Is a first fight still dangerous enough?

## How to work here
- One worktree and branch per issue. When approved branches overlap, merge them into one another in merge order, let CI and a different
  agent check the exact result, then merge the pull requests in that order with merge commits.
- Browser tests must pass at about one frame a second: hold and step frames (`tests/helpers/page.ts`) rather than wait for real time.
- The built site is embedded in the Worker (`scripts/embed-site.mjs`), because uploading static assets failed from the build environment.
- After `npm run deploy:preview`: `BASE_URL=https://still-transmitting-preview.chz160.workers.dev npx playwright test smoke --trace off --workers=1`.
