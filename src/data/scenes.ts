import type { G } from '../sim/world/area.ts';
import { CAPTURE_SETS, CAPTURE_STANCES, TAKEN } from './captureScene.ts';
import type { SoundName } from './cues.ts';
import type { KeptType } from './enemies.ts';
import { TIME, type LightKind } from './light.ts';
import type { NodeKind } from './nodes.ts';
import type { CaveId, PlaceId } from './places.ts';
import { ENDING_SETS, ENDING_STANCES, SILENCED, TRANSMITTED } from './endings.ts';
import { ISLE, lampsOf, mastLamps } from './mast.ts';
import { AT_BEACON, IN_CAVES } from './placeScenes.ts';
import { GATHERING } from './raidScene.ts';
import type { Bed } from './sounds.ts';
import { FIRST_LOOK, type Look } from './survivors.ts';
import { VALE_MET, VALE_STANCES } from './valeScene.ts';
import { WARDEN_MET, WARDEN_STANCES } from './wardenScene.ts';

/**
 * Short scenes that are told by pictures: the opening, waking up on the shore, being taken alive (captureScene.ts), the end of a survivor (endScene.ts) and the two endings (endings.ts). A scene is all data: what stands there, who does what, where the camera looks, what is heard and what is said. The
 * player for them (`render/scenes`, `ui/scene.ts`) knows no scene by name, so another one needs only data. "Scenes" in docs/ARCHITECTURE.md says how to add one.
 *
 * GAME_DESIGN section 1 holds the secrets of the game. Nothing of them may be in the opening, not even as a hint: `tests/unit/scenes.test.ts` looks for the words.
 */

type Numbers = readonly number[];
/** What something is at a moment of its shot, in seconds. Between two of them it changes evenly, or, with `soft`, gently from rest to rest. */
export type Key<T> = readonly [at: number, value: T, how?: 'soft'];
/** The same all the time, or from moment to moment. */
export type Track<T extends number | string | Numbers> = T | readonly Key<T>[];

/** East, up and south, in metres. Up counts from the ground or, over the sea, from the water. On the map of the game they count from the player, and "south" is toward the sea. */
export type Spot = readonly [x: number, up: number, z: number];
export type Flat = readonly [x: number, z: number];

/** The models that are made for scenes alone (`render/scenes/models.ts`). */
export type SceneModel = 'launch' | 'boat' | 'bow' | 'stern' | 'wave' | 'tent' | 'tentDown' | 'table' | 'cases' | 'case' | 'flotsam' | 'lantern' | 'tender' | 'blaze';
/** Those, and whatever the game has already. */
export type ModelRef = SceneModel | `place:${PlaceId}` | `node:${NodeKind}` | `light:${LightKind}` | `room:${RoomModel}`;
/** What stands in the last room of the Choir. */
export type RoomModel = 'heart' | 'deadHeart' | 'relay' | 'relayOff' | 'valeRoot';

/** Those who came to the island first. They look like nobody that the player meets later, or the opening would give something away. */
export type CrewId = 'vale' | 'surveyor' | 'boatman' | /** Vale as the player finds her. */ 'valeNow';
/** `player` is the survivor of this game. One of the Kept wears what those of its kind with that `id` do in the game. */
export type Who = 'player' | CrewId | Look | { kept: KeptType; id?: number };

type Turn = readonly [x: number, y: number, z: number];
/** How somebody holds themselves, as turns of the bones in radians. A limb goes forward with a negative x. What is not in here moves as it does in the game: it walks, or it breathes. */
export interface Stance {
  /** Height of the hips in metres. */
  up?: number;
  /** They are held up by the water, not by the ground under it. */
  afloat?: true;
  /** All of them, around the hips. */
  lean?: Turn;
  body?: Turn;
  head?: Turn;
  armL?: Turn;
  armR?: Turn;
  legL?: Turn;
  legR?: Turn;
}

