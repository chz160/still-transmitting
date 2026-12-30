import type { Flat, Scene, Shot, Stance } from './scenes.ts';

/**
 * The first time that anybody in a game sees Vale (#33): the picture goes over to her, she turns round, and it comes back. The game itself remembers that it has been shown (`finale.met`), so it comes
 * once in a game, also on another phone. Nothing is said in it, because everything that one has to know she says herself.
 */

export const VALE_STANCES = {
  /** Half a greeting, as if she had to remember how it goes. */
  greets: { body: [0.02, 0, 0.05], head: [-0.06, 0, 0.14], armL: [0.05, 0, -0.1], armR: [-1.15, 0, -0.5] },
  /** With her head bent, over something at the wall. */
  tends: { body: [0.24, 0, 0], head: [0.35, 0.1, 0], armL: [-0.75, 0, 0.2], armR: [-0.95, 0, -0.15] },
} as const satisfies Record<string, Stance>;

/** Both entrances begin in the picture of play, go dark while the camera changes sides, and end in that picture again. In seconds. */
export const [AWAY, BACK] = [1, 0.8];
export const awayTo = ([x, z]: Flat): Shot => ({
  name: 'away', seconds: AWAY, set: 'world', way: 0,
  camera: { at: [[0, [0, 0, 0]], [AWAY, [x * 0.55, 0.3, z * 0.55], 'soft']], near: [[0, 1], [AWAY, 1.25, 'soft']] },
  dark: [[0, 0], [AWAY - 0.35, 0], [AWAY, 1]],
  player: { pose: [[0, 'free'], [0.3, 'stands', 'soft']] },
  beds: { choir: 0.8 },
});
export const backFrom = (): Shot => ({
  name: 'back', seconds: BACK, set: 'world', way: 0,
  // There a moment before the end, so that nothing moves any more when play begins.
  camera: { at: [[0, [0, 0.2, 0]], [BACK - 0.1, [0, 0, 0], 'soft']], near: [[0, 1.1], [BACK - 0.1, 1, 'soft']] },
  dark: [[0, 1], [BACK - 0.1, 0]],
  player: { pose: [[BACK - 0.3, 'stands'], [BACK, 'free', 'soft']] },
  beds: { choir: 0.8 },
});

const MEETS = 5;
/** From where the camera sees her, as it stands on the map: from the room, with the wall behind her and none of the relays before her. */
const SIDE = 1.2;

/** `at` is where she is, from the player, in metres. `yaw` is where the camera of the game stands. */
export function valeScene(at: Flat, yaw: number): Scene {
  const [x, z] = at;
  // At first she looks at the wall, then at whoever has come in.
  const wall = -Math.PI / 2 - 0.35;
  const toPlayer = Math.atan2(-x, -z);
  const looks = wall + ((((toPlayer - wall) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  return { id: 'vale', shots: [
    { ...awayTo(at), without: 'vale', people: [{ id: 'vale', who: 'valeNow', path: at, face: wall, pose: 'tends' }] },
    {
      name: 'vale', seconds: MEETS, set: 'world', way: 0, without: 'vale',
      camera: { at: [[0, [x, 0.35, z]], [1.6, [x, 0.4, z]], [MEETS, [x, 0.55, z], 'soft']], near: [[0, 1.9], [1.6, 2], [MEETS, 2.75, 'soft']], turn: SIDE - yaw },
      dark: [[0, 1], [0.45, 0], [MEETS - 0.35, 0], [MEETS, 1]],
      bright: 1.35,
      player: { pose: 'stands' },
      people: [{ id: 'vale', who: 'valeNow', path: at, face: [[1.5, wall], [2.4, looks, 'soft']], pose: [[1.1, 'tends'], [1.7, 'stands', 'soft'], [2.8, 'stands'], [3.4, 'greets', 'soft'], [4.2, 'greets'], [4.8, 'stands', 'soft']] }],
      beds: { choir: 0.8, drip: 0.4 },
      heard: [{ at: 0.6, name: 'rustle', by: 'vale', gain: 0.3, rate: 1.2 }, { at: 1.6, name: 'rustle', by: 'vale', gain: 0.5, rate: 0.8 }, { at: 3, name: 'rustle', by: 'vale', gain: 0.3 }],
    },
    backFrom(),
  ] };
}

/** One of them, for whatever goes through all scenes and for making its models. They are the same wherever the player stands. */
export const VALE_MET = valeScene([-6, -1], Math.PI / 4);
