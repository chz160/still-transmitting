import { describe, expect, it } from 'vitest';
import { CAVES } from '../../src/data/caves.ts';
import { OWN_EVENTS } from '../../src/data/cues.ts';
import { BREATH, HAZARDS, type HazardId } from '../../src/data/hazards.ts';
import type { ItemId } from '../../src/data/items.ts';
import { NOISE } from '../../src/data/noise.ts';
import type { CaveId } from '../../src/data/places.ts';
import { GUARD, PLAYER } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { Sim } from '../../src/sim/sim.ts';
import { breathAt } from '../../src/sim/systems/hazards.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import type { Input, SimEvent } from '../../src/sim/types.ts';
import { G, HAZARD_GROUND, type Area } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { standAt } from '../helpers/build.ts';
import { untilCell } from '../helpers/captive.ts';
import { run, until } from '../helpers/inputs.ts';
import { flood } from '../helpers/reach.ts';

/** Somebody in a cave, at its mouth, with the key gear of the time and with nobody else there unless that is asked for. */
function within(id: CaveId, { alone = true, pack = ['machete', 'lantern', 'steelPick', 'filterMask'] as ItemId[] } = {}): Sim {
  const sim = newGame({ seed: 1, area: 'island' });
  sim.state.animals = [];
  sim.state.gone = [];
  sim.state.player.pack = pack.map((item) => ({ item, n: 1 }));
  sim.state.player.weapon = 'machete';
  goThrough(sim, id);
  if (alone) sim.state.kept = [];
  Object.assign(sim.state.player.needs, { thirst: 100, hunger: 100, warmth: 60 });
  return sim;
}
/** Plays and gives back what happened. */
function play(sim: Sim, seconds: number, input: Partial<Input> | ((sim: Sim) => Partial<Input>)): SimEvent[] {
  const all: SimEvent[] = [];
  run(sim, seconds, (s) => (all.push(...s.events), typeof input === 'function' ? input(s) : input));
  return [...all, ...sim.events];
}
const nearestWay = (a: Area, bad: number): Map<number, number> => {
  /** Metres to the nearest ground that is not `bad`, for each tile that is. */
  const out = new Map<number, number>();
  const good = [...a.ground.keys()].filter((t) => a.ground[t] !== bad && a.ground[t] !== G.wall && !a.solid[t]);
  for (const t of a.ground.keys()) if (a.ground[t] === bad) out.set(t, Math.min(...good.map((g) => Math.hypot((g % a.w) - (t % a.w), Math.floor(g / a.w) - Math.floor(t / a.w)))));
  return out;
};
const HAZARD: Record<HazardId, CaveId> = { roots: 'rootcellar', chill: 'sump', pores: 'choir' };

describe('each cave asks for something else', () => {
  it('and has one hazard at most, of its own', () => {
    expect((Object.keys(CAVES) as CaveId[]).map((id) => getArea(id).cave!.hazard?.id ?? null)).toEqual([null, 'roots', 'chill', 'pores']);
    const looks = Object.values(CAVES).map((c) => c.look);
    for (const pick of [(l: typeof looks[0]) => l.floor.top[0], (l: typeof looks[0]) => l.rock.top[0], (l: typeof looks[0]) => l.sky]) expect(new Set(looks.map(pick)).size).toBe(looks.length);
  });

  it.each(Object.entries(HAZARD) as [HazardId, CaveId][])('%s in the %s: is said in words before anybody can step on it, once in a while', (hazard, id) => {
    const sim = within(id);
    const a = sim.area;
    const bad = HAZARD_GROUND[hazard];
    // From the mouth to the nearest of it, on foot.
    const tiles = a.cave!.hazard!.at;
    expect(tiles.length).toBeGreaterThan(30);
    let told = 0;
    // Shut barriers aside: it goes round by the same way as a player would.
    const near = [...tiles].sort((p, q) => Math.hypot(p.x - a.spawn.x, p.y - a.spawn.y) - Math.hypot(q.x - a.spawn.x, q.y - a.spawn.y))[0]!;
    const way = sim.paths.find(a, a.spawn, near, { who: 'player', limit: 20000 })!;
    expect(way.length).toBeGreaterThan(3);
    let stepped = false;
    let first: number | null = null;
    until(sim, 60, () => {
      const p = sim.state.player;
      if (sim.events.some((e) => e.type === 'hazard' && e.what === hazard)) {
        told++;
        first ??= sim.seconds;
      }
      stepped = a.ground[Math.floor(p.y) * a.w + Math.floor(p.x)] === bad;
      return stepped;
    }, () => {
      const p = sim.state.player;
      while (way.length > 1 && Math.hypot(way[0]!.x - p.x, way[0]!.y - p.y) < 0.4) way.shift();
      const d = Math.hypot(way[0]!.x - p.x, way[0]!.y - p.y) || 1;
      return { move: { x: ((way[0]!.x - p.x) / d) * 0.9, y: ((way[0]!.y - p.y) / d) * 0.9 } };
    });
    expect(stepped).toBe(true);
    expect(told).toBe(1);
    expect(sim.seconds - first!, 'there is a moment to stop').toBeGreaterThan(0.4);
    // Not again while one is there.
    expect(play(sim, HAZARDS.again + 5, {}).filter((e) => e.type === 'hazard')).toHaveLength(0);
  });
});

