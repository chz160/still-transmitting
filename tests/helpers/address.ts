/** Where the tests find the game. */
export const SITE = process.env.BASE_URL ?? `http://localhost:${process.env.PORT ?? 4173}`;

/** What a browser has stored before a test opens the game. */
export const stored = (entries: Record<string, string>, origin = new URL(SITE).origin) => ({
  cookies: [], origins: [{ origin, localStorage: Object.entries(entries).map(([name, value]) => ({ name, value })) }],
});

/** Preview builds go past every scene with this, so that a test about play begins in play. The same goes for all that explains the game to a new player. scenes.spec.ts and tips.spec.ts are about those, and do without. */
export const NO_SCENES = { scenes: 'off', tips: 'off' };