export const STANCES = {
  /** As in the game. */
  free: {},
  sits: { up: 0.24, body: [0.12, 0, 0], armL: [-0.7, 0, 0.1], armR: [-0.7, 0, -0.1], legL: [-1.45, 0, 0], legR: [-1.4, 0, 0] },
  steers: { up: 0.3, body: [0.05, -0.2, 0], armL: [-0.5, 0, 0.1], armR: [0.95, 0, 0.35], legL: [-1.4, 0, 0], legR: [-1.4, 0, 0] },
  /** Low in a boat, with both hands on its rails. */
  clings: { up: 0.24, body: [0.6, 0, 0], head: [-0.35, 0, 0], armL: [-0.7, 0, -0.9], armR: [-0.7, 0, 0.9], legL: [-1.45, 0, 0], legR: [-1.4, 0, 0] },
  carries: { body: [-0.1, 0, 0], armL: [-1.25, 0, 0.12], armR: [-1.25, 0, -0.12] },
  looksUp: { head: [-0.55, 0, 0], body: [-0.06, 0, 0] },
  shades: { head: [-0.3, 0, 0], armR: [-2.35, 0, -0.75] },
  points: { armR: [-1.65, 0, 0], head: [-0.2, 0, 0] },
  /** Still, whatever they were doing. For somebody whom a scene has stopped in the middle of a step. */
  stands: { body: [0.05, 0, 0], head: [0, 0, 0], armL: [0, 0, -0.08], armR: [0, 0, 0.08], legL: [0, 0, 0], legR: [0, 0, 0] },
  bends: { body: [0.95, 0, 0], head: [-0.2, 0, 0], armL: [-1.1, 0, 0], armR: [-1.2, 0, 0] },
  /** On the belly, the arms ahead: put down there by the sea, and not laid down to rest. */
  lies: { up: 0.17, lean: [1.47, 0, 0], body: [0, 0, 0.06], head: [-0.3, 0.75, 0], armL: [-2.75, 0, -0.5], armR: [-2.2, 0, 0.75], legL: [0.02, 0, -0.12], legR: [0.05, 0, 0.16] },
  lifts: { up: 0.3, lean: [1.18, 0, 0], body: [-0.3, 0, 0], head: [-0.55, 0, 0], armL: [-1.05, 0, -0.2], armR: [-1.05, 0, 0.2], legL: [0.12, 0, -0.08], legR: [0.12, 0, 0.1] },
  kneels: { up: 0.4, lean: [0, 0, 0], body: [0.5, 0, 0], head: [0.15, 0, 0], armL: [-0.75, 0, -0.1], armR: [-0.55, 0, 0.1], legL: [-1.35, 0, 0], legR: [1.05, 0, 0] },
  ...CAPTURE_STANCES,
  ...VALE_STANCES,
  ...WARDEN_STANCES,
  ...ENDING_STANCES,
  swims: { afloat: true, up: -0.12, lean: [1.1, 0, 0], head: [-0.8, 0, 0], armL: [-2.6, 0, -0.5], armR: [-2.6, 0, 0.5] },
} as const satisfies Record<string, Stance>;
export type StanceId = keyof typeof STANCES;

/** From when to when something is there, in seconds of its shot. Without them it always is. */
interface While {
  from?: number;
  to?: number;
}

export interface Person extends While {
  id: string;
  who: Who;
  /** Where they go. They turn the way that they walk. */
  path: Track<Flat>;
  /** They are on this thing and move with it: their path and `up` count from its middle. */
  on?: string;
  up?: Track<number>;
  /** Which way they look, in radians from south, against the clock as seen from above. Without it they look where they last went. */
  face?: Track<number>;
  /** They look that way also while they move: whoever pulls, is pulled or is thrown does not go where they look. */
  faces?: true;
  pose?: Track<StanceId>;
  /** With closed eyes. */
  asleep?: true;
  /** In both hands. */
  carries?: SceneModel;
}

export interface Thing extends While {
  id: string;
  model: ModelRef;
  at: Track<Spot>;
  /** Radians around the upright, like `face`. Without it a thing that moves turns the way that it goes. */
  turn?: Track<number>;
  /** How far it leans forward and to its side, in radians. */
  tip?: Track<Flat>;
  size?: Track<number>;
  /** It lies on the water, and goes up and down with it by so many metres. */
  floats?: Track<number>;
  /** Laid on level ground near its place, which has to reach this far to each side. For things on the map of the game, whose ground nobody has made for the scene. Without such a place it is left out. */
  level?: number;
}

/** A lamp that shines, with a glow around it. */
export interface Light extends While {
  id: string;
  on?: string;
  at: Track<Spot>;
  color: number;
  /** How far its glow reaches, in metres. */
  size: number;
  /** 0 to 1, or the beat of the beacon (`BEACON`). */
  power: Track<number> | 'beacon';
  /** It also lights up the ground this far around it. Only one at a time can. */
  lights?: number;
}

/** Bits that fly up. */
export interface Burst {
  at: number;
  from: Spot;
  of: 'spray' | 'sand' | 'splinters' | 'dust';
  n: number;
}

/** Something is heard. `by` is the person, thing or lamp that is seen doing it, or `sea`, `player` or `mast`: nothing is heard that is not seen. */
export interface Heard {
  at: number;
  name: SoundName;
  by: string;
  gain?: number;
  rate?: number;
}

export interface Line {
  from: number;
  to: number;
  text: string;
}

