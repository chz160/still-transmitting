import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EARSHOT } from '../../src/data/cues.ts';
import { KEPT } from '../../src/data/enemies.ts';
import { NOISE } from '../../src/data/noise.ts';
import { DT, PLAYER } from '../../src/data/tuning.ts';
import { keepTold, readTold } from '../../src/platform/told.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { idleInput, type Input, type KeptMode, type SimEvent } from '../../src/sim/types.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { stepNoise } from '../../src/sim/systems/noise.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { capturedPage, TO_GET_OUT } from '../../src/ui/captured.ts';
import { HEARD_YOU, Loudness } from '../../src/ui/loudness.ts';
import { captive } from '../helpers/captive.ts';
import { standAt } from '../helpers/build.ts';

let kept: Record<string, string>;
beforeEach(() => {
  kept = {};
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
});
afterEach(() => vi.unstubAllGlobals());

const put = (sim: Sim, x: number, y: number) => Object.assign(sim.state.player, { x, y, prevX: x, prevY: y });

/** In the large room of the Tidewell with one Kept so far away, who stays where it is and hears nothing. */
function near(distance: number, type: 'hollow' | 'watcher' = 'hollow') {
  const sim = captive();
  sim.state.kept = [];
  const p = put(sim, 27, 23.5);
  const k = spawnKept(sim, type, 0, 0);
  const at = (d: number) => Object.assign(k, { area: p.area, mode: 'guard' as KeptMode, x: p.x + d, y: p.y, prevX: p.x + d, prevY: p.y, until: 1e9 });
  at(distance);
  return { sim, k, at, loud: new Loudness() };
}
/** Goes on for so many seconds as the game does, three pictures to every tick, and gives back every radius that was drawn. The Kept is put back each time. */
function play({ sim, loud, k }: Pick<ReturnType<typeof near>, 'sim' | 'loud' | 'k'>, seconds: number, input: Partial<Input> = {}): number[] {
  const drawn: number[] = [];
  const stays = { x: k.x, y: k.y, mode: k.mode, heard: null };
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step({ ...idleInput(), ...input });
    loud.step(sim);
    Object.assign(k, stays);
    for (let n = 0; n < 3; n++) {
      loud.update(DT / 3);
      drawn.push(loud.radius);
    }
  }
  return drawn;
}
const tilt = (x: number): Partial<Input> => ({ move: { x, y: 0 } });

