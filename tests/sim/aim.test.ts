import { describe, expect, it } from 'vitest';
import { ANIMALS, type AnimalKind } from '../../src/data/animals.ts';
import { WATER, type ItemId } from '../../src/data/items.ts';
import { FIRE } from '../../src/data/structures.ts';
import { PLAYER, TARGET } from '../../src/data/tuning.ts';
import { canStand } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { count } from '../../src/sim/pack.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { hurtAnimal, spawnAnimal } from '../../src/sim/systems/animals.ts';
import { aimAt, pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import type { Animal } from '../../src/sim/types.ts';
import { heightAt, regionAt } from '../../src/sim/world/area.ts';
import { bare, FIELD, mark, raise, standAt } from '../helpers/build.ts';
import { run } from '../helpers/inputs.ts';

/** What the button is for when an animal that means no harm is about and something else is in reach as well (#80). */

const armed = (sim: Sim, weapon: ItemId = 'bow'): Sim => {
  const p = sim.state.player;
  p.pack = [{ item: weapon, n: 1 }, { item: 'arrow', n: 10 }];
  p.weapon = weapon;
  return sim;
};
/** One that goes on feeding where it is, whatever happens. */
const put = (sim: Sim, kind: AnimalKind, x: number, y: number): Animal => Object.assign(spawnAnimal(sim, kind, x, y), { until: 999 });
const verb = (sim: Sim) => pickTarget(sim)?.verb;
const turn = (sim: Sim, facing: number, aim: Sim['state']['player']['aim'] = null) => Object.assign(sim.state.player, { facing, aim });
/** How long a thumb stays down for a tap, in ticks. A quick one takes three to six. */
const TAPS = [1, 2, 4, 8];
/** An animal so many metres from the player, in a direction. */
const at = (sim: Sim, kind: AnimalKind, d: number, ang: number) => put(sim, kind, sim.state.player.x + Math.cos(ang) * d, sim.state.player.y + Math.sin(ang) * d);
const place = (sim: Sim, an: Animal, d: number, ang: number) => Object.assign(an, { x: sim.state.player.x + Math.cos(ang) * d, y: sim.state.player.y + Math.sin(ang) * d });

/** Taps the button for each of these times, with the animal feeding in the same place at the start of each, and says what came of it. */
function taps(sim: Sim, an: Animal, d: number, ang: number): { ticks: number; arrows: number; facing: number }[] {
  const p = sim.state.player;
  return TAPS.map((ticks) => {
    place(sim, an, d, ang);
    Object.assign(an, { mode: 'feed', until: 999 });
    run(sim, ticks / 30, { action: true });
    run(sim, 0.5);
    return { ticks, arrows: count(p.pack, 'arrow'), facing: p.facing };
  });
}
/** What it says when none of them did anything. */
const calm = (facing: number) => TAPS.map((ticks) => ({ ticks, arrows: 10, facing }));

const MORNING = 100 * 30;

interface Shore {
  x: number;
  y: number;
  /** The way to the nearest water. */
  to: number;
}

/** Dry places on the real island from which the water is straight ahead, at the distances and offsets at which thumbs come to a stop. */
function shores(sim: Sim): Shore[] {
  const a = sim.area;
  const out: Shore[] = [];
  for (let i = 0; i < a.fresh.length; i++) {
    if (!a.fresh[i]) continue;
    const [tx, ty] = [i % a.w, Math.floor(i / a.w)];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const gap = [0.1, 0.4, 0.7][i % 3]!;
      const along = [0.03, 0.3, 0.5, 0.97][(tx + ty) % 4]!;
      const x = dx ? tx + (dx > 0 ? 1 + gap : -gap) : tx + along;
      const y = dy ? ty + (dy > 0 ? 1 + gap : -gap) : ty + along;
      if (a.fresh[Math.floor(y) * a.w + Math.floor(x)] || !canStand(sim, a, x, y, PLAYER.radius, heightAt(a, Math.floor(x), Math.floor(y)))) continue;
      standAt(sim, x, y, Math.atan2(-dy, -dx));
      if (verb(sim) === 'fill') out.push({ x, y, to: Math.atan2(-dy, -dx) });
    }
  }
  return out;
}

