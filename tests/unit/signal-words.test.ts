import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SIGNAL, SIGNAL_TOLD } from '../../src/data/signal.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { readTold } from '../../src/platform/told.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { findOf } from '../../src/sim/systems/signal.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import type { SimEvent } from '../../src/sim/types.ts';
import { SignalWords } from '../../src/ui/signalWords.ts';

let kept: Record<string, string>;
beforeEach(() => {
  kept = {};
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
});
afterEach(() => vi.unstubAllGlobals());

const game = (seed = 3): Sim => newGame({ seed, area: 'island', peaceful: true });
const seconds = (sim: Sim, s: number) => void (sim.state.tick += s * TICK_RATE);
/** The signal comes from `far` metres to the east, and is heard after as long as it takes. Whether it is explained. */
function hears(w: SignalWords, sim: Sim, { far = 60, free = true as boolean | ((again: boolean) => boolean) } = {}): boolean {
  seconds(sim, SIGNAL.every.day);
  const { x, y } = sim.state.player;
  const [e] = w.tell(sim, [{ type: 'signal', x: x + far, y, first: false }], typeof free === 'function' ? free : () => free);
  return e!.type === 'signal' && e!.first;
}
const often = (w: SignalWords, sim: Sim, times: number) => Array.from({ length: times }, () => hears(w, sim));
/** They go `by` metres to the east, and it takes them `s` seconds. */
function goes(w: SignalWords, sim: Sim, by: number, s = 20): void {
  sim.state.player.x += by;
  seconds(sim, s);
  w.tell(sim, [], () => true);
}
const next = (sim: Sim) => void sim.state.player.nth++;
const THERE = 60 - SIGNAL.near.land + 1;

describe('the words about the signal', () => {
  it('come with the first signals of a survivor who does not follow them, and then no more', () => {
    expect(SIGNAL_TOLD.times).toBeGreaterThan(1);
    const w = new SignalWords();
    expect(often(w, game(), SIGNAL_TOLD.times + 3)).toEqual([...Array(SIGNAL_TOLD.times).fill(true), false, false, false]);
  });

  it('do not come again to whoever has followed it', () => {
    const w = new SignalWords();
    const sim = game();
    expect(hears(w, sim)).toBe(true);
    goes(w, sim, THERE);
    expect(often(w, sim, 4)).toEqual([false, false, false, false]);
  });

  it('come once to every new survivor also if one before has followed it, and as often as to the first if none has', () => {
    for (const followed of [true, false]) {
      const w = new SignalWords();
      const sim = game(followed ? 3 : 4);
      hears(w, sim);
      if (followed) goes(w, sim, THERE);
      for (let i = 0; i < 2; i++) {
        next(sim);
        expect(often(w, sim, 4), `followed: ${followed}`).toEqual(followed ? [true, false, false, false] : [true, true, true, false]);
      }
    }
  });

  it('take it for followed only if they got there, from far enough, in time, and themselves', () => {
    const cases: [string, (w: SignalWords, sim: Sim) => void, boolean][] = [
      ['got there', (w, sim) => (hears(w, sim), goes(w, sim, THERE)), true],
      ['only came nearer', (w, sim) => (hears(w, sim), goes(w, sim, THERE - 2)), false],
      ['went the other way', (w, sim) => (hears(w, sim), goes(w, sim, -THERE)), false],
      ['got there much later', (w, sim) => (hears(w, sim), goes(w, sim, THERE, SIGNAL_TOLD.within + 1)), false],
      ['was nearly there', (w, sim) => (hears(w, sim, { far: SIGNAL_TOLD.from - 1 }), goes(w, sim, SIGNAL_TOLD.from - 2)), false],
      ['died, and the next one landed there', (w, sim) => (hears(w, sim), next(sim), goes(w, sim, THERE)), false],
      ['loaded an older save that lies there', (w, sim) => (hears(w, sim), w.begin(), goes(w, sim, THERE)), false],
      ['never saw the words, but went there', (w, sim) => (hears(w, sim, { free: false }), goes(w, sim, THERE)), true],
    ];
    for (const [what, act, followed] of cases) {
      kept = {};
      const w = new SignalWords();
      const sim = game();
      act(w, sim);
      expect(readTold(sim.state.seed).includes('signal followed'), what).toBe(followed);
    }
  });

  it('wait for a later signal if there is no room for them, without being used up, and only the first ones of a survivor ask for less', () => {
    const w = new SignalWords();
    const sim = game();
    expect(hears(w, sim, { free: false })).toBe(false);
    const first = (again: boolean) => !again;
    expect([hears(w, sim, { free: first }), hears(w, sim, { free: first }), hears(w, sim)]).toEqual([true, false, true]);
    next(sim);
    expect(hears(w, sim, { free: first })).toBe(true);
  });

  it('do not come in a cave, where nobody can walk straight after it', () => {
    const w = new SignalWords();
    const sim = game();
    goThrough(sim, 'tidewell');
    expect(often(w, sim, 3)).toEqual([false, false, false]);
    goThrough(sim, 'tidewell');
    expect(hears(w, sim)).toBe(true);
  });

  it('come once to a survivor without the tips', () => {
    const w = new SignalWords();
    const sim = game();
    w.off = true;
    expect(often(w, sim, 3)).toEqual([true, false, false]);
    next(sim);
    expect(often(w, sim, 3)).toEqual([true, false, false]);
  });

  it('are counted on after a reload, and begin anew in a new game', () => {
    const sim = game();
    expect(hears(new SignalWords(), sim)).toBe(true);
    expect(often(new SignalWords(), sim, 3)).toEqual([true, true, false]);
    expect(often(new SignalWords(), game(4), 1)).toEqual([true]);
  });

  it('come also in a game from before, in which it was explained in the old words, and leave the save as it was', () => {
    const sim = game();
    sim.state.story.heard = true;
    const was = JSON.stringify(sim.state.story);
    expect(hears(new SignalWords(), sim)).toBe(true);
    expect(JSON.stringify(sim.state.story)).toBe(was);
  });

  it('leave everything else that happened as it is', () => {
    const w = new SignalWords();
    const events: SimEvent[] = [{ type: 'crack', x: 0, y: 0 }, { type: 'signal', x: 0, y: 0, first: true }];
    const [crack, signal] = w.tell(game(), events, () => false);
    expect(crack).toBe(events[0]);
    // The simulation only knows that nobody has heard it before.
    expect(signal).toEqual({ ...events[1], first: false });
  });

  it('say what the player is here for now', () => {
    const sim = game();
    expect(findOf(sim)).toBe('Find Vale.');
    sim.state.finale.met = ['vale'];
    expect(findOf(sim)).toBe('Get to Vale.');
    sim.state.finale.seeks = true;
    expect(findOf(sim)).toBe('Fetch the modulator for the beacon.');
  });
});
