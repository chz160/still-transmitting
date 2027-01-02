import { expect, test, type Page } from '@playwright/test';
import { SAVE_VERSION, sumOf, type Saved } from '../../src/sim/save.ts';
import type { SimEvent } from '../../src/sim/types.ts';
import { DAMAGED, NOT_SAVED } from '../../src/ui/pages.ts';
import { audit } from '../helpers/audit.ts';
import { countGl, gameThere, holdFrames, holdMessages, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & { __game: { react(events: Partial<SimEvent>[]): void; saves: { trouble: string | null }; shade: number }; __hidden: boolean };

/** Games on the small map have a place of their own. */
const NAME = 'still-transmitting/test';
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

/** What the phone does with a page that is put away, and one that comes back. */
const hide = (page: Page, hidden = true) =>
  page.evaluate((hidden) => {
    window.__hidden = hidden;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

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

/** From here on the phone has no room, until `__room` is set. */
const fill = (page: Page) =>
  page.evaluate(() => {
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
  });

const trouble = (page: Page) => page.evaluate(() => window.__game.saves.trouble);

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
  await hide(page, false);
  await frames(page, 30);
  await expect(paused(page)).toBeVisible();
  expect(await state(page)).toBe(before);
  await button(page, 'Resume').tap();
  await frames(page, 5);
  expect(await mode(page)).toBe('playing');
});

for (const [what, event] of [['put away', 'visibilitychange'], ['closed', 'pagehide'], ['left for another window', 'blur']] as const) {
  test(`when the page is ${what}, the game is safe before the browser goes on`, async ({ page }) => {
    await start(page);
    await frames(page, 4);
    const [saved, now] = await page.evaluate(([event, name]) => {
      if (event !== 'visibilitychange') window.dispatchEvent(new Event(event));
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
  // Nor does it keep how hard the tests want it, and that they go past the opening.
  await page.locator('[data-act="normal"]').tap();
  await button(page, 'Skip').tap();
  await frames(page, 5);
  expect(await mode(page)).toBe('playing');
  await page.evaluate(() => window.__game.pause());
  await expect(page.locator('.note')).toContainText('your game is gone');
});

test('a phone that is full says so during play, and saving goes on once there is room', async ({ page }) => {
  await start(page);
  await expect.poll(async () => (await latest(page)) !== undefined).toBe(true);
  await fill(page);
  await frames(page, 61, 1000);
  await expect.poll(() => trouble(page)).toBe('full');
  const held = await holdMessages(page);
  await frames(page, 1);
  await expect(page.locator('.toast', { hasText: 'No room to save your game' })).toBeVisible();
  // The message goes by. A small sign stays for as long as it is true.
  await held.evaluate((e) => (e as Element).remove());
  const sign = page.locator('.unsaved');
  await expect(sign).toHaveText('Not saved');
  await expect(page.locator('.toast')).toHaveCount(0);
  await frames(page, 200, 1000);
  await expect(sign).toBeVisible();
  await page.evaluate(() => window.__game.pause());
  await expect(page.locator('.note')).toContainText('Your phone is full');
  const n = (await latest(page))!.n;
  await page.evaluate(() => {
    Object.assign(window, { __room: true });
    window.__game.resume();
    window.__frames(61, 1000);
  });
  await expect.poll(async () => (await latest(page))!.n).toBeGreaterThan(n);
  await frames(page, 1);
  await expect(sign).toBeHidden();
  await page.evaluate(() => window.__game.pause());
  await expect(page.locator('.note')).toHaveCount(0);
});

for (const [width, height, inset] of [[740, 360, 0], [740, 360, 47], [915, 412, 0]] as const) {
  test(`the sign that nothing is saved is clear of everything at ${width}x${height}${inset ? ' with a notch' : ''}, for either hand, with every need low`, async ({ page }, info) => {
    await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'))));
    await start(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: inset, right: inset, bottom: inset ? 21 : 0 } });
    await page.setViewportSize({ width, height });
    await page.evaluate(() => {
      const { sim, saves } = window.__game;
      sim.state.kept = [];
      Object.assign(sim.state.player.needs, { hunger: 9, thirst: 8, warmth: 7 });
      sim.state.player.pack.push({ item: 'berries', n: 3 });
      window.__frames(3);
      saves.trouble = 'full';
      window.__frames(1);
    });
    await expect(page.locator('.unsaved')).toBeVisible();
    for (const lefty of [false, true]) {
      for (const wide of [false, true]) {
        await page.evaluate(([lefty, wide]) => {
          window.__game.hud.root.classList.toggle('lefty', lefty);
          document.body.style.cssText = wide ? 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' : '';
        }, [lefty, wide] as const);
        await page.screenshot({ path: info.outputPath(`unsaved${lefty ? '-left' : ''}${wide ? '-wide' : ''}.png`) });
        const wrong = await page.evaluate((inset) => {
          const sign = document.querySelector('.unsaved')!;
          const r = sign.getBoundingClientRect();
          const out = parseFloat(getComputedStyle(sign).fontSize) < 16 ? ['too small to read'] : [];
          if (r.left < inset || r.right > innerWidth - inset) out.push('leaves the screen');
          for (const o of document.querySelectorAll<HTMLElement>('.hud .btn, .vitals, .vitals *, .toast, .stick.hint')) {
            const b = o.getBoundingClientRect();
            if (o.checkVisibility() && b.width && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom) out.push(`covers ${o.className} ${o.getAttribute('aria-label') ?? ''}`);
          }
          return out;
        }, inset);
        expect(wrong, `${lefty ? 'left' : 'right'}-handed${wide ? ', wide font' : ''}`).toEqual([]);
        // The marks go out of its way, those that are there before it as well.
        const under = await page.evaluate(() => {
          const { hud } = window.__game;
          const found: string[] = [];
          for (let i = 0; i < 96; i++) {
            const turn = (i / 48) * Math.PI * 2;
            hud.showUnsaved(i < 48);
            hud.cue(Math.cos(turn), Math.sin(turn), 'threat');
            hud.showUnsaved(true);
            hud.marks.update();
            const mark = document.querySelector<HTMLElement>('.cues i:last-child')!;
            const layer = mark.parentElement!.getBoundingClientRect();
            const [x, y, r] = [layer.left + Number.parseFloat(mark.style.left), layer.top + Number.parseFloat(mark.style.top), mark.offsetWidth / 2];
            const b = document.querySelector('.unsaved')!.getBoundingClientRect();
            if (x + r > b.left && x - r < b.right && y + r > b.top && y - r < b.bottom) found.push(`${(i % 48) * 7.5} degrees`);
          }
          return found;
        });
        expect(under, `marks, ${lefty ? 'left' : 'right'}-handed${wide ? ', wide font' : ''}`).toEqual([]);
      }
    }
  });
}

test('a first save that fails as the page is put away is said when the player comes back, and taken back once there is room', async ({ page }) => {
  await start(page);
  await expect.poll(async () => (await latest(page)) !== undefined).toBe(true);
  await frames(page, 3);
  await fill(page);
  await hide(page);
  await expect.poll(() => trouble(page)).toBe('full');
  await hide(page, false);
  await frames(page, 1);
  await expect(paused(page)).toBeVisible();
  await expect(page.locator('.note')).toContainText('Your phone is full');

  // Room is made while the game waits. The next save is the one for the next pause, and its page must not still say otherwise.
  await button(page, 'Resume').tap();
  await frames(page, 3);
  await page.evaluate(() => {
    Object.assign(window, { __room: true });
    window.__game.pause();
  });
  await expect.poll(() => trouble(page)).toBeNull();
  await frames(page, 1);
  await expect(page.locator('.note')).toHaveCount(0);
});

test('a first save that fails after the pause page was left at once is said in play', async ({ page }) => {
  await start(page);
  await expect.poll(async () => (await latest(page)) !== undefined).toBe(true);
  await frames(page, 3);
  await fill(page);
  // All in one go, so that the answer comes after the game has gone on.
  await page.evaluate(() => {
    window.__game.pause();
    window.__game.resume();
  });
  await expect.poll(() => trouble(page)).toBe('full');
  await holdMessages(page);
  await frames(page, 1);
  await expect(page.locator('.toast', { hasText: 'No room to save your game' })).toBeVisible();
});

test('a first save that fails after sleep is said on the page of the new day', async ({ page }) => {
  await start(page);
  await page.evaluate(() => (window.__game.sim.state.kept = []));
  await frames(page, 3);
  await expect.poll(async () => (await latest(page)) !== undefined).toBe(true);
  await fill(page);
  await page.locator('[data-b="action"]').tap();
  await frames(page, 45);
  await expect(page.getByRole('heading', { name: 'Day 3' })).toBeVisible();
  await expect.poll(() => trouble(page)).toBe('full');
  await frames(page, 1);
  await expect(page.locator('.note')).toContainText('No room to save your game');
  await expect(button(page, 'Get up')).toBeVisible();
});

test('a database that runs out of room by itself is noticed', async ({ page, baseURL }) => {
  // The browser's own limit: the write is taken, and then undone. It only heeds a limit that is there before the database is.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(baseURL!).origin, quotaSize: 1 });
  await page.addInitScript(() => {
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = function (key, value) {
      // Not about room, so that only the database can be the one to say so.
      if (key.includes('/save/')) throw new DOMException('no', 'SecurityError');
      setItem.call(this, key, value);
    };
  });
  await open(page);
  await button(page, 'Play').tap();
  await expect.poll(() => trouble(page), { timeout: 20_000 }).not.toBeNull();
  expect(await trouble(page)).toBe('full');
});

test.describe('a database that fails when the game is opened', () => {
  /** No attempt to open it works before `mend`. */
  const failing = (page: Page) =>
    page.addInitScript(() => {
      const { open } = IDBFactory.prototype;
      IDBFactory.prototype.open = function (...a) {
        if (!sessionStorage.getItem('mended')) throw new DOMException('Connection to Indexed Database server lost', 'UnknownError');
        return open.apply(this, a);
      };
    });
  const mend = (page: Page) => page.evaluate(() => sessionStorage.setItem('mended', 'yes'));

  /** A game that only the database has the latest of. With `older`, localStorage has one from day 2. */
  async function leave(page: Page, older: boolean): Promise<number> {
    await start(page);
    await frames(page, 3);
    if (older) {
      await hide(page);
      await hide(page, false);
      await button(page, 'Resume').tap();
    }
    await page.evaluate(() => {
      window.__game.sim.state.kept = [];
      window.__game.sim.state.tick += 480 * 30;
      window.__game.pause();
    });
    const at = await tick(page);
    await expect.poll(async () => (JSON.parse((await latest(page))?.text ?? '{}') as { tick?: number }).tick).toBe(at);
    return at;
  }

  test('says so and does not start over by itself. One more try finds the game', async ({ page, context }) => {
    const at = await leave(page, false);
    const other = await context.newPage();
    await failing(other);
    await open(other);
    await expect(other.getByRole('heading', { name: 'Your game does not open' })).toBeVisible();
    await expect(button(other, 'Play')).toHaveCount(0);
    await button(other, 'New game').tap();
    await expect(other.getByText('Your last game is probably still there')).toBeVisible();
    await button(other, 'Keep my game').tap();
    await button(other, 'Try again').tap();
    await expect(other.getByRole('heading', { name: 'Your game does not open' })).toBeVisible();
    await mend(other);
    await button(other, 'Try again').tap();
    await expect(paused(other)).toBeVisible();
    expect(await tick(other)).toBe(at);
  });

  test('a new game after a second word stays the one that is played, also once the database works again', async ({ page, context }) => {
    await leave(page, false);
    const other = await context.newPage();
    await failing(other);
    await open(other);
    await button(other, 'New game').tap();
    await button(other, 'Start over').tap();
    await frames(other, 10);
    await mend(other);
    await other.evaluate(() => window.__game.pause());
    const now = await state(other);
    await expect.poll(async () => (await latest(other))!.text).toBe(now);
    await frames(other, 1);
    await expect(paused(other)).toBeVisible();
    await expect(other.locator('.note')).toHaveCount(0);
    await other.reload();
    await expect(paused(other)).toBeVisible();
    expect(await state(other)).toBe(now);
  });

  test('offers an older copy as what it is', async ({ page, context }) => {
    await leave(page, true);
    const other = await context.newPage();
    await failing(other);
    await open(other);
    await expect(other.getByText('There is an older copy, from day 2, dusk')).toBeVisible();
    await button(other, 'Play the older one').tap();
    await expect(paused(other)).toBeVisible();
    await expect(other.getByText('Day 2, dusk')).toBeVisible();
    // That game stands elsewhere, and what is seen there is built first.
    await gameThere(other);
    // Playing on from it lasts, also once the database works.
    await button(other, 'Continue').tap();
    await frames(other, 3);
    await mend(other);
    await other.evaluate(() => window.__game.pause());
    const now = await state(other);
    await expect.poll(async () => (await latest(other))!.text).toBe(now);
    await expect(paused(other)).toBeVisible();
  });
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
  await gameThere(page);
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

test('the last defeat cannot be undone by closing the game', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.kept = [];
    Object.assign(sim.state.player, { hp: 0.001, captured: true });
    sim.state.player.needs.thirst = 0;
  });
  await frames(page, 3);
  expect(await page.evaluate(() => window.__game.sim.state.player.defeated)).toBe(true);
  // Neither does it leave out the page that tells of it, however often.
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(button(page, 'Next survivor')).toBeVisible();
    await expect(page.getByText('Died of thirst.')).toBeVisible();
    await expect(paused(page)).toBeHidden();
    await expect(button(page, 'Play')).toBeHidden();
  }
});

