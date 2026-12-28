import { expect, test, type Page } from '@playwright/test';
import type { Target } from '../../src/sim/systems/context.ts';
import type { Lamp } from '../../src/sim/systems/light.ts';
import { holdFrames, type TestWindow } from '../helpers/page.ts';

interface Shot { data: Uint8ClampedArray; w: number; h: number }
declare const window: Window & TestWindow & {
  /** Puts the held game at some second of the third day and draws it there. */
  scene(seconds: number, held: 'nothing' | 'torch', lamps?: Lamp['kind'][]): void;
  grab(target?: Target): Shot;
  /** Brightness of a pixel as light, 0 to 1. */
  lum(s: Shot, i: number): number;
  /** Compares the ground in the picture with the rules, every half metre around the player: which places are lit. */
  judge(): Verdict;
};
interface Verdict { wrong: string[]; lit: number; dark: number }

async function start(page: Page): Promise<void> {
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate(() => {
    const g = window.__game;
    g.play();
    // Frames only happen here from now on. The world stands still.
    g.mode = 'held';
    const { sim, engine: e } = g;
    e.settings.quality = 2;
    e.applyQuality();
    const p = sim.state.player;
    const home = { x: 30.5, y: 40.5 };
    window.scene = (seconds, held, lamps = []) => {
      Object.assign(p, { ...home, prevX: home.x, prevY: home.y, facing: 0, pack: held === 'torch' ? [{ item: 'torch', n: 1, wear: 100 }] : [], weapon: held === 'torch' ? 'torch' : null });
      sim.lamps = lamps.map((kind) => ({ kind, area: 'test', ...home }));
      sim.state.tick = (2 * 480 + seconds - 40) * 30;
      e.setSim(sim);
      for (let i = 0; i < 3; i++) e.render(1, 1, null);
      g.hud.update(sim, null, 0.01);
    };
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    window.grab = (target) => {
      e.render(1, 0, target ?? null);
      const src = e.renderer.domElement;
      canvas.width = src.width;
      canvas.height = src.height;
      ctx.drawImage(src, 0, 0);
      return { data: ctx.getImageData(0, 0, src.width, src.height).data, w: src.width, h: src.height };
    };
    const linear = (v: number) => (v / 255) ** 2.2;
    window.lum = ({ data }, i) => 0.21 * linear(data[i]!) + 0.72 * linear(data[i + 1]!) + 0.07 * linear(data[i + 2]!);
    window.judge = () => {
      const night = window.grab();
      const { tick } = sim.state;
      sim.state.tick = (2 * 480 + 190 - 40) * 30;
      const day = window.grab();
      sim.state.tick = tick;
      const a = sim.area;
      const seen: Verdict = { wrong: [], lit: 0, dark: 0 };
      const [x0, y0] = [Math.round(p.x), Math.round(p.y)];
      for (let y = y0 - 14; y < y0 + 14; y += 0.5) {
        for (let x = x0 - 14; x < x0 + 14; x += 0.5) {
          const h = a.height[Math.floor(y) * a.w + Math.floor(x)];
          if (!h || h < 2) continue;
          const at = e.camera.position.clone().set(x, h / 2, y).project(e.camera);
          if (Math.abs(at.x) > 0.98 || Math.abs(at.y) > 0.98) continue;
          const part = Math.min(...sim.lamps.map((l) => Math.hypot(l.x - x, l.y - y) / 6), Math.hypot(p.x - x, p.y - y) / 4);
          // The soft edge itself is left out.
          if (part > 0.8 && part < 1.03) continue;
          const px = (Math.floor(((1 - at.y) / 2) * night.h) * night.w + Math.floor(((at.x + 1) / 2) * night.w)) * 4;
          const light = window.lum(night, px) / (window.lum(day, px) + 0.01);
          const rule = part < 1;
          seen[rule ? 'lit' : 'dark']++;
          // A ledge in front can hide the point, so one odd pixel says nothing; many do.
          if (light > 0.025 !== rule) seen.wrong.push(`${x},${y}: ${light.toFixed(3)}`);
        }
      }
      return seen;
    };
    sim.state.kept.length = 0;
  });
}

/** From GAME_DESIGN section 6. */
const REACH = [['bare hands', 'nothing', [], 4], ['a torch', 'torch', [], 7], ['a campfire', 'nothing', ['campfire'], 8], ['a standing torch', 'nothing', ['standingTorch'], 6]] as const;

