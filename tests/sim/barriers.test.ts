import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { ITEMS, type ItemId } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import { NODES } from '../../src/data/nodes.ts';
import { NOISE } from '../../src/data/noise.ts';
import { BARRIERS, PLACES, type Barrier, type CaveId } from '../../src/data/places.ts';
import { HARVEST } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { openSave, seal } from '../../src/sim/save.ts';
import { Rng } from '../../src/sim/rng.ts';
import { Sim } from '../../src/sim/sim.ts';
import { isBarred } from '../../src/sim/systems/puzzles.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { canPlace } from '../../src/sim/systems/structures.ts';
import { rob } from '../../src/sim/systems/theft.ts';
import { goThrough, shutBy } from '../../src/sim/systems/ways.ts';
import type { AreaId, SimEvent } from '../../src/sim/types.ts';
import type { MapNode } from '../../src/sim/world/area.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { raise, standAt } from '../helpers/build.ts';
import { untilCell } from '../helpers/captive.ts';
import { run, until } from '../helpers/inputs.ts';
import { CAVE_IDS, explore, finishes, flood, KEY_GEAR } from '../helpers/reach.ts';

const KEY: Record<Barrier, ItemId> = { growth: 'machete', rubble: 'steelPick', spores: 'filterMask' };
const press = { action: true };

/** A game on the island with some things in the bag, and nobody about. */
function game(...pack: ItemId[]): Sim {
  const sim = newGame({ seed: 1, area: 'island', peaceful: true });
  sim.state.animals = [];
  sim.state.gone = [];
  sim.state.tick = 2 * TIME.day * 30;
  Object.assign(sim.state.player, { pack: pack.map((item) => ({ item, n: 1 })), weapon: null });
  return sim;
}
function put(sim: Sim, area: AreaId, x: number, y: number, facing: number): void {
  if (sim.state.player.area !== area) {
    sim.state.player.area = area;
    sim.paths.prepare(sim.area);
  }
  standAt(sim, x, y, facing);
}
const reload = (sim: Sim): Sim => {
  const open = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'a', 'b'))), 'b');
  if (!('state' in open)) throw new Error(open.problem);
  return new Sim(open.state);
};

/** Every barrier that there is: where it stands, and from where one comes to it, by the way out from there. */
interface At { name: string; area: AreaId; node: MapNode; barrier: Barrier; from: { x: number; y: number; dx: number; dy: number }[] }
const BARRED: At[] = (['island', ...CAVE_IDS] as const).flatMap((area) => {
  const a = getArea(area);
  return a.nodes.filter((n) => NODES[n.kind].barrier).map((node): At => {
    const sides = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([dx, dy]) => area !== 'island' ? a.cave!.rooms[node.tile + dx + dy * a.w]! && !a.solid[node.tile + dx + dy * a.w] : dy > 0);
    return { name: `${area} ${node.name}`, area, node, barrier: NODES[node.kind].barrier!, from: sides.map(([dx, dy]) => ({ x: node.x + dx * 1.15, y: node.y + dy * 1.15, dx, dy })) };
  });
});
const STROKES = BARRED.filter((b) => b.barrier !== 'spores');

/** How far the player is past the middle of a barrier, seen from the side that they came from. */
const past = (sim: Sim, { node }: At, s: At['from'][number]) => (node.x - sim.state.player.x) * s.dx + (node.y - sim.state.player.y) * s.dy;

