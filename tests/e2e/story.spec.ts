import { expect, test, type Page } from '@playwright/test';
import { CLUE_COUNT, CLUE_IDS, CLUES, type ClueId } from '../../src/data/clues.ts';
import { RADIO_SAID } from '../../src/data/music.ts';
import { SIGNAL_TOLD, SIGNAL_WORDS } from '../../src/data/signal.ts';
import { PEOPLE } from '../../src/data/story.ts';
import { EASY, stored } from '../helpers/address.ts';
import { audit, NO_INSET, NOTCH } from '../helpers/audit.ts';
import { countGl, holdFrames, holdMessages, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { TIME } from '../../src/data/light.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { GameState } from '../../src/sim/types.ts';
import { settle, show, stage, WIDE, type Stage } from '../helpers/screens.ts';

/** What tells the story after the opening: the notes and the pages that they are read on, the journal and the signal. That each clue is where it should be is in caves.spec.ts. */

declare const window: Window & Omit<TestWindow, '__game'> & { __game: TestWindow['__game'] & { react(events: object[]): void; pages: { name: string } }; __stage: Stage };
test.use(ON_ISLAND);
test.setTimeout(240_000);

const frames = (page: Page, n: number, ms?: number) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const state = (page: Page) => page.evaluate(() => {
  const { mode, sim: { state: { tick, player: { hp, nth, name }, known: { clues }, story } } } = window.__game;
  return { mode, tick, hp, nth, name, clues, story };
});
async function open(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
}
async function begin(page: Page): Promise<void> {
  await open(page);
  await button(page, 'Play').tap();
  await expect.poll(async () => (await frames(page, 1), (await state(page)).mode)).toBe('playing');
  await frames(page, 3);
  await page.evaluate(() => void Object.assign(window.__game.sim.state, { kept: [], animals: [], visits: null }));
}
/** What a phone does to a page that is swiped away, and then the player opens the game again. */
async function close(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.reload();
}
/** As if the player had pressed the button in front of it. */
const find = (page: Page, id: ClueId) => page.evaluate((id) => {
  const { state } = window.__game.sim;
  const first = !state.known.clues.includes(id);
  if (first) state.known.clues.push(id);
  window.__game.react([{ type: 'looked', clue: id, first, x: 0, y: 0 }]);
}, id);
/** The page takes no taps in its first moment, for those who press twice. */
async function goOn(page: Page): Promise<void> {
  await frames(page, 2);
  await expect(async () => {
    await button(page, 'Go on').tap();
    await expect(page.locator('.reading')).toBeHidden({ timeout: 100 });
  }).toPass();
  await frames(page, 2);
}
async function journal(page: Page): Promise<void> {
  await page.locator('[data-b=bag]').tap();
  await page.locator('[data-tab=journal]').tap();
}

test.describe('with the scenes', () => {
  test.use({ storageState: stored(EASY) });
  const scene = (page: Page) => page.evaluate(() => (window.__game as unknown as { scenes: { at: { scene: string } | null } }).scenes.at?.scene ?? null);

  test('whoever skips the opening with one tap still hears whom to find and what to follow, and the next survivor hears that again, but sees no opening', async ({ page }) => {
    await open(page);
    await button(page, 'Play').tap();
    await expect.poll(async () => (await frames(page, 1), scene(page))).toBe('opening');
    await button(page, 'Skip').tap();
    await expect.poll(async () => (await frames(page, 1), (await state(page)).mode)).toBe('playing');
    await holdMessages(page);
    await page.evaluate(() => {
      const { state } = window.__game.sim;
      Object.assign(state, { kept: [], animals: [], visits: null });
      state.story.next = state.tick + 30;
    });
    await expect.poll(async () => (await frames(page, 5), page.locator('.toast.once').allTextContents())).toEqual([SIGNAL_WORDS]);
    expect(SIGNAL_WORDS).toMatch(/^Find Vale\./);
    await page.locator('[data-b=bag]').tap();
    await page.locator('[data-tab=journal]').tap();
    await expect(page.locator('.menu .goal')).toContainText('Find Vale.');
    await page.locator('.menu [data-do=close]').tap();

    await page.evaluate(() => {
      document.querySelector('.toasts')!.replaceChildren();
      const { player } = window.__game.sim.state;
      Object.assign(player, { hp: 0.001, captured: true });
      player.needs.thirst = 0;
    });
    await frames(page, 60);
    await expect.poll(async () => (await frames(page, 5), scene(page))).toBe('end');
    await button(page, 'Skip').tap();
    await button(page, 'Next survivor').tap();
    // They only wake up on the shore.
    await expect.poll(async () => (await frames(page, 1), scene(page))).toBe('waking');
    await button(page, 'Skip').tap();
    await expect.poll(async () => (await frames(page, 1), state(page))).toMatchObject({ mode: 'playing', nth: 2 });
    const heard = await page.evaluate(() => {
      const g = window.__game;
      const { state } = g.sim;
      Object.assign(state, { kept: [], animals: [], visits: null });
      state.story.next = state.tick + 1;
      window.__frames(6);
      return { marks: document.querySelectorAll('.cues [data-look=beacon]').length, said: [...document.querySelectorAll('.toast.once')].map((e) => e.textContent) };
    });
    expect(heard).toEqual({ marks: 1, said: [SIGNAL_WORDS] });
  });

  /** The next signal, once `radio` has been said about the talk of the Kept. What there is to read then, and how long the mark stays. */
  const signal = (page: Page, radio = '') => page.evaluate((radio) => {
    const g = window.__game as unknown as TestWindow['__game'] & { cards: { quiet: number; stopped: number }; hud: { toast(text: string, radio?: boolean): void } };
    document.querySelectorAll('.toast').forEach((e) => e.remove());
    g.hud.marks.clear();
    // It is long since anything else was explained.
    Object.assign(g.cards, { quiet: 99, stopped: 99 });
    if (radio) g.hud.toast(radio, true);
    Object.assign(g.sim.state, { kept: [], animals: [], visits: null });
    Object.assign(g.sim.state.player.needs, { thirst: 100, warmth: 100, hunger: 100 });
    g.sim.state.story.next = g.sim.state.tick + 1;
    window.__frames(3);
    const mark = document.querySelector('.cues [data-look=beacon]')!;
    return { said: [...document.querySelectorAll('.toast')].map((e) => e.textContent), stays: Number.parseFloat(getComputedStyle(mark).animationDuration) };
  }, radio);
  /** A game that has begun, with all that is told to a new player. */
  async function ashore(page: Page): Promise<void> {
    await open(page);
    await button(page, 'Play').tap();
    await expect.poll(async () => (await frames(page, 1), scene(page))).toBe('opening');
    await button(page, 'Skip').tap();
    await expect.poll(async () => (await frames(page, 1), (await state(page)).mode)).toBe('playing');
    await holdMessages(page);
    await frames(page, 5);
  }
  const EXPLAINED = { said: [SIGNAL_WORDS], stays: 5 };
  const ALONE = { said: [], stays: 3 };

  test('whoever does not follow the signal is told a few times that it can be followed, also after a reload, and never together with words about the talk of the Kept', async ({ page }) => {
    await ashore(page);
    expect(await signal(page, RADIO_SAID.scout)).toEqual({ said: [RADIO_SAID.scout], stays: 3 });
    expect(await signal(page)).toEqual(EXPLAINED);
    expect(await signal(page, RADIO_SAID.scout)).toEqual({ said: [RADIO_SAID.scout], stays: 3 });
    await close(page);
    await button(page, 'Continue').tap();
    await expect.poll(async () => (await frames(page, 1), (await state(page)).mode)).toBe('playing');
    await holdMessages(page);
    for (let n = 1; n < SIGNAL_TOLD.together; n++) expect(await signal(page), `time ${n + 1}`).toEqual(EXPLAINED);
    expect(await signal(page), 'the same day').toEqual(ALONE);
    for (let n: number = SIGNAL_TOLD.together; n < SIGNAL_TOLD.times; n++) {
      await dayLater(page);
      expect(await signal(page), `time ${n + 1}`).toEqual(EXPLAINED);
    }
    await dayLater(page);
    for (let n = 0; n < 2; n++) expect(await signal(page)).toEqual(ALONE);
  });

  /** They walk to where it leads, and back. */
  const walk = (page: Page) => page.evaluate(() => {
    const g = window.__game;
    const { player: p } = g.sim.state;
    const { x, y } = g.sim.area.places.find((o) => o.id === 'tidewell')!.mouth!;
    const at = { x: x + 9, y: y + 9 };
    Object.assign(p, at, { prevX: at.x, prevY: at.y });
    window.__frames(3);
    Object.assign(p, { x: 106.5, y: 176.5, prevX: 106.5, prevY: 176.5 });
  });
  const dayLater = (page: Page) => page.evaluate((ticks) => {
    const g = window.__game;
    g.sim.state.tick += ticks;
    // Or rain that is due by then would be announced now.
    g.setWeather('clear');
  }, TIME.day * TICK_RATE);
  const told = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('still-transmitting/told') ?? '{}') as { said?: string[] }).said ?? []);

  test('whoever has followed it twice is not told again, but after once, which may be luck, they are', async ({ page }) => {
    await ashore(page);
    expect(await signal(page)).toEqual(EXPLAINED);
    await walk(page);
    expect(await signal(page)).toEqual(EXPLAINED);
    await walk(page);
    await dayLater(page);
    expect(await signal(page)).toEqual(ALONE);
  });

  test('a save that is opened at the place where the last signal led is not taken for a walk there', async ({ page }) => {
    await ashore(page);
    expect(await signal(page)).toEqual(EXPLAINED);
    await page.evaluate(() => {
      const g = window.__game as unknown as { sim: Sim; show(sim: Sim): void; play(): void };
      const state = structuredClone(g.sim.state);
      const { x, y } = g.sim.area.places.find((o) => o.id === 'tidewell')!.mouth!;
      Object.assign(state.player, { x: x + 9, y: y + 9, prevX: x + 9, prevY: y + 9 });
      const Own = g.sim.constructor as new (s: GameState) => Sim;
      g.show(new Own(state));
      g.play();
      window.__frames(5);
    });
    expect((await told(page)).filter((w) => w.startsWith('signal'))).toEqual(['signal 1 1 1']);
  });

  test('without the tips, what the Kept say has to wait as well while the signal is explained', async ({ page }) => {
    await ashore(page);
    await page.evaluate(() => (window as unknown as { __settings: { set(o: object): void } }).__settings.set({ tips: false }));
    expect(await signal(page)).toEqual(EXPLAINED);
    // They have calmed down, and the radio has a line about that.
    const lines = await page.evaluate(() => {
      const { radio } = window.__game as unknown as { radio: { was: string | null; said: string[] } };
      Object.assign(radio, { was: 'scout', said: ['scout'] });
      window.__game.sim.state.attention.stage = 'watch';
      const look = () => [...document.querySelectorAll('.toast')].map((e) => e.textContent);
      window.__frames(5);
      const during = look();
      document.querySelectorAll('.toast').forEach((e) => e.remove());
      window.__frames(5);
      return { during, after: look() };
    });
    expect(lines).toEqual({ during: [SIGNAL_WORDS], after: [RADIO_SAID.watch] });
  });

  test('the words wait for a later signal if there is no room for the arrow they speak of', async ({ page }) => {
    await ashore(page);
    await page.evaluate(() => {
      const all = document.createElement('div');
      all.className = 'readout wall';
      all.style.cssText = 'position: fixed; inset: 0; transform: none; opacity: 0';
      document.querySelector('.hud')!.append(all);
    });
    expect(await signal(page)).toEqual(ALONE);
    expect((await told(page)).filter((w) => w.startsWith('signal'))).toEqual([]);
    await page.evaluate(() => document.querySelector('.wall')!.remove());
    expect(await signal(page)).toEqual(EXPLAINED);
  });

  test('the arrow waits behind the bag for as long as its words, and goes with them when the place is another', async ({ page }) => {
    await open(page);
    await button(page, 'Play').tap();
    await expect.poll(async () => (await frames(page, 1), scene(page))).toBe('opening');
    await button(page, 'Skip').tap();
    await expect.poll(async () => (await frames(page, 1), (await state(page)).mode)).toBe('playing');
    await frames(page, 5);
    expect(await signal(page)).toEqual(EXPLAINED);
    const there = () => page.evaluate(() => [document.querySelectorAll('.toast.once').length, document.querySelectorAll('.cues [data-look=beacon]').length]);
    await page.locator('[data-b=bag]').tap();
    await page.waitForTimeout(6000);
    await page.locator('.menu [data-do=close]').tap();
    await frames(page, 2);
    expect(await there()).toEqual([1, 1]);
    await page.evaluate(() => (window.__game as unknown as { leaveMap(): void }).leaveMap());
    expect(await there()).toEqual([0, 0]);
  });
});

