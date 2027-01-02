import { BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial } from 'three';
import { CAVES } from '../data/caves.ts';
import { G, HAZARD_GROUND, SEA, type Area } from '../sim/world/area.ts';
import { hash2, noise2 } from '../sim/world/noise.ts';
import { blockMaterial, patch, SPLASHES } from './lighting.ts';
import { GROUND, WATER } from './palette.ts';
import { block } from './prepare.ts';
import { castPart, emptyMesh, setRanges, shade, toGeometry, toLinear, type MeshData } from './voxel.ts';
import { floorOf, sunkOf } from './sunk.ts';

export const CHUNK = 16;

/** A piece of a map, in metres. */
export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
/** The chunks around a point, from the first to the last in x, and then in y. With `also` those of that piece too, and all that lies between. */
export const chunksOf = (x: number, y: number, radius: number, also: Box | null): [number, number, number, number] => [
  Math.max(0, Math.floor(Math.min(x - radius, also?.x0 ?? Infinity) / CHUNK)), Math.floor(Math.max(x + radius, also?.x1 ?? 0) / CHUNK),
  Math.max(0, Math.floor(Math.min(y - radius, also?.y0 ?? Infinity) / CHUNK)), Math.floor(Math.max(y + radius, also?.y1 ?? 0) / CHUNK),
];
/** Height of the water surface in metres. */
export const WATER_Y = SEA / 2 - 0.14;

/** What a pit in the bed of a basin is lined with. It has no ground of its own in the map, only these colours. */
const LINED = 31;
const LINING = -0.28;
/** Each cave has a rock of its own. */
function coloursOf({ cave }: Area): typeof GROUND {
  if (!cave) return GROUND;
  const { floor, rock, hazard } = CAVES[cave.id].look;
  const lined = { top: floor.top.map((c) => shade(c, LINING)), side: shade(floor.side, LINING) };
  return { ...GROUND, ...(cave.hazard && hazard && { [HAZARD_GROUND[cave.hazard.id]]: hazard }), [G.cave]: { top: [...floor.top, floor.worn], side: floor.side }, [G.wall]: rock, [LINED]: lined };
}
/** The tone of a doorway: the floor is worn there, so that one can see where a room goes on while the next one is black. */
const WORN = 3;
const isWorn = ({ cave }: Area, tile: number, sx: number, sy: number) => {
  const bits = cave?.rooms[tile] ?? 0;
  return (bits & (bits - 1)) !== 0 && hash2(sx, sy, 47) < 0.8;
};

/** Which of a ground's three tones a half-metre block has. */
function tone(sx: number, sy: number): number {
  const n = noise2(sx * 0.11, sy * 0.11, 77);
  const r = hash2(sx, sy, 41);
  // Broad patches with a few stray blocks of the neighbouring tone.
  const i = n < 0.38 ? 1 : n > 0.66 ? 2 : 0;
  return r < 0.14 ? 1 : r > 0.9 ? 2 : i;
}

/** Planks: every other row of blocks is a dark one, and some of the rest are new. */
const board = (sx: number, sy: number) => (sx % 2 ? 1 : hash2(sx, sy >> 2, 43) < 0.25 ? 2 : 0);

/** Which of its three colours a block has. The bottom of the sea is all one, because nobody sees it and there is a lot of it. */
const shadeOf = (ground: number, sx: number, sy: number) => (ground === G.deep ? 0 : ground === G.plank ? board(sx, sy) : tone(sx, sy));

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
/** What is left of the colours of rock where water has stood. */
const TIDE = [0.5, 0.72, 0.62];
/** Blocks along one side of a chunk. */
const N = CHUNK * 2;
/** Merged tops overlap by a hair, so that no gaps show where a long edge meets two short ones. */
const LAP = 0.002;

