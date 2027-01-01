import { describe, expect, it } from 'vitest';
import { ATTENTION, BY_NIGHT, PROBE, RAID, SCOUT, STAGES, THEFT, TRACES, type Stage } from '../../src/data/attention.ts';
import { SITES } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { NODES, type NodeKind } from '../../src/data/nodes.ts';
import { REGIONS } from '../../src/data/regions.ts';
import { NIGHT_ATTACK } from '../../src/data/sleep.ts';
import { STRUCTURES } from '../../src/data/structures.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { gathering, homeNear, hushed, stepAttention, stir, turnOf } from '../../src/sim/systems/attention.ts';
import { hurtKept, spawnKept } from '../../src/sim/systems/kept.ts';
import { canGetAt } from '../../src/sim/systems/keptErrands.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { endRaid, raidParty } from '../../src/sim/systems/raid.ts';
import { sleep, stageNow } from '../../src/sim/systems/sleep.ts';
import { tilesAround } from '../../src/sim/systems/structures.ts';
import { closeBox, rob } from '../../src/sim/systems/theft.ts';
import { dayNumber, dayTime } from '../../src/sim/systems/time.ts';
import { leaveTrace } from '../../src/sim/systems/traces.ts';
import { nightVisit } from '../../src/sim/systems/unseen.ts';
import { idleInput, type SimEvent, type Structure } from '../../src/sim/types.ts';
import { atStage } from '../helpers/attention.ts';
import { raise, settle, shelf, standAt } from '../helpers/build.ts';
import { fighter } from '../helpers/fighter.ts';
import { live, LOUD, QUIET } from '../helpers/lives.ts';
import { evening, untilThen } from '../helpers/night.ts';

/** What GAME_DESIGN section 5 says. The table is written out here once more, so that nobody changes a number in the data by accident. */

const STAGE_NAMES: Stage[] = ['watch', 'scout', 'probe', 'raid'];
const [COAST] = SITES;
const clock = (sim: Sim, day: number, time: number) => (sim.state.tick = Math.round(((day - 1) * TIME.day + time - TIME.start) * TICK_RATE));

/** A game at this time of a day, in which nothing has happened yet. The value starts in the middle, so that it can go either way. */
function at(day: number, time: number, value = 40, seed = 1): Sim {
  const sim = newGame({ seed, area: 'island' });
  clock(sim, day, time);
  Object.assign(sim.state.attention, { value, turned: turnOf(sim) });
  return sim;
}
/** The same with a base on one of the sites, and the player inside it. */
function based(day: number, time: number, { seed = 1, site = COAST! as (typeof SITES)[number] } = {}) {
  const sim = at(day, time, 40, seed);
  const pieces = settle(sim, site);
  const free = shelf(site).find((t) => !t.edge && sim.paths.open(sim.area, t.x, t.y))!;
  standAt(sim, free.x + 0.5, free.y + 0.5);
  return { sim, ...pieces, bed: { x: free.x + 0.5, y: free.y + 0.5 } };
}

