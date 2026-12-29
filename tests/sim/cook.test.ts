import { describe, expect, it } from 'vitest';
import type { ItemId } from '../../src/data/items.ts';
import { FIRE } from '../../src/data/structures.ts';
import { TARGET } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add, count } from '../../src/sim/pack.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { cookFirst, craft, fireNear } from '../../src/sim/systems/crafting.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { burning, hurtStructure } from '../../src/sim/systems/structures.ts';
import type { SimEvent, Structure } from '../../src/sim/types.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';
import { run } from '../helpers/inputs.ts';

const { x: X, y: Y } = FIELD;
const TICK = 1 / 30;

/** Beside a fire that burns for so many seconds, with this in the bag. */
function atFire(burns: number, pack: Partial<Record<ItemId, number>>): { sim: Sim; fire: Structure } {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  standAt(sim, X - 0.5, Y + 0.5);
  const fire = raise(sim, 'campfire', X, Y);
  burn(sim, fire, burns);
  for (const [item, n] of Object.entries(pack) as [ItemId, number][]) add(sim.state.player.pack, 14, item, n);
  run(sim, TICK);
  return { sim, fire };
}
function burn(sim: Sim, fire: Structure, seconds: number): void {
  fire.burns = sim.state.tick + Math.round(seconds * 30);
  sim.base.refresh();
}
const verb = (sim: Sim) => pickTarget(sim)?.verb ?? null;
const have = (sim: Sim, item: ItemId) => count(sim.state.player.pack, item);
/** Keeps the thumb where it is for a while, and gives back all that happened. */
function hold(sim: Sim, seconds: number, action = true): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    run(sim, TICK, { action });
    all.push(...sim.events);
  }
  return all;
}
const tap = (sim: Sim) => [...hold(sim, TICK), ...hold(sim, 0.5, false)];
const opened = (all: SimEvent[]) => all.filter((e) => e.type === 'openCook');
const GOOD = FIRE.low + 60;

