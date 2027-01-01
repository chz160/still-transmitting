import { expect as strict, test, type Page } from '@playwright/test';
import { BREATH } from '../../src/data/hazards.ts';
import { ROOM_OPENS, ROOM_OPENS_SLOWLY, TIME } from '../../src/data/light.ts';
import { SLEEP } from '../../src/data/sleep.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { compare, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { HUD_SCREENS, SCREENS, show, stage, type Screen, type Stage } from '../helpers/screens.ts';
import { CAVE_IDS } from '../helpers/underground.ts';

/** "Less flashing": nothing that covers the screen lights up for a moment, nothing blinks fast, and whatever that told is told in another way. */

declare const window: Window & TestWindow & { __settings: PhoneSettings; __stage: Stage };

const expect = strict.configure({ timeout: 20_000 });
test.use(ON_ISLAND);
test.describe.configure({ timeout: 240_000 });

/** So much brighter or darker and back again, as a part of the whole, in so many seconds, is a flash. */
const FLASH = { by: 0.1, within: 1.5 };
/** So much of the dark gone in so many seconds is like a lamp that is switched on. */
const SUDDEN = { by: 0.35, within: 0.5 };

/** Opens it, plays on for so many seconds, and says how often each layer over the whole screen flashed, and whether the dark went away or the red came suddenly, even if it stayed. */
const flashed = (page: Page, open: string, seconds: number, then: string, next: string) =>
  page.evaluate(([open, seconds, then, next, { by, within }, sudden]) => {
    const g = window.__stage.g as unknown as { clock: { advance?: unknown } };
    delete g.clock.advance;
    const seen = new Map<Element, number[]>();
    const steps = Math.round(seconds * 20);
    for (let i = 0; i < steps; i++) {
      // How it was before counts as well.
      if (i === 2) (new Function(`return (${open})`)() as Screen['open'])(window.__stage);
      if (i === 3 && next) (new Function(`return (${next})`)() as Screen['open'])(window.__stage);
      if (i === steps / 2 && then) window.__stage.tap(then);
      window.__frames(1, 50);
      for (const e of document.querySelectorAll<HTMLElement>('#app *')) {
        if (e.id === 'view' || e.offsetWidth * e.offsetHeight < innerWidth * innerHeight * 0.1 || !(e.matches('.night, .hurt, .beacon, .gathering') || getComputedStyle(e).animationName !== 'none')) continue;
        if (!seen.has(e)) seen.set(e, Array.from({ length: i }, () => 0));
        seen.get(e)!.push(e.checkVisibility() ? Number(getComputedStyle(e).opacity) : 0);
      }
    }
    const out: Record<string, number> = {};
    for (const [e, v] of seen) {
      let n = 0;
      const wide = Math.round(within * 20);
      for (let i = 1; i < v.length - 1; i++) {
        const [before, after] = [v.slice(Math.max(0, i - wide), i), v.slice(i + 1, i + wide)];
        const up = v[i]! - Math.max(Math.min(...before), Math.min(...after)) > by;
        const down = Math.min(Math.max(...before), Math.max(...after)) - v[i]! > by;
        // The top of it, and the first of several that are as high.
        if ((up && v[i]! > v[i - 1]! && v[i]! >= v[i + 1]!) || (down && v[i]! < v[i - 1]! && v[i]! <= v[i + 1]!)) n++;
      }
      if (n) out[e.className] = n;
      const span = Math.round(sudden.within * 20);
      if (e.matches('.night') && v.some((dark, i) => Math.max(dark, ...v.slice(Math.max(0, i - span), i)) - dark > sudden.by)) out[`${e.className}, gone at once`] = 1;
      if (e.matches('.hurt') && v.some((red, i) => red - Math.min(red, ...v.slice(Math.max(0, i - span), i)) > sudden.by)) out[`${e.className}, there at once`] = 1;
    }
    return out;
  }, [open, seconds, then, next, FLASH, SUDDEN] as const);

