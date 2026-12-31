import { WARNING, type EndId } from './after.ts';
import { LIGHTS } from './light.ts';
import { ISLE, lampsOf, mastLamps } from './mast.ts';
import type { Heard, Key, Light, Scene, SceneSet, Shot, Stance, Thing } from './scenes.ts';

/**
 * The two endings (GAME_DESIGN section 1): the root, Vale, the cave with the boat, and the island from the sea. The same four pictures for both, so that nobody can say that one of them is the real one,
 * and different in everything that is seen and heard in them.
 *
 * They know of the game what they have to know in order not to lie: how the survivor looks, the hour and the weather outside. What one must know about the island afterwards is on the page after the
 * credits, also for whoever skips.
 */

export const ENDING_STANCES = {
  /** The engineer on the floor with his hands in his lap: `sits` in render/warden.ts, for somebody of his size. */
  offDuty: { up: -0.31, lean: [-0.08, 0, 0], body: [0.3, 0, 0], head: [0.42, 0, 0], armL: [-0.62, 0, 0.32], armR: [-0.62, 0, -0.18], legL: [-1.42, 0, -0.16], legR: [-1.36, 0, 0.16] },
  /** Beside somebody, and turned to them a little. */
  sitsBy: { up: 0.24, body: [0.16, 0.25, 0.06], head: [0.12, 0.35, 0.12], armL: [-0.7, 0, 0.1], armR: [-0.7, 0, -0.1], legL: [-1.4, 0, -0.05], legR: [-1.45, 0, 0.05] },
  /** With both hands on something as high as their chest. */
  works: { body: [0.42, 0, 0], head: [0.12, 0, 0], armL: [-1.35, 0, 0.14], armR: [-1.45, 0, -0.14] },
  /** Away from the heat. */
  shrinks: { body: [-0.16, 0, 0], head: [-0.05, 0.3, 0], armL: [-1.5, 0, 0.5], armR: [-0.3, 0, 0.12] },
} as const satisfies Record<string, Stance>;

/** From the map of the Choir to the piece of it that is cut out. */
const CUT = [22, 14] as const;
export const ENDING_SETS = {
  /** The last room as it is in the game, with the ways in and out of it. */
  lastRoom: { size: [32, 24], bottom: 0, hills: [], cave: { id: 'choir', from: CUT, without: [[0, 19, 32, 24]] } },
  /** Behind it: a basin among rocks that is open to the sea on one side, and a shelf to step into a boat from. */
  basin: {
    size: [48, 48],
    bottom: -2,
    hills: [
      { at: [22, 2], reach: [40, 15], high: 14, edge: 0.05, shore: 'ash', top: 'ash', rough: 0.05 },
      { at: [6, 20], reach: [11, 15], high: 11, edge: 0.2, shore: 'ash', top: 'ash', rough: 0.2 },
      { at: [42, 17], reach: [11, 13], high: 12, edge: 0.2, shore: 'ash', top: 'ash', rough: 0.2 },
      { at: [22, 19], reach: [9, 4.6], high: 4, edge: 0.18, shore: 'rock', top: 'rock' },
    ],
    woods: [{ kind: 'boulder', n: 4, at: [16.5, 20], reach: [3, 2], size: [0.5, 0.8] }],
  },
} as const satisfies Record<string, SceneSet>;

/** What the scenes have to know of the game. */
export interface EndingFacts {
  /** The second of the day (`TIME`), and how dark it is outside at that hour, 0 to 1. */
  hour: number;
  dark: number;
  /** 0 to 1. */
  rain: number;
  clouds: number;
}

/** In the piece that is cut out. */
const HEART = { x: 16.5, z: 8.5 };
const WARDEN = { x: 16.5, z: 11.5 };
const VALE = { x: 7.5, z: 10.5 };
const RELAYS = [[9.5, 6.5], [23.5, 6.5], [9.5, 13.5], [23.5, 13.5]] as const;
/** Where the survivor stands at the root: beside the engineer, who is in the way in front of it. */
const AT_ROOT = [18.9, 9.6] as const;
const TO_ROOT = Math.atan2(HEART.x - AT_ROOT[0], HEART.z - AT_ROOT[1]);

const COLD = 0xa8e4ff;
const FIRE = 0xff9a4a;
const LAMP = LIGHTS.cageLamp.color;

