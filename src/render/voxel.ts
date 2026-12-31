import { BufferAttribute, BufferGeometry, Color, type Mesh } from 'three';
import { ELEVATION } from './direction.ts';

/** Extra voxel flags packed above the 24-bit colour. */
const GLOW = 1 << 24;

const EMPTY = -1;

/** A small block model built in code. x is right, y is up, z is toward the viewer; models face +z. */
export class Vox {
  readonly data: Int32Array;
  constructor(public readonly w: number, public readonly h: number, public readonly d: number) {
    this.data = new Int32Array(w * h * d).fill(EMPTY);
  }

  private at(x: number, y: number, z: number): number {
    return x + this.w * (y + this.h * z);
  }

  get(x: number, y: number, z: number): number {
    if (x < 0 || y < 0 || z < 0 || x >= this.w || y >= this.h || z >= this.d) return EMPTY;
    return this.data[this.at(x, y, z)]!;
  }

  set(x: number, y: number, z: number, color: number, glow = false): this {
    x = Math.round(x);
    y = Math.round(y);
    z = Math.round(z);
    if (x >= 0 && y >= 0 && z >= 0 && x < this.w && y < this.h && z < this.d) this.data[this.at(x, y, z)] = color < 0 ? EMPTY : color | (glow ? GLOW : 0);
    return this;
  }

  /** Fills a box given its corner and size. A colour of -1 clears it. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, glow = false): this {
    for (let k = z; k < z + d; k++) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, k, color, glow);
    return this;
  }

  /** Fills an ellipsoid. `pick` may vary the colour or return -1 to leave a gap. */
  blob(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, pick: (x: number, y: number, z: number, r: number) => number): this {
    for (let k = Math.floor(cz - rz); k <= cz + rz; k++) {
      for (let j = Math.floor(cy - ry); j <= cy + ry; j++) {
        for (let i = Math.floor(cx - rx); i <= cx + rx; i++) {
          const r = Math.hypot((i + 0.5 - cx) / rx, (j + 0.5 - cy) / ry, (k + 0.5 - cz) / rz);
          if (r > 1) continue;
          const c = pick(i, j, k, r);
          if (c >= 0) this.set(i, j, k, c);
        }
      }
    }
    return this;
  }

  /** Recolours existing voxels. */
  paint(pick: (x: number, y: number, z: number, color: number) => number): this {
    for (let z = 0; z < this.d; z++) {
      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          const c = this.get(x, y, z);
          if (c !== EMPTY) this.data[this.at(x, y, z)] = (c & GLOW) | (pick(x, y, z, c & 0xffffff) & 0xffffff);
        }
      }
    }
    return this;
  }
}

export interface MeshData {
  pos: number[];
  nor: number[];
  col: number[];
  glow: number[];
  bone: number[];
  idx: number[];
  /** Triangles that no game camera can see. Drawn only when a model topples over. */
  unseen: number[];
  /** A coarse stand-in that is drawn into the shadow map instead of the model. */
  shadow: number[];
}

export const emptyMesh = (): MeshData => ({ pos: [], nor: [], col: [], glow: [], bone: [], idx: [], unseen: [], shadow: [] });

const tmp = new Color();
const linear = new Map<number, [number, number, number]>();
/** sRGB hex to the linear values that vertex colours need. */
export function toLinear(hex: number): [number, number, number] {
  let c = linear.get(hex);
  if (!c) {
    tmp.setHex(hex);
    c = [tmp.r, tmp.g, tmp.b];
    linear.set(hex, c);
  }
  return c;
}

const AO = [0.52, 0.7, 0.86, 1];

export interface MeshOptions {
  /** Size of one voxel in metres. */
  size: number;
  /** Point in voxel units that becomes the local origin. */
  origin: [number, number, number];
  /** Where to put that origin. */
  at?: [number, number, number];
  bone?: number;
  /**
   * For things that stand upright: faces that are hidden from every direction the camera can take go to `unseen`. The camera always
   * looks down at the same angle, so undersides and most of the space between branches can never be seen.
   */
  upright?: boolean;
}

/** Directions from a model toward the camera, all the way round, so that nothing goes missing during a turn. */
const TO_CAMERA = Array.from({ length: 16 }, (_, i) => {
  const yaw = (i * Math.PI) / 8;
  return [Math.sin(yaw) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(yaw) * Math.cos(ELEVATION)] as const;
});
const SAMPLES = [[0.5, 0.5], [0.12, 0.12], [0.88, 0.12], [0.88, 0.88], [0.12, 0.88]] as const;
const STEP = 0.4;

