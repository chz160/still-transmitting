import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { TraceKind } from '../../src/data/attention.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import { setWeather } from '../../src/sim/systems/weather.ts';
import type { GameState, SimEvent } from '../../src/sim/types.ts';
import { evening, untilThen } from '../helpers/night.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

/** What the player sees and hears of the attention of the Kept. The games are played outside the browser up to the moment in question. */

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles', number>;

test.use(ON_ISLAND);
test.describe.configure({ timeout: 240_000 });

interface Inner {
  show(sim: object): void;
  offer(state: object): void;
  react(events: Partial<SimEvent>[]): void;
  playAt(name: string, x: number, y: number): void;
  hearOmens(): void;
  sound: { log: string[]; play(name: string, o?: { pan?: number }): void };
  signs: { step(): null };
}
declare const window: Window & TestWindow & { __settings: PhoneSettings; load(state: object, frames?: number): void };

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
/** On Easy, where everything that is heard has a mark. `difficulty.spec.ts` is about the other two. */
const plain = (sim: Sim) => ({ ...JSON.parse(JSON.stringify(sim.state)), difficulty: 'easy' }) as GameState;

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

for (const [width, height] of [[740, 360], [915, 412], [568, 260], [360, 740], [412, 915], [320, 568]] as const) {
  test(`nothing can push the game out of its place on a screen of ${width} by ${height}, not even while the glow before a raid hangs over the edge`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, false);
    const near = plain(untilThen(evening('raid', { value: 92, fires: 2 }), (s) => dayTime(s) > 325));
    const seen = await page.evaluate((state) => {
      window.load(state, 60);
      const spot = document.querySelector<HTMLElement>('.gathering')!;
      const { swing } = window.__game.engine as unknown as { swing: { jump(turn: number): void } };
      return [0, 1, 2, 3].map((turn) => {
        swing.jump(turn);
        window.__frames(2);
        // A browser does this by itself when the keyboard comes, to show the field. With `overflow: hidden` it still can.
        const moved: string[] = [];
        for (const el of [document.documentElement, document.body, ...document.querySelectorAll('body *')]) {
          if (el.closest('.scroll')) continue;
          el.scrollTo(500, 500);
          if (el.scrollLeft || el.scrollTop) moved.push(`${el.tagName}.${el.getAttribute('class') ?? el.id} by ${el.scrollLeft}, ${el.scrollTop}`);
          el.scrollTo(0, 0);
        }
        const r = spot.getBoundingClientRect();
        return { moved, glow: Number(spot.style.opacity), over: r.right > innerWidth || r.bottom > innerHeight || r.left < 0 || r.top < 0 };
      });
    }, near);
    for (const [turn, s] of seen.entries()) {
      expect(s.glow, `turned by ${turn}`).toBeGreaterThan(0.2);
      expect(s.over, `turned by ${turn}`).toBe(true);
      expect(s.moved, `turned by ${turn}`).toEqual([]);
    }
  });
}

test('a game that is loaded over the evening of a raid takes nothing of it along: neither the glow, nor the birds and the hum', async ({ page }) => {
  await open(page, false);
  const raid = plain(untilThen(evening('raid', { value: 92, fires: 2 }), (s) => dayTime(s) > 325));
  const day = evening('watch', { from: 150 });
  day.state.visits = null;
  const seen = await page.evaluate(({ raid, day }) => {
    const g = window.__game;
    const inner = g as unknown as Inner;
    const glow = () => Number(document.querySelector<HTMLElement>('.gathering')!.style.opacity);
    /** Goes on with the loaded game for some seconds, and tells what is heard in each. */
    const goOn = (seconds: number) => {
      inner.sound.log.length = 0;
      g.resume();
      return Array.from({ length: seconds }, () => {
        window.__frames(30, 1000 / 30);
        return inner.sound.log.splice(0).filter((s) => ['chirp', 'flutter', 'hum'].includes(s));
      });
    };
    window.load(raid, 60);
    const before = glow();
    g.pause();
    // As the pages for the backup do it. The player has not pressed Continue yet.
    inner.offer(structuredClone(day));
    const at = { mode: g.mode, glow: glow() };
    const calm = goOn(30);
    // The other way round, with a bird that was just singing.
    g.pause();
    inner.offer(structuredClone(raid));
    return { before, at, calm, hum: goOn(4), after: glow() };
  }, { raid, day: plain(day) });
  expect(seen.before).toBeGreaterThan(0.3);
  expect(seen.at).toEqual({ mode: 'paused', glow: 0 });
  expect(seen.calm.flat()).toContain('chirp');
  expect(new Set(seen.calm.flat())).toEqual(new Set(['chirp']));
  // It begins at once, and no bird of the other game flies up.
  expect(seen.hum[0]).toEqual(['hum']);
  expect(seen.hum.flat()).not.toContain('flutter');
  expect(seen.after).toBeGreaterThan(0.3);
});