describe('the dry roots of the Rootcellar', () => {
  /** From the middle of the great cellar across its roots, with the stick this far out. */
  const cross = (tilt: number, dodge = false) => {
    const sim = within('rootcellar');
    const roots = sim.area.cave!.hazard!.at;
    const row = roots.find((o) => [1, 2, 3, 4].every((i) => roots.some((q) => q.x === o.x + i && q.y === o.y)))!;
    standAt(sim, row.x, row.y);
    return { sim, all: play(sim, 1.2, (s) => ({ move: { x: s.state.player.x < row.x + 3 ? tilt : 0, y: 0 }, dodge: dodge && s.state.tick % 30 === 0 })) };
  };
  it('crack under every foot that does not go softly, and not under one that does', () => {
    expect(cross(1).all.filter((e) => e.type === 'crack').length).toBeGreaterThan(1);
    expect(cross(0.9).all.filter((e) => e.type === 'crack').length).toBeGreaterThan(1);
    expect(cross(0, true).all.filter((e) => e.type === 'crack').length).toBeGreaterThan(0);
    expect(cross(PLAYER.quietTilt - 0.02).all.filter((e) => e.type === 'crack')).toEqual([]);
    // They never hurt.
    expect(cross(1).sim.state.player.hp).toBe(100);
  });
  it('bring the Hollow from as far as one can see, who would not have heard the step alone', () => {
    const comes = (tilt: number) => {
      const { sim } = cross(0);
      const p = sim.state.player;
      const k = spawnKept(sim, 'hollow', p.x, p.y - 9);
      Object.assign(k, { mode: 'listen', until: 9e9, post: { x: k.x, y: k.y } });
      run(sim, 1, { move: { x: tilt, y: 0 } });
      return k.mode;
    };
    expect(NOISE.crack).toBeGreaterThan(PLAYER.noise.run * 1.5);
    expect(comes(0.9)).toBe('hunt');
    expect(comes(0.5)).toBe('listen');
  });
  it('are shown where they break, and need no mark because the player is there', () => expect(OWN_EVENTS).toContain('crack'));
});

describe('the black water of the Sump', () => {
  const basin = () => {
    const sim = within('sump');
    const at = sim.area.cave!.hazard!.at;
    const { y } = at[0]!;
    const row = at.filter((o) => o.y === y).map((o) => o.x);
    standAt(sim, Math.min(...row) - 2.5, y);
    return { sim, y, to: Math.max(...row) + 2.5 };
  };
  it('is the short way: slow and so cold that it takes a third of the warmth, but whoever goes straight across comes out unhurt', () => {
    const { sim, to } = basin();
    const p = sim.state.player;
    const from = p.x;
    const took = until(sim, 60, () => p.x > to, () => ({ move: { x: 1, y: 0 } }));
    expect(took).toBeGreaterThan(4);
    expect((to - from) / took).toBeLessThan(PLAYER.walkSpeed * 0.75);
    expect(p.needs.warmth).toBeLessThan(42);
    expect(p.needs.warmth).toBeGreaterThan(0);
    expect(p.hp).toBe(100);
    // The dry way is three times as long.
    const a = sim.area;
    const dry = sim.paths.find(a, { x: from, y: p.y }, { x: to, y: p.y }, { who: 'player', limit: 30000, cost: (x, y) => (a.ground[y * a.w + x] === G.chill ? Infinity : 0) })!;
    expect(dry.length).toBeGreaterThan((to - from) * 3);
  });
  it('hurts only whoever stays, long after the warning, and is no trap: there is a way out on every side', () => {
    const { sim, y, to } = basin();
    const p = sim.state.player;
    standAt(sim, to - 10, y);
    let warned = -1;
    let hurt = -1;
    until(sim, 60, () => {
      if (warned < 0 && sim.events.some((e) => e.type === 'need' && e.need === 'warmth')) warned = sim.seconds;
      if (hurt < 0 && p.hp < 100) hurt = sim.seconds;
      return hurt > 0;
    });
    expect(warned).toBeGreaterThan(0);
    const wade = PLAYER.walkSpeed * 0.45 * 0.8;
    const far = nearestWay(sim.area, G.chill);
    expect(Math.max(...far.values()) / wade, 'seconds to the side').toBeLessThan(hurt - warned);
    const a = sim.area;
    const all = flood(sim, a, a.spawn, new Set(['steelPick', 'filterMask']));
    // The pit in the middle of it is shut for as long as there is water in it, so nobody stands in there.
    for (const t of far.keys()) if (!a.cave!.pit!.has(t)) expect(all.has(t)).toBe(true);
  });
});

