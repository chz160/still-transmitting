import { Group, InstancedMesh, Matrix4, MeshBasicMaterial, OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CAPTURE } from '../../src/data/caves.ts';
import { END } from '../../src/data/endScene.ts';
import { TIME } from '../../src/data/light.ts';
import type { Shot, Track } from '../../src/data/scenes.ts';
import { ELEVATION } from '../../src/render/direction.ts';
import { acrossFrom } from '../../src/render/engine.ts';
import { sproutGeometry, SPROUTS } from '../../src/render/models/ruins.ts';
import { structureGeometry } from '../../src/render/models/structures.ts';
import { Aftermath, endOf } from '../../src/render/scenes/ending.ts';
import { fatesOf } from '../../src/render/scenes/plot.ts';
import { keysOf, numberAt } from '../../src/render/scenes/track.ts';
import { dressOf } from '../../src/render/structures.ts';
import { hashState } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { middleOf } from '../../src/sim/systems/structures.ts';
import { ENDS, type End } from '../helpers/ends.ts';
import { die } from '../helpers/ruins.ts';

/** What the scene of a survivor's end shows is what there was and what there will be, wherever they died. That it plays, stops and leads on is in `tests/e2e/ending.spec.ts`. */

const material = new MeshBasicMaterial();
const TURN = Math.PI / 4;
const names = Object.keys(ENDS) as End[];

function ended(name: End): Sim {
  const sim = ENDS[name]();
  die(sim);
  expect(sim.state.player.defeated).toBe(true);
  return sim;
}
const ending = (sim: Sim) => endOf(sim, { turn: TURN, blocks: material, decor: 1 });
/** All of it made, and put up as the stage does. */
function built(sim: Sim) {
  const { plot, scene, set } = ending(sim);
  const group = new Group();
  for (const make of plot?.pieces() ?? []) make();
  const grows = plot?.build(group, material, material).grows ?? (() => {});
  return { plot, set, scene: scene(), group, grows };
}
/** Where each model stands on the map at this moment, by its shape. */
function shown(group: Group): Map<string, Matrix4[]> {
  const out = new Map<string, Matrix4[]>();
  const root = group.children[0]!;
  root.children.forEach((o) => {
    if (!(o instanceof InstancedMesh) || !o.visible) return;
    const all = out.get(o.geometry.uuid) ?? out.set(o.geometry.uuid, []).get(o.geometry.uuid)!;
    for (let i = 0; i < o.count; i++) {
      const m = new Matrix4();
      o.getMatrixAt(i, m);
      all.push(m);
    }
  });
  return out;
}
/** What the game would show of its own pieces, found by model and place. */
function missing(sim: Sim, all: Map<string, Matrix4[]>, near: { x: number; y: number }, reach: number): string[] {
  return sim.state.structures.filter((s) => s.area === 'island' && Math.hypot(middleOf(s).x - near.x, middleOf(s).y - near.y) < reach).filter((s) => {
    const { look, lean } = dressOf(sim, s);
    const { x, y } = middleOf(s);
    return !(all.get(structureGeometry(look).uuid) ?? []).some(({ elements: e }) => Math.abs(e[12]! - x) < 1e-3 && Math.abs(e[14]! - y) < 1e-3 && Math.abs(e[4]! - lean[0]) < 1e-3 && Math.abs(e[6]! - lean[1]) < 1e-3 && Math.abs(e[5]! - 1) < 1e-3);
  }).map((s) => `${s.kind} ${s.id}`);
}

