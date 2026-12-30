import { BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferAttribute, type Material } from 'three';
import { COLLAPSE, STRUCK } from '../data/cues.ts';
import { COLLECTOR, STRUCTURE_IDS, type StructureKind } from '../data/structures.ts';
import type { Sim } from '../sim/sim.ts';
import { buildStage, burning, damageState, footprint, gateOpen, isRuin, middleOf, waterIn } from '../sim/systems/structures.ts';
import type { Structure } from '../sim/types.ts';
import { heightAt } from '../sim/world/area.ts';
import type { Standing } from './cover.ts';
import { flashes } from './flashes.ts';
import type { Outlined } from './marker.ts';
import { leanOf, WAYS } from './models/ruins.ts';
import { flameGeometry, FULL, structureGeometry, type Look } from './models/structures.ts';
import { Batch, type View } from './props.ts';
import { allRemainModels, Remains } from './remains.ts';
import { castPart, mergeUpright, rangesOf, type Part } from './voxel.ts';

const UP = new Vector3(0, 1, 0);
const pos = new Vector3();
const scl = new Vector3();
const q = new Quaternion();
const m4 = new Matrix4();
const at = new Matrix4();

/** How far outside the picture pieces are still drawn, for their shadows, and how far the view moves before they are sorted out anew. */
const MARGIN = 6;
const REACH = 2;
/** Metres along one side of the blocks by which ruins come and go. */
const BLOCK = 16;

/** No piece is higher than this, in metres. */
const HIGHEST = 2.4;
/** How far one that falls has come down after so many seconds. */
const sunk = (t: number) => 0.5 * COLLAPSE.gravity * t * t;

/** Most fires that are drawn at once. */
const FLAMES = 48;

/** How full a collector looks: dry, a third, two thirds, full. */
const levelOf = (s: Structure): number => (s.kind === 'collector' && s.done ? Math.ceil((waterIn(s) / COLLECTOR.holds) * FULL) : 0);

/** What is added to a look for each way to go to ruin. */
const RUINED = 100_000;

/** A look as one number, so that comparing what is shown with the state leaves nothing to clean up. */
const codeOf = (sim: Sim, s: Structure): number =>
  // Of a ruin only which way it went, and whether there is anything left in the box: without a lid it is empty. A gate stands open.
  isRuin(s) ? (1 + (s.id % WAYS)) * RUINED + STRUCTURE_IDS.indexOf(s.kind) * 1000 + 60 + (s.kind === 'gate' || s.box?.length === 0 ? 2 : 0) :
  STRUCTURE_IDS.indexOf(s.kind) * 1000 + levelOf(s) * 100 + buildStage(s) * 20 + damageState(s) * 4 + ((s.kind === 'gate' && s.done && gateOpen(sim, s)) || s.taken ? 2 : 0) + (burning(sim, s) ? 1 : 0);

/** Looks as most of its kind do. A collector does while it is full. */
const isWhole = (s: Structure) => s.done && !isRuin(s) && damageState(s) === 0 && (s.kind !== 'collector' || levelOf(s) === FULL);

/** Whether it burns does not change the model, only the flame on it. */
const lookOf = (code: number): Look => ({ ...(code >= RUINED && { ruin: Math.floor(code / RUINED) }), kind: STRUCTURE_IDS[Math.floor((code % RUINED) / 1000)]!, stage: Math.floor((code % 100) / 20), damage: Math.floor((code % 20) / 4), open: ((code % 4) & 2) !== 0, water: Math.floor((code % 1000) / 100) });

/** How crooked a piece of a ruin stands, in the world. */
const leaning = (s: Structure, code: number): readonly [number, number] => {
  if (code < RUINED) return [0, 0];
  const [x, z] = leanOf(s.kind, Math.floor(code / RUINED));
  const [c, n] = [[1, 0], [0, 1], [-1, 0], [0, -1]][s.rot]! as [number, number];
  return [x * c - z * n, x * n + z * c];
};

/** A piece as this view shows it, for whoever draws it somewhere else: its model, how crooked it stands, and whether it burns. Two with the same `code` look the same. */
export const dressOf = (sim: Sim, s: Structure): { code: number; look: Look; lean: readonly [number, number]; burns: boolean } => {
  const code = codeOf(sim, s);
  return { code, look: lookOf(code), lean: leaning(s, code), burns: (code & 1) === 1 };
};

