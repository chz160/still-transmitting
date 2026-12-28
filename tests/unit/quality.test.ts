import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/sim/rng.ts';
import { Pace } from '../../src/render/pace.ts';
import { AutoQuality, LEVELS } from '../../src/render/quality.ts';

interface Phone {
  hz: number;
  /** GPU time per frame in ms at each level. */
  gpu: number[];
  /** Main-thread time per frame in ms at each level. */
  work?: number[];
  /** Multiplies both, as heat or a busier scene would. */
  load?: (seconds: number) => number;
  /** Double-buffered phones wait for the next refresh after every late frame; others only slip a frame now and then. */
  strict?: boolean;
  /** Refreshes per frame that the system insists on: 2 on a 60 Hz phone is a battery saver's 30 fps. */
  every?: number;
  /** Extra length of a frame. */
  hitch?: (seconds: number) => number;
}

interface Change {
  at: number;
  level: number;
}

/** Plays a phone's frames into the controller, the way that the browser would deliver them. */
class Run {
  readonly quality: AutoQuality;
  readonly changes: Change[] = [];
  seconds = 0;
  private debt = 0;
  private rng = Rng.seeded(5);
  private recent: number[] = [];

  constructor(public phone: Phone, start?: number) {
    this.quality = new AutoQuality(start);
  }

  for(seconds: number): this {
    const end = this.seconds + seconds;
    while (this.seconds < end) {
      const { hz, gpu, work, load, strict, every = 1, hitch } = this.phone;
      const refresh = 1000 / hz;
      const k = (load?.(this.seconds) ?? 1) * this.rng.range(0.95, 1.05);
      const level = this.quality.level;
      const js = (work?.[level] ?? 4) * k;
      const cost = Math.max(js, gpu[level]! * k);
      let slots = Math.max(every, Math.ceil(cost / refresh));
      if (!strict) {
        // A queue of finished frames hides small overruns until they add up to a whole refresh.
        this.debt = Math.max(0, this.debt + cost - refresh * every);
        slots = every + Math.floor(this.debt / refresh);
        this.debt %= refresh;
      }
      const ms = slots * refresh + (hitch?.(this.seconds) ?? 0) + this.rng.range(-0.3, 0.3);
      this.seconds += ms / 1000;
      this.recent.push(ms);
      if (this.recent.length > 60) this.recent.shift();
      if (this.quality.frame(ms, js)) this.changes.push({ at: this.seconds, level: this.quality.level });
    }
    return this;
  }

  get level(): string {
    return LEVELS[this.quality.level]!.name;
  }

  get fps(): number {
    return 1000 / (this.recent.reduce((a, b) => a + b, 0) / this.recent.length);
  }

  since(seconds: number): Change[] {
    return this.changes.filter((c) => c.at > seconds);
  }
}

/** Fires once, on the first frame at or after a moment. */
const once = (at: number, ms: number) => {
  let done = false;
  return (s: number) => (!done && s >= at ? ((done = true), ms) : 0);
};

describe('levels', () => {
  it('change resolution, shadows, view distance and particles, never downward', () => {
    for (const key of ['pixels', 'shadow', 'decor', 'particles', 'view'] as const) {
      const v = LEVELS.map((l) => l[key]);
      expect([...v].sort((a, b) => a - b), key).toEqual(v);
      expect(new Set(v).size, key).toBeGreaterThan(1);
    }
  });
});

describe('a phone with room to spare', () => {
  for (const hz of [60, 90, 120]) {
    it(`reaches the highest level at ${hz} Hz and stays there`, () => {
      const run = new Run({ hz, gpu: [2, 3, 4, 6] }).for(30);
      expect(run.level).toBe('high');
      run.for(1200);
      expect(run.changes).toHaveLength(1);
      expect(run.quality.aim).toBe(60);
    });
  }

  it('does not climb in the first seconds, so that one quiet moment is not enough', () => {
    expect(new Run({ hz: 60, gpu: [2, 3, 4, 6] }).for(7).changes).toEqual([]);
  });

  it('settles for the best level that still gives 60 on a 120 Hz screen', () => {
    const run = new Run({ hz: 120, gpu: [5, 8, 12, 24] }).for(600);
    expect(run.level).toBe('medium');
    expect(run.fps).toBeGreaterThan(58);
  });
});

describe('work time', () => {
  it('blocks a climb that the screen would hide the cost of', () => {
    // Both phones show a perfect 60 fps. Only the second is nearly out of main-thread time.
    const phone = { hz: 60, gpu: [4, 4, 4, 4] };
    expect(new Run({ ...phone, work: [5, 5, 5, 6] }).for(60).level).toBe('high');
    const busy = new Run({ ...phone, work: [10, 11, 13, 19] }).for(600);
    expect(busy.fps).toBeGreaterThan(59);
    expect(busy.level).toBe('medium');
    expect(busy.changes).toEqual([]);
  });
});

