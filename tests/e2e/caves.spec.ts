import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { CAVE_GROUND, CAVES } from '../../src/data/caves.ts';
import { CLUES } from '../../src/data/clues.ts';
import { SPORES } from '../../src/data/hazards.ts';
import { ROOM_OPENS } from '../../src/data/light.ts';
import { BARRIERS, PLACES, type Barrier } from '../../src/data/places.ts';
import type { Saved } from '../../src/sim/save.ts';
import type { GameState } from '../../src/sim/types.ts';
import { countGl, holdFrames, holdMessages, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { CAVE_IDS, goInto, KEYS, toMouth } from '../helpers/underground.ts';

/** The Tidewell for somebody who walks in: the way in and out, rooms that come out of the black, and what is found there. Being taken there is in capture.spec.ts. */

declare const window: Window & TestWindow;
test.use(ON_ISLAND);
test.setTimeout(180_000);

const SAVE = 'still-transmitting/save';
const frames = (page: Page, n: number, ms?: number) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const action = (page: Page) => page.locator('[data-b="action"]');
const { rows } = CAVES.tidewell;
/** Where a letter of the plan is in the game. */
const at = (letter: string): [number, number] => {
  const y = rows.findIndex((r) => r.includes(letter));
  return [rows[y]!.indexOf(letter) + CAVE_GROUND.margin + 0.5, y + CAVE_GROUND.margin + 0.5];
};
/** The middle doorway between the way in and the hall, and a place in front of it. */
const DOOR: [number, number] = [rows[16]!.indexOf(':::') + CAVE_GROUND.margin + 1.5, 16 + CAVE_GROUND.margin + 0.5];

const put = (page: Page, [x, y]: readonly [number, number]) => page.evaluate(([x, y]) => void Object.assign(window.__game.sim.state.player, { x, y, prevX: x, prevY: y }), [x, y] as const);
const where = (page: Page) => page.evaluate(() => {
  const { area, x, y } = window.__game.sim.state.player;
  return { area, x, y };
});

/** A finger has to be lifted by whoever put it down. */
const fingers = new WeakMap<Page, CDPSession>();
async function thumb(page: Page, down: boolean): Promise<void> {
  const box = (await action(page).boundingBox())!;
  const cdp = fingers.get(page) ?? (await page.context().newCDPSession(page));
  fingers.set(page, cdp);
  await cdp.send('Input.dispatchTouchEvent', down ? { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] } : { type: 'touchEnd', touchPoints: [] });
}

/** A game with the player in front of the mouth, on a morning on which nobody is about. */
async function start(page: Page, draw = false): Promise<void> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.goto('/');
  await button(page, 'Play').tap();
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { mouth } = sim.area.places.find((p) => p.id === 'tidewell')!;
    Object.assign(sim.state, { kept: [], animals: [], visits: null });
    Object.assign(sim.state.player, { x: mouth!.x, y: mouth!.y + 1, prevX: mouth!.x, prevY: mouth!.y + 1, pack: [{ item: 'spear', n: 1 }], weapon: 'spear' });
  });
  await frames(page, 3);
}
/** The same inside. */
async function enter(page: Page, draw = false): Promise<void> {
  await start(page, draw);
  await expect(action(page)).toHaveAttribute('aria-label', 'Go in');
  await thumb(page, true);
  await frames(page, 3);
  await thumb(page, false);
  await frames(page, 3);
  expect((await where(page)).area).toBe('tidewell');
}

