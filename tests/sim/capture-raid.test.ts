import { describe, expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { Omens } from '../../src/audio/omens.ts';
import { ATTENTION, BY_NIGHT, PROBE, RAID, STAGES, type Stage } from '../../src/data/attention.ts';
import { CAPTURE } from '../../src/data/caves.ts';
import { SITES } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { QUIET_AGAIN, QUIET_OUT } from '../../src/data/regions.ts';
import { SNARE, STRUCTURES } from '../../src/data/structures.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { gathering, turnOf } from '../../src/sim/systems/attention.ts';
import { hurtKept, spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { preyFor } from '../../src/sim/systems/quarry.ts';
import { damageState, gapTo, hurtStructure, middleOf, tilesAround } from '../../src/sim/systems/structures.ts';
import { rob } from '../../src/sim/systems/theft.ts';
import { dayNumber, dayTime } from '../../src/sim/systems/time.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { idleInput, type SimEvent, type Structure } from '../../src/sim/types.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { atStage } from '../helpers/attention.ts';
import { raise, settle, shelf, standAt } from '../helpers/build.ts';
import { untilCell } from '../helpers/captive.ts';

/** How being taken alive meets attention, raids and the camp: GAME_DESIGN section 7. */

const cave = getArea('tidewell');
const AWAY = TIME.day * CAPTURE.away;
const clock = (sim: Sim, day: number, time: number) => (sim.state.tick = Math.round(((day - 1) * TIME.day + time - TIME.start) * TICK_RATE));

/** A game on the island in which nobody is about, at this time of a day and this stage. */
function at(day: number, time: number, stage: Stage = 'watch', value = STAGES[stage] + 12, seed = 1): Sim {
  const sim = newGame({ seed, area: 'island' });
  sim.state.animals = [];
  sim.state.gone = [];
  clock(sim, day, time);
  atStage(sim, stage, value);
  return sim;
}
/** The same with a base in which no fire burns, and the player in it. */
function based(day: number, time: number, stage: Stage = 'watch', value = STAGES[stage] + 12, { seed = 1, site = SITES[0]! as (typeof SITES)[number] } = {}): Sim {
  const sim = at(day, time, stage, value, seed);
  settle(sim, site);
  for (const s of sim.state.structures) if (s.burns !== undefined) s.burns = 0;
  sim.base.refresh();
  const free = shelf(site).find((t) => !t.edge && sim.paths.open(sim.area, t.x, t.y))!;
  standAt(sim, free.x + 0.5, free.y + 0.5);
  return sim;
}

/** Lets time pass for somebody who stands still and whom nothing can hurt. */
function wait(sim: Sim, seconds: number, each: () => void = () => {}): SimEvent[] {
  const p = sim.state.player;
  const { x, y, area } = p;
  const out: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) {
    if (p.area === area) Object.assign(p, { x, y });
    Object.assign(p, { hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
    sim.step(idleInput());
    out.push(...sim.events);
    each();
  }
  return out;
}
/** Falls here and wakes in the cell. Nothing that is heard on the island may be told down there. */
function fall(sim: Sim): SimEvent[] {
  defeat(sim, 'kept');
  const events = untilCell(sim);
  expect(events.map((e) => e.type)).toEqual(['defeat', 'captured'].slice(events[0]?.type === 'defeat' ? 0 : 1));
  // Nobody listens to them here.
  sim.state.kept = [];
  return events;
}
const out = (sim: Sim) => goThrough(sim, 'tidewell');
/** Those who are on the island. The Hollow at their posts in the cave are none of these tests' business. */
const about = (sim: Sim) => sim.state.kept.filter((k) => k.area === 'island');

const damage = (sim: Sim) => sim.state.structures.reduce((n, s) => n + STRUCTURES[s.kind].hp - s.hp, 0);
const signs = (sim: Sim) => ({
  prints: sim.state.traces.filter((t) => t.kind === 'print' && t.area === 'island').length > 0,
  flags: sim.state.traces.filter((t) => t.kind === 'flag' && t.area === 'island').length > 0,
  damage: damage(sim),
});
/** Two blows of a hand that only knocks: the most that a night leaves behind which nobody saw. */
const UNSEEN = PROBE.damage * PROBE.unseen;

describe('attention in the half day until the player wakes', () => {
  it('falls with the time, twice as fast because they are far from the base and from every noise', () => {
    for (const sim of [based(4, 60, 'probe', 60), at(4, 60, 'probe', 60)]) {
      sim.state.attention.loud = { area: 'island', x: sim.state.player.x, y: sim.state.player.y };
      fall(sim);
      expect(AWAY).toBe(240);
      expect(sim.state.attention.value).toBeCloseTo(60 - ((ATTENTION.fades + ATTENTION.fadesAway) * AWAY) / 60, 5);
      // And goes on like that in the cell.
      const before = sim.state.attention.value;
      wait(sim, 30);
      expect(sim.state.attention.value - before).toBeCloseTo(-3.5, 3);
    }
  });

  it('counts the fires that burn at the camp in the part of it that is night', () => {
    const sim = based(4, 300, 'watch', 60);
    for (const s of sim.state.structures) if (s.kind === 'campfire') s.burns = 1e9;
    sim.base.refresh();
    const fires = sim.lamps.filter((l) => l.kind === 'campfire').length;
    expect(fires).toBeGreaterThan(0);
    fall(sim);
    const night = (TIME.day - TIME.nightStarts) / 60;
    expect(sim.state.attention.value).toBeCloseTo(60 - 7 * 4 + fires * ATTENTION.fire * night, 1);
  });

  it('decides on the stage at the dusk and at the dawn that fall into it, each of them once', () => {
    // Fallen at, what it is then, and which turns come after that: the value at each of them says which stage it is.
    for (const [time, value, stage] of [[100, 90, 'probe'], [100, 60, 'scout'], [250, 90, 'probe'], [300, 85, 'probe'], [420, 90, 'raid'], [20, 90, 'watch']] as const) {
      const sim = at(4, time, 'watch', value);
      let turns = 0;
      const { attention } = sim.state;
      let { turned } = attention;
      Object.defineProperty(attention, 'turned', { get: () => turned, set: (n: number) => (turns += n === turned ? 0 : 1, (turned = n)), enumerable: true });
      const from = turned;
      fall(sim);
      const passed = [TIME.duskStarts, TIME.day, TIME.day + TIME.duskStarts].filter((t) => t > time && t <= time + CAPTURE.fall + AWAY).length;
      expect(turns, `${time}`).toBe(passed);
      expect(turned, `${time}`).toBe(from + passed);
      expect(turned).toBe(turnOf(sim));
      expect(attention.stage, `${time} from ${value}`).toBe(stage);
    }
  });
});

describe('a raid that gets the player', () => {
  /** A raid that has been there for some seconds when the player falls. */
  function raided(seconds: number, seed = 1) {
    const sim = based(4, TIME.duskStarts - 1, 'raid', 90, { seed });
    sim.state.attention.stage = 'watch';
    const events = wait(sim, TIME.nightStarts + RAID.after[1] + 1 - TIME.duskStarts);
    expect(events.filter((e) => e.type === 'raid')).toHaveLength(1);
    wait(sim, seconds);
    return sim;
  }

  it('is over: attention is as after every raid, nobody is left, and it does not come again that night', () => {
    const sim = raided(10);
    const { raid } = sim.state.attention;
    expect(raid).toMatchObject({ over: false });
    expect(raid!.group).toBeGreaterThan(0);
    const night = dayNumber(sim);
    fall(sim);
    expect(dayNumber(sim)).toBe(night + 1);
    expect(sim.state.attention).toMatchObject({ raid: null, came: false, stage: 'watch' });
    expect(sim.state.attention.value).toBeCloseTo(ATTENTION.afterRaid - 28, 1);
    expect(sim.state.groups).toEqual({});
    out(sim);
    const events = wait(sim, 100);
    expect(events.filter((e) => e.type === 'raid')).toEqual([]);
  });

  it('goes on for as long as it takes to leave the signs of a night, but breaks nothing that it had not broken before', () => {
    for (const seed of [1, 2, 3]) {
      for (const seconds of [3, 40]) {
        const sim = raided(seconds, seed);
        sim.state.traces = [];
        const before = { pieces: sim.state.structures.map((s) => s.id), damage: damage(sim) };
        fall(sim);
        const after = signs(sim);
        const where = `seed ${seed}, ${seconds} s`;
        expect(after, where).toMatchObject({ prints: true, flags: true });
        expect(sim.state.structures.map((s) => s.id), where).toEqual(before.pieces);
        expect(after.damage - before.damage, where).toBeLessThanOrEqual(UNSEEN);
        expect(after.damage, where).toBeGreaterThan(0);
        // Once. Nothing more of it comes later, in the cave or after it.
        const [traces, hurt] = [sim.state.traces.length, damage(sim)];
        wait(sim, 20);
        out(sim);
        wait(sim, 20);
        expect(damage(sim), where).toBe(hurt);
        expect(sim.state.traces.length, where).toBeLessThanOrEqual(traces);
      }
    }
  });

  it('leaves the camp no better off than that of somebody who was elsewhere in such a night', () => {
    const taken = raided(3);
    taken.state.structures.forEach((s) => (s.hp = STRUCTURES[s.kind].hp));
    fall(taken);
    const elsewhere = based(4, TIME.duskStarts - 1, 'raid', 90);
    elsewhere.state.attention.stage = 'watch';
    const far = mouthOf('tidewell');
    expect(Math.hypot(far.x - elsewhere.home!.x, far.y - elsewhere.home!.y)).toBeGreaterThan(30);
    standAt(elsewhere, far.x, far.y + 1);
    wait(elsewhere, 3);
    // It never comes for them there, so all that the camp gets is what nobody saw.
    elsewhere.state.attention.raid!.at = Infinity;
    wait(elsewhere, TIME.day - dayTime(elsewhere) + 1);
    expect(signs(taken)).toEqual(signs(elsewhere));
    expect(signs(taken).damage).toBe(UNSEEN);
  });

  it('is not a second one if the player had beaten it: then nobody comes back to the camp', () => {
    const sim = raided(5);
    for (const k of [...sim.state.kept]) while (!k.dead) hurtKept(sim, k, 999, 1, 0);
    wait(sim, 1);
    expect(sim.state.attention).toMatchObject({ came: true, raid: { over: true } });
    sim.state.traces = [];
    const before = damage(sim);
    fall(sim);
    expect(signs(sim)).toEqual({ prints: false, flags: false, damage: before });
    expect(sim.state.attention.raid).toBeNull();
  });

  it('keeps what a thief had taken, as every thief does who gets away, and the box says so. It is not robbed twice', () => {
    const sim = based(4, 380, 'probe');
    const box = sim.state.structures.find((s) => s.kind === 'storage')!;
    box.box = [{ item: 'wood', n: 30 }];
    const loot = rob(sim, box)!;
    spawnKept(sim, 'watcher', sim.state.player.x + 6, sim.state.player.y).loot = loot;
    const left = structuredClone(box.box);
    fall(sim);
    expect(box.box).toEqual(left);
    expect(box.taken).toEqual(loot);
    expect(sim.state.drops.filter((d) => d.area === 'island')).toEqual([]);
    expect(sim.state.traces.filter((t) => t.kind === 'lid')).toHaveLength(1);
  });
});

describe('a night that the player is taken in', () => {
  it.each([['watch', false], ['scout', false], ['probe', true], ['raid', true]] as const)('leaves the signs of its stage (%s) at the camp, whether the dawn comes on the way or in the cell', (stage, damaged) => {
    const values: Record<Stage, number> = { watch: 5, scout: 30, probe: 60, raid: 90 };
    // By day before it, so that dusk decides in the half day, and at night.
    for (const time of [150, 380]) {
      const sim = based(4, time, 'watch', time < TIME.duskStarts ? values[stage] + 21 : values[stage]);
      if (time > TIME.duskStarts) atStage(sim, stage, values[stage]);
      fall(sim);
      if (time < TIME.duskStarts) {
        expect(sim.state.attention.stage, `${time}`).toBe(stage);
        expect(signs(sim), 'nobody has been there yet').toEqual({ prints: false, flags: false, damage: 0 });
        const events = wait(sim, TIME.day - dayTime(sim) + 1);
        expect(events.filter((e) => e.type === 'pieceHit' || e.type === 'raid'), 'nothing of it is heard down here').toEqual([]);
      }
      expect(dayNumber(sim)).toBe(5);
      expect(signs(sim), `${time}`).toEqual({ prints: stage !== 'watch', flags: stage !== 'watch', damage: damaged ? UNSEEN : 0 });
      expect(sim.state.traces.every((t) => t.area === 'island')).toBe(true);
    }
  });

  it('is the same for those who knock and had not begun, but not for those who had', () => {
    const night = (begun: boolean) => {
      const sim = based(4, 340, 'probe');
      sim.state.attention.loud = null;
      let hit = false;
      for (let i = 0; i < 3000 && !(begun ? hit : sim.state.attention.came); i++) {
        sim.step(idleInput());
        hit ||= sim.events.some((e) => e.type === 'pieceHit' || e.type === 'stolen');
      }
      expect(sim.state.attention.came).toBe(true);
      expect(hit).toBe(begun);
      const before = damage(sim);
      fall(sim);
      return damage(sim) - before;
    };
    expect(night(false)).toBe(UNSEEN);
    expect(night(true)).toBe(0);
  });
});

describe('a raid that is due while the player is under the ground', () => {
  /** Fallen by day, so that it is planned while they are carried off. Much earlier, and even the most attention would be below that stage at dusk. */
  const planned = (seed = 1) => {
    const sim = based(4, 80, 'watch', 100, { seed });
    fall(sim);
    expect(sim.state.attention.stage).toBe('raid');
    expect(sim.state.attention.raid).toMatchObject({ group: 0, over: false });
    return sim;
  };

  it('neither glows nor hums in there, and comes from the side of the land around the mouth of the cave', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const sim = planned(seed);
      expect(gathering(sim)).toBeNull();
      const [omens, beasts] = [new Omens(), new AnimalSigns()];
      for (let i = 0; i < 300; i++) {
        sim.step(idleInput());
        expect(omens.step(sim, () => 0.5)).toBeNull();
        expect(beasts.step(sim)).toBeNull();
      }
      const { from } = sim.state.attention.raid!;
      const { x, y } = mouthOf('tidewell');
      out(sim);
      expect(sim.paths.open(sim.area, Math.floor(x + Math.cos(from) * 18), Math.floor(y + Math.sin(from) * 18)), `seed ${seed}`).toBe(true);
    }
  });

  it('has passed if they come out later than that, and nobody comes for the rest of the night', () => {
    const sim = planned();
    const { at } = sim.state.attention.raid!;
    wait(sim, (at - sim.state.tick) / TICK_RATE + 1);
    expect(sim.state.attention.raid).toMatchObject({ group: 0, over: true });
    // It has not calmed them. It may come on the next night.
    expect(sim.state.attention.value).toBeGreaterThan(ATTENTION.afterRaid);
    out(sim);
    const events = wait(sim, TIME.day - dayTime(sim) - 2);
    expect(events.filter((e) => e.type === 'raid')).toEqual([]);
    expect(sim.state.kept).toEqual([]);
    expect(damage(sim)).toBe(0);
    wait(sim, 4);
    expect(signs(sim)).toEqual({ prints: true, flags: true, damage: UNSEEN });
  });

  it('gives whoever comes out just before it the time to notice its signs, and comes once', () => {
    let came = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const sim = planned(seed);
      const raid = sim.state.attention.raid!;
      wait(sim, (raid.at - sim.state.tick) / TICK_RATE - 3);
      out(sim);
      const [first, start] = [gathering(sim)!, sim.state.tick];
      expect(first.near).toBeGreaterThan(0.8);
      let last = first.near;
      let there = 0;
      const events = wait(sim, QUIET_OUT + 25, () => {
        const g = gathering(sim);
        if (sim.state.attention.raid?.group && !there) there = sim.state.tick;
        if (!g) return;
        expect(g.from).toBe(first.from);
        expect(g.near).toBeGreaterThanOrEqual(last - 1e-9);
        last = g.near;
      });
      expect(events.filter((e) => e.type === 'raid').length).toBeLessThan(2);
      if (!there) continue;
      came++;
      expect((there - start) / TICK_RATE).toBeGreaterThanOrEqual(QUIET_OUT);
      expect(sim.state.attention).toMatchObject({ came: true, raid: { over: false } });
    }
    expect(came).toBeGreaterThan(3);
  });
});

