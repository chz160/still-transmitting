import { describe, expect, it } from 'vitest';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { TIME } from '../../src/data/light.ts';
import { REGION_IDS } from '../../src/data/regions.ts';
import { DODGE, KEPT_AI, PLAYER } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add } from '../../src/sim/pack.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { flee, windUp } from '../../src/sim/systems/keptBrain.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { fits, isCovered, offRing } from '../../src/sim/systems/keptMove.ts';
import { sees } from '../../src/sim/systems/light.ts';
import type { Input, Kept } from '../../src/sim/types.ts';
import { bare, FIELD, standAt } from '../helpers/build.ts';
import { bout } from '../helpers/fighter.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';

/** What the owner asked for after the first playtests (#67): Kept that watch longer by day, a blow that has to be dodged, and hurt ones that can be caught. */

const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
/** The stick held from one place toward another, by so much. */
const toward = (a: { x: number; y: number }, b: { x: number; y: number }, tilt = 1) => ({ x: ((b.x - a.x) / (gap(a, b) || 1)) * tilt, y: ((b.y - a.y) / (gap(a, b) || 1)) * tilt });
/** The four ways that the player can turn the picture. */
const VIEWS = [0, 1, 2, 3].map((n) => Math.PI / 4 + (n * Math.PI) / 2);

/** An empty field, with one Kept so far from the player. */
function field(type: KeptType, d: number, ang = 0, more: Partial<Kept> = {}): { sim: Sim; k: Kept } {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  standAt(sim, FIELD.x, FIELD.y);
  const k = Object.assign(spawnKept(sim, type, FIELD.x + Math.cos(ang) * d, FIELD.y + Math.sin(ang) * d), { bold: 20, facing: ang + Math.PI }, more);
  return { sim, k };
}

/** Somebody who takes no notice, at an open place in a region of the island, and one Watcher that has found them. Asks for no luck: every seed counts. */
function lookedAt(region: number, seed: number, time: number, view: number) {
  const sim = newGame({ seed, area: 'island', peaceful: true });
  const { area: a, state } = sim;
  const p = state.player;
  const r = Rng.seeded(seed * 7 + region);
  state.animals.length = 0;
  state.visits = { lull: 0 };
  state.tick = (time - TIME.start) * 30;
  for (;;) {
    const at = { x: Math.floor(r.range(3, a.w - 3)) + 0.5, y: Math.floor(r.range(3, a.h - 3)) + 0.5 };
    if (a.region[Math.floor(at.y) * a.w + Math.floor(at.x)] !== region || !sim.paths.open(a, Math.floor(at.x), Math.floor(at.y))) continue;
    const ang = r.range(0, Math.PI * 2);
    const from = { x: at.x + Math.cos(ang) * 11, y: at.y + Math.sin(ang) * 11 };
    if (!fits(sim, a, from, KEPT.watcher.radius)) continue;
    Object.assign(p, { x: at.x, y: at.y, prevX: at.x, prevY: at.y, facing: r.range(0, 6) });
    if (sim.paths.find(a, from, p)) {
      spawnKept(sim, 'watcher', from.x, from.y);
      break;
    }
  }
  const k = state.kept[0]!;
  const post: number[] = [];
  let watched = 0;
  let shown = 0;
  const seconds = until(sim, 90, () => {
    if (k.mode !== 'watch' && k.mode !== 'retreat') return true;
    watched++;
    // The narrowest phone, 740x360: its picture ends 10.8 m to the side, and upright figures fit to about 7 m up and down.
    const [right, up] = [(k.x - p.x) * Math.cos(view) - (k.y - p.y) * Math.sin(view), (k.x - p.x) * Math.sin(view) + (k.y - p.y) * Math.cos(view)];
    if (sees(sim, k) && Math.abs(right) < 10.6 && Math.abs(up) < 7.1) shown++;
    if (offRing(p, k, view) <= KEPT_AI.watchSlack) post.push(gap(k, p));
    return false;
  }, () => ({ view }));
  return { seconds, far: post.reduce((x, y) => x + y, 0) / post.length, shown: shown / watched };
}

