/** Turns the frames of a measured scene into the few numbers that matter (#41). Knows nothing of the game, so that it can be tested with made-up frames. */

/** One picture that was drawn. All times in ms. */
export interface Frame {
  /** Since the picture before. */
  ms: number;
  /** What the game did for it on the main thread: simulation, page and draw calls. */
  work: number;
  /** The simulation's part of that. */
  world: number;
  calls: number;
  triangles: number;
  /** The quality level that it was drawn in. */
  level: string;
}

/** The middle and the slow end of many times, in ms. */
export interface Spread {
  mean: number;
  /** One in a hundred takes this long or longer. */
  p99: number;
}

export interface Summary {
  frames: number;
  seconds: number;
  fps: number;
  /** The fewest pictures in any whole second. */
  slowest: number;
  /** The pictures in the middle one of its seconds. One stop of the phone, however long, does not change it. */
  usual: number;
  /** Of the times between two pictures. */
  gap: Spread & { longest: number };
  /** Pictures that came half a step or more after their time. */
  late: number;
  work: Spread;
  world: Spread;
  /** The game's work and what the browser itself does with it on the main thread after that. Null if it could not be told. */
  whole: Spread | null;
  /** On the graphics chip, from single pictures. Null if the browser does not say. */
  chip: (Spread & { n: number }) | null;
  calls: { mean: number; most: number };
  triangles: number;
  /** Seconds in each quality level, in the order in which they came. */
  levels: [string, number][];
}

/** Time for a picture at 60 a second, in ms. */
export const BUDGET = 1000 / 60;

/** Enough for a minute at 240 pictures a second. Made before the minute begins, so that keeping count leaves nothing for the garbage collector. */
const MOST = 16_000;

export function spread(times: ArrayLike<number>): Spread {
  const all = Float64Array.from(times).sort();
  if (!all.length) return { mean: 0, p99: 0 };
  return { mean: all.reduce((a, b) => a + b, 0) / all.length, p99: all[Math.min(all.length - 1, Math.floor(all.length * 0.99))]! };
}

/** How often a second the screen calls, from the times between calls for which nothing was done. A call that was left out does not count as a slow screen. Zero if there are too few. */
export function screenRate(gaps: readonly number[]): number {
  if (gaps.length < 8) return 0;
  const middle = [...gaps].sort((a, b) => a - b)[gaps.length >> 1]!;
  const near = gaps.filter((ms) => ms < middle * 1.7);
  return (near.length * 1000) / near.reduce((a, b) => a + b, 0);
}

/** The pictures in each second that is whole. A picture belongs to the second in which it came. */
function perSecond(gaps: ArrayLike<number>): number[] {
  const seconds: number[] = [];
  let at = 0;
  for (let i = 0; i < gaps.length; i++) {
    at += gaps[i]!;
    const n = Math.floor(at / 1000 - 1e-9);
    while (seconds.length <= n) seconds.push(0);
    seconds[n]!++;
  }
  // The last one was cut off.
  const whole = seconds.slice(0, Math.floor(at / 1000 + 1e-6));
  return whole.length ? whole : seconds.slice(0, 1);
}

/** The fewest in any of them. */
export const slowestSecond = (gaps: ArrayLike<number>): number => {
  const all = perSecond(gaps);
  return all.length ? Math.min(...all) : 0;
};

/** The middle one of them. */
export const usualSecond = (gaps: ArrayLike<number>): number => {
  const all = perSecond(gaps).sort((a, b) => a - b);
  return all[all.length >> 1] ?? 0;
};

export class Meter {
  private gaps = new Float32Array(MOST);
  private works = new Float32Array(MOST);
  private worlds = new Float32Array(MOST);
  /** NaN until the browser is done with the picture. */
  private wholes = new Float32Array(MOST).fill(NaN);
  private chips: number[] = [];
  private n = 0;
  private time = 0;
  private late = 0;
  private callsSum = 0;
  private callsMost = 0;
  private triangles = 0;
  private levels: [string, number][] = [];

  /** Seconds of play that have been counted. */
  get seconds(): number {
    return this.time / 1000;
  }

  /** `step` is the time between two pictures that a cap leads to, if that is longer than at 60 a second. Returns the number of the picture, for `whole`. */
  frame(f: Frame, step = 0): number {
    const i = Math.min(this.n, MOST - 1);
    this.gaps[i] = f.ms;
    this.works[i] = f.work;
    this.worlds[i] = f.world;
    this.n = i + 1;
    this.time += f.ms;
    if (f.ms > Math.max(step, BUDGET) * 1.5) this.late++;
    this.callsSum += f.calls;
    this.callsMost = Math.max(this.callsMost, f.calls);
    this.triangles = Math.max(this.triangles, f.triangles);
    const last = this.levels.at(-1);
    if (last?.[0] === f.level) last[1] += f.ms / 1000;
    else this.levels.push([f.level, f.ms / 1000]);
    return i;
  }

  /** What the main thread needed for that picture in all. Known only after it. */
  whole(i: number, ms: number): void {
    if (i < this.n) this.wholes[i] = ms;
  }

  chip(ms: number): void {
    this.chips.push(ms);
  }

  summary(): Summary {
    const { n, chips } = this;
    const gaps = this.gaps.subarray(0, n);
    const wholes = this.wholes.subarray(0, n).filter((ms) => !Number.isNaN(ms));
    return {
      frames: n,
      seconds: this.seconds,
      fps: this.time ? (n * 1000) / this.time : 0,
      slowest: slowestSecond(gaps),
      usual: usualSecond(gaps),
      gap: { ...spread(gaps), longest: gaps.reduce((a, b) => Math.max(a, b), 0) },
      late: this.late,
      work: spread(this.works.subarray(0, n)),
      world: spread(this.worlds.subarray(0, n)),
      // From a few it would be a guess.
      whole: wholes.length > n / 2 ? spread(wholes) : null,
      chip: chips.length >= 10 ? { ...spread(chips), n: chips.length } : null,
      calls: { mean: n ? this.callsSum / n : 0, most: this.callsMost },
      triangles: this.triangles,
      levels: this.levels,
    };
  }
}

interface TimerQuery {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/** Asks the graphics chip how long it was busy with a picture, where the browser lets a page do that. Most phones do not. */
export class ChipClock {
  private ext: TimerQuery | null;
  private open: WebGLQuery[] = [];
  private running = false;

  constructor(private gl: WebGL2RenderingContext, private told: (ms: number) => void) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQuery | null;
  }

  get there(): boolean {
    return this.ext !== null;
  }

  begin(): void {
    // The answers come some pictures later. If they do not come at all, no more are asked for.
    if (!this.ext || this.running || this.open.length > 7) return;
    const q = this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.open.push(q);
    this.running = true;
  }

  end(): void {
    if (!this.ext || !this.running) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.running = false;
  }

  /** Takes in the answers that are there. */
  look(): void {
    const { gl, ext } = this;
    if (!ext || this.running) return;
    while (this.open.length && gl.getQueryParameter(this.open[0]!, gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.open.shift()!;
      // The chip did something else in between, and its answer means nothing.
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) this.told((gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6);
      gl.deleteQuery(q);
    }
  }

  drop(): void {
    this.end();
    for (const q of this.open) this.gl.deleteQuery(q);
    this.open.length = 0;
  }
}
