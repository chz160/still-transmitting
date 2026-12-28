import type { Stage } from './attention.ts';

/**
 * The music. Nothing is written down as a tune: each mood has a few voices that play one of their notes now and then, so it never repeats and never ends.
 * Notes are half tones from the A below middle C. Times are seconds.
 */

export type Instrument = 'warm' | 'dark' | 'glass' | 'pluck' | 'breath';
export type Mood = 'dawn' | 'day' | 'dusk' | 'night' | 'cave';

export interface Part {
  plays: Instrument;
  notes: readonly number[];
  /** Sounded together. */
  with?: readonly number[];
  every: readonly [number, number];
  gain: number;
  /** How far to the sides it goes, from 0 to 1. */
  wide: number;
}

export const MOODS: Record<Mood, readonly Part[]> = {
  /** Fifths that open, and small high notes. */
  dawn: [
    { plays: 'warm', notes: [5, 7, 12], with: [7], every: [4.5, 6], gain: 0.8, wide: 0.3 },
    { plays: 'pluck', notes: [12, 17, 19, 21, 24, 28], every: [1.6, 3.6], gain: 0.8, wide: 0.6 },
    { plays: 'glass', notes: [24, 29, 31], every: [7, 12], gain: 0.5, wide: 0.8 },
  ],
  /** Sparse and plain. Most of the day is work. */
  day: [
    { plays: 'warm', notes: [0, 3, 7, 10], with: [7], every: [6, 9], gain: 0.75, wide: 0.3 },
    { plays: 'pluck', notes: [7, 10, 12, 15, 19], every: [2.4, 6], gain: 0.9, wide: 0.5 },
  ],
  /** The same, on its way down. */
  dusk: [
    { plays: 'warm', notes: [0, -2, -4], with: [8], every: [5, 7], gain: 0.7, wide: 0.3 },
    { plays: 'breath', notes: [12, 10, 8], every: [6, 10], gain: 0.8, wide: 0.7 },
    { plays: 'pluck', notes: [8, 7, 3], every: [4, 8], gain: 0.7, wide: 0.5 },
  ],
  night: [
    { plays: 'dark', notes: [0, -2, 1], every: [5, 7.5], gain: 0.8, wide: 0.3 },
    { plays: 'breath', notes: [7, 13, 8], every: [8, 13], gain: 0.7, wide: 0.8 },
  ],
  cave: [
    { plays: 'dark', notes: [-5, -4, -1], every: [8, 12], gain: 0.7, wide: 0.2 },
    { plays: 'glass', notes: [14, 18, 25, 30], every: [3.5, 8], gain: 1, wide: 0.9 },
  ],
};

/** What the set in the pack picks up, over the mood. It says how interested the Kept are, by ear and as a small trace on the screen. */
export type Figure = 'ticks' | 'answer' | 'carrier';
export interface StageSound {
  figure: Figure | null;
  /** Seconds from one to the next. */
  every: number;
  gain: number;
  /** How much of the mood is left. */
  mood: number;
  /** Another voice, that belongs to the stage. */
  part?: Part;
}
export const STAGE_SOUNDS: Record<Stage, StageSound> = {
  /** They only watch. Nothing is added, and that is the sign. */
  watch: { figure: null, every: 0, gain: 0, mood: 1 },
  scout: { figure: 'ticks', every: 6, gain: 1, mood: 0.8 },
  probe: { figure: 'answer', every: 4.8, gain: 1, mood: 0.7, part: { plays: 'dark', notes: [1, 6], every: [9, 11], gain: 0.5, wide: 0.4 } },
  raid: { figure: 'carrier', every: 3.2, gain: 1, mood: 0.6, part: { plays: 'dark', notes: [1, 0], with: [1], every: [6, 8], gain: 0.5, wide: 0.4 } },
};
/** How long each is, for the trace on the screen. */
export const FIGURE_SECONDS: Record<Figure, number> = { ticks: 1.5, answer: 1.9, carrier: 3 };
/** Seconds after a change until the first of the new one, and until the first note of a game. */
export const FIRST = { figure: 1.5, note: 1.2 };
/** Music that is asked to stop because the player has gone under ground, or come out, takes this long. */
export const CROSS = 1.5;
