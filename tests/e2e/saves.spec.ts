import { expect, test, type Page } from '@playwright/test';
import { SAVE_VERSION, sumOf, type Saved } from '../../src/sim/save.ts';
import type { SimEvent } from '../../src/sim/types.ts';
import { countGl, holdFrames, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __game: { react(events: Partial<SimEvent>[]): void; saves: { trouble: string | null }; shade: number }; __hidden: boolean };

const NAME = 'still-transmitting';
const paused = (page: Page) => page.getByRole('heading', { name: 'Paused' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const state = (page: Page) => page.evaluate(() => JSON.stringify(window.__game.sim.state));
const tick = (page: Page) => page.evaluate(() => window.__game.sim.state.tick);
const mode = (page: Page) => page.evaluate(() => window.__game.mode);
const frames = (page: Page, n: number, ms?: number) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);

/** Nothing is drawn in these, and the test says when a frame happens. */
async function open(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
}

/** What the phone does with a page that is put away. */
const hide = (page: Page) =>
  page.evaluate(() => {
    window.__hidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  });

/** Starts a game with a wound, a bag, a camp and somebody in the middle of a blow. */
async function start(page: Page): Promise<void> {
  await open(page);
  await button(page, 'Play').tap();
  await page.evaluate(() => {
    const { sim } = window.__game;
    const s = sim.state;
    const p = s.player;
    s.visits = null;
    s.tick = (480 + 286 - 40) * 30;
    const put = (kind: 'shelter' | 'campfire' | 'collector', x: number, y: number, more: object = {}) =>
      s.structures.push({ id: s.nextId++, kind, area: 'test', x, y, rot: 0, put: {}, done: true, hp: 120, solid: true, ...more });
    put('shelter', 21, 33);
    put('campfire', 19, 31, { burns: s.tick + 1800 });
    put('collector', 24, 30, { water: 0, since: s.tick });
    sim.base.refresh();
    Object.assign(p, { x: 20.4, y: 34, prevX: 20.4, prevY: 34, facing: 0, hp: 61, pack: [{ item: 'stoneAxe', n: 1 }, { item: 'wood', n: 5 }] });
    p.needs.hunger = 40;
    Object.assign(s.kept[0]!, { x: 21.5, y: 35.6, prevX: 21.5, prevY: 35.6, mode: 'strike', t: 0.1 });
  });
}

/** Both copies in the database, and the ones that were written at once. */
const copies = (page: Page) =>
  page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const r = indexedDB.open(name, 1);
      r.onsuccess = () => done(r.result);
      r.onerror = () => fail(r.error);
    });
    const store = db.transaction('saves').objectStore('saves');
    const both = await Promise.all([0, 1].map((i) => new Promise<unknown>((done) => (store.get(i).onsuccess = (e) => done((e.target as IDBRequest).result)))));
    db.close();
    return both;
  }, NAME) as Promise<(Saved | undefined)[]>;

const latest = async (page: Page) => (await copies(page)).filter((c) => c !== undefined).sort((a, b) => b.n - a.n)[0];

/** Replaces copies in the database, and takes away the quick ones if there is anything to replace. */
const plant = (page: Page, put: Record<number, unknown>) =>
  page.evaluate(async ([name, put]) => {
    for (const i of [0, 1]) localStorage.removeItem(`${name}/save/${i}`);
    const db = await new Promise<IDBDatabase>((done) => {
      const r = indexedDB.open(name as string, 1);
      r.onsuccess = () => done(r.result);
    });
    const t = db.transaction('saves', 'readwrite');
    for (const [i, o] of Object.entries(put)) t.objectStore('saves').put(o, Number(i));
    await new Promise((done) => (t.oncomplete = done));
    db.close();
  }, [NAME, put] as const);

test('coming back finds the game paused, exactly where it was, and nothing moves until the player says so', async ({ page }) => {
  await start(page);
  await frames(page, 4);
  await hide(page);
  const before = await state(page);
  expect(JSON.parse(before)).toMatchObject({ player: { hp: 61 }, kept: [{ mode: 'strike' }] });

  await page.reload();
  await expect(paused(page)).toBeVisible();
  await expect(page.getByText('Day 2, dusk')).toBeVisible();
  await expect(page.locator('.clock b')).toHaveText('Day 2');
  expect(await state(page)).toBe(before);
  await frames(page, 60);
  expect(await state(page)).toBe(before);

  await button(page, 'Continue').tap();
  await expect(paused(page)).toBeHidden();
  await frames(page, 30);
  expect(await tick(page)).toBeGreaterThan((JSON.parse(before) as { tick: number }).tick + 20);
  // The blow that was on its way comes down.
  expect(await page.evaluate(() => window.__game.sim.state.kept[0]!.mode)).not.toBe('strike');
});

