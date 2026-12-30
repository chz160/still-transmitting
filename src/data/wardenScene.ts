import type { Flat, Scene, Stance } from './scenes.ts';
import { awayTo, backFrom } from './valeScene.ts';

/**
 * The first time that anybody in a game wakes the Warden (#33): what looked like a part of the root lifts its head and gets up. Once in a game, like that of Vale. Play goes on while he is
 * still getting up, so that nothing can hit in the first moment after it.
 */

export const WARDEN_STANCES = {
  /** Hangs forward in what holds him from behind. */
  slumps: { lean: [0.34, 0, 0], body: [0.3, 0, 0], head: [0.55, 0, 0], armL: [0.75, 0, -0.75], armR: [0.6, 0, 0.7], legL: [-0.3, 0, -0.05], legR: [-0.5, 0, 0.05] },
  /** The same, with his head up. */
  stirs: { lean: [0.3, 0, 0], body: [0.22, 0, 0], head: [-0.4, 0.15, 0], armL: [0.7, 0, -0.75], armR: [0.55, 0, 0.7], legL: [-0.3, 0, -0.05], legR: [-0.5, 0, 0.05] },
  /** Pulls against it. */
  strains: { lean: [0.12, 0, 0], body: [-0.35, 0, 0], head: [-0.45, 0, 0], armL: [-0.4, 0, -1.35], armR: [-0.4, 0, 1.35], legL: [-0.35, 0, -0.1], legR: [0.3, 0, 0.1] },
} as const satisfies Record<string, Stance>;

const RISES = 4.8;
const [STIRS, UP] = [1.3, 2.7];
/** From the south, where there is nothing between the camera and him. */
const SIDE = 0.55;

/** `at` is where he is, from the player, in metres. `yaw` is where the camera of the game stands. */
export function wardenScene(at: Flat, yaw: number): Scene {
  const [x, z] = at;
  return { id: 'warden', shots: [
    { ...awayTo(at), without: 'warden', people: [{ id: 'warden', who: { kept: 'warden' }, path: at, face: 0, pose: 'slumps' }] },
    {
      name: 'rises', seconds: RISES, set: 'world', way: 0, without: 'warden',
      camera: { at: [[0, [x, 1.1, z]], [STIRS + 0.4, [x, 1.2, z]], [UP + 0.4, [x * 0.8, 1.1, z * 0.8], 'soft']], near: [[0, 2], [STIRS + 0.4, 2.1], [UP + 0.4, 1.35, 'soft']], turn: SIDE - yaw },
      dark: [[0, 1], [0.45, 0], [RISES - 0.35, 0], [RISES, 1]],
      bright: 1.35,
      player: { pose: 'stands' },
      people: [{ id: 'warden', who: { kept: 'warden' }, path: at, face: 0, pose: [[STIRS, 'slumps'], [STIRS + 0.5, 'stirs', 'soft'], [UP - 0.5, 'stirs'], [UP, 'strains', 'soft'], [RISES, 'strains']] }],
      bursts: [{ at: UP - 0.2, from: [x, 1.8, z - 0.6], of: 'splinters', n: 22 }, { at: UP, from: [x, 0.1, z], of: 'dust', n: 14 }],
      jolts: [{ at: UP, by: 0.12 }],
      beds: { choir: 0.8 },
      heard: [{ at: STIRS, name: 'bough', by: 'warden', gain: 0.45, rate: 0.8 }, { at: UP - 0.25, name: 'tear', by: 'warden', gain: 0.8 }],
    },
    backFrom(),
  ] };
}

/** One of them, for whatever goes through all scenes and for making its models. They are the same wherever the player stands. */
export const WARDEN_MET = wardenScene([-0.5, -3.4], Math.PI / 4);
