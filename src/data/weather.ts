import type { Region } from './needs.ts';

/** Weather, GAME_DESIGN section 10. Times are seconds, distances metres. */

export type Weather = 'clear' | 'rain' | 'fog';

export const WEATHERS: readonly Weather[] = ['clear', 'rain', 'fog'];

export const SPELL = {
  /** How often each comes. */
  chance: { clear: 0.6, rain: 0.25, fog: 0.15 },
  /** So many times the fog where the player is. The other two share what is left. */
  foggier: { fen: 2 } as Partial<Record<Region, number>>,
  lasts: [90, 240] as const,
  /** So long before a change it is decided, and can be seen coming: time to turn back, or to get something done first. */
  warns: 30,
  /** It comes and goes over this time, and does not start like a tap. */
  swells: 10,
};

export const RAIN = {
  /** A torch in the hand is out after so long in the open. */
  douses: 40,
  /** Out of the rain it dries this many times as fast. */
  dries: 8,
  /** The part by which it shortens how far noise carries, and takes from what the noise adds to attention. What it does to warmth and to collectors is in `needs.ts` and `structures.ts`. */
  hides: 0.4,
};

export const FOG = {
  /** How far anybody sees in it, on either side. Whatever is farther off has no mark, and the player hears only that something is out there (`lostInFog`). */
  sight: 11,
  /** The part by which it dulls the steps of the player for animals that only run from them. A boar hears them as ever, because its grunt is a warning. */
  dulls: 0.4,
};