test('the next survivor has a first line of their own instead of the first words, and all the notes', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => {
    const { state } = window.__game.sim;
    state.known.clues = ['marks', 'chart'];
    Object.assign(state.player, { hp: 0.001, captured: true });
    state.player.needs.thirst = 0;
  });
  await frames(page, 90);
  const first = await state(page);
  await button(page, 'Next survivor').tap();
  await frames(page, 4);
  const second = await state(page);
  expect(second).toMatchObject({ mode: 'playing', nth: 2, clues: ['marks', 'chart'] });
  expect(second.name).not.toBe(first.name);
  await expect(page.locator('.banner')).toContainText(second.name);
  await journal(page);
  await expect(page.locator('.menu .entry')).toHaveCount(2);
});

test('starting over begins with an empty journal', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => void (window.__game.sim.state.known.clues = ['marks']));
  await page.evaluate(() => window.__game.pause());
  await button(page, 'New game').tap();
  await button(page, 'Start over').tap();
  await expect.poll(async () => (await frames(page, 1), state(page))).toMatchObject({ mode: 'playing', nth: 1, clues: [] });
});

test('nobody is hurt while they read, and closing the game on the page loses nothing', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { player: p } = sim.state;
    // Somebody whose blow is about to land.
    sim.state.kept.push({
      id: 77, area: 'island', x: p.x + 1.2, y: p.y, prevX: p.x + 1.2, prevY: p.y, facing: Math.PI, vx: 0, vy: 0, type: 'watcher', hp: 40, mode: 'strike', t: 0.3, until: 0.5, next: 'circle', spin: 1, feint: false, bold: 0, chased: 0,
      route: [], plan: 0, stuck: 0, group: 0, dead: false, ward: 0, prey: 0, heard: null, quiet: 99, calls: 0, callIn: 0, grudge: 0,
    } as never);
  });
  const before = await state(page);
  await find(page, 'seedJars');
  await frames(page, 300);
  expect(await state(page)).toMatchObject({ mode: 'paused', hp: before.hp, tick: before.tick });
  // The phone goes into the pocket and comes out again, with the note still there.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.reading')).toBeVisible();

  await close(page);
  await expect(page.locator('.reading')).toBeHidden();
  await button(page, 'Continue').tap();
  await frames(page, 1);
  expect((await state(page)).clues).toEqual(['seedJars']);
  await expect(page.locator('.reading')).toBeHidden();
  await page.evaluate(() => void (window.__game.sim.state.kept = []));
  await journal(page);
  await expect(page.locator('.menu .entry')).toContainText('New');
});

