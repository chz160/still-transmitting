import { BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial } from 'three';
import { G, SEA, type Area } from '../sim/world/area.ts';
import { hash2, noise2 } from '../sim/world/noise.ts';
import { blockMaterial, patch, uniforms } from './lighting.ts';
import { GROUND, WATER } from './palette.ts';
import { emptyMesh, toGeometry, toLinear, type MeshData } from './voxel.ts';

export const CHUNK = 16;
/** Height of the water surface in metres. */
export const WATER_Y = SEA / 2 - 0.14;

function tileColor(area: Area, sx: number, sy: number, ground: number): [number, number, number] {
  const pal = GROUND[ground]!.top;
  const n = noise2(sx * 0.11, sy * 0.11, 77);
  const r = hash2(sx, sy, 41);
  // Broad patches with a few stray blocks of the neighbouring tone.
  let i = n < 0.38 ? 1 : n > 0.66 ? 2 : 0;
  if (r < 0.14) i = 1;
  else if (r > 0.9) i = 2;
  void area;
  return toLinear(pal[i]!);
}

function push(m: MeshData, p: number[][], n: number[], c: readonly number[], ao: number[]): void {
  const b = m.pos.length / 3;
  p.forEach((v, i) => {
    m.pos.push(v[0]!, v[1]!, v[2]!);
    m.nor.push(n[0]!, n[1]!, n[2]!);
    m.col.push(c[0]! * ao[i]!, c[1]! * ao[i]!, c[2]! * ao[i]!);
    m.glow.push(0);
  });
  if (ao[0]! + ao[2]! < ao[1]! + ao[3]!) m.idx.push(b + 1, b + 2, b + 3, b + 1, b + 3, b);
  else m.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
}

const SHADE = [1, 0.8, 0.66, 0.56];

/** Builds one 16×16 block of ground. Each tile is four small blocks so that the surface has some grain. */
export function meshChunk(area: Area, cx: number, cy: number): { ground: BufferGeometry; water: BufferGeometry | null } {
  const m = emptyMesh();
  const wpos: number[] = [];
  const wcol: number[] = [];
  const wfoam: number[] = [];
  const widx: number[] = [];
  const H = (x: number, y: number) => (x < 0 || y < 0 || x >= area.w || y >= area.h ? -1 : area.height[y * area.w + x]!);
  for (let ty = cy * CHUNK; ty < Math.min(area.h, (cy + 1) * CHUNK); ty++) {
    for (let tx = cx * CHUNK; tx < Math.min(area.w, (cx + 1) * CHUNK); tx++) {
      const i = ty * area.w + tx;
      const h = area.height[i]!;
      const ground = area.ground[i]!;
      const y = h / 2;
      const up = (dx: number, dy: number) => (H(tx + dx, ty + dy) > h ? 1 : 0);
      const n = up(0, -1);
      const s = up(0, 1);
      const w = up(-1, 0);
      const e = up(1, 0);
      const corner = (a: number, b: number, c: number) => SHADE[a && b ? 3 : a + b + c]!;
      const nw = corner(n, w, up(-1, -1));
      const ne = corner(n, e, up(1, -1));
      const sw = corner(s, w, up(-1, 1));
      const se = corner(s, e, up(1, 1));
      const nm = SHADE[n]!;
      const sm = SHADE[s]!;
      const wm = SHADE[w]!;
      const em = SHADE[e]!;
      const grid = [[nw, nm, ne], [wm, 1, em], [sw, sm, se]];
      for (let v = 0; v < 2; v++) {
        for (let u = 0; u < 2; u++) {
          const x0 = tx + u / 2;
          const z0 = ty + v / 2;
          push(
            m,
            [[x0, y, z0], [x0, y, z0 + 0.5], [x0 + 0.5, y, z0 + 0.5], [x0 + 0.5, y, z0]],
            [0, 1, 0],
            tileColor(area, tx * 2 + u, ty * 2 + v, ground),
            [grid[v]![u]!, grid[v + 1]![u]!, grid[v + 1]![u + 1]!, grid[v]![u + 1]!],
          );
        }
      }
      // Sides, one half-metre block at a time.
      const pal = GROUND[ground]!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nh = H(tx + dx, ty + dy);
        for (let k = nh; k < h; k++) {
          const top = k === h - 1;
          for (let u = 0; u < 2; u++) {
            const r = hash2(tx * 2 + u + dx * 7, ty * 2 + k * 13 + dy * 5, 3);
            const base = toLinear(top && ground !== G.cave ? pal.top[r < 0.5 ? 0 : 1] : pal.side);
            const j = 0.78 + r * 0.24;
            const c = [base[0] * j, base[1] * j, base[2] * j];
            const lo = k / 2;
            const hi = lo + 0.5;
            const foot = k === nh ? 0.7 : 1;
            const a = u / 2;
            const b = a + 0.5;
            const q =
              dx === 1 ? [[tx + 1, lo, ty + b], [tx + 1, lo, ty + a], [tx + 1, hi, ty + a], [tx + 1, hi, ty + b]]
              : dx === -1 ? [[tx, lo, ty + a], [tx, lo, ty + b], [tx, hi, ty + b], [tx, hi, ty + a]]
              : dy === 1 ? [[tx + a, lo, ty + 1], [tx + b, lo, ty + 1], [tx + b, hi, ty + 1], [tx + a, hi, ty + 1]]
              : [[tx + b, lo, ty], [tx + a, lo, ty], [tx + a, hi, ty], [tx + b, hi, ty]];
            push(m, q, [dx, 0, dy], c, [foot, foot, 1, 1]);
          }
        }
      }
      if (h < SEA && ground !== G.wall && ground !== G.cave) {
        const land = (dx: number, dy: number) => (H(tx + dx, ty + dy) >= SEA ? 1 : 0);
        const depth = Math.min(1, (SEA - h) / 4);
        const a = toLinear(WATER.shallow);
        const b = toLinear(WATER.deep);
        const c = [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * depth);
        const f = (u: number, v: number) => {
          const sx = u === 0 ? -1 : u === 2 ? 1 : 0;
          const sy = v === 0 ? -1 : v === 2 ? 1 : 0;
          return Math.max(sx ? land(sx, 0) : 0, sy ? land(0, sy) : 0, sx && sy ? land(sx, sy) : 0);
        };
        const base = wpos.length / 3;
        for (let v = 0; v < 3; v++) {
          for (let u = 0; u < 3; u++) {
            wpos.push(tx + u / 2, WATER_Y, ty + v / 2);
            wcol.push(...c);
            wfoam.push(f(u, v));
          }
        }
        for (let v = 0; v < 2; v++) {
          for (let u = 0; u < 2; u++) {
            const o = base + v * 3 + u;
            widx.push(o, o + 3, o + 4, o, o + 4, o + 1);
          }
        }
      }
    }
  }
  let water: BufferGeometry | null = null;
  if (widx.length) {
    water = new BufferGeometry();
    water.setAttribute('position', new BufferAttribute(new Float32Array(wpos), 3));
    water.setAttribute('normal', new BufferAttribute(new Float32Array(wpos.map((_, k) => (k % 3 === 1 ? 1 : 0))), 3));
    water.setAttribute('color', new BufferAttribute(new Float32Array(wcol), 3));
    water.setAttribute('glow', new BufferAttribute(new Float32Array(wfoam), 1));
    water.setIndex(widx);
    water.computeBoundingSphere();
  }
  return { ground: toGeometry(m), water };
}