test('a damaged game is not passed over in silence because the one before it had ended', async ({ page }) => {
  await start(page);
  await frames(page, 3);
  await page.evaluate(() => window.__game.pause());
  await expect.poll(async () => (await copies(page)).every(Boolean)).toBe(true);
  const [old, last] = ((await copies(page)) as Saved[]).sort((a, b) => a.n - b.n) as [Saved, Saved];
  const ended = JSON.parse(old.text) as { player: { defeated: boolean; captured: boolean } };
  Object.assign(ended.player, { defeated: true, captured: true });
  const over = { ...old, text: JSON.stringify(ended) };
  await plant(page, { 0: { ...over, sum: sumOf(over) }, 1: { ...last, sum: '0' } });
  await page.reload();
  await expect(page.getByText('This is the one before it, so the last minutes may be missing.')).toBeVisible();
  await expect(button(page, 'Next survivor')).toBeVisible();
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

test('no sleep while raiders are on their way back: the button and a message say why, and both let go when the raid is over', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const s = window.__game.sim.state;
    s.kept = [];
    // A tick, so that the evening has begun before the raid is set up.
    window.__frames(3);
    s.attention.raid = { since: s.tick, at: s.tick + 600, from: 0, group: 0, over: false, left: ['breaker', 'watcher'] };
    window.__frames(3);
  });
  const action = page.locator('[data-b="action"]');
  await expect(action).toHaveAttribute('aria-label', 'Sleep: they are on their way back');
  await expect(action).toHaveClass(/off/);
  await holdMessages(page);
  await action.tap();
  await frames(page, 3);
  await expect(page.locator('.toasts')).toContainText('They are on their way back');
  // As long as lying down would take.
  await frames(page, 45);
  expect(await page.evaluate(() => window.__game.sim.state.player.act)).toBeNull();
  expect(await mode(page)).toBe('playing');
  await page.evaluate(() => (window.__game.sim.state.attention.raid!.over = true));
  await frames(page, 3);
  await expect(action).toHaveAttribute('aria-label', 'Sleep');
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
  // It stays until they may charge, also if one of them is heard from there in the meantime.
  const marks = await page.evaluate(() => {
    const { hud } = window.__game;
    const all = () => [...document.querySelectorAll<HTMLElement>('.cues i')].map((el) => ({ look: el.dataset.look, ms: Number.parseFloat(el.style.getPropertyValue('--ms')) }));
    const first = all();
    hud.cue(1, 0, 'threat', first[0]!.ms);
    hud.cue(1, 0, 'threat');
    return { first, then: all().at(-1)! };
  });
  expect(marks.first).toEqual([{ look: 'threat', ms: 4000 }]);
  expect(marks.then.look).toBe('threat');
  expect(marks.then.ms).toBeGreaterThan(3000);
  await hide(page);
  await page.reload();
  await button(page, 'Continue').tap();
  await expect(page.locator('.cues i')).toHaveCount(1);
});

