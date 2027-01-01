import { OrthographicCamera, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CaveId } from '../../src/data/places.ts';
import { CAPTURE } from '../../src/data/caves.ts';
import { BEACON } from '../../src/data/beacon.ts';
import { lampsOf } from '../../src/data/mast.ts';
import { BEACON_SCENE as RULE, beaconScene, caveScene, IN_CAVES } from '../../src/data/placeScenes.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { ELEVATION } from '../../src/render/direction.ts';
import { beaconAt } from '../../src/render/landmarks.ts';
import { numberAt, spotAt } from '../../src/render/scenes/track.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { idleInput, type GameState, type Input } from '../../src/sim/types.ts';
import { PlaceScenes } from '../../src/ui/placeScenes.ts';
import { atMouth, nearMast } from '../helpers/places.ts';
import { CAVE_IDS } from '../helpers/underground.ts';

/** The rule of when the scenes of the first time in a cave and at the beacon come, one reason at a time. */

let kept: Record<string, string>;
beforeEach(() => {
  kept = {};
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
});
afterEach(() => vi.unstubAllGlobals());

/** Steps as the game does. Returns what came. */
function play(rule: PlaceScenes, sim: Sim, seconds: number, input: Partial<Input> = {}, each: (sim: Sim) => void = () => {}): string[] {
  const came: string[] = [];
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    const cave = rule.arrives(sim);
    if (cave) came.push(cave);
    const now = { ...idleInput(), ...input };
    if (rule.atBeacon(sim, now, false, true)) came.push('beacon');
    rule.before(sim);
    sim.step(now);
    rule.after(sim, sim.events);
    each(sim);
  }
  return came;
}
/** Through the mouth with the large button. */
function goIn(rule: PlaceScenes, sim: Sim): string[] {
  const came: string[] = [];
  for (let i = 0; i < 20 && sim.state.player.area === 'island'; i++) came.push(...play(rule, sim, 0.5, { action: i % 4 !== 3 }));
  expect(sim.area.cave).toBeTruthy();
  return [...came, ...play(rule, sim, 1)];
}
const at = (id: CaveId, change?: (sim: Sim) => void) => new Sim(atMouth(id, change));
/** Back in front of it. */
function outside(sim: Sim, id: CaveId): Sim {
  const fresh = atMouth(id);
  const state = cloneState(sim.state);
  state.player = { ...state.player, ...fresh.player };
  return new Sim({ ...state, kept: [], animals: [] });
}

