import { AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial, Vector3, type Camera, type Material } from 'three';
import { BEACON } from '../data/beacon.ts';
import { heightAt, type Area, type Place } from '../sim/world/area.ts';
import { toPlace } from '../sim/world/island.ts';
import type { Bulk } from './cover.ts';
import { flashes } from './flashes.ts';
import { outsideGeometry, outsideModels, toOutwork, type Outside } from './models/outside.ts';
import { LANDMARK_BLOCK, landmarkGeometry, landmarkModel, MAST_AT, MAST_LAMPS } from './models/landmarks.ts';
import { castPart } from './voxel.ts';

/** How brightly the beacon shines at a moment, 0 to 1. It swells and fades rather than switching. */
export function beaconAt(seconds: number): number {
  if (flashes.steady) return BEACON.steady;
  const t = seconds % BEACON.every;
  return t > BEACON.flash ? 0 : Math.sin((t / BEACON.flash) * Math.PI) ** 0.6;
}

/** Rings of the glow and how far it reaches in front of its lamp, so that the bars of the mast do not cut it. */
const RINGS = [0.12, 0.28, 0.48, 0.72, 1];
const GLOW_FORWARD = 1.4;

/** A soft round glow that needs no texture: bright in the middle, nothing at the rim. Falls off steeply, because the eye sees the last step to black best. */
export function haloGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  const n = 24;
  const pos = [0, 0, 0];
  const col = [1, 1, 1];
  const idx: number[] = [];
  RINGS.forEach((r, k) => {
    const c = (1 - r) ** 2.6;
    for (let i = 0; i < n; i++) {
      pos.push(Math.cos((i / n) * 2 * Math.PI) * r, Math.sin((i / n) * 2 * Math.PI) * r, 0);
      col.push(c, c, c);
      const j = (i + 1) % n;
      const outer = 1 + k * n;
      const inner = outer - n;
      if (k === 0) idx.push(0, outer + i, outer + j);
      else idx.push(inner + i, outer + i, outer + j, inner + i, outer + j, inner + j);
    }
  });
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  return g;
}

/** Half as high as a person, and how near to the middle of one a lamp may be in the picture, in metres. */
const MIDDLE = 0.85;
const LAMP_CLEAR = 1.5;

/** How near the nearest part is of all that is drawn with a landmark. */
const toView = (a: Area, p: Place, x: number, y: number): number => Math.min(toPlace(p, x, y), toOutwork(a, p, x, y));

/** The wrecks, huts, cave mouths and the mast. */
export class LandmarksView {
  readonly group = new Group();
  private shown = new Map<string, Mesh>();
  private area: Area | null = null;
  /** How what stands at each mouth looks now, as `outsideGeometry` has it. */
  private outside = '';
  /** Not lit and not hidden by the night, or nobody could steer by them. */
  private lampMat = new MeshBasicMaterial({ name: 'beacon lamp', color: BEACON.color });
  private haloMat = new MeshBasicMaterial({ name: 'beacon glow', vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false });
  private lamps = new Group();
  private boxes: Mesh[] = [];
  private halos: Mesh[] = [];

  constructor(private material: Material) {
    const lamp = new BoxGeometry(0.6, 0.45, 0.6);
    const halo = haloGeometry();
    for (const y of MAST_LAMPS) {
      const box = new Mesh(lamp, this.lampMat);
      const glow = new Mesh(halo, this.haloMat);
      box.position.y = glow.position.y = y;
      glow.scale.setScalar(3.2);
      // After the water, which is see-through as well.
      glow.renderOrder = 2;
      this.boxes.push(box);
      this.halos.push(glow);
      this.lamps.add(box, glow);
    }
    this.lamps.visible = false;
    this.group.add(this.lamps);
  }

