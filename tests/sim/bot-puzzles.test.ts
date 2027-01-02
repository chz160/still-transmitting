import { describe, expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { Signs } from '../../src/audio/signs.ts';
import { gearWrong } from '../../src/bot/keygear.ts';
import { play } from '../../src/bot/play.ts';
import { STEP_IDS, STEPS, type StepId } from '../../src/data/puzzles.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { rightCount } from '../../src/sim/systems/puzzles.ts';
import { rhythmOf, strokesSeen } from '../../src/sim/systems/supper.ts';
import type { SimEvent } from '../../src/sim/types.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { before, outing } from '../helpers/caver.ts';

const ears = () => [new Signs(), new AnimalSigns()];

describe('the bot solves the first puzzle', () => {
  it('with its thumbs alone, and only after it has looked at what it was asked about', () => {
    const answers = new Set<string>();
    for (let seed = 31; seed < 41; seed++) {
      const sim = before('tidewell', seed);
      const all: SimEvent[] = [];
      const { step } = sim;
      const pressed: string[] = [];
      sim.step = (input) => {
        for (const c of input.commands) if (c.type === 'report') pressed.push(c.count.join());
        step.call(sim, input);
        all.push(...sim.events);
      };
      const did: string[] = [];
      const o = outing(sim, 'tidewell', { seed, ears: ears(), log: (line) => void did.push(line) });
      expect(o, `seed ${seed}: ${JSON.stringify(o)}`).toMatchObject({ back: true, taken: false, wrong: null });
      expect(o.gear).toContain('machete');
      // It is told at the first try, because the picture in the journal is right, and never before the question.
      expect(pressed, `seed ${seed}`).toEqual([rightCount(seed, 'tidewell').join()]);
      answers.add(pressed[0]!);
      // Nobody has told it where the panels are. It comes out, sees the cable and walks along it, until it sees them.
      const [out, along, cleans] = ['goes out', 'follows the cable', 'cleans what stands outside'].map((what) => did.findIndex((line) => line.includes(what)));
      expect(out, `seed ${seed}`).toBeGreaterThan(0);
      expect(along, `seed ${seed}`).toBeGreaterThan(out!);
      expect(cleans, `seed ${seed}`).toBeGreaterThan(along!);
      // It did not know beforehand that the lever would not hold.
      expect(all.filter((e) => e.type === 'lever').map((e) => e.type === 'lever' && e.holds), `seed ${seed}`).toEqual([false, true]);
    }
    expect(answers.size).toBeGreaterThan(5);
  }, 120_000);

  /** What is taken again by whoever comes next, because the last one had it on their ring. */
  const AGAIN: Partial<Record<StepId, StepId[]>> = { rootHandle: ['rootHandle'], rootWind: ['rootHandle', 'rootWind'] };
  // Whoever holds the phone keeps what they know, and what was done stays done.
  it.each<StepId>(['tideWipe2', 'tideLever', 'tideAsk', 'rootBurnt', 'rootHandle', 'rootWind', 'rootLever', 'sumpMast', 'sumpWheel', 'sumpFit', 'sumpShut', 'sumpDry'])('also if somebody dies for good right after the step %s', (step) => {
    let killed = false;
    let first: number | null = null;
    const solved: { step: StepId; nth: number }[] = [];
    const r = play({
      seed: 4, days: step.startsWith('sump') ? 26 : step.startsWith('root') ? 16 : 11, ears: ears(),
      each: ({ state, events }) => {
        const { player: p, tick } = state;
        for (const e of events) if (e.type === 'solved') solved.push({ step: e.step, nth: p.nth });
        if (!killed && state.puzzles[STEPS[step].puzzle]?.steps[step] !== undefined) first ??= tick;
        // Not in the seconds after a save that is being compared with this game.
        if (killed || first === null || p.defeated || p.waking || (tick / TICK_RATE) % 150 < 12) return;
        killed = true;
        // They have been taken once already, so this is the end of them.
        p.captured = true;
        p.hp = 0.001;
        p.needs.thirst = 0;
      },
    });
    expect(r.broken).toBeNull();
    expect(killed).toBe(true);
    expect(r.survivors).toBe(2);
    const far = STEPS[step].puzzle === 'sump';
    expect(r.gear).toEqual(expect.arrayContaining(['machete', 'lantern', 'steelPick', ...(far ? ['filterMask' as const] : [])]));
    // Nothing else had to be done twice.
    const all = far ? STEP_IDS : STEP_IDS.filter((s) => STEPS[s].puzzle !== 'sump');
    expect(solved.map((s) => s.step).filter((s) => all.includes(s)).sort()).toEqual([...all, ...(AGAIN[step] ?? [])].sort());
    expect(new Set(solved.filter((s) => all.includes(s.step)).map((s) => s.nth)).size).toBe(2);
  }, 400_000);
});

describe('the bot solves the second puzzle', () => {
  it('back through all its layers, and tells nobody anything that it has not seen', { timeout: 120_000 }, () => {
    const answers = new Set<string>();
    for (let seed = 31; seed < 41; seed++) {
      const sim = before('rootcellar', seed);
      const all: SimEvent[] = [];
      const { step } = sim;
      const pressed: string[] = [];
      sim.step = (input) => {
        for (const c of input.commands) {
          if (c.type !== 'ring') continue;
          expect(strokesSeen(sim), `seed ${seed}`).toEqual(c.rhythm);
          pressed.push(c.rhythm.join());
        }
        step.call(sim, input);
        all.push(...sim.events);
      };
      const o = outing(sim, 'rootcellar', { seed, ears: ears() });
      expect(o, `seed ${seed}: ${JSON.stringify(o)}`).toMatchObject({ back: true, taken: false, wrong: null });
      expect(o.gear).toContain('steelPick');
      expect(pressed, `seed ${seed}`).toEqual([rhythmOf(sim).join()]);
      answers.add(pressed[0]!);
      // It did not know beforehand what the lever would do.
      expect(all.flatMap((e) => (e.type === 'lever' ? [e.burns ? 'burns' : e.holds] : [])), `seed ${seed}`).toEqual(['burns', true]);
      // It has harmed nobody at the table, and did not have to go for him.
      expect(all.filter((e) => e.type === 'through')).toEqual([]);
    }
    expect(answers.size).toBeGreaterThan(5);
  });
});

describe('the bot solves the third puzzle', () => {
  it('without having to be told where the wheel goes, and with the mast down no more often than it takes', { timeout: 240_000 }, () => {
    for (let seed = 31; seed < 41; seed++) {
      const sim = before('sump', seed);
      const all: SimEvent[] = [];
      const { step } = sim;
      sim.step = (input) => {
        step.call(sim, input);
        all.push(...sim.events);
      };
      const did: string[] = [];
      const done = () => sim.state.player.pack.some((o) => o.item === 'filterMask');
      const o = outing(sim, 'sump', { seed, ears: ears(), limit: 900, until: done, log: (line) => void did.push(line) });
      expect(o, `seed ${seed}: ${JSON.stringify(o)}`).toMatchObject({ back: true, taken: false, wrong: null });
      expect(o.gear).toContain('filterMask');
      const at = ['unwinds the wire', 'takes the wheel', 'goes out', 'looks for what was in the drawing', 'turns the wheel', 'tells the screen', 'takes what is in the safe'].map((what) => did.findIndex((line) => line.includes(what)));
      expect(at, `seed ${seed}`).toEqual([...at].sort((a, b) => a - b));
      expect(at[0], `seed ${seed}`).toBeGreaterThan(0);
      // Nobody ever has more on the board than it carries, and nobody is asked twice.
      expect(all.filter((e) => e.type === 'wrong' || (e.type === 'board' && e.did === 'drops'))).toEqual([]);
      expect(all.filter((e) => e.type === 'board' && e.lever === 'mast' && e.did === 'down').length, `seed ${seed}`).toBeLessThanOrEqual(2);
    }
  });
});

describe('the check of what it takes to finish', () => {
  it('sees when a station is gone, or out of reach, that is still needed, and only then', () => {
    const sim = before('tidewell', 5);
    expect(gearWrong(sim)).toBeNull();
    const without = (area: 'island' | 'tidewell', id: string): string | null => {
      const { stations } = getArea(area);
      const i = stations.findIndex((s) => s.id === id);
      const [gone] = stations.splice(i, 1);
      try {
        return gearWrong(sim);
      } finally {
        stations.splice(i, 0, gone!);
      }
    };
    expect(without('island', 'tidePanel2')).toMatch(/tideWipe2/);
    expect(without('tidewell', 'tideBox')).toMatch(/tideLever/);
    expect(without('tidewell', 'tideScreen')).toMatch(/tideAsk|tideCount/);
    expect(without('tidewell', 'cellButton')).toBeNull();
    expect(gearWrong(sim)).toBeNull();
    sim.state.puzzles.tidewell = { steps: { tideWipe1: 1, tideWipe2: 1, tideWipe3: 1 }, seen: [], idle: 0, day: 0, noted: 0, open: false, by: null };
    expect(without('island', 'tidePanel2')).toBeNull();
    expect(without('tidewell', 'tideBox')).toMatch(/tideLever/);
    sim.state.puzzles.tidewell.open = true;
    expect(without('tidewell', 'tideBox')).toBeNull();
  });
  it('knows the way back through the parts as well', () => {
    const sim = before('tidewell', 5);
    expect(gearWrong(sim)).toBeNull();
    const without = (area: 'island' | 'rootcellar', id: string): string | null => {
      const { stations } = getArea(area);
      const i = stations.findIndex((s) => s.id === id);
      const [gone] = stations.splice(i, 1);
      try {
        return gearWrong(sim);
      } finally {
        stations.splice(i, 0, gone!);
      }
    };
    expect(without('island', 'towerWinch')).toMatch(/rootWind/);
    expect(without('rootcellar', 'rootHook')).toMatch(/rootHandle/);
    expect(without('rootcellar', 'rootBox')).toMatch(/rootBurnt|rootFit|rootLever/);
    expect(without('rootcellar', 'rootTable')).toMatch(/rootBell/);
    expect(without('rootcellar', 'rootDesk')).toBeNull();
    // Once it is fitted nobody needs what it took to get it.
    Object.assign(sim.state.puzzles, { rootcellar: { steps: { rootBurnt: 1, rootHandle: 1, rootWind: 1, rootFit: 1 }, seen: [], idle: 0, day: 0, noted: 0, open: false, by: null } });
    sim.state.parts = { handle: 'held', breaker: 'fitted' };
    expect(without('island', 'towerWinch')).toBeNull();
    expect(without('rootcellar', 'rootBox')).toMatch(/rootLever/);
  });
  it('knows the pages on which something is done, and that a wheel which leans where it is wanted is not fetched again', () => {
    const sim = before('tidewell', 5);
    expect(gearWrong(sim)).toBeNull();
    const without = (area: 'island' | 'sump', id: string): string | null => {
      const { stations } = getArea(area);
      const i = stations.findIndex((s) => s.id === id);
      const [gone] = stations.splice(i, 1);
      try {
        return gearWrong(sim);
      } finally {
        stations.splice(i, 0, gone!);
      }
    };
    expect(without('sump', 'sumpBoard')).toMatch(/sumpPump|sumpWire|sumpMast/);
    expect(without('sump', 'sumpWheel')).toMatch(/sumpWheel/);
    expect(without('island', 'sumpSluice')).toMatch(/sumpShut|sumpFit/);
    expect(without('sump', 'sumpScreen')).toMatch(/sumpShift/);
    expect(without('sump', 'sumpGlow')).toBeNull();
    expect(without('sump', 'sumpDesk')).toBeNull();
    sim.state.puzzles.sump = { steps: { sumpPump: 1, sumpWire: 1, sumpMast: 1, sumpHalf: 1, sumpWheel: 1 }, seen: [], idle: 0, day: 0, noted: 0, open: false, by: null };
    expect(without('sump', 'sumpWheel')).toBeNull();
    expect(without('island', 'sumpSluice')).toMatch(/sumpShut|sumpFit/);
  });
});