/** Holds the button until the player is in another place, and says which copies there are at that very moment. With `close`, the page goes away in it. */
async function pass(page: Page, close: boolean): Promise<{ area: string; copies: string[]; state: string }> {
  await thumb(page, true);
  return page.evaluate(([name, close]) => {
    const { sim } = window.__game;
    const from = sim.state.player.area;
    for (let i = 0; i < 40 && sim.state.player.area === from; i++) window.__frames(1);
    if (close) window.dispatchEvent(new Event('pagehide'));
    return { area: sim.state.player.area, copies: [0, 1].map((i) => localStorage.getItem(`${name}/${i}`) ?? ''), state: JSON.stringify(sim.state) };
  }, [SAVE, close] as const);
}
/** Where the player is in the newest copy that the game keeps by itself, without any help from the page going away. */
async function kept(page: Page): Promise<string | undefined> {
  const both = await page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const r = indexedDB.open(name, 1);
      r.onsuccess = () => done(r.result);
      r.onerror = () => fail(r.error);
    });
    const store = db.transaction('saves').objectStore('saves');
    const all = await Promise.all([0, 1].map((i) => new Promise<unknown>((done) => (store.get(i).onsuccess = (e) => done((e.target as IDBRequest).result)))));
    db.close();
    return all as (Saved | undefined)[];
  }, SAVE.replace('/save', ''));
  const last = both.filter((c) => c !== undefined).sort((a, b) => b.n - a.n)[0];
  return last && (JSON.parse(last.text) as GameState).player.area;
}

test('one walks in and out with the large button, and either way the game saves itself', async ({ page }) => {
  await start(page);
  for (let i = 0; i < 2; i++) {
    for (const [label, area, name] of [['Go in', 'tidewell', 'The Tidewell'], ['Go out', 'island', 'Wreck Coast']] as const) {
      await expect(action(page)).toHaveAttribute('aria-label', label);
      expect((await pass(page, false)).area).toBe(area);
      await thumb(page, false);
      await expect(page.locator('.banner')).toContainText(name);
      await expect.poll(() => kept(page)).toBe(area);
      await frames(page, 3);
      // Still at the way through, but only another press goes back.
      expect((await where(page)).area).toBe(area);
    }
  }
});

for (const [what, area] of [['going in', 'tidewell'], ['coming out', 'island']] as const) {
  test(`when the page is closed in the very moment of ${what}, the game goes on from there`, async ({ page }) => {
    await (area === 'tidewell' ? start(page) : enter(page));
    const done = await pass(page, true);
    expect(done.area).toBe(area);
    // In the same breath. Whatever comes later may never come.
    expect(done.copies.join()).toContain(done.state);
    const was = await where(page);
    await thumb(page, false);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
    await button(page, 'Continue').tap();
    await frames(page, 3);
    expect(await where(page)).toEqual(was);
    // And the way back is still there.
    await expect(action(page)).toHaveAttribute('aria-label', area === 'tidewell' ? 'Go out' : 'Go in');
    expect((await pass(page, false)).area).not.toBe(area);
  });
}

/** How bright the picture is around places on the floor, from 0 to 255 in the brightest channel. */
const bright = (page: Page, spots: readonly (readonly [number, number])[], dt = 0) => page.evaluate(([spots, dt]) => {
  const { engine } = window.__game;
  engine.render(1, dt, null);
  const gl = engine.renderer.getContext();
  const n = 5;
  const px = new Uint8Array(n * n * 4);
  const { width, height } = engine.renderer.domElement;
  const box = engine.renderer.domElement.getBoundingClientRect();
  return spots.map(([x, y]) => {
    const s = engine.onScreen(x, y, 0);
    gl.readPixels(Math.round((s.x / box.width) * width) - 2, height - Math.round((s.y / box.height) * height) - 2, n, n, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + v), 0) / (n * n * 3);
  });
}, [spots, dt] as const);