test('the back gesture closes a note and nothing else, and a second tap on the button does not', async ({ page }) => {
  await begin(page);
  await holdMessages(page);
  await find(page, 'marks');
  // The other half of a double tap comes before there has been anything to see.
  await button(page, 'Go on').tap();
  await expect(page.locator('.reading')).toBeVisible();
  // The desktop's back gesture.
  await page.keyboard.press('Escape');
  await expect(page.locator('.reading')).toBeHidden();
  await frames(page, 2);
  expect((await state(page)).mode).toBe('playing');
  await expect(page.locator('.toast')).toHaveText(['It is in your journal now']);
  // The same again does not say that it is new.
  await page.evaluate(() => document.querySelector('.toasts')!.replaceChildren());
  await find(page, 'marks');
  await goOn(page);
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('the journal says how many there are, marks what is new until it has been looked at, and lets each be read again', async ({ page }) => {
  await begin(page);
  await journal(page);
  const menu = page.locator('.menu');
  await expect(menu.locator('.caption')).toHaveText(`0 of ${CLUE_COUNT} notes found`);
  await expect(menu.locator('.entry, .notes h3')).toHaveCount(0);
  // Nothing that a player has not seen is in there, not even the name of a cave.
  await expect(menu).not.toContainText(/Tidewell|Rootcellar|Sump|Choir/);
  await expect(menu.locator('.goal')).toHaveText('Find Vale. The signal leads to a place that you have not seen yet.');
  await menu.locator('[data-do=close]').tap();
  await frames(page, 2);

  await page.evaluate((all) => {
    const { state } = window.__game.sim;
    state.known.clues = all.filter((id) => id !== 'openRadio' && id !== 'lastDiary');
    state.story.noted = state.known.clues.length;
  }, CLUE_IDS);
  await find(page, 'openRadio');
  await goOn(page);
  // From the bag one sees that there is something.
  await page.locator('[data-b=bag]').tap();
  await expect(menu.locator('[data-tab=journal]')).toHaveAttribute('aria-pressed', 'true');
  await expect(menu.locator('.caption')).toHaveText(`14 of ${CLUE_COUNT} notes found`);
  await expect(menu.locator('.entry i')).toHaveCount(1);
  const fresh = menu.locator('.entry', { hasText: 'New' });
  await expect(fresh).toContainText(CLUES.openRadio.name);
  // It is far down in the list, and is there without scrolling.
  const [row, list] = [(await fresh.boundingBox())!, (await menu.locator('.notes').boundingBox())!];
  expect(row.y).toBeGreaterThanOrEqual(list.y - 1);
  expect(row.y + row.height).toBeLessThanOrEqual(list.y + list.height + 1);

  // Read again, and back to the same place, by the button and by the gesture.
  const at = await menu.locator('.notes .scroll').evaluate((e) => e.scrollTop);
  expect(at).toBeGreaterThan(100);
  for (const back of [() => button(page, 'Back').tap(), () => page.keyboard.press('Escape')]) {
    await fresh.tap();
    await expect(page.locator('.reading')).toContainText(CLUES.openRadio.note[0]!);
    const { tick } = await state(page);
    await frames(page, 10);
    expect((await state(page)).tick).toBe(tick);
    await back();
    await expect(menu).toBeVisible();
    expect(await menu.locator('.notes .scroll').evaluate((e) => e.scrollTop)).toBe(at);
  }
  await menu.locator('[data-do=close]').tap();
  await frames(page, 2);
  await page.locator('[data-b=bag]').tap();
  await expect(menu.locator('.entry')).toHaveCount(14);
  await expect(menu.locator('.entry i')).toHaveCount(0);
  // Every one of them opens its own.
  for (const id of ['marks', 'nameRows'] as const) {
    await menu.locator(`[data-clue=${id}]`).tap();
    await expect(page.locator('.reading h2')).toHaveText(CLUES[id].name);
    await button(page, 'Back').tap();
  }
});

test('the journal opens in a browser that does not know :has()', async ({ page }) => {
  const wrong: string[] = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  await page.addInitScript(() => {
    // As such a browser does: it refuses the whole selector.
    for (const P of [Document.prototype, Element.prototype]) {
      for (const name of ['querySelector', 'querySelectorAll', 'matches', 'closest'] as const) {
        const own = (P as unknown as Record<string, ((s: string) => unknown) | undefined>)[name];
        if (!own) continue;
        Object.assign(P, {
          [name](this: Node, s: string) {
            if (s.includes(':has(')) throw new DOMException(`'${s}' is not a valid selector.`, 'SyntaxError');
            return own.call(this, s);
          },
        });
      }
    }
  });
  await begin(page);
  await page.evaluate((all) => void Object.assign(window.__game.sim.state.known, { clues: all }), CLUE_IDS.slice(0, 9));
  await page.evaluate(() => void (window.__game.sim.state.story.noted = 8));
  await journal(page);
  const menu = page.locator('.menu');
  await expect(menu.locator('.goal')).toContainText('Find Vale.');
  await expect(menu.locator('.entry')).toHaveCount(9);
  expect(wrong).toEqual([]);
  // And at what is new, which is far down.
  const [row, list] = [(await menu.locator('.entry', { hasText: 'New' }).boundingBox())!, (await menu.locator('.notes').boundingBox())!];
  expect(row.y).toBeGreaterThanOrEqual(list.y - 1);
  expect(row.y + row.height).toBeLessThanOrEqual(list.y + list.height + 1);
});

test('a dot in the bag leads to a new note, wherever the bag was left', async ({ page }) => {
  await begin(page);
  await page.locator('[data-b=bag]').tap();
  const tab = page.locator('.menu [data-tab=journal]');
  await expect(tab).not.toHaveClass(/news/);
  await page.locator('.menu [data-do=close]').tap();
  await frames(page, 2);
  await find(page, 'marks');
  await goOn(page);
  await page.locator('[data-b=bag]').tap();
  await expect(tab).toHaveClass(/news/);
  await tab.tap();
  await expect(tab).not.toHaveClass(/news/);
});

test('the signal is seen as well as heard, points to where it leads, and without the tips is explained the first time and not again', async ({ page }) => {
  await begin(page);
  await holdMessages(page);
  const next = (more: object = {}) => page.evaluate((more) => {
    const g = window.__game;
    document.querySelectorAll('.toast, .cues i').forEach((e) => e.remove());
    g.hud.marks.clear();
    Object.assign(g.sim.state, more);
    g.sim.state.story.next = g.sim.state.tick + 1;
    const played: { name: string; gain?: number; pan?: number }[] = [];
    const { sound } = g as unknown as { sound: { play(name: string, o?: object): void } };
    const play = sound.play.bind(sound);
    sound.play = (name: string, o: { gain?: number; pan?: number } = {}) => (played.push({ name, gain: o.gain, pan: o.pan }), play(name, o));
    window.__frames(3);
    sound.play = play;
    const { player: p } = g.sim.state;
    const cave = g.sim.area.places.find((o) => o.id === 'tidewell')!.mouth!;
    const { right, up } = g.engine.bearing(cave.x, cave.y);
    const all = [...document.querySelectorAll<HTMLElement>('.cues i')].map((e) => ({ look: e.dataset.look, turn: Number.parseFloat(e.style.getPropertyValue('--turn')) }));
    return { all, want: Math.atan2(-up, right), away: Math.hypot(cave.x - p.x, cave.y - p.y), played: played.filter((o) => o.name === 'signal') };
  }, more);
  const one = await next();
  expect(one.away).toBeGreaterThan(20);
  expect(one.all.map((m) => m.look)).toEqual(['beacon']);
  expect(Math.cos(one.all[0]!.turn - one.want)).toBeGreaterThan(0.95);
  expect(one.played).toHaveLength(1);
  expect(one.played[0]!.gain).toBe(1);
  // On the side where it is, and never in one ear alone.
  expect(Math.sign(one.played[0]!.pan!)).toBe(Math.sign(Math.cos(one.want)));
  expect(Math.abs(one.played[0]!.pan!)).toBeLessThanOrEqual(0.6);
  await expect(page.locator('.toast')).toHaveText([SIGNAL_WORDS]);
  // Long enough to read both lines and to look for the mark, which stays as long.
  expect(await page.evaluate(() => [document.querySelector('.toast')!, document.querySelector('.cues i')!].map((e) => Number.parseFloat(getComputedStyle(e).animationDuration)))).toEqual([5, 5]);
  const again = await next();
  expect(again.all).toHaveLength(1);
  await expect(page.locator('.toast')).toHaveCount(0);
  // Quieter at night.
  const night = await next({ tick: Math.round((480 + 400) * 30) });
  expect(night.played.map((o) => o.gain! < 1)).toEqual([true]);
});

test('the beacon and the talk of the Kept come over one radio, and are never explained at the same time', async ({ page }) => {
  await begin(page);
  await holdMessages(page);
  const said = await page.evaluate(() => {
    const g = window.__game as unknown as { players: { figure(f: string, gain: number): void }; hud: { toast(text: string): void; onEvents(events: object[]): void } };
    const look = () => [...document.querySelectorAll('.toast')].map((e) => e.textContent);
    g.hud.onEvents([{ type: 'signal', x: 400, y: 20, first: true }]);
    g.players.figure('ticks', 1);
    const both = look();
    // It is said only once, so it outlasts whatever else is said meanwhile.
    for (const n of [1, 2, 3, 4]) g.hud.toast(`+${n} Driftwood`);
    const crowded = look();
    document.querySelectorAll('.toast').forEach((e) => e.remove());
    g.players.figure('ticks', 1);
    return { both, crowded, later: look() };
  });
  expect(said.both).toEqual([SIGNAL_WORDS]);
  expect(said.crowded).toContain(SIGNAL_WORDS);
  expect(said.later).toEqual([RADIO_SAID.what]);
});

for (const [width, height] of [[915, 412], [568, 260]] as const) test(`while the signal is explained there is always an arrow, beside whatever else is heard from there, at ${width}x${height} by either hand`, async ({ page }) => {
  await stage(page, width, height);
  await holdMessages(page);
  const seen = await page.evaluate((words) => {
    const LOOKS = ['sign', 'alarm', 'call', 'threat'] as const;
    const out: { where: string; arrows: number; others: number; overlap: number; off: number; covered: string[] }[] = [];
    for (const left of [false, true]) {
      (window as unknown as { __settings: { set(o: object): void } }).__settings.set({ left });
      for (const order of ['before', 'after', 'around'] as const) for (let way = 0; way < 16; way++) {
        const s = window.__stage;
        s.fresh();
        const { hud } = s.g;
        hud.marks.clear();
        const at = (way / 16) * 2 * Math.PI;
        const cue = (a: number, look: (typeof LOOKS)[number] | 'beacon', spoken = false) => hud.cue(Math.cos(a), Math.sin(a), look, 1e6, spoken);
        // The same direction, or nearly so, and from all sides.
        const danger = () => LOOKS.forEach((look, i) => cue(order === 'around' ? at + (i * Math.PI) / 2 : at + i * 0.02, look));
        if (order !== 'after') danger();
        const room = hud.hasRoomForArrow(Math.cos(at), Math.sin(at), 'Find Vale.');
        hud.toast(words, false, 1e6);
        cue(at, 'beacon', true);
        if (order === 'after') danger();
        window.__frames(2);
        const all = [...document.querySelectorAll<HTMLElement>('.cues i')];
        const arrows = all.filter((e) => e.dataset.look === 'beacon');
        const where = `${left ? 'left' : 'right'}, ${order}, ${way}`;
        if (!room) out.push({ where: `${where}: no room`, arrows: arrows.length, others: 0, overlap: 0, off: 0, covered: [] });
        if (!room || !arrows[0]) continue;
        // Without the turn and the growth of its first moments.
        const mid = (e: HTMLElement) => ({ x: Number.parseFloat(e.style.left), y: Number.parseFloat(e.style.top), r: Number.parseFloat(e.style.getPropertyValue('--size')) / 2 });
        const own = mid(arrows[0]);
        const rest = all.filter((e) => e !== arrows[0]).map(mid);
        const layer = document.querySelector('.cues')!.getBoundingClientRect();
        const covered = [...document.querySelectorAll<HTMLElement>('.hud :is(.toast, .btn, .bar, .clock, .need)')].filter((e) => {
          const b = e.getBoundingClientRect();
          const [x, y] = [own.x + layer.left, own.y + layer.top];
          return b.width && Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)) < own.r * 0.8 && !e.classList.contains('toast');
        }).map((e) => e.className);
        const turn = Number.parseFloat(arrows[0].style.getPropertyValue('--turn'));
        out.push({ where, arrows: arrows.length, others: rest.length, overlap: Math.max(0, ...rest.map((o) => o.r + own.r - Math.hypot(o.x - own.x, o.y - own.y))), off: Math.abs(Math.sin(turn - Math.atan2(-Math.sin(at) * 0.62, Math.cos(at)))), covered });
      }
    }
    return out;
  }, SIGNAL_WORDS);
  expect(seen).toHaveLength(96);
  const roomy = seen.filter((s) => !s.where.endsWith('no room'));
  // Where there is none the words are held back. That has to be rare, or they would never come.
  console.log(`${width}x${height}: room for the arrow in ${roomy.length} of ${seen.length}`);
  expect(roomy.length).toBeGreaterThan(seen.length * 0.8);
  for (const s of seen) expect(s.arrows, s.where).toBe(1);
  for (const s of roomy) {
    expect(s.others, s.where).toBeGreaterThan(0);
    expect(s.off, s.where).toBeLessThan(0.01);
    expect(s.covered, s.where).toEqual([]);
    // What comes later may leave no room, and then it lies on top. Before the words are said there is a place of its own.
    if (!s.where.includes('after')) expect(s.overlap, s.where).toBeLessThan(1);
  }
});