test('at night the picture shows as much as each light reaches, and is near black beyond', async ({ page }) => {
  await start(page);
  for (const [name, held, lamps, radius] of REACH) {
    const rings = await page.evaluate(([held, lamps, radius]) => {
      const { engine, sim } = window.__game;
      const parts = engine as unknown as { props: { group: { visible: boolean } }; actors: { visible: boolean } };
      parts.props.group.visible = parts.actors.visible = false;
      const a = sim.area;
      const p = sim.state.player;
      window.scene(190, held);
      const day = window.grab();
      window.scene(400, held, [...lamps]);
      const night = window.grab();
      /** Mean light on the ground at some distance from the player, as a part of what falls there at noon. */
      return Array.from({ length: 26 }, (_, i) => (i + 1) * 0.05).map((part) => {
        let sum = 0;
        let n = 0;
        let brightest = 0;
        for (let k = 0; k < 48; k++) {
          const x = p.x + Math.cos((k / 48) * Math.PI * 2) * radius * part;
          const y = p.y + Math.sin((k / 48) * Math.PI * 2) * radius * part;
          const at = engine.camera.position.clone().set(x, a.height[Math.floor(y) * a.w + Math.floor(x)]! / 2, y).project(engine.camera);
          if (Math.abs(at.x) > 0.98 || Math.abs(at.y) > 0.98) continue;
          const px = (Math.floor(((1 - at.y) / 2) * night.h) * night.w + Math.floor(((at.x + 1) / 2) * night.w)) * 4;
          sum += window.lum(night, px) / (window.lum(day, px) + 0.01);
          brightest = Math.max(brightest, night.data[px]!, night.data[px + 1]!, night.data[px + 2]!);
          n++;
        }
        return { part, light: sum / n, n, brightest };
      });
    }, [held, lamps, radius] as const);
    const beyond = rings.filter((r) => r.part > 1.02);
    const dark = Math.max(...beyond.map((r) => r.light));
    const edge = Math.max(...rings.filter((r) => r.light > dark * 2.5).map((r) => r.part));
    console.log(`${name}: ends at ${(edge * radius).toFixed(1)} m of ${radius}; light ${rings.filter((_, i) => i % 5 === 1).map((r) => r.light.toFixed(3)).join(' ')}`);
    expect(Math.min(...rings.map((r) => r.n))).toBeGreaterThan(8);
    // The last bit of a soft edge is too dim to count.
    expect(edge, name).toBeGreaterThan(0.8);
    expect(edge, name).toBeLessThanOrEqual(1.01);
    // Halfway out there is plenty to see by.
    expect(rings.find((r) => r.part >= 0.5)!.light, name).toBeGreaterThan(dark * 8);
    expect(dark, name).toBeLessThan(0.02);
    expect(Math.max(...beyond.map((r) => r.brightest)), name).toBeLessThan(40);
    // One soft slope with no rings: never brighter again on the way out.
    rings.slice(3).forEach((r, i) => expect(r.light, `${name} at ${r.part.toFixed(2)}`).toBeLessThan(rings[i + 2]!.light * 1.12 + 0.002));
  }
});

test('dawn, day, dusk and night look different, and so does the clock', async ({ page }) => {
  await start(page);
  const seen: { phase: string; mean: number[]; icon: string }[] = [];
  for (const [seconds, phase, icon] of [[15, 'dawn', 'dawn'], [190, 'daytime', 'day'], [305, 'dusk', 'dusk'], [400, 'night', 'night']] as const) {
    const s = await page.evaluate((t) => {
      window.scene(t, 'nothing');
      const pic = window.grab();
      const mean = [0, 0, 0];
      for (let i = 0; i < pic.data.length; i += 4) for (let c = 0; c < 3; c++) mean[c]! += pic.data[i + c]! / (pic.data.length / 4);
      return { mean, icon: document.querySelector('.clock svg')!.innerHTML };
    }, seconds);
    await expect(page.getByRole('img', { name: `Day 3, ${phase}` })).toBeVisible();
    await expect(page.locator('.clock')).toHaveAttribute('data-phase', icon);
    const strip = (await page.locator('.clock div').boundingBox())!;
    const hand = (await page.locator('.clock i').boundingBox())!;
    expect(Math.abs((hand.x + hand.width / 2 - strip.x) / strip.width - seconds / 480)).toBeLessThan(0.015);
    seen.push({ phase, ...s });
  }
  console.log(seen.map((s) => `${s.phase} ${s.mean.map(Math.round).join()}`).join('; '));
  expect(new Set(seen.map((s) => s.icon)).size).toBe(4);
  seen.forEach((a, i) => {
    for (const b of seen.slice(i + 1)) expect(a.mean.reduce((n, v, c) => n + Math.abs(v - b.mean[c]!), 0), `${a.phase} and ${b.phase}`).toBeGreaterThan(25);
  });
  const bright = (s: { mean: number[] }) => s.mean[0]! + s.mean[1]! + s.mean[2]!;
  expect(bright(seen[1]!)).toBeGreaterThan(bright(seen[0]!) * 1.25);
  expect(bright(seen[3]!)).toBeLessThan(bright(seen[2]!) * 0.4);
});

