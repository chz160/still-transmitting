import { describe, expect, it } from 'vitest';
import { Omens, type Omen } from '../../src/audio/omens.ts';
import { OMENS } from '../../src/data/attention.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import { evening, untilThen } from '../helpers/night.ts';

/** Listens for so many seconds in which nothing else happens. */
function listen(omens: Omens, sim: Sim, seconds: number): (Omen & { at: number })[] {
  const heard: (Omen & { at: number })[] = [];
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    const o = omens.step(sim, () => 0.5);
    if (o) heard.push({ ...o, at: i / TICK_RATE });
  }
  return heard;
}

describe('birds and the hum', () => {
  it('sing by day, each from a tree nearby, and not in the dark', () => {
    const day = listen(new Omens(), evening('watch', { from: 150 }), 60);
    expect(day.length).toBeGreaterThanOrEqual(4);
    expect(new Set(day.map((o) => o.sound))).toEqual(new Set(['chirp']));
    expect(listen(new Omens(), evening('watch', { from: 400 }), 60)).toEqual([]);
  });

  it('fly up once on the side of a Kept that comes near, are quiet while it stays, and begin again a while after it has gone', () => {
    const sim = evening('watch', { from: 150 });
    const p = sim.state.player;
    const omens = new Omens();
    listen(omens, sim, 20);
    const k = spawnKept(sim, 'watcher', p.x + OMENS.hush - 2, p.y);
    const near = listen(omens, sim, 40);
    expect(near.map((o) => o.sound)).toEqual(['flutter']);
    expect(near[0]!.x).toBeGreaterThan(p.x);
    k.x = p.x + OMENS.hush + 5;
    const after = listen(omens, sim, 40);
    expect(after[0]).toMatchObject({ sound: 'chirp' });
    expect(after[0]!.at).toBeGreaterThanOrEqual(OMENS.calm - 0.1);
  });

  it('hums from dusk on before a raid, louder and louder, and never otherwise', () => {
    const heard = (stage: 'probe' | 'raid') => {
      const sim = evening(stage, { value: stage === 'raid' ? 95 : undefined });
      const omens = new Omens();
      const all: Omen[] = [];
      untilThen(sim, (s) => {
        const o = omens.step(s, () => 0.5);
        if (o) all.push(o);
        return dayTime(s) > 325;
      });
      return all;
    };
    const hums = heard('raid').filter((o) => o.sound === 'hum');
    expect(hums.length).toBeGreaterThanOrEqual(8);
    // It is there from the first on, and grows.
    expect(hums[0]!.gain).toBeGreaterThanOrEqual(OMENS.humGain[0]);
    expect(hums.at(-1)!.gain).toBeGreaterThan(hums[0]!.gain + 0.2);
    expect(heard('raid').some((o) => o.sound === 'chirp')).toBe(false);
    expect(heard('probe').some((o) => o.sound === 'hum')).toBe(false);
  });
});