const NIGHT = TIME.day - 60;
/** Early enough that the beacon is not seen yet. A game begins at `TIME.start`. */
const DUSK = TIME.duskStarts - TIME.start + 1;
/** Everything that lights up or darkens the whole screen for a moment, how long to look at it, what happens one picture later, what to tap half way through, and what flashes when that is allowed. */
const MOMENTS: (Screen & { seconds: number; next?: Screen['open']; then?: string; flashes: string[] })[] = [
  { name: 'spores in the throat', seconds: 2, flashes: ['layer hurt', 'layer hurt, there at once'], open: (s) => s.on({ type: 'cough', x: 0, y: 0, dx: 0, dy: 1, damage: 12 }) },
  { name: 'a hit', seconds: 2, flashes: ['layer hurt', 'layer hurt, there at once'], open: (s) => s.on({ type: 'playerHurt', x: 0, y: 0, damage: 20 }) },
  { name: 'close to defeat, and red until something is done', seconds: 5, flashes: ['layer hurt, there at once'], open: (s) => void (s.g.sim.state.player.hp = 20) },
  { name: 'the beacon at night', seconds: 7, flashes: ['beacon'], open: (s) => {
    const { state, area } = s.g.sim;
    const mast = area.places.find((p) => p.id === 'mast')!;
    Object.assign(state.player, { x: mast.x, y: mast.y + 40, prevX: mast.x, prevY: mast.y + 40 });
    state.tick = 30 * NIGHT_AT;
  } },
  { name: 'getting up after a night', seconds: 6, then: '[data-act=up]', flashes: ['layer night, gone at once'], open: (s) => s.on({ type: 'woke', by: 'dawn', x: 0, y: 0, night: {} }) },
  { name: 'getting up in the cell', seconds: 6, then: '[data-act=up]', flashes: ['layer night, gone at once'], open: (s) => s.g.wakeInCell('hunger') },
  // Whoever has just come to another map or got up has the last of the dark before their eyes. It must not go away for a moment when the next one comes.
  { name: 'falling while the dark goes', seconds: 2.6, flashes: [], open: (s) => void (s.g.shade = 0.75), next: (s) => void Object.assign(s.g.sim.state.player, { hp: 40, defeated: true, cause: 'kept', sinceHurt: 0 }) },
  { name: 'lying down again while the dark goes', seconds: 2.6, flashes: [], open: (s) => (s.piece('shelter'), (s.g.sim.state.tick = 30 * DUSK_AT), void (s.g.shade = 0.75)), next: (s) => void Object.assign(s.g.sim.state.player, { act: { kind: 'work', t: 0, dur: LIE_DOWN, done: false, verb: 'sleep', piece: 900 } }) },
  { name: 'the end of a survivor, and the landing of the next', seconds: 8, then: '[data-act=next]', flashes: ['layer night, gone at once'], open: (s) => (Object.assign(s.g.sim.state.player, { defeated: true, captured: true, hp: 0, cause: 'kept' }), s.on({ type: 'defeat' })) },
];
declare const NIGHT_AT: number;
declare const DUSK_AT: number;
declare const LIE_DOWN: number;

for (const less of [true, false]) {
  test(`what lights up the whole screen ${less ? 'does so no more with less flashing, and is told all the same' : 'does so without the setting, so this would find it'}`, async ({ page }) => {
    await stage(page);
    await page.evaluate((all) => void Object.assign(window, all), { NIGHT_AT: NIGHT, DUSK_AT: DUSK, LIE_DOWN: SLEEP.lieDown });
    for (const m of MOMENTS) {
      await show(page, m, { lessFlash: less });
      const told = await page.evaluate(() => ({
        struck: document.querySelector('.health.struck') !== null,
        beacon: Number(document.querySelector<HTMLElement>('.beacon')!.style.opacity),
        heard: window.__stage.g.sim.state.player.hp,
      }));
      if (less && m.name === 'a hit') expect(told.struck).toBe(true);
      if (less && m.name.startsWith('the beacon')) expect(told.beacon).toBeGreaterThan(0.1);
      await show(page, { name: '', open: () => {} }, { lessFlash: less });
      const seen = await flashed(page, m.open.toString(), m.seconds, m.then ?? '', m.next?.toString() ?? '');
      if (less) expect(seen, m.name).toEqual({});
      else expect(Object.keys(seen), m.name).toEqual(m.flashes);
    }
  });
}

