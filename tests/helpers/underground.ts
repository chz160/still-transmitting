import type { Page } from '@playwright/test';
import type { ItemId } from '../../src/data/items.ts';
import type { CaveId } from '../../src/data/places.ts';
import type { TestWindow } from './page.ts';

declare const window: Window & TestWindow;

export const CAVE_IDS: readonly CaveId[] = ['tidewell', 'rootcellar', 'sump', 'choir'];
/** All that opens a way. */
export const KEYS: readonly ItemId[] = ['machete', 'steelPick', 'filterMask'];

/** Presses Play and puts the player in front of a cave with this in the bag, on a morning on which nobody is about. With `kept` those who keep the cave are in it. The page must have `countGl` and `holdFrames`. */
export async function toMouth(page: Page, id: CaveId, pack: readonly ItemId[], kept = false): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).tap();
  await page.evaluate(([id, pack, kept]) => {
    const { sim } = window.__game;
    const { mouth } = sim.area.places.find((p) => p.id === id)!;
    Object.assign(sim.state, { kept: [], animals: [], visits: kept ? { ...sim.state.visits, lull: 1e6 } : null });
    Object.assign(sim.state.player, { x: mouth!.x, y: mouth!.y + 1, prevX: mouth!.x, prevY: mouth!.y + 1, facing: -Math.PI / 2, pack: ['spear', ...pack].map((item) => ({ item, n: 1 })), weapon: 'spear' });
    window.__frames(3);
  }, [id, pack, kept] as const);
}

/** Through the mouth by the large button, whatever stands in it, with all that opens a way or only with this. None of that is drawn, because it is not what these tests are about. */
export async function goInto(page: Page, id: CaveId, kept = false, pack = KEYS): Promise<void> {
  await toMouth(page, id, pack, kept);
  const box = (await page.locator('[data-b="action"]').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const finger = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const area = () => page.evaluate(() => window.__game.sim.state.player.area);
  const skip = await page.evaluate(() => {
    const was = window.__gl.skip;
    window.__gl.skip = true;
    return was;
  });
  for (let i = 0; i < 5 && (await area()) !== id; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger] });
    await page.evaluate((id) => {
      for (let n = 0; n < 240 && window.__game.sim.state.player.area !== id; n++) window.__frames(1);
    }, id);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.evaluate(() => window.__frames(3));
  }
  if ((await area()) !== id) throw new Error(`Did not get into the ${id}`);
  await page.evaluate((skip) => {
    window.__gl.skip = skip;
  }, skip);
}