/** A finished piece, and a collector with as much water in it as there can be. */
const finished = (kind: StructureKind, damage: number, open = false): Look[] =>
  (kind === 'collector' ? [FULL, 2, 1, 0] : [FULL]).map((water) => ({ kind, stage: 3, damage, open, water }));

/** A piece of a ruin, in each of the ways that it can have gone. A gate stands open, and a box does once it is empty (`codeOf`). */
const ruined = (kind: StructureKind): Look[] =>
  Array.from({ length: WAYS }, (_, i) => (kind === 'storage' ? [false, true] : [kind === 'gate']).map((open) => ({ kind, stage: 3, damage: 0, open, water: 0, ruin: i + 1 }))).flat();

/** Every way that a piece can look, with those first that are seen the most: whole, then damaged and open where it can be, then unfinished. */
export const LOOKS: readonly Look[] = [
  ...STRUCTURE_IDS.flatMap((kind) => finished(kind, 0)),
  ...STRUCTURE_IDS.flatMap((kind) => [1, 2, 3].flatMap((damage) => finished(kind, damage))),
  ...(['gate', 'storage'] as const).flatMap((kind) => [0, 1, 2, 3].flatMap((damage) => finished(kind, damage, true))),
  ...STRUCTURE_IDS.flatMap((kind) => [2, 1, 0].map((stage) => ({ kind, stage, damage: 0, open: false, water: 0 }))),
  // They stand far from where somebody new comes ashore.
  ...STRUCTURE_IDS.flatMap(ruined),
];

interface Shown {
  piece: Structure;
  /** Where it stood when this was made. */
  x: number;
  y: number;
  rot: number;
  code: number;
  geometry: BufferGeometry;
  matrix: Matrix4;
  /** Where it is among those that are drawn together, unless it is `worn`. */
  batch?: Batch;
  index?: number;
  /** How it stands even when nothing moves it, for each metre of height. */
  lean: readonly [number, number];
}

/** A piece that shakes, or one that is gone already and comes down. */
interface Motion {
  since: number;
  /** Which way, and how far. */
  dx: number;
  dz: number;
  by: number;
  beats: number;
  falls?: { s: Structure; code: number };
}

/** Where a piece is in the mesh of the damaged ones. */
interface Span {
  from: number;
  n: number;
  x: number;
  y: number;
  z: number;
}

/**
 * Draws everything that is built or marked out. What is whole is drawn together with others of its kind. What is damaged or not finished comes in
 * many looks but changes seldom, so all of that is one mesh: a base after a raid costs few more draw calls than a new one. The ruins are in there as well, with everything else that
 * the dead have left (`Remains`).
 */
export class StructuresView {
  readonly group = new Group();
  readonly remains = new Remains();
  private sum = 0;
  private batches = new Map<number, Batch>();
  private worn: Mesh;
  private wornKey = '';
  private shown = new Map<number, Shown>();
  private flames: InstancedMesh;
  /** Where flames burn, and their size. */
  readonly fires: { x: number; y: number; z: number; size: number }[] = [];
  private from = { x: 1e9, z: 1e9 };
  private stale = true;
  private motions = new Map<number, Motion>();
  private spans = new Map<number, Span>();
  /** The corners of `worn` as they are at rest. Only needed once something in it moves. */
  private rest: Float32Array | null = null;
  private time = 0;

  constructor(private material: Material) {
    this.flames = new InstancedMesh(flameGeometry(), material, FLAMES);
    this.flames.frustumCulled = false;
    this.flames.count = 0;
    this.flames.visible = false;
    this.worn = new Mesh(new BufferGeometry(), material);
    this.worn.frustumCulled = false;
    this.worn.receiveShadow = true;
    this.worn.visible = false;
    castPart(this.worn);
    this.group.add(this.flames, this.worn);
  }

  /** Another game or area. */
  reset(): void {
    this.stale = true;
    this.motions.clear();
    // The next picture may be some frames away.
    this.worn.visible = false;
  }

  /** It is struck from one side and shakes. `gives` if it is about to fall. For those who asked for less motion it leans once and comes back. */
  strike(id: number, dx: number, dz: number, calm: boolean, gives = false): void {
    const known = this.motions.get(id);
    if (known?.falls) return;
    // The groan comes with the blow itself, which knows the direction.
    const [x, z] = gives && known ? [known.dx, known.dz] : [dx, dz];
    this.motions.set(id, { since: this.time, dx: x, dz: z, by: STRUCK.lean * (gives ? STRUCK.gives : 1), beats: calm ? 0.5 : STRUCK.beats });
  }

