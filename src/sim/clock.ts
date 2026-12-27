import { DT } from '../data/tuning.ts';

/** Turns uneven frame times into whole ticks. */
export class FixedClock {
  private left = 0;
  constructor(private maxTicks = 5) {}

  /** Adds real seconds and returns how many ticks to run now. Time beyond the maximum is dropped, so a stall never snowballs. */
  advance(seconds: number): number {
    this.left += Math.max(0, seconds);
    // The epsilon keeps 60 fps from slipping a tick to rounding.
    const n = Math.floor(this.left / DT + 1e-6);
    if (n > this.maxTicks) {
      this.left = 0;
      return this.maxTicks;
    }
    this.left = Math.max(0, this.left - n * DT);
    return n;
  }

  /** How far between the last two ticks to draw, 0 to 1. */
  get alpha(): number {
    return Math.min(1, this.left / DT);
  }

  reset(): void {
    this.left = 0;
  }
}