test('the arrow of the signal is drawn with its tip to where it leads, and its waves behind it', async ({ page }) => {
  await stage(page);
  await page.evaluate(() => void window.__stage.fresh());
  await page.addStyleTag({ content: 'body > *, .hud > * { visibility: hidden !important } html, body { background: #000 !important } .cues i { visibility: visible !important; animation: none !important; opacity: 1 !important; scale: 1 !important }' });
  for (let way = 0; way < 8; way++) {
    const at = await page.evaluate((way) => {
      const a = (way / 8) * 2 * Math.PI;
      const { hud } = window.__stage.g;
      hud.marks.clear();
      hud.cue(Math.cos(a), Math.sin(a), 'beacon', 1e7);
      window.__frames(1);
      const el = document.querySelector<HTMLElement>('.cues i')!;
      const layer = document.querySelector('.cues')!.getBoundingClientRect();
      return { x: layer.left + Number.parseFloat(el.style.left), y: layer.top + Number.parseFloat(el.style.top), turn: Math.atan2(-Math.sin(a) * 0.62, Math.cos(a)) };
    }, way);
    const shot = await page.screenshot({ clip: { x: at.x - 30, y: at.y - 30, width: 60, height: 60 } });
    const ends = await page.evaluate(async ([png, turn]) => {
      const map = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const c = new OffscreenCanvas(map.width, map.height).getContext('2d')!;
      c.drawImage(map, 0, 0);
      const { data } = c.getImageData(0, 0, map.width, map.height);
      const ink: [along: number, aside: number][] = [];
      for (let i = 0; i < data.length; i += 4) {
        // Only its own pale green.
        if (data[i + 1]! < 170) continue;
        const [x, y] = [((i / 4) % map.width) - map.width / 2, Math.floor(i / 4 / map.width) - map.height / 2];
        ink.push([x * Math.cos(turn) + y * Math.sin(turn), y * Math.cos(turn) - x * Math.sin(turn)]);
      }
      const [from, to] = [Math.min(...ink.map(([a]) => a)), Math.max(...ink.map(([a]) => a))];
      const wide = (part: typeof ink) => Math.max(...part.map(([, b]) => b)) - Math.min(...part.map(([, b]) => b));
      const length = to - from;
      return { dots: ink.length, tip: wide(ink.filter(([a]) => a > to - length * 0.15)) / length, tail: wide(ink.filter(([a]) => a < from + length * 0.15)) / length };
    }, [shot.toString('base64'), at.turn] as const);
    expect(ends.dots, `way ${way}`).toBeGreaterThan(100);
    // It comes to a point in front, and is broad behind.
    expect(ends.tip, `way ${way}`).toBeLessThan(ends.tail * 0.8);
  }
});