  /** It is broken and comes down, leaning the way that it was struck. What the state no longer holds is drawn until it lies on the ground. */
  collapse(id: number): void {
    const s = this.shown.get(id);
    if (!s) return;
    const { dx, dz } = this.motions.get(id) ?? { dx: 0, dz: 0 };
    this.motions.set(id, { since: this.time, dx, dz, by: COLLAPSE.lean, beats: 0, falls: { s: { ...s.piece }, code: s.code & ~1 } });
    this.stale = true;
  }

  /** Makes each model that this game asks for at first, one at a time. Those of the whole area, because what is worn is drawn in one piece. */
  models(sim: Sim): (() => void)[] {
    const codes = new Set(sim.state.structures.filter((s) => s.area === sim.area.id).map((s) => codeOf(sim, s) & ~1));
    // The damaged ones cast the shadow of a whole one, and a collector that is not full that of a full one. Those of a ruin cast their own.
    const looks = [...codes].flatMap((code) => (code >= RUINED ? [lookOf(code)] : [lookOf(code), { ...lookOf(code), damage: 0, water: FULL }]));
    const { fallen, packs } = sim.state;
    return [...looks.map((look) => () => void structureGeometry(look)), ...(fallen.length || packs.length ? allRemainModels : [])];
  }

  update(sim: Sim, view: View, time: number): void {
    this.time = time;
    for (const [id, m] of this.motions) {
      if (!m.falls || sunk(time - m.since) < HIGHEST) continue;
      this.motions.delete(id);
      this.stale = true;
    }
    if (this.changed(sim, view)) this.fill(sim, view);
    for (const [id, m] of this.motions) this.move(id, m);
    this.fires.forEach((f, i) => {
      const wave = flashes.steady ? 0 : Math.sin(time * 11 + i * 1.7) * 0.1 + Math.sin(time * 27 + i) * 0.06;
      this.flames.setMatrixAt(i, m4.compose(pos.set(f.x, f.y, f.z), q.identity(), scl.set(f.size * (1 - wave * 0.4), f.size * (1 + wave), f.size * (1 - wave * 0.4))));
    });
    if (this.fires.length) this.flames.instanceMatrix.needsUpdate = true;
  }

  /** Moves everything about a piece except its foot. */
  private move(id: number, m: Motion): void {
    const t = this.time - m.since;
    const left = 1 - t / STRUCK.time;
    if (!m.falls && left <= 0) this.motions.delete(id);
    const lean = m.falls ? m.by * Math.min(1, t * 2) : left > 0 ? m.by * left ** 2 * Math.sin((1 - left) * m.beats * Math.PI * 2) : 0;
    const [lx, lz] = [m.dx * lean, m.dz * lean];
    const shown = this.shown.get(id);
    if (shown) {
      // Up stays up, but the higher a point is the farther it goes to the side. The outline around it follows.
      shown.matrix.elements[4] = lx + shown.lean[0];
      shown.matrix.elements[6] = lz + shown.lean[1];
      if (shown.batch) shown.batch.write(shown.index!, shown.matrix.elements);
    }
    const span = this.spans.get(id);
    if (!span) return;
    const corners = this.worn.geometry.getAttribute('position') as BufferAttribute;
    const now = corners.array as Float32Array;
    this.rest ??= now.slice();
    const down = m.falls ? sunk(t) : 0;
    for (let i = span.from; i < span.from + span.n; i += 3) {
      const h = this.rest[i + 1]! - span.y;
      now[i] = this.rest[i]! + lx * h;
      now[i + 1] = span.y + Math.max(0, h - down);
      now[i + 2] = this.rest[i + 2]! + lz * h;
    }
    corners.addUpdateRange(span.from, span.n);
    corners.needsUpdate = true;
  }

  private changed(sim: Sim, view: View): boolean {
    if (this.stale || this.sum !== this.remains.sum(sim) || Math.abs(view.x - this.from.x) + Math.abs(view.z - this.from.z) > REACH) return true;
    const list = sim.state.structures;
    let n = 0;
    for (const s of list) {
      const known = this.shown.get(s.id);
      if (!known) {
        if (this.near(sim, s)) return true;
      } else if (++n && (known.code !== codeOf(sim, s) || known.x !== s.x || known.y !== s.y || known.rot !== s.rot)) return true;
    }
    return n !== this.shown.size;
  }

