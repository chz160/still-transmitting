import { type BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, type Object3D, OrthographicCamera, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CAPTURE } from '../../src/data/caves.ts';
import { END, END_OF_FIRE, endAt } from '../../src/data/endScene.ts';
import { SITES } from '../../src/data/island.ts';
import { ITEM_IDS, ITEMS } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import type { Shot, Track } from '../../src/data/scenes.ts';
import { ELEVATION } from '../../src/render/direction.ts';
import { acrossFrom } from '../../src/render/engine.ts';
import { lostPackGeometry, openedPackGeometry } from '../../src/render/models/caves.ts';
import { once } from '../../src/render/models/once.ts';
import { journalGeometry, markerGeometry, shroudGeometry, sproutGeometry, SPROUTS } from '../../src/render/models/ruins.ts';
import { flameGeometry, structureGeometry } from '../../src/render/models/structures.ts';
import { dropGeometry, dropTurn } from '../../src/render/models/tools.ts';
import { Remains } from '../../src/render/remains.ts';
import { Aftermath, endOf } from '../../src/render/scenes/ending.ts';
import { fatesOf } from '../../src/render/scenes/plot.ts';
import { keysOf, numberAt } from '../../src/render/scenes/track.ts';
import { dressOf } from '../../src/render/structures.ts';
import { hashState } from '../../src/sim/save.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { burning, middleOf } from '../../src/sim/systems/structures.ts';
import type { Drop } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { clear } from '../helpers/build.ts';
import { ENDS, type End } from '../helpers/ends.ts';
import { die, plant } from '../helpers/ruins.ts';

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
/** Everything of the kinds that the dead leave: bags, cloths, books and markers, and what grows in a ruin. */
const OPENED = once('opened pack', openedPackGeometry).uuid;
const LEFT = [once('lost pack', lostPackGeometry), once('opened pack', openedPackGeometry), shroudGeometry(), journalGeometry(), markerGeometry()].map((g) => g.uuid);
const GREEN = Array.from({ length: SPROUTS }, (_, i) => sproutGeometry(i).uuid);
const FLAME = once('scene flame', flameGeometry).uuid;
/** What the game draws of that near a place, and what the scene does, in the same words. */
const lying = (sim: Sim, near: { x: number; y: number }, reach: number, kinds: string[]) =>
  new Remains().parts(sim, () => true).filter((p) => Math.hypot(p.x - near.x, p.z - near.y) < reach && kinds.includes(p.geometry.uuid)).map((p) => `${p.geometry.uuid} ${p.x.toFixed(2)} ${p.y.toFixed(2)} ${p.z.toFixed(2)}`).sort();
const laid = (all: Map<string, Matrix4[]>, near: { x: number; y: number }, reach: number, kinds: string[]) =>
  kinds.flatMap((id) => (all.get(id) ?? []).map((m) => [id, m] as const)).filter(([, { elements: e }]) => Math.hypot(e[12]! - near.x, e[14]! - near.y) < reach && e[5]! > 0.99)
    .map(([id, { elements: e }]) => `${id} ${e[12]!.toFixed(2)} ${e[13]!.toFixed(2)} ${e[14]!.toFixed(2)}`).sort();

const LOOSE = new Set(ITEM_IDS.map((id) => dropGeometry(id).uuid));
/** Every corner of a model that stands like this. */
const corners = (g: BufferGeometry, m: Matrix4): Vector3[] => {
  const p = g.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i).applyMatrix4(m));
};
/** Where a loose thing lies in the game, as the engine draws it. */
const layAt = (sim: Sim, d: Drop) => new Matrix4().makeRotationY(dropTurn(d.id)).setPosition(d.x, heightAt(sim.area, Math.floor(d.x), Math.floor(d.y)) / 2, d.y);
/** What of these loose things is not there, and how many corners of others are. */
function looseIn(group: Group, sim: Sim, all: Drop[]): { missing: string[]; others: number } {
  const there = group.children[0]!.children.flatMap((o) => {
    if (o instanceof InstancedMesh) return o.visible && LOOSE.has(o.geometry.uuid) ? Array.from({ length: o.count }, (_, i) => new Matrix4().fromArray(o.instanceMatrix.array, i * 16)).flatMap((m) => corners(o.geometry, m)) : [];
    return o instanceof Mesh && o.name === 'loose' ? corners(o.geometry, new Matrix4()) : [];
  });
  const models = all.map((d) => ({ d, at: corners(dropGeometry(d.item), layAt(sim, d)) }));
  return {
    missing: models.filter(({ at }) => !at.every((p) => there.some((o) => o.distanceTo(p) < 1e-3))).map(({ d }) => `${d.item} ${d.id}`),
    others: there.length - models.reduce((n, { at }) => n + at.length, 0),
  };
}

