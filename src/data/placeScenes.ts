import { BEACON } from './beacon.ts';
import type { CaveId } from './places.ts';
import type { Flat, Scene, Shot, Track } from './scenes.ts';
import type { Bed } from './sounds.ts';

/**
 * The first time in each cave, and the first time at the beacon (#138). They are there for the mood: nobody is in them, nothing is written, and nothing is explained. They are played on the map of the game as it
 * is, so nothing has to be made for them but the ground that the player has not come near yet. When they come is in `ui/placeScenes.ts`.
 */

/** When that of the beacon comes. Seconds and metres. */
export const BEACON_SCENE = {
  /** From the edge of what stands there. A little more than what it takes to find it (`FOUND_WITHIN`), so that it does not matter to stop a step later. */
  within: 8,
  /** From here on the ground behind the mast is made. */
  prepare: 24,
  /** For so long no button has been pressed or held, there has been nothing in hand to build with, and no page was open. */
  hands: 1,
  /** At first it waits for a player who has stood still for so long. After `patience` near the mast it also comes to one who walks. */
  still: 0.4,
  patience: 2.5,
  /** Since anything took health. */
  hurt: 10,
  /** None of the Kept and no boar is this near, whatever they are doing. */
  kept: 30,
  boar: 14,
} as const;

/** Seconds of the look into the dark, and of the way back to the player. */
const [LOOK, BACK] = [3.7, 0.7];

interface CaveLook {
  /** What it shows, and where the camera goes from there, in metres east and south of the mouth. */
  at: Flat;
  to: Flat;
  near: readonly [from: number, to: number];
  /** Where the camera stands, in radians from south. */
  side: number;
  /** How far one sees at the end. */
  sees: number;
  bright: number;
  beds: Partial<Record<Bed, number>>;
}

/** For each cave what only that one has: the pool in the rock, the trunk in its round cellar, the black basin between square walls, and the nave with the glow of the root on both sides. */
const LOOKS: Record<CaveId, CaveLook> = {
  tidewell: { at: [-0.6, -10.8], to: [-0.6, -12.6], near: [1.05, 1.2], side: 0.42, sees: 11, bright: 1.75, beds: { cave: 0.9, sea: 0.25 } },
  rootcellar: { at: [2.4, -10], to: [2.4, -11.8], near: [1.05, 1.2], side: 0.42, sees: 11, bright: 1.55, beds: { cave: 0.9 } },
  sump: { at: [13, -10], to: [15.4, -11.6], near: [1, 1.1], side: 0.42, sees: 13, bright: 1.8, beds: { drip: 0.9 } },
  choir: { at: [0.5, -10], to: [0.5, -12.6], near: [1.02, 1.12], side: 0.42, sees: 13, bright: 1.6, beds: { choir: 0.9 } },
};

/** `yaw` is where the camera of the game stands. The player has just come through the mouth, so it begins in the dark in which they came. */
export function caveScene(id: CaveId, yaw: number): Scene {
  const { at, to, near, side, sees, bright, beds } = LOOKS[id];
  const look: Shot = {
    name: 'dark', seconds: LOOK, set: 'world', way: 0,
    camera: { at: [[0, [at[0], 0, at[1]]], [LOOK, [to[0], 0, to[1]]]], near: [[0, near[0]], [LOOK, near[1]]], turn: side - yaw },
    dark: [[0, 1], [0.8, 0], [LOOK - 0.45, 0], [LOOK, 1]],
    // Eyes that get used to it.
    there: { at: to, sees: [[0, 4], [2.6, sees, 'soft']] },
    bright,
    player: { pose: 'stands' },
    beds,
  };
  const back: Shot = {
    name: 'back', seconds: BACK, set: 'world', way: 0,
    camera: { at: [0, 0, 0], near: 1 },
    dark: [[0, 1], [BACK - 0.1, 0]],
    player: { pose: [[BACK - 0.4, 'stands'], [BACK, 'free', 'soft']] },
    beds,
  };
  return { id: `cave ${id}`, shots: [look, back] };
}

/** Seconds of the way up along the mast, and of the way back. Together they are two beats of the beacon, so that its lamps go on in play where they were. After `THERE` the mast is in the middle of the picture. */
const [RISE, HOME, THERE] = [5.2, 0.8, 1.3];
/** The highest of its lamps (`MAST_LAMPS` in render/models/landmarks.ts), and how far beside the middle of its place it stands (`MAST_AT`). */
const TOP = 11;
const BESIDE: Flat = [-1.5, -0.5];

/** Between two flashes nothing of it would be seen at night on a phone. */
const AT_NIGHT = 2;

/**
 * `at` is where the place of the mast is from the player, and `up` how much higher its ground is than theirs, in metres. `beat` is how many seconds ago the lamps last began to flash: the world stands still, but
 * they go on. `dark` is after sunset. `beat` is null if somebody has silenced it: then it is dark, and there is nothing to hear but the wind.
 */
export function beaconScene(at: Flat, up: number, beat: number | null, dark = false): Scene {
  const [x, z] = [at[0] + BESIDE[0], at[1] + BESIDE[1]];
  // All of them, also one that begins before the camera is there or while the picture goes dark: its lamps swell for a second, and somewhere in that they are seen, if not in here then in the first moment of play.
  const flashes = beat === null ? [] : [1, 2].map((n) => n * BEACON.every - (beat % BEACON.every));
  const pings = (from: number, to: number): Shot['heard'] => flashes.filter((t) => t >= from && t < to).map((t) => ({ at: t - from, name: 'ping', by: 'mast', gain: 0.9 }));
  const hum = (gain: number): Shot['beds'] => ({ breeze: 0.5, ...(beat !== null && { mast: gain }) });
  const much: Track<number> = [[0, 0], [THERE + 0.3, 1, 'soft']];
  return { id: 'beacon', shots: [
    {
      name: 'rises', seconds: RISE, set: 'world', way: 0,
      camera: { at: [[0, [0, 0, 0]], [THERE, [x, up + 0.6, z], 'soft'], [4.4, [x, up + TOP - 3, z], 'soft'], [RISE, [x, up + TOP - 3, z]]], near: 1 },
      dark: [[0, 0], [RISE - 0.4, 0], [RISE, 1]],
      there: { at: [x, z], sees: 16, much },
      ...(dark && { bright: [[0, 1], [THERE + 0.3, AT_NIGHT, 'soft']] }),
      player: { pose: [[0, 'free'], [0.4, 'stands', 'soft']] },
      beds: hum(0.8),
      heard: pings(0, RISE),
    },
    {
      name: 'back', seconds: HOME, set: 'world', way: 0,
      camera: { at: [0, 0, 0], near: 1 },
      dark: [[0, 1], [HOME - 0.1, 0]],
      player: { pose: [[HOME - 0.4, 'stands'], [HOME, 'free', 'soft']] },
      beds: hum(0.6),
      // One may begin in the very moment in which play goes on, where nobody would ping for it: the world has not moved.
      heard: pings(RISE, Infinity),
    },
  ] };
}

/** One of each, for whatever goes through all scenes. */
export const IN_CAVES: Record<CaveId, Scene> = { tidewell: caveScene('tidewell', Math.PI / 4), rootcellar: caveScene('rootcellar', Math.PI / 4), sump: caveScene('sump', Math.PI / 4), choir: caveScene('choir', Math.PI / 4) };
export const AT_BEACON = beaconScene([3, -4], 0, 1);
