import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/bot/bot.ts';
import { wrongWith } from '../../src/bot/check.ts';
import { KEPT } from '../../src/data/enemies.ts';
import { CLUE_IDS } from '../../src/data/clues.ts';
import { ITEMS } from '../../src/data/items.ts';
import { BLOWS, RELAY, WARDEN, type Blow, type Stage } from '../../src/data/warden.ts';
import { hashState } from '../../src/sim/save.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { incoming } from '../../src/sim/systems/foes.ts';
import { hurtKept, spawnKept } from '../../src/sim/systems/kept.ts';
import { fits } from '../../src/sim/systems/keptMove.ts';
import { relayRuns } from '../../src/sim/systems/light.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { canStart, depthIn, inChamber, isOpenWarden, isUp } from '../../src/sim/systems/warden.ts';
import { idleInput, type SimEvent } from '../../src/sim/types.ts';
import { standAt } from '../helpers/build.ts';
import { untilCell } from '../helpers/captive.ts';
import { before, outing } from '../helpers/caver.ts';
import { him, inTheRoom, KITS, ROOM } from '../helpers/chamber.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';
import { die, next, put, reload } from '../helpers/ruins.ts';

const { warden: W, vale: V, relays } = ROOM;
const HP = KEPT.warden.hp;
const start = (stage: Stage) => HP * WARDEN.from[Math.max(0, stage - 1)]!;

/** Up and about in a phase, with the player where they are. */
function woken(o: Parameters<typeof inTheRoom>[0] = {}): Sim {
  const sim = inTheRoom({ at: [0.5, 3.2], ...o });
  expect(until(sim, 5, (s) => him(s).mode === 'stalk')).toBeGreaterThan(0);
  return sim;
}
/** All that happens while something is done. */
function during(sim: Sim, seconds: number, input: (sim: Sim) => object = () => ({})): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < seconds * 30; i++) {
    sim.step({ ...idleInput(), ...input(sim) });
    all.push(...sim.events);
  }
  return all;
}
/** Lets him begin with a blow at the player, wherever they stand. */
function raise(sim: Sim, blow: Blow, facing: number): void {
  const p = sim.state.player;
  Object.assign(him(sim), { mode: blow === 'rush' ? 'brace' : blow, t: 0, until: 9, facing, heard: { x: p.x, y: p.y }, feint: false });
}
/** Strikes him while he is open, until a phase is over. */
function beat(sim: Sim): void {
  const { stage } = sim.state.finale;
  for (let i = 0; i < 60 && sim.state.finale.stage === stage; i++) {
    Object.assign(him(sim), { mode: 'recover', t: 0, until: 9 });
    hurtKept(sim, him(sim), 30, 0, 1);
  }
}

