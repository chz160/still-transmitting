import { expect as strict, test, type Page } from '@playwright/test';
import type { ItemId } from '../../src/data/items.ts';
import { DECOY } from '../../src/data/gear.ts';
import { TIME } from '../../src/data/light.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { idleInput } from '../../src/sim/types.ts';
import { FIRST_LOOK, type Look } from '../../src/data/survivors.ts';
import { SOME_LOOKS } from '../helpers/looks.ts';
import { ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { stage, type Stage } from '../helpers/screens.ts';

/** What is worn, carried and thrown, as it is drawn: at the size that the figure has on a phone, on a phone's screen. Frames come only when a test asks for them. */

declare const window: Window & TestWindow & {
  __settings: PhoneSettings;
  __stage: Stage;
  /** Draws the figure with these things, a quarter further round each time, and gives back the pixels around it for each. */
  figure(items: ItemId[], weapon: ItemId | null, place: Place, look?: Look): Uint8ClampedArray[];
};

const expect = strict.configure({ timeout: 20_000 });
test.use(ON_ISLAND);
test.describe.configure({ timeout: 300_000 });

type Place = 'day' | 'night' | 'cave';
const WORN: ItemId[] = ['hideCoat', 'paddedVest', 'waterskin', 'satchel', 'lantern', 'filterMask'];
const HELD: ItemId[] = ['stoneAxe', 'spear', 'machete', 'torch', 'bow', 'club'];
/** The figure stands in the middle of this many CSS px. */
const BOX = { w: 90, h: 110 };

async function dressing(page: Page): Promise<void> {
  await stage(page, 915, 412);
  await page.evaluate(([box, night, first]) => {
    const s = window.__stage;
    // The automatic choice goes from the medium to the lowest quality while these pictures are drawn, and two that are compared could fall on both sides of a step.
    s.g.engine.settings.quality = 0;
    s.g.engine.applyQuality();
    let last = '';
    window.figure = (items, weapon, place, look = first) => {
      if (place !== last) {
        s.fresh();
        if (place === 'cave') s.cave('B');
        else s.g.sim.state.tick = (place === 'night' ? night : 100) * 30;
        s.needs(100);
        last = place;
      }
      const { sim, engine } = s.g;
      const p = sim.state.player;
      (engine as unknown as { become(look: object): void }).become(look);
      p.pack = [...items, ...(weapon ? [weapon] : [])].map((item) => ({ item, n: 1 }));
      p.weapon = weapon;
      const { domElement: canvas, info } = (engine as unknown as { renderer: { domElement: HTMLCanvasElement; info: { render: { frame: number } } } }).renderer;
      const c = new OffscreenCanvas(box.w, box.h).getContext('2d', { willReadFrequently: true })!;
      return [0, 1, 2, 3].map((quarter) => {
        p.facing = Math.PI / 4 + 0.35 + (quarter * Math.PI) / 2;
        // Long enough for it to have turned round. Only the last of these is drawn.
        s.draw(false);
        window.__frames(8, 200);
        // Nothing breathes, and the water around the feet does not move on: each picture is of the same moment.
        Object.assign(engine, { time: 60 });
        Object.assign((engine as unknown as { player: { pose: { time: number } } }).player.pose, { time: 0 });
        s.draw(true);
        const { frame } = info.render;
        window.__frames(1, 1);
        s.draw(false);
        // Otherwise this would count the pixels of an older picture, or of none.
        if (engine.renderer.getContext().isContextLost()) throw new Error('no picture: the browser has taken the graphics away');
        if (info.render.frame === frame) throw new Error(`the game has drawn no picture (ready: ${engine.ready}, stocked: ${engine.stocked})`);
        c.drawImage(canvas, (innerWidth - box.w) / 2, innerHeight / 2 - box.h * 0.62, box.w, box.h, 0, 0, box.w, box.h);
        return c.getImageData(0, 0, box.w, box.h).data;
      });
    };
  }, [BOX, TIME.nightStarts + 40, FIRST_LOOK] as const);
}

/** For each side of the figure, how many pixels clearly differ between two ways to dress. */
const apart = (page: Page, place: Place, pairs: [string, ItemId[], ItemId | null, ItemId[], ItemId | null][]) =>
  page.evaluate(([place, pairs]) => {
    const seen = new Map<string, Uint8ClampedArray[]>();
    const of = (items: ItemId[], weapon: ItemId | null) => {
      const key = [...items, '+', weapon].join();
      // The first pictures of a place may still show how it came up.
      if (!seen.size) for (let i = 0; i < 2; i++) window.figure(items, weapon, place);
      return seen.get(key) ?? seen.set(key, window.figure(items, weapon, place)).get(key)!;
    };
    return pairs.map(([name, a, wa, b, wb], nth) => {
      const [x, y] = [of(a, wa), nth ? of(b, wb) : window.figure(b, wb, place)];
      return { name, sides: x.map((one, i) => {
        let n = 0;
        for (let k = 0; k < one.length; k += 4) if ([0, 1, 2].reduce((sum, c) => sum + Math.abs(one[k + c]! - y[i]![k + c]!), 0) > 30) n++;
        return n;
      }) };
    });
  }, [place, pairs] as const);

for (const place of ['day', 'night', 'cave'] as const) {
  test(`what is worn shows from every side, alone and with everything else: ${place}`, async ({ page }) => {
    await dressing(page);
    const all = (but?: ItemId) => WORN.filter((id) => id !== but);
    // The light of a lantern changes the whole picture in the dark, so there it is not in the pile, and is looked at by day.
    const lit = place === 'day';
    const pile = (but?: ItemId) => all(but).filter((id) => lit || id !== 'lantern');
    const found = await apart(page, place, [
      ['nothing twice', [], null, [], null],
      ...WORN.filter((id) => lit || id !== 'lantern').flatMap((id) => [[`${id} alone`, [id], null, [], null], [`${id} with the others`, pile(), null, pile(id), null]] as [string, ItemId[], null, ItemId[], null][]),
      ['coat and vest, or the coat', ['hideCoat', 'paddedVest'], null, ['hideCoat'], null],
      ['coat and vest, or the vest', ['hideCoat', 'paddedVest'], null, ['paddedVest'], null],
    ]);
    console.log(place, JSON.stringify(found.map((o) => [o.name, ...o.sides])));
    expect(found[0]!.sides).toEqual([0, 0, 0, 0]);
    for (const { name, sides } of found.slice(1)) for (const [i, n] of sides.entries()) expect(n, `${name}, side ${i}`).toBeGreaterThan(SHOWS);
  });
}
/** Pixels of the figure that differ. Without anything it has about 1,700. */
const SHOWS = 60;

for (const [nth, place] of (['day', 'night', 'cave'] as const).entries()) {
  test(`it goes with every look: each piece shows, and enough of the orange is left: ${place}`, async ({ page }) => {
    await dressing(page);
    // A third of them in each place. All pieces on all of them are looked at without a browser (tests/unit/worn-looks.test.ts); this is about the light and the shaders.
    const looks = SOME_LOOKS.filter((_, i) => i % 3 === nth);
    const seen = await page.evaluate(([place, looks, worn, first]) => {
      const pile = worn.filter((id) => place === 'day' || id !== 'lantern');
      // Whatever is plainly orange, in any light.
      const orange = (d: Uint8ClampedArray) => {
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i]! > 45 && d[i]! > d[i + 1]! * 1.5 && d[i + 1]! > d[i + 2]! * 1.2) n++;
        return n;
      };
      for (let i = 0; i < 2; i++) window.figure([], null, place);
      const bare = window.figure([], null, place, first).map(orange);
      return looks.map((look, i) => {
        const id = pile[i % pile.length]!;
        const [full, less] = [window.figure(pile, null, place, look), window.figure(pile.filter((o) => o !== id), null, place, look)];
        const sides = full.map((one, side) => {
          let n = 0;
          for (let k = 0; k < one.length; k += 4) if ([0, 1, 2].reduce((sum, c) => sum + Math.abs(one[k + c]! - less[side]![k + c]!), 0) > 30) n++;
          return n;
        });
        return { look: Object.values(look).join(' '), id, sides, orange: full.map((d, side) => orange(d) / bare[side]!) };
      });
    }, [place, looks, WORN, FIRST_LOOK] as const);
    console.log(place, JSON.stringify(seen.map((o) => [o.look, o.id, ...o.sides, ...o.orange.map((n) => +n.toFixed(2))])));
    expect(seen).toHaveLength(6);
    for (const { look, id, sides, orange } of seen) for (const i of [0, 1, 2, 3]) {
      expect(sides[i], `${id}, side ${i}, ${look}`).toBeGreaterThan(SHOWS);
      expect(orange[i], `orange, side ${i}, ${look}`).toBeGreaterThan(0.4);
    }
  });
}

