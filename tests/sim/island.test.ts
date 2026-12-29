import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { KEPT } from '../../src/data/enemies.ts';
import { LANDINGS, SITES, TRAILS } from '../../src/data/island.ts';
import type { ItemId } from '../../src/data/items.ts';
import type { Region } from '../../src/data/needs.ts';
import { NODES, type NodeKind } from '../../src/data/nodes.ts';
import { PLACE_IDS, PLACES } from '../../src/data/places.ts';
import { RECIPES } from '../../src/data/recipes.ts';
import { REGION_IDS, REGIONS } from '../../src/data/regions.ts';
import { STRUCTURES } from '../../src/data/structures.ts';
import { HARVEST, PLACE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { G, heightAt, regionAt, SEA, solidGround } from '../../src/sim/world/area.ts';
import { buildIsland } from '../../src/sim/world/island.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { FINE, walk } from '../helpers/walk.ts';

const a = getArea('island');
const sim = newGame({ seed: 1, area: 'island', peaceful: true });
const world = walk(sim, a.spawn);
const landings = Object.entries(LANDINGS) as [Region, { x: number; y: number }][];
const gap = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y);

/** What one gathering of everything in a set of nodes gives on average. */
function harvest(nodes: readonly { kind: NodeKind }[]): Partial<Record<ItemId, number>> {
  const out: Partial<Record<ItemId, number>> = {};
  for (const n of nodes) for (const d of NODES[n.kind].drops) out[d.item] = (out[d.item] ?? 0) + ((d.min + d.max) / 2) * (d.chance ?? 1);
  return out;
}
const inRegion = (r: Region) => a.nodes.filter((n) => regionAt(a, n.x, n.y) === r);
const within = (p: { x: number; y: number }, r: number) => a.nodes.filter((n) => gap(n, { x: p.x + 0.5, y: p.y + 0.5 }) < r);

/** One of each piece. */
const BLUEPRINTS: Partial<Record<ItemId, number>> = {};
for (const { cost } of Object.values(STRUCTURES)) for (const [item, n] of Object.entries(cost) as [ItemId, number][]) BLUEPRINTS[item] = (BLUEPRINTS[item] ?? 0) + n;

describe('the map', () => {
  it('is the same in every game, whatever the seed', () => {
    const print = (o: ReturnType<typeof buildIsland>) =>
      createHash('sha256').update(o.height).update(o.ground).update(o.fresh).update(o.solid).update(o.region).update(JSON.stringify([o.nodes, o.places, o.spawn])).digest('hex');
    expect(print(buildIsland())).toBe(print(buildIsland()));
    const [one, two] = [1, 987654].map((seed) => {
      const g = newGame({ seed, area: 'island' });
      return { map: print(g.area), at: [g.state.player.x, g.state.player.y], nodes: g.state.nodes };
    });
    expect(one).toEqual(two);
    expect(one!.map).toBe(print(buildIsland()));
  });

  it('is 208 by 208 tiles, with an island of about 170 across', () => {
    expect([a.w, a.h]).toEqual([208, 208]);
    const land = [...a.height.keys()].filter((i) => a.height[i]! >= SEA && a.ground[i] !== G.rock);
    const [xs, ys] = [land.map((i) => i % 208), land.map((i) => Math.floor(i / 208))];
    for (const v of [xs, ys]) {
      const across = v.reduce((p, q) => Math.max(p, q), 0) - v.reduce((p, q) => Math.min(p, q), 208);
      expect(across).toBeGreaterThan(155);
      expect(across).toBeLessThan(185);
    }
    // Water all around, so that nobody walks off the edge.
    for (let i = 0; i < 208; i++) for (const [x, y] of [[i, 0], [i, 207], [0, i], [207, i]] as const) expect(a.ground[y * 208 + x]).toBe(G.deep);
  });

  it('has each region where the design says', () => {
    const middle = (r: Region) => {
      const at = [...a.region.keys()].filter((i) => a.region[i] === REGION_IDS.indexOf(r) && a.height[i]! >= SEA);
      return { x: at.reduce((s, i) => s + (i % 208), 0) / at.length, y: at.reduce((s, i) => s + Math.floor(i / 208), 0) / at.length, share: at.length / 208 ** 2 };
    };
    expect(middle('coast').y).toBeGreaterThan(140);
    expect(middle('fen').x).toBeGreaterThan(140);
    expect(middle('ridge').y).toBeLessThan(75);
    expect(middle('orchard').x).toBeLessThan(80);
    expect(middle('orchard').y).toBeLessThan(80);
    expect(middle('pinewood').x).toBeLessThan(90);
    for (const r of REGION_IDS) expect(middle(r).share, r).toBeGreaterThan(0.06);
  });
});

