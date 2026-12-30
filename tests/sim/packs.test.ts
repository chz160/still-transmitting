import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import type { ItemId } from '../../src/data/items.ts';
import { PICKUP, TARGET } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { byWorth, drinksIn, mostDrinks, packSize } from '../../src/sim/pack.ts';
import { Rng } from '../../src/sim/rng.ts';
import { hashState, openSave, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { throwDown } from '../../src/sim/systems/capture.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { opensPack, pickTarget } from '../../src/sim/systems/context.ts';
import type { GameState, LostPack, SimEvent, Stack } from '../../src/sim/types.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';
import { captive } from '../helpers/captive.ts';
import { run } from '../helpers/inputs.ts';

/** A pack that does not go into the bag all at once (#141). */

const one = (item: ItemId, n = 1): Stack => ({ item, n });
/** Fourteen different things, the spear last, as somebody had them who reported that it stayed behind. */
const KIT: Stack[] = [
  one('wood', 30), one('fibre', 20), one('berries', 7), one('cookedMeat', 3), one('cleanWater', 3), one('bandage', 2), one('leaves', 14), one('rope', 2),
  one('resin', 5), one('stoneAxe'), one('stonePick'), { item: 'torch', n: 1, wear: 77.25 }, one('hideCoat'), one('spear'),
];
/** What has been picked up on the way, none of which goes onto a stack of the pack. */
const FOUND: Stack[] = [one('stone', 2), one('hide'), one('driedMeat'), one('machete'), one('poultice'), one('decoy')];
const heapAt = getArea('tidewell').cave!.heap!;

/** In the cell cave beside the pack, with this in the bag. */
function beside(pack: Stack[], kit = KIT, weapon: ItemId | null = 'spear'): Sim {
  const sim = captive({ pack: false });
  const p = sim.state.player;
  Object.assign(p, { pack: structuredClone(kit), weapon, quick: null });
  sim.state.packs = [];
  throwDown(sim, { id: sim.state.nextId++, area: 'tidewell', ...heapAt, pack: p.pack, weapon, quick: null });
  Object.assign(p, { pack: structuredClone(pack), weapon: null, lost: { pack: sim.state.packs[0]!.id, carried: structuredClone(kit) } });
  standAt(sim, heapAt.x - 0.8, heapAt.y);
  run(sim, 0.1);
  return sim;
}
const heap = (sim: Sim): LostPack => sim.state.packs[0]!;
const names = (stacks: Stack[]) => stacks.map((s) => s.item);
const tally = (...lists: Stack[][]) => {
  const n: Record<string, number> = {};
  for (const s of lists.flat()) n[`${s.item} ${s.wear ?? ''}`] = (n[`${s.item} ${s.wear ?? ''}`] ?? 0) + s.n;
  return n;
};
const all = ({ state: s }: Sim) => tally(s.player.pack, s.drops, ...s.packs.map((k) => k.pack));
/** One press of the button, and everything that it brought about. */
function press(sim: Sim, ticks = 2): SimEvent[] {
  const events: SimEvent[] = [];
  for (const action of [...Array<boolean>(ticks).fill(true), false, false]) {
    run(sim, 1 / 30, { action });
    events.push(...sim.events);
  }
  return events;
}
const of = <T extends SimEvent['type']>(events: SimEvent[], type: T) => events.filter((e) => e.type === type) as Extract<SimEvent, { type: T }>[];

describe('a pack that does not go into the bag all at once', () => {
  it.each([[1, 1], [2, 2], [6, 6]])('with %i stacks in the bag gives back all but %i, materials last, and the weapon is in the hand again', (n, left) => {
    const sim = beside(FOUND.slice(0, n));
    const before = all(sim);
    const events = press(sim);
    const { player: p } = sim.state;
    // Nothing that is not a material stays behind before all of the materials do.
    const rest = ['resin', 'rope', 'leaves', 'fibre', 'wood', 'cleanWater'].slice(0, left);
    expect(names(heap(sim).pack).sort()).toEqual(rest.sort());
    expect(p.weapon).toBe('spear');
    expect(names(p.pack)).toContain('spear');
    expect(p.pack).toHaveLength(packSize(p));
    expect(of(events, 'packBack')).toEqual([{ type: 'packBack', ...heapAt, left, took: KIT.length - left, why: 'bagFull' }]);
    expect(heap(sim).opened).toBe(true);
    expect(all(sim)).toEqual(before);
    expect(wrongWith(sim, true)).toBeNull();
  });

  it('is one press for whoever has room for all of it', () => {
    const sim = beside([]);
    const events = press(sim);
    expect(sim.state.packs).toEqual([]);
    expect(sim.state.player).toMatchObject({ pack: KIT, weapon: 'spear' });
    expect(of(events, 'openPack')).toEqual([]);
  });

  it('goes over in this order: satchel, key gear, what was in the hand, weapons, tools, worn gear, bandages, food and drink, materials', () => {
    const mixed = ['wood', 'cleanWater', 'berries', 'bandage', 'waterskin', 'hideCoat', 'stoneAxe', 'arrow', 'bow', 'club', 'machete', 'satchel'] as const;
    const stacks = mixed.map((item) => one(item));
    expect(names(byWorth({ pack: [] }, stacks, 'club'))).toEqual(['satchel', 'machete', 'club', 'arrow', 'bow', 'stoneAxe', 'waterskin', 'hideCoat', 'bandage', 'cleanWater', 'berries', 'wood']);
    // A second satchel brings no more room than any other gear.
    expect(names(byWorth({ pack: [one('satchel')] }, stacks, 'club')).slice(0, 2)).toEqual(['machete', 'club']);
    expect(names(stacks)).toEqual(mixed);
  });

  it('opens with the next press, which makes no noise, wakes nobody and changes nothing, but not while the thumb is still down', () => {
    const sim = beside(FOUND.slice(0, 2));
    // The thumb stays down for two seconds.
    expect(of(press(sim, 60), 'openPack')).toEqual([]);
    run(sim, 3);
    const target = pickTarget(sim)!;
    expect(target).toMatchObject({ verb: 'recover', obstacle: 'bagFull' });
    expect(opensPack(target)).toBe(true);
    const before = structuredClone(sim.state);
    run(sim, 1 / 30, { action: true });
    expect(sim.events).toEqual([{ type: 'openPack', id: heap(sim).id }]);
    expect(sim.state.player).toMatchObject({ noise: 0, act: null, pack: before.player.pack });
    expect(sim.state.packs).toEqual(before.packs);
    // Everything on the page happens in no time.
    const { tick } = sim.state;
    const events = applyNow(sim, [{ type: 'stash', id: heap(sim).id, from: 0 }, { type: 'fetch', id: heap(sim).id, from: 0 }]);
    expect(sim.state.tick).toBe(tick);
    expect(events ?? []).toEqual([]);
    expect(sim.state.player.noise).toBe(0);
    // Holding on does not open it again.
    expect(of(press(sim, 30), 'openPack')).toEqual([]);
  });

  it('lets the two who stand near it in the cell cave stand there while the page is open, though they hear a pack that is taken up', () => {
    const near = (pack: Stack[]) => {
      const sim = captive({ pack: false });
      const { kept, player: p } = sim.state;
      expect(kept.length).toBeGreaterThan(1);
      expect(kept.every((k) => k.type === 'hollow')).toBe(true);
      sim.state.packs = [{ id: 8000, area: 'tidewell', ...heapAt, pack: [one('stone', 3), one('rope')], weapon: null, quick: null }];
      p.pack = pack;
      standAt(sim, heapAt.x - 0.8, heapAt.y);
      // As close as they ever come, and with no wish to walk about.
      for (const [i, k] of kept.entries()) Object.assign(k, { x: heapAt.x - 1 - i, y: heapAt.y - 2, prevX: heapAt.x - 1 - i, prevY: heapAt.y - 2, mode: 'listen', until: 99 });
      run(sim, 0.1);
      return sim;
    };
    const awake = (sim: Sim) => sim.state.kept.some((k) => k.mode === 'hunt');
    const sim = near(Array.from({ length: packSize({ pack: [] }) }, () => one('wood', 30)));
    expect(of(press(sim, 1), 'openPack')).toHaveLength(1);
    for (let i = 0; i < 40; i++) {
      applyNow(sim, [{ type: 'stash', id: 8000, from: 0 }, { type: 'fetch', id: 8000, from: 0 }]);
      expect(sim.state.player.noise).toBe(0);
    }
    expect(heap(sim).opened).toBe(true);
    run(sim, 1);
    expect(awake(sim)).toBe(false);
    const loud = near([]);
    press(loud, 1);
    run(loud, 1);
    expect(awake(loud)).toBe(true);
  });

  it('can be swapped with like a box, and what was in the hand is there again as soon as it is taken', () => {
    const sim = beside(FOUND.slice(0, 1));
    press(sim);
    const { player: p } = sim.state;
    const { id } = heap(sim);
    const spear = p.pack.findIndex((s) => s.item === 'spear');
    applyNow(sim, [{ type: 'stash', id, from: spear }]);
    expect(names(heap(sim).pack)).toEqual(['resin', 'spear']);
    expect(p.weapon).toBeNull();
    applyNow(sim, [{ type: 'fetch', id, from: 1 }]);
    expect(p.weapon).toBe('spear');
    // Put down what was found on the way, and the last thing of the pack fits.
    applyNow(sim, [{ type: 'stash', id, from: p.pack.findIndex((s) => s.item === 'stone') }, { type: 'fetch', id, from: 0 }]);
    expect(tally(p.pack)).toEqual(tally(KIT));
    expect(heap(sim).pack).toEqual([one('stone', 2)]);
    // What they put down themselves is theirs, like the rest of it.
    expect(p.lost).toEqual({ pack: id, carried: [one('stone', 2)] });
    applyNow(sim, [{ type: 'drop', item: 'wood', count: 30 }, { type: 'fetch', id, from: 0 }]);
    expect(sim.state.packs).toEqual([]);
    expect(p.lost).toBeNull();
    // There is nothing there any more to put a thing down on.
    const now = structuredClone(p.pack);
    applyNow(sim, [{ type: 'stash', id, from: 0 }, { type: 'fetch', id, from: 0 }]);
    expect(p.pack).toEqual(now);
  });

  it('is only within reach of whoever stands there, and turns away what makes no sense', () => {
    const sim = beside(FOUND.slice(0, 2));
    const { id } = heap(sim);
    const was = hashState(sim.state);
    for (const from of [-1, 99, 0.5, NaN]) applyNow(sim, [{ type: 'fetch', id, from }, { type: 'stash', id, from }]);
    for (const n of [0, -3, NaN]) applyNow(sim, [{ type: 'fetch', id, from: 0, n }, { type: 'stash', id, from: 0, n }]);
    expect(hashState(sim.state)).toBe(was);
    standAt(sim, heapAt.x - PICKUP.buttonRadius - TARGET.linger - 0.1, heapAt.y);
    const far = hashState(sim.state);
    applyNow(sim, [{ type: 'fetch', id, from: 0 }, { type: 'stash', id, from: 0 }]);
    expect(hashState(sim.state)).toBe(far);
    applyNow(sim, [{ type: 'fetch', id: 123456, from: 0 }]);
    expect(hashState(sim.state)).toBe(far);
  });

  it('is the same for the bag of somebody else, and for what lies at a ruin', () => {
    for (const area of ['tidewell', 'test'] as const) {
      const sim = area === 'tidewell' ? beside(FOUND.slice(0, 2)) : bare(newGame({ seed: 1, peaceful: true }));
      const s = sim.state;
      const at = area === 'tidewell' ? heapAt : { x: FIELD.x + 0.5, y: FIELD.y + 0.5 };
      s.animals.length = 0;
      s.packs = [{ id: 8000, area, ...at, pack: structuredClone(KIT), weapon: 'spear', quick: null }];
      Object.assign(s.player, { pack: structuredClone(FOUND.slice(0, 2)), lost: null, weapon: null });
      standAt(sim, at.x - 0.8, at.y);
      run(sim, 0.1);
      expect(of(press(sim), 'packBack')).toEqual([{ type: 'packBack', ...at, left: 2, took: 12, why: 'bagFull', of: null }]);
      expect(heap(sim).opened).toBe(true);
      expect(s.player.weapon).toBe('spear');
      expect(of(press(sim), 'openPack')).toEqual([{ type: 'openPack', id: 8000 }]);
      applyNow(sim, [{ type: 'stash', id: 8000, from: 0 }]);
      expect(heap(sim).pack).toHaveLength(3);
      // It is nobody's, so nothing of it is something that they have lost.
      expect(s.player.lost).toBeNull();
    }
  });

  it('looks like a whole one again once another pack comes onto it', () => {
    const sim = beside(FOUND.slice(0, 2));
    press(sim);
    expect(heap(sim).opened).toBe(true);
    const kept = throwDown(sim, { id: sim.state.nextId++, area: 'tidewell', ...heapAt, pack: [one('stone')], weapon: null, quick: null });
    expect(kept).toBe(heap(sim));
    expect(kept.opened).toBeUndefined();
  });

  it('loses and doubles nothing, whatever is done in whatever order, with a satchel on either side and never too many drinks', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = Rng.seeded(seed);
      const pick = (n: number) => Math.floor(rng.next() * n);
      const kit = [...KIT, one('waterskin'), one('herbTea', 6), one('cleanWater', 5), ...(seed % 2 ? [one('satchel')] : [])];
      const found = [...(seed % 4 > 1 ? [one('satchel')] : []), ...FOUND.slice(0, pick(6))];
      let sim = beside(found, kit);
      const before = all(sim);
      for (let i = 0; i < 60; i++) {
        const id = sim.state.packs[0]?.id ?? 0;
        const n = rng.next() < 0.3 ? 1 + pick(4) : undefined;
        const p = sim.state.player;
        const drinks = drinksIn(p.pack);
        if (rng.next() < 0.1) press(sim, 1);
        else applyNow(sim, [rng.next() < 0.5 ? { type: 'stash', id, from: pick(p.pack.length + 1), ...(n && { n }) } : { type: 'fetch', id, from: pick((sim.state.packs[0]?.pack.length ?? 0) + 1), ...(n && { n }) }]);
        expect(wrongWith(sim, true), `seed ${seed}, step ${i}`).toBeNull();
        expect(p.pack.length).toBeLessThanOrEqual(packSize(p));
        // Whoever puts the waterskin down keeps what they have, but gets no more.
        expect(drinksIn(p.pack)).toBeLessThanOrEqual(Math.max(drinks, mostDrinks(p)));
        expect(p.weapon === null || p.pack.some((s) => s.item === p.weapon)).toBe(true);
        expect(all(sim), `seed ${seed}, step ${i}`).toEqual(before);
        if (i % 20 === 7) {
          const open = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'a', 'b'))), 'b');
          if (!('state' in open)) throw new Error(open.problem);
          expect(hashState(open.state)).toBe(hashState(sim.state));
          sim = new Sim(open.state);
        }
      }
    }
  });
});