describe('a barrier', () => {
  it('stands where the design says, each under a name that stays when a map changes', () => {
    expect(BARRED.map((b) => `${b.name}: ${b.barrier}`).sort()).toEqual([
      'island rootcellar: growth', 'island sump: rubble', 'rootcellar 0-6: growth', 'rootcellar 4-5: rubble', 'sump 0-6: rubble', 'sump 3-4: spores',
    ]);
    expect(CAVE_IDS.map((id) => PLACES[id].cave)).toEqual(['open', 'growth', 'rubble', 'spores']);
    for (const b of Object.keys(BARRIERS) as Barrier[]) expect((Object.keys(ITEMS) as ItemId[]).filter((id) => ITEMS[id].tool?.clears === b)).toEqual([KEY[b]]);
    // Those in a cave have two sides, and both are a way to come to it.
    for (const b of BARRED) expect(b.from.length, b.name).toBe(b.area === 'island' ? 1 : 2);
  });

  it.each(BARRED)('$name answers whoever tries and lets nobody past without that: not walking, running, pressing, dodging, nor after a reload, and nothing thrown', (b) => {
    for (const side of b.from) {
      // Everything but the one thing. Tools for the same kind of work do not do.
      const rest = [...KEY_GEAR, 'stoneAxe', 'stonePick', 'spear', 'torch'].filter((id) => id !== KEY[b.barrier]) as ItemId[];
      let sim = game(...rest);
      put(sim, b.area, side.x, side.y, Math.atan2(-side.dy, -side.dx));
      run(sim, 0.1);
      sim.state.kept = [];
      expect(pickTarget(sim)).toMatchObject({ verb: NODES[b.node.kind].harvest, node: b.node.tile, obstacle: b.barrier });
      const said: SimEvent[] = [];
      const go = { x: -side.dx, y: -side.dy };
      const rng = Rng.seeded(b.node.tile);
      for (let i = 0; i < 900; i++) {
        if (i === 450) sim = reload(sim);
        const turn = rng.range(-0.7, 0.7);
        const move = { x: go.x * Math.cos(turn) - go.y * Math.sin(turn), y: go.x * Math.sin(turn) + go.y * Math.cos(turn) };
        // Spores would be the end of whoever tries for so long, and this is about where they get to.
        sim.state.player.hp = 100;
        run(sim, 1 / 30, { move, action: i % 40 < 20, dodge: i % 35 === 0 });
        said.push(...sim.events);
        if (past(sim, b, side) >= -0.3) expect.fail(`got to ${past(sim, b, side)} at tick ${i}`);
        // Around the side of it neither.
        if (i % 90 === 0) standAt(sim, side.x, side.y, Math.atan2(-side.dy, -side.dx));
      }
      // Growth and rubble say something, spores are felt instead.
      expect(said.some((e) => e.type === 'refused' && e.why === b.barrier)).toBe(b.barrier !== 'spores');
      expect(said.some((e) => e.type === 'cough' && e.damage > 0)).toBe(b.barrier === 'spores');
      expect(said.some((e) => e.type === 'nodeHit' || e.type === 'entered')).toBe(false);
      expect(sim.nodeOn(sim.area, b.node.tile)).not.toBeNull();
      // What is put down stays on this side, or it could be something that is needed to get to the other.
      for (let i = 0; i < 40; i++) {
        standAt(sim, side.x - side.dx * 0.2, side.y - side.dy * 0.2, Math.atan2(-side.dy, -side.dx));
        sim.state.player.pack = [{ item: 'wood', n: 1 }];
        sim.state.drops = [];
        run(sim, 1 / 30, { commands: [{ type: 'drop', item: 'wood', count: 1 }] });
        const d = sim.state.drops.find((o) => o.item === 'wood')!;
        expect((b.node.x - d.x) * side.dx + (b.node.y - d.y) * side.dy).toBeLessThan(0);
      }
      for (const kind of ['wall', 'campfire', 'spikeTrap'] as const) expect(canPlace(sim, kind, Math.floor(b.node.x), Math.floor(b.node.y), 0)).not.toBeNull();
    }
  });

  it.each(STROKES)('$name gives way to its key gear in a few strokes that the Kept can hear, and never comes back', (b) => {
    for (const side of b.from) {
      let sim = game(KEY[b.barrier], 'spear');
      put(sim, b.area, side.x, side.y, Math.atan2(-side.dy, -side.dx));
      run(sim, 0.1);
      expect(pickTarget(sim)!.obstacle).toBeUndefined();
      const all: SimEvent[] = [];
      const gone = () => sim.nodeOn(sim.area, b.node.tile) === null;
      const took = until(sim, 10, () => (all.push(...sim.events), gone()), () => press);
      const { hp } = NODES[b.node.kind];
      expect(all.filter((e) => e.type === 'nodeHit')).toHaveLength(hp);
      expect(took).toBeLessThan(hp * HARVEST.swing + 1);
      // Long enough to be a decision while somebody is near.
      expect(took).toBeGreaterThan(2);
      const loud = b.barrier === 'growth' ? NOISE.cut : NOISE.rockBreak;
      expect(Math.max(...sim.state.noises.map((n) => n.radius), 0) >= loud || all.some((e) => e.type === 'nodeGone')).toBe(true);
      // The whole way through, and it stays that way: for good, after a reload, and for whoever is brought in and comes back.
      expect(until(sim, 3, () => past(sim, b, side) > 0.6 || sim.state.player.area !== b.area, ({ state: { tick } }) => ({ move: { x: -side.dx, y: -side.dy }, action: b.area === 'island' && tick % 10 < 5 }))).toBeGreaterThan(0);
      sim = reload(sim);
      sim.state.tick += 60 * TIME.day * 30;
      sim.regrow();
      if (sim.state.player.area !== 'tidewell') defeat(sim, 'kept');
      untilCell(sim);
      sim = reload(sim);
      expect(sim.state.nodes[b.area]![b.node.tile]).toEqual({ cleared: b.node.name });
      expect(sim.nodeOn(getArea(b.area), b.node.tile)).toBeNull();
      // Nothing of it is in what belongs to the survivor (#29).
      expect(JSON.stringify(sim.state.player)).not.toContain('cleared');
      if (b.area === 'island') expect(shutBy(sim, b.node.name as CaveId)).toBeNull();
    }
  });

  it('that is half cleared stays so, in a saved game too', () => {
    const b = BARRED.find((o) => o.name === 'island rootcellar')!;
    let sim = game('machete');
    const [side] = b.from;
    put(sim, b.area, side!.x, side!.y, Math.atan2(-side!.dy, -side!.dx));
    until(sim, 5, () => (sim.state.nodes.island?.[b.node.tile]?.hp ?? 9) === 3, () => press);
    sim = reload(sim);
    run(sim, 5);
    const hits: SimEvent[] = [];
    until(sim, 10, () => (hits.push(...sim.events.filter((e) => e.type === 'nodeHit')), sim.nodeOn(sim.area, b.node.tile) === null), () => press);
    expect(hits).toHaveLength(3);
  });

  it('of spores lets the mask through at any time, on the face of whoever has it in the bag, and stays for the others', () => {
    const b = BARRED.find((o) => o.barrier === 'spores')!;
    for (const side of b.from) {
      const sim = game('filterMask');
      put(sim, b.area, side.x, side.y, Math.atan2(-side.dy, -side.dx));
      const all: SimEvent[] = [];
      const go = (dir: number) => until(sim, 4, () => (all.push(...sim.events), past(sim, b, side) * dir > 0.9), () => ({ move: { x: -side.dx * dir, y: -side.dy * dir } }));
      expect(go(1)).toBeGreaterThan(0);
      expect(wrongWith(sim, true)).toBeNull();
      expect(sim.masked).toBe(true);
      expect(all.filter((e) => e.type === 'masked')).toHaveLength(1);
      expect(all.some((e) => e.type === 'playerHurt' || e.type === 'nodeHit' || e.type === 'nodeGone')).toBe(false);
      expect(go(-1)).toBeGreaterThan(0);
      // It goes off and on as they come and go, but that is not said each time.
      all.length = 0;
      for (let i = 0; i < 3; i++) {
        put(sim, b.area, side.x + side.dx * 5, side.y + side.dy * 5, 0);
        run(sim, 0.1);
        expect(sim.masked).toBe(false);
        put(sim, b.area, side.x, side.y, 0);
        run(sim, 0.1, () => (all.push(...sim.events), {}));
        expect(sim.masked).toBe(true);
      }
      expect([...all, ...sim.events].filter((e) => e.type === 'masked')).toEqual([]);
      sim.state.player.pack = [];
      run(sim, 0.1);
      expect(sim.masked).toBe(false);
      expect(pickTarget(sim)).toMatchObject({ verb: 'pass', obstacle: 'spores' });
      expect(go(1)).toBe(-1);
    }
  });

  it('of spores keeps everybody out of the Choir who has no mask, unless their pack is in there', () => {
    const { x, y } = mouthOf('choir');
    const sim = game('machete', 'steelPick');
    put(sim, 'island', x, y + 1, -Math.PI / 2);
    expect(pickTarget(sim)).toMatchObject({ verb: 'enter', obstacle: 'spores' });
    run(sim, 1, press);
    expect(sim.state.player.area).toBe('island');
    // The air has driven them back, and they come again.
    expect(sim.state.player.y).toBeGreaterThan(y + 1.5);
    put(sim, 'island', x, y + 1, -Math.PI / 2);
    expect(pickTarget(sim)).toMatchObject({ verb: 'enter', obstacle: 'spores' });
    sim.state.player.pack.push({ item: 'filterMask', n: 1 });
    run(sim, 0.2);
    expect(sim.masked).toBe(true);
    run(sim, 0.5, press);
    expect(sim.state.player.area).toBe('choir');
    expect(sim.masked).toBe(true);
    // In a box at home it is of no use there.
    goThrough(sim, 'choir');
    sim.state.player.pack = [];
    run(sim, 1, press);
    expect(sim.state.player.area).toBe('island');
  });
});

