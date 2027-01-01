import type { ItemId } from './items.ts';
import type { CaveId, PlaceId } from './places.ts';

/**
 * The puzzles of the caves (docs/PUZZLES.md, which is the only place that may give them away in words). A puzzle is a list of steps, each with what has to be done before it, and stations
 * at which they are done. All of it is data: `sim/systems/puzzles.ts` knows no step by name but for what it sets off, and one test walks through every order of them.
 */

/** What goes on a ring of its own instead of into the bag. None of the bag's places are needed for it, and it cannot be put down, stored or used up. */
export type PartId = 'handle' | 'breaker' | 'wheel' | 'coat' | 'crystal';
/** `back`: what the journal says to whoever comes after somebody who died with it. */
export const PARTS: Record<PartId, { name: string; back: string }> = {
  handle: { name: 'Handle', back: 'The handle hangs on its hook again.' },
  breaker: { name: 'Breaker', back: 'The spare breaker is back in its box.' },
  wheel: { name: 'Wheel', back: 'The wheel is back where it belongs.' },
  coat: { name: 'Coat', back: 'The coat hangs on its rail again.' },
  crystal: { name: 'Crystal', back: 'The crystal is back in the mast.' },
};
export const PART_IDS = Object.keys(PARTS) as PartId[];

/** Saved under these names, and counted by them, so none of them is ever renamed. */
export type StepId = 'tideWipe1' | 'tideWipe2' | 'tideWipe3' | 'tideSun' | 'tideLever' | 'tideAsk' | 'tideCount';

export interface StepDef {
  puzzle: CaveId;
  /** What has to be done before. */
  needs: readonly StepId[];
  /** Happens by itself as soon as there is daylight, wherever the player is. Without this it is done at a station. */
  by?: 'daylight';
  /** The part that is taken with it. Whoever dies loses it again, so a step like this may have to be done once more. */
  gives?: PartId;
  /** The part that has to be on the ring, and stays there where it is fitted. */
  fits?: PartId;
}

export const STEPS: Record<StepId, StepDef> = {
  tideWipe1: { puzzle: 'tidewell', needs: [] },
  tideWipe2: { puzzle: 'tidewell', needs: [] },
  tideWipe3: { puzzle: 'tidewell', needs: [] },
  tideSun: { puzzle: 'tidewell', needs: ['tideWipe1', 'tideWipe2', 'tideWipe3'], by: 'daylight' },
  tideLever: { puzzle: 'tidewell', needs: ['tideSun'] },
  tideAsk: { puzzle: 'tidewell', needs: ['tideLever'] },
  tideCount: { puzzle: 'tidewell', needs: ['tideAsk'] },
};
export const STEP_IDS = Object.keys(STEPS) as StepId[];

export type StationId = 'tideScreen' | 'tideBox' | 'tidePanel1' | 'tidePanel2' | 'tidePanel3' | 'cellButton';

export interface StationDef {
  puzzle: CaveId;
  /** What the button says there. */
  label: 'Look' | 'Throw' | 'Wipe' | 'Press';
  /** Seconds that it takes. At 0 it is done at once. */
  seconds: number;
  /** A thumb that is still down from something else does nothing here. */
  press?: true;
  /** The step that is done here. */
  step?: StepId;
  /** It hangs on the wall and stands in nobody's way. */
  wall?: true;
  /** Out on the island, at a landmark: metres from the middle of its plan. It has to be on something solid there, or a map that people have built on would change under them. */
  outside?: { place: PlaceId; dx: number; dy: number };
  /** Where the map puts the mark for it. Several that belong together share one, that of the first. Without this there is none. */
  mark?: StationId;
}

/** In saved games a station goes by its place in this list, so new ones are added at the end. */
export const STATIONS: Record<StationId, StationDef> = {
  tideScreen: { puzzle: 'tidewell', label: 'Look', seconds: 0, press: true, step: 'tideCount', mark: 'tideScreen' },
  tideBox: { puzzle: 'tidewell', label: 'Throw', seconds: 0.5, press: true, step: 'tideLever', mark: 'tideBox' },
  tidePanel1: { puzzle: 'tidewell', label: 'Wipe', seconds: 3, step: 'tideWipe1', outside: { place: 'tidewell', dx: -3.25, dy: 1.7 }, mark: 'tidePanel2' },
  tidePanel2: { puzzle: 'tidewell', label: 'Wipe', seconds: 3, step: 'tideWipe2', outside: { place: 'tidewell', dx: -2.7, dy: 1.7 }, mark: 'tidePanel2' },
  tidePanel3: { puzzle: 'tidewell', label: 'Wipe', seconds: 3, step: 'tideWipe3', outside: { place: 'tidewell', dx: -2.15, dy: 1.7 }, mark: 'tidePanel2' },
  cellButton: { puzzle: 'tidewell', label: 'Press', seconds: 0, press: true, wall: true },
};
export const STATION_IDS = Object.keys(STATIONS) as StationId[];