const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;

describe('a Watcher that has found somebody', () => {
  // Before #67 it took 21 s by day as by night, from 7.8 m, and was in the picture for 85% of that.
  it('takes its time by day, far out in the picture, and is no slower at night than it ever was', () => {
    const at = (time: number) => REGION_IDS.flatMap((_, region) => Array.from({ length: 8 }, (_u, seed) => lookedAt(region, seed, time, VIEWS[seed % 4]!)));
    const [day, night] = [at(160), at(350)];
    expect(Math.min(...day.map((o) => o.seconds))).toBeGreaterThan(20);
    expect(mean(day.map((o) => o.seconds))).toBeGreaterThan(35);
    expect(mean(day.map((o) => o.far))).toBeGreaterThan(8.3);
    expect(mean(day.map((o) => o.shown))).toBeGreaterThan(0.75);
    expect(Math.min(...night.map((o) => o.seconds))).toBeGreaterThan(10);
    expect(mean(night.map((o) => o.seconds))).toBeLessThan(24);
  });

  it('goes round somebody who stays where they are, and does not run into its own shyness on the way', () => {
    let backed = 0;
    for (let seed = 0; seed < 240; seed++) {
      const sim = newGame({ seed });
      const p = sim.state.player;
      const k = sim.state.kept[0]!;
      const r = Rng.seeded(seed);
      do Object.assign(p, { x: Math.floor(r.range(8, 48)) + 0.5, y: Math.floor(r.range(8, 48)) + 0.5 });
      while (!fits(sim, sim.area, p, PLAYER.radius) || gap(k, p) < KEPT_AI.watchMin || !sim.paths.find(sim.area, k, p));
      let was = k.mode;
      until(sim, 120, () => {
        if (sim.state.tick % 90 === 0) p.facing = r.range(-Math.PI, Math.PI);
        if (k.mode === 'retreat' && was !== 'retreat') backed++;
        was = k.mode;
        return was === 'circle' || was === 'flee';
      }, () => ({ view: VIEWS[seed % 4]! }));
      expect(k.mode, `seed ${seed}`).toBe('circle');
    }
    console.log(`backed off ${backed} times from 240 who did not move`);
    expect(backed).toBeLessThan(5);
  });

  it('takes no more time than before once the Kept have come for more than a look', () => {
    const waits = (stage: 'watch' | 'scout' | 'probe') => mean(Array.from({ length: 12 }, (_, seed) => {
      const sim = newGame({ seed, peaceful: true });
      sim.state.attention.stage = stage;
      sim.state.attention.turned = 99;
      const k = spawnKept(sim, 'watcher', sim.state.player.x, sim.state.player.y - 8);
      return until(sim, 90, () => (sim.state.attention.stage = stage, k.mode === 'circle'));
    }));
    const [watch, scout, probe] = [waits('watch'), waits('scout'), waits('probe')];
    // Stared at all the while, somebody who has nothing else to do waits for 19 to 35 s.
    expect(watch).toBeGreaterThan(scout * 1.6);
    expect(scout).toBeLessThan(KEPT_AI.boldAfter[1] / KEPT_AI.boldWatched);
    expect(probe).toBeCloseTo(scout, 0);
  });

  it('goes wide only for a wide picture, by day', () => {
    const p = { x: 0, y: 0 };
    // Ten metres to the right in the picture as it is at first, and as many up in it once it has been turned by a quarter.
    const right = { x: Math.cos(VIEWS[0]!) * 9.5, y: -Math.sin(VIEWS[0]!) * 9.5 };
    expect(offRing(p, right, VIEWS[0]!)).toBe(0);
    expect(offRing(p, right, VIEWS[1]!)).toBeGreaterThan(2);
    expect(offRing(p, right)).toBeGreaterThan(2);
    expect(KEPT_AI.watchSide).toBeLessThan(10);
  });
});