describe('the first time in a cave', () => {
  it.each(CAVE_IDS)('comes once in the %s, before the first moment in there', (id) => {
    const rule = new PlaceScenes();
    const sim = at(id);
    expect(goIn(rule, sim)).toEqual([id]);
    expect(goIn(rule, outside(sim, id))).toEqual([]);
    // Nor after a reload, on another phone, or for the next survivor: the game itself knows of the cave.
    kept = {};
    expect(goIn(new PlaceScenes(), outside(sim, id))).toEqual([]);
  });

  it('is not shown for a cave that somebody was in before there were scenes', () => {
    const been = at('sump');
    goIn(new PlaceScenes(), been);
    kept = {};
    expect(goIn(new PlaceScenes(), outside(been, 'sump'))).toEqual([]);
    // But for another one of the same game.
    expect(goIn(new PlaceScenes(), outside(been, 'choir'))).toEqual(['choir']);
  });

  it('does not come, then or later, if somebody in there is after the player', () => {
    const sim = at('tidewell');
    const rule = new PlaceScenes();
    rule.before(sim);
    for (let i = 0; i < 600 && sim.state.player.area === 'island'; i++) {
      rule.before(sim);
      sim.step({ ...idleInput(), action: i % 60 < 50 });
      if (sim.area.cave) {
        const p = sim.state.player;
        spawnKept(sim, 'watcher', p.x, p.y - 2).mode = 'stalk' as never;
      }
      rule.after(sim, sim.events);
    }
    expect(sim.area.cave?.id).toBe('tidewell');
    expect(rule.arrives(sim)).toBeNull();
    expect(goIn(rule, outside(sim, 'tidewell'))).toEqual([]);
  });

  /** The first fall of a game, until they wake in the cell. */
  const carriedOff = (rule: PlaceScenes, sim: Sim): string[] => {
    defeat(sim, 'kept');
    const came = play(rule, sim, CAPTURE.fall + 2);
    expect(sim.state.player.captured).toBe(true);
    expect(sim.area.cave?.id).toBe('tidewell');
    return came;
  };
  it('does not come to somebody who is carried into the Tidewell, but on their first walk through its mouth after that', () => {
    const rule = new PlaceScenes();
    const sim = at('tidewell');
    expect(carriedOff(rule, sim)).toEqual([]);
    const after = outside(sim, 'tidewell');
    expect(goIn(new PlaceScenes(), after)).toEqual(['tidewell']);
    expect(goIn(rule, outside(after, 'tidewell'))).toEqual([]);
    expect(goIn(new PlaceScenes(), outside(after, 'tidewell'))).toEqual([]);
  });
  it('and not at all if they had walked in before', () => {
    const rule = new PlaceScenes();
    const sim = at('tidewell');
    expect(goIn(rule, sim)).toEqual(['tidewell']);
    expect(carriedOff(rule, outside(sim, 'tidewell'))).toEqual([]);
    expect(goIn(rule, outside(sim, 'tidewell'))).toEqual([]);
  });
  it('nor in a game in which that was before there were scenes', () => {
    const sim = at('tidewell');
    carriedOff(new PlaceScenes(), sim);
    kept = {};
    expect(goIn(new PlaceScenes(), outside(sim, 'tidewell'))).toEqual([]);
  });
});

/** Walks up to the mast, which is found on the way, and stands there. */
function arrive(rule: PlaceScenes, game: GameState = nearMast()): Sim {
  const sim = new Sim(game);
  for (let i = 0; i < 20 * TICK_RATE && !sim.state.known.found.includes('mast'); i++) play(rule, sim, 1 / TICK_RATE, { move: { x: 0, y: -1 } });
  expect(sim.state.known.found).toContain('mast');
  return sim;
}

