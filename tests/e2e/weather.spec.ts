import { expect, test, type Page } from '@playwright/test';
import type { Scape } from '../../src/audio/scape.ts';
import type { StructureKind } from '../../src/data/structures.ts';
import type { Weather } from '../../src/data/weather.ts';
import type { Structure } from '../../src/sim/types.ts';
import { holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

/** What rain and fog look like, sound like and say. Their rules are in `tests/sim/weather.test.ts`, and what they cost in `budgets.spec.ts`. */

test.use(ON_ISLAND);

interface Picture { data: Uint8Array; w: number; h: number }
interface Inside {
  weather: { mesh: { geometry: { instanceCount: number } }; reset(): void };
  kept: Map<number, { group: { visible: boolean } }>;
  own: { radius: number };
}
declare const window: Window & TestWindow & {
  __game: { scape: Scape };
  /** Everything where it belongs at once: this weather, at this second of the day. Nobody is about. */
  sky(what: Weather, second?: number): void;
  /** Draws once, without moving time on, and reads the picture. */
  grab(): Picture;
  /** Pixels that clearly differ. */
  differ(a: Picture, b: Picture): number;
  /** The colour at so many metres to the right of the player and up from them, on the ground. */
  colour(at: Picture, right: number, up: number): number[];
  drops(): number;
  /** What the line above the list has said. */
  said: string[];
};

const NOON = 150;
const NIGHT = 400;

async function open(page: Page, size = 1): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => void (m.type() === 'error' && errors.push(m.text())));
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate((level) => {
    const g = window.__game;
    const { engine } = g;
    const inner = engine as unknown as Inside;
    g.play();
    engine.settings.quality = level;
    engine.applyQuality();
    window.__frames(3);
    window.sky = (what, second = 150) => {
      const { state } = g.sim;
      // The first day begins a minute after dawn.
      state.tick += Math.round(((((second - 60 - state.tick / 30) % 480) + 480) % 480) * 30);
      Object.assign(state, { kept: [], animals: [], visits: null });
      g.setWeather(what);
      inner.weather.reset();
      inner.own.radius = 0;
      for (let i = 0; i < 4; i++) engine.render(1, 10, null);
      while (engine.stale) engine.render(1, 10, null);
    };
    window.grab = () => {
      engine.render(1, 0, null);
      const gl = engine.renderer.getContext();
      const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      const data = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return { data, w, h };
    };
    window.differ = (a, b) => {
      let n = 0;
      for (let i = 0; i < a.data.length; i += 4) if ([0, 1, 2].reduce((sum, k) => sum + Math.abs(a.data[i + k]! - b.data[i + k]!), 0) > 24) n++;
      return n;
    };
    window.drops = () => inner.weather.mesh.geometry.instanceCount;
  }, size);
  return errors;
}

test('rain is told ahead, then seen and heard for exactly as long as it falls, and the sign beside the hour says so', async ({ page }) => {
  const errors = await open(page, 0);
  const film = await page.evaluate(() => {
    const g = window.__game;
    window.sky('clear');
    const { state } = g.sim;
    const { scape } = g;
    const sign = document.querySelector<HTMLElement>('.sky')!;
    const shot = (seconds: number) => {
      state.tick += Math.round(seconds * 30);
      // What is around the player is listened to a few times a second.
      window.__frames(10);
      return {
        drops: window.drops(), loud: scape.levels.rain.gain, fog: scape.levels.fog.gain, wind: scape.levels.breeze.gain, sign: sign.checkVisibility() ? sign.textContent! : '', clock: sign.parentElement!.getAttribute('aria-label')!,
        said: [...document.querySelectorAll('.toast')].map((t) => t.textContent!),
      };
    };
    const film: Record<string, ReturnType<typeof shot>> = {};
    film.before = shot(1);
    g.setWeather('rain', true);
    film.told = shot(1);
    film.ahead = shot(27);
    film.first = shot(5);
    film.full = shot(12);
    g.setWeather('clear', true);
    film.ends = shot(1);
    film.last = shot(24);
    film.over = shot(6);
    return film;
  });
  const { before, told, ahead, first, full, ends, last, over } = film as Record<string, (typeof film)[string]> & Record<'before' | 'told' | 'ahead' | 'first' | 'full' | 'ends' | 'last' | 'over', (typeof film)[string]>;
  // Never one without the other.
  for (const [name, s] of Object.entries(film)) expect(s.drops > 0, `${name}: seen and heard`).toBe(s.loud > 0);
  expect([before, told, ahead, over].map((s) => s.drops)).toEqual([0, 0, 0, 0]);
  // It grows, and fades before it ends.
  expect(first.drops).toBeGreaterThan(20);
  expect(first.drops).toBeLessThan(full.drops * 0.8);
  expect(first.loud).toBeLessThan(full.loud * 0.8);
  expect(ends.drops).toBe(full.drops);
  expect(last.drops).toBeLessThan(full.drops * 0.8);
  expect(last.loud).toBeLessThan(full.loud * 0.8);
  // Half a minute to do something about it, in words that say what it will do.
  expect(before.sign).toBe('');
  expect([told.sign, ahead.sign]).toEqual(['Rain soon', 'Rain soon']);
  expect(told.said.filter((t) => t.startsWith('Rain soon'))).toEqual(['Rain soon: cold, no torches']);
  expect(told.clock).toContain('rain soon');
  expect([full.sign, ends.sign, over.sign]).toEqual(['Rain: cold', 'Clearing', '']);
  expect(errors).toEqual([]);
});

