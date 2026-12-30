import { LIGHTS, TIME } from './light.ts';
import type { Flat, Key, Scene, SceneSet, Shot, Spot, Stance } from './scenes.ts';

/**
 * What a survivor lives through between the first fall and the cell (`CAPTURE` in caves.ts): one of the Kept drags them to the Tidewell, throws them into the cell and shuts the door.
 *
 * It says nothing of how they fell or where, because it fits every cause and every place: half a day has gone by, and both of its stages are made up. It knows nothing of the game but how the
 * survivor looks. Nobody speaks, and nothing is written: what one needs to know to get out is on the page that comes after it (`ui/captured.ts`), also for whoever skips.
 */

export const CAPTURE_STANCES = {
  /** Bent over somebody whom they pull along by the shoulders. */
  hauls: { body: [0.4, 0, 0], head: [-0.05, 0, 0], armL: [-1.25, 0, 0.05], armR: [-1.25, 0, -0.05] },
  /** Held by the shoulders, with the heels on the ground. */
  dragged: { up: 0.34, lean: [-1, 0, 0], body: [0.05, 0, 0], head: [0.6, 0.2, 0.25], armL: [0.25, 0, -0.62], armR: [0.15, 0, 0.5], legL: [-0.1, 0, -0.12], legR: [-0.16, 0, 0.16] },
  lolls: { up: 0.37, lean: [-0.96, 0, 0.06], body: [0.08, 0, 0.05], head: [0.55, -0.2, -0.3], armL: [0.1, 0, -0.5], armR: [0.3, 0, 0.66], legL: [-0.16, 0, -0.15], legR: [-0.1, 0, 0.11] },
  /** Held up from behind, with nothing of their own that holds them. */
  hangs: { up: 0.5, lean: [0.3, 0, 0], body: [0.3, 0, 0], head: [0.7, 0, 0.2], armL: [-0.55, 0, -0.25], armR: [-0.5, 0, 0.25], legL: [0.55, 0, 0], legR: [0.75, 0, 0] },
  holds: { body: [0.12, 0, 0], armL: [-1.3, 0, 0.1], armR: [-1.3, 0, -0.1] },
  draws: { body: [-0.18, 0, 0], armL: [-0.85, 0, 0.1], armR: [-0.85, 0, -0.1] },
  throws: { body: [0.5, 0, 0], head: [-0.2, 0, 0], armL: [-1.65, 0, 0.05], armR: [-1.65, 0, -0.05], legL: [-0.5, 0, 0], legR: [0.35, 0, 0] },
  flies: { up: 0.62, lean: [1.05, 0, 0], head: [-0.2, 0, 0], armL: [-1.9, 0, -0.35], armR: [-1.5, 0, 0.4], legL: [0.2, 0, -0.1], legR: [0.45, 0, 0.1] },
  /** Where they have been let go. */
  sprawls: { up: 0.17, lean: [1.47, 0, 0], body: [0, 0, 0.08], head: [-0.05, 0.85, 0], armL: [-2.6, 0, -0.55], armR: [-0.5, 0, 0.7], legL: [0.02, 0, -0.14], legR: [0.05, 0, 0.3] },
} as const satisfies Record<string, Stance>;

export const CAPTURE_SETS = {
  /** The foot of the rocks where the Tidewell opens, with the sea in front of it. */
  foreshore: {
    size: [48, 32],
    bottom: 0,
    hills: [
      { at: [24, 4], reach: [44, 23], high: 4, edge: 0.2, shore: 'sand', top: 'sand', rough: 0.05 },
      { at: [22, 3], reach: [22, 11.5], high: 10, edge: 0.4, shore: 'rock', top: 'rock', rough: 0.12 },
    ],
    woods: [
      { kind: 'boulder', n: 5, at: [32, 16], reach: [8, 3], size: [0.7, 1.1], clear: [[28, 18, 2], [25, 18, 2], [22, 19, 3]] },
      { kind: 'reeds', n: 7, at: [31, 14.5], reach: [8, 1.6], size: [0.7, 1], clear: [[20, 16, 5]] },
    ],
  },
  /** The cell itself, as it is in the game. Whatever rock would stand between it and the camera is left out. */
  cell: { size: [24, 16], bottom: 0, hills: [], cave: { id: 'tidewell', from: [8, 14], without: [[0, 0, 9, 16], [0, 7, 24, 16], [13, 6, 24, 7]] } },
} as const satisfies Record<string, SceneSet>;

const DRAG_TIME = 4.4;
/** Metres a second, and which way it goes: toward the mouth. */
const HAUL = { speed: 1.25, x: -0.97, z: 0.24 };
/** Where the one who drags has come to, and somebody who is so many metres behind them. Both look back at where they come from. */
const hauled = (behind: number): Key<Flat>[] => [0, DRAG_TIME].map((t) => {
  const far = t * HAUL.speed - behind;
  return [t, [27 + HAUL.x * far, 18.2 + HAUL.z * far]];
});
const BACK = Math.atan2(-HAUL.x, -HAUL.z);

/** With every pull the head falls to the other side. */
const lolling = Array.from({ length: 9 }, (_, i): Key<'dragged' | 'lolls'> => [i * 0.55, i % 2 ? 'lolls' : 'dragged', 'soft']);

