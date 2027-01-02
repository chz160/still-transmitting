import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { SOUND_CUES, type SoundName } from '../../src/data/cues.ts';
import { DIFFICULTIES, marks, SHOWN, type Difficulty } from '../../src/data/difficulty.ts';
import { SAID } from '../../src/data/puzzles.ts';
import { SIGNAL_AGAIN, SIGNAL_BY_EAR, SIGNAL_WORDS } from '../../src/data/signal.ts';
import { seal } from '../../src/sim/save.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import type { GameState, SimEvent } from '../../src/sim/types.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { DIFFICULTY_WORDS, FOR_NEW, SOUND_ANYWHERE } from '../../src/ui/difficulty.ts';
import { stored } from '../helpers/address.ts';
import { audit } from '../helpers/audit.ts';
import { backupServer } from '../helpers/backupServer.ts';
import { evening, untilThen } from '../helpers/night.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { goInto } from '../helpers/underground.ts';

/**
 * How hard the game is (#231): how it is chosen, and that the page shows on each difficulty what the table in `src/data/difficulty.ts` says and nothing else. What the bodies and the ground show is in
 * `tests/unit/difficulty.test.ts`. All other browser tests play on Easy, where everything is shown.
 */

interface Inner {
  show(sim: object): void;
  react(events: Partial<SimEvent>[]): void;
  playAt(name: string, x: number, y: number): void;
  setDifficulty(to: Difficulty): void;
  sound: { log: string[]; play(name: string, o?: { pan?: number; behind?: number; dull?: boolean }): void };
  hud: { onEvents(events: Partial<SimEvent>[]): void };
  players: { figure(name: string, gain?: number): void };
  wire: { root: HTMLElement; clear(): void };
}
declare const window: Window & TestWindow & { __buzzed: number; __settings: PhoneSettings };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const level = (page: Page, d: Difficulty) => page.locator(`.levels [data-act=${d}]`);
const frames = (page: Page, n: number) => page.evaluate((n) => window.__frames(n), n);
const now = (page: Page) => page.evaluate(() => {
  const { mode, sim: { state: { difficulty, tick, seed, player: { nth } } } } = window.__game;
  return { mode, difficulty, tick, seed, nth };
});
async function open(page: Page): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
  await page.addInitScript(() => {
    // The first number that the game asks for is the seed of a new one: the same island every time. All others are as they come.
    const real = crypto.getRandomValues.bind(crypto);
    let first = true;
    crypto.getRandomValues = ((into: Uint32Array<ArrayBuffer>) => {
      real(into);
      if (first && into instanceof Uint32Array) into[0] = 7;
      first = false;
      return into;
    }) as typeof crypto.getRandomValues;
  });
  await page.goto('/');
}
/** Begins a new game, and it stays clear. In fog a sound has no mark and no side, and the clock is put forward here to where a game may have it (#244). */
async function play(page: Page): Promise<void> {
  await button(page, 'Play').tap();
  await page.evaluate(() => window.__game.setWeather('clear'));
}
const QUIET = { scenes: 'off', tips: 'off', map: 'test' };

