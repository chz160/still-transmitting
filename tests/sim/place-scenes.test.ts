import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { TIME } from '../../src/data/light.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { idleInput } from '../../src/sim/types.ts';
import { PlaceScenes } from '../../src/ui/placeScenes.ts';
import { standAt } from '../helpers/build.ts';

/** How it goes at the beacon with whoever comes by while they are there, at several hours: whether the scene comes, and whether it ever comes at a bad moment. */

let kept: Record<string, string>;
beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
});
afterEach(() => vi.unstubAllGlobals());

const HOURS = { morning: 60, noon: 200, dusk: TIME.duskStarts + 5, night: TIME.nightStarts + 20 };
/** Comes from some way off, looks at the mast from a few places, and goes on doing so for a minute and a half. */
function visit(seed: number, day: number, hour: number): { sim: Sim; after: number | null; hurt: boolean } {
  kept = {};
  const sim = newGame({ seed, area: 'island' });
  const mast = sim.area.places.find((p) => p.id === 'mast')!;
  sim.state.tick = Math.round(((day - 1) * TIME.day + hour - TIME.start) * TICK_RATE);
  standAt(sim, mast.x + 1, mast.y + 10, -Math.PI / 2);
  const p = sim.state.player;
  Object.assign(p, { pack: [{ item: 'spear', n: 1 }], weapon: 'spear' });
  const rule = new PlaceScenes();
  let [found, came, hurt] = [0, null as number | null, false];
  for (let i = 0; i < 90 * TICK_RATE; i++) {
    // Up to it, and then three seconds of standing for each of walking about.
    const [x, y] = found ? [mast.x + (i % 480 < 240 ? 3 : -4), mast.y + 4] : [mast.x + 1, mast.y + 4];
    const far = Math.hypot(x - p.x, y - p.y);
    const goes = far > 0.6 && (!found || i % 120 < 30);
    const input = { ...idleInput(), move: goes ? { x: (x - p.x) / far, y: (y - p.y) / far } : { x: 0, y: 0 } };
    if (rule.atBeacon(sim, input, false, true)) came = i;
    rule.before(sim);
    sim.step(input);
    rule.after(sim, sim.events);
    if (!found && sim.state.known.found.includes('mast')) found = i;
    if (came !== null && i - came < 6 * TICK_RATE && p.sinceHurt < (i - came) / TICK_RATE) hurt = true;
    if (p.defeated) break;
  }
  return { sim, after: came === null ? null : (came - found) / TICK_RATE, hurt };
}

it('comes to nearly everybody who gets to the beacon and looks at it, and to nobody who is hurt in the seconds after it', () => {
  const out = Object.entries(HOURS).map(([name, hour]) => {
    const all = [1, 2, 3].flatMap((seed) => [2, 4, 6].map((day) => visit(seed, day, hour)));
    const came = all.flatMap((o) => o.after ?? []);
    console.log(`${name}: ${came.length} of ${all.length}, after ${came.map((s) => s.toFixed(1)).join(' ')} s`);
    expect(all.filter((o) => o.hurt), name).toEqual([]);
    return [name, came.length / all.length] as const;
  });
  for (const [name, share] of out) expect(share, name).toBeGreaterThanOrEqual(0.7);
});