describe('the breath of the root in the Choir', () => {
  const pores = getArea('choir').cave!.hazard!.at;
  const field = pores.filter((o) => o.y === 57.5 || o.y === 54.5);
  const worst = nearestWay(getArea('choir'), G.pores);

  it('hurts nobody without two seconds of warning in light, sound and shape, in which one can walk off from wherever one stands', () => {
    // Slower than a walk still does.
    for (const [tile, d] of worst) expect(d / PLAYER.walkSpeed, String(tile)).toBeLessThan(BREATH.swell - 0.4);
    const sim = within('choir');
    const middle = [...worst].sort((p, q) => q[1] - p[1])[0]![0];
    const { w } = sim.area;
    standAt(sim, (middle % w) + 0.5, Math.floor(middle / w) + 0.5);
    const p = sim.state.player;
    const all: SimEvent[] = [];
    // A full breath, to begin with a rest.
    until(sim, 8, () => breathAt(sim) > BREATH.swell + BREATH.blows + 0.2 && breathAt(sim) < BREATH.every - 0.5);
    p.hp = 100;
    p.sinceHurt = 9;
    /** When, and how far from the player. The sound and its mark are where the event is. */
    const heard: Record<'swell' | 'breath', { at: number; d: number }[]> = { swell: [], breath: [] };
    const note = () => {
      for (const e of sim.events) if (e.type === 'swell' || e.type === 'breath') heard[e.type].push({ at: sim.seconds, d: Math.hypot(e.x - p.x, e.y - p.y) });
    };
    until(sim, 30, () => (all.push(...sim.events), note(), p.hp < 100));
    expect(p.hp).toBeLessThan(100);
    expect(all.filter((e) => e.type === 'breath')).toHaveLength(1);
    expect(heard.swell, 'it was heard to swell').toHaveLength(1);
    expect(sim.seconds - heard.swell[0]!.at).toBeGreaterThanOrEqual(BREATH.swell - 0.05);
    // And so before every one that comes after it, from right beside the player.
    until(sim, BREATH.every * 4, () => (note(), (p.hp = 100), false));
    expect(heard.breath.length).toBeGreaterThan(3);
    heard.breath.forEach(({ at }, i) => expect(at - (heard.swell[i]?.at ?? Infinity), `breath ${i}`).toBeCloseTo(BREATH.swell, 1));
    for (const { d } of [...heard.swell, ...heard.breath]) expect(d).toBeLessThan(1);
    // One who stays loses this much with each breath, with the mask on, and no more.
    p.hp = 100;
    run(sim, BREATH.every);
    expect(100 - p.hp).toBeGreaterThan(0);
    expect(100 - p.hp).toBeLessThanOrEqual(BREATH.damage * 2);
  });

  it('leaves time to cross every field between two breaths, and touches nobody beside it', () => {
    const sim = within('choir');
    const p = sim.state.player;
    const a = sim.area;
    // Along every column and row of pores: from one free tile to the next.
    const runs: number[] = [];
    for (const [step, across] of [[a.w, true], [1, false]] as const) {
      for (let t = 0; t < a.ground.length; t++) {
        if (a.ground[t] !== G.pores || a.ground[t - step] === G.pores) continue;
        let n = 0;
        while (a.ground[t + n * step] === G.pores) n++;
        if (across) runs.push(n);
      }
    }
    const rest = BREATH.every - BREATH.blows;
    expect(Math.max(...runs) / PLAYER.walkSpeed).toBeLessThan(rest);
    // Even for those who go softly.
    expect(Math.max(...runs) / PLAYER.quietSpeed).toBeLessThan(rest);
    // Right beside them for a minute.
    const beside = [...a.ground.keys()].find((t) => a.ground[t] === G.cave && a.ground[t + 1] === G.pores && !a.solid[t])!;
    standAt(sim, (beside % a.w) + 0.5, Math.floor(beside / a.w) + 0.5);
    run(sim, 60);
    expect(p.hp).toBe(100);
    expect(field.length + pores.length).toBeGreaterThan(200);
  });

  it('is what takes somebody who never leaves, and the last page says so', () => {
    const sim = within('choir');
    const { x, y } = pores[40]!;
    standAt(sim, x, y);
    sim.state.player.hp = 12;
    expect(until(sim, 20, () => sim.state.player.defeated)).toBeGreaterThan(0);
    expect(sim.state.player.cause).toBe('spores');
  });
});