test('the glow of those who gather swells, and is steady with less flashing', async ({ page }) => {
  await stage(page);
  const range = (lessFlash: boolean) => page.evaluate((lessFlash) => {
    window.__settings.set({ lessFlash });
    const glow = window.__stage.g.gathering as unknown as { root: HTMLElement; update(way: object, near: number, seconds: number): void };
    const seen = Array.from({ length: 100 }, (_, i) => (glow.update({ right: 1, up: 0 }, 1, i / 10), Number(glow.root.querySelector<HTMLElement>('.gathering')!.style.opacity)));
    return { least: Math.min(...seen), most: Math.max(...seen) };
  }, lessFlash);
  const [even, swells] = [await range(true), await range(false)];
  expect(swells.most - swells.least).toBeGreaterThan(0.2);
  expect(even.most - even.least).toBe(0);
  expect(even.least).toBeGreaterThan(0.4);
});

test('with less flashing no page and no part of the controls blinks more than three times a second', async ({ page }) => {
  await stage(page);
  const quick = async (lessFlash: boolean) => {
    const out: Record<string, string[]> = {};
    for (const screen of SCREENS) {
      await show(page, screen, { lessFlash });
      const found = await page.evaluate(() => document.getAnimations().flatMap((a) => {
        const { iterations, duration } = a.effect!.getComputedTiming() as { iterations: number; duration: number };
        const e = (a.effect as KeyframeEffect).target!;
        return iterations > 1 && duration < 1000 / 3 ? [`${e.className} every ${duration} ms`] : [];
      }));
      if (found.length) out[screen.name] = found;
    }
    return out;
  };
  expect(await quick(true)).toEqual({});
});

test('what blinks stands out without it: a low need, and a blow that only a dodge avoids', async ({ page }) => {
  await stage(page);
  const running = async (name: string, lessFlash: boolean, of: string) => {
    await show(page, HUD_SCREENS.find((s) => s.name.startsWith(name))!, { lessFlash });
    return page.evaluate((of) => document.getAnimations().filter((a) => (a.effect as KeyframeEffect).target!.closest(of) && a.effect!.getComputedTiming().iterations! > 1).length, of);
  };
  expect(await running('needs empty', false, '.need')).toBeGreaterThan(0);
  expect(await running('needs empty', true, '.need')).toBe(0);
  await expect(page.locator('.need[data-level="2"]')).toHaveText(['Thirsty!', 'Cold!', 'Hungry!']);
  expect(await running('a blow that only', false, '.btn.dodge')).toBeGreaterThan(0);
  expect(await running('a blow that only', true, '.btn.dodge')).toBe(0);
  const ring = await page.evaluate(() => {
    const { opacity, borderTopWidth } = getComputedStyle(document.querySelector('.btn.dodge.must')!, '::after');
    return { opacity: Number(opacity), wide: parseFloat(borderTopWidth) };
  });
  expect(ring.opacity).toBeGreaterThan(0.5);
  expect(ring.wide).toBeGreaterThanOrEqual(2);
});

test('the flames of a fire stand still with less flashing', async ({ page }) => {
  await stage(page);
  const moves = async (lessFlash: boolean) => {
    await show(page, SCREENS.find((s) => s.name === 'a fire to cook at')!, { lessFlash });
    return page.evaluate(() => {
      const { flames } = (window.__game.engine as unknown as { structures: { flames: { count: number; instanceMatrix: { array: ArrayLike<number> } } } }).structures;
      window.__stage.draw(true);
      const tall = Array.from({ length: 12 }, () => (window.__frames(1, 50), flames.instanceMatrix.array[5]!));
      window.__stage.draw(false);
      return { fires: flames.count, by: Math.max(...tall) - Math.min(...tall) };
    });
  };
  expect(await moves(true)).toEqual({ fires: 1, by: 0 });
  expect((await moves(false)).by).toBeGreaterThan(0.05);
});

