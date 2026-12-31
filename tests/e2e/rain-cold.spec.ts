import { expect, test, type Page } from '@playwright/test';
import type { Player } from '../../src/sim/types.ts';
import { holdFrames, type TestWindow } from '../helpers/page.ts';

/** That one gets cold because of the rain can be seen on the figure, on the bar and in words (#181). The rules are in `tests/sim/needs.test.ts`. */

interface View { wet: number; pose: { shiver: number; trembles: boolean }; figure: { mesh: { material: { color: { r: number; g: number; b: number } } }; bones: { rotation: { x: number; z: number }; position: { x: number } }[] } }
declare const window: Window & TestWindow & { __view(): View; __rains(needs: Partial<Player['needs']>, pack?: Player['pack']): void };

/** The second day, in the open, with nobody about. Nothing is drawn: what is asked is what would be. */
async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate(() => {
    const g = window.__game;
    g.engine.renderer.render = () => {};
    g.play();
    Object.assign(g.sim.state, { kept: [], animals: [], visits: null });
    g.sim.state.tick += 480 * 30;
    window.__view = () => (g.engine as unknown as { player: View }).player;
    window.__rains = (needs, pack = []) => {
      g.setWeather('rain');
      Object.assign(g.sim.state.player.needs, needs);
      g.sim.state.player.pack = pack;
    };
    window.__frames(3);
  });
  return errors;
}

/** Lets so many seconds pass and tells what shows. */
const after = (page: Page, seconds: number) =>
  page.evaluate((seconds) => {
    window.__frames(Math.round(seconds * 30), 1000 / 30);
    const v = window.__view();
    const { color } = v.figure.mesh.material;
    const el = document.querySelector('[data-need=warmth]')!;
    return {
      wet: v.wet, shiver: v.pose.shiver, bright: (color.r + color.g + color.b) / 3, arms: v.figure.bones[3]!.rotation.z,
      rained: el.classList.contains('rained'), drops: el.querySelectorAll('svg path').length, value: el.getAttribute('aria-valuetext'), word: el.querySelector('span')!.textContent,
      warmth: window.__game.sim.state.player.needs.warmth,
    };
  }, seconds);

test('the rain shows on somebody: wet, then shivering, before it weakens them, and dry again beside a fire', async ({ page }) => {
  const errors = await open(page);
  const dry = await after(page, 1);
  expect(dry).toMatchObject({ wet: 0, shiver: 0, bright: 1, rained: false });
  expect(dry.value).not.toContain('rain');

  await page.evaluate(() => window.__rains({ warmth: 80 }));
  const soon = await after(page, 1);
  // The bar says at once what it is that will take the warmth.
  expect(soon).toMatchObject({ rained: true, word: '' });
  expect(soon.value).toContain('from the rain');
  expect(soon.drops).toBeGreaterThan(dry.drops);
  const wet = await after(page, 19);
  expect(wet.wet).toBe(1);
  expect(wet.bright).toBeLessThan(0.75);
  expect(wet.shiver).toBe(0);
  const cold = await after(page, 18);
  expect(cold.shiver).toBeGreaterThan(0.3);
  expect(cold.arms).toBeGreaterThan(dry.arms + 0.2);
  expect(cold.warmth).toBeGreaterThan(25);
  expect(cold.word).toBe('');

  // It gets better where they can see why.
  await page.evaluate(() => {
    const { sim } = window.__game;
    const p = sim.state.player;
    sim.state.structures.push({ id: 7000, kind: 'campfire', area: p.area, x: Math.floor(p.x) + 2, y: Math.floor(p.y), rot: 0, put: {}, done: true, hp: 40, solid: true, burns: sim.state.tick + 9000, since: sim.state.tick } as never);
    sim.base.refresh();
  });
  const fire = await after(page, 9);
  expect(fire).toMatchObject({ wet: 0, bright: 1, rained: false });
  expect(fire.shiver).toBeLessThan(0.05);
  expect(errors).toEqual([]);
});

test('whoever is weakened by the rain is told that it is the rain, and is not sent to a torch', async ({ page }) => {
  await open(page);
  const said = await page.evaluate(() => {
    window.__rains({ thirst: 100, hunger: 100, warmth: 25.05 });
    document.querySelector('.toasts')!.replaceChildren();
    window.__frames(6);
    return [...document.querySelectorAll('.toast')].map((e) => e.textContent);
  });
  expect(said).toEqual(['Cold and wet: go to a fire']);
  const label = await after(page, 0.1);
  expect(label).toMatchObject({ rained: true, word: 'Cold' });
  expect(label.value).toContain('cold, from the rain');
  // A dry night is said as before.
  const night = await page.evaluate(() => {
    const g = window.__game;
    g.setWeather('clear');
    Object.assign(g.sim.state.player.needs, { warmth: 60 });
    g.sim.state.tick += 320 * 30;
    window.__frames(3);
    document.querySelector('.toasts')!.replaceChildren();
    g.sim.state.player.needs.warmth = 25.05;
    window.__frames(6);
    return [...document.querySelectorAll('.toast')].map((e) => e.textContent);
  });
  expect(night).toEqual(['Cold and slow: light a torch']);
});

test('a coat keeps the water off, and somebody who is loaded in the rain is wet at once', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.__rains({ warmth: 80 }, [{ item: 'hideCoat', n: 1 }]));
  expect(await after(page, 20)).toMatchObject({ wet: 0, shiver: 0, bright: 1, rained: false });
  const loaded = await page.evaluate(() => {
    const g = window.__game;
    g.sim.state.player.pack = [];
    g.engine.setSim(g.sim);
    window.__frames(4);
    return window.__view().wet;
  });
  expect(loaded).toBe(1);
});

test('with "Less shaking" nobody trembles, and how they hold themselves still says it', async ({ page }) => {
  await open(page);
  const sway = (shake: number) =>
    page.evaluate((shake) => {
      const { engine } = window.__game;
      engine.settings.shake = shake;
      window.__rains({ warmth: 5 });
      window.__frames(60, 1000 / 30);
      const at: number[] = [];
      for (let i = 0; i < 40; i++) {
        window.__game.sim.state.player.needs.warmth = 5;
        window.__frames(1, 1000 / 30);
        at.push(window.__view().figure.bones[1]!.rotation.z);
      }
      return { sway: Math.max(...at) - Math.min(...at), arms: window.__view().figure.bones[3]!.rotation.z };
    }, shake);
  const usual = await sway(1);
  expect(usual.sway).toBeGreaterThan(0.05);
  const calm = await sway(0);
  expect(calm.sway).toBe(0);
  expect(calm.arms).toBeCloseTo(usual.arms, 1);
});