describe('how far the player is heard', () => {
  it('is what the sim says: close around the feet at rest, and wider for a creep, a walk and a run, so that nobody mistakes one for the other', () => {
    const wide: number[] = [];
    for (const [t, noise] of [[0, 0], [0.4, PLAYER.noise.quiet], [0.8, PLAYER.noise.walk], [1, PLAYER.noise.run]] as const) {
      const g = near(6);
      // Against no wall for that long.
      const last = play(g, 0.9, tilt(-t)).at(-1)!;
      expect(g.sim.state.noises.find((n) => n.kind === 'step')?.radius ?? 0).toBe(noise);
      expect(last, `stick at ${t}`).toBeCloseTo(Math.max(EARSHOT.least, noise), 1);
      wide.push(last);
    }
    for (let i = 1; i < 4; i++) expect(wide[i]! / wide[i - 1]!).toBeGreaterThan(1.9);
  });

  it('follows whatever else makes the player louder: a swing, a dodge, roots that crack', () => {
    const swing = near(1.3);
    // The thumb comes off the button first.
    play(swing, 0.1);
    expect(Math.max(...play(swing, 0.5, { action: true }))).toBeGreaterThan(NOISE.swing * 0.9);
    const dodge = near(6);
    play(dodge, 0.1);
    expect(Math.max(...play(dodge, 0.3, { dodge: true, move: { x: -0.3, y: 0 } }))).toBeGreaterThan(PLAYER.noise.walk * 0.9);
    // It is over within a tick, but not on the screen.
    const crack = near(6);
    play(crack, 0.1);
    const step = crack.sim.step.bind(crack.sim);
    let once = true;
    vi.spyOn(crack.sim, 'step').mockImplementation((i) => {
      step(i);
      if (once) crack.sim.state.noises = [{ kind: 'crack', x: crack.sim.state.player.x, y: crack.sim.state.player.y, radius: NOISE.crack, of: crack.sim.state.player.id }];
      once = false;
    });
    const drawn = play(crack, 1.3);
    expect(Math.max(...drawn)).toBeGreaterThan(NOISE.crack * 0.95);
    expect(drawn.filter((r) => r > 8).length * (DT / 3)).toBeGreaterThan(0.25);
    expect(drawn.at(-1)).toBeCloseTo(EARSHOT.least, 1);
  });

  it.each(['spear', 'bow'] as const)('reaches as far as a blow of the player is heard when it lands: with a %s it takes in whoever comes because of it, and nobody who does not', (weapon) => {
    for (const [away, comes] of [[7, true], [12, false]] as const) {
      const g = near(weapon === 'bow' ? 3 : 1.2);
      const { sim, k } = g;
      Object.assign(sim.state.player, { weapon, pack: [{ item: weapon, n: 1 }, { item: 'arrow', n: 5 }], grace: 99 });
      // On the side of the player on which there is nobody, so that it can only be the blow that they hear.
      const other = spawnKept(sim, 'hollow', 27, 23.5 + away);
      Object.assign(other, { area: sim.state.player.area, mode: 'listen', until: 1e9 });
      play(g, 0.1);
      let hit = 0;
      let before = 0;
      for (let i = 0; i < 40 && !hit; i++) {
        before = g.loud.radius;
        play(g, DT, { action: true });
        if (sim.events.some((e) => e.type === 'keptHit' && e.id === k.id)) hit = Math.max(...sim.state.noises.map((n) => n.radius));
      }
      expect(hit).toBe(NOISE.fight);
      // The swing or the shot alone.
      expect(before).toBeLessThan(NOISE.shoot * 1.01);
      expect(other.mode).toBe('listen');
      const drawn = play(g, 0.3);
      expect(Math.max(...drawn)).toBeCloseTo(NOISE.fight, 1);
      expect(other.mode).toBe(comes ? 'hunt' : 'listen');
      expect(Math.max(...drawn) > away).toBe(comes);
    }
  });

  it('counts a blow at an animal, but neither a trap nor a boar that runs into something', () => {
    const p = near(6).sim.state.player;
    const at = { id: 77, x: p.x + 1, y: p.y };
    const blow = { ...at, dx: 1, dy: 0, damage: 5, dead: false };
    const widest = (e: SimEvent) => {
      const g = near(6);
      const step = g.sim.step.bind(g.sim);
      let once = true;
      vi.spyOn(g.sim, 'step').mockImplementation((i) => {
        step(i);
        if (once) {
          g.sim.emit(e);
          stepNoise(g.sim);
          expect(g.sim.state.noises.filter((n) => n.of !== p.id)).toMatchObject([{ of: 77, radius: 10 }]);
        }
        once = false;
      });
      return Math.max(...play(g, 0.5));
    };
    expect(widest({ type: 'animalHit', kind: 'boar', ...blow })).toBeCloseTo(NOISE.fight, 1);
    expect(widest({ type: 'keptHit', ...blow })).toBeCloseTo(NOISE.fight, 1);
    expect(widest({ type: 'keptHit', ...blow, trap: true })).toBeLessThan(EARSHOT.least * 1.01);
    expect(widest({ type: 'animalStop', ...at, at: 'wall' })).toBeLessThan(EARSHOT.least * 1.01);
  });

  it.each([['rootcellar', NOISE.crack], ['sump', PLAYER.noise.walk]] as const)('in the %s goes by the ground that is walked on, as the sim does', (id, walked) => {
    const sim = newGame({ seed: 1, area: 'island', peaceful: true });
    goThrough(sim, id);
    const at = sim.area.cave!.hazard!.at;
    const row = at.find((o) => [1, 2, 3, 4].every((i) => at.some((q) => q.x === o.x + i && q.y === o.y)))!;
    const widest = (tilt: number) => {
      const loud = new Loudness();
      sim.state.kept = [];
      standAt(sim, row.x, row.y);
      let most = 0;
      let heard = 0;
      for (let i = 0; i < 40; i++) {
        sim.step({ ...idleInput(), move: { x: sim.state.player.x < row.x + 3 ? tilt : 0, y: 0 } });
        loud.step(sim);
        // As if somebody were near.
        loud.on = true;
        for (let n = 0; n < 3; n++) loud.update(DT / 3);
        heard = Math.max(heard, ...sim.state.noises.map((n) => (n.of === sim.state.player.id ? n.radius : 0)));
        most = Math.max(most, loud.radius);
      }
      return { most, heard };
    };
    const soft = widest(0.4);
    expect(soft.heard).toBe(PLAYER.noise.quiet);
    expect(soft.most).toBeLessThan(1.05);
    const hard = widest(0.8);
    expect(hard.heard).toBe(walked);
    expect(hard.most).toBeGreaterThan(walked * 0.95);
    expect(hard.most).toBeLessThan(walked * 1.01);
  });

  it('is not about the noises of others', () => {
    const g = near(6);
    const step = g.sim.step.bind(g.sim);
    vi.spyOn(g.sim, 'step').mockImplementation((i) => {
      step(i);
      g.sim.state.noises.push({ kind: 'rattle', x: g.sim.state.player.x, y: g.sim.state.player.y, radius: NOISE.rattle, of: 0 }, { kind: 'fight', x: 1, y: 1, radius: NOISE.fight, of: g.k.id });
    });
    expect(Math.max(...play(g, 0.5))).toBeLessThan(EARSHOT.least * 1.01);
  });
});

