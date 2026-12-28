import { expect, test, type Page } from '@playwright/test';
import type { StructureKind } from '../../src/data/structures.ts';
import type { ItemId } from '../../src/data/items.ts';
import type { Command, SimEvent, Structure } from '../../src/sim/types.ts';
import { compare, holdFrames, type TestWindow } from '../helpers/page.ts';

declare const window: Window & TestWindow & {
  __game: { sound: { log: string[] }; controls: { send(c: Command): void }; react(events: readonly SimEvent[]): void };
  /** Draws nothing, for tests that do not look. */
  blind(on: boolean): void;
};

const AT = { x: 21, y: 33 };

/** Level ground with nothing on it, in which time passes only through `__frames`. The player looks at tile 21, 33. */
async function start(page: Page): Promise<void> {
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate(({ x, y }) => {
    const g = window.__game;
    const real = g.engine.renderer.render.bind(g.engine.renderer);
    window.blind = (on) => void (g.engine.renderer.render = on ? () => {} : real);
    window.blind(true);
    g.play();
    const { sim } = g;
    sim.state.kept.length = 0;
    for (const n of sim.area.nodes) if (Math.hypot(n.x - x, n.y - y) < 12) sim.nodeChange('test', n.tile).back = 1e9;
    Object.assign(sim.state.player, { x: x - 0.5, y: y + 0.5, prevX: x - 0.5, prevY: y + 0.5, facing: 0 });
    window.__frames(60);
  }, AT);
}
const frames = (page: Page, n: number) => page.evaluate((n) => window.__frames(n), n);
const send = (page: Page, c: Command) => page.evaluate((c) => {
  window.__game.controls.send(c);
  window.__frames(4);
}, c);
const carry = (page: Page, ...pack: [ItemId, number][]) => page.evaluate((pack) => void window.__game.sim.state.player.pack.splice(0, 99, ...pack.map(([item, n]) => ({ item, n }))), pack);
const first = (page: Page) => page.evaluate(() => structuredClone(window.__game.sim.state.structures[0]!)) as Promise<Structure>;
const place = (page: Page, kind: StructureKind) => send(page, { type: 'place', kind, ...AT, rot: 0 });