test('a room is black until somebody stands in its door, whatever burns in it, then it comes without a jump and stays', async ({ page }) => {
  await enter(page, true);
  await page.evaluate(() => {
    const g = window.__game;
    g.mode = 'held';
    // Two things that would show from afar: one of the Hollow that glows, and what can be picked up.
    g.engine.settings.quality = 1;
    g.engine.applyQuality();
  });
  const [lx, ly] = [rows[14]!.indexOf('e') + CAVE_GROUND.margin + 0.5, 14 + CAVE_GROUND.margin + 0.5];
  // Beside the tin of embers that burns at the near end of the hall, and further in.
  const hall = [[lx, ly - 1.2], [lx + 1.5, ly - 2]] as const;
  // One step short of the doorway.
  await put(page, [DOOR[0], DOOR[1] + 1.2]);
  await page.evaluate(() => window.__game.sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] }));
  for (let i = 0; i < 12; i++) await bright(page, hall, 0.5);
  const before = await bright(page, hall);
  for (const b of before) expect(b).toBeLessThan(6);
  // Into the doorway. The camera stays, so that nothing but the light can change these places.
  await page.evaluate(([x, y]) => {
    const { sim } = window.__game;
    const p = sim.state.player;
    const from = { x: p.x, y: p.y };
    Object.assign(p, { x, y });
    sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
    Object.assign(p, { ...from, prevX: from.x, prevY: from.y });
  }, DOOR);
  const film = [before];
  for (let i = 0; i < Math.ceil(ROOM_OPENS / 0.033) + 3; i++) film.push(await bright(page, hall, 0.033));
  hall.forEach((_, k) => {
    const curve = film.map((f) => f[k]!);
    const rise = curve.at(-1)! - curve[0]!;
    console.log(`place ${k}: ${curve.map((v) => v.toFixed(0)).join(' ')}`);
    expect(rise).toBeGreaterThan(12);
    curve.slice(1).forEach((v, i) => {
      expect(v - curve[i]!, `frame ${i}`).toBeLessThan(rise * 0.25);
      expect(v - curve[i]!, `frame ${i}`).toBeGreaterThan(-1.5);
    });
  });
  // Another day, another page: it is open at once.
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.reload();
  await button(page, 'Continue').tap();
  await frames(page, 2);
  await page.evaluate(() => {
    window.__game.engine.settings.quality = 1;
    window.__game.engine.applyQuality();
  });
  for (let i = 0; i < 4; i++) await bright(page, hall, 0.5);
  (await bright(page, hall)).forEach((v, k) => expect(Math.abs(v - film.at(-1)![k]!)).toBeLessThan(4));
});

for (const cave of CAVE_IDS) test(`every clue in the ${cave} is under the large button, opens the page of its note, which stops the world, and is found for good`, async ({ page }) => {
  await countGl(page, false);
  await holdFrames(page);
  await goInto(page, cave);
  // Nobody to be fought instead.
  await page.evaluate(() => void (window.__game.sim.state.kept = []));
  const clues = await page.evaluate(() => window.__game.sim.area.cave!.clues.map(({ id, x, y }) => ({ id, x, y })));
  expect(clues.map((c) => c.id).sort()).toEqual(Object.values(CAVES[cave].clues).sort());
  for (const { id, x, y } of clues) {
    // From whichever side there is floor.
    const side = await page.evaluate(([x, y]) => {
      const { area } = window.__game.sim;
      return ([[0, 1], [0, -1], [1, 0], [-1, 0]] as const).find(([dx, dy]) => {
        const t = Math.floor(y + dy) * area.w + Math.floor(x + dx);
        return area.cave!.rooms[t] && !area.solid[t] && area.nodeAt[t]! < 0;
      })!;
    }, [x, y] as const);
    await put(page, [x + side[0], y + side[1]]);
    // Long enough for a word about the ground, where there is one.
    await frames(page, 12);
    await expect(action(page), id).toHaveAttribute('aria-label', 'Read');
    await page.evaluate(() => document.querySelector('.toasts')!.replaceChildren());
    await thumb(page, true);
    await frames(page, 2);
    const note = page.locator('.reading');
    await expect(note.getByRole('heading')).toHaveText(CLUES[id].name);
    await expect(note).toContainText(CLUES[id].about);
    expect(await note.locator('.paper p:not(.by)').allTextContents()).toEqual(CLUES[id].note);
    const { tick, last } = await page.evaluate(() => ({ tick: window.__game.sim.state.tick, last: window.__game.sim.state.known.clues.at(-1) }));
    expect(last).toBe(id);
    await thumb(page, false);
    await frames(page, 30);
    expect(await page.evaluate(() => window.__game.sim.state.tick)).toBe(tick);
    await holdMessages(page);
    // It takes no taps until whoever pressed twice has seen it.
    await expect(async () => {
      await button(page, 'Go on').tap();
      await expect(note).toBeHidden({ timeout: 100 });
    }).toPass();
    await frames(page, 2);
    await expect(page.locator('.toast')).toHaveText(['It is in your journal now']);
    await page.evaluate(() => document.querySelector('.toasts')!.replaceChildren());
    await frames(page, 3);
  }
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.reload();
  await button(page, 'Continue').tap();
  await frames(page, 2);
  expect(await page.evaluate(() => window.__game.sim.state.known.clues)).toEqual(clues.map((c) => c.id));
});