test('what is in the hand shows from every side', async ({ page }) => {
  await dressing(page);
  const found = await apart(page, 'day', HELD.map((id) => [id, [], id, [], null]));
  console.log('held', JSON.stringify(found.map((o) => [o.name, ...o.sides])));
  for (const { name, sides } of found) for (const [i, n] of sides.entries()) expect(n, `${name}, side ${i}`).toBeGreaterThan(SHOWS / 2);
});

test('nothing hides the orange vest by which one finds oneself, and all of it costs no draw call', async ({ page }) => {
  await dressing(page);
  const all = await page.evaluate((worn) => ([[], [], [], worn, ...worn.map((id) => [id])] as ItemId[][]).map((items) => {
    const orange = window.figure(items, null, 'day').map((d) => {
      let n = 0;
      // The same colour that the search for the figure behind landmarks goes by (island.spec.ts).
      for (let i = 0; i < d.length; i += 4) if (d[i]! > 150 && d[i + 1]! > 60 && d[i + 1]! < 170 && d[i + 2]! < 90 && d[i]! - d[i + 1]! > 55) n++;
      return n;
    });
    const { calls, triangles } = (window.__game.engine as unknown as { stats: { calls: number; triangles: number } }).stats;
    return { orange, calls, triangles };
  }), WORN);
  const [bare, full] = all.slice(2);
  console.log(JSON.stringify(all));
  for (const [i, n] of full!.orange.entries()) {
    expect(n, `side ${i}`).toBeGreaterThan(60);
    expect(n, `side ${i}`).toBeGreaterThan(bare!.orange[i]! * 0.4);
  }
  expect(full!.calls).toBe(bare!.calls);
  // Twice at most, because it throws a shadow too.
  expect(full!.triangles).toBeGreaterThan(bare!.triangles);
  expect(full!.triangles - bare!.triangles).toBeLessThan(6000);
});