/** From what a relay does to what is seen of it: its glow, and the model, which has no light in its valves from the moment in `fails` on. */
const relays = (power: readonly (Light['power'] | undefined)[], fails: readonly (number | undefined)[] = []): { things: Thing[]; lamps: Light[] } => ({
  things: RELAYS.flatMap(([x, z], i): Thing[] => {
    const at = [x, 0, z] as const;
    const fail = fails[i];
    if (fail === undefined) return [{ id: `relay ${i}`, model: power[i] ? 'room:relay' : 'room:relayOff', at, turn: 0 }];
    return [{ id: `relay ${i} before`, model: 'room:relay', at, turn: 0, to: fail }, { id: `relay ${i}`, model: 'room:relayOff', at, turn: 0, from: fail }];
  }),
  lamps: RELAYS.flatMap(([x, z], i): Light[] => (power[i] === undefined ? [] : [{ id: `valves ${i}`, at: [x, 1.9, z], color: COLD, size: 2, power: power[i] }])),
});
const heart: Thing = { id: 'root', model: 'room:heart', at: [HEART.x, 0, HEART.z], turn: 0 };
const tangle: Thing = { id: 'tangle', model: 'room:valeRoot', at: [VALE.x, 0, VALE.z], turn: 0 };
const engineer = { id: 'engineer', who: { kept: 'warden' }, path: [WARDEN.x, WARDEN.z], face: 0, pose: 'offDuty' } as const;

/** Flames that live: each tongue swells and sinks at its own pace, never by much and never quickly. */
const tongues = (from: number, seconds: number, spots: readonly (readonly [x: number, up: number, z: number, size: number])[], burns = 0): Thing[] =>
  spots.map(([x, up, z, size], i): Thing => {
    const late = from + i * 0.35;
    const keys: Key<number>[] = burns ? [] : [[late, 0.01], [late + 0.7, size * 0.8, 'soft']];
    for (let t = burns ? 0 : late + 1.1, k = i; t <= seconds; t += 0.45, k++) keys.push([t, size * (k % 2 ? 1 : 0.8), 'soft']);
    return { id: `fire ${i}`, model: 'blaze', at: [x, up, z], turn: i * 1.3, size: keys, ...(burns ? {} : { from: late }) };
  });
const FIRES = [[17.9, 0, 9.9, 0.8], [15.1, 0, 9.7, 1], [16.6, 2.3, 8.6, 1.1], [18.3, 0.2, 8.2, 0.75], [15, 0.3, 7.6, 0.9]] as const;

const SILENCE_ROOT = 5;
const FAILS = [0.9, 1.4, 1.9, 2.4] as const;
const LIT = 2.9;
const cutOff = (): Shot => {
  const r = relays(FAILS.map((t): Key<number>[] => [[t, 1], [t + 0.35, 0]]), FAILS);
  return {
    name: 'cut off', seconds: SILENCE_ROOT, set: 'lastRoom',
    camera: { at: [[0, [16.5, 0.6, 10.2]], [LIT, [16.5, 0.6, 10.2]], [SILENCE_ROOT, [16.9, 0.9, 9.8], 'soft']], near: [[0, 0.92], [LIT, 0.95], [SILENCE_ROOT, 1.25, 'soft']], turn: 0.3 },
    dark: [[0, 1], [0.6, 0], [SILENCE_ROOT - 0.4, 0], [SILENCE_ROOT, 1]],
    bright: [[0, 1.05], [FAILS[0], 1.05], [FAILS[3] + 0.4, 0.42], [LIT, 0.42], [LIT + 1.2, 0.8, 'soft']],
    things: [heart, tangle, ...r.things, ...tongues(LIT, SILENCE_ROOT, FIRES)],
    people: [
      engineer,
      { id: 'vale', who: 'valeNow', path: [VALE.x, VALE.z], face: 1.5, pose: 'stands' },
      { id: 'survivor', who: 'player', path: [[LIT + 0.3, AT_ROOT], [LIT + 1.3, [20.2, 10.8]]], face: TO_ROOT, faces: true, pose: [[LIT - 0.1, 'works'], [LIT + 0.4, 'shrinks', 'soft'], [LIT + 1.2, 'shrinks'], [LIT + 1.8, 'stands', 'soft']] },
    ],
    lamps: [...r.lamps, { id: 'light of the fire', at: [16.5, 2.2, 9.6], color: FIRE, size: 5, power: [[LIT, 0], [LIT + 1.2, 1, 'soft']], lights: 9, from: LIT }],
    bursts: [{ at: LIT + 0.3, from: [17.9, 0.5, 9.9], of: 'splinters', n: 12 }, { at: LIT + 1.3, from: [16.5, 2, 8.6], of: 'splinters', n: 10 }],
    beds: { choir: [[0, 0.8], [FAILS[3], 0.5], [LIT + 0.8, 0]], cave: 0.6, fire: [[LIT, 0], [LIT + 1.2, 1]] },
    heard: [
      ...FAILS.map((at, i): Heard => ({ at, name: 'dies', by: `relay ${i}`, rate: 1 - i * 0.05 })),
      { at: LIT + 0.35, name: 'crack', by: 'fire 0', gain: 0.5, rate: 0.8 }, { at: LIT + 1.35, name: 'crack', by: 'fire 2', gain: 0.4, rate: 0.65 },
    ],
  };
};

