import { TIME } from './light.ts';
import type { Flat, Light, Person, Scene, Shot } from './scenes.ts';

/**
 * The scene before the first raid of a game (#137): the picture goes from the player toward the side that they will come from, shows them as they come together among the trees and look back the
 * way that it came, and returns.
 *
 * It tells no more than the signs of such an evening do (GAME_DESIGN section 5). So it is always the same handful, some of them half behind the others, and all of the one kind that everybody has met
 * by then: neither how many really come nor who is taken from the game. Only the side is.
 */

/** When it comes (`ui/raidScene.ts`). Seconds and metres. */
export const RAID_SCENE = {
  /** After dusk has begun: the hum and the glow are there first, so whoever sees the scene knows them already. */
  after: 5,
  /** At least so long before they are there. A moment later than that it does not come any more. */
  before: 20,
  /** For so long no button has been pressed, also not the one that turns the camera, there has been nothing in hand to build with, and the bag has been shut. */
  hands: 2.5,
  /** At first it waits for a player who has stood still for so long, and only so far into dusk. After that it also comes to one who walks. */
  still: 1,
  patience: 12,
  /** Since anything took health. */
  hurt: 10,
  /** No boar is this near, however peaceful. */
  boar: 14,
} as const;

/** Where the camera stands around the wood, as for the other stages. */
const ASIDE = 0.42;
/** The middle of the glade in the stage `wood`. */
const GLADE = { x: 32, z: 32 };
/** How high it lies, in metres. */
const GROUND = 4;
/** The colour of the glow at the edge of the screen (`.gathering` in the stylesheet), which this is the source of. */
const GLOW = 0x5fd8b0;
const FIRE = 0xff9c54;

/** Everybody walks up to a place that is so far toward the side that they come from, and so far to the right as they look. `late` is when they set out, `far` how far they have to go. `id` of the Kept says which of the clothes of a Watcher it wears. */
const PARTY: readonly { id: string; kept: number; at: Flat; far: number; late: number; there: number }[] = [
  { id: 'first', kept: 0, at: [2, 0.2], far: 4, late: 0, there: 1.9 },
  { id: 'second', kept: 2, at: [2.9, -1.9], far: 3.6, late: 0.35, there: 2.2 },
  { id: 'third', kept: 0, at: [3.1, 2.2], far: 3.6, late: 0.6, there: 2.5 },
  { id: 'fourth', kept: 0, at: [3.7, -0.7], far: 2.9, late: 1.1, there: 2.7 },
  { id: 'fifth', kept: 2, at: [4, 0.9], far: 2.6, late: 1.4, there: 3 },
];

/** How the pictures go, in seconds. The whole of it is at most 6. */
const [AWAY, WOOD, BACK] = [1.1, 4, 0.8];

/**
 * `side` is where they come from in the picture of the game, in radians: 0 is at the lower edge, a quarter turn at the right, half a turn at the top. `way` is the same on the map, as a model turns. `fire` if a light
 * burns at the base, which is then seen far off where they look.
 */
export function gatheringScene(side: number, way: number, { rain = false, fire = true } = {}): Scene {
  const from = ASIDE + side;
  /** A place that is so far toward them from the middle, and so far to the right of whoever looks back from there. */
  const spot = (toward: number, right: number): Flat => [GLADE.x + Math.sin(from) * toward - Math.cos(from) * right, GLADE.z + Math.cos(from) * toward + Math.sin(from) * right];
  const people: Person[] = PARTY.map(({ id, kept, at: [toward, right], far, late, there }) => ({
    id, who: { kept: 'watcher', id: kept },
    path: [[late, spot(toward + far, right * 1.15)], [there, spot(toward, right)]],
    face: from + Math.PI,
    // One of them shows the others where.
    ...(id === 'first' && { pose: [[2.5, 'free'], [2.9, 'points', 'soft']] as const }),
  }));
  // Where the picture ends in the direction in which they look.
  const edge = Math.min(8.4 / Math.abs(Math.sin(side) || 1e-3), 6.4 / Math.abs(Math.cos(side) || 1e-3)) - 1.4;
  const [fx, fz] = spot(-edge, 0);
  const camera = (toward: number) => {
    const [x, z] = spot(toward, 0);
    return [x, GROUND + 0.9, z] as const;
  };
  const wood: Shot = {
    name: 'wood', seconds: WOOD, set: 'wood',
    camera: { at: [[0, camera(0.9)], [WOOD, camera(2), 'soft']], near: [[0, 1.12], [WOOD, 1.22, 'soft']], turn: ASIDE },
    dark: [[0, 1], [0.45, 0], [WOOD - 0.35, 0], [WOOD, 1]],
    time: TIME.duskStarts + 25, bright: 1.9, clouds: rain ? 1 : 0.3, rain: rain ? 1 : 0,
    people,
    lamps: [
      ...PARTY.map(({ id }): Light => ({ id: `${id} glow`, on: id, at: [0, 1, 0], color: GLOW, size: 1.4, power: [[0, 0.04], [3, 0.16, 'soft']], ...(id === 'fourth' && { lights: 7 }) })),
      ...(fire ? [{ id: 'fire', at: [fx, 0.7, fz], color: FIRE, size: 1.7, power: 0.8 } as const] : []),
    ],
    beds: { breeze: 0.4, ...(rain && { rain: 0.6 }) },
    heard: [
      { at: 0.5, name: 'hum', by: 'first', gain: 0.9 },
      { at: 0.8, name: 'step', by: 'first', gain: 0.4 }, { at: 1.3, name: 'rustle', by: 'second', gain: 0.4, rate: 0.8 }, { at: 1.6, name: 'step', by: 'first', gain: 0.45 },
      { at: 2.1, name: 'step', by: 'third', gain: 0.4 }, { at: 2.6, name: 'step', by: 'fifth', gain: 0.3 },
    ],
    words: [{ from: 0.6, to: WOOD - 0.1, text: 'They are gathering in the trees.' }],
  };
  return { id: 'raid', shots: [
    {
      name: 'away', seconds: AWAY, set: 'world', way,
      camera: { at: [[0, [0, 0, 0]], [AWAY, [0, 0, 7], 'soft']], near: 1 },
      dark: [[0, 0], [AWAY - 0.45, 0], [AWAY, 1]],
      player: { pose: [[0, 'free'], [0.3, 'stands', 'soft']] },
      beds: { breeze: 0.4 },
    },
    wood,
    {
      name: 'back', seconds: BACK, set: 'world', way,
      // There a moment before the end, so that nothing moves any more when play begins.
      camera: { at: [[0, [0, 0, 2.5]], [BACK - 0.1, [0, 0, 0], 'soft']], near: 1 },
      dark: [[0, 1], [BACK - 0.1, 0]],
      player: { pose: [[BACK - 0.3, 'stands'], [BACK, 'free', 'soft']] },
      beds: { breeze: 0.4 },
    },
  ] };
}

/** One of them, for whatever goes through all scenes and for making its models. They are the same for every side. */
export const GATHERING = gatheringScene(Math.PI / 2, 0);