/** Merges neighbouring tops that look the same. Cells hold a packed look, or -1. */
function mergeTops(m: MeshData, colours: typeof GROUND, look: Int32Array, x0: number, z0: number): void {
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; ) {
      const l = look[j * N + i]!;
      if (l < 0) {
        i++;
        continue;
      }
      const [nw, sw, se, ne] = [l & 3, (l >> 2) & 3, (l >> 4) & 3, (l >> 6) & 3];
      let run = 1;
      let rows = 1;
      // Shading may run along merged blocks but never fade across them.
      if (nw === ne && sw === se) while (i + run < N && look[j * N + i + run] === l) run++;
      if (nw === sw && ne === se) {
        grow: while (j + rows < N) {
          for (let k = 0; k < run; k++) if (look[(j + rows) * N + i + k] !== l) break grow;
          rows++;
        }
      }
      for (let b = 0; b < rows; b++) look.fill(-1, (j + b) * N + i, (j + b) * N + i + run);
      const y = ((l >> 15) - 128) / 4;
      const xa = x0 + i / 2 - LAP;
      const xb = x0 + (i + run) / 2 + LAP;
      const za = z0 + j / 2 - LAP;
      const zb = z0 + (j + rows) / 2 + LAP;
      const c = toLinear(colours[(l >> 8) & 31]!.top[(l >> 13) & 3]!);
      push(m, [[xa, y, za], [xa, y, zb], [xb, y, zb], [xb, y, za]], [0, 1, 0], c, [SHADE[nw]!, SHADE[sw]!, SHADE[se]!, SHADE[ne]!]);
      i += run;
    }
  }
}

/** The deeper the bottom, the darker. */
function waterColor(h: number, ground: number): number[] {
  if (ground === G.chill) return toLinear(WATER.black);
  const depth = Math.min(1, (SEA - h) / 4);
  const a = toLinear(WATER.shallow);
  const b = toLinear(WATER.deep);
  return a.map((v, k) => v + (b[k]! - v) * depth);
}

/** In half-metre steps, as in the map, but as it is drawn. */
const highOf = (area: Area) => (x: number, y: number) => (x < 0 || y < 0 || x >= area.w || y >= area.h ? -1 : floorOf(area, y * area.w + x) * 2);