test('fog is told ahead, seen and heard likewise, and a game that is opened in the middle of it is in it at once', async ({ page }) => {
  await open(page, 0);
  const seen = await page.evaluate(() => {
    const g = window.__game;
    const sign = document.querySelector<HTMLElement>('.sky')!;
    window.sky('clear');
    const clear = window.grab();
    const { state } = g.sim;
    const at = (seconds: number) => {
      state.tick += Math.round(seconds * 30);
      window.__frames(10);
      return { sign: sign.checkVisibility() ? sign.textContent! : '', loud: g.scape.levels.fog.gain, sight: g.sim.clearFor };
    };
    g.setWeather('fog', true);
    const told = at(1);
    const said = [...document.querySelectorAll('.toast')].map((t) => t.textContent!);
    const half = at(34);
    const there = at(8);
    const copy = new (g.sim.constructor as new (s: object) => typeof g.sim)(JSON.parse(JSON.stringify(state)) as object);
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    (g as unknown as { show(sim: typeof copy): void }).show(copy);
    window.__frames(2);
    const again = { sign: sign.textContent, sight: g.sim.clearFor, said: document.querySelectorAll('.toast').length, changed: window.differ(clear, window.grab()) / (clear.data.length / 4) };
    return { told, said, half, there, again };
  });
  expect(seen.told).toMatchObject({ sign: 'Fog soon', loud: 0, sight: 26 });
  expect(seen.said).toContain('Fog soon: you see less far');
  expect(seen.half.loud).toBeGreaterThan(0);
  expect(seen.half.loud).toBeLessThan(seen.there.loud * 0.8);
  expect(seen.half.sight).toBeGreaterThan(14);
  expect(seen.half.sight).toBeLessThan(24);
  expect(seen.there).toMatchObject({ sign: 'Fog', sight: 11 });
  expect(seen.again).toMatchObject({ sign: 'Fog', sight: 11, said: 0 });
  expect(seen.again.changed).toBeGreaterThan(0.5);
});