describe('a box that is taken down', () => {
  it('gives the waterskin first, so that no drink is left lying that there is room for', () => {
    const sim = bare(newGame({ seed: 1, peaceful: true }));
    sim.state.animals.length = 0;
    standAt(sim, FIELD.x, FIELD.y);
    const box = raise(sim, 'storage', FIELD.x + 1, FIELD.y);
    box.box = [one('cleanWater', 9), one('waterskin')];
    sim.state.player.pack = [];
    applyNow(sim, [{ type: 'dismantle', id: box.id }]);
    expect(drinksIn(sim.state.player.pack)).toBe(9);
    expect(sim.state.drops.filter((d) => d.item === 'cleanWater')).toEqual([]);
  });
});

describe('a game from before a pack could be opened', () => {
  it('knows the rest of a pack by what is not in it any more', () => {
    const old = (change: (s: GameState) => void): GameState => {
      const sim = beside(FOUND.slice(0, 2));
      const state = structuredClone(sim.state);
      state.v = 13;
      change(state);
      const open = openSave(JSON.parse(JSON.stringify(seal(state, 1, 'a', 'b'))), 'b');
      if (!('state' in open)) throw new Error(open.problem);
      return open.state;
    };
    expect(old(() => {}).packs[0]!.opened).toBeUndefined();
    expect(old((s) => void s.packs[0]!.pack.pop()).packs[0]!.opened).toBe(true);
  });
});
