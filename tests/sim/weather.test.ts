import { describe, expect, it } from 'vitest';
import { ANIMALS } from '../../src/data/animals.ts';
import { ATTENTION } from '../../src/data/attention.ts';
import { DAY_SIGHT, LIGHTS } from '../../src/data/light.ts';
import type { NodeKind } from '../../src/data/nodes.ts';
import { NOISE } from '../../src/data/noise.ts';
import { REGION_IDS } from '../../src/data/regions.ts';
import { PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { FOG, SPELL, WEATHERS, type Weather } from '../../src/data/weather.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { notices, spawnAnimal } from '../../src/sim/systems/animals.ts';
import { stepAttention } from '../../src/sim/systems/attention.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { sense } from '../../src/sim/systems/keptBrain.ts';
import { sees, sightRadius } from '../../src/sim/systems/light.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { hearFrom, stepNoise } from '../../src/sim/systems/noise.ts';
import { sleep } from '../../src/sim/systems/sleep.ts';
import { stepStructures, waterIn } from '../../src/sim/systems/structures.ts';
import { dayTime, skipTime, untilDawn } from '../../src/sim/systems/time.ts';
import { clearFor, comingUp, firstSky, raining, setWeather, skyOver, stepWeather, strength } from '../../src/sim/systems/weather.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { idleInput, type Body, type SimEvent } from '../../src/sim/types.ts';
import { regionAt } from '../../src/sim/world/area.ts';
import { captive, untilCell } from '../helpers/captive.ts';
import { bare, FIELD, raise, standAt } from '../helpers/build.ts';
import { run, until } from '../helpers/inputs.ts';

const NOON = 150;
const NIGHT = 340;

/** Level ground without trees, with nobody about, and this weather until the test changes it. */
function field(what: Weather = 'clear', seconds = NOON): Sim {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  skipTime(sim, (seconds - dayTime(sim) + 480) % 480);
  standAt(sim, FIELD.x, FIELD.y);
  setWeather(sim, what);
  return sim;
}

const island = (seed: number) => newGame({ seed, area: 'island' });

/** The spells of a game, one after the other, as whoever stands at that place gets them. */
function spells(sim: Sim, n: number): { what: Weather; ticks: number }[] {
  const w = sim.state.weather;
  const all: { what: Weather; ticks: number }[] = [];
  let from = 0;
  while (all.length < n) {
    all.push({ what: w.now, ticks: w.until! - from });
    from = w.until!;
    sim.state.tick = from;
    stepWeather(sim);
  }
  return all;
}

/** Somebody who stands in the middle of a region. */
function inRegion(sim: Sim, id: (typeof REGION_IDS)[number]): Sim {
  const a = sim.area;
  const tile = a.region.findIndex((r, i) => REGION_IDS[r] === id && regionAt(a, i % a.w, Math.floor(i / a.w)) === id);
  Object.assign(sim.state.player, { x: (tile % a.w) + 0.5, y: Math.floor(tile / a.w) + 0.5 });
  return sim;
}
const shares = (of: { what: Weather }[]) => Object.fromEntries(WEATHERS.map((w) => [w, of.filter((s) => s.what === w).length / of.length])) as Record<Weather, number>;

describe('what the sky does, by GAME_DESIGN section 10', () => {
  it('is clear in 60 of 100 spells, rain in 25 and fog in 15, and twice the fog in the Fen', () => {
    const all = (region: (typeof REGION_IDS)[number]) => shares([1, 2, 3, 4, 5].flatMap((seed) => spells(inRegion(island(seed), region), 2000).slice(1)));
    const coast = all('coast');
    expect(coast.clear).toBeCloseTo(0.6, 1);
    expect(Math.abs(coast.clear - 0.6)).toBeLessThan(0.02);
    expect(Math.abs(coast.rain - 0.25)).toBeLessThan(0.02);
    expect(Math.abs(coast.fog - 0.15)).toBeLessThan(0.02);
    const fen = all('fen');
    expect(Math.abs(fen.fog - 0.3)).toBeLessThan(0.02);
    // The rest keeps its proportions.
    expect(Math.abs(fen.rain / fen.clear - 25 / 60)).toBeLessThan(0.04);
  });

  it('lasts 90 to 240 seconds at a time, everything in between, and begins clear', () => {
    const all = [1, 2, 3].flatMap((seed) => {
      const list = spells(island(seed), 1000);
      expect(list[0]!.what).toBe('clear');
      return list.map((s) => s.ticks / TICK_RATE);
    });
    expect(Math.min(...all)).toBeGreaterThanOrEqual(90);
    expect(Math.min(...all)).toBeLessThan(92);
    expect(Math.max(...all)).toBeLessThanOrEqual(240);
    expect(Math.max(...all)).toBeGreaterThan(238);
    expect(all.reduce((n, s) => n + s, 0) / all.length).toBeCloseTo(165, -1);
  });

  it('is told half a minute ahead, does not change its mind, and comes and goes over ten seconds', () => {
    const sim = island(1);
    const w = sim.state.weather;
    // On to a spell that is something else than the one before it.
    for (;;) {
      sim.state.tick = w.until! - SPELL.warns * TICK_RATE - 1;
      stepWeather(sim);
      expect(w.next).toBeNull();
      expect(comingUp(sim)).toBeNull();
      sim.state.tick++;
      stepWeather(sim);
      expect(w.next).not.toBeNull();
      if (w.next !== w.now) break;
      expect(comingUp(sim)).toBeNull();
      sim.state.tick = w.until!;
      stepWeather(sim);
    }
    const told = w.next!;
    expect(comingUp(sim)).toEqual({ what: told, near: 0 });
    // Whoever walks to the Fen now does not change it.
    inRegion(sim, 'fen');
    sim.state.tick = w.until!;
    stepWeather(sim);
    expect(w.now).toBe(told);
    expect(strength(sim)).toBe(0);
    sim.state.tick += 5 * TICK_RATE;
    expect(strength(sim)).toBeCloseTo(told === 'clear' ? 0 : 0.5);
  });

  it('is the same for the same seed and another for another, and moves none of the other dice', () => {
    const list = (seed: number) => JSON.stringify(spells(island(seed), 40));
    expect(list(3)).toBe(list(3));
    expect(new Set([1, 2, 3, 4, 5, 6].map(list)).size).toBe(6);
    const sim = island(3);
    const dice = [...sim.rng.s];
    spells(sim, 40);
    expect(sim.rng.s).toEqual(dice);
  });

  it('is right after any time that passed at once: skipping it is the same as living it', () => {
    const [lived, skipped] = [island(5), island(5)];
    for (let s = 0; s < 1500; s++) {
      lived.state.tick += TICK_RATE;
      stepWeather(lived);
    }
    skipTime(skipped, 1500);
    stepWeather(skipped);
    expect(skipped.state.weather).toEqual(lived.state.weather);
    expect(skipped.state.weather.turn).toBeGreaterThan(5);
  });

  it('goes on after a load in the middle of the rain as if there had been none', () => {
    const sim = island(5);
    setWeather(sim, 'rain', true);
    sim.state.player.pack.push({ item: 'torch', n: 1 });
    sim.state.player.weapon = 'torch';
    run(sim, SPELL.warns + 14);
    expect(skyOver(sim)).toBe('rain');
    expect(sim.state.player.soaked).toBeGreaterThan(5);
    const again = new Sim(cloneState(sim.state));
    expect(again.clearFor).toBe(sim.clearFor);
    run(sim, 60);
    run(again, 60);
    expect(again.state).toEqual(sim.state);
    // And in the fog, from the first moment.
    setWeather(sim, 'fog');
    expect(new Sim(cloneState(sim.state)).clearFor).toBe(FOG.sight);
  });

  it('stays clear where nothing ever comes, and there is none under a rock', () => {
    const calm = newGame({ seed: 1, area: 'island', peaceful: true });
    skipTime(calm, 5000);
    calm.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
    expect(calm.state.weather).toEqual(firstSky(1, false));
    const sim = field('rain');
    expect([raining(sim), raining(sim, 'tidewell')]).toEqual([true, false]);
    setWeather(sim, 'fog');
    sim.state.player.area = 'tidewell';
    expect([skyOver(sim), clearFor(sim), strength(sim)]).toEqual(['clear', DAY_SIGHT, 0]);
  });
});

describe('rain', () => {
  const collect = (sim: Sim) => raise(sim, 'collector', FIELD.x + 2, FIELD.y);

  it('fills a collector in eight seconds a piece instead of sixty, and no fuller than five', () => {
    for (const [what, seconds] of [['clear', 60], ['fog', 60], ['rain', 8]] as const) {
      const sim = field(what);
      const s = collect(sim);
      run(sim, seconds - 0.5);
      expect(waterIn(s), what).toBe(0);
      run(sim, 1);
      expect(waterIn(s), what).toBe(1);
      run(sim, seconds * 5);
      expect(waterIn(s), what).toBe(5);
    }
  });

  it('fills it by the part of the time in which it rained, also when all of it passed at once', () => {
    const sim = field();
    const s = collect(sim);
    const start = sim.state.tick;
    // 30 s dry, 90 to 240 s of something, and from there on whatever comes. Eight seconds of rain end up in the first piece of the rest.
    Object.assign(sim.state.weather, { now: 'rain', since: start - 900, until: start + 16 * TICK_RATE, next: 'clear' });
    skipTime(sim, 16 + 60);
    stepWeather(sim);
    sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
    expect(s.water).toBeCloseTo(3, 1);
  });

  it('fills those on the island also while the player is under ground', () => {
    for (const [what, pieces] of [['clear', 0], ['rain', 2]] as const) {
      const sim = field(what);
      const s = collect(sim);
      sim.state.player.area = 'tidewell';
      sim.state.tick += 17 * TICK_RATE;
      stepStructures(sim);
      expect(waterIn(s), what).toBe(pieces);
    }
  });

  const withTorch = (sim: Sim) => {
    sim.state.player.pack = [{ item: 'torch', n: 1, wear: 300 }, { item: 'spear', n: 1 }];
    sim.state.player.weapon = 'torch';
    return sim;
  };
  const dousedIn = (events: readonly SimEvent[]) => events.find((e) => e.type === 'doused');

  it('puts out a torch in the hand after forty seconds, which stays in the bag with what is left of it', () => {
    const sim = withTorch(field('rain'));
    const p = sim.state.player;
    run(sim, 39.5);
    expect(p.weapon).toBe('torch');
    let said: ReturnType<typeof dousedIn>;
    until(sim, 1, (s) => (said = dousedIn(s.events)) !== undefined);
    expect(said).toEqual({ type: 'doused', item: 'torch', next: 'spear' });
    expect(p.weapon).toBe('spear');
    expect(p.pack[0]).toMatchObject({ item: 'torch', n: 1 });
    expect(p.pack[0]!.wear).toBeCloseTo(260, 0);
    // The other hand does not help: nothing lights as long as it is wet.
    sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [{ type: 'equip', item: 'torch' }] });
    expect(sim.events).toContainEqual({ type: 'refused', why: 'tooWet' });
    expect(p.weapon).toBe('spear');
    setWeather(sim, 'clear');
    run(sim, 1);
    sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [{ type: 'equip', item: 'torch' }] });
    expect(p.weapon).toBe('torch');
  });

  it('leaves the hand empty if there is nothing in the bag but torches', () => {
    const sim = withTorch(field('rain'));
    const p = sim.state.player;
    p.pack = [{ item: 'torch', n: 1, wear: 300 }, { item: 'torch', n: 1 }];
    let said: ReturnType<typeof dousedIn>;
    until(sim, 41, (s) => (said = dousedIn(s.events)) !== undefined);
    expect(said).toEqual({ type: 'doused', item: 'torch', next: null });
    expect(p.weapon).toBeNull();
    run(sim, 1);
    expect(p.weapon).toBeNull();
  });

  it('does not touch a torch under a roof, one in the bag, or a fire', () => {
    const roof = withTorch(field('rain'));
    raise(roof, 'shelter', FIELD.x, FIELD.y - 2);
    standAt(roof, FIELD.x + 0.5, FIELD.y + 0.5);
    run(roof, 60);
    expect([roof.state.player.weapon, roof.state.player.soaked]).toEqual(['torch', 0]);

    const bag = withTorch(field('rain'));
    bag.state.player.weapon = 'spear';
    run(bag, 60);
    expect(bag.state.player.soaked).toBe(0);

    const fires = field('rain');
    raise(fires, 'campfire', FIELD.x + 2, FIELD.y);
    raise(fires, 'standingTorch', FIELD.x - 3, FIELD.y);
    run(fires, 60);
    expect(fires.lamps.map((l) => l.kind).sort()).toEqual(['campfire', 'standingTorch']);
  });

  it('counts only what falls on it: a break under a roof dries it', () => {
    const sim = withTorch(field('rain'));
    const p = sim.state.player;
    run(sim, 30);
    expect(p.soaked).toBeCloseTo(30, 0);
    setWeather(sim, 'clear');
    run(sim, 5);
    expect(p.soaked).toBe(0);
    setWeather(sim, 'rain');
    run(sim, 30);
    expect(p.weapon).toBe('torch');
  });

  it('chills by 25 in the open on the first day, before there is a fire, and not under a roof or in a coat', () => {
    const settled = (sim: Sim) => {
      const p = sim.state.player;
      run(sim, 200, () => (Object.assign(p.needs, { thirst: 100, hunger: 100 }), {}));
      return p.needs.warmth;
    };
    const dry = settled(field('clear', 90));
    expect(settled(field('rain', 90))).toBeCloseTo(dry - 25, 0);
    expect(settled(field('fog', 90))).toBeCloseTo(dry, 0);
    const roof = field('rain', 90);
    raise(roof, 'shelter', FIELD.x, FIELD.y - 2);
    standAt(roof, FIELD.x + 0.5, FIELD.y + 0.5);
    expect(settled(roof)).toBeCloseTo(dry, 0);
    const coat = field('rain', 90);
    coat.state.player.pack.push({ item: 'hideCoat', n: 1 });
    expect(settled(coat)).toBeGreaterThanOrEqual(dry);
  });

  it('takes 40 of 100 from how far a noise carries, from what it adds to attention, and from what animals hear', () => {
    const steps = (what: Weather) => {
      const sim = field(what);
      let far = 0;
      run(sim, 1.5, (s) => {
        far = Math.max(far, ...s.state.noises.map((n) => n.radius));
        return { move: { x: 1, y: 0 } };
      });
      return far;
    };
    expect(steps('clear')).toBeGreaterThan(5);
    expect(steps('rain')).toBeCloseTo(steps('clear') * 0.6, 5);
    expect(steps('fog')).toBe(steps('clear'));

    /** What each of these adds to the attention of the Kept: a blow with an axe, a felled tree, a pick on rock, a blow in a fight, and a kill. */
    const gained = (what: Weather) => {
      const node = (type: 'nodeHit' | 'nodeGone', kind: NodeKind) => ({ type, node: 1, kind, x: 0, y: 0, dx: 1, dy: 0, weak: false }) as SimEvent;
      const kept = (dead: boolean) => ({ type: 'keptHit', id: 1, x: 0, y: 0, dx: 1, dy: 0, damage: 5, dead }) as SimEvent;
      return [node('nodeHit', 'pine'), node('nodeGone', 'pine'), node('nodeHit', 'boulder'), kept(false), kept(true)].map((e) => {
        const sim = field(what);
        sim.state.attention.value = 20;
        const { value: before } = sim.state.attention;
        sim.events = [e];
        stepAttention(sim);
        return sim.state.attention.value - before;
      });
    };
    const { chop, treeFall, mine, fight, kill } = ATTENTION.gains;
    const near = (list: number[], want: number[]) => list.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 2));
    near(gained('clear'), [chop, treeFall, mine, fight, fight + kill]);
    near(gained('fog'), [chop, treeFall, mine, fight, fight + kill]);
    // Whoever is missing is missed in any weather.
    near(gained('rain'), [chop * 0.6, treeFall * 0.6, mine * 0.6, fight * 0.6, fight * 0.6 + kill]);
  });

  /** One thing that makes each of the noises. The player is number 1 and stands at the same place as all of them. */
  const LOUD: Record<keyof typeof NOISE, SimEvent> = (() => {
    const at = { x: FIELD.x, y: FIELD.y };
    const node = (type: 'nodeHit' | 'nodeGone', kind: NodeKind) => ({ type, node: 1, kind, ...at, dx: 1, dy: 0, weak: false }) as SimEvent;
    const hit = { type: 'keptHit', id: 99, ...at, dx: 1, dy: 0, damage: 5, dead: false } as const;
    const piece = { id: 98, kind: 'wall', ...at } as const;
    return {
      swing: { type: 'swing', ...at }, shoot: { type: 'shoot', ...at, left: 0 }, rummage: { type: 'rummage', node: 1, kind: 'bush', ...at, dx: 1, dy: 0 },
      chop: node('nodeHit', 'pine'), treeFall: node('nodeGone', 'pine'), mine: node('nodeHit', 'boulder'), rockBreak: node('nodeGone', 'boulder'),
      fight: hit, trap: { ...hit, trap: true }, build: { type: 'worked', verb: 'build', ...piece, done: false },
      force: node('nodeHit', 'cellDoor'), cut: node('nodeHit', 'growth'), crack: { type: 'crack', ...at }, cough: { type: 'cough', ...at, dx: 0, dy: 1, damage: 12 },
      wreck: { type: 'pieceHit', ...piece, dx: 1, dy: 0, damage: 5 }, collapse: { type: 'pieceGone', ...piece, broken: true },
      // Heard for as long as it lies there and not because of the event.
      rattle: { type: 'rattle', id: 97, ...at },
      relay: { type: 'relay', index: 0, ...at, on: true }, bell: { type: 'bell', ...at, rhythm: [true, true, true, true], right: false },
    };
  })();

  it.each(Object.entries(NOISE) as [keyof typeof NOISE, number][])('hides a %s, which carries %i m in clear air, beyond 60 of 100 of that', (kind, radius) => {
    /** Whether somebody so far off hears it. */
    const heard = (what: Weather, away: number) => {
      const sim = field(what);
      sim.events = [LOUD[kind]];
      if (kind === 'rattle') sim.state.decoys.push({ id: 97, area: sim.state.player.area, x: FIELD.x, y: FIELD.y, from: { x: FIELD.x, y: FIELD.y }, air: 0, left: 9, blows: 3, told: false });
      stepNoise(sim);
      expect(sim.state.noises.map((n) => n.kind)).toEqual([kind]);
      return hearFrom(sim, { id: 50, x: FIELD.x + away, y: FIELD.y } as Body) !== null;
    };
    for (const [what, reach] of [['clear', radius], ['fog', radius], ['rain', radius * 0.6]] as const) {
      expect([heard(what, reach - 0.1), heard(what, reach + 0.1)], what).toEqual([true, false]);
    }
  });

  it('lets a Hollow miss somebody who cuts down a tree, whom it hears in clear air', () => {
    const comes = (what: Weather, away: number) => {
      const sim = field(what);
      const hollow = spawnKept(sim, 'hollow', FIELD.x, FIELD.y - away);
      hollow.until = 999;
      const sound = LOUD.chop;
      // Heard one tick after it was made.
      sim.events = [sound];
      stepNoise(sim);
      sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
      return hollow.heard !== null;
    };
    expect([comes('clear', 10), comes('rain', 10), comes('rain', 6)]).toEqual([true, false, true]);
  });

  it('lets somebody who runs get nearer to a deer, but not somebody whom it sees anyway', () => {
    /** How far off it is when it first looks up. */
    const noticed = (what: Weather) => {
      const sim = field(what);
      const an = spawnAnimal(sim, 'deer', FIELD.x + 16, FIELD.y);
      let at = 0;
      until(sim, 4, () => {
        if (an.mode !== 'feed') at = Math.hypot(an.x - sim.state.player.x, an.y - sim.state.player.y);
        else Object.assign(an, { x: FIELD.x + 16, y: FIELD.y, facing: Math.PI });
        return at > 0;
      }, () => ({ move: { x: 1, y: 0 } }));
      return at;
    };
    const { still, run: heard } = ANIMALS.deer.wary;
    expect(noticed('clear')).toBeGreaterThan(noticed('rain') + 1);
    expect(noticed('rain')).toBeGreaterThan(still);
    expect(noticed('rain')).toBeLessThan(still + (heard - still) * 0.6 + 0.5);
  });
});

