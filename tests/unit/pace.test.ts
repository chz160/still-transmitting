import { describe, expect, it } from 'vitest';
import { everyOf, Pace } from '../../src/render/pace.ts';
import { FixedClock } from '../../src/sim/clock.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { Rng } from '../../src/sim/rng.ts';
import { hashState } from '../../src/sim/save.ts';
import { scriptedInputs } from '../helpers/inputs.ts';

/** Until the rate of the screen is known. */
const FIRST = 17;

/** Times of the calls that a screen makes, each up to `jitter` ms early or late. */
function calls(hz: number, seconds: number, { jitter = 1, from = 0, seed = 3 } = {}): number[] {
  const r = Rng.seeded(seed);
  return Array.from({ length: Math.round(hz * seconds) }, (_, i) => from + ((i + 1) * 1000) / hz + r.range(-jitter, jitter));
}

/** For each call, whether it got a picture. */
const drawn = (times: number[], pace = new Pace()) => times.map((t) => pace.draws(t));

/** Calls from one picture to the next. */
function steps(got: boolean[]): number[] {
  const at = got.flatMap((d, i) => (d ? [i] : []));
  return at.slice(1).map((i, n) => i - at[n]!);
}

describe('the cap of 60', () => {
  it('draws everything on a 60 Hz screen, however the calls jitter', () => {
    for (const hz of [59, 59.94, 60, 60.5, 61]) {
      for (const jitter of [0, 1, 2]) for (let seed = 1; seed <= 20; seed++) expect(drawn(calls(hz, 20, { jitter, seed })).every(Boolean), `${hz} Hz, ${jitter} ms, ${seed}`).toBe(true);
    }
  });

  it('draws everything in a recording from a 60 Hz browser on a computer', () => {
    const gaps = [16.6, 16.7, 16.6, 16.7, 16.7, 16.7, 16.6, 16.6, 16.7, 16.7, 16.6, 16.7, 16.7, 16.7, 16.7, 16.6, 16.7, 16.7, 16.6, 16.6, 16.7, 16.7, 16.7, 16.6, 16.7, 16.6, 16.8, 16.6, 16.6, 16.7, 16.7, 16.6];
    let t = 0;
    expect(drawn(gaps.map((g) => (t += g))).every(Boolean)).toBe(true);
    // And with times in whole milliseconds, which is all that some browsers give.
    expect(drawn(calls(60, 20, { jitter: 0 }).map(Math.round)).every(Boolean)).toBe(true);
  });

  for (const [hz, every, fps] of [[90, 2, 45], [120, 2, 60], [144, 3, 48], [165, 3, 55], [240, 4, 60]] as const) {
    it(`draws one call of ${every} at ${hz} Hz, always evenly, which makes ${fps} a second`, () => {
      // On the fastest screens a millisecond either way is a third of a refresh and more. Half of one is what comes of times in whole milliseconds.
      const jitter = hz > 144 ? 0.5 : 1;
      for (let seed = 1; seed <= 100; seed++) {
        const got = drawn(calls(hz, 20, { jitter, seed })).slice(FIRST);
        expect(new Set(steps(got)), `${seed}`).toEqual(new Set([every]));
        expect(Math.abs(got.filter(Boolean).length / (got.length / hz) - fps)).toBeLessThan(0.2);
      }
      expect(drawn(calls(hz, 20, { jitter: 0 }).map(Math.round)).slice(FIRST).filter(Boolean).length / 20).toBeLessThan(fps + 1);
    });
  }

  it('never leads to more than 60 a second, but for the inexact rates of real screens', () => {
    for (let hz = 40; hz < 400; hz++) {
      expect(hz / everyOf(1000 / hz), `${hz} Hz`).toBeLessThanOrEqual(66);
      // Nor to fewer than it has to.
      if (everyOf(1000 / hz) > 1) expect(hz / (everyOf(1000 / hz) - 1), `${hz} Hz`).toBeGreaterThan(60);
    }
  });

  it('draws all at the start, until the rate is known', () => {
    expect(drawn(calls(120, 1)).slice(0, FIRST - 1).every(Boolean)).toBe(true);
    expect(new Pace().draws(0)).toBe(true);
    expect(new Pace().draws(123_456)).toBe(true);
  });

  it('switched off, draws everything, and is ready at once when it is switched on', () => {
    const pace = new Pace();
    pace.capped = false;
    const times = calls(120, 4);
    expect(drawn(times.slice(0, 240), pace).every(Boolean)).toBe(true);
    expect(pace.step).toBe(0);
    pace.capped = true;
    expect(new Set(steps(drawn(times.slice(240), pace)))).toEqual(new Set([2]));
    expect(pace.step).toBeCloseTo(16.7, 0);
  });
});

describe('a screen that changes its rate while one plays', () => {
  const rates = [60, 90, 120, 144];
  for (const a of rates) {
    for (const b of rates.filter((r) => r !== a)) {
      it(`${a} to ${b} Hz: even again within a third of a second, and no picture is long in coming`, () => {
        for (let seed = 1; seed <= 10; seed++) {
          const before = calls(a, 3, { jitter: 0.7, seed });
          const after = calls(b, 3, { jitter: 0.7, seed: seed + 50, from: (Math.round(a * 3) * 1000) / a });
          const times = [...before, ...after];
          const got = drawn(times);
          const settled = before.length + Math.ceil(b * 0.34);
          expect(new Set(steps(got.slice(settled)))).toEqual(new Set([everyOf(1000 / b)]));
          const at = times.filter((_, i) => got[i]);
          expect(Math.max(...at.slice(1).map((t, i) => t - at[i]!))).toBeLessThan(37);
        }
      });
    }
  }
});