export interface Shot {
  name: string;
  seconds: number;
  /** A made-up stage, a piece of the map of the game somewhere else (`PlotId`), or `world`: that map around the player. */
  set: SetId | PlotId | 'world';
  /** On the map of the game: which way is "south", as a model turns, if not toward the sea. The same in all such shots of a scene. */
  way?: number;
  camera: {
    /** What it looks at. */
    at: Track<Spot>;
    /** How near it is. 1 is as in play. */
    near: Track<number>;
    /** Where it stands around that, in radians. A quarter of a half turn is as in play, and on the map of the game this counts from where the player has it. */
    turn?: Track<number>;
  };
  /** Black over the picture, 0 to 1. */
  dark?: Track<number>;
  /** The same for those who want less flashing, if the dark comes and goes in the middle of the shot. */
  calm?: Track<number>;
  /** The second of the day (`TIME`), for a made-up stage. More than a day goes round. The map of the game has its own time and weather. */
  time?: Track<number>;
  /** The one that stands still for those who want less flashing, if days go by. */
  still?: number;
  /** How much brighter or darker than such an hour is in play. */
  bright?: Track<number>;
  rain?: Track<number>;
  clouds?: Track<number>;
  /** How far what grows has grown, 0 to 1 (`SceneSet.grown`). */
  growth?: Track<number>;
  /** Rollers come in from one line to another, so many times as high as they are made, around the middle of `across`. */
  swell?: { high: number; from: number; to: number; across: number };
  /** The survivor who is on the map of the game. They look inland while `face` is 0, and where the game has them look at 1. */
  player?: { pose: Track<StanceId>; face?: Track<number> };
  /** On the map of the game: nobody but the survivor is in the picture. */
  alone?: true;
  /**
   * On the map of the game, with `way: 0`: the picture is about a place where the player is not. One sees so many metres around `at`, whatever the dark hides there or a room that nobody has been in, and
   * nobody of the Kept is in it. `much` is how far that holds, 0 to 1, for a picture that begins as the player sees it.
   */
  there?: { at: Flat; sees: Track<number>; much?: Track<number> };
  /** On the map of the game: this one of those in the last room is not where the game has them, because `people` has them too. */
  without?: 'vale' | 'warden';
  /** A sheet of water runs up the shore and back: how far from the player its edge is, in metres toward the sea. */
  wash?: Track<number>;
  people?: readonly Person[];
  things?: readonly Thing[];
  lamps?: readonly Light[];
  bursts?: readonly Burst[];
  /** The picture is struck, by so many metres. Not for those who want less shaking. */
  jolts?: readonly { at: number; by: number }[];
  beds?: Partial<Record<Bed, Track<number>>>;
  heard?: readonly Heard[];
  words?: readonly Line[];
}

export interface Scene {
  id: string;
  shots: readonly Shot[];
  /** Things of the last shot that stay on the map after it, until the player has gone away. */
  leaves?: readonly string[];
}

/** A piece of the map of this game that is cut out for one scene, wherever it is: the camp of the survivor, or where they lie. What stands there comes from the game (`render/scenes/plot.ts`). */
export type PlotId = 'home' | 'grave';

type Ground = keyof typeof G;

/** A made-up stage. Heights are in the half-metre steps of the maps, where the sea is at 2. */
export interface SceneSet {
  size: readonly [w: number, h: number];
  bottom: number;
  /** Hills, the later ones over the earlier: their middle, how far they reach, how high they are, over which part of that they rise, and what they are made of below the first two steps and above. */
  hills: readonly { at: Flat; reach: Flat; high: number; edge: number; shore: Ground; top: Ground; rough?: number }[];
  /** In place of hills a piece of a cave of the game, as large as `size`, whose north-western corner is the tile `from` of its map. The light is that of the cave. */
  cave?: { id: CaveId; from: Flat; /** What is taken away down to the floor, so that one can look in, and is bare rock there: from west and north to east and south. */ without: readonly (readonly [x0: number, z0: number, x1: number, z1: number])[] };
  /** What is scattered over them, on dry ground. */
  woods?: readonly Scatter[];
  /** What comes up over the years (`Shot.growth`). */
  grown?: readonly Scatter[];
}
export interface Scatter {
  kind: NodeKind;
  n: number;
  at: Flat;
  reach: Flat;
  size: readonly [from: number, to: number];
  /** Nothing within this many metres of these. */
  clear?: readonly (readonly [x: number, z: number, r: number])[];
}

const CAMP_CLEAR = [[27, 21, 5.5], [17.5, 25.5, 3.6], [23, 29.5, 3.6], [22.5, 24.5, 2.5], [27, 27.5, 2.5]] as const;