/** Holds the big button for some frames. */
async function hold(page: Page, n: number): Promise<void> {
  const box = (await page.locator('[data-b=action]').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await frames(page, n);
  await page.mouse.up();
  await frames(page, 3);
}

test('a campfire is marked out, built by holding the button, and burns', async ({ page }) => {
  await start(page);
  const button = page.locator('[data-b=action]');
  await place(page, 'campfire');
  // Without materials the button says what is missing.
  await expect(button).toHaveAttribute('aria-label', /build.*wood/i);
  await hold(page, 4);
  await expect(page.locator('.toasts')).toContainText('You need wood');
  await carry(page, ['wood', 4], ['stone', 3]);
  await frames(page, 4);
  await expect(button).toHaveAttribute('aria-label', 'Build');
  const looks = new Set<number>();
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  let s = await first(page);
  for (let i = 0; i < 40 && !s.done; i++) {
    looks.add(await page.evaluate((id) => window.__game.engine.structures.modelOf(id)!.geometry.index!.count, s.id));
    await frames(page, 4);
    s = await first(page);
  }
  await page.mouse.up();
  await frames(page, 4);
  expect([s.done, s.solid]).toEqual([true, true]);
  // Marked out, begun and half done all look different.
  expect(looks.size).toBe(3);
  expect(await page.evaluate(() => window.__game.engine.structures.fires.length)).toBe(1);
  expect(await page.evaluate(() => window.__game.sound.log.filter((n) => n === 'chop').length)).toBe(7);
  // Built things are really in the picture.
  await page.evaluate(() => (window.blind(false), window.__frames(1)));
  const withFire = await page.screenshot();
  await send(page, { type: 'dismantle', id: s.id });
  await frames(page, 1);
  const without = await page.screenshot();
  expect((await compare(page, withFire, without)).changed).toBeGreaterThan(0.002);
  expect(await page.evaluate((id) => window.__game.engine.structures.modelOf(id), s.id)).toBeNull();
});

test('a damaged wall looks damaged until it is repaired', async ({ page }) => {
  await start(page);
  await carry(page, ['wood', 8]);
  await place(page, 'wall');
  await hold(page, 60);
  const s = await first(page);
  expect(s.done).toBe(true);
  const look = () => page.evaluate((id) => window.__game.engine.structures.modelOf(id)!.geometry.index!.count, s.id);
  const looks = [await look()];
  for (const hp of [120, 80, 20]) {
    await page.evaluate((hp) => {
      window.__game.sim.state.structures[0]!.hp = hp;
      window.__frames(3);
    }, hp);
    looks.push(await look());
  }
  expect(new Set(looks).size).toBe(4);
  await expect(page.locator('[data-b=action]')).toHaveAttribute('aria-label', 'Repair');
  await hold(page, 60);
  expect((await first(page)).hp).toBe(160);
  expect(await look()).toBe(looks[0]);
});

test('a gate swings open for the player and shut behind them', async ({ page }) => {
  await start(page);
  await carry(page, ['wood', 5], ['rope', 1]);
  await place(page, 'gate');
  await hold(page, 90);
  const s = await first(page);
  expect(s.solid).toBe(true);
  const look = () => page.evaluate((id) => window.__game.engine.structures.modelOf(id)!.geometry.index!.count, s.id);
  const stand = (x: number) => page.evaluate((x) => {
    Object.assign(window.__game.sim.state.player, { x, prevX: x });
    window.__frames(3);
  }, x);
  await stand(AT.x - 1.5);
  const shut = await look();
  await stand(AT.x + 0.5);
  const open = await look();
  expect(open).not.toBe(shut);
  await stand(AT.x + 2.5);
  expect(await look()).toBe(shut);
});

test('what is heard from pieces far away is marked at the edge of the screen', async ({ page }) => {
  await start(page);
  /** Lets the game react to something at a piece, and tells what was heard, where the mark is from the middle of the screen, and how far the picture jumped. */
  const after = (x: number, events: ('sprung' | 'pieceHit' | 'pieceGone' | 'takenDown')[], night = false) => page.evaluate(({ x, y, events, night }) => {
    const g = window.__game;
    const { bump } = g.engine as unknown as { bump: { x: number; y: number } };
    const cues = document.querySelector('.cues')!;
    cues.replaceChildren();
    bump.x = bump.y = 0;
    g.sound.log.length = 0;
    g.sim.state.tick = (night ? 420 : 100) * 30;
    const at = { id: 5, x: g.sim.state.player.x + x, y: y + 0.5 };
    const list = events.map((type): SimEvent => {
      if (type === 'sprung') return { type, ...at };
      if (type === 'pieceHit') return { type, ...at, kind: 'wall', dx: 1, dy: 0, damage: 22 };
      return { type: 'pieceGone', ...at, kind: 'wall', broken: type === 'pieceGone' };
    });
    g.engine.onEvents(list);
    g.react(list);
    const marks = [...cues.children].map((el) => {
      const box = el.getBoundingClientRect();
      return { right: box.x + box.width / 2 - innerWidth / 2, down: box.y + box.height / 2 - innerHeight / 2 };
    });
    return { heard: [...g.sound.log], marks, jump: Math.hypot(bump.x, bump.y) };
  }, { x, y: AT.y, events, night });

  for (const type of ['sprung', 'pieceHit', 'pieceGone'] as const) {
    const [east, west] = [await after(12, [type]), await after(-12, [type])];
    expect(east.heard, type).toEqual([type === 'pieceHit' ? 'thud' : 'crack']);
    expect([east.marks.length, west.marks.length], type).toEqual([1, 1]);
    expect(Math.hypot(east.marks[0]!.right, east.marks[0]!.down), type).toBeGreaterThan(150);
    expect(east.marks[0]!.right * west.marks[0]!.right + east.marks[0]!.down * west.marks[0]!.down, type).toBeLessThan(0);
    // In plain view it needs no mark, but in the dark it does. What cannot be heard has none either.
    expect((await after(4.7, [type])).marks, type).toEqual([]);
    expect((await after(4.7, [type], true)).marks, type).toHaveLength(1);
    expect((await after(30, [type])).marks, type).toEqual([]);
  }
  // The player's own work.
  expect((await after(2, ['takenDown'])).marks).toEqual([]);
  // One blow, one mark.
  expect((await after(12, ['pieceHit', 'pieceGone'])).marks).toHaveLength(1);
  // Only a blow nearby shakes the picture.
  expect((await after(2, ['pieceHit'])).jump).toBeGreaterThan(0.03);
  expect((await after(12, ['pieceHit'])).jump).toBe(0);
});

test('a trap goes off under a Kept that has never been in the picture', async ({ page }) => {
  await start(page);
  await place(page, 'spikeTrap');
  const seen = await page.evaluate(({ x, y }) => {
    const g = window.__game;
    const s = g.sim.state.structures[0]!;
    Object.assign(s, { done: true, hp: 60, x: x + 11 });
    g.sim.base.refresh();
    const at = { x: s.x + 0.5, y: y + 0.5 };
    g.sim.state.kept.push({
      id: 77, area: g.sim.area.id, ...at, prevX: at.x, prevY: at.y, facing: 0, vx: 0, vy: 0, type: 'watcher', hp: 60, mode: 'watch', t: 0, until: 99, next: 'circle',
      spin: 1, feint: false, bold: 0, chased: 0, route: [], plan: 0, stuck: 0, group: 0, dead: false, ward: 0, prey: 0, heard: null, quiet: 99, calls: 0, callIn: 0, grudge: 0,
    });
    g.sound.log.length = 0;
    // One slow frame with several ticks in it: the trap goes off before the Kept is drawn.
    window.__frames(1, 100);
    // Read at once, because marks go by the real time.
    const marks = document.querySelectorAll('.cues i').length;
    window.__frames(2);
    return { hp: g.sim.state.kept[0]!.hp, heard: g.sound.log.filter((n) => n === 'crack' || n === 'hit'), marks };
  }, AT);
  expect(seen.hp).toBeLessThan(60);
  expect(seen.heard).toEqual(['crack', 'hit']);
  expect(seen.marks).toBeGreaterThan(0);
});