  /** One more lamp with its glow, in colours of its own. The programs are those of the mast. */
  lantern(): { lamp: Mesh; glow: Mesh } {
    const [lamp, glow] = [new Mesh(this.boxes[0]!.geometry, this.lampMat.clone()), new Mesh(this.halos[0]!.geometry, this.haloMat.clone())];
    glow.renderOrder = 2;
    return { lamp, glow };
  }

  /** Makes each model that `update` will ask for there, one at a time. */
  models(area: Area, x: number, y: number, radius: number): (() => void)[] {
    return area.places.filter((p) => toView(area, p, x, y) < radius).flatMap((p) => [() => void landmarkGeometry(p.id), ...outsideModels(area, p)]);
  }

  /** `dark` is 0 by day and 1 at night, `seconds` the time by which the beacon flashes, or null once it is silent. */
  update(area: Area, x: number, y: number, radius: number, camera: Camera, dark: number, seconds: number | null, outside: Outside): void {
    if (area !== this.area) {
      this.area = area;
      for (const m of this.shown.values()) this.group.remove(m);
      this.shown.clear();
    }
    this.lamps.visible = false;
    const key = JSON.stringify(outside);
    const other = key !== this.outside;
    this.outside = key;
    for (const p of area.places) {
      const near = toView(area, p, x, y) < radius;
      const mesh = this.shown.get(p.id);
      if (mesh && !near) {
        this.group.remove(mesh);
        this.shown.delete(p.id);
      }
      if (!near) continue;
      const floor = heightAt(area, Math.floor(p.x), Math.floor(p.y)) / 2;
      if (!mesh) this.shown.set(p.id, this.raise(area, p, floor, outside));
      else if (other) mesh.geometry = outsideGeometry(area, p, outside);
      if (p.id !== 'mast' || seconds === null) continue;
      this.light(p, floor, camera, dark, beaconAt(seconds));
      // The bars around it are cut away in front of the player (`uCut`), and a lamp left hanging there would cover them.
      who.set(x, heightAt(area, Math.floor(x), Math.floor(y)) / 2 + MIDDLE, y);
      for (const box of this.boxes) {
        from.copy(this.lamps.position).add(box.position).sub(who);
        const depth = from.dot(ahead);
        box.visible = depth > 0 || from.addScaledVector(ahead, -depth).length() > LAMP_CLEAR;
      }
    }
  }

  private raise(area: Area, p: Place, floor: number, outside: Outside): Mesh {
    const mesh = new Mesh(outsideGeometry(area, p, outside), this.material);
    mesh.position.set(p.x, floor, p.y);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = mesh.receiveShadow = true;
    castPart(mesh);
    this.group.add(mesh);
    return mesh;
  }

  private light(p: Place, floor: number, camera: Camera, dark: number, on: number): void {
    this.lamps.visible = true;
    this.lamps.position.set(p.x + MAST_AT.x, floor, p.y + MAST_AT.z);
    this.lampMat.color.copy(red).multiplyScalar(0.35 + 0.65 * on);
    this.haloMat.color.copy(red).multiplyScalar(on * (0.2 + 0.4 * dark));
    camera.getWorldDirection(ahead);
    this.halos.forEach((h, i) => {
      h.quaternion.copy(camera.quaternion);
      h.position.set(0, MAST_LAMPS[i]!, 0).addScaledVector(ahead, -GLOW_FORWARD);
    });
  }

  /** What stands near a point and could cover somebody there. */
  tall(x: number, y: number, within: number): Bulk[] {
    if (!this.area) return [];
    return this.area.places.filter((p) => this.shown.has(p.id) && toPlace(p, x, y) < within)
      .map((p) => ({ x: p.x - p.half.x, y: this.shown.get(p.id)!.position.y, z: p.y - p.half.y, block: LANDMARK_BLOCK, vox: landmarkModel(p.id).vox }));
  }

  /** The meshes that are up now, by place. For tests. */
  get up(): ReadonlyMap<string, Mesh> {
    return this.shown;
  }
}

const ahead = new Vector3();
const from = new Vector3();
const who = new Vector3();
const red = new Color(BEACON.color);