describe('the order of the key gear', () => {
  const FULL = [['lantern', 'machete'], ['steelPick'], ['filterMask'], ['modulator']];

  it('is machete, steel pick, filter mask: with each set of gear, everything that can be got to', () => {
    const { order, tiles } = explore(game());
    expect(order).toEqual(FULL);
    expect(Object.keys(tiles).sort()).toEqual([...CAVE_IDS].sort());
    expect(finishes(game())).toBe(true);
  });

  it('cannot be skipped: without one of the three, nothing that lies behind it can be had, whatever else is', () => {
    const without = (item: ItemId) => {
      // Every other key is in the bag from the beginning, also those that lie behind it.
      const r = explore(game(...KEY_GEAR.filter((id) => id !== item)), [item]);
      return CAVE_IDS.filter((id) => r.tiles[id]);
    };
    // From a new game, never taking the one.
    const from = (item: ItemId) => [...explore(game(), [item]).keys].sort();
    expect(from('machete')).toEqual(['lantern']);
    expect(from('steelPick')).toEqual(['lantern', 'machete']);
    expect(from('filterMask')).toEqual(['lantern', 'machete', 'steelPick']);
    expect(from('lantern')).toEqual(['filterMask', 'machete', 'modulator', 'steelPick']);
    // And each opens a cave that nothing else does.
    expect(without('machete')).toEqual(['tidewell', 'sump', 'choir']);
    expect(without('steelPick')).toEqual(['tidewell', 'rootcellar', 'choir']);
    expect(without('filterMask')).toEqual(['tidewell', 'rootcellar', 'sump']);
    // Without the mask the modulator is out of reach as well.
    const sump = getArea('sump');
    const r = explore(game('machete', 'steelPick'), ['filterMask']);
    expect(r.tiles.sump!.size).toBeGreaterThan(300);
    expect([...r.tiles.sump!].some((t) => sump.cave!.rooms[t] === 1 << 4)).toBe(false);
  });

  it('is a walk away on foot: from the beach to each mouth over ground that is always open, whatever grows, and out of every corner of every cave', () => {
    const sim = game();
    const a = sim.area;
    const all = flood(sim, a, sim.state.player, new Set());
    for (const id of CAVE_IDS) {
      const { x, y } = mouthOf(id);
      expect(all.has(Math.floor(y + 1) * a.w + Math.floor(x)), id).toBe(true);
    }
    // Nobody is trapped: with each set of gear in turn, there is a way back to the mouth from wherever there was a way in. Ledges could make that untrue.
    const keys = new Set<ItemId>();
    for (const more of [[], ...FULL]) {
      more.forEach((id) => keys.add(id as ItemId));
      for (const id of CAVE_IDS) {
        const c = getArea(id);
        const there = flood(sim, c, c.spawn, keys);
        expect(there.size).toBeGreaterThan(20);
        const [some] = [...there].filter((_, i) => i % 23 === 0).filter((t) => !flood(sim, c, { x: (t % c.w) + 0.5, y: Math.floor(t / c.w) + 0.5 }, keys).has(Math.floor(c.spawn.y) * c.w + Math.floor(c.spawn.x)));
        expect(some, id).toBeUndefined();
      }
    }
  });

  it('can always be completed, whatever is opened, dropped, stored, stolen, broken, saved, or lost to the Kept, in any order', () => {
    const done: Record<string, number> = {};
    for (let seed = 1; seed <= 40; seed++) {
      const rng = Rng.seeded(seed * 7919);
      // A new game, and games that have come as far as each of the caves in turn.
      const has0 = (['tidewell', 'rootcellar', 'sump'] as const).slice(0, seed % 4).map((id) => ({ id, gear: getArea(id).cave!.gear.map((g) => g.item) }));
      let sim = game('stoneAxe', ...has0.flatMap((o) => o.gear));
      for (const { id, gear } of has0) sim.state.caves[id] = { rooms: 1023, laid: gear };
      const box = raise(sim, 'storage', 60, 112);
      const did: string[] = [];
      for (let step = 0; step < 45; step++) {
        const { state: s } = sim;
        const p = s.player;
        const chest = s.structures.find((o) => o.id === box.id);
        const has = (item: ItemId) => p.pack.some((o) => o.item === item);
        const moves: [string, () => void][] = [
          ['reload', () => (sim = reload(sim))],
          ['taken', () => {
            if (s.player.defeated || s.player.captured) p.captured = false;
            defeat(sim, 'kept');
            untilCell(sim);
            // As if they had been well for a while, so that they can be taken again.
            p.captured = false;
          }],
          ['drop', () => {
            const [item] = KEY_GEAR.filter(has);
            if (item) run(sim, 0.1, { commands: [{ type: 'drop', item: rng.pick(KEY_GEAR.filter(has)), count: 1 }] });
          }],
          ['days', () => {
            s.tick += rng.int(1, 9) * TIME.day * 30;
            run(sim, 0.1);
          }],
        ];
        if (p.area === 'island') {
          if (chest) {
            moves.push(['store', () => {
              standAt(sim, 60.5, 111.4, Math.PI / 2);
              for (const item of KEY_GEAR.filter(has)) if (rng.chance(0.6)) run(sim, 0.1, { commands: [{ type: 'stash', id: chest.id, from: p.pack.findIndex((o) => o.item === item) }] });
              rob(sim, chest);
            }]);
            moves.push(['fetch', () => {
              standAt(sim, 60.5, 111.4, Math.PI / 2);
              for (let i = 0; i < 6 && chest.box!.length; i++) run(sim, 0.1, { commands: [{ type: 'fetch', id: chest.id, from: 0 }] });
            }]);
          }
          for (const id of [...CAVE_IDS, ...CAVE_IDS]) moves.push([`in ${id}`, () => {
            const { x, y } = mouthOf(id);
            standAt(sim, x, y + 1.2, -Math.PI / 2);
            // Whatever the button does there: nothing, a few strokes, or the way in.
            until(sim, 8, () => p.area === id || pickTarget(sim)?.obstacle !== undefined, () => ({ action: s.tick % 30 < 25 }));
          }]);
        } else {
          const a = sim.area;
          moves.push(['out', () => {
            if (flood(sim, a, p, new Set(p.pack.map((o) => o.item))).has(Math.floor(a.spawn.y) * a.w + Math.floor(a.spawn.x))) goThrough(sim, a.id as CaveId);
          }]);
          // Goes to somewhere that it can get to, rather to what lies there or closes a way, and presses the button.
          for (let i = 0; i < 6; i++) moves.push(['work', () => {
            const keys = new Set(p.pack.map((o) => o.item));
            const all = flood(sim, a, p, keys);
            const aims = [...s.drops, ...s.packs].filter((d) => d.area === a.id).map((d) => ({ x: d.x, y: d.y })).concat(a.nodes.filter((n) => NODES[n.kind].barrier && sim.nodeOn(a, n.tile)));
            const to = aims.length ? rng.pick(aims) : a.spawn;
            const spots = [...all].filter((t) => !sim.nodeOn(a, t) && !isBarred(sim, a, t) && Math.hypot((t % a.w) + 0.5 - to.x, Math.floor(t / a.w) + 0.5 - to.y) < 1.5);
            if (!spots.length) return;
            const t = rng.pick(spots);
            standAt(sim, (t % a.w) + 0.5, Math.floor(t / a.w) + 0.5);
            p.facing = Math.atan2(to.y - p.y, to.x - p.x);
            run(sim, 0.2);
            run(sim, 6, () => ({ action: s.tick % 30 < 25 }));
          }]);
        }
        const [name, act] = rng.pick(moves);
        act();
        sim.state.kept = [];
        Object.assign(sim.state.player, { hp: 100 });
        did.push(name);
        done[name] = (done[name] ?? 0) + 1;
        if (!finishes(sim)) expect.fail(`seed ${seed}: no way to the end after ${did.join(', ')}`);
        const bad = wrongWith(sim, true);
        if (bad) expect.fail(`seed ${seed}: ${bad} after ${did.join(', ')}`);
      }
      for (const id of CAVE_IDS) if (sim.state.caves[id]) done[`was in ${id}`] = (done[`was in ${id}`] ?? 0) + 1;
    }
    // Every one of these has happened many times, and some of these games got as far as the Sump and the Choir.
    for (const name of ['reload', 'taken', 'drop', 'days', 'store', 'fetch', 'out', 'work', 'in tidewell', 'in rootcellar', 'in sump', 'in choir', 'was in sump', 'was in choir']) expect(done[name] ?? 0, `${name} in ${JSON.stringify(done)}`).toBeGreaterThan(name.startsWith('was') ? 3 : 20);
    console.log(`40 games in any order: ${JSON.stringify(done)}`);
  });

  it('would be missed if a key could be thrown over a barrier', () => {
    const sim = game('machete', 'steelPick');
    const sump = getArea('sump');
    const b = BARRED.find((o) => o.barrier === 'spores')!;
    sim.state.caves.sump = { rooms: 0, laid: ['filterMask', 'modulator'] };
    const north = b.from.find((s) => sump.cave!.rooms[Math.floor(s.y) * sump.w + Math.floor(s.x)] === 1 << 4)!;
    sim.state.drops = [{ id: sim.id(), area: 'sump', x: north.x + north.dx, y: north.y + north.dy, item: 'filterMask', n: 1, delay: 0 }];
    expect(finishes(sim)).toBe(false);
  });
});
