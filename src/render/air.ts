import { Color } from 'three';
import type { Region } from '../data/needs.ts';
import { REGION_IDS } from '../data/regions.ts';
import type { Environment } from './environment.ts';

/** What a region does to the light of the day: colours to multiply with, and how strong the sun and the sky are. */
interface Air {
  sun: Color;
  sky: Color;
  fog: Color;
  sunPower: number;
  ambient: number;
}
const air = (sun: number, sky: number, fog: number, sunPower: number, ambient: number): Air => ({ sun: new Color(sun), sky: new Color(sky), fog: new Color(fog), sunPower, ambient });

/** The coast is the light as it is. The others are told apart by it even where the ground is much the same. */
const AIR: Record<Region, Air> = {
  coast: air(0xffffff, 0xffffff, 0xffffff, 1, 1),
  // Under the trees
  pinewood: air(0xf4f7d2, 0xd8f2dc, 0xb9d6c0, 0.86, 0.92),
  // Low, green and hazy
  fen: air(0xf6ecb4, 0xe2eec2, 0xc4d0a0, 0.78, 1.04),
  // Bleached
  orchard: air(0xeaf2ff, 0xf6f2ff, 0xf2f0ff, 0.9, 1.12),
  // Hard and clear, with red dust
  ridge: air(0xffdcc4, 0xe4d8e6, 0xe0c0b8, 1.1, 0.86),
};

/** Seconds in which the light changes over after crossing into another region. */
const CHANGE = 1.6;

export class RegionAir {
  private weights: Record<Region, number> | null = null;
  private mix: Air = air(0xffffff, 0xffffff, 0xffffff, 1, 1);

  /** The next region is there at once. */
  reset(): void {
    this.weights = null;
  }

  /** Turns the light of the day into that of the region, a little more in each frame. */
  apply(region: Region, e: Environment, dt: number): void {
    const w = (this.weights ??= { coast: 0, pinewood: 0, fen: 0, orchard: 0, ridge: 0, [region]: 1 });
    const k = Math.min(1, dt / CHANGE);
    const m = this.mix;
    m.sun.setScalar(0);
    m.sky.setScalar(0);
    m.fog.setScalar(0);
    m.sunPower = m.ambient = 0;
    let sum = 0;
    for (const id of REGION_IDS) sum += w[id] = Math.max(0, Math.min(1, w[id] + (id === region ? k : -k)));
    for (const id of REGION_IDS) {
      const part = w[id] / sum;
      if (!part) continue;
      const a = AIR[id];
      m.sun.add(tmp.copy(a.sun).multiplyScalar(part));
      m.sky.add(tmp.copy(a.sky).multiplyScalar(part));
      m.fog.add(tmp.copy(a.fog).multiplyScalar(part));
      m.sunPower += a.sunPower * part;
      m.ambient += a.ambient * part;
    }
    e.sun.multiply(m.sun);
    e.sky.multiply(m.sky);
    e.fog.multiply(m.fog);
    e.sunPower *= m.sunPower;
    e.ambient *= m.ambient;
  }
}
const tmp = new Color();