describe('the button at a fire', () => {
  it('offers to cook what can be made there now, and opens the page once for it, at once', () => {
    for (const [pack, recipe] of [[{ rawMeat: 1 }, 'cookedMeat'], [{ dirtyWater: 1 }, 'cleanWater'], [{ cleanWater: 1, herbs: 2 }, 'herbTea']] as const) {
      const { sim, fire } = atFire(GOOD, pack);
      expect(pickTarget(sim)).toMatchObject({ verb: 'cook', piece: fire });
      expect(pickTarget(sim)!.obstacle).toBeUndefined();
      const before = structuredClone(sim.state.player.pack);
      run(sim, TICK, { action: true });
      expect(sim.events).toContainEqual({ type: 'openCook', id: fire.id, recipe });
      // A thumb that stays there opens it no second time and does nothing else.
      expect(opened(hold(sim, 2))).toEqual([]);
      expect(sim.state.player.pack).toEqual(before);
      // Closing the page gives the same button back, and the next press opens it again.
      run(sim, TICK);
      expect(verb(sim)).toBe('cook');
      expect(opened(tap(sim))).toHaveLength(1);
    }
  });

  it('says nothing of cooking without something for it, away from the fire, or when it is out', () => {
    expect(verb(atFire(GOOD, {}).sim)).toBeNull();
    expect(verb(atFire(GOOD, { herbs: 5, berries: 5 }).sim)).toBeNull();
    const { sim, fire } = atFire(GOOD, { rawMeat: 2 });
    burn(sim, fire, 0);
    // Raw meat does not light it. What is missing is the wood.
    expect(pickTarget(sim)).toMatchObject({ verb: 'feed', obstacle: 'noMaterial' });
    // Nor does another one that burns near by make this one good for cooking.
    const other = raise(sim, 'campfire', X, Y + 2);
    burn(sim, other, GOOD);
    expect(cookFirst(sim)).toBe('cookedMeat');
    expect(pickTarget(sim)).toMatchObject({ verb: 'feed', piece: fire });
    sim.state.structures = [fire];
    burn(sim, fire, GOOD);
    standAt(sim, X - 2.2, Y + 0.5);
    expect(verb(sim)).toBeNull();
  });

  it('asks for wood first while the fire is low, and for wood alone when there is nothing to cook', () => {
    const { sim, fire } = atFire(FIRE.low - 5, { rawMeat: 2, wood: 9 });
    expect(verb(sim)).toBe('feed');
    expect(opened(tap(sim))).toEqual([]);
    expect([have(sim, 'wood'), verb(sim)]).toEqual([8, 'cook']);
    // No wood is no reason not to cook while it burns.
    burn(sim, fire, 20);
    sim.state.player.pack = [{ item: 'rawMeat', n: 2 }];
    expect(verb(sim)).toBe('cook');
    sim.state.player.pack = [{ item: 'wood', n: 5 }];
    burn(sim, fire, GOOD);
    expect(verb(sim)).toBe('feed');
  });

  it('goes on with the wood under a thumb that has begun with it, and never slides over to cooking', () => {
    const { sim, fire } = atFire(FIRE.low - 5, { rawMeat: 2, wood: 9 });
    expect(opened(hold(sim, 6))).toEqual([]);
    expect(have(sim, 'wood')).toBe(5);
    expect((fire.burns! - sim.state.tick) / 30).toBeGreaterThan(FIRE.burns * (FIRE.holds - 1));
    expect(verb(sim)).toBeNull();
    run(sim, TICK);
    expect(verb(sim)).toBe('cook');
  });

  it('takes wood by a command as well, from beside it and up to what it holds', () => {
    const { sim, fire } = atFire(GOOD, { rawMeat: 2, wood: 9 });
    const left = () => Math.round((fire.burns! - sim.state.tick) / 30);
    const events = applyNow(sim, [{ type: 'feed', id: fire.id }]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'worked', verb: 'feed', id: fire.id }));
    expect([have(sim, 'wood'), left()]).toEqual([8, GOOD + FIRE.burns]);
    for (let i = 0; i < 9; i++) applyNow(sim, [{ type: 'feed', id: fire.id }]);
    expect(left()).toBeLessThanOrEqual(FIRE.burns * FIRE.holds);
    const wood = have(sim, 'wood');
    expect(wood).toBeGreaterThan(5);
    burn(sim, fire, 0);
    applyNow(sim, [{ type: 'feed', id: 12345 }]);
    standAt(sim, X - 8, Y + 0.5);
    applyNow(sim, [{ type: 'feed', id: fire.id }]);
    expect([have(sim, 'wood'), burning(sim, fire)]).toEqual([wood, false]);
    // It lights one that is out.
    standAt(sim, X - 0.5, Y + 0.5);
    applyNow(sim, [{ type: 'feed', id: fire.id }]);
    expect([have(sim, 'wood'), burning(sim, fire)]).toEqual([wood - 1, true]);
  });

  it('leaves loose things, plants, boxes and a repair where they were', () => {
    const { sim, fire } = atFire(GOOD, { rawMeat: 2, wood: 9, stone: 9 });
    const p = sim.state.player;
    sim.state.drops.push({ id: 90, area: 'test', x: p.x, y: p.y + 1.2, item: 'leaves', n: 1, delay: 0 });
    expect(verb(sim)).toBe('pickup');
    sim.state.drops = [];
    const box = raise(sim, 'storage', X - 1, Y + 1);
    expect(pickTarget(sim)).toMatchObject({ verb: 'store', piece: box });
    sim.state.structures = [fire];
    sim.base.refresh();
    expect(verb(sim)).toBe('cook');
    hurtStructure(sim, fire, 10);
    expect(verb(sim)).toBe('repair');
    fire.hp = 40;
    // Something that grows right beside the player, a little farther off than the fire.
    const fern = sim.area.nodes.find((n) => n.kind === 'fern')!;
    delete sim.nodeChange('test', fern.tile).back;
    sim.state.structures = [];
    sim.base.refresh();
    const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].flatMap(([dx, dy]) => {
      standAt(sim, fern.x + dx! * 0.8, fern.y + dy! * 0.8);
      const at = { x: Math.floor(p.x + dx!), y: Math.floor(p.y + dy!) };
      try {
        const s = raise(sim, 'campfire', at.x, at.y);
        burn(sim, s, GOOD);
        return [s];
      } catch {
        return [];
      }
    })[0];
    expect(spot).toBeDefined();
    p.aim = null;
    expect(verb(sim)).toBe('gather');
    sim.nodeChange('test', fern.tile).back = 1e9;
    expect(verb(sim)).toBe('cook');
  });
});