describe('the controls over the picture', () => {
  /** On an open field, a Watcher so far to the right and up in the picture, and a player who stares at it. */
  const posted = (right: number, up: number, view: number) => {
    const at = { x: right * Math.cos(view) - up * Math.sin(view), y: -right * Math.sin(view) - up * Math.cos(view) };
    const { sim, k } = field('watcher', Math.hypot(right, up), Math.atan2(at.y, at.x), { bold: 0, until: 99 });
    const p = sim.state.player;
    const stare = () => {
      p.facing = Math.atan2(k.y - p.y, k.x - p.x);
      return { view };
    };
    return { sim, k, stare };
  };
  const spots = VIEWS.flatMap((view) => [-1, 1].map((side) => [view, side] as const));

  it.each([['the stick or the action button', 8, -3], ['the bars or the pause button', 7, 5]])('do not hide one that watches for long: from under %s it steps out, also while it is stared at', (_name, right, up) => {
    for (const [view, side] of spots) {
      const { sim, k, stare } = posted(right * side, up, view);
      const p = sim.state.player;
      expect(isCovered(sim.area, p, k, view)).toBe(true);
      expect(until(sim, 30, () => !isCovered(sim.area, p, k, view) && gap(k, { x: k.prevX, y: k.prevY }) < 0.001, stare), `${view}, ${side}`).toBeGreaterThan(0);
      expect(k.mode).toBe('watch');
      expect(offRing(p, k, view)).toBeLessThanOrEqual(KEPT_AI.watchSlack);
    }
  });

  it('and one that is in plain view holds still while it is stared at, as ever', () => {
    let n = 0;
    for (const view of VIEWS) for (const [right, up] of [[8.5, 3], [7.5, 2.5], [3.8, 5.9], [-3.8, 5.9], [-3, -6.4], [3, -6.4]] as const) {
      const { sim, k, stare } = posted(right, up, view);
      const from = { x: k.x, y: k.y };
      // A slope may lift it up the picture, behind something.
      if (isCovered(sim.area, sim.state.player, k, view)) continue;
      n++;
      run(sim, 8, stare);
      expect(gap(k, from), `${view}, ${right}, ${up}`).toBeLessThan(0.1);
    }
    expect(n).toBeGreaterThan(15);
  });
});

/** The Breaker begins its sweep so far away. `play` is asked in every tick, with the time since then. Returns the health lost. */
function swept(d: number, ang: number, play: (t: number, p: { x: number; y: number }, k: Kept) => Partial<Input>): number {
  const { sim, k } = field('breaker', d, ang, { mode: 'sweep', until: 0 });
  const p = sim.state.player;
  let done = false;
  for (let i = 0; i < 60 && !done; i++) {
    run(sim, 1 / 30, play(i / 30, p, k));
    done = sim.events.some((e) => e.type === 'keptStrike');
  }
  expect(done).toBe(true);
  return 100 - p.hp;
}
const STARTS = [1.2, 1.6, 2.1].flatMap((d) => [0, 1.3, 2.6, 3.9, 5.2].map((ang) => [d, ang] as const));
/** Ways to go, as turns away from straight back. */
const WAYS = { back: 0, 'slantwise back': 0.8, left: Math.PI / 2, right: -Math.PI / 2, 'past it': 2.2 };
const away = (p: { x: number; y: number }, k: Kept, turn: number, tilt: number) => {
  const ang = Math.atan2(p.y - k.y, p.x - k.x) + turn;
  return { x: Math.cos(ang) * tilt, y: Math.sin(ang) * tilt };
};