/** What grows there, and what else of the map can be in the way: the ground and the landmarks. */
const plants = (group: Group) => group.children[0]!.children.filter((o) => o instanceof Group);
const land = (group: Group) => group.children[0]!.children.filter((o) => o instanceof Mesh && !(o instanceof InstancedMesh) && o.name !== 'loose');
/** How much of one that stands or lies there the camera sees past those, from places all over it. */
function open(group: Group, before: Object3D[], turn: number, geometry: string | BufferGeometry, matrix: Matrix4): number {
  const root = group.children[0]!;
  const model = typeof geometry === 'string' ? root.children.find((o): o is InstancedMesh => o instanceof InstancedMesh && o.geometry.uuid === geometry)!.geometry : geometry;
  const { boundingBox: box } = (model.computeBoundingBox(), model);
  const way = new Vector3(Math.sin(turn) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(turn) * Math.cos(ELEVATION));
  let [seen, all] = [0, 0];
  for (const x of [0.1, 0.5, 0.9]) for (const y of [0.5, 1]) for (const z of [0.1, 0.5, 0.9]) {
    const at = new Vector3(x, y, z).multiply(box!.getSize(new Vector3())).add(box!.min).applyMatrix4(matrix).applyMatrix4(root.matrixWorld);
    const ray = new Raycaster(at.clone().addScaledVector(way, 40), way.clone().negate(), 0, 39.9);
    all++;
    if (!ray.intersectObjects(before, true).length) seen++;
  }
  return seen / all;
}

