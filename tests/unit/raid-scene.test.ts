import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RAID_SCENE } from '../../src/data/raidScene.ts';
import { TIME } from '../../src/data/light.ts';
import { PLACING } from '../../src/data/structures.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { noDeeds } from '../../src/sim/person.ts';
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
function asks(rule: RaidScene, sim: Sim, seconds: number, input: Partial<Input> = {}, busy = false, ready = true): number | null {
  for (let i = 1; i <= seconds * TICK_RATE; i++) if (rule.due(sim, { ...idleInput(), ...input }, busy, ready)) return i / TICK_RATE;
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
    'the player is locked up': (s) => (s.state.player.held = true),
    'the player has just woken in the cell': (s) => (s.state.player.waking = 'kept'),
    'an arrow flies': (s) => { const p = s.state.player; s.state.arrows.push({ area: p.area, x: p.x + 9, y: p.y } as never); },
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
    ['a thumb lies on a button that does nothing by being held', {}, true],
    ['the player dodges', { dodge: true }, false],
    ['something is used', { quick: true }, false],
    ['something is asked for', { commands: [{ type: 'next' }] }, false],
  ])('does not come while %s, nor in the moment after', (_, input, busy) => {
    const sim = dusk(20);
    const rule = new RaidScene();
    expect(asks(rule, sim, 10, input, busy)).toBeNull();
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

  it('starts to count anew when any button is pressed for a moment', () => {
    const sim = dusk(20);
    const rule = new RaidScene();
    expect(asks(rule, sim, RAID_SCENE.hands - 0.1)).toBeNull();
    expect(asks(rule, sim, 1 / TICK_RATE, {}, true)).toBeNull();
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
    const sim = dusk(10, (s) => (raid(s).group = 7, s.state.player.deeds.raided = true));
    keepTold(sim.state.seed, ['raid']);
    const rule = new RaidScene();
    expect(asks(rule, sim, 5)).toBeNull();
    expect(rule.stands(sim)).toBe('missed');
    // On another evening, after a reload. They were taken alive in that raid, so the game itself has forgotten it.
    const next = dusk(10);
    expect(new RaidScene().stands(next)).toBe('missed');
    expect(asks(new RaidScene(), next, 30)).toBeNull();
  });

  const DEEDS: Record<string, (sim: Sim) => void> = {
    'the survivor has lived through one': (s) => (s.state.player.deeds.raids = 1),
    'the survivor is in the middle of one': (s) => (s.state.player.deeds.raided = true),
    'one who is dead had lived through one': (s) => s.state.fallen.push({ deeds: { ...noDeeds(0), raids: 2 } } as never),
    'one who is dead fell in one': (s) => s.state.fallen.push({ deeds: { ...noDeeds(0), raided: true } } as never),
  };
  it.each(Object.entries(DEEDS))('never comes on a phone that has not seen the first raid if the game knows of it: %s', (_, change) => {
    const sim = dusk(10, change);
    const rule = new RaidScene();
    expect(mayTell(sim)).toBe(true);
    expect(rule.stands(sim)).toBe('missed');
    expect(asks(rule, sim, 30)).toBeNull();
  });

  it('is still the one that was seen after the raid that it told of', () => {
    const sim = dusk(10);
    asks(new RaidScene(), sim, 5);
    sim.state.player.deeds.raids = 1;
    expect(new RaidScene().stands(sim)).toBe('seen');
  });

  it('may still come to a later survivor if nobody before them met a raid', () => {
    const sim = dusk(10, (s) => s.state.fallen.push({ deeds: noDeeds(0) } as never));
    expect(asks(new RaidScene(), sim, 5)).not.toBeNull();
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