describe('before the fight', () => {
  it('he hangs on the root until somebody comes near or strikes him, and wakes for nobody at the door', () => {
    const sim = inTheRoom({ met: ['vale'] });
    run(sim, 20);
    expect(him(sim)).toMatchObject({ mode: 'rooted', ...W, hp: HP });
    expect(sim.state.finale.stage).toBe(0);
    expect(sim.state.player.hp).toBe(100);
    standAt(sim, W.x, W.y + WARDEN.wakes - 0.1);
    sim.step(idleInput());
    expect([him(sim).mode, sim.state.finale.stage]).toEqual(['wake', 1]);
    // Out there his blows and hers reach nobody.
    const other = inTheRoom({ met: ['vale'], kit: 'bow' });
    hurtKept(other, him((other.step(idleInput()), other)), 26, 0, 1);
    expect([him(other).mode, him(other).hp]).toEqual(['wake', HP]);
  });

  it('only stands where the root is not, and goes back to it with a mode that is not his', () => {
    const out = newGame({ seed: 1, area: 'test' });
    const { x, y } = out.state.player;
    const k = spawnKept(out, 'warden', x + 3, y);
    for (const mode of ['watch', 'stalk', 'swing', 'rush'] as const) {
      Object.assign(k, { mode, t: 0 });
      run(out, 2);
      hurtKept(out, k, 30, 0, 1);
      expect([k.x, k.hp, out.state.player.hp, out.state.finale.stage], mode).toEqual([x + 3, HP, 100, 0]);
    }
    const sim = inTheRoom({ met: ['vale'] });
    sim.step(idleInput());
    him(sim).mode = 'watch';
    sim.step(idleInput());
    expect(him(sim).mode).toBe('rooted');
  });

  it('each of the two is met once in a game, and neither a lost fight, nor another survivor, nor a loaded copy shows it again', () => {
    let sim = inTheRoom({ met: [], at: [V.x - W.x + 4, V.y - W.y + 1] });
    const seen = (e: SimEvent[]) => e.flatMap((o) => (o.type === 'met' ? [o.who] : []));
    expect(seen(during(sim, 1))).toEqual(['vale']);
    standAt(sim, W.x, W.y + 3);
    const first = during(sim, 1);
    expect(seen(first)).toEqual(['warden']);
    const met = first.find((e) => e.type === 'met')!;
    expect(met).toMatchObject({ x: W.x, y: W.y });
    sim = reload(sim);
    standAt(sim, W.x, W.y + 3);
    expect(seen(during(sim, 3))).toEqual([]);
    defeat(sim, 'kept');
    untilCell(sim);
    put(sim, 'choir', { x: W.x, y: W.y + 3 });
    expect(seen(during(sim, 4))).toEqual([]);
    die(sim);
    next(sim);
    put(sim, 'choir', { x: V.x + 3, y: V.y });
    expect(seen(during(sim, 2))).toEqual([]);
    put(sim, 'choir', { x: W.x, y: W.y + 3 });
    expect(seen(during(sim, 2))).toEqual([]);
    expect(isUp(him(sim))).toBe(true);
  });

  it('nothing can hit in the first second after either entrance, whatever the player does then', () => {
    for (const [at, who] of [[[V.x - W.x + 4, V.y - W.y], 'vale'], [[0.4, 2.2], 'warden']] as const) for (const action of [false, true]) {
      const sim = inTheRoom({ met: who === 'vale' ? [] : ['vale'], at });
      expect(until(sim, 1, (s) => s.events.some((e) => e.type === 'met' && e.who === who))).toBeGreaterThanOrEqual(0);
      const after = during(sim, 1.5, () => ({ action }));
      expect(after.filter((e) => e.type === 'wardenWindup' || e.type === 'playerHurt')).toEqual([]);
      expect(sim.state.player.hp).toBe(100);
    }
  });
});

describe('Vale', () => {
  const beside = (sim: Sim) => standAt(sim, V.x + 1.4, V.y, Math.PI);
  /** What she says to one press, which begins with the thumb up. */
  const talks = (sim: Sim) => during(sim, 0.2).concat(during(sim, 0.3, () => ({ action: true }))).flatMap((e) => (e.type === 'talk' ? [e.talk] : []));

  it('answers at the large button, also to somebody with a bow, and can be heard again', () => {
    for (const kit of ['spear', 'bow', 'fists'] as const) {
      const sim = inTheRoom({ kit });
      beside(sim);
      sim.step(idleInput());
      expect(pickTarget(sim)?.verb, kit).toBe('talk');
      expect(talks(sim)).toEqual(['stranger']);
      expect(talks(sim)).toEqual(['stranger']);
    }
  });

  it('says something else to somebody with ten notes, and not with nine', () => {
    for (const [n, talk] of [[9, 'stranger'], [10, 'known']] as const) {
      const sim = inTheRoom();
      sim.state.known.clues = CLUE_IDS.slice(0, n);
      beside(sim);
      expect(talks(sim)).toEqual([talk]);
    }
  });

  it('knows of a lost fight, and has something to say once he sits', () => {
    const sim = inTheRoom({ stage: 2 });
    beside(sim);
    expect([talks(sim), talks(sim), talks(sim)].flat()).toEqual(['stranger', 'again', 'stranger']);
    sim.state.finale.stage = 4;
    sim.state.kept = [];
    expect(talks(sim)).toEqual(['after']);
    sim.state.known.clues = CLUE_IDS.slice(0, 10);
    expect(talks(sim)).toEqual(['afterKnown']);
    // And whoever asks once more hears of the two ends.
    expect([talks(sim), talks(sim)].flat()).toEqual(['ends', 'ends']);
  });

  it('cannot be hurt, and does not talk while he is up', () => {
    const sim = woken();
    beside(sim);
    sim.step(idleInput());
    expect(pickTarget(sim)?.verb).not.toBe('talk');
    expect(sim.state.kept.map((k) => k.type)).toEqual(['warden']);
  });
});