/** Somebody has laid a hand on everything that belongs to the puzzle, so that nothing of it glints any more. */
const touched = (page: Page) => page.evaluate(() => void (window.__game.sim.state.puzzles.tidewell = { steps: {}, seen: ['tideScreen', 'tideBox', 'tideSafe'], idle: 0, day: 0, noted: 0, open: false, by: null }));

test('what there is only one of glints now and then, but not in a black room', async ({ page }) => {
  await enter(page);
  await touched(page);
  const [x, y] = at('T');
  const shown = await page.evaluate(([x, y]) => {
    const g = window.__game;
    const { sim, engine } = g;
    g.mode = 'held';
    sim.state.kept = [];
    Object.assign(sim.state.player, { x: x - 2, y, prevX: x - 2, prevY: y });
    const { group } = (engine as unknown as { glints: { group: { children: { visible: boolean }[] } } }).glints;
    // Ten seconds of pictures.
    const share = () => {
      let n = 0;
      for (let i = 0; i < 100; i++) {
        engine.render(1, 0.1, null);
        if (group.children.some((c) => c.visible)) n++;
      }
      return n / 100;
    };
    sim.state.drops = sim.state.drops.filter((d) => d.item === 'lantern');
    const black = share();
    sim.state.caves.tidewell!.rooms = 0xffff;
    const open = share();
    sim.state.drops = [];
    return { black, open, taken: share() };
  }, [x, y] as const);
  expect(shown).toMatchObject({ black: 0, taken: 0 });
  expect(shown.open).toBeGreaterThan(0.1);
  expect(shown.open).toBeLessThan(0.4);
});

test('one of the Hollow in a black room is not in the picture and has a mark, and in an open one it is the other way round', async ({ page }) => {
  await enter(page);
  const seen = await page.evaluate(([hx, hy]) => {
    const g = window.__game;
    const { sim, engine } = g;
    g.mode = 'held';
    const model = { id: 9001, type: 'hollow', area: 'tidewell', x: hx, y: hy, prevX: hx, prevY: hy, vx: 0, vy: 0, facing: 0, hp: 40, mode: 'idle', t: 0, slot: 0, hurtT: 0, sees: 0 };
    const tell = () => {
      document.querySelectorAll('.cues i').forEach((e) => e.remove());
      engine.render(1, 0.5, null);
      engine.render(1, 0.5, null);
      // It is heard: the page decides by whether it can be seen whether there is a mark as well.
      (g as unknown as { react(events: object[]): void }).react([{ type: 'keptCharge', id: 9001, x: hx, y: hy }]);
      return { shown: engine.shows(9001), marks: document.querySelectorAll('.cues i').length };
    };
    sim.state.kept = [model as never];
    const black = tell();
    sim.state.caves.tidewell!.rooms = 0xffff;
    return { black, open: tell(), dist: engine.bearing(hx, hy).dist };
  }, [DOOR[0], DOOR[1] - 1.5] as const);
  expect(seen).toMatchObject({ black: { shown: false, marks: 1 }, open: { marks: 0 } });
});

