import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { SITES } from '../../src/data/island.ts';
import { RUIN } from '../../src/data/ruins.ts';
import type { Weather } from '../../src/data/weather.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { Input } from '../../src/sim/types.ts';
import { compare, countGl, holdFrames, holdMessages, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

/** What is left of those who have died: that it is a ruin at first sight and only from the landing on, what a journal opens, where it leads, and what five ruins cost. */

declare const window: Window & TestWindow;
type Ground = { terrain: { waiting: boolean } };
test.use(ON_ISLAND);
test.setTimeout(300_000);

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles', number>;
const SITE = SITES.find((s) => s.region === 'fen')!;
const frames = (page: Page, n: number, ms?: number) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const tick = (page: Page) => page.evaluate(() => window.__game.sim.state.tick);

/** A square camp around a place in the fen, with the player in it. Nobody comes, and the clock says when it is. */
async function camp(page: Page, draw: boolean): Promise<void> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.goto('/');
  await button(page, 'Play').tap();
  await frames(page, 3);
  await page.evaluate(({ x: X, y: Y }) => {
    const { engine, sim } = window.__game;
    const { state } = sim;
    Object.assign(state, { kept: [], animals: [], visits: null, tick: 100 * 30 });
    for (const n of sim.area.nodes) if (Math.hypot(n.x - X, n.y - Y) < 9) sim.nodeChange('island', n.tile).back = 1e9;
    const add = (kind: string, dx: number, dy: number, more = {}) => state.structures.push({ id: sim.id(), kind, area: 'island', x: X + dx, y: Y + dy, rot: 0, put: { wood: 4 }, done: true, solid: true, hp: 1e6, ...more } as never);
    for (let i = -4; i <= 4; i++) {
      add('wall', i, -4);
      add(i ? 'wall' : 'gate', i, 4);
      if (Math.abs(i) < 4) {
        add('stoneWall', -4, i);
        add('stoneWall', 4, i);
      }
    }
    add('shelter', -3, -3);
    add('campfire', 0, -2, { burns: 1e6 });
    add('workbench', 2, -3);
    add('storage', 2, 1, { box: [{ item: 'wood', n: 5 }, { item: 'stone', n: 5 }] });
    sim.base.refresh();
    Object.assign(state.player, { x: X + 0.5, y: Y + 1.5, prevX: X + 0.5, prevY: Y + 1.5, vx: 0, vy: 0 });
    engine.setSim(sim);
    do engine.render(1, 10, null); while ((engine as unknown as Ground).terrain.waiting);
  }, SITE);
}

/** Ends the life of whoever is there, and goes on with the button of the page. */
async function end(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { player: p } = window.__game.sim.state;
    Object.assign(p, { hp: 0.001, captured: true });
    p.needs.thirst = 0;
  });
  await frames(page, 60);
  await expect(button(page, 'Next survivor')).toBeVisible();
}
const pieces = (page: Page) => page.evaluate(() => JSON.stringify(window.__game.sim.state.structures));
/** To the journal that lies there, and one press of the large button. */
async function read(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { x, y, area } = sim.state.fallen.at(-1)!.journal;
    const free = ([dx, dy]: number[]) => !sim.area.solid[Math.floor(y + dy!) * sim.area.w + Math.floor(x + dx!)] && !sim.base.blocks(sim.area, Math.floor(y + dy!) * sim.area.w + Math.floor(x + dx!), 'player');
    const [dx, dy] = [[0, 0.9], [0.9, 0], [-0.9, 0], [0, -0.9]].find(free)! as [number, number];
    Object.assign(sim.state, { kept: [], animals: [], packs: [] });
    sim.state.fallen.at(-1)!.dwellers = [];
    Object.assign(sim.state.player, { area, x: x + dx, y: y + dy, prevX: x + dx, prevY: y + dy, vx: 0, vy: 0, facing: Math.atan2(-dy, -dx) });
  });
  await frames(page, 4);
  const main = page.locator('.btn.main');
  await expect(main).toHaveAttribute('aria-label', /^Read/);
  const at = (await main.boundingBox())!;
  await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await frames(page, 6);
  await expect(page.locator('.journal')).toBeVisible();
}

