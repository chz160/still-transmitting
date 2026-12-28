# Progress

Read this first in a fresh session, then the open `v1` issues. GitHub Issues is the source of truth.

**Milestone:** 1 (Feel) is built. Its playtest is #44: when the preview is deployed, an issue labeled `playtest` asks Noah about it.
Milestone 2 (Survive) is under way.
**Preview:** https://still-transmitting-preview.chz160.workers.dev
**Production:** not deployed. That is #43, at the end.

## What works
- One test island with day and night, a player to steer with a thumb, and a context button that chops, gathers, picks up, opens and attacks.
- A Watcher that stalks, feints and strikes behind a raised arm. The player has fists and a dodge.
- Full screen and landscape, pausing for a call or a turned phone, recovery from a lost picture, and picture quality that adjusts itself.

**In the simulation and tested, but out of a player's reach until #11 and #12:** weapons, the bow, torches, and mining (it needs a pick).
Nothing on the island gives a tool, and the bag does not open yet.

## What comes next
Needs (#10), items and recipes (#11), the bag (#12), building (#13, #14), sleep and saves (#15), the automated player (#16).
The other Kept (#17) are being built early because they depend on nothing else.

## Known limits
- Nobody has measured the frame rate on a real phone yet. The pause menu can show performance numbers. Emulated numbers say nothing about a phone.
- There are no saves until #15. State fields may change shape without a migration until then, and not after
  (`docs/DECISIONS.md`).
- Every issue that adds structures or animals must add them to the heaviest scene in `tests/e2e/budgets.spec.ts`.

## To ask at the next playtest
- Holding Attack with bare hands and never dodging costs about 60 of 100 health against one Watcher. It was about 86 before the step in that
  makes every offered blow land (#62). Is a first fight still dangerous enough?
- With a stone axe, holding Attack and never dodging now also beats most groups of two (#17), at the cost of about half to most of your
  health. Is that a fair price, or should it fail more often?

## How to work here
- One worktree and branch per issue. When approved branches overlap, merge them into one another in merge order, let CI and a different
  agent check the exact result, then merge the pull requests in that order with merge commits.
- Browser tests must pass at about one frame a second: hold and step frames (`tests/helpers/page.ts`) rather than wait for real time.
- The built site is embedded in the Worker (`scripts/embed-site.mjs`), because uploading static assets failed from the build environment.
- After `npm run deploy:preview`: `BASE_URL=https://still-transmitting-preview.chz160.workers.dev npx playwright test smoke --trace off --workers=1`.