/** With a storage box in reach. */
async function withBox(page: Page): Promise<void> {
  await start(page);
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.kept = [];
    sim.state.structures = [{ id: sim.state.nextId++, kind: 'storage', area: 'test', x: 21, y: 33, rot: 0, put: {}, done: true, hp: 60, solid: true, box: [{ item: 'rope', n: 2 }] }];
    sim.base.refresh();
    window.__frames(3);
  });
  await page.locator('[data-b=action]').tap();
  await frames(page, 15);
  await expect(page.locator('.menu.chest')).toBeVisible();
}

test('what was moved in a box is safe when the box is closed, when the page goes away, and after a minute', async ({ page }) => {
  await withBox(page);
  const moved = () => state(page).then((s) => JSON.parse(s) as { player: { pack: unknown }; structures: unknown });
  const saved = async () => {
    const { player, structures } = JSON.parse((await latest(page))!.text) as Awaited<ReturnType<typeof moved>>;
    return { pack: player.pack, structures };
  };
  const now = async () => {
    const { player, structures } = await moved();
    return { pack: player.pack, structures };
  };
  await page.locator('[data-side=bag] [data-item=wood]').tap();
  const first = await now();
  expect(JSON.stringify(first.structures)).toContain('"wood"');
  await page.locator('.menu [data-do=close]').tap();
  await expect.poll(saved).toEqual(first);

  await page.locator('[data-b=action]').tap();
  await frames(page, 15);
  await page.locator('[data-side=box] [data-item=rope]').tap();
  const second = await now();
  await frames(page, 62, 1000);
  await expect(page.locator('.menu.chest')).toBeVisible();
  await expect.poll(saved).toEqual(second);

  // The minute above took no real time, and where the rope was a tap counts again only after a moment.
  await page.waitForTimeout(400);
  await page.locator('[data-side=box] [data-item=wood]').tap();
  await hide(page);
  const before = await state(page);
  expect(before).toContain('"box":[]');
  await page.reload();
  await expect(paused(page)).toBeVisible();
  await expect(page.locator('.menu')).toHaveCount(0);
  expect(await state(page)).toBe(before);
});

