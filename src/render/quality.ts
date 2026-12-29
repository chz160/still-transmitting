export interface QualityLevel {
  name: string;
  /** Cap on device pixel ratio. */
  pixels: number;
  shadow: number;
  /** Tufts of grass, 0 to 1. */
  decor: number;
  particles: number;
  /** View radius in tiles. From 20 up nothing is missing at the edges; below that, distant treetops can appear late. */
  view: number;
}

export const LEVELS: readonly QualityLevel[] = [
  { name: 'lowest', pixels: 1, shadow: 0, decor: 0, particles: 0.35, view: 18 },
  { name: 'low', pixels: 1.25, shadow: 0, decor: 0.35, particles: 0.6, view: 20 },
  { name: 'medium', pixels: 1.5, shadow: 1024, decor: 0.7, particles: 0.8, view: 22 },
  { name: 'high', pixels: 2, shadow: 1536, decor: 1, particles: 1, view: 23 },
];

/** The level for each quality that a player can choose. The one between them is for the automatic choice alone: nobody could tell what to pick it for. */
export const CHOSEN = { low: 0, medium: 2, high: 3 } as const;

interface Goal {
  fps: 60 | 30;
  /** Average frame time above which the goal is being missed, in ms. */
  late: number;
  /** Average frame time below which it is being met. The gap between the two is deliberate: nothing happens inside it. */
  met: number;
  /** Most main-thread time per frame that still leaves room for a higher level. */
  work: number;
  /** One frame counts for at most this much, so that a hitch cannot pass for a slow scene. */
  cap: number;
}

const SMOOTH: Goal = { fps: 60, late: 19, met: 17.3, work: 9, cap: 50 };
const STEADY: Goal = { fps: 30, late: 35.5, met: 34.5, work: 18, cap: 100 };

/** Times in ms. */
const RULES = {
  /** Frames are judged in batches of this length. */
  window: 1000,
  minFrames: 15,
  /** Frames ignored after a change, because the change itself causes a hitch. */
  settle: 500,
  /** A single longer frame is a tab switch or a load. */
  stall: 400,
  /** Late windows in a row before dropping a level. A level on trial gets only one. */
  lateWindows: 2,
  /** Good windows in a row before trying a higher level. */
  goodWindows: 8,
  /** How long a level must hold after a climb before it is trusted. */
  trial: 120_000,
  /** Wait before trying a failed level, or 60 fps, again. Doubles with each failure in a row. */
  retry: 90_000,
  maxRetry: 900_000,
  /** At the 30 fps goal, frames shorter than this mean that the phone is not simply held at 30. */
  held: 31,
};

/** Remembers failures and spaces out new attempts. */
class Backoff {
  private wait = 0;
  private until = 0;
  fail(now: number): void {
    this.wait = this.wait ? Math.min(this.wait * 2, RULES.maxRetry) : RULES.retry;
    this.until = now + this.wait;
  }
  ready(now: number): boolean {
    return now >= this.until;
  }
  clear(): void {
    this.wait = this.until = 0;
  }
}

/** Time for a picture at 60 fps. */
const FRAME = 1000 / 60;

const perLevel = () => LEVELS.map(() => new Backoff());

/**
 * Chooses a quality level from measured frame times, aiming for 60 fps. It drops within seconds when frames are late, climbs slowly when
 * there is room, and waits longer after each failed climb so that it does not bounce between two levels.
 *
 * Some phones cannot reach 60 even at the lowest level, or are held at 30 by a battery saver. Lower quality buys those nothing, so the goal
 * becomes a steady 30 with the best level that keeps it. Now and then it checks whether 60 has become possible.
 */
export class AutoQuality {
  level: number;
  private goal = SMOOTH;
  private clock = 0;
  private skipUntil = RULES.settle;
  private frames = 0;
  private time = 0;
  private capped = 0;
  private work = 0;
  /** Sum of the time by which the cap has pictures come later than at 60 fps. */
  private wait = 0;
  private stalled = false;
  private late = 0;
  private good = 0;
  /** When the current level was tried, or null once it is trusted. */
  private triedAt: number | null = null;
  private failed = { 60: perLevel(), 30: perLevel() };
  private smoothAgain = new Backoff();
  /** Level to return to if a check for 60 fps fails. */
  private fallback = 0;

