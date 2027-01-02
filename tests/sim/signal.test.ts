import { describe, expect, it } from 'vitest';
import { CAVES } from '../../src/data/caves.ts';
import { ITEMS, type ItemId } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import { PLACES, type CaveId, type PlaceId } from '../../src/data/places.ts';
import { SIGNAL } from '../../src/data/signal.ts';
import { GOALS, LAST_CAVE } from '../../src/data/story.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { packSize } from '../../src/sim/pack.ts';
import { openSave, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { takeBack } from '../../src/sim/systems/capture.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { backToSource } from '../../src/sim/systems/required.ts';
import { comesAgain, goalOf, heardFrom, leadOf } from '../../src/sim/systems/signal.ts';
import { goThrough, shutBy } from '../../src/sim/systems/ways.ts';
import { idleInput, type SimEvent } from '../../src/sim/types.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { raise, standAt } from '../helpers/build.ts';
import { captive, FULL_PACK } from '../helpers/captive.ts';

const CAVE_IDS = Object.keys(CAVES) as CaveId[];
/** Nobody else is there. */
const fresh = (seed = 4) => newGame({ seed, area: 'island', peaceful: true });
const give = (sim: Sim, ...items: ItemId[]) => void sim.state.player.pack.push(...items.map((item) => ({ item, n: 1 })));
/** Clears what stands in the mouth of a cave, as the tool for it does. */
function open(sim: Sim, id: CaveId): void {
  const { area } = mouthOf(id);
  const { shut } = getArea(area).places.find((o) => o.id === id)!;
  if (shut !== undefined) Object.assign(sim.nodeChange(area, shut), { hp: 0, cleared: id });
  expect(shutBy(sim, id)).toBeNull();
}
const to = (sim: Sim) => leadOf(sim).area;
const mouth = (id: CaveId) => ({ x: mouthOf(id).x, y: mouthOf(id).y });
/** Goes on for so many seconds with nobody at the controls, and says when the signal was heard. Nobody starves meanwhile. */
function wait(sim: Sim, seconds: number, each: () => void = () => {}): (Extract<SimEvent, { type: 'signal' }> & { t: number })[] {
  const out: ReturnType<typeof wait> = [];
  const from = sim.state.tick;
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    each();
    Object.assign(sim.state.player.needs, { thirst: 100, warmth: 100, hunger: 100 });
    sim.step(idleInput());
    for (const e of sim.events) if (e.type === 'signal') out.push({ ...e, t: (sim.state.tick - from) / TICK_RATE });
  }
  return out;
}
const clock = (sim: Sim, time: number, day = 2) => {
  const was = sim.state.tick;
  sim.state.tick = Math.round(((day - 1) * TIME.day + time - TIME.start) * TICK_RATE);
  sim.state.story.next += sim.state.tick - was;
};