describe('two fires in reach', () => {
  it('the button names the one that it is on, and the page keeps to that one although the other is nearer', () => {
    const { sim, fire: near } = atFire(GOOD, { rawMeat: 2, wood: 9 });
    const far = raise(sim, 'campfire', X - 2, Y);
    burn(sim, far, GOOD);
    const p = sim.state.player;
    standAt(sim, X - 0.4, Y + 0.5);
    Object.assign(p, { facing: Math.PI, aim: null });
    expect(pickTarget(sim)).toMatchObject({ verb: 'cook', piece: { id: far.id } });
    const [e] = opened(tap(sim)) as Extract<SimEvent, { type: 'openCook' }>[];
    expect(e!.id).toBe(far.id);
    expect(fireNear(sim)!.id).toBe(near.id);
    expect(fireNear(sim, e!.id)!.id).toBe(far.id);
  });

  it('without a press it is the nearest that burns, and one that is out only when no other is there', () => {
    const { sim, fire: near } = atFire(GOOD, {});
    const far = raise(sim, 'campfire', X - 2, Y);
    standAt(sim, X - 0.4, Y + 0.5);
    for (const [a, b, id] of [[GOOD, GOOD, near.id], [0, GOOD, far.id], [GOOD, 0, near.id], [0, 0, near.id]] as const) {
      burn(sim, near, a);
      burn(sim, far, b);
      expect(fireNear(sim)!.id, `${a} and ${b}`).toBe(id);
    }
    // One that is gone or too far away is not kept to.
    expect(fireNear(sim, 12345)!.id).toBe(near.id);
    standAt(sim, X - 9, Y + 0.5);
    expect(fireNear(sim, near.id)).toBeNull();
  });
});

describe('cooking takes a press of its own', () => {
  it('not a thumb that has stayed down from anything else, from a blow, or from nothing at all', () => {
    for (const verbs of ['chop', 'attack', 'nothing', 'refused', 'feed']) {
      const { sim, fire } = atFire(GOOD, { rawMeat: 2 });
      sim.state.player.pressed = { verb: verbs, id: verbs === 'feed' ? fire.id : 7 };
      expect(opened(hold(sim, 3)), verbs).toEqual([]);
      hold(sim, TICK, false);
      expect(opened(tap(sim)), verbs).toHaveLength(1);
    }
  });

  it('not a thumb that comes down on the last wood of a tree and stays', () => {
    const { sim } = atFire(GOOD, { rawMeat: 2 });
    const p = sim.state.player;
    sim.state.drops.push({ id: 90, area: 'test', x: p.x, y: p.y + 1.2, item: 'leaves', n: 9, delay: 0 });
    run(sim, TICK);
    expect(opened(hold(sim, 3))).toEqual([]);
    expect(have(sim, 'leaves')).toBe(9);
  });

  it('nor the taps of somebody who fights beside the fire: it is back when the fight is over', () => {
    const { sim } = atFire(GOOD, { rawMeat: 2 });
    const p = sim.state.player;
    const k = spawnKept(sim, 'watcher', p.x - TARGET.fight + 1, p.y);
    const pose = (mode: typeof k.mode, far = TARGET.fight - 1) => Object.assign(k, { mode, x: p.x - far, t: 0, until: 99 });
    for (const mode of ['circle', 'charge', 'evade', 'recover'] as const) {
      pose(mode);
      expect(verb(sim), mode).toBeNull();
    }
    // In the middle of the fight, just out of reach.
    pose('recover', 4);
    expect(opened(tap(sim))).toEqual([]);
    pose('circle', TARGET.fight + 1);
    expect(verb(sim)).toBe('cook');
    pose('flee');
    expect(verb(sim)).toBe('cook');
    pose('watch');
    expect(verb(sim)).toBe('cook');
    sim.state.kept = [];
    const boar = spawnAnimal(sim, 'boar', p.x - 5, p.y);
    expect(verb(sim)).toBe('cook');
    boar.angry = 5;
    expect(verb(sim)).toBeNull();
  });

  it('does not give away somebody whom the player cannot see', () => {
    const { sim, fire } = atFire(GOOD, { rawMeat: 2 });
    const p = sim.state.player;
    raise(sim, 'wall', X - 4, Y);
    const k = spawnKept(sim, 'watcher', X - 5.5, Y + 0.5);
    Object.assign(k, { mode: 'circle', t: 0, until: 99 });
    expect(Math.hypot(k.x - p.x, k.y - p.y)).toBeLessThan(TARGET.fight);
    expect(pickTarget(sim)).toMatchObject({ verb: 'cook', piece: fire });
  });
});