test('at night the player, a raised arm and the marker stand out, with and without a torch', async ({ page }) => {
  await start(page);
  for (const held of ['nothing', 'torch'] as const) {
    const seen = await page.evaluate((held) => {
      const { engine, sim } = window.__game;
      const parts = engine as unknown as { player: { group: { visible: boolean } }; kept: Map<number, { group: { visible: boolean } }> };
      const p = sim.state.player;
      window.scene(400, held);
      const foe = window.__game.sim.state.kept;
      foe.push({
        id: 77, area: 'test', type: 'watcher', hp: 45, mode: 'strike', t: 0.4, until: 9, next: 'circle', spin: 1, feint: false, bold: 0, chased: 0, route: [], plan: 0, stuck: 0, group: 0, dead: false, ward: 0, prey: 0, heard: null, quiet: 9, calls: 0, callIn: 0, grudge: 0,
        x: p.x + 2.2, y: p.y - 0.9, prevX: p.x + 2.2, prevY: p.y - 0.9, facing: 2.8, vx: 0, vy: 0,
      });
      const target = { verb: 'attack', x: foe[0]!.x, y: foe[0]!.y, foe: foe[0]! } as const;
      for (let i = 0; i < 3; i++) engine.render(1, 1, target);
      /** How much brighter or darker someone is than what is behind them, over the pixels that they cover. */
      const contrast = (whole: Shot, without: Shot, brighter = false) => {
        let a = 0;
        let b = 0;
        let n = 0;
        for (let i = 0; i < whole.data.length; i += 4) {
          if ([0, 1, 2].reduce((s, c) => s + Math.abs(whole.data[i + c]! - without.data[i + c]!), 0) < 24) continue;
          if (brighter && window.lum(whole, i) < window.lum(without, i)) continue;
          a += window.lum(whole, i);
          b += window.lum(without, i);
          n++;
        }
        return { n, ratio: (a / n + 0.02) / (b / n + 0.02) };
      };
      const bare = (group: { visible: boolean }) => {
        group.visible = false;
        const without = window.grab();
        group.visible = true;
        return without;
      };
      const whole = window.grab();
      const player = contrast(whole, bare(parts.player.group));
      const kept = contrast(whole, bare(parts.kept.get(77)!.group));
      // The bright line on the ground: not its dark rim, nor what lies over the Kept, which is bright itself while its arm is up.
      parts.kept.get(77)!.group.visible = false;
      const marker = contrast(window.grab(target), window.grab(), true);
      foe.length = 0;
      return { player, kept, marker };
    }, held);
    console.log(held, JSON.stringify(seen));
    expect(seen.player.n).toBeGreaterThan(600);
    expect(seen.kept.n).toBeGreaterThan(600);
    expect(seen.marker.n).toBeGreaterThan(80);
    expect(seen.marker.ratio, held).toBeGreaterThan(4);
    expect(seen.player.ratio, held).toBeGreaterThan(1.5);
    expect(seen.kept.ratio, held).toBeGreaterThan(2);
  }
});

test('the controls and the clock stay readable at noon and at night', async ({ page }) => {
  await start(page);
  for (const seconds of [190, 400]) {
    await page.evaluate((t) => window.scene(t, 'nothing'), seconds);
    for (const part of ['[data-b=bag]', '[data-b=dodge]', '[data-b=rotate]', '[data-b=pause]', '.clock b', '.health', '[data-need=thirst]', '[data-need=hunger]', '.stick i']) {
      const png = await page.locator(part).screenshot();
      // Contrast between the drawing and what is around it, as WCAG counts it.
      const ratio = await page.evaluate(async (s) => {
        const map = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
        const c = new OffscreenCanvas(map.width, map.height).getContext('2d')!;
        c.drawImage(map, 0, 0);
        const pic = { data: c.getImageData(0, 0, map.width, map.height).data, w: map.width, h: map.height };
        const all = Array.from({ length: pic.data.length / 4 }, (_, i) => window.lum(pic, i * 4)).sort((a, b) => a - b);
        return (all[Math.floor(all.length * 0.98)]! + 0.05) / (all[Math.floor(all.length * 0.08)]! + 0.05);
      }, png.toString('base64'));
      expect(ratio, `${part} at ${seconds} s`).toBeGreaterThan(part === '.stick i' && seconds === 190 ? 1.3 : 3);
    }
  }
});