describe('a slow phone', () => {
  for (const strict of [false, true]) {
    it(`drops within seconds to a level that holds 60 (${strict ? 'double' : 'triple'} buffered)`, () => {
      const run = new Run({ hz: 60, gpu: [9, 14, 24, 40], strict }).for(4);
      expect(run.level).toBe('low');
      run.for(26);
      expect(run.fps).toBeGreaterThan(58);
      // Later tries of the level that failed are short and get rarer.
      run.for(1770);
      expect(run.level).toBe('low');
      expect(run.changes.length).toBeLessThanOrEqual(9);
      const bad = run.changes.reduce((sum, c, i) => (c.level > 1 ? sum + (run.changes[i + 1]?.at ?? run.seconds) - c.at : sum), 0);
      expect(bad).toBeLessThan(10);
    });
  }

  it('drops even when frames take most of a second', () => {
    expect(new Run({ hz: 60, gpu: [600, 700, 800, 900] }).for(60).level).toBe('lowest');
  });
});

describe('a phone on the edge between two levels', () => {
  it('leaves a level alone that misses only a few frames', () => {
    expect(new Run({ hz: 60, gpu: [8, 11, 18, 26] }).for(1800).changes).toEqual([]);
  });

  const cases: [string, Phone][] = [
    ['cost just over the limit', { hz: 60, gpu: [8, 11, 19.6, 26] }],
    ['cost just over the limit, double buffered', { hz: 60, gpu: [8, 11, 16.6, 26], strict: true }],
    ['a scene that keeps getting heavier and lighter', { hz: 60, gpu: [8, 11, 16.5, 26], load: (s) => 1 + 0.25 * Math.sin(s / 6) }],
    ['a slower swing', { hz: 60, gpu: [8, 11, 16.5, 26], load: (s) => 1 + 0.25 * Math.sin(s / 20) }],
    ['120 Hz', { hz: 120, gpu: [8, 11, 17.4, 26], load: (s) => 1 + 0.2 * Math.sin(s / 6) }],
  ];
  for (const [name, phone] of cases) {
    it(`does not bounce: ${name}`, () => {
      const run = new Run(phone).for(1800);
      // A bouncing controller changes hundreds of times in half an hour. This one tries again less and less often.
      expect(run.changes.length).toBeLessThanOrEqual(16);
      expect(run.since(900).length).toBeLessThanOrEqual(4);
      const tries = run.changes.filter((c, i) => c.level === 2 && run.changes[i - 1]?.level === 1).map((c) => c.at);
      expect(tries.length).toBeGreaterThan(1);
      const waits = tries.slice(1).map((t, i) => t - tries[i]!);
      expect(tries[0]).toBeGreaterThan(90);
      waits.forEach((w, i) => expect(w).toBeGreaterThan(i ? waits[i - 1]! * 1.5 : 170));
    });
  }
});

describe('stalls', () => {
  it('ignores one long frame, whatever its length', () => {
    for (const ms of [120, 390, 2000, 60_000]) {
      const run = new Run({ hz: 60, gpu: [6, 8, 13, 30], work: [10, 10, 10, 10], hitch: once(20, ms) }).for(120);
      expect(run.changes, `${ms} ms`).toEqual([]);
    }
  });

  it('does not give up a new level because of one long frame', () => {
    for (const ms of [390, 2000, 60_000]) {
      const run = new Run({ hz: 60, gpu: [2, 3, 4, 6], hitch: once(20, ms) }).for(120);
      expect(run.changes.map((c) => c.level), `${ms} ms`).toEqual([3]);
    }
  });

  it('ignores a hitch every second', () => {
    let next = 1;
    const hitch = (s: number) => (s > next ? ((next = s + 1), 50) : 0);
    expect(new Run({ hz: 60, gpu: [6, 8, 13, 30], work: [10, 10, 10, 10], hitch }).for(120).changes).toEqual([]);
  });

  it('gives a new level time to settle before judging it', () => {
    // Every change costs a few slow frames, as it does when shaders are built.
    const phone: Phone = { hz: 60, gpu: [4, 5, 6, 8] };
    const run = new Run(phone, 0);
    let level = 0;
    let slow = 0;
    phone.hitch = () => {
      if (run.quality.level !== level) slow = 8;
      level = run.quality.level;
      return slow-- > 0 ? 50 : 0;
    };
    run.for(60);
    expect(run.changes.map((c) => c.level)).toEqual([1, 2, 3]);
  });
});

