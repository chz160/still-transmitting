import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROMPTS, STEPS, type PromptId } from '../../src/data/teaching.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { readTold } from '../../src/platform/told.ts';
import { count } from '../../src/sim/pack.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { recipeList } from '../../src/sim/systems/crafting.ts';
import { idleInput, type Input } from '../../src/sim/types.ts';
import { FirstSteps } from '../../src/ui/firstSteps.ts';
import { Placing } from '../../src/ui/placing.ts';
import { firstChoice, inOrder } from '../../src/ui/recipes.ts';
import { intentOf, stepsTo } from '../helpers/pupil.ts';

/** The first run of somebody who knows nothing and goes by the prompts alone, on the island as players get it, through the same `Input` as a thumb. */

let kept: Record<string, string>;
beforeEach(() => {
  kept = {};
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
});
afterEach(() => vi.unstubAllGlobals());

/** Seconds that somebody takes to read a prompt before they do what it says, and that they spend in the bag, where the game stands still. */
const READS = 1;

interface Run {
  sim: Sim;
  /** Seconds of the game until the last prompt was done, or null. */
  done: number | null;
  shown: { id: PromptId; at: number }[];
  log: string[];
}

/** `deaf` if they never look at the prompts. Then they stand on the shore. */
function firstRun(seed: number, { limit = 180, deaf = false } = {}): Run {
  const sim = newGame({ seed, area: 'island' });
  const steps = new FirstSteps();
  const placing = new Placing();
  const out: Run = { sim, done: null, shown: [], log: [] };
  let read: PromptId | null = null;
  let since = 0;
  for (let i = 0; i < limit * TICK_RATE; i++) {
    const { prompt } = steps;
    if (prompt !== read) {
      if (prompt) out.shown.push({ id: prompt, at: i / TICK_RATE });
      [read, since] = [prompt, i];
    }
    const input: Input = { ...idleInput(), move: { x: 0, y: 0 } };
    let thumb = { pressed: false, held: false };
    const command = placing.step(sim, thumb);
    if (prompt && !deaf && i - since >= READS * TICK_RATE) {
      const what = intentOf(PROMPTS[prompt].text, (item) => count(sim.state.player.pack, item));
      const target = pickTarget(sim);
      if (what.do === 'wander') input.move = { x: 0.6, y: -0.6 };
      if (what.do === 'hold') input.action = true;
      if (what.do === 'fetch') {
        if (what.take && target?.verb === 'gather' && what.kinds.includes(target.kind)) input.action = true;
        else input.move = stepsTo(sim, what.kinds) ?? { x: 0, y: 0 };
      }
      if (what.do === 'back') input.move = stepsTo(sim, 'outline') ?? { x: 0, y: 0 };
      if (what.do === 'turn') steps.turned();
      if (what.do === 'mark') {
        thumb = { pressed: true, held: true };
        const mark = placing.step(sim, thumb);
        if (mark) input.commands = [mark];
      }
      if (what.do === 'bag') {
        // What has a ring in the bag is what they press there.
        expect(steps.inBag(sim)).toBe(what.tab);
        if (what.tab === 'build') placing.start(sim, 'campfire');
        else {
          const all = recipeList(sim);
          const first = all.find((r) => r.id === inOrder(all)[0])!;
          expect(firstChoice(first)).toBe(true);
          steps.onEvents(applyNow(sim, [{ type: 'craft', recipe: first.id }]));
        }
        steps.begin();
      }
    }
    if (command) input.commands = [...input.commands, command];
    sim.step(input);
    placing.onEvents(sim.events);
    placing.aim(sim);
    steps.onEvents(sim.events);
    steps.step(sim, input, pickTarget(sim), placing, true);
    if (!steps.going(sim)) {
      out.done = (i + 1) / TICK_RATE;
      break;
    }
  }
  return out;
}

describe('a first run by the prompts alone', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('gets through all of it within two minutes on seed %i', (seed) => {
    const run = firstRun(seed);
    const { sim, done, shown } = run;
    const how = shown.map((s) => `${s.at.toFixed(0)} ${s.id}`).join(', ');
    if (process.env.SAY) console.log(seed, done, how);
    expect(done, how).not.toBeNull();
    expect(done, how).toBeLessThan(120);
    // Really done, and not only said to be.
    expect(sim.state.structures.some((s) => s.kind === 'campfire' && s.done && (s.burns ?? 0) > sim.state.tick)).toBe(true);
    expect(sim.lamps.some((l) => l.kind === 'campfire')).toBe(true);
    expect(readTold(seed)).toEqual(expect.arrayContaining(STEPS.map((s) => `step ${s}`)));
  });

  it('gets nowhere for somebody who does not mind them, and nothing is ever done for them', () => {
    const run = firstRun(3, { limit: 120, deaf: true });
    expect(run.done).toBeNull();
    expect(new Set(run.shown.map((s) => s.id))).toEqual(new Set(['walk']));
    expect(run.sim.state.player.pack).toEqual([]);
  });
});
