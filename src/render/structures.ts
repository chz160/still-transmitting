import { BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Material } from 'three';
import { STRUCTURE_IDS } from '../data/structures.ts';
import type { Sim } from '../sim/sim.ts';
import { buildStage, burning, damageState, footprint, gateOpen, middleOf } from '../sim/systems/structures.ts';
import type { Structure } from '../sim/types.ts';
import { heightAt } from '../sim/world/area.ts';
import type { Standing } from './cover.ts';
import type { Outlined } from './marker.ts';
import { flameGeometry, structureGeometry, type Look } from './models/structures.ts';
import { Batch, type View } from './props.ts';
import { mergeUpright } from './voxel.ts';

const UP = new Vector3(0, 1, 0);
const pos = new Vector3();
const scl = new Vector3();
const q = new Quaternion();
const m4 = new Matrix4();
const at = new Matrix4();

/** How far outside the picture pieces are still drawn, for their shadows, and how far the view moves before they are sorted out anew. */
const MARGIN = 6;
const REACH = 2;

/** Most fires that are drawn at once. */
const FLAMES = 48;

/** A look as one number, so that comparing what is shown with the state leaves nothing to clean up. */
const codeOf = (sim: Sim, s: Structure): number =>
  STRUCTURE_IDS.indexOf(s.kind) * 100 + buildStage(s) * 20 + damageState(s) * 4 + ((s.kind === 'gate' && s.done && gateOpen(sim, s)) || s.taken ? 2 : 0) + (burning(sim, s) ? 1 : 0);

const isWhole = (s: Structure) => s.done && damageState(s) === 0;

/** Whether it burns does not change the model, only the flame on it. */
const lookOf = (code: number): Look => ({ kind: STRUCTURE_IDS[Math.floor(code / 100)]!, stage: Math.floor((code % 100) / 20), damage: Math.floor((code % 20) / 4), open: (code & 2) !== 0 });

/** Every way that a piece can look, with those first that are seen the most: whole, then damaged and open where it can be, then unfinished. */
export const LOOKS: readonly Look[] = [
  ...STRUCTURE_IDS.map((kind) => ({ kind, stage: 3, damage: 0, open: false })),
  ...STRUCTURE_IDS.flatMap((kind) => [1, 2, 3].map((damage) => ({ kind, stage: 3, damage, open: false }))),
  ...(['gate', 'storage'] as const).flatMap((kind) => [0, 1, 2, 3].map((damage) => ({ kind, stage: 3, damage, open: true }))),
  ...STRUCTURE_IDS.flatMap((kind) => [2, 1, 0].map((stage) => ({ kind, stage, damage: 0, open: false }))),
];

interface Shown {
  piece: Structure;
  code: number;
  geometry: BufferGeometry;
  matrix: Matrix4;
}

/**
 * Draws everything that is built or marked out. What is whole is drawn together with others of its kind. What is damaged or not finished comes in
 * many looks but changes seldom, so all of that is one mesh: a base after a raid costs few more draw calls than a new one.
 */
export class StructuresView {
  readonly group = new Group();
  private batches = new Map<number, Batch>();
  private worn: Mesh;
  private wornKey = '';
  private shown = new Map<number, Shown>();
  private flames: InstancedMesh;
  /** Where flames burn, and their size. */
  readonly fires: { x: number; y: number; z: number; size: number }[] = [];
  private from = { x: 1e9, z: 1e9 };
  private stale = true;

  constructor(private material: Material) {
    this.flames = new InstancedMesh(flameGeometry(), material, FLAMES);
    this.flames.frustumCulled = false;
    this.flames.count = 0;
    this.flames.visible = false;
    this.worn = new Mesh(new BufferGeometry(), material);
    this.worn.frustumCulled = false;
    this.worn.receiveShadow = true;
    this.worn.visible = false;
    this.group.add(this.flames, this.worn);
  }

  /** Another game or area. */
  reset(): void {
    this.stale = true;
  }

  /** Makes each model that this game asks for at first, one at a time. Those of the whole area, because what is worn is drawn in one piece. */
  models(sim: Sim): (() => void)[] {
    const codes = new Set(sim.state.structures.filter((s) => s.area === sim.area.id).map((s) => codeOf(sim, s) & ~1));
    // The damaged ones cast the shadow of a whole one.
    return [...codes].flatMap((code) => [lookOf(code), { ...lookOf(code), damage: 0 }]).map((look) => () => void structureGeometry(look));
  }

  update(sim: Sim, view: View, time: number): void {
    if (this.changed(sim, view)) this.fill(sim, view);
    this.fires.forEach((f, i) => {
      const wave = Math.sin(time * 11 + i * 1.7) * 0.1 + Math.sin(time * 27 + i) * 0.06;
      this.flames.setMatrixAt(i, m4.compose(pos.set(f.x, f.y, f.z), q.identity(), scl.set(f.size * (1 - wave * 0.4), f.size * (1 + wave), f.size * (1 - wave * 0.4))));
    });
    if (this.fires.length) this.flames.instanceMatrix.needsUpdate = true;
  }