export const SETS = {
  /** A bay that nobody has set foot in. */
  bay: {
    size: [64, 48],
    bottom: -2,
    hills: [
      { at: [32, -4], reach: [60, 31], high: 5, edge: 0.42, shore: 'sand', top: 'grass', rough: 0.05 },
      { at: [30, 0], reach: [44, 17], high: 8, edge: 0.4, shore: 'grass', top: 'forest', rough: 0.12 },
      { at: [50, 21], reach: [9, 8], high: 6, edge: 0.6, shore: 'rock', top: 'rock', rough: 0.25 },
      { at: [12, 25], reach: [6, 4], high: 4, edge: 0.6, shore: 'rock', top: 'rock', rough: 0.3 },
    ],
    woods: [
      { kind: 'pine', n: 46, at: [32, 5], reach: [30, 7], size: [0.85, 1.35] },
      { kind: 'bush', n: 14, at: [32, 13], reach: [26, 3], size: [0.8, 1.1] },
      { kind: 'reeds', n: 16, at: [32, 16], reach: [24, 2.5], size: [0.7, 1] },
    ],
  },
  /** The hill above it, where the camp is set up. */
  hill: {
    size: [48, 48],
    bottom: 2,
    hills: [
      { at: [24, 24], reach: [60, 60], high: 8, edge: 0.3, shore: 'grass', top: 'grass' },
      { at: [6, 10], reach: [20, 16], high: 11, edge: 0.5, shore: 'grass', top: 'forest', rough: 0.15 },
    ],
    woods: [
      { kind: 'pine', n: 34, at: [8, 12], reach: [14, 14], size: [0.95, 1.4], clear: [...CAMP_CLEAR, [16, 21, 2.2], [13, 19, 2], [10.5, 16.5, 1.8]] },
      { kind: 'pine', n: 12, at: [40, 12], reach: [8, 9], size: [0.9, 1.3], clear: CAMP_CLEAR },
      { kind: 'boulder', n: 4, at: [36, 32], reach: [7, 6], size: [0.7, 1], clear: CAMP_CLEAR },
    ],
    grown: [
      { kind: 'bush', n: 26, at: [23, 26], reach: [13, 9], size: [0.6, 1.15], clear: [[27, 21, 3.6]] },
      { kind: 'fern', n: 40, at: [22, 27], reach: [13, 9], size: [0.8, 1.4], clear: [[27, 21, 3.2]] },
      { kind: 'pine', n: 9, at: [20, 27], reach: [12, 8], size: [0.35, 0.7], clear: [[27, 21, 4.5]] },
    ],
  },
  /** Open water, and far off the island as somebody sees it who comes from the sea. */
  sea: {
    size: [80, 80],
    bottom: -2,
    hills: [{ at: [44, 26], reach: [17, 8], high: 7, edge: 0.8, shore: 'rock', top: 'forest', rough: 0.3 }],
    woods: [{ kind: 'pine', n: 16, at: [42, 25], reach: [8, 3], size: [0.4, 0.6], clear: [[46, 25, 2]] }],
  },
  /** The same shore from near by: black rocks in front of a beach. */
  reef: {
    size: [64, 56],
    bottom: -2,
    hills: [
      { at: [32, -2], reach: [70, 20], high: 5, edge: 0.4, shore: 'sand', top: 'grass', rough: 0.06 },
      { at: [35, 26], reach: [4.2, 3], high: 5, edge: 0.7, shore: 'ash', top: 'ash', rough: 0.35 },
      { at: [22, 23], reach: [3.4, 2.6], high: 4, edge: 0.7, shore: 'ash', top: 'ash', rough: 0.35 },
      { at: [45, 22], reach: [4.4, 2.6], high: 5, edge: 0.7, shore: 'ash', top: 'ash', rough: 0.35 },
      { at: [28.5, 33], reach: [2.4, 1.8], high: 4, edge: 0.8, shore: 'ash', top: 'ash', rough: 0.3 },
    ],
    woods: [{ kind: 'pine', n: 20, at: [32, 4], reach: [28, 4], size: [0.8, 1.2] }],
  },
  /** A glade in a wood, from where they look at the base. No tree stands where its crown would hide the glade from the camera. */
  wood: {
    size: [64, 64],
    bottom: 4,
    hills: [{ at: [32, 32], reach: [60, 60], high: 8, edge: 0.3, shore: 'grass', top: 'forest' }],
    woods: [
      { kind: 'pine', n: 90, at: [32, 32], reach: [24, 24], size: [0.9, 1.35], clear: [[32, 32, 6], [34.5, 37.5, 6], [37, 43, 7]] },
      { kind: 'deadTree', n: 14, at: [33, 34], reach: [13, 11], size: [0.9, 1.2], clear: [[32, 32, 6]] },
      { kind: 'fern', n: 60, at: [32, 33], reach: [13, 12], size: [0.8, 1.4], clear: [[32, 32, 2]] },
      { kind: 'bush', n: 14, at: [32, 33], reach: [14, 12], size: [0.6, 1], clear: [[32, 32, 5.5]] },
    ],
  },
  ...CAPTURE_SETS,
  ...ENDING_SETS,
} as const satisfies Record<string, SceneSet>;
export type SetId = keyof typeof SETS;

/** Turned a little to the side, so that shore and waves run across the picture and every block still shows two sides. */
const ASIDE = 0.42;
const LAMP = 0xffd79a;

/** The volunteers. Everybody of the flotilla wears its orange, and each came in a boat of their own. The first is the first survivor of every game. */
const SECOND: Look = { skin: 'brown', hair: 'black', cut: 'curls', build: 'broad', clothes: 'navy', orange: 'jacket', own: 'none' };
const THIRD: Look = { skin: 'fair', hair: 'straw', cut: 'woolHat', build: 'tall', clothes: 'plum', orange: 'vest', own: 'none' };
const FOURTH: Look = { skin: 'olive', hair: 'grey', cut: 'beard', build: 'middle', clothes: 'wool', orange: 'bib', own: 'none' };

