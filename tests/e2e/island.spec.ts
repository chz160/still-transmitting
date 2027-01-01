import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { LANDINGS, SITES } from '../../src/data/island.ts';
import { BARRIERS, PLACES } from '../../src/data/places.ts';
import { REGION_IDS, REGIONS } from '../../src/data/regions.ts';
import { BEACON } from '../../src/data/beacon.ts';
import { TIME } from '../../src/data/light.ts';
import { BEDS } from '../../src/data/sounds.ts';
import type { PlaceId } from '../../src/data/places.ts';
import type { Region } from '../../src/data/needs.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { SHOWN } from '../../src/render/models/worn.ts';
import { MANY_LOOKS } from '../helpers/looks.ts';

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'buildChunkMs', number>;

test.use(ON_ISLAND);

declare const window: Window & TestWindow;

/** Opens the game with its frames in the test's hands. */
async function start(page: Page, draw = false): Promise<void> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate(() => {
    window.__game.play();
    window.__frames(2);
  });
}

/** Puts the player somewhere at a time of day, alone and well, and lets the game run for a moment. */
async function visit(page: Page, x: number, y: number, o: { time?: number; turn?: number; torch?: boolean; frames?: number } = {}): Promise<void> {
  await page.evaluate(({ x, y, time, turn, torch, frames, start }) => {
    const { sim, engine } = window.__game;
    const p = sim.state.player;
    Object.assign(p, { x, y, prevX: x, prevY: y, hp: 100 });
    Object.assign(p.needs, { thirst: 100, hunger: 100, warmth: 100 });
    sim.state.kept = [];
    // A crab at the entrance would take the button, and where they are is different in every game.
    sim.state.animals = [];
    sim.state.visits = null;
    if (torch) {
      p.pack.push({ item: 'torch', n: 1, wear: 300 });
      p.weapon = 'torch';
    }
    sim.state.tick = Math.round((time - start) * 30);
    const { swing } = engine as unknown as { swing: { jump(quarters: number): void } };
    swing.jump(turn);
    const { terrain } = engine as unknown as { terrain: { waiting: boolean } };
    const { skip } = window.__gl;
    window.__gl.skip = true;
    // The camera and the light of the region arrive, and all of the ground.
    for (let i = 0; i < 8; i++) engine.render(1, 10, null);
    while (terrain.waiting) engine.render(1, 10, null);
    window.__gl.skip = skip;
    window.__frames(frames);
  }, { x, y, time: o.time ?? 120, turn: o.turn ?? 0, torch: o.torch ?? false, frames: o.frames ?? 12, start: TIME.start });
}
const land = (r: Region) => [LANDINGS[r].x + 0.5, LANDINGS[r].y + 0.5] as const;

test('a new game starts on the island, and tests can ask for the small map', async ({ page }) => {
  await start(page);
  const where = () => page.evaluate(() => ({ area: window.__game.sim.area.id, w: window.__game.sim.area.w }));
  expect(await where()).toEqual({ area: 'island', w: 208 });
  await page.goto('/?map=test');
  expect((await where()).area).toBe('test');
});