describe('where the signal leads', () => {
  it('goes from cave to cave as each can be opened, takes in every one of them, and ends in the last', () => {
    const sim = fresh();
    const way: CaveId[] = [];
    // Does what it is told, and nothing else.
    for (let i = 0; i < 20 && way.at(-1) !== LAST_CAVE; i++) {
      const cave = leadOf(sim).area as CaveId;
      way.push(cave);
      expect(heardFrom(sim), cave).toEqual(mouth(cave));
      if (shutBy(sim, cave) && PLACES[cave].cave !== 'spores') open(sim, cave);
      expect(shutBy(sim, cave), `${cave} can be gone into`).toBeNull();
      goThrough(sim, cave);
      // Inside it leads to what one came for, and then out again.
      const { item } = leadOf(sim);
      if (cave === LAST_CAVE) break;
      const gear = sim.area.cave!.gear.find((g) => g.item === item)!;
      expect(heardFrom(sim)).toEqual({ x: gear.x, y: gear.y });
      sim.state.drops = sim.state.drops.filter((d) => d.item !== item);
      give(sim, item!);
      expect(to(sim)).not.toBe(cave);
      expect(heardFrom(sim)).toEqual(sim.area.spawn);
      goThrough(sim, cave);
    }
    expect(way).toEqual(CAVE_IDS);
    // To where Vale will be, and nowhere else from then on.
    expect(heardFrom(sim)).toEqual(sim.area.cave!.later.vale);
    goThrough(sim, LAST_CAVE);
    expect(heardFrom(sim)).toEqual(mouth(LAST_CAVE));
  });

  it('leaves out what somebody has no need of, because they have the gear already', () => {
    const sim = fresh();
    give(sim, 'machete');
    expect(to(sim)).toBe('rootcellar');
    give(sim, 'steelPick');
    expect(to(sim)).toBe('sump');
    give(sim, 'filterMask');
    expect(to(sim)).toBe('choir');
    // With the last key alone, all the others can wait.
    const other = fresh();
    give(other, 'filterMask');
    expect(to(other)).toBe('choir');
  });

  it('stays with a cave that is open for as long as what is needed still lies in it', () => {
    const sim = fresh();
    give(sim, 'machete');
    open(sim, 'rootcellar');
    expect(leadOf(sim)).toMatchObject({ area: 'rootcellar', item: 'steelPick', held: false });
    goThrough(sim, 'rootcellar');
    goThrough(sim, 'rootcellar');
    // Somebody was in there and has come out without it.
    expect(heardFrom(sim)).toEqual(mouth('rootcellar'));
    expect(goalOf(sim)).toContain('something in the Rootcellar');
  });

  it('leads back into the cave when what a forgotten survivor had is there again', () => {
    const sim = fresh();
    sim.state.caves.tidewell = { rooms: 1, laid: ['machete', 'lantern'] };
    sim.state.known.found.push('tidewell');
    // With the ruin of the oldest one goes the box in which it was (#30).
    backToSource(sim, 'machete');
    expect(leadOf(sim)).toMatchObject({ area: 'tidewell', item: 'machete', held: false });
    expect(heardFrom(sim)).toEqual(mouth('tidewell'));
    goThrough(sim, 'tidewell');
    expect(goalOf(sim)).toBe('Find Vale. There is something in this cave that you will need first.');
    expect(heardFrom(sim)).toEqual(sim.area.cave!.gear.filter((g) => g.item === 'machete').map(({ x, y }) => ({ x, y }))[0]);
  });

  it('leads to gear wherever it lies: in a box, on the ground, and in the bag of somebody who died, on the island and in a cave', () => {
    const sim = fresh();
    const p = sim.state.player;
    for (const id of ['rootcellar', 'sump'] as const) open(sim, id);
    sim.state.caves.sump = { rooms: 1, laid: ['filterMask', 'modulator'] };
    const at = { x: p.x + 20, y: p.y - 9 };
    const drop = { id: 900, area: 'island' as const, ...at, item: 'filterMask' as const, n: 1, delay: 0 };
    sim.state.drops = [drop];
    expect(leadOf(sim)).toMatchObject({ area: 'island', item: 'filterMask', held: true });
    expect(heardFrom(sim)).toEqual(at);

    sim.state.drops = [];
    const box = raise(sim, 'storage', Math.floor(p.x) + 6, Math.floor(p.y) - 6);
    box.box = [{ item: 'wood', n: 3 }, { item: 'filterMask', n: 1 }];
    expect(heardFrom(sim)).toEqual({ x: box.x + 0.5, y: box.y + 0.5 });

    box.box = [];
    const bag = { id: 901, area: 'island' as const, ...at, pack: [{ item: 'filterMask' as const, n: 1 }], weapon: null, quick: null };
    sim.state.packs = [bag];
    expect(heardFrom(sim)).toEqual(at);
    expect(goalOf(sim)).toBe('Find Vale. The filter mask will be of use yet, and the signal leads to where it lies.');

    // In the cell: first to the mouth, and then to the bag.
    Object.assign(bag, { area: 'tidewell', x: 34.5, y: 21.5 });
    expect(heardFrom(sim)).toEqual(mouth('tidewell'));
    goThrough(sim, 'tidewell');
    expect(heardFrom(sim)).toEqual({ x: 34.5, y: 21.5 });
    // In another cave it leads out of that.
    goThrough(sim, 'tidewell');
    goThrough(sim, 'sump');
    expect(heardFrom(sim)).toEqual(sim.area.spawn);
    // Behind the very spores that it is needed for. They let in whoever has left a bag there.
    goThrough(sim, 'sump');
    Object.assign(bag, { area: 'choir', x: 40, y: 50 });
    expect(heardFrom(sim)).toEqual(mouth('choir'));

    // Of two the nearer one.
    sim.state.drops = [{ ...drop, x: p.x + 3, y: p.y }];
    expect(heardFrom(sim)).toEqual({ x: p.x + 3, y: p.y });
  });

  it('takes the next one who comes ashore to what the last one had', () => {
    const sim = fresh();
    for (const id of ['rootcellar', 'sump'] as const) open(sim, id);
    sim.state.caves.sump = { rooms: 1, laid: ['filterMask', 'modulator'] };
    give(sim, 'machete', 'steelPick', 'filterMask');
    expect(to(sim)).toBe('choir');
    sim.state.player.captured = true;
    defeat(sim, 'thirst');
    sim.step(idleInput());
    applyNow(sim, [{ type: 'next' }]);
    const bag = sim.state.packs.find((k) => k.pack.some((o) => o.item === 'filterMask'))!;
    expect(leadOf(sim)).toMatchObject({ area: bag.area, item: 'filterMask', held: true, at: { x: bag.x, y: bag.y } });
    expect(goalOf(sim)).toContain('filter mask');
    // It has been explained once. They hear it for the first time all the same, soon after they have come ashore.
    sim.state.story.heard = true;
    const heard = wait(sim, SIGNAL.ashore + 2);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ first: false });
  });

  it('says nothing where nothing leads there', () => {
    const sim = newGame({ seed: 2, area: 'test', peaceful: true });
    expect(heardFrom(sim)).toBeNull();
    expect(wait(sim, 60)).toEqual([]);
  });
});