/** Lets time pass for somebody who stands still and whom nothing can hurt. Gives back all that happened. */
function wait(sim: Sim, seconds: number, each: () => void = () => {}): SimEvent[] {
  const p = sim.state.player;
  const spot = { x: p.x, y: p.y };
  const out: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) {
    Object.assign(p, spot, { hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
    sim.step(idleInput());
    out.push(...sim.events);
    each();
  }
  return out;
}
const count = (all: readonly SimEvent[], type: SimEvent['type']) => all.filter((e) => e.type === type).length;

describe('what raises and lowers it', () => {
  const value = (sim: Sim) => sim.state.attention.value;
  /** What one tick does in which this happens, without what time does. */
  function gain(event: SimEvent): number {
    const run = (events: SimEvent[]) => {
      const sim = at(4, 150);
      sim.events.push(...events);
      stepAttention(sim);
      return value(sim);
    };
    return Math.round((run([event]) - run([])) * 1000) / 1000;
  }
  const node = (type: 'nodeHit' | 'nodeGone', kind: NodeKind) => ({ type, node: 1, kind, x: 0, y: 0, dx: 1, dy: 0, weak: false }) as SimEvent;
  const hit = (dead: boolean): SimEvent => ({ type: 'keptHit', id: 1, x: 0, y: 0, dx: 1, dy: 0, damage: 1, dead });

  it('work, fights and blood, each as much as the table says', () => {
    expect(gain(node('nodeHit', 'pine'))).toBe(0.25);
    expect(gain(node('nodeGone', 'pine'))).toBe(1.5);
    const rock = (Object.keys(NODES) as NodeKind[]).find((k) => NODES[k].harvest === 'mine')!;
    expect(gain(node('nodeHit', rock))).toBe(0.3);
    expect(gain(node('nodeGone', rock))).toBe(0);
    expect(gain(hit(false))).toBe(0.3);
    expect(gain(hit(true))).toBe(4.3);
    expect(gain({ type: 'playerHurt', x: 0, y: 0, dx: 1, dy: 0, damage: 1 })).toBe(0.3);
    // An animal that is hit sounds like a fight. That it dies is worth nothing more: the table has only the Kept.
    for (const dead of [false, true]) expect(gain({ type: 'animalHit', id: 1, kind: 'boar', x: 0, y: 0, dx: 1, dy: 0, damage: 1, dead })).toBe(0.3);
    for (const type of ['animalBolt', 'animalAlert'] as const) expect(gain({ type, id: 1, kind: 'deer', x: 0, y: 0, why: 'player' })).toBe(0);
    expect(gain({ type: 'step', x: 0, y: 0, ground: 1, loud: 8 })).toBe(0);
  });

  it('a real blow at a tree counts, and so does the tree that comes down', () => {
    const sim = at(4, 150);
    const n = sim.area.nodes.find((o) => o.kind === 'pine' && sim.paths.open(sim.area, Math.floor(o.x), Math.floor(o.y) + 1))!;
    standAt(sim, n.x, n.y + 0.95, -Math.PI / 2);
    Object.assign(sim.state.player, { pack: [{ item: 'stoneAxe', n: 1 }], weapon: 'stoneAxe' });
    // Otherwise it would count as being far from any noise until the first blow.
    sim.state.attention.loud = { area: 'island', x: n.x, y: n.y };
    const before = value(sim);
    const all: SimEvent[] = [];
    let ticks = 0;
    for (; ticks < 600 && !count(all, 'nodeGone'); ticks++) {
      sim.step({ ...idleInput(), action: true });
      all.push(...sim.events);
    }
    expect(count(all, 'nodeGone')).toBe(1);
    expect(value(sim) - before).toBeCloseTo(count(all, 'nodeHit') * 0.25 + 1.5 - (2 * ticks) / 30 / 60, 5);
  });

  it('finishing one that is down costs as much as a kill, and being dragged off costs nothing', () => {
    const downed = () => {
      const sim = newGame({ seed: 1, peaceful: true });
      clock(sim, 4, 150);
      Object.assign(sim.state.attention, { value: 40, turned: turnOf(sim) });
      const p = sim.state.player;
      const all = [2, 3, 4].map((d) => spawnKept(sim, 'watcher', p.x + d, p.y - 5));
      bind(sim, all);
      Object.assign(all[0]!, { hp: 0, mode: 'down', dead: false, t: 0, plan: 0 });
      return { sim, one: all[0]! };
    };
    const saved = downed();
    // The other two may hit the player meanwhile, and that is heard.
    const blows = count(wait(saved.sim, 40), 'playerHurt');
    expect(saved.sim.state.kept).not.toContain(saved.one);
    expect(value(saved.sim)).toBeLessThan(40 + blows * 0.3);
    const { sim, one } = downed();
    hurtKept(sim, one, 10, 1, 0);
    stepAttention(sim);
    expect(value(sim)).toBeCloseTo(44.3, 1);
  });

  it('time, more of it far from the base and from the last noise', () => {
    const { sim } = based(4, 100);
    const p = sim.state.player;
    const home = sim.home!;
    const minute = (from: () => void) => {
      from();
      const before = value(sim);
      sim.state.kept = [];
      sim.state.visits!.lull = -1000;
      wait(sim, 6);
      return Math.round((value(sim) - before) * 10 * 100) / 100;
    };
    expect(minute(() => {})).toBe(-2);
    const far = [...LAND(sim)].find((o) => Math.hypot(o.x - home.x, o.y - home.y) > 70)!;
    expect(minute(() => standAt(sim, far.x, far.y))).toBe(-4);
    // Somebody who chops there is not hiding.
    sim.state.attention.loud = { area: 'island', x: p.x + 5, y: p.y };
    expect(minute(() => {})).toBe(-2);
  });

  it('a noise that carries is remembered, a quiet step is not', () => {
    const sim = at(4, 150);
    const { player: p } = sim.state;
    sim.state.noises.push({ x: p.x, y: p.y, radius: 6, left: 0.5 } as never);
    stepAttention(sim);
    expect(sim.state.attention.loud).toBeNull();
    sim.state.noises.push({ x: p.x + 1, y: p.y, radius: 20, left: 0.5 } as never);
    stepAttention(sim);
    expect(sim.state.attention.loud).toEqual({ area: 'island', x: p.x + 1, y: p.y });
  });

  it('every fire that burns at night, but none by day', () => {
    const change = (time: number, fires: number) => {
      const { sim, home } = based(4, time);
      for (const s of home) if (s.kind === 'campfire' || s.kind === 'standingTorch') s.burns = 0;
      const own = home.filter((s) => s.kind === 'campfire').slice(0, fires);
      if (fires > 1) own.push(raise(sim, 'campfire', Math.floor(sim.state.player.x), Math.floor(sim.state.player.y)));
      for (const f of own) f.burns = 1e9;
      sim.base.refresh();
      const before = value(sim);
      wait(sim, 3);
      return Math.round((value(sim) - before) * 20 * 100) / 100;
    };
    expect(change(345, 0)).toBe(-2);
    expect(change(345, 1)).toBe(6);
    expect(change(345, 2)).toBe(14);
    expect(change(150, 1)).toBe(-2);
  });

  it('a night slept through takes 8 more', () => {
    const after = (sleeps: boolean) => {
      const { sim, home } = based(4, TIME.nightStarts + 1);
      for (const s of home) if (s.burns !== undefined) s.burns = 0;
      sim.base.refresh();
      atStage(sim, 'watch', 60);
      if (sleeps) sleep(sim, home.find((s) => s.kind === 'shelter')!);
      else {
        sim.state.visits = undefined as never;
        wait(sim, TIME.day - TIME.nightStarts - 1);
      }
      expect(dayNumber(sim)).toBe(5);
      return value(sim);
    };
    expect(after(false) - after(true)).toBeCloseTo(8, 1);
    expect(ATTENTION.decoy).toBe(6);
  });

  it('never goes below nothing, nor above what the day allows', () => {
    const top = (day: number) => {
      const sim = at(day, 150, 0);
      stir(sim, 500);
      return value(sim);
    };
    expect([1, 2, 3, 9].map(top)).toEqual([30, 55, 100, 100]);
    const sim = at(5, 150, 1);
    stir(sim, -500);
    expect(value(sim)).toBe(0);
  });
});

/** Open ground all over the island, in a fixed order. */
function* LAND(sim: Sim): Generator<{ x: number; y: number }> {
  const a = sim.area;
  for (let y = 5; y < a.h; y += 7) for (let x = 5; x < a.w; x += 7) if (sim.paths.open(a, x, y) && sim.paths.mayReach(a, { x: a.spawn.x, y: a.spawn.y }, { x, y }, {})) yield { x: x + 0.5, y: y + 0.5 };
}

describe('stages', () => {
  it('begin at 0, 25, 50 and 75, from dusk or from dawn on', () => {
    expect(STAGES).toEqual({ watch: 0, scout: 25, probe: 50, raid: 75 });
    for (const [time, turn] of [[150, TIME.duskStarts], [400, TIME.day]] as const) {
      for (const [v, stage] of [[24.9, 'watch'], [25.1, 'scout'], [49.9, 'scout'], [50.1, 'probe'], [74.9, 'probe'], [75.1, 'raid']] as const) {
        const sim = at(4, time, 0);
        sim.state.visits = undefined as never;
        const set = () => (sim.state.attention.value = v);
        wait(sim, 20, set);
        expect(sim.state.attention.stage, `${v} in between`).toBe('watch');
        clock(sim, 4, turn - 1);
        wait(sim, 0.9, set);
        expect(sim.state.attention.stage, `${v} a moment before`).toBe('watch');
        wait(sim, 0.3, set);
        expect(sim.state.attention.stage, `${v} at ${turn}`).toBe(stage);
      }
    }
  });

  it('stay at watch on the first night and at probe on the second, and no raid comes before the third, whatever the value is', () => {
    const night = (day: number) => {
      const sim = at(day, TIME.duskStarts - 1, 0);
      sim.state.attention.value = 100;
      stir(sim, 0);
      wait(sim, 2);
      return sim.state.attention.stage;
    };
    expect([1, 2, 3].map(night)).toEqual(['scout', 'probe', 'raid']);
    // Also if the caps were set higher.
    const sim = at(2, TIME.duskStarts - 1 / 30, 100);
    sim.state.attention.value = 1000;
    const { caps } = ATTENTION;
    try {
      Object.assign(ATTENTION, { caps: [] });
      wait(sim, 1);
      expect(sim.state.attention).toMatchObject({ stage: 'probe', raid: null });
    } finally {
      Object.assign(ATTENTION, { caps });
    }
  });

  it('are told to nobody: what the player may read has neither the number nor the name', () => {
    const sim = at(4, 150, 88);
    const all = wait(sim, 2);
    for (const e of all) expect(JSON.stringify(e)).not.toMatch(/attention|stage|88/);
  });
});

/** No fire burns tonight. */
function dark(sim: Sim): void {
  for (const o of sim.state.structures) if (o.burns !== undefined) o.burns = 0;
  sim.base.refresh();
}

/** From dusk to the next dawn at this stage. The player stands in the base or somewhere else, and holds out. */
function night(stage: Stage, { site = COAST! as (typeof SITES)[number], day = 4, seed = 1, value = undefined as number | undefined, each = (_: Sim) => {}, prepare = (_: Sim, __: Structure[]) => {} } = {}) {
  const b = based(day, TIME.duskStarts - 1, { site, seed });
  prepare(b.sim, b.home);
  atStage(b.sim, stage, value ?? STAGES[stage] + 14);
  // The turn to dusk decides by the value alone.
  b.sim.state.attention.stage = 'watch';
  const events = wait(b.sim, TIME.day - TIME.duskStarts, () => each(b.sim));
  return { ...b, events };
}

describe('what they do about it', () => {
  it('those who watch are as many as belong to the region, and stare without coming for the base', () => {
    for (const site of SITES) {
      const { sim } = based(4, 100, { site });
      atStage(sim, 'watch', 5);
      sim.state.visits!.lull = 1000;
      const events = wait(sim, 25);
      expect(sim.state.kept.map((k) => k.type), site.region).toEqual(REGIONS[site.region].kept.group);
      expect(sim.state.traces, site.region).toEqual([]);
      expect(count(events, 'keptSignal') + count(events, 'pieceHit')).toBe(0);
      // Heard once, when it is near enough to be found.
      expect(count(events, 'keptNear'), site.region).toBeGreaterThan(0);
      expect(count(events, 'keptNear')).toBeLessThanOrEqual(sim.state.kept.length);
      expect(sim.state.kept.some((k) => Math.hypot(k.x - sim.state.player.x, k.y - sim.state.player.y) < 13), site.region).toBe(true);
    }
  });

  it('scouts go round the base in a pair, click on the radio, and leave footprints and flags that are there in the morning', () => {
    for (const site of SITES) {
      const rounds = new Set<number>();
      const { sim, events } = night('scout', {
        site,
        each: (s) => {
          const two = s.state.kept.filter((k) => k.mode === 'scout');
          if (!two.length) return;
          const h = s.home!;
          for (const k of two) rounds.add(Math.floor((Math.atan2(k.y - h.y, k.x - h.x) + Math.PI) / (Math.PI / 4)));
        },
      });
      expect(rounds.size, `${site.region}: parts of the ring that they walked`).toBeGreaterThanOrEqual(4);
      expect(events.some((e) => e.type === 'keptSignal' && e.about === 'scout'), site.region).toBe(true);
      expect(count(events, 'flagged'), site.region).toBeGreaterThan(0);
      const kinds = new Set(sim.state.traces.map((t) => t.kind));
      expect([...kinds].sort(), site.region).toEqual(['flag', 'print']);
      const h = sim.home!;
      for (const t of sim.state.traces.filter((o) => o.kind === 'flag')) {
        const d = Math.hypot(t.x - h.x, t.y - h.y);
        expect(d, `${site.region}: a flag near the base`).toBeLessThan(h.r + SCOUT.outside[1] + 3);
        expect(sim.base.at(sim.area, Math.floor(t.y) * sim.area.w + Math.floor(t.x)) ?? null).toBeNull();
      }
      expect(count(events, 'pieceHit'), site.region).toBe(0);
    }
  });

  it('a player who comes near ends the round of the scouts, and then they turn to the player', () => {
    const { sim } = based(4, 100);
    atStage(sim, 'scout');
    sim.state.visits!.lull = 1000;
    wait(sim, 3);
    const two = [...sim.state.kept];
    expect(two.map((k) => k.mode)).toEqual(['scout', 'scout']);
    const k = two[0]!;
    // In sight of it, on ground where both can stand.
    const spot = [...Array(16).keys()].map((i) => ({ x: k.x + Math.cos(i) * 4, y: k.y + Math.sin(i) * 4 })).find((o) => sim.paths.open(sim.area, Math.floor(o.x), Math.floor(o.y)) && sim.paths.find(sim.area, k, o, { near: 1 }))!;
    standAt(sim, spot.x, spot.y);
    wait(sim, 1);
    for (const o of two) expect(o.mode).not.toBe('scout');
  });

  it('without a base they look round the player instead, and nobody knocks on anything', () => {
    for (const stage of ['scout', 'probe'] as const) {
      const sim = at(4, 344);
      atStage(sim, stage);
      expect(homeNear(sim)).toBeNull();
      const events = wait(sim, 10);
      expect(sim.state.kept.length, stage).toBeGreaterThan(1);
      expect(new Set(sim.state.kept.map((k) => k.mode)), stage).toEqual(new Set([stage === 'scout' ? 'scout' : 'watch']));
      expect(count(events, 'pieceHit')).toBe(0);
    }
  });

  it('those who probe knock on dark walls a few times and run, with a call before it, and break nothing', () => {
    for (const site of SITES) {
      const before = { n: 0 };
      const { sim, events } = night('probe', { site, prepare: (s) => (dark(s), (before.n = s.state.structures.length)) });
      const knocks = events.filter((e) => e.type === 'pieceHit');
      const groups = BY_NIGHT.probe.length;
      expect(knocks.length, site.region).toBeGreaterThan(0);
      expect(knocks.length, site.region).toBeLessThanOrEqual(groups * (PROBE.knocks + 1));
      expect(knocks.every((e) => e.type === 'pieceHit' && e.knock), site.region).toBe(true);
      const first = events.findIndex((e) => e.type === 'pieceHit');
      expect(events.findIndex((e) => e.type === 'keptSignal' && e.about === 'probe'), site.region).toBeLessThan(first);
      expect(count(events, 'keptFlee'), site.region).toBeGreaterThan(0);
      expect(sim.state.structures.length, site.region).toBe(before.n);
      // It can be seen in the morning.
      expect(sim.state.structures.some((s) => s.done && s.solid && s.hp < STRUCTURES[s.kind].hp), site.region).toBe(true);
    }
  });

  it('nobody touches what stands in the light of a fire', () => {
    const all = (sim: Sim, home: Structure[]) => {
      for (const t of shelf(COAST!)) if ((t.x + t.y) % 3 === 0) try { home.push(raise(sim, 'campfire', t.x, t.y)); } catch { /* no room */ }
    };
    const { events } = night('probe', { prepare: all, each: (s) => { for (const o of s.state.structures) if (o.kind === 'campfire') o.burns = 1e9; } });
    expect(count(events, 'pieceHit')).toBe(0);
  });
});

describe('what goes missing', () => {
  /** A box in the open beside the walls, as many leave one. */
  const boxOutside = (sim: Sim, home: Structure[], items: Structure['box']) => {
    const h = sim.home!;
    for (let r = h.r + 1.5; r < h.r + 9; r++) {
      for (let i = 0; i < 24; i++) {
        const [x, y] = [Math.floor(h.x + Math.cos(i) * r), Math.floor(h.y + Math.sin(i) * r)];
        if (!sim.paths.mayReach(sim.area, sim.area.spawn, { x, y }, {})) continue;
        try {
          const s = raise(sim, 'storage', x, y);
          s.box = items!;
          home.push(s);
          return s;
        } catch { /* no room here */ }
      }
    }
    throw new Error('no room for a box');
  };

  it('is part of the largest stack of food or material in a box that they can walk up to, and a lid lies beside it', () => {
    let box!: Structure;
    const { sim, events, home } = night('probe', {
      prepare: (s, h) => {
        dark(s);
        for (const o of h) if (o.box) o.box = [{ item: 'wood', n: 20 }];
        box = boxOutside(s, h, [{ item: 'stoneAxe', n: 1, wear: 3 }, { item: 'wood', n: 5 }, { item: 'berries', n: 12 }]);
      },
    });
    expect(count(events, 'stolen')).toBe(1);
    const n = Math.floor(12 * THEFT.part);
    expect(box.box).toEqual([{ item: 'stoneAxe', n: 1, wear: 3 }, { item: 'wood', n: 5 }, { item: 'berries', n: 12 - n }]);
    expect(box.taken).toEqual({ item: 'berries', n });
    const lids = sim.state.traces.filter((t) => t.kind === 'lid');
    expect(lids).toHaveLength(1);
    expect(Math.hypot(lids[0]!.x - box.x - 0.5, lids[0]!.y - box.y - 0.5)).toBeLessThan(2);
    // Whatever stands behind walls is safe.
    for (const o of home) if (o.box && o !== box) expect(o.box).toEqual([{ item: 'wood', n: 20 }]);
  });

  it('is nothing from behind closed walls in a night asleep either, but still from a box outside them', () => {
    const wood = () => [{ item: 'wood' as const, n: 30 }];
    const robbed: string[] = [];
    for (const site of SITES) {
      for (const seed of [1, 2, 3]) {
        const { sim, home } = based(4, TIME.nightStarts + 1, { site, seed });
        dark(sim);
        const inside = home.filter((s) => s.kind === 'storage');
        for (const s of inside) s.box = wood();
        for (const s of [...inside, home.find((o) => o.kind === 'shelter')!]) expect(sim.paths.closedIn(sim.area, tilesAround(sim, s))).toBe(true);
        const out = seed === 3 ? boxOutside(sim, home, wood()) : null;
        atStage(sim, 'probe');
        sleep(sim, home.find((s) => s.kind === 'shelter')!, 'watch');
        for (const s of inside) expect([s.box, s.taken], `${site.region} ${seed}`).toEqual([wood(), undefined]);
        if (out?.taken) robbed.push(site.region);
        // They have been at the walls, and at nothing that stands behind them.
        const hit = sim.state.structures.filter((s) => s.hp < STRUCTURES[s.kind].hp);
        expect(hit.length, `${site.region} ${seed}`).toBe(1);
        expect(canGetAt(sim, sim.area, { ...sim.area.spawn, type: 'watcher', group: 0 }, hit[0]!)).toBe(true);
      }
    }
    // In the pinewood the only room for a box is too far from the shelter to be part of the base.
    expect(robbed).toEqual(['coast', 'fen', 'ridge']);
  });

  it('is never a tool, a medicine, something for the story, or the last of anything', () => {
    const sim = based(4, 100).sim;
    const s = sim.state.structures.find((o) => o.kind === 'storage')!;
    const robbed = (box: Structure['box']) => {
      s.box = box!;
      delete s.taken;
      return rob(sim, s);
    };
    expect(robbed([{ item: 'stoneAxe', n: 1 }, { item: 'bandage', n: 9 }, { item: 'wood', n: THEFT.from - 1 }])).toBeNull();
    expect(robbed([])).toBeNull();
    for (let n = THEFT.from; n <= 60; n++) {
      const got = robbed([{ item: 'wood', n }])!;
      expect(got.n).toBeGreaterThan(0);
      expect(got.n).toBeLessThanOrEqual(THEFT.most);
      expect(s.box![0]!.n).toBeGreaterThanOrEqual(n / 2);
    }
    // A second time only after the player has looked.
    s.box = [{ item: 'wood', n: 30 }];
    expect(rob(sim, s)).toBeNull();
    expect(closeBox(sim, s)).toMatchObject({ item: 'wood' });
    expect(rob(sim, s)).not.toBeNull();
  });

  it('is told when the box is opened, once, and then the lid is back on', () => {
    const { sim } = based(4, 100);
    const s = sim.state.structures.find((o) => o.kind === 'storage')!;
    s.box = [{ item: 'wood', n: 30 }];
    rob(sim, s);
    expect(sim.state.traces.map((t) => t.kind)).toEqual(['lid']);
    expect(closeBox(sim, s)).toEqual({ item: 'wood', n: 8 });
    expect(sim.state.traces).toEqual([]);
    expect(closeBox(sim, s)).toBeUndefined();
  });

  it('is dropped by a thief who is beaten', () => {
    const { sim } = based(4, 100);
    const p = sim.state.player;
    const k = spawnKept(sim, 'watcher', p.x, p.y);
    k.loot = { item: 'berries', n: 4 };
    hurtKept(sim, k, 999, 1, 0);
    expect(k.loot).toBeUndefined();
    expect(sim.state.drops.filter((d) => d.item === 'berries').reduce((n, d) => n + d.n, 0)).toBe(4);
  });
});

describe('what they leave behind', () => {
  it('is limited, does not lie on top of itself, and is gone after a time', () => {
    const sim = at(4, 100);
    sim.state.visits = undefined as never;
    for (const kind of ['print', 'flag', 'lid'] as const) {
      sim.state.traces = [];
      let left = 0;
      for (const o of LAND(sim)) if (leaveTrace(sim, kind, o, 0)) left++;
      expect(left).toBeGreaterThan(TRACES[kind].most);
      expect(sim.state.traces.length, kind).toBe(TRACES[kind].most);
      const t = sim.state.traces.at(-1)!;
      expect(leaveTrace(sim, kind, { x: t.x + TRACES[kind].apart * 0.5, y: t.y }, 0)).toBe(false);
      const early = Math.floor(TRACES[kind].lasts - 2);
      sim.state.tick += early * TICK_RATE;
      wait(sim, 1);
      expect(sim.state.traces.length, kind).toBe(TRACES[kind].most);
      wait(sim, 3);
      expect(sim.state.traces, kind).toEqual([]);
    }
    // Whoever is away for a day still finds the flags.
    expect(TRACES.flag.lasts).toBeGreaterThanOrEqual(TIME.day);
  });

  it('is still there after a reload', () => {
    const { sim } = night('scout');
    const again = new Sim(cloneState(sim.state));
    expect(again.state.traces.length).toBeGreaterThan(5);
    expect(again.state.traces).toEqual(sim.state.traces);
    for (const s of [sim, again]) for (let i = 0; i < 60; i++) s.step(idleInput());
    expect(again.state.traces).toEqual(sim.state.traces);
  });

  it('after a night that the player did not see, there are only its signs: none from those who watch, tracks and flags, then a damaged wall', () => {
    const after = (stage: Stage, slept: boolean, lit = false) => {
      const { sim, home } = based(4, TIME.nightStarts + 1, { seed: 3 });
      const n = sim.state.structures.length;
      const damaged = () => sim.state.structures.filter((s) => s.hp < STRUCTURES[s.kind].hp).length;
      atStage(sim, stage);
      if (!lit) dark(sim);
      if (slept) sleep(sim, home.find((s) => s.kind === 'shelter')!, 'watch');
      else {
        // Somewhere else on the island, too far away to see or hear any of it.
        const h = sim.home!;
        const far = [...LAND(sim)].find((o) => Math.hypot(o.x - h.x, o.y - h.y) > 45)!;
        standAt(sim, far.x, far.y);
        clock(sim, 4, TIME.day - 1);
        wait(sim, 2);
      }
      expect(sim.state.structures.length).toBe(n);
      const kinds = (kind: string) => sim.state.traces.filter((t) => t.kind === kind).length;
      return { prints: kinds('print') > 2, flags: kinds('flag') > 0, damaged: damaged() };
    };
    for (const slept of [true, false]) {
      expect(after('watch', slept)).toEqual({ prints: false, flags: false, damaged: 0 });
      expect(after('scout', slept)).toEqual({ prints: true, flags: true, damaged: 0 });
      expect(after('probe', slept)).toEqual({ prints: true, flags: true, damaged: 1 });
      // Here every wall that one can get to from outside stands in the light of the campfire or of the torch.
      expect(after('probe', slept, true)).toEqual({ prints: true, flags: true, damaged: 0 });
    }
  });

  it('is nothing more than what those have done who really came, if the player goes to sleep afterwards or is far off at dawn', () => {
    const hurt = (sim: Sim) => sim.state.structures.reduce((n, s) => n + STRUCTURES[s.kind].hp - s.hp, 0);
    for (const then of ['sleep', 'away'] as const) {
      const { sim, home } = based(4, TIME.duskStarts - 1);
      dark(sim);
      atStage(sim, 'probe');
      wait(sim, 466 - TIME.duskStarts);
      sim.state.kept = [];
      const before = hurt(sim);
      expect(before).toBeGreaterThan(0);
      if (then === 'sleep') sleep(sim, home.find((s) => s.kind === 'shelter')!);
      else {
        const h = sim.home!;
        const far = [...LAND(sim)].find((o) => Math.hypot(o.x - h.x, o.y - h.y) > 45)!;
        standAt(sim, far.x, far.y);
        wait(sim, TIME.day - 465);
      }
      expect(dayNumber(sim)).toBe(5);
      expect(hurt(sim), then).toBe(before);
    }
  });

  it('is one night after another: who came last night is no reason to leave the next one without signs', () => {
    const { sim, home } = based(4, TIME.duskStarts - 1);
    const bed = home.find((s) => s.kind === 'shelter')!;
    dark(sim);
    atStage(sim, 'scout', 48);
    wait(sim, 400 - TIME.duskStarts);
    expect(sim.state.attention.came).toBe(true);
    // They have gone, and the player has a quiet night after them.
    sim.state.kept = [];
    sleep(sim, bed, 'watch');
    expect(dayNumber(sim)).toBe(5);
    expect(sim.state.attention.came).toBe(false);
    // Nobody is there by day, and nobody has come yet when the player lies down again.
    for (const day of [5, 6]) {
      sim.state.kept = [];
      sim.state.traces = [];
      sim.state.visits!.lull = -1e6;
      clock(sim, day, TIME.duskStarts - 1);
      sim.state.attention.turned = turnOf(sim);
      sim.state.attention.value = 48;
      wait(sim, 3);
      expect(sim.state.attention).toMatchObject({ stage: 'scout', came: false });
      sleep(sim, bed, 'watch');
      expect(dayNumber(sim)).toBe(day + 1);
      expect(sim.state.traces.filter((t) => t.kind === 'flag').length, `the night of day ${day}`).toBeGreaterThan(0);
    }
  });

  it('is there as well if scouts had only just come when the player lay down, and as they left it if they had been at the base', () => {
    const night = (seed: number, at: number, stage: Stage) => {
      const { sim, home } = based(4, TIME.duskStarts - 1, { seed, site: SITES[seed % SITES.length]! });
      dark(sim);
      atStage(sim, stage);
      wait(sim, at - TIME.duskStarts);
      const { came } = sim.state.attention;
      const there = sim.state.kept.length;
      const bed = home.find((s) => s.kind === 'shelter')!;
      sim.events.length = 0;
      // Those who have only just come have left footprints on their way already.
      const before = new Set(sim.state.traces);
      sleep(sim, bed, 'watch');
      const woke = sim.events.some((e) => e.type === 'woke');
      return { came, there, woke, signs: sim.state.traces.filter((t) => !before.has(t)).length };
    };
    for (const stage of ['scout', 'probe'] as const) {
      let fresh = 0;
      for (let seed = 1; seed <= 10; seed++) {
        const [first] = BY_NIGHT[stage];
        const before = night(seed, first!.at - 5, stage);
        expect(before).toMatchObject({ came: false, there: 0, woke: true });
        expect(before.signs, `${stage} ${seed}, before they come`).toBeGreaterThan(0);
        const after = night(seed, first!.at + 2, stage);
        expect(after.there).toBeGreaterThan(0);
        // Nobody can lie down with one of them too near.
        if (!after.woke) continue;
        // From some sites they are at the base within these two seconds. Then nothing is added to what they have done themselves.
        if (after.came) {
          expect(after.signs, `${stage} ${seed}, already at the base`).toBe(0);
          continue;
        }
        fresh++;
        expect(after.signs, `${stage} ${seed}, just after`).toBeGreaterThan(0);
      }
      expect(fresh, `${stage}: nights in which they were still on their way`).toBeGreaterThan(5);
    }
  });

  it('such a night never breaks a piece, however often it comes', () => {
    const { sim } = based(4, 100);
    const n = sim.state.structures.length;
    for (let i = 0; i < 60; i++) nightVisit(sim, 'probe');
    expect(sim.state.structures.length).toBe(n);
    for (const s of sim.state.structures) expect(s.hp).toBeGreaterThan(0);
  });
});

describe('a raid', () => {
  /** A night in which nothing but the time is changed. */
  const raid = (options: Parameters<typeof night>[1] = {}) => night('raid', { value: 90, ...options });

  it('is three to seven, more for more attention and with every few days, with Breakers', () => {
    const n = (day: number, value: number) => {
      const sim = at(day, TIME.nightStarts + 20, value);
      sim.state.attention.value = value;
      return raidParty(sim);
    };
    expect(n(3, 75)).toHaveLength(3);
    // One more for every 9 points, and for every three days.
    expect([83, 84, 92, 93].map((v) => n(3, v).length)).toEqual([3, 4, 4, 5]);
    expect([5, 6, 8, 9].map((day) => n(day, 75).length)).toEqual([3, 4, 4, 5]);
    expect(n(30, 100)).toHaveLength(7);
    for (let day = 3; day < 20; day++) for (let v = 75; v <= 100; v += 5) expect(n(day, v)).toContain('breaker');
    expect([RAID.least, RAID.most]).toEqual([3, 7]);
  });

  it('hums and glows from dusk on, on the side that they come from, and comes after dark, at the walls', () => {
    for (const site of SITES) {
      let warned = 0;
      let quiet = true;
      let from = 0;
      let last = 0;
      const p = { x: 0, y: 0 };
      const { events } = raid({
        site,
        each: (sim) => {
          const g = gathering(sim);
          if (!g) return;
          warned += 1 / TICK_RATE;
          quiet &&= hushed(sim);
          expect(g.near).toBeGreaterThanOrEqual(last);
          last = g.near;
          from = g.from;
          Object.assign(p, { x: sim.state.player.x, y: sim.state.player.y });
        },
      });
      expect(warned, site.region).toBeGreaterThan(TIME.nightStarts - TIME.duskStarts);
      expect(quiet).toBe(true);
      expect(last).toBeGreaterThan(0.95);
      const [e] = events.filter((o) => o.type === 'raid');
      expect(e, site.region).toBeDefined();
      const came = Math.atan2(e!.y! - p.y, e!.x! - p.x);
      expect(Math.cos(came - from), `${site.region}: from where the glow was`).toBeGreaterThan(0.5);
    }
  });

  it('damages every base that nobody defends, and does not take all of it in one night', () => {
    for (const site of SITES) {
      let n = 0;
      const { sim, events } = raid({ site, prepare: (s) => (n = s.state.structures.length) });
      const lost = n - sim.state.structures.length;
      console.log(`${site.region}: ${lost} of ${n} pieces lost, ${count(events, 'pieceHit')} blows`);
      expect(events.filter((e) => e.type === 'pieceHit').every((e) => e.type === 'pieceHit' && !e.knock)).toBe(true);
      expect(lost, site.region).toBeGreaterThan(1);
      expect(lost, site.region).toBeLessThan(n / 2);
    }
  });

  it('goes for the base also if the player has run', () => {
    let blows = 0;
    const b = based(4, TIME.duskStarts - 1);
    atStage(b.sim, 'raid', 90);
    b.sim.state.attention.stage = 'watch';
    const events = wait(b.sim, TIME.nightStarts - TIME.duskStarts + RAID.after[1] + 10);
    expect(count(events, 'raid')).toBe(1);
    const h = b.sim.home!;
    const far = [...LAND(b.sim)].filter((o) => Math.hypot(o.x - h.x, o.y - h.y) > 32 && Math.hypot(o.x - h.x, o.y - h.y) < 45)[0]!;
    standAt(b.sim, far.x, far.y);
    for (const e of wait(b.sim, 60)) if (e.type === 'pieceHit') blows++;
    expect(blows).toBeGreaterThan(3);
  });

  it('comes once in a night, and at dawn those who are left walk off, never out of the picture while they are seen', () => {
    for (const seed of [1, 2]) {
      const vanished: number[] = [];
      let last = new Map<number, number>();
      const look = (sim: Sim) => {
        const p = sim.state.player;
        const now = new Map(sim.state.kept.filter((k) => !k.dead && k.mode !== 'down').map((k) => [k.id, Math.hypot(k.x - p.x, k.y - p.y)]));
        for (const [id, d] of last) if (!now.has(id) && !sim.state.kept.some((k) => k.id === id)) vanished.push(d);
        last = now;
      };
      const { sim, events } = raid({ seed, each: look });
      expect(count(events, 'raid')).toBe(1);
      // An arm that was up at dawn still comes down, and is a blow like any other.
      const blows = wait(sim, 2).filter((e) => e.type === 'playerHurt');
      expect(sim.state.attention.raid).toBeNull();
      // No more than two strike at once.
      expect(blows.length).toBeLessThanOrEqual(2);
      expect(sim.state.attention.value).toBeLessThanOrEqual(ATTENTION.afterRaid + blows.length * ATTENTION.gains.fight);
      expect(sim.state.attention.value).toBeGreaterThan(ATTENTION.afterRaid - 1);
      expect(sim.state.attention.stage).toBe('scout');
      expect(sim.state.kept.length).toBeGreaterThan(0);
      wait(sim, 60, () => look(sim));
      expect(sim.state.kept.filter((k) => sim.state.groups[k.group]?.raid)).toEqual([]);
      for (const d of vanished) expect(d).toBeGreaterThan(12);
    }
  });

  it('leaves 25 behind, whatever there was before', () => {
    for (const value of [76, 92]) {
      const sim = untilThen(evening('raid', { value }), (s) => Boolean(s.state.attention.raid?.group));
      endRaid(sim);
      expect(sim.state.attention.value).toBe(25);
      expect(sim.state.attention.raid!.over).toBe(true);
    }
  });

  it('ends when their nerve breaks, and nobody else comes until morning', () => {
    let beaten = -1;
    let later = 0;
    let broke = false;
    // The fires of the camp go on drawing them, and nothing else does.
    let most = ATTENTION.afterRaid;
    const { sim, events } = raid({
      each: (s) => {
        if (beaten > 0) most += (s.lamps.filter((l) => l.kind === 'campfire').length * ATTENTION.fire) / 60 / TICK_RATE;
        if (beaten > 0 && dayTime(s) > beaten + 1 && dayTime(s) < TIME.day - 1) expect(s.state.attention.value).toBeLessThanOrEqual(most);
        const all = s.state.kept.filter((k) => s.state.groups[k.group]?.raid && k.mode !== 'down');
        if (beaten < 0 && all.length && s.state.attention.raid?.group && all.some((k) => ['charge', 'wreck', 'strike', 'sweep'].includes(k.mode))) {
          for (const k of all.slice(0, Math.ceil(all.length * 0.6))) hurtKept(s, k, 999, 1, 0);
          beaten = dayTime(s);
          broke = s.events.some((e) => e.type === 'keptBreak');
        } else if (beaten > 0 && dayTime(s) > beaten + 40 && dayTime(s) < TIME.day - 5) {
          later = Math.max(later, s.state.kept.filter((k) => k.mode !== 'down').length);
        }
        if (beaten > 0 && dayTime(s) > beaten + 1 && dayTime(s) < beaten + 2) {
          expect(s.state.attention.raid?.over).toBe(true);
          expect(stageNow(s)).toBe('watch');
        }
      },
    });
    expect(beaten).toBeGreaterThan(0);
    expect(broke).toBe(true);
    expect(count(events, 'raid')).toBe(1);
    expect(later).toBe(0);
    expect(sim.state.attention.value).toBeLessThanOrEqual(most);
  });

  /** A raid that came and was beaten to the last of them before it did any harm, and the shelter. */
  const beaten = (seed: number) => {
    const sim = evening('raid', { value: 90, seed, site: 0 });
    const box = sim.state.structures.find((s) => s.kind === 'storage')!;
    box.box = [{ item: 'wood', n: 30 }];
    untilThen(sim, (s) => !!s.state.attention.raid?.group);
    for (const k of [...sim.state.kept]) hurtKept(sim, k, 999, 1, 0);
    untilThen(sim, (s) => !!s.state.attention.raid?.over && !s.state.kept.length);
    return { sim, box, bed: sim.state.structures.find((s) => s.kind === 'shelter')! };
  };
  /** Lies down hungry and is soon woken by it, then eats. */
  const wokenByHunger = (sim: Sim, bed: Structure) => {
    const p = sim.state.player;
    p.needs.hunger = 0;
    p.hp = 60;
    sim.events.length = 0;
    sleep(sim, bed);
    const woke = sim.events.find((e) => e.type === 'woke');
    p.needs.hunger = 60;
    p.hp = 90;
    return woke?.type === 'woke' ? woke.by : null;
  };

  it('that has been beaten is the last of the night, also for somebody whom a need wakes and who lies down again', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { sim, bed } = beaten(seed);
      expect(wokenByHunger(sim, bed)).toBe('need');
      expect(stageNow(sim)).toBe('watch');
      sim.events.length = 0;
      sleep(sim, bed);
      expect(count(sim.events, 'raid')).toBe(0);
      expect(sim.events.find((e) => e.type === 'woke')).toMatchObject({ by: 'dawn' });
    }
  });

  it('that has been beaten leaves the base alone until morning, whether the player sleeps or walks off', () => {
    for (const then of ['sleep', 'away'] as const) {
      for (const seed of [1, 2, 3]) {
        const { sim, box, bed } = beaten(seed);
        const { x, y } = sim.home!;
        const signs = () => [sim.state.structures.reduce((n, s) => n + STRUCTURES[s.kind].hp - s.hp, 0), box.taken, sim.state.traces.filter((t) => t.kind === 'flag').length];
        const before = signs();
        if (then === 'sleep') sleep(sim, bed);
        else {
          const far = [...LAND(sim)].find((o) => Math.hypot(o.x - x, o.y - y) > 45)!;
          standAt(sim, far.x, far.y);
          untilThen(sim, (s) => dayNumber(s) === 5);
        }
        expect(dayNumber(sim)).toBe(5);
        expect(signs(), `${then} ${seed}`).toEqual(before);
      }
    }
  });

  it('still comes, once, for somebody whom a need wakes before it was due, and is not called off by lying down', () => {
    let later = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const sim = evening('raid', { value: 90, seed, site: 0, from: TIME.duskStarts - 1 });
      untilThen(sim, (s) => s.state.attention.raid !== null);
      const bed = sim.state.structures.find((s) => s.kind === 'shelter')!;
      const { at } = sim.state.attention.raid!;
      const by = wokenByHunger(sim, bed);
      if (by !== 'need') continue;
      let raids = 0;
      const early = sim.state.tick < at;
      untilThen(sim, (s) => {
        if (s.events.some((e) => e.type === 'raid')) raids++;
        return dayNumber(s) === 5;
      });
      expect(raids).toBeLessThanOrEqual(1);
      if (!early) continue;
      later++;
      expect(raids, `seed ${seed}`).toBe(1);
    }
    expect(later).toBeGreaterThan(3);
  });

  it('that was due while the player slept, and did not come, does not come after all when a need wakes them later', () => {
    let missed = 0;
    for (let seed = 1; seed <= 24 && missed < 3; seed++) {
      const sim = evening('raid', { value: 90, seed, site: 0, from: TIME.duskStarts - 1 });
      untilThen(sim, (s) => s.state.attention.raid !== null);
      const bed = sim.state.structures.find((s) => s.kind === 'shelter')!;
      const { at } = sim.state.attention.raid!;
      const p = sim.state.player;
      // Hungry enough to wake in the middle of the night, long after it was due.
      Object.assign(p, { hp: 90, needs: { hunger: 9, thirst: 100, warmth: 100 } });
      sim.events.length = 0;
      sleep(sim, bed);
      if (sim.events.find((e) => e.type === 'woke')?.by !== 'need' || sim.state.tick < at + 5 * TICK_RATE || dayNumber(sim) !== 4) continue;
      // Those whom the luck of the night sends are still on their way. That is the test after this one.
      if (sim.state.attention.raid!.at !== at) continue;
      missed++;
      expect(sim.state.attention.raid, `seed ${seed}`).toMatchObject({ over: true, group: 0 });
      expect(gathering(sim)).toBeNull();
      let raids = 0;
      untilThen(sim, (s) => {
        if (s.events.some((e) => e.type === 'raid')) raids++;
        return dayNumber(s) === 5;
      });
      expect(raids, `seed ${seed}`).toBe(0);
    }
    expect(missed).toBe(3);
  });

  it('that the luck of the night has sent to a sleeper comes when it was going to, also if a need wakes them first, and its signs never move off', () => {
    let moved = 0;
    for (let seed = 1; seed <= 40 && moved < 4; seed++) {
      const sim = evening('raid', { value: 90, seed, site: 0, from: TIME.duskStarts - 1 });
      untilThen(sim, (s) => s.state.attention.raid !== null);
      const bed = sim.state.structures.find((s) => s.kind === 'shelter')!;
      const { at } = sim.state.attention.raid!;
      untilThen(sim, (s) => dayTime(s) > TIME.nightStarts - 3);
      const before = gathering(sim)!.near;
      expect(before).toBeGreaterThan(0.3);
      if (wokenByHunger(sim, bed) !== 'need') continue;
      const { raid } = sim.state.attention;
      if (raid!.at === at || raid!.over) continue;
      moved++;
      // Sleepers are visited later in the night than those who are awake.
      const due = raid!.at;
      expect(due).toBeGreaterThan(sim.state.tick);
      let near = before;
      let came = 0;
      untilThen(sim, (s) => {
        const g = gathering(s);
        if (g) {
          expect(g.near, `seed ${seed}: the glow`).toBeGreaterThanOrEqual(near - 1e-9);
          near = g.near;
        }
        if (s.events.some((e) => e.type === 'raid')) came = s.state.tick;
        return came > 0 || dayNumber(s) === 5;
      });
      expect(came, `seed ${seed}`).toBeGreaterThanOrEqual(due);
      expect(came).toBeLessThan(due + 12 * TICK_RATE);
      expect(near).toBeGreaterThan(0.95);
    }
    expect(moved).toBe(4);
  });

  it('can be survived by somebody who is prepared, and by somebody who runs', () => {
    /** The first raid that anybody can meet, against real health. */
    const survive = (seed: number, how: 'fight' | 'run') => {
      const b = based(3, TIME.duskStarts - 1, { seed, site: SITES[seed % SITES.length]! });
      const { sim } = b;
      const p = sim.state.player;
      Object.assign(p, { pack: [{ item: 'spear', n: 1 }], weapon: 'spear' });
      atStage(sim, 'raid', 80);
      sim.state.attention.stage = 'watch';
      wait(sim, TIME.nightStarts - TIME.duskStarts + RAID.after[1] + 6);
      const play = fighter(seed);
      p.hp = 100;
      let route: { x: number; y: number }[] = [];
      for (let i = 0; i < 90 * TICK_RATE && !p.defeated && !sim.state.attention.raid?.over; i++) {
        p.needs = { hunger: 100, thirst: 100, warmth: 100 };
        if (how === 'fight') {
          sim.step({ ...idleInput(), ...play(sim) });
          continue;
        }
        while (route.length && Math.hypot(route[0]!.x - p.x, route[0]!.y - p.y) < 0.4) route.shift();
        if (!route.length) {
          const away = [...LAND(sim)].filter((o) => Math.hypot(o.x - p.x, o.y - p.y) > 20 && Math.hypot(o.x - p.x, o.y - p.y) < 45);
          const danger = (o: { x: number; y: number }) => sim.state.kept.reduce((m, k) => Math.min(m, Math.hypot(k.x - o.x, k.y - o.y)), 99);
          away.sort((m, n) => danger(n) - danger(m));
          for (const o of away.slice(0, 5)) if ((route = sim.paths.find(sim.area, p, o, { who: 'player' }) ?? []).length) break;
        }
        const to = route[0] ?? p;
        const d = Math.hypot(to.x - p.x, to.y - p.y) || 1;
        sim.step({ ...idleInput(), move: { x: (to.x - p.x) / d, y: (to.y - p.y) / d } });
      }
      return !p.defeated;
    };
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    const fought = seeds.filter((s) => survive(s, 'fight')).length;
    const ran = seeds.filter((s) => survive(s, 'run')).length;
    console.log(`survived the first raid: ${fought} of 8 who fought with a spear, ${ran} of 8 who ran`);
    expect(fought).toBeGreaterThanOrEqual(4);
    expect(ran).toBeGreaterThanOrEqual(5);
  });
});