test('the lantern shows more than a torch, a torch more than bare eyes, and it hangs from the other hand', async ({ page }) => {
  await enter(page, true);
  await page.evaluate(() => {
    const g = window.__game;
    g.mode = 'held';
    g.engine.settings.quality = 1;
    g.engine.applyQuality();
    g.sim.state.caves.tidewell!.rooms = 0xffff;
  });
  // In the hall, away from its lamps. One place is near enough for a torch, the other only for the lantern.
  await put(page, [CAVE_GROUND.margin + 6.5, CAVE_GROUND.margin + 7.5]);
  const places = [4.5, 7.2].map((d) => [CAVE_GROUND.margin + 6.5 + d * 0.89, CAVE_GROUND.margin + 7.5 - d * 0.45] as const);
  const light = async (pack: object[], weapon: string) => {
    const things = await page.evaluate(([pack, weapon]) => {
      const { sim, engine } = window.__game;
      Object.assign(sim.state.player, { pack, weapon });
      for (let i = 0; i < 6; i++) engine.render(1, 0.5, null);
      type Part = { isMesh?: true; geometry?: { index: { count: number } } };
      const { figure, group } = (engine as unknown as { player: { figure: { mesh: Part }; group: { traverseVisible(f: (o: Part) => void): void } } }).player;
      const held: number[] = [];
      group.traverseVisible((o) => void (o.isMesh && o !== figure.mesh && held.push(o.geometry!.index.count / 3)));
      // The lantern is part of the figure's own mesh, what is in the right hand is not.
      return { held, figure: figure.mesh.geometry!.index.count / 3 };
    }, [pack, weapon] as const);
    const [near, far] = (await bright(page, places)) as [number, number];
    return { near, far, things };
  };
  const spear = { item: 'spear', n: 1 };
  const bare = await light([spear], 'spear');
  const torch = await light([spear, { item: 'torch', n: 1, wear: 300 }], 'torch');
  const lantern = await light([spear, { item: 'lantern', n: 1 }], 'spear');
  console.log(`4.5 m and 7.2 m away: ${[bare, torch, lantern].map((l) => `${l.near.toFixed(0)} ${l.far.toFixed(0)}`).join(', ')}`);
  expect(torch.near).toBeGreaterThan(bare.near * 1.5);
  expect(lantern.near).toBeGreaterThan(bare.near * 1.5);
  expect(torch.far).toBeLessThan(bare.far * 1.3);
  expect(lantern.far).toBeGreaterThan(bare.far * 1.5);
  // The very same spear is still in the hand, and the figure carries more than before. That one sees it is in gear.spec.ts.
  expect(bare.things.held).toHaveLength(1);
  expect(lantern.things.held).toEqual(bare.things.held);
  expect(torch.things.held).not.toEqual(bare.things.held);
  expect(lantern.things.figure).toBeGreaterThan(bare.things.figure + 50);
  expect(torch.things.figure).toBe(bare.things.figure);
});

