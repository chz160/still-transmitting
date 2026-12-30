import { expect, test, type Page } from '@playwright/test';
import type { Input } from '../../src/sim/types.ts';
import { audit } from '../helpers/audit.ts';
import { countGl, holdFrames, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow;

/** The calls of a 120 Hz screen, by made-up times: no test here says anything about a real frame rate. */
const FAST = 1000 / 120;
const KEY = 'still-transmitting/smooth';

const toggle = (page: Page) => page.getByRole('switch', { name: 'Smoother picture, uses more battery' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** From the pause page to the switch, and back. */
const openPicture = async (page: Page) => {
  await button(page, 'Settings').tap();
  await button(page, 'Picture').tap();
};
const flip = async (page: Page) => {
  await openPicture(page);
  await toggle(page).tap();
  await button(page, 'Back').tap();
};
const frames = (page: Page, n: number, ms = FAST) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);

async function open(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // The same game every time, and fingers that the test makes up.
    crypto.getRandomValues = <T extends ArrayBufferView | null>(a: T) => ((a as unknown as Uint32Array).fill(7), a);
    Element.prototype.setPointerCapture = () => {};
  });
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
}

/** Pictures in the next `n` calls. */
const pictures = (page: Page, n: number, ms = FAST) =>
  page.evaluate(([n, ms]) => {
    const { engine } = window.__game;
    const draw = engine.render;
    let made = 0;
    engine.render = (...a) => {
      made++;
      draw.apply(engine, a);
    };
    window.__frames(n!, ms);
    engine.render = draw;
    return made;
  }, [n, ms]);

test('a fast screen gets every second picture, until the player asks for all of them', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await frames(page, 30);
  expect(await pictures(page, 60)).toBe(30);
  // On a 60 Hz screen none is left out.
  await frames(page, 30, 16.7);
  expect(await pictures(page, 60, 16.7)).toBe(60);

  await button(page, 'Pause').tap();
  await openPicture(page);
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'false');
  await toggle(page).tap();
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'true');
  await button(page, 'Back').tap();
  await button(page, 'Resume').tap();
  await frames(page, 30);
  expect(await pictures(page, 60)).toBe(60);

  // It belongs to the phone, not to the game.
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('true');
  expect(await page.evaluate(() => JSON.stringify(window.__game.sim.state))).not.toMatch(/smooth|capped/i);
  await page.reload();
  await openPicture(page);
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'true');
  await button(page, 'Back').tap();
  await button(page, 'Continue').tap();
  await frames(page, 30);
  expect(await pictures(page, 60)).toBe(60);
  await button(page, 'Pause').tap();
  await flip(page);
  await page.reload();
  await openPicture(page);
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'false');
  await button(page, 'Back').tap();
  await button(page, 'Continue').tap();
  await frames(page, 30);
  expect(await pictures(page, 60)).toBe(30);
});

test('something odd in its place in the storage means that the cap is on, and storage that is switched off does no harm', async ({ page }) => {
  await page.addInitScript((k) => localStorage.setItem(k, '{"a":'), KEY);
  await open(page);
  await button(page, 'Play').tap();
  await frames(page, 30);
  expect(await pictures(page, 60)).toBe(30);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await button(page, 'Pause').tap();
  await flip(page);
  await button(page, 'Resume').tap();
  await frames(page, 30);
  expect(await pictures(page, 60)).toBe(60);
});

test('ten seconds with a thumb on the stick and taps on the buttons come out the same, with the cap and without', async ({ page }) => {
  const play = () => {
    return page.evaluate((ms) => {
      const { sim } = window.__game;
      const from = sim.state.tick;
      const finger = (el: string, type: string, id: number, x = 0, y = 0) =>
        document.querySelector(el)!.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }));
      let made = 0;
      const { engine } = window.__game;
      const draw = engine.render;
      engine.render = (...a) => (made++, draw.apply(engine, a));
      // Ten seconds and one picture. What the fingers do comes well between two ticks, which both rounds have at the same times.
      for (let i = 0; i < 1202; i++) {
        if (i === 41) finger('.stick-zone', 'pointerdown', 1, 150, 250);
        if (i % 120 === 41) finger('.stick-zone', 'pointermove', 1, 150 + 60 * Math.cos(i), 250 + 60 * Math.sin(i));
        if (i % 200 === 101) {
          finger('.btn.dodge', 'pointerdown', 2);
          finger('.btn.dodge', 'pointerup', 2);
        }
        if (i % 300 === 161) finger('[data-b=action]', 'pointerdown', 3);
        if (i % 300 === 221) finger('[data-b=action]', 'pointerup', 3);
        window.__frames(1, ms);
      }
      engine.render = draw;
      const p = sim.state.player;
      return { ticks: sim.state.tick - from, made, x: p.x, y: p.y, state: JSON.stringify(sim.state) };
    }, FAST);
  };
  await open(page);
  await button(page, 'Play').tap();
  const start = await page.evaluate(() => ({ ...window.__game.sim.state.player }));
  const capped = await play();
  // The same game from the start.
  await button(page, 'Pause').tap();
  await flip(page);
  await button(page, 'New game').tap();
  await button(page, 'Start over').tap();
  const all = await play();
  expect(all.made).toBe(1202);
  expect(capped.made).toBeLessThan(620);
  expect(capped.ticks).toBe(300);
  expect(Math.hypot(capped.x - start.x, capped.y - start.y)).toBeGreaterThan(2);
  expect({ ...capped, made: 0 }).toEqual({ ...all, made: 0 });
});