describe('a night asleep', () => {
  it('is as dangerous as the stage says, in a real game', () => {
    const N = 120;
    for (const stage of STAGE_NAMES) {
      let came = 0;
      const { sim, home } = based(4, TIME.nightStarts + 1);
      for (const s of sim.state.structures.filter((o) => o.kind === 'gate')) s.hp = 1;
      // In the open, so that nothing halves it.
      const start = cloneState(sim.state);
      const shelter = home.find((s) => s.kind === 'shelter')!.id;
      for (let i = 0; i < N; i++) {
        const state = cloneState(start);
        state.structures = state.structures.filter((s) => s.kind !== 'gate');
        // The luck of a night belongs to the seed of the game.
        state.seed = i + 1;
        const game = new Sim(state);
        atStage(game, stage);
        expect(stageNow(game)).toBe(stage);
        game.events.length = 0;
        sleep(game, game.state.structures.find((s) => s.id === shelter)!);
        const woke = game.events.find((e) => e.type === 'woke')!;
        if (woke.type === 'woke' && woke.by === 'kept') {
          came++;
          expect(game.state.kept.map((k) => k.type)).toEqual(NIGHT_ATTACK[stage].who);
          if (stage === 'raid') expect(game.state.attention.raid).toMatchObject({ group: game.state.kept[0]!.group, over: false });
        }
      }
      const { chance } = { watch: { chance: 0 }, scout: { chance: 0.1 }, probe: { chance: 0.35 }, raid: { chance: 0.7 } }[stage];
      expect(Math.abs(came / N - chance), `${stage}: ${came} of ${N}`).toBeLessThanOrEqual(3.5 * Math.sqrt((chance * (1 - chance)) / N));
    }
  });
});