describe('those who keep a cave', () => {
  it('are more and of more kinds from one cave to the next, and nobody waits at the mouth', () => {
    const posts = (id: CaveId) => getArea(id).cave!.posts;
    const kinds = (id: CaveId) => [...new Set(posts(id).map((k) => k.type))].sort();
    expect(kinds('tidewell')).toEqual(['hollow']);
    expect(kinds('rootcellar')).toEqual(['hollow', 'watcher']);
    expect(kinds('sump')).toEqual(['breaker', 'caller', 'hollow', 'watcher']);
    expect(posts('choir').length).toBeGreaterThan(posts('sump').length);
    for (const id of Object.keys(CAVES) as CaveId[]) for (const k of posts(id)) expect(Math.hypot(k.x - getArea(id).spawn.x, k.y - getArea(id).spawn.y), `${k.type} in the ${id}`).toBeGreaterThan(8);
  });

  const post = (d: number) => {
    const sim = within('rootcellar');
    const a = sim.area;
    // The long side of the hall in the south-east.
    const at = a.cave!.posts.find((k) => k.type === 'watcher')!;
    const k = spawnKept(sim, 'watcher', at.x, at.y);
    Object.assign(k, { mode: 'guard', post: { x: at.x, y: at.y } });
    sim.state.caves.rootcellar!.rooms = 1023;
    standAt(sim, at.x, at.y + d);
    return { sim, k, at };
  };
  it('and can see take a moment to believe it. Whoever steps back in time was never there', () => {
    const { sim, k, at } = post(-7);
    const p = sim.state.player;
    run(sim, GUARD.believes * 0.6);
    expect(k.mode).toBe('guard');
    expect(k.bold).toBeGreaterThan(0);
    standAt(sim, at.x, at.y + 24);
    p.hp = 100;
    run(sim, 3);
    expect([k.mode, k.bold]).toEqual(['guard', 0]);
    // Whoever stays has them coming, and is told by a sound with a mark.
    standAt(sim, at.x, at.y - 7);
    const all = play(sim, GUARD.believes + 0.3, {});
    expect(all.some((e) => e.type === 'keptSpot')).toBe(true);
    expect(k.mode).not.toBe('guard');
  });
  it('go to see what makes a noise nearby, and back to their post', () => {
    const { sim, k, at } = post(16);
    k.heard = { x: at.x + 3, y: at.y };
    k.quiet = 0;
    run(sim, 1.5);
    expect(k.x).toBeGreaterThan(at.x + 0.8);
    run(sim, 12);
    expect(Math.hypot(k.x - at.x, k.y - at.y)).toBeLessThan(1);
    expect(k.mode).toBe('guard');
  });
});