describe('fog', () => {
  it('cuts sight from 26 metres to 11, slowly, and gives it back slowly', () => {
    const sim = field('fog');
    expect(sightRadius(sim)).toBe(11);
    const { x, y } = sim.state.player;
    expect([sees(sim, { x, y: y - 10.9 }), sees(sim, { x, y: y - 11.1 })]).toEqual([true, false]);
    sim.state.weather.since = sim.state.tick;
    let last = Infinity;
    for (let s = 0; s <= SPELL.swells; s++) {
      expect(sim.clearFor).toBeLessThanOrEqual(last);
      expect(sim.clearFor).toBeCloseTo(s ? 26 - (15 * s) / SPELL.swells : 11, 0);
      last = s ? sim.clearFor : Infinity;
      run(sim, 1);
    }
    setWeather(sim, 'clear', true);
    run(sim, SPELL.warns - 5);
    expect(sim.clearFor).toBeCloseTo(18.5, 0);
    run(sim, 5.1);
    expect(sim.clearFor).toBe(DAY_SIGHT);
  });

  it('hides what stands at a fire too, and takes nothing from the light of a torch', () => {
    const sim = field('clear', NIGHT);
    const { x, y } = sim.state.player;
    raise(sim, 'standingTorch', x, Math.floor(y) - 14);
    run(sim, 0.1);
    const there = { x: x + 0.5, y: y - 12.5 };
    expect(sees(sim, there)).toBe(true);
    setWeather(sim, 'fog');
    expect(sees(sim, there)).toBe(false);
    sim.state.player.pack = [{ item: 'torch', n: 1 }];
    sim.state.player.weapon = 'torch';
    expect(LIGHTS.torch.radius).toBeLessThan(FOG.sight);
    expect(sees(sim, { x, y: y - LIGHTS.torch.radius + 0.2 })).toBe(true);
  });

  it('hides the player from the Kept at the same distance, and never one who can strike', () => {
    /** Whether a Kept so far off sees a player on open ground. */
    const found = (what: Weather, away: number) => {
      const sim = field(what);
      const p = sim.state.player;
      return sense(sim, spawnKept(sim, 'watcher', p.x + away, p.y)).see;
    };
    expect(found('clear', 14)).toBe(true);
    expect(found('fog', 14)).toBe(false);
    expect([found('fog', 11.1), found('fog', 10.9)]).toEqual([false, true]);
    const sim = field('fog');
    const p = sim.state.player;
    const k = spawnKept(sim, 'watcher', p.x + 1.4, p.y);
    k.mode = 'strike';
    expect(sees(sim, k)).toBe(true);
  });

  it('lets one that circles lose the player sooner', () => {
    const lost = (what: Weather, away: number) => {
      const sim = field(what);
      const p = sim.state.player;
      const k = spawnKept(sim, 'watcher', p.x + away, p.y);
      Object.assign(k, { mode: 'circle', until: 999, bold: 5 });
      sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
      return k.mode === 'watch';
    };
    // Four metres beyond what it sees.
    expect([lost('fog', 14.7), lost('fog', 15.3), lost('clear', 15.3)]).toEqual([false, true, false]);
  });

  it('hides the Kept from animals too, which stare at them in clear air', () => {
    const stares = (what: Weather, away: number) => {
      const sim = field(what);
      Object.assign(sim.state.player, { x: 5, y: 5 });
      const an = spawnAnimal(sim, 'deer', FIELD.x, FIELD.y);
      const k = spawnKept(sim, 'watcher', FIELD.x, FIELD.y + away);
      return until(sim, 1, () => an.fright === 'kept' && an.mode === 'alert', () => (Object.assign(k, { x: FIELD.x, y: FIELD.y + away, until: 999 }), Object.assign(an, { x: FIELD.x, y: FIELD.y }), {})) >= 0;
    };
    expect(ANIMALS.deer.stares).toBeGreaterThan(12);
    expect([stares('clear', 12), stares('fog', 12), stares('fog', 10)]).toEqual([true, false, true]);
  });

  it('hides the player from animals as well, however loud they are', () => {
    const far = (what: Weather) => {
      const sim = field(what);
      const an = spawnAnimal(sim, 'deer', FIELD.x + 12, FIELD.y);
      an.facing = Math.PI;
      sim.state.player.noise = PLAYER.noise.run;
      return notices(sim, an);
    };
    expect([far('clear'), far('fog')]).toEqual([true, false]);
  });
});