const DRAGGED: Shot = {
  name: 'dragged', seconds: DRAG_TIME, set: 'foreshore',
  camera: { at: [[0, [25.6, 2.75, 17.5]], [DRAG_TIME, [22, 2.75, 17.6]]], near: [[0, 2.05], [DRAG_TIME, 2.2]], turn: 0.42 },
  dark: [[0, 1], [0.2, 1], [1.2, 0.15], [3.6, 0.15], [DRAG_TIME, 1]],
  time: TIME.nightStarts + 6, bright: 2.7, clouds: 1, rain: 0.5,
  things: [{ id: 'mouth', model: 'place:tidewell', at: [20.5, 0, 14], turn: 0 }],
  people: [
    { id: 'kept', who: { kept: 'watcher' }, path: hauled(0), face: BACK, faces: true, pose: 'hauls' },
    { id: 'survivor', who: 'player', asleep: true, path: hauled(1.45), face: BACK, faces: true, pose: lolling },
  ],
  beds: { rain: 0.6, sea: 0.5, breeze: 0.4 },
  heard: [
    { at: 0.5, name: 'scrape', by: 'survivor', gain: 0.6, rate: 0.8 }, { at: 2.3, name: 'scrape', by: 'survivor', gain: 0.6, rate: 0.75 },
    ...[0.9, 1.9, 2.9, 3.8].map((at) => ({ at, name: 'step', by: 'kept', gain: 0.5, rate: 0.8 }) as const),
  ],
};

const SHOVE = 1.9;
const LANDS = SHOVE + 0.42;
const SHUTS = 4;
const SHUT = SHUTS + 0.55;
/** Where the door stands on this stage. It turns at the northern end of its tile, out into the hall, faster and faster. */
const DOOR = { x: 12.5, z: 5.5 };
const swing = Array.from({ length: 9 }, (_, i) => {
  const k = i / 8;
  const turn = (-Math.PI / 2) * k * k;
  return { at: SHUTS + k * (SHUT - SHUTS), turn, spot: [DOOR.x + Math.cos(turn) / 2, 0, DOOR.z - 0.48 - Math.sin(turn) / 2] as Spot };
});
const CELL_LAMP = { x: 9.5, z: 3.5 };
/** Into the cell: they are carried through the door from the east. */
const WEST = -Math.PI / 2;

const THROWN: Shot = {
  name: 'thrown', seconds: 6, set: 'cell',
  camera: { at: [[0, [11.7, 1.95, 5.1]], [6, [11.4, 1.9, 5.05], 'soft']], near: [[0, 1.65], [6, 1.75, 'soft']], turn: -1.15 },
  dark: [[0, 1], [0.15, 1], [0.95, 0.05], [5.2, 0.05], [6, 1]],
  bright: 0.42,
  things: [
    { id: 'lamp', model: 'light:cageLamp', at: [CELL_LAMP.x, 0, CELL_LAMP.z], turn: 0 },
    { id: 'door', model: 'node:cellDoor', at: swing.map(({ at, spot }): Key<Spot> => [at, spot]), turn: swing.map(({ at, turn }): Key<number> => [at, turn]) },
  ],
  people: [
    {
      id: 'kept', who: { kept: 'watcher' }, face: WEST, faces: true, path: [[0, [14.6, DOOR.z]], [1.2, [13, DOOR.z]], [3, [13, DOOR.z]], [3.75, [14, DOOR.z]], [SHUTS, [14, DOOR.z]], [SHUT, [13.5, DOOR.z]]],
      pose: [[1.2, 'holds'], [1.6, 'draws', 'soft'], [SHOVE + 0.12, 'throws'], [2.5, 'throws'], [2.9, 'free', 'soft'], [3.7, 'free'], [SHUTS, 'holds', 'soft'], [5, 'holds'], [5.5, 'free', 'soft']],
    },
    {
      id: 'survivor', who: 'player', asleep: true, face: WEST, faces: true, path: [[0, [14, DOOR.z]], [1.2, [12.4, DOOR.z]], [1.6, [12.5, DOOR.z], 'soft'], [SHOVE, [12.2, DOOR.z]], [LANDS, [10.6, 5.1]], [LANDS + 0.25, [10.4, 5.05]]],
      pose: [[SHOVE, 'hangs'], [SHOVE + 0.2, 'flies'], [LANDS, 'sprawls']],
    },
  ],
  lamps: [{ id: 'light', at: [CELL_LAMP.x + 0.25, 1.6, CELL_LAMP.z], color: LIGHTS.cageLamp.color, size: 1.6, power: 1, lights: 5.5 }],
  bursts: [{ at: LANDS, from: [10.3, 0.1, 5.1], of: 'sand', n: 16 }],
  jolts: [{ at: LANDS, by: 0.12 }, { at: SHUT, by: 0.16 }],
  beds: { cave: 1, drip: 0.6 },
  heard: [
    { at: 0.5, name: 'step', by: 'kept', gain: 0.5, rate: 0.8 }, { at: 1.1, name: 'step', by: 'kept', gain: 0.5, rate: 0.8 },
    { at: LANDS, name: 'thud', by: 'survivor', gain: 0.8 },
    { at: 3.1, name: 'step', by: 'kept', gain: 0.4, rate: 0.8 }, { at: 3.6, name: 'step', by: 'kept', gain: 0.35, rate: 0.8 },
    { at: SHUTS, name: 'creak', by: 'door', gain: 0.7 }, { at: SHUT, name: 'knock', by: 'door' },
  ],
};

/** Together with the fall (`CAPTURE.fall`) at most twelve seconds. */
export const TAKEN: Scene = { id: 'taken', shots: [DRAGGED, THROWN] };