test('a tap shorter than a refresh counts once, whichever call it falls before', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  const seen = await page.evaluate((ms) => {
    const { sim } = window.__game;
    const inputs: Input[] = [];
    const step = sim.step.bind(sim);
    sim.step = (input) => {
      inputs.push(input);
      step(input);
    };
    window.__frames(40, ms);
    const taps: number[] = [];
    for (let i = 0; i < 16; i++) {
      inputs.length = 0;
      const b = document.querySelector('.btn.dodge')!;
      for (const type of ['pointerdown', 'pointerup']) b.dispatchEvent(new PointerEvent(type, { pointerId: 5, button: 0, bubbles: true, cancelable: true }));
      // An odd number, so that every other tap comes before a call without a picture.
      window.__frames(9, ms);
      taps.push(inputs.filter((o) => o.dodge).length);
    }
    return taps;
  }, FAST);
  expect(seen).toEqual(Array(16).fill(1));
});

test('a call without a picture does next to nothing', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await frames(page, 60);
  const cost = await page.evaluate((ms) => {
    const { engine, sim } = window.__game;
    const out = { skipped: 0, drawn: 0, skippedMs: 0, drawnMs: 0, gl: 0, steps: 0, changes: 0 };
    let made = false;
    let steps = 0;
    const draw = engine.render.bind(engine);
    const step = sim.step.bind(sim);
    engine.render = (...a) => {
      made = true;
      draw(...a);
    };
    sim.step = (i) => {
      steps++;
      step(i);
    };
    const page = new MutationObserver(() => {});
    page.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    for (let i = 0; i < 600; i++) {
      made = false;
      steps = 0;
      page.takeRecords();
      const gl = window.__gl.calls;
      const t = performance.now();
      window.__frames(1, ms);
      const took = performance.now() - t;
      if (made) {
        out.drawn++;
        out.drawnMs += took;
        continue;
      }
      out.skipped++;
      out.skippedMs += took;
      out.gl += window.__gl.calls - gl;
      out.steps += steps;
      out.changes += page.takeRecords().length;
    }
    return out;
  }, FAST);
  console.log(`skipped: ${((cost.skippedMs / cost.skipped) * 1000).toFixed(1)} µs each, drawn (without the drawing itself): ${(cost.drawnMs / cost.drawn).toFixed(2)} ms each`);
  expect(cost).toMatchObject({ skipped: 300, drawn: 300, gl: 0, steps: 0, changes: 0 });
  // Against each other, so that the speed of the machine does not matter.
  expect(cost.skippedMs).toBeLessThan(cost.drawnMs * 0.05);
});

test('in a call without a picture nothing of the game is asked to do anything', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  // Only then does everything that belongs to the sound have something to do.
  await expect.poll(() => page.evaluate(() => (window.__game as unknown as { sound: { ctx: AudioContext | null } }).sound.ctx?.state)).toBe('running');
  await frames(page, 60);
  const seen = await page.evaluate((ms) => {
    const game = window.__game as unknown as Record<string, object>;
    const called = new Set<string>();
    // The sound has parts of its own, down to the browser's audio.
    const { mixer, bank, ctx } = game.sound as Record<string, object>;
    // Every method of the game and of each of its parts. The pace itself is what has to be asked.
    const parts: [string, object][] = [['game', game], ...Object.entries({ ...game, mixer, bank, ctx }).filter((e): e is [string, object] => e[0] !== 'pace' && typeof e[1] === 'object' && e[1] !== null && !(e[1] instanceof Node))];
    let watched = 0;
    // What is no method but a function that lies in a part, such as those that the music hands its notes to. The frame itself is what the screen calls.
    for (const [name, part] of parts) {
      for (const [key, value] of Object.entries(part) as [string, unknown][]) {
        if (typeof value !== 'function' || `${name}.${key}` === 'game.frame') continue;
        watched++;
        (part as Record<string, unknown>)[key] = (...a: unknown[]) => (called.add(`${name}.${key}`), (value as (...a: unknown[]) => unknown).apply(part, a));
      }
    }
    for (const [name, part] of parts) {
      for (let of = Object.getPrototypeOf(part) as object; of && ![Object, Array, Map, Set].some((c) => c.prototype === of); of = Object.getPrototypeOf(of) as object) {
        for (const [key, { value }] of Object.entries(Object.getOwnPropertyDescriptors(of))) {
          if (key === 'constructor' || typeof value !== 'function' || Object.hasOwn(part, key)) continue;
          watched++;
          Object.defineProperty(part, key, { configurable: true, writable: true, value: (...a: unknown[]) => (called.add(`${name}.${key}`), (value as (...a: unknown[]) => unknown).apply(part, a)) });
        }
      }
    }
    const out = { watched, drawn: 0, skipped: 0, inDrawn: [] as string[], inSkipped: [] as string[] };
    const all = { drawn: new Set<string>(), skipped: new Set<string>() };
    for (let i = 0; i < 60; i++) {
      called.clear();
      window.__frames(1, ms);
      const kind = called.has('engine.render') ? 'drawn' : 'skipped';
      out[kind]++;
      for (const c of called) all[kind].add(c);
    }
    out.inDrawn = [...all.drawn];
    out.inSkipped = [...all.skipped];
    return out;
  }, FAST);
  expect(seen).toMatchObject({ drawn: 30, skipped: 30, inSkipped: [] });
  // The watch works.
  expect(seen.inDrawn).toEqual(expect.arrayContaining(['engine.render', 'hud.update', 'sim.step', 'game.measure']));
  expect(seen.inDrawn).toEqual(expect.arrayContaining(['game.listen', 'sound.step', 'mixer.step', 'scape.step', 'score.step', 'signs.step', 'omens.step', 'animalSigns.step']));
});

