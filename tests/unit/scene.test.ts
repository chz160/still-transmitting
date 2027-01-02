import { InstancedMesh, Material, Mesh, MeshBasicMaterial, OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { applyPose, restPose, type Pose } from '../../src/render/anim.ts';
import { ELEVATION } from '../../src/render/direction.ts';
import { Figure, KEPT_OUTFIT, personGeometry, PLAYER_OUTFIT, type Outfit } from '../../src/render/models/people.ts';
import { PropsView, type View } from '../../src/render/props.ts';
import { CHUNK, meshChunk, TerrainView, WATER_Y } from '../../src/render/terrain.ts';
import { rangesOf } from '../../src/render/voxel.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { createArea, G } from '../../src/sim/world/area.ts';

describe('terrain', () => {
  const area = createArea('test', 32, 32);
  area.height.fill(4);
  area.ground.fill(G.grass);

  /** Area and triangle count of the faces that point one way. */
  function faces(cx: number, axis: 0 | 1 | 2) {
    const g = meshChunk(area, cx, 0).ground;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    let size = 0;
    let count = 0;
    for (let i = 0; i < g.index!.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(p, g.index!.getX(i + k))) as [Vector3, Vector3, Vector3];
      const cross = b.sub(a).cross(c.sub(a));
      const normal = new Vector3().fromBufferAttribute(n, g.index!.getX(i));
      expect(cross.dot(normal)).toBeGreaterThan(0);
      if (Math.abs(normal.getComponent(axis)) < 0.5) continue;
      size += cross.length() / 2;
      count++;
    }
    return { size, count };
  }

  it('merges flat ground without leaving gaps', () => {
    const { size, count } = faces(0, 1);
    expect(size).toBeGreaterThanOrEqual(CHUNK * CHUNK);
    expect(size).toBeLessThan(CHUNK * CHUNK * 1.02);
    expect(count).toBeLessThan((CHUNK * 2) ** 2 * 2 * 0.6);
  });

  it('builds walls only where the ground drops, and only walls cast shadows', () => {
    expect(rangesOf(meshChunk(area, 1, 1).ground).shadow[1]).toBeGreaterThan(0);
    area.height[8 * 32 + 8] = 6;
    const g = meshChunk(area, 0, 0).ground;
    // A pillar two steps high: 4 sides × 2 steps × 2 blocks, plus the two edges of the map (5 steps down).
    expect(rangesOf(g).shadow).toEqual([0, (4 * 2 * 2 + 2 * CHUNK * 5 * 2) * 6]);
    area.height[8 * 32 + 8] = 4;
  });

  it('darkens the ground at the foot of a cliff', () => {
    area.height[8 * 32 + 8] = 6;
    const g = meshChunk(area, 0, 0).ground;
    const at = (x: number, z: number) => {
      const p = g.getAttribute('position');
      const c = g.getAttribute('color');
      const seen: number[] = [];
      for (let i = 0; i < p.count; i++) if (g.getAttribute('normal').getY(i) > 0.5 && Math.abs(p.getY(i) - 2) < 0.01 && Math.hypot(p.getX(i) - x, p.getZ(i) - z) < 0.01) seen.push(c.getY(i));
      return Math.min(...seen);
    };
    expect(at(8, 7.5)).toBeGreaterThan(0);
    expect(at(8, 8)).toBeLessThan(at(8, 7.5) * 0.9);
    area.height[8 * 32 + 8] = 4;
  });

  it('shades each corner of a tile by the higher ground that touches it, in every arrangement', () => {
    const around = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;
    const small = createArea('test', 3, 3);
    small.ground.fill(G.grass);
    /** Brightness of the middle tile's corners. A merged face is shaded evenly along its length, so its own end will do. */
    const corners = () => {
      const g = meshChunk(small, 0, 0).ground;
      const p = g.getAttribute('position');
      const c = g.getAttribute('color');
      return ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([sx, sz]) => {
        const x = 1.5 + sx * 0.4;
        const z = 1.5 + sz * 0.4;
        for (let q = 0; q < p.count; q += 4) {
          const v = [q, q + 1, q + 2, q + 3];
          const xs = v.map((i) => p.getX(i));
          const zs = v.map((i) => p.getZ(i));
          if (g.getAttribute('normal').getY(q) < 0.5 || Math.min(...xs) > x || Math.max(...xs) < x || Math.min(...zs) > z || Math.max(...zs) < z) continue;
          const ex = sx < 0 ? Math.min(...xs) : Math.max(...xs);
          const ez = sz < 0 ? Math.min(...zs) : Math.max(...zs);
          return c.getY(v.find((i) => p.getX(i) === ex && p.getZ(i) === ez)!);
        }
        throw new Error('no ground there');
      });
    };
    small.height.fill(4);
    const open = corners();
    for (let set = 0; set < 256; set++) {
      const high = (x: number, y: number) => ((set >> around.findIndex(([a, b]) => a === x && b === y)) & 1);
      small.height.fill(4);
      for (const [x, y] of around) if (high(x, y)) small.height[(y + 1) * 3 + x + 1] = 6;
      const shade = corners().map((c, i) => c / open[i]!);
      ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).forEach(([x, y], i) => {
        const want = high(x, 0) && high(0, y) ? 0.56 : [1, 0.8, 0.66][high(x, 0) + high(0, y) + high(x, y)]!;
        expect(shade[i], `corner ${x}, ${y} with higher ground ${set.toString(2)}`).toBeCloseTo(want, 3);
      });
    }
  });
});