/** Whether any part of a voxel's face has a clear line to the camera from some direction. */
function canBeSeen(v: Vox, p: readonly number[], axis: number, u: number, w: number, dir: number): boolean {
  if (axis === 1 && dir < 0) return false;
  const q = [0, 0, 0];
  for (const to of TO_CAMERA) {
    if (to[axis]! * dir < 0.01) continue;
    for (const [a, b] of SAMPLES) {
      q[axis] = p[axis]! + (dir > 0 ? 1.01 : -0.01);
      q[u] = p[u]! + a;
      q[w] = p[w]! + b;
      let clear = true;
      // Only upward, so leaving through the top is the only way out besides the sides, where nothing is solid.
      while (q[1]! < v.h) {
        if (v.get(Math.floor(q[0]!), Math.floor(q[1]!), Math.floor(q[2]!)) !== EMPTY) {
          clear = false;
          break;
        }
        q[0]! += to[0] * STEP;
        q[1]! += to[1] * STEP;
        q[2]! += to[2] * STEP;
      }
      if (clear) return true;
    }
  }
  return false;
}

/** Appends a model to a mesh. Neighbouring faces with the same colour and shading are merged. */
export function meshVox(out: MeshData, v: Vox, o: MeshOptions): MeshData {
  greedy(v, true, o.upright ?? false, (axis, dir, s, i, j, run, rows, c, ao, seen) =>
    quad(out, seen ? out.idx : out.unseen, axis, dir, dir > 0 ? s + 1 : s, i, j, run, rows, c, ao, o));
  return out;
}

/**
 * Appends a stand-in with voxels twice as large for casting shadows: no shading and no colours, so nearly everything merges. The shadow
 * pass draws back faces and the sun is always above, so tops are left out.
 */
export function meshShadow(out: MeshData, v: Vox, o: MeshOptions): MeshData {
  const half = new Vox(Math.ceil(v.w / 2), Math.ceil(v.h / 2), Math.ceil(v.d / 2));
  for (let z = 0; z < half.d; z++) {
    for (let y = 0; y < half.h; y++) {
      for (let x = 0; x < half.w; x++) {
        let n = 0;
        for (let k = 0; k < 8; k++) if (v.get(x * 2 + (k & 1), y * 2 + ((k >> 1) & 1), z * 2 + (k >> 2)) !== EMPTY) n++;
        if (n >= 3) half.set(x, y, z, 0);
      }
    }
  }
  const at: MeshOptions = { ...o, size: o.size * 2, origin: [o.origin[0] / 2, o.origin[1] / 2, o.origin[2] / 2] };
  greedy(half, false, false, (axis, dir, s, i, j, run, rows, c, ao) => {
    if (axis !== 1 || dir < 0) quad(out, out.shadow, axis, dir, dir > 0 ? s + 1 : s, i, j, run, rows, c, ao, at);
  });
  return out;
}

type Emit = (axis: number, dir: number, slice: number, i: number, j: number, run: number, rows: number, color: number, ao: number, seen: boolean) => void;

/** Corner `k` of four shades packed two bits each. */
const shadeAt = (ao: number, k: number) => (ao >> (k * 2)) & 3;
const UNSEEN = 256;

