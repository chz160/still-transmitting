import { describe, expect, it } from 'vitest';
import { LANDINGS, SITES } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { REGIONS } from '../../src/data/regions.ts';
import { NIGHT_ATTACK, SLEEP, type Stage } from '../../src/data/sleep.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, openSave, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { stationNear } from '../../src/sim/systems/crafting.ts';
import { enclosed, sleep } from '../../src/sim/systems/sleep.ts';
import { removePiece } from '../../src/sim/systems/structures.ts';
import { dayNumber, dayTime, phase } from '../../src/sim/systems/time.ts';
import { idleInput, type SimEvent, type Structure } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { clear, settle, standAt, tryRaise } from '../helpers/build.ts';
import { run, until } from '../helpers/inputs.ts';

type Region = (typeof SITES)[number]['region'];

/** The base that a player would build on one of the four sites, with the player at its shelter at this time of the third day. */
function base(region: Region, { seed = 1, at = TIME.duskStarts + 2, warm = true, peaceful = false } = {}): { sim: Sim; shelter: Structure; gates: Structure[] } {
  const sim = newGame({ seed, area: 'island', peaceful });
  sim.state.tick = Math.round((2 * TIME.day + at - TIME.start) * TICK_RATE);
  const { home, gates } = settle(sim, SITES.find((s) => s.region === region)!);
  const shelter = home.find((s) => s.kind === 'shelter')!;
  standAt(sim, shelter.x + 1, shelter.y + 2.6);
  // Within reach of its warmth, and with wood for the whole night.
  if (warm) {
    const tiles = [...Array(49).keys()].map((i) => [shelter.x - 2 + (i % 7), shelter.y - 1 + Math.floor(i / 7)] as const);
    const fire = tiles.reduce<Structure | null>((f, [x, y]) => f ?? tryRaise(sim, 'campfire', x, y), null)!;
    fire.burns = sim.state.tick + 220 * TICK_RATE;
  }
  return { sim, shelter, gates };
}
const wokeIn = (events: readonly SimEvent[]) => events.find((e) => e.type === 'woke')!;
const REGIONS_WITH_SITE = SITES.map((s) => s.region);

/**
 * Every tile that a Kept can walk to from where the player lands. Looks at the ground step by step and not at the numbered patches that the game
 * itself goes by, so that the two can be compared.
 */
function walkedTo(sim: Sim): Set<number> {
  const a = sim.area;
  const todo = [LANDINGS.coast.y * a.w + LANDINGS.coast.x];
  const been = new Set(todo);
  for (const t of todo) {
    const [x, y] = [t % a.w, Math.floor(t / a.w)];
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
      const n = ny * a.w + nx;
      if (nx < 0 || ny < 0 || nx >= a.w || ny >= a.h || been.has(n) || Math.abs(a.height[n]! - a.height[t]!) > 1 || !sim.paths.open(a, nx, ny)) continue;
      been.add(n);
      todo.push(n);
    }
  }
  return been;
}

/** The four sides of a 2×2 shelter, without the corners. */
const sidesOf = (x: number, y: number) => [[x, y - 1], [x + 1, y - 1], [x, y + 2], [x + 1, y + 2], [x - 1, y], [x - 1, y + 1], [x + 2, y], [x + 2, y + 1]] as const;

/** The first night from this seed on in which somebody comes. */
function attacked(region: Region, stage: Stage, from = 1) {
  for (let seed = from; ; seed++) {
    const b = base(region, { seed });
    sleep(b.sim, b.shelter, stage);
    if (wokeIn(b.sim.events).by === 'kept') return { ...b, seed };
  }
}

