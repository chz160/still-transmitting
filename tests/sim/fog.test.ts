import { describe, expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { Omens } from '../../src/audio/omens.ts';
import { Scape } from '../../src/audio/scape.ts';
import { Signs } from '../../src/audio/signs.ts';
import { Senses } from '../../src/bot/view.ts';
import { ANIMAL_SIGNS, HEARING, IN_FOG, LOOMS } from '../../src/data/cues.ts';
import { ANIMALS } from '../../src/data/animals.ts';
import { OMENS } from '../../src/data/attention.ts';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { DAY_SIGHT } from '../../src/data/light.ts';
import { BEDS, FOLLOW } from '../../src/data/sounds.ts';
import { PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { FOG, SPELL, type Weather } from '../../src/data/weather.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { notices, spawnAnimal } from '../../src/sim/systems/animals.ts';
import { hushed } from '../../src/sim/systems/attention.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { dayTime, skipTime } from '../../src/sim/systems/time.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { lostInFog, setWeather } from '../../src/sim/systems/weather.ts';
import { idleInput, type Kept, type SimEvent } from '../../src/sim/types.ts';
import { G } from '../../src/sim/world/area.ts';
import { bare, FIELD, standAt } from '../helpers/build.ts';
import { evening } from '../helpers/night.ts';

/** What fog takes from the edge of the screen and leaves to the ears, and what it never takes. That `Game.playAt` goes by `lostInFog` is in `tests/e2e/fog.spec.ts`. */

const NOON = 150;
const NIGHT = 340;

/** Level ground without trees and with nobody about. */
function field(what: Weather = 'fog', seconds = NOON, seed = 1): Sim {
  const sim = bare(newGame({ seed, peaceful: true }));
  skipTime(sim, (seconds - dayTime(sim) + 480) % 480);
  standAt(sim, FIELD.x, FIELD.y);
  setWeather(sim, what);
  return sim;
}

/** Somebody so far to the north of the player, where the open ground is longest. */
const north = (sim: Sim, d: number) => ({ x: sim.state.player.x, y: sim.state.player.y - d });
const keeps = (k: Kept, at: { x: number; y: number }) => Object.assign(k, { ...at, prevX: at.x, prevY: at.y });

interface Cue { sound: string; t: number; d: number; id: number | null; /** Without a mark or a side. */ dull: boolean }
/** What of the Kept and the animals would be heard, and whether from a side and with a mark, by the rule that `Game.playAt` follows. */
class Listener {
  readonly cues: Cue[] = [];
  private signs = new Signs();
  private beasts = new AnimalSigns();
  step(sim: Sim, t: number): void {
    const p = sim.state.player;
    const add = (sound: string, at: { x: number; y: number }, id: number | null) => {
      const d = Math.hypot(at.x - p.x, at.y - p.y);
      if (d < HEARING.earshot) this.cues.push({ sound, t, d, id, dull: lostInFog(sim, at) });
    };
    for (const e of sim.events) if (/^(kept|animal)/.test(e.type) && 'x' in e) add(e.type, e, 'id' in e ? e.id : null);
    const sign = this.signs.step(sim, () => {});
    if (sign) add(sign.sound, sign, sim.state.kept.find((k) => k.x === sign.x && k.y === sign.y)?.id ?? null);
    const beast = this.beasts.step(sim);
    if (beast) add(beast.sound, beast, null);
  }
}

describe('what is farther off than one sees in fog', () => {
  it('is hidden at the same distance as it is out of sight, and the fog closes and opens over ten seconds', () => {
    const sim = field('clear');
    expect(lostInFog(sim, north(sim, DAY_SIGHT + 5))).toBe(false);
    setWeather(sim, 'fog');
    expect([lostInFog(sim, north(sim, FOG.sight + 0.1)), lostInFog(sim, north(sim, FOG.sight - 0.1))]).toEqual([true, false]);
    sim.state.weather.since = sim.state.tick;
    const reach = () => Array.from({ length: 30 }, (_, d) => d).find((d) => lostInFog(sim, north(sim, d)))!;
    const film: number[] = [];
    for (let s = 0; s < SPELL.swells; s++) {
      for (let i = 0; i < TICK_RATE; i++) sim.step(idleInput());
      film.push(reach());
    }
    expect(film[0]).toBeGreaterThan(20);
    expect(film.at(-1)).toBe(FOG.sight);
    film.slice(1).forEach((d, i) => expect(d).toBeLessThanOrEqual(film[i]!));
  });

  it.each([['day', NOON], ['night', NIGHT]] as const)('is heard and has no mark: one of the Kept that walks, stands or calls out there by %s', (_, when) => {
    const heard = (what: Weather, d: number, walks = true) => {
      const sim = field(what, when);
      const k = spawnKept(sim, 'watcher', 0, 0);
      const ears = new Listener();
      for (let i = 0; i < 30 * TICK_RATE; i++) {
        const angle = -Math.PI / 2 + (walks ? Math.abs((i % 240) - 120) / 120 - 0.5 : 0);
        const { x, y } = sim.state.player;
        const at = { x: x + Math.cos(angle) * d, y: y + Math.sin(angle) * d };
        Object.assign(k, { prevX: i ? k.x : at.x, prevY: i ? k.y : at.y, ...at });
        sim.events = i % 90 ? [] : [{ type: 'keptCall', id: k.id, x: k.x, y: k.y, seconds: 1 } as SimEvent];
        ears.step(sim, i / TICK_RATE);
      }
      return ears.cues;
    };
    const names = (cues: Cue[]) => new Set(cues.map((c) => c.sound));
    // Up to where the birds would fall silent for it, also by day, when it would have been seen in clear air.
    for (const d of [FOG.sight + 1, IN_FOG.within - 0.5]) {
      const out = heard('fog', d);
      expect(names(out)).toEqual(new Set(['keptCall', 'tread']));
      expect(out.every((c) => c.dull)).toBe(true);
      const steps = out.filter((c) => c.sound === 'tread');
      expect(steps[0]!.t).toBeLessThan(2);
      // It says that something is there, and not at every step.
      steps.slice(1).forEach((c, i) => {
        expect(c.t - steps[i]!.t).toBeGreaterThan(IN_FOG.every * 0.8);
        expect(c.t - steps[i]!.t).toBeLessThan(IN_FOG.every * 2);
      });
      expect(names(heard('fog', d, false))).toEqual(new Set(['keptCall', 'murmur']));
    }
    // Farther off only what is loud.
    expect(names(heard('fog', IN_FOG.within + 1))).toEqual(new Set(['keptCall']));
    expect(heard('clear', FOG.sight + 1).some((c) => c.dull)).toBe(false);
    // Anybody nearer is heard and marked as ever.
    const near = heard('fog', FOG.sight - 1);
    expect(near.some((c) => c.dull)).toBe(false);
    expect(near).toEqual(heard('clear', FOG.sight - 1));
  });

  it('does not cover the steps of one that is nearer', () => {
    const sim = field('fog', NIGHT);
    const far = Array.from({ length: 6 }, (_, i) => spawnKept(sim, 'watcher', FIELD.x - 3 + i, FIELD.y - 13));
    const near = spawnKept(sim, 'watcher', 0, 0);
    const ears = new Listener();
    for (let i = 0; i < 20 * TICK_RATE; i++) {
      const sway = Math.sin(i / 20);
      for (const [n, k] of far.entries()) Object.assign(k, { prevX: k.x, prevY: k.y, x: sim.state.player.x - 3 + n + sway });
      Object.assign(near, { prevX: near.x, prevY: near.y, ...north(sim, 8), x: sim.state.player.x + sway * 2 });
      ears.step(sim, i / TICK_RATE);
    }
    const steps = ears.cues.filter((c) => c.id === near.id && c.sound === 'tread');
    expect(steps.length).toBeGreaterThanOrEqual(5);
    expect(ears.cues.some((c) => c.dull)).toBe(true);
  });

  it('may as well be an animal: a boar and a deer at their food are heard out there as often as in clear air, and have no mark either', () => {
    expect(ANIMAL_SIGNS.boar.within).toBeGreaterThan(FOG.sight + 1);
    expect(ANIMAL_SIGNS.deer.within).toBeGreaterThan(FOG.sight + 1);
    const feeds = (what: Weather, kind: 'boar' | 'deer', d: number) => {
      const sim = field(what);
      const at = north(sim, d);
      spawnAnimal(sim, kind, at.x, at.y);
      const ears = new Listener();
      for (let i = 0; i < 25 * TICK_RATE; i++) ears.step(sim, i / TICK_RATE);
      return ears.cues.map((c) => c.dull);
    };
    for (const kind of ['boar', 'deer'] as const) {
      const clear = feeds('clear', kind, 12);
      expect(clear.length).toBeGreaterThan(1);
      expect(clear).not.toContain(true);
      expect(feeds('fog', kind, 12)).toEqual(clear.map(() => true));
      expect(feeds('fog', kind, 10)).not.toContain(true);
    }
  });

  it('is not pointed out by birds: none sings in fog, none flies up, and they begin again after it', () => {
    const sim = evening('watch', { from: NOON });
    setWeather(sim, 'clear');
    sim.state.kept = [];
    const p = sim.state.player;
    const omens = new Omens();
    const listen = (seconds: number) => Array.from({ length: seconds * TICK_RATE }, () => omens.step(sim, () => 0.5)?.sound).filter(Boolean);
    expect(listen(30)).toContain('chirp');
    setWeather(sim, 'fog');
    const k = spawnKept(sim, 'watcher', p.x + 14, p.y);
    expect(listen(60)).toEqual([]);
    k.x = p.x + 6;
    expect(listen(20)).toEqual([]);
    sim.state.kept = [];
    setWeather(sim, 'clear');
    expect(listen(OMENS.calm - 1)).toEqual([]);
    expect(listen(20)).toContain('chirp');
  });

  it('is told by a silence, which has no side: animals at their food fall silent for one of the Kept that the fog hides, as in clear air', () => {
    const quiet = (what: Weather, d: number) => {
      const sim = field(what);
      const at = north(sim, d);
      spawnKept(sim, 'watcher', at.x, at.y);
      return hushed(sim);
    };
    expect([quiet('clear', 14), quiet('fog', 14), quiet('fog', 18)]).toEqual([true, true, false]);
  });

  it('is nothing that the bot could go by: it is not told the place', () => {
    const hears = (what: Weather, d: number) => {
      const sim = field(what);
      sim.events = [{ type: 'keptCall', id: 1, ...north(sim, d), seconds: 1 } as SimEvent];
      return new Senses([]).look(sim).heard.length;
    };
    expect([hears('clear', 14), hears('fog', 14), hears('fog', 10)]).toEqual([1, 0, 1]);
    const steps = (d: number) => {
      const sim = field('fog', NIGHT);
      const k = spawnKept(sim, 'watcher', 0, 0);
      const senses = new Senses([new Signs()]);
      let n = 0;
      for (let i = 0; i < 5 * TICK_RATE; i++) {
        Object.assign(k, { prevX: k.x, prevY: k.y, ...north(sim, d), x: sim.state.player.x + Math.sin(i / 20) });
        n = Math.max(n, senses.look(sim).heard.length);
      }
      return n;
    };
    expect(steps(13)).toBe(0);
    expect(steps(9)).toBeGreaterThan(0);
  });

  it('may be the sea, which is on its side only where it can be seen', () => {
    const sim = newGame({ seed: 3, area: 'island', peaceful: true });
    const a = sim.area;
    const y = Math.floor(a.h / 2);
    let shore = 0;
    while (a.ground[y * a.w + shore]! <= G.shallow) shore++;
    /** How far off the nearest of it is. */
    const away = (inland: number) => {
      let best = Infinity;
      for (let i = 0; i < a.ground.length; i++) if (a.ground[i]! <= G.shallow && !a.fresh[i]) best = Math.min(best, Math.hypot((i % a.w) + 0.5 - shore - inland, Math.floor(i / a.w) - y));
      return best;
    };
    const inland = Array.from({ length: 60 }, (_, i) => i / 2).find((d) => away(d) > FOG.sight + 1)!;
    const sea = (what: Weather, inland: number) => {
      standAt(sim, shore + inland, y + 0.5);
      setWeather(sim, what);
      const s = new Scape();
      Object.assign(s, { weather: what, much: 1 });
      s.step(sim, Math.PI / 4, FOLLOW.every);
      return s.levels;
    };
    expect(sea('clear', inland).sea.gain).toBeGreaterThan(0);
    expect(Math.abs(sea('clear', inland).sea.pan)).toBeGreaterThan(0.3);
    expect(sea('fog', inland).sea.gain).toBeGreaterThan(0);
    expect(sea('fog', inland).sea.pan).toBe(0);
    expect(Math.abs(sea('fog', 2).sea.pan)).toBeGreaterThan(0.1);
    // A fire is never heard from beyond it.
    expect(BEDS.fire.within).toBeLessThan(FOG.sight);
    // The wind goes, and what is left is close to the ear.
    expect(sea('fog', inland).breeze.gain).toBeLessThan(sea('clear', inland).breeze.gain * 0.3);
    expect(sea('fog', inland).fog.gain).toBe(1);
  });

  it('is nothing of the kind under a rock, whatever the sky does', () => {
    const sim = newGame({ seed: 3, area: 'island', peaceful: true });
    setWeather(sim, 'fog');
    const p = sim.state.player;
    expect(lostInFog(sim, { x: p.x + 14, y: p.y })).toBe(true);
    goThrough(sim, 'tidewell');
    expect(lostInFog(sim, { x: p.x + 14, y: p.y })).toBe(false);
  });

  it('takes nothing from the hum before a raid', () => {
    const hums = (what: Weather) => {
      const sim = evening('raid', { value: 95 });
      for (let i = 0; i < 2 * TICK_RATE; i++) sim.step(idleInput());
      setWeather(sim, what);
      const omens = new Omens();
      const all = Array.from({ length: 20 * TICK_RATE }, () => omens.step(sim, () => 0.5)).filter((o) => o !== null);
      for (const o of all) expect(lostInFog(sim, o)).toBe(false);
      return all.map((o) => o.sound);
    };
    expect(hums('clear').filter((s) => s === 'hum').length).toBeGreaterThanOrEqual(5);
    expect(hums('fog')).toEqual(hums('clear').filter((s) => s === 'hum'));
  });
});

describe('one of the Kept that comes out of the fog', () => {
  /** Moves one along by hand, straight to or from the player, and says when it was announced and how far off it was. */
  const walk = (sim: Sim, seconds: number, away: (t: number) => number) => {
    const k = spawnKept(sim, 'watcher', 0, 0);
    const signs = new Signs();
    const out: { t: number; d: number; seen: boolean }[] = [];
    for (let i = 0; i < seconds * TICK_RATE; i++) {
      const t = i / TICK_RATE;
      keeps(k, north(sim, away(t)));
      if (signs.step(sim, () => {})?.sound === 'snap') out.push({ t, d: away(t), seen: sees(sim, k) });
    }
    return out;
  };

  it('is heard and marked in that moment, by day when it is seen and by night when it is not', () => {
    for (const [when, seen] of [[NOON, true], [NIGHT, false]] as const) {
      const [first, ...more] = walk(field('fog', when), 6, (t) => 15 - t * 1.5);
      expect(first!.d).toBeGreaterThan(FOG.sight - 0.2);
      expect(first!.d).toBeLessThan(FOG.sight);
      expect(first!.seen).toBe(seen);
      expect(more).toEqual([]);
    }
    expect(walk(field('clear'), 6, (t) => 15 - t * 1.5)).toEqual([]);
  });

  it('is not announced at every step along the edge, nor when the fog only lifts', () => {
    const edge = walk(field(), 20, (t) => FOG.sight + Math.sin(t * 2) * 1.5);
    edge.slice(1).forEach((o, i) => expect(o.t - edge[i]!.t).toBeGreaterThanOrEqual(LOOMS.every));
    const sim = field();
    const k = spawnKept(sim, 'watcher', 0, 0);
    const signs = new Signs();
    const heard: string[] = [];
    for (let i = 0; i < 4 * TICK_RATE; i++) {
      if (i === 2 * TICK_RATE) setWeather(sim, 'clear');
      keeps(k, north(sim, 14));
      const s = signs.step(sim, () => {});
      if (s) heard.push(s.sound);
    }
    // Only that it stood there, from before the fog lifted.
    expect(heard).toEqual(['murmur']);
  });

  it('is each announced when a group comes at once', () => {
    const sim = field();
    const all = Array.from({ length: 5 }, (_, i) => spawnKept(sim, 'watcher', FIELD.x - 2 + i, FIELD.y - 14));
    const signs = new Signs();
    const heard = new Set<number>();
    for (let i = 0; i < 4 * TICK_RATE; i++) {
      for (const k of all) keeps(k, { x: k.x, y: k.y + 3 / TICK_RATE });
      const s = signs.step(sim, () => {});
      if (s?.sound === 'snap') heard.add(all.find((k) => k.x === s.x)!.id);
    }
    expect(heard.size).toBe(5);
  });
});

/** Seconds that somebody who stands still, or runs right at it, has from the moment in which one steps out of the fog, if it does nothing but come and strike, and of these after its arm is up or its head is down. */
function rushes(kind: KeptType | 'boar', seed: number, seconds = NOON, meets = false): { all: number; warned: number } {
  const sim = field('fog', seconds, seed);
  const p = sim.state.player;
  const at = north(sim, FOG.sight);
  // From behind.
  p.facing = Math.PI / 2;
  if (kind === 'boar') Object.assign(spawnAnimal(sim, 'boar', at.x, at.y), { mode: 'hunt', angry: 12, facing: Math.PI / 2 });
  else Object.assign(spawnKept(sim, kind, at.x, at.y), { mode: 'charge', feint: false, until: 99, next: 'circle', facing: Math.PI / 2 });
  let raised = 0;
  for (let i = 1; i < 12 * TICK_RATE; i++) {
    sim.step(meets ? { ...idleInput(), move: { x: 0, y: -1 } } : idleInput());
    if (sim.events.some((e) => e.type === 'keptWindup' || e.type === 'animalWindup')) raised = i;
    if (sim.events.some((e) => e.type === 'playerHurt')) return { all: i / TICK_RATE, warned: (i - raised) / TICK_RATE };
  }
  throw new Error(`${kind} never got there`);
}

describe('nobody is hit out of the fog without a warning', () => {
  const kinds = ['watcher', 'caller', 'breaker', 'boar'] as const;

  it('no blow begins farther off than one sees', () => {
    const { from, distance } = ANIMALS.boar.fights!;
    expect(Math.max(from, distance)).toBeLessThan(FOG.sight - 2);
    for (const k of ['watcher', 'caller', 'breaker'] as const) expect(KEPT[k].reach + KEPT[k].leap, k).toBeLessThan(FOG.sight / 2);
    expect((KEPT.breaker.sweep?.stride ?? 0) + (KEPT.breaker.sweep?.reach ?? 0)).toBeLessThan(FOG.sight - 2);
  });

  it('whoever comes out of it at a run needs more than two seconds, also from behind and by night, and has an arm up or its head down for 0.45 s of it even if one runs into it', () => {
    const rows = kinds.map((kind) => {
      const all = (meets: boolean) => [NOON, NIGHT].flatMap((when) => Array.from({ length: 8 }, (_, seed) => rushes(kind, seed + 1, when, meets)));
      const [still, runs] = [all(false), all(true)];
      const least = (r: typeof still, what: 'all' | 'warned') => Math.min(...r.map((o) => o[what]));
      return { kind, still: least(still, 'all'), warned: least(still, 'warned'), runs: least(runs, 'all'), 'warned then': least(runs, 'warned') };
    });
    console.table(rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? v.toFixed(2) : v]))));
    for (const r of rows) {
      expect(r.still, r.kind).toBeGreaterThan(2);
      expect(r.runs, r.kind).toBeGreaterThan(1);
      expect(Math.min(r.warned, r['warned then']), r.kind).toBeGreaterThanOrEqual(0.45);
    }
  });

  it.each([['day', NOON], ['night', NIGHT]] as const)('every blow in a fight by %s is announced, and whoever strikes was heard on coming near', (_, when) => {
    let blows = 0;
    const first: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const sim = field('fog', when, seed);
      const p = sim.state.player;
      const { x, y } = p;
      const kept = (['watcher', 'watcher', seed % 2 ? 'breaker' : 'caller'] as const).map((type, i) => {
        const a = -Math.PI / 2 + (i - 1) * 0.5;
        const k = spawnKept(sim, type, x + Math.cos(a) * 14, y + Math.sin(a) * 14);
        return Object.assign(k, { mode: 'circle' as const, until: 0, group: 1, bold: 5 });
      });
      const ears = new Listener();
      for (let i = 0; i < 40 * TICK_RATE; i++) {
        // Stands there and looks the other way.
        Object.assign(p, { x, y, hp: 100, facing: Math.PI / 2, grace: 0 });
        sim.step(idleInput());
        const t = i / TICK_RATE;
        ears.step(sim, t);
        if (!sim.events.some((e) => e.type === 'playerHurt')) continue;
        const by = sim.events.find((e) => e.type === 'keptStrike' && e.hit) as { id: number } | undefined;
        const own = ears.cues.filter((c) => c.id === by!.id);
        blows++;
        expect(own.some((c) => c.sound === 'keptWindup' && !c.dull && t - c.t >= 0.45 && t - c.t < 1.2), `the arm of ${by!.id} at ${t}`).toBe(true);
        const came = own.find((c) => c.sound === 'snap');
        expect(came, `${by!.id} came unheard, seed ${seed}`).toBeDefined();
        first.push(t - came!.t);
      }
      expect(kept.length).toBe(3);
    }
    console.log(`${blows} blows; the soonest ${Math.min(...first).toFixed(1)} s after that one came out of the fog`);
    expect(blows).toBeGreaterThan(20);
    expect(Math.min(...first)).toBeGreaterThan(2);
  });
});

describe('what the player gains by fog', () => {
  it('is that deer and hares notice steps from less far, and a boar as ever', () => {
    const reach = (what: Weather, kind: 'deer' | 'hare' | 'boar', noise: number) => {
      const sim = field(what);
      sim.state.player.noise = noise;
      for (let d = 14; d > 0; d -= 0.1) {
        const at = north(sim, d);
        const an = { ...spawnAnimal(sim, kind, at.x, at.y), facing: Math.PI / 2 };
        if (notices(sim, an)) return d;
      }
      return 0;
    };
    const { walk, run } = PLAYER.noise;
    for (const kind of ['deer', 'hare'] as const) {
      const { still, walk: far } = ANIMALS[kind].wary;
      expect(reach('clear', kind, walk)).toBeCloseTo(far, 0);
      expect(reach('fog', kind, walk)).toBeCloseTo(still + (far - still) * (1 - FOG.dulls), 0);
      expect(reach('fog', kind, run)).toBeLessThan(reach('clear', kind, run) - 1);
      expect(reach('fog', kind, 0)).toBe(reach('clear', kind, 0));
    }
    expect(reach('fog', 'boar', walk)).toBe(reach('clear', 'boar', walk));
  });
});