/** Finds every exposed face and hands out rectangles of equal ones. */
function greedy(v: Vox, shaded: boolean, upright: boolean, emit: Emit): void {
  const dims = [v.w, v.h, v.d];
  const p = [0, 0, 0];
  const n = [0, 0, 0];
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3;
    const w = (axis + 2) % 3;
    const du = dims[u]!;
    const dw = dims[w]!;
    const color = new Int32Array(du * dw);
    // Four corner shades, plus whether the camera can ever see it.
    const look = new Int32Array(du * dw);
    for (const dir of [1, -1]) {
      const solid = (a: number, b: number) => {
        n[axis] = p[axis]! + dir;
        n[u] = p[u]! + a;
        n[w] = p[w]! + b;
        return v.get(n[0]!, n[1]!, n[2]!) === EMPTY ? 0 : 1;
      };
      const corner = (a: number, b: number) => {
        const s1 = solid(a, 0);
        const s2 = solid(0, b);
        return s1 && s2 ? 0 : 3 - (s1 + s2 + solid(a, b));
      };
      for (let s = 0; s < dims[axis]!; s++) {
        color.fill(EMPTY);
        let any = false;
        for (let j = 0; j < dw; j++) {
          for (let i = 0; i < du; i++) {
            p[axis] = s;
            p[u] = i;
            p[w] = j;
            const c = v.get(p[0]!, p[1]!, p[2]!);
            if (c === EMPTY || solid(0, 0)) continue;
            const at = j * du + i;
            color[at] = c;
            look[at] = shaded ? corner(-1, -1) | (corner(1, -1) << 2) | (corner(1, 1) << 4) | (corner(-1, 1) << 6) : 255;
            if (upright && !canBeSeen(v, p, axis, u, w, dir)) look[at]! |= UNSEEN;
            any = true;
          }
        }
        if (!any) continue;
        for (let j = 0; j < dw; j++) {
          for (let i = 0; i < du; ) {
            const at = j * du + i;
            const c = color[at]!;
            if (c === EMPTY) {
              i++;
              continue;
            }
            const l = look[at]!;
            const [a, b, d, e] = [shadeAt(l, 0), shadeAt(l, 1), shadeAt(l, 2), shadeAt(l, 3)];
            // A shaded edge may run along any number of voxels, but a gradient must not be stretched across them.
            const wide = a === b && d === e;
            const deep = a === e && b === d;
            let run = 1;
            let rows = 1;
            if (wide) while (i + run < du && color[at + run] === c && look[at + run] === l) run++;
            if (deep) {
              grow: while (j + rows < dw) {
                for (let k = 0; k < run; k++) if (color[at + rows * du + k] !== c || look[at + rows * du + k] !== l) break grow;
                rows++;
              }
            }
            for (let y = 0; y < rows; y++) for (let k = 0; k < run; k++) color[at + y * du + k] = EMPTY;
            emit(axis, dir, s, i, j, run, rows, c, l & 255, (l & UNSEEN) === 0);
            i += run;
          }
        }
      }
    }
  }
}

function quad(
  out: MeshData, idx: number[], axis: number, dir: number, plane: number, i: number, j: number, run: number, rows: number, c: number, ao: number,
  { size, origin, at = [0, 0, 0], bone = 0 }: MeshOptions,
): void {
  const u = (axis + 1) % 3;
  const w = (axis + 2) % 3;
  const base = out.pos.length / 3;
  const [r, g, b] = toLinear(c & 0xffffff);
  const glow = c & GLOW ? 1 : 0;
  for (let k = 0; k < 4; k++) {
    const p = [0, 0, 0];
    p[axis] = plane;
    p[u] = i + (k === 1 || k === 2 ? run : 0);
    p[w] = j + (k > 1 ? rows : 0);
    for (let n = 0; n < 3; n++) {
      out.pos.push((p[n]! - origin[n]!) * size + at[n]!);
      out.nor.push(n === axis ? dir : 0);
    }
    const s = glow ? 1 : AO[shadeAt(ao, k)]!;
    out.col.push(r * s, g * s, b * s);
    out.glow.push(glow);
    out.bone.push(bone);
  }
  // Split along the brighter diagonal so that corner shading does not crease.
  const flip = shadeAt(ao, 0) + shadeAt(ao, 2) < shadeAt(ao, 1) + shadeAt(ao, 3);
  const order = flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3];
  if (dir < 0) order.reverse();
  for (const o of order) idx.push(base + o);
}

/** Parts of an index buffer, as start and count. */
export interface Ranges {
  main: [number, number];
  /** With the faces that are normally out of sight. */
  whole: [number, number];
  shadow: [number, number];
}

export function toGeometry(m: MeshData, skinned = false): BufferGeometry {
  // For the timeline of a browser's tools, and for the tests: they count here what is really made, whoever asked for it.
  if (__PREVIEW__) {
    performance.mark('model');
    // The browser would keep each of them for as long as the page is open.
    performance.clearMarks('model');
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(m.pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Int8Array(m.nor.map((n) => Math.round(n * 127))), 3, true));
  g.setAttribute('color', new BufferAttribute(new Uint16Array(m.col.map((c) => Math.round(Math.min(1, c) * 65535))), 3, true));
  g.setAttribute('glow', new BufferAttribute(new Uint8Array(m.glow.map((n) => n * 255)), 1, true));
  if (skinned) {
    const n = m.bone.length;
    const idx = new Uint8Array(n * 4);
    const weight = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      idx[i * 4] = m.bone[i]!;
      weight[i * 4] = 255;
    }
    g.setAttribute('skinIndex', new BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new BufferAttribute(weight, 4, true));
  }
  const idx = [...m.idx, ...m.unseen, ...m.shadow];
  g.setIndex(m.pos.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(idx), 1) : new BufferAttribute(new Uint16Array(idx), 1));
  const whole = m.idx.length + m.unseen.length;
  setRanges(g, { main: [0, m.idx.length], whole: [0, whole], shadow: m.shadow.length ? [whole, m.shadow.length] : [0, whole] });
  g.computeBoundingSphere();
  return g;
}

