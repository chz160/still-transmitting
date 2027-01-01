import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { fromEveryPlace } from '../helpers/cave-views.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { goInto } from '../helpers/underground.ts';

/** A part of cave-views.spec.ts, and the fullest picture that there can be in this cave. */

declare const window: Window & TestWindow;
const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles', number>;

test.use(ON_ISLAND);
test.setTimeout(240_000);

fromEveryPlace(['rootcellar']);

test('with everybody at the long table who finds a place there the picture stays inside the budgets, also while it is drawn back', async ({ page }) => {
  await countGl(page, true);
  await holdFrames(page);
  page.on('console', (m) => m.text().startsWith('[[') && console.log(m.text()));
  await goInto(page, 'rootcellar', true);
  const { sat, here, calls, triangles } = await page.evaluate(() => {
    const g = window.__game;
    const { sim, engine } = g;
    const { state } = sim;
    engine.settings.quality = 1;
    engine.applyQuality();
    g.mode = 'held';
    const t = state.tick;
    state.puzzles.rootcellar = { steps: { rootBurnt: t, rootHandle: t, rootWind: t, rootFit: t, rootLever: t - 900, rootBell: t }, seen: [], idle: 0, day: 0, noted: 63, open: false, by: null };
    state.parts = { handle: 'held', breaker: 'fitted' };
    state.caves.rootcellar!.rooms = 0xffff;
    const like = state.kept.find((k) => k.type !== 'steward')!;
    // As many as there are places, of every kind that can have been called in, all of them right there already.
    const table = sim.area.cave!.table;
    const kinds = ['hollow', 'watcher', 'caller', 'breaker'] as const;
    state.kept = state.kept.filter((k) => k.type === 'steward');
    for (let i = 0; i < 11; i++) state.kept.push({ ...structuredClone(like), id: 7000 + i, type: kinds[i % 4]!, mode: 'guard', x: table[0]!.x + (i % 6), y: table[0]!.y + (i < 6 ? -1.1 : 2.4), route: [] });
    state.supper = { day: 1, from: t, until: t + 75 * 30 };
    const p = state.player;
    Object.assign(p, { x: table[2]!.x, y: table[2]!.y + 3.2, prevX: table[2]!.x, prevY: table[2]!.y + 3.2 });
    for (let i = 0; i < 40 * 30; i++) sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [], view: 0 });
    console.log(JSON.stringify(state.kept.map((k) => [k.type, k.mode, k.x, k.y, k.seat])));
    for (let i = 0; i < 20; i++) engine.render(1, 0.05, null);
    const out = { sat: state.kept.filter((k) => k.mode === 'sits').length, here: state.kept.filter((k) => engine.shows(k.id)).length, calls: 0, triangles: 0 };
    for (let turn = 0; turn < 4; turn++) {
      engine.rotate(1);
      for (let i = 0; i < 3; i++) engine.render(1, 1, null);
      out.calls = Math.max(out.calls, engine.stats.calls);
      out.triangles = Math.max(out.triangles, engine.stats.triangles);
    }
    state.supper.from = state.tick;
    for (let i = 0; i < 90; i++) engine.render(1, 0.05, null);
    out.calls = Math.max(out.calls, engine.stats.calls);
    out.triangles = Math.max(out.triangles, engine.stats.triangles);
    return out;
  });
  console.log(`the long table: ${here} of the Kept in the picture, ${sat} at the table, ${calls} draw calls, ${triangles} triangles at most`);
  expect(sat).toBe(12);
  expect(here).toBe(12);
  expect(calls).toBeLessThan(budgets.drawCalls);
  expect(triangles).toBeLessThan(budgets.triangles);
});
