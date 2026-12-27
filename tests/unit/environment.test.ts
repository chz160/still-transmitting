import { expect, it } from 'vitest';
import { blankEnvironment, environmentAt } from '../../src/render/environment.ts';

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
