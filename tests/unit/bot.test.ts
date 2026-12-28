import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { onScreen } from '../../src/bot/view.ts';
import { ELEVATION, worldToScreen } from '../../src/render/direction.ts';
import { SCREEN } from '../../src/data/bot.ts';

it('the bot sees as much of the ground as the camera shows', () => {
  // The Pixel 9 Pro held sideways. The engine needs a graphics card, so its number is read from the source.
  const aspect = 2856 / 1280;
  const high = Number(/VIEW_HEIGHT = ([\d.]+)/.exec(readFileSync('src/render/engine.ts', 'utf8'))![1]) / 2;
  const shows = (dx: number, dy: number, slack: number) => {
    const { right, up } = worldToScreen(dx, dy, SCREEN.yaw);
    return Math.abs(right) < high * aspect * slack && Math.abs(up * Math.sin(ELEVATION)) < high * slack;
  };
  let seen = 0;
  for (let dy = -16; dy <= 16; dy += 0.5) {
    for (let dx = -16; dx <= 16; dx += 0.5) {
      if (onScreen(dx, dy)) {
        seen++;
        expect(shows(dx, dy, 1.01), `${dx}, ${dy}`).toBe(true);
      } else expect(shows(dx, dy, 0.97), `${dx}, ${dy}`).toBe(false);
    }
  }
  expect(seen).toBeGreaterThan(1000);
});
