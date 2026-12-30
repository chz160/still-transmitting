import { expect, test } from '@playwright/test';
import { ON_ISLAND } from '../helpers/page.ts';

// The game as players get it
test.use(ON_ISLAND);

test('opens, plays and draws without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Still Transmitting' })).toBeVisible();
  await expect(page.getByRole('meter', { name: 'Health' })).toBeHidden();

  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.tap();
  // It is answered at once: the game begins with its first words, or the button says that it is about to.
  await expect(play).toBeHidden();

  // CI may draw nothing for over 20 s while it prepares the shaders.
  const slow = { timeout: 60_000 };
  await page.getByRole('button', { name: 'Get up', exact: true }).tap(slow);
  // The world is running and there is something on the canvas.
  const tick = () => page.evaluate(() => ((window as any).__game?.sim.state.tick ?? 0) as number); // eslint-disable-line @typescript-eslint/no-explicit-any
  const before = await tick();
  await expect.poll(tick, slow).toBeGreaterThan(before);
  await expect.poll(() => page.evaluate(() => (window as any).__game.engine.stats.triangles as number), slow).toBeGreaterThan(1000); // eslint-disable-line @typescript-eslint/no-explicit-any
  await expect(page.getByRole('heading', { name: 'Still Transmitting' })).toBeHidden();
  await expect(page.getByRole('meter', { name: 'Health' })).toBeVisible();
  for (const name of ['Dodge', 'Bag', 'Turn camera', 'Pause']) await expect(page.getByRole('button', { name })).toBeVisible();
  expect(errors).toEqual([]);
});