test('a quick double tap in a box moves one stack, and the next one goes with a tap a moment later', async ({ page }) => {
  await withBox(page);
  /** Taps one place so many times, so many ms apart. Returns how many stacks are still on that side. */
  let later = 0;
  const tap = (side: 'bag' | 'box', times: number, apart: number) => page.evaluate(({ side, times, apart, later }) => {
    let now = performance.now() + later;
    const { sim } = window.__game;
    const box = sim.state.structures[0]!.box!;
    const [from, to] = side === 'box' ? [box, sim.state.player.pack] : [sim.state.player.pack, box];
    const items = ['wood', 'stone', 'fibre', 'berries'] as const;
    from.splice(0, 99, ...items.map((item) => ({ item, n: 2 }) as never));
    to.length = 0;
    (window.__game as unknown as { box: { update(): void } }).box.update();
    for (let i = 0; i < times; i++) {
      const b = document.querySelector(`[data-side=${side}] [data-tile="0"]`)!;
      const r = b.getBoundingClientRect();
      const at = { bubbles: true, pointerId: 1, button: 0, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
      // A finger that a test makes up cannot be captured.
      (b as HTMLElement).setPointerCapture = () => {};
      // Only the time of the finger counts. All of them are dealt with in one go here, as on a page that hangs.
      for (const type of ['pointerdown', 'pointerup']) b.dispatchEvent(Object.defineProperty(new PointerEvent(type, at), 'timeStamp', { value: now }));
      now += apart;
    }
    return from.length;
  }, { side, times, apart, later: (later += 10_000) });
  for (const side of ['box', 'bag'] as const) {
    expect(await tap(side, 2, 150), side).toBe(3);
    expect(await tap(side, 2, 500), side).toBe(2);
  }
});

test('a shelter from the bag: marked out, built with the button, and slept in the same evening', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.kept = [];
    sim.state.structures = [];
    // Level ground with nothing on it.
    for (const n of sim.area.nodes) if (Math.hypot(n.x - 21, n.y - 33) < 8) sim.nodeChange('test', n.tile).back = 1e9;
    sim.base.refresh();
    sim.state.player.pack = [{ item: 'wood', n: 30 }, { item: 'leaves', n: 30 }, { item: 'fibre', n: 30 }, { item: 'rope', n: 5 }];
    window.__frames(3);
  });
  await page.locator('[data-b=bag]').tap();
  await page.locator('[data-tab=build]').tap();
  await page.locator('[data-plan=shelter]').tap();
  await frames(page, 25);
  await page.locator('[data-b=place]').tap();
  await frames(page, 25);
  const action = page.locator('[data-b=action]');
  await expect(action).toHaveAttribute('aria-label', /^Build/);
  const box = (await action.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.evaluate(() => {
    const { sim } = window.__game;
    for (let i = 0; i < 900 && !sim.state.structures[0]!.done; i++) window.__frames(1);
  });
  // The thumb that has built it does not lie down in it.
  await frames(page, 60);
  expect(await mode(page)).toBe('playing');
  expect(await page.evaluate(() => window.__game.sim.state.structures.map((s) => [s.kind, s.done]))).toEqual([['shelter', true]]);
  await page.mouse.up();
  await frames(page, 3);
  await expect(action).toHaveAttribute('aria-label', 'Sleep');
  await action.tap();
  await frames(page, 60);
  await expect(page.getByRole('heading', { name: 'Day 3' })).toBeVisible();
  const before = await state(page);
  await page.reload();
  await expect(paused(page)).toBeVisible();
  expect(await state(page)).toBe(before);
});