/** Water uses the `glow` attribute as nearness to land and turns it into moving foam. */
function waterMaterial(): MeshLambertMaterial {
  const mat = patch(new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false }), { cut: false });
  const compile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    const foam = toLinear(WATER.foam).map((v) => v.toFixed(4)).join(', ');
    shader.fragmentShader = shader.fragmentShader
      .replace('outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.25, vGlow);', '')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 cell = floor(vWorld.xz * 4.0) / 4.0;
          float wob = sin(uTime * 0.9 + cell.x * 1.3 + sin(cell.y * 0.9) * 2.0) * 0.5 + 0.5;
          float line = step(1.02, vGlow + wob * 0.34);
          float glint = step(0.985, sin(cell.x * 2.1 + uTime * 0.7) * sin(cell.y * 1.7 - uTime * 0.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${foam}), max(line * 0.9, glint * 0.35));
          diffuseColor.a = mix(diffuseColor.a, 0.95, line);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'st-water';
  return mat;
}

/** Keeps ground meshes for the chunks near the player. */
export class TerrainView {
  readonly group = new Group();
  private chunks = new Map<number, Mesh[]>();
  private mat = blockMaterial();
  private water = waterMaterial();
  private area: Area | null = null;
  private queue: [number, number][] = [];

  /** Returns true if the set of visible chunks changed. */
  update(area: Area, x: number, y: number, radius: number, all = false): boolean {
    let changed = false;
    if (area !== this.area) {
      this.clear();
      this.area = area;
      all = true;
      changed = true;
    }
    const want = new Set<number>();
    const x0 = Math.max(0, Math.floor((x - radius) / CHUNK));
    const x1 = Math.min(Math.ceil(area.w / CHUNK) - 1, Math.floor((x + radius) / CHUNK));
    const y0 = Math.max(0, Math.floor((y - radius) / CHUNK));
    const y1 = Math.min(Math.ceil(area.h / CHUNK) - 1, Math.floor((y + radius) / CHUNK));
    this.queue.length = 0;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        want.add(cy * 1000 + cx);
        if (!this.chunks.has(cy * 1000 + cx)) this.queue.push([cx, cy]);
      }
    }
    for (const [key, meshes] of this.chunks) {
      if (want.has(key)) continue;
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        this.group.remove(mesh);
      }
      this.chunks.delete(key);
      changed = true;
    }
    // One chunk a frame while walking, so that crossing a border never drops a frame.
    for (const [cx, cy] of all ? this.queue : this.queue.slice(0, 1)) {
      this.build(area, cx, cy);
      changed = true;
    }
    return changed;
  }

  private build(area: Area, cx: number, cy: number): void {
    const { ground, water } = meshChunk(area, cx, cy);
    const mesh = new Mesh(ground, this.mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    const list = [mesh];
    if (water) {
      const wm = new Mesh(water, this.water);
      wm.renderOrder = 1;
      list.push(wm);
    }
    for (const o of list) {
      o.matrixAutoUpdate = false;
      this.group.add(o);
    }
    this.chunks.set(cy * 1000 + cx, list);
  }

  clear(): void {
    for (const meshes of this.chunks.values()) {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        this.group.remove(mesh);
      }
    }
    this.chunks.clear();
  }
}

export { uniforms };