describe('the first time at the beacon', () => {
  it('comes once to somebody who has found it and stands there with free hands', () => {
    const rule = new PlaceScenes();
    const sim = arrive(rule);
    expect(play(rule, sim, 5)).toEqual(['beacon']);
    expect(play(rule, sim, 30)).toEqual([]);
    expect(play(new PlaceScenes(), sim, 30)).toEqual([]);
  });

  it('comes to somebody who does not stand still a little later', () => {
    const rule = new PlaceScenes();
    const sim = arrive(rule);
    const { x, y } = sim.state.player;
    const here = (s: Sim) => Object.assign(s.state.player, { x, y });
    const walks = { move: { x: 1, y: 0 } };
    expect(play(rule, sim, RULE.patience - 0.2, walks, here)).toEqual([]);
    expect(play(rule, sim, 0.6, walks, here)).toEqual(['beacon']);
  });

  it('does not come in a game in which it was found before there were scenes', () => {
    const sim = arrive(new PlaceScenes());
    kept = {};
    const rule = new PlaceScenes();
    expect(rule.expects(sim)).toBe(false);
    expect(play(rule, sim, 30)).toEqual([]);
  });

  it('has the ground made ahead only on the way there', () => {
    const rule = new PlaceScenes();
    const sim = new Sim(nearMast());
    expect(rule.expects(sim)).toBe(true);
    sim.state.player.y += RULE.prepare;
    expect(rule.expects(sim)).toBe(false);
    const there = arrive(rule);
    expect(rule.expects(there)).toBe(true);
    play(rule, there, 5);
    expect(rule.expects(there)).toBe(false);
  });

  const NOT_NOW: Record<string, (sim: Sim) => void> = {
    'the player was hurt just now': (s) => (s.state.player.sinceHurt = 5),
    'the player is down': (s) => (s.state.player.defeated = true),
    'the player works at something': (s) => (s.state.player.act = { kind: 'work', verb: 'pick', t: 0, dur: 5 } as never),
    'one of the Kept watches from afar': (s) => { const p = s.state.player; spawnKept(s, 'watcher', p.x + RULE.kept - 3, p.y).mode = 'watch'; },
    'a boar is near': (s) => { const p = s.state.player; spawnAnimal(s, 'boar', p.x + 10, p.y); },
    'the player is held': (s) => (s.state.player.held = true),
    'the player wakes up': (s) => (s.state.player.waking = 'thirst'),
    'the player dodges': (s) => (s.state.player.dodge = { t: 0, dx: 1, dy: 0 }),
    'the player strikes': (s) => (s.state.player.striking = true),
    'the player means to use something': (s) => (s.state.player.wants = 'bandage'),
    'a boar that is farther off is after the player': (s) => { const p = s.state.player; Object.assign(spawnAnimal(s, 'boar', p.x + RULE.boar + 6, p.y), { angry: 5 }); },
    'an arrow flies': (s) => { const p = s.state.player; s.state.arrows.push({ area: p.area, x: p.x + 9, y: p.y } as never); },
    'a raid is on its way': (s) => (s.state.attention.raid = { since: 0, at: s.state.tick + 60 * TICK_RATE, from: 0, group: 0, over: false }),
  };
  it.each(Object.entries(NOT_NOW))('waits while %s, and comes when that has passed', (_, change) => {
    const rule = new PlaceScenes();
    const sim = arrive(rule);
    const was = cloneState(sim.state);
    change(sim);
    // Without the game going on, so that only this one thing is different.
    const asks = (s: Sim) => { for (let i = 0; i < 5 * TICK_RATE; i++) if (rule.atBeacon(s, idleInput(), false, true)) return true; return false; };
    expect(asks(sim)).toBe(false);
    Object.assign(sim.state, was);
    expect(asks(sim)).toBe(true);
  });
  it('waits for free hands and for the ground', () => {
    const rule = new PlaceScenes();
    const sim = arrive(rule);
    const asks = (input: Partial<Input>, busy: boolean, ready: boolean) => { for (let i = 0; i < 5 * TICK_RATE; i++) if (rule.atBeacon(sim, { ...idleInput(), ...input }, busy, ready)) return i / TICK_RATE; return null; };
    expect(asks({}, true, true)).toBeNull();
    expect(asks({ action: true }, false, true)).toBeNull();
    expect(asks({}, false, false)).toBeNull();
    expect(asks({ dodge: true }, false, true)).toBeNull();
    expect(asks({}, false, true)).toBeCloseTo(RULE.hands, 0);
  });
  it('does not come far from it, and does when they are back', () => {
    const rule = new PlaceScenes();
    const sim = arrive(rule);
    const { y } = sim.state.player;
    sim.state.player.y = y + 12;
    expect(play(rule, sim, 5)).toEqual([]);
    sim.state.player.y = y;
    expect(play(rule, sim, 5)).toEqual(['beacon']);
  });
  it('changes nothing in the game', () => {
    const a = arrive(new PlaceScenes());
    const b = new Sim(cloneState(a.state));
    play(new PlaceScenes(), a, 10);
    for (let i = 0; i < 10 * TICK_RATE; i++) b.step(idleInput());
    expect(hashState(a.state)).toBe(hashState(b.state));
  });
});