describe('slow pictures and gaps', () => {
  /** A phone whose browser calls again at the first refresh after a picture is done. `cost` in ms. */
  function play(hz: number, seconds: number, cost: (t: number) => number, pace = new Pace()) {
    const ms = 1000 / hz;
    const at: number[] = [];
    for (let n = 1; n * ms < seconds * 1000; ) {
      const t = n * ms;
      if (pace.draws(t)) {
        at.push(t);
        n = Math.max(n + 1, Math.ceil((t + cost(t)) / ms - 1e-6));
      } else n++;
    }
    return { at, gaps: at.slice(1).map((t, i) => t - at[i]!), pace };
  }

  it('a slow picture is followed by the next at the first chance, not by another wait', () => {
    // 20 ms on a 120 Hz screen: with every second call it would be 33.
    const { gaps } = play(120, 10, () => 20);
    expect(gaps.every((g) => Math.abs(g - 25) < 0.1)).toBe(true);
    // One picture that is too long, in the middle.
    const once = play(120, 10, (t) => (t > 5000 && t < 5017 ? 30 : 3)).gaps.slice(FIRST);
    expect(once.filter((g) => g > 17).map(Math.round)).toEqual([33]);
    expect(once.filter((g) => g < 16)).toEqual([]);
  });

  it('a phone that is slower than its 60 Hz screen loses nothing to the cap', () => {
    for (const cost of [20, 40, 100, 700]) {
      const pace = new Pace();
      const off = new Pace();
      off.capped = false;
      expect(play(60, 20, () => cost, pace).at).toEqual(play(60, 20, () => cost, off).at);
      expect(pace.step).toBe(0);
    }
  });

  it('knows a slow phase from a slower screen', () => {
    // 15 ms of work leave no short gap at 90 Hz. The pictures are still where the cap wants them.
    const pace = play(90, 20, (t) => (t < 2000 ? 5 : 15)).pace;
    expect(pace.step).toBeCloseTo(22.2, 0);
  });

  it('a visit to another app changes nothing', () => {
    for (const away of [300, 5000, 3_600_000]) {
      const pace = new Pace();
      drawn(calls(120, 2), pace);
      const got = drawn(calls(120, 2, { from: 2000 + away }), pace);
      expect(got[0], `${away} ms`).toBe(true);
      expect(new Set(steps(got)), `${away} ms`).toEqual(new Set([2]));
    }
  });

  it('a clock that starts again does not stop the picture', () => {
    const pace = new Pace();
    drawn(calls(120, 60), pace);
    const got = drawn(calls(120, 2), pace);
    expect(got[0]).toBe(true);
    expect(new Set(steps(got))).toEqual(new Set([2]));
  });

  it('two calls for one refresh, and a clock that stands still, do not count', () => {
    const got = drawn(calls(60, 5, { jitter: 0 }).flatMap((t) => [t, t + 0.4]));
    expect(got.filter((_, i) => i % 2 === 0).every(Boolean)).toBe(true);
    const pace = new Pace();
    for (let i = 0; i < 100; i++) pace.draws(5);
    expect(pace.step).toBe(0);
  });
});

describe('the game behind the cap', () => {
  /** The loop of `main.ts`: calls, pictures, whole ticks. */
  function* loop(times: number[], capped: boolean) {
    const pace = new Pace();
    pace.capped = capped;
    const clock = new FixedClock();
    let last = 0;
    for (const t of times) {
      if (!pace.draws(t)) continue;
      for (let n = clock.advance((t - last) / 1000); n > 0; n--) yield t;
      last = t;
    }
  }

  it('is in the same state after ten seconds, with and without', () => {
    for (const hz of [60, 90, 120, 144]) {
      const [on, off] = [true, false].map((capped) => {
        const sim = newGame({ seed: 4 });
        const next = scriptedInputs(8);
        // The last tick may be due in a call that is skipped, so a moment more.
        for (const _ of loop(calls(hz, 10.02, { jitter: 0 }), capped)) sim.step(next());
        return { tick: sim.state.tick, hash: hashState(sim.state) };
      });
      expect(on).toEqual(off);
      expect(on!.tick, `${hz} Hz`).toBe(300);
    }
  });

  it('answers the thumb later by the skipped calls at most, which is less than one frame of a 60 Hz screen', () => {
    for (const [hz, frames] of [[60, 0], [90, 1], [120, 1], [144, 2]] as const) {
      const times = calls(hz, 30, { jitter: 0 });
      const [on, off] = [true, false].map((capped) => [...loop(times, capped)]);
      let worst = 0;
      for (let e = 1000; e < 29_000; e += 7.3) worst = Math.max(worst, on!.find((t) => t >= e)! - off!.find((t) => t >= e)!);
      expect(worst, `${hz} Hz`).toBeLessThanOrEqual((frames * 1000) / hz + 0.01);
      expect(worst).toBeLessThan(1000 / 60);
    }
  });
});