describe('telling regions apart', () => {
  it('no two share their commonest ground, nor the plants that stand out', () => {
    const top = (list: (string | number)[], n: number) => {
      const c = new Map<string | number, number>();
      for (const o of list) c.set(o, (c.get(o) ?? 0) + 1);
      return [...c].sort((p, q) => q[1] - p[1]).slice(0, n).map((e) => e[0]);
    };
    const looks = REGION_IDS.map((r, k) => ({
      ground: top([...a.ground].filter((g, i) => a.region[i] === k && a.height[i]! >= SEA && g !== G.path), 1)[0],
      tall: top(inRegion(r).filter((n) => ['pine', 'birch', 'paleTree', 'deadTree', 'boulder'].includes(n.kind)).map((n) => n.kind), 1)[0],
    }));
    expect(new Set(looks.map((l) => l.ground)).size).toBe(5);
    expect(looks.map((l) => l.tall)).toEqual(['birch', 'pine', 'deadTree', 'paleTree', 'boulder']);
  });

  it('the ridge towers over the rest and the fen lies low', () => {
    const mean = (r: Region) => {
      const h = [...a.height].filter((v, i) => v >= SEA && a.region[i] === REGION_IDS.indexOf(r));
      return h.reduce((s, v) => s + v, 0) / h.length;
    };
    for (const r of ['coast', 'pinewood', 'fen', 'orchard'] as const) {
      expect(mean('ridge'), r).toBeGreaterThan(mean(r) + 3);
      if (r !== 'fen') expect(mean('fen'), r).toBeLessThan(mean(r));
    }
  });

  it('the Pinewood is dense but has room for a body everywhere', () => {
    const per100 = (r: Region) => (100 * inRegion(r).filter((n) => NODES[n.kind].blocksSight && NODES[n.kind].hp > 1).length) / a.region.filter((v, i) => v === REGION_IDS.indexOf(r) && a.height[i]! >= SEA).length;
    for (const r of ['coast', 'fen', 'orchard', 'ridge'] as const) expect(per100('pinewood')).toBeGreaterThan(per100(r) * 2);
    // Solid things never stand on tiles that touch, not even by a corner.
    const solid = new Set(a.nodes.filter((n) => NODES[n.kind].radius > 0).map((n) => n.tile));
    for (const t of solid) for (const d of [1, 207, 208, 209]) expect(solid.has(t + d), `${t % 208}, ${Math.floor(t / 208)}`).toBe(false);
  });
});