test.describe('the choice', () => {
  test.use({ storageState: stored(QUIET) });

  for (const d of DIFFICULTIES) {
    test(`Play asks once, and one more tap plays on ${d}, which is saved with the game`, async ({ page }) => {
      await open(page);
      await button(page, 'Play').tap();
      await expect(page.getByRole('heading', { name: 'How hard should it be?' })).toBeVisible();
      await expect(page.locator('.level')).toHaveText(DIFFICULTIES.map((o) => `${DIFFICULTY_WORDS[o].name}${DIFFICULTY_WORDS[o].card}${o === 'normal' ? FOR_NEW : ''}`));
      // Whoever only looks has not begun anything.
      expect((await now(page)).mode).toBe('title');
      await level(page, d).tap();
      await expect.poll(async () => (await frames(page, 1), (await now(page)).mode)).toBe('playing');
      expect((await now(page)).difficulty).toBe(d);
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await page.reload();
      // It goes on without a question.
      await button(page, 'Continue').tap();
      await expect.poll(async () => (await frames(page, 1), (await now(page)).mode)).toBe('playing');
      expect((await now(page)).difficulty).toBe(d);
    });
  }

  test('the way back leads to the title, and nothing has begun', async ({ page }) => {
    await open(page);
    for (const back of [() => page.locator('.levels .back').tap(), () => page.keyboard.press('Escape')]) {
      await button(page, 'Play').tap();
      await expect(page.locator('.levels')).toBeVisible();
      await back();
      await expect(page.locator('.levels')).toBeHidden();
      await expect(button(page, 'Play')).toBeVisible();
      expect(await now(page)).toMatchObject({ mode: 'title', tick: 0 });
    }
  });

  test('a new game in the place of another asks as well, and until then the other one is still there', async ({ page }) => {
    await open(page);
    await button(page, 'Play').tap();
    await level(page, 'hard').tap();
    await expect.poll(async () => (await frames(page, 30), (await now(page)).mode)).toBe('playing');
    const first = await now(page);
    const ask = async () => {
      await page.evaluate(() => window.__game.pause());
      await button(page, 'New game').tap();
      await page.locator('[data-act=over]').tap();
      await expect(page.locator('.levels')).toBeVisible();
    };
    await ask();
    await page.locator('.levels .back').tap();
    expect(await now(page)).toMatchObject({ difficulty: 'hard', seed: first.seed });
    await ask();
    await level(page, 'easy').tap();
    await expect.poll(async () => (await frames(page, 1), (await now(page)).mode)).toBe('playing');
    const second = await now(page);
    expect(second.difficulty).toBe('easy');
    expect(second.seed).not.toBe(first.seed);
    // And once more: nothing of the two before is left over.
    await ask();
    await level(page, 'normal').tap();
    await expect.poll(async () => (await frames(page, 1), (await now(page)).mode)).toBe('playing');
    const third = await now(page);
    expect(third).toMatchObject({ difficulty: 'normal', nth: 1 });
    expect([first.seed, second.seed]).not.toContain(third.seed);
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.reload();
    await expect.poll(() => now(page)).toMatchObject({ seed: third.seed, difficulty: 'normal' });
  });

  test('whoever comes ashore after a death is not asked, and has the same', async ({ page }) => {
    await open(page);
    await button(page, 'Play').tap();
    await level(page, 'hard').tap();
    await expect.poll(async () => (await frames(page, 1), (await now(page)).mode)).toBe('playing');
    await page.evaluate(() => {
      const { player } = window.__game.sim.state;
      Object.assign(player, { hp: 0.001, captured: true });
      player.needs.thirst = 0;
    });
    await frames(page, 120);
    await button(page, 'Next survivor').tap();
    await expect.poll(async () => (await frames(page, 1), now(page))).toMatchObject({ mode: 'playing', nth: 2, difficulty: 'hard' });
    await expect(page.locator('.levels')).toHaveCount(0);
    // The next one can change it, and the one after has it as it was left, also if the game was closed in between.
    await page.evaluate(() => window.__game.pause());
    await button(page, 'Settings').tap();
    await page.locator('.settings [data-tab=more]').tap();
    await page.locator('[data-choose=difficulty][data-to=normal]').tap();
    await page.locator('.settings [data-act=back]').tap();
    await button(page, 'Resume').tap();
    await page.evaluate(() => {
      const { player } = window.__game.sim.state;
      Object.assign(player, { hp: 0.001, captured: true });
      player.needs.thirst = 0;
    });
    await frames(page, 120);
    await expect(button(page, 'Next survivor')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.reload();
    await button(page, 'Next survivor').tap();
    await expect.poll(async () => (await frames(page, 1), now(page))).toMatchObject({ mode: 'playing', nth: 3, difficulty: 'normal' });
    await expect(page.locator('.levels')).toHaveCount(0);
  });
});

test.describe('a game from before', () => {
  const old = JSON.parse(readFileSync('tests/fixtures/saves/v20.json', 'utf8')) as GameState;
  const { text, ...head } = seal(old, 1, 'a', 'b');
  test.use({ storageState: stored({ ...QUIET, 'still-transmitting/test/save/0': `${JSON.stringify(head)}\n${text}`, 'still-transmitting/test/open': '1' }) });

  test('goes on as it was, on Easy, and can be changed', async ({ page }) => {
    await open(page);
    await expect.poll(async () => (await now(page)).seed).toBe(old.seed);
    expect((await now(page)).difficulty).toBe('easy');
    await expect(page.locator('.levels')).toHaveCount(0);
  });
});

test.describe('a backup that the version before this one has made', () => {
  test.use({ storageState: stored(QUIET) });
  /** Its code of then made this, from the state of `richGame`, and packed it. */
  const made = JSON.parse(readFileSync('tests/fixtures/before-difficulty/backup.json', 'utf8')) as { v: number; seed: number; tick: number; sum: string; packed: string };

  test('opens by its code on Easy, can be changed, and is kept with what was chosen', async ({ page }) => {
    expect(made.v).toBe(20);
    const server = backupServer();
    await page.route('**/api/backup', async (route) => {
      const q = route.request();
      const r = await server.call({ method: q.method(), headers: await q.allHeaders(), body: q.postDataBuffer() as Uint8Array<ArrayBuffer> | null });
      await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
    });
    await open(page);
    await button(page, 'Play').tap();
    await level(page, 'hard').tap();
    await expect.poll(async () => (await frames(page, 1), (await now(page)).mode)).toBe('playing');
    await page.evaluate(() => window.__game.pause());
    await button(page, 'Backup').tap();
    await button(page, 'Turn on').tap();
    await expect(page.locator('.code')).toBeVisible();
    // The phone of somebody else puts its game there, as the old version wrote it.
    server.db.prepare('UPDATE backups SET data = ?, sum = ?').run(Buffer.from(made.packed, 'base64'), made.sum);
    await button(page, 'Load a game').tap();
    await button(page, 'Load').tap();
    await button(page, 'Load it').tap();
    await expect.poll(() => now(page)).toMatchObject({ seed: made.seed, tick: made.tick, difficulty: 'easy' });
    await expect(page.locator('.levels')).toHaveCount(0);
    await button(page, 'Settings').tap();
    await page.locator('.settings [data-tab=more]').tap();
    await page.locator('[data-choose=difficulty][data-to=hard]').tap();
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.reload();
    await expect.poll(() => now(page)).toMatchObject({ seed: made.seed, difficulty: 'hard' });
  });
});

test.describe('for the left hand', () => {
  test.use({ storageState: stored({ ...QUIET, 'still-transmitting/settings': JSON.stringify({ left: true }) }) });

  test('the choice and the settings can be read and hit on the lowest phone, and do the same', async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 260 });
    await open(page);
    await button(page, 'Play').tap();
    expect(await audit(page, { needs: ['.level'] })).toEqual([]);
    await level(page, 'normal').tap();
    await expect.poll(async () => (await frames(page, 3), (await now(page)).mode)).toBe('playing');
    for (const d of DIFFICULTIES) {
      await page.evaluate(() => window.__game.pause());
      await button(page, 'Settings').tap();
      await page.locator('.settings [data-tab=more]').tap();
      await page.locator(`[data-choose=difficulty][data-to=${d}]`).tap();
      expect(await audit(page, { needs: ['.settings .hard'] }), d).toEqual([]);
      await page.locator('.settings [data-tab=sound]').tap();
      expect(await audit(page, { needs: ['.volumes .dim'] }), d).toEqual([]);
      await page.locator('.settings [data-act=back]').tap();
      await button(page, 'Resume').tap();
      await frames(page, 3);
      // The button to dodge is on the other side and lights up where the table says so.
      const dodge = await page.evaluate(() => {
        const g = window.__game;
        const p = g.sim.state.player;
        Object.assign(p, { hp: 100, stamina: 100, dodgeCd: 0, grace: 0 });
        g.sim.state.visits = null;
        const at = { x: p.x + 1.2, y: p.y };
        g.sim.state.kept = [{ id: 9000, type: 'watcher', area: p.area, ...at, prevX: at.x, prevY: at.y, facing: Math.PI, vx: 0, vy: 0, hp: 60, mode: 'strike', t: 0.05, until: 9, home: at, heard: null, quiet: 0, bold: 20, seen: 0, lost: 0, prey: 0, ring: 1, flee: null, way: null } as never];
        window.__frames(2);
        const b = document.querySelector('.hud [data-b=dodge]')!;
        const { left, width } = b.getBoundingClientRect();
        const seen = { lit: b.classList.contains('now'), left: left + width / 2 < innerWidth / 2 };
        g.sim.state.kept = [];
        window.__frames(90);
        return seen;
      });
      expect(dodge, d).toEqual({ lit: SHOWN.attack[d], left: true });
    }
  });
});

