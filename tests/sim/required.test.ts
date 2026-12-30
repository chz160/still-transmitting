import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gearWrong, KEY_GEAR } from '../../src/bot/keygear.ts';
import { failures } from '../../src/bot/report.ts';
import { play } from '../../src/bot/play.ts';
import { SITES } from '../../src/data/island.ts';
import { ITEMS, type ItemId } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import { NODES } from '../../src/data/nodes.ts';
import type { CaveId } from '../../src/data/places.ts';
import { RUIN } from '../../src/data/ruins.ts';
import { STRUCTURES } from '../../src/data/structures.ts';
import { REMEMBERED } from '../../src/data/survivors.ts';
import { PICKUP, PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { PACK_STACKS } from '../../src/sim/pack.ts';
import { openSave, seal, sumOf } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { spill } from '../../src/sim/systems/drops.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { whereabouts, type Whereabouts } from '../../src/sim/systems/required.ts';
import { endingOf } from '../../src/sim/systems/survivors.ts';
import type { AreaId, GameState, LostPack, Structure } from '../../src/sim/types.ts';
import { G } from '../../src/sim/world/area.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { atStage } from '../helpers/attention.ts';
import { clear, settle, standAt } from '../helpers/build.ts';
import { untilCell } from '../helpers/captive.ts';
import { found, heir, STEPS, store, toldBy } from '../helpers/heir.ts';
import { run, until } from '../helpers/inputs.ts';
import { ordeal } from '../helpers/ordeal.ts';
import { CAVE_IDS } from '../helpers/reach.ts';
import { die, next, plant, put, reload } from '../helpers/ruins.ts';

/** GAME_DESIGN section 7, rule 8: whatever happens, everything that it takes to finish can still be had. #31. */

const [COAST, PINES, FEN, RIDGE] = SITES as unknown as [typeof SITES[number], typeof SITES[number], typeof SITES[number], typeof SITES[number]];
const SAVES = 'tests/fixtures/saves';
const camps = [COAST, PINES, FEN, RIDGE];

/** Takes a thing out of the bag, to put it somewhere else. */
const without = (sim: Sim, item: ItemId): void => void (sim.state.player.pack = sim.state.player.pack.filter((o) => o.item !== item));
/** The only place where a thing is, by the game. */
const place = (sim: Sim, item: ItemId): Whereabouts => {
  const all = whereabouts(sim, item);
  expect(all, item).toHaveLength(1);
  return all[0]!;
};
const roomTile = (id: CaveId, room: number) => {
  const a = getArea(id);
  const t = [...a.cave!.rooms.keys()].find((o) => a.cave!.rooms[o] === 1 << room && !a.solid[o] && a.nodeAt[o]! < 0)!;
  return { x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 };
};
/** Out of whatever cave they are in. */
const goOutside = (sim: Sim): void => put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 0.5 });
/** The next one comes ashore, and everything has to be as the rule says, also after the game was closed. */
function lands(sim: Sim, why = ''): void {
  next(sim);
  expect(gearWrong(sim, { landed: true }), why).toBeNull();
  expect(gearWrong(reload(sim), { landed: true }), why).toBeNull();
}
/** Walls on these sides of a tile, of whoever is alive. */
const around = (sim: Sim, at: { x: number; y: number }, sides: readonly (readonly [number, number])[]): Structure[] => {
  const all = sides.map(([dx, dy]) => plant(sim, 'stoneWall', at.x + dx, at.y + dy));
  sim.base.refresh();
  return all;
};
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const RING = [...SIDES, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

describe('the check of what it takes to finish', () => {
  it.each<[string, (sim: Sim) => void, RegExp]>([
    ['one that is gone', (sim) => without(sim, 'lantern'), /^the lantern is nowhere any more$/],
    ['one that is there twice', (sim) => void sim.state.player.pack.push({ item: 'machete', n: 1 }), /^there are 2 of the machete: player\.pack/],
    ['two in one stack', (sim) => void (sim.state.player.pack[0]!.n = 2), /^there are 2 of the machete/],
    ['one that a thief has', (sim) => {
      without(sim, 'machete');
      spawnKept(sim, 'watcher', PINES.x, PINES.y).loot = { item: 'machete', n: 1 };
    }, /^the machete is at kept\.0\.loot, where nobody gets at it$/],
    ['one that is written down as missing from a box', (sim) => {
      without(sim, 'machete');
      put(sim, 'island', { x: PINES.x + 3.5, y: PINES.y + 0.5 });
      plant(sim, 'storage', PINES.x, PINES.y, { box: [], taken: { item: 'machete', n: 1 } });
    }, /^the machete is at structures\.0\.taken/],
    // Whatever is added to the state one day, and however it is called there.
    ['one in a place that nobody has told it of', (sim) => {
      without(sim, 'machete');
      (sim.state as GameState & { boat: unknown }).boat = { hold: [{ item: 'machete', n: 1 }] };
    }, /^the machete is at boat\.hold\.0/],
    ['one that only a note still speaks of', (sim) => {
      without(sim, 'machete');
      sim.state.player.lost = { pack: 1, carried: [{ item: 'machete', n: 1 }] } as never;
    }, /^the machete is nowhere any more$/],
    ['one that lies out at sea', (sim) => {
      without(sim, 'machete');
      sim.state.drops.push({ id: sim.id(), area: 'island', x: 2.5, y: 2.5, item: 'machete', n: 1, delay: 0 });
    }, /^nobody gets to the machete at drops\.0/],
    ['the pick behind the rubble that it takes the pick to break', (sim) => {
      without(sim, 'steelPick');
      sim.state.nodes.island = {};
      sim.state.drops.push({ id: sim.id(), area: 'sump', ...getArea('sump').spawn, item: 'steelPick', n: 1, delay: 0 });
    }, /^nobody gets to the steelPick at drops\.0/],
    ['the mask behind the spores', (sim) => {
      without(sim, 'filterMask');
      sim.state.drops.push({ id: sim.id(), area: 'sump', ...roomTile('sump', 4), item: 'filterMask', n: 1, delay: 0 });
    }, /^nobody gets to the filterMask at drops\.0/],
  ])('finds %s', (_, what, says) => {
    const sim = found(1);
    expect(gearWrong(sim)).toBeNull();
    what(sim);
    expect(gearWrong(sim)).toMatch(says);
  });

  it('knows that a hand gets over the spores to the mask, which somebody inside with a full bag has put down on a heap outside them', () => {
    const sim = found(3);
    const { player: p } = sim.state;
    const spores = getArea('sump').nodes.find((n) => n.kind === 'spores')!;
    put(sim, 'sump', { x: spores.x, y: spores.y - 0.85 });
    p.pack.push(...(['wood', 'stone', 'fibre', 'leaves', 'hide', 'rope', 'scrap', 'resin', 'feather'] as const).map((item) => ({ item, n: ITEMS[item].stack })));
    expect(p.pack).toHaveLength(PACK_STACKS);
    const heap: LostPack = { id: sim.id(), area: 'sump', x: spores.x, y: spores.y + 0.9, pack: [{ item: 'bandage', n: 5 }], weapon: null, quick: null };
    sim.state.packs = [heap];
    const press = () => {
      const seen: string[] = [];
      until(sim, 1, () => (seen.push(...sim.events.map((e) => e.type)), false), () => ({ action: sim.state.tick % 15 < 5 }));
      return seen;
    };
    expect(press()).toContain('openPack');
    applyNow(sim, [{ type: 'stash', id: heap.id, from: p.pack.findIndex((o) => o.item === 'filterMask') }]);
    expect(place(sim, 'filterMask')).toMatchObject({ in: 'heap' });
    // They are shut in there without it, and it lies on the other side.
    run(sim, 1, { move: { x: 0, y: 1 } });
    expect(p.y).toBeLessThan(spores.y);
    expect(gearWrong(sim)).toBeNull();
    // And that is so: the same button gives it back.
    press();
    expect(place(sim, 'filterMask')).toMatchObject({ in: 'bag' });
    // Two steps farther off it would be out of reach for good.
    without(sim, 'filterMask');
    heap.pack = [{ item: 'filterMask', n: 1 }];
    if (!sim.state.packs.includes(heap)) sim.state.packs.push(heap);
    expect(gearWrong(sim)).toBeNull();
    heap.y += 1;
    expect(gearWrong(sim)).toMatch(/^nobody gets to the filterMask at packs\.0/);
    // A loose one is picked up the same way, but nobody gets around the rock beside the gap.
    sim.state.packs = [];
    const d = { id: sim.id(), area: 'sump' as const, x: spores.x, y: spores.y + 0.9, item: 'filterMask' as const, n: 1, delay: 0 };
    sim.state.drops.push(d);
    expect(gearWrong(sim)).toBeNull();
    d.x += 1.2;
    expect(gearWrong(sim)).toMatch(/^nobody gets to the filterMask at drops\./);
  });

  it.each([['in the passage before the spores', 1], ['in the room behind them', -1]] as const)('says of a heap on the other side of the spores what the button says of it, for somebody who stands %s', (_, side) => {
    const sim = found(3);
    const { player: p } = sim.state;
    const spores = getArea('sump').nodes.find((n) => n.kind === 'spores')!;
    without(sim, 'filterMask');
    const heap: LostPack = { id: sim.id(), area: 'sump', x: 0, y: 0, pack: [{ item: 'filterMask', n: 1 }], weapon: null, quick: null };
    sim.state.packs = [heap];
    const near = NODES.spores.radius + PLAYER.radius + 0.001;
    /** Whether the button is for the heap anywhere right before the spores. */
    const pressed = () => [-0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15, 0.2].some((dx) => {
      put(sim, 'sump', { x: spores.x + dx, y: spores.y + side * near });
      p.facing = Math.atan2(heap.y - p.y, heap.x - p.x);
      const t = pickTarget(sim);
      return t?.verb === 'recover' && t.lost === heap;
    });
    const says: Record<string, boolean> = {};
    const is: Record<string, boolean> = {};
    // 1.1 behind the middle of the spores is as far as the hand gets, so 1.2 is only too far, with nothing in the way.
    for (const dy of [0.8, 0.91, 1, 1.2, 1.4]) for (const dx of [-0.9, -0.7, -0.67, -0.64, -0.5, -0.3, -0.15, 0, 0.15, 0.3, 0.5, 0.64, 0.67, 0.7, 0.9]) {
      Object.assign(heap, { x: spores.x + dx, y: spores.y - side * dy });
      const a = getArea('sump');
      if (a.ground[Math.floor(heap.y) * a.w + Math.floor(heap.x)] === G.wall) continue;
      is[`${dx}, ${dy}`] = pressed();
      says[`${dx}, ${dy}`] = gearWrong(sim) === null;
    }
    expect(says).toEqual(is);
    expect(is).toMatchObject({ '0, 1': true, '0, 1.2': false });
    // Only the room is wide enough for a heap that lies to one side.
    if (side > 0) expect(is).toMatchObject({ '0.5, 1': true, '-0.64, 0.91': true, '0.9, 0.8': false });
  });

  it('asks for more in the moment of a landing: nothing behind a wall, and nothing where only a tool leads', () => {
    const sim = found(1);
    without(sim, 'machete');
    const box = plant(sim, 'storage', PINES.x, PINES.y, { box: [{ item: 'machete', n: 1 }] });
    sim.base.refresh();
    expect(gearWrong(sim, { landed: true })).toBeNull();
    // The check looks around a single tile (`canTake`). A larger box would need another one.
    expect(STRUCTURES[box.kind].size).toEqual([1, 1]);
    const walls = around(sim, box, SIDES);
    // Whoever has built that can take it down again, so for them nothing is wrong.
    expect(gearWrong(sim)).toBeNull();
    expect(gearWrong(sim, { landed: true })).toMatch(/^the machete is out of reach of bare hands, at structures\.0\.box\.0/);
    walls[0]!.kind = 'gate';
    sim.base.refresh();
    expect(gearWrong(sim, { landed: true })).toBeNull();
  });

  it('ends a game of the bot, which makes the whole run fail', () => {
    const r = play({
      seed: 1, days: 1, area: 'test',
      each: ({ state }) => {
        if (state.tick === 20 * TICK_RATE) state.caves.tidewell = { rooms: 1, laid: ['machete', 'lantern'] };
      },
    });
    expect(r.broken).toMatch(/^the machete is nowhere any more \(tick \d+\)$/);
    expect(failures([r], 0).join()).toMatch(/the machete is nowhere any more/);
    const twice = play({
      seed: 1, days: 1, area: 'test',
      each: ({ state }) => {
        if (state.tick === 20 * TICK_RATE) state.player.pack.push({ item: 'machete', n: 1 });
      },
    });
    expect(twice.broken).toMatch(/^there are 2 of the machete/);
  });

  it('asks a game of the bot for more after every death: a thing that a landing leaves behind walls ends it', () => {
    /** The bot dies on its first day, and the machete is in a box at home, with walls on so many sides. They come after the game has looked after everything, as if it had forgotten to. */
    const after = (sides: typeof SIDES | []) => {
      let landings = 0;
      const r = play({
        seed: 1, days: 1,
        each: (sim) => {
          const { state: s } = sim;
          if (s.tick !== 20 * TICK_RATE) return;
          s.caves.tidewell = { rooms: 1, laid: ['machete'] };
          clear(sim, PINES.x, PINES.y, 4);
          const box = plant(sim, 'storage', PINES.x, PINES.y, { box: [{ item: 'machete', n: 1 }] });
          Object.assign(s.player, { captured: true, hp: 0.001 });
          s.player.needs.thirst = 0;
          const emit = sim.emit.bind(sim);
          sim.emit = (e) => {
            emit(e);
            if (e.type !== 'landed') return;
            landings++;
            // The box has to stand for this, and nearly half of them do not.
            if (!s.structures.includes(box)) throw new Error('the box fell');
            around(sim, box, sides);
          };
        },
      });
      expect(landings).toBe(1);
      return r;
    };
    expect(after([]).broken).toBeNull();
    // Somebody alive could take the walls down, so it takes the strict question to notice.
    const r = after(SIDES);
    expect(r).toMatchObject({ survivors: 2, broken: expect.stringMatching(/^the machete is out of reach of bare hands, at structures\.0\.box\.0 .*\(tick \d+\)$/) });
    expect(failures([r], 0).join()).toMatch(/out of reach of bare hands/);
  });
});

describe('what it takes to finish', () => {
  it('stays in the pile beside the cell when its owner never came back for it, and the next one takes it from there', () => {
    for (const again of [false, true]) {
      let sim = found(2);
      put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 0.5 });
      defeat(sim, 'kept');
      untilCell(sim);
      for (const item of KEY_GEAR) expect(place(sim, item)).toMatchObject({ in: 'heap', area: 'tidewell' });
      const pile = structuredClone(sim.state.packs);
      sim = reload(sim);
      if (again) {
        // They have got out with empty hands, and die far from there.
        put(sim, 'island', { x: RIDGE.x + 0.5, y: RIDGE.y + 0.5 });
        Object.assign(sim.state.player, { held: false });
      }
      die(sim);
      lands(sim);
      expect(sim.state.packs.find((k) => k.id === pile[0]!.id)).toMatchObject({ x: pile[0]!.x, y: pile[0]!.y, pack: pile[0]!.pack });
      sim.state.kept = [];
      put(sim, 'tidewell', { x: pile[0]!.x, y: pile[0]!.y });
      until(sim, 3, () => sim.state.player.pack.some((o) => o.item === 'machete'), () => ({ action: sim.state.tick % 10 < 5 }));
      for (const item of KEY_GEAR) expect(place(sim, item)).toMatchObject({ in: 'bag' });
    }
  });

  it('stays where it was put down as long as somebody can get there, and never grows old', () => {
    const sim = found(2);
    put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 0.5 });
    applyNow(sim, KEY_GEAR.map((item) => ({ type: 'drop', item, count: 1 })));
    const lying = KEY_GEAR.map((item) => place(sim, item));
    expect(lying.every((o) => o.in === 'loose')).toBe(true);
    sim.state.tick += 40 * TIME.day * TICK_RATE;
    put(sim, 'island', { x: RIDGE.x + 0.5, y: RIDGE.y + 0.5 });
    run(sim, 2);
    die(sim);
    lands(sim);
    expect(KEY_GEAR.map((item) => place(sim, item))).toEqual(lying);
  });

  it.each<[string, (sim: Sim) => void]>([
    ['behind walls on all sides', (sim) => void around(sim, PINES, RING)],
    // There is a way past each corner, but no hand gets around it.
    ['with a wall on each side and only the corners free', (sim) => void around(sim, PINES, SIDES)],
  ])('is back at its source if it was put down %s, and nobody has opened that', (_, close) => {
    let moved = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const sim = found(seed);
      clear(sim, PINES.x, PINES.y, 9);
      put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 6.5 });
      without(sim, 'machete');
      sim.state.drops.push({ id: sim.id(), area: 'island', x: PINES.x + 0.5, y: PINES.y + 0.5, item: 'machete', n: 1, delay: 0 });
      close(sim);
      die(sim);
      lands(sim, `seed ${seed}`);
      const now = place(sim, 'machete');
      // Some of the walls fall in most games, and then it lies as well as before.
      if (now.in === 'loose') expect(now).toMatchObject({ x: PINES.x + 0.5, y: PINES.y + 0.5 });
      else {
        expect(now).toMatchObject({ in: 'source', area: 'tidewell' });
        moved++;
      }
    }
    expect(moved).toBeGreaterThan(0);
  });

  it('can be fetched again by whoever has put the mask down in the Choir and gone out, for as long as it lies there', () => {
    const sim = found(3);
    const p = sim.state.player;
    const press = () => ({ action: sim.state.tick % 40 < 34 });
    const { mouth } = getArea('island').places.find((o) => o.id === 'choir')!;
    const goIn = () => {
      standAt(sim, mouth!.x, mouth!.y + 1.2, -Math.PI / 2);
      return until(sim, 8, () => p.area === 'choir', press);
    };
    expect(goIn()).toBeGreaterThanOrEqual(0);
    applyNow(sim, [{ type: 'drop', item: 'filterMask', count: 1 }]);
    const { x, y } = place(sim, 'filterMask');
    standAt(sim, getArea('choir').spawn.x, getArea('choir').spawn.y, Math.PI / 2);
    expect(until(sim, 8, () => p.area === 'island', press)).toBeGreaterThanOrEqual(0);
    expect(gearWrong(sim)).toBeNull();
    expect(gearWrong(reload(sim))).toBeNull();
    expect(goIn()).toBeGreaterThanOrEqual(0);
    standAt(sim, x, y);
    expect(until(sim, 3, () => p.pack.some((o) => o.item === 'filterMask'), press)).toBeGreaterThanOrEqual(0);
    // Without it, and with nothing of theirs in there, they stay outside.
    goOutside(sim);
    without(sim, 'filterMask');
    expect(goIn()).toBe(-1);
  });

  it('is back at its source if it was put down behind the spores, which close again behind whoever has the mask', () => {
    const sim = found(3);
    without(sim, 'filterMask');
    without(sim, 'modulator');
    sim.state.drops.push({ id: sim.id(), area: 'choir', ...roomTile('choir', 1), item: 'filterMask', n: 1, delay: 0 });
    sim.state.drops.push({ id: sim.id(), area: 'sump', ...roomTile('sump', 4), item: 'modulator', n: 1, delay: 0 });
    die(sim);
    lands(sim);
    expect(place(sim, 'filterMask')).toMatchObject({ in: 'source', area: 'sump' });
    expect(place(sim, 'modulator')).toMatchObject({ in: 'source', area: 'sump' });
  });

  it('is never looted from a base that becomes a ruin, whether its box stands or falls, and is back at its source if nobody gets to it', () => {
    const seen = { box: 0, loose: 0, source: 0 };
    let emptied = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const sim = found(seed);
      clear(sim, FEN.x, FEN.y, 9);
      put(sim, 'island', { x: FEN.x + 0.5, y: FEN.y + 6.5 });
      sim.state.player.pack = [];
      // One box is open to everybody, and each of the others has walls on all sides.
      plant(sim, 'storage', FEN.x - 4, FEN.y, { box: [{ item: 'wood', n: 9 }, { item: 'lantern', n: 1 }, { item: 'stone', n: 9 }, { item: 'steelPick', n: 1 }] });
      const closed = (['machete', 'filterMask', 'modulator'] as const).map((item, i) => {
        const at = { x: FEN.x + 2, y: FEN.y - 4 + 4 * i };
        around(sim, at, SIDES);
        return { item, box: plant(sim, 'storage', at.x, at.y, { box: [{ item: 'wood', n: 1 }, { item, n: 1 }] }) };
      });
      sim.base.refresh();
      die(sim);
      lands(sim, `seed ${seed}`);
      for (const item of ['lantern', 'steelPick'] as const) expect(place(sim, item).in, `${item}, seed ${seed}`).toMatch(/box|loose/);
      for (const item of KEY_GEAR) seen[place(sim, item).in as keyof typeof seen]++;
      for (const { item, box } of closed) emptied += Number(sim.state.structures.some((o) => o.id === box.id) && place(sim, item).in === 'source');
    }
    for (const [how, n] of Object.entries(seen)) expect(n, how).toBeGreaterThan(5);
    // Out of a box that stands as well, not only from under one that fell.
    expect(emptied).toBeGreaterThan(0);
  });

  it('is back at its source when the oldest ruin falls, in the box and out of it, and so it is when its owner is forgotten', () => {
    let inBox = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const sim = found(seed);
      const ruin = () => {
        const site = camps[sim.state.player.nth % 4]!;
        const [x, y] = [site.x - 4 + 2 * sim.state.player.nth, site.y];
        clear(sim, x, y, 2);
        put(sim, 'island', { x: x + 0.5, y: y + 1.5 });
        return plant(sim, 'storage', x, y, { box: [{ item: 'wood', n: 4 }] });
      };
      // Enough of them, or none might stand.
      const all = [0, 1, 2, 3, 4].map(ruin);
      all[0]!.box!.push(...sim.state.player.pack);
      sim.state.player.pack = [];
      sim.base.refresh();
      const nth = sim.state.player.nth;
      const from = all[0]!.id;
      die(sim);
      lands(sim);
      const stood = sim.state.structures.some((o) => o.id === from);
      for (const item of KEY_GEAR) expect(place(sim, item).in).toBe(stood ? 'box' : 'loose');
      for (let i = 0; i < RUIN.most; i++) {
        expect(sim.state.fallen.find((f) => f.nth === nth)!.left).toBe('ruin');
        for (const item of KEY_GEAR) expect(place(sim, item).in, `${i + 1} after it`).toBe(stood ? 'box' : 'loose');
        for (let k = 0; k < 5; k++) ruin();
        sim.base.refresh();
        die(sim);
        lands(sim, `seed ${seed}, ${i + 2}`);
      }
      expect(sim.state.fallen.find((f) => f.nth === nth)!.left).toBe('grave');
      // One that lay beside the box was no part of the ruin, and is still there.
      for (const item of KEY_GEAR) expect(place(sim, item).in).toBe(stood ? 'source' : 'loose');
      inBox += Number(stood);
    }
    expect(inBox).toBeGreaterThan(0);
    const sim = found(1);
    put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 3.5 });
    clear(sim, PINES.x, PINES.y, 4);
    for (const dx of [0, 2, 4, -2, -4]) plant(sim, 'storage', PINES.x + dx, PINES.y, { box: dx ? [] : structuredClone(sim.state.player.pack) });
    sim.state.player.pack = [];
    sim.base.refresh();
    die(sim);
    lands(sim);
    // Nobody after them builds anything, so theirs would stand for ever.
    for (let i = 0; i < REMEMBERED; i++) {
      put(sim, 'island', { x: RIDGE.x + 0.5, y: RIDGE.y + 0.5 });
      die(sim);
      lands(sim, `forgotten after ${i}`);
    }
    expect(sim.state.fallen.some((f) => f.nth === 1)).toBe(false);
    for (const item of KEY_GEAR) expect(place(sim, item).in).toMatch(/source|loose/);
  });

  it.each(readdirSync(SAVES).filter((f) => !f.includes('shape')))('is all there in a game from an older version, and stays so: %s', (file) => {
    const old = JSON.parse(readFileSync(`${SAVES}/${file}`, 'utf8')) as GameState;
    const load = () => {
      const game = structuredClone(old);
      // The stored games were put together by hand. They say that caves have been laid out, and hold nothing of what lay there.
      for (const [area, { laid }] of Object.entries(game.caves ?? {})) {
        for (const { item, x, y } of getArea(area as CaveId).cave!.gear) if (laid.includes(item)) game.drops.push({ id: game.nextId++, area: area as CaveId, x, y, item, n: 1, delay: 0 });
      }
      const open = openSave(seal(game, 1, 'a', 'b'), 'b');
      if (!('state' in open)) throw new Error(open.problem);
      return new Sim(open.state);
    };
    const sim = load();
    expect(gearWrong(sim)).toBeNull();
    for (let i = 0; i < 2; i++) {
      die(sim);
      lands(sim, `${i}`);
    }
    if (file.includes('island')) ordeal(Number(/\d+/.exec(file)![0]), 12, { from: load() });
  });

  it('is not left inside a rock that a new version of the map has put there, wherever the player is', () => {
    for (const on of ['island', 'tidewell'] as AreaId[]) {
      const sim = found(1);
      without(sim, 'machete');
      const a = getArea('island');
      const deep = [...a.ground.keys()].find((t) => a.solid[t] && [1, -1, a.w, -a.w, a.w + 1, a.w - 1, 1 - a.w, -1 - a.w].every((d) => a.solid[t + d]))!;
      sim.state.drops.push({ id: sim.id(), area: 'island', x: (deep % a.w) + 0.5, y: Math.floor(deep / a.w) + 0.5, item: 'machete', n: 1, delay: 0 });
      put(sim, on, on === 'island' ? sim.state.player : getArea(on).spawn);
      const saved = seal(sim.state, 1, 'a', 'b');
      saved.land.island = 'as it was before';
      const open = openSave({ ...saved, sum: sumOf(saved) }, 'b');
      if (!('state' in open)) throw new Error(open.problem);
      expect(gearWrong(new Sim(open.state)), on).toBeNull();
    }
  });

  it('falls out of a box where the box was, also when the player is on another map', () => {
    const sim = found(1);
    put(sim, 'tidewell', getArea('tidewell').spawn);
    const a = getArea('island');
    // Between walls, where nothing can lie.
    const t = [...a.ground.keys()].find((o) => a.solid[o] && a.solid[o + 1] && a.solid[o - 1] && a.solid[o + a.w] && a.solid[o - a.w])!;
    const at = { x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 };
    spill(sim, 'island', at.x, at.y, 'wood', 1, PICKUP.delay);
    const d = sim.state.drops.at(-1)!;
    expect(Math.hypot(d.x - at.x, d.y - at.y)).toBeLessThan(1);
  });
});

