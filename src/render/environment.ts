import { Color } from 'three';
import { CAVES } from '../data/caves.ts';
import { TIME } from '../data/light.ts';
import type { CaveId } from '../data/places.ts';

/** Light and air for one moment. How far one sees comes from the sim. */
export interface Environment {
  sun: Color;
  sunPower: number;
  /** Radians above the horizon and around it. */
  sunHeight: number;
  sunTurn: number;
  sky: Color;
  ground: Color;
  ambient: number;
  fog: Color;
}

interface Look {
  sun: Color;
  sunPower: number;
  sky: Color;
  ground: Color;
  ambient: number;
  fog: Color;
}

const look = (sun: number, sunPower: number, sky: number, ground: number, ambient: number, fog: number): Look =>
  ({ sun: new Color(sun), sunPower, sky: new Color(sky), ground: new Color(ground), ambient, fog: new Color(fog) });

const NIGHT = look(0x8fb0e0, 0, 0x7d9cc8, 0x38404c, 0.2, 0x04070b);
const MOON = look(0x8fb0e0, 0.3, 0x7d9cc8, 0x38404c, 0.2, 0x04070b);
const NOON = look(0xfff0d2, 2.4, 0xcfe4ee, 0x8a7f68, 1.85, 0xaebfbe);

/** The look of the day at a few moments, in seconds from first light. In between it blends. */
const LOOKS: readonly (readonly [number, Look])[] = [
  [0, NIGHT],
  [TIME.dawnEnds * 0.45, look(0xff9f86, 1.1, 0x9aa6d6, 0x5a4c5c, 1.05, 0x3a3a52)],
  [TIME.dawnEnds, look(0xffcfa4, 2.4, 0xc9d3e6, 0x7d6c66, 1.6, 0xa39fa6)],
  [75, NOON],
  [TIME.duskStarts - 45, NOON],
  [TIME.duskStarts, look(0xffc27a, 2.4, 0xd6cfc8, 0x84694f, 1.5, 0x9c8878)],
  [TIME.duskStarts + 20, look(0xff8a50, 1.9, 0x9f8fb8, 0x5e4540, 1, 0x3e2c3a)],
  [TIME.duskStarts + 33, look(0xe0587a, 0.7, 0x6a72b0, 0x3c3648, 0.65, 0x12132a)],
  [TIME.nightStarts, NIGHT],
  [TIME.nightStarts + 15, MOON],
  [TIME.day - 10, MOON],
  [TIME.day, NIGHT],
];

/** The sun's lowest height. Lower would be truer, but its shadows would cover the whole picture. */
const LOW = 0.5;
const HIGH = 1.02;
/** Where the shadows start and end their turn around the day. */
const EAST = 1.75;
const WEST = -0.65;

/** Works out the light for a moment of the day, into `out`. */
export function environmentAt(time: number, out: Environment): Environment {
  let i = 0;
  while (i < LOOKS.length - 2 && time >= LOOKS[i + 1]![0]) i++;
  const [t0, a] = LOOKS[i]!;
  const [t1, b] = LOOKS[i + 1]!;
  const k = Math.max(0, Math.min(1, (time - t0) / (t1 - t0)));
  out.sun.lerpColors(a.sun, b.sun, k);
  out.sky.lerpColors(a.sky, b.sky, k);
  out.ground.lerpColors(a.ground, b.ground, k);
  out.fog.lerpColors(a.fog, b.fog, k);
  out.sunPower = a.sunPower + (b.sunPower - a.sunPower) * k;
  out.ambient = a.ambient + (b.ambient - a.ambient) * k;
  // The same lamp in the sky plays the sun and then the moon. It changes places while it is dark.
  const up = time < TIME.nightStarts;
  const way = up ? time / TIME.nightStarts : 0.5;
  out.sunHeight = LOW + (HIGH - LOW) * Math.sin(way * Math.PI);
  out.sunTurn = EAST + (WEST - EAST) * way;
  return out;
}

/** How far the shadows may turn while the player walks a metre, in radians. An even walk all day needs 0.002. */
const TURN = 0.008;

/**
 * Lets the sun move on only while the player walks, when the whole picture moves anyway. For someone who stands still, shadow edges that
 * creep from pixel to pixel look like something moving in the grass. What was missed while standing is made up over the next metres.
 */
export class SteadySun {
  private shown: { turn: number; height: number; time: number; x: number; z: number } | null = null;

  /** The next light is taken as it is. */
  reset(): void {
    this.shown = null;
  }

  /** Puts the sun of `e` where it is to be drawn. */
  hold(e: Environment, time: number, x: number, z: number): void {
    const s = this.shown;
    // After sleep or a jump to another place there is nothing to be smooth about, and without light no shadow to see.
    if (!s || Math.abs(time - s.time) > 2 || Math.hypot(x - s.x, z - s.z) > 2 || e.sunPower < 0.02) {
      this.shown = { turn: e.sunTurn, height: e.sunHeight, time, x, z };
      return;
    }
    const [turn, height] = [e.sunTurn - s.turn, e.sunHeight - s.height];
    const part = Math.min(1, (TURN * Math.hypot(x - s.x, z - s.z)) / (Math.hypot(turn, height) || 1));
    e.sunTurn = s.turn += turn * part;
    e.sunHeight = s.height += height * part;
    Object.assign(s, { time, x, z });
  }
}

/** The same under the ground, where no hour of the day makes a difference. Each cave has colours of its own. */
export function underGround(id: CaveId, out: Environment): Environment {
  const { sky, ground, ambient, dark } = CAVES[id]!.look;
  out.sun.setHex(sky);
  out.sky.setHex(sky);
  out.ground.setHex(ground);
  out.fog.setHex(dark);
  return Object.assign(out, { sunPower: 0, ambient, sunHeight: HIGH, sunTurn: EAST });
}

export const blankEnvironment = (): Environment => ({
  sun: new Color(), sunPower: 0, sunHeight: 1, sunTurn: 0, sky: new Color(), ground: new Color(), ambient: 0, fog: new Color(),
});
