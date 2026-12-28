import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { TraceKind } from '../../src/data/attention.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import type { GameState, SimEvent } from '../../src/sim/types.ts';
import { evening, untilThen } from '../helpers/night.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

/** What the player sees and hears of the attention of the Kept. The games are played outside the browser up to the moment in question. */

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles', number>;

test.use(ON_ISLAND);
test.describe.configure({ timeout: 240_000 });

interface Inner {
  show(sim: object): void;
  react(events: Partial<SimEvent>[]): void;
  playAt(name: string, x: number, y: number): void;
  hearOmens(): void;
  sound: { log: string[]; play(name: string, o?: { pan?: number }): void };
  signs: { step(): null };
}
declare const window: Window & TestWindow & { load(state: object, frames?: number): void };

async function open(page: Page, draw = true): Promise<void> {
  if (!draw) await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate(() => {
    window.load = (state, frames = 3) => {
      const g = window.__game;
      const inner = g as unknown as Inner;
      const S = g.sim.constructor as new (state: object) => Sim;
      g.pause();
      inner.show(new S(structuredClone(state)));
      g.play();
      const { engine } = g;
      // The picture is needed only once everything has arrived.
      const paint = engine.renderer.render;
      engine.renderer.render = () => {};
      window.__frames(frames);
      while ((engine as unknown as { terrain: { waiting: boolean } }).terrain.waiting) engine.render(1, 10, null);
      engine.renderer.render = paint;
      window.__frames(1);
    };
  });
}
const plain = (sim: Sim) => JSON.parse(JSON.stringify(sim.state)) as GameState;

test('nothing on the screen gives away how interested they are, not even the word', async ({ page }) => {
  await open(page, false);
  const sim = evening('watch', { from: 150 });
  sim.state.visits = null;
  const seen: string[] = [];
  for (const [stage, value] of [['watch', 3], ['scout', 40], ['probe', 63], ['raid', 98]] as const) {
    const state = plain(sim);
    Object.assign(state.attention, { stage, value });
    seen.push(await page.evaluate((state) => {
      window.load(state, 6);
      const hud = [...document.querySelectorAll<HTMLElement>('#app > *')].map((e) => e.outerHTML).join('');
      window.__game.pause();
      return hud + document.body.innerText;
    }, state));
  }
  expect(seen[0]!.length).toBeGreaterThan(1000);
  for (const s of seen.slice(1)) expect(s === seen[0]).toBe(true);
  expect(seen[3]).not.toMatch(/attention|\bstage\b|\bprobe\b|\bscout\b/i);
});

test('footprints, flags and lids can be made out on a phone, by day and in the light that one carries at night', async ({ page }) => {
  await open(page);
  const sim = evening('watch', { from: 150 });
  sim.state.visits = null;
  const p = sim.state.player;
  const free = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: p.x + x! * 1.3, y: p.y + y! * 1.3 })).find((o) => sim.paths.open(sim.area, Math.floor(o.x), Math.floor(o.y)))!;
  for (const [when, time] of [['by day', 190], ['at night', 400]] as const) {
    for (const kind of ['print', 'flag', 'lid'] as TraceKind[]) {
      const state = plain(sim);
      state.tick += (time - 149) * 30;
      state.traces = [{ kind, area: 'island', ...free, facing: 0, until: 1e9 }];
      const seen = await page.evaluate((state) => {
        window.load(state, 30);
        const { engine, sim } = window.__game;
        const canvas = document.createElement('canvas');
        const src = engine.renderer.domElement;
        const grab = () => {
          engine.render(1, 0, null);
          Object.assign(canvas, { width: src.width, height: src.height });
          const c = canvas.getContext('2d', { willReadFrequently: true })!;
          c.drawImage(src, 0, 0);
          return c.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const have = grab();
        sim.state.traces = [];
        const bare = grab();
        const box = { x0: 1e9, y0: 1e9, x1: 0, y1: 0, n: 0, most: 0 };
        for (let i = 0; i < have.length; i += 4) {
          const off = Math.max(Math.abs(have[i]! - bare[i]!), Math.abs(have[i + 1]! - bare[i + 1]!), Math.abs(have[i + 2]! - bare[i + 2]!));
          if (off < 24) continue;
          const [x, y] = [(i / 4) % canvas.width, Math.floor(i / 4 / canvas.width)];
          Object.assign(box, { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y), n: box.n + 1, most: Math.max(box.most, off) });
        }
        const scale = window.innerWidth / canvas.width;
        return { w: (box.x1 - box.x0 + 1) * scale, h: (box.y1 - box.y0 + 1) * scale, area: box.n * scale * scale, most: box.most };
      }, state);
      console.log(`${kind} ${when}: ${seen.w.toFixed(0)} by ${seen.h.toFixed(0)} px, ${seen.area.toFixed(0)} px², differs by up to ${seen.most} of 255`);
      expect(Math.max(seen.w, seen.h), `${kind} ${when}`).toBeGreaterThan(18);
      expect(seen.area, `${kind} ${when}`).toBeGreaterThan(kind === 'print' && when === 'at night' ? 6 : 60);
      expect(seen.most, `${kind} ${when}`).toBeGreaterThan(50);
    }
  }
});