describe('his blows', () => {
  it('are each told at least 0.45 s before, and are the same number in the event, in the data and in the fight', () => {
    for (const o of Object.values(BLOWS)) expect(o.windup).toBeGreaterThanOrEqual(0.45);
    const all: Record<string, number[]> = {};
    for (const stage of [1, 2] as const) {
      const sim = woken({ stage, seed: 3 });
      let at = 0;
      for (let i = 0; i < 90 * 30; i++) {
        sim.state.player.hp = 100;
        sim.step({ ...idleInput(), move: { x: Math.cos(i / 40) * 0.9, y: Math.sin(i / 40) * 0.9 } });
        for (const e of sim.events) {
          if (e.type === 'wardenWindup') at = sim.state.tick;
          if (e.type === 'wardenStrike') (all[e.blow] ??= []).push((sim.state.tick - at) / 30);
        }
      }
    }
    for (const blow of Object.keys(BLOWS) as Blow[]) {
      expect(all[blow]?.length, blow).toBeGreaterThan(0);
      expect(Math.min(...all[blow]!), blow).toBeGreaterThanOrEqual(BLOWS[blow].windup - 0.05);
    }
  });

  it.each(['swing', 'slam', 'burst'] as const)('%s: hits whoever stands in the mark when it lands, and nobody else', (blow) => {
    const seen = new Set<boolean>();
    for (let a = 0; a < 12; a++) for (const d of [1.2, 2.6, 3.3, 3.8, 4.1, 5]) {
      const sim = woken({ stage: 1 });
      Object.assign(him(sim), { ...W, facing: 0 });
      raise(sim, blow, 0);
      him(sim).t = BLOWS[blow].windup - 0.1;
      // The burst comes up where they were.
      if (blow === 'burst') him(sim).heard = { x: W.x + 3, y: W.y };
      standAt(sim, W.x + Math.cos((a / 6) * Math.PI) * d, W.y + Math.sin((a / 6) * Math.PI) * d);
      const inside = depthIn(sim, him(sim), sim.state.player) > 0;
      // The dodge button is lit for the same.
      expect(incoming(sim) !== null).toBe(inside);
      const strike = during(sim, 0.3).find((e) => e.type === 'wardenStrike');
      expect(strike).toMatchObject({ blow, hit: inside });
      expect(sim.state.player.hp < 100).toBe(inside);
      expect(him(sim).mode).toBe(inside ? 'stalk' : 'recover');
      seen.add(inside);
    }
    expect(seen.size).toBe(2);
  });

  it('a run goes in a straight line, hits only whoever is in its lane, and one into a relay leaves him lying in the wires', () => {
    for (const [aside, hit] of [[0, true], [1, true], [2, false]] as const) {
      const sim = woken({ stage: 2 });
      const r = relays[1]!;
      Object.assign(him(sim), { x: r.x - 4, y: r.y, facing: 0 });
      raise(sim, 'rush', 0);
      him(sim).t = BLOWS.rush.windup - 0.1;
      standAt(sim, r.x - 2.6, r.y + aside);
      expect(depthIn(sim, him(sim), sim.state.player) > 0).toBe(hit);
      const all = during(sim, 1.2);
      expect(all.some((e) => e.type === 'playerHurt'), String(aside)).toBe(hit);
      if (hit) continue;
      expect(all.find((e) => e.type === 'wardenCrash')).toMatchObject({ relay: 1 });
      expect([him(sim).mode, him(sim).until]).toEqual(['stagger', RELAY.crash]);
      expect(isOpenWarden(sim, him(sim))).toBe(true);
    }
  });

  it('are not led astray by somebody who walks against him: he stands, and they are held up', () => {
    for (const mode of ['wake', 'swing', 'slam', 'recover'] as const) for (const [x, y] of [[0, 1], [-1, 0], [0.7, -0.7]] as const) {
      const sim = woken({ stage: 2 });
      const at = { x: W.x + 3, y: W.y + 1 };
      Object.assign(him(sim), { ...at, vx: 0, vy: 0, mode, t: 0, until: 1.4 });
      standAt(sim, at.x + x * 2, at.y + y * 2);
      run(sim, 0.8, () => ({ move: walkTo(sim, him(sim)) }));
      expect(him(sim), mode).toMatchObject(at);
      expect(Math.hypot(sim.state.player.x - at.x, sim.state.player.y - at.y), mode).toBeGreaterThan(0.6);
    }
  });

  it('can each be got out of with one dodge at the button that lights up', () => {
    for (const blow of ['swing', 'slam', 'burst', 'rush'] as const) for (const at of [[0, 2], [1.6, 2], [-2, 0.4]] as const) {
      const sim = woken({ stage: 2 });
      Object.assign(him(sim), { x: W.x - 4, y: W.y - 1 });
      standAt(sim, W.x - 4 + at[0], W.y - 1 + at[1]);
      raise(sim, blow, Math.atan2(at[1], at[0]));
      // Seen after a third of a second and a bit.
      let rolled = false;
      const all = during(sim, BLOWS[blow].windup + 1.2, (s) => {
        if (rolled || him(s).t < 0.4) return {};
        rolled = true;
        expect(incoming(s), blow).not.toBeNull();
        return { dodge: true };
      });
      const landed = all.findIndex((e) => e.type === 'wardenStrike');
      expect(all[landed], `${blow} ${at.join()}`).toMatchObject({ blow, hit: false });
    }
  });
});

