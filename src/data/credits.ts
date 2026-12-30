/**
 * What stands on the page with the credits. It says what CREDITS.md and package.json say, in fewer words, and `tests/unit/ending.test.ts` holds it to both. No names: nobody is named in the repository
 * either.
 */
export const CREDITS = {
  title: 'Still Transmitting',
  made: [
    'All art, music, sound and text is original and made for this game.',
    'The sounds are made by code. Nothing is recorded, and nobody speaks.',
    'The letters are those of your phone.',
  ],
  /** Everything from others that is in the game, by its name in package.json. */
  uses: [{ package: 'three', name: 'three.js', for: 'draws the picture', licence: 'MIT' }],
} as const;

/** So many of those who came before are named. More would not fit on a small phone. */
export const NAMED = 4;