test('a game that was put away and comes back without a reload is paused too', async ({ page }) => {
  await start(page);
  await frames(page, 4);
  await hide(page);
  const before = await state(page);
  await page.evaluate(() => {
    window.__hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await frames(page, 30);
  await expect(paused(page)).toBeVisible();
  expect(await state(page)).toBe(before);
  await button(page, 'Resume').tap();
  await frames(page, 5);
  expect(await mode(page)).toBe('playing');
});

for (const [what, event] of [['put away', 'visibilitychange'], ['closed', 'pagehide']] as const) {
  test(`when the page is ${what}, the game is safe before the browser goes on`, async ({ page }) => {
    await start(page);
    await frames(page, 4);
    const [saved, now] = await page.evaluate(([event, name]) => {
      if (event === 'pagehide') window.dispatchEvent(new Event(event));
      else {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event(event));
      }
      // In the same breath. Whatever comes later may never come.
      return [[0, 1].map((i) => localStorage.getItem(`${name}/save/${i}`) ?? '').join(), JSON.stringify(window.__game.sim.state)];
    }, [event, NAME] as const);
    expect(saved).toContain(now);
  });
}

test('a phone that kills the page without a word costs a minute at most', async ({ page, context }) => {
  await start(page);
  await page.evaluate(() => {
    window.__game.sim.state.kept = [];
    // A second a frame makes no more ticks than the game allows itself, so the minute is counted in time, not in ticks.
    window.__frames(59, 1000);
  });
  const first = await latest(page);
  await frames(page, 2, 1000);
  await expect.poll(async () => (await latest(page))?.n).toBeGreaterThan(first?.n ?? 0);
  const at = await tick(page);
  // Another page sees only what has reached the phone's memory. The first one is told nothing.
  const other = await context.newPage();
  await open(other);
  await expect(paused(other)).toBeVisible();
  expect(at - (await tick(other))).toBeLessThan(30);
});

test('with the latest copy damaged, the one before it is opened, and the player is told', async ({ page }) => {
  await start(page);
  await frames(page, 4);
  await page.evaluate(() => window.__game.pause());
  await expect.poll(async () => (await copies(page)).every(Boolean)).toBe(true);
  await page.reload();
  await expect(paused(page)).toBeVisible();
  const both = await copies(page);
  const [old, last] = (both as Saved[]).sort((a, b) => a.n - b.n);
  const slot = (await copies(page)).findIndex((c) => c!.n === last!.n);
  await plant(page, { [slot]: { ...last, text: last!.text.slice(0, 900) } });
  await page.reload();
  await expect(paused(page)).toBeVisible();
  await expect(page.getByText('The latest copy of your game was damaged')).toBeVisible();
  expect(await state(page)).toBe(old!.text);
  // It goes on from there, and the good copy is not the one that is written over.
  await button(page, 'Continue').tap();
  await expect.poll(async () => (await latest(page))!.n).toBeGreaterThan(last!.n);
  expect((await copies(page)).some((c) => c!.n === old!.n)).toBe(true);

  await hide(page);
  await page.reload();
  await expect(paused(page)).toBeVisible();
  await expect(page.locator('.note')).toHaveCount(0);

  await plant(page, { 0: 'nonsense', 1: { ...last, sum: '0' } });
  await page.reload();
  await expect(page.getByText('Your last game was damaged')).toBeVisible();
  await button(page, 'Play').tap();
  await frames(page, 3);
  expect(await mode(page)).toBe('playing');
});

test('a save from a newer version is left alone', async ({ page }) => {
  await start(page);
  await hide(page);
  await expect.poll(async () => (await latest(page)) !== undefined).toBe(true);
  await page.reload();
  await expect(paused(page)).toBeVisible();
  const head = { ...(await latest(page))!, n: 99, v: SAVE_VERSION + 1 };
  const newer = { ...head, sum: sumOf(head) };
  await plant(page, { 0: newer });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'This is an old version' })).toBeVisible();
  await expect(button(page, 'Reload')).toBeVisible();
  await button(page, 'Play without saving').tap();
  await frames(page, 3);
  expect(await mode(page)).toBe('playing');
  await page.evaluate(() => window.__game.pause());
  await expect(page.locator('.note')).toContainText('newer version');
  await hide(page);
  expect((await copies(page))[0]).toEqual(newer);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'This is an old version' })).toBeVisible();
});

test('without a database the game is kept all the same', async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('no', 'InvalidStateError');
    };
  });
  await start(page);
  await frames(page, 4);
  await page.evaluate(() => window.__game.pause());
  await expect(page.locator('.note')).toHaveCount(0);
  const before = await state(page);
  await page.reload();
  await expect(paused(page)).toBeVisible();
  expect(await state(page)).toBe(before);
});

