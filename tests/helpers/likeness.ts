import { Color, MeshBasicMaterial, Vector3 } from 'three';
import type { ItemId } from '../../src/data/items.ts';
import type { Look } from '../../src/data/survivors.ts';
import { FLOTILLA } from '../../src/data/survivors.ts';
import { ELEVATION } from '../../src/render/direction.ts';
import { Figure, outfitFor, personGeometry } from '../../src/render/models/people.ts';
import { dress, wornGeometry } from '../../src/render/models/worn.ts';

/** Draws survivors without a browser, as large as they are on a phone, so that every look there can be is held against every other in seconds. */

/** Pixels, of which the first survivor is about sixty high, as on a phone. */
export const PIXELS = 100;
const SCALE = 40;
/** How bright a side is by the way that it faces: up, to the right of the picture, and to the left. */
const LIGHT = { up: 1, right: 0.82, left: 0.66 };

export interface Picture {
  /** Red, green and blue of each pixel, 0 to 255, or -1 where nothing is. */
  rgb: Float32Array;
  /** Pixels of the orange that all of them wear, and of the whole figure. */
  orange: number;
  body: number;
}

const FLOTILLA_RGB = [(FLOTILLA >> 16) & 255, (FLOTILLA >> 8) & 255, FLOTILLA & 255];

export interface Dressed {
  /** What they carry, of that which shows. */
  worn?: readonly ItemId[];
  /** The mask is on the face. */
  masked?: boolean;
  /** Times as large as on a phone, to look at. */
  zoom?: number;
}

/** `turn` is where they look, in quarters of a circle from the camera. */
export function draw(look: Look, turn = 0, { worn = [], masked = false, zoom = 1 }: Dressed = {}): Picture {
  const outfit = outfitFor(look);
  const SIZE = PIXELS * zoom;
  const PER_METRE = SCALE * zoom;
  const body = personGeometry(outfit);
  const gear = wornGeometry(new Set(worn), outfit, masked);
  const geometry = gear ? dress(body, gear) : body;
  const material = new MeshBasicMaterial();
  const { mesh, bones } = new Figure(geometry, material, outfit);
  // The world is seen from the corner.
  mesh.rotation.y = Math.PI / 4 + (turn * Math.PI) / 2;
  mesh.updateMatrixWorld(true);
  const [pos, col, bone, index] = [geometry.getAttribute('position'), geometry.getAttribute('color'), geometry.getAttribute('skinIndex'), geometry.getIndex()!];
  const rgb = new Float32Array(SIZE * SIZE * 3).fill(-1);
  const depth = new Float32Array(SIZE * SIZE).fill(-Infinity);
  const flag = new Uint8Array(SIZE * SIZE);
  const color = new Color();
  const world = Array.from({ length: pos.count }, (_, i) => new Vector3().fromBufferAttribute(pos as never, i).applyMatrix4(bones[bone.getX(i)]!.matrixWorld));
  const at = world.map(({ x, y, z }) => ({ x: SIZE / 2 + x * PER_METRE, y: SIZE - 8 * zoom - (y * Math.cos(ELEVATION) - z * Math.sin(ELEVATION)) * PER_METRE, d: z * Math.cos(ELEVATION) + y * Math.sin(ELEVATION) }));
  const [u, v, n] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)] as [number, number, number];
    n.crossVectors(u.subVectors(world[b]!, world[a]!), v.subVectors(world[c]!, world[a]!)).normalize();
    if (n.y * Math.sin(ELEVATION) + n.z * Math.cos(ELEVATION) <= 0) continue;
    const light = n.y > 0.5 ? LIGHT.up : n.x > 0 ? LIGHT.right : LIGHT.left;
    color.setRGB(col.getX(a), col.getY(a), col.getZ(a)).convertLinearToSRGB();
    const own = [color.r * 255, color.g * 255, color.b * 255];
    const orange = Math.hypot(...own.map((o, k) => o - FLOTILLA_RGB[k]!)) < 60;
    const [p, q, r] = [at[a]!, at[b]!, at[c]!];
    const area = (q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y);
    if (!area) continue;
    for (let y = Math.max(0, Math.floor(Math.min(p.y, q.y, r.y))); y <= Math.min(SIZE - 1, Math.max(p.y, q.y, r.y)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(p.x, q.x, r.x))); x <= Math.min(SIZE - 1, Math.max(p.x, q.x, r.x)); x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const s = ((q.x - px) * (r.y - py) - (r.x - px) * (q.y - py)) / area;
        const t = ((r.x - px) * (p.y - py) - (p.x - px) * (r.y - py)) / area;
        const d = s * p.d + t * q.d + (1 - s - t) * r.d;
        const o = y * SIZE + x;
        if (s < 0 || t < 0 || s + t > 1 || d <= depth[o]!) continue;
        depth[o] = d;
        flag[o] = Number(orange);
        own.forEach((k, e) => (rgb[o * 3 + e] = k * light));
      }
    }
  }
  for (const g of [geometry, body, gear]) g?.dispose();
  material.dispose();
  return { rgb, orange: flag.reduce((sum, o) => sum + o, 0), body: depth.reduce((sum, d) => sum + Number(d > -Infinity), 0) };
}

const other = (a: Picture, b: Picture, i: number): boolean => a.rgb[i]! >= 0 !== b.rgb[i]! >= 0 || (a.rgb[i]! >= 0 && Math.hypot(a.rgb[i]! - b.rgb[i]!, a.rgb[i + 1]! - b.rgb[i + 1]!, a.rgb[i + 2]! - b.rgb[i + 2]!) > 60);
/** How many pixels are plainly another colour in one than in the other. */
export function changed(a: Picture, b: Picture): number {
  let n = 0;
  for (let i = 0; i < a.rgb.length; i += 3) n += Number(other(a, b, i));
  return n;
}

/** Pixels that are plainly another colour in one than in the other, as a part of all that either of them covers. 1 if they have nothing in common. */
export function unlike(a: Picture, b: Picture): number {
  let all = 0;
  for (let i = 0; i < a.rgb.length; i += 3) all += Number(a.rgb[i]! >= 0 || b.rgb[i]! >= 0);
  return changed(a, b) / all;
}