const LANDING: Shot = {
  name: 'landing', seconds: 7.5, set: 'bay',
  camera: { at: [[0, [30, 0.5, 25]], [7.5, [32, 1, 20], 'soft']], near: [[0, 0.72], [7.5, 0.86, 'soft']], turn: ASIDE },
  dark: [[0, 1], [0.2, 1], [1.3, 0], [7, 0], [7.5, 1]],
  time: 58, bright: 1.05,
  things: [
    { id: 'launch', model: 'launch', at: [[0, [31, 0, 36]], [3.2, [31.5, 0, 24], 'soft'], [7.5, [31.5, 0, 24]]], turn: Math.PI, floats: [[0, 0.09], [3, 0.09], [3.4, 0.01]] },
    { id: 'cases', model: 'cases', at: [27.6, 0, 19.5], turn: 0.3, from: 5.6 },
  ],
  people: [
    { id: 'vale aboard', who: 'vale', on: 'launch', path: [0, 2.1], up: 0.55, face: 0, pose: 'free', to: 3.5 },
    { id: 'surveyor aboard', who: 'surveyor', on: 'launch', path: [0.45, -0.1], up: 0.4, face: 0, pose: 'free', to: 4.1 },
    { id: 'boatman aboard', who: 'boatman', on: 'launch', path: [0, -2.1], up: 0.4, face: 0, pose: 'steers', to: 4.7 },
    { id: 'vale', who: 'vale', path: [[3.5, [31.5, 21.7]], [6, [33, 17.2]]], up: [[3.5, 0.4], [3.75, 0]], pose: [[5.9, 'free'], [6.4, 'shades', 'soft']], from: 3.5 },
    { id: 'surveyor', who: 'surveyor', path: [[4.1, [31, 22]], [5.6, [28.4, 19.6]]], up: [[4.1, 0.3], [4.3, 0]], pose: [[5.5, 'carries'], [5.8, 'free', 'soft']], carries: 'case', from: 4.1 },
    { id: 'boatman', who: 'boatman', path: [[4.7, [32, 22]], [7.5, [29.6, 18.6]]], up: [[4.7, 0.3], [4.9, 0]], pose: 'carries', carries: 'case', from: 4.7 },
  ],
  bursts: [{ at: 3, from: [31.5, 0.1, 21.4], of: 'spray', n: 22 }],
  beds: { sea: 0.75, breeze: 0.4 },
  heard: [
    { at: 3, name: 'scrape', by: 'launch', gain: 0.7 },
    { at: 3.75, name: 'step', by: 'vale', gain: 0.6 }, { at: 4.3, name: 'step', by: 'surveyor', gain: 0.5 }, { at: 4.9, name: 'step', by: 'boatman', gain: 0.5 },
    { at: 5.6, name: 'thud', by: 'cases', gain: 0.35 },
  ],
  words: [{ from: 1.2, to: 7, text: 'Dr. Imogen Vale, a field biologist, landed on an island that is on no chart.' }],
};

const HILL = { x: 28.5, z: 21.5 };
const CAMP: readonly Thing[] = [
  { id: 'mast', model: 'place:mast', at: [HILL.x, 0, HILL.z], turn: 0 },
  { id: 'cases', model: 'cases', at: [26.8, 0, 27.6], turn: 0.4 },
];
const HILL_LAMPS = lampsOf(HILL.x, 0, HILL.z);

const BEACON_LIT: Shot = {
  name: 'beacon', seconds: 8.5, set: 'hill',
  camera: { at: [[0, [24, 4.6, 22.5]], [3, [24, 4.6, 22.5]], [8.5, [22, 4.4, 22], 'soft']], near: 0.59, turn: ASIDE },
  dark: [[0, 1], [0.6, 0], [8, 0], [8.5, 1]],
  time: [[0, TIME.duskStarts + 14], [8.5, TIME.duskStarts + 32]], bright: 1.25,
  things: [
    ...CAMP,
    { id: 'tent', model: 'tent', at: [17.5, 0, 25.5], turn: 0.75 },
    { id: 'other tent', model: 'tent', at: [22.6, 0, 29.6], turn: 0.2 },
    { id: 'table', model: 'table', at: [23.4, 0, 23.4], turn: 0.3 },
  ],
  people: [
    { id: 'vale', who: 'vale', path: [[3.6, [24.9, 24.8]], [8.5, [11.2, 17]]], pose: [[1, 'free'], [1.5, 'looksUp', 'soft'], [3, 'looksUp'], [3.5, 'free', 'soft']], face: [[3.3, 2.3], [3.7, -1.9, 'soft']], to: 8.4 },
    { id: 'surveyor', who: 'surveyor', path: [21.9, 25], face: [[3.8, 2.2], [4.6, -2.2, 'soft']], pose: [[1, 'free'], [1.6, 'looksUp', 'soft'], [3.2, 'looksUp'], [3.8, 'free', 'soft']] },
    { id: 'boatman', who: 'boatman', path: [25.6, 28.9], face: 2.6, pose: [[0.2, 'bends'], [1.1, 'bends'], [1.7, 'looksUp', 'soft']] },
  ],
  lamps: [
    ...mastLamps(HILL_LAMPS, 'beacon', 3.6),
    { id: 'lantern', on: 'vale', at: [0.42, 0.75, 0.2], color: LAMP, size: 1.1, power: [[3.2, 0], [3.5, 1]], lights: 4.5 },
  ],
  beds: { breeze: 0.45, mast: 0.5 },
  heard: [
    { at: 0, name: 'ping', by: 'beacon' }, { at: 3, name: 'ping', by: 'beacon' }, { at: 6, name: 'ping', by: 'beacon' },
    { at: 3.3, name: 'click', by: 'lantern', gain: 0.5 },
    { at: 4.4, name: 'step', by: 'vale', gain: 0.45 }, { at: 5.2, name: 'step', by: 'vale', gain: 0.35 }, { at: 6, name: 'step', by: 'vale', gain: 0.25 },
  ],
  words: [{ from: 0.7, to: 3.7, text: 'She put up a radio beacon.' }, { from: 4.3, to: 8, text: 'Then nobody heard from her again.' }],
};