test('nothing of the island is drawn in there', async ({ page }) => {
  await enter(page);
  await touched(page);
  const drawn = () => page.evaluate(() => {
    const g = window.__game;
    g.mode = 'held';
    for (let i = 0; i < 80; i++) g.engine.render(1, 0.1, null);
    window.__gl.calls = window.__gl.triangles = 0;
    g.engine.render(1, 0, null);
    return { calls: window.__gl.calls, triangles: window.__gl.triangles };
  });
  const alone = await drawn();
  await page.evaluate(() => {
    const { sim } = window.__game;
    const { x, y } = sim.state.player;
    // Right where the player is, were it not for the rock in between.
    sim.state.structures = Array.from({ length: 30 }, (_, i) => ({ id: 3000 + i, kind: 'stoneWall' as const, area: 'island' as const, x: Math.floor(x) - 3 + (i % 6), y: Math.floor(y) - 3 + Math.floor(i / 6), rot: 0 as const, put: {}, done: true, hp: 60, solid: true }));
    sim.state.drops.push({ id: 4000, area: 'island', x, y, item: 'wood', n: 1, delay: 0 });
    sim.base.refresh();
  });
  expect(await drawn()).toEqual(alone);
  const { chunks, landmarks } = await page.evaluate(() => {
    const e = window.__game.engine as unknown as { terrain: { group: { children: { geometry: { boundingSphere: { center: { x: number; z: number } } } }[] } }; landmarks: { group: { children: { visible: boolean }[] } } };
    return { chunks: e.terrain.group.children.length, landmarks: e.landmarks.group.children.filter((c) => c.visible).length };
  });
  expect(chunks).toBeGreaterThan(0);
  expect(landmarks).toBe(0);
});

/** What a press of some frames says, read at once: a message goes by the real clock. */
async function told(page: Page, n: number): Promise<string[]> {
  await page.evaluate(() => document.querySelector('.toasts')!.replaceChildren());
  await thumb(page, true);
  const said = await page.evaluate((n) => {
    window.__frames(n);
    return [...document.querySelectorAll('.toast')].map((t) => t.textContent);
  }, n);
  await thumb(page, false);
  await frames(page, 3);
  return said;
}

for (const [cave, verb, need] of [['rootcellar', 'Cut', 'machete'], ['sump', 'Break', 'steelPick'], ['choir', 'Go in', 'filterMask']] as const) {
  test(`the mouth of the ${cave} ${cave === 'choir' ? 'drives out whoever breathes there' : 'hints at what it takes'}, and lets in whoever has it`, async ({ page }) => {
    await countGl(page, false);
    await holdFrames(page);
    await toMouth(page, cave, KEYS.filter((k) => k !== need));
    const { asks } = BARRIERS[PLACES[cave].cave as Barrier];
    const player = () => page.evaluate(() => (({ hp, y }) => ({ hp, y }))(window.__game.sim.state.player));
    const before = await player();
    let picture = '';
    if (asks) {
      // The button is dimmed, and says why to somebody who only hears it.
      await expect(action(page)).toHaveAttribute('aria-label', `${verb}: ${asks.toLowerCase()}`);
      await expect(action(page)).toHaveClass(/off/);
      picture = await action(page).innerHTML();
      expect(await told(page, 40)).toEqual([asks]);
    } else {
      // Here it promises to go in. What comes of that is seen: no word about what it takes, but health that is gone, and somebody who stands farther off, with nothing under the thumb.
      await expect(action(page)).toHaveAttribute('aria-label', verb);
      await expect(action(page)).not.toHaveClass(/off/);
      expect(await told(page, 40)).toEqual([]);
      const after = await player();
      expect(after.hp).toBeCloseTo(before.hp - SPORES.damage, 0);
      expect(after.y).toBeGreaterThan(before.y + 0.5);
      await expect(page.locator('.btn.main[data-verb=enter]')).toHaveCount(0);
      // They get their breath back, and come up to it again.
      await frames(page, 60);
      await page.evaluate((y) => Object.assign(window.__game.sim.state.player, { y, prevY: y }), before.y);
    }
    expect((await where(page)).area).toBe('island');
    // One has it now.
    await page.evaluate((need) => window.__game.sim.state.player.pack.push({ item: need, n: 1 }), need);
    await frames(page, 3);
    await expect(action(page)).not.toHaveClass(/off/);
    await expect(action(page)).toHaveAttribute('aria-label', verb);
    // Only now does the button show the tool. Before that its picture would have said what the words do not.
    if (asks) expect(await action(page).innerHTML()).not.toBe(picture);
    if (cave === 'choir') expect(await page.evaluate(() => window.__game.sim.masked)).toBe(true);
    else {
      await thumb(page, true);
      await page.evaluate(() => {
        const { state } = window.__game.sim;
        for (let i = 0; i < 300 && !Object.values(state.nodes.island ?? {}).some((n) => n.cleared); i++) window.__frames(1);
      });
      await thumb(page, false);
      await frames(page, 5);
      await expect(action(page)).toHaveAttribute('aria-label', 'Go in');
    }
    expect((await pass(page, false)).area).toBe(cave);
    await thumb(page, false);
    await expect(page.locator('.banner')).toContainText(PLACES[cave].name);
    // And out and in again without a stroke.
    await frames(page, 3);
    expect((await pass(page, false)).area).toBe('island');
    await thumb(page, false);
    await frames(page, 3);
    await expect(action(page)).toHaveAttribute('aria-label', 'Go in');
  });
}