describe('a cave', () => {
  it('has no weather, but it goes on outside, and whoever comes out is in it at once', () => {
    const sim = captive();
    setWeather(sim, 'fog');
    sim.step(idleInput());
    expect([skyOver(sim), sim.clearFor]).toEqual(['clear', DAY_SIGHT]);
    goThrough(sim, 'tidewell');
    expect([sim.area.id, skyOver(sim), sim.clearFor]).toEqual(['island', 'fog', FOG.sight]);
    goThrough(sim, 'tidewell');
    expect([sim.area.id, sim.clearFor]).toEqual(['tidewell', DAY_SIGHT]);
  });

  it('is where a wet survivor wakes dry, and the collectors have had the weather of the half day in between', () => {
    const woken = (what: Weather, seconds: number) => {
      const sim = field(what);
      const s = raise(sim, 'collector', FIELD.x + 3, FIELD.y);
      sim.state.player.soaked = 40;
      // Then it is dry for longer than the half day.
      const { tick } = sim.state;
      Object.assign(sim.state.weather, { since: tick, until: tick + seconds * TICK_RATE, next: 'clear', turn: 0 });
      const later = { ...sim.state.weather };
      defeat(sim, 'kept');
      untilCell(sim);
      return { water: s.water!, soaked: sim.state.player.soaked, wet: spellsOfRain(sim.state.seed, later.until!, sim.state.tick), dry: (sim.state.tick - later.until!) / TICK_RATE };
    };
    const { water, soaked, wet, dry } = woken('rain', 4);
    expect(soaked).toBe(0);
    // Half a piece from the rain, and the rest from the dry hours after it. If it had gone on raining, or if this night were a wet one, it would be full.
    expect(wet).toBe(0);
    expect(water).toBeCloseTo(4 / 8 + dry / 60, 1);
    expect(water).toBeLessThan(4.7);
    expect(woken('fog', 1000).water).toBeCloseTo(4, 1);
  });
});