test('the camp stays as it is until somebody else comes ashore, and then it is a ruin whose journal stops the game and marks the remains on the map', async ({ page }) => {
  await camp(page, false);
  const [name, before] = await page.evaluate(() => [window.__game.sim.state.player.name, window.__game.sim.state.structures.length] as const);
  const was = await pieces(page);
  await end(page);
  await frames(page, 60);
  expect(JSON.parse(await pieces(page))).toHaveLength(before);
  expect(await page.evaluate(() => window.__game.sim.state.structures.some((s) => s.ruin))).toBe(false);
  expect((JSON.parse(was) as { hp: number }[]).length).toBe(before);
  await button(page, 'Next survivor').tap();
  await frames(page, 4);
  const left = await page.evaluate(() => window.__game.sim.state.structures.map((s) => s.ruin));
  expect(left.length).toBeLessThan(before);
  expect(new Set(left)).toEqual(new Set([1]));

  await read(page);
  const sheet = page.locator('.journal');
  await expect(sheet.getByRole('heading')).toHaveText(name);
  await expect(sheet).toContainText('Died of thirst on the first day, in the Drowned Fen.');
  await expect(sheet).toContainText('on your map now');
  expect((await sheet.locator('.scroll').innerText()).split(/\s+/).length).toBeLessThan(90);
  // The game waits for whoever reads.
  const now = await tick(page);
  await frames(page, 90);
  expect(await tick(page)).toBe(now);
  await button(page, 'See the map').tap();
  await frames(page, 3);
  const pin = page.locator('.pin.rest');
  await expect(pin).toHaveCount(1);
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.menu')).toContainText(name);
  // They may never have left one.
  await expect(page.locator('.menu')).toContainText('The remains lie here. There is no bag here.');
  // Unless somebody else has left theirs, or the player.
  for (const [mine, says] of [[false, 'The bag here is somebody else’s.'], [true, 'The bag here is yours.']] as const) {
    await page.evaluate((mine) => {
      const { fallen: [f], packs, player } = window.__game.sim.state;
      const carried = [{ item: 'wood' as const, n: 2 }];
      packs.splice(0, packs.length, { id: 9001, area: f!.area, x: f!.x + 1, y: f!.y, pack: carried, weapon: null, quick: null });
      player.lost = mine ? { pack: 9001, carried } : null;
    }, mine);
    // Once to let go of the mark, and once to choose it again.
    await pin.tap();
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    await pin.tap();
    await expect(page.locator('.menu')).toContainText(`The remains lie here. ${says}`);
  }
  await page.evaluate(() => {
    window.__game.sim.state.packs = [];
    window.__game.sim.state.player.lost = null;
  });
  expect(await tick(page)).toBe(now);
  // And the map still knows it after the game was closed.
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.reload();
  await button(page, 'Continue').tap();
  await frames(page, 3);
  await page.getByRole('button', { name: 'Bag' }).first().tap();
  await page.locator('[data-tab=map]').tap();
  await expect(page.locator('.pin.rest')).toHaveCount(1);
});

test('the journal closes with its button and with the back button of the phone, and does not open again by itself, but whenever somebody wants to read it once more', async ({ page }) => {
  await camp(page, false);
  await end(page);
  await button(page, 'Next survivor').tap();
  await frames(page, 4);
  for (const how of ['button', 'back', 'button'] as const) {
    await read(page);
    // Escape is the desktop's back gesture: the browser gives it to the same watcher.
    if (how === 'button') await button(page, 'Close').tap();
    else await page.keyboard.press('Escape');
    await expect(page.locator('.journal')).toBeHidden();
    const now = await tick(page);
    await frames(page, 30);
    expect(await tick(page)).toBeGreaterThan(now);
    await expect(page.locator('.journal')).toBeHidden();
  }
});