test('a decoy is thrown with the quick button, flies, rattles where everybody can see it, and somebody goes there', async ({ page }) => {
  await stage(page, 915, 412);
  const before = await page.evaluate(() => {
    const s = window.__stage;
    const g = s.fresh();
    const p = g.sim.state.player;
    s.pack(['decoy', 3], ['berries', 4]);
    p.quick = 'decoy';
    p.facing = 0;
    // Somebody who only looks on, from farther off than anybody can be made out.
    s.foe('watch', { id: 9, x: p.x + 13, prevX: p.x + 13, until: 99 });
    window.__frames(2);
    const button = document.querySelector<HTMLElement>('.btn.quick')!;
    delete (g.clock as { advance?: unknown }).advance;
    const { x, y, width, height } = button.getBoundingClientRect();
    return { label: button.getAttribute('aria-label'), x: x + width / 2, y: y + height / 2, size: Math.min(width, height) };
  });
  expect(before.label).toBe('Throw decoy, 3 left');
  expect(before.size).toBeGreaterThanOrEqual(48);
  await page.touchscreen.tap(before.x, before.y);
  const seen = await page.evaluate(() => {
    const { sim, engine } = window.__game;
    const { tins, rings } = (engine as unknown as { decoys: { tins: { n: number; mesh: { instanceMatrix: { array: ArrayLike<number> } } }; rings: { mesh: { visible: boolean } } } }).decoys;
    const height = () => (tins.n ? tins.mesh.instanceMatrix.array[13]! : 0);
    let highest = 0;
    let marks = 0;
    for (let i = 0; i < 90 && sim.state.decoys[0]?.air !== 0; i++) {
      window.__frames(1);
      highest = Math.max(highest, height());
    }
    const [down] = sim.state.decoys;
    if (!down) throw new Error('nothing was thrown');
    for (let i = 0; i < 90; i++) {
      window.__frames(1);
      marks = Math.max(marks, document.querySelectorAll('.cues i').length);
    }
    return {
      away: down.x - sim.state.player.x, rose: highest - height(), ring: rings.mesh.visible, marks, goes: sim.state.kept[0]!.mode,
      label: document.querySelector('.btn.quick')!.getAttribute('aria-label'), toasts: [...document.querySelectorAll('.toast')].map((e) => e.textContent).join(),
    };
  });
  expect(seen).toMatchObject({ label: 'Throw decoy, 2 left', ring: true, goes: 'lured' });
  expect(seen.away).toBeGreaterThan(DECOY.throws / 2);
  expect(seen.rose).toBeGreaterThan(0.8);
  expect(seen.marks).toBeGreaterThan(0);
  expect(seen.toasts).toContain('They go and look');
});

