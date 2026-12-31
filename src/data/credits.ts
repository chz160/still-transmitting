/**
 * What stands on the page with the credits. It says what CREDITS.md and package.json say, in fewer words, and `tests/unit/credits.test.ts` holds it to both. No names: nobody is named in the repository
 * either.
 */
export const CREDITS = {
  title: 'Still Transmitting',
  made: [
    'All art, music, sound and text is original and made for this game.',
    'Nothing is recorded, and nobody speaks.',
  ],
  /** Everything from others that is in the game, by its name in package.json. */
  uses: [{ package: 'three', name: 'three.js', licence: 'MIT' }],
} as const;

/** So many of those who came before are named. More would not fit on a small phone. */
export const NAMED = 3;