describe('at the shores of the island', () => {
  const sim = armed(bare(newGame({ seed: 1, area: 'island', peaceful: true })));
  const all = shores(sim);
  /** Calls back at every shore where an arrow would get to a deer in that direction, and says how many there were. */
  function each(d: number, side: number, check: (s: Shore, deer: Animal, name: string) => void): number {
    const p = sim.state.player;
    const regions = new Set<string>();
    let n = 0;
    for (const s of all) {
      sim.state.tick = MORNING;
      standAt(sim, s.x, s.y, s.to + side);
      sim.state.animals = [];
      const deer = at(sim, 'deer', d, s.to + side);
      // Without the water in reach there is nothing but the shot, if there is one.
      const pack = p.pack;
      p.pack = [...pack, { item: 'dirtyWater', n: 10 }];
      const open = verb(sim) === 'attack';
      p.pack = pack;
      if (!open) continue;
      n++;
      regions.add(regionAt(sim.area, s.x, s.y) ?? '');
      check(s, deer, `${s.x}, ${s.y}`);
    }
    expect(regions.size).toBeGreaterThanOrEqual(3);
    return n;
  }

  /** Where the bank turns a corner there can be water in reach on this side too. */
  const wetAhead = (ang: number) => {
    const { area, state: { player: p } } = sim;
    return [-0.6, -0.3, 0, 0.3, 0.6].some((o) => [0.3, 0.6, 0.9].some((d) => area.fresh[Math.floor(p.y + Math.sin(ang + o) * d) * area.w + Math.floor(p.x + Math.cos(ang + o) * d)]));
  };

  it('somebody who faces the water drinks, with a deer behind them, beside them or across the pool', () => {
    for (const side of [Math.PI, Math.PI / 2, -Math.PI / 2, 2.4, 1, 0, 0.2, -0.2]) {
      const n = each(7, side, (s, deer, name) => {
        turn(sim, s.to);
        expect(verb(sim), `${name}, deer at ${side}`).toBe('fill');
        // Also if the button was on the deer a moment ago.
        if (Math.abs(side) >= 1) {
          turn(sim, s.to, { on: 'animal', id: deer.id });
          expect(verb(sim), `${name}, deer at ${side}, aimed at before`).toBe('fill');
        }
      });
      expect(n, `deer at ${side}`).toBeGreaterThan(100);
    }
  });

  it('somebody who looks away from both still gets the water', () => {
    expect(each(7, Math.PI / 2, (s, _deer, name) => {
      turn(sim, s.to - Math.PI / 2);
      expect(verb(sim), name).toBe('fill');
    })).toBeGreaterThan(100);
  });

  it('somebody who faces the deer shoots it: along the bank, away from the water, and slantwise over the pool', () => {
    for (const side of [Math.PI, Math.PI / 2, -Math.PI / 2, 2.4, 1, -1]) {
      let n = 0;
      each(7, side, (s, deer, name) => {
        if (wetAhead(s.to + (Math.abs(side) === 1 ? (side * Math.PI) / 2 : side))) return;
        n++;
        for (const off of [0, 0.15, -0.15]) {
          turn(sim, s.to + side + off);
          expect(pickTarget(sim), `${name}, deer at ${side}, ${off} off`).toMatchObject({ verb: 'attack', foe: { id: deer.id } });
        }
      });
      expect(n, `deer at ${side}`).toBeGreaterThan(100);
    }
  });

  it('a step back from the bank is enough to shoot straight across', () => {
    let n = 0;
    each(7, 0, (s, deer, name) => {
      const p = sim.state.player;
      const back = WATER.reach + TARGET.linger;
      Object.assign(p, { x: p.x - Math.cos(s.to) * back, y: p.y - Math.sin(s.to) * back, aim: { on: 'water', id: 0 } });
      // Not into the next pool or behind a ledge.
      const pack = p.pack;
      p.pack = [];
      const dry = !pickTarget(sim);
      p.pack = [...pack, { item: 'dirtyWater', n: 10 }];
      const open = verb(sim) === 'attack';
      p.pack = pack;
      if (!dry || !open) return;
      n++;
      expect(pickTarget(sim), name).toMatchObject({ verb: 'attack', foe: { id: deer.id } });
    });
    expect(n).toBeGreaterThan(100);
  });

  it('a boar that means to charge and a Kept have the button all the same, wherever they are', () => {
    for (const side of [0, Math.PI, 1.5]) {
      const n = each(5, side, (s, deer, name) => {
        turn(sim, s.to, { on: 'water', id: 0 });
        Object.assign(deer, { kind: 'boar', mode: 'hunt', angry: 5 });
        expect(pickTarget(sim), name).toMatchObject({ verb: 'attack', foe: { id: deer.id } });
        sim.state.animals = [];
        const k = Object.assign(spawnKept(sim, 'watcher', deer.x, deer.y), { mode: 'recover', until: 99 });
        expect(pickTarget(sim), name).toMatchObject({ verb: 'attack', foe: { id: k.id } });
        sim.state.kept = [];
      });
      expect(n).toBeGreaterThan(100);
    }
  });

  it('in the water it goes by what lies ahead: more water, or the bank with the deer', () => {
    const a = sim.area;
    let [drinks, shoots] = [0, 0];
    for (let i = 0; i < a.fresh.length; i++) {
      const [x, y] = [(i % a.w) + 0.5, Math.floor(i / a.w) + 0.5];
      const wet = (dx: number, dy: number) => a.fresh[Math.floor(y + dy) * a.w + Math.floor(x + dx)] === 1;
      if (!a.fresh[i] || !canStand(sim, a, x, y, PLAYER.radius, heightAt(a, Math.floor(x), Math.floor(y)))) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        // At the edge, with water behind and a dry bank on this side.
        if ([-1, 0, 1].some((o) => wet(dx + dy * o, dy + dx * o)) || !wet(-dx, -dy)) continue;
        const bank = Math.atan2(dy, dx);
        sim.state.tick = MORNING;
        standAt(sim, x, y, bank);
        sim.state.animals = [];
        const deer = at(sim, 'deer', 6, bank);
        if (verb(sim) === 'attack') shoots++;
        turn(sim, bank + Math.PI);
        expect(pickTarget(sim), `${x}, ${y}`).toMatchObject({ verb: 'fill' });
        // Across the pool, over the water that they face. One draught after the other, and it does not turn them round.
        place(sim, deer, 6, bank + Math.PI);
        const p = sim.state.player;
        const pack = p.pack;
        p.pack = [...pack];
        if (drinks++ % 10 === 0) run(sim, 2.5, (o) => ({ action: o.state.tick % 3 === 0 }));
        expect([sim.state.arrows.length, count(p.pack, 'arrow')], `${x}, ${y}`).toEqual([0, 10]);
        p.pack = pack;
      }
    }
    expect(drinks).toBeGreaterThan(50);
    // The rest have a ledge or a wall in the way of the arrow.
    expect(shoots).toBeGreaterThan(drinks / 2);
  });

  it('somebody who has all the water they can carry is told so by a tap at the pool, and shoots at nothing behind them', () => {
    const p = sim.state.player;
    let tapped = 0;
    for (const side of [Math.PI, Math.PI / 2, -Math.PI / 2]) {
      const n = each(7, side, (s, deer, name) => {
        const { pack } = p;
        p.pack = [...pack, { item: 'waterskin', n: 1 }, { item: 'dirtyWater', n: 10 }];
        turn(sim, s.to);
        expect(pickTarget(sim), `${name}, deer at ${side}`).toMatchObject({ verb: 'fill', obstacle: 'enoughWater' });
        if (tapped++ % 10 === 0) {
          const needs = { ...p.needs };
          expect(taps(sim, deer, 7, s.to + side), `${name}, deer at ${side}`).toEqual(calm(s.to));
          place(sim, deer, 7, s.to + side);
          p.needs = needs;
        }
        turn(sim, s.to + side);
        expect(pickTarget(sim), `${name}, facing the deer at ${side}`).toMatchObject({ verb: 'attack', foe: { id: deer.id } });
        p.pack = pack;
      });
      expect(n, `deer at ${side}`).toBeGreaterThan(100);
    }
  });

  it('the marker stays on one of two banks that are about as much in front, and goes to the other when the player turns there', () => {
    const { area: a, state: { player: p } } = sim;
    let n = 0;
    for (let i = 0; i < a.fresh.length; i++) {
      const [x, y] = [(i % a.w) + 0.5, Math.floor(i / a.w) + 0.5];
      if (a.fresh[i] || !canStand(sim, a, x, y, PLAYER.radius, heightAt(a, Math.floor(x), Math.floor(y)))) continue;
      sim.state.animals = [];
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        if (!a.fresh[i + dx] || !a.fresh[i + dy * a.w]) continue;
        const between = Math.atan2(dy, dx);
        /** Where the marker is as the facing goes through these, one frame each. */
        const film = (facings: number[]) => {
          let bank = -1;
          return facings.map((facing) => {
            turn(sim, facing);
            const t = pickTarget(sim, undefined, bank);
            bank = t?.verb === 'fill' ? t.tile : -1;
            return bank;
          });
        };
        standAt(sim, x, y, between);
        if (verb(sim) !== 'fill') continue;
        const trembling = film(Array.from({ length: 20 }, (_, k) => between + (k % 2 ? 0.05 : -0.05)));
        expect(new Set(trembling).size, `${x}, ${y}`).toBe(1);
        const [first, last] = film([between - 0.3, between + 0.3]);
        // Up a ledge, one of them may be out of reach.
        if (first === last) continue;
        n++;
        expect(new Set([first, last])).toEqual(new Set([i + dx, i + dy * a.w]));
        // Without its memory it would hop.
        expect(new Set([-0.05, 0.05].map((o) => (turn(sim, between + o), (pickTarget(sim) as { tile: number }).tile))).size).toBe(2);
      }
    }
    expect(p.pack).toHaveLength(2);
    expect(n).toBeGreaterThan(5);
  });

  it('taps fill the bag and never shoot, with a deer across the pool or behind', () => {
    for (const side of [0, 0.4, Math.PI]) {
      let n = 0;
      each(8, side, (s, _deer, name) => {
        if (n++ % 25) return;
        turn(sim, s.to);
        const p = sim.state.player;
        const pack = p.pack;
        p.pack = [...pack, { item: 'waterskin', n: 1 }];
        run(sim, 4, (o) => ({ action: o.state.tick % 3 === 0 }));
        expect([count(p.pack, 'dirtyWater') >= 4, count(p.pack, 'arrow')], name).toEqual([true, 10]);
        p.pack = pack;
      });
    }
  });
});

