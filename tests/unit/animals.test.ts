import { MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { ANIMAL_KINDS, ANIMALS, type AnimalKind } from '../../src/data/animals.ts';
import { ANIMAL_SIGNS, ANIMALS_APART, MARKS, SOUND_CUES } from '../../src/data/cues.ts';
import { AnimalView, HEAD_ROOM, poseAnimal, type AnimalPose } from '../../src/render/animals.ts';
import { AnimalFigure, JOINTS, Q } from '../../src/render/models/animals.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { idleInput, type Animal } from '../../src/sim/types.ts';

const HARMLESS = ANIMAL_KINDS.filter((k) => !ANIMALS[k].fights);
const REST: Omit<AnimalPose, 'kind'> = { mode: 'feed', speed: 0, stride: 0, time: 1, t: 0, graze: 0, alert: 0, lower: 0, pant: 0, down: 0, hurt: 9 };
/** Everything that an animal may be seen doing, at many moments. */
const MOMENTS: Partial<AnimalPose>[] = Array.from({ length: 24 }, (_, i) => {
  const [stride, time, t] = [i * 0.8, i * 0.37, i / 24];
  return [
    { stride, time, graze: 1 }, { stride, time, alert: 1, mode: 'alert' as const }, { stride, time, speed: 1.2 }, { stride, time, speed: 8, mode: 'flee' as const },
    { stride, time, lower: t, t: t * 0.8, mode: 'strike' as const }, { stride, time, lower: 1, speed: 9, mode: 'charge' as const }, { stride, time, pant: 1, mode: 'recover' as const },
    { time, down: t, mode: 'down' as const }, { time, down: 1, mode: 'down' as const },
  ];
}).flat();

function figure(kind: AnimalKind, pose: Partial<AnimalPose> = {}, id = 0): AnimalFigure {
  const f = new AnimalFigure(kind, new MeshBasicMaterial(), id);
  poseAnimal(f, { ...REST, kind, ...pose });
  f.mesh.updateMatrixWorld(true);
  return f;
}
/** Every corner of it as it is drawn, in metres from the point on the ground where it stands. */
function corners({ mesh }: AnimalFigure): Vector3[] {
  mesh.skeleton.update();
  return Array.from({ length: mesh.geometry.attributes.position!.count }, (_, i) => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
}

describe('the figures', () => {
  it.each(ANIMAL_KINDS)('%s stays inside the ball that decides whether it is drawn, and out of the ground, whatever it does', (kind) => {
    for (const id of [0, 1]) {
      for (const pose of MOMENTS) {
        const f = figure(kind, pose, id);
        const { center, radius } = f.mesh.boundingSphere!;
        const middle = f.mesh.localToWorld(center.clone());
        const all = corners(f);
        const label = `${kind} ${JSON.stringify(pose)}`;
        expect(Math.max(...all.map((v) => v.distanceTo(middle))), label).toBeLessThan(radius * JOINTS[kind].scale);
        expect(Math.min(...all.map((v) => v.y)), label).toBeGreaterThan(-0.22);
      }
    }
  });

  it('can be told apart by their size, and the health bar hangs above each', () => {
    const height = (kind: AnimalKind, pose: Partial<AnimalPose> = {}) => Math.max(...corners(figure(kind, pose, 1)).map((v) => v.y));
    const long = (kind: AnimalKind) => Math.max(...corners(figure(kind)).map((v) => v.z)) - Math.min(...corners(figure(kind)).map((v) => v.z));
    expect(height('deer')).toBeGreaterThan(height('boar') * 1.2);
    expect(height('boar')).toBeGreaterThan(height('hare') * 1.1);
    expect(height('hare')).toBeGreaterThan(height('crab') * 1.4);
    expect(long('boar')).toBeGreaterThan(1.4);
    for (const kind of ANIMAL_KINDS) expect(HEAD_ROOM[kind], kind).toBeGreaterThan(height(kind));
    // Seen from far off, a head that comes up is the first sign of all.
    expect(height('deer', { graze: 1 })).toBeLessThan(height('deer', { alert: 1 }) - 0.35);
  });
});

/** An animal on open ground by day that is moved along by hand, and how it stood in each frame. */
function film(kind: AnimalKind, seconds: number, act: (an: Animal, t: number) => void) {
  const sim = newGame({ seed: 1, peaceful: true });
  sim.state.tick = 150 * 30;
  const p = sim.state.player;
  const an = spawnAnimal(sim, kind, p.x - 3, p.y);
  an.facing = 0;
  const v = new AnimalView(kind, new MeshBasicMaterial());
  const bones = v.figure.bones;
  return Array.from({ length: Math.round(seconds * 60) }, (_, i) => {
    const t = i / 60;
    an.prevX = an.x;
    act(an, t);
    v.sync(an, sim, sim.area, 1, 1 / 60);
    const at = (b: number) => bones[b]!.rotation;
    return { t, head: at(Q.head).x, foreR: at(Q.foreR).x, hind: at(Q.hindR).x, extra: at(Q.extra).x, wide: bones[Q.body]!.scale.x, lean: bones[Q.root]!.position.z, open: v.open };
  });
}
const spread = (n: number[]) => Math.max(...n) - Math.min(...n);

describe('how they move', () => {
  it('a deer looks up within a fifth of a second, and shows the white of its tail when it runs', () => {
    const f = film('deer', 3, (an, t) => {
      an.mode = t < 1 ? 'feed' : t < 2 ? 'alert' : 'flee';
      if (t >= 2) an.x -= 7 / 60;
    });
    const at = (t: number) => f.find((s) => s.t >= t)!;
    expect(at(0.95).head).toBeGreaterThan(1.8);
    expect(at(1.2).head).toBeLessThan(0.1);
    expect(at(0.95).extra).toBeLessThan(0.3);
    expect(at(2.6).extra).toBeGreaterThan(1.8);
    expect(spread(f.filter((s) => s.t > 2.3).map((s) => s.foreR))).toBeGreaterThan(1.4);
  });

  it('a boar puts its head down, leans back and scrapes before it charges, and stands panting after', () => {
    const { windup } = ANIMALS.boar.fights!;
    const f = film('boar', 4, (an, t) => {
      an.mode = t < 1 ? 'alert' : t < 1 + windup ? 'strike' : t < 2.4 ? 'charge' : 'recover';
      an.t = t < 1 ? t : t < 1 + windup ? t - 1 : t < 2.4 ? t - 1 - windup : t - 2.4;
      if (an.mode === 'charge') an.x += 5 / 60;
    });
    const part = (from: number, to: number) => f.filter((s) => s.t >= from && s.t < to);
    // The first third of the warning already looks different from standing there.
    const [calm] = part(0.9, 1);
    const [early] = part(1 + windup / 3, 2);
    expect(early!.head - calm!.head).toBeGreaterThan(0.5);
    expect(early!.lean).toBeLessThan(-0.1);
    const scrapes = part(1, 1 + windup).map((s) => s.foreR);
    expect(spread(scrapes)).toBeGreaterThan(1);
    expect(spread(part(0.5, 1).map((s) => s.foreR))).toBeLessThan(0.05);
    // Nothing may stand between the camera and that.
    expect(early!.open).toBeGreaterThan(0.5);
    expect(calm!.open).toBe(0);
    const pants = part(2.8, 4);
    expect(spread(pants.map((s) => s.wide))).toBeGreaterThan(0.1);
    expect(spread(pants.map((s) => s.foreR))).toBeLessThan(0.05);
    expect(Math.min(...pants.map((s) => s.head))).toBeGreaterThan(0.5);
  });
});

describe('an animal that cannot be seen', () => {
  it('is not drawn, by the same rule as the Kept', () => {
    const sim = newGame({ seed: 4, peaceful: true });
    const p = sim.state.player;
    const look = (kind: AnimalKind, tick: number, d: number) => {
      sim.state.tick = tick;
      const an = spawnAnimal(sim, kind, p.x + d, p.y);
      const v = new AnimalView(kind, new MeshBasicMaterial(), an.id);
      for (let i = 0; i < 60; i++) v.sync(an, sim, sim.area, 1, 1 / 60);
      expect(v.drawn).toBe(sees(sim, an));
      return v.drawn;
    };
    for (const kind of ANIMAL_KINDS) {
      expect(look(kind, 150 * 30, 5), `${kind} by day`).toBe(true);
      expect(look(kind, 360 * 30, 6.5), `${kind} at night`).toBe(false);
      expect(look(kind, 360 * 30, 2), `${kind} at night, close by`).toBe(true);
    }
  });
});

describe('what they sound like', () => {
  /** What is heard in so many seconds in which nothing moves. */
  function listen(sim: Sim, seconds: number, each = (_: number) => {}) {
    const signs = new AnimalSigns();
    const out: { t: number; sound: string; x: number }[] = [];
    for (let i = 0; i < seconds * 30; i++) {
      each(i / 30);
      const s = signs.step(sim);
      if (s) out.push({ t: i / 30, sound: s.sound, x: s.x });
    }
    return out;
  }
  const around = (kind: AnimalKind, d: number, n = 1) => {
    const sim = newGame({ seed: 4, peaceful: true });
    for (let i = 0; i < n; i++) spawnAnimal(sim, kind, sim.state.player.x + d + i * 0.01, sim.state.player.y);
    return sim;
  };

  it('looks different at the edge from everything that is a danger, and a harmless one is less urgent than any of those', () => {
    const looks = (names: (keyof typeof SOUND_CUES)[]) => names.map((n) => (SOUND_CUES[n] as { mark: string }).mark);
    expect(new Set(looks([...HARMLESS.map((k) => ANIMAL_SIGNS[k].sound), 'patter']))).toEqual(new Set(['beast']));
    // A boar, and animals that run from the Kept: take care. Its charge: as urgent as a blow of the Kept.
    expect(looks([ANIMAL_SIGNS.boar.sound, 'alarm'])).toEqual(['alarm', 'alarm']);
    expect(looks(['snort', 'gallop'])).toEqual(['threat', 'threat']);
    // Only a bird is less than that. Everything else is, or may be, a danger.
    const { bird, beast, ...rest } = MARKS;
    expect(bird.size).toBeLessThan(beast.size);
    expect(beast.size).toBeLessThan(Math.min(...Object.values(rest).map((m) => m.size)));
    expect(MARKS.alarm.size).toBeLessThan(MARKS.threat.size);
    // Only what is a warning carries as far as the calls of the Kept.
    const far = Object.entries(SOUND_CUES).filter(([, c]) => 'far' in c && c.far).map(([n]) => n);
    expect(far).toEqual(expect.arrayContaining(['alarm', 'snort']));
    for (const n of ['forage', 'patter', 'grunt', 'gallop']) expect(far).not.toContain(n);
  });

  it.each(ANIMAL_KINDS)('%s is heard now and then while it feeds, and only from nearby', (kind) => {
    const { within, every, sound } = ANIMAL_SIGNS[kind];
    const heard = listen(around(kind, within - 1), 60);
    expect(heard[0]!.t).toBeLessThan(every);
    expect(heard.length).toBeGreaterThan(60 / every / 1.5);
    expect(heard.length).toBeLessThanOrEqual((60 / every) * 1.3 + 1);
    expect(new Set(heard.map((h) => h.sound))).toEqual(new Set([sound]));
    expect(listen(around(kind, within + 1), 60)).toEqual([]);
  });

  it('falls silent when it has noticed something, and that is the warning', () => {
    const sim = around('hare', 5);
    const [an] = sim.state.animals;
    const heard = listen(sim, 90, (t) => (an!.mode = t < 30 ? 'feed' : t < 60 ? 'alert' : 'flee'));
    expect(heard.length).toBeGreaterThan(1);
    expect(heard.at(-1)!.t).toBeLessThan(30);
  });

  it('never fills the edge, however many there are, and every one of them gets its turn', () => {
    const sim = around('deer', 6, 14);
    const heard = listen(sim, 90);
    heard.slice(1).forEach((h, i) => expect(h.t - heard[i]!.t).toBeGreaterThan(ANIMALS_APART - 0.05));
    expect(new Set(heard.map((h) => h.x)).size).toBe(14);
    expect(ANIMALS_APART * 1000).toBeGreaterThan(MARKS.beast.ms * 2);
  });

  it('is only sound and picture: nothing in the game changes by it', () => {
    const sim = around('deer', 6, 3);
    const before = JSON.stringify(sim.state);
    listen(sim, 20);
    expect(JSON.stringify(sim.state)).toBe(before);
    expect(() => sim.step(idleInput())).not.toThrow();
  });
});