  constructor(start = 2) {
    this.level = start;
  }

  /** The frame rate being aimed for. */
  get aim(): 60 | 30 {
    return this.goal.fps;
  }

  /** Forget recent frames and ignore the next few. Call after anything that makes frames untypical. */
  settle(): void {
    this.skipUntil = this.clock + RULES.settle;
    this.clear();
  }

  private clear(): void {
    this.frames = this.time = this.capped = this.work = this.wait = 0;
  }

  /**
   * Feed one frame that was drawn: time since the last such, and time spent producing it, both in ms. `step` is the time between two pictures that a
   * cap leads to, or 0: on a 90 Hz screen that is 22 ms, which is no fault of the phone. Returns true if the level changed.
   */
  frame(ms: number, work: number, step = 0): boolean {
    // One long gap says nothing about the scene. Several in a row do.
    const long = ms > RULES.stall;
    const skip = long && !this.stalled;
    this.stalled = long;
    if (skip) return false;
    this.clock += ms;
    if (this.clock < this.skipUntil) return false;
    this.frames++;
    this.time += ms;
    this.capped += Math.min(ms, this.goal.cap);
    this.work += work;
    this.wait += Math.max(0, step - FRAME);
    if (this.time < RULES.window || this.frames < RULES.minFrames) return false;
    const mean = this.capped / this.frames;
    const meanWork = this.work / this.frames;
    const wait = this.wait / this.frames;
    this.clear();
    const before = this.level;
    this.judge(mean, meanWork, wait);
    if (this.level === before) return false;
    this.settle();
    return true;
  }

  private judge(mean: number, work: number, wait: number): void {
    const g = this.goal;
    // The goal of 30 is far enough below any cap to stay as it is.
    const more = g === SMOOTH ? wait : 0;
    if (this.triedAt !== null && this.clock - this.triedAt > RULES.trial) {
      this.triedAt = null;
      this.failed[g.fps][this.level]!.clear();
      if (g === SMOOTH) this.smoothAgain.clear();
    }
    if (mean > g.late + more) {
      this.good = 0;
      if (++this.late >= (this.triedAt === null ? RULES.lateWindows : 1)) this.drop();
      return;
    }
    this.late = 0;
    if (g === STEADY && mean < SMOOTH.met + wait) {
      this.aimFor(SMOOTH);
      return;
    }
    if (g === STEADY && this.level > 0 && this.smoothAgain.ready(this.clock)) {
      // Only the lowest level can tell whether 60 is possible, since a missed 60 looks like 30 on a 60 Hz screen.
      this.fallback = this.level;
      this.aimFor(SMOOTH);
      this.try(0);
      return;
    }
    // The screen hides spare time: a frame that took 3 ms and one that took 16 both arrive after 16.7. Main-thread work shows part of it.
    const room = mean < g.met + more && work < g.work && !(g === STEADY && mean < RULES.held);
    this.good = room ? this.good + 1 : 0;
    const up = this.level + 1;
    if (this.good >= RULES.goodWindows && up < LEVELS.length && this.failed[g.fps][up]!.ready(this.clock)) this.try(up);
  }

  private drop(): void {
    this.late = 0;
    this.triedAt = null;
    if (this.level > 0) {
      this.failed[this.goal.fps][this.level]!.fail(this.clock);
      this.level--;
    } else if (this.goal === SMOOTH) {
      this.smoothAgain.fail(this.clock);
      this.aimFor(STEADY);
      this.level = this.fallback;
      this.fallback = 0;
    }
  }

  private try(level: number): void {
    this.level = level;
    this.good = 0;
    this.triedAt = this.clock;
  }

  private aimFor(goal: Goal): void {
    this.goal = goal;
    this.good = this.late = 0;
    this.triedAt = null;
  }
}