describe('when it is heard', () => {
  it('first after half a minute with an explanation, and then now and then', () => {
    const sim = fresh();
    const heard = wait(sim, SIGNAL.ashore + SIGNAL.every.day * 2 + 1);
    expect(heard.map((e) => Math.round(e.t))).toEqual([SIGNAL.ashore, SIGNAL.ashore + SIGNAL.every.day, SIGNAL.ashore + SIGNAL.every.day * 2]);
    expect(heard.map((e) => e.first)).toEqual([true, false, false]);
    for (const e of heard) expect({ x: e.x, y: e.y }).toEqual(mouth('tidewell'));
  });

  it('more rarely at night and in a cave', () => {
    const sim = fresh();
    clock(sim, TIME.nightStarts + 5);
    sim.state.story.next = sim.state.tick + 1;
    const night = wait(sim, 125);
    expect(night).toHaveLength(1);
    const cave = fresh();
    goThrough(cave, 'tidewell');
    cave.state.kept = [];
    const times = wait(cave, SIGNAL.moved + SIGNAL.every.cave + 1).map((e) => Math.round(e.t));
    expect(times).toEqual([SIGNAL.moved, SIGNAL.moved + SIGNAL.every.cave]);
    expect(SIGNAL.every.night).toBeGreaterThan(SIGNAL.every.day);
    for (const quiet of ['night', 'cave'] as const) expect(SIGNAL.gain[quiet]).toBeLessThan(SIGNAL.gain.day);
  });

  it('not where it leads, and soon after there is something new to go to', () => {
    const sim = fresh();
    const at = mouth('tidewell');
    standAt(sim, at.x + 2, at.y + 3);
    expect(wait(sim, 60)).toEqual([]);
    give(sim, 'machete');
    const heard = wait(sim, SIGNAL.waits + 1);
    expect(heard).toHaveLength(1);
    expect({ x: heard[0]!.x, y: heard[0]!.y }).toEqual(mouth('rootcellar'));
  });

  it('not while one of the Kept is about or comes, nor from dusk to dawn of a raid, and then right after', () => {
    const sim = fresh();
    const p = sim.state.player;
    sim.state.story.next = sim.state.tick + 1;
    const k = spawnKept(sim, 'watcher', p.x, p.y - 12);
    const still = () => Object.assign(k, { x: p.x, y: p.y - 12, mode: 'watch', t: 0, until: 99, route: [] });
    expect(wait(sim, 20, still)).toEqual([]);
    sim.state.kept = [];
    expect(wait(sim, SIGNAL.waits + 1)).toHaveLength(1);

    clock(sim, TIME.duskStarts + 1);
    sim.step(idleInput());
    sim.state.story.next = sim.state.tick + 1;
    // It is decided at dusk, and they are only on their way.
    sim.state.attention.raid = { since: sim.state.tick, at: sim.state.tick + 90 * TICK_RATE, from: 0, group: 0, over: false };
    expect(wait(sim, 20)).toEqual([]);
    sim.state.attention.raid = null;
    expect(wait(sim, SIGNAL.waits + 1)).toHaveLength(1);
  });

  it('in a cave among those who keep it, but not once one of them has heard something', () => {
    const sim = newGame({ seed: 4, area: 'island' });
    goThrough(sim, 'tidewell');
    expect(sim.state.kept.length).toBeGreaterThan(2);
    const [keeper] = sim.state.kept;
    sim.state.story.next = sim.state.tick + 1;
    // It goes where it heard something, over and over.
    expect(wait(sim, 6, () => Object.assign(keeper!, { mode: 'hunt', quiet: 0, t: 0, until: 9, heard: { x: keeper!.x + 3, y: keeper!.y } }))).toEqual([]);
    sim.state.kept = sim.state.kept.filter((k) => k !== keeper);
    expect(wait(sim, SIGNAL.waits + 1)).toHaveLength(1);
  });

  it('not at the moment of waking, when the night has passed at once', () => {
    const sim = fresh();
    sim.state.tick += 200 * TICK_RATE;
    const heard = wait(sim, SIGNAL.moved + 1);
    expect(heard.map((e) => Math.round(e.t))).toEqual([SIGNAL.moved]);
  });

  it('soon after the player has read in the journal that it leads there', () => {
    const sim = fresh();
    wait(sim, SIGNAL.ashore + 1);
    sim.state.known.clues = ['marks', 'chart'];
    applyNow(sim, [{ type: 'noted' }]);
    expect(sim.state.story.noted).toBe(2);
    expect(wait(sim, SIGNAL.asked + 1)).toHaveLength(1);
  });

  it('goes on after the game was closed as if it had not been', () => {
    const sim = fresh();
    wait(sim, SIGNAL.ashore + 10);
    const again = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'a', 'b'))), 'b');
    if (!('state' in again)) throw new Error(again.problem);
    const other = new Sim(again.state);
    expect(wait(other, SIGNAL.every.day)).toEqual(wait(sim, SIGNAL.every.day));
  });
});