describe('those whom a Caller brings into a cave', () => {
  const extra = (sim: Sim) => sim.state.kept.filter((k) => k.area !== 'island' && !k.post && k.type !== 'warden');
  /** Somebody who stands near the Caller of a cave until it has called and a Watcher has come. */
  const called = (seed: number, id: 'sump' | 'choir') => {
    const sim = newGame({ seed, area: 'island' });
    Object.assign(sim.state, { animals: [], gone: [] });
    sim.state.player.pack = (['machete', 'lantern', 'steelPick', 'filterMask'] as ItemId[]).map((item) => ({ item, n: 1 }));
    goThrough(sim, id);
    // With all of them alive there is no room for one more, or hardly.
    sim.state.kept = sim.state.kept.filter((k) => k.type === 'caller' || k.type === 'watcher');
    const caller = sim.state.kept.find((k) => k.type === 'caller')!;
    sim.state.caves[id]!.rooms = 1023;
    const at = [...sim.area.ground.keys()]
      .filter((t) => sim.area.ground[t] !== G.wall && !sim.area.solid[t])
      .map((t) => ({ x: (t % sim.area.w) + 0.5, y: Math.floor(t / sim.area.w) + 0.5 }))
      .sort((p, q) => Math.abs(Math.hypot(p.x - caller.x, p.y - caller.y) - 5) - Math.abs(Math.hypot(q.x - caller.x, q.y - caller.y) - 5))[0]!;
    standAt(sim, at.x, at.y);
    const p = sim.state.player;
    expect(until(sim, 40, () => ((p.hp = 100), extra(sim).length > 0)), `somebody came, seed ${seed}`).toBeGreaterThan(0);
    return sim;
  };
  const wellKept = (sim: Sim) => {
    expect(extra(sim)).toEqual([]);
    for (const k of sim.state.kept.filter((o) => o.post && o.mode !== 'down')) {
      expect({ x: k.x, y: k.y }).toEqual(k.post);
      expect(['guard', 'listen']).toContain(k.mode);
      expect(k.group).toBe(0);
    }
    for (const id of Object.keys(sim.state.groups)) expect(sim.state.kept.some((k) => k.group === Number(id))).toBe(true);
  };
  const CASES = [1, 2, 3, 4, 5].flatMap((seed) => (['sump', 'choir'] as const).map((id) => [id, seed] as const));

  it.each(CASES)('are gone when the player comes back to the %s, and nobody is in a fight at the door (seed %i)', (id, seed) => {
    const sim = called(seed, id);
    const p = sim.state.player;
    // They have come as far as the way out.
    standAt(sim, sim.area.spawn.x, sim.area.spawn.y);
    until(sim, 5, () => ((p.hp = 100), false));
    expect(extra(sim).length).toBeGreaterThan(0);
    goThrough(sim, id);
    const again = new Sim(JSON.parse(JSON.stringify(sim.state)) as typeof sim.state);
    goThrough(again, id);
    wellKept(again);
    again.state.player.hp = 100;
    const all = play(again, 20, {});
    expect(all.filter((e) => e.type === 'playerHurt' || e.type === 'keptSpot')).toEqual([]);
    expect(extra(again)).toEqual([]);
  });

  it('and when the player was carried off from there', () => {
    const sim = called(1, 'sump');
    defeat(sim, 'kept');
    untilCell(sim);
    expect(sim.state.kept.some((k) => k.area === 'sump')).toBe(true);
    wellKept(sim);
  });
});

describe('the last room of the Choir', () => {
  it('has a place for Vale, for the Warden and for a way out, and nothing is at the last one yet', () => {
    const a = getArea('choir');
    const { later } = a.cave!;
    expect(Object.keys(later).sort()).toEqual(['vale', 'warden', 'wayOut']);
    const sim = within('choir', { alone: false });
    run(sim, 0.1);
    for (const [what, { x, y }] of Object.entries(later)) {
      const tile = Math.floor(y) * a.w + Math.floor(x);
      expect(a.cave!.rooms[tile], what).toBe(1 << 5);
      // Nobody walks through Vale.
      expect([a.solid[tile], a.nodeAt[tile]], what).toEqual([what === 'vale' ? 1 : 0, -1]);
      const there = sim.state.kept.filter((k) => Math.hypot(k.x - x, k.y - y) < 6);
      expect(there.map((k) => k.type), what).toEqual(what === 'warden' ? ['warden'] : []);
    }
    const { x, y } = later.wayOut!;
    standAt(sim, x, y);
    const all = play(sim, 1, { action: true });
    expect(all.filter((e) => ['looked', 'entered', 'pickup', 'refused'].includes(e.type))).toEqual([]);
    expect(Object.keys(CAVES).filter((id) => Object.keys(getArea(id as CaveId).cave!.later).length)).toEqual(['choir']);
  });
});