test('the light of a torch burns evenly with less flashing', async ({ page }) => {
  await stage(page, 420, 240);
  const wavers = async (lessFlash: boolean) => {
    await show(page, { name: '', open: (s) => {
      s.pack(['torch', 1]);
      Object.assign(s.g.sim.state.player, { weapon: 'torch' });
      s.g.sim.state.tick = 30 * NIGHT_AT;
    } }, { lessFlash });
    const shots: Buffer[] = [];
    await page.evaluate(() => {
      window.__stage.draw(true);
      window.__game.hud.root.style.visibility = 'hidden';
      window.__frames(20, 50);
    });
    for (let i = 0; i < 6; i++) {
      await page.evaluate(() => window.__frames(1, 70));
      shots.push(await page.screenshot());
    }
    const by: number[] = [];
    for (let i = 1; i < shots.length; i++) by.push((await compare(page, shots[i - 1]!, shots[i]!)).mean);
    await page.evaluate(() => (window.__stage.draw(false)));
    return Math.max(...by);
  };
  await page.evaluate((at) => void Object.assign(window, { NIGHT_AT: at }), NIGHT);
  const [even, free] = [await wavers(true), await wavers(false)];
  console.log(`between two pictures the light changes by ${even.toFixed(2)} with less flashing and by ${free.toFixed(2)} without`);
  expect(free).toBeGreaterThan(even * 3);
  expect(even).toBeLessThan(0.3);
});

test('whoever is struck lights up, and with less flashing only jerks aside', async ({ page }) => {
  await stage(page);
  const struck = async (lessFlash: boolean) => {
    await show(page, { name: '', open: (s) => {
      const { player: p, animals } = s.g.sim.state;
      s.foe('circle');
      animals.push({
        id: 78, area: 'island', kind: 'boar', x: p.x - 1.6, y: p.y, prevX: p.x - 1.6, prevY: p.y, facing: 0, vx: 0, vy: 0, hp: 30, mode: 'graze', t: 0, until: 9, home: { x: p.x, y: p.y }, from: null, fright: null, way: null, steer: 9, stuck: 0, nerve: 0,
        angry: 0, spares: 0, struck: false,
      } as never);
    } }, { lessFlash });
    return page.evaluate(() => {
      type View = { pose: { hurt: number }; figure: { mesh: { material: { emissive?: { r: number; g: number; b: number } } }; bones: { rotation: { z: number } }[] } };
      const engine = window.__game.engine as unknown as { player: View; kept: Map<number, View>; animals: Map<number, View>; onEvents(e: object[]): void };
      const { x, y } = window.__game.sim.state.player;
      const views = { player: engine.player, kept: engine.kept.get(77)!, animal: engine.animals.get(78)! };
      const glows = Object.fromEntries(Object.keys(views).map((k) => [k, 0])) as Record<keyof typeof views, number>;
      let jerk = 0;
      const at = { x, y, dx: 1, dy: 0, damage: 5, dead: false };
      engine.onEvents([{ type: 'playerHurt', ...at }, { type: 'keptHit', id: 77, ...at }, { type: 'animalHit', id: 78, kind: 'boar', ...at }]);
      const hit = Object.values(views).every((v) => v.pose.hurt === 0);
      for (let i = 0; i < 12; i++) {
        window.__frames(1, 16);
        for (const [k, v] of Object.entries(views)) {
          const e = v.figure.mesh.material.emissive;
          glows[k as keyof typeof views] = Math.max(glows[k as keyof typeof views], e ? Math.max(e.r, e.g, e.b) : 0);
        }
        jerk = Math.max(jerk, Math.abs(views.animal.figure.bones[1]!.rotation.z));
      }
      return { hit, glows, jerk };
    });
  };
  const [even, lit] = [await struck(true), await struck(false)];
  for (const [who, glow] of Object.entries(lit.glows)) expect(glow, who).toBeGreaterThan(0.2);
  expect(even).toMatchObject({ hit: true, glows: { player: 0, kept: 0, animal: 0 } });
  // The jerk is no light. It stays, or a hit on an animal would hardly show.
  expect(lit.jerk).toBeGreaterThan(0.1);
  expect(even.jerk).toBeCloseTo(lit.jerk, 5);
});