describe('heat', () => {
  it('drops while the phone is hot and climbs back when it has cooled', () => {
    const run = new Run({ hz: 60, gpu: [5, 8, 11, 14], load: (s) => (s > 300 && s < 600 ? 1.8 : 1) }).for(300);
    expect(run.level).toBe('high');
    run.for(20);
    expect(run.level).toBe('low');
    expect(run.fps).toBeGreaterThan(58);
    run.for(280);
    expect(run.level).toBe('low');
    run.for(400);
    expect(run.level).toBe('high');
    expect(run.changes.length).toBeLessThanOrEqual(10);
  });

  it('recovers 60 fps after a time when only 30 was possible', () => {
    const run = new Run({ hz: 60, gpu: [8, 9, 10, 14], strict: true, load: (s) => (s > 60 && s < 240 ? 2.3 : 1) }).for(239);
    expect(run.quality.aim).toBe(30);
    expect(run.fps).toBeGreaterThan(29);
    run.for(400);
    expect(run.quality.aim).toBe(60);
    expect(run.level).toBe('high');
    expect(run.fps).toBeGreaterThan(58);
  });
});

describe('a phone that can only do 30', () => {
  it('finds out when a cooler phone could do 60 at a lower level', () => {
    // Held at 30 on medium. Once cool, medium still misses 60, which looks the same on a 60 Hz screen, but low would reach it.
    const run = new Run({ hz: 60, gpu: [11, 13, 18, 30], strict: true, load: (s) => (s < 200 ? 1.6 : 1) }).for(190);
    expect(run.level).toBe('medium');
    expect(run.quality.aim).toBe(30);
    run.for(600);
    expect(run.level).toBe('low');
    expect(run.quality.aim).toBe(60);
    expect(run.fps).toBeGreaterThan(58);
  });

  it('held at 30 by a battery saver: keeps the best picture, since a worse one buys nothing', () => {
    const run = new Run({ hz: 60, gpu: [3, 4, 5, 8], every: 2 }).for(60);
    expect(run.level).toBe('high');
    expect(run.quality.aim).toBe(30);
    expect(run.fps).toBeCloseTo(30, 0);
    // Checks for 60 are rare and short.
    run.for(1740);
    expect(run.level).toBe('high');
    expect(run.since(60).length).toBeLessThanOrEqual(10);
    const low = run.changes.slice(run.changes.length - run.since(60).length).reduce((sum, c, i, a) => (c.level < 3 ? sum + (a[i + 1]?.at ?? run.seconds) - c.at : sum), 0);
    expect(low).toBeLessThan(15);
  });

  it('goes back to 60 as soon as the battery saver ends', () => {
    const run = new Run({ hz: 60, gpu: [3, 4, 5, 8], every: 2 }).for(100);
    run.phone = { ...run.phone, every: 1 };
    run.for(5);
    expect(run.quality.aim).toBe(60);
    expect(run.level).toBe('high');
  });

  it('too slow for 60 at any level: holds a steady 30 at the best level that can', () => {
    const run = new Run({ hz: 60, gpu: [19, 24, 31, 45], strict: true }).for(120);
    expect(run.level).toBe('medium');
    expect(run.fps).toBeCloseTo(30, 0);
    run.for(1680);
    expect(run.level).toBe('medium');
    // Four checks for 60 in half an hour, each a dip of two seconds and one more try of the level above.
    expect(run.since(900).length).toBeLessThanOrEqual(4);
    const low = run.changes.reduce((sum, c, i) => (c.at > 60 && c.level === 0 ? sum + run.changes[i + 1]!.at - c.at : sum), 0);
    expect(low).toBeLessThan(12);
  });

  it('keeps the lowest level when that is worth extra frames', () => {
    const run = new Run({ hz: 60, gpu: [23, 30, 38, 50] }).for(600);
    expect(run.level).toBe('lowest');
    expect(run.fps).toBeGreaterThan(40);
    expect(run.since(30)).toEqual([]);
  });

  it('stays at the lowest level when even 30 is out of reach', () => {
    const run = new Run({ hz: 60, gpu: [42, 50, 60, 80] }).for(600);
    expect(run.level).toBe('lowest');
    expect(run.changes).toHaveLength(2);
  });
});

/** A phone with the cap on: the browser calls at every refresh that finds it idle, and the quality hears only of the calls that got a picture. */
class CappedRun {
  readonly quality = new AutoQuality();
  readonly pace = new Pace();
  readonly changes: Change[] = [];
  private n = 0;
  private last = 0;
  private gpuDone = 0;
  private rng = Rng.seeded(5);
  private recent: number[] = [];

  constructor(public phone: Phone, capped = true) {
    this.pace.capped = capped;
  }