describe('the three phases', () => {
  it('begin at 65 and 30 per cent of his health, one after the other, however hard he is hit', () => {
    const sim = woken({ met: ['vale'] });
    const turns: [number, number][] = [];
    for (let i = 0; i < 3; i++) {
      Object.assign(him(sim), { mode: 'recover', t: 0, until: 9 });
      hurtKept(sim, him(sim), 5000, 0, 1);
      turns.push([sim.state.finale.stage, him(sim).hp / HP]);
    }
    expect(turns).toEqual([[2, 0.65], [3, 0.3], [4, 0]]);
    expect(him(sim)).toMatchObject({ mode: 'down', dead: true });
    // He has sat down, and stays there.
    run(sim, 30);
    expect([him(sim).mode, sim.state.finale.stage, sim.state.player.hp]).toEqual(['down', 4, 100]);
    expect(pickTarget(sim)?.verb).not.toBe('attack');
    expect(wrongWith(sim, true)).toBeNull();
  });

  it('a hit counts while he is open and scratches bark otherwise, and none does anything before he is up', () => {
    const sim = woken();
    const by = (mode: string, damage = 20) => {
      const k = Object.assign(him(sim), { mode, t: 0, until: 9, hp: HP });
      hurtKept(sim, k, damage, 0, 1);
      return HP - k.hp;
    };
    expect(by('stalk')).toBeCloseTo(20 * WARDEN.hide);
    expect(by('recover')).toBeCloseTo(WARDEN.open.least + 20 * WARDEN.open.part);
    expect(by('stagger')).toBe(by('recover'));
    expect(by('wake')).toBe(0);
    // Whoever has nothing left but their fists gets there as well, and slower.
    expect(by('recover', ITEMS.club.tool!.damage)).toBeGreaterThan(by('recover', 6));
    expect(by('recover', 6)).toBeGreaterThan(1.5 * by('stalk', ITEMS.machete.tool!.damage));
  });

  it('in the first he does not come farther than the root lets him, and breaks the ground under whoever keeps away', () => {
    const sim = woken();
    const blows = new Set<Blow>();
    for (let i = 0; i < 40 * 30; i++) {
      sim.state.player.hp = 100;
      const way = Math.atan2(sim.state.player.y - W.y, sim.state.player.x - W.x) + 0.4;
      const to = { x: W.x + Math.cos(way) * 6 - sim.state.player.x, y: W.y + Math.sin(way) * 5 - sim.state.player.y };
      const d = Math.hypot(to.x, to.y) || 1;
      sim.step({ ...idleInput(), move: { x: to.x / d, y: to.y / d } });
      expect(Math.hypot(him(sim).x - W.x, him(sim).y - W.y)).toBeLessThan(WARDEN.tether + 1);
      for (const e of sim.events) if (e.type === 'wardenWindup') blows.add(e.blow);
    }
    expect(blows).toContain('burst');
    expect(blows).not.toContain('rush');
  });

  it('nobody gets past the first one by standing still and holding the button, whatever they hold', () => {
    for (const kit of Object.keys(KITS) as (keyof typeof KITS)[]) for (const seed of [1, 2, 3]) {
      const sim = inTheRoom({ seed, kit, at: [0, 2.6] });
      for (let i = 0; i < 300 * 30 && !sim.state.player.defeated; i++) sim.step({ ...idleInput(), action: i > 2 });
      expect(sim.state.player.defeated, kit).toBe(true);
      expect(sim.state.finale.stage, kit).toBeLessThanOrEqual(1);
    }
  });
});

