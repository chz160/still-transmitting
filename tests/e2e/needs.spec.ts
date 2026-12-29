import { expect, test, type Page } from '@playwright/test';
import type { Need } from '../../src/data/needs.ts';
import { holdFrames, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __game: { sound: { log: string[] } } };

/** A quiet game in which time passes only through `__frames`. Nothing is drawn: these tests are about the HUD. */
async function start(page: Page): Promise<void> {
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate(() => {
    const g = window.__game;
    g.engine.renderer.render = () => {};
    g.play();
    g.sim.state.kept.length = 0;
    window.__frames(3);
  });
}

/** Sets the needs, lets a moment pass and tells what the player sees and hears. */
const after = (page: Page, needs: Partial<Record<Need, number>>, frames = 3) =>
  page.evaluate(([needs, frames]) => {
    const { sim, sound } = window.__game;
    Object.assign(sim.state.player.needs, needs);
    document.querySelector('.toasts')!.replaceChildren();
    sound.log.length = 0;
    window.__frames(frames);
    return {
      words: [...document.querySelectorAll('.need')].map((e) => e.textContent),
      said: [...document.querySelectorAll('.toast')].map((e) => e.textContent),
      heard: sound.log.filter((n) => n === 'warn').length,
      edge: Number((document.querySelector('.hurt') as HTMLElement).style.opacity),
      closed: document.querySelector('.stamina u')!.getBoundingClientRect().width / document.querySelector('.stamina div')!.clientWidth,
    };
  }, [needs, frames] as const);

test('the needs are small while all is well, and a low one says so in words, once, with a sound', async ({ page }) => {
  await start(page);
  const well = await after(page, { thirst: 60, warmth: 70, hunger: 40 });
  expect(well).toEqual({ words: ['', '', ''], said: [], heard: 0, edge: 0, closed: 0 });
  for (const name of ['Water', 'Warmth', 'Food']) await expect(page.getByRole('meter', { name })).toBeVisible();
  const row = (await page.locator('.needs').boundingBox())!;
  expect(row.height).toBeLessThanOrEqual(24);
  const gauge = (await page.getByRole('meter', { name: 'Water' }).boundingBox())!;
  const fill = await page.locator('[data-need=thirst] i').evaluate((e) => e.getBoundingClientRect().height / e.parentElement!.clientHeight);
  expect(fill).toBeCloseTo(0.6, 1);

  expect(await after(page, { thirst: 25.01 }, 12)).toMatchObject({ words: ['Thirsty', '', ''], said: ['Thirsty: stamina returns slowly'], heard: 1, closed: 0 });
  await expect(page.getByRole('meter', { name: 'Water' })).toHaveAttribute('aria-valuetext', /thirsty/);
  const label = (await page.getByRole('meter', { name: 'Water' }).boundingBox())!;
  expect(label.width).toBeGreaterThan(gauge.width * 2);
  // Said once. The label stays.
  expect(await after(page, {}, 30)).toMatchObject({ words: ['Thirsty', '', ''], said: [], heard: 0 });

  const hungry = await after(page, { hunger: 24 });
  expect(hungry).toMatchObject({ words: ['Thirsty', '', 'Hungry'], said: ['Hungry: you tire sooner'], heard: 1 });
  expect(hungry.closed).toBeCloseTo(0.4, 1);
  expect(await after(page, { warmth: 24 })).toMatchObject({ words: ['Thirsty', 'Cold', 'Hungry'], said: ['Cold and slow: light a torch'], heard: 1 });
  // By day it warms up again, so the cold is set once more.
  expect(await after(page, { thirst: 0, warmth: 20 })).toMatchObject({ words: ['Thirsty!', 'Cold', 'Hungry'], said: ['Thirst is hurting you'], heard: 1, edge: 0.35 });
  expect(await after(page, { thirst: 90, warmth: 70, hunger: 90 })).toEqual({ words: ['', '', ''], said: [], heard: 0, edge: expect.any(Number), closed: 0 });
});

test('with reduced motion a low need stands out without moving', async ({ page }) => {
  const moving = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-need=thirst]')!;
      return [el, el.querySelector('svg')!].flatMap((e) => e.getAnimations()).length;
    });
  await start(page);
  await after(page, { thirst: 0 });
  expect(await moving()).toBe(2);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The browser tells the game a moment later.
  await expect.poll(moving).toBe(0);
  // As grey, so that it does not depend on telling colours apart: bright letters on a dark label with a bright rim.
  const grey = await page.locator('[data-need=thirst]').evaluate((e) => {
    const s = getComputedStyle(e);
    const lum = (c: string) => {
      const [r, g, b] = c.match(/[\d.]+/g)!.map((v) => (Number(v) / 255) ** 2.2);
      return 0.21 * r! + 0.72 * g! + 0.07 * b!;
    };
    return { text: lum(s.color), back: lum(s.backgroundColor), rim: lum(s.outlineColor), width: s.outlineWidth };
  });
  expect((grey.text + 0.05) / (grey.back + 0.05)).toBeGreaterThan(4.5);
  expect((grey.rim + 0.05) / (grey.back + 0.05)).toBeGreaterThan(4.5);
  expect(grey.width).toBe('2px');
});

for (const [need, title] of [['thirst', 'You died of thirst'], ['hunger', 'You starved'], ['warmth', 'You froze']] as const) {
  test(`dying of ${need} says so, and trying again starts well`, async ({ page }) => {
    await start(page);
    await page.evaluate((need) => {
      const { sim } = window.__game;
      const p = sim.state.player;
      // Only the second defeat is the end.
      Object.assign(p, { hp: 0.01, captured: true });
      // The cold only stays at nothing in the middle of the night, in water.
      sim.state.tick = 340 * 30;
      const { ground, w, nodeAt } = sim.area;
      const tile = ground.findIndex((g, i) => g === 1 && nodeAt[i]! < 0);
      Object.assign(p, { x: (tile % w) + 0.5, y: Math.floor(tile / w) + 0.5 });
      p.needs[need] = 0;
      window.__frames(60);
    }, need);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'They got you' })).toBeHidden();
    await page.getByRole('button', { name: 'Try again' }).tap();
    expect(await after(page, {})).toMatchObject({ words: ['', '', ''], edge: expect.any(Number) });
    expect(await page.evaluate(() => window.__game.sim.state.player.cause)).toBeNull();
  });
}