test('where the browser keeps nothing, the player is told before and can play', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('no', 'SecurityError');
      },
    });
  });
  await open(page);
  await expect(page.locator('.note')).toContainText('does not let the game keep anything');
  await button(page, 'Play').tap();
  await frames(page, 5);
  expect(await mode(page)).toBe('playing');
  await page.evaluate(() => window.__game.pause());
  await expect(page.locator('.note')).toContainText('your game is gone');
});

test('a phone that is full says so during play, and saving goes on once there is room', async ({ page }) => {
  await start(page);
  await expect.poll(async () => (await latest(page)) !== undefined).toBe(true);
  await page.evaluate(() => {
    const full = () => {
      if (!(window as unknown as { __room?: boolean }).__room) throw new DOMException('full', 'QuotaExceededError');
    };
    const { put } = IDBObjectStore.prototype;
    const { setItem } = Storage.prototype;
    IDBObjectStore.prototype.put = function (...a) {
      full();
      return put.apply(this, a);
    };
    Storage.prototype.setItem = function (...a) {
      full();
      return setItem.apply(this, a);
    };
    window.__frames(61, 1000);
  });
  await expect(page.locator('.toast', { hasText: 'No room to save your game' })).toBeVisible();
  await page.evaluate(() => window.__game.pause());
  await expect(page.locator('.note')).toContainText('Your phone is full');
  const n = (await latest(page))!.n;
  await page.evaluate(() => {
    Object.assign(window, { __room: true });
    window.__game.resume();
    window.__frames(61, 1000);
  });
  await expect.poll(async () => (await latest(page))!.n).toBeGreaterThan(n);
  await page.evaluate(() => window.__game.pause());
  await expect(page.locator('.note')).toHaveCount(0);
});

test('two tabs do not play the same game: the one that was left stops, and can take it back', async ({ page, context }) => {
  await start(page);
  await hide(page);
  const other = await context.newPage();
  await open(other);
  await expect(paused(other)).toBeVisible();
  // Only looking does not take it away.
  await expect(paused(page)).toBeVisible();
  await button(other, 'Continue').tap();
  await other.evaluate(() => (window.__game.sim.state.player.hp = 33));
  await frames(other, 10);
  await expect(page.getByRole('heading', { name: 'Playing somewhere else' })).toBeVisible();
  await hide(other);

  await button(page, 'Play here').tap();
  await expect(paused(page)).toBeVisible();
  expect(await page.evaluate(() => window.__game.sim.state.player.hp)).toBe(33);
  await button(page, 'Continue').tap();
  await expect(other.getByRole('heading', { name: 'Playing somewhere else' })).toBeVisible();
});

test('a new game needs a second word, and then takes the place of the old one', async ({ page }) => {
  await start(page);
  await frames(page, 4);
  await page.evaluate(() => window.__game.pause());
  const before = await state(page);
  await button(page, 'New game').tap();
  await expect(page.getByText('Your game is on day 2')).toBeVisible();
  await button(page, 'Keep my game').tap();
  await expect(paused(page)).toBeVisible();
  expect(await state(page)).toBe(before);
  await button(page, 'New game').tap();
  await button(page, 'Start over').tap();
  await frames(page, 5);
  expect(await mode(page)).toBe('playing');
  await expect(page.locator('.clock b')).toHaveText('Day 1');
  await hide(page);
  await page.reload();
  await expect(page.getByText('Day 1, dawn').or(page.getByText('Day 1, daytime'))).toBeVisible();
});

test('a defeat cannot be undone by closing the game', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.kept = [];
    Object.assign(sim.state.player, { hp: 0.001 });
    sim.state.player.needs.thirst = 0;
  });
  await frames(page, 3);
  expect(await page.evaluate(() => window.__game.sim.state.player.defeated)).toBe(true);
  await page.reload();
  await expect(button(page, 'Play')).toBeVisible();
  await expect(paused(page)).toBeHidden();
});