test('the mark of the signal looks like none of the warnings, and holds still with less shaking', async ({ page }) => {
  await stage(page);
  const look = (lessShake: boolean) => page.evaluate((lessShake) => {
    (window as unknown as { __settings: { set(o: object): void } }).__settings.set({ lessShake });
    const s = window.__stage;
    s.fresh();
    return (['sign', 'alarm', 'call', 'threat', 'beast', 'bird', 'voice', 'beacon'] as const).map((name, i) => {
      s.g.hud.marks.clear();
      s.g.hud.cue(Math.cos(i), Math.sin(i), name, 1e6);
      window.__frames(1);
      const css = getComputedStyle(document.querySelector('.cues i')!);
      return { name, moves: css.animationName, art: css.backgroundImage + css.maskImage + css.clipPath + css.borderRadius, colour: css.backgroundColor };
    });
  }, lessShake);
  const all = await look(false);
  const own = all.find((m) => m.name === 'beacon')!;
  for (const m of all) if (m !== own) expect(m.art, m.name).not.toBe(own.art);
  // Nobody is to follow the warning at the mast, so it must not have an arrow.
  expect(new Set(all.map((m) => m.art + m.colour)).size).toBe(all.length);
  const still = (await look(true)).find((m) => m.name === 'beacon')!;
  expect(still.art).toBe(own.art);
  expect(still.moves).not.toBe(own.moves);
});

