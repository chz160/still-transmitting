export interface QualityLevel {
  name: string;
  /** Cap on device pixel ratio. */
  pixels: number;
  shadow: number;
  /** Tufts of grass, 0 to 1. */
  decor: number;
  particles: number;
  /** View radius in tiles. */
  view: number;
}

export const LEVELS: readonly QualityLevel[] = [
  { name: 'lowest', pixels: 1, shadow: 0, decor: 0, particles: 0.35, view: 20 },
  { name: 'low', pixels: 1.25, shadow: 0, decor: 0.35, particles: 0.6, view: 21 },
  { name: 'medium', pixels: 1.5, shadow: 1024, decor: 0.7, particles: 0.8, view: 22 },
  { name: 'high', pixels: 2, shadow: 1536, decor: 1, particles: 1, view: 23 },
];

const WINDOW = 45;

/**
 * Chooses a quality level from measured frame times. It drops quickly when frames are late, climbs slowly when there is room to spare,
 * and remembers levels that failed so that it does not bounce between two of them.
 */
export class AutoQuality {
  level: number;
  private frames: number[] = [];
  private good = 0;
  private failed = new Map<number, number>();
  private clock = 0;

  constructor(start = 2) {
    this.level = start;
  }

  /**
   * Feed one frame: time since the last, and time spent producing it, both in ms. Returns true if the level changed.
   */
  frame(ms: number, work: number): boolean {
    // A long gap is a tab switch or a load, not a slow scene.
    if (ms > 400) return false;
    this.clock += ms;
    this.frames.push(ms);
    if (this.frames.length < WINDOW) return false;
    const sorted = [...this.frames].sort((a, b) => a - b);
    const typical = sorted[Math.floor(WINDOW * 0.6)]!;
    this.frames.length = 0;
    if (typical > 19.5 && this.level > 0) {
      this.failed.set(this.level, this.clock);
      this.level--;
      this.good = 0;
      return true;
    }
    this.good = typical < 17.4 && work < 9 ? this.good + 1 : 0;
    const up = this.level + 1;
    const failedAt = this.failed.get(up);
    const allowed = failedAt === undefined || this.clock - failedAt > 90_000;
    if (this.good >= 8 && up < LEVELS.length && allowed) {
      this.level = up;
      this.good = 0;
      return true;
    }
    return false;
  }
}
