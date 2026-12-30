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

/** Holds the big button for some frames, and returns what is said on the screen by then. Messages go by the real clock, so a slow machine must not read them later. */
async function hold(page: Page, n: number): Promise<string> {
  const box = (await page.locator('[data-b=action]').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const said = await page.evaluate((n) => {
    window.__frames(n);
    return document.querySelector('.toasts')!.textContent;
  }, n);
  await page.mouse.up();
  await frames(page, 3);
  return said;
}

test('a campfire is marked out, built by holding the button, and burns', async ({ page }) => {
  await start(page);
  const button = page.locator('[data-b=action]');
  await place(page, 'campfire');
  // Without materials the button says what is missing.
  await expect(button).toHaveAttribute('aria-label', /build.*wood/i);
  expect(await hold(page, 4)).toContain('You need wood');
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

test('a piece that is struck shakes and comes to rest, and one that is broken comes down before it is gone', async ({ page }) => {
  await start(page);
  const seen = await page.evaluate(({ x, y }) => {
    const { sim, engine } = window.__game;
    const s = sim.state;
    const inside = engine as unknown as { structures: { worn: { visible: boolean; geometry: { getAttribute(n: string): { array: ArrayLike<number> } } } }; particles: { bits: unknown[]; amount: number }; settings: { shake: number } };
    const { structures: view, particles } = inside;
    const put = (kind: StructureKind, dy: number, hp: number) => s.structures.push({ id: 700 + s.structures.length, kind, area: 'test', x, y: y + dy, rot: 0, put: {}, done: true, hp, solid: true });
    put('wall', 0, 160);
    put('stoneWall', 2, 200);
    sim.base.refresh();
    window.__frames(3);
    const at = (i: number) => ({ id: s.structures[i]!.id, kind: s.structures[i]!.kind, x: x + 0.5, y: s.structures[i]!.y + 0.5 });
    const corners = () => Array.from(view.worn.geometry.getAttribute('position').array);
    const whole = () => engine.structures.modelOf(700)?.matrix.elements[4] ?? null;
    const apart = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
    const top = () => Math.max(...corners().filter((_, i) => i % 3 === 1));
    const still = corners();
    const hit = (i: number): SimEvent => ({ type: 'pieceHit', ...at(i), dx: 1, dy: 0, damage: 22 });
    /** How far the whole one and the damaged one go to the side in each frame after both are struck. */
    const shake = (gives = false) => {
      engine.onEvents([0, 1].flatMap((i): SimEvent[] => (gives ? [hit(i), { type: 'pieceGives', ...at(i) }] : [hit(i)])));
      return Array.from({ length: 20 }, () => (window.__frames(1), [whole()!, apart(corners(), still)] as const));
    };
    const moved = shake();
    // The blow that leaves it about to fall.
    const gives = shake(true);
    inside.settings.shake = 0;
    const calm = shake();
    const rest = [whole(), apart(corners(), still)];
    // Both are broken by the next blow, and are gone from the state at once.
    const before = [hit(0), { type: 'pieceGone', ...at(0), broken: true }, hit(1), { type: 'pieceGone', ...at(1), broken: true }] as SimEvent[];
    s.structures.length = 0;
    sim.base.refresh();
    particles.bits.length = 0;
    particles.amount = 1;
    engine.onEvents(before);
    const lumps = particles.bits.length;
    const heights: number[] = [];
    for (let i = 0; i < 40; i++) {
      window.__frames(1);
      heights.push(view.worn.visible ? top() : -1);
    }
    // One that the player takes down does not fall.
    put('wall', 0, 160);
    sim.base.refresh();
    window.__frames(3);
    const taken = { type: 'pieceGone', ...at(0), broken: false } as SimEvent;
    s.structures.length = 0;
    sim.base.refresh();
    engine.onEvents([taken]);
    window.__frames(1);
    return { moved, gives, calm, rest, lumps, heights, taken: view.worn.visible };
  }, AT);
  const [whole, worn] = [0, 1].map((k) => seen.moved.map((m) => m[k]!)) as [number[], number[]];
  // To one side and to the other, and then it stands as before.
  expect(Math.max(...whole)).toBeGreaterThan(0.02);
  expect(Math.min(...whole)).toBeLessThan(-0.01);
  expect(Math.max(...worn)).toBeGreaterThan(0.02);
  expect(whole.at(-1)).toBe(0);
  expect(worn.at(-1)).toBe(0);
  // About to fall, it shakes more than twice as far, the same way first, and comes to rest as well.
  for (const k of [0, 1] as const) {
    const [far, once] = [seen.gives, seen.moved].map((all) => Math.max(...all.map((m) => Math.abs(m[k]))));
    expect(far! / once!).toBeGreaterThan(2);
    expect(seen.gives.at(-1)![k]).toBe(0);
  }
  expect(seen.gives.find(([w]) => w !== 0)![0]).toBeGreaterThan(0);
  // Whoever asked for less motion sees it lean once.
  expect(Math.max(...seen.calm.map(([w]) => w))).toBeGreaterThan(0.02);
  expect(Math.min(...seen.calm.map(([w]) => w))).toBeGreaterThanOrEqual(0);
  expect(seen.rest).toEqual([0, 0]);
  expect(seen.lumps).toBeGreaterThan(60);
  const standing = seen.heights.filter((h) => h >= 0);
  expect(standing.length).toBeGreaterThan(10);
  for (const [i, h] of standing.entries()) if (i) expect(h).toBeLessThanOrEqual(standing[i - 1]!);
  expect(standing[0]! - standing.at(-1)!).toBeGreaterThan(1);
  // Then it costs nothing any more.
  expect(seen.heights.at(-1)).toBe(-1);
  expect(seen.taken).toBe(false);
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
  // Marks make room for the name of the player, which is up at first.
  await frames(page, 40);
  await expect(page.locator('.banner')).toBeHidden();
  /**
   * Lets the game react to something that far off, and tells what was heard, how many degrees each mark is away from where the piece is on the
   * screen, how far the picture jumped and whether the phone shook.
   */
  const after = (dx: number, events: ('sprung' | 'pieceHit' | 'pieceGives' | 'pieceGone' | 'takenDown' | 'trapped' | 'struck')[], night = false, dy = 0) => page.evaluate(({ dx, dy, events, night }) => {
    const g = window.__game;
    const { bump } = g.engine as unknown as { bump: { x: number; y: number } };
    const cues = document.querySelector('.cues')!;
    cues.replaceChildren();
    bump.x = bump.y = 0;
    g.sound.log.length = 0;
    g.sim.state.tick = (night ? 420 : 100) * 30;
    const shaken: unknown[] = [];
    navigator.vibrate = (how) => shaken.push(how) > 0;
    const at = { id: 5, x: g.sim.state.player.x + dx, y: g.sim.state.player.y + dy };
    const list = events.map((type): SimEvent => {
      if (type === 'sprung') return { type, ...at };
      if (type === 'pieceHit') return { type, ...at, kind: 'wall', dx: 1, dy: 0, damage: 22 };
      if (type === 'pieceGives') return { type, ...at, kind: 'wall' };
      if (type === 'trapped' || type === 'struck') return { type: 'keptHit', ...at, dx: 1, dy: 0, damage: 35, dead: false, ...(type === 'trapped' && { trap: true }) };
      return { type: 'pieceGone', ...at, kind: 'wall', broken: type === 'pieceGone' };
    });
    g.engine.onEvents(list);
    g.react(list);
    const marks = [...cues.children].map((el) => {
      const box = el.getBoundingClientRect();
      const b = g.engine.bearing(at.x, at.y);
      const turn = Math.atan2(innerHeight / 2 - (box.y + box.height / 2), box.x + box.width / 2 - innerWidth / 2) - Math.atan2(b.up, b.right);
      return { off: Math.abs((Math.atan2(Math.sin(turn), Math.cos(turn)) * 180) / Math.PI), far: Math.hypot(box.x + box.width / 2 - innerWidth / 2, box.y + box.height / 2 - innerHeight / 2) };
    });
    return { heard: [...g.sound.log], marks, jump: Math.hypot(bump.x, bump.y), shaken: shaken.length };
  }, { dx, dy, events, night });

  for (const type of ['sprung', 'pieceHit', 'pieceGives', 'pieceGone'] as const) {
    for (const [dx, dy] of [[12, 0], [-12, 0], [0, 12], [0, -12], [8, 8], [-8, 8], [3, -11]] as const) {
      const { heard, marks } = await after(dx, [type], false, dy);
      expect(heard, type).toEqual([type === 'pieceHit' ? 'thud' : type === 'pieceGives' ? 'creak' : 'crack']);
      expect(marks, type).toHaveLength(1);
      expect(marks[0]!.far, `${type} at ${dx}, ${dy}`).toBeGreaterThan(150);
      expect(marks[0]!.off, `${type} at ${dx}, ${dy}`).toBeLessThan(15);
    }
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
  // So does a trap, and the phone shakes with it. What the player hits is always felt, also with an arrow.
  for (const [type, away, felt] of [['trapped', 2, true], ['trapped', 12, false], ['struck', 2, true], ['struck', 10, true]] as const) {
    const { heard, jump, shaken } = await after(away, [type], true);
    expect([heard, jump > 0.03, shaken], `${type} ${away}`).toEqual([['hit'], felt, felt ? 1 : 0]);
  }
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