describe('when it is there', () => {
  it('comes and goes softly, and stays away without somebody near who is blind', () => {
    const far = near(EARSHOT.comes + 1);
    play(far, 1);
    expect(far.loud).toMatchObject({ on: false, share: 0 });
    const sighted = near(4, 'watcher');
    play(sighted, 1);
    expect(sighted.loud).toMatchObject({ on: false, share: 0 });
    const g = near(EARSHOT.comes - 1);
    const shares: number[] = [];
    for (let i = 0; i < 90; i++) {
      if (i === 30) g.at(EARSHOT.leaves + 1);
      play(g, DT);
      shares.push(g.loud.share);
    }
    expect(shares[29]).toBe(1);
    expect(shares.at(-1)).toBe(0);
    for (let i = 1; i < shares.length; i++) expect(Math.abs(shares[i]! - shares[i - 1]!)).toBeLessThan(0.1);
    // Gone as one of them is brought down, moved to another place, or the player falls.
    for (const end of [(s: typeof g) => (s.k.mode = 'down'), (s: typeof g) => (s.k.area = 'island'), (s: typeof g) => (s.sim.state.player.defeated = true)]) {
      const h = near(5);
      play(h, 0.5);
      expect(h.loud.on).toBe(true);
      end(h);
      for (let i = 0; i < (EARSHOT.lingers + 0.1) / DT; i++) h.loud.step(h.sim);
      expect(h.loud.on).toBe(false);
    }
  });

  it('does not flicker when somebody goes to and fro at the border', () => {
    const g = near(EARSHOT.comes - 0.2);
    let turns = 0;
    let was = false;
    for (let i = 0; i < 300; i++) {
      // Half a metre either way, twice a second.
      g.at(EARSHOT.comes + Math.sin(i / 2.4) * 0.5);
      play(g, DT);
      if (g.loud.on !== was) turns++;
      was = g.loud.on;
    }
    expect(turns).toBe(1);
    // And the same at the other border.
    for (let i = 0; i < 300; i++) {
      g.at(EARSHOT.leaves + Math.sin(i / 2.4) * 0.5);
      play(g, DT);
      expect(g.loud.on).toBe(true);
    }
    g.at(EARSHOT.leaves + 1);
    play(g, EARSHOT.lingers + EARSHOT.fade + 0.2);
    expect(g.loud).toMatchObject({ on: false, share: 0 });
  });

  it('is gone at once on another map', () => {
    const g = near(5);
    play(g, 1, tilt(-1));
    g.loud.clear();
    expect(g.loud).toMatchObject({ on: false, share: 0 });
  });
});