for (const [width, height] of [[740, 360], [915, 412]] as const) {
  test(`at night no mark toward those who attack lies under a button, at ${width} by ${height}, whichever hand holds the phone`, async ({ page }) => {
    await open(page, false);
    await page.setViewportSize({ width, height });
    const night = untilThen(evening('raid', { value: 100, day: 20 }), (s) => s.events.some((e) => e.type === 'raid'));
    // Food for the quick button, so that every button is there.
    night.state.player.pack.push({ item: 'berries', n: 9 });
    const found = await page.evaluate((state) => {
      const g = window.__game;
      window.load(state, 1);
      const inner = g as unknown as Inner;
      const problems: string[] = [];
      let n = 0;
      let buttons = 0;
      const p = g.sim.state.player;
      const [near] = g.sim.state.kept;
      for (const lefty of [false, true]) {
        window.__settings.set({ left: lefty });
        // The buttons for a fight are bigger than the others.
        for (const fight of [false, true]) {
          for (let i = 0; i < 48; i++) {
            // Those from before have gone, and nobody moves in between.
            window.__frames(1, 5000);
            const a = (i / 48) * Math.PI * 2;
            Object.assign(near!, { x: p.x + (fight ? 1.2 : 30), y: p.y, mode: 'circle' });
            const at = { x: p.x + Math.cos(a) * 18, y: p.y + Math.sin(a) * 18 };
            inner.react([{ type: 'raid', ...at }]);
            g.hud.update(g.sim, null, 0);
            const marks = [...document.querySelectorAll<HTMLElement>('.cues i')].filter((m) => m.dataset.look === 'threat');
            if (!marks.length) problems.push(`nothing at ${i}`);
            for (const m of marks) {
              n++;
              const box = m.getBoundingClientRect();
              const [x, y, half] = [box.left + box.width / 2, box.top + box.height / 2, m.offsetWidth / 2];
              const where = `${lefty ? 'left' : 'right'}-handed, ${fight ? 'in a fight, ' : ''}${Math.round((a * 180) / Math.PI)} degrees`;
              if (x < half || y < half || x > innerWidth - half || y > innerHeight - half) problems.push(`${where}: off the screen`);
              for (const b of document.querySelectorAll('.btn, .bar, .clock, .need')) {
                const r = b.getBoundingClientRect();
                if (!r.width) continue;
                buttons++;
                if (x + half > r.left && x - half < r.right && y + half > r.top && y - half < r.bottom) problems.push(`${where}: under ${b.className}`);
              }
            }
          }
        }
      }
      return { problems, n, buttons };
    }, plain(night));
    expect(found.problems).toEqual([]);
    expect(found.n).toBeGreaterThanOrEqual(192);
    expect(found.buttons / found.n).toBeGreaterThan(4);
  });
}

test('birds sing by day with a small mark, and when one of the Kept comes near they fly up on that side and it is quiet', async ({ page }) => {
  await open(page, false);
  const sim = evening('watch', { from: 150 });
  sim.state.visits = null;
  // The beacon has a mark of its own, which says nothing about birds.
  sim.state.story.next = 1e9;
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
    // And everything that lives in the busiest region, all around, as far as there is room for it.
    const { x, y } = sim.home!;
    const herd = (['deer', 'deer', 'deer', 'deer', 'deer', 'deer', 'boar', 'boar', 'hare', 'hare', 'hare', 'hare', 'hare', 'hare'] as const).map((kind, i) => spawnAnimal(sim, kind, x + Math.cos(i * 2.4) * 8, y + Math.sin(i * 2.4) * 8));
    const moments: GameState[] = [];
    untilThen(sim, (s) => s.events.some((e) => e.type === 'raid'));
    // In heavy rain, which is one more thing to draw.
    setWeather(sim, 'rain');
    for (const seconds of [6, 12, 20, 30]) {
      const until = sim.state.tick + seconds * 30;
      untilThen(sim, (s) => s.state.tick >= until);
      // They would all have run away by now. The picture has to hold them if they have not.
      herd.forEach((an, i) => Object.assign(an, { x: p.x + Math.cos(i * 2.4) * (2 + (i % 4)), y: p.y + Math.sin(i * 2.4) * (2 + (i % 4)) }));
      moments.push(plain(sim));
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
