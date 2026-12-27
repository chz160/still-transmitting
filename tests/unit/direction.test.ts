import { describe, expect, it } from 'vitest';
import { Swing } from '../../src/render/direction.ts';

const QUARTER = Math.PI / 2;

/** The camera's angle in every frame at 60 Hz while the turn button is tapped at a steady pace. */
function taps(count: number, every: number, by: 1 | -1 = 1): { yaws: number[]; target: number } {
  const s = new Swing();
  const yaws = [s.yaw];
  for (let i = 0, done = 0; i < 60 * 5; i++) {
    if (done < count && i / 60 >= done * every - 1e-9) {
      s.turn(by);
      done++;
    }
    yaws.push(s.step(1 / 60));
  }
  return { yaws, target: s.target };
}

describe('turning the camera', () => {
  it('goes one quarter per tap and never backwards, however fast the taps come', () => {
    for (const by of [1, -1] as const) {
      for (const count of [1, 2, 3, 4, 8]) {
        for (let ms = 0; ms <= 400; ms += 10) {
          const { yaws, target } = taps(count, ms / 1000, by);
          const steps = yaws.slice(1).map((y, i) => (y - yaws[i]!) * by);
          const where = `${count} taps, ${ms} ms apart`;
          expect(target - Math.PI / 4, where).toBeCloseTo(count * QUARTER * by);
          expect(yaws.at(-1), where).toBeCloseTo(target);
          expect(Math.min(...steps), where).toBeGreaterThan(-1e-9);
        }
      }
    }
  });

  it('never jumps or jerks', () => {
    for (const ms of [100, 133, 150, 200, 300]) {
      const { yaws } = taps(3, ms / 1000);
      const steps = yaws.slice(1).map((y, i) => y - yaws[i]!);
      expect(Math.max(...steps), `${ms} ms`).toBeLessThan(0.18);
      // A tap in the middle of a turn adds speed. It does not stop the camera first.
      for (let i = 1; i < steps.length; i++) expect(Math.abs(steps[i]! - steps[i - 1]!), `${ms} ms, frame ${i}`).toBeLessThan(0.035);
    }
  });

  it('comes back when turned the other way halfway through', () => {
    const s = new Swing();
    s.turn(1);
    for (let i = 0; i < 8; i++) s.step(1 / 60);
    s.turn(-1);
    let most = 0;
    for (let i = 0; i < 60; i++) most = Math.max(most, s.step(1 / 60));
    expect(most - Math.PI / 4).toBeLessThan(QUARTER);
    expect(s.yaw).toBeCloseTo(Math.PI / 4);
  });
});
