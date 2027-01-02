import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BY_NIGHT } from '../../src/data/attention.ts';
import { DIFFICULTIES, SUGGESTED, type Difficulty } from '../../src/data/difficulty.ts';
import { TIME } from '../../src/data/light.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { hashState, migrate, openSave, SAVE_VERSION, seal } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { stepIslandVisits } from '../../src/sim/systems/islandVisits.ts';
import { incoming } from '../../src/sim/systems/foes.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { idleInput, type Command, type GameState, type Input } from '../../src/sim/types.ts';
import { Senses } from '../../src/bot/view.ts';
import { scriptedInputs } from '../helpers/inputs.ts';
import { die, next, reload } from '../helpers/ruins.ts';

/** How hard the game is, as far as the simulation knows (#231). What is shown of it is in `tests/unit/difficulty.test.ts`. */

const set = (sim: Sim, to: unknown) => applyNow(sim, [{ type: 'difficulty', to } as Command]);

describe('the difficulty', () => {
  it('is Normal in a new game until somebody says otherwise, and comes along in a save', () => {
    expect(newGame({ seed: 1 }).state.difficulty).toBe(SUGGESTED);
    for (const difficulty of DIFFICULTIES) expect(reload(newGame({ seed: 1, difficulty })).state.difficulty).toBe(difficulty);
  });

  it('is Easy in every game from before there was one, and nothing else of it changes', () => {
    for (const file of ['v20.json', 'v20.island.json', 'v9.island.json', 'v1.json']) {
      const old = JSON.parse(readFileSync(`tests/fixtures/saves/${file}`, 'utf8')) as GameState;
      const open = openSave(seal(old, 1, 'a', 'b'), 'b');
      expect('state' in open && open.state.difficulty, file).toBe('easy');
      if (!file.startsWith('v20') || !('state' in open)) continue;
      // What the puzzle of the Sump (#207) has added since is looked at in sump-saves.test.ts.
      const { sump, puzzles } = open.state;
      expect(open.state).toEqual({ ...old, v: SAVE_VERSION, difficulty: 'easy', sump, puzzles: { ...old.puzzles, ...(puzzles.sump && { sump: puzzles.sump }) } });
    }
    const now = newGame({ seed: 1, difficulty: 'hard' }).state;
    const same = JSON.parse(JSON.stringify(now)) as GameState;
    migrate(same as never);
    expect(same.difficulty).toBe('hard');
  });

  it('has to be one that there is, or the save is not opened', () => {
    for (const bad of ['brutal', '', null, 2]) {
      const { state } = newGame({ seed: 1 });
      (state as { difficulty: unknown }).difficulty = bad;
      expect(openSave(seal(state, 1, 'a', 'b'), 'b'), String(bad)).toHaveProperty('problem');
    }
  });

  it('changes at once by a command, whatever has become of the player, and only to one that there is', () => {
    const sim = newGame({ seed: 1 });
    set(sim, 'hard');
    expect(sim.state.difficulty).toBe('hard');
    for (const bad of ['brutal', undefined, null, 'constructor', 1]) set(sim, bad);
    expect(sim.state.difficulty).toBe('hard');
    defeat(sim, 'kept');
    set(sim, 'easy');
    expect(sim.state.difficulty).toBe('easy');
    die(sim);
    set(sim, 'normal');
    expect(sim.state.difficulty).toBe('normal');
  });

  it('belongs to the world: whoever comes ashore next has the same', () => {
    const sim = newGame({ seed: 5, area: 'island', difficulty: 'hard' });
    die(sim);
    next(sim);
    expect([sim.state.player.nth, sim.state.difficulty]).toEqual([2, 'hard']);
  });

  it('is the same again when the same inputs are, with a change on the way, and only the word differs between Normal and Hard', () => {
    const go = (from: Difficulty, to: Difficulty) => {
      const sim = newGame({ seed: 7, area: 'island', difficulty: from });
      sim.state.tick = 330 * TICK_RATE;
      const input = scriptedInputs(7);
      for (let i = 0; i < 3000; i++) {
        const o: Input = input();
        sim.step(i === 900 ? { ...o, commands: [...o.commands, { type: 'difficulty', to }] } : o);
      }
      return sim.state;
    };
    expect(hashState(go('easy', 'hard'))).toBe(hashState(go('easy', 'hard')));
    expect({ ...go('normal', 'normal'), difficulty: 0 }).toEqual({ ...go('hard', 'hard'), difficulty: 0 });
  });
});