/** What the game would show of its own pieces, found by model, place and the way that it is turned. */
function missing(sim: Sim, all: Map<string, Matrix4[]>, near: { x: number; y: number }, reach: number): string[] {
  return sim.state.structures.filter((s) => s.area === 'island' && Math.hypot(middleOf(s).x - near.x, middleOf(s).y - near.y) < reach).filter((s) => {
    const { look, lean } = dressOf(sim, s);
    const { x, y } = middleOf(s);
    const [cos, sin] = ([[1, 0], [0, -1], [-1, 0], [0, 1]] as const)[s.rot];
    return !(all.get(structureGeometry(look).uuid) ?? []).some(({ elements: e }) => Math.abs(e[12]! - x) < 1e-3 && Math.abs(e[14]! - y) < 1e-3 && Math.abs(e[4]! - lean[0]) < 1e-3 && Math.abs(e[6]! - lean[1]) < 1e-3 && Math.abs(e[5]! - 1) < 1e-3
      && Math.abs(e[0]! - cos) < 1e-3 && Math.abs(e[8]! - sin) < 1e-3);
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
  const middle = { x: -group.children[0]!.position.x, y: -group.children[0]!.position.z };

  it('begins with the camp as it stood, and ends with the ruin that is really there', () => {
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

  it('ends with everything there that the dead have left, where the next one will find it, and with nothing else', () => {
    const real = ended(name);
    applyNow(real, [{ type: 'next' }]);
    grows(1);
    for (const kinds of [LEFT, GREEN]) expect(laid(shown(group), middle, 12, kinds)).toEqual(lying(real, middle, 12, kinds));
    if (set === 'home') return;
    // For somebody who has built nothing that is all that there is to see: the cloth, the book, and the bag if they had anything.
    expect(laid(shown(group), middle, END.around + 1.5, LEFT).length).toBeGreaterThanOrEqual(sim.state.player.pack.length ? 3 : 2);
    grows(0);
    expect(laid(shown(group), middle, 12, LEFT)).toEqual(lying(real, middle, 12, LEFT));
  });

  it('begins with everything that lies loose there, and ends with what does afterwards, each in its place', () => {
    const real = ended(name);
    applyNow(real, [{ type: 'next' }]);
    for (const [k, o] of [[0, sim], [1, real]] as const) {
      grows(k);
      expect(looseIn(group, sim, o.state.drops.filter((d) => d.area === 'island' && Math.hypot(d.x - middle.x, d.y - middle.y) < 12)), `at ${k}`).toEqual({ missing: [], others: 0 });
    }
  });

  it('has nothing grow that is not there afterwards, one after the other and never back again', () => {
    const many = (k: number) => {
      grows(k);
      return GREEN.reduce((n, id) => n + (shown(group).get(id)?.length ?? 0), 0);
    };
    const n = [0, 0.25, 0.5, 0.75, 1].map(many);
    expect(n).toEqual([...n].sort((a, b) => a - b));
    expect(n[0]).toBe(lying(sim, middle, 20, GREEN).length);
  });

  it('has the fire burn until it is out, and its light with it', () => {
    const fires = sim.state.structures.filter((s) => s.area === 'island' && burning(sim, s));
    const flames = (k: number) => (grows(k), shown(group).get(FLAME)?.length ?? 0);
    expect(flames(0)).toBe(fires.length);
    for (const k of [END_OF_FIRE, 0.5, 1]) expect(flames(k)).toBe(0);
    const lamp = days!.lamps!.find((l) => l.id === 'fire');
    expect(lamp !== undefined).toBe(fires.some((s) => s.kind === 'campfire'));
    if (!lamp) return;
    const power = lamp.power as Track<number>;
    expect(numberAt(power, endAt(0))).toBe(1);
    for (const k of [END_OF_FIRE, 0.5, 1]) expect(numberAt(power, endAt(k))).toBe(0);
  });

  it('is not hidden behind trees, slopes or landmarks, neither as it was nor as it will be', () => {
    group.updateMatrixWorld(true);
    const turn = days!.camera.turn as number;
    const models = (o: Sim) => new Set(o.state.structures.map((s) => structureGeometry(dressOf(o, s).look).uuid));
    const real = ended(name);
    applyNow(real, [{ type: 'next' }]);
    for (const [k, o] of [[0, sim], [1, real]] as const) {
      grows(k);
      const pieces = models(o);
      const past: number[] = [];
      for (const [id, all] of shown(group)) {
        if (!pieces.has(id) && !LEFT.includes(id)) continue;
        for (const m of all) {
          if (Math.hypot(m.elements[12]! - middle.x, m.elements[14]! - middle.y) > (END.fits / numberAt(days!.camera.near, 9)) * 0.9) continue;
          expect(open(group, plants(group), turn, id, m), `at ${k}, ${m.elements[12]} ${m.elements[14]}`).toBeGreaterThan(0.6);
          past.push(open(group, land(group), turn, id, m));
        }
      }
      for (const d of o.state.drops) {
        if (d.area !== 'island' || Math.hypot(d.x - middle.x, d.y - middle.y) > (END.fits / numberAt(days!.camera.near, 9)) * 0.9) continue;
        expect(open(group, plants(group), turn, dropGeometry(d.item), layAt(sim, d)), `at ${k}, ${d.item}`).toBeGreaterThan(0.6);
      }
      // A hut that somebody has built a wall around hides a part of it, and that is how it is.
      expect(past.filter((o) => o > 0.6).length / past.length).toBeGreaterThan(0.7);
    }
  });

  it('is heard only where it is to be seen, and only a few times', () => {
    const camera = new OrthographicCamera(-11.6, 11.6, 5.25, -5.25, 1, 140);
    expect(days!.heard!.length).toBeLessThanOrEqual(END.heard * 2);
    const turn = days!.camera.turn as number;
    for (const h of days!.heard!) {
      const [x, y, z] = days!.camera.at as [number, number, number];
      camera.zoom = numberAt(days!.camera.near, h.at);
      camera.position.set(x + Math.sin(turn) * Math.cos(ELEVATION) * 60, y + Math.sin(ELEVATION) * 60, z + Math.cos(turn) * Math.cos(ELEVATION) * 60);
      camera.lookAt(x, y, z);
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      const v = plot.spotOf(h.by, new Vector3())!.project(camera);
      expect(Math.max(Math.abs(v.x), Math.abs(v.y)), h.by).toBeLessThan(1);
    }
  });
});

describe('what the ends above are there for', () => {
  const after = (name: End) => {
    const sim = ended(name);
    const [was, there] = [structuredClone(sim.state), built(sim)];
    return { was, will: new Aftermath(sim).get().state, ...there };
  };

  it('is key gear that falls out of a box: it lies there as soon as the box is gone, and not while that still stands', () => {
    const { was, will, group, grows } = after('in a camp with key gear in its boxes and things lying about');
    const boxes = was.structures.filter((s) => s.box?.some((o) => ITEMS[o.item].required));
    const fell = will.drops.filter((d) => ITEMS[d.item].required);
    expect(fell.length).toBeGreaterThan(0);
    expect(fell.length).toBeLessThan(boxes.length);
    expect(was.drops.some((d) => d.item === 'modulator')).toBe(true);
    expect(will.drops.some((d) => d.item === 'modulator')).toBe(false);
    const sim = ended('in a camp with key gear in its boxes and things lying about');
    const fates = fatesOf(sim, new Aftermath(sim).get(), sim.area);
    const many = (item: Drop['item'], k: number) => (grows(k), shown(group).get(dropGeometry(item).uuid)?.length ?? 0);
    for (const d of fell) {
      const box = boxes.find((s) => s.box!.some((o) => o.item === d.item))!;
      const at = fates.find((f) => f.s.id === box.id)!.at!;
      expect([many(d.item, 0), many(d.item, at), many(d.item, at + END.decay.falls + 0.01)], d.item).toEqual([0, 0, 1]);
    }
    expect([many('modulator', 0), many('modulator', 0.4), many('modulator', 1)]).toEqual([1, 1, 0]);
  });

  it('is an opened pack beside one that is tied up, and each looks like what it is', () => {
    const { group, grows } = after('in a camp with a pack that is still tied up, and one that has been opened');
    for (const k of [0, 1]) {
      grows(k);
      expect(shown(group).get(OPENED), `at ${k}`).toHaveLength(1);
    }
  });

  it('is a ruin that stays as it is, in the same picture as a camp that becomes one', () => {
    const { was, will, group, grows } = after('in a small camp beside that of somebody before them');
    const old = was.structures.filter((s) => s.ruin !== undefined);
    expect(old.length).toBeGreaterThan(10);
    expect(will.structures.filter((s) => s.ruin === 1)).toEqual(old);
    expect(will.structures.some((s) => s.ruin === 2)).toBe(true);
    const theirs = ended('in a small camp beside that of somebody before them');
    theirs.state.structures = theirs.state.structures.filter((s) => s.ruin !== undefined);
    for (const k of [0, 0.3, 0.6, 1]) {
      grows(k);
      expect(missing(theirs, shown(group), { x: old[0]!.x, y: old[0]!.y }, 20), `at ${k}`).toEqual([]);
    }
  });

  it('is a gate at a corner that is in line with the one wall that is left to it', () => {
    const { was, will } = after('in a camp with gates at corners');
    const way = new Map(was.structures.map((s) => [s.id, s.rot]));
    expect(will.structures.filter((s) => s.kind === 'gate' && s.rot !== way.get(s.id)).length).toBeGreaterThan(0);
  });

  it('is an old ruin whose gate turns because a wall beside it falls, and so does not stay as it is', () => {
    const sim = newGame({ seed: 5, area: 'island', peaceful: true });
    const { x, y } = SITES.find((s) => s.region === 'fen')!;
    clear(sim, x, y, 4);
    const gate = plant(sim, 'gate', x, y, { ruin: 1 });
    const old = plant(sim, 'wall', x, y - 1, { ruin: 1 });
    const own = plant(sim, 'wall', x - 1, y);
    sim.base.refresh();
    const will = structuredClone(sim.state);
    will.structures = will.structures.filter((s) => s.id !== own.id);
    const fates = fatesOf(sim, new Sim(will), sim.area);
    expect([gate.rot, will.structures.find((s) => s.id === gate.id)!.rot]).toEqual([0, 1]);
    const fate = (id: number) => fates.find((f) => f.s.id === id)!;
    expect(fate(old.id)).toMatchObject({ at: null, falls: false });
    expect(fate(gate.id)).toMatchObject({ at: expect.any(Number) as number, falls: false });
  });

  it('is a camp whose owner lies somewhere else, so that only the pieces themselves say which trees are in the way', () => {
    const { was, will, plot } = after('far from their camp, which stands among trees');
    const [f] = will.fallen;
    expect(Math.min(...was.structures.map((s) => Math.hypot(s.x - f!.x, s.y - f!.y)))).toBeGreaterThan(40);
    expect(plot).not.toBeNull();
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