/** From one dusk to a later one. Days go by, but none faster than the eye can follow, and none of them blinks. */
const YEARS: Shot = {
  name: 'years', seconds: 7.5, set: 'hill',
  camera: { at: [[0, [22, 4.4, 22]], [7.5, [24, 4.4, 22.5], 'soft']], near: [[0, 0.59], [7.5, 0.62, 'soft']], turn: ASIDE },
  dark: [[0, 1], [0.6, 0], [7, 0], [7.5, 1]],
  time: [[0, TIME.duskStarts + 28], [6.4, TIME.duskStarts + 28 + TIME.day * 3], [7.5, TIME.duskStarts + 32 + TIME.day * 3]], still: TIME.duskStarts + 22, bright: 1.35,
  growth: [[0.6, 0], [6.6, 1]],
  things: [
    ...CAMP,
    { id: 'tent', model: 'tent', at: [17.5, 0, 25.5], turn: 0.75, to: 2.6 },
    { id: 'fallen tent', model: 'tentDown', at: [17.5, 0, 25.5], turn: 0.75, from: 2.6 },
    { id: 'other tent', model: 'tent', at: [22.6, 0, 29.6], turn: 0.2, to: 4.6 },
    { id: 'other fallen tent', model: 'tentDown', at: [22.6, 0, 29.6], turn: 0.2, from: 4.6 },
    { id: 'table', model: 'table', at: [23.4, 0, 23.4], turn: 0.3 },
  ],
  lamps: mastLamps(HILL_LAMPS, 'beacon', 3.6),
  beds: { breeze: 0.5, mast: 0.5 },
  heard: [
    { at: 0, name: 'ping', by: 'beacon' }, { at: 3, name: 'ping', by: 'beacon' }, { at: 6, name: 'ping', by: 'beacon' },
    { at: 2.6, name: 'rustle', by: 'fallen tent', gain: 0.6, rate: 0.7 }, { at: 4.6, name: 'rustle', by: 'other fallen tent', gain: 0.6, rate: 0.75 },
  ],
  words: [{ from: 0.9, to: 6.8, text: 'The beacon went on, year after year.' }],
};

/** A boat with its own light, and somebody in it. */
const sails = (id: string, who: Look, from: Flat, to: Flat, seconds: number): { things: Thing[]; people: Person[]; lamps: Light[] } => ({
  things: [{ id, model: 'boat', at: [[0, [from[0], 0, from[1]]], [seconds, [to[0], 0, to[1]]]], floats: 0.12 }],
  people: [{ id: `${id} sailor`, who, on: id, path: [0, -0.75], up: 0.32, face: 0, pose: 'steers' }],
  lamps: [{ id: `${id} lamp`, on: id, at: [0, 1.75, 0.55], color: LAMP, size: 1.5, power: 1 }],
});
/** All of them stay above the words, which take the lowest quarter of the smallest screen. */
const FLEET = [
  sails('first boat', FIRST_LOOK, [30, 50], [37.5, 38], 8), sails('second boat', SECOND, [34.6, 45.8], [41.2, 34.9], 8), sails('third boat', THIRD, [23, 53], [31.5, 42], 8), sails('fourth boat', FOURTH, [40, 47], [44.8, 36.5], 8),
];

const FLOTILLA_SAILS: Shot = {
  name: 'flotilla', seconds: 8, set: 'sea',
  camera: { at: [[0, [39.5, 0.5, 36]], [8, [41.5, 1.5, 32.5], 'soft']], near: [[0, 0.44], [8, 0.42, 'soft']], turn: ASIDE },
  dark: [[0, 1], [0.6, 0], [7.5, 0], [8, 1]],
  time: TIME.duskStarts + 31, bright: 1.9, clouds: [[0, 0], [8, 0.5]],
  things: [{ id: 'far mast', model: 'place:mast', at: [ISLE.x, 0, ISLE.z], turn: 0, size: ISLE.size }, ...FLEET.flatMap((o) => o.things)],
  people: FLEET.flatMap((o) => o.people),
  lamps: [...mastLamps(lampsOf(ISLE.x, 0, ISLE.z, ISLE.size), 'beacon', 5), ...FLEET.flatMap((o) => o.lamps)],
  beds: { sea: 0.8, breeze: 0.35 },
  heard: [
    { at: 0, name: 'ping', by: 'beacon' }, { at: 3, name: 'ping', by: 'beacon' }, { at: 6, name: 'ping', by: 'beacon' },
    { at: 1.6, name: 'splash', by: 'second boat', gain: 0.35, rate: 0.8 }, { at: 4.6, name: 'splash', by: 'first boat', gain: 0.35, rate: 0.8 },
  ],
  words: [{ from: 0.9, to: 7.2, text: 'This spring, volunteers went to look for her. They steered by its light.' }],
};

