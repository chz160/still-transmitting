import { expect, test, type Page } from '@playwright/test';
import type { Kept, SimEvent } from '../../src/sim/types.ts';
import { IN_FOG } from '../../src/data/teaching.ts';
import { FOG, type Weather } from '../../src/data/weather.ts';
import { countGl, holdFrames, type TestWindow } from '../helpers/page.ts';

/** What fog takes from the edge of the screen, and how what it hides is heard: dull and from no side. The rule itself, and that nobody is hit unwarned, are in `tests/sim/fog.test.ts`. */

interface Played { name: string; pan?: number; gain?: number; dull?: boolean }

declare const window: Window & TestWindow & {
  /** What was played and which marks came up while `then` happened, `d` metres above the player in the picture. Nobody else is about. */
  hear(what: Weather, d: number, then: (at: { x: number; y: number }) => void): { sounds: string[]; marks: string[]; plays: Played[] };
  /** Every sound since it was last emptied. */
  heard: Played[];
  /** One of the Kept, to make others from. */
  model: Kept;
  /** Puts this into what the next tick tells. */
  tell(e: object): void;
};

const NOON = 150;

async function open(page: Page): Promise<void> {
  // Nobody looks at the pictures here. Thousands of them would keep the browser busy long after the test, and the next one could not begin.
  await countGl(page, false);
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate((noon) => {
    const g = window.__game;
    g.play();
    window.__frames(3);
    const { sim, engine } = g;
    window.model = structuredClone(sim.state.kept[0]!);
    const sound = (g as unknown as { sound: { play(name: string, o?: object): void } }).sound;
    (g as unknown as { cards: { off: boolean } }).cards.off = true;
    const heard: Played[] = (window.heard = []);
    const play = sound.play.bind(sound);
    sound.play = (name, o) => (heard.push({ name, ...o }), play(name, o));
    window.tell = (e) => {
      const step = sim.step.bind(sim);
      sim.step = (input) => {
        step(input);
        sim.emit(e as SimEvent);
        sim.step = step;
      };
      window.__frames(2);
    };
    window.hear = (what, d, then) => {
      sim.state.tick = Math.round((noon - 60) * 30);
      Object.assign(sim.state, { kept: [], animals: [], visits: null });
      g.setWeather(what);
      window.__frames(2);
      window.__game.hud.marks.clear();
      heard.length = 0;
      const p = sim.state.player;
      // Straight up in the picture, found by asking.
      let at = { x: p.x, y: p.y - d };
      for (let a = 0, best = -Infinity; a < Math.PI * 2; a += 0.05) {
        const [x, y] = [p.x + Math.cos(a) * d, p.y + Math.sin(a) * d];
        const { up } = engine.bearing(x, y);
        if (up > best) [best, at] = [up, { x, y }];
      }
      then(at);
      return { plays: [...heard], sounds: heard.map((h) => h.name), marks: [...document.querySelectorAll<HTMLElement>('.cues > *')].map((el) => el.dataset.look!) };
    };
  }, NOON);
}

test('what is farther off than one sees in fog has no mark, and is heard dull, from no side and as loud wherever it is, and whatever is nearer is as ever', async ({ page }) => {
  await open(page);
  // To the side of the picture, so that a direction would be heard.
  const calls = await page.evaluate(() =>
    (['clear', 'fog'] as const).flatMap((what) => [20, 13, 10].map((d) => {
      const { plays, marks } = window.hear(what, d, () => {
        const { sim, engine } = window.__game;
        const p = sim.state.player;
        window.tell({ type: 'keptCall', id: 900, x: p.x + Math.cos(engine.cameraYaw) * d, y: p.y - Math.sin(engine.cameraYaw) * d, seconds: 1 });
      });
      return { what, d, marks, call: plays.find((h) => h.name === 'radio')! };
    })),
  );
  console.log(JSON.stringify(calls));
  const loud = (what: string, d: number) => calls.find((c) => c.what === what && c.d === d)!.call.gain!;
  for (const { what, d, call, marks } of calls) {
    const lost = what === 'fog' && d > 11;
    expect(call, `${what}, ${d} m`).toBeDefined();
    expect(!!call.dull, `${what}, ${d} m`).toBe(lost);
    if (lost) expect(call.pan ?? 0, `${what}, ${d} m`).toBe(0);
    else expect(call.pan, `${what}, ${d} m`).toBeGreaterThan(0.9);
    expect(marks.length, `${what}, ${d} m`).toBe(lost ? 0 : 1);
  }
  // How loud it is says nothing about how far off it is.
  expect(loud('fog', 20)).toBe(loud('fog', 13));
  expect(loud('clear', 20)).toBeLessThan(loud('clear', 13) * 0.5);
  expect(loud('fog', 10)).toBe(loud('clear', 10));
});