test('a new game starts with nothing in hand to place', async ({ page }) => {
  await start(page);
  await page.evaluate(() => (window.__game.sim.state.kept = []));
  await page.locator('[data-b=bag]').tap();
  await page.locator('[data-tab=build]').tap();
  await page.locator('[data-plan=wall]').tap();
  await frames(page, 25);
  await expect(page.locator('[data-b=place]')).toBeVisible();
  await page.evaluate(() => window.__game.pause());
  await button(page, 'New game').tap();
  await button(page, 'Start over').tap();
  await frames(page, 25);
  expect(await mode(page)).toBe('playing');
  await expect(page.locator('[data-b=place]')).toBeHidden();
  await expect(page.locator('.tag')).toBeHidden();
});

test.describe('while the bag is open', () => {
  /** A bag with something made in it, on the page for crafting. */
  const make = async (page: Page) => {
    await start(page);
    await page.evaluate(() => {
      window.__game.sim.state.kept = [];
      window.__frames(2);
      window.__game.sim.state.player.pack.push({ item: 'fibre', n: 9 }, { item: 'berries', n: 2 });
    });
    await page.locator('[data-b=bag]').tap();
    await page.locator('[data-tab=craft]').tap();
    await page.locator('.row[data-recipe=rope]').tap();
    await page.locator('.menu [data-do=make]').tap();
    await expect.poll(async () => await state(page)).toContain('"rope"');
  };

  for (const tab of ['bag', 'craft', 'map'] as const) {
    test(`a call and then a closed browser lose nothing that was done on the ${tab} page, and end at the pause page`, async ({ page }) => {
      await make(page);
      await page.locator(`[data-tab=${tab}]`).tap();
      await hide(page);
      const before = await state(page);
      await page.reload();
      await expect(paused(page)).toBeVisible();
      await expect(page.locator('.menu')).toHaveCount(0);
      expect(await state(page)).toBe(before);
      await frames(page, 30);
      expect(await state(page)).toBe(before);
      await button(page, 'Continue').tap();
      await frames(page, 5);
      expect(await mode(page)).toBe('playing');
    });
  }

  test('a turned phone, and closing the bag, are moments to save too', async ({ page }) => {
    // The browser under test cannot turn a page that is in full screen.
    await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.resolve()));
    await make(page);
    await page.setViewportSize({ width: 412, height: 915 });
    await expect(page.getByRole('heading', { name: 'Turn your phone' })).toBeVisible();
    await expect.poll(async () => (await latest(page))!.text).toContain('"rope"');
    await page.setViewportSize({ width: 915, height: 412 });
    await page.locator('.menu [data-do=make]').tap();
    await page.locator('.menu [data-do=close]').tap();
    const pack = await page.evaluate(() => window.__game.sim.state.player.pack);
    await expect.poll(async () => (JSON.parse((await latest(page))!.text) as { player: { pack: unknown } }).player.pack).toEqual(pack);
  });

  test('somebody who stays in it for long loses a minute at most', async ({ page }) => {
    await make(page);
    const n = async () => (await latest(page))?.n ?? 0;
    await frames(page, 30, 1000);
    await page.waitForTimeout(300);
    const first = await n();
    expect((await latest(page))?.text ?? '').not.toContain('"rope"');
    await frames(page, 32, 1000);
    await expect.poll(n).toBeGreaterThan(first);
    expect((await latest(page))!.text).toContain('"rope"');
    await expect(page.locator('.menu')).toBeVisible();
  });

  test('another tab that goes on with the game closes it', async ({ page, context }) => {
    await make(page);
    await hide(page);
    const other = await context.newPage();
    await open(other);
    await button(other, 'Continue').tap();
    await frames(other, 3);
    await expect(page.getByRole('heading', { name: 'Playing somewhere else' })).toBeVisible();
    await expect(page.locator('.menu')).toHaveCount(0);
    expect(await state(other)).toContain('"rope"');
  });

  test('what stands next to the player and what the quick button does are the same after a reload', async ({ page }) => {
    await start(page);
    await page.evaluate(() => {
      const { sim } = window.__game;
      const p = sim.state.player;
      sim.state.kept = [];
      sim.state.structures.push({ id: sim.state.nextId++, kind: 'workbench', area: 'test', x: 22, y: 35, rot: 0, put: {}, done: true, hp: 30, solid: true });
      sim.base.refresh();
      p.pack.push({ item: 'berries', n: 2 }, { item: 'cookedMeat', n: 1 }, { item: 'hide', n: 4 }, { item: 'rope', n: 2 }, { item: 'dirtyWater', n: 1 });
      p.quick = 'cookedMeat';
      window.__frames(2);
    });
    const quick = await page.locator('[data-b=quick]').getAttribute('aria-label');
    expect(quick).toContain('cooked meat');
    await hide(page);
    await page.reload();
    await button(page, 'Continue').tap();
    await frames(page, 1);
    expect(await page.locator('[data-b=quick]').getAttribute('aria-label')).toBe(quick);
    await page.locator('[data-b=bag]').tap();
    await page.locator('[data-tab=craft]').tap();
    for (const recipe of ['satchel', 'cleanWater']) await expect(page.locator(`.row[data-recipe=${recipe}] .place`)).toHaveClass(/enough/);
  });
});

