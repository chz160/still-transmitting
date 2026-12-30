import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RAID_SCENE } from '../../src/data/raidScene.ts';
import { TIME } from '../../src/data/light.ts';
import { PLACING } from '../../src/data/structures.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import { idleInput, type Input } from '../../src/sim/types.ts';
import { Placing } from '../../src/ui/placing.ts';
import { mayTell, RaidScene } from '../../src/ui/raidScene.ts';
import { keepTold, readTold } from '../../src/platform/told.ts';
import { evening, untilThen } from '../helpers/night.ts';

/** The rule of when the scene before the first raid comes, one reason at a time. How it goes in whole evenings is in tests/sim/raid-scene.test.ts. */

let kept: Record<string, string>;
beforeEach(() => {
  kept = {};
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
});
afterEach(() => vi.unstubAllGlobals());

/** An evening on which they will come, so many seconds into dusk, and the player alone in the base. */
const base = evening('raid', { value: 92, fires: 1, seed: 5 });
untilThen(base, (s) => s.state.attention.raid !== null);
function dusk(into: number, change: (sim: Sim) => void = () => {}): Sim {
  const sim = new Sim(cloneState(base.state));
  const { state } = sim;
  state.tick += Math.round((TIME.duskStarts + into - dayTime(sim)) * TICK_RATE);
  Object.assign(state, { visits: null, kept: [], animals: [], arrows: [], groups: {} });
  state.player.sinceHurt = 100;
  change(sim);
  return sim;
}
/** Asks for so many seconds, without the game going on. Returns after how many it came. */
function asks(rule: RaidScene, sim: Sim, seconds: number, input: Partial<Input> = {}, building = false, ready = true): number | null {
  for (let i = 1; i <= seconds * TICK_RATE; i++) if (rule.due(sim, { ...idleInput(), ...input }, building, ready)) return i / TICK_RATE;
  return null;
}