describe('a night slept through', () => {
  const night = (what: Weather) => {
    const sim = field(what, NIGHT);
    const bed = raise(sim, 'shelter', FIELD.x, FIELD.y - 2);
    const s = raise(sim, 'collector', FIELD.x + 3, FIELD.y);
    raise(sim, 'campfire', FIELD.x - 2, FIELD.y);
    standAt(sim, FIELD.x + 0.5, FIELD.y + 0.5);
    return { sim, bed, s };
  };

  it('fills the collector by the rain that fell in it, and says what the sky does in the morning', () => {
    const { sim, bed, s } = night('clear');
    // Half a minute of rain, and the rest of the night dry.
    const { tick } = sim.state;
    Object.assign(sim.state.weather, { now: 'rain', since: tick, until: tick + 24 * TICK_RATE, next: 'clear', turn: 0 });
    const left = untilDawn(sim);
    sleep(sim, bed, 'watch');
    const dry = left - 24;
    const wet = spellsOfRain(sim.state.seed, tick + 24 * TICK_RATE, sim.state.tick);
    expect(s.water).toBeCloseTo(Math.min(5, 3 + (dry - wet) / 60 + wet / 8), 0);
    expect(sim.events.find((e) => e.type === 'woke')).toMatchObject({ by: 'dawn', sky: sim.state.weather.now });
    expect(sim.state.weather.until).toBeGreaterThan(sim.state.tick);
  });

  it('keeps a sleeper under a roof as warm as on a dry night', () => {
    const [dry, wet] = (['clear', 'rain'] as const).map((what) => {
      const { sim, bed } = night(what);
      sleep(sim, bed, 'watch');
      return sim.state.player.needs.warmth;
    });
    expect(wet).toBe(dry);
  });
});

/** Seconds of rain between two ticks, counted from a game without anything else in it. The first spell after the start is number 1. */
function spellsOfRain(seed: number, from: number, to: number): number {
  const sim = newGame({ seed, peaceful: true });
  Object.assign(sim.state.weather, { now: 'rain', since: 0, until: from, next: 'clear', turn: 0 });
  let rain = 0;
  for (let t = from; t < to; t += TICK_RATE) {
    sim.state.tick = t;
    stepWeather(sim);
    if (sim.state.weather.now === 'rain') rain++;
  }
  return rain;
}