test('running across the island never builds more than one piece of ground in a frame, and none is missing in any corner of the picture', async ({ page }) => {
  await start(page);
  const run = await page.evaluate(() => {
    const { sim, engine } = window.__game;
    window.__game.pause();
    const p = sim.state.player;
    const { terrain } = engine as unknown as { terrain: { waiting: boolean; chunks: Map<number, unknown> } };
    // From the first beach to the camp, over the ridge and down through the fen, at a run and at 30 frames a second
    const way = [[106, 176], [106, 112], [60, 63], [100, 50], [131, 44], [153, 64], [168, 100], [156, 148], [106, 176]] as const;
    const frames: { ms: number; built: number; late: boolean }[] = [];
    /** Whether there is no ground at a point of the picture, given from -1 to 1 both ways. Beyond the edge of the map there never is any. */
    const missing = (right: number, up: number): boolean => {
      const { camera: c } = engine;
      const m = c.matrixWorld.elements;
      const from = [0, 1, 2].map((i) => m[12 + i]! + (m[i]! * right * c.right + m[4 + i]! * up * c.top) / c.zoom);
      // Down the line of sight to the height of the player's feet. The camera looks along its own -z.
      const feet = sim.area.height[Math.floor(p.y) * sim.area.w + Math.floor(p.x)]! / 2;
      const t = (from[1]! - feet) / m[9]!;
      const [x, y] = [from[0]! - m[8]! * t, from[2]! - m[10]! * t];
      if (x < 0 || y < 0 || x >= sim.area.w || y >= sim.area.h) return false;
      return !terrain.chunks.has(Math.floor(y / 16) * 1000 + Math.floor(x / 16));
    };
    for (let go = 0; go < 3; go++) {
      Object.assign(p, { x: way[0][0], y: way[0][1], prevX: way[0][0], prevY: way[0][1] });
      do engine.render(1, 10, null);
      while (terrain.waiting);
      let n = 0;
      for (let k = 1; k < way.length; k++) {
        const [from, to] = [way[k - 1]!, way[k]!];
        const far = Math.hypot(to[0] - from[0], to[1] - from[1]);
        // The picture runs ahead of whoever runs.
        Object.assign(p, { vx: ((to[0] - from[0]) / far) * 5.4, vy: ((to[1] - from[1]) / far) * 5.4 });
        const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / (5.4 / 30));
        for (let i = 1; i <= steps; i++, n++) {
          p.x = p.prevX = from[0] + ((to[0] - from[0]) * i) / steps;
          p.y = p.prevY = from[1] + ((to[1] - from[1]) * i) / steps;
          const before = new Set(terrain.chunks.keys());
          const t = performance.now();
          engine.render(1, 0.033, null);
          const ms = performance.now() - t;
          let built = 0;
          for (const c of terrain.chunks.keys()) if (!before.has(c)) built++;
          // Ground that is in the picture must not be missing.
          const late = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]].some(([right, up]) => missing(right!, up!));
          const f = (frames[n] ??= { ms: Infinity, built, late });
          f.ms = Math.min(f.ms, ms);
        }
      }
    }
    const longest = (f: typeof frames) => Math.max(...f.map((o) => o.ms));
    return {
      frames: frames.length, pieces: frames.reduce((s, f) => s + f.built, 0), most: Math.max(...frames.map((f) => f.built)), late: frames.filter((f) => f.late).length,
      longest: longest(frames), building: longest(frames.filter((f) => f.built)),
    };
  });
  console.log(`${run.frames} frames, ${run.pieces} pieces of ground; longest frame ${run.longest.toFixed(1)} ms, with a piece to build ${run.building.toFixed(1)} ms`);
  expect(run.pieces).toBeGreaterThan(100);
  expect(run.most).toBe(1);
  expect(run.late).toBe(0);
  // Without the drawing itself, which says nothing about a phone here
  expect(run.building).toBeLessThan(budgets.buildChunkMs * 2);
});

test('five regions can be told apart by their colours alone, by day and by night', async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  const spots: Record<Region, readonly [number, number]> = { coast: land('coast'), pinewood: [70.5, 112.5], fen: [166.5, 112.5], orchard: [52.5, 62.5], ridge: [126.5, 42.5] };
  for (const time of [120, 400]) {
    const looks: number[][] = [];
    for (const r of REGION_IDS) {
      await visit(page, ...spots[r], { time, torch: time === 400 && r === 'coast' });
      looks.push(await page.evaluate(() => {
        const { engine } = window.__game;
        engine.render(1, 0.033, null);
        const c = new OffscreenCanvas(60, 27).getContext('2d')!;
        c.drawImage(engine.renderer.domElement, 0, 0, 60, 27);
        // Around the player, where there is light at night as well
        const d = c.getImageData(15, 6, 30, 15).data;
        const sum = [0, 0, 0];
        for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k]! += d[i + k]!;
        return sum.map((v) => v / (d.length / 4));
      }));
    }
    console.log(`${time === 120 ? 'day' : 'night'}: ${looks.map((l, i) => `${REGION_IDS[i]} ${l.map((v) => v.toFixed(0)).join('/')}`).join(', ')}`);
    for (let a = 0; a < looks.length; a++) for (let b = 0; b < a; b++) {
      const apart = Math.hypot(...looks[a]!.map((v, k) => v - looks[b]![k]!));
      expect(apart, `${REGION_IDS[a]} and ${REGION_IDS[b]} at ${time}`).toBeGreaterThan(time === 120 ? 20 : 6);
    }
  }
});

/** Lets the first words of a game go by: who the player is, and where they have come ashore. */
async function greeted(page: Page): Promise<void> {
  await expect(page.locator('.banner')).toContainText('You are');
  await page.evaluate(() => window.__frames(190));
  await expect(page.locator('.banner')).toBeHidden();
}