export const STATION = {
  /** Seconds from one stroke of the cloth to the next. */
  stroke: 0.6,
  /** Seconds after the lever was thrown in which a press does nothing, unless the player walks on. */
  settles: 1.2,
  /** Metres from its middle within which the button gets it. */
  reach: 1.7,
  /** With one of the Kept this near and after the player none is offered. */
  foes: 8,
};

/** What a puzzle guards. It cannot be taken until the step is done, or if somebody had got as far as that before there were puzzles. */
export const GATES: Partial<Record<CaveId, { gear: ItemId; step: StepId }>> = {
  tidewell: { gear: 'machete', step: 'tideCount' },
};

/** The lamps of the expedition, which burn as soon as a cave has power: `i` in its plan. */
export const ROUND = {
  /** The rooms that are asked about, by their digit in the plan, in the order of the drawings. */
  rooms: [2, 5, 7] as readonly number[],
  /** So many hang in each of these. By the seed at least one burns, and at most all. Those anywhere else always do. */
  each: 4,
  /** Seconds after the lever until the first comes on, and from one to the next. */
  first: 0.7,
  every: 0.42,
  /** While they come on the picture draws back: so much of its size is left, so much of the way to the middle of the lamps it goes, in so many seconds, and it stays there for so long after the last. Whoever walks on has it back at once. */
  back: { near: 0.6, towards: 0.42, eases: 1.3, stays: 1.4 },
  /** From how near a lamp counts as looked at, for the picture in the journal. */
  noted: 8,
};

/** The beacon's note gets thin when somebody takes power from it. */
export const THIN = {
  /** Seconds that it lasts. */
  tideLever: 20,
  /** Seconds in which the Kept only lift their heads. */
  lift: 2,
  /** How much faster they are then, and what no part of that may go beyond, in metres a second. A run is faster still. */
  pace: 1.15,
  most: 5.4,
};

/** Seconds of play without a new step after which the journal says a little more. They count while the player is in the cave, or has been at one of its stations that day. */
export const HINT_AFTER = 480;

/** Words that are said on the spot. */
export const SAID = {
  dead: 'Dead. A cable runs from it into the dark.',
  drops: 'Nothing comes in from outside.',
  night: 'Clean. Now they want a sun.',
  hum: 'A low hum. Something has power again.',
  wrong: 'That is not what I see. Go round again.',
  ask: 'Round of the watch. How many burn?',
  /** `{name}` is the survivor who has told the right number. */
  right: 'Last round: A. Pell, 5 May, fifth year. Relieved by {name}.',
} as const;

/** What the journal says under the goal: at once, and after `HINT_AFTER`. Never an order. */
export const PUZZLE_LINES = {
  tideWire: ['The machete is behind wire, and the lock is dead.', 'A yellow cable runs from the lock to the way in.'],
  tideDrops: ['The lever drops back. No power comes into this cave.', 'The cable goes on outside. Something out there has not been cleaned for years.'],
  tideNight: ['The panels are clean, and it is dark.', 'The panels need daylight.'],
  tideHum: ['Something is humming outside the Tidewell.', 'The lever in the Tidewell might hold now.'],
  tideLit: ['The lamps in the Tidewell burn again.', 'The screen beside the wire is not dark any more.'],
  tideAsks: ['The door asks how many lamps burn.', 'Some lamps in the Tidewell are broken. The door wants only those that burn.'],
} as const satisfies Record<string, readonly [string, string]>;
export type PuzzleLine = keyof typeof PUZZLE_LINES;
/** The step that gives a cave its power back. */
export const POWER: Partial<Record<CaveId, StepId>> = { tidewell: 'tideLever' };