describe('ground around the player', () => {
  const { area } = newGame({ seed: 1, peaceful: true });
  /** Everything but the earth that waits inside cliffs, which is the first child. */
  const pieces = (view: TerrainView) => view.group.children.length - 1;

  it('is complete on the first frame of every game, also when the map is the same one', () => {
    const view = new TerrainView();
    const { x, y } = area.spawn;
    expect(view.update(area, x, y, 23)).toBe(true);
    const whole = pieces(view);
    expect(whole).toBeGreaterThan(6);
    // What Engine.setSim does when the player tries again.
    view.clear();
    expect(pieces(view)).toBe(0);
    expect(view.update(area, x, y, 23)).toBe(true);
    expect(pieces(view)).toBe(whole);
    expect(view.update(area, x, y, 23)).toBe(false);
  });

  it('is added a piece at a time while walking', () => {
    const view = new TerrainView();
    const { x, y } = area.spawn;
    view.update(area, x, y, 0);
    const before = pieces(view);
    view.update(area, x, y, 23);
    // One block of ground, and perhaps its water.
    expect(pieces(view) - before).toBeGreaterThan(0);
    expect(pieces(view) - before).toBeLessThanOrEqual(2);
  });

  it('keeps its water when that sinks, and has it meshed anew only where ground comes out of it', () => {
    const basin = createArea('test', 16, 16);
    basin.height.fill(3);
    for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) Object.assign(basin.height, { [y * 16 + x]: x < 8 ? 1 : -1 });
    basin.ground.fill(G.shallow);
    const view = new TerrainView();
    view.flow(basin);
    view.update(basin, 8, 8, 10);
    const water = () => view.group.children[2] as Mesh;
    /** Square metres of it. */
    const wide = () => {
      const g = water().geometry;
      const p = g.getAttribute('position');
      let sum = 0;
      for (let i = 0; i < g.index!.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(p, g.index!.getX(i + k))) as [Vector3, Vector3, Vector3];
        sum += b.sub(a).cross(c.sub(a)).length() / 2;
      }
      return sum;
    };
    expect(wide()).toBeCloseTo(144);
    const at = water().position.y;
    const was = water().geometry;
    view.flow(basin, WATER_Y - 0.2);
    expect(water().geometry).toBe(was);
    expect(water().position.y).toBeCloseTo(at - 0.2);
    // Now the shallow half is dry.
    view.flow(basin, 0.45);
    expect(water().geometry).not.toBe(was);
    expect(wide()).toBeCloseTo(72);
    const low = water().geometry;
    view.flow(basin, 0.1);
    expect(water().geometry).toBe(low);
    view.flow(basin, -0.6);
    expect(view.group.children.length).toBe(2);
    // And it comes back.
    view.flow(basin, WATER_Y);
    expect(wide()).toBeCloseTo(144);
    expect(water().position.y).toBeCloseTo(at);
  });

  it('has earth at foot level inside the cliffs near the player, and nowhere else', () => {
    const hill = createArea('test', 32, 32);
    hill.height.fill(4);
    hill.ground.fill(G.grass);
    const cliff = [[17, 15], [18, 15], [18, 18], [13, 12]] as const;
    for (const [x, y] of [...cliff, [30, 30] as const]) hill.height[y * 32 + x] = 9;
    const view = new TerrainView();
    const laid = () => {
      const g = (view.group.children[0] as Mesh).geometry;
      const p = g.getAttribute('position');
      const out = new Set<string>();
      for (let i = 0; i < g.drawRange.count; i += 6) {
        const v = [0, 1, 2, 5].map((k) => new Vector3().fromBufferAttribute(p, g.index!.getX(i + k)));
        const mid = v.reduce((a, b) => a.clone().add(b)).divideScalar(4);
        expect(v[1]!.clone().sub(v[0]!).cross(v[2]!.clone().sub(v[0]!)).y).toBeCloseTo(1);
        expect(mid.y).toBeCloseTo(2);
        out.add(`${mid.x - 0.5},${mid.z - 0.5}`);
      }
      return out;
    };
    const wanted = new Set(cliff.map(String));
    view.update(hill, 15.5, 15.5, 10);
    expect(laid()).toEqual(wanted);
    view.update(hill, 5.5, 25.5, 10);
    expect(laid().size).toBe(0);
    view.update(hill, 15.5, 15.5, 10);
    expect(laid()).toEqual(wanted);
  });
});

