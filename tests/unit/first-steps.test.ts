import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROMPTS, STEPS, TEACHING, type PromptId } from '../../src/data/teaching.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { TIME } from '../../src/data/light.ts';
import { readTold } from '../../src/platform/told.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { hashState } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { Target } from '../../src/sim/systems/context.ts';
import { idleInput, type Input, type SimEvent } from '../../src/sim/types.ts';
import { FirstSteps } from '../../src/ui/firstSteps.ts';
import { Placing } from '../../src/ui/placing.ts';

/** Which prompt is there when. That they lead a new player through all of it is in tests/sim/first-steps.test.ts. */

let kept: Record<string, string>;
beforeEach(() => {
  kept = {};
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
});
afterEach(() => vi.unstubAllGlobals());

const WALK: Partial<Input> = { move: { x: 1, y: 0 } };
const TREE = { verb: 'chop', x: 0, y: 0, node: 1, kind: 'pine' } as unknown as Target;
const WOOD = { verb: 'gather', x: 0, y: 0, node: 2, kind: 'driftwood' } as unknown as Target;
const picked: SimEvent = { type: 'pickup', item: 'wood', n: 2, x: 0, y: 0 };
const felled = { type: 'nodeGone', kind: 'pine', x: 0, y: 0 } as unknown as SimEvent;

/** So many seconds in which the game itself does nothing. Returns every prompt that there was. */
function goes(steps: FirstSteps, sim: Sim, seconds: number, { input = {}, target = null, placing = new Placing(), clear = true }: { input?: Partial<Input>; target?: Target | null; placing?: Placing; clear?: boolean } = {}): (PromptId | null)[] {
  const all: (PromptId | null)[] = [];
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    steps.step(sim, { ...idleInput(), ...input }, target, placing, clear);
    if (steps.prompt !== all.at(-1)) all.push(steps.prompt);
  }
  return all;
}
const walked = (steps: FirstSteps, sim: Sim) => goes(steps, sim, TEACHING.walked + 0.1, { input: WALK });
const fresh = () => newGame({ seed: 3, area: 'island' });

describe('the prompts of the first steps', () => {
  it('leave a moment to find out for oneself, and go as soon as the thing is done', () => {
    const [steps, sim] = [new FirstSteps(), fresh()];
    const before = hashState(sim.state);
    expect(goes(steps, sim, TEACHING.first - 0.1)).toEqual([null]);
    expect(goes(steps, sim, 1)).toEqual([null, 'walk']);
    expect(walked(steps, sim).at(-1)).toBeNull();
    expect(goes(steps, sim, TEACHING.pause + 1)).toEqual([null, 'find']);
    expect(goes(steps, sim, 2, { target: WOOD })).toEqual(['find', 'gather']);
    steps.onEvents([picked]);
    expect(steps.prompt).toBeNull();
    expect(hashState(sim.state)).toBe(before);
  });

  it('never ask for what has been done', () => {
    const [steps, sim] = [new FirstSteps(), fresh()];
    walked(steps, sim);
    steps.onEvents([picked, felled]);
    steps.turned();
    expect(goes(steps, sim, 8, { target: TREE })).toEqual([null, 'wood']);
  });

  it('speak of what is in reach before what comes next', () => {
    const [steps, sim] = [new FirstSteps(), fresh()];
    walked(steps, sim);
    expect(goes(steps, sim, 3, { target: TREE }).at(-1)).toBe('chop');
    steps.onEvents([felled]);
    expect(goes(steps, sim, 5).at(-1)).toBe('find');
  });

  it('do not flicker when something comes into reach for a moment', () => {
    const [steps, sim] = [new FirstSteps(), fresh()];
    walked(steps, sim);
    goes(steps, sim, 5);
    for (let i = 0; i < 6; i++) expect([...goes(steps, sim, 0.3, { target: WOOD }), ...goes(steps, sim, 0.3)]).toEqual(['find', 'find']);
  });

  it('go with the button that they speak of', () => {
    const [steps, sim] = [new FirstSteps(), fresh()];
    walked(steps, sim);
    steps.onEvents([picked, felled, { type: 'crafted', item: 'club', n: 1 } as SimEvent]);
    steps.turned();
    sim.state.player.pack.push({ item: 'wood', n: 9 }, { item: 'stone', n: 9 });
    const placing = new Placing();
    placing.start(sim, 'campfire');
    placing.aim(sim);
    expect(goes(steps, sim, 5, { placing }).at(-1)).toMatch(/^(mark|free)$/);
    expect(goes(steps, sim, 0.05)).toEqual([null]);
    // Whoever puts up something else knows what they want.
    placing.start(sim, 'wall');
    placing.aim(sim);
    expect(goes(steps, sim, 5, { placing })).toEqual([null]);
  });

  it('make room for danger and for what is said only once', () => {
    const [steps, sim] = [new FirstSteps(), fresh()];
    goes(steps, sim, 3);
    expect(steps.prompt).toBe('walk');
    expect(goes(steps, sim, 1, { clear: false })).toEqual([null]);
    expect(goes(steps, sim, 1)).toContain('walk');
  });

  it('step back when nobody minds them, and come again', () => {
    const [steps, sim] = [new FirstSteps(), fresh()];
    goes(steps, sim, 3);
    expect(goes(steps, sim, TEACHING.stays)).toEqual(['walk', null]);
    expect(goes(steps, sim, TEACHING.rests - 3)).toEqual([null]);
    expect(goes(steps, sim, 5)).toEqual([null, 'walk']);
  });

  it('are there after a reload with what is left of them, and not when they were skipped or are turned off', () => {
    const [steps, sim] = [new FirstSteps(), fresh()];
    walked(steps, sim);
    steps.onEvents([picked]);
    sim.state.tick = 100 * TICK_RATE;
    expect(goes(new FirstSteps(), sim, 5)).toEqual([null, 'tree']);
    const off = new FirstSteps();
    off.off = true;
    expect(goes(off, sim, 5)).toEqual([null]);
    steps.skip();
    expect(goes(steps, sim, 5)).toEqual([null]);
    expect(goes(new FirstSteps(), sim, 5)).toEqual([null]);
  });

  it.each<[string, (sim: Sim) => void]>([
    ['the next survivor', (s) => (s.state.player.nth = 2)],
    ['a game that was played on another phone', (s) => (s.state.tick = (TEACHING.fresh + 1) * TICK_RATE)],
    ['the first evening', (s) => (s.state.tick = (TIME.duskStarts - TIME.start + 1) * TICK_RATE)],
    ['a cave', (s) => (s.state.player.area = 'tidewell')],
  ])('are not there for %s', (_, change) => {
    const sim = fresh();
    change(sim);
    expect(goes(new FirstSteps(), sim, 20)).toEqual([null]);
  });

  it('are over once all is done, and each is kept', () => {
    const [steps, sim] = [new FirstSteps(), fresh()];
    walked(steps, sim);
    steps.onEvents([picked, felled, { type: 'crafted', item: 'club', n: 1 } as SimEvent]);
    steps.turned();
    expect(steps.going(sim)).toBe(true);
    sim.state.structures.push({ id: 1, kind: 'campfire', area: 'island', x: 1, y: 1, rot: 0, put: {}, done: true, solid: true, hp: 40 });
    goes(steps, sim, 1);
    expect(steps.going(sim)).toBe(false);
    expect(readTold(3)).toEqual(expect.arrayContaining(STEPS.map((s) => `step ${s}`)));
  });

  it('cover every step, and point only at what there is', () => {
    expect(new Set(Object.values(PROMPTS).map((p) => p.step))).toEqual(new Set(STEPS));
  });
});