test('rain shows by day, and at night where light falls, and falls as far in the same time at any rate of pictures', async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(([noon, night]) => {
    const { engine, sim } = window.__game;
    const { mesh } = (engine as unknown as Inside).weather as unknown as { mesh: { visible: boolean } };
    /** Where the streaks are, and nothing else that moves in the rain: the same moment with them and without. */
    const streaks = () => {
      const all = window.grab();
      mesh.visible = false;
      const none = window.grab();
      mesh.visible = true;
      const { w, h } = all;
      const on = new Uint8Array(w * h);
      let [n, far] = [0, 0];
      for (let i = 0; i < on.length; i++) {
        if ([0, 1, 2].reduce((sum, k) => sum + Math.abs(all.data[i * 4 + k]! - none.data[i * 4 + k]!), 0) <= 24) continue;
        on[i] = 1;
        n++;
        if (Math.abs((i % w) - w / 2) > w * 0.4) far++;
      }
      return { on, w, h, n, far, share: n / on.length };
    };
    type Streaks = ReturnType<typeof streaks>;
    /** The share of the first that is also in the second, if that is moved up by so many pixels. */
    const common = (a: Streaks, b: Streaks, up = 0) => {
      let n = 0;
      for (let y = Math.max(0, up); y < Math.min(a.h, a.h + up); y++) for (let x = 0; x < a.w; x++) n += a.on[y * a.w + x]! & b.on[(y - up) * a.w + x]!;
      return n / a.n;
    };
    window.sky('rain', noon);
    const day = streaks();
    const { time } = engine as unknown as { time: number };
    /** The streaks so many seconds later, after so many pictures. */
    const after = (seconds: number, pictures: number) => {
      Object.assign(engine, { time });
      for (let i = 0; i < pictures; i++) engine.render(1, seconds / pictures, null);
      const s = streaks();
      Object.assign(engine, { time });
      return s;
    };
    // Half a second in 30 pictures and in 15. A streak is somewhere else after it, and in the same place in both.
    const [fine, coarse] = [after(0.5, 30), after(0.5, 15)];
    // So short a time that each is still near where it was: how far down the picture they went, in metres of height.
    const moment = 1 / 50;
    const next = after(moment, 1);
    const metre = (day.h / ((engine.camera.top - engine.camera.bottom) / engine.camera.zoom)) * engine.camera.matrixWorld.elements[5]!;
    let [best, down] = [0, 0];
    for (let up = -Math.round(metre); up <= metre; up++) {
      const c = common(day, next, up);
      if (c > best) [best, down] = [c, up];
    }
    const brief = ({ n, far, share }: Streaks) => ({ n, far, share });
    Object.assign(sim.state.player, { pack: [{ item: 'torch', n: 1, wear: 300 }], weapon: 'torch' });
    window.sky('rain', night);
    return { day: brief(day), stayed: common(day, fine), same: common(fine, coarse), fell: down / metre / moment, best, night: brief(streaks()) };
  }, [NOON, NIGHT] as const);
  console.log(`streaks cover ${(seen.day.share * 100).toFixed(2)}% of the picture by day, ${(seen.night.share * 100).toFixed(2)}% at night; they fall ${seen.fell.toFixed(1)} m/s (${seen.best.toFixed(2)} alike); after half a second ${(seen.stayed * 100).toFixed(1)}% is where a streak was, and ${(seen.same * 100).toFixed(1)}% the same with half the pictures`);
  // Easy to see, and little to draw.
  expect(seen.day.share).toBeGreaterThan(0.004);
  expect(seen.day.share).toBeLessThan(0.05);
  expect(seen.day.far).toBeGreaterThan(50);
  expect(seen.night.n).toBeGreaterThan(300);
  // Out in the dark there is nothing to see it by.
  expect(seen.night.far).toBeLessThan(seen.day.far * 0.1);
  // It falls, and as fast as rain does.
  expect(seen.stayed).toBeLessThan(0.2);
  expect(seen.fell).toBeGreaterThan(10);
  expect(seen.fell).toBeLessThan(20);
  expect(seen.same).toBeGreaterThan(0.98);
});