describe('beside other things', () => {
  /** On the level field of the small map. */
  const field = (weapon: ItemId = 'bow') => {
    const sim = armed(bare(newGame({ seed: 1, peaceful: true })), weapon);
    standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5, Math.PI);
    return sim;
  };
  const [X, Y] = [FIELD.x, FIELD.y];

  /** Each with something in reach on the left, where the player looks. */
  const things: [string, string, (sim: Sim) => void][] = [
    ['a box', 'store', (sim) => raise(sim, 'storage', X - 1, Y)],
    ['a wall that is marked out', 'build', (sim) => { sim.state.player.pack.push({ item: 'wood', n: 5 }); mark(sim, 'wall', X - 1, Y); }],
    ['a fire that burns low', 'feed', (sim) => { sim.state.player.pack.push({ item: 'wood', n: 5 }); raise(sim, 'campfire', X - 1, Y).burns = 0; }],
    ['a fire that can take more', 'feed', (sim) => { sim.state.player.pack.push({ item: 'wood', n: 5 }); raise(sim, 'campfire', X - 1, Y).burns = sim.state.tick + (FIRE.low + 10) * 30; }],
    ['a snare with something in it', 'take', (sim) => { raise(sim, 'snare', X - 1, Y).caught = true; }],
    ['a collector with water', 'take', (sim) => { raise(sim, 'collector', X - 1, Y).water = 3; }],
  ];
  it.each(things)('%s that the player faces goes before a deer behind it, beside it or at their back', (_name, does, build) => {
    const sim = field();
    build(sim);
    const deer = at(sim, 'deer', 6, 0);
    for (const ang of [0, Math.PI / 2, Math.PI, Math.PI - 0.5]) {
      place(sim, deer, 6, ang);
      turn(sim, Math.PI);
      const t = verb(sim);
      expect(t, `deer at ${ang}`).toBe(does);
    }
    // Whoever turns to the deer has the shot.
    place(sim, deer, 6, 0);
    turn(sim, 0);
    expect(verb(sim)).toBe('attack');
    place(sim, deer, 6, Math.PI / 2);
    turn(sim, Math.PI / 2);
    expect(verb(sim)).toBe('attack');
  });

  it('so does a plant, a tree and a crate', () => {
    for (const kind of ['fern', 'pine', 'crate', 'bush', 'driftwood'] as const) {
      const sim = armed(newGame({ seed: 1, peaceful: true }));
      const { area, state: { player: p } } = sim;
      let tried = 0;
      for (const n of area.nodes.filter((o) => o.kind === kind)) {
        bare(sim);
        delete sim.state.nodes[area.id]![n.tile];
        for (let i = 0; i < 8; i++) {
          const to = (i * Math.PI) / 4;
          const [x, y] = [n.x - Math.cos(to) * 1.1, n.y - Math.sin(to) * 1.1];
          if (!canStand(sim, area, x, y, PLAYER.radius, heightAt(area, Math.floor(x), Math.floor(y)))) continue;
          standAt(sim, x, y, to);
          sim.state.animals = [];
          const t = pickTarget(sim);
          if (!t || !('node' in t) || t.obstacle) continue;
          for (const side of [Math.PI, 1.5, 0.3, 0]) {
            sim.state.animals = [];
            const deer = at(sim, 'deer', 6, to + side);
            turn(sim, to);
            expect(pickTarget(sim), `${kind} at ${n.tile}, deer at ${side}`).toMatchObject({ verb: t.verb });
            if (side < 1) continue;
            // The other way about, if nothing hides it.
            turn(sim, to + side);
            const shot = pickTarget(sim)!;
            sim.nodeChange(area.id, n.tile).back = 1e9;
            p.aim = null;
            if (verb(sim) === 'attack') {
              tried++;
              expect(shot, `${kind} at ${n.tile}, facing the deer at ${side}`).toMatchObject({ verb: 'attack', foe: { id: deer.id } });
            }
            delete sim.state.nodes[area.id]![n.tile];
          }
        }
      }
      expect(tried, kind).toBeGreaterThan(3);
    }
  });

  it('what lies there to be picked up still comes first, and what cannot be done now does not stand in the way of the shot', () => {
    const sim = field();
    at(sim, 'deer', 6, Math.PI);
    raise(sim, 'campfire', X - 1, Y).burns = 0;
    // No wood in the bag.
    expect(verb(sim)).toBe('attack');
    sim.state.player.aim = null;
    sim.state.drops.push({ id: sim.id(), area: 'test', x: X + 0.5, y: Y + 1.7, item: 'stone', n: 1, delay: 0 });
    expect(verb(sim)).toBe('pickup');
  });

  /** Each with something at the left that the player faces, and why it cannot be done. */
  const refused: [string, string, (sim: Sim) => void][] = [
    ['a fire without wood', 'noMaterial', (sim) => { raise(sim, 'campfire', X - 1, Y).burns = 0; }],
    ['a wall without wood', 'noMaterial', (sim) => { mark(sim, 'wall', X - 1, Y); }],
    ['a shelter by day', 'tooEarly', (sim) => { raise(sim, 'shelter', X - 2, Y); }],
    ['a loose item with a full bag', 'bagFull', (sim) => {
      const { pack } = sim.state.player;
      while (pack.length < 24) pack.push({ item: 'club', n: 1 });
      sim.state.drops.push({ id: sim.id(), area: 'test', x: X - 0.5, y: Y + 0.5, item: 'stone', n: 1, delay: 0, left: true });
    }],
  ];
  it.each(refused)('%s says why it cannot be done, and a tap there shoots at no deer beside or behind the player', (_name, why, build) => {
    const sim = field();
    build(sim);
    const deer = at(sim, 'deer', 6, 0);
    for (const ang of [0, Math.PI / 2, -Math.PI / 2]) {
      place(sim, deer, 6, ang);
      // Also if the button was on the deer a moment ago.
      for (const aim of [null, { on: 'animal' as const, id: deer.id }]) {
        turn(sim, Math.PI, aim);
        expect(pickTarget(sim), `deer at ${ang}`).toMatchObject({ obstacle: why });
      }
      turn(sim, Math.PI);
      expect(taps(sim, deer, 6, ang), `deer at ${ang}`).toEqual(calm(Math.PI));
      // Whoever looks at the deer, or at nothing, has the shot as before.
      place(sim, deer, 6, ang);
      Object.assign(deer, { mode: 'feed', until: 999 });
      turn(sim, ang);
      expect(verb(sim), `facing the deer at ${ang}`).toBe('attack');
    }
  });

  it('a thumb that stays down after that shoots only at a deer that the player turns to, even if there is wood by then', () => {
    const sim = field();
    raise(sim, 'campfire', X - 1, Y).burns = 0;
    const p = sim.state.player;
    at(sim, 'deer', 6, 0);
    run(sim, 0.2, { action: true });
    p.pack.push({ item: 'wood', n: 5 });
    run(sim, 1, { action: true });
    // The fire needs a press of its own.
    expect([count(p.pack, 'wood'), count(p.pack, 'arrow'), p.facing]).toEqual([5, 10, Math.PI]);
    turn(sim, 0);
    run(sim, 1, { action: true });
    expect(count(p.pack, 'arrow')).toBeLessThan(10);
  });

  it('a rock without a pick does the same', () => {
    const sim = armed(newGame({ seed: 1, peaceful: true }));
    let n = 0;
    for (const o of sim.area.nodes.filter((o) => o.kind === 'boulder')) {
      bare(sim);
      delete sim.state.nodes[sim.area.id]![o.tile];
      standAt(sim, o.x + 1.1, o.y, Math.PI);
      if (pickTarget(sim)?.obstacle !== 'noPick') continue;
      const deer = at(sim, 'deer', 6, 0);
      expect(pickTarget(sim)).toMatchObject({ verb: 'mine', obstacle: 'noPick' });
      expect(taps(sim, deer, 6, 0)).toEqual(calm(Math.PI));
      place(sim, deer, 6, 0);
      turn(sim, 0);
      if (verb(sim) === 'attack') n++;
      sim.state.animals.splice(sim.state.animals.indexOf(deer), 1);
    }
    expect(n).toBeGreaterThan(0);
  });

  it('one that is nearer than the thing has the button: with a spear or a club, and between the player and a box', () => {
    for (const weapon of ['spear', 'club', 'bow'] as const) {
      for (const kind of ['hare', 'crab', 'deer'] as const) {
        const sim = field(weapon);
        raise(sim, 'storage', X - 1, Y);
        const p = sim.state.player;
        p.x += 0.2;
        expect(verb(sim), weapon).toBe('store');
        p.aim = null;
        const an = put(sim, kind, p.x - 0.55, p.y);
        expect(pickTarget(sim), `${kind}, ${weapon}`).toMatchObject({ verb: 'attack', foe: { id: an.id } });
        // On the far side of it, still within reach of the spear, it is the box again.
        p.x -= 0.1;
        an.x = p.x - 2;
        p.aim = null;
        sim.base.refresh();
        an.y = p.y + 0.4;
        expect(verb(sim), `${kind}, ${weapon}`).toBe('store');
        // Beside them, it is theirs as soon as they turn to it.
        place(sim, an, 1.6, Math.PI / 2);
        expect(verb(sim)).toBe('store');
        turn(sim, Math.PI / 2);
        expect(verb(sim)).toBe('attack');
      }
    }
  });

  it('one that runs off wounded can be shot again at once, and one that has calmed down is like any other', () => {
    const sim = field();
    raise(sim, 'storage', X - 1, Y);
    const deer = at(sim, 'deer', 7, Math.PI - 0.25);
    expect(verb(sim)).toBe('store');
    hurtAnimal(sim, deer, 10, 0, 0);
    expect(verb(sim)).toBe('attack');
    deer.mode = 'flee';
    expect(verb(sim)).toBe('attack');
    // Not if the player looks somewhere else.
    turn(sim, Math.PI + 0.6);
    expect(verb(sim)).toBe('store');
    turn(sim, Math.PI);
    deer.mode = 'feed';
    expect(deer.hp).toBeLessThan(ANIMALS.deer.hp);
    expect(verb(sim)).toBe('store');
  });
});