test('lighting a torch opens up the dark within a second, and it says so when it is spent', async ({ page }) => {
  await start(page);
  const reach = await page.evaluate(() => {
    const { engine, sim } = window.__game;
    window.scene(400, 'nothing');
    const own = (engine as unknown as { own: { radius: number } }).own;
    const p = sim.state.player;
    p.pack.push({ item: 'torch', n: 1, wear: 0.05 });
    p.weapon = 'torch';
    return Array.from({ length: 30 }, () => {
      engine.render(1, 1 / 30, null);
      return own.radius;
    });
  });
  expect(reach[0]).toBeLessThan(5.5);
  expect(reach.at(-1)).toBeCloseTo(7, 1);
  // Read at once: the message goes after two seconds, and drawing the next frames can take longer than that.
  const said = await page.evaluate(() => {
    window.__game.mode = 'playing';
    window.__frames(4);
    return document.querySelector('.toasts')!.textContent;
  });
  expect(said).toContain('Your torch burned out');
  expect(await page.evaluate(() => window.__game.sim.state.player.weapon)).toBeNull();
});

test('a spent torch is heard, and the message names what is in the hand now', async ({ page }) => {
  await start(page);
  const burn = (pack: string[]) =>
    page.evaluate((items) => {
      const g = window.__game;
      const log = (g as unknown as { sound: { log: string[] } }).sound.log;
      const p = g.sim.state.player;
      g.engine.render = () => {};
      document.querySelector('.toasts')!.replaceChildren();
      p.pack = [{ item: 'torch', n: 1, wear: 0.01 }, ...items.map((item) => ({ item, n: 1 }))] as typeof p.pack;
      p.weapon = 'torch';
      const from = log.length;
      g.mode = 'playing';
      window.__frames(4);
      return { text: [...document.querySelectorAll('.toast')].map((t) => t.textContent), heard: log.slice(from).filter((s) => s === 'fizzle').length, weapon: p.weapon };
    }, pack);
  expect(await burn(['club', 'spear'])).toEqual({ text: ['Your torch burned out. Spear in hand'], heard: 1, weapon: 'spear' });
  expect(await burn(['torch', 'club'])).toEqual({ text: ['Your torch burned out. Next one lit'], heard: 1, weapon: 'torch' });
  expect(await burn([])).toEqual({ text: ['Your torch burned out'], heard: 1, weapon: null });
});

/** Lamps in a ring around a spot 1.8 m from where the player starts, so that on the way there every one becomes the nearest or the farthest. */
const RINGS = [1, 8, 9, 20];

test('any number of lamps lights what the rules call lit, and nothing pops as the player walks', async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  for (const n of RINGS) {
    const seen = await page.evaluate((n) => {
      const { engine, sim } = window.__game;
      const parts = engine as unknown as { props: { group: { visible: boolean } }; actors: { visible: boolean } };
      parts.props.group.visible = parts.actors.visible = false;
      const p = sim.state.player;
      const [x0, y0] = [30.5, 40.5];
      window.scene(400, 'nothing', Array<'standingTorch'>(n).fill('standingTorch'));
      sim.lamps.forEach((l, i) => {
        // Two rings, so that twenty do not all shine on the same ground.
        const r = i < 10 ? 5 : 8;
        l.x = x0 + 1.8 + Math.cos(i * 0.7) * r;
        l.y = y0 + Math.sin(i * 0.7) * r;
      });
      engine.render(1, 0, null);
      const { wrong, ...count } = window.judge();
      // On in steps of 5 cm with the camera held, past where all are equally far.
      let most = 0;
      let last: Shot | null = null;
      for (let i = 0; i < 12; i++) {
        p.x = p.prevX = x0 + 1.5 + i * 0.05;
        const now = window.grab();
        if (last) {
          let changed = 0;
          for (let k = 0; k < now.data.length; k += 4) if ([0, 1, 2].reduce((s, c) => s + Math.abs(now.data[k + c]! - last!.data[k + c]!), 0) > 24) changed++;
          most = Math.max(most, changed / (now.data.length / 4));
        }
        last = now;
      }
      return { wrong, count, most };
    }, n);
    console.log(`${n} lamps: ${seen.count.lit} places lit, ${seen.count.dark} dark, ${seen.wrong.length} wrong ${seen.wrong.slice(0, 4).join(' ')}; most in one step ${(seen.most * 100).toFixed(3)}%`);
    expect(seen.count.lit, `${n} lamps`).toBeGreaterThan(100);
    expect(seen.wrong.length / (seen.count.lit + seen.count.dark), `${n} lamps`).toBeLessThan(0.02);
    expect(seen.most, `${n} lamps`).toBeLessThan(0.001);
  }
});