test('nothing shows through the fog beyond the distance of the rules, by day or beside a fire, and an arm that is raised nearby shows as in clear air', async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(([noon, night]) => {
    const { engine, sim } = window.__game;
    const { state } = sim;
    const p = state.player;
    const inner = engine as unknown as Inside;
    const yaw = engine.cameraYaw;
    /** So many metres to the right of the player on the screen. */
    const beside = (d: number) => ({ x: p.x + Math.cos(yaw) * d, y: p.y - Math.sin(yaw) * d });
    const kept = (d: number, mode: string) => {
      const at = beside(d);
      const facing = Math.atan2(p.y - at.y, p.x - at.x);
      const base = { id: 4000 + Math.round(d * 10), type: 'watcher', area: p.area, ...at, prevX: at.x, prevY: at.y, vx: 0, vy: 0, facing, hp: 60, mode, t: 0.4, until: 9 };
      return base as unknown as (typeof state.kept)[number];
    };
    /** How many pixels a figure at that distance has in this picture. */
    const figure = (what: Weather, second: number, d: number, mode = 'watch') => {
      window.sky(what, second);
      const k = kept(d, mode);
      state.kept = [k];
      for (let i = 0; i < 20; i++) engine.render(1, 0.05, null);
      const shown = engine.shows(k.id);
      const all = window.grab();
      const view = inner.kept.get(k.id)!;
      view.group.visible = false;
      const n = window.differ(all, window.grab());
      view.group.visible = true;
      state.kept = [];
      return { shown, n };
    };
    // One stands on the edge of the picture, so it has to be near enough to the middle: a wide screen shows a little more than 11 m.
    const out = {
      clear: figure('clear', noon, 10.3), near: figure('fog', noon, 8.5), post: figure('fog', noon, 10.4), beyond: figure('fog', noon, 11.2),
      raisedClear: figure('clear', noon, 1.8, 'strike'), raisedFog: figure('fog', noon, 1.8, 'strike'),
      nightClear: figure('clear', night, 1.8, 'strike'), nightFog: figure('fog', night, 1.8, 'strike'),
    };
    // Everything beyond 11 m is one colour, also where a fire burns.
    const edge = (second: number, fire: boolean) => {
      const at = beside(11.6);
      const piece = { id: 7000, kind: 'campfire' as StructureKind, area: p.area, x: Math.floor(at.x), y: Math.floor(at.y), rot: 0, put: {}, done: true, hp: 1e6, solid: false, burns: 1e9 } as Structure;
      state.structures = fire ? [piece] : [];
      sim.base.refresh();
      sim.lamps = fire ? [{ kind: 'campfire', area: p.area, ...at }] : [];
      window.sky('fog', second);
      const { data, w, h } = window.grab();
      // Pixels to a metre across the screen. The column at the edge is as far to the side as it gets.
      const wide = (engine.camera.right - engine.camera.left) / engine.camera.zoom;
      const column = Math.min(w - 2, Math.round(w / 2 + (11.3 / wide) * w));
      let [low, high] = [255, 0];
      for (let y = Math.floor(h * 0.3); y < h * 0.7; y++) for (const k of [0, 1, 2]) {
        const v = data[(y * w + column) * 4 + k]! - data[(Math.floor(h * 0.5) * w + column) * 4 + k]!;
        low = Math.min(low, v);
        high = Math.max(high, v);
      }
      return { spread: high - low, reach: ((column - w / 2) / w) * wide };
    };
    return { ...out, day: edge(noon, false), fire: edge(night, true) };
  }, [NOON, NIGHT] as const);
  console.log(JSON.stringify(seen));
  expect(seen.clear.shown).toBe(true);
  expect(seen.near.shown).toBe(true);
  expect(seen.near.n).toBeGreaterThan(seen.clear.n * 0.5);
  // By day a Watcher stands up to 10.4 m away.
  expect(seen.post.shown).toBe(true);
  expect(seen.post.n).toBeGreaterThan(200);
  expect(seen.beyond).toEqual({ shown: false, n: 0 });
  // Whoever is about to strike can be seen as well as ever.
  expect(seen.raisedClear.n).toBeGreaterThan(300);
  expect(seen.raisedFog.n).toBeGreaterThan(seen.raisedClear.n * 0.85);
  expect(seen.nightFog.n).toBeGreaterThan(seen.nightClear.n * 0.85);
  for (const s of [seen.day, seen.fire]) {
    expect(s.reach).toBeGreaterThan(11);
    expect(s.spread).toBeLessThanOrEqual(6);
  }
});

test('a collector shows how full it is, and the rain fills it before the eyes of the player', async ({ page }) => {
  await open(page, 3);
  const seen = await page.evaluate(() => {
    const { engine, sim } = window.__game;
    const { state } = sim;
    const p = state.player;
    window.sky('clear');
    const piece = { id: 7000, kind: 'collector', area: p.area, x: Math.floor(p.x) + 2, y: Math.floor(p.y) - 1, rot: 0, put: {}, done: true, hp: 60, solid: true, water: 0, since: state.tick } as Structure;
    state.structures = [piece];
    sim.base.refresh();
    const at = (water: number) => {
      piece.water = water;
      // Nothing else may move meanwhile, or that would be what differs.
      engine.render(1, 0, null);
      return window.grab();
    };
    at(0);
    const looks = [0, 1, 3, 5].map(at);
    const still = window.differ(at(5), at(5));
    const steps = looks.slice(1).map((s, i) => window.differ(looks[i]!, s));
    Object.assign(piece, { water: 0, since: state.tick });
    window.sky('rain');
    piece.water = 0;
    piece.since = state.tick;
    state.tick += 41 * 30;
    window.__frames(2);
    return { still, steps, water: piece.water };
  });
  console.log(JSON.stringify(seen));
  expect(seen.still).toBe(0);
  for (const n of seen.steps) expect(n).toBeGreaterThan(20);
  expect(seen.water).toBeCloseTo(5, 1);
});