/** Builds one 16×16 block of ground. Each tile is four small blocks so that the surface has some grain. `shore` is for its water (`meshWater`). */
export function meshChunk(area: Area, cx: number, cy: number, shore = SEA): { ground: BufferGeometry; water: BufferGeometry | null } {
  const m = emptyMesh();
  const colours = coloursOf(area);
  const look = new Int32Array(N * N).fill(-1);
  const sunk = sunkOf(area);
  const pit = area.cave?.pit;
  const H = highOf(area);
  for (let ty = cy * CHUNK; ty < Math.min(area.h, (cy + 1) * CHUNK); ty++) {
    for (let tx = cx * CHUNK; tx < Math.min(area.w, (cx + 1) * CHUNK); tx++) {
      const i = ty * area.w + tx;
      const h = H(tx, ty);
      const ground = pit?.has(i) ? LINED : area.ground[i]!;
      const up = (dx: number, dy: number) => (H(tx + dx, ty + dy) > h ? 1 : 0);
      const n = up(0, -1);
      const s = up(0, 1);
      const w = up(-1, 0);
      const e = up(1, 0);
      const corner = (a: number, b: number, c: number) => (a && b ? 3 : a + b + c);
      const nw = corner(n, w, up(-1, -1));
      const ne = corner(n, e, up(1, -1));
      const sw = corner(s, w, up(-1, 1));
      const se = corner(s, e, up(1, 1));
      const grid = [[nw, n, ne], [w, 0, e], [sw, s, se]];
      for (let v = 0; v < 2; v++) {
        for (let u = 0; u < 2; u++) {
          const shades = grid[v]![u]! | (grid[v + 1]![u]! << 2) | (grid[v + 1]![u + 1]! << 4) | (grid[v]![u + 1]! << 6);
          look[((ty - cy * CHUNK) * 2 + v) * N + (tx - cx * CHUNK) * 2 + u] = shades | (ground << 8) | ((isWorn(area, i, tx * 2 + u, ty * 2 + v) ? WORN : shadeOf(ground, tx * 2 + u, ty * 2 + v)) << 13) | ((h * 2 + 128) << 15);
        }
      }
      // Sides, one half-metre block at a time.
      const pal = colours[ground]!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nh = H(tx + dx, ty + dy);
        // Where water has stood the rock is dark and green, to a hand over it.
        const damp = sunk?.wet[i + dx + dy * area.w] === 1 ? sunk.surface + 0.3 : pit && nh < SEA ? WATER_Y : -Infinity;
        for (let k = nh; k < h; k++) {
          const top = k >= h - 1;
          for (let u = 0; u < 2; u++) {
            const r = hash2(tx * 2 + u + dx * 7, ty * 2 + Math.floor(k) * 13 + dy * 5, 3);
            const base = toLinear(top && ground !== G.cave ? pal.top[r < 0.5 ? 0 : 1] : pal.side);
            const j = 0.78 + r * 0.24;
            const tide = k / 2 < damp ? TIDE : [1, 1, 1];
            const c = [base[0] * j * tide[0]!, base[1] * j * tide[1]!, base[2] * j * tide[2]!];
            const lo = k / 2;
            const hi = Math.min(lo + 0.5, h / 2);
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
    }
  }
  // Flat ground hides nothing from the sun, so only the sides go into the shadow map. They come first in the index.
  const sides = m.idx.length;
  mergeTops(m, colours, look, cx * CHUNK, cy * CHUNK);
  const geometry = toGeometry(m);
  setRanges(geometry, { main: [0, m.idx.length], whole: [0, m.idx.length], shadow: [0, sides] });
  return { ground: geometry, water: meshWater(area, cx, cy, shore) };
}

/**
 * The water over the same block. Where it stands lower than usual (`TerrainView.flow`), `shore` is the height from which on the ground is out of it, in half metres: what is out of it has none, and the foam
 * lies along a shore farther in. It is made at the usual height all the same, and the mesh is moved.
 */
export function meshWater(area: Area, cx: number, cy: number, shore = SEA): BufferGeometry | null {
  const wpos: number[] = [];
  const wcol: number[] = [];
  const wfoam: number[] = [];
  const widx: number[] = [];
  /** Water without a shore beside it, by the height of the bottom, or 99. */
  const open = new Int8Array(CHUNK * CHUNK).fill(99);
  const sunk = sunkOf(area);
  const H = highOf(area);
  for (let ty = cy * CHUNK; ty < Math.min(area.h, (cy + 1) * CHUNK); ty++) {
    for (let tx = cx * CHUNK; tx < Math.min(area.w, (cx + 1) * CHUNK); tx++) {
      const i = ty * area.w + tx;
      const h = H(tx, ty);
      const wet = sunk?.wet[i] === 1;
      const ground = area.ground[i]!;
      if (wet || (h < shore && ground !== G.wall && ground !== G.cave)) {
        const land = (dx: number, dy: number) => (wet ? 1 - sunk.wet[i + dx + dy * area.w]! : H(tx + dx, ty + dy) >= shore ? 1 : 0);
        if (!wet && !(land(-1, -1) || land(0, -1) || land(1, -1) || land(-1, 0) || land(1, 0) || land(-1, 1) || land(0, 1) || land(1, 1))) {
          open[(ty - cy * CHUNK) * CHUNK + tx - cx * CHUNK] = h;
          continue;
        }
        const c = wet ? toLinear(ground === G.cave ? WATER.thin : WATER.pool) : waterColor(h, ground);
        const f = (u: number, v: number) => {
          const sx = u === 0 ? -1 : u === 2 ? 1 : 0;
          const sy = v === 0 ? -1 : v === 2 ? 1 : 0;
          return Math.max(sx ? land(sx, 0) : 0, sy ? land(0, sy) : 0, sx && sy ? land(sx, sy) : 0);
        };
        const base = wpos.length / 3;
        for (let v = 0; v < 3; v++) {
          for (let u = 0; u < 3; u++) {
            wpos.push(tx + u / 2, wet ? sunk.surface : WATER_Y, ty + v / 2);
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
  // Out at sea every tile looks the same, so whole stretches become one piece.
  for (let j = 0; j < CHUNK; j++) {
    for (let i = 0; i < CHUNK; i++) {
      const h = open[j * CHUNK + i]!;
      if (h === 99) continue;
      let run = 1;
      let rows = 1;
      while (i + run < CHUNK && open[j * CHUNK + i + run] === h) run++;
      while (j + rows < CHUNK && open.subarray((j + rows) * CHUNK + i, (j + rows) * CHUNK + i + run).every((o) => o === h)) rows++;
      for (let b = 0; b < rows; b++) open.fill(99, (j + b) * CHUNK + i, (j + b) * CHUNK + i + run);
      const base = wpos.length / 3;
      const c = waterColor(h, area.ground[(cy * CHUNK + j) * area.w + cx * CHUNK + i]!);
      for (const [u, v] of [[0, 0], [0, rows], [run, rows], [run, 0]] as const) {
        wpos.push(cx * CHUNK + i + u, WATER_Y, cy * CHUNK + j + v);
        wcol.push(...c);
        wfoam.push(0);
      }
      widx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  if (!widx.length) return null;
  const water = new BufferGeometry();
  water.setAttribute('position', new BufferAttribute(new Float32Array(wpos), 3));
  water.setAttribute('normal', new BufferAttribute(new Float32Array(wpos.map((_, k) => (k % 3 === 1 ? 1 : 0))), 3));
  water.setAttribute('color', new BufferAttribute(new Float32Array(wcol), 3));
  water.setAttribute('glow', new BufferAttribute(new Float32Array(wfoam), 1));
  water.setIndex(widx);
  water.computeBoundingSphere();
  return water;
}

/** Water uses the `glow` attribute as nearness to land and turns it into moving foam. */
function waterMaterial(): MeshLambertMaterial {
  const mat = patch(new MeshLambertMaterial({ name: 'water', vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false }), 'none');
  const compile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    const foam = toLinear(WATER.foam).map((v) => v.toFixed(4)).join(', ');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${SPLASHES}\n      void main() {`)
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
          if (uRain > 0.0) diffuseColor.rgb += splash(vWorld.xz) * 0.3;
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'st-water';
  return mat;
}

/**
 * three.js draws solid things by material, not from front to back, and would begin with the ground, only to paint trees and walls over it. Drawn
 * last, the ground is worked out only where it shows, and the earth buried in it only where the cut-away opens. This has to be higher than the
 * `renderOrder` of everything else that is solid. See-through things come after all of the solid ones, whatever number they have.
 */
const GROUND_ORDER = 10;

/** Tiles around the player that the cut-away could open up. */
const REACH = 5;

/** Keeps ground meshes for the chunks near the player. */
export class TerrainView {
  readonly group = new Group();
  private chunks = new Map<number, Mesh[]>();
  private mat = blockMaterial('ground');
  private water = waterMaterial();
  private area: Area | null = null;
  /** The area has only just been entered, so nothing of it may be missing from the next picture. */
  private fresh = false;
  /** Chunk range last asked for, and whether any of it is still to be built. */
  private range = [0, -1, 0, -1];
  waiting = false;
  /** How high the water stands, in metres, and from which half metre on the ground is out of it. */
  private level = WATER_Y;
  private shore: number = SEA;
  private floor = new Mesh(new BufferGeometry(), blockMaterial('none'));
  private floorAt = -1;

  constructor() {
    const most = (REACH * 2 + 1) ** 2;
    const g = this.floor.geometry;
    g.setAttribute('position', new BufferAttribute(new Float32Array(most * 12), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(most * 12).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(most * 12), 3));
    g.setAttribute('glow', new BufferAttribute(new Float32Array(most * 4), 1));
    g.setIndex(Array.from({ length: most }, (_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)).flat());
    g.setDrawRange(0, 0);
    this.floor.frustumCulled = false;
    this.floor.matrixAutoUpdate = false;
    this.floor.renderOrder = GROUND_ORDER + 1;
    this.group.add(this.floor);
  }

  /** For ground and water that belong to no map (`render/scenes`). */
  get paints() {
    return { ground: this.mat, water: this.water };
  }

  /** One of each that comes and goes with the ground, for getting ready. */
  get looks(): Mesh[] {
    return [this.mat, this.water].map((m) => new Mesh(block(), m));
  }

  /**
   * Lays dark earth at the player's feet inside any higher ground around them. It is buried and unseen until the cut-away opens a cliff,
   * and then the opening shows solid ground instead of the sky.
   */
  private fillCut(area: Area, x: number, y: number): void {
    const px = Math.max(0, Math.min(area.w - 1, Math.floor(x)));
    const py = Math.max(0, Math.min(area.h - 1, Math.floor(y)));
    const at = py * area.w + px;
    if (at === this.floorAt) return;
    this.floorAt = at;
    const feet = floorOf(area, at) * 2;
    const g = this.floor.geometry;
    const pos = g.getAttribute('position') as BufferAttribute;
    const col = g.getAttribute('color') as BufferAttribute;
    const colours = coloursOf(area);
    let n = 0;
    for (let ty = Math.max(0, py - REACH); ty <= Math.min(area.h - 1, py + REACH); ty++) {
      for (let tx = Math.max(0, px - REACH); tx <= Math.min(area.w - 1, px + REACH); tx++) {
        const i = ty * area.w + tx;
        if (floorOf(area, i) * 2 <= feet) continue;
        const [r, gr, b] = toLinear(colours[area.ground[i]!]!.side);
        for (let k = 0; k < 4; k++) {
          pos.setXYZ(n, tx + (k > 1 ? 1 : 0), feet / 2, ty + (k === 1 || k === 2 ? 1 : 0));
          col.setXYZ(n++, r * 0.45, gr * 0.45, b * 0.45);
        }
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    g.setDrawRange(0, (n / 4) * 6);
  }

  private enter(area: Area): void {
    if (area === this.area) return;
    this.clear();
    this.area = area;
    this.fresh = true;
  }

  /** The chunks around a point, from the first to the last in x, and then in y. */
  private around(area: Area, x: number, y: number, radius: number, also: Box | null): [number, number, number, number] {
    const [x0, x1, y0, y1] = chunksOf(x, y, radius, also);
    return [x0, Math.min(Math.ceil(area.w / CHUNK) - 1, x1), y0, Math.min(Math.ceil(area.h / CHUNK) - 1, y1)];
  }

  /**
   * Where the water stands in an area. Only its surface moves, and what is under it was there from the start. When ground comes out of it or goes under, which is three times on the whole way, the water is meshed
   * anew, for the foam along its shore.
   */
  flow(area: Area, level = WATER_Y): void {
    this.enter(area);
    if (level === this.level) return;
    this.level = level;
    const shore = Math.ceil(level * 2);
    const other = shore !== this.shore;
    this.shore = shore;
    for (const [key, list] of this.chunks) {
      const [ground, old] = list;
      if (other && old) {
        old.geometry.dispose();
        this.group.remove(old);
      }
      const water = other ? this.pour(area, key % 1000, Math.floor(key / 1000)) : old;
      if (other) this.chunks.set(key, water ? [ground!, water] : [ground!]);
      if (water) this.sink(water);
    }
  }
  private sink(water: Mesh): void {
    water.position.y = this.level - WATER_Y;
    water.updateMatrix();
  }
  private pour(area: Area, cx: number, cy: number, geometry = meshWater(area, cx, cy, this.shore)): Mesh | null {
    if (!geometry) return null;
    const water = new Mesh(geometry, this.water);
    water.renderOrder = 1;
    water.matrixAutoUpdate = false;
    this.sink(water);
    this.group.add(water);
    return water;
  }

  /** What the first `update` in an area would have to make all at once, one piece at a time. */
  pieces(area: Area, x: number, y: number, radius: number, also: Box | null = null): (() => void)[] {
    this.enter(area);
    const [x0, x1, y0, y1] = this.around(area, x, y, radius, also);
    const out: (() => void)[] = [];
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) out.push(() => area === this.area && !this.chunks.has(cy * 1000 + cx) && this.build(area, cx, cy));
    return out;
  }

  /** Returns true if the set of visible chunks changed. `also` has to be there as well. */
  update(area: Area, x: number, y: number, radius: number, all = false, also: Box | null = null): boolean {
    this.enter(area);
    let changed = this.fresh;
    all ||= this.fresh;
    this.fresh = false;
    this.fillCut(area, x, y);
    const [x0, x1, y0, y1] = this.around(area, x, y, radius, also);
    const r = this.range;
    if (!changed && !this.waiting && r[0] === x0 && r[1] === x1 && r[2] === y0 && r[3] === y1) return false;
    this.range = [x0, x1, y0, y1];
    for (const [key, meshes] of this.chunks) {
      const cx = key % 1000;
      const cy = Math.floor(key / 1000);
      if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) continue;
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        this.group.remove(mesh);
      }
      this.chunks.delete(key);
      changed = true;
    }
    // One chunk a frame while walking, so that crossing a border never drops a frame.
    let left = all ? Infinity : 1;
    this.waiting = false;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (this.chunks.has(cy * 1000 + cx)) continue;
        if (left-- > 0) {
          this.build(area, cx, cy);
          changed = true;
        } else this.waiting = true;
      }
    }
    return changed;
  }

  private build(area: Area, cx: number, cy: number): void {
    const { ground, water: surface } = meshChunk(area, cx, cy, this.shore);
    const mesh = new Mesh(ground, this.mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.renderOrder = GROUND_ORDER;
    castPart(mesh);
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    const water = surface && this.pour(area, cx, cy, surface);
    this.chunks.set(cy * 1000 + cx, water ? [mesh, water] : [mesh]);
  }

  clear(): void {
    for (const meshes of this.chunks.values()) {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        this.group.remove(mesh);
      }
    }
    this.chunks.clear();
    // A new game may use the same map again. Forgetting it makes the next update build everything at once.
    this.area = null;
    this.range = [0, -1, 0, -1];
    this.floorAt = -1;
  }
}