describe('what they show', () => {
  /** Seconds from the beginning of a scene to that of one of its shots. */
  const startOf = (s: { shots: readonly { seconds: number }[] }, i: number) => s.shots.slice(0, i).reduce((n, o) => n + o.seconds, 0);
  const words = (s: { shots: readonly { words?: unknown; people?: unknown; alone?: unknown }[] }) => s.shots.filter((o) => o.words || o.people);
  it('is about four seconds in a cave, without words and without anybody, and each its own', () => {
    for (const s of Object.values(IN_CAVES)) {
      const long = s.shots.reduce((n, o) => n + o.seconds, 0);
      expect(long).toBeGreaterThanOrEqual(3.5);
      expect(long).toBeLessThanOrEqual(4.6);
      expect(words(s)).toEqual([]);
    }
    expect(new Set(CAVE_IDS.map((id) => JSON.stringify(caveScene(id, 0).shots))).size).toBe(4);
  });
  it('lasts whole beats of the beacon, which is heard each time that it flashes, and not once it is silent', () => {
    for (const beat of [0, 0.7, 1.9, 2.9]) {
      const s = beaconScene([1, -5], 1, beat);
      expect(words(s)).toEqual([]);
      const long = s.shots.reduce((n, o) => n + o.seconds, 0);
      expect(long % BEACON.every).toBeCloseTo(0);
      const heard = s.shots.flatMap((o, i) => (o.heard ?? []).map((h) => ({ ...h, at: startOf(s, i) + h.at })));
      expect(heard.length).toBeGreaterThan(0);
      for (const h of heard) expect((beat + h.at) % BEACON.every % BEACON.every).toSatisfy((r: number) => Math.min(r, BEACON.every - r) < 1e-6);
    }
    for (const o of beaconScene([1, -5], 1, null).shots) {
      expect(o.heard ?? []).toEqual([]);
      expect(o.beds?.mast).toBeUndefined();
    }
  });

  /** Whether a lamp of the mast can be made out at a moment of the scene, by somebody who looks from the side `yaw`. */
  const shows = (s: ReturnType<typeof beaconScene>, t: number, beat: number, at: readonly [number, number], up: number, yaw: number, wide: number): boolean => {
    let i = 0;
    while (t >= s.shots[i]!.seconds) t -= s.shots[i++]!.seconds;
    const shot = s.shots[i]!;
    const clock = startOf(s, i) + t;
    if (beaconAt(beat + clock) * (1 - numberAt(shot.dark!, t)) < 0.1) return false;
    const high = 10.5 / numberAt(shot.camera.near, t);
    const camera = new OrthographicCamera((-high * wide) / 2, (high * wide) / 2, high / 2, -high / 2, 1, 140);
    const [x, y, z] = spotAt(shot.camera.at, t, []) as [number, number, number];
    camera.position.set(x + Math.sin(yaw) * Math.cos(ELEVATION) * 60, y + 0.7 + Math.sin(ELEVATION) * 60, z + Math.cos(yaw) * Math.cos(ELEVATION) * 60);
    camera.lookAt(x, y + 0.7, z);
    camera.updateMatrixWorld();
    return lampsOf(at[0], up, at[1]).some((lamp) => {
      const v = new Vector3(...lamp).project(camera);
      return Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
    });
  };
  it('pings at the beacon for every flash that begins in it, also right at the beginning and in the dark at the end, and each of those is seen', () => {
    for (let k = 0; k < 45; k++) {
      const beat = (k * BEACON.every) / 45;
      for (const way of [0, 1.6, 3.1, 4.7]) {
        // As far off as it ever comes.
        const at = [Math.cos(way) * 12, Math.sin(way) * 12] as const;
        const s = beaconScene(at, 1, beat);
        const long = startOf(s, s.shots.length);
        const heard = s.shots.flatMap((o, i) => (o.heard ?? []).map((h) => startOf(s, i) + h.at));
        // Up to the very end: the world has stood still, so nobody pings for what play begins with.
        const begin = [1, 2].map((n) => n * BEACON.every - beat);
        expect(heard.length, `beat ${beat}`).toBe(begin.length);
        heard.forEach((t, i) => expect(t).toBeCloseTo(begin[i]!));
        for (const from of begin) {
          // One that goes on into play is seen there, in the picture or as the glow at its edge.
          if (from + BEACON.flash > long + 0.1 && beaconAt(beat + long + 0.05) > 0.1) continue;
          for (const yaw of [1, 3, 5, 7]) for (const wide of [915 / 412, 568 / 320]) {
            const moments = Array.from({ length: 33 }, (_, i) => from + (i * BEACON.flash) / 33);
            expect(moments.some((t) => shows(s, t, beat, at, 1, (yaw * Math.PI) / 4, wide)), `at ${from.toFixed(2)} s, from ${way}, camera ${yaw}`).toBe(true);
          }
        }
      }
    }
  });
});