describe('in the cell, where the radio is in the pack that they do not have', () => {
  /** Everybody else has gone. The heap may hold gear that the signal would lead to, through the rock. */
  function taken(): Sim {
    const sim = captive();
    sim.state.kept = [];
    return sim;
  }
  const heapOf = (sim: Sim) => sim.state.packs.find((k) => k.id === sim.state.player.lost?.pack)!;
  const reload = (sim: Sim): Sim => {
    const again = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'a', 'b'))), 'b');
    if (!('state' in again)) throw new Error(again.problem);
    return new Sim(again.state);
  };

  it('it does not come, and comes as soon as they have the pack back, also after the game was closed', () => {
    for (const again of [(sim: Sim) => sim, reload]) {
      const sim = again(taken());
      expect(wait(sim, SIGNAL.moved + SIGNAL.every.cave)).toEqual([]);
      expect(goalOf(sim)).toBe('Find Vale. The signal comes once you have your things back, and they are in this cave.');
      expect(comesAgain(sim)).toBe(false);
      // Nor for asking.
      applyNow(sim, [{ type: 'noted' }]);
      expect(wait(sim, SIGNAL.asked + 1)).toEqual([]);
      takeBack(sim, heapOf(sim));
      expect(sim.state.player.lost).toBeNull();
      const back = again(sim);
      expect(goalOf(back)).not.toContain('your things');
      expect(wait(back, SIGNAL.waits + 1)).toHaveLength(1);
    }
  });

  it('it comes too when one thing of the full pack had to stay there, and when they had nothing that could be taken from them', () => {
    const sim = taken();
    expect(sim.state.player.lost!.carried).toHaveLength(FULL_PACK.length);
    // Too much of what they saw on the way to it.
    while (packSize({ pack: [...FULL_PACK, ...sim.state.player.pack] }) >= FULL_PACK.length + sim.state.player.pack.length) sim.state.player.pack.push({ item: 'arrow', n: ITEMS.arrow.stack });
    expect(wait(sim, SIGNAL.moved + 5)).toEqual([]);
    takeBack(sim, heapOf(sim));
    expect(sim.state.player.lost!.carried).toHaveLength(1);
    expect(wait(sim, SIGNAL.waits + 1)).toHaveLength(1);
    // Nor does it go quiet again when there is room for that thing later.
    sim.state.player.pack.pop();
    expect(goalOf(sim)).not.toContain('your things');
    expect(wait(sim, SIGNAL.every.cave + 1)).toHaveLength(1);

    const bare = captive({ pack: false });
    bare.state.kept = [];
    expect(wait(bare, SIGNAL.moved + 1)).toHaveLength(1);
  });

  it('it comes outside to whoever has got out without the pack, because nothing else tells them where to go', () => {
    const sim = taken();
    goThrough(sim, 'tidewell');
    standAt(sim, sim.state.player.x + SIGNAL.near.land + 3, sim.state.player.y + 6);
    expect(sim.state.player.lost).not.toBeNull();
    expect(goalOf(sim)).not.toContain('your things');
    expect(wait(sim, SIGNAL.moved + 1)).toHaveLength(1);
  });
});