interface Inside {
  items: { x: number; y: number; z: number; r: number; h: number; i: number; node: object | null; batch: { seen: number } }[];
}

describe('culling', () => {
  const sim = newGame({ seed: 1, peaceful: true });
  const props = new PropsView(new Material());
  const at = { x: 35.5, z: 29.5 };
  props.refill(sim, sim.area, at.x, at.z, 23);
  const { items } = props as unknown as Inside;
  const view: View = { x: at.x, y: 2, z: at.z, yaw: 0, halfW: 11.7, halfH: 5.25, leanX: -0.4, leanZ: -0.6 };

  it('draws everything on the screen from every direction, and little else', () => {
    for (let turn = 0; turn < 8; turn++) {
      view.yaw = (turn * Math.PI) / 4;
      props.cull(view);
      const cam = new OrthographicCamera(-view.halfW, view.halfW, view.halfH, -view.halfH, 1, 140);
      cam.position.set(view.x + Math.sin(view.yaw) * Math.cos(ELEVATION) * 60, view.y + Math.sin(ELEVATION) * 60, view.z + Math.cos(view.yaw) * Math.cos(ELEVATION) * 60);
      cam.lookAt(view.x, view.y, view.z);
      cam.updateMatrixWorld();
      let onScreen = 0;
      for (const it of items) {
        const shows = [0, 0.5, 1].some((k) => {
          const p = new Vector3(it.x, it.y + it.h * k, it.z).project(cam);
          return Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
        });
        if (!shows) continue;
        onScreen++;
        expect(it.i >= 0 && it.i < it.batch.seen).toBe(true);
      }
      expect(onScreen).toBeGreaterThan(50);
      expect(props.drawn.seen).toBeLessThan(items.length * 0.6);
    }
  });

  it('keeps trees just out of view whose shadows fall into it', () => {
    view.yaw = Math.PI / 4;
    props.cull(view);
    const long = props.drawn.casting;
    view.leanX = view.leanZ = 0;
    props.cull(view);
    expect(long).toBeGreaterThan(props.drawn.casting);
  });

  it('lends the shadow map everything that casts, then goes back to what is on the screen', () => {
    Object.assign(view, { yaw: Math.PI / 4, leanX: -0.4, leanZ: -0.6 });
    props.cull(view);
    let more = 0;
    for (const mesh of props.group.children as InstancedMesh[]) {
      if (!mesh.castShadow) continue;
      const g = mesh.geometry;
      const count = mesh.count;
      const range = { ...g.drawRange };
      const call = (f: 'onBeforeShadow' | 'onAfterShadow') => (mesh[f] as (...a: unknown[]) => void)(null, null, null, null, g, null, null);
      call('onBeforeShadow');
      expect(mesh.count).toBeGreaterThanOrEqual(count);
      more += mesh.count - count;
      expect(g.drawRange).not.toEqual(range);
      call('onAfterShadow');
      expect(mesh.count).toBe(count);
      expect(g.drawRange).toEqual(range);
    }
    expect(more).toBe(props.drawn.casting);
    expect(more).toBeGreaterThan(0);
  });

  it('draws less grass at lower settings, and never fewer trees', () => {
    const count = (density: number) => {
      props.density = density;
      props.refill(sim, sim.area, at.x, at.z, 23);
      return [items.filter((it) => !it.node).length, items.filter((it) => it.node).length] as const;
    };
    const [none, half, full] = [count(0), count(0.5), count(1)];
    expect(none[0]).toBe(0);
    expect(half[0] / full[0]).toBeGreaterThan(0.4);
    expect(half[0] / full[0]).toBeLessThan(0.6);
    expect(none[1]).toBe(full[1]);
  });

  it('swaps a felled tree for a stump', () => {
    const tree = items.find((it) => it.node && 'kind' in it.node && it.node.kind === 'pine')!;
    const node = tree.node as { tile: number };
    const before = tree.h;
    sim.state.nodes.test = { [node.tile]: { back: 1e9 } };
    props.refill(sim, sim.area, at.x, at.z, 23);
    expect(tree.h).toBeLessThan(before / 4);
    sim.state.nodes = {};
    props.refill(sim, sim.area, at.x, at.z, 23);
    expect(tree.h).toBeCloseTo(before);
  });
});