const STRIKE = 2.6;
const WRECK: Shot = {
  name: 'wreck', seconds: 7.5, set: 'reef',
  camera: { at: [[0, [31, 0, 30]], [STRIKE, [33, 0, 26], 'soft'], [7.5, [32, 0, 23.5], 'soft']], near: [[0, 0.74], [7.5, 0.84, 'soft']], turn: ASIDE },
  dark: [[0, 1], [0.6, 0], [6.6, 0], [7.5, 1]],
  time: TIME.duskStarts + 27, bright: 1.75, clouds: 1, rain: 1, swell: { high: 0.85, from: 44, to: 17, across: 33 },
  things: [
    { id: 'first boat', model: 'boat', at: [[0, [30, 0, 40]], [STRIKE, [34.2, 0, 28.6]]], tip: [[0, [0, 0]], [0.8, [-0.22, 0.25], 'soft'], [1.7, [0.2, -0.3], 'soft'], [STRIKE, [-0.3, 0.1], 'soft']], floats: 0.35, to: STRIKE },
    { id: 'bow', model: 'bow', at: [[STRIKE, [34.2, 0.1, 28.6]], [3.3, [34.6, 0.75, 27.6], 'soft'], [7.5, [34.8, 0.7, 27.5]]], turn: 2.75, tip: [[STRIKE, [-0.3, 0.1]], [3.3, [-0.55, 0.45], 'soft'], [7.5, [-0.5, 0.5]]], from: STRIKE },
    { id: 'stern', model: 'stern', at: [[STRIKE, [34.2, 0, 28.6]], [4, [31.8, -0.1, 29.4], 'soft'], [7, [30.6, -1.5, 28.6]]], turn: [[STRIKE, 2.75], [7, 1.6]], tip: [[STRIKE, [0, 0]], [7, [0.75, -0.5], 'soft']], floats: 0.2, from: STRIKE },
    { id: 'second boat', model: 'boat', at: [[0, [40, 0, 38]], [4.4, [43.6, 0, 24.6]], [7.5, [43.4, 0.35, 24.2], 'soft']], turn: [[0, 2.85], [4.4, 2.9], [5.4, 3.9, 'soft']], tip: [[0, [0.15, -0.2]], [1, [-0.2, 0.25], 'soft'], [2.2, [0.2, -0.25], 'soft'], [3.4, [-0.2, 0.2], 'soft'], [4.4, [0.1, 0]], [5.2, [-0.15, 1.35], 'soft']], floats: [[0, 0.35], [4.4, 0.3], [5.2, 0.05]] },
    { id: 'third boat', model: 'boat', at: [[0, [21, 0, 41]], [7.5, [24.6, -0.2, 28]]], turn: [[0, 2.8], [7.5, 2.2]], tip: [[0, [-0.2, 0.2]], [1.2, [0.2, -0.3], 'soft'], [2.5, [-0.25, 0.3], 'soft'], [3.9, [0.2, -0.35], 'soft'], [5.4, [-0.2, 1], 'soft'], [6.8, [-0.2, 2.9], 'soft']], floats: 0.35 },
    { id: 'planks', model: 'flotsam', at: [[STRIKE, [33.4, 0, 28.8]], [7.5, [30, 0, 21.5]]], turn: [[STRIKE, 0], [7.5, 0.8]], floats: 0.2, from: STRIKE },
  ],
  people: [
    { id: 'first sailor', who: FIRST_LOOK, on: 'first boat', path: [0, -0.75], up: 0.32, face: 0, pose: 'clings', to: STRIKE },
    { id: 'first in the water', who: FIRST_LOOK, path: [[STRIKE, [33.6, 28.6]], [3.4, [32.4, 27.4]], [7.5, [31.4, 20.8]]], up: [[STRIKE, 0.6], [3, 1.1, 'soft'], [3.4, 0, 'soft']], pose: 'swims', from: STRIKE },
    { id: 'second sailor', who: SECOND, on: 'second boat', path: [0, -0.75], up: 0.32, face: 0, pose: 'clings', to: 4.9 },
    { id: 'second in the water', who: SECOND, path: [[4.9, [42.4, 24]], [7.5, [39.6, 20.6]]], up: [[4.9, 0.7], [5.4, 0, 'soft']], pose: 'swims', from: 4.9 },
    { id: 'third sailor', who: THIRD, on: 'third boat', path: [0, -0.75], up: 0.32, face: 0, pose: 'clings', to: 5.2 },
    { id: 'third in the water', who: THIRD, path: [[5.2, [24.2, 30]], [7.5, [26, 26.4]]], up: [[5.2, 0.5], [5.7, 0, 'soft']], pose: 'swims', from: 5.2 },
  ],
  lamps: [
    { id: 'first lamp', on: 'first boat', at: [0, 1.75, 0.55], color: LAMP, size: 1.5, power: 1, to: STRIKE },
    { id: 'second lamp', on: 'second boat', at: [0, 1.75, 0.55], color: LAMP, size: 1.5, power: [[4.6, 1], [5, 0]] },
    { id: 'third lamp', on: 'third boat', at: [0, 1.75, 0.55], color: LAMP, size: 1.5, power: [[5, 1], [5.4, 0]] },
  ],
  bursts: [
    { at: STRIKE, from: [34.6, 0.6, 27.6], of: 'spray', n: 60 }, { at: STRIKE, from: [34.4, 0.8, 28.2], of: 'splinters', n: 34 }, { at: 3.4, from: [32.4, 0.1, 27.4], of: 'spray', n: 14 },
    { at: 4.5, from: [43.8, 0.5, 23.8], of: 'spray', n: 50 }, { at: 4.5, from: [43.8, 0.7, 24], of: 'splinters', n: 20 }, { at: 5.4, from: [42.4, 0.1, 24], of: 'spray', n: 12 }, { at: 5.7, from: [24.2, 0.1, 30], of: 'spray', n: 30 },
  ],
  jolts: [{ at: STRIKE, by: 0.45 }, { at: 4.5, by: 0.25 }],
  beds: { sea: 1, rain: 0.8, breeze: 0.8 },
  heard: [
    { at: STRIKE, name: 'crack', by: 'bow' }, { at: STRIKE + 0.05, name: 'thud', by: 'bow', rate: 0.8 }, { at: 3.4, name: 'splash', by: 'first in the water' }, { at: 3.9, name: 'creak', by: 'stern', gain: 0.8, rate: 0.8 },
    { at: 4.5, name: 'crack', by: 'second boat', gain: 0.8, rate: 0.9 }, { at: 5.4, name: 'splash', by: 'second in the water', gain: 0.7 }, { at: 5.7, name: 'splash', by: 'third in the water', gain: 0.6, rate: 0.8 },
  ],
  words: [{ from: 3, to: 6.8, text: 'The sea took every boat.' }],
};