/** The cell of the Tidewell, under the lamp of the cage, and in the others a place near a lamp or the root's own light, with whatever key gear lies in there. */
const LIT = { tidewell: ['@', ['machete']], rootcellar: ['L', ['steelPick']], sump: ['L', ['filterMask', 'modulator']], choir: ['l', []] } as const;
for (const id of CAVE_IDS) {
  test(`in the ${id} its lamps, a torch and the lantern burn evenly with less flashing, and the glint on key gear stays`, async ({ page }) => {
    await stage(page);
    const [letter, gear] = LIT[id];
    const watch = async (lessFlash: boolean) => {
      await show(page, { name: '', open: new Function('s', `s.cave('${letter}', '${id}')`) as Screen['open'] }, { lessFlash });
      return page.evaluate(([id, gear]) => {
        const { sim, engine } = window.__game;
        const inside = engine as unknown as {
          glints: { group: { children: { visible: boolean; scale: { x: number } }[] } };
          own: { color: { r: number } };
          terrain: { mat: object };
          renderer: { properties: { get(m: object): { uniforms: { uLampPower: { value: { x: number; y: number } } } } } };
        };
        // A station glints as well until somebody has laid a hand on it. Here it is about the gear.
        if (id === 'tidewell') sim.state.puzzles.tidewell = { steps: {}, seen: ['tideScreen', 'tideBox'], idle: 0, day: 0, lamps: 0, open: false, by: null };
        window.__stage.draw(true);
        window.__frames(1, 50);
        window.__stage.draw(false);
        const lamps = inside.renderer.properties.get(inside.terrain.mat).uniforms.uLampPower.value;
        const p = sim.state.player;
        const swings = (of: () => number) => {
          // The light of what is taken in hand comes on first.
          window.__frames(30, 50);
          const seen = Array.from({ length: 60 }, () => (window.__frames(1, 50), of()));
          return Number((Math.max(...seen) - Math.min(...seen)).toFixed(4));
        };
        const own = (item: 'torch' | 'lantern') => {
          window.__stage.pack([item, 1]);
          p.weapon = item === 'torch' ? item : null;
          return swings(() => inside.own.color.r);
        };
        const glints = () => inside.glints.group.children.filter((c) => c.visible);
        const out = { torch: own('torch'), lantern: own('lantern'), lit: lamps.x > 0, lamps: lamps.y, glint: [] as number[], there: [] as number[] };
        for (const item of gear) {
          sim.state.drops = [{ id: 950, area: id, x: p.x + 0.9, y: p.y, item, n: 1, delay: 0 }];
          out.glint.push(swings(() => Math.max(0, ...glints().map((c) => c.scale.x))));
          out.there.push(glints().length);
        }
        return out;
      }, [id, gear] as const);
    };
    const [even, free] = [await watch(true), await watch(false)];
    expect(even).toEqual({ torch: 0, lantern: 0, lit: true, lamps: 0, glint: gear.map(() => 0), there: gear.map(() => 1) });
    expect(free.torch).toBeGreaterThan(0.05);
    // The root does not flicker, it breathes: that is the next test.
    if (id !== 'choir') expect(free.lamps).toBeGreaterThan(0);
    for (const by of free.glint) expect(by).toBeGreaterThan(0.5);
  });
}