describe('the scene before the first raid', () => {
  it('comes to somebody who stands in their base at dusk with free hands, and not again', () => {
    const sim = dusk(10);
    const rule = new RaidScene();
    expect(rule.stands(sim)).toBe('open');
    expect(asks(rule, sim, 5)).toBeCloseTo(RAID_SCENE.hands, 1);
    expect(rule.stands(sim)).toBe('seen');
    expect(asks(rule, sim, 60)).toBeNull();
  });

  const raid = (sim: Sim) => sim.state.attention.raid!;
  const NEVER: Record<string, (sim: Sim) => void> = {
    'no raid is planned': (s) => (s.state.attention.raid = null),
    'it is over': (s) => (raid(s).over = true),
    'they come in a moment': (s) => (raid(s).at = s.state.tick + (RAID_SCENE.before - 1) * TICK_RATE),
    'dusk has only just begun': (s) => (s.state.tick -= 6 * TICK_RATE),
    'it is night already': (s) => { s.state.tick += 45 * TICK_RATE; raid(s).at = s.state.tick + 60 * TICK_RATE; },
    'the player is far from the base': (s) => (s.state.player.x += 45),
    'the player has no base': (s) => (s.state.structures = [], s.base.refresh()),
    'the player is down': (s) => (s.state.player.defeated = true),
    'the player was hurt just now': (s) => (s.state.player.sinceHurt = 5),
    'the player sleeps': (s) => (s.state.player.act = { kind: 'work', verb: 'sleep', t: 0, dur: 5 } as never),
    'one of the Kept watches from afar': (s) => { const p = s.state.player; spawnKept(s, 'watcher', p.x + 25, p.y).mode = 'watch'; },
    'a boar grubs beside the base': (s) => { const p = s.state.player; spawnAnimal(s, 'boar', p.x + 8, p.y); },
  };
  it.each(Object.entries(NEVER))('does not come when %s', (_, change) => {
    const sim = dusk(10, change);
    expect(mayTell(sim)).toBe(false);
    expect(asks(new RaidScene(), sim, 5)).toBeNull();
  });

  it('does come when those who are there cannot do anything', () => {
    const sim = dusk(10, (s) => {
      const p = s.state.player;
      spawnKept(s, 'watcher', p.x + 5, p.y).mode = 'down';
      spawnAnimal(s, 'deer', p.x + 6, p.y);
      spawnAnimal(s, 'boar', p.x + 30, p.y);
    });
    expect(asks(new RaidScene(), sim, 5)).not.toBeNull();
  });

  it.each<[string, Partial<Input>, boolean]>([
    ['the big button is held', { action: true }, false],
    ['the player dodges', { dodge: true }, false],
    ['something is used', { quick: true }, false],
    ['something is asked for', { commands: [{ type: 'next' }] }, false],
    ['a piece is in hand', {}, true],
  ])('does not come while %s, nor in the moment after', (_, input, building) => {
    const sim = dusk(20);
    const rule = new RaidScene();
    expect(asks(rule, sim, 10, input, building)).toBeNull();
    expect(asks(rule, sim, 5)).toBeCloseTo(RAID_SCENE.hands, 1);
  });

  it('does not come while a blueprint makes room for a fight, nor before it has been put away', () => {
    const sim = dusk(20, (s) => { const p = s.state.player; spawnKept(s, 'watcher', p.x + 1.5, p.y).mode = 'charge'; });
    const [rule, placing] = [new RaidScene(), new Placing()];
    const goesOn = (seconds: number): number | null => {
      for (let i = 1; i <= seconds * TICK_RATE; i++) {
        placing.step(sim, { pressed: false, held: false });
        if (rule.due(sim, idleInput(), placing.tool !== null, true)) return i / TICK_RATE;
      }
      return null;
    };
    placing.start(sim, 'campfire');
    expect(placing.waiting).toBe(true);
    expect(goesOn(5)).toBeNull();
    // It goes down, and the outline is not back yet.
    sim.state.kept[0]!.mode = 'down';
    expect(goesOn(PLACING.calm - 0.1)).toBeNull();
    expect(placing.on).toBe(false);
    expect(goesOn(5)).toBeNull();
    expect(placing.on).toBe(true);
    placing.stop();
    expect(goesOn(5)).toBeCloseTo(RAID_SCENE.hands, 1);
  });

  it('starts to count anew when the camera is turned', () => {
    const sim = dusk(20);
    const rule = new RaidScene();
    expect(asks(rule, sim, RAID_SCENE.hands - 0.1)).toBeNull();
    rule.pressed();
    expect(asks(rule, sim, 5)).toBeCloseTo(RAID_SCENE.hands, 1);
  });

  it('waits for a player who walks to stand still, but not for all of dusk', () => {
    const walks = { move: { x: 0.6, y: 0 } };
    expect(asks(new RaidScene(), dusk(8), 5, walks)).toBeNull();
    expect(asks(new RaidScene(), dusk(RAID_SCENE.patience + 1), 5, walks)).not.toBeNull();
  });

  it('starts to count anew when the bag has been open, and waits until it is made', () => {
    const sim = dusk(10);
    const rule = new RaidScene();
    expect(asks(rule, sim, RAID_SCENE.hands - 0.2)).toBeNull();
    rule.begin();
    expect(asks(rule, sim, RAID_SCENE.hands - 0.2)).toBeNull();
    expect(asks(rule, sim, 5, {}, false, false)).toBeNull();
    expect(rule.stands(sim)).toBe('open');
    expect(asks(rule, sim, 1)).not.toBeNull();
  });

  it('is remembered by this phone, for this game only, and leaves alone what the radio keeps there', () => {
    const sim = dusk(10);
    keepTold(sim.state.seed, ['raid']);
    // The words of the radio have one that is called the same.
    expect(new RaidScene().stands(sim)).toBe('open');
    asks(new RaidScene(), sim, 5);
    expect(readTold(sim.state.seed)).toContain('raid');
    const later = new RaidScene();
    expect(later.stands(sim)).toBe('seen');
    expect(asks(later, sim, 30)).toBeNull();
    const other = dusk(10, (s) => (s.state.seed += 1));
    expect(later.stands(other)).toBe('open');
  });

  it('never comes once a raid has been there without it, and says so', () => {
    const sim = dusk(10, (s) => (raid(s).group = 7));
    const rule = new RaidScene();
    expect(asks(rule, sim, 5)).toBeNull();
    expect(rule.stands(sim)).toBe('missed');
    // On another evening, after a reload.
    const next = dusk(10);
    expect(new RaidScene().stands(next)).toBe('missed');
    expect(asks(new RaidScene(), next, 30)).toBeNull();
  });

  it('may still come on another evening if they did not come on this one', () => {
    const rule = new RaidScene();
    asks(rule, dusk(10, (s) => (raid(s).over = true)), 5);
    expect(rule.stands(base)).toBe('open');
    expect(asks(rule, dusk(10), 5)).not.toBeNull();
  });

  it('only looks at the game', () => {
    const sim = dusk(10);
    const was = hashState(sim.state);
    asks(new RaidScene(), sim, 5);
    expect(hashState(sim.state)).toBe(was);
  });
});