/** What nobody has to be told: how it came to this. It ends in the dark, in which the first survivor opens their eyes (`WAKING`). */
export const OPENING: Scene = { id: 'opening', shots: [LANDING, BEACON_LIT, YEARS, FLOTILLA_SAILS, WRECK] };

/**
 * Every survivor comes to like this, as the person that they are, wherever the sea has put them, at that hour and in that weather. It ends with the picture and the figure exactly as the game has them,
 * so that play goes on from there without a cut.
 */
export const WAKING: Scene = {
  id: 'waking',
  leaves: ['flotsam'],
  shots: [{
    name: 'shore', seconds: 5.4, set: 'world',
    camera: { at: [[0, [0, -0.45, 0]], [2.6, [0, -0.45, 0]], [5.4, [0, 0, 0], 'soft']], near: [[0, 1.9], [2.2, 1.8], [5.4, 1, 'soft']] },
    // Eyes that open, fall shut again, and stay open.
    dark: [[0, 1], [0.35, 1], [1, 0.25], [1.35, 0.8], [1.9, 0]],
    calm: [[0, 1], [0.35, 1], [2.4, 0]],
    player: { pose: [[2.2, 'lies'], [3, 'lifts', 'soft'], [3.4, 'lifts'], [4.1, 'kneels', 'soft'], [4.4, 'kneels'], [5.2, 'free', 'soft']], face: [[4.2, 0], [5.1, 1, 'soft']] },
    wash: [[0, -2.2], [0.6, -2.4], [3.6, 6.4, 'soft']],
    things: [{ id: 'flotsam', model: 'flotsam', at: [1.7, 0, 0.9], turn: 0.6, level: 0.8 }],
    beds: { sea: 1 },
    heard: [{ at: 0.6, name: 'splash', by: 'sea', gain: 0.4, rate: 0.7 }, { at: 2.6, name: 'rustle', by: 'player', gain: 0.4 }, { at: 4.4, name: 'step', by: 'player', gain: 0.5 }],
  }],
};

export const SCENES: readonly Scene[] = [OPENING, WAKING, TAKEN, GATHERING, VALE_MET, WARDEN_MET, SILENCED, TRANSMITTED, ...Object.values(IN_CAVES), AT_BEACON];

/** How the player for scenes behaves. */
export const SCENE_RULES = {
  /** Seconds in which the picture comes out of the dark at the least, for those who want less flashing. */
  slowly: 2,
  /** Seconds in which a line comes and goes. */
  line: 0.35,
  /** Seconds that the button stands out after a tap beside it. */
  here: 1.4,
} as const;