describe('on foot', () => {
  it('every landing point leads to everything there is: nodes, crates, cave mouths, landmarks and the other landings', () => {
    for (const [name, l] of landings) {
      const from = { x: l.x + 0.5, y: l.y + 0.5 };
      const w = name === 'coast' ? world : walk(sim, from);
      expect(w.size, `ground to walk on from ${name}`).toBeGreaterThan(20_000);
      const lost: string[] = [];
      for (const n of a.nodes) if (!w.near(n.x, n.y, NODES[n.kind].radius + HARVEST.reach - 0.3)) lost.push(`${n.kind} ${n.tile % 208}, ${Math.floor(n.tile / 208)}`);
      for (const p of a.places) {
        if (!w.near(p.x, p.y, Math.max(p.half.x, p.half.y) + 0.8)) lost.push(p.id);
        if (p.mouth && !w.near(p.mouth.x, p.mouth.y, PLACE.enterReach - 0.4)) lost.push(`mouth of ${p.id}`);
      }
      for (const [other, o] of landings) if (!w.near(o.x + 0.5, o.y + 0.5, 0.2)) lost.push(`landing ${other}`);
      expect(lost, `from ${name}`).toEqual([]);
    }
  });

  it('nearly all land can be reached, also by the widest of the Kept', () => {
    const wide = walk(sim, a.spawn, KEPT.breaker.radius);
    REGION_IDS.forEach((r, k) => {
      let [land, mine, theirs] = [0, 0, 0];
      for (let i = 0; i < a.w * a.h; i++) {
        if (a.region[i] !== k || a.height[i]! < SEA || solidGround(a, i % a.w, Math.floor(i / a.w))) continue;
        land++;
        mine += world.tiles[i]!;
        theirs += wide.tiles[i]!;
      }
      expect(mine / land, r).toBeGreaterThan(0.97);
      expect(theirs / land, r).toBeGreaterThan(0.93);
    });
  });

  it('wherever a body can be put down by a fall or a push, it can also leave', () => {
    // Pockets behind ledges and rocks are out of reach both ways, so nobody ends up in one: what can be reached is one piece.
    const back = walk(sim, { x: LANDINGS.ridge.x + 0.5, y: LANDINGS.ridge.y + 0.5 });
    expect(back.size).toBeCloseTo(world.size, 0);
  });

  it('every trail can be walked from end to end without leaving it, and nothing solid stands on one', () => {
    const paved: number[] = [G.path, G.plank, G.cinder];
    for (const t of TRAILS) {
      if (!t.surface) continue;
      const [from, to] = [t.points[0]!, t.points.at(-1)!].map(([x, y]) => ({ x: x + 0.5, y: y + 0.5 }));
      const way = sim.paths.find(a, from!, to!, { near: 1, limit: 1e6, cost: (x, y) => (paved.includes(a.ground[y * 208 + x]!) ? 0 : Infinity) });
      expect(way, `from ${from!.x}, ${from!.y} to ${to!.x}, ${to!.y}`).not.toBeNull();
    }
    for (const n of a.nodes) if (paved.includes(a.ground[n.tile]!)) expect(NODES[n.kind].radius, `${n.kind} ${n.x}, ${n.y}`).toBe(0);
  });

  it('there is always something close by: no long empty walks', () => {
    // Every tile that can be walked on has something to gather, a landmark or a trail near it.
    const far: string[] = [];
    for (let y = 0; y < 208; y += 2) {
      for (let x = 0; x < 208; x += 2) {
        if (!world.tiles[y * 208 + x] || a.height[y * 208 + x]! < SEA) continue;
        if (!a.nodes.some((n) => Math.abs(n.x - x) < 9 && Math.abs(n.y - y) < 9)) far.push(`${x}, ${y}`);
      }
    }
    expect(far).toEqual([]);
  });
});