describe('the goal in the journal', () => {
  /** Reads it and closes the bag again. The signal has to come if it says that it leads somewhere, and what says that they are close is only for where it does not come. */
  function asks(sim: Sim, says: string): void {
    sim.state.kept = [];
    // It is long until the next one, so whatever comes has been asked for.
    sim.state.story.next = sim.state.tick + 1000 * TICK_RATE;
    expect(goalOf(sim)).toBe(`Find Vale. ${says}`);
    // The line under the goal on Normal and Hard promises it, and has to be right about it everywhere.
    const promised = comesAgain(sim);
    applyNow(sim, [{ type: 'noted' }]);
    const heard = wait(sim, SIGNAL.asked + 1).length;
    expect(heard, says).toBe(promised ? 1 : 0);
    if (/signal leads/.test(says)) expect(heard, says).toBe(1);
    if (/close to/.test(says)) expect(heard, says).toBe(0);
  }

  it('says that the signal leads somewhere only where it can be heard, and close by that they are there', () => {
    const sim = fresh();
    const { known } = sim.state;
    const { x, y } = mouth('tidewell');
    const [far, close] = [() => standAt(sim, x + SIGNAL.near.land + 6, y + 6), () => standAt(sim, x + 3, y + 5)];
    far();
    asks(sim, 'The signal leads to a place that you have not seen yet.');
    close();
    asks(sim, 'You are close to a place that you have not seen yet, so the signal is quiet.');
    known.found.push('tidewell');
    asks(sim, 'You are close to the Tidewell, so the signal is quiet.');
    far();
    asks(sim, 'The signal leads to the Tidewell.');
    goThrough(sim, 'tidewell');
    asks(sim, 'There is something in this cave that you will need first.');
    goThrough(sim, 'tidewell');
    asks(sim, 'There is something in the Tidewell that you will need, and you are close to it.');
    far();
    asks(sim, 'There is something in the Tidewell that you will need, and the signal leads there.');

    // Somebody has had it, and it lies in the open.
    sim.state.drops = sim.state.drops.filter((d) => d.item !== 'machete');
    const p = sim.state.player;
    const lies = { id: 950, area: 'island' as const, x: p.x + SIGNAL.near.land + 9, y: p.y, item: 'machete' as const, n: 1, delay: 0 };
    sim.state.drops.push(lies);
    asks(sim, 'The machete will be of use yet, and the signal leads to where it lies.');
    lies.x = p.x + 5;
    asks(sim, 'The machete will be of use yet, and you are close to it.');
    // In the cave again. At its mouth they are not close to the thing itself.
    Object.assign(lies, { area: 'tidewell', x: 34.5, y: 21.5 });
    close();
    asks(sim, 'There is something in the Tidewell that you will need, and you are close to it.');

    sim.state.drops = sim.state.drops.filter((d) => d !== lies);
    give(sim, 'machete');
    goThrough(sim, 'tidewell');
    asks(sim, 'You are close to the way out of this cave, so the signal is quiet.');
    const { heap } = sim.area.cave!;
    standAt(sim, heap!.x, heap!.y);
    asks(sim, 'The signal leads out of this cave.');
  });

  it('the line that promises the signal is not there while it waits for something else, and is in a cave in the same night', () => {
    const sim = fresh();
    const { x, y } = mouth('tidewell');
    standAt(sim, x + SIGNAL.near.land + 6, y + 6);
    const asked = (): [promised: boolean, comes: boolean] => {
      sim.state.story.next = sim.state.tick + 1000 * TICK_RATE;
      const promised = comesAgain(sim);
      applyNow(sim, [{ type: 'noted' }]);
      return [promised, wait(sim, SIGNAL.asked + SIGNAL.waits * 3).length > 0];
    };
    expect(asked()).toEqual([true, true]);
    // It gathers, it is there, and it is over but not yet morning.
    for (const raid of [{ at: 1e9, group: 0, over: false }, { at: 0, group: 1, over: false }, { at: 0, group: 1, over: true }]) {
      sim.state.attention.raid = { since: sim.state.tick, from: 0, ...raid };
      expect(comesAgain(sim), JSON.stringify(raid)).toBe(false);
    }
    sim.state.attention.raid = { since: sim.state.tick, at: 1e9, from: 0, group: 0, over: false };
    expect(asked()).toEqual([false, false]);
    sim.state.attention.raid = null;
    expect(asked()).toEqual([true, true]);
    goThrough(sim, 'tidewell');
    give(sim, 'machete');
    const { heap } = sim.area.cave!;
    standAt(sim, heap!.x, heap!.y);
    sim.state.kept = [];
    sim.state.attention.raid = { since: sim.state.tick, at: 1e9, from: 0, group: 0, over: false };
    expect(comesAgain(sim)).toBe(true);
  });

  it('can be understood without anything that was said before', () => {
    for (const says of Object.values(GOALS)) expect(says).not.toMatch(/\bfor (that|this|it)\b/);
  });

  /** Whatever it names has been seen or held. */
  function honest(sim: Sim, held: readonly ItemId[] = []): string {
    const says = goalOf(sim);
    expect(says).toMatch(/^Find Vale\. /);
    // One sentence, after what it is all for.
    expect(says.match(/\./g)).toHaveLength(2);
    expect(says).not.toMatch(/[{}]/);
    const { known, caves, player: p } = sim.state;
    for (const id of Object.keys(PLACES) as PlaceId[]) {
      if (says.includes(PLACES[id].name.replace(/^The /, ''))) expect(known.found.includes(id) || id in caves || p.area === id, `${says} names ${id}`).toBe(true);
    }
    for (const id of Object.keys(ITEMS) as ItemId[]) if (says.toLowerCase().includes(ITEMS[id].name.toLowerCase())) expect(held, says).toContain(id);
    return says;
  }

  it('is true at every stage, and names no cave that nobody has seen and no gear that nobody has held', () => {
    const sim = fresh();
    const { known } = sim.state;
    expect(honest(sim)).toContain('a place that you have not seen yet');
    for (const cave of CAVE_IDS) {
      expect(to(sim)).toBe(cave);
      expect(honest(sim)).toContain('not seen yet');
      known.found.push(cave);
      expect(honest(sim)).toContain(`leads to the ${PLACES[cave].name.replace('The ', '')}`);
      if (shutBy(sim, cave) && PLACES[cave].cave !== 'spores') open(sim, cave);
      goThrough(sim, cave);
      if (cave === LAST_CAVE) break;
      expect(honest(sim)).toContain('in this cave that you will need');
      const { item } = leadOf(sim);
      // Out once without it.
      goThrough(sim, cave);
      expect(honest(sim)).toContain(`something in the ${PLACES[cave].name.replace('The ', '')}`);
      goThrough(sim, cave);
      sim.state.drops = sim.state.drops.filter((d) => d.item !== item);
      give(sim, item!);
      expect(honest(sim)).toContain('out of this cave');
      goThrough(sim, cave);
      // Somebody puts it down somewhere.
      sim.state.player.pack = sim.state.player.pack.filter((o) => o.item !== item);
      const lies = { id: 950, area: 'island' as const, x: sim.state.player.x + 30, y: sim.state.player.y, item: item!, n: 1, delay: 0 };
      sim.state.drops.push(lies);
      expect(honest(sim, [item!])).toContain(ITEMS[item!].name.toLowerCase());
      sim.state.drops = sim.state.drops.filter((d) => d !== lies);
      give(sim, item!);
    }
    expect(honest(sim)).toContain('ends in this cave');
  });
});