  private changed(sim: Sim, view: View): boolean {
    if (this.stale || Math.abs(view.x - this.from.x) + Math.abs(view.z - this.from.z) > REACH) return true;
    const list = sim.state.structures;
    let n = 0;
    for (const s of list) {
      const known = this.shown.get(s.id);
      if (!known) {
        if (this.near(sim, s)) return true;
      } else if (++n && known.code !== codeOf(sim, s)) return true;
    }
    return n !== this.shown.size;
  }

  private range = 0;
  private near(sim: Sim, s: Structure): boolean {
    return s.area === sim.area.id && Math.hypot(s.x - this.from.x, s.y - this.from.z) < this.range;
  }

  private fill(sim: Sim, view: View): void {
    this.stale = false;
    this.from = { x: view.x, z: view.z };
    this.range = Math.hypot(view.halfW, view.halfH) + MARGIN;
    this.shown.clear();
    this.fires.length = 0;
    for (const b of this.batches.values()) b.n = b.seen = 0;
    const near: { s: Structure; code: number; matrix: Matrix4 }[] = [];
    for (const s of sim.state.structures) {
      if (!this.near(sim, s)) continue;
      const code = codeOf(sim, s);
      const { x, y: z } = middleOf(s);
      const y = heightAt(sim.area, s.x, s.y) / 2;
      const matrix = new Matrix4().compose(pos.set(x, y, z), q.setFromAxisAngle(UP, (-s.rot * Math.PI) / 2), scl.setScalar(1));
      near.push({ s, code, matrix });
      this.shown.set(s.id, { piece: s, code, geometry: structureGeometry(lookOf(code)), matrix });
      if (code & 1 && this.fires.length < FLAMES) this.fires.push(s.kind === 'standingTorch' ? { x, y: y + 1.6, z, size: 0.7 } : { x, y: y + 0.2, z, size: 1.05 });
    }
    for (const { s, code, matrix } of near) if (isWhole(s)) this.batch(code).add(matrix.elements);
    for (const b of this.batches.values()) b.seen = b.n;
    // The damaged ones cast the shadow of a whole one.
    for (const { s, code, matrix } of near) if (s.done && !isWhole(s)) this.batch(code).add(matrix.elements);
    for (const b of this.batches.values()) b.flush();
    this.fillWorn(sim);
    // A base left behind on the other side of the island costs nothing.
    this.worn.visible = near.some(({ s }) => !isWhole(s));
    this.flames.count = this.fires.length;
    this.flames.visible = this.fires.length > 0;
  }

  /** The one that draws whole pieces like this one. */
  private batch(code: number): Batch {
    const look = { ...lookOf(code), damage: 0 };
    const key = STRUCTURE_IDS.indexOf(look.kind) * 2 + Number(look.open);
    let batch = this.batches.get(key);
    if (!batch) this.batches.set(key, (batch = new Batch(this.group, structureGeometry(look), this.material, true, 8)));
    return batch;
  }

  /** Holds those of the whole area, so that it does not have to be made again when the player walks. */
  private fillWorn(sim: Sim): void {
    const list = sim.state.structures.filter((s) => s.area === sim.area.id && !isWhole(s)).map((s) => ({ s, code: codeOf(sim, s) & ~1 }));
    const key = `${sim.area.id} ${list.map(({ s, code }) => `${s.id}:${code}:${s.x}:${s.y}:${s.rot}`).join()}`;
    if (key === this.wornKey) return;
    this.wornKey = key;
    this.worn.geometry.dispose();
    this.worn.geometry = mergeUpright(
      list.map(({ s, code }) => {
        const { x, y: z } = middleOf(s);
        return { geometry: structureGeometry(lookOf(code)), x, y: heightAt(sim.area, s.x, s.y) / 2, z, quarters: s.rot };
      }),
    );
  }

  /** Every piece around a point that is tall enough to cover somebody, except one that stands there itself. */
  *tall(x: number, y: number, within: number): Generator<Standing> {
    for (const { piece: s, geometry: model, matrix } of this.shown.values()) {
      const { x0, y0, x1, y1 } = footprint(s.kind, s.x, s.y, s.rot);
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
      if (!model.boundingBox) model.computeBoundingBox();
      const h = model.boundingBox!.max.y;
      const { x: atX, y: floor, z: atZ } = pos.setFromMatrixPosition(matrix);
      if (h > 0.5 && Math.hypot(atX - x, atZ - y) < within) yield { x: atX, y: floor, z: atZ, h, size: 1, model, rot: s.rot };
    }
  }

  /** The model of a piece as it is drawn right now. */
  modelOf(id: number): Outlined | null {
    const s = this.shown.get(id);
    return s ? { geometry: s.geometry, matrix: at.copy(s.matrix) } : null;
  }
}
