import { MeshBasicMaterial, Vector3, type BufferGeometry } from 'three';
import { applyPose, restPose } from '../../src/render/anim.ts';
import { ELEVATION } from '../../src/render/direction.ts';
import { B, Figure, type Outfit } from '../../src/render/models/people.ts';

/**
 * Finds faces of two parts of a figure that lie in one plane, one over the other, where a camera can see them. Nothing decides which of them is in front, so they flicker for as long as the figure is
 * looked at. Parts that hang on one bone share one grid of blocks and cannot do that. Those on two bones can.
 */

/** Metres between two planes from which on every phone knows which one is in front. A depth buffer of 16 bits, the worst there is, tells millimetres apart. */
const APART = 0.002;
/** A corner of a block, or a line of a hair's breadth, is no picture. In square metres. */
const SMALL = 1e-5;

export interface Face {
  bone: number;
  corners: Vector3[];
  normal: Vector3;
  /** How far its plane is from the origin. */
  at: number;
}

/** All faces of a figure that stands still. `inGrid` puts head and arms into the grid of the trunk, where they were once, to see that this finds what was wrong with it. */
export function facesOf(geometry: BufferGeometry, outfit: Outfit, inGrid = false): Face[] {
  const material = new MeshBasicMaterial();
  const f = new Figure(geometry, material, outfit);
  applyPose(f, restPose());
  if (inGrid) {
    f.bones[B.head]!.scale.setScalar(1);
    for (const arm of [B.armL, B.armR]) f.bones[arm]!.position.z = 0;
  }
  f.mesh.updateMatrixWorld(true);
  const [pos, bone] = [geometry.getAttribute('position'), geometry.getAttribute('skinIndex')];
  const faces: Face[] = [];
  // Four corners each, one after the other, as `voxel.ts` writes them.
  for (let i = 0; i < pos.count; i += 4) {
    const corners = [0, 1, 2, 3].map((k) => new Vector3().fromBufferAttribute(pos as never, i + k).applyMatrix4(f.bones[bone.getX(i)]!.matrixWorld));
    const facing = new Vector3().fromBufferAttribute(geometry.getAttribute('normal') as never, i);
    const normal = facing.transformDirection(f.bones[bone.getX(i)]!.matrixWorld);
    faces.push({ bone: bone.getX(i), corners, normal, at: normal.dot(corners[0]!) });
  }
  f.dispose();
  material.dispose();
  return faces;
}

/** The part of one face that lies over another in the same plane. */
function shared(a: Face, b: Face): Vector3[] {
  let left = a.corners;
  const middle = b.corners.reduce((sum, c) => sum.add(c), new Vector3()).divideScalar(4);
  for (let k = 0; k < 4 && left.length; k++) {
    const from = b.corners[k]!;
    const edge = new Vector3().subVectors(b.corners[(k + 1) % 4]!, from);
    const inwards = new Vector3().crossVectors(b.normal, edge).normalize();
    if (inwards.dot(new Vector3().subVectors(middle, from)) < 0) inwards.negate();
    const depth = (p: Vector3) => inwards.dot(p) - inwards.dot(from);
    left = left.flatMap((p, i) => {
      const q = left[(i + 1) % left.length]!;
      const [d, e] = [depth(p), depth(q)];
      const cut = d > 0 !== e > 0 ? [new Vector3().lerpVectors(p, q, d / (d - e))] : [];
      return d > 0 ? [p, ...cut] : cut;
    });
  }
  return left;
}

const areaOf = (shape: readonly Vector3[]): number =>
  shape.reduce((sum, p, i) => sum.add(new Vector3().crossVectors(p, shape[(i + 1) % shape.length]!)), new Vector3()).length() / 2;

/** From a figure to the camera, which only ever looks down at one angle. The figure turns all the way round. */
const TO_CAMERA = Array.from({ length: 24 }, (_, i) => {
  const yaw = (i * Math.PI) / 12;
  return new Vector3(Math.sin(yaw) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(yaw) * Math.cos(ELEVATION));
});

function seen(point: Vector3, normal: Vector3, all: readonly Face[]): boolean {
  return TO_CAMERA.some((way) => {
    if (way.dot(normal) < 0.05) return false;
    return !all.some((f) => {
      const against = f.normal.dot(way);
      if (Math.abs(against) < 1e-6) return false;
      const far = (f.at - f.normal.dot(point)) / against;
      if (far < APART * 2) return false;
      const hit = new Vector3().copy(point).addScaledVector(way, far);
      const [u, v] = [new Vector3().subVectors(f.corners[1]!, f.corners[0]!), new Vector3().subVectors(f.corners[3]!, f.corners[0]!)];
      hit.sub(f.corners[0]!);
      const [s, t] = [hit.dot(u) / u.lengthSq(), hit.dot(v) / v.lengthSq()];
      return s >= 0 && s <= 1 && t >= 0 && t <= 1;
    });
  });
}

export interface Tie {
  bones: [number, number];
  /** Square centimetres. */
  area: number;
  middle: Vector3;
}

/** The ties between faces of `a` and of `b`, or between those of `a` on different bones if there is no `b`. */
export function ties(a: readonly Face[], b: readonly Face[] = a): Tie[] {
  const found: Tie[] = [];
  const all = a === b ? a : [...a, ...b];
  const sorted = [...b].sort((x, y) => x.at - y.at);
  for (const x of a) {
    let [lo, hi] = [0, sorted.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid]!.at < x.at - APART) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < sorted.length && sorted[i]!.at <= x.at + APART; i++) {
      const y = sorted[i]!;
      if (x.bone === y.bone || (a === b && x.bone > y.bone) || x.normal.dot(y.normal) < 0.99999) continue;
      const shape = shared(x, y);
      const area = shape.length > 2 ? areaOf(shape) : 0;
      if (area < SMALL) continue;
      const middle = shape.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(shape.length);
      if ([middle, ...shape.map((p) => new Vector3().lerpVectors(middle, p, 0.9))].some((p) => seen(p, x.normal, all))) found.push({ bones: [x.bone, y.bone], area: area * 1e4, middle });
    }
  }
  return found;
}
