import { ENDS } from '../data/after.ts';
import { CAVES } from '../data/caves.ts';
import { DIFFICULTIES, type Difficulty } from '../data/difficulty.ts';
import type { ItemId } from '../data/items.ts';
import type { CaveId } from '../data/places.ts';
import { REGION_IDS } from '../data/regions.ts';
import { CHOSEN, LEVELS } from '../render/quality.ts';
import type { AreaId, Cause } from '../sim/types.ts';

/**
 * What a phone tells about a game: "Play statistics" in docs/ARCHITECTURE.md. Shared with the Worker and with `npm run plays`, so that all three agree. Every field is here with every value that it may have.
 * There is no room for a word that somebody has typed, and none for who or where they are.
 */

/**
 * Only for a change that the Worker could not read any more. Another cave or another cause of death is just one more word in a list. Version 1 had no `difficulty`. A page that was opened before the update still
 * sends it, and games of then lie in the database, so it goes on being read.
 */
export const PLAYS_VERSION = 2;
/** Bytes of a message. The longest that the game can make is well below: a test makes it. */
export const MOST_BYTES = 4096;
/** Moments of one game. */
export const MOST_MOMENTS = 60;

export const CAVE_IDS = Object.keys(CAVES) as CaveId[];
export const GEAR = ['machete', 'lantern', 'steelPick', 'filterMask', 'modulator'] as const satisfies readonly ItemId[];
/** An object, so that the compiler asks for a new one. */
const CAUSES = Object.keys({ kept: 0, boar: 0, spores: 0, thirst: 0, warmth: 0, hunger: 0 } satisfies Record<Cause, 0>) as readonly Cause[];
const AREAS: readonly AreaId[] = ['island', ...CAVE_IDS];
const LEVEL_NAMES = LEVELS.map((l) => l.name);
/** `QUALITIES` in settings.ts, which the Worker cannot load. */
export const QUALITY_WORDS: readonly string[] = ['auto', ...Object.keys(CHOSEN)];
const NONE = [''] as const;

/** What can happen, and what more there is to say about it. */
export const MOMENTS = {
  begun: NONE,
  region: REGION_IDS,
  cave: CAVE_IDS,
  gear: GEAR,
  /** The first raid of a game, and whether it ended with the survivor on their feet. */
  raid: NONE,
  raidEnd: ['held', 'fell'],
  /** These three once for each survivor. */
  taken: CAUSES,
  death: CAUSES,
  next: NONE,
  choice: ENDS,
  ending: NONE,
} as const satisfies Record<string, readonly string[]>;
export type What = keyof typeof MOMENTS;

/** `nth` is the survivor. The day in the game and the seconds of play are null for what had happened before anybody counted. */
export type Moment = [what: What, of: string, nth: number, day: number | null, play: number | null];

/** All that is known of one game on one phone, from its beginning until now. The next message has all of it again, so one that is lost or comes twice does no harm. */
export interface Play {
  v: 1 | typeof PLAYS_VERSION;
  /** Made up on the phone for this alone. */
  id: string;
  /** Counts the messages about this game. The highest is the latest. */
  n: number;
  /** The commit that the game was built from. */
  build: string;
  /** Counted from the first moment of the game on. Not for one that was begun elsewhere, or before there were statistics. */
  began: boolean;
  /** Seconds with the game open: in play, and on a page or in the bag. */
  play: number;
  pages: number;
  day: number;
  area: AreaId;
  region: string;
  nth: number;
  /** How hard the game is now. It can be changed on the way. Missing in version 1. */
  difficulty?: Difficulty;
  /** What is chosen in the settings, the level that came of it, and pictures per second. Zero if there have been too few to say. */
  quality: string;
  level: string;
  fps: number;
  moments: Moment[];
}

const whole = (least: number, most: number) => (v: unknown) => Number.isInteger(v) && (v as number) >= least && (v as number) <= most;
const oneOf = (list: readonly unknown[]) => (v: unknown) => list.includes(v);
const SECONDS = whole(0, 10_000_000);
const DAYS = whole(1, 100_000);
const NTH = whole(1, 10_000);

function isMoment(o: unknown): boolean {
  if (!Array.isArray(o) || o.length !== 5) return false;
  const [what, of, nth, day, play] = o as unknown[];
  if (typeof what !== 'string' || !Object.hasOwn(MOMENTS, what) || !oneOf(MOMENTS[what as What])(of) || !NTH(nth)) return false;
  return day === null ? play === null : DAYS(day) && SECONDS(play);
}

const VALID: { [K in keyof Required<Play>]: (v: unknown) => boolean } = {
  v: oneOf([1, PLAYS_VERSION]),
  id: (v) => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v),
  n: whole(1, 1_000_000_000),
  build: (v) => typeof v === 'string' && /^([0-9a-f]{7}\+?)?$/.test(v),
  began: (v) => typeof v === 'boolean',
  play: SECONDS,
  pages: SECONDS,
  day: DAYS,
  area: oneOf(AREAS),
  region: oneOf(['', ...REGION_IDS]),
  nth: NTH,
  difficulty: oneOf(DIFFICULTIES),
  quality: oneOf(QUALITY_WORDS),
  level: oneOf(LEVEL_NAMES),
  fps: whole(0, 1000),
  moments: (v) => Array.isArray(v) && v.length <= MOST_MOMENTS && v.every(isMoment),
};
const FIELDS = Object.keys(VALID) as (keyof Play)[];

/** The message, with its fields in their order, if it is one and has nothing else in it. */
export function playIn(o: unknown): Play | null {
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return null;
  const from = o as Record<string, unknown>;
  const fields = from.v === 1 ? FIELDS.filter((k) => k !== 'difficulty') : FIELDS;
  return Object.keys(o).length === fields.length && fields.every((k) => Object.hasOwn(from, k) && VALID[k](from[k])) ? (Object.fromEntries(fields.map((k) => [k, from[k]])) as unknown as Play) : null;
}