test('one of the Kept that walks about in the fog is heard and not marked, and nothing of it is seen', async ({ page }) => {
  await open(page);
  const film = await page.evaluate(() => {
    const { sim, engine } = window.__game;
    const film: { plays: Played[]; marks: number; shown: boolean }[] = [];
    window.hear('fog', 14, (at) => {
      const k = { ...structuredClone(window.model), id: 900, type: 'watcher' as const, mode: 'recover' as const, t: 0, until: 1e9, ...at };
      for (let i = 0; i < 120; i++) {
        window.heard.length = 0;
        // By hand, a step to the side and back.
        Object.assign(k, { x: at.x + Math.sin(i / 12) * 1.5, y: at.y });
        sim.state.kept = [k];
        window.__frames(2);
        film.push({ plays: [...window.heard], marks: document.querySelectorAll('.cues > *').length, shown: engine.shows(900) });
      }
    });
    return film;
  });
  const plays = film.flatMap((f) => f.plays).filter((h) => ['tread', 'murmur'].includes(h.name));
  expect(plays.length).toBeGreaterThan(0);
  expect(plays.every((h) => h.dull && !h.pan)).toBe(true);
  expect(film.every((f) => f.marks === 0 && !f.shown)).toBe(true);
});

test('what is done to a base is heard and marked through fog, and so are a raid and the beacon', async ({ page }) => {
  await open(page);
  const got = await page.evaluate(() => {
    const at = (type: string, more: object = {}) => window.hear('fog', 16, ({ x, y }) => window.tell({ type, id: 900, kind: 'wall', x, y, dx: 1, dy: 0, damage: 10, broken: true, dead: false, first: false, ...more }));
    return { hit: at('pieceHit'), gives: at('pieceGives'), gone: at('pieceGone'), stolen: at('stolen'), sprung: at('sprung'), trap: at('keptHit', { trap: true }), arrow: at('keptHit'), raid: at('raid'), signal: at('signal') };
  });
  for (const [what, { plays, marks }] of Object.entries(got)) {
    // The arrow is heard to hit, like all that one cannot see.
    expect(plays.length, `${what} heard`).toBeGreaterThan(0);
    expect(plays.some((h) => h.dull), `${what} dull`).toBe(what === 'arrow');
    expect(marks.length > 0, `${what} marked`).toBe(what !== 'arrow');
  }
  expect(got.raid.sounds).toContain('surge');
  expect(got.raid.marks).toContain('threat');
  expect(got.signal.marks).toContain('beacon');
});

test('one of the Kept that comes out of the fog is heard and marked in that moment, although it can be seen', async ({ page }) => {
  await open(page);
  const film = await page.evaluate(() =>
    Object.fromEntries((['clear', 'fog'] as const).map((what) => {
      const { sim } = window.__game;
      const film: { d: number; snap: boolean; mark: boolean }[] = [];
      window.hear(what, 1, (up) => {
        const p = sim.state.player;
        const k = { ...structuredClone(window.model), id: 900, type: 'watcher' as const, mode: 'recover' as const, t: 0, until: 1e9 };
        sim.state.kept = [k];
        for (let d = 13.1; d > 8; d -= 0.25) {
          const [x, y] = [p.x + (up.x - p.x) * d, p.y + (up.y - p.y) * d];
          Object.assign(k, { x, y, prevX: x, prevY: y });
          window.heard.length = 0;
          window.__game.hud.marks.clear();
          window.__frames(3);
          film.push({ d, snap: window.heard.some((h) => h.name === 'snap' && !h.dull && !!h.pan), mark: document.querySelector('.cues > *') !== null });
        }
      });
      return [what, film];
    })),
  );
  expect(film.clear!.filter((f) => f.snap)).toEqual([]);
  const snaps = film.fog!.filter((f) => f.snap);
  expect(snaps).toHaveLength(1);
  expect(snaps[0]!.mark).toBe(true);
  expect(snaps[0]!.d).toBeLessThan(FOG.sight);
  expect(snaps[0]!.d).toBeGreaterThan(FOG.sight - 0.6);
  // Before that nothing showed where it was.
  expect(film.fog!.filter((f) => f.d >= FOG.sight && (f.snap || f.mark))).toEqual([]);
});

test('what fog does is said once, in a few words', async ({ page }) => {
  await open(page);
  const said = await page.evaluate(() => {
    const g = window.__game;
    const said: string[] = [];
    const cards = (g as unknown as { cards: { off: boolean } }).cards;
    cards.off = false;
    const toast = g.hud.toast.bind(g.hud);
    g.hud.toast = (...a: Parameters<typeof toast>) => (said.push(a[0]), toast(...a));
    const at = (seconds: number) => {
      for (let i = 0; i < seconds * 2; i++) {
        Object.assign(g.sim.state, { kept: [], animals: [], visits: null });
        Object.assign(g.sim.state.player, { needs: { hunger: 100, thirst: 100, warmth: 100 }, sinceHurt: 100 });
        window.__frames(15);
      }
      return said.splice(0);
    };
    window.hear('clear', 5, () => {});
    const clear = at(40);
    g.setWeather('fog');
    const first = at(40);
    g.setWeather('clear');
    at(5);
    g.setWeather('fog');
    return { clear, first, again: at(40) };
  });
  expect(said.clear).not.toContain(IN_FOG);
  expect(said.first.filter((t) => t === IN_FOG)).toHaveLength(1);
  expect(said.again).not.toContain(IN_FOG);
});