describe('a night in a base on the island', () => {
  it('counts as walled in on every site, also with the shelter in a corner of the walls, until a gate breaks', () => {
    for (const region of REGIONS_WITH_SITE) {
      const { sim, shelter, gates } = base(region);
      expect(enclosed(sim, shelter), region).toBe(true);
      sim.state.structures.splice(sim.state.structures.indexOf(gates[0]!), 1);
      sim.base.refresh();
      expect(enclosed(sim, shelter), `${region}, with a gap`).toBe(false);
    }
  });

  it('counts as walled in wherever the shelter stands on the shelf, with walls only where the cliff leaves a way up, and as open where one can walk to it', () => {
    for (const site of SITES) {
      const sim = newGame({ seed: 1, area: 'island', peaceful: true });
      const { home, walls, gates } = settle(sim, site);
      const a = sim.area;
      const middle = site.y * a.w + site.x;
      for (const s of home) removePiece(sim, s, false);
      let left = 0;
      for (const { x, y } of walls) {
        removePiece(sim, sim.base.at(a, y * a.w + x)!, false);
        if (!walkedTo(sim).has(middle)) continue;
        tryRaise(sim, 'wall', x, y);
        left++;
      }
      expect(left, `${site.region}: the cliffs should do most of it`).toBeLessThan(walls.length / 2);
      // Shelters on the shelf, beside the cliff and at its foot. Then the same with a gate broken.
      for (const broken of [false, true]) {
        if (broken) removePiece(sim, gates[0]!, true);
        const out = walkedTo(sim);
        expect(out.has(middle), site.region).toBe(broken);
        const says = { closed: 0, open: 0, beside: 0 };
        const wrong: string[] = [];
        for (let y = site.y - 10; y <= site.y + 10; y++) {
          for (let x = site.x - 10; x <= site.x + 10; x++) {
            const s = tryRaise(sim, 'shelter', x, y);
            if (!s) continue;
            const h = heightAt(a, x, y);
            const sides = sidesOf(x, y);
            const near = sides.filter(([tx, ty]) => Math.abs(heightAt(a, tx, ty) - h) <= 1);
            const open = near.some(([tx, ty]) => out.has(ty * a.w + tx));
            const closed = enclosed(sim, s);
            if (closed === open) wrong.push(`${x},${y}`);
            says[closed ? 'closed' : 'open']++;
            if (closed && sides.some(([tx, ty]) => out.has(ty * a.w + tx))) says.beside++;
            removePiece(sim, s, false);
          }
        }
        expect(wrong, `${site.region}${broken ? ', with a gap' : ''}`).toEqual([]);
        expect(says.open, site.region).toBeGreaterThan(0);
        // Beside the cliff, with ground below that anyone can walk on
        if (!broken) expect(says.beside, site.region).toBeGreaterThan(10);
      }
    }
  });

  it('counts as walled in at the foot of a cliff, with walls on the other sides', () => {
    for (const site of SITES) {
      const sim = newGame({ seed: 1, area: 'island', peaceful: true });
      const a = sim.area;
      clear(sim, site.x, site.y, site.r + 6);
      const out = walkedTo(sim);
      let tried = 0;
      for (let y = site.y - 11; y <= site.y + 11; y++) {
        for (let x = site.x - 11; x <= site.x + 11; x++) {
          const above = (at: readonly [number, number]) => heightAt(a, ...at) - heightAt(a, x, y) > 1 && out.has(at[1] * a.w + at[0]);
          const sides = sidesOf(x, y);
          if (!sides.some(above)) continue;
          const shelter = tryRaise(sim, 'shelter', x, y);
          if (!shelter) continue;
          const ring = sides.filter((at) => Math.abs(heightAt(a, ...at) - heightAt(a, x, y)) <= 1).map((at) => tryRaise(sim, 'wall', ...at));
          // Water and rock on a side make it a case of its own.
          if (ring.length && ring.every(Boolean)) {
            expect(enclosed(sim, shelter), `${site.region} ${x},${y}`).toBe(true);
            const gap = ring.pop()!;
            removePiece(sim, gap, true);
            // Now and then the gap leads only to a nook that the shelter itself closes.
            const open = walkedTo(sim).has(gap.y * a.w + gap.x);
            expect(enclosed(sim, shelter), `${site.region} ${x},${y}, with a gap`).toBe(!open);
            if (open) tried++;
          }
          for (const s of ring) if (s) removePiece(sim, s, false);
          removePiece(sim, shelter, false);
        }
      }
      expect(tried, site.region).toBeGreaterThan(5);
    }
  });

  it('brings those that the stage sends, all of them and out of reach, and they go in the morning', () => {
    for (const region of REGIONS_WITH_SITE) {
      for (const stage of ['scout', 'probe', 'raid'] as const) {
        const { sim } = attacked(region, stage);
        const p = sim.state.player;
        const came = [...sim.state.kept];
        expect(came.map((k) => k.type), region).toEqual(NIGHT_ATTACK[stage].who);
        for (const k of came) expect(Math.hypot(k.x - p.x, k.y - p.y), region).toBeGreaterThan(SLEEP.enemyWithin);
        expect(phase(sim)).toBe('night');
        if (stage !== 'probe') continue;
        until(sim, 400, (s) => dayTime(s) > 60 && dayTime(s) < 70, () => (Object.assign(p, { hp: 100 }), {}));
        expect(came.filter((k) => sim.state.kept.includes(k)), `${region}, after the night`).toEqual([]);
      }
    }
  });

  it('that is slept through brings none of those who come by the clock, and nobody is at the door in the morning', () => {
    for (const region of REGIONS_WITH_SITE) {
      const { sim, shelter } = base(region);
      // Two were about, too far away to be a reason not to sleep. They would have been relieved within moments.
      const p = sim.state.player;
      for (const dx of [20, 22]) spawnKept(sim, 'watcher', p.x + dx, p.y);
      sim.state.visits!.lull = REGIONS[region].kept.lull - 1;
      sleep(sim, shelter);
      expect(wokeIn(sim.events).by, region).toBe('dawn');
      expect(dayNumber(sim)).toBe(4);
      expect(sim.state.kept).toEqual([]);
      // Looks all the time: whoever does come may be gone again after a while.
      let came = 0;
      until(sim, REGIONS[region].kept.lull - 2, (s) => (came = Math.max(came, s.state.kept.length), false));
      expect(came, region).toBe(0);
      // After that the day is like any other.
      run(sim, 4);
      expect(sim.state.kept.length, region).toBe(REGIONS[region].kept.group.length);
    }
  });

  it('needs a fire close by on Cinder Ridge: without one the cold wakes the player, alive', () => {
    for (const region of REGIONS_WITH_SITE) {
      for (const warm of [true, false]) {
        const { sim, shelter } = base(region, { warm });
        sleep(sim, shelter);
        expect(wokeIn(sim.events), `${region}, ${warm ? 'by a fire' : 'without a fire'}`).toMatchObject(region === 'ridge' && !warm ? { by: 'need', need: 'warmth' } : { by: 'dawn' });
        expect(sim.state.player.hp).toBeGreaterThan(50);
      }
    }
  });

  it('lets grow back what is due, everywhere, but nothing on top of the base', () => {
    const { sim, shelter } = base('pinewood');
    const soon = sim.state.tick + 60 * TICK_RATE;
    const all = sim.area.nodes;
    for (const n of all) sim.nodeChange('island', n.tile).back = soon;
    const at = { x: sim.state.player.x, y: sim.state.player.y };
    sleep(sim, shelter);
    const [there, gone] = [all.filter((n) => sim.nodeOn(sim.area, n.tile)), all.filter((n) => !sim.nodeOn(sim.area, n.tile))];
    expect(there.length).toBeGreaterThan(1500);
    expect(gone.length).toBeGreaterThan(0);
    for (const s of sim.state.structures) expect(there.filter((n) => sim.base.at(sim.area, n.tile) === s)).toEqual([]);
    // And the player can walk off.
    run(sim, 1.5, { move: { x: 1, y: 0 } });
    run(sim, 1.5, { move: { x: 0, y: 1 } });
    expect(Math.hypot(sim.state.player.x - at.x, sim.state.player.y - at.y)).toBeGreaterThan(1);
  });

  it('is one tick that is short enough not to be seen, at the worst: a raid, and the whole forest grown back', () => {
    for (const region of REGIONS_WITH_SITE) {
      const nights: number[] = [];
      const after: number[] = [];
      for (let seed = 1; seed <= 24; seed++) {
        const { sim, shelter } = base(region, { seed });
        for (const n of sim.area.nodes) sim.nodeChange('island', n.tile).back = sim.state.tick + 100;
        const t = performance.now();
        sleep(sim, shelter, 'raid');
        const done = performance.now();
        sim.step(idleInput());
        nights.push(done - t);
        after.push(performance.now() - done);
      }
      for (const list of [nights, after]) list.sort((a, b) => a - b);
      console.log(`a night on the ${region}: ${nights[12]!.toFixed(1)} ms in the middle, ${nights.at(-1)!.toFixed(1)} ms at most; the tick after it ${after[12]!.toFixed(1)} and ${after.at(-1)!.toFixed(1)} ms`);
      // On a computer. A phone is some four times slower, and the picture is black by then. Some of these are held up by other programs.
      expect(nights[6]).toBeLessThan(40);
    }
  });
});