describe('the words when one of the blind hears the player', () => {
  /** Whatever is said within so many seconds of running up and down near one that can hear. Every return is a line. */
  function lines(sim: Sim, loud: Loudness, seconds = 3): { said: string; t: number; away: number; hp: number }[] {
    const out: { said: string; t: number; away: number; hp: number }[] = [];
    const p = sim.state.player;
    for (let i = 0; i < seconds / DT; i++) {
      sim.step({ ...idleInput(), move: { x: i % 20 < 10 ? 1 : -1, y: 0 } });
      const said = loud.step(sim);
      if (said) out.push({ said, t: i * DT, away: Math.hypot(sim.state.kept[0]!.x - p.x, sim.state.kept[0]!.y - p.y), hp: p.hp });
    }
    return out;
  }
  const hearing = (sim = captive(), type: 'hollow' | 'watcher' = 'hollow') => {
    sim.state.kept = [];
    // The last step is not heard from where they are put.
    sim.step(idleInput());
    const p = put(sim, 27, 23.5);
    Object.assign(p, { hp: 100, grace: 99 });
    const k = spawnKept(sim, type, 27, 29.5);
    Object.assign(k, { area: p.area, mode: type === 'hollow' ? 'listen' : 'guard', until: 1e9 });
    return sim;
  };

  it('come once, while there is still time', () => {
    const sim = hearing();
    const loud = new Loudness();
    const [first, ...more] = lines(sim, loud);
    expect(first).toMatchObject({ said: HEARD_YOU, hp: 100 });
    // A second and more, and it is only half that until the thumb is off the stick.
    expect(first!.away / KEPT.hollow.speed).toBeGreaterThan(1);
    expect(more).toEqual([]);
    // Not after a reload either.
    expect(lines(hearing(sim), new Loudness())).toEqual([]);
    // The next survivor has not been told, and somebody may play another game.
    sim.state.player.nth++;
    expect(lines(hearing(sim), new Loudness())).toHaveLength(1);
    expect(lines(hearing(captive({ seed: 5 })), new Loudness())).toHaveLength(1);
  });

  it('come once more for somebody who has been taken since, because there it matters most', () => {
    const sim = hearing();
    const loud = new Loudness();
    sim.state.player.captured = false;
    expect(lines(sim, loud)).toHaveLength(1);
    expect(lines(hearing(sim), loud)).toEqual([]);
    sim.state.player.captured = true;
    expect(lines(hearing(sim), loud)).toHaveLength(1);
    expect(lines(hearing(sim), loud)).toEqual([]);
    expect(lines(hearing(sim), new Loudness())).toEqual([]);
  });

  it('come once also where the phone keeps nothing', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } });
    const loud = new Loudness();
    const sim = hearing();
    expect(lines(sim, loud)).toHaveLength(1);
    expect(lines(hearing(sim), loud)).toEqual([]);
  });

  it('are not about somebody who sees, nor about a noise that somebody else made', () => {
    expect(lines(hearing(captive(), 'watcher'), new Loudness())).toEqual([]);
    const sim = hearing();
    const k = sim.state.kept[0]!;
    const loud = new Loudness();
    sim.step(idleInput());
    k.heard = { x: k.x + 4, y: k.y };
    sim.emit({ type: 'keptHear', id: k.id, x: k.x, y: k.y });
    expect(loud.step(sim)).toBeNull();
    k.heard = { x: sim.state.player.x, y: sim.state.player.y };
    expect(loud.step(sim)).toBe(HEARD_YOU);
  });

  it('leave alone what the radio has said, and the other way round', () => {
    keepTold(3, ['what', 'noise']);
    keepTold(3, ['heard 1']);
    keepTold(3, ['quiet']);
    expect(readTold(3)).toEqual(['what', 'noise', 'heard 1', 'quiet']);
    keepTold(4, ['what']);
    expect(readTold(4)).toEqual(['what']);
  });
});

it('the page before the cell says first and undimmed what to do, in fewer than 25 words', () => {
  const page = capturedPage('thirst');
  const words = TO_GET_OUT.join(' ').split(/\s+/);
  expect(words.length).toBeLessThan(25);
  const said = TO_GET_OUT.join(' ').toLowerCase();
  for (const it of ['blind', 'every sound', 'creep', 'stand still']) expect(said).toContain(it);
  expect(page).not.toContain('dim');
  // Nothing but the title is above it.
  expect(page.slice(0, page.indexOf(TO_GET_OUT[0]!)).replace(/<[^>]*>/g, '').trim()).toBe('Taken alive');
  for (let i = 1; i < TO_GET_OUT.length; i++) expect(page.indexOf(TO_GET_OUT[i]!)).toBeGreaterThan(page.indexOf(TO_GET_OUT[i - 1]!));
});
