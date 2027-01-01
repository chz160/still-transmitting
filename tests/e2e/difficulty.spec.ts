import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { SOUND_CUES, type SoundName } from '../../src/data/cues.ts';
import { DIFFICULTIES, marks, SHOWN, type Difficulty } from '../../src/data/difficulty.ts';
import { SAID } from '../../src/data/puzzles.ts';
import { SIGNAL_BY_EAR, SIGNAL_WORDS } from '../../src/data/signal.ts';
import { seal } from '../../src/sim/save.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import type { GameState, SimEvent } from '../../src/sim/types.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { DIFFICULTY_WORDS, FOR_NEW } from '../../src/ui/difficulty.ts';
import { stored } from '../helpers/address.ts';
import { evening, untilThen } from '../helpers/night.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

/**
 * How hard the game is (#231): how it is chosen, and that the page shows on each difficulty what the table in `src/data/difficulty.ts` says and nothing else. What the bodies and the ground show is in
 * `tests/unit/difficulty.test.ts`. All other browser tests play on Easy, where everything is shown.
 */

interface Inner {
  show(sim: object): void;
  react(events: Partial<SimEvent>[]): void;
  playAt(name: string, x: number, y: number): void;
  setDifficulty(to: Difficulty): void;
  sound: { log: string[]; play(name: string, o?: { pan?: number; behind?: number }): void };
  hud: { onEvents(events: Partial<SimEvent>[]): void };
  players: { figure(name: string, gain?: number): void };
  wire: { root: HTMLElement; clear(): void };
}
declare const window: Window & TestWindow & { __buzzed: number };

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
  await page.goto('/');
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

test.describe('in the settings', () => {
  test('it is changed at once, says what that means, and is there only with a game', async ({ page }) => {
    await open(page);
    await button(page, 'Settings').tap();
    await page.locator('.settings [data-tab=more]').tap();
    await expect(page.locator('[data-choose=difficulty]')).toHaveCount(0);
    await page.locator('.settings [data-act=back]').tap();
    await button(page, 'Play').tap();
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
    await button(page, 'Play').tap();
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
    await button(page, 'Play').tap();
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

  // They are no warning but part of what has to be worked out, and say nothing about anybody.
  test('what the puzzles show and say is the same on all of them', async ({ page }) => {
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
      expect(seen.hum, d).toEqual({ marks: ['call'], said: [SAID.hum], heard: ['mains'] });
      expect(seen.panels, d).toEqual({ marks: [], said: [SAID.panels], heard: [] });
      // What is outside of the picture has no mark, and so no sound.
      expect(seen.near, d).toEqual({ marks: [], said: [], heard: ['lampOn'] });
      expect(seen.far, d).toEqual({ marks: [], said: [], heard: [] });
    }
  });

  for (const d of DIFFICULTIES) {
    test(`on ${d} the signal has its arrow, and the radio its trace, only where the table says so, and the words say what to do`, async ({ page }) => {
      await open(page);
      await button(page, 'Play').tap();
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