const SITS = 2.7;
const VALE_TIME = 5;
/** Beside the engineer, on the side that she comes from. */
const BESIDE = [14.5, 12] as const;
const burning = (): Shot => {
  const r = relays([]);
  return {
    name: 'beside him', seconds: VALE_TIME, set: 'lastRoom',
    camera: { at: [[0, [14.8, 0.5, 11.6]], [VALE_TIME, [16, 0.5, 11.3], 'soft']], near: [[0, 1.5], [VALE_TIME, 1.65, 'soft']], turn: 0.3 },
    dark: [[0, 1], [0.6, 0], [VALE_TIME - 0.6, 0], [VALE_TIME, 1]],
    bright: [[0, 0.75], [VALE_TIME, 0.6]],
    things: [{ ...heart, model: 'room:deadHeart' }, tangle, ...r.things, ...tongues(0, VALE_TIME, FIRES, 1)],
    people: [
      engineer,
      { id: 'vale', who: 'valeNow', path: [[0, [11.2, 11.9]], [SITS, BESIDE, 'soft']], face: [[SITS, Math.PI / 2], [SITS + 0.7, 0.1, 'soft']], pose: [[SITS + 0.1, 'free'], [SITS + 1, 'sitsBy', 'soft']] },
      { id: 'survivor', who: 'player', path: [[SITS + 0.9, [19.6, 11.4]], [VALE_TIME, [20.3, 9]]], face: -1.4, pose: [[SITS + 0.8, 'stands'], [SITS + 1.1, 'free', 'soft']] },
    ],
    lamps: [{ id: 'light of the fire', at: [16.5, 2.2, 9.6], color: FIRE, size: 5, power: [[0, 0.95], [1.3, 0.85, 'soft'], [2.6, 1, 'soft'], [3.9, 0.85, 'soft'], [VALE_TIME, 0.95, 'soft']], lights: 9 }],
    bursts: [{ at: 1.6, from: [15.1, 1.2, 9.7], of: 'splinters', n: 6 }],
    beds: { cave: 0.6, fire: 1 },
    heard: [
      ...[0.7, 1.4, 2.1].map((at): Heard => ({ at, name: 'step', by: 'vale', gain: 0.4, rate: 0.9 })),
      { at: 1.6, name: 'crack', by: 'fire 1', gain: 0.35, rate: 0.7 }, { at: SITS + 0.5, name: 'rustle', by: 'vale', gain: 0.6, rate: 0.8 },
    ],
  };
};

const STARTS = [0.9, 1.5, 2.1, 2.7] as const;
const BEATS = 3.3;
/** How bright they are before that. */
const FAINT = 0.25;
/** All of them together, as slowly as somebody breathes. */
const beat = (from: number, to: number): Key<number>[] => {
  const keys: Key<number>[] = [];
  for (let t = from, k = 0; t <= to; t += 0.8, k++) keys.push([t, k % 2 ? 0.55 : 1, 'soft']);
  return keys;
};
const fitted = (): Shot => {
  // They run already, as he left them in the game, but on nothing better than the bare carrier.
  const r = relays(STARTS.map((t): Key<number>[] => [[t, FAINT], [t + 0.3, 0.85, 'soft'], ...beat(BEATS, SILENCE_ROOT)]));
  return {
    name: 'fitted', seconds: SILENCE_ROOT, set: 'lastRoom',
    camera: { at: [[0, [17.5, 0.8, 9.9]], [STARTS[0], [17.5, 0.8, 9.9]], [BEATS, [16.5, 0.6, 10.2], 'soft']], near: [[0, 1.35], [STARTS[0], 1.35], [BEATS, 0.95, 'soft']], turn: 0.3 },
    dark: [[0, 1], [0.6, 0], [SILENCE_ROOT - 0.4, 0], [SILENCE_ROOT, 1]],
    bright: [[0, 0.8], [STARTS[0], 0.8], [STARTS[3] + 0.3, 1.25]],
    things: [heart, tangle, ...r.things],
    people: [
      engineer,
      { id: 'vale', who: 'valeNow', path: [VALE.x, VALE.z], face: 1.5, pose: 'stands' },
      { id: 'survivor', who: 'player', path: [AT_ROOT[0], AT_ROOT[1]], face: [[STARTS[0], TO_ROOT], [STARTS[1], 0.4, 'soft']], pose: [[STARTS[0] - 0.2, 'works'], [STARTS[0] + 0.4, 'stands', 'soft'], [BEATS, 'stands'], [BEATS + 0.6, 'looksUp', 'soft']] },
    ],
    lamps: r.lamps,
    beds: { choir: 0.9, cave: 0.4 },
    heard: [{ at: 0.5, name: 'click', by: 'survivor' }, ...STARTS.map((at, i): Heard => ({ at, name: 'valves', by: `relay ${i}`, gain: 0.8, rate: 1 + i * 0.06 }))],
  };
};