describe('the sweep of a Breaker', () => {
  it.each(Object.entries(WAYS))('is not avoided by stepping %s, at a walk or a run, from any distance', (_name, turn) => {
    for (const [d, ang] of STARTS) for (const tilt of [0.8, 1]) for (const react of [0.25, 0.4, 0.6]) {
      expect(swept(d, ang, (t, p, k) => (t >= react ? { move: away(p, k, turn, tilt) } : {})), `${d} m, ${tilt}, after ${react} s`).toBe(KEPT.breaker.damage);
    }
  });

  it('is avoided by a dodge, whenever and wherever to', () => {
    const { windup } = KEPT.breaker.sweep!;
    for (const [d, ang] of STARTS) for (const turn of [null, ...Object.values(WAYS)]) for (let at = 5; at < windup * 30 - 1; at += 3) {
      const lost = swept(d, ang, (t, p, k) => (Math.round(t * 30) === at ? { dodge: true, ...(turn !== null && { move: away(p, k, turn, 1) }) } : {}));
      expect(lost, `${d} m, dodge ${turn} at ${(at / 30).toFixed(2)} s`).toBe(0);
    }
  });

  it('gives as much time as any other blow, more reward, and is not for one who cannot dodge', () => {
    const { sweep, recover } = KEPT.breaker;
    expect(sweep!.windup).toBeGreaterThanOrEqual(0.45 + DODGE.cooldown - sweep!.ready);
    expect(sweep!.recover).toBeGreaterThan(recover);
    // An early roll is out of its reach by distance, not by luck.
    expect(sweep!.reach + PLAYER.radius).toBeLessThan(DODGE.distance);
    const kinds = (more: Partial<Sim['state']['player']>, foe: Partial<Kept> = {}) => {
      const seen = { sweep: 0, strike: 0 };
      const { sim, k } = field('breaker', 2);
      for (let i = 0; i < 200; i++) {
        Object.assign(sim.state.player, more);
        Object.assign(k, foe);
        sim.state.blowAt = -99;
        expect(windUp(sim, k)).toBe(true);
        seen[k.mode as 'sweep' | 'strike']++;
      }
      return seen;
    };
    const { sweep: n, strike } = kinds({});
    expect(n).toBeGreaterThan(50);
    expect(strike).toBeGreaterThan(50);
    expect(kinds({ stamina: 0 }).sweep).toBe(0);
    expect(kinds({ dodgeCd: 0.6 }).sweep).toBe(0);
    expect(kinds({}, { hp: 20 }).sweep).toBe(0);
  });

  it('comes in real fights with a Breaker, is announced, and from nobody else', () => {
    const { sim } = field('watcher', 2);
    for (let i = 0; i < 50; i++) {
      sim.state.blowAt = -99;
      windUp(sim, sim.state.kept[0]!);
      expect(sim.state.kept[0]!.mode).toBe('strike');
    }
    let sweeps = 0;
    for (let seed = 0; seed < 6; seed++) {
      bout(seed, ['breaker', 'watcher'], () => ({}), { each: (s) => {
        s.state.player.hp = 100;
        for (const e of s.events) if (e.type === 'keptWindup' && e.sweep) {
          sweeps++;
          expect(e.seconds).toBe(KEPT.breaker.sweep!.windup);
          expect(s.state.kept.find((k) => k.id === e.id)!.type).toBe('breaker');
        }
      }, max: 40 });
    }
    expect(sweeps).toBeGreaterThan(5);
  });

  it('leaves the blow of a Watcher as it was: a step aside is enough', () => {
    for (const side of [1, -1]) for (const ang of [0, 1.3, 2.6, 3.9, 5.2]) {
      const { sim, k } = field('watcher', 1.6, ang, { mode: 'strike' });
      const p = sim.state.player;
      until(sim, 2, (s) => s.events.some((e) => e.type === 'keptStrike'), () => (k.t > 0.25 ? { move: away(p, k, (side * Math.PI) / 2, 0.8) } : {}));
      expect(p.hp).toBe(100);
    }
  });
});