export function setRanges(g: BufferGeometry, r: Ranges): void {
  g.userData.ranges = r;
  g.setDrawRange(...r.main);
}

export const rangesOf = (g: BufferGeometry) => g.userData.ranges as Ranges;

/** Makes a mesh draw only the shadow part of its geometry into the shadow map. */
export function castPart(mesh: Mesh): void {
  mesh.onBeforeShadow = (_r, _o, _c, _s, g) => g.setDrawRange(...rangesOf(g).shadow);
  mesh.onAfterShadow = (_r, _o, _c, _s, g) => g.setDrawRange(...rangesOf(g).main);
}

/** The same model with every face, for something that will not stay upright. Shares its buffers. */
export function wholeGeometry(g: BufferGeometry): BufferGeometry {
  const all = new BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) all.setAttribute(name, a);
  all.setIndex(g.index);
  all.boundingSphere = g.boundingSphere;
  const { whole } = rangesOf(g);
  setRanges(all, { main: whole, whole, shadow: whole });
  return all;
}

/** A standing model in its place, turned by quarter turns around its foot. */
export interface Part {
  geometry: BufferGeometry;
  x: number;
  y: number;
  z: number;
  quarters: number;
  /** Turned by this much besides, in radians, as an object is by its `rotation.y`. */
  turn?: number;
  /** How far it leans, along x and z for each metre of height. */
  lean?: readonly [number, number];
  /** Its shadow comes from here. Otherwise it has none, or something else casts it. */
  casts?: boolean;
}

/** One geometry out of many of these. */
export function mergeUpright(parts: Part[]): BufferGeometry {
  const sum = (of: (g: BufferGeometry) => number) => parts.reduce((n, p) => n + of(p.geometry), 0);
  const verts = sum((g) => g.getAttribute('position').count);
  const pos = new Float32Array(verts * 3);
  const nor = new Int8Array(verts * 3);
  const col = new Uint16Array(verts * 3);
  const glow = new Uint8Array(verts);
  const main = sum((g) => rangesOf(g).main[1]);
  const idx = new Uint32Array(main + parts.reduce((n, p) => n + (p.casts ? rangesOf(p.geometry).shadow[1] : 0), 0));
  let v = 0;
  let i = 0;
  let dark = main;
  for (const { geometry: g, x, y, z, quarters, turn, lean = [0, 0], casts } of parts) {
    const from = g.getAttribute('position').array;
    const facing = g.getAttribute('normal').array;
    // Exactly, for whatever stands on the grid.
    const around = turn === undefined ? null : (quarters * Math.PI) / 2 - turn;
    const c = around === null ? [1, 0, -1, 0][quarters & 3]! : Math.cos(around);
    const s = around === null ? [0, 1, 0, -1][quarters & 3]! : Math.sin(around);
    for (let k = 0; k < from.length; k += 3) {
      const to = v * 3 + k;
      const h = from[k + 1]!;
      pos[to] = x + from[k]! * c - from[k + 2]! * s + lean[0] * h;
      pos[to + 1] = y + h;
      pos[to + 2] = z + from[k]! * s + from[k + 2]! * c + lean[1] * h;
      nor[to] = facing[k]! * c - facing[k + 2]! * s;
      nor[to + 1] = facing[k + 1]!;
      nor[to + 2] = facing[k]! * s + facing[k + 2]! * c;
    }
    col.set(g.getAttribute('color').array, v * 3);
    glow.set(g.getAttribute('glow').array, v);
    const index = g.index!.array;
    for (let k = 0; k < rangesOf(g).main[1]; k++) idx[i++] = v + index[k]!;
    if (casts) for (let [k, n] = rangesOf(g).shadow; n > 0; k++, n--) idx[dark++] = v + index[k]!;
    v += from.length / 3;
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(pos, 3));
  out.setAttribute('normal', new BufferAttribute(nor, 3, true));
  out.setAttribute('color', new BufferAttribute(col, 3, true));
  out.setAttribute('glow', new BufferAttribute(glow, 1, true));
  out.setIndex(new BufferAttribute(idx, 1));
  setRanges(out, { main: [0, main], whole: [0, main], shadow: [main, idx.length - main] });
  return out;
}

/** Shifts a colour's brightness by a fraction, for hand-placed variation. */
export function shade(hex: number, by: number): number {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 + by))));
  return (f((hex >> 16) & 255) << 16) | (f((hex >> 8) & 255) << 8) | f(hex & 255);
}