test.describe('in the settings', () => {
  test('it is changed at once, says what that means, and is there only with a game', async ({ page }) => {
    await open(page);
    await button(page, 'Settings').tap();
    await page.locator('.settings [data-tab=more]').tap();
    await expect(page.locator('[data-choose=difficulty]')).toHaveCount(0);
    await page.locator('.settings [data-tab=sound]').tap();
    await expect(page.locator('.volumes .dim span')).toHaveText(SOUND_ANYWHERE);
    await page.locator('.settings [data-act=back]').tap();
    await play(page);
    await expect.poll(async () => (await frames(page, 3), (await now(page)).mode)).toBe('playing');
    await page.evaluate(() => {
      const g = window.__game;
      const { x, y } = g.sim.state.player;
      Object.assign(g.sim.state, { kept: [], tick: 400 * 30 });
      window.__frames(2);
      (g as unknown as Inner).playAt('chop', x + 11, y);
      window.__frames(1);
    });
    await expect(page.locator('.cues i')).toHaveCount(1);
    await page.evaluate(() => window.__game.pause());
    await button(page, 'Settings').tap();
    await page.locator('.settings [data-tab=more]').tap();
    for (const d of ['normal', 'hard', 'easy'] as const) {
      await page.locator(`[data-choose=difficulty][data-to=${d}]`).tap();
      await expect(page.locator(`[data-choose=difficulty][data-to=${d}]`)).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('.settings .hard')).toHaveText(DIFFICULTY_WORDS[d].line);
      expect((await now(page)).difficulty).toBe(d);
      await expect(page.locator('.cues i')).toHaveCount(0);
      // What is said about the effects is true for the one that has just been chosen.
      await page.locator('.settings [data-tab=sound]').tap();
      const words = page.locator('.volumes .dim span');
      await expect(words).toHaveText(DIFFICULTY_WORDS[d].sound.on);
      const [quieter, louder] = [button(page, 'Effects quieter'), button(page, 'Effects louder')];
      for (let i = 0; i < 10; i++) await quieter.tap();
      await expect(words).toHaveText(DIFFICULTY_WORDS[d].sound.off);
      for (let i = 0; i < 10; i++) await louder.tap();
      await expect(words).toHaveText(DIFFICULTY_WORDS[d].sound.on);
      await page.locator('.settings [data-tab=more]').tap();
    }
  });
});