test('the torch gutters before the rain puts it out, and the end of it is seen, heard and said', async ({ page }) => {
  await open(page, 0);
  const seen = await page.evaluate((night) => {
    const g = window.__game;
    const { engine, sim } = g;
    const p = sim.state.player;
    Object.assign(p, { pack: [{ item: 'torch', n: 1, wear: 300 }, { item: 'spear', n: 1 }], weapon: 'torch', soaked: 0 });
    window.sky('rain', night);
    const sum = () => window.grab().data.reduce((n, v, i) => (i % 4 === 3 ? n : n + v), 0);
    const bright = sum();
    p.soaked = 38;
    for (let i = 0; i < 4; i++) engine.render(1, 10, null);
    const weak = sum();
    const heard: string[] = [];
    const { sound } = g as unknown as { sound: { play(name: string, o?: object): void } };
    const play = sound.play.bind(sound);
    sound.play = (name, o) => (heard.push(name), play(name, o));
    p.soaked = 39.99;
    window.__frames(3);
    for (let i = 0; i < 4; i++) engine.render(1, 10, null);
    return { bright, weak, out: sum(), heard, said: [...document.querySelectorAll('.toast')].map((t) => t.textContent!), weapon: p.weapon };
  }, NIGHT);
  expect(seen.weak).toBeLessThan(seen.bright * 0.95);
  expect(seen.out).toBeLessThan(seen.weak);
  expect(seen.heard).toContain('fizzle');
  expect(seen.said).toContain('The rain put out your torch. Spear in hand');
  expect(seen.weapon).toBe('spear');
});

test('a call in the fog gives nobody away beyond the distance of the rules, and in clear air at night it does', async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(([noon, night]) => {
    const { engine, sim } = window.__game;
    const { state } = sim;
    const p = state.player;
    const inner = engine as unknown as Inside;
    const yaw = engine.cameraYaw;
    /** How many pixels show of one so many metres to the right on the screen, a moment after it called. */
    const calls = (what: Weather, second: number, d: number) => {
      window.sky(what, second);
      const at = { x: p.x + Math.cos(yaw) * d, y: p.y - Math.sin(yaw) * d };
      const k = { id: 5000 + Math.round(d * 10), type: 'caller', area: p.area, ...at, prevX: at.x, prevY: at.y, vx: 0, vy: 0, facing: 0, hp: 60, mode: 'watch', t: 0.4, until: 9 } as unknown as (typeof state.kept)[number];
      state.kept = [k];
      for (let i = 0; i < 20; i++) engine.render(1, 0.05, null);
      engine.onEvents([{ type: 'keptCall', id: k.id, x: k.x, y: k.y, seconds: 1 }]);
      engine.render(1, 0.2, null);
      const all = window.grab();
      const { group } = inner.kept.get(k.id)!;
      group.visible = false;
      const n = window.differ(all, window.grab());
      group.visible = true;
      state.kept = [];
      return n;
    };
    return { clear: calls('clear', night, 11.3), day: calls('fog', noon, 11.3), night: calls('fog', night, 11.3), near: calls('fog', night, 9) };
  }, [NOON, NIGHT] as const);
  console.log(JSON.stringify(seen));
  expect(seen.clear).toBeGreaterThan(50);
  expect(seen.near).toBeGreaterThan(100);
  expect([seen.day, seen.night]).toEqual([0, 0]);
});

test('the bag says why a wet torch does not light', async ({ page }) => {
  await open(page, 0);
  await page.evaluate(() => {
    const p = window.__game.sim.state.player;
    window.sky('rain');
    Object.assign(p, { pack: [{ item: 'torch', n: 1, wear: 300 }], weapon: null, soaked: 40 });
    window.__frames(2);
  });
  await page.locator('[data-b="bag"]').tap();
  await page.locator('[data-item="torch"]').tap();
  await page.getByRole('button', { name: 'Take in hand' }).tap();
  await expect(page.getByText('Too wet: find a roof')).toBeVisible();
  expect(await page.evaluate(() => window.__game.sim.state.player.weapon)).toBeNull();
});