test('before a raid there is a glow on the side that they come from, together with the hum, and when they are there it is gone and a mark says where', async ({ page }) => {
  await open(page, false);
  const near = plain(untilThen(evening('raid', { value: 92, fires: 2 }), (s) => dayTime(s) > 325));
  const seen = await page.evaluate((state) => {
    const g = window.__game;
    const inner = g as unknown as Inner;
    const spot = () => document.querySelector<HTMLElement>('.gathering')!;
    window.load(state, 1);
    inner.sound.log.length = 0;
    window.__frames(180);
    const [, x, y] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(spot().style.transform)!;
    const p = g.sim.state.player;
    const from = g.sim.state.attention.raid!.from;
    const b = g.engine.bearing(p.x + Math.cos(from), p.y + Math.sin(from));
    const glow = { opacity: Number(spot().style.opacity), x: Number(x) - innerWidth / 2, y: Number(y) - innerHeight / 2, right: b.right, up: b.up };
    const heard = [...inner.sound.log];
    // Until they come
    let marks: string[] = [];
    let ticks = 0;
    inner.sound.log.length = 0;
    for (; ticks < 1500 && !inner.sound.log.includes('surge'); ticks++) {
      window.__frames(1);
      marks = [...document.querySelectorAll<HTMLElement>('.cues i')].map((i) => i.dataset.look!);
    }
    window.__frames(4);
    return { glow, heard, marks, came: inner.sound.log.includes('surge'), after: Number(spot().style.opacity) };
  }, near);
  expect(seen.glow.opacity).toBeGreaterThan(0.3);
  // At the edge of the screen, on the right side
  expect(Math.max(Math.abs(seen.glow.x) / 457, Math.abs(seen.glow.y) / 206)).toBeGreaterThan(0.98);
  const [gl, bl] = [Math.hypot(seen.glow.x, seen.glow.y), Math.hypot(seen.glow.right, seen.glow.up)];
  expect((seen.glow.x * seen.glow.right - seen.glow.y * seen.glow.up) / gl / bl).toBeGreaterThan(0.8);
  expect(seen.heard).toContain('hum');
  expect(seen.heard).not.toContain('chirp');
  expect(seen.came).toBe(true);
  expect(seen.marks).toContain('threat');
  expect(seen.after).toBe(0);
});

test('birds sing by day with a small mark, and when one of the Kept comes near they fly up on that side and it is quiet', async ({ page }) => {
  await open(page, false);
  const sim = evening('watch', { from: 150 });
  sim.state.visits = null;
  const seen = await page.evaluate((state) => {
    const g = window.__game;
    const inner = g as unknown as Inner;
    window.load(state, 1);
    const p = g.sim.state.player;
    const hold = { x: p.x, y: p.y };
    const run = (seconds: number) => {
      inner.sound.log.length = 0;
      const looks = new Set<string>();
      for (let i = 0; i < seconds * 30; i++) {
        Object.assign(p, hold, { hp: 100 });
        window.__frames(1, 1000 / 30);
        for (const m of document.querySelectorAll<HTMLElement>('.cues i')) looks.add(m.dataset.look!);
      }
      return { log: [...inner.sound.log], looks: [...looks] };
    };
    const calm = run(30);
    const type = { id: 990, type: 'watcher', area: 'island', x: p.x + 13, y: p.y, prevX: p.x + 13, prevY: p.y, vx: 0, vy: 0, facing: 0, hp: 60, mode: 'watch', t: 0, until: 999, bold: 1, chased: 0, plan: 0, route: [], stuck: 0, spin: 1, feint: false, next: 'circle', hits: 0, group: 0, callIn: 0, ward: 0, dead: false, prey: 0, grudge: 0 };
    g.sim.state.kept.push(type as never);
    const near = run(12);
    return { calm, near };
  }, plain(sim));
  expect(seen.calm.log.filter((s) => s === 'chirp').length).toBeGreaterThanOrEqual(2);
  expect(seen.calm.looks).toEqual(['bird']);
  expect(seen.near.log.filter((s) => s === 'flutter')).toHaveLength(1);
  expect(seen.near.log).not.toContain('chirp');
});