describe('the dark', () => {
  const dark = (at: readonly [number, number] = [0.5, 3.2]) => {
    const sim = woken({ stage: 2 });
    beat(sim);
    standAt(sim, W.x + at[0], W.y + at[1]);
    expect(sim.state.finale.stage).toBe(3);
    return sim;
  };

  it('comes with four relays that fail one after the other', () => {
    const sim = dark();
    expect(relays.map((_, i) => relayRuns(sim, i))).toEqual([true, true, true, true]);
    const failed = during(sim, 2.5).flatMap((e) => (e.type === 'relay' ? [e.index] : []));
    expect(failed).toEqual([0, 1, 2, 3]);
    expect(relays.some((_, i) => relayRuns(sim, i))).toBe(false);
  });

  it('each of them is started again at the large button, gives light for a while, and is heard by him', () => {
    const sim = dark();
    run(sim, 3.5);
    Object.assign(him(sim), { x: W.x, y: W.y, mode: 'stalk', t: 0, until: 99, quiet: 9, heard: null });
    standAt(sim, relays[3]!.x - 1.2, relays[3]!.y, 0);
    sim.step(idleInput());
    expect(pickTarget(sim)).toMatchObject({ verb: 'start', index: 3 });
    const all = during(sim, RELAY.time + 0.2, () => ({ action: true }));
    expect(all.find((e) => e.type === 'relay')).toMatchObject({ index: 3, on: true });
    expect([relayRuns(sim, 3), relayRuns(sim, 0), canStart(sim, 3)]).toEqual([true, false, false]);
    expect(him(sim).quiet).toBeLessThan(1);
    expect(Math.hypot(him(sim).heard!.x - relays[3]!.x, him(sim).heard!.y - relays[3]!.y)).toBeLessThan(1.6);
    const off = during(sim, RELAY.runs + 1).find((e) => e.type === 'relay');
    expect(off).toMatchObject({ index: 3, on: false });
  });

  it('he strikes at what he hears: whoever stands still is lost to him, and whoever runs is not', () => {
    const blows = (move: number) => {
      const sim = dark([5, 4]);
      run(sim, 3.5);
      return during(sim, 12, (s) => {
        s.state.player.hp = 100;
        // Far enough off that he does not feel them.
        if (Math.hypot(him(s).x - s.state.player.x, him(s).y - s.state.player.y) < 2.5) standAt(s, him(s).x > W.x ? W.x - 7 : W.x + 7, W.y + 4);
        const i = s.state.tick / 30;
        return { move: { x: Math.cos(i) * move, y: Math.sin(i) * move } };
      }).filter((e) => e.type === 'wardenWindup').length;
    };
    expect(blows(0)).toBe(0);
    expect(blows(1)).toBeGreaterThan(1);
  });

  it('his feet are heard and drawn, also where nobody sees him', () => {
    const sim = dark();
    run(sim, 3.5);
    expect(during(sim, 10, (s) => ({ move: { x: Math.cos(s.state.tick / 30), y: Math.sin(s.state.tick / 30) } })).filter((e) => e.type === 'wardenStep').length).toBeGreaterThan(3);
  });
});