test('a box of a ruin says what it is, and once it is mended on its own page it is the player’s and stands in their journal', async ({ page }) => {
  // The smallest phone, on which a longer title would push the places of the box down.
  await page.setViewportSize({ width: 568, height: 260 });
  await camp(page, false);
  await page.evaluate(({ x, y }) => {
    const { sim } = window.__game;
    const { state } = sim;
    // It stands alone in front of them, with what it takes in the bag.
    state.structures = state.structures.filter((s) => s.kind === 'storage');
    Object.assign(state.structures[0]!, { x, y, ruin: 1, hp: 60 });
    sim.base.refresh();
    Object.assign(state.player, { facing: -Math.PI / 2, pack: [{ item: 'wood', n: 20 }] });
  }, SITE);
  await frames(page, 4);
  const main = page.locator('.btn.main');
  await expect(main).toHaveAttribute('aria-label', /^Open/);
  const at = (await main.boundingBox())!;
  await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  const box = page.locator('.hold.box');
  for (let i = 0; i < 20 && !(await box.isVisible()); i++) await frames(page, 4);
  await expect(box.getByRole('heading')).toHaveText('Ruined box');
  // It takes nothing, and says so before anybody tries.
  const bag = page.locator('.hold.bag');
  const inside = await box.locator('button.tile').count();
  await expect(bag.locator('p')).toHaveText('Repair the box to put things in');
  await bag.locator('button.tile').first().tap();
  await expect(box.locator('p')).toHaveText('Repair it first');
  await expect(box.locator('button.tile')).toHaveCount(inside);
  const top = (await box.locator('.tiles').boundingBox())!.y;
  const mend = page.locator('.menu [data-do=mend]');
  for (let i = 0; i < 9 && (await mend.isVisible()); i++) await mend.tap();
  await expect(box.getByRole('heading')).toHaveText('Storage box');
  await expect(box).toContainText('yours now');
  await expect(bag.locator('p')).toHaveText('Tap to put in the box');
  expect((await box.locator('.tiles').boundingBox())!.y).toBe(top);
  await button(page, 'Close').tap();
  await frames(page, 2);
  await end(page);
  await button(page, 'Next survivor').tap();
  await frames(page, 4);
  await read(page);
  await expect(page.locator('.journal .scroll')).toContainText(/one piece/);
});

test('whoever fell in a cave is marked at its mouth, and there is no map to turn to down there', async ({ page }) => {
  await camp(page, false);
  await page.evaluate(() => {
    const { sim } = window.__game;
    sim.state.structures = [];
    sim.base.refresh();
    const { player: p } = sim.state;
    // By the mouth, as anybody gets there.
    const { mouth } = sim.area.places.find((o) => o.id === 'tidewell')!;
    Object.assign(p, { x: mouth!.x, y: mouth!.y, prevX: mouth!.x, prevY: mouth!.y });
  });
  await frames(page, 2);
  const main = (await page.locator('.btn.main').boundingBox())!;
  await page.touchscreen.tap(main.x + main.width / 2, main.y + main.height / 2);
  for (let i = 0; i < 20 && (await page.evaluate(() => window.__game.sim.state.player.area)) === 'island'; i++) await frames(page, 5);
  expect(await page.evaluate(() => window.__game.sim.state.player.area)).toBe('tidewell');
  await frames(page, 30);
  await end(page);
  await button(page, 'Next survivor').tap();
  await frames(page, 4);
  await read(page);
  await expect(page.locator('.journal')).toContainText('in the Tidewell');
  await expect(button(page, 'See the map')).toHaveCount(0);
  await button(page, 'Close').tap();
  await frames(page, 2);
  await page.evaluate(() => {
    const { player: p } = window.__game.sim.state;
    Object.assign(p, { area: 'island', x: p.ashore.x, y: p.ashore.y, prevX: p.ashore.x, prevY: p.ashore.y });
  });
  await frames(page, 3);
  await page.getByRole('button', { name: 'Bag' }).first().tap();
  await page.locator('[data-tab=map]').tap();
  const pin = page.locator('.pin.rest');
  const { width, height } = (await pin.boundingBox())!;
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(24);
  await pin.tap();
  await expect(page.locator('.menu')).toContainText('In the Tidewell');
  // The only way there is through the mouth. Once that is found as well, one mark stands beside the other, so that both can be seen.
  await page.evaluate(() => void window.__game.sim.state.known.found.push('tidewell'));
  await page.locator('[data-tab=bag]').tap();
  await page.locator('[data-tab=map]').tap();
  const [rest, mouth] = await Promise.all(['.pin.rest', '.pin[data-place=tidewell]'].map(async (which) => {
    const o = (await page.locator(which).boundingBox())!;
    return { x: o.x + o.width / 2, y: o.y + o.height / 2 };
  }));
  expect(Math.hypot(rest!.x - mouth!.x, rest!.y - mouth!.y)).toBeLessThan(40);
});