test('the name of a region shows briefly on coming into it, clear of the controls', async ({ page }) => {
  await start(page);
  await greeted(page);
  await visit(page, ...land('fen'));
  const banner = page.locator('.banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveText(REGIONS.fen.name);
  const box = (await banner.boundingBox())!;
  for (const other of ['.pad', '.corner', '.vitals', '.stick.hint']) {
    const o = (await page.locator(other).boundingBox())!;
    expect(box.x >= o.x + o.width || o.x >= box.x + box.width || box.y >= o.y + o.height || o.y >= box.y + box.height, `clear of ${other}`).toBe(true);
  }
  // The player stands in the middle.
  expect(box.y).toBeGreaterThan(412 / 2 + 40);
  await page.evaluate(() => window.__frames(120));
  await expect(banner).toBeHidden();
  // A landmark says that it was found.
  const at = PLACES.gauge;
  await visit(page, at.x - 5, at.y);
  await expect(banner).toHaveText(`Found${at.name}`);
  expect(await banner.locator('span').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
});

test('a name that has to wait its turn does not come up once the player has left the place', async ({ page }) => {
  await start(page);
  await greeted(page);
  await visit(page, ...land('fen'));
  const banner = page.locator('.banner');
  await expect(banner).toHaveText(REGIONS.fen.name);
  // Finds the gauge house while the name of the region is still up, and stays: its turn comes.
  const at = PLACES.gauge;
  await visit(page, at.x - 5, at.y);
  await expect(banner).toHaveText(REGIONS.fen.name);
  await page.evaluate(() => window.__frames(85));
  await expect(banner).toHaveText(`Found${at.name}`);
  // Finds the Sump and runs on, and passes through the corner of the ridge on the way back.
  await visit(page, PLACES.sump.x, PLACES.sump.y + 5);
  await visit(page, ...land('ridge'));
  await visit(page, ...land('fen'));
  expect(await page.evaluate(() => window.__game.sim.state.known.found)).toContain('sump');
  const said = await page.evaluate(() => {
    const names = new Set<string>();
    for (let i = 0; i < 300; i++) {
      window.__frames(1);
      const e = document.querySelector<HTMLElement>('.banner')!;
      if (!e.hidden) names.add(e.textContent!);
    }
    return [...names];
  });
  expect(said).toEqual([`Found${at.name}`, REGIONS.fen.name]);
});

test('a name makes way for what comes onto the ring, and has the rest of its time afterwards', async ({ page }) => {
  await start(page);
  await greeted(page);
  await visit(page, ...land('fen'));
  const [banner, ring] = [page.locator('.banner'), page.locator('.ring')];
  await expect(banner).toHaveText(REGIONS.fen.name);
  const shown = () => page.evaluate(() => {
    let n = 0;
    for (; n < 300 && !document.querySelector<HTMLElement>('.banner')!.hidden; n++) window.__frames(1);
    return n;
  });
  await page.evaluate(() => {
    const { sim, hud } = window.__game;
    sim.state.parts = { handle: 'held' };
    hud.onEvents([{ type: 'part', part: 'handle', to: 'held' }]);
    document.querySelector('.ring')!.getAnimations({ subtree: true }).forEach((a) => a.pause());
    // Longer than any name stays.
    window.__frames(200);
  });
  await expect(ring).toBeVisible();
  await expect(banner).toBeHidden();
  await page.evaluate(() => document.querySelector('.ring')!.getAnimations({ subtree: true }).forEach((a) => a.finish()));
  await expect(ring).toBeHidden();
  await page.evaluate(() => window.__frames(2));
  await expect(banner).toBeVisible();
  await expect(banner).toHaveText(REGIONS.fen.name);
  // 3 s less the moment before the part came.
  expect(await shown()).toBeGreaterThan(60);
  await expect(banner).toBeHidden();
});

test('a ruined base far away costs nothing to draw', async ({ page }) => {
  await start(page);
  const site = SITES.find((s) => s.region === 'ridge')!;
  // The same way with and without the base: there, so that its pieces are made and in the picture, and then away from it.
  const there = () => visit(page, site.x + 0.5, site.y + 5.5);
  const away = () => visit(page, ...land('coast'));
  const drawn = () => page.evaluate(() => {
    const { engine } = window.__game;
    for (let i = 0; i < 4; i++) engine.render(1, 0.001, null);
    return { calls: engine.stats.calls, triangles: engine.stats.triangles };
  });
  await there();
  const bare = await drawn();
  await away();
  const without = await drawn();
  await page.evaluate(({ x, y }) => {
    const { sim } = window.__game;
    sim.state.structures = Array.from({ length: 60 }, (_, i) => ({ id: 3000 + i, kind: 'wall' as const, area: 'island' as const, x: x - 5 + (i % 10), y: y - 3 + Math.floor(i / 10), rot: 0 as const, put: {}, done: true, hp: 60, solid: true }));
    sim.base.refresh();
  }, site);
  await there();
  expect((await drawn()).triangles).toBeGreaterThan(bare.triangles + 5000);
  await away();
  expect(await page.evaluate(() => window.__game.sim.state.structures.length)).toBe(60);
  expect(await drawn()).toEqual(without);
});

test('a cave mouth offers to go in, and one that cannot be entered yet says what bars the way or shows it', async ({ page }) => {
  await start(page);
  const asks: string[] = Object.values(BARRIERS).flatMap((o) => o.asks ?? []);
  const OTHER = 'Rain soon: cold, no torches';
  for (const id of ['rootcellar', 'sump', 'choir', 'tidewell'] as const) {
    const mouth = await page.evaluate((id) => window.__game.sim.area.places.find((p) => p.id === id)!.mouth!, id);
    // They have their breath back from the last one.
    await page.evaluate(() => window.__frames(60));
    await visit(page, mouth.x, mouth.y + 1.2);
    // What closes it has to be cut or broken first. Spores are only walked through.
    const action = page.getByRole('button', { name: { rootcellar: /^Cut/, sump: /^Break/, choir: /^Go in/, tidewell: /^Go in/ }[id] });
    await expect(action).toBeVisible();
    await page.evaluate(() => document.querySelector('.toasts')!.replaceChildren());
    await action.tap();
    // Read at once: a message goes by the real clock, and may be gone when a slow machine asks for it.
    const said = await page.evaluate((other) => {
      // Others may come up at any moment, as the one about the weather does. Here one always does.
      window.__game.hud.toast(other);
      window.__frames(4);
      return [...document.querySelectorAll('.toast')].map((t) => t.textContent);
    }, OTHER);
    expect(said, id).toContain(OTHER);
    // What bars the way, once and nothing else of the kind. The first of them is open, and in the air of the last nobody has breath for words.
    const by = PLACES[id].cave!;
    expect(said.filter((t) => asks.includes(t!)), id).toEqual(by === 'open' ? [] : [BARRIERS[by].asks].filter(Boolean));
    expect(await page.evaluate(() => window.__game.sim.cough !== null), id).toBe(by === 'spores');
    expect(await page.evaluate(() => window.__game.sim.state.player.area), id).toBe(id === 'tidewell' ? 'tidewell' : 'island');
  }
  expect(new Set(asks).size).toBe(2);
  for (const s of asks) expect(s.length).toBeLessThan(48);
});

test('landmarks open up in front of the player from every side', async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  const places: PlaceId[] = ['wreck', 'glasshouse', 'gauge', 'mast', 'choir', 'pipes'];
  for (const id of places) {
    const place = await page.evaluate((id) => window.__game.sim.area.places.find((p) => p.id === id)!, id);
    for (let turn = 0; turn < 4; turn++) {
      // On the far side from the camera, close to it, and on whichever ground there is free
      const angle = Math.PI / 4 + (turn * Math.PI) / 2;
      const [dx, dy] = [-Math.sin(angle), -Math.cos(angle)];
      const [x, y] = [place.x + Math.sign(dx) * (place.half.x + 0.6), place.y + Math.sign(dy) * (place.half.y - 0.6)];
      // Every game has a weather of its own, and in rain the vest is too dark to be counted.
      await page.evaluate(() => window.__game.setWeather('clear'));
      await visit(page, x, y, { turn, frames: 1 });
      // The first survivor, those of whom the least orange shows, and one more who is another one everywhere.
      // That one comes once more, with everything on that can be worn.
      const other = MANY_LOOKS[4 + ((places.indexOf(id) * 4 + turn) % (MANY_LOOKS.length - 4))]!;
      const looks = [...MANY_LOOKS.slice(0, 4), other, other];
      const orange = await page.evaluate(([looks, worn]) => looks.map((look, i) => {
        const { engine, sim } = window.__game;
        sim.state.player.pack = i === looks.length - 1 ? worn.map((item) => ({ item, n: 1 })) : [];
        (engine as unknown as { become(look: object): void }).become(look);
        for (let i = 0; i < 2; i++) engine.render(1, 1, null);
        const c = new OffscreenCanvas(915, 412).getContext('2d')!;
        c.drawImage(engine.renderer.domElement, 0, 0, 915, 412);
        const d = c.getImageData(915 / 2 - 40, 412 / 2 - 60, 80, 110).data;
        let n = 0;
        // The safety vest
        for (let i = 0; i < d.length; i += 4) if (d[i]! > 150 && d[i + 1]! > 60 && d[i + 1]! < 170 && d[i + 2]! < 90 && d[i]! - d[i + 1]! > 55) n++;
        return n;
      }), [looks, SHOWN] as const);
      for (const [i, n] of orange.entries()) expect(n, `behind ${id}, turn ${turn}: ${JSON.stringify(looks[i])}`).toBeGreaterThan(60);
    }
  }
});

test.describe('the beacon', () => {
  /** Seconds of the day at night, at the height of a flash and between two. */
  const [ON, OFF] = [TIME.start + 360 + 0.5, TIME.start + 360 + 2];

  test('lights up the side of the screen where the mast stands, at night only', async ({ page }) => {
    await start(page);
    const glow = () => page.evaluate(() => {
      const e = document.querySelector<HTMLElement>('.beacon')!;
      const r = e.getBoundingClientRect();
      return { bright: Number(getComputedStyle(e).opacity), x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    // From the first beach the mast is in the north-east. The camera looks north-west, so that is to the right.
    await visit(page, ...land('coast'), { time: ON, frames: 1 });
    const right = await glow();
    expect(right.bright).toBeGreaterThan(0.1);
    expect(right.x).toBeGreaterThan(700);
    await visit(page, ...land('coast'), { time: OFF, frames: 1 });
    expect((await glow()).bright).toBe(0);
    // Turned right round, it is on the other side.
    await visit(page, ...land('coast'), { time: ON, turn: 2, frames: 1 });
    expect((await glow()).x).toBeLessThan(215);
    // Brighter from nearer by, and gone where the lamps themselves are to be seen.
    await visit(page, 146.5, 62.5, { time: ON, frames: 1 });
    expect((await glow()).bright).toBeGreaterThan(right.bright);
    await visit(page, PLACES.mast.x + 5, PLACES.mast.y + 1, { time: ON, frames: 1 });
    expect((await glow()).bright).toBeLessThan(0.05);
    // Also a flash, but by day.
    await visit(page, ...land('coast'), { time: ON - 240, frames: 1 });
    expect((await glow()).bright).toBe(0);
  });

  test('by day its glow shows as near as its hum is heard, so that whoever plays on mute misses nothing', async ({ page }) => {
    await start(page);
    const noon = (TIME.dawnEnds + TIME.duskStarts) / 2;
    // The first flash after noon, at its height, and the pause after it.
    const flash = TIME.start + Math.ceil((noon - TIME.start) / BEACON.every) * BEACON.every + BEACON.flash / 2;
    const bright = async (away: number, time: number) => {
      await visit(page, PLACES.mast.x + away * Math.SQRT1_2, PLACES.mast.y + away * Math.SQRT1_2, { time, frames: 1 });
      return page.evaluate(() => Number(getComputedStyle(document.querySelector<HTMLElement>('.beacon')!).opacity));
    };
    expect(await bright(15, flash)).toBeGreaterThan(0.25);
    expect(await bright(15, flash + BEACON.flash)).toBe(0);
    expect(await bright(BEDS.mast.within! + 1, flash)).toBe(0);
  });

  test('its lamps shine through the dark beyond the light of the player', async ({ page }) => {
    await start(page, true);
    const red = async (time: number) => {
      await visit(page, PLACES.mast.x - 5.5, PLACES.mast.y + 6.5, { time, frames: 1 });
      return page.evaluate(() => {
        const { engine } = window.__game;
        engine.render(1, 0.001, null);
        const c = new OffscreenCanvas(915, 412).getContext('2d')!;
        c.drawImage(engine.renderer.domElement, 0, 0, 915, 412);
        const d = c.getImageData(0, 0, 915, 412).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i]! > 140 && d[i + 1]! < d[i]! / 2 && d[i + 2]! < d[i]! / 2) n++;
        return n;
      });
    };
    const [off, on] = [await red(OFF), await red(ON)];
    console.log(`red pixels: ${off} between flashes, ${on} in one`);
    expect(on).toBeGreaterThan(off + 1500);
  });
});

test.describe('the map page', () => {
  test.use({ viewport: { width: 740, height: 360 } });

  const open = async (page: Page) => {
    await page.getByRole('button', { name: 'Bag', exact: true }).tap();
    await page.getByRole('button', { name: 'Map', exact: true }).tap();
  };
  const shut = async (page: Page) => {
    await page.getByRole('button', { name: 'Close' }).tap();
    await page.evaluate(() => window.__frames(2));
  };
  /** How much of the page is painted, and where the middle of that lies. */
  const painted = (page: Page) =>
    page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('.map canvas')!;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
      return n / (d.length / 4);
    });

  test('is one tap from the bag, and shows only what was visited', async ({ page }) => {
    await start(page);
    await page.evaluate(() => window.__frames(12));
    await open(page);
    const names = page.locator('.map .name');
    await expect(names).toHaveText([REGIONS.coast.name]);
    await expect(page.locator('.map .pin')).toHaveCount(0);
    await expect(page.getByRole('img', { name: 'You are here' })).toBeVisible();
    const first = await painted(page);
    expect(first).toBeGreaterThan(0.01);
    expect(first).toBeLessThan(0.35);
    // Nothing that is written there names a place that nobody has been to.
    const all = await page.locator('.menu').innerText();
    for (const p of Object.values(PLACES)) expect(all).not.toContain(p.name);
    for (const r of REGION_IDS) if (r !== 'coast') expect(all).not.toContain(REGIONS[r].name);
    await shut(page);

    // Every painted pixel lies on a square that was seen.
    await visit(page, PLACES.cabin.x, PLACES.cabin.y + 5);
    await open(page);
    await expect(names).toHaveCount(2);
    await expect(page.locator('.map .pin')).toHaveCount(1);
    const wrong = await page.evaluate(() => {
      const { menu, sim } = window.__game as unknown as { menu: { tabs: { id: string; view: { scale: number; x: number; y: number; yaw: number; midX: number; midY: number } }[] }; sim: TestWindow['__game']['sim'] };
      const { view } = menu.tabs.find((t) => t.id === 'map')!;
      const c = document.querySelector<HTMLCanvasElement>('.map canvas')!;
      const sharp = c.width / c.clientWidth;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const wide = Math.ceil(sim.area.w / 4);
      const { seen } = sim.state.known;
      let [bad, good] = [0, 0];
      for (let j = 0; j < c.height; j += 3) for (let i = 0; i < c.width; i += 3) {
        if (!d[(j * c.width + i) * 4 + 3]) continue;
        const [right, up] = [(i / sharp - view.x) / view.scale, (view.y - j / sharp) / view.scale];
        const [s, k] = [Math.sin(view.yaw), Math.cos(view.yaw)];
        const cell = Math.floor((view.midY - right * s - up * k) / 4) * wide + Math.floor((view.midX + right * k - up * s) / 4);
        if ((parseInt(seen[cell >> 2] ?? '0', 16) >> (cell & 3)) & 1) good++;
        else bad++;
      }
      return { bad, good };
    });
    expect(wrong.good).toBeGreaterThan(200);
    expect(wrong.bad).toBe(0);
  });

  test('a mark says what was found there', async ({ page }) => {
    await start(page);
    for (const id of ['cabin', 'tower', 'wreck'] as const) await visit(page, PLACES[id].x, PLACES[id].y + 5);
    await open(page);
    await page.getByRole('button', { name: PLACES.cabin.name }).tap();
    await expect(page.locator('.about')).toContainText(PLACES.cabin.about);
    await page.getByRole('button', { name: 'Next place' }).tap();
    await expect(page.getByRole('heading', { name: PLACES.tower.name })).toBeVisible();
    // The other way round it is on.
    await page.getByRole('button', { name: 'Place before' }).tap();
    await expect(page.getByRole('heading', { name: PLACES.cabin.name })).toBeVisible();
  });

  test('a cave that is shut has the same hint there as at its mouth, for as long as it is shut', async ({ page }) => {
    await start(page);
    for (const id of ['rootcellar', 'sump', 'choir'] as const) await visit(page, PLACES[id].x, PLACES[id].y + 5);
    for (const id of ['rootcellar', 'sump', 'choir'] as const) {
      await open(page);
      await page.getByRole('button', { name: PLACES[id].name }).tap();
      await expect(page.locator('.about')).toContainText(BARRIERS[PLACES[id].cave as keyof typeof BARRIERS].shut);
      await shut(page);
    }
    // Once the way is free nothing is said of it any more.
    await page.evaluate(() => {
      const { sim } = window.__game;
      sim.nodeChange('island', sim.area.places.find((p) => p.id === 'sump')!.shut!).cleared = 'sump';
    });
    await open(page);
    await page.getByRole('button', { name: PLACES.sump.name }).tap();
    await expect(page.locator('.about')).toContainText(PLACES.sump.about);
    await expect(page.locator('.about')).not.toContainText(BARRIERS.rubble.shut);
  });

  test('opens at where the player is, whatever was looked at the last time', async ({ page }) => {
    await start(page);
    for (const id of ['cabin', 'wreck'] as const) await visit(page, PLACES[id].x, PLACES[id].y + 5);
    await open(page);
    const pressed = page.locator('.map .pin[aria-pressed=true]');
    const here = page.getByRole('heading', { name: REGIONS.coast.name });
    await expect(here).toBeVisible();
    await page.getByRole('button', { name: PLACES.cabin.name }).tap();
    await expect(pressed).toHaveCount(1);
    await expect(here).toHaveCount(0);
    await shut(page);
    await open(page);
    await expect(here).toBeVisible();
    await expect(page.locator('.about')).toContainText('You are here.');
    await expect(pressed).toHaveCount(0);
  });

  for (const [width, height] of [[740, 360], [915, 412]] as const) {
    test(`with the whole island known every name lies in its region, and on no mark or other name, at ${width}x${height}, whichever way it is turned`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await start(page);
      await visit(page, ...land('coast'));
      const wrong: string[] = [];
      // Some phones have a wider font than this machine, and so has the machine that runs CI.
      for (const wide of [false, true]) for (let turn = 0; turn < 4; turn++) {
        await visit(page, ...land('coast'), { turn });
        await page.evaluate((on) => (document.body.style.fontFamily = on ? '"DejaVu Sans"' : ''), wide);
        await page.evaluate(() => {
          const { area, state } = window.__game.sim;
          Object.assign(state.known, { seen: 'f'.repeat(state.known.seen.length), found: area.places.map((p) => p.id) });
        });
        await open(page);
        await expect(page.locator('.map .name')).toHaveCount(REGION_IDS.length);
        wrong.push(...(await page.evaluate(([turn, wide, regions]) => {
          const box = (e: Element, grow = 0) => {
            const { left, right, top, bottom } = e.getBoundingClientRect();
            return { left: left - grow, right: right + grow, top: top - grow, bottom: bottom + grow };
          };
          const names = [...document.querySelectorAll('.map .name')].map((e) => ({ what: e.textContent, r: box(e) }));
          // Of a mark only the middle is to be seen. The rest is for the thumb.
          const pins = [...document.querySelectorAll('.map .pin')].map((e) => ({ what: e.getAttribute('aria-label')!, r: box(e, -15) }));
          const others = [...document.querySelectorAll('.map .me, .map .north')].map((e) => ({ what: e.className, r: box(e, -4) }));
          const map = box(document.querySelector('.map')!);
          const { menu, sim } = window.__game as unknown as { menu: { tabs: { id: string; view: { scale: number; x: number; y: number; yaw: number; midX: number; midY: number } }[] }; sim: TestWindow['__game']['sim'] };
          const { view } = menu.tabs.find((t) => t.id === 'map')!;
          const out: string[] = [];
          names.forEach((a, i) => {
            for (const b of [...pins, ...others, ...names.slice(i + 1)]) if (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom) out.push(`turn ${turn}: ${b.what} on ${a.what}`);
            const [right, up] = [((a.r.left + a.r.right) / 2 - map.left - view.x) / view.scale, (view.y - ((a.r.top + a.r.bottom) / 2 - map.top)) / view.scale];
            const [s, k] = [Math.sin(view.yaw), Math.cos(view.yaw)];
            const at = [view.midX + right * k - up * s, view.midY - right * s - up * k].map(Math.floor);
            const region = regions[sim.area.region[at[1]! * sim.area.w + at[0]!]!];
            if (region !== a.what) out.push(`turn ${turn}: ${a.what} is written on ${region}`);
            if (a.r.left < map.left || a.r.right > map.right || a.r.top < map.top || a.r.bottom > map.bottom) out.push(`turn ${turn}: ${a.what} is cut off`);
          });
          return out.map((o) => `${wide ? 'wide font, ' : ''}${o}`);
        }, [turn, wide, REGION_IDS.map((r) => REGIONS[r].name)] as const)));
        await shut(page);
      }
      expect(wrong).toEqual([]);
    });
  }

  test('is turned like the picture, and shows where north is', async ({ page }) => {
    await start(page);
    for (const id of ['wreck', 'cabin'] as const) await visit(page, PLACES[id].x, PLACES[id].y + 5);
    // From the middle of one mark to that of another, as an angle on the screen
    const bearing = async () => {
      const at = async (name: string) => {
        const b = (await page.getByRole('button', { name }).boundingBox())!;
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      };
      const [a, b] = [await at(PLACES.wreck.name), await at(PLACES.cabin.name)];
      const north = await page.locator('.map .north i').evaluate((e) => {
        const m = new DOMMatrix(getComputedStyle(e).transform);
        return Math.atan2(m.b, m.a);
      });
      return { cabin: Math.atan2(b.x - a.x, a.y - b.y), north };
    };
    const truly = Math.atan2(PLACES.cabin.x - PLACES.wreck.x, PLACES.wreck.y - PLACES.cabin.y);
    const near = (a: number, b: number) => expect(Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))).toBeLessThan(0.12);
    await open(page);
    const one = await bearing();
    near(one.cabin - one.north, truly);
    await shut(page);
    await visit(page, PLACES.cabin.x, PLACES.cabin.y + 5, { turn: 1 });
    await open(page);
    const two = await bearing();
    near(two.cabin - two.north, truly);
    expect(Math.abs(Math.sin(two.north - one.north))).toBeGreaterThan(0.95);
  });

  test('can be read and tapped on a small phone, also with the left hand', async ({ page }) => {
    await start(page);
    await page.evaluate(() => {
      const { known } = window.__game.sim.state;
      const wide = Math.ceil(window.__game.sim.area.w / 4);
      known.seen = 'f'.repeat((wide * wide) / 4);
      known.found = window.__game.sim.area.places.map((p) => p.id);
    });
    await visit(page, 100.5, 100.5);
    for (const lefty of [false, true]) {
      await page.evaluate((on) => window.__game.hud.root.classList.toggle('lefty', on), lefty);
      await open(page);
      await page.waitForTimeout(50);
      const map = (await page.locator('.map').boundingBox())!;
      const list = await page.locator('.menu').evaluate((menu) => {
        const seen: { text: string; size: number }[] = [];
        const walk = document.createTreeWalker(menu, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const t = walk.currentNode;
          if (t.textContent!.trim() && t.parentElement!.getClientRects().length) seen.push({ text: t.textContent!.trim(), size: parseFloat(getComputedStyle(t.parentElement!).fontSize) });
        }
        const boxes = [...menu.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => {
          const r = b.getBoundingClientRect();
          return { name: b.getAttribute('aria-label') ?? b.textContent!, x: r.x, y: r.y, w: r.width, h: r.height };
        });
        return { seen, boxes };
      });
      for (const t of list.seen) expect(t.size, t.text).toBeGreaterThanOrEqual(16);
      expect(list.boxes.length).toBeGreaterThan(18);
      for (const b of list.boxes) {
        expect(Math.min(b.w, b.h), b.name).toBeGreaterThanOrEqual(48);
        expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= 740 && b.y + b.h <= 360, `${b.name} is on the screen`).toBe(true);
      }
      // All five names, whole, inside the map
      const names = await page.locator('.map .name').all();
      expect(names).toHaveLength(5);
      for (const n of names) {
        const b = (await n.boundingBox())!;
        expect(b.x >= map.x && b.y >= map.y && b.x + b.width <= map.x + map.width && b.y + b.height <= map.y + map.height, await n.innerText()).toBe(true);
      }
      // The panel changes sides with the thumb.
      const panel = (await page.locator('.menu .panel').boundingBox())!;
      expect(panel.x > map.x).toBe(!lefty);
      await shut(page);
    }
  });
});
