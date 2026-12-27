import { expect, test, type Page } from '@playwright/test';
import { compare, countGl, type TestWindow } from '../helpers/page.ts';

// Software rendering on a busy machine is slow.
test.describe.configure({ timeout: 180_000 });
// Small, because every frame here is drawn in software and the size does not matter to what is tested.
test.use({ viewport: { width: 640, height: 288 } });

declare const window: Window & TestWindow & { __loss: WEBGL_lose_context };

const lose = (page: Page) =>
  page.evaluate(() => {
    window.__loss ??= window.__game.engine.renderer.getContext().getExtension('WEBGL_lose_context')!;
    window.__loss.loseContext();
  });
const restore = (page: Page) => page.evaluate(() => window.__loss.restoreContext());
const lost = (page: Page) => page.evaluate(() => window.__game.engine.lost);
const state = (page: Page) => page.evaluate(() => JSON.stringify(window.__game.sim.state));

/** The world alone, without the interface over it, after at least two more frames. */
async function picture(page: Page, name: string): Promise<Buffer> {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  return page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

/** Starts a game that has something to lose: a felled tree, a chipped one, loot, a wound, things in the bag and enemies in view. */
async function start(page: Page): Promise<void> {
  await countGl(page);
  await page.goto('/');
  await page.addStyleTag({ content: '.page, .hud { visibility: hidden }' });
  await page.evaluate(() => {
    const { sim, engine } = window.__game;
    engine.settings.quality = 3;
    engine.applyQuality();
    const p = sim.state.player;
    Object.assign(p, { x: 24.5, y: 34.5, prevX: 24.5, prevY: 34.5, hp: 63, pack: [{ item: 'stoneAxe', n: 1 }, { item: 'wood', n: 7 }] });
    const near = sim.area.nodes.filter((n) => n.kind === 'pine').sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    sim.nodeChange('test', near[0]!.tile).back = 99_999;
    sim.nodeChange('test', near[1]!.tile).hp = 20;
    sim.state.kept = [0, 1].map((i) => ({ ...sim.state.kept[0]!, id: 50 + i, x: p.x + 3 + i * 2, y: p.y - 2, prevX: p.x + 3 + i * 2, prevY: p.y - 2, mode: 'recover', t: 0, until: 999 }));
    sim.state.drops = [{ id: 60, area: 'test', x: p.x + 1.5, y: p.y + 1.5, item: 'wood', n: 2, delay: 0 }];
    window.__game.play();
    window.__gl.skip = true;
  });
  // Until the ground is there and the camera has come to rest. Nobody looks at these frames, so they are not drawn.
  await expect.poll(() => page.evaluate(() => window.__game.sim.state.tick), { timeout: 60_000 }).toBeGreaterThan(60);
  await page.evaluate(() => (window.__gl.skip = false));
}

test('a context lost while paused comes back with the same game and the same picture', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await start(page);
  await page.evaluate(() => window.__game.pause());
  const before = await picture(page, 'before');
  const saved = await state(page);
  const bytes = await page.evaluate(() => window.__gl.bytes());

  // Phones can take the context more than once.
  for (let n = 0; n < 2; n++) {
    await lose(page);
    await expect.poll(() => lost(page)).toBe(true);
    const gone = await compare(page, before, await picture(page, `gone-${n}`));
    expect(gone.changed, 'the picture is really gone').toBeGreaterThan(0.9);
    await expect(page.locator('#view')).toBeHidden();
    // A change of size and quality in the meantime must not break the return.
    await page.evaluate(() => window.__game.engine.applyQuality());

    await restore(page);
    await expect.poll(() => lost(page)).toBe(false);
    const back = await compare(page, before, await picture(page, `after-${n}`));
    console.log(`loss ${n + 1}: ${(gone.changed * 100).toFixed(1)}% of pixels differ while lost, ${(back.changed * 100).toFixed(3)}% after`);
    expect(back.changed).toBeLessThan(0.001);
    expect(back.mean).toBeLessThan(0.1);
  }
  expect(await state(page)).toBe(saved);
  // Shadow map and data textures are all there again.
  expect(await page.evaluate(() => window.__gl.bytes())).toBe(bytes);
  expect(errors).toEqual([]);

  await page.evaluate(() => {
    window.__gl.skip = true;
    window.__game.resume();
  });
  const tick = (JSON.parse(saved) as { tick: number }).tick;
  await expect.poll(() => page.evaluate(() => window.__game.sim.state.tick), { timeout: 30_000 }).toBeGreaterThan(tick + 10);
});

test('a context lost while playing stops the world and continues from the same moment', async ({ page }) => {
  await start(page);
  const before = await picture(page, 'before');
  await lose(page);
  await expect.poll(() => lost(page)).toBe(true);
  const saved = await state(page);
  expect(await page.evaluate(() => window.__game.mode)).toBe('paused');
  expect(JSON.parse(saved)).toMatchObject({ player: { pack: [{ item: 'stoneAxe', n: 1 }, { item: 'wood', n: 7 }] } });

  // Even a player who presses Resume at once loses nothing: time waits for the picture.
  await page.evaluate(() => window.__game.resume());
  const gone = await compare(page, before, await picture(page, 'gone'));
  expect(gone.changed).toBeGreaterThan(0.9);
  await page.waitForTimeout(500);
  expect(await state(page)).toBe(saved);

  await restore(page);
  await expect.poll(() => page.evaluate(() => window.__game.sim.state.tick), { timeout: 30_000 }).toBeGreaterThan((JSON.parse(saved) as { tick: number }).tick);
  // The game is running again, so water and breathing move a little.
  const back = await compare(page, before, await picture(page, 'after'));
  console.log(`${(gone.changed * 100).toFixed(1)}% of pixels differ while lost, ${(back.changed * 100).toFixed(2)}% after`);
  expect(back.changed).toBeLessThan(0.03);
  const now = JSON.parse(await state(page)) as { nodes: unknown; player: { hp: number } };
  expect(now.nodes).toEqual((JSON.parse(saved) as { nodes: unknown }).nodes);
  expect(now.player.hp).toBe(63);
});