test('so does the page where a new one was made, and it says that it is in the hand only once it is', async ({ page }) => {
  // A small phone, where the line is shortest.
  await page.setViewportSize({ width: 568, height: 320 });
  await open(page, 0);
  await page.evaluate(() => {
    const p = window.__game.sim.state.player;
    window.sky('rain');
    Object.assign(p, { pack: [{ item: 'wood', n: 5 }, { item: 'resin', n: 5 }, { item: 'fibre', n: 5 }], weapon: null, soaked: 40 });
    window.__frames(2);
  });
  await page.locator('[data-b="bag"]').tap();
  await page.locator('[data-tab="craft"]').tap();
  // Some phones have a wider font than this machine.
  await page.evaluate(() => void (document.body.style.cssText = 'letter-spacing: 0.06em; font-family: "DejaVu Sans"'));
  // Written down, because a line stands for only three seconds, and a slow machine might look too late.
  await page.evaluate(() => {
    window.said = [];
    const line = document.querySelector('.caption')!;
    new MutationObserver(() => window.said.push(line.textContent! + (line.classList.contains('not') ? ' (refused)' : '') + (line.scrollWidth > line.clientWidth ? ' (cut off)' : ''))).observe(line, { childList: true, characterData: true, subtree: true });
  });
  const take = async () => {
    await page.evaluate(() => void (window.said = []));
    await page.getByRole('button', { name: 'Take in hand' }).tap();
    await expect.poll(() => page.evaluate(() => window.said.length)).toBeGreaterThan(0);
    return page.evaluate(() => ({ said: window.said, held: window.__game.sim.state.player.weapon }));
  };
  await page.locator('[data-recipe="torch"]').tap();
  await page.locator('[data-do="make"]').tap();
  const wet = await take();
  expect(wet.held).toBeNull();
  expect(wet.said).toContain('Too wet: find a roof (refused)');
  expect(wet.said.filter((t) => t.startsWith('Torch in hand'))).toEqual([]);
  // It has dried.
  await page.evaluate(() => void (window.__game.sim.state.player.soaked = 0));
  const dry = await take();
  expect(dry.held).toBe('torch');
  expect(dry.said).toContain('Torch in hand');
});

for (const [width, height, left] of [[915, 412, false], [740, 360, true], [568, 320, false], [568, 260, true]] as const) {
  test(`the sign covers nothing on ${width}x${height}${left ? ', for the left hand' : ''}`, async ({ page }) => {
    // Before the game goes full screen.
    await page.setViewportSize({ width, height });
    await open(page, 0);
    const over = await page.evaluate((left) => {
      const g = window.__game;
      if (left) document.querySelector('.hud')!.classList.add('lefty');
      window.sky('clear');
      g.sim.state.player.needs = { thirst: 10, warmth: 10, hunger: 10 };
      const out: string[] = [];
      const words: string[] = [];
      const look = (what: Weather, soon: boolean) => {
        g.setWeather(what, soon);
        window.__frames(3);
        const sign = document.querySelector<HTMLElement>('.sky')!;
        words.push(sign.textContent!);
        const a = sign.getBoundingClientRect();
        if (a.right > innerWidth || a.width < 40 || parseFloat(getComputedStyle(sign).fontSize) < 16) out.push(`${sign.textContent}: ${a.width} wide to ${a.right}`);
        for (const e of document.querySelectorAll<HTMLElement>('.bar, .need, .toast, .btn, .clock > :not(.sky)')) {
          if (!e.checkVisibility()) continue;
          const b = e.getBoundingClientRect();
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`${sign.textContent} over ${e.className} ${e.textContent}`);
        }
      };
      g.hud.toast('The rain put out your torch. Machete in hand');
      look('rain', true);
      look('rain', false);
      look('clear', true);
      look('fog', false);
      return { out, words };
    }, left);
    expect(over.words).toEqual(['Rain soon', 'Rain: cold', 'Clearing', 'Fog']);
    expect(over.out).toEqual([]);
  });
}