describe('the pieces of a base while the player is under the ground', () => {
  const aboutPieces = (events: readonly SimEvent[]) => events.filter((e) => ['pieceHit', 'pieceGives', 'pieceGone', 'sprung'].includes(e.type)).map((e) => e.type);
  const blows = (sim: Sim, s: Structure, n = 1): string[] => {
    sim.events.length = 0;
    for (let i = 0; i < n; i++) hurtStructure(sim, s, 30, 1, 0);
    return aboutPieces(sim.events);
  };

  it('are struck, groan and fall without a word of it down there, and with all of it outside', () => {
    const sim = based(4, 100);
    const [one, two, three] = sim.state.structures.filter((s) => s.kind === 'wall') as [Structure, Structure, Structure];
    const box = sim.state.structures.find((s) => s.kind === 'storage')!;
    box.box = [{ item: 'wood', n: 7 }];
    expect(blows(sim, one, 4)).toEqual(['pieceHit', 'pieceHit', 'pieceHit', 'pieceHit', 'pieceGives']);
    goThrough(sim, 'tidewell');
    expect(blows(sim, two, 4)).toEqual([]);
    expect(damageState(two)).toBe(3);
    expect(blows(sim, two, 2)).toEqual([]);
    expect(blows(sim, box, 4)).toEqual([]);
    expect(sim.state.structures).not.toContain(two);
    // What was in it lies on the island, where it stood.
    expect(sim.state.drops.filter((d) => d.item === 'wood')).toMatchObject([{ area: 'island', n: 7 }]);
    out(sim);
    expect(blows(sim, three, 6)).toEqual(['pieceHit', 'pieceHit', 'pieceHit', 'pieceHit', 'pieceGives', 'pieceHit', 'pieceHit', 'pieceGone']);
  });

  it('that a raid leaves about to fall still stand for whoever wakes in the cell, and nothing more is heard of them from the fall on', () => {
    const sim = based(4, 420, 'watch');
    const p = sim.state.player;
    const wall = sim.state.structures.find((s) => s.kind === 'wall')!;
    const m = middleOf(wall);
    const { r, x, y } = sim.home!;
    const d = Math.hypot(m.x - x, m.y - y);
    const k = spawnKept(sim, 'breaker', x + ((m.x - x) / d) * (r + 1.5), y + ((m.y - y) / d) * (r + 1.5));
    bind(sim, [k], true);
    // Every wall takes one blow more until its last state, whichever it goes for.
    for (const s of sim.state.structures) if (s.kind === 'wall') s.hp = STRUCTURES.wall.hp / 3 + 1;
    let struck: Structure | undefined;
    for (let i = 0; i < 1200 && !struck; i++) {
      Object.assign(p, { hp: 100 });
      sim.step(idleInput());
      const e = sim.events.find((o) => o.type === 'pieceGives');
      if (e) struck = sim.state.structures.find((s) => s.id === (e as { id: number }).id);
    }
    expect(damageState(struck!)).toBe(3);
    const before = { hp: struck!.hp, n: sim.state.structures.length };
    // Checks as well that the fall and the page after it are all that there is to hear.
    fall(sim);
    expect(sim.state.groups).toEqual({});
    expect(aboutPieces(wait(sim, 30))).toEqual([]);
    out(sim);
    expect(aboutPieces(wait(sim, 5))).toEqual([]);
    expect(struck!.hp).toBe(before.hp);
    expect(sim.state.structures).toHaveLength(before.n);
  });

  it('are never broken in a night that nobody saw, however weak they are, nor left about to fall by it', () => {
    let marked = 0;
    for (const seed of [1, 2, 3]) {
      for (const share of [1, 0.6, 0.35, 0.3, 0.1, 0.01]) {
        for (const where of ['base', 'cell', 'cave'] as const) {
          const sim = based(4, 380, 'probe', 60, { seed });
          for (const s of sim.state.structures) s.hp = Math.max(1, STRUCTURES[s.kind].hp * share);
          const was = new Map(sim.state.structures.map((s) => [s.id, { hp: s.hp, state: damageState(s) }]));
          if (where === 'cell') fall(sim);
          else if (where === 'cave') goThrough(sim, 'tidewell');
          else {
            // Far away on the island.
            const far = mouthOf('tidewell');
            standAt(sim, far.x, far.y + 1);
          }
          sim.state.visits!.lull = -1e9;
          const events = where === 'cell' ? [] : wait(sim, TIME.day - dayTime(sim) + 1);
          const what = `seed ${seed}, ${share}, ${where}`;
          expect(dayNumber(sim), what).toBe(5);
          expect(events.filter((e) => e.type === 'pieceGives' || e.type === 'pieceGone'), what).toEqual([]);
          expect(sim.state.structures.map((s) => s.id), what).toEqual([...was.keys()]);
          for (const s of sim.state.structures) {
            const { hp, state } = was.get(s.id)!;
            if (s.hp === hp) continue;
            marked++;
            expect(s.hp, what).toBeGreaterThanOrEqual(hp / 2);
            // Whoever comes home finds it no worse than cracked, unless it was about to fall before.
            if (state < 2) expect(damageState(s), what).toBeLessThan(3);
          }
        }
      }
    }
    expect(marked).toBeGreaterThan(9);
  });

  it('go on by themselves: a snare catches and wears in the half day until the cell, and never more than it is good for', () => {
    const sim = based(4, 100);
    const gate = sim.state.structures.find((s) => s.kind === 'gate')!;
    const free = shelf(SITES[0]!).filter((t) => !t.edge && !sim.base.at(sim.area, t.y * sim.area.w + t.x) && sim.paths.open(sim.area, t.x, t.y) && gapTo(gate, { x: t.x + 0.5, y: t.y + 0.5 }) > 1);
    const p = sim.state.player;
    const [good, spent] = free.filter((t) => Math.hypot(t.x + 0.5 - p.x, t.y + 0.5 - p.y) > 1.5).slice(0, 2).map((t) => raise(sim, 'snare', t.x, t.y)) as [Structure, Structure];
    spent.hp = 1;
    sim.rng.chance = () => true;
    fall(sim);
    expect([good.caught, good.hp]).toEqual([true, STRUCTURES.snare.hp * (1 - 1 / SNARE.uses)]);
    expect([spent.caught, spent.hp]).toEqual([undefined, 1]);
    expect(aboutPieces(wait(sim, SNARE.every + 1))).toEqual([]);
    expect(good.hp).toBe(STRUCTURES.snare.hp * (1 - 1 / SNARE.uses));
  });

  it('are judged by the ways of the island: the player down there is behind none of its walls, and what broke meanwhile is known at once outside', () => {
    const sim = based(4, 100);
    const p = sim.state.player;
    const home = { x: p.x, y: p.y };
    const walls = sim.state.structures.filter((s) => s.kind === 'wall');
    const { r, x, y } = sim.home!;
    const outside = (() => {
      for (let i = 0; i < 64; i++) {
        const at = { x: x + Math.cos(i / 10) * (r + 3), y: y + Math.sin(i / 10) * (r + 3) };
        if (sim.paths.shutOff(sim.area, at, p)) return at;
      }
      throw new Error('nobody is kept out');
    })();
    const k = spawnKept(sim, 'breaker', outside.x, outside.y);
    bind(sim, [k], true);
    const nearest = [...sim.breakables].sort((a, b) => gapTo(a, k) - gapTo(b, k))[0]!;
    // A little farther on is one that a single blow would bring down.
    const weak = walls.filter((s) => s !== nearest && sim.paths.joins(sim.area, tilesAround(sim, s), k, p)).sort((a, b) => gapTo(a, k) - gapTo(b, k))[2]!;
    weak.hp = 5;
    expect(preyFor(sim, k)).toBe(weak);
    // On the other map they stand at a place whose numbers would be behind these walls. It keeps nobody from anything here.
    Object.assign(p, { area: 'tidewell', ...home });
    expect(preyFor(sim, k)).not.toBe(weak);
    Object.assign(p, { area: 'island' });
    goThrough(sim, 'tidewell');
    hurtStructure(sim, weak, 99);
    out(sim);
    standAt(sim, home.x, home.y);
    expect(sim.paths.shutOff(sim.area, outside, home)).toBe(false);
  });
});