describe('poses', () => {
  /** Lowest and highest point of a posed figure standing at the origin. */
  function extent(f: Figure, p: Pose): [number, number] {
    applyPose(f, p);
    f.mesh.updateMatrixWorld(true);
    const pos = f.mesh.geometry.getAttribute('position');
    const bone = f.mesh.geometry.getAttribute('skinIndex');
    const v = new Vector3();
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(f.bones[bone.getX(i)]!.matrixWorld);
      lo = Math.min(lo, v.y);
      hi = Math.max(hi, v.y);
    }
    return [lo, hi];
  }
  const cases: Record<string, (t: number) => Partial<Pose>> = {
    idle: (t) => ({ time: t * 9 }),
    walk: (t) => ({ speed: 3.5, stride: t * 7 }),
    run: (t) => ({ speed: 5.6, stride: t * 7 }),
    chop: (t) => ({ swing: t, swingKind: 'chop', holding: true }),
    slash: (t) => ({ swing: t, swingKind: 'slash', holding: true }),
    hurt: (t) => ({ hurt: t * 0.3 }),
    windup: (t) => ({ windup: t, kept: true }),
    dodge: (t) => ({ dodge: t }),
    down: (t) => ({ down: t }),
  };

  it.each(Object.keys(cases))('%s keeps the figure on the ground and in one piece', (name) => {
    for (const outfit of [PLAYER_OUTFIT, KEPT_OUTFIT.watcher] as Outfit[]) {
      const f = new Figure(personGeometry(outfit), new MeshBasicMaterial(), outfit);
      const stand = extent(f, restPose())[1];
      for (let k = 0; k <= 24; k++) {
        const [lo, hi] = extent(f, { ...restPose(), ...cases[name]!(k / 24) });
        expect(lo, `${name} at ${k}/24`).toBeGreaterThan(-0.2);
        expect(lo, `${name} at ${k}/24`).toBeLessThan(0.3);
        expect(hi, `${name} at ${k}/24`).toBeLessThan(stand + 0.8);
        if (name === 'down' && k === 24) expect(hi).toBeLessThan(stand * 0.55);
      }
    }
  });

  it('moves the limbs: no two poses look alike', () => {
    const f = new Figure(personGeometry(PLAYER_OUTFIT), new MeshBasicMaterial(), PLAYER_OUTFIT);
    const looks = Object.values(cases).map((make) => {
      applyPose(f, { ...restPose(), ...make(0.4) });
      return f.bones.map((b) => b.rotation.toArray().slice(0, 3).map((n) => (n as number).toFixed(1)).join()).join('|');
    });
    expect(new Set(looks).size).toBe(looks.length);
  });
});