const speaks = (): Shot => {
  const r = relays([0, 1, 2, 3].map(() => beat(0, VALE_TIME)));
  return {
    name: 'her words', seconds: VALE_TIME, set: 'lastRoom',
    camera: { at: [[0, [8.6, 0.8, 10.8]], [VALE_TIME, [9.6, 0.7, 10.2], 'soft']], near: [[0, 1.6], [VALE_TIME, 1.35, 'soft']], turn: 0.3 },
    dark: [[0, 1], [0.6, 0], [VALE_TIME - 0.4, 0], [VALE_TIME, 1]],
    bright: 1.2,
    things: [heart, tangle, ...r.things],
    people: [
      engineer,
      // She has heard herself before, but not lately.
      { id: 'vale', who: 'valeNow', path: [VALE.x, VALE.z], face: [[1.8, 0.35], [2.6, 1.2, 'soft'], [VALE_TIME, 2, 'soft']], pose: [[0.4, 'looksUp'], [1.8, 'looksUp'], [2.6, 'stands', 'soft'], [3.2, 'greets', 'soft'], [4.2, 'greets'], [4.8, 'stands', 'soft']] },
      { id: 'survivor', who: 'player', path: [[1.2, [11.6, 11.6]], [VALE_TIME, [13.6, 6.4]]], face: -1.5, pose: [[1, 'stands'], [1.3, 'free', 'soft']] },
    ],
    lamps: r.lamps,
    beds: { choir: 0.9, cave: 0.4 },
    heard: [{ at: 0.5, name: 'warning', by: 'relay 2' }, { at: 1.7, name: 'step', by: 'survivor', gain: 0.4 }, { at: 2.4, name: 'step', by: 'survivor', gain: 0.35 }, { at: 3.1, name: 'step', by: 'survivor', gain: 0.3 }],
    words: [{ from: 0.4, to: 4.6, text: WARNING[0]! }],
  };
};

