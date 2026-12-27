import { BufferAttribute, BufferGeometry, Color } from 'three';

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
}

export const emptyMesh = (): MeshData => ({ pos: [], nor: [], col: [], glow: [], bone: [], idx: [] });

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
}

/** Appends a model to a mesh. Neighbouring faces with the same colour and shading are merged. */
export function meshVox(out: MeshData, v: Vox, { size, origin, at = [0, 0, 0], bone = 0 }: MeshOptions): MeshData {
  const dims = [v.w, v.h, v.d];
  const solid = (p: number[]) => v.get(p[0]!, p[1]!, p[2]!) !== EMPTY;
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3;
    const w = (axis + 2) % 3;
    const du = dims[u]!;
    const dw = dims[w]!;
    for (const dir of [1, -1]) {
      for (let s = 0; s < dims[axis]!; s++) {
        // mask holds colour and four corner shades per cell
        const mask: ({ c: number; a: number[]; key: string } | null)[] = new Array(du * dw).fill(null);
        let any = false;
        for (let j = 0; j < dw; j++) {
          for (let i = 0; i < du; i++) {
            const p = [0, 0, 0];
            p[axis] = s;
            p[u] = i;
            p[w] = j;
            const c = v.get(p[0]!, p[1]!, p[2]!);
            if (c === EMPTY) continue;
            const q = [...p];
            q[axis]! += dir;
            if (solid(q)) continue;
            const side = (a: number, b: number) => {
              const n = [...q];
              n[u]! += a;
              n[w]! += b;
              return solid(n) ? 1 : 0;
            };
            const corner = (a: number, b: number) => {
              const s1 = side(a, 0);
              const s2 = side(0, b);
              return s1 && s2 ? 0 : 3 - (s1 + s2 + side(a, b));
            };
            const a = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
            mask[j * du + i] = { c, a, key: `${c}:${a.join('')}` };
            any = true;
          }
        }
        if (!any) continue;
        for (let j = 0; j < dw; j++) {
          for (let i = 0; i < du; ) {
            const m = mask[j * du + i];
            if (!m) {
              i++;
              continue;
            }
            let run = 1;
            let rows = 1;
            // Only flat-shaded faces merge; a gradient stretched over several voxels would look wrong.
            if (m.a[0] === m.a[1] && m.a[1] === m.a[2] && m.a[2] === m.a[3]) {
              while (i + run < du && mask[j * du + i + run]?.key === m.key) run++;
              grow: while (j + rows < dw) {
                for (let k = 0; k < run; k++) if (mask[(j + rows) * du + i + k]?.key !== m.key) break grow;
                rows++;
              }
            }
            for (let b = 0; b < rows; b++) for (let k = 0; k < run; k++) mask[(j + b) * du + i + k] = null;
            quad(out, axis, u, w, dir, dir > 0 ? s + 1 : s, i, j, run, rows, m.c, m.a, size, origin, at, bone);
            i += run;
          }
        }
      }
    }
  }
  return out;
}

function quad(
  out: MeshData, axis: number, u: number, w: number, dir: number, plane: number, i: number, j: number, run: number, rows: number,
  c: number, ao: number[], size: number, origin: number[], at: number[], bone: number,
): void {
  const base = out.pos.length / 3;
  const [r, g, b] = toLinear(c & 0xffffff);
  const glow = c & GLOW ? 1 : 0;
  const corners = [[i, j], [i + run, j], [i + run, j + rows], [i, j + rows]] as const;
  corners.forEach(([a, e], k) => {
    const p = [0, 0, 0];
    p[axis] = plane;
    p[u] = a;
    p[w] = e;
    for (let n = 0; n < 3; n++) out.pos.push((p[n]! - origin[n]!) * size + at[n]!);
    const nor = [0, 0, 0];
    nor[axis] = dir;
    out.nor.push(...nor);
    const s = glow ? 1 : AO[ao[k]!]!;
    out.col.push(r * s, g * s, b * s);
    out.glow.push(glow);
    out.bone.push(bone);
  });
  // Split along the brighter diagonal so that corner shading does not crease.
  const flip = ao[0]! + ao[2]! < ao[1]! + ao[3]!;
  const order = flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3];
  if (dir < 0) order.reverse();
  for (const o of order) out.idx.push(base + o);
}

export function toGeometry(m: MeshData, skinned = false): BufferGeometry {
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
  g.setIndex(m.pos.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(m.idx), 1) : new BufferAttribute(new Uint16Array(m.idx), 1));
  g.computeBoundingSphere();
  return g;
}

/** Shifts a colour's brightness by a fraction, for hand-placed variation. */
export function shade(hex: number, by: number): number {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 + by))));
  return (f((hex >> 16) & 255) << 16) | (f((hex >> 8) & 255) << 8) | f(hex & 255);
}