test('a box that they have been in stands open, and says what is gone when it is opened', async ({ page }) => {
  await open(page, false);
  const sim = evening('probe', { from: 150 });
  sim.state.visits = null;
  const s = sim.state.structures.find((o) => o.kind === 'storage')!;
  Object.assign(s, { box: [{ item: 'berries', n: 8 }], taken: { item: 'berries', n: 4 } });
  const seen = await page.evaluate(({ state, id }) => {
    window.load(state, 3);
    const g = window.__game;
    const look = () => g.engine.structures.modelOf(id)!.geometry.index!.count;
    const open = look();
    const piece = g.sim.state.structures.find((o) => o.id === id)!;
    const { taken } = piece;
    delete piece.taken;
    g.engine.render(1, 0.03, null);
    const shut = look();
    (g as unknown as Inner).react([{ type: 'openBox', id, ...(taken && { taken }) }]);
    return { open, shut, text: document.body.innerText };
  }, { state: plain(sim), id: s.id });
  expect(seen.open).not.toBe(seen.shut);
  expect(seen.text).toContain('Someone was here. 4 berries gone');
});

test('a real raid on a base with fires stays inside the drawing budgets', async ({ page }) => {
  await open(page, false);
  for (const site of [0, 1, 2, 3]) {
    // As large as a raid gets, on a base that scouts and thieves have been at before.
    const sim = evening('raid', { site, value: 100, fires: 4, day: 20 });
    const p = sim.state.player;
    sim.state.traces = (['print', 'flag', 'lid'] as const).flatMap((kind, i) => [0, 1, 2].map((n) => ({ kind, area: 'island' as const, x: p.x + i - 1, y: p.y + n - 1, facing: 0, until: 1e9 })));
    const moments: GameState[] = [];
    untilThen(sim, (s) => s.events.some((e) => e.type === 'raid'));
    for (const seconds of [6, 12, 20, 30]) {
      const until = sim.state.tick + seconds * 30;
      moments.push(plain(untilThen(sim, (s) => s.state.tick >= until)));
    }
    const all = await page.evaluate((moments) => {
      const { engine } = window.__game;
      engine.settings.quality = 3;
      engine.applyQuality();
      return moments.map((state) => {
        window.load(state, 4);
        let worst = { calls: 0, triangles: 0, kept: 0 };
        for (let turn = 0; turn < 4; turn++) {
          engine.rotate(1);
          for (let i = 0; i < 3; i++) engine.render(1, 10, null);
          window.__gl.calls = window.__gl.triangles = 0;
          engine.render(1, 0.001, null);
          worst = { calls: Math.max(worst.calls, window.__gl.calls), triangles: Math.max(worst.triangles, window.__gl.triangles), kept: state.kept.length };
        }
        return { ...worst, fires: engine.structures.fires.length };
      });
    }, moments);
    const most = (what: 'calls' | 'triangles' | 'kept' | 'fires') => Math.max(...all.map((s) => s[what]));
    console.log(`raid on site ${site}: ${most('kept')} Kept, ${most('fires')} fires, ${most('calls')} draw calls, ${most('triangles')} triangles`);
    expect(most('kept')).toBe(7);
    expect(most('fires')).toBeGreaterThanOrEqual(4);
    expect(most('calls')).toBeLessThanOrEqual(budgets.drawCalls);
    expect(most('triangles')).toBeLessThanOrEqual(budgets.triangles);
  }
});