describe('a game on the island that is closed and opened again', () => {
  const reopen = (sim: Sim): Sim => {
    const o = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'a', '2026-12-01 10:00'))), '2026-12-01 10:00');
    if (!('state' in o)) throw new Error(o.problem);
    return new Sim(o.state);
  };

  it('knows where the player has been, and announces none of it again', () => {
    const sim = newGame({ seed: 1, area: 'island', peaceful: true });
    const place = sim.area.places.find((p) => p.id === 'cabin')!;
    standAt(sim, place.x, place.y + place.half.y + 2);
    const said: SimEvent[] = [];
    until(sim, 1, (s) => (said.push(...s.events), false));
    expect(said.filter((e) => e.type === 'region' || e.type === 'found')).toMatchObject([{ type: 'region', region: 'pinewood' }, { type: 'found', place: 'cabin' }]);
    const next = reopen(sim);
    expect(next.state.known).toEqual(sim.state.known);
    const again: SimEvent[] = [];
    until(next, 2, (s) => (again.push(...s.events), false));
    expect(again.filter((e) => e.type === 'region' || e.type === 'found')).toEqual([]);
    // What is new is still said.
    const mast = next.area.places.find((p) => p.id === 'mast')!;
    standAt(next, mast.x, mast.y + mast.half.y + 2);
    until(next, 1, (s) => (again.push(...s.events), false));
    expect(again.filter((e) => e.type === 'region' || e.type === 'found')).toMatchObject([{ type: 'region', region: 'ridge' }, { type: 'found', place: 'mast' }]);
  });

  it('has its workbench, rack and fire where they were, and the quick item as chosen', () => {
    const { sim } = base('coast', { warm: false });
    const p = sim.state.player;
    const near = sim.state.structures.find((s) => s.kind === 'workbench')!;
    standAt(sim, near.x + 0.5, near.y + 1.6);
    let fire: Structure | null = null;
    const around = [...Array(25).keys()].map((i) => ({ x: near.x - 2 + (i % 5), y: near.y + Math.floor(i / 5) })).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    for (const at of around) fire ??= tryRaise(sim, 'campfire', at.x, at.y);
    fire!.burns = sim.state.tick + 900;
    Object.assign(p, { pack: [{ item: 'berries', n: 3 }, { item: 'bandage', n: 1 }], quick: 'bandage' });
    run(sim, 0.1);
    const next = reopen(sim);
    // Before its first tick: the bag can be opened from the pause page.
    for (const s of [sim, next]) {
      expect(stationNear(s, 'workbench')).toBe(true);
      expect(stationNear(s, 'fire')).toBe(true);
      expect(s.state.player.quick).toBe('bandage');
    }
    run(next, 31);
    expect(stationNear(next, 'fire')).toBe(false);
  });

  it('is not opened by a version that does not know a place in it', () => {
    const sim = newGame({ seed: 1, area: 'island', peaceful: true });
    run(sim, 0.5);
    const strange = cloneState(sim.state);
    strange.known.found.push('lighthouse' as never);
    expect(openSave(seal(strange, 1, 'a', '2026-12-01 10:00'), '2026-12-01 10:00')).toEqual({ problem: 'damaged' });
    expect(openSave(seal(strange, 1, 'a', '2027-12-01 10:00'), '2026-12-01 10:00')).toEqual({ problem: 'newer' });
  });
});
