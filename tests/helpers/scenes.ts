import { expect as strict, type Page } from '@playwright/test';
import type { Scene } from '../../src/data/scenes.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import type { GameState } from '../../src/sim/types.ts';
import { countGl, holdFrames, pictureBack, type TestWindow } from './page.ts';

/** For tests that look at the scenes themselves. All others go past them (`NO_SCENES`). */

export interface At {
  scene: string;
  shot: string;
  t: number;
}
/** What a scene can be watched and moved on by. */
export type SceneWindow = Window & TestWindow & {
  __game: {
    begun: boolean; banner: { root: HTMLElement; next: unknown[] }; controls: { enabled: boolean }; sound: { log: string[] };
    scenes: { at: At | null; halted: boolean; dark: number; levels: Record<string, { gain: number }>; step(s: number): void };
    offer(s: GameState): void; tell(s: Scene[]): void; onTrouble(t: string): void; onNewVersion(v: string): void; setWeather(w: string): void; look(): Promise<void>;
  };
  __settings: PhoneSettings; __scenes: Record<'OPENING' | 'WAKING' | 'TAKEN' | 'VALE_MET' | 'WARDEN_MET' | 'SILENCED' | 'TRANSMITTED', Scene>; __loss: { loseContext(): void; restoreContext(): void };
};
declare const window: SceneWindow;

const expect = strict.configure({ timeout: 20_000 });

export const long = (s: Scene) => s.shots.reduce((n, o) => n + o.seconds, 0);
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const frames = (page: Page, n: number, ms = 50) => page.evaluate(([n, ms]) => window.__frames(n!, ms), [n, ms]);
export const at = (page: Page) => page.evaluate(() => window.__game.scenes.at);
export const mode = (page: Page) => page.evaluate(() => window.__game.mode);
export const state = (page: Page) => page.evaluate(() => JSON.stringify(window.__game.sim.state));

/** The title, with nothing drawn unless asked for. */
export async function open(page: Page, draw = false): Promise<void> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.resolve()));
  await page.goto('/');
}
/** A button that starts something says "Starting…" until everything is ready, which takes some pictures and some time. So it steps on until something is there. */
export const becomes = (page: Page, what: () => Promise<unknown>, wanted: unknown) =>
  expect.poll(async () => (await frames(page, 1), what())).toEqual(wanted);
export const running = (page: Page) => expect.poll(async () => (await at(page)) !== null || (await frames(page, 1), false)).toBe(true);
/** Plays the scene on until it is so far. What a stage is made of may take some frames of dark first. */
export async function until(page: Page, shot: string, t: number): Promise<void> {
  await running(page);
  const there = await page.evaluate(([shot, t]) => {
    for (let i = 0; i < 2000; i++) {
      const { at } = window.__game.scenes;
      if (!at) return false;
      if (at.shot === shot && at.t >= t) return true;
      window.__frames(1, 50);
    }
    return false;
  }, [shot, t] as const);
  expect(there, `${shot} at ${t} s`).toBe(true);
}

export const hide = (page: Page, hidden: boolean) =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
/** Everything that takes the player away in the middle, and brings them back. */
export const AWAY: Record<string, [go: (page: Page) => Promise<unknown>, back: (page: Page) => Promise<unknown>]> = {
  'a call': [(page) => hide(page, true), (page) => hide(page, false)],
  'the phone turned upright': [
    async (page) => {
      await page.setViewportSize({ width: 412, height: 915 });
      await expect(page.locator('.turn')).toBeVisible();
    },
    async (page) => {
      await page.setViewportSize({ width: 915, height: 412 });
      await expect(page.locator('.turn')).toBeHidden();
    },
  ],
  'leaving full screen': [(page) => page.evaluate(() => document.dispatchEvent(new Event('fullscreenchange'))), () => Promise.resolve()],
  'the picture lost': [
    async (page) => {
      await page.evaluate(() => (window.__loss = window.__game.engine.renderer.getContext().getExtension('WEBGL_lose_context')!).loseContext());
      await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeVisible();
    },
    async (page) => {
      await page.evaluate(() => window.__loss.restoreContext());
      await pictureBack(page);
      await expect(page.getByRole('heading', { name: 'The picture is gone' })).toBeHidden();
    },
  ],
};
