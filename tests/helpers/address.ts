/** Where the tests find the game. */
export const SITE = process.env.BASE_URL ?? `http://localhost:${process.env.PORT ?? 4173}`;

/** What a browser has stored before a test opens the game. */
export const stored = (entries: Record<string, string>, origin = new URL(SITE).origin) => ({
  cookies: [], origins: [{ origin, localStorage: Object.entries(entries).map(([name, value]) => ({ name, value })) }],
});

/** Preview builds go past every scene with this, so that a test about play begins in play. The same goes for all that explains the game to a new player. scenes.spec.ts and tips.spec.ts are about those, and do without. They play on easy, where everything is shown, and are not asked about that: difficulty.spec.ts is. */
export const NO_SCENES = { scenes: 'off', tips: 'off', difficulty: 'easy' };

/** The same with every scene and every explanation in its place: only how hard it should be is not asked. */
export const EASY = { difficulty: 'easy' };