for (const [width, height] of [[915, 412], [740, 360], [568, 260]] as const) {
  test(`a decoy that is thrown lands in the picture, whichever way: ${width}x${height}`, async ({ page }) => {
    await stage(page, width, height);
    const seen = await page.evaluate((input) => {
      const { sim, engine } = window.__stage.fresh();
      const p = sim.state.player;
      for (const n of sim.area.nodes) if (Math.hypot(n.x - p.x, n.y - p.y) < 12) sim.nodeChange(sim.area.id, n.tile).back = 1e9;
      return Array.from({ length: 16 }, (_, i) => {
        sim.state.decoys = [];
        p.pack = [{ item: 'decoy', n: 1 }];
        p.facing = (i / 8) * Math.PI;
        sim.step({ ...input, commands: [{ type: 'use', item: 'decoy' }] });
        for (let n = 0; n < 90 && sim.state.decoys[0]?.air !== 0; n++) sim.step({ ...input });
        window.__frames(2);
        const [d] = sim.state.decoys;
        if (!d) throw new Error('nothing was thrown');
        const at = engine.onScreen(d.x, d.y, 0);
        return { way: i, far: Math.hypot(d.x - p.x, d.y - p.y), edge: Math.min(at.x, innerWidth - at.x, at.y, innerHeight - at.y) };
      });
    }, idleInput());
    console.log(JSON.stringify(seen.map((o) => [o.way, +o.far.toFixed(1), Math.round(o.edge)])));
    const whole = seen.filter((o) => o.far > DECOY.throws - 0.3);
    // Straight down the picture is the shortest way out of it, so that one has to be among them.
    strict(whole.map((o) => o.way)).toContain(2);
    strict(whole.length).toBeGreaterThan(8);
    // On the ground the tin is some 10 px wide there.
    for (const { way, edge } of seen) strict(edge, `facing ${way} of 16`).toBeGreaterThan(8);
  });
}