test.describe('what is shown', () => {
  test.use(ON_ISLAND);
  test.describe.configure({ timeout: 240_000 });

  /** Plays on from a state that was made outside of the browser. */
  const load = (page: Page, sim: Sim, difficulty: Difficulty) => page.evaluate(([state, n]) => {
    const g = window.__game;
    const S = g.sim.constructor as new (state: object) => Sim;
    g.pause();
    (g as unknown as Inner).show(new S(state as unknown as GameState));
    g.play();
    window.__frames(n);
  }, [{ ...(JSON.parse(JSON.stringify(sim.state)) as GameState), difficulty }, 2] as const);

  test('every sound has its mark at the edge only where the table says so, and is heard all the same', async ({ page }) => {
    await open(page);
    await play(page);
    const names = Object.keys(SOUND_CUES) as SoundName[];
    const seen = await page.evaluate(([names, all]) => {
      const g = window.__game;
      const inner = g as unknown as Inner;
      const { state } = g.sim;
      Object.assign(state, { kept: [], animals: [], visits: null, tick: 400 * 30 });
      window.__frames(3);
      g.mode = 'held';
      return all.map((d) => {
        inner.setDifficulty(d);
        return names.map((name) => {
          g.hud.leaveMap();
          inner.sound.log.length = 0;
          inner.playAt(name, state.player.x - 9, state.player.y);
          return [document.querySelectorAll('.cues i').length, inner.sound.log.includes(name)] as const;
        });
      });
    }, [names, DIFFICULTIES] as const);
    for (const [i, d] of DIFFICULTIES.entries()) {
      for (const [n, name] of names.entries()) expect([name, d, ...seen[i]![n]!]).toEqual([name, d, 'mark' in SOUND_CUES[name] && marks(d, name) ? 1 : 0, true]);
    }
  });

  test('the Dodge button lights up and the phone buzzes only where the table says so, and the blow comes at the same time', async ({ page }) => {
    await page.addInitScript(() => {
      window.__buzzed = 0;
      Object.defineProperty(navigator, 'vibrate', { value: () => (window.__buzzed++, true) });
    });
    await open(page);
    await play(page);
    await page.evaluate(() => void Object.assign(window.__game.sim.state, { animals: [], visits: null, tick: 200 * 30 }));
    const lit = await page.evaluate((all) => all.map((d) => {
      const g = window.__game;
      const { state } = g.sim;
      const p = state.player;
      (g as unknown as Inner).setDifficulty(d);
      Object.assign(p, { hp: 100, stamina: 100, dodgeCd: 0, grace: 0 });
      const at = { x: p.x + 1.2, y: p.y };
      state.kept = [{
        id: 9000, type: 'watcher', area: p.area, ...at, prevX: at.x, prevY: at.y, facing: Math.PI, vx: 0, vy: 0, hp: 60, mode: 'strike', t: 0.05, until: 9, home: at, heard: null, quiet: 0, bold: 20, seen: 0, lost: 0, prey: 0, ring: 1, flee: null, way: null,
      } as never];
      const k = state.kept;
      state.kept = [];
      window.__frames(60);
      state.kept = k;
      Object.assign(p, { x: at.x - 1.2, y: at.y, hp: 100, stamina: 100 });
      window.__buzzed = 0;
      window.__frames(2);
      return { lit: document.querySelector('.hud [data-b=dodge]')!.classList.contains('now'), buzzed: window.__buzzed > 0, up: state.kept[0]?.mode };
    }), DIFFICULTIES);
    expect(lit).toEqual(DIFFICULTIES.map((d) => ({ lit: SHOWN.attack[d], buzzed: SHOWN.attack[d], up: 'strike' })));
  });

  test('before a raid there is the hum on all of them, and the glow and the mark of their coming only where the table says so', async ({ page }) => {
    await open(page);
    const near = untilThen(evening('raid', { value: 92, fires: 2 }), (s) => dayTime(s) > 325);
    for (const d of DIFFICULTIES) {
      await load(page, near, d);
      const seen = await page.evaluate(() => {
        const inner = window.__game as unknown as Inner;
        const pans: number[] = [];
        const { play } = inner.sound;
        inner.sound.play = function (name, o) {
          if (name === 'surge') pans.push(o?.pan ?? 9);
          play.call(this, name, o);
        };
        inner.sound.log.length = 0;
        let glow = 0;
        let marks: string[] = [];
        for (let i = 0; i < 1700 && !inner.sound.log.includes('surge'); i++) {
          window.__frames(1);
          glow = Math.max(glow, Number(document.querySelector<HTMLElement>('.gathering')!.style.opacity));
          marks = [...document.querySelectorAll<HTMLElement>('.cues i')].map((e) => e.dataset.look!);
        }
        inner.sound.play = play;
        return { glow, marks, hum: inner.sound.log.includes('hum'), pans };
      });
      expect(seen.hum, d).toBe(true);
      expect(seen.pans, d).toHaveLength(1);
      expect(Math.abs(seen.pans[0]!), d).toBeLessThanOrEqual(1);
      expect([seen.glow > 0.3, seen.marks.includes('threat')], d).toEqual([SHOWN.raid[d], SHOWN.raid[d]]);
    }
  });

  test('the phone buzzes at a raid only where the table says so, and at what has happened to the player on all of them', async ({ page }) => {
    await page.addInitScript(() => {
      window.__buzzed = 0;
      Object.defineProperty(navigator, 'vibrate', { value: () => (window.__buzzed++, true) });
    });
    await open(page);
    await play(page);
    const buzzed = await page.evaluate((all) => all.map((d) => {
      const inner = window.__game as unknown as Inner;
      const { x, y } = window.__game.sim.state.player;
      inner.setDifficulty(d);
      return ([{ type: 'raid', x: x - 30, y }, { type: 'pieceGone', id: 1, kind: 'wall', x: x + 1, y, broken: true }, { type: 'playerHurt', damage: 9, x, y, dx: 1, dy: 0 }] as Partial<SimEvent>[]).map((e) => {
        window.__buzzed = 0;
        inner.react([e]);
        return window.__buzzed > 0;
      });
    }), DIFFICULTIES);
    expect(buzzed).toEqual(DIFFICULTIES.map((d) => [SHOWN.raid[d], true, true]));
  });

  test('the red flash of the mast is at the edge only where the table says so, and its lamps and its sound are there on all of them', async ({ page }) => {
    await open(page);
    await play(page);
    const seen = await page.evaluate((all) => all.map((d) => {
      const g = window.__game;
      const inner = g as unknown as Inner;
      const { state } = g.sim;
      inner.setDifficulty(d);
      const mast = g.sim.area.places.find((p) => p.id === 'mast')!;
      Object.assign(state, { kept: [], animals: [], visits: null, tick: 400 * 30 });
      const flash = (away: number) => {
        Object.assign(state.player, { x: mast.x, y: mast.y + away, prevX: mast.x, prevY: mast.y + away, hp: 100 });
        inner.sound.log.length = 0;
        let most = 0;
        for (let i = 0; i < 200; i++) {
          window.__frames(1);
          most = Math.max(most, Number(document.querySelector<HTMLElement>('.beacon')!.style.opacity));
        }
        return most;
      };
      return { far: flash(45) > 0.1, near: flash(18) > 0.05, heard: inner.sound.log.includes('ping') };
    }), DIFFICULTIES);
    expect(seen).toEqual(DIFFICULTIES.map((d) => ({ far: SHOWN.landmark[d], near: SHOWN.landmark[d], heard: true })));
  });

  /** Somebody with one speaker and somebody with two hear it. Without this what comes from behind would sound as if it were in front, and nothing would say so. */
  test('whatever comes from the lower half of the picture is duller where the player goes by ear, and never on Easy', async ({ page }) => {
    await open(page);
    await play(page);
    const seen = await page.evaluate((all) => all.map((d) => {
      const g = window.__game;
      const inner = g as unknown as Inner;
      const { state } = g.sim;
      inner.setDifficulty(d);
      Object.assign(state, { kept: [], animals: [], visits: null, tick: 200 * 30 });
      window.__frames(3);
      const { x, y } = state.player;
      const around = Array.from({ length: 16 }, (_, i) => ({ x: x + Math.cos((i * Math.PI) / 8) * 12, y: y + Math.sin((i * Math.PI) / 8) * 12 }));
      const up = (p: { x: number; y: number }) => (g.engine as unknown as { bearing(x: number, y: number): { up: number } }).bearing(p.x, p.y).up;
      const [low, high] = [around.reduce((a, b) => (up(b) < up(a) ? b : a)), around.reduce((a, b) => (up(b) > up(a) ? b : a))];
      const { play } = inner.sound;
      const from = (p: { x: number; y: number }) => {
        const how: Record<string, string> = {};
        inner.sound.play = function (name, o) {
          how[name] = o?.dull ? 'lost in fog' : (o?.behind ?? 0) > 0.8 ? 'behind' : 'plain';
          play.call(this, name, o);
        };
        inner.playAt('tread', p.x, p.y);
        inner.react([{ type: 'raid', ...p }, { type: 'signal', ...p, first: false }, { type: 'hum', at: p }]);
        inner.sound.play = play;
        return ['tread', 'surge', 'signal', 'mains'].map((name) => `${name}: ${how[name] ?? 'not played'}`);
      };
      const clear = { low: from(low), high: from(high) };
      g.setWeather('fog');
      const fog = { low: from(low), high: from(high) };
      g.setWeather('clear');
      return { clear, fog };
    }), DIFFICULTIES);
    // What has power again is marked on Normal still, and is then heard as on Easy.
    const heard = (tread: boolean, surge: boolean, signal: boolean, mains: boolean) => Object.entries({ tread, surge, signal, mains }).map(([name, behind]) => `${name}: ${behind ? 'behind' : 'plain'}`);
    // Fog takes the side of the steps on all of them. What is heard through it keeps its own, and is as dull from behind as in clear weather.
    const lost = ([, ...rest]: string[]) => ['tread: lost in fog', ...rest];
    expect(seen).toEqual(DIFFICULTIES.map((d) => {
      const [low, high] = [heard(d !== 'easy', d !== 'easy', d !== 'easy', !SHOWN.landmark[d]), heard(false, false, false, false)];
      return { clear: { low, high }, fog: { low: lost(low), high: lost(high) } };
    }));
  });

  test('the journal says that reading the goal brings the signal again where there is no arrow to it, and it does', async ({ page }) => {
    await open(page);
    await play(page);
    for (const d of DIFFICULTIES) {
      await page.evaluate((d) => {
        const g = window.__game;
        (g as unknown as Inner).setDifficulty(d);
        Object.assign(g.sim.state, { kept: [], animals: [], visits: null, tick: 200 * 30 });
        g.sim.state.story.next = 1e9;
        window.__frames(3);
        (g as unknown as { openBag(): void }).openBag();
      }, d);
      await page.locator('.menu [data-tab=journal]').tap();
      await expect(page.locator('.menu .goal')).toBeVisible();
      await expect(page.locator('.menu .again')).toHaveText(SHOWN.signal[d] ? [] : [SIGNAL_AGAIN]);
      const heard = await page.evaluate(() => {
        const g = window.__game as unknown as Inner & { resume(): void };
        g.resume();
        g.sound.log.length = 0;
        window.__frames(30 * 5);
        return g.sound.log.includes('signal');
      });
      expect(heard, d).toBe(true);
    }
    // On the night of a raid it keeps quiet until dawn, and without effects nobody would hear it.
    const reads = async (raid: boolean, effects: number) => {
      await page.evaluate(([raid, effects]) => {
        const g = window.__game as unknown as Inner & { openBag(): void; resume(): void; sim: Sim };
        g.resume();
        const { state } = g.sim;
        state.attention.raid = raid ? { since: state.tick, at: 1e9, from: 0, group: 0, over: false } : null;
        window.__settings.set({ volumes: { ...window.__settings.now.volumes, effects } });
        window.__frames(2);
        g.openBag();
      }, [raid, effects] as const);
      await page.locator('.menu [data-tab=journal]').tap();
      await expect(page.locator('.menu .goal')).toBeVisible();
      return page.locator('.menu .again').count();
    };
    expect([await reads(false, 5), await reads(true, 5), await reads(false, 0), await reads(false, 5)]).toEqual([1, 0, 0, 1]);
    await page.evaluate(() => (window.__game as unknown as { resume(): void }).resume());
    // At the end of its way the signal is silent, and nothing is promised.
    await page.evaluate(() => {
      const g = window.__game as unknown as Inner & { openBag(): void; sim: Sim };
      g.sim.state.finale.end = { choice: 'silence' } as never;
      window.__frames(2);
      g.openBag();
    });
    await page.locator('.menu [data-tab=journal]').tap();
    await expect(page.locator('.menu .goal')).toBeVisible();
    await expect(page.locator('.menu .again')).toHaveCount(0);
  });

  test('a change in the middle of a raised arm takes the marks away or brings them back at once, and the blow comes when it would have', async ({ page }) => {
    await open(page);
    await play(page);
    const seen = await page.evaluate(() => {
      const g = window.__game;
      const inner = g as unknown as Inner;
      const { state } = g.sim;
      const p = state.player;
      const run = (levels: readonly [Difficulty, Difficulty]) => {
        inner.setDifficulty(levels[0]);
        state.kept = [];
        Object.assign(state, { animals: [], visits: null, tick: 200 * 30 });
        window.__frames(60);
        Object.assign(p, { hp: 100, stamina: 100, dodgeCd: 0, grace: 0 });
        const at = { x: p.x + 1.2, y: p.y };
        state.kept = [{ id: 9000, type: 'watcher', area: p.area, ...at, prevX: at.x, prevY: at.y, facing: Math.PI, vx: 0, vy: 0, hp: 60, mode: 'strike', t: 0.05, until: 9, home: at, heard: null, quiet: 0, bold: 20, seen: 0, lost: 0, prey: 0, ring: 1, flee: null, way: null } as never];
        const lit = () => document.querySelector('.hud [data-b=dodge]')!.classList.contains('now');
        window.__frames(3);
        const before = lit();
        inner.setDifficulty(levels[1]);
        window.__frames(1);
        const after = lit();
        let n = 0;
        for (; p.hp === 100 && n < 90; n++) window.__frames(1);
        return { before, after, n, hp: Math.round(p.hp) };
      };
      return { stays: run(['easy', 'easy']), goes: run(['easy', 'hard']), comes: run(['hard', 'easy']) };
    });
    expect(seen.stays).toMatchObject({ before: true, after: true });
    expect(seen.stays.hp).toBeLessThan(100);
    expect(seen.goes).toEqual({ ...seen.stays, after: false });
    expect(seen.comes).toEqual({ ...seen.stays, before: false });
  });

  test('a change while a raid gathers takes the glow away and brings it back, and the raid comes as it would have', async ({ page }) => {
    await open(page);
    const near = untilThen(evening('raid', { value: 92, fires: 2 }), (s) => dayTime(s) > 325);
    await load(page, near, 'easy');
    const seen = await page.evaluate((all) => {
      const g = window.__game;
      const inner = g as unknown as Inner;
      const glow = () => Number(document.querySelector<HTMLElement>('.gathering')!.style.opacity);
      for (let i = 0; i < 1700 && glow() < 0.3; i++) window.__frames(1);
      const shown: boolean[] = [];
      for (const d of [...all, 'easy'] as const) {
        inner.setDifficulty(d);
        window.__frames(1);
        shown.push(glow() > 0.1);
      }
      inner.setDifficulty('hard');
      inner.sound.log.length = 0;
      for (let i = 0; i < 1700 && !inner.sound.log.includes('surge'); i++) window.__frames(1);
      const marked = () => document.querySelectorAll('.cues [data-look=threat]').length;
      const hard = marked();
      const came = { at: g.sim.state.tick, kept: g.sim.state.kept.length };
      // After they have come as well: no mark of then is made up for.
      inner.setDifficulty('easy');
      window.__frames(1);
      return { shown, hard, came, late: marked() };
    }, DIFFICULTIES);
    expect(seen.shown).toEqual([...DIFFICULTIES.map((d) => SHOWN.raid[d]), true]);
    expect(seen).toMatchObject({ hard: 0, late: 0 });
    // The same evening without any change.
    const plain = untilThen(near, (s) => s.events.some((e) => e.type === 'raid'));
    expect(seen.came.kept).toBe(plain.state.kept.length);
    expect(Math.abs(seen.came.at - plain.state.tick)).toBeLessThanOrEqual(2);
  });

  test('a change in the dark of a cave takes the ring and the line on the stick away at once, and is there again after a reload', async ({ page }) => {
    await countGl(page, false);
    await holdFrames(page);
    await goInto(page, 'tidewell', true);
    await page.evaluate(() => {
      const { state } = window.__game.sim;
      const k = state.kept.find((o) => o.type === 'hollow')!;
      state.kept = [k];
      Object.assign(state.player, { x: k.x + 3, y: k.y, prevX: k.x + 3, prevY: k.y, hp: 100, grace: 1e9 });
    });
    const ring = () => page.evaluate(() => {
      const g = window.__game as unknown as { loudness: { on: boolean; shows: boolean } };
      window.__frames(3);
      return g.loudness;
    }).then(({ on, shows }) => ({ on, shows }));
    expect(await ring()).toEqual({ on: true, shows: true });
    for (const d of ['normal', 'easy', 'hard'] as const) {
      await page.evaluate(() => window.__game.pause());
      await button(page, 'Settings').tap();
      await page.locator('.settings [data-tab=more]').tap();
      await page.locator(`[data-choose=difficulty][data-to=${d}]`).tap();
      await page.locator('.settings [data-act=back]').tap();
      await button(page, 'Resume').tap();
      expect(await ring(), d).toEqual({ on: true, shows: SHOWN.earshot[d] });
    }
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.reload();
    await button(page, 'Continue').tap();
    await expect.poll(async () => (await frames(page, 1), (await now(page)).mode)).toBe('playing');
    expect(await page.evaluate(() => window.__game.sim.state.player.area)).toBe('tidewell');
    expect((await now(page)).difficulty).toBe('hard');
    expect(await ring()).toEqual({ on: true, shows: false });
  });

  // They are no warning but part of what has to be worked out. Only the mark for where it hums is gone on Hard: it is heard from its side, and said.
  test('what the puzzles say is the same on all of them, and where something hums is marked only where the table says so', async ({ page }) => {
    await open(page);
    const calm = evening('watch', { from: 150 });
    Object.assign(calm.state, { visits: null, kept: [], animals: [] });
    calm.state.story.next = 1e9;
    for (const d of DIFFICULTIES) {
      await load(page, calm, d);
      const seen = await page.evaluate(() => {
        const inner = window.__game as unknown as Inner;
        const { x, y } = window.__game.sim.state.player;
        const after = (events: Partial<SimEvent>[]) => {
          for (const e of document.querySelectorAll('.cues i, .toast')) e.remove();
          inner.sound.log.length = 0;
          inner.react(events);
          inner.hud.onEvents(events);
          return { marks: [...document.querySelectorAll<HTMLElement>('.cues i')].map((e) => e.dataset.look), said: [...document.querySelectorAll('.toast')].map((e) => e.textContent), heard: [...inner.sound.log] };
        };
        return { hum: after([{ type: 'hum', at: { x: x - 20, y } }]), panels: after([{ type: 'station', station: 'tidePanel1', job: 'Look', x, y }]), near: after([{ type: 'lampOn', x: x + 1, y }]), far: after([{ type: 'lampOn', x: x + 60, y }]) };
      });
      expect(seen.hum, d).toEqual({ marks: SHOWN.landmark[d] ? ['call'] : [], said: [SAID.hum], heard: ['mains'] });
      expect(seen.panels, d).toEqual({ marks: [], said: [SAID.panels], heard: [] });
      // What is outside of the picture has no mark, and so no sound.
      expect(seen.near, d).toEqual({ marks: [], said: [], heard: ['lampOn'] });
      expect(seen.far, d).toEqual({ marks: [], said: [], heard: [] });
    }
  });

  for (const d of DIFFICULTIES) {
    test(`on ${d} the signal has its arrow, and the radio its trace, only where the table says so, and the words say what to do`, async ({ page }) => {
      await open(page);
      await play(page);
      const seen = await page.evaluate((d) => {
        const g = window.__game;
        const inner = g as unknown as Inner;
        const { state } = g.sim;
        inner.setDifficulty(d);
        Object.assign(state, { kept: [], animals: [], visits: null });
        state.story.next = state.tick + 1;
        inner.sound.log.length = 0;
        window.__frames(3);
        const signal = { arrows: document.querySelectorAll('.cues [data-look=beacon]').length, said: [...document.querySelectorAll('.toast.once')].map((e) => e.textContent), heard: inner.sound.log.includes('signal') };
        inner.wire.clear();
        inner.players.figure('answer', 1);
        return { ...signal, traces: inner.wire.root.childElementCount };
      }, d);
      expect(seen).toEqual({ arrows: SHOWN.signal[d] ? 1 : 0, said: [SHOWN.signal[d] ? SIGNAL_WORDS : SIGNAL_BY_EAR], heard: true, traces: SHOWN.kept[d] ? 1 : 0 });
    });
  }
});