const BOAT_TIME = 4;
const CASTS_OFF = 2;
const DOOR = { x: 22.5, z: 17.4 };
/** The way out of the chamber is behind them: what burns or beats in there is seen in it. */
const boat = (end: EndId, { hour, dark, rain, clouds }: EndingFacts): Shot => ({
  name: 'the tender', seconds: BOAT_TIME, set: 'basin',
  camera: { at: [[0, [23, 1, 19.6]], [CASTS_OFF, [23.6, 1, 20.6], 'soft'], [BOAT_TIME, [25, 0.8, 23], 'soft']], near: [[0, 1.25], [CASTS_OFF, 1.2], [BOAT_TIME, 1, 'soft']], turn: 0.42 },
  dark: [[0, 1], [0.5, 0], [BOAT_TIME - 0.5, 0], [BOAT_TIME, 1]],
  time: hour, bright: 0.8 + dark * 1.2, clouds, rain,
  things: [
    { id: 'way out', model: 'place:tidewell', at: [DOOR.x, 0, DOOR.z], turn: 0 },
    { id: 'tender', model: 'tender', at: [[0, [25.6, 0, 24]], [CASTS_OFF, [25.6, 0, 24]], [BOAT_TIME, [28.4, 0, 31], 'soft']], turn: 0.38, floats: 0.08 },
  ],
  people: [
    { id: 'survivor', who: 'player', path: [[0, [22.8, 19.4]], [1.35, [25, 22.6]]], to: 1.5 },
    { id: 'survivor aboard', who: 'player', on: 'tender', path: [0, -0.55], up: 0.3, face: 0, pose: 'steers', from: 1.5 },
  ],
  lamps: [
    end === 'silence'
      ? { id: 'behind them', at: [DOOR.x, 0.9, DOOR.z + 0.4], color: FIRE, size: 3, power: [[0, 0.9], [0.9, 0.7, 'soft'], [1.7, 0.85, 'soft'], [3.3, 0, 'soft']], lights: 6 }
      : { id: 'behind them', at: [DOOR.x, 0.9, DOOR.z + 0.4], color: COLD, size: 3, power: beat(0, BOAT_TIME), lights: 6 },
    { id: 'lamp of the tender', on: 'tender', at: [0, 1, 0.9], color: LAMP, size: 1.2, power: [[1.6, 0], [1.8, 1]] },
  ],
  bursts: [{ at: 1.55, from: [25.6, 0.1, 23.6], of: 'spray', n: 8 }],
  beds: { sea: 0.7, breeze: 0.3, rain: rain * 0.6, ...(end === 'silence' ? { fire: [[0, 0.4], [3.3, 0]] } : { choir: 0.5 }) },
  heard: [
    { at: 0.5, name: 'step', by: 'survivor', gain: 0.5 }, { at: 1, name: 'step', by: 'survivor', gain: 0.5 }, { at: 1.55, name: 'splash', by: 'survivor aboard', gain: 0.5, rate: 0.8 },
    { at: CASTS_OFF + 0.2, name: 'scrape', by: 'tender', gain: 0.4, rate: 0.9 },
  ],
});

const SEA_TIME = 5;
const sea = (end: EndId, { hour, dark, rain, clouds }: EndingFacts): Shot => ({
  name: 'the island', seconds: SEA_TIME, set: 'sea',
  camera: { at: [[0, [42, 1.8, 31]], [SEA_TIME, [40.5, 1.6, 33.3], 'soft']], near: [[0, 0.5], [SEA_TIME, 0.45, 'soft']], turn: 0.42 },
  dark: [[0, 1], [0.6, 0], [SEA_TIME - 1, 0], [SEA_TIME, 1]],
  time: hour, bright: 1 + dark * 0.9, clouds, rain,
  things: [
    { id: 'far mast', model: 'place:mast', at: [ISLE.x, 0, ISLE.z], turn: 0, size: ISLE.size },
    { id: 'tender', model: 'tender', at: [[0, [41, 0, 36.6]], [SEA_TIME, [37.2, 0, 43]]], floats: 0.12 },
  ],
  people: [{ id: 'survivor', who: 'player', on: 'tender', path: [0, -0.55], up: 0.3, face: 0, pose: 'steers' }],
  lamps: [...(end === 'transmit' ? mastLamps(lampsOf(ISLE.x, 0, ISLE.z, ISLE.size), 'beacon', 5) : []), { id: 'lamp of the tender', on: 'tender', at: [0, 1, 0.9], color: LAMP, size: 1.5, power: 1 }],
  beds: { sea: 0.8, breeze: end === 'silence' ? 0.55 : 0.35, rain: rain * 0.6, ...(end === 'transmit' && { mast: 0.5 }) },
  heard: [
    ...(end === 'transmit' ? [{ at: 0, name: 'ping', by: 'beacon' }, { at: 0.6, name: 'warning', by: 'beacon' }, { at: 3, name: 'ping', by: 'beacon' }] as const : []),
    { at: 1.6, name: 'splash', by: 'tender', gain: 0.35, rate: 0.8 }, { at: 3.7, name: 'splash', by: 'tender', gain: 0.3, rate: 0.75 },
  ],
  ...(end === 'transmit' && { words: [{ from: 0.4, to: 4.6, text: WARNING[1]! }] }),
});

export const endingScene = (end: EndId, facts: EndingFacts): Scene => ({
  id: end,
  shots: [...(end === 'silence' ? [cutOff(), burning()] : [fitted(), speaks()]), boat(end, facts), sea(end, facts)],
});

/** One of each, for whatever goes through all scenes and for making their models. They are the same at every hour. */
const NOON: EndingFacts = { hour: 150, dark: 0, rain: 0, clouds: 0 };
export const SILENCED = endingScene('silence', NOON);
export const TRANSMITTED = endingScene('transmit', NOON);

