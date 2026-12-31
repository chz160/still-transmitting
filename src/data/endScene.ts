import { TIME } from './light.ts';
import { lampsOf, mastLamps } from './mast.ts';
import type { Flat, Heard, Scene, Shot } from './scenes.ts';
import type { Bed } from './sounds.ts';

/**
 * The end of a survivor: the camera draws back from where they fell, and then days go over their camp, which falls apart and is overgrown until it is the ruin that the next one can come to.
 *
 * It is different for everybody, because all in it is what the game has: `render/scenes/ending.ts` looks up the facts, and the shots below are made of them. It says nothing. Who it was, for
 * how long and what of is on the page that comes after it, also for whoever skips. People die often, so it is short.
 */
export const END = {
  id: 'end',
  /** How far the camp is seen to all sides of its outermost piece, in metres, and how near and how far off the camera may be (1 is as in play). */
  around: 1.7,
  fits: 5.4,
  near: { most: 1.15, least: 0.55 },
  /** The camera is a little nearer at first, by so much. */
  draws: 1.12,
  /** So many of the pieces that come down are heard. More would be a noise. */
  heard: 4,
  /** The part of the days in which the first piece goes and in which the last one does, and how long it takes for one to come down, to be overgrown, and for something small to grow. */
  decay: { from: 0.04, to: 0.72, falls: 0.14, overgrows: 0.28, sprouts: 0.3 },
} as const;

export interface EndFacts {
  /** The survivor fell under the ground. */
  under: boolean;
  /** How dark it is there, 0 to 1. */
  dark: number;
  /** What is around them to be heard. */
  beds: Partial<Record<Bed, number>>;
  /** Where the days go by: over the camp, or without one over the place where they lie. Null for whoever fell under the ground and has left nothing above it, where no day comes. */
  plot: {
    set: 'home' | 'grave';
    /** Height of the ground in its middle, in metres. */
    floor: number;
    near: number;
    /** Where the camera stands, as in play. */
    turn: number;
    /** A fire that burned there when they died, counted from the middle. */
    fire: Flat | null;
    /** The mast of the beacon, if it stands so near. */
    mast: Flat | null;
    /** The pieces that come down: when, as a part of the days, and where. */
    falls: readonly { id: number; at: number; spot: Flat }[];
  } | null;
}

/** So much brighter than in play is the darkest night around them, or nobody would see who lies there. */
const GLOOM = 2.3;
/** Under the ground it is less, because there are lamps, and doors with the day behind them. */
const CAVE_GLOOM = 1.35;
/** Whoever has no days to go by after it is looked at a little longer. */
const FELL = { seconds: 2.9, alone: 4.6 };
const FIRE = 0xff9a4a;
const DAY = 1.25;
const NIGHT = 2.6;
const DAYS = { seconds: 5.6, from: 0.7, to: 4.6 };
/** From the last sun of one day over two nights to a noon. None of them goes by faster than those of the opening. */
const HOURS = { from: TIME.duskStarts - 26, dusk: TIME.duskStarts + 16, to: TIME.dawnEnds + 50 + TIME.day * 2 };
/** When the days have come to an hour, in seconds of the shot. */
const DUSK = DAYS.from + 0.5;
const at = (hour: number): number => DUSK + ((hour - HOURS.dusk) / (HOURS.to - HOURS.dusk)) * (DAYS.to - DUSK);
/** Brighter than in play while it is dark: nobody has a light here. */
const nights = [0, 1].flatMap((n) => [[at(TIME.duskStarts + 25 + n * TIME.day), DAY], [at(TIME.nightStarts + n * TIME.day), NIGHT], [at(TIME.day * (n + 1)), NIGHT], [at(TIME.dawnEnds * 0.5 + TIME.day * (n + 1)), DAY]] as const);

/** The second at which the days have come so far. */
export const endAt = (part: number): number => DAYS.from + part * (DAYS.to - DAYS.from);

const fell = ({ under, dark, beds, plot }: EndFacts): Shot => {
  const seconds = plot ? FELL.seconds : FELL.alone;
  return {
    name: 'fell', seconds, set: 'world', alone: true,
    camera: { at: [[0, [0, -0.5, 0]], [seconds, [0, 0, 0], 'soft']], near: [[0, 1.75], [seconds, plot ? 0.85 : 1, 'soft']] },
    dark: [[0, 1], [0.15, 1], [0.9, 0], [seconds - (plot ? 0.5 : 2.2), 0], [seconds - 0.05, 1], [seconds, 1]],
    bright: under ? CAVE_GLOOM : 1 + dark * (GLOOM - 1),
    beds: under ? { cave: 1, drip: 0.6 } : beds,
  };
};

const days = ({ set, floor, near, turn, fire, mast, falls }: NonNullable<EndFacts['plot']>, beds: EndFacts['beds']): Shot => {
  const { heard: most } = END;
  // Those that are heard are spread over all that come down.
  const loud = falls.length <= most ? falls : Array.from({ length: most }, (_, i) => falls[Math.floor(((i + 0.5) * falls.length) / most)]!);
  return {
    name: 'days', seconds: DAYS.seconds, set,
    camera: { at: [0, floor + 0.5, 0], near: [[0, near * END.draws], [DAYS.seconds, near, 'soft']], turn },
    dark: [[0, 1], [0.1, 1], [0.6, 0], [DAYS.seconds - 0.55, 0], [DAYS.seconds, 1]],
    time: [[0, HOURS.from], [DUSK, HOURS.dusk], [DAYS.to, HOURS.to], [DAYS.seconds, HOURS.to + 4]], still: TIME.duskStarts - 26,
    bright: [[0, DAY], ...nights],
    // It rains in the second night, and dries again.
    rain: [[2.7, 0], [3, 0.9], [3.7, 0.9], [4, 0]], clouds: [[2.3, 0], [2.8, 1], [3.7, 1], [4.3, 0]],
    growth: [[DAYS.from, 0], [DAYS.to, 1]],
    lamps: [
      ...(fire ? [{ id: 'fire', at: [fire[0], 0.45, fire[1]], color: FIRE, size: 1.6, power: [[0, 1], [endAt(END_OF_FIRE - 0.05), 1], [endAt(END_OF_FIRE), 0]], lights: 5 } as const] : []),
      ...(mast ? mastLamps(lampsOf(mast[0], 0, mast[1]), 'beacon', 3.2) : []),
    ],
    bursts: falls.map(({ at, spot }) => ({ at: endAt(at + END.decay.falls * 0.7), from: [spot[0], 0.25, spot[1]], of: 'dust', n: 7 }) as const),
    beds: { breeze: 0.5, rain: [[2.7, 0], [3, 0.6], [3.7, 0.6], [4, 0]], ...(beds.sea && { sea: beds.sea }) },
    heard: loud.flatMap(({ id, at }, i): Heard[] => [
      { at: endAt(at), name: 'creak', by: `piece ${id}`, gain: 0.45, rate: 0.75 + (i % 3) * 0.12 },
      { at: endAt(at + END.decay.falls * 0.7), name: i % 2 ? 'thud' : 'crack', by: `piece ${id}`, gain: 0.45, rate: 0.7 + (i % 2) * 0.15 },
    ]),
  };
};
/** The part of the days by which the fire is out. */
export const END_OF_FIRE = 0.24;

export const endScene = (facts: EndFacts): Scene => ({ id: END.id, shots: [fell(facts), ...(facts.plot ? [days(facts.plot, facts.beds)] : [])] });