describe('under a thumb', () => {
  /** With a box in reach at the left and a deer at `ang` from it, 6 m away. */
  const both = (ang: number) => {
    const sim = armed(bare(newGame({ seed: 1, peaceful: true })));
    standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5, Math.PI);
    raise(sim, 'storage', FIELD.x - 1, FIELD.y);
    return { sim, p: sim.state.player, deer: at(sim, 'deer', 6, Math.PI + ang) };
  };
  const changes = (all: (string | undefined)[]) => all.filter((v, i) => i > 0 && v !== all[i - 1]).length;

  it('the button does not flicker when the thumb trembles, wherever the player looks', () => {
    for (const ang of [0.3, 0.5, 0.8, 1.2, 1.57, 2.5]) {
      let flips = 0;
      for (let look = -0.9; look < ang + 0.9; look += 0.02) {
        const { sim, p } = both(ang);
        const seen: (string | undefined)[] = [];
        for (let i = 0; i < 12; i++) {
          p.facing = Math.PI + look + (i % 2 ? 0.05 : -0.05);
          seen.push(verb(sim));
          run(sim, 1 / 30);
        }
        // The first look may be put right once.
        expect(changes(seen), `deer at ${ang}, looking ${look.toFixed(2)}: ${seen}`).toBeLessThanOrEqual(1);
        // Without a memory it would go back and forth somewhere.
        const fresh = [0.05, -0.05].map((o) => (turn(sim, Math.PI + look + o), verb(sim)));
        if (fresh[0] !== fresh[1]) flips++;
      }
      expect(flips, `deer at ${ang}`).toBeGreaterThan(0);
    }
  });

  it('nor when the deer walks to and fro, and turning all the way changes it once', () => {
    for (const look of [0, 0.2, 0.45, 0.6, 1]) {
      const { sim, p, deer } = both(0);
      p.facing = Math.PI + look;
      const seen: (string | undefined)[] = [];
      // Slowly from one side to the other, with small steps back.
      for (let i = 0; i < 400; i++) {
        place(sim, deer, 6, Math.PI - 1 + i * 0.006 + Math.sin(i) * 0.04);
        run(sim, 1 / 30);
        seen.push(verb(sim));
      }
      expect(changes(seen), `looking ${look}`).toBeLessThanOrEqual(2);
    }
    const { sim, p } = both(1.5);
    const seen: (string | undefined)[] = [];
    for (let i = 0; i <= 150; i++) {
      p.facing = Math.PI + i * 0.01;
      run(sim, 1 / 30);
      seen.push(verb(sim));
    }
    expect([seen[0], seen.at(-1), changes(seen)]).toEqual(['store', 'attack', 1]);
  });

  it('nor when a hare that is about as near as the box hops back and forth', () => {
    const { sim, p, deer } = both(0);
    Object.assign(deer, { kind: 'hare' });
    const seen: (string | undefined)[] = [];
    // The box begins half a metre from the player.
    for (let i = 0; i < 40; i++) {
      place(sim, deer, 0.5 + ANIMALS.hare.radius + (i % 2 ? 0.1 : -0.1), Math.PI);
      p.facing = Math.PI;
      seen.push(verb(sim));
      p.aim = aimAt(pickTarget(sim));
    }
    expect(changes(seen), `${seen}`).toBeLessThanOrEqual(1);
  });

  it('nor when the deer steps back and forth beside a bank, on the real island', () => {
    const sim = armed(bare(newGame({ seed: 1, area: 'island', peaceful: true })));
    const p = sim.state.player;
    const some = shores(sim).filter((_, i) => i % 40 === 0);
    expect(some.length).toBeGreaterThan(8);
    for (const s of some) {
      for (const side of [0.3, 0.5, 0.7, 1]) {
        standAt(sim, s.x, s.y, s.to + side / 2);
        sim.state.animals = [];
        const deer = at(sim, 'deer', 6, s.to + side);
        const seen: (string | undefined)[] = [];
        for (let i = 0; i < 30; i++) {
          place(sim, deer, 6, s.to + side + (i % 2 ? 0.05 : -0.05));
          p.facing = s.to + side / 2 + (i % 4 < 2 ? 0.04 : -0.04);
          run(sim, 1 / 30);
          seen.push(verb(sim));
        }
        expect(changes(seen), `${s.x}, ${s.y}, deer at ${side}: ${seen}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('a shot that has begun goes to the deer, also after a tap beside the water', () => {
    for (const ang of [0.6, 1, 2]) {
      const { sim, p, deer } = both(ang);
      p.facing = Math.PI + ang;
      run(sim, 1 / 30, { action: true });
      expect(p.act?.kind).toBe('attack');
      // It aims ahead of one that runs. Even if that is toward the box, the arrow is still for the deer.
      run(sim, 1 / 30);
      expect(p.striking).toBe(false);
      const { facing } = p;
      p.facing = Math.PI + ang / 3;
      expect(verb(sim), `deer at ${ang}`).toBe('attack');
      p.facing = facing;
      let hit = 0;
      run(sim, 1.5, (s) => ((hit += s.events.filter((e) => e.type === 'animalHit' && e.id === deer.id).length), {}));
      expect(hit, `deer at ${ang}`).toBe(1);
    }
  });

  it('a thumb that went down for work does not go on to shoot when that is done, and a new press does', () => {
    const { sim, p, deer } = both(Math.PI);
    sim.state.structures = [];
    sim.base.refresh();
    raise(sim, 'collector', FIELD.x - 1, FIELD.y).water = 2;
    p.facing = Math.PI;
    run(sim, 4, { action: true });
    expect([count(p.pack, 'cleanWater'), count(p.pack, 'arrow'), sim.state.arrows.length]).toEqual([2, 10, 0]);
    expect(pickTarget(sim)).toBeNull();
    run(sim, 1 / 30);
    expect(pickTarget(sim)).toMatchObject({ verb: 'attack', foe: { id: deer.id } });
    run(sim, 1, { action: true });
    expect(count(p.pack, 'arrow')).toBeLessThan(10);
    // Walking up with the thumb down is still a way to hunt.
    const far = both(0);
    place(far.sim, far.deer, 14, 0);
    turn(far.sim, 0);
    far.sim.state.structures = [];
    far.sim.base.refresh();
    run(far.sim, 0.2, { action: true });
    expect(far.p.pressed).toMatchObject({ verb: 'nothing' });
    place(far.sim, far.deer, 8, 0);
    run(far.sim, 0.5, { action: true });
    expect(count(far.p.pack, 'arrow')).toBe(9);
  });
});