test('the root in the Choir shines evenly with less flashing, and its pores still rise before it blows', async ({ page }) => {
  await stage(page);
  const breath = async (lessFlash: boolean) => {
    await show(page, { name: '', open: (s) => s.cave('*', 'choir') }, { lessFlash });
    return page.evaluate((every) => {
      const { sim, engine } = window.__game;
      const inside = engine as unknown as {
        terrain: { mat: object };
        caverns: { pores: { scale: { y: number } }[] };
        renderer: { properties: { get(m: object): { uniforms: { uLampPower: { value: { x: number } } } } } };
      };
      window.__stage.draw(true);
      window.__frames(1, 50);
      window.__stage.draw(false);
      const lamps = inside.renderer.properties.get(inside.terrain.mat).uniforms.uLampPower.value;
      const [light, pores]: number[][] = [[], []];
      const from = Math.ceil(sim.state.tick / (every * 30)) * every * 30;
      for (let tick = 0; tick < every * 30; tick += 3) {
        sim.state.tick = from + tick;
        window.__frames(1, 50);
        light!.push(lamps.x);
        pores!.push(inside.caverns.pores[0]!.scale.y);
      }
      const by = (of: number[]) => Number((Math.max(...of) - Math.min(...of)).toFixed(4));
      return { lit: Math.min(...light!) > 0, light: by(light!), pores: by(pores!) };
    }, BREATH.every);
  };
  const [even, free] = [await breath(true), await breath(false)];
  expect(even).toMatchObject({ lit: true, light: 0 });
  expect(even.pores).toBeGreaterThan(1);
  expect(free.light).toBeGreaterThan(0.5);
  expect(free.pores).toBe(even.pores);
});

/** Seconds into a breath: at rest, then all of the swell, the blow and the rest after it. */
const FILM = [-1, 0, 0.4, 0.8, 1.2, 1.6, 1.9, 2.05, 2.2, 2.4, 2.8, 3.2, 3.6, 4];

test('with less flashing the breath of the root does not light up the picture, and is seen, heard and marked all the same', async ({ page }) => {
  await stage(page, 420, 240);
  const breath = async (lessFlash: boolean) => {
    // In the nave, with pores on all sides, where there is more of it in the picture than anywhere else.
    await show(page, { name: '', open: (s) => (s.cave('2', 'choir'), s.g.banner.clear()) }, { lessFlash, lessShake: lessFlash });
    return page.evaluate(([film, every]) => {
      const s = window.__stage;
      const { sim, engine } = window.__game;
      const { sound, hud } = s.g as unknown as { sound: { log: string[] }; hud: { root: HTMLElement } };
      const p = sim.state.player;
      sim.state.kept = [];
      const { at } = sim.area.cave!.hazard!;
      const middle = { x: at.reduce((n, o) => n + o.x, 0) / at.length, y: 38.5 };
      Object.assign(p, { ...middle, prevX: middle.x, prevY: middle.y });
      sim.state.caves.choir!.rooms = 0xffff;
      engine.setSim(sim);
      const gl = engine.renderer.getContext();
      const { width, height } = engine.renderer.domElement;
      const picture = () => {
        s.draw(true);
        window.__frames(1, 50);
        const px = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px);
        s.draw(false);
        return px;
      };
      const start = (Math.ceil(sim.state.tick / every) + 1) * every;
      window.__frames(60, 50);
      const all = film.map((at) => {
        sim.state.tick = start + Math.round(at * 30);
        return picture();
      });
      const mean = (px: Uint8Array) => px.reduce((n, v, i) => (i % 4 === 3 ? n : n + v), 0) / (px.length * 0.75);
      // How much of the picture is clearly not as it was at rest.
      const other = (px: Uint8Array) => {
        let n = 0;
        for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i]! - all[0]![i]!) + Math.abs(px[i + 1]! - all[0]![i + 1]!) + Math.abs(px[i + 2]! - all[0]![i + 2]!) > 60) n++;
        return n / (px.length / 4);
      };
      // The same from where none of it can be seen: heard, and a mark that points there.
      sim.state.tick = start + every - 2;
      s.before([middle.x, 62.5]);
      sim.state.caves.choir!.rooms = 1;
      hud.root.querySelectorAll('.cues i').forEach((e) => e.remove());
      sound.log.length = 0;
      s.play(4);
      return { bright: all.map(mean), other: all.map(other), heard: [...sound.log], marks: hud.root.querySelectorAll('.cues i').length };
    }, [FILM, BREATH.every * 30] as const);
  };
  const [even, free] = [await breath(true), await breath(false)];
  /** How much brighter or darker the whole picture is at the most than at rest, as a part of the brightest there is. */
  const swing = (f: { bright: number[] }) => (Math.max(...f.bright) - Math.min(...f.bright)) / 255;
  const before = FILM.map((at, i) => [at, i] as const).filter(([at]) => at > 0.8 && at < BREATH.swell).map(([, i]) => i);
  expect(swing(even)).toBeLessThan(FLASH.by * 0.35);
  expect(swing(free)).toBeGreaterThan(swing(even) * 2);
  for (const f of [even, free]) {
    expect(f.heard).toContain('swell');
    expect(f.marks).toBeGreaterThan(0);
    // It can be seen before it blows.
    expect(Math.max(...before.map((i) => f.other[i]!))).toBeGreaterThan(0.01);
    // And that it blows, over a good part of the picture.
    expect(f.other[FILM.indexOf(2.4)]).toBeGreaterThan(0.1);
  }
});