test('a ruin is plainly none of the player’s own camps, whole or broken in a raid, by day, at night and in the rain', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await camp(page, true);
  const picture = async (how: 'whole' | 'broken' | 'ruin', time: number, weather: Weather) => {
    await page.evaluate(([how, time, weather]) => {
      const { engine, sim } = window.__game;
      const { state } = sim;
      Object.assign(state, { tick: (time as number) * 30, fallen: [], packs: [], traces: [] });
      for (const s of state.structures) {
        s.hp = how === 'whole' ? 1e6 : 45;
        if (how === 'ruin') s.ruin = 1;
        else delete s.ruin;
        if (s.kind === 'campfire') s.burns = 0;
      }
      sim.base.refresh();
      window.__game.setWeather(weather as 'rain');
      engine.setSim(sim);
      do engine.render(1, 10, null); while ((engine as unknown as Ground).terrain.waiting);
      for (let i = 0; i < 4; i++) engine.render(1, 0.001, null);
    }, [how, time, weather] as const);
    return page.locator('canvas').first().screenshot();
  };
  // At night only the light around the player shows anything: that is a tenth of the picture.
  for (const [time, weather, shows] of [[100, 'clear', 1], [100, 'rain', 1], [330, 'clear', 0.15]] as const) {
    const [whole, broken, ruin, again] = [await picture('whole', time, weather), await picture('broken', time, weather), await picture('ruin', time, weather), await picture('ruin', time, weather)];
    const [a, b, same, raid] = [await compare(page, whole, ruin), await compare(page, broken, ruin), await compare(page, ruin, again), await compare(page, whole, broken)];
    console.log(`${time} s, ${weather}: whole and ruin ${(a.changed * 100).toFixed(1)} %, broken and ruin ${(b.changed * 100).toFixed(1)} %, whole and broken ${(raid.changed * 100).toFixed(1)} %, twice the same ${(same.changed * 100).toFixed(1)} %`);
    // The camp fills about a sixth of the picture.
    expect(a.changed).toBeGreaterThan(0.08 * shows);
    expect(b.changed).toBeGreaterThan(0.07 * shows);
    // A ruin is no further step of being broken. In the dark, the lower tops of broken walls count for as much as what grows on them.
    if (shows === 1) expect(b.changed).toBeGreaterThan(raid.changed);
    expect(same.changed).toBeLessThan(b.changed / 2);
  }
});

test('five ruins close together, with everything that lies in them, stay inside the budgets and cost next to no draw calls', async ({ page }) => {
  await camp(page, false);
  const s = await page.evaluate(({ most, x: X, y: Y }) => {
    const { engine, sim } = window.__game;
    const { state } = sim;
    const gl = window.__gl;
    engine.settings.quality = 3;
    engine.applyQuality();
    // When the sun is low, and shadows reach into the picture from farthest away.
    state.tick = 289 * 30;
    const count = () => {
      for (let i = 0; i < 6; i++) engine.render(1, 10, null);
      while ((engine as unknown as Ground).terrain.waiting) engine.render(1, 10, null);
      gl.calls = gl.triangles = 0;
      engine.render(1, 0.001, null);
      return { calls: gl.calls, triangles: gl.triangles };
    };
    const model = structuredClone(state.structures);
    state.structures = [];
    sim.base.refresh();
    const without = count();
    const p = state.player;
    for (let n = 1; n <= most; n++) {
      const [dx, dy] = [[0, 0], [9, 2], [-9, -2], [2, -9], [-2, 9]][n - 1]! as [number, number];
      const at = { area: 'island' as const, x: X + dx + 1.5, y: Y + dy + 1.5 };
      state.structures.push(...model.filter((_, i) => i % 9 < 5).map((o) => ({ ...o, id: sim.id(), x: o.x + dx, y: o.y + dy, hp: 20, ruin: n })));
      state.fallen.push({
        nth: n, name: `N ${n}`, look: p.look, ashore: p.ashore, until: 9, cause: 'kept', ...at, bags: [], shore: 'coast', region: 'fen', home: { area: 'island', x: X + dx, y: Y + dy, r: 8, region: 'fen', kinds: ['wall'] }, left: 'ruin', dwellers: [], ring: [],
        journal: { ...at, x: at.x - 1.5, read: false }, deeds: p.deeds,
      });
      state.packs.push({ id: sim.id(), ...at, y: at.y + 0.5, pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null });
    }
    sim.base.refresh();
    return { without, with: count(), n: state.structures.length };
  }, { most: RUIN.most, ...SITE });
  console.log(`${s.n} pieces in five ruins: ${s.without.calls} draw calls and ${s.without.triangles} triangles without them, ${s.with.calls} and ${s.with.triangles} with them`);
  expect(s.n).toBeGreaterThan(90);
  expect(s.with.triangles).toBeGreaterThan(s.without.triangles + 20_000);
  expect(s.with.calls - s.without.calls).toBeLessThanOrEqual(3);
  expect(s.with.calls).toBeLessThanOrEqual(budgets.drawCalls);
  expect(s.with.triangles).toBeLessThanOrEqual(budgets.triangles);
});

