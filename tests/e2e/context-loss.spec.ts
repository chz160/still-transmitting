import { expect, test, type Page } from '@playwright/test';
import { compare, countGl, holdFrames, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __loss: WEBGL_lose_context; __refuse: boolean };

const lose = (page: Page) =>
  page.evaluate(() => {
    window.__loss ??= window.__game.engine.renderer.getContext().getExtension('WEBGL_lose_context')!;
    window.__loss.loseContext();
  });
const restore = (page: Page) => page.evaluate(() => window.__loss.restoreContext());
const lost = (page: Page) => page.evaluate(() => window.__game.engine.lost);
const state = (page: Page) => page.evaluate(() => JSON.stringify(window.__game.sim.state));

/** The page that explains the loss, while it is up. `start` makes pages invisible, so this looks at the attribute that opens and closes it. */
const gonePage = (page: Page) => page.locator('.page:not([hidden])', { hasText: 'The picture is gone' });

/** The world alone, without the interface over it, after two more frames. */
async function picture(page: Page, name: string): Promise<Buffer> {
  await page.evaluate(() => {
    window.__gl.skip = false;
    window.__frames(2);
    window.__gl.skip = true;
  });
  return page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

/** Starts a game that has something to lose: a felled tree, a chipped one, loot, a wound, things in the bag and enemies in view. */
async function start(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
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
    // Until the ground is there and the camera has come to rest. Only the frames that become pictures are drawn.
    window.__frames(90);
  });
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
  for (let n = 0; n < 3; n++) {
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
    window.__game.resume();
    window.__frames(20);
  });
  const tick = (JSON.parse(saved) as { tick: number }).tick;
  expect(await page.evaluate(() => window.__game.sim.state.tick)).toBeGreaterThan(tick + 10);
});

test('a context lost while playing stops the world and continues from the same moment', async ({ page }) => {
  await start(page);
  const before = await picture(page, 'before');
  await lose(page);
  await expect.poll(() => lost(page)).toBe(true);
  const saved = await state(page);
  expect(await page.evaluate(() => window.__game.mode)).toBe('paused');
  expect(JSON.parse(saved)).toMatchObject({ player: { pack: [{ item: 'stoneAxe', n: 1 }, { item: 'wood', n: 7 }] } });

  // Nothing that a player tries on the dark screen starts the world, now or later.
  await expect(gonePage(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    window.__game.resume();
    window.__game.play();
    window.__frames(30);
  });
  const gone = await compare(page, before, await picture(page, 'gone'));
  expect(gone.changed).toBeGreaterThan(0.9);
  expect(await state(page)).toBe(saved);

  await restore(page);
  await expect.poll(() => lost(page)).toBe(false);
  await expect(gonePage(page)).toHaveCount(0);
  // The picture alone does not start it either: the player gets to look around first.
  await page.evaluate(() => window.__frames(30));
  expect(await state(page)).toBe(saved);
  await page.evaluate(() => {
    window.__game.resume();
    window.__frames(10);
  });
  expect(await page.evaluate(() => window.__game.sim.state.tick)).toBeGreaterThan((JSON.parse(saved) as { tick: number }).tick);
  // The game is running again, so water and breathing move a little.
  const back = await compare(page, before, await picture(page, 'after'));
  console.log(`${(gone.changed * 100).toFixed(1)}% of pixels differ while lost, ${(back.changed * 100).toFixed(2)}% after`);
  expect(back.changed).toBeLessThan(0.03);
  const now = JSON.parse(await state(page)) as { nodes: unknown; player: { hp: number } };
  expect(now.nodes).toEqual((JSON.parse(saved) as { nodes: unknown }).nodes);
  expect(now.player.hp).toBe(63);
});

test('a context that never comes back is explained, and replaced as soon as the browser allows a new one', async ({ page }) => {
  await start(page);
  await page.evaluate(() => window.__game.pause());
  const before = await picture(page, 'before');
  const saved = await state(page);
  const bytes = await page.evaluate(() => window.__gl.bytes());
  await page.evaluate(() => window.__game.resume());
  // What Chromium does for two minutes after a second crash of its graphics process.
  await page.evaluate(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    window.__refuse = true;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
      return window.__refuse && a[0] !== '2d' ? null : (real as (...a: unknown[]) => unknown).apply(this, a);
    } as typeof real;
  });
  await lose(page);
  await expect.poll(() => lost(page)).toBe(true);
  const again = gonePage(page).locator('button:not([hidden])', { hasText: 'Try now' });
  await expect(gonePage(page)).toContainText('The picture is gone');
  await expect(gonePage(page)).toContainText('usually short');
  await expect(again).toHaveCount(0);

  // It stays, says that it takes long, and tries by itself and on request.
  await page.evaluate(() => window.__frames(6, 1000));
  await expect(gonePage(page)).toContainText('after 1 try.');
  await page.evaluate(() => window.__frames(60, 1000));
  await expect(gonePage(page)).toContainText('after 13 tries.');
  await again.dispatchEvent('click');
  await expect(gonePage(page)).toContainText('after 14 tries.');
  expect(await lost(page)).toBe(true);
  expect(await state(page)).toBe(saved);

  await page.evaluate(() => {
    window.__refuse = false;
    window.__frames(6, 1000);
  });
  expect(await lost(page)).toBe(false);
  await expect(gonePage(page)).toHaveCount(0);
  await expect(page.locator('#view')).toHaveCount(1);
  expect(await page.evaluate(() => window.__game.mode)).toBe('paused');
  expect(await state(page)).toBe(saved);
  const back = await compare(page, before, await picture(page, 'after'));
  console.log(`${(back.changed * 100).toFixed(3)}% of pixels differ on the new canvas`);
  expect(back.changed).toBeLessThan(0.001);
  expect(await page.evaluate(() => window.__gl.bytes())).toBe(bytes);
  await page.evaluate(() => {
    window.__game.resume();
    window.__frames(10);
  });
  expect(await page.evaluate(() => window.__game.sim.state.tick)).toBeGreaterThan((JSON.parse(saved) as { tick: number }).tick);

  // The new canvas can be lost in its turn.
  await page.evaluate(() => window.__game.engine.renderer.getContext().getExtension('WEBGL_lose_context')!.loseContext());
  await expect.poll(() => lost(page)).toBe(true);
  await expect(gonePage(page)).toContainText('usually short');
  await page.evaluate(() => window.__frames(6, 1000));
  expect(await lost(page)).toBe(false);
});

test('a context lost on the title page is explained there, and the title comes back with the picture', async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
  await lose(page);
  await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('lost.png') });
  await page.evaluate(() => {
    window.__game.play();
    window.__frames(5);
  });
  expect(await page.evaluate(() => [window.__game.mode, window.__game.sim.state.tick])).toEqual(['title', 0]);
  await restore(page);
  await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeHidden();
  await page.getByRole('button', { name: 'Play' }).click();
  await page.evaluate(() => window.__frames(5));
  expect(await page.evaluate(() => window.__game.sim.state.tick)).toBeGreaterThan(0);

  // Taps where the buttons used to be are not saved up for later.
  const dodge = (await page.locator('[data-b="dodge"]').boundingBox())!;
  await lose(page);
  await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeVisible();
  await page.touchscreen.tap(dodge.x + dodge.width / 2, dodge.y + dodge.height / 2);
  await restore(page);
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.evaluate(() => window.__frames(3));
  expect(await page.evaluate(() => window.__game.sim.state.player.dodge)).toBeNull();
});