describe('whoever comes next', () => {
  /** Dies here with all that they have, and gives back what the next one is told. */
  const dies = (sim: Sim) => {
    die(sim);
    const ending = endingOf(sim);
    lands(sim);
    return toldBy(sim, ending);
  };

  it.each<[string, CaveId, ItemId, CaveId, (sim: Sim) => void]>([
    ['on the ridge', 'tidewell', 'machete', 'rootcellar', (sim) => put(sim, 'island', { x: RIDGE.x + 0.5, y: RIDGE.y + 0.5 })],
    ['in the last room of the Rootcellar', 'rootcellar', 'steelPick', 'sump', (sim) => put(sim, 'rootcellar', roomTile('rootcellar', 3))],
    ['behind the spores of the Sump', 'sump', 'filterMask', 'choir', (sim) => put(sim, 'sump', roomTile('sump', 4))],
    ['in the cell, with everything still in the pile', 'tidewell', 'machete', 'rootcellar', (sim) => {
      put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 0.5 });
      defeat(sim, 'kept');
      untilCell(sim);
    }],
  ])('finds the way into the next cave with their own thumbs and what they are told, after a death %s', (_, been, needs, to, where) => {
    const sim = found(1, been);
    where(sim);
    const told = dies(sim);
    expect(told.bags).toHaveLength(1);
    const { seconds, through, log } = heir(sim, told, needs, to);
    expect(seconds, log.slice(-8).join('\n')).toBeGreaterThan(0);
    expect(through.at(-1)).toBe(to);
  });

  it.each(STEPS)('finds the $needs for the $to in the box of a ruin, or beside it if that has fallen, by the signal alone', { timeout: 60_000 }, ({ been, needs, to }) => {
    const left = new Set(['box', 'loose']);
    for (let seed = 1; left.size && seed <= 30; seed++) {
      const sim = found(seed, been);
      const home = camps[seed % 4]!;
      const away = camps[(seed + 2) % 4]!;
      store(sim, home);
      // The page also says where they died. That must be no help.
      put(sim, 'island', { x: away.x + 0.5, y: away.y + 0.5 });
      const told = dies(sim);
      const now = place(sim, needs);
      if (!left.delete(now.in)) continue;
      expect(now).toMatchObject({ area: 'island' });
      expect(Math.hypot(now.x - home.x, now.y - home.y)).toBeLessThan(3);
      expect(told.bags).toEqual([]);
      // Somebody who does not hear it stays on the shore, so it is nothing else that has led them there.
      expect(heir(reload(sim), told, needs, to, { seed, days: 0.5, deaf: true }).seconds).toBe(-1);
      const { seconds, through, log } = heir(sim, told, needs, to, { seed });
      expect(seconds, `${now.in}, seed ${seed}\n${log.slice(-8).join('\n')}`).toBeGreaterThan(0);
      expect(through).toEqual([to]);
    }
    expect([...left]).toEqual([]);
  });

  it('finds it at its source, like the first of them, when nobody can tell them of it', () => {
    const sim = found(1, 'tidewell');
    sim.state.player.pack = [];
    sim.state.drops.push({ id: sim.id(), area: 'choir', ...getArea('choir').spawn, item: 'machete', n: 1, delay: 0 }, { id: sim.id(), area: 'choir', ...getArea('choir').spawn, item: 'lantern', n: 1, delay: 0 });
    const told = dies(sim);
    expect(told.bags).toEqual([]);
    const { seconds, through, log } = heir(sim, told, 'machete', 'rootcellar');
    expect(seconds, log.slice(-8).join('\n')).toBeGreaterThan(0);
    expect(through).toEqual(['tidewell', 'rootcellar']);
  });

  it('has everything within reach after a real raid, whether it takes them or kills them', { timeout: 120_000 }, () => {
    const died = { taken: 0, dead: 0 };
    for (let seed = 1; seed <= 6; seed++) {
      const sim = newGame({ seed, area: 'island' });
      const s = sim.state;
      Object.assign(s, { animals: [], gone: [], caves: found(seed).state.caves, nodes: found(seed).state.nodes });
      s.tick = Math.round((3 * TIME.day + TIME.duskStarts - 1 - TIME.start) * TICK_RATE);
      atStage(sim, 'raid', 90);
      const site = camps[seed % 4]!;
      const { home } = settle(sim, site);
      const box = home.find((o) => o.box);
      expect(box).toBeDefined();
      box!.box = [{ item: 'wood', n: 30 }, { item: 'lantern', n: 1 }, { item: 'modulator', n: 1 }];
      s.player.pack = [{ item: 'spear', n: 1 }, { item: 'machete', n: 1 }, { item: 'steelPick', n: 1 }, { item: 'filterMask', n: 1 }];
      // Every second one has been in the cell before.
      s.player.captured = seed % 2 === 0;
      const free = [[1.5, 0.5], [-0.5, 0.5], [0.5, 1.5], [0.5, -0.5]].map(([dx, dy]) => ({ x: box!.x + dx!, y: box!.y + dy! })).find((o) => sim.paths.open(sim.area, Math.floor(o.x), Math.floor(o.y), 'player'))!;
      standAt(sim, free.x, free.y);
      let came = false;
      const fell = until(sim, 500, () => {
        came ||= sim.events.some((e) => e.type === 'raid');
        if (s.tick % 30 === 0) expect(gearWrong(sim), `seed ${seed}`).toBeNull();
        Object.assign(s.player.needs, { hunger: 100, thirst: 100, warmth: 100 });
        return s.player.defeated;
      });
      expect(fell, `seed ${seed}`).toBeGreaterThan(0);
      expect(came, `seed ${seed}`).toBe(true);
      expect(gearWrong(sim)).toBeNull();
      if (seed % 2) {
        untilCell(sim);
        expect(gearWrong(sim)).toBeNull();
        died.taken++;
      } else died.dead++;
      die(sim);
      lands(sim, `seed ${seed}`);
    }
    expect(died).toEqual({ taken: 3, dead: 3 });
  });

  it('can go on wherever and whenever the last one fell, in every room and every doorway of every cave', { timeout: 120_000 }, () => {
    let doorways = 0;
    for (const id of CAVE_IDS) {
      const a = getArea(id);
      const { rooms } = a.cave!;
      const kinds = [...new Set(rooms)].filter(Boolean);
      for (const bits of kinds) {
        const t = [...rooms.keys()].find((o) => rooms[o] === bits && !a.solid[o] && a.nodeAt[o]! < 0);
        if (t === undefined) continue;
        if (bits & (bits - 1)) doorways++;
        let sim = found(1);
        put(sim, id, { x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 });
        sim = reload(sim);
        die(sim);
        lands(sim, `${id}, rooms ${bits.toString(2)}`);
        // And again before anybody has picked anything up, on the way there.
        put(sim, 'island', { x: mouthOf(id).x, y: mouthOf(id).y + 1 });
        die(sim);
        lands(sim, `${id}, rooms ${bits.toString(2)}, and again`);
      }
    }
    expect(doorways).toBeGreaterThan(8);
  });

  // Nothing was wrong with these games: the hand that plays them walked out of the cave instead of picking up, passed spores without the mask, or stood in a wall that it had just built.
  it.each([87, 137, 189, 270, 303, 1140, 2718])('finds nothing wrong in game %i, where only the check itself used to fail', { timeout: 60_000 }, (seed) => {
    expect(() => ordeal(seed, 60)).not.toThrow();
  });

  it('is never without a way to finish, in games in which everything happens in any order', { timeout: 240_000 }, () => {
    const did: Record<string, number> = {};
    for (let seed = 1; seed <= 8; seed++) for (const [what, n] of Object.entries(ordeal(seed, 45).did)) did[what] = (did[what] ?? 0) + n;
    // Or it would prove nothing.
    for (const what of ['gather', 'die', 'taken', 'pile', 'reload', 'new map', 'stash', 'take down', 'move', 'break', 'satchel', 'build', 'in']) expect(did[what] ?? 0, `${what} in ${JSON.stringify(did)}`).toBeGreaterThan(0);
  });
});
