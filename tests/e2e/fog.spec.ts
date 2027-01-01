import { expect, test, type Page } from '@playwright/test';
import type { Kept, SimEvent } from '../../src/sim/types.ts';
import { AFTER } from '../../src/data/after.ts';
import { BEACON } from '../../src/data/beacon.ts';
import { IN_FOG } from '../../src/data/teaching.ts';
import { FOG, type Weather } from '../../src/data/weather.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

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

test('a decoy of the player is heard and marked through fog as ever, and a blow on it is only heard', async ({ page }) => {
  await open(page);
  const got = await page.evaluate(() => {
    const at = (what: Weather, d: number, type: string) => window.hear(what, d, ({ x, y }) => window.tell({ type, id: 900, x, y, broken: false }));
    return { clear: at('clear', 16, 'rattle'), fog: at('fog', 16, 'rattle'), blow: at('fog', 16, 'decoyHit'), near: at('fog', 3, 'rattle') };
  });
  const [clear, fog, near] = [got.clear, got.fog, got.near].map((o) => o.plays.find((h) => h.name === 'rattle')!);
  expect(fog!.dull ?? false).toBe(false);
  expect(fog!.gain).toBe(clear!.gain);
  expect(fog!.gain).toBeLessThan(near!.gain!);
  expect(got.fog.marks).toEqual(['call']);
  // That somebody is at it is what the fog hides.
  expect(got.blow.plays.find((h) => h.name === 'hit')).toMatchObject({ dull: true });
  expect(got.blow.marks).toEqual([]);
});

test.describe('the beacon', () => {
  test.use(ON_ISLAND);

  test('is heard through fog at each flash and with each line of its warning: clearly, and from its side', async ({ page }) => {
    await open(page);
    const film = await page.evaluate(({ every, flash }) => {
      const g = window.__game;
      const { sim } = g;
      const mast = sim.area.places.find((o) => o.id === 'mast')!;
      const p = sim.state.player;
      window.hear('fog', 1, () => {});
      // To the side of it in the picture, and farther off than one sees in fog.
      const yaw = g.engine.cameraYaw;
      const stand = () => Object.assign(p, { x: mast.x - Math.cos(yaw) * 14, y: mast.y + Math.sin(yaw) * 14, vx: 0, vy: 0 });
      const during = (seconds: number) => {
        g.hud.marks.clear();
        window.heard.length = 0;
        const marks = new Set<string>();
        for (let i = 0; i < seconds * 30; i++) {
          Object.assign(sim.state, { kept: [], animals: [], visits: null });
          stand();
          window.__frames(1);
          for (const el of document.querySelectorAll<HTMLElement>('.cues > *')) marks.add(el.dataset.look!);
        }
        return { plays: [...window.heard], marks: [...marks] };
      };
      stand();
      window.__frames(3);
      const flashes = during(flash * 2 + 1);
      sim.state.finale.end = { choice: 'transmit', tick: sim.state.tick, by: { nth: p.nth, name: p.name }, at: 'back', told: p.nth };
      sim.state.tick = Math.ceil(sim.state.tick / (every * 30)) * every * 30 - 10;
      return { flashes, warning: during(1), clear: sim.clearFor };
    }, { every: AFTER.transmit.every, flash: BEACON.every });
    expect(film.clear).toBe(FOG.sight);
    const pings = film.flashes.plays.filter((h) => h.name === 'ping');
    expect(pings.length).toBeGreaterThanOrEqual(2);
    const warnings = film.warning.plays.filter((h) => h.name === 'warning');
    expect(warnings).toHaveLength(1);
    for (const h of [...pings, ...warnings]) {
      expect(h.dull ?? false, h.name).toBe(false);
      expect(h.gain, h.name).toBeGreaterThan(0);
      expect(h.pan, h.name).toBeGreaterThan(0.9);
    }
    // The lamps show the flash. The line of the warning has its mark, too.
    expect(film.warning.marks).toContain('voice');
  });
});

test('the words under the volumes say in fog as well what the marks show', async ({ page }) => {
  await open(page);
  const words = await page.evaluate(() => {
    const g = window.__game;
    g.pause();
    document.querySelector<HTMLElement>('[data-act=settings]')!.click();
    document.querySelector<HTMLElement>('.settings [data-tab=sound]')!.click();
    const said = () => document.querySelector('.volumes .dim')!.textContent;
    const quieter = document.querySelector<HTMLElement>('.volume[data-bus=effects] [data-by="-1"]')!;
    const louder = document.querySelector<HTMLElement>('.volume[data-bus=effects] [data-by="1"]')!;
    const p = document.querySelector<HTMLElement>('.volumes .dim')!;
    const top = () => quieter.getBoundingClientRect().top;
    const lines = () => {
      const words = document.createRange();
      words.selectNodeContents(p.querySelector('span') ?? p);
      return words.getClientRects().length;
    };
    const on = said();
    // At every width from a small phone to a large one, some of which hold only one of the two on a line.
    const moved: number[] = [];
    let unlike = 0;
    for (let w = 260; w <= 700; w += 10) {
      p.style.width = `${w}px`;
      for (let i = 0; i < 20; i++) louder.click();
      const before = [top(), lines()];
      for (let i = 0; i < 20; i++) quieter.click();
      if (Math.abs(top() - before[0]!) > 0.1) moved.push(w);
      if (lines() !== before[1]) unlike++;
    }
    return { on, off: said(), moved, unlike };
  });
  // Turning the effects off must not move the buttons under the thumb.
  expect(words.moved).toEqual([]);
  expect(words.unlike).toBeGreaterThan(0);
  // These games are on Easy. What stands there on the others is in difficulty.spec.ts.
  expect(words.on).toBe('Marks at the screen edge show what you hear, except what fog hides.');
  expect(words.off).toBe('Marks at the screen edge show what you would hear, except what fog hides.');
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