  private range = 0;
  private near(sim: Sim, s: Structure): boolean {
    return s.area === sim.area.id && Math.hypot(s.x - this.from.x, s.y - this.from.z) < this.range;
  }
  /** The same by whole blocks of ground, so that a ruin does not have to be put together anew at every other step past it. */
  private around = (x: number, y: number): boolean =>
    Math.hypot((Math.floor(x / BLOCK) + 0.5) * BLOCK - this.from.x, (Math.floor(y / BLOCK) + 0.5) * BLOCK - this.from.z) < this.range + BLOCK * 0.75;

  private fill(sim: Sim, view: View): void {
    this.stale = false;
    this.sum = this.remains.sum(sim);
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
      const lean = leaning(s, code);
      matrix.elements[4] = lean[0];
      matrix.elements[6] = lean[1];
      near.push({ s, code, matrix });
      this.shown.set(s.id, { piece: s, x: s.x, y: s.y, rot: s.rot, code, geometry: structureGeometry(lookOf(code)), matrix, lean });
      if (code & 1 && this.fires.length < FLAMES) this.fires.push(s.kind === 'standingTorch' ? { x, y: y + 1.6, z, size: 0.7 } : { x, y: y + 0.2, z, size: 1.05 });
    }
    for (const { s, code, matrix } of near) {
      if (!isWhole(s)) continue;
      const batch = this.batch(code);
      Object.assign(this.shown.get(s.id)!, { batch, index: batch.add(matrix.elements) });
    }
    for (const b of this.batches.values()) b.seen = b.n;
    // The damaged ones cast the shadow of a whole one. Those of a ruin cast their own.
    for (const { s, code, matrix } of near) if (s.done && !isRuin(s) && !isWhole(s)) this.batch(code).add(matrix.elements);
    for (const b of this.batches.values()) b.flush();
    this.fillWorn(sim);
    // A base left behind on the other side of the island costs nothing.
    this.worn.visible = this.left > 0 || near.some(({ s }) => !isWhole(s)) || [...this.motions.values()].some((m) => m.falls);
    this.flames.count = this.fires.length;
    this.flames.visible = this.fires.length > 0;
  }

  /** The one that draws whole pieces like this one. */
  private batch(code: number): Batch {
    const look = { ...lookOf(code), damage: 0, water: FULL };
    const key = STRUCTURE_IDS.indexOf(look.kind) * 2 + Number(look.open);
    let batch = this.batches.get(key);
    if (!batch) this.batches.set(key, (batch = new Batch(this.group, structureGeometry(look), this.material, true, 8)));
    return batch;
  }

  /** So many things in `worn` belong to the dead. */
  private left = 0;

  /** Holds the damaged ones of the whole area, so that it does not have to be made again when the player walks. There can be more ruins than that, so of them it has those that are near. */
  private fillWorn(sim: Sim): void {
    const list = sim.state.structures.filter((s) => s.area === sim.area.id && (isRuin(s) ? this.around(s.x, s.y) : !isWhole(s))).map((s) => ({ s, code: codeOf(sim, s) & ~1 }));
    for (const { falls } of this.motions.values()) if (falls) list.push(falls);
    const parts = this.remains.parts(sim, this.around);
    this.left = parts.length + list.filter(({ s }) => isRuin(s)).length;
    const key = `${sim.area.id} ${list.map(({ s, code }) => `${s.id}:${code}:${s.x}:${s.y}:${s.rot}`).join()} ${parts.map((o) => `${o.geometry.id}:${o.x}:${o.z}:${o.quarters}`).join()}`;
    if (key === this.wornKey) return;
    this.wornKey = key;
    this.worn.geometry.dispose();
    this.spans.clear();
    this.rest = null;
    let from = 0;
    this.worn.geometry = mergeUpright([
      ...list.map(({ s, code }): Part => {
        const { x, y: z } = middleOf(s);
        const y = heightAt(sim.area, s.x, s.y) / 2;
        const geometry = structureGeometry(lookOf(code));
        const n = geometry.getAttribute('position').array.length;
        this.spans.set(s.id, { from, n, x, y, z });
        from += n;
        return { geometry, x, y, z, quarters: s.rot, lean: leaning(s, code), casts: isRuin(s) };
      }),
      ...parts,
    ]);
    this.worn.castShadow = rangesOf(this.worn.geometry).shadow[1] > 0;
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