/** One that breaks off at a place on the island where the player has just hit it, and a player who sets off after so many seconds, or never. */
function chase(type: KeptType, seed: number, wait: number, { tilt = 1, stamina = 100 } = {}): 'caught' | 'lost' | 'gone' {
  const sim = newGame({ seed, area: 'island', peaceful: true });
  const { area: a, state } = sim;
  const p = state.player;
  const r = Rng.seeded(seed + 40);
  state.animals.length = 0;
  state.visits = { lull: 0 };
  state.tick = 60 * 30;
  for (;;) {
    const at = { x: Math.floor(r.range(3, a.w - 3)) + 0.5, y: Math.floor(r.range(3, a.h - 3)) + 0.5 };
    const ang = r.range(0, Math.PI * 2);
    const from = { x: at.x + Math.cos(ang) * 3, y: at.y + Math.sin(ang) * 3 };
    if (!sim.paths.open(a, Math.floor(at.x), Math.floor(at.y)) || !fits(sim, a, from, KEPT[type].radius) || (sim.paths.find(a, at, from)?.length ?? 99) > 5) continue;
    Object.assign(p, { x: at.x, y: at.y, prevX: at.x, prevY: at.y, stamina });
    spawnKept(sim, type, from.x, from.y);
    break;
  }
  const k = Object.assign(state.kept[0]!, { hp: KEPT[type].hp * 0.2, bold: 20 });
  flee(sim, k);
  let lost = false;
  for (let i = 0; i < 40 * 30; i++) {
    if (!state.kept.includes(k)) return 'gone';
    if (gap(p, k) > 8 && !sees(sim, k)) lost = true;
    if (i >= wait * 30 && gap(p, k) < 2) return lost ? 'lost' : 'caught';
    if (!stamina) p.stamina = 0;
    const way = i >= wait * 30 ? sim.paths.find(a, p, k, { near: 1 }) : null;
    run(sim, 1 / 30, i >= wait * 30 ? { move: toward(p, way && way.length > 2 ? way[1]! : k, tilt) } : {});
  }
  return 'lost';
}

describe('one that is hurt', () => {
  const times = 20;
  const tally = (type: KeptType, wait: number, how = {}) => {
    const all = Array.from({ length: times }, (_, seed) => chase(type, seed, wait, how));
    return { caught: all.filter((o) => o === 'caught').length, gone: all.filter((o) => o === 'gone').length };
  };

  it.each<KeptType>(['watcher', 'caller', 'breaker'])('a %s is caught by a player who goes after it at once, before it is out of sight, and gets away from one who does not', (type) => {
    expect(tally(type, 0).caught).toBeGreaterThanOrEqual(times - 1);
    // Out of breath they walk, and that is enough. Before #67 a Watcher got away from those.
    expect(tally(type, 0, { tilt: 0.8, stamina: 0 }).caught).toBeGreaterThanOrEqual(times - 2);
    expect(tally(type, 99).gone).toBe(times);
  });

  it('is clearly slower than one that leaves unhurt, which is as fast as it was', () => {
    for (const type of ['watcher', 'caller', 'breaker', 'hollow'] as const) {
      const pace = (hp: number) => {
        const { sim, k } = field(type, 3, 0, { hp });
        flee(sim, k);
        let top = 0;
        run(sim, 2, () => ((top = Math.max(top, gap(k, { x: k.prevX, y: k.prevY }) * 30)), {}));
        return top;
      };
      const { hp, speed } = KEPT[type];
      expect(pace(hp)).toBeCloseTo(speed * KEPT_AI.fleeSpeed, 1);
      expect(pace(hp * 0.2)).toBeCloseTo(speed * KEPT_AI.fleeSpeed * KEPT_AI.limp, 1);
      expect(pace(hp * 0.2)).toBeLessThan(PLAYER.walkSpeed * 0.85);
    }
  });
});

