import { Color } from 'three';

/** Light and air for one moment. */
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
  sight: number;
}

export const DAY: Environment = {
  sun: new Color(0xfff0d2), sunPower: 2.4, sunHeight: 0.95, sunTurn: 0.55,
  sky: new Color(0xcfe4ee), ground: new Color(0x8a7f68), ambient: 1.85,
  fog: new Color(0xaebfbe), sight: 34,
};