describe.each(names)('the end of somebody who dies %s', (name) => {
  const sim = ended(name);
  const before = hashState(sim.state);
  const { plot, scene, group, grows, set } = built(sim);
  const [fell, days] = scene.shots as [Shot, Shot | undefined];

  it('changes nothing in the game', () => {
    for (let k = 0; k <= 1; k += 0.1) grows(k);
    expect(hashState(sim.state)).toBe(before);
  });

  it('foresees the very world that is there once the next one has come', () => {
    const after = new Aftermath(sim).get();
    const real = ended(name);
    applyNow(real, [{ type: 'next' }]);
    expect(hashState(after.state)).toBe(hashState(real.state));
  });

  it('is short, begins at the survivor and says nothing', () => {
    const long = scene.shots.reduce((n, s) => n + s.seconds, 0);
    expect(CAPTURE.fall + long).toBeLessThanOrEqual(12);
    expect(CAPTURE.fall + long).toBeLessThanOrEqual(10.5);
    expect(fell).toMatchObject({ set: 'world', alone: true });
    expect(numberAt(fell.camera.near, fell.seconds)).toBeLessThan(numberAt(fell.camera.near, 0) * 0.7);
    for (const s of scene.shots) expect([s.words, s.people, s.jolts]).toEqual([undefined, undefined, undefined]);
  });

  it('lets days go by over the camp, or else over the place where they lie, but not under the ground', () => {
    const cave = sim.area.cave !== undefined;
    const home = sim.state.structures.length > 0;
    if (cave && !home) return expect(days).toBeUndefined();
    expect(set).toBe(home ? 'home' : 'grave');
    const hours = keysOf(days!.time as Track<number>);
    expect(hours.at(-1)![1] - hours[0]![1]).toBeGreaterThan(TIME.day * 1.5);
    for (const [at] of [days!.dark, days!.bright, days!.rain, days!.clouds, days!.growth, days!.time].flatMap((t) => keysOf(t!))) expect(at).toBeLessThanOrEqual(days!.seconds);
    for (const t of [days!.dark, days!.bright, days!.time, days!.growth]) {
      const at = keysOf(t!).map((o) => o[0]);
      expect(at).toEqual([...at].sort((a, b) => a - b));
    }
    for (const h of [...days!.heard!, ...days!.bursts!]) expect(h.at).toBeLessThan(days!.seconds);
  });

  if (!plot) return;

  it('begins with the camp as it stood, and ends with the ruin that is really there', () => {
    const middle = { x: -group.children[0]!.position.x, y: -group.children[0]!.position.z };
    grows(0);
    expect(missing(sim, shown(group), middle, 12)).toEqual([]);
    const real = ended(name);
    applyNow(real, [{ type: 'next' }]);
    grows(1);
    const at = shown(group);
    expect(missing(real, at, middle, 12)).toEqual([]);
    // Nor is anything else left of what stood there.
    const { structures } = real.state;
    const models = new Set(sim.state.structures.flatMap((s) => [dressOf(sim, s).look, dressOf(real, { ...s, ruin: 1 }).look].map((l) => structureGeometry(l).uuid)));
    for (const s of structures) models.add(structureGeometry(dressOf(real, s).look).uuid);
    const standing = [...at].filter(([id]) => models.has(id)).reduce((n, [, all]) => n + all.length, 0);
    expect(standing).toBe(structures.filter((s) => s.area === 'island' && Math.hypot(middleOf(s).x - middle.x, middleOf(s).y - middle.y) < 20).length);
  });

  it('has something grow in a ruin, one after the other and never back again', () => {
    const green = new Set(Array.from({ length: SPROUTS }, (_, i) => sproutGeometry(i).uuid));
    const many = (k: number) => {
      grows(k);
      return [...shown(group)].filter(([id]) => green.has(id)).reduce((n, [, all]) => n + all.length, 0);
    };
    const n = [0, 0.25, 0.5, 0.75, 1].map(many);
    expect(n).toEqual([...n].sort((a, b) => a - b));
    expect(n[0]).toBe(0);
    if (set === 'home') expect(n[4]).toBeGreaterThan(0);
  });

  it('is heard only where it is to be seen, and only a few times', () => {
    const camera = new OrthographicCamera(-11.6, 11.6, 5.25, -5.25, 1, 140);
    expect(days!.heard!.length).toBeLessThanOrEqual(END.heard * 2);
    for (const h of days!.heard!) {
      const [x, y, z] = days!.camera.at as [number, number, number];
      camera.zoom = numberAt(days!.camera.near, h.at);
      camera.position.set(x + Math.sin(TURN) * Math.cos(ELEVATION) * 60, y + Math.sin(ELEVATION) * 60, z + Math.cos(TURN) * Math.cos(ELEVATION) * 60);
      camera.lookAt(x, y, z);
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      const v = plot.spotOf(h.by, new Vector3())!.project(camera);
      expect(Math.max(Math.abs(v.x), Math.abs(v.y)), h.by).toBeLessThan(1);
    }
  });
});

describe('what becomes of the pieces', () => {
  it('is that each of them goes at a time of its own, and what is gone afterwards comes down', () => {
    const sim = ended('in a camp of a hundred pieces in the wood');
    expect(sim.state.structures.length).toBeGreaterThanOrEqual(100);
    const after = new Aftermath(sim).get();
    const fates = fatesOf(sim, after, sim.area);
    expect(fates).toHaveLength(sim.state.structures.length);
    const left = new Set(after.state.structures.map((s) => s.id));
    for (const f of fates) expect(f.falls, `${f.s.kind} ${f.s.id}`).toBe(!left.has(f.s.id));
    expect(fates.some((f) => f.falls)).toBe(true);
    const times = fates.map((f) => f.at!);
    expect(new Set(times).size).toBe(times.length);
    expect(Math.max(...times) + END.decay.overgrows).toBeLessThanOrEqual(1);
  });

  it('is not made any more once nobody wants to see it', () => {
    const { plot } = ending(ended('in a camp'));
    const pieces = plot!.pieces();
    expect(plot!.pieces()).toEqual(pieces);
    plot!.rest();
    for (const make of pieces) make();
    expect(plot!.build(new Group(), material, material).grows(1)).toBeUndefined();
    expect((plot as unknown as { ground: object[] }).ground).toEqual([]);
  });
});

it('nobody who lies there looks as if they stood: they are turned across the picture, but no more than it takes', () => {
  const off = (turn: number) => Math.abs(Math.atan2(Math.sin(turn - TURN), Math.cos(turn - TURN)));
  for (let i = 0; i < 24; i++) {
    const was = (i * Math.PI) / 12;
    const turn = acrossFrom(was, TURN);
    expect(Math.sin(off(turn))).toBeGreaterThan(0.9);
    if (Math.sin(off(was)) > 0.96) expect(off(turn)).toBeCloseTo(off(was), 5);
  }
});