describe('a blow', () => {
  /** Two Watchers in front of the player, who has an axe. The second lies there and is still alive. */
  function pair() {
    const { sim, k } = field('watcher', 1.3, 0.35, { mode: 'recover', until: 9 });
    const other = Object.assign(spawnKept(sim, 'watcher', FIELD.x + 1.1, FIELD.y - 0.5), { mode: 'down', hp: 0, t: 1 });
    bind(sim, [k, other], false);
    add(sim.state.player.pack, 14, 'stoneAxe', 1);
    sim.state.player.weapon = 'stoneAxe';
    return { sim, k, other, p: sim.state.player };
  }

  it('that was begun at one who stands does not finish off one who lies beside them, though the thumb lets go and comes down again', () => {
    for (const held of [[1, 1, 1, 1, 1, 1, 1], [1, 0, 0, 0, 0, 0, 0], [1, 0, 1, 1, 1, 1, 1], [1, 1, 0, 1, 0, 1, 0]]) {
      const { sim, k, other, p } = pair();
      let i = 0;
      until(sim, 1, () => k.hp < 45, () => {
        // It hops out of reach at once.
        if (i === 1) Object.assign(k, { x: k.x + 3, prevX: k.x + 3 });
        return { action: held[i++] === 1 };
      });
      expect(p.aim).not.toBeNull();
      expect(other.dead).toBe(false);
    }
  });

  it('that was begun at one who stood does not finish them off when they go down under it', () => {
    const { sim, k, other } = pair();
    sim.state.kept.splice(sim.state.kept.indexOf(other), 1);
    run(sim, 2 / 30, { action: true });
    expect(sim.state.player.act?.kind).toBe('attack');
    Object.assign(k, { mode: 'down', t: 0, hp: 0, dead: false });
    run(sim, 0.5, { action: false });
    expect(k.dead).toBe(false);
  });

  it('that was begun at one who is down still finishes them', () => {
    const { sim, k, other } = pair();
    sim.state.kept.splice(sim.state.kept.indexOf(k), 1);
    run(sim, 0.8, { action: true });
    expect(other.dead).toBe(true);
  });

  // Before #67, 14 of 1,855 did (found in the review of #70).
  it('finishes nobody in wild fights but those that it was begun for', () => {
    let finishes = 0;
    for (let seed = 0; seed < 60; seed++) {
      const sim = newGame({ seed, peaceful: true });
      const p = sim.state.player;
      add(p.pack, 14, 'stoneAxe', 1);
      p.weapon = 'stoneAxe';
      const r = Rng.seeded(seed);
      const input = scriptedInputs(seed);
      let begun: { id: number; down: boolean } | null = null;
      for (let i = 0; i < 40 * 30; i++) {
        if (i % 60 === 0 && sim.state.kept.length < 7) {
          const foes = [0, 1, 2].map(() => spawnKept(sim, 'watcher', p.x + r.range(-2.5, 2.5), p.y + r.range(-2.5, 2.5)));
          for (const [n, k] of foes.entries()) Object.assign(k, n ? { mode: 'down', hp: 0 } : { mode: 'circle', until: 1, bold: 99 });
        }
        Object.assign(p, { hp: 100, stamina: 100 });
        const had = p.act;
        const lying = new Set(sim.state.kept.filter((k) => k.mode === 'down' && !k.dead).map((k) => k.id));
        run(sim, 1 / 30, { ...input(), action: r.chance(0.7) });
        if (p.act?.kind === 'attack' && p.act !== had && p.act.t === 0) begun = p.aim && { id: p.aim.id, down: lying.has(p.aim.id) };
        for (const e of sim.events) {
          if (e.type !== 'keptHit' || !e.dead || !lying.has(e.id)) continue;
          finishes++;
          expect(begun, `seed ${seed}, tick ${i}`).toEqual({ id: e.id, down: true });
        }
      }
    }
    expect(finishes).toBeGreaterThan(300);
  });
});