describe('what has been reached stays', () => {
  it('after a lost fight he goes on from the beginning of the phase, for the same survivor and for the next', () => {
    const sim = woken();
    beat(sim);
    run(sim, 3);
    Object.assign(him(sim), { hp: 200 });
    defeat(sim, 'kept');
    // The first fall leads to the cell, like any other.
    untilCell(sim);
    expect(sim.state.player).toMatchObject({ defeated: false, captured: true });
    expect(sim.state.finale.stage).toBe(2);
    put(sim, 'choir', { x: W.x, y: W.y + 6 });
    sim.step(idleInput());
    expect(him(sim)).toMatchObject({ mode: 'rooted', hp: start(2), ...W });
    // The second is final, and somebody else comes.
    die(sim);
    next(sim);
    expect(sim.state.player.nth).toBe(2);
    put(sim, 'choir', { x: W.x, y: W.y + 3 });
    const all = during(sim, 0.2);
    expect(all.find((e) => e.type === 'wardenTurn')).toMatchObject({ to: 2 });
    expect(him(sim).hp).toBe(start(2));
  });

  it('whoever leaves the room is not followed, and finds him where the phase began', () => {
    for (const stage of [1, 2, 3] as const) {
      const sim = woken({ stage });
      him(sim).hp -= 40;
      // Into the way that leads here.
      const door = until(sim, 30, (s) => !inChamber(s), (s) => {
        s.state.player.hp = 100;
        return { move: walkTo(s, ROOM.outside) };
      });
      expect(door, String(stage)).toBeGreaterThan(0);
      run(sim, WARDEN.lets + 14, () => ((sim.state.player.hp = 100), {}));
      expect(him(sim), String(stage)).toMatchObject({ mode: 'rooted', hp: start(stage), ...W });
      expect(sim.state.finale).toMatchObject({ stage, relays: [] });
    }
  });

  /** Out by the door until he turns round, and so many seconds more. */
  const outUntilBack = (sim: Sim, more = 0): void => {
    const out = (s: Sim) => ((s.state.player.hp = 100), { move: walkTo(s, ROOM.outside) });
    expect(until(sim, 30, (s) => s.events.some((e) => e.type === 'wardenBack'), out)).toBeGreaterThan(0);
    run(sim, more, () => ((sim.state.player.hp = 100), {}));
    expect(inChamber(sim)).toBe(false);
  };

  it.each([0, 1, 2, 3, 4])('whoever comes in again %i s after he has turned round has the whole phase before them, and in the third the dark as well', (more) => {
    for (const stage of [1, 2, 3] as const) for (const seed of [1, 2]) {
      const what = `phase ${stage}, seed ${seed}`;
      const sim = woken({ stage, seed });
      run(sim, 3, () => ((sim.state.player.hp = 100), {}));
      him(sim).hp -= 40;
      outUntilBack(sim, more);
      let turned = -1;
      const blows: { hp: number; lit: number }[] = [];
      for (let i = 0; i < 25 * 30; i++) {
        sim.state.player.hp = 100;
        sim.step({ ...idleInput(), move: walkTo(sim, him(sim)) });
        for (const e of sim.events) {
          if (e.type === 'wardenTurn') turned = i;
          if (e.type === 'wardenWindup') blows.push({ hp: him(sim).hp, lit: relays.filter((_, r) => relayRuns(sim, r)).length });
        }
        if (turned < 0) expect(blows, what).toEqual([]);
      }
      expect(turned, what).toBeGreaterThan(0);
      expect(blows.length, what).toBeGreaterThan(2);
      expect(blows[0], what).toEqual({ hp: start(stage), lit: stage === 3 ? 0 : 4 });
      // Except for one that he has run into, nobody has touched them, so none of them comes on again.
      if (stage === 3) expect(Math.max(...blows.map((b) => b.lit)), what).toBe(0);
    }
  });

  it('on his way back he hurts nobody and nothing hurts him, and who stays away from him sees him hang on the root again', () => {
    for (const stage of [1, 2, 3] as const) {
      const sim = woken({ stage });
      Object.assign(him(sim), { x: W.x + 2, y: W.y + 1 });
      if (stage > 1) Object.assign(him(sim), { x: W.x + 7, y: W.y - 3 });
      outUntilBack(sim);
      const from = { x: him(sim).x, y: him(sim).y };
      // Into a corner of the room, far from him and from the root.
      standAt(sim, W.x - 7, W.y + 1);
      const all = during(sim, 9);
      expect(all.filter((e) => ['wardenTurn', 'wardenWindup', 'playerHurt'].includes(e.type)), String(stage)).toEqual([]);
      expect(him(sim), String(stage)).toMatchObject({ mode: 'rooted', hp: start(stage), ...W });
      expect(sim.state.finale.relays).toEqual([]);

      // A blow does nothing to him, but he gets up.
      Object.assign(him(sim), { ...from, mode: 'back', t: 0 });
      sim.step(idleInput());
      expect(him(sim).mode).toBe('back');
      hurtKept(sim, him(sim), 30, 0, 1);
      expect(him(sim), String(stage)).toMatchObject({ mode: 'wake', hp: start(stage) });
      expect(sim.state.finale.relays).toHaveLength(stage === 3 ? 4 : 0);
    }
  });

  it('on his way back he gets up again for whoever comes near him, long before he is at the root, and for nobody farther off', () => {
    for (const stage of [1, 2, 3] as const) for (const [d, wakes] of [[WARDEN.wakes - 0.3, true], [WARDEN.wakes + 1.5, false]] as const) {
      const sim = woken({ stage });
      // At the eastern wall.
      const at = { x: W.x + 4.5, y: W.y - 2 };
      const player = { x: at.x + d, y: at.y };
      standAt(sim, player.x, player.y);
      Object.assign(him(sim), { ...at, mode: 'back', t: 0, vx: 0, vy: 0 });
      const all = during(sim, 0.2);
      expect(Math.hypot(player.x - W.x, player.y - W.y), 'the root is far off').toBeGreaterThan(WARDEN.wakes + 2);
      expect([him(sim).mode, all.some((e) => e.type === 'wardenTurn')], `phase ${stage}, ${d}`).toEqual(wakes ? ['wake', true] : ['back', false]);
    }
  });

  it('if the fight has led him out of the room he finds the way in again, from wherever he can stand', () => {
    for (const stage of [1, 2, 3] as const) {
      const sim = woken({ stage });
      let places = 0;
      for (let x = 30; x < 48; x += 1.5) for (const y of [31.5, 33.9, 36, 41]) {
        if (!fits(sim, sim.area, { x, y }, KEPT.warden.radius) || inChamber(sim, { x, y })) continue;
        places++;
        standAt(sim, W.x + 0.5, W.y - 3);
        Object.assign(him(sim), { x, y, vx: 0, vy: 0, mode: 'stalk', t: 0, until: 0, plan: 0, route: [], stuck: 0 });
        const blows: string[] = [];
        const took = until(sim, 8, (s) => (blows.push(...s.events.filter((e) => e.type === 'wardenWindup').map((e) => e.type)), inChamber(s, him(s))));
        expect(took, `phase ${stage}, from ${x},${y}`).toBeGreaterThan(0);
        // Behind the wall there is nobody to strike at.
        if (took > 1) expect(blows.length, `phase ${stage}, from ${x},${y}`).toBe(0);
      }
      expect(places).toBeGreaterThan(20);
    }
  });

  it('a game that is closed in the middle of it goes on just as it would have, in every phase', () => {
    for (const stage of [1, 2, 3] as const) {
      const [a, input] = [woken({ stage, seed: 7 }), scriptedInputs(9)];
      for (let i = 0; i < 200; i++) a.step(input());
      const b = reload(a);
      expect(hashState(b.state)).toBe(hashState(a.state));
      const more = Array.from({ length: 400 }, input);
      for (const o of more) for (const sim of [a, b]) sim.step(o);
      expect(hashState(b.state)).toBe(hashState(a.state));
    }
  });

  it('nobody else of the cave comes into his room, or stays in it', () => {
    const sim = woken();
    const guard = spawnKept(sim, 'watcher', W.x + 6, W.y + 2);
    const posted = Object.assign(spawnKept(sim, 'hollow', W.x - 6, W.y + 2), { post: ROOM.outside });
    const all = during(sim, 20, () => ((sim.state.player.hp = 100), {}));
    expect(all.filter((e) => e.type === 'playerHurt' && !all.some((o) => o.type === 'wardenStrike')).length).toBe(0);
    for (const k of [guard, posted]) expect(sim.state.kept.includes(k) && inChamber(sim, k) && k.mode !== 'down').toBe(false);
  });
});