describe('what the island gives', () => {
  it('each region gives what it is the place to go for, more of it to the metre than the others do on average', () => {
    const land = (r: Region) => a.region.filter((v, i) => v === REGION_IDS.indexOf(r) && a.height[i]! >= SEA).length;
    const density = (r: Region, item: ItemId) => (harvest(inRegion(r))[item] ?? 0) / land(r);
    for (const r of REGION_IDS) {
      for (const item of REGIONS[r].gives) {
        if (item === 'dirtyWater') {
          const pools = (o: Region) => a.fresh.filter((f, i) => f && a.region[i] === REGION_IDS.indexOf(o)).length;
          expect(pools(r), `water in ${r}`).toBe(Math.max(...REGION_IDS.map(pools)));
          continue;
        }
        const mean = REGION_IDS.reduce((s, o) => s + density(o, item), 0) / REGION_IDS.length;
        // Wood is what three of five regions are good for.
        expect(density(r, item), `${item} in ${r}`).toBeGreaterThan(mean * (item === 'wood' ? 0.6 : 1));
        expect(harvest(inRegion(r))[item], `${item} in ${r}`).toBeGreaterThan(25);
      }
    }
    expect(harvest(inRegion('ridge')).berries ?? 0, 'little food on the ridge').toBeLessThan((harvest(inRegion('orchard')).berries ?? 0) / 5);
  });

  it('one round of gathering is enough for all recipes and blueprints several times over', () => {
    const all = harvest(a.nodes);
    const needs: Partial<Record<ItemId, number>> = { ...BLUEPRINTS };
    for (const r of Object.values(RECIPES)) for (const [item, n] of Object.entries(r.needs) as [ItemId, number][]) needs[item] = (needs[item] ?? 0) + n;
    needs.fibre = (needs.fibre ?? 0) + 4 * (needs.rope ?? 0);
    // What animals give, things that are made, and water, which never runs out.
    for (const item of ['rope', 'hide', 'rawMeat', 'cleanWater', 'dirtyWater'] as const) delete needs[item];
    expect(Object.keys(needs).sort()).toEqual(['feather', 'fibre', 'herbs', 'leaves', 'resin', 'scrap', 'stone', 'wood']);
    for (const [item, n] of Object.entries(needs) as [ItemId, number][]) expect(all[item] ?? 0, item).toBeGreaterThan(n * 4);
  });

  it('nothing runs out for good: every kind grows back or washes up again', () => {
    for (const n of a.nodes) expect(NODES[n.kind].regrowDays, n.kind).toBeGreaterThan(0);
  });

  it('the first five minutes: an axe, a fire, berries and water within a short walk of where the player wakes, and nothing in the way', () => {
    const near = harvest(within(LANDINGS.coast, 18).filter((n) => NODES[n.kind].harvest === 'gather'));
    // Stone axe with its two ropes, and a campfire
    expect(near.wood).toBeGreaterThan(4 + 4);
    expect(near.stone).toBeGreaterThan(6 + 3);
    expect(near.fibre).toBeGreaterThan(8);
    expect(near.berries).toBeGreaterThan(6);
    expect(within(LANDINGS.coast, 40).some((n) => n.kind === 'birch' || n.kind === 'pine')).toBe(true);
    const sight = [...a.fresh.keys()].filter((i) => a.fresh[i] && a.ground[i] === G.shallow).map((i) => gap({ x: i % 208, y: Math.floor(i / 208) }, LANDINGS.coast));
    expect(Math.min(...sight)).toBeLessThan(18);
  });
});

describe('landing points', () => {
  it('lie in every region, dry, open and away from each other', () => {
    expect(landings).toHaveLength(5);
    for (const [name, l] of landings) {
      expect(regionAt(a, l.x, l.y), name).toBe(name);
      expect(heightAt(a, l.x, l.y), name).toBeGreaterThanOrEqual(SEA);
      // Washed up, not dropped on a cliff
      expect(heightAt(a, l.x, l.y), name).toBeLessThanOrEqual(SEA + 3);
      // The sea is right there, because that is where they come from.
      const sea = [...a.ground.keys()].some((i) => a.ground[i] === G.shallow && !a.fresh[i] && gap({ x: i % 208, y: Math.floor(i / 208) }, l) < 12);
      expect(sea, `${name} is on the shore`).toBe(true);
      for (const n of within(l, 4)) expect(NODES[n.kind].radius, `${n.kind} at ${name}`).toBe(0);
      // No cave mouth in the picture of somebody who has just woken up.
      for (const p of a.places) if (p.mouth) expect(gap(p.mouth, l), `${p.id} from ${name}`).toBeGreaterThan(15);
      for (const [other, o] of landings) if (other !== name) expect(gap(o, l)).toBeGreaterThan(60);
    }
  });

  it('have enough around them for a fire and a weapon', () => {
    for (const [name, l] of landings) {
      const near = harvest(within(l, 24));
      expect(near.wood ?? 0, `wood at ${name}`).toBeGreaterThan(8);
      expect(near.stone ?? 0, `stone at ${name}`).toBeGreaterThan(6);
    }
  });
});