test('the words about a decoy fit what those in sight do: the blind are fooled, and at night nobody unseen is given away', async ({ page }) => {
  await stage(page, 740, 360);
  const seen = await page.evaluate(([input, night]) => ([['hollow', 'listen', 100, 6], ['watcher', 'watch', 100, 8], ['watcher', 'watch', night, 11]] as const).map(([type, mode, second, far]) => {
    const s = window.__stage;
    const { sim, hud } = s.fresh();
    const p = sim.state.player;
    for (const n of sim.area.nodes) if (Math.hypot(n.x - p.x, n.y - p.y) < 14) sim.nodeChange(sim.area.id, n.tile).back = 1e9;
    sim.state.tick = second * 30;
    s.needs(100);
    s.hush();
    p.facing = 0;
    p.pack = [{ item: 'decoy', n: 1 }];
    s.foe(mode, { type, hp: 55, x: p.x + far, prevX: p.x + far, until: 99, quiet: 99 });
    sim.step({ ...input, commands: [{ type: 'use', item: 'decoy' }] });
    const modes = new Set<string>();
    for (let n = 0; n < 75; n++) {
      sim.step({ ...input });
      hud.onEvents(sim.events);
      modes.add(sim.state.kept[0]!.mode);
    }
    return { modes: [...modes].join(), said: [...document.querySelectorAll('.toast')].map((e) => e.textContent).join() };
  }), [idleInput(), TIME.nightStarts + 40] as const);
  strict(seen[0]!.modes).toContain('strike');
  strict(seen[0]!.said).toBe('They go and look');
  strict(seen[1]!.modes).toContain('lured');
  strict(seen[1]!.said).toBe('They go and look');
  strict(seen[2]!.modes).toContain('lured');
  strict(seen[2]!.said).toBe('');
});

test('nothing is said too early about a decoy: not of one that stands too near, nor of a guard that notices the player, and never both words', async ({ page }) => {
  await stage(page, 740, 360);
  const seen = await page.evaluate((input) => ([
    // Each walks away from the player, and then goes and looks.
    { type: 'breaker', mode: 'watch', far: 3, more: {} },
    { type: 'caller', mode: 'watch', far: 2, more: {} },
    // It comes for the player.
    { type: 'watcher', mode: 'guard', far: 8, more: {} },
    // It has seen what that is.
    { type: 'watcher', mode: 'watch', far: 8, more: { wise: true as const } },
  ] as const).map(({ type, mode, far, more }) => {
    const s = window.__stage;
    const { sim, hud } = s.fresh();
    const p = sim.state.player;
    for (const n of sim.area.nodes) if (Math.hypot(n.x - p.x, n.y - p.y) < 16) sim.nodeChange(sim.area.id, n.tile).back = 1e9;
    sim.state.tick = 100 * 30;
    s.needs(100);
    s.hush();
    p.facing = Math.PI / 2;
    p.pack = [{ item: 'decoy', n: 1 }];
    s.foe(mode, { type, hp: 55, x: p.x + far, prevX: p.x + far, until: 99, quiet: 99, ...more, ...(mode === 'guard' && { post: { x: p.x + far, y: p.y } }) });
    sim.step({ ...input, commands: [{ type: 'use', item: 'decoy' }] });
    const modes = new Set<string>();
    const said: (string | null)[] = [];
    for (let n = 0; n < 240; n++) {
      sim.step({ ...input });
      hud.onEvents(sim.events);
      modes.add(sim.state.kept[0]!.mode);
      // Read at once: on a slow machine a message may be gone by the end.
      if (sim.events.some((e) => e.type === 'fooled' || e.type === 'unmoved')) said.push([...document.querySelectorAll('.toast')].at(-1)?.textContent ?? null);
    }
    return { modes: [...modes].join(), said };
  }), idleInput());
  console.log(JSON.stringify(seen));
  strict(seen[0]!.modes).toContain('lured');
  strict(seen[1]!.modes).toContain('lured');
  strict(seen[2]!.modes).toContain('circle');
  strict(seen.map((o) => o.said)).toEqual([['They go and look'], ['They go and look'], [], ['They are not fooled']]);
});