test('sleeping: the picture fades, a page tells about the night, and the game is saved in the morning', async ({ page }) => {
  await start(page);
  await page.evaluate(() => (window.__game.sim.state.kept = []));
  await frames(page, 3);
  const action = page.locator('[data-b="action"]');
  await expect(action).toHaveAttribute('aria-label', 'Sleep');
  await action.tap();
  const dark = () => page.locator('.night').evaluate((e) => Number(getComputedStyle(e).opacity));
  await frames(page, 20);
  expect(await dark()).toBeGreaterThan(0.3);
  // Several ticks to a frame, as on a slow phone. Those that are left over when the player wakes must not run.
  await frames(page, 6, 166);
  expect(await dark()).toBe(1);
  await expect(page.getByRole('heading', { name: 'Day 3' })).toBeVisible();
  await expect(page.locator('.page:not([hidden])')).toContainText('You slept until dawn.');
  await expect(page.locator('.page:not([hidden])')).toContainText('A fire went out. There is fresh water in the collector.');
  // Nothing goes on behind the page, and closing the game now loses nothing.
  const before = await state(page);
  await frames(page, 30);
  expect(await state(page)).toBe(before);
  await expect.poll(async () => (await latest(page))!.text).toBe(before);

  await button(page, 'Get up').tap();
  await frames(page, 5);
  expect(await dark()).toBeLessThan(1);
  await frames(page, 30);
  expect(await dark()).toBe(0);
  expect(await mode(page)).toBe('playing');
  expect(await tick(page)).toBeGreaterThan((JSON.parse(before) as { tick: number }).tick);
});

test('waking to an attack: it is said, and a mark at the edge points at them, also after closing the game', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const s = window.__game.sim.state;
    s.tick = (480 + 400 - 40) * 30;
    s.woken = 2;
    Object.assign(s.kept[0]!, { x: 41, y: 34, prevX: 41, prevY: 34, mode: 'circle', t: 0, until: 5 });
    window.__game.react([{ type: 'woke', by: 'kept', x: 41, y: 34, night: { fires: 0, water: 0, meat: 0, hares: 0 } }]);
  });
  await expect(page.getByRole('heading', { name: 'A noise in the dark' })).toBeVisible();
  await expect(page.locator('.cues i')).toHaveCount(0);
  await button(page, 'Get up').tap();
  await expect(page.locator('.cues i')).toHaveCount(1);
  await hide(page);
  await page.reload();
  await button(page, 'Continue').tap();
  await expect(page.locator('.cues i')).toHaveCount(1);
});

test('every page fits a small phone, with buttons that can be hit and text that can be read', async ({ page }, info) => {
  // The browser under test cannot resize a page that is in full screen.
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'))));
  await start(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 47, right: 47, bottom: 21 } });
  await page.setViewportSize({ width: 740, height: 360 });
  // Each is opened the way that the game does it.
  const pages: Record<string, () => void> = {
    pause: () => window.__game.pause(),
    trouble: () => {
      window.__game.resume();
      window.__game.saves.trouble = 'full';
      window.__game.pause();
    },
    sure: () => document.querySelector<HTMLElement>('[data-act="new"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 })),
    woke: () => window.__game.react([{ type: 'woke', by: 'need', need: 'hunger', x: 0, y: 0, night: { fires: 2, water: 3, meat: 3, hares: 2 } }]),
    attack: () => window.__game.react([{ type: 'woke', by: 'kept', x: 0, y: 0, night: { fires: 2, water: 3, meat: 3, hares: 2 } }]),
    older: () => (window.__game as unknown as { offer(s: unknown, older: true): void }).offer(window.__game.sim.state, true),
    newer: () => (window.__game as unknown as { showNewer(): void }).showNewer(),
    taken: () => {
      const game = window.__game as unknown as { begun: boolean; onTrouble(t: string): void };
      game.begun = true;
      game.onTrouble('taken');
    },
    title: () => (window.__game as unknown as { showTitle(wait: boolean, note: string): void }).showTitle(false, 'Your browser does not answer, so your last game cannot be opened now. Closing the browser and starting it again may help.'),
  };
  for (const [name, show] of Object.entries(pages)) {
    if (name === 'sure') await button(page, 'New game').tap();
    else await page.evaluate(show);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    const problems = await page.evaluate(() => {
      const out: string[] = [];
      const inner = [...document.querySelectorAll<HTMLElement>('.page')].filter((p) => p.checkVisibility()).flatMap((p) => [...p.querySelectorAll<HTMLElement>('h1, h2, p, button')]);
      if (inner.length < 2) out.push('nothing there');
      const rects = inner.map((e) => ({ e, r: e.getBoundingClientRect() }));
      for (const { e, r } of rects) {
        const what = e.textContent!.trim().slice(0, 30);
        if (r.left < 47 || r.right > innerWidth - 47 || r.top < 0 || r.bottom > innerHeight - 21) out.push(`${what} leaves the screen: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
        if (e.matches('button') && (r.width < 48 || r.height < 48)) out.push(`${what} is small`);
        if (parseFloat(getComputedStyle(e).fontSize) < 16) out.push(`${what} is hard to read`);
      }
      rects.forEach((a, i) => {
        for (const b of rects.slice(i + 1)) if (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom) out.push(`${a.e.textContent!.trim()} overlaps ${b.e.textContent!.trim()}`);
      });
      return out;
    });
    expect(problems, name).toEqual([]);
  }
});