test.describe('the game on the island', () => {
  test.use(ON_ISLAND);
  const area = (page: Page) => page.evaluate(() => window.__game.sim.area.id);
  /** Walks to the cabin in the evening, so that a region and a landmark are known. */
  const evening = async (page: Page) => {
    await open(page);
    await button(page, 'Play').tap();
    await page.evaluate(() => {
      const { sim } = window.__game;
      const s = sim.state;
      s.visits = null;
      s.kept = [];
      // The first words of a game, about who this is and where they have come ashore, go by.
      window.__frames(190);
      // Two seconds before a flash of the mast, at night
      s.tick = 360 * 30;
      const cabin = sim.area.places.find((p) => p.id === 'cabin')!;
      Object.assign(s.player, { x: cabin.x, y: cabin.y + 6, prevX: cabin.x, prevY: cabin.y + 6 });
      window.__frames(12);
    });
  };

  test('goes on where it was, and says nothing that was known, while the map and the beacon are there at once', async ({ page }) => {
    await evening(page);
    await expect(page.locator('.banner')).toHaveText('Pinewood');
    await hide(page);
    const before = await state(page);
    expect(JSON.parse(before)).toMatchObject({ known: { region: 'pinewood', found: ['cabin'] }, player: { area: 'island' } });
    await page.reload();
    await expect(paused(page)).toBeVisible();
    expect(await state(page)).toBe(before);
    await button(page, 'Continue').tap();
    const seen = await page.evaluate(() => {
      const names = new Set<string>();
      let glow = 0;
      for (let i = 0; i < 200; i++) {
        window.__frames(1);
        const e = document.querySelector<HTMLElement>('.banner')!;
        if (!e.hidden) names.add(e.textContent);
        glow = Math.max(glow, Number(getComputedStyle(document.querySelector('.beacon')!).opacity));
      }
      return { names: [...names], glow };
    });
    expect(seen.names).toEqual([]);
    expect(seen.glow).toBeGreaterThan(0.1);
    await page.locator('[data-b=bag]').tap();
    await page.locator('[data-tab=map]').tap();
    await expect(page.locator('.map .pin')).toHaveCount(1);
    await expect(page.getByRole('img', { name: 'You are here' })).toBeVisible();
  });

  test('is neither offered nor overwritten by a look at the small map, nor the other way round', async ({ page }) => {
    await evening(page);
    await hide(page);
    const island = await state(page);

    await page.goto('/?map=test');
    await expect(button(page, 'Play')).toBeVisible();
    await expect(paused(page)).toHaveCount(0);
    expect(await area(page)).toBe('test');
    await button(page, 'Play').tap();
    await frames(page, 61, 1000);
    await hide(page);
    const small = await state(page);
    await page.reload();
    await expect(paused(page)).toBeVisible();
    expect(await state(page)).toBe(small);

    await page.goto('/');
    await expect(paused(page)).toBeVisible();
    expect(await state(page)).toBe(island);
    // A new one starts on the island, with nothing known, and leaves the small map alone.
    await button(page, 'New game').tap();
    await button(page, 'Start over').tap();
    expect(await area(page)).toBe('island');
    expect(await page.evaluate(() => window.__game.sim.state.known)).toEqual({ region: null, seen: '', found: [], clues: [] });
    await frames(page, 12);
    await hide(page);
    await page.goto('/?map=test');
    await expect(paused(page)).toBeVisible();
    expect(await state(page)).toBe(small);
  });

  test('played in one tab does not stop the small map in another', async ({ page, context }) => {
    await evening(page);
    const other = await context.newPage();
    await countGl(other, false);
    await holdFrames(other);
    await other.goto('/?map=test');
    await button(other, 'Play').tap();
    await frames(other, 61, 1000);
    await frames(page, 5);
    expect([await mode(page), await mode(other)]).toEqual(['playing', 'playing']);
  });
});

