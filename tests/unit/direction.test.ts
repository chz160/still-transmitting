import { OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ELEVATION, screenToWorld, Swing, worldToScreen } from '../../src/render/direction.ts';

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

describe('directions on the screen', () => {
  it('are the ones that the camera shows, whichever way it is turned', () => {
    for (let turn = 0; turn < 8; turn++) {
      const yaw = (turn * Math.PI) / 4;
      const cam = new OrthographicCamera(-5, 5, 5, -5, 1, 140);
      cam.position.set(Math.sin(yaw) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(yaw) * Math.cos(ELEVATION)).multiplyScalar(60);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      for (const [right, up] of [[1, 0], [0, 1], [-0.6, 0.8]] as const) {
        const w = screenToWorld(right, up, yaw);
        const seen = new Vector3(w.x, 0, w.y).project(cam).multiplyScalar(5);
        expect(seen.x).toBeCloseTo(right);
        // Seen at a slant, so distances up the screen look shorter.
        expect(seen.y).toBeCloseTo(up * Math.sin(ELEVATION));
        const back = worldToScreen(w.x, w.y, yaw);
        expect(back.right).toBeCloseTo(right);
        expect(back.up).toBeCloseTo(up);
      }
    }
  });
});