describe('what happens in the cave', () => {
  it('does not feed the attention on the island: neither blows, nor blood, nor the door', () => {
    const sim = based(4, 60, 'probe', 70);
    fall(sim);
    const before = { value: sim.state.attention.value, loud: structuredClone(sim.state.attention.loud) };
    const p = sim.state.player;
    const k = spawnKept(sim, 'hollow', p.x + 1, p.y);
    const door = cave.nodes.find((n) => n.kind === 'cellDoor')!;
    const events: SimEvent[] = [];
    standAt(sim, door.x - 0.9, door.y);
    hurtKept(sim, k, 999, 1, 0);
    for (let i = 0; i < 300; i++) {
      Object.assign(p, { hp: 100 });
      sim.step({ ...idleInput(), action: i > 3 });
      events.push(...sim.events);
    }
    expect(events.filter((e) => e.type === 'nodeGone')).toHaveLength(1);
    expect(events.some((e) => e.type === 'keptHit') || k.dead).toBe(true);
    expect(sim.state.attention.value).toBeCloseTo(before.value - (7 * 300) / 30 / 60, 3);
    expect(sim.state.attention.loud).toEqual(before.loud);
  });
});

describe('coming out', () => {
  it('leaves a quiet moment at every hour, and whoever would have come in it comes at its end', () => {
    for (const [time, stage, due] of [[340, 'watch', 345], [330, 'scout', 345], [400, 'scout', 420], [300, 'probe', 350]] as const) {
      for (let seed = 1; seed <= 5; seed++) {
        const sim = at(4, time, stage, STAGES[stage] + 12, seed);
        sim.state.visits!.lull = 1000;
        goThrough(sim, 'tidewell');
        out(sim);
        const start = sim.state.tick;
        const late = (due - time) * TICK_RATE < QUIET_OUT * TICK_RATE;
        wait(sim, QUIET_OUT - 0.1);
        expect(about(sim), `${stage} at ${time}, seed ${seed}`).toEqual([]);
        expect(late).toBe(true);
        wait(sim, 0.2);
        expect(about(sim).length, `${stage} at ${time}, seed ${seed}`).toBeGreaterThan(0);
        expect(sim.state.tick - start).toBeLessThan((QUIET_OUT + 1) * TICK_RATE);
      }
    }
  });

  it('leaves it also if somebody is due in the very tick of coming out, or in the one before or after', () => {
    for (const { at: due } of [...BY_NIGHT.watch, ...BY_NIGHT.scout, ...BY_NIGHT.probe]) {
      const stage = (['watch', 'scout', 'probe'] as const).find((id) => BY_NIGHT[id].some((v) => v.at === due))!;
      for (const early of [-1, 0, 1]) {
        const sim = at(4, due - 1, stage);
        goThrough(sim, 'tidewell');
        sim.state.kept = [];
        standAt(sim, cave.spawn.x, cave.spawn.y);
        // The button is let go before it is pressed, as a thumb does it. Then the next tick is the one.
        sim.step(idleInput());
        sim.state.tick += TICK_RATE - 2 - early;
        sim.step({ ...idleInput(), action: true });
        expect(sim.events).toContainEqual({ type: 'entered', area: 'island' });
        expect(Math.round(dayTime(sim) * TICK_RATE)).toBe(due * TICK_RATE - early);
        // Those who come at any hour are not meant.
        sim.state.visits!.lull = -1000;
        const what = `${stage}, due at ${due}, ${early} ticks after coming out`;
        expect(about(sim), what).toEqual([]);
        wait(sim, QUIET_OUT - 1 / TICK_RATE);
        expect(about(sim), what).toEqual([]);
        wait(sim, 2 / TICK_RATE);
        // Whoever was due before that came for nobody, and that is not made up for. And at dawn it is too late for them.
        if (early >= 0 && due + QUIET_OUT - early / TICK_RATE < TIME.day) expect(about(sim).length, what).toBeGreaterThan(0);
        else expect(about(sim), what).toEqual([]);
      }
    }
  });

  it('finds nobody at the door who was there when the player went in, on either side', () => {
    const sim = at(4, 100);
    const p = sim.state.player;
    const m = mouthOf('tidewell');
    standAt(sim, m.x, m.y + 1);
    Object.assign(spawnKept(sim, 'watcher', m.x + 1, m.y + 2), { mode: 'strike', t: 0.4 });
    goThrough(sim, 'tidewell');
    expect(about(sim)).toEqual([]);
    sim.state.kept = [];
    const post = cave.cave!.guards[0]!;
    const k = spawnKept(sim, 'hollow', p.x, p.y - 1);
    Object.assign(k, { post: { ...post }, mode: 'strike', heard: { x: p.x, y: p.y } });
    out(sim);
    expect(sim.state.kept).toEqual([k]);
    goThrough(sim, 'tidewell');
    expect(k).toMatchObject({ x: post.x, y: post.y, mode: 'listen', heard: null });
  });

  it('gives a quiet minute once in half a day, and to somebody who was held always: whoever goes in and out all the time is found like anybody else', () => {
    const sim = at(4, 100);
    const { state: s } = sim;
    const quiet = () => (s.quiet - s.tick) / TICK_RATE;
    s.visits!.lull = 1000;
    goThrough(sim, 'tidewell');
    out(sim);
    expect(quiet()).toBe(QUIET_OUT);
    expect(s.visits!.lull).toBe(0);
    // In and out again at once, and later, and the minute runs out as it would have.
    for (const seconds of [5, 20, 60]) {
      wait(sim, seconds);
      const [left, lull] = [s.quiet, s.visits!.lull];
      goThrough(sim, 'tidewell');
      out(sim);
      expect([s.quiet, s.visits!.lull]).toEqual([left, lull]);
    }
    s.tick = s.quiet + QUIET_AGAIN * TICK_RATE - 1;
    goThrough(sim, 'tidewell');
    out(sim);
    expect(quiet()).toBeLessThan(0);
    s.tick = s.quiet + QUIET_AGAIN * TICK_RATE;
    goThrough(sim, 'tidewell');
    out(sim);
    expect(quiet()).toBe(QUIET_OUT);
    // The next defeat would be the last, so a captive gets one whatever was before it.
    wait(sim, 90);
    fall(sim);
    s.quiet = s.tick - 1;
    out(sim);
    expect(quiet()).toBe(QUIET_OUT);
  });

  /** A raid on the camp that has been there for some seconds. The player has run to the mouth of the cave in the meantime. */
  const chased = (seconds = 4, seed = 1) => {
    const sim = based(4, TIME.duskStarts - 1, 'raid', 90, { seed });
    sim.state.attention.stage = 'watch';
    wait(sim, TIME.nightStarts + RAID.after[1] + seconds - TIME.duskStarts);
    expect(sim.state.attention.raid!.group).toBeGreaterThan(0);
    return sim;
  };

  it('does not end a raid for whoever has slipped away from it: those who are left are there again, not at once, not unheard, and no more of them', () => {
    for (const seconds of [0, 30, 60]) {
      const sim = chased();
      const [first] = about(sim);
      // One of them has had enough and runs.
      first!.mode = 'flee';
      const { value } = sim.state.attention;
      const left = about(sim).filter((k) => k !== first).map((k) => k.type).sort();
      expect(left.length).toBeGreaterThan(0);
      goThrough(sim, 'tidewell');
      expect(about(sim)).toEqual([]);
      expect(gathering(sim), 'nothing of it is heard in there').toBeNull();
      wait(sim, seconds);
      expect(sim.state.attention).toMatchObject({ raid: { over: false, group: 0 } });
      expect(sim.state.attention.value).toBeLessThanOrEqual(value);
      out(sim);
      // The glow and the hum say so in the first moment.
      const start = sim.state.tick;
      expect(gathering(sim)!.near).toBeGreaterThan(0.5);
      let there = 0;
      const events = wait(sim, RAID.regroup + 6, () => {
        if (!there && sim.state.attention.raid?.group) {
          there = (sim.state.tick - start) / TICK_RATE;
          expect(about(sim).filter((k) => k.group === sim.state.attention.raid!.group).map((k) => k.type).sort(), `${seconds}`).toEqual(left);
        }
      });
      expect(events.filter((e) => e.type === 'raid'), `${seconds}`).toHaveLength(1);
      // Whoever has just come out has a quiet minute from everybody else, but these have seen them.
      expect(sim.state.quiet).toBeGreaterThan(sim.state.tick);
      expect(there, `${seconds}`).toBeGreaterThanOrEqual(RAID.regroup);
    }
  });

  it('is neither a trap: whoever stays outside meets them each time, however often they were in there, and there is always the time to notice them', () => {
    const sim = chased();
    for (let i = 0; i < 3; i++) {
      goThrough(sim, 'tidewell');
      wait(sim, 5);
      out(sim);
      expect(gathering(sim)).not.toBeNull();
      expect(sim.state.attention.raid!.group).toBe(0);
      const from = sim.state.tick;
      let there = 0;
      wait(sim, RAID.regroup + 6, () => (there ||= sim.state.attention.raid?.group ? (sim.state.tick - from) / TICK_RATE : 0));
      expect(there, `${i}`).toBeGreaterThanOrEqual(RAID.regroup);
      expect(there, `${i}`).toBeLessThan(RAID.regroup + 6);
    }
  });

  it('is over for one who stays in there until dawn, but not their interest, and the camp has the signs of a night that nobody saw', () => {
    const sim = chased();
    const before = damage(sim);
    const value = sim.state.attention.value;
    goThrough(sim, 'tidewell');
    wait(sim, TIME.day - dayTime(sim) + 1);
    expect(sim.state.attention.raid).toBeNull();
    // It fell with the time and by nothing else: a raid that was fought would have left 30.
    expect(sim.state.attention.value).toBeGreaterThan(ATTENTION.afterRaid);
    expect(sim.state.attention.value).toBeLessThan(value);
    expect(damage(sim) - before).toBeGreaterThan(0);
    out(sim);
    expect(wait(sim, 100).filter((e) => e.type === 'raid')).toEqual([]);
  });

  it('gives one who goes in again every time, just before they are there, the same as staying in there: the night is over at dawn, and the camp has the signs of it', () => {
    const sim = chased();
    const before = damage(sim);
    const there: number[] = [];
    while (dayTime(sim) > TIME.nightStarts) {
      goThrough(sim, 'tidewell');
      wait(sim, 5);
      out(sim);
      wait(sim, RAID.regroup - 1, () => there.push(sim.state.attention.raid?.group ?? 0));
    }
    expect(there.filter((g) => g)).toEqual([]);
    expect(sim.state.attention.raid).toBeNull();
    expect(sim.state.attention.value).toBeGreaterThan(ATTENTION.afterRaid);
    expect(damage(sim) - before).toBeGreaterThan(0);
  });

  it('comes late also to a raid that was due while they were in there by their own will', () => {
    const sim = at(4, TIME.nightStarts + 5, 'raid', 90);
    sim.state.attention.raid = { since: sim.state.tick, at: sim.state.tick + 20 * TICK_RATE, from: 0, group: 0, over: false };
    goThrough(sim, 'tidewell');
    wait(sim, 60);
    expect(sim.state.attention.raid).toMatchObject({ group: 0, over: false });
    out(sim);
    const events = wait(sim, QUIET_OUT + 10);
    expect(events.filter((e) => e.type === 'raid')).toHaveLength(1);
  });

  it('is of no use against a raid that has had enough: that one is over, as it is when it runs', () => {
    const sim = chased();
    sim.state.groups[sim.state.attention.raid!.group]!.broken = true;
    goThrough(sim, 'tidewell');
    expect(sim.state.attention.raid).toMatchObject({ over: true });
    out(sim);
    expect(wait(sim, 90).filter((e) => e.type === 'raid')).toEqual([]);
  });

  it('does not make birds fly up that sang before the player was taken', () => {
    const sim = at(4, 150);
    const omens = new Omens();
    const heard: string[] = [];
    const listen = (seconds: number) => wait(sim, seconds, () => {
      const o = omens.step(sim, () => 0.4);
      if (o) heard.push(o.sound);
    });
    const tree = sim.area.nodes.find((n) => n.kind === 'pine' && sim.paths.open(sim.area, Math.floor(n.x), Math.floor(n.y) + 1))!;
    standAt(sim, tree.x, tree.y + 6);
    listen(30);
    expect(heard).toContain('chirp');
    fall(sim);
    heard.length = 0;
    listen(1);
    // On the night of a raid, when none of them sings.
    clock(sim, 4, 340);
    atStage(sim, 'raid');
    sim.state.attention.raid = { since: sim.state.tick - 300, at: sim.state.tick + 9000, from: 0, group: 0, over: false };
    out(sim);
    standAt(sim, tree.x, tree.y + 6);
    listen(10);
    expect(new Set(heard)).toEqual(new Set(['hum']));
  });
});