describe('places for a base', () => {
  it('are level, near water and wood, with one or two ways in, in four regions', () => {
    expect(new Set(SITES.map((s) => s.region)).size).toBe(4);
    for (const s of SITES) {
      const name = `site in ${s.region}`;
      expect(regionAt(a, s.x, s.y), name).toBe(s.region);
      const level = heightAt(a, s.x, s.y);
      // Every place on the edge where a body can come up, and how far around the site it is.
      const ways: number[] = [];
      for (let y = Math.floor(s.y - s.r - 1); y <= s.y + s.r + 1; y++) {
        for (let x = Math.floor(s.x - s.r - 1); x <= s.x + s.r + 1; x++) {
          if (Math.hypot(x - s.x, y - s.y) > s.r) continue;
          expect(heightAt(a, x, y), `${name}: ${x}, ${y}`).toBe(level);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            if (Math.hypot(x + dx - s.x, y + dy - s.y) <= s.r) continue;
            if (Math.abs(heightAt(a, x + dx, y + dy) - level) <= 1 && !solidGround(a, x + dx, y + dy)) ways.push(Math.atan2(y - s.y, x - s.x));
          }
        }
      }
      ways.sort((p, q) => p - q);
      const doors = ways.filter((w, i) => (i ? w - ways[i - 1]! : w + 2 * Math.PI - ways.at(-1)!) > 0.5).length;
      expect(doors, `ways into ${name}`).toBeGreaterThanOrEqual(1);
      expect(doors, `ways into ${name}`).toBeLessThanOrEqual(2);
      expect(world.near(s.x + 0.5, s.y + 0.5, s.r), name).toBe(true);
      const water = [...a.fresh.keys()].filter((i) => a.fresh[i] && a.ground[i] === G.shallow).map((i) => gap({ x: i % 208, y: Math.floor(i / 208) }, s));
      expect(Math.min(...water), `water by ${name}`).toBeLessThan(15);
      expect(harvest(within(s, 25)).wood ?? 0, `wood by ${name}`).toBeGreaterThan(20);
    }
  });
});

describe('landmarks', () => {
  it('stand on their plans, in their regions, and caves are marked with what bars them', () => {
    expect(a.places.map((p) => p.id)).toEqual(PLACE_IDS);
    const bars: Record<string, string> = {};
    for (const p of a.places) {
      const { plan, region, cave } = PLACES[p.id];
      expect(regionAt(a, p.x, p.y), p.id).toBe(region);
      plan.forEach((row, y) => [...row].forEach((c, x) => {
        const i = Math.floor(p.y - p.half.y + y) * 208 + Math.floor(p.x - p.half.x + x);
        expect(a.solid[i], `${p.id} ${x}, ${y}`).toBe(c === '#' ? 2 : c === 'o' || c === '*' ? 1 : 0);
      }));
      expect(!!p.mouth, p.id).toBe(!!cave);
      if (cave) bars[p.id] = `${region}: ${cave}`;
    }
    // GAME_DESIGN section 10
    expect(bars).toEqual({ tidewell: 'coast: open', rootcellar: 'pinewood: growth', sump: 'fen: rubble', choir: 'ridge: spores' });
    const at = (id: string) => a.places.find((p) => p.id === id)!;
    expect(gap(at('choir'), at('mast')), 'the Choir lies under the mast').toBeLessThan(25);
    expect(at('tidewell').x, 'west end of the coast').toBeLessThan(70);
  });

  it('every region has at least two, so that there is one to steer by', () => {
    for (const r of REGION_IDS) expect(a.places.filter((p) => PLACES[p.id].region === r).length, r).toBeGreaterThanOrEqual(2);
  });

  it('leave room for a raid to circle in front of every cave mouth', () => {
    for (const p of a.places) {
      if (!p.mouth) continue;
      let open = 0;
      for (let y = 0; y < 6 * FINE; y += FINE) for (let x = -4 * FINE; x <= 4 * FINE; x += FINE) if (world.near(p.mouth.x + x / FINE, p.mouth.y + 1 + y / FINE, 0.2)) open++;
      expect(open / 54, p.id).toBeGreaterThan(0.85);
    }
  });
});