describe('a bag without room for it', () => {
  /** Two pieces of meat in one place, so the first one that is cooked needs a place of its own. */
  const full = () => {
    const { sim } = atFire(GOOD, {});
    sim.state.player.pack = [{ item: 'rawMeat', n: 2 }, ...Array.from({ length: 13 }, () => ({ item: 'fibre' as const, n: 30 }))];
    return sim;
  };

  it('is what the button says, and a press opens nothing', () => {
    const sim = full();
    expect(cookFirst(sim)).toBe('full');
    expect(pickTarget(sim)).toMatchObject({ verb: 'cook', obstacle: 'bagFull' });
    const all = tap(sim);
    expect(opened(all)).toEqual([]);
    expect(all).toContainEqual({ type: 'refused', why: 'bagFull' });
    // The last piece makes its own room.
    sim.state.player.pack[0]!.n = 1;
    expect(pickTarget(sim)!.obstacle).toBeUndefined();
    expect(craft(sim, 'cookedMeat')).toBe(true);
  });

  it('does not keep wood from the fire', () => {
    const sim = full();
    sim.state.player.pack[1] = { item: 'wood', n: 3 };
    expect(verb(sim)).toBe('feed');
  });
});

it('the food that is chosen is what gives most for the worse of thirst and hunger, of what can be made', () => {
  const all = { rawMeat: 2, dirtyWater: 2, cleanWater: 2, herbs: 5 };
  for (const [pack, hunger, thirst, recipe] of [
    [all, 20, 60, 'stew'], [all, 60, 20, 'cleanWater'], [all, 50, 50, 'cleanWater'],
    [{ rawMeat: 2, dirtyWater: 2 }, 20, 60, 'cookedMeat'], [{ rawMeat: 2, dirtyWater: 2 }, 60, 20, 'cleanWater'],
    // Nothing for the worse one, so what there is.
    [{ rawMeat: 2 }, 90, 10, 'cookedMeat'], [{ dirtyWater: 1 }, 10, 90, 'cleanWater'], [{ cleanWater: 1, herbs: 2 }, 90, 90, 'herbTea'],
  ] as const) {
    const { sim } = atFire(GOOD, pack);
    Object.assign(sim.state.player.needs, { hunger, thirst });
    expect(cookFirst(sim), `${Object.keys(pack)}, hunger ${hunger}, thirst ${thirst}`).toBe(recipe);
  }
  expect(cookFirst(atFire(GOOD, { herbs: 5 }).sim)).toBeNull();
});