test('the readout tells the pictures that were drawn from what the screen asked for, and whether the cap is on', async ({ page }) => {
  await open(page);
  await button(page, 'Play').tap();
  await frames(page, 20);
  await button(page, 'Pause').tap();
  await button(page, 'Performance readout').tap();
  await button(page, 'Resume').tap();
  await frames(page, 200);
  const readout = page.locator('.readout');
  await expect(readout).toHaveText(/^60 fps {2}16\.7 ms[^]*\ncap 60, screen asks 120\n/);
  await button(page, 'Pause').tap();
  await flip(page);
  await expect(readout).toHaveText(/\ncap off, screen asks 120\n/);
  await button(page, 'Resume').tap();
  await frames(page, 200);
  await expect(readout).toHaveText(/^120 fps {2}8\.3 ms[^]*\ncap off, screen asks 120\n/);
});

test('the quality climbs at 90 Hz as it does elsewhere, although the cap leaves only 45 pictures a second', async ({ page }) => {
  await page.addInitScript(() => (performance.now = () => 0));
  await open(page);
  await button(page, 'Play').tap();
  await frames(page, 30, 1000 / 90);
  expect(await pictures(page, 90, 1000 / 90)).toBe(45);
  await frames(page, 1100, 1000 / 90);
  expect(await page.evaluate(() => [window.__game.engine.level.name, window.__game.engine.quality.aim])).toEqual(['high', 60]);
});

test('the quality stays where it is when the screen goes from 144 to 72 Hz', async ({ page }) => {
  await page.addInitScript(() => (performance.now = () => 0));
  await open(page);
  await button(page, 'Play').tap();
  const state = () => page.evaluate(() => [window.__game.engine.level.name, window.__game.engine.quality.aim]);
  await frames(page, 1400, 1000 / 144);
  expect(await state()).toEqual(['high', 60]);
  // Seven seconds: a slow phone would be down at the lowest by then.
  await frames(page, 500, 1000 / 72);
  expect(await state()).toEqual(['high', 60]);
  expect(await pictures(page, 72, 1000 / 72)).toBe(36);
});

for (const [width, height] of [[740, 360], [667, 375], [568, 260]] as const) {
  test(`the setting can be hit with a thumb at ${width}x${height}, with a note and without`, async ({ page }, info) => {
    await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'))));
    await open(page);
    await page.setViewportSize({ width, height });
    await button(page, 'Play').tap();
    await button(page, 'Pause').tap();
    for (const lefty of [false, true]) {
      for (const note of ['', 'full']) {
        await page.evaluate(([lefty, note]) => {
          const g = window.__game as unknown as { hud: { root: HTMLElement }; saves: { trouble: string | null }; resume(): void; pause(): void };
          g.hud.root.classList.toggle('lefty', !!lefty);
          g.resume();
          g.saves.trouble = (note as string) || null;
          g.pause();
        }, [lefty, note]);
        await expect(page.locator('.note')).toHaveCount(note ? 1 : 0);
        expect(await audit(page, { needs: ['h2', 'button'] })).toEqual([]);
        await openPicture(page);
        const box = (await toggle(page).boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
        expect(await audit(page, { needs: ['.switch', 'button'] })).toEqual([]);
        const before = await toggle(page).getAttribute('aria-checked');
        // Near the ends too, where a thumb lands.
        await page.touchscreen.tap(box.x + (lefty ? 14 : box.width - 14), box.y + box.height / 2);
        await expect(toggle(page)).not.toHaveAttribute('aria-checked', before!);
        await page.screenshot({ path: info.outputPath(`${lefty ? 'left' : 'right'}${note && '-note'}.png`) });
      }
    }
  });
}
