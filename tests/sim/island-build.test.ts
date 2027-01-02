import { describe, expect, it } from 'vitest';
import { KEPT } from '../../src/data/enemies.ts';
import { LANDINGS, SITES, TRAILS } from '../../src/data/island.ts';
import type { ItemId } from '../../src/data/items.ts';
import { LIGHTS, TIME } from '../../src/data/light.ts';
import { NODES } from '../../src/data/nodes.ts';
import { PLACES } from '../../src/data/places.ts';
import { REGIONS } from '../../src/data/regions.ts';
import { BUILD, STRUCTURE_IDS, STRUCTURES } from '../../src/data/structures.ts';
import { KEPT_AI, PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { dismantle } from '../../src/sim/systems/build.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { canPlace, gapTo, middleOf, type PlaceProblem } from '../../src/sim/systems/structures.ts';
import { idleInput, type Structure } from '../../src/sim/types.ts';
import { G, heightAt } from '../../src/sim/world/area.ts';
import { atStage } from '../helpers/attention.ts';
import { clear, settle, shelf, standAt, tryRaise } from '../helpers/build.ts';
import { walk } from '../helpers/walk.ts';

/** What is built, on the ground of the real island. */

const island = (seed = 1, peaceful = true) => newGame({ seed, area: 'island', peaceful });
const middle = (s: { x: number; y: number }) => ({ x: s.x + 0.5, y: s.y + 0.5 });
const a = island().area;
const mouths = a.places.flatMap((p) => (p.mouth ? [{ name: p.id as string, ...p.mouth }] : []));
const doors = [...mouths, ...Object.entries(LANDINGS).map(([name, l]) => ({ name: `landing in ${name}`, ...middle(l) }))];

describe('where something may be built', () => {
  /** What is said about a wall by somebody who stands beside the place. */
  const says = (sim: Sim, x: number, y: number): PlaceProblem | null => {
    standAt(sim, x - 0.5, y + 0.5);
    return canPlace(sim, 'wall', x, y, 0);
  };

  it('not on a landmark, but on the floor inside one, on trails and on planks over water', () => {
    const sim = island();
    for (const n of sim.area.nodes) sim.nodeChange('island', n.tile).back = 1e9;
    for (const p of a.places) {
      PLACES[p.id].plan.forEach((row, j) => [...row].forEach((c, i) => {
        const [x, y] = [p.x - p.half.x + i, p.y - p.half.y + j];
        if ('#o*'.includes(c)) expect(says(sim, x, y), `${p.id} ${c} at ${x}, ${y}`).toBe('landmark');
        // The floor of the gauge house is beside something that a cave needs, and is kept free.
        else if (c === '=') expect(says(sim, x, y), `floor of ${p.id} at ${x}, ${y}`).toBe(a.stations.some((s) => Math.hypot(Math.max(x - s.x, 0, s.x - x - 1), Math.max(y - s.y, 0, s.y - y - 1)) < BUILD.keepFree) ? 'keepFree' : null);
      }));
    }
    let planks = 0;
    for (const t of TRAILS) {
      for (const [x, y] of t.points) {
        const g = a.ground[y * a.w + x]!;
        if (doors.some((d) => Math.hypot(d.x - x, d.y - y) < 8)) continue;
        if (a.solid[y * a.w + x]) continue;
        expect(says(sim, x, y), `trail at ${x}, ${y}`).toBeNull();
        if (g === G.plank && a.fresh[(y - 3) * a.w + x]! + a.fresh[(y + 3) * a.w + x]! > 0) planks++;
      }
    }
    expect(planks).toBeGreaterThan(0);
  });

  it('nothing at all close to a cave mouth, a landing point or something outside that a cave needs', () => {
    expect(doors).toHaveLength(9);
    const { stations } = a;
    expect(stations.map((s) => s.id)).toEqual(expect.arrayContaining(['tidePanel2', 'towerWinch']));
    for (const d of [...doors, ...stations.map(({ id, x, y }) => ({ name: id, x, y }))]) {
      const sim = island();
      clear(sim, d.x, d.y, 12);
      let allowed = 0;
      for (const kind of STRUCTURE_IDS) {
        for (let y = Math.floor(d.y) - 6; y <= d.y + 6; y++) {
          for (let x = Math.floor(d.x) - 6; x <= d.x + 6; x++) {
            standAt(sim, x - 0.5, y + 0.5);
            if (canPlace(sim, kind, x, y, 0)) continue;
            allowed++;
            const [w, h] = STRUCTURES[kind].size;
            const gap = Math.hypot(Math.max(x - d.x, 0, d.x - x - w), Math.max(y - d.y, 0, d.y - y - h));
            expect(gap, `${kind} at ${x}, ${y} by ${d.name}`).toBeGreaterThanOrEqual(BUILD.keepFree);
          }
        }
      }
      expect(allowed, `farther from ${d.name}`).toBeGreaterThan(50);
    }
  });

  // One test for each place, because each takes seconds and all of them together came near the limit on a busy machine.
  it.each(doors.map((d) => [d.name, d] as const))('whoever comes out where someone has walled the place in can take the walls down by hand: %s', (_, d) => {
    const sim = island();
    // Farther out than anything that is kept free there: beside one mouth there is something that has to be reached as well.
    clear(sim, d.x, d.y, 11);
    const out: Structure[] = [];
    for (let y = Math.floor(d.y) - 9; y <= d.y + 9; y++) {
      for (let x = Math.floor(d.x) - 9; x <= d.x + 9; x++) {
        const s = Math.hypot(x + 0.5 - d.x, y + 0.5 - d.y) < 9 ? tryRaise(sim, 'stoneWall', x, y) : null;
        if (s) out.push(s);
      }
    }
    // In front of a cave, not in its rock
    const from = mouths.some((m) => m.name === d.name) ? { x: d.x, y: d.y + 1 } : d;
    const p = sim.state.player;
    const shut = walk(sim, from, PLAYER.radius, 'player');
    expect(shut.size, `room at ${d.name}`).toBeGreaterThan(12);
    // Nothing can be built in the sea, so a landing point can also be left by wading round the walls.
    if (mouths.some((m) => m.name === d.name)) expect(shut.size, `shut in at ${d.name}`).toBeLessThan(150);
    const size = () => walk(sim, from, PLAYER.radius, 'player').size;
    // Takes away whatever is within reach until there is a way.
    for (let i = 0; i < 6 && size() < 10_000; i++) {
      const { tiles } = walk(sim, from, PLAYER.radius, 'player');
      for (const s of [...sim.state.structures]) {
        for (let t = 0; t < tiles.length; t++) {
          if (!tiles[t] || gapTo(s, { x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 }) > 2) continue;
          Object.assign(p, { x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 });
          expect(dismantle(sim, s.id)).toBe(true);
          break;
        }
      }
    }
    expect(size(), `out of ${d.name}`).toBeGreaterThan(10_000);
  });
});

describe('a base on each of the four sites', () => {
  const sim = island();
  const bases = SITES.map((s) => ({ site: s, ...settle(sim, s) }));
  const free = walk(sim, a.spawn, PLAYER.radius, 'player');
  const theirs = walk(sim, a.spawn, KEPT.hollow.radius);

  it('has walls all round, a gate at each ramp, and room inside for all that one lives by', () => {
    for (const { site, walls, gates, home } of bases) {
      expect(walls.length + gates.length, site.region).toBeGreaterThanOrEqual(24);
      expect(gates, site.region).toHaveLength(2);
      expect(home.map((s) => s.kind), site.region).toEqual(['shelter', 'campfire', 'workbench', 'storage', 'storage', 'dryingRack', 'collector', 'collector', 'standingTorch']);
      expect(sim.state.structures.every((s) => s.solid)).toBe(true);
    }
  });

  it('lets the player in to every piece and nobody else, by bodies and by the search for ways alike', () => {
    for (const { site, home } of bases) {
      for (const s of home) {
        const reached = [...Array(441).keys()].some((i) => {
          const at = { x: middleOf(s).x + ((i % 21) - 10) / 4, y: middleOf(s).y + (Math.floor(i / 21) - 10) / 4 };
          return gapTo(s, at) < BUILD.reach && free.near(at.x, at.y, 0.1);
        });
        expect(reached, `${s.kind} in ${site.region}`).toBe(true);
      }
      const inside = shelf(site).filter((t) => !t.edge);
      expect(inside.filter((t) => theirs.tiles[t.y * a.w + t.x]), site.region).toEqual([]);
      const spot = middle(inside.find((t) => free.tiles[t.y * a.w + t.x] && sim.paths.open(a, t.x, t.y))!);
      expect(sim.paths.mayReach(a, a.spawn, spot, {}), site.region).toBe(false);
      expect(sim.paths.shutOff(a, a.spawn, spot), site.region).toBe(true);
      const out = shelf({ ...site, r: site.r + 6 }).find((t) => t.edge && free.tiles[t.y * a.w + t.x])!;
      expect(sim.paths.find(a, middle(out), spot, { who: 'player' }), site.region).not.toBeNull();
    }
  });

  it('leaves every cave mouth, landing point and landmark within reach of everybody', () => {
    for (const w of [free, theirs]) {
      for (const d of doors) expect(w.near(d.x, d.y, 1.2), d.name).toBe(true);
      for (const p of a.places) if (!bases.some((b) => Math.hypot(b.site.x - p.x, b.site.y - p.y) < b.site.r)) expect(w.near(p.x, p.y, Math.max(p.half.x, p.half.y) + 0.8), p.id).toBe(true);
    }
  });

  it('keeps trees off for good, and everything else off the pieces', () => {
    const grown = island();
    for (const s of SITES) settle(grown, s);
    const cut = a.nodes.filter((n) => !grown.nodeOn(a, n.tile));
    expect(cut.length).toBeGreaterThan(20);
    for (const n of cut) grown.nodeChange('island', n.tile).back = 1;
    for (let i = 0; i < 2 * TICK_RATE; i++) grown.step(idleInput());
    const back = cut.filter((n) => grown.nodeOn(a, n.tile));
    expect(back.length).toBeGreaterThan(0);
    for (const n of back) {
      expect(NODES[n.kind].harvest, `${n.kind} at ${n.x}, ${n.y}`).not.toBe('chop');
      expect(grown.base.at(a, n.tile)).toBeNull();
    }
  });
});

describe('who comes to a base', () => {
  /** A free spot in the middle of a base. */
  function shutIn(sim: Sim, site: (typeof SITES)[number]): { x: number; y: number } {
    settle(sim, site);
    const spots = shelf(site).filter((t) => !t.edge && sim.paths.open(sim.area, t.x, t.y)).sort((p, q) => Math.hypot(p.x - site.x, p.y - site.y) - Math.hypot(q.x - site.x, q.y - site.y));
    const at = middle(spots[0]!);
    standAt(sim, at.x, at.y);
    return at;
  }
  /** Runs the game with the player sitting still, safe and well. */
  function sit(sim: Sim, seconds: number, each?: () => boolean | void): boolean {
    const p = sim.state.player;
    const { x, y } = p;
    for (let i = 0; i < seconds * TICK_RATE; i++) {
      Object.assign(p, { x, y, hp: PLAYER.maxHealth, needs: { thirst: 100, warmth: 100, hunger: 100 } });
      sim.step(idleInput());
      if (each?.()) return true;
    }
    return false;
  }

  it.each(SITES.map((s) => [s.region, s] as const))('they come to a player shut in on the site in the %s, and stay outside the walls', (region, site) => {
    const sim = island(7, false);
    sim.state.tick = 300 * TICK_RATE;
    const at = shutIn(sim, site);
    let searches = 0;
    const find = sim.paths.find.bind(sim.paths);
    sim.paths.find = (...o) => (searches++, find(...o));
    sim.state.visits!.lull = 1000;
    sit(sim, 1 / TICK_RATE);
    expect(sim.state.kept).toHaveLength(REGIONS[region].kept.group.length);
    expect(searches).toBeLessThanOrEqual(KEPT_AI.arriveTries * REGIONS[region].kept.group.length + 40);
    const inside = new Set(shelf(site).filter((t) => !t.edge).map((t) => `${t.x}, ${t.y}`));
    let nearest = Infinity;
    sit(sim, 40, () => {
      for (const k of sim.state.kept) {
        const d = Math.hypot(k.x - at.x, k.y - at.y);
        nearest = Math.min(nearest, d);
        expect(inside).not.toContain(`${Math.floor(k.x)}, ${Math.floor(k.y)}`);
      }
    });
    // Near enough to be met on going out
    expect(nearest).toBeLessThan(18);
    expect(sim.state.structures.every((s) => s.hp === STRUCTURES[s.kind].hp)).toBe(true);
  });

  it.each(SITES.map((s) => [s.region, s] as const))('at night they keep out of the light of the fire in the %s', (_, site) => {
    const sim = island(3, false);
    // Three come to try the walls. The fire is fed.
    sim.state.tick = (TIME.day + 349 - TIME.start) * TICK_RATE;
    atStage(sim, 'probe');
    shutIn(sim, site);
    const fires = sim.state.structures.filter((s) => s.burns !== undefined);
    expect(fires).toHaveLength(2);
    for (const f of fires) f.burns = 1e9;
    sim.base.refresh();
    let came = 0;
    sit(sim, 40, () => {
      came = Math.max(came, sim.state.kept.length);
      for (const k of sim.state.kept) for (const l of sim.lamps) if (l.kind === 'campfire') expect(Math.hypot(k.x - l.x, k.y - l.y)).toBeGreaterThan(LIGHTS.campfire.radius - 1);
    });
    expect(came).toBeGreaterThan(0);
  });

  it.each(SITES.map((s) => [s.region, s] as const))('a raid with a Breaker opens the base in the %s and gets in', (_, site) => {
    const sim = island(5);
    sim.state.tick = 120 * TICK_RATE;
    const at = shutIn(sim, site);
    const [wx, wy] = site.ways[0]!;
    const from = shelf({ x: wx, y: wy, r: 5 }).filter((t) => sim.paths.open(sim.area, t.x, t.y) && Math.hypot(t.x - at.x, t.y - at.y) > site.r + 2 && Math.abs(heightAt(sim.area, t.x, t.y) - heightAt(sim.area, wx, wy)) < 2);
    const raid = (['breaker', 'breaker', 'watcher'] as const).map((type, i) => spawnKept(sim, type, from[i * 3]!.x + 0.5, from[i * 3]!.y + 0.5));
    bind(sim, raid, true);
    for (const k of raid) k.mode = 'circle';
    expect(sim.paths.mayReach(sim.area, raid[0]!, at, {})).toBe(false);
    const open = sit(sim, 120, () => sim.paths.mayReach(sim.area, a.spawn, at, {}));
    expect(open).toBe(true);
    expect(sit(sim, 60, () => sim.state.kept.some((k) => Math.hypot(k.x - at.x, k.y - at.y) < 3))).toBe(true);
  });

  it('what a base costs is there in the region or beside it', () => {
    for (const site of SITES) {
      const sim = island();
      const { walls, gates, home } = settle(sim, site);
      const needs: Partial<Record<ItemId, number>> = {};
      for (const s of [...walls, ...gates, ...home]) for (const [item, n] of Object.entries(STRUCTURES[s.kind].cost) as [ItemId, number][]) needs[item] = (needs[item] ?? 0) + n;
      needs.fibre = 4 * needs.rope!;
      delete needs.rope;
      // What is lying about or standing there once, within half a minute's walk
      const has: Partial<Record<ItemId, number>> = {};
      for (const n of a.nodes) if (Math.hypot(n.x - site.x, n.y - site.y) < 60) for (const d of NODES[n.kind].drops) has[d.item] = (has[d.item] ?? 0) + ((d.min + d.max) / 2) * (d.chance ?? 1);
      for (const [item, n] of Object.entries(needs) as [ItemId, number][]) expect(has[item] ?? 0, `${item} for the site in ${site.region}`).toBeGreaterThan(n);
    }
  });
});