// The first is the smallest that is played on, with a notch and a home bar. The next two have those as well, and the browser's bar. The others are lower, but have room at the sides: old iPhones with the browser's bar.
for (const [width, height, side, bottom] of [[740, 360, 47, 21], [844, 336, 47, 21], [844, 331, 47, 21], [667, 331, 0, 0], [568, 320, 0, 0], [568, 301, 0, 0], [568, 260, 0, 0]] as const) {
  test(`every page fits ${width}x${height}, with buttons that can be hit and text that can be read`, async ({ page }, info) => {
    // The browser under test cannot resize a page that is in full screen.
    await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'))));
    await start(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: side, right: side, bottom } });
    await page.setViewportSize({ width, height });
    interface Inside {
      begun: boolean;
      offer(s: unknown, older: boolean): void;
      showNewer(): void;
      showSilent(older?: unknown): void;
      showTitle(wait: boolean, note?: string): void;
      onTrouble(t: string): void;
      onNewVersion(): void;
    }
    const inside = <T,>(f: (game: Inside, more: T) => void, more?: T) => page.evaluate(`((f, more) => f(window.__game, more))(${f.toString()}, ${JSON.stringify(more ?? null)})`);
    const night = { fires: 2, water: 3, meat: 3, hares: 2 };
    const woke = (e: Partial<SimEvent>) => page.evaluate((e) => window.__game.react([e]), { type: 'woke', x: 0, y: 0, night, ...e } as Partial<SimEvent>);
    // Names differ from game to game, and the longest has to fit too.
    await page.evaluate(() => Object.assign(window.__game.sim.state.player, { name: 'Anselm Marchetti' }));
    // Each is opened the way that the game does it.
    const pages: Record<string, () => Promise<unknown>> = {
      pause: () => page.evaluate(() => window.__game.pause()),
      // Stays for all that follow.
      'pause-news': async () => {
        await inside((game) => game.offer((game as unknown as typeof window.__game).sim.state, false));
        await inside((game) => game.onNewVersion());
        await expect(page.locator('.news')).toBeVisible();
        await inside((game) => (game.begun = true));
      },
      ...Object.fromEntries(['full', 'blocked', 'newer'].map((t) => [`trouble-${t}`, () => page.evaluate((t) => {
        window.__game.resume();
        window.__game.saves.trouble = t;
        window.__game.pause();
      }, t)])),
      sure: () => button(page, 'New game').tap(),
      woke: async () => {
        await page.evaluate(() => (window.__game.saves.trouble = null));
        await woke({ by: 'need', need: 'hunger' } as Partial<SimEvent>);
      },
      attack: () => woke({ by: 'kept' } as Partial<SimEvent>),
      // Sleep, and then the save fails. Its page is there already.
      ...Object.fromEntries(['need', 'kept'].map((by) => [`woke-${by}-trouble`, async () => {
        await woke({ by, need: 'hunger' } as Partial<SimEvent>);
        await page.evaluate(() => {
          window.__game.saves.trouble = 'blocked';
          window.__frames(1);
        });
        await expect(page.locator('.note')).toBeVisible();
      }])),
      ...Object.fromEntries((['kept', 'boar', 'thirst', 'hunger', 'warmth'] as const).map((cause) => [`captured-${cause}`, () => page.evaluate((cause) => {
        window.__game.saves.trouble = null;
        window.__game.react([{ type: 'captured', cause }]);
      }, cause)])),
      'captured-trouble': () => page.evaluate(() => {
        window.__game.saves.trouble = 'blocked';
        window.__frames(1);
      }),
      older: () => page.evaluate(() => (window.__game as unknown as Inside).offer(window.__game.sim.state, true)),
      newer: () => inside((game) => game.showNewer()),
      silent: () => inside((game) => game.showSilent()),
      'silent-sure': () => button(page, 'New game').tap(),
      'silent-older': () => page.evaluate(() => (window.__game as unknown as Inside).showSilent(window.__game.sim.state)),
      taken: () => inside((game) => {
        game.begun = true;
        game.onTrouble('taken');
      }),
      title: () => inside((game) => game.showTitle(false)),
      'title-damaged': () => inside((game, note) => game.showTitle(false, note), DAMAGED),
      'title-blocked': () => inside((game, note) => game.showTitle(false, note), NOT_SAVED.blocked[1]),
    };
    for (const [name, show] of Object.entries(pages)) {
      await show();
      for (const wide of [false, true]) {
        // Some phones have a wider font than this machine, and so has the machine that runs CI.
        await page.evaluate((on) => (document.body.style.cssText = on ? 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' : ''), wide);
        await page.screenshot({ path: info.outputPath(`${name}${wide ? '-wide' : ''}.png`) });
        const problems = await audit(page, { inset: { left: side, right: side, top: 0, bottom }, needs: ['h1, h2', 'button'] });
        expect.soft(problems, `${name}${wide ? ', wide font' : ''}`).toEqual([]);
      }
    }
  });
}