describe('the automated player', () => {
  it.each([['spear', 3], ['bow', 3], ['axe', 2], ['machete', 3]] as const)('wins most of its fights with %s, in a minute or two', (kit, least) => {
    const won: number[] = [];
    for (let seed = 1; seed <= 4; seed++) {
      const sim = inTheRoom({ seed, kit, met: [], at: [-1, 4.5] });
      sim.state.known.clues = CLUE_IDS.slice(0, 15);
      const bot = new Bot({ seed, style: 'careful' });
      let from = 0;
      for (let i = 0; i < 400 * 30 && sim.state.finale.stage < 4 && !sim.state.player.defeated; i++) {
        sim.step(bot.think(sim));
        if (sim.state.finale.stage && !from) from = i;
        if (i % 90 === 0) expect(wrongWith(sim)).toBeNull();
      }
      if (sim.state.finale.stage === 4) won.push((sim.state.tick - from) / 30);
      expect(sim.state.finale.talks, 'heard her out first').toEqual(expect.arrayContaining(['known']));
    }
    expect(won.length).toBeGreaterThanOrEqual(least);
    // One that has to go out and get well first takes longer.
    const middle = won.sort((a, b) => a - b)[Math.floor((won.length - 1) / 2)];
    expect(middle).toBeGreaterThan(25);
    expect(middle).toBeLessThan(150);
  });
});

it.each([1, 2])('the bot goes in at the mouth of the Choir, hears Vale, beats him, hears her again and comes out, seed %i', (seed) => {
  const sim = before('choir', seed);
  expect(outing(sim, 'choir', { seed, limit: 600 })).toMatchObject({ back: true, taken: false, wrong: null });
  expect(sim.state.finale).toMatchObject({ stage: 4, met: ['vale', 'warden'], talks: ['stranger', 'after', 'ends'], end: null });
});

/** Towards a place, by the shortest way. */
function walkTo(sim: Sim, at: { x: number; y: number }): { x: number; y: number } {
  const p = sim.state.player;
  const to = sim.paths.find(sim.area, p, at, { who: 'player' })?.[1] ?? at;
  const d = Math.hypot(to.x - p.x, to.y - p.y) || 1;
  return { x: (to.x - p.x) / d, y: (to.y - p.y) / d };
}