  for(seconds: number): this {
    const end = this.now + seconds * 1000;
    while (this.now < end) {
      const { hz, gpu, work, load } = this.phone;
      const refresh = 1000 / hz;
      const t = this.now;
      this.n++;
      if (!this.pace.draws(t + this.rng.range(-0.3, 0.3))) continue;
      const k = (load?.(t / 1000) ?? 1) * this.rng.range(0.95, 1.05);
      const js = (work?.[this.quality.level] ?? 4) * k;
      this.gpuDone = Math.max(this.gpuDone, t + js) + gpu[this.quality.level]! * k;
      // One finished picture may wait for the screen. With more, the browser holds the next call back.
      this.n = Math.max(this.n, Math.ceil(Math.max(t + js, this.gpuDone - refresh) / refresh));
      this.recent.push(t - this.last);
      if (this.recent.length > 60) this.recent.shift();
      if (this.quality.frame(t - this.last, js, this.pace.step)) this.changes.push({ at: t / 1000, level: this.quality.level });
      this.last = t;
    }
    return this;
  }

  /** The screen goes on at another rate. */
  screen(hz: number): this {
    this.n = Math.ceil((this.n * hz) / this.phone.hz);
    this.phone = { ...this.phone, hz };
    return this;
  }

  private get now(): number {
    return (this.n * 1000) / this.phone.hz;
  }

  get level(): string {
    return LEVELS[this.quality.level]!.name;
  }

  get fps(): number {
    return 1000 / (this.recent.reduce((a, b) => a + b, 0) / this.recent.length);
  }
}

describe('with the cap', () => {
  for (const [hz, fps] of [[60, 60], [90, 45], [120, 60], [144, 48], [165, 55]] as const) {
    it(`a phone with room to spare still reaches the highest level at ${hz} Hz, where the cap leads to ${fps} fps`, () => {
      const run = new CappedRun({ hz, gpu: [2, 3, 4, 6] }).for(30);
      expect(run.level).toBe('high');
      run.for(1200);
      expect(run.changes).toHaveLength(1);
      expect(run.quality.aim).toBe(60);
      expect(run.fps).toBeCloseTo(fps, 0);
    });

    it(`a slow phone still drops at ${hz} Hz`, () => {
      const run = new CappedRun({ hz, gpu: [6, 11, 30, 45] }).for(8);
      expect(run.level).toBe('low');
      run.for(1800);
      expect(run.quality.aim).toBe(60);
      expect(run.fps).toBeCloseTo(fps, 0);
      expect(run.changes.length).toBeLessThanOrEqual(9);
    });

    it(`heat still lowers the picture at ${hz} Hz, and cooling down brings it back`, () => {
      const run = new CappedRun({ hz, gpu: [4, 6, 9, 13], load: (s) => (s > 300 && s < 600 ? 2.6 : 1) }).for(300);
      expect(run.level).toBe('high');
      run.for(30);
      expect(run.quality.level).toBeLessThan(3);
      run.for(700);
      expect(run.level).toBe('high');
    });
  }

  for (const [a, b, fps] of [[144, 72, 36], [180, 90, 45], [165, 82.5, 41], [240, 80, 40], [240, 120, 60], [120, 60, 60], [120, 80, 40], [90, 60, 60], [60, 120, 60]] as const) {
    it(`a screen that goes from ${a} to ${b} Hz is not taken for a slow phone`, () => {
      const run = new CappedRun({ hz: a, gpu: [2, 3, 4, 6] }).for(30).screen(b).for(300);
      expect(run.changes).toHaveLength(1);
      expect([run.level, run.quality.aim]).toEqual(['high', 60]);
      expect(Math.abs(run.fps - fps)).toBeLessThan(1);
    });
  }

  it('work that fills a whole refresh at 90 Hz is not late, because the cap leaves two for it', () => {
    let heavy = 5;
    const phone: Phone = { hz: 90, gpu: [2, 2, 2, 2], get work() { return [heavy, heavy, heavy, heavy]; } };
    const run = new CappedRun(phone).for(3);
    heavy = 14;
    run.for(300);
    expect(run.changes).toEqual([]);
    expect(run.quality.aim).toBe(60);
    expect(run.fps).toBeCloseTo(45, 0);
  });

  it('a phone that can only do 30 is still held there, and climbs back to more', () => {
    for (const hz of [60, 90, 120]) {
      const run = new CappedRun({ hz, gpu: [26, 27, 28, 29], load: (s) => (s < 100 ? 1 : 0.2) }).for(95);
      expect(run.quality.aim, `${hz} Hz`).toBe(30);
      run.for(400);
      expect(run.quality.aim, `${hz} Hz`).toBe(60);
      expect(run.level, `${hz} Hz`).toBe('high');
    }
  });
});