/**
 * Walks across the whole island: from where to where along one axis, the place on the other one, the lamps on the way, and from where on to look.
 * A single lamp is far outside the lamp maps when it is first told of, and nothing but the walk itself has them drawn anew after that.
 */
const WALKS = [
  { name: 'south to a lamp', along: 'y', from: 17, to: 42, across: 28.5, lamps: [44.5], look: 33 },
  { name: 'east to a lamp', along: 'x', from: 13, to: 38, across: 33.5, lamps: [40.5], look: 29 },
  { name: 'past a row of them', along: 'y', from: 17, to: 42, across: 28.5, lamps: [14, 21, 28, 35, 42], look: 38 },
] as const;

test('a lamp far away lights up as the player walks up to it, and a row of them on the way', async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  for (const walk of WALKS) {
    const seen = await page.evaluate(({ along, from, to, across, lamps, look }) => {
      const { engine, sim } = window.__game;
      const parts = engine as unknown as { props: { group: { visible: boolean } }; actors: { visible: boolean } };
      parts.props.group.visible = parts.actors.visible = false;
      const p = sim.state.player;
      const spot = (at: number) => (along === 'x' ? { x: at, y: across } : { x: across, y: at });
      const go = (at: number) => Object.assign(p, spot(at), { prevX: spot(at).x, prevY: spot(at).y });
      window.scene(400, 'nothing');
      go(from);
      sim.lamps = lamps.map((at) => ({ kind: 'standingTorch', area: 'test', ...spot(at) }));
      const out: (Verdict & { at: number })[] = [];
      for (let at = from as number; at <= to; at++) {
        go(at);
        engine.render(1, 1, null);
        if (at >= look) out.push({ at, ...window.judge() });
      }
      return out;
    }, walk);
    for (const s of seen) {
      const where = `${walk.name}, at ${s.at}`;
      console.log(`${where}: ${s.lit} places lit, ${s.dark} dark, ${s.wrong.length} wrong ${s.wrong.slice(0, 4).join(' ')}`);
      // More than the player's own eyes show.
      expect(s.lit, where).toBeGreaterThan(200);
      expect(s.dark, where).toBeGreaterThan(200);
      expect(s.wrong.length / (s.lit + s.dark), where).toBeLessThan(0.02);
    }
    expect(seen).toHaveLength(walk.to - walk.look + 1);
  }
});

test('by day the shadows keep still while the player does, and never jump', async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  const seen = await page.evaluate(() => {
    const { engine, sim } = window.__game;
    const p = sim.state.player;
    const env = (engine as unknown as { env: { sunTurn: number } }).env;
    const changed = (a: Shot, b: Shot, by: number) => {
      let n = 0;
      for (let k = 0; k < a.data.length; k += 4) if ([0, 1, 2].reduce((s, c) => s + Math.abs(a.data[k + c]! - b.data[k + c]!), 0) > by) n++;
      return n;
    };
    window.scene(120, 'nothing');
    const first = window.grab();
    const turn = env.sunTurn;
    let last = first;
    const ticks = Array.from({ length: 8 }, () => {
      sim.state.tick++;
      const now = window.grab();
      const n = changed(last, now, 12);
      last = now;
      return n;
    });
    // Twenty seconds in all, a second at a time. The colours of the day may drift.
    for (let i = 0; i < 20; i++) {
      sim.state.tick += 30;
      engine.render(1, 0, null);
    }
    const stood = window.grab();
    const later = changed(first, stood, 30);
    const kept = env.sunTurn === turn;
    // The first step after that: the shadows go on, but not all at once.
    p.x = p.prevX = p.x + 0.05;
    const actors = (engine as unknown as { actors: { visible: boolean } }).actors;
    const step = window.grab();
    actors.visible = false;
    const [a, moved] = [window.grab(), env.sunTurn !== turn];
    p.x = p.prevX = p.x + 0.05;
    return { ticks, later, kept, moved, step: changed(a, window.grab(), 24) / (a.data.length / 4), size: step.data.length / 4 };
  });
  console.log(JSON.stringify(seen));
  expect(Math.max(...seen.ticks)).toBeLessThan(20);
  expect(seen.later).toBeLessThan(200);
  expect([seen.kept, seen.moved]).toEqual([true, true]);
  expect(seen.step).toBeLessThan(0.003);
});
