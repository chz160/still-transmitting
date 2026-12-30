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
    { plays: 'glass', notes: [24, 29, 31], every: [4, 7], gain: 0.8, wide: 0.8 },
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

/**
 * What the radio in the pack picks up, over the mood. It says how interested the Kept are, by ear and as a small trace on the screen: somebody presses a key, two sets
 * answer each other, all of them at once. It is broken static, never a held note, a glide or an even beat: that is what a siren is made of, and a siren sounds like a place to go to.
 */
export type Figure = 'ticks' | 'answer' | 'crowd';
/** One stroke of it: a key, or a crackle from a set that is near or far. */
export interface Stroke {
  /** Seconds from the start of the figure, and how long it crackles. */
  at: number;
  lasts: number;
  of: 'key' | 'near' | 'far';
  /** From 0 to 1. */
  loud: number;
}
const strokes = (...all: [number, number, Stroke['of'], number][]): Stroke[] => all.map(([at, lasts, of, loud]) => ({ at, lasts, of, loud }));
/** Both the sound and the trace are made of these, so what is drawn is what is played. */
export const FIGURES: Record<Figure, readonly Stroke[]> = {
  ticks: strokes([0.1, 0.03, 'key', 0.8], [0.25, 0.03, 'key', 0.7], [0.62, 0.03, 'key', 0.8], [1.27, 0.03, 'key', 1]),
  answer: strokes([0.08, 0.2, 'near', 0.9], [0.37, 0.06, 'near', 0.6], [0.52, 0.27, 'near', 1], [1.22, 0.1, 'far', 0.7], [1.42, 0.33, 'far', 1], [1.84, 0.05, 'far', 0.6]),
  crowd: strokes(
    [0.05, 0.1, 'far', 0.5], [0.22, 0.16, 'near', 0.6], [0.43, 0.05, 'key', 0.8], [0.52, 0.2, 'far', 0.9], [0.66, 0.08, 'near', 0.7], [0.83, 0.26, 'near', 1], [0.98, 0.14, 'far', 0.8],
    [1.18, 0.05, 'key', 1], [1.27, 0.09, 'near', 0.8], [1.4, 0.3, 'far', 1], [1.5, 0.12, 'near', 0.9], [1.76, 0.05, 'key', 0.9], [1.84, 0.24, 'near', 1], [1.95, 0.1, 'far', 0.9],
  ),
};
/** How long each is, for the trace on the screen. */
export const FIGURE_SECONDS: Record<Figure, number> = { ticks: 1.5, answer: 2.05, crowd: 2.25 };

export interface StageSound {
  figure: Figure | null;
  gain: number;
  /** How much of the mood is left. */
  mood: number;
  /** Another voice, that belongs to the stage. */
  part?: Part;
}
export const STAGE_SOUNDS: Record<Stage, StageSound> = {
  /** They only watch. Nothing is added, and that is the sign. */
  watch: { figure: null, gain: 0, mood: 1 },
  scout: { figure: 'ticks', gain: 1, mood: 0.8 },
  probe: { figure: 'answer', gain: 1, mood: 0.6, part: { plays: 'dark', notes: [1, 6], every: [9, 11], gain: 0.5, wide: 0.4 } },
  /** By day nobody can attack yet, but all of them are about it. So it says how many talk, and not that they come: that is for the hum. */
  raid: { figure: 'crowd', gain: 1, mood: 0.4, part: { plays: 'dark', notes: [1, 0], with: [1], every: [9, 14], gain: 0.5, wide: 0.4 } },
};
/**
 * Seconds from one figure to the next. The second one comes soon, for whoever was busy at the first. After that it is only heard now and then, for as long as the stage
 * lasts, which is half a day at least: something that never stops would be taken for a place nearby.
 */
export const RADIO = { soon: 25, again: [80, 120] as const };

/** Seconds after a change until the first of the new one, and until the first note of a game. */
export const FIRST = { figure: 1.5, note: 1.2 };
/** Music that is asked to stop because the player has gone under ground, or come out, takes this long. */
export const CROSS = 1.5;

/**
 * What is said about the radio, once in each game: what it is, what it means that they do, and what the player can do about it. One of them at a time, together with a figure,
 * from the first of this list that has not been said. A stage is only news while the interest has never been higher.
 *
 * No line may lead to the bag or to a radio that could be used, because there is none. The first one stands alone for a while, so it has to say at once that the radio needs nobody and
 * what to do instead. None says how many are heard: that would be taken for how many attack.
 */
export type RadioWord = 'what' | 'scout' | 'probe' | 'raid' | 'noise' | 'quiet' | 'watch';
export const RADIO_SAID: Record<RadioWord, string> = {
  what: 'Your radio picks up others by itself. Keep quiet',
  scout: 'Clicks on your radio: they have noticed you',
  probe: 'Your radio crackles: they may test you at night',
  raid: 'Your radio is busy: they may attack after dark',
  noise: 'Noise draws them, and so do fires at night',
  quiet: 'Keep quiet or far away, and they lose interest',
  /** When it falls silent, and so without a figure. */
  watch: 'Your radio is silent: they lost interest for now',
};
