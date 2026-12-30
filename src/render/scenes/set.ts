import { InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Group, type Material } from 'three';
import { SETS, type Scatter, type SceneSet, type SetId } from '../../data/scenes.ts';
import { createArea, G, SEA, type Area } from '../../sim/world/area.ts';
import { hash2, noise2 } from '../../sim/world/noise.ts';
import { getArea } from '../../sim/world/world.ts';
import { propGeometry, SHADOWLESS, VARIANTS } from '../models/props.ts';
import { CHUNK, meshChunk, WATER_Y } from '../terrain.ts';
import { castPart } from '../voxel.ts';

/** A made-up piece of the world, in the ground, water and plants of the game. It is no map: the simulation never hears of it. */
export class SetView {
  private readonly def: SceneSet;
  private area: Area | null = null;
  private readonly chunks: ReturnType<typeof meshChunk>[] = [];

  constructor(id: SetId) {
    this.def = SETS[id];
  }

  /** All that has to be made for it, one short piece of work at a time. */
  pieces(): (() => void)[] {
    const [w, h] = this.def.size;
    const out: (() => void)[] = [() => void this.land()];
    for (let cy = 0; cy < h / CHUNK; cy++) for (let cx = 0; cx < w / CHUNK; cx++) out.push(() => (this.chunks[cy * Math.ceil(w / CHUNK) + cx] ??= meshChunk(this.land(), cx, cy)));
    for (const s of this.scatter()) for (let v = 0; v < VARIANTS; v++) out.push(() => void propGeometry(s.kind, v));
    return out;
  }

  private scatter = (): readonly Scatter[] => [...(this.def.woods ?? []), ...(this.def.grown ?? [])];

  private land(): Area {
    if (this.area) return this.area;
    const { size: [w, h], bottom, hills, cave } = this.def;
    // The name only has to be one that there is.
    const a = createArea('test', w, h);
    if (cave) {
      const real = getArea(cave.id);
      const rooms = new Uint16Array(w * h);
      for (let z = 0; z < h; z++) {
        const [from, at] = [(z + cave.from[1]) * real.w + cave.from[0], z * w];
        a.height.set(real.height.subarray(from, from + w), at);
        a.ground.set(real.ground.subarray(from, from + w), at);
        rooms.set(real.cave!.rooms.subarray(from, from + w), at);
      }
      for (const [x0, z0, x1, z1] of cave.without) {
        for (let z = z0; z < z1; z++) {
          a.height.fill(SEA, z * w + x0, z * w + x1);
          a.ground.fill(G.wall, z * w + x0, z * w + x1);
        }
      }
      return (this.area = { ...a, cave: { ...real.cave!, rooms } });
    }
    a.height.fill(bottom);
    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const i = z * w + x;
        a.ground[i] = bottom >= SEA ? G[hills[0]!.shore] : G.deep;
        hills.forEach((o, n) => {
          const far = Math.hypot((x + 0.5 - o.at[0]) / o.reach[0], (z + 0.5 - o.at[1]) / o.reach[1]) + (noise2(x * 0.22, z * 0.22, 500 + n) - 0.5) * 2 * (o.rough ?? 0);
          const high = Math.round(bottom + (o.high - bottom) * Math.max(0, Math.min(1, (1 - far) / o.edge)));
          if (far >= 1 || high <= a.height[i]!) return;
          a.height[i] = high;
          a.ground[i] = high < SEA ? (high > SEA - 3 ? G.shallow : G.deep) : G[high < SEA + 2 ? o.shore : o.top];
        });
      }
    }
    return (this.area = a);
  }

  /** The ground at a place, or the bottom of the sea, in metres. */
  floor(x: number, z: number): number {
    const a = this.land();
    const at = (v: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor(v)));
    return a.height[at(z, a.h) * a.w + at(x, a.w)]! / 2;
  }

  /** Puts it all into `group`. What `grows` returns takes how far the years have gone, 0 to 1. */
  build(group: Group, ground: Material, water: Material, blocks: Material): { grows(k: number): void } {
    for (const [i, c] of this.chunks.entries()) {
      if (!c) throw new Error(`Piece ${i} of a stage is not made`);
      const land = new Mesh(c.ground, ground);
      land.castShadow = land.receiveShadow = true;
      castPart(land);
      group.add(land);
      if (!c.water) continue;
      const sea = new Mesh(c.water, water);
      sea.renderOrder = 1;
      group.add(sea);
    }
    for (const s of this.def.woods ?? []) this.sow(s, group, blocks)(1);
    const later = (this.def.grown ?? []).map((s) => this.sow(s, group, blocks));
    return { grows: (k) => later.forEach((f) => f(k)) };
  }

  private sow({ kind, n, at, reach, size, clear = [] }: Scatter, group: Group, blocks: Material): (k: number) => void {
    const seed = kind.length * 7 + n;
    const spots: { x: number; z: number; turn: number; size: number; late: number }[] = [];
    for (let i = 0; i < n; i++) {
      const r = Math.sqrt(hash2(i, 1, seed));
      const a = hash2(i, 2, seed) * 2 * Math.PI;
      const [x, z] = [at[0] + Math.cos(a) * r * reach[0], at[1] + Math.sin(a) * r * reach[1]];
      if (this.floor(x, z) < WATER_Y || clear.some(([cx, cz, far]) => Math.hypot(x - cx, z - cz) < far)) continue;
      spots.push({ x, z, turn: hash2(i, 3, seed) * 2 * Math.PI, size: size[0] + (size[1] - size[0]) * hash2(i, 4, seed), late: hash2(i, 5, seed) });
    }
    const meshes = Array.from({ length: VARIANTS }, (_, v) => {
      const mine = spots.filter((_, i) => i % VARIANTS === v);
      const mesh = new InstancedMesh(propGeometry(kind, v), blocks, Math.max(1, mine.length));
      mesh.count = mine.length;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = !SHADOWLESS.has(kind);
      castPart(mesh);
      if (mine.length) group.add(mesh);
      return { mesh, mine };
    });
    return (k) => {
      for (const { mesh, mine } of meshes) {
        mine.forEach((o, i) => {
          // Each has its own year in which it comes up.
          const grown = Math.max(0, Math.min(1, k * 2.2 - o.late * 1.2));
          mesh.setMatrixAt(i, m.compose(p.set(o.x, this.floor(o.x, o.z), o.z), q.setFromAxisAngle(UP, o.turn), s.setScalar(o.size * grown)));
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    };
  }

  /** Gives its room in the graphics memory back. The models stay, and can be drawn again. */
  rest(): void {
    for (const c of this.chunks) for (const g of [c?.ground, c?.water]) g?.dispose();
  }
}

const UP = new Vector3(0, 1, 0);
const m = new Matrix4();
const p = new Vector3();
const q = new Quaternion();
const s = new Vector3();
