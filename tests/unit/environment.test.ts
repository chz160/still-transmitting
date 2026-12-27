import { expect, it } from 'vitest';
import { blankEnvironment, environmentAt, SteadySun } from '../../src/render/environment.ts';

const numbers = (time: number) => {
  const e = environmentAt(time, blankEnvironment());
  return {
    light: [...e.sun.toArray().map((v) => v * e.sunPower), ...e.sky.toArray().map((v) => v * e.ambient), ...e.ground.toArray().map((v) => v * e.ambient), ...e.fog.toArray()],
    sun: [e.sunHeight, e.sunTurn],
    power: e.sunPower,
  };
};

it('changes the light smoothly all day and into the next one', () => {
  let last = numbers(479.9);
  for (let t = 0; t < 480; t += 0.1) {
    const now = numbers(t);
    now.light.forEach((v, i) => expect(Math.abs(v - last.light[i]!), `${t.toFixed(1)} s`).toBeLessThan(0.02));
    // The sun may only change places when it gives no light.
    if (now.power > 0.02 && last.power > 0.02) now.sun.forEach((v, i) => expect(Math.abs(v - last.sun[i]!), `${t.toFixed(1)} s`).toBeLessThan(0.002));
    last = now;
  }
});

it('keeps the sun high enough for shadows that end', () => {
  for (let t = 0; t < 480; t++) expect(numbers(t).sun[0]).toBeGreaterThanOrEqual(0.5);
});

/** What is drawn for someone who is at `x` at some moment, and where the sun really is. */
const drawn = (sun: SteadySun, time: number, x: number) => {
  const e = environmentAt(time, blankEnvironment());
  const real = [e.sunTurn, e.sunHeight];
  sun.hold(e, time, x, 0);
  return { shown: [e.sunTurn, e.sunHeight], real, power: e.sunPower };
};
const apart = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);

it('holds the sun still while the player stands, and lets it catch up on a walk without a jump', () => {
  const sun = new SteadySun();
  const start = drawn(sun, 100, 0);
  expect(start.shown).toEqual(start.real);
  let t = 100;
  for (; t < 160; t += 1 / 30) expect(drawn(sun, t, 0).shown).toEqual(start.shown);
  let last = drawn(sun, t, 0);
  expect(apart(last.shown, last.real)).toBeGreaterThan(0.2);
  // On at walking pace: a little with every step, and there in less than a minute.
  for (let x = 0; x < 120; x += 0.1, t += 1 / 30) {
    const now = drawn(sun, t, x);
    expect(apart(now.shown, last.shown)).toBeLessThan(0.0009);
    last = now;
  }
  expect(apart(last.shown, last.real)).toBeLessThan(1e-9);
});

it('shows the real sun at once after sleep, elsewhere, and on a new morning', () => {
  const sun = new SteadySun();
  const same = (d: { shown: number[]; real: number[] }) => expect(d.shown).toEqual(d.real);
  drawn(sun, 100, 0);
  same(drawn(sun, 200, 0));
  same(drawn(sun, 200.03, 30));
  // Standing from noon through the night: by the time that there is a shadow again, the sun is where it belongs.
  for (let t = 200; t < 480; t += 0.1) drawn(sun, t, 30);
  let first = drawn(sun, 0, 30);
  for (let t = 0; first.power < 0.03; t += 0.1) first = drawn(sun, t, 30);
  expect(apart(first.shown, first.real)).toBeLessThan(0.01);
  sun.reset();
  same(drawn(sun, 60, 30));
});