describe('six days', () => {
  // Forty seconds of work.
  it('bring clearly fewer raids to somebody quiet than to somebody loud', { meta: { seconds: 400 } }, () => {
    const seeds = [1, 2, 3, 4];
    const quiet = seeds.map((s) => live(s, QUIET));
    const loud = seeds.map((s) => live(s, LOUD));
    const raids = (all: typeof quiet) => all.reduce((n, l) => n + l.raids.length, 0);
    const tense = (all: typeof quiet) => all.reduce((n, l) => n + l.nights.filter((s) => s === 'probe' || s === 'raid').length, 0);
    for (const [name, all] of [['quiet', quiet], ['loud', loud]] as const) for (const [i, l] of all.entries()) console.log(`${name} ${seeds[i]}: raids on days [${l.raids.join(', ')}], ${l.felled} trees and rocks, ${l.nights.join(' ')}, ${l.values.map((v) => v.toFixed(0)).join(' ')}`);
    // Otherwise this would compare somebody who does nothing.
    for (const l of quiet) expect(l.felled).toBeGreaterThan(6);
    expect(raids(loud)).toBeGreaterThanOrEqual(raids(quiet) + 3);
    expect(raids(quiet)).toBeLessThanOrEqual(1);
    expect(tense(loud)).toBeGreaterThanOrEqual(tense(quiet) + 6);
    for (const l of [...quiet, ...loud]) {
      expect(l.raids.every((d) => d >= 3)).toBe(true);
      expect(new Set(l.raids).size, 'at most one in a night').toBe(l.raids.length);
    }
  });

  // It is the fire that they come for. Before the balance pass (#40) the first of these was at 1, 7, 0, 9 and 12 at dusk, and nobody ever came nearer. In the first round of it the
  // second was at 11, 17, 30, 43 and 57: whoever only worked and fought by day was scouted and probed as well, and many more careless players died of that.
  it('do not go unnoticed for somebody who works, fights and sits by a fire at night, and do for the same without the fire', { meta: { seconds: 200 } }, () => {
    const [lit, dark] = [1, 0].map((fires) => {
      const l = live(2, { fells: 7, fires, fights: true }, 5);
      console.log(`${fires} fires: raids on days [${l.raids.join(', ')}], ${l.nights.join(' ')}, ${l.values.map((v) => v.toFixed(0)).join(' ')}`);
      return l;
    });
    expect(lit!.nights.filter((s) => s !== 'watch').length).toBeGreaterThanOrEqual(3);
    expect(dark!.nights).toEqual(Array(5).fill('watch'));
  });
});