for (const id of CAVE_IDS) {
  test(`a room in the ${id} comes out of the black more slowly with less flashing`, async ({ page }) => {
    await stage(page);
    const opens = async (lessFlash: boolean) => {
      await show(page, { name: '', open: new Function('s', `s.cave('', '${id}')`) as Screen['open'] }, { lessFlash });
      return page.evaluate((id) => {
        const rooms = (window.__game.engine as unknown as { rooms: { shown: number[] } }).rooms;
        const own = window.__game.sim.state.caves[id]!;
        const before = own.rooms;
        // The next one that is still black.
        const next = [1, 2, 3, 4, 5].find((i) => !((before >> i) & 1))!;
        own.rooms = before | (1 << next);
        let [seconds, most, was] = [0, 0, 0];
        while (rooms.shown[next]! < 1 && seconds < 5) {
          window.__frames(1, 50);
          seconds += 0.05;
          most = Math.max(most, rooms.shown[next]! - was);
          was = rooms.shown[next]!;
        }
        return { seconds, most };
      }, id);
    };
    const [slow, quick] = [await opens(true), await opens(false)];
    expect(slow.seconds).toBeCloseTo(ROOM_OPENS_SLOWLY, 0);
    expect(slow.most).toBeLessThan(0.05);
    expect(quick.seconds).toBeLessThan(ROOM_OPENS + 0.2);
  });
}

test('out of the dark of a cave the day comes slowly with less flashing', async ({ page }) => {
  await stage(page, 420, 240);
  /** How bright the picture is, under the dark that lies over it, just before the way out and every 0.4 s after it. From 0 to 1, where 1 is how it is in the end. */
  const comes = async (lessFlash: boolean) => {
    await show(page, { name: '', open: (s) => (s.cave(), s.g.banner.clear()) }, { lessFlash });
    const seen = await page.evaluate(() => {
      const s = window.__stage;
      const { renderer } = window.__game.engine;
      const gl = renderer.getContext();
      const { width, height } = renderer.domElement;
      const px = new Uint8Array(width * height * 4);
      const bright = () => {
        // Only this one is drawn, and it is read before the browser takes it away.
        s.draw(true);
        window.__frames(1, 1);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px);
        s.draw(false);
        let sum = 0;
        for (let i = 0; i < px.length; i += 4) sum += px[i]! + px[i + 1]! + px[i + 2]!;
        return (sum / px.length) * (1 - Number(document.querySelector<HTMLElement>('.night')!.style.opacity));
      };
      window.__frames(60, 50);
      const all = [bright()];
      for (let i = 0; i < 40 && s.g.sim.state.player.area !== 'island'; i++) s.play(1, true);
      s.play(1);
      for (let i = 0; i < 7; i++) {
        all.push(bright());
        window.__frames(8, 50);
      }
      return { area: s.g.sim.state.player.area as string, all };
    });
    expect(seen.area).toBe('island');
    const last = seen.all.at(-1)!;
    const part = seen.all.map((v) => v / last);
    console.log(`${lessFlash ? 'less flashing' : 'as it is'}: ${part.map((v) => v.toFixed(2)).join(' ')}`);
    return { from: part[0]!, most: Math.max(...part.slice(1).map((v, i) => v - part[i]!)) };
  };
  const [slow, sudden] = [await comes(true), await comes(false)];
  expect(sudden.from).toBeLessThan(0.4);
  expect(sudden.most).toBeGreaterThan(0.6);
  expect(slow.most).toBeLessThan(0.35);
});