test('coming to a ruin is said, and those who live in it are heard and marked at the edge before they are in the picture', async ({ page }) => {
  await camp(page, false);
  await end(page);
  await button(page, 'Next survivor').tap();
  // In fog there are no marks for what is out of sight, and some games have it roll in on the way (tests/e2e/fog.spec.ts is about that).
  await page.evaluate(() => window.__game.setWeather('clear'));
  await frames(page, 4);
  await holdMessages(page);
  const steps = await page.evaluate(({ ways, ...site }) => {
    const { sim } = window.__game;
    const { state, area } = sim;
    state.fallen[0]!.dwellers = ['watcher', 'watcher'];
    Object.assign(state, { kept: [], animals: [], visits: { lull: -1e6 }, quiet: 0 });
    // As one gets there on foot, from beyond the end of a path that leads to the place.
    const far = (o: { x: number; y: number }) => Math.hypot(o.x - site.x, o.y - site.y);
    const from = area.places.map(({ x, y }) => ({ x, y })).filter((o) => far(o) > 40).sort((o, u) => far(o) - far(u));
    for (const o of from) {
      const way = sim.paths.find(area, o, { x: ways[0]![0] + 0.5, y: ways[0]![1] + 0.5 }, { near: 3, limit: 1e6 });
      const on = way && sim.paths.find(area, way.at(-1)!, site, { near: 1, limit: 1e6 });
      if (on) return [...way, ...on].filter((u) => far(u) < 36);
    }
    return [];
  }, SITE);
  expect(steps.length).toBeGreaterThan(20);
  // They go there on their own feet: the first call comes with the very step that brings them near enough.
  await page.evaluate((steps) => {
    const { controls, sim } = window.__game as unknown as { controls: { take(yaw: number): Input }; sim: Sim };
    const { player: p } = sim.state;
    Object.assign(p, { ...steps[0]!, prevX: steps[0]!.x, prevY: steps[0]!.y, vx: 0, vy: 0 });
    let next = 1;
    const take = controls.take.bind(controls);
    controls.take = (yaw) => {
      p.hp = 100;
      while (next < steps.length - 1 && Math.hypot(steps[next]!.x - p.x, steps[next]!.y - p.y) < 0.6) next++;
      const { x, y } = { x: steps[next]!.x - p.x, y: steps[next]!.y - p.y };
      const d = Math.hypot(x, y) || 1;
      return { ...take(yaw), move: { x: x / d, y: y / d } };
    };
  }, steps);
  let heard = false;
  let shown = false;
  const said = page.getByText(/^The ruined camp of/);
  for (let i = 0; i < 120 && !(shown && (await said.count())); i++) {
    // After every single frame: a mark stays for a moment of real time, and on a slow machine that is over after one or two of them.
    [heard, shown] = await page.evaluate(([heard, shown]: readonly [boolean, boolean]) => {
      const { engine, sim } = window.__game;
      for (let k = 0; k < 6; k++) {
        window.__frames(1);
        const { player: p, kept } = sim.state;
        shown ||= kept.some((k) => engine.shows(k.id) && Math.hypot(k.x - p.x, k.y - p.y) < 9);
        if (!shown) heard ||= kept.length > 0 && document.querySelector('.cues i[data-look=sign]') !== null;
      }
      return [heard, shown] as const;
    }, [heard, shown] as const);
  }
  expect(heard).toBe(true);
  expect(shown).toBe(true);
  await expect(said).toHaveCount(1);
});