test('a decoy and the ring around it are to be seen in the picture, also with less flashing', async ({ page }) => {
  await stage(page, 740, 360);
  for (const lessFlash of [false, true]) {
    const seen = await page.evaluate(([lessFlash, rattles]) => {
      window.__settings.set({ lessFlash });
      const { sim, engine } = window.__stage.fresh();
      window.__stage.draw(true);
      const p = sim.state.player;
      sim.state.tick = 100 * 30;
      window.__frames(2, 200);
      const { material } = (engine as unknown as { decoys: { rings: { mesh: { material: { visible: boolean } } } } }).decoys.rings.mesh;
      const { domElement: canvas } = (engine as unknown as { renderer: { domElement: HTMLCanvasElement } }).renderer;
      const c = new OffscreenCanvas(innerWidth, innerHeight).getContext('2d', { willReadFrequently: true })!;
      const look = (decoy: boolean, ring: boolean) => {
        sim.state.decoys = decoy ? [{ id: 1, area: sim.area.id, x: p.x + 2, y: p.y, from: { x: p.x, y: p.y }, air: 0, left: rattles - 3.3, blows: 3, told: false }] : [];
        material.visible = ring;
        engine.render(1, 0, null);
        c.drawImage(canvas, 0, 0, innerWidth, innerHeight);
        return c.getImageData(0, 0, innerWidth, innerHeight).data;
      };
      const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
        let n = 0;
        for (let k = 0; k < a.length; k += 4) if (Math.abs(a[k]! - b[k]!) + Math.abs(a[k + 1]! - b[k + 1]!) + Math.abs(a[k + 2]! - b[k + 2]!) > 30) n++;
        return n;
      };
      look(true, true);
      const [all, again, tin, none] = [look(true, true), look(true, true), look(true, false), look(false, false)];
      material.visible = true;
      window.__stage.draw(false);
      return { still: apart(all, again), ring: apart(all, tin), tin: apart(tin, none) };
    }, [lessFlash, DECOY.rattles] as const);
    console.log(JSON.stringify(seen));
    strict(seen.still).toBe(0);
    strict(seen.ring, `ring, ${lessFlash ? 'less' : 'usual'} flashing`).toBeGreaterThan(200);
    strict(seen.tin).toBeGreaterThan(150);
  }
});

test('the bow says how many arrows are left, on either side, and when the last one is gone', async ({ page }) => {
  await stage(page, 740, 360);
  for (const left of [false, true]) {
    const seen = await page.evaluate((left) => {
      window.__settings.set({ left });
      const s = window.__stage;
      const g = s.fresh();
      const p = g.sim.state.player;
      s.pack(['bow', 1], ['arrow', 1]);
      p.weapon = 'bow';
      p.facing = 0;
      s.foe('circle', { x: p.x + 5, prevX: p.x + 5, until: 99 });
      window.__frames(2);
      const badge = document.querySelector<HTMLElement>('.btn.main b')!;
      const [b, m] = [badge, badge.parentElement!].map((e) => e.getBoundingClientRect()) as [DOMRect, DOMRect];
      const font = parseFloat(getComputedStyle(badge).fontSize);
      const first = badge.textContent;
      const told = badge.parentElement!.getAttribute('aria-description');
      // The arrow leaves the bow 0.55 s after the press.
      s.play(20, true);
      window.__frames(2);
      return { first, told, font, inside: b.left >= -1 && b.right <= innerWidth + 1 && b.top >= 0 && b.bottom <= innerHeight, side: m.x > innerWidth / 2, then: document.querySelector('.btn.main b')?.textContent ?? null, toast: [...document.querySelectorAll('.toast')].map((e) => e.textContent).join() };
    }, left);
    expect(seen).toMatchObject({ first: '1', inside: true, side: !left });
    expect(seen.told).toContain('1 arrow left');
    expect(seen.font).toBeGreaterThanOrEqual(16);
    expect(seen.toast).toContain('That was your last arrow');
  }
});