for (const [cave, words] of [['rootcellar', 'Dry roots: step softly'], ['sump', 'Ice-cold water, deep and slow'], ['choir', 'It breathes: cross when it rests']] as const) {
  test(`the ${cave} says in words what its ground does, before anybody is on it, and shows what happens there`, async ({ page }) => {
    await countGl(page, true);
    await holdFrames(page);
    await goInto(page, cave);
    const seen = await page.evaluate((cave) => {
      const g = window.__game;
      const { sim, engine } = g;
      const { area, state } = sim;
      state.kept = [];
      state.caves[cave]!.rooms = 0xffff;
      engine.settings.quality = 1;
      engine.applyQuality();
      const { hazard } = area.cave!;
      const bad = (x: number, y: number) => hazard!.at.some((o) => Math.hypot(o.x - x, o.y - y) < 0.5);
      // A place two metres in front of it, on its southern side.
      const at = [...hazard!.at].sort((a, b) => b.y - a.y).find((o) => [1, 2].every((d) => {
        const t = Math.floor(o.y + d) * area.w + Math.floor(o.x);
        return !area.solid[t] && area.nodeAt[t]! < 0 && area.cave!.rooms[t] && !bad(o.x, o.y + d);
      }))!;
      Object.assign(state.player, { x: at.x, y: at.y + 2, prevX: at.x, prevY: at.y + 2 });
      document.querySelector('.toasts')!.replaceChildren();
      window.__frames(20);
      const words = [...document.querySelectorAll('.toast')].map((t) => t.textContent);
      return { words, x: at.x, y: at.y };
    }, cave);
    expect(seen.words).toEqual([words]);
    if (cave !== 'choir') return;
    // Its light: the pores themselves are brighter in the swell than in the rest, and by the shape of the cloud as well when they blow.
    const film = await page.evaluate(({ x, y }) => {
      const g = window.__game;
      const { sim, engine } = g;
      g.mode = 'held';
      const gl = engine.renderer.getContext();
      const n = 60;
      const px = new Uint8Array(n * n * 4);
      const every = 210;
      const from = Math.ceil(sim.state.tick / every) * every;
      return [6, 1.6, 2.6].map((s) => {
        sim.state.tick = from + Math.round(s * 30);
        for (let i = 0; i < 10; i++) engine.render(1, 0.05, null);
        const on = engine.onScreen(x, y, 0);
        gl.readPixels(Math.round((on.x / window.innerWidth) * gl.drawingBufferWidth - n / 2), Math.round((1 - on.y / window.innerHeight) * gl.drawingBufferHeight - n / 2), n, n, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + v), 0) / (n * n * 3);
      });
    }, seen);
    console.log(`the pores at rest, in the swell and in the blow: ${film.map((v) => v.toFixed(0)).join(' ')}`);
    expect(film[1]).toBeGreaterThan(film[0]! * 1.15);
    expect(film[2]).not.toBeCloseTo(film[0]!, 0);
  });
}