for (const [width, height, inset, font] of [[740, 360, NOTCH, ''], [915, 412, NO_INSET, ''], [568, 260, NOTCH, WIDE], [568, 260, NO_INSET, ''], [568, 320, NOTCH, WIDE]] as const) {
  test(`each of the notes can be read at ${width}x${height}${inset.left ? ' with a notch' : ''}${font && ' in a wide font'}, by either hand`, async ({ page }) => {
    await stage(page, width, height, inset, font);
    for (const id of CLUE_IDS) {
      await page.evaluate((id) => {
        window.__stage.fresh();
        window.__stage.on({ type: 'looked', clue: id, first: true, x: 0, y: 0 });
      }, id);
      for (const left of [false, true]) {
        await settle(page, { left });
        expect.soft(await audit(page, { inset, needs: ['.paper', '.go'] }), `${id}, ${left ? 'left' : 'right'}-handed`).toEqual([]);
        const { size, boats, long, high, room, ends } = await page.evaluate(() => {
          const list = document.querySelector<HTMLElement>('.paper .scroll')!;
          const p = list.querySelector('p')!;
          const css = getComputedStyle(p);
          const range = document.createRange();
          range.selectNodeContents(p);
          list.scrollTop = 1e5;
          const boats = [...list.querySelectorAll('em')].map((e) => ({ style: getComputedStyle(e).fontStyle, lines: e.getClientRects().length }));
          return { boats, size: Number.parseFloat(css.fontSize), high: Number.parseFloat(css.lineHeight), long: p.getBoundingClientRect().width / Number.parseFloat(css.fontSize), room: list.scrollHeight - list.clientHeight, ends: list.scrollTop };
        });
        // Names of boats are slanted, whatever the style sheet says of other small elements, and none is broken in two.
        expect(boats, id).toEqual(boats.map(() => ({ style: 'italic', lines: 1 })));
        if (PEOPLE[CLUES[id].by].boat) expect(boats.length, id).toBeGreaterThan(0);
        expect(size).toBeGreaterThanOrEqual(16);
        // A line of up to about seventy letters is comfortable. Two of them are farther apart than they are high.
        expect(long).toBeLessThan(33);
        expect(high / size).toBeGreaterThan(1.25);
        expect(Math.abs(ends - room)).toBeLessThanOrEqual(1);
        // Only the widest font needs more than there is room for.
        if (!font) expect(room, id).toBeLessThanOrEqual(0);
      }
    }
  });
}

test('the journal fits the lowest phones in the widest font, with a notch, for either hand and with every size of button', async ({ page }) => {
  for (const height of [260, 320]) {
    await stage(page, 568, height, NOTCH, WIDE);
    for (const found of [0, 2, CLUE_COUNT]) {
      await show(page, { name: 'journal', open: (s) => s.bag('journal') });
      await page.evaluate(([ids, found]) => {
        const { state } = window.__game.sim;
        document.querySelector<HTMLElement>('.menu [data-do=close]')!.click();
        state.known.clues = ids.slice(0, found);
        state.story.noted = Math.max(0, found - 1);
        window.__stage.bag('journal');
      }, [CLUE_IDS, found] as const);
      for (const left of [false, true]) {
        for (const buttons of ['small', 'normal', 'large'] as const) {
          await settle(page, { left, buttons });
          expect.soft(await audit(page, { inset: NOTCH, needs: [found ? '.entry' : '.none', '.goal'] }), `${height} high, ${found} found, ${left ? 'left' : 'right'}-handed, ${buttons} buttons`).toEqual([]);
        }
      }
    }
  }
});