describe('who comes', () => {
  /** How many parties come after dark at a stage, over many worlds and evenings. */
  const evenings = (difficulty: Difficulty, stage: 'watch' | 'scout' | 'probe', worlds = 40) => {
    let came = 0;
    for (let seed = 1; seed <= worlds; seed++) {
      const sim = newGame({ seed, area: 'island', peaceful: true, difficulty });
      const { state } = sim;
      for (let day = 0; day < 3; day++) for (const { at } of BY_NIGHT[stage]) {
        Object.assign(state, { kept: [], groups: {}, tick: (day * TIME.day + at - TIME.start) * TICK_RATE });
        Object.assign(state.attention, { stage, raid: null });
        state.visits = { lull: 0, gaveUp: null };
        stepIslandVisits(sim);
        if (state.kept.length) came++;
      }
    }
    return came;
  };

  it('stays away on some evenings on Easy, but never those who try the walls', () => {
    for (const stage of ['watch', 'scout'] as const) {
      const [easy, normal, hard] = DIFFICULTIES.map((d) => evenings(d, stage));
      expect(hard, stage).toBe(normal);
      expect(easy! / normal!, stage).toBeGreaterThan(0.55);
      expect(easy! / normal!, stage).toBeLessThan(0.85);
    }
    expect(evenings('easy', 'probe')).toBe(evenings('normal', 'probe'));
  });
});

describe('what the bot knows', () => {
  /** A Kept so far away behind the dark, heard once. */
  const ear = (difficulty: Difficulty, dx: number, dy: number, type: 'keptCharge' | 'windup') => {
    const sim = newGame({ seed: 1, peaceful: true, difficulty });
    const { x, y } = sim.state.player;
    const k = spawnKept(sim, 'watcher', x + dx, y + dy);
    sim.events = [{ type, id: k.id, x: k.x, y: k.y } as never];
    return { at: new Senses([]).look(sim).heard.at(-1)!, k, me: { x, y } };
  };

  it('is only what its difficulty shows: where a sound comes from is exact with a mark, and about right by ear', () => {
    const easy = ear('easy', 7.3, 2.1, 'keptCharge');
    expect([easy.at.rough, easy.at.x, easy.at.y]).toEqual([false, easy.k.x, easy.k.y]);
    for (const d of ['normal', 'hard'] as const) {
      const { at, k, me } = ear(d, 7.3, 2.1, 'keptCharge');
      expect(at.rough, d).toBe(true);
      expect(Math.hypot(at.x - k.x, at.y - k.y), d).toBeGreaterThan(0.3);
      const off = Math.atan2(at.y - me.y, at.x - me.x) - Math.atan2(k.y - me.y, k.x - me.x);
      expect(Math.abs(off), d).toBeLessThanOrEqual(Math.PI / 8 + 1e-9);
    }
  });

  it('has a lit button except on Hard', () => {
    const lit = DIFFICULTIES.map((difficulty) => {
      const sim = newGame({ seed: 1, peaceful: true, difficulty });
      const { x, y } = sim.state.player;
      Object.assign(spawnKept(sim, 'hollow', x, y - 1.2), { mode: 'strike', t: 0.1, until: 1, facing: Math.PI / 2, ring: 1 });
      sim.step(idleInput());
      expect(incoming(sim, true), difficulty).not.toBeNull();
      const v = new Senses([]).look(sim);
      expect(v.kept[0]!.doing, difficulty).toBe('strike');
      return [v.lit, v.warned];
    });
    expect(lit).toEqual([[true, true], [true, true], [false, false]]);
  });
});
