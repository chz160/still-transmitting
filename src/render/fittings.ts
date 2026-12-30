import { Group, Matrix4, Mesh, type BufferGeometry, type Material } from 'three';
import { CLUES } from '../data/clues.ts';
import type { Sim } from '../sim/sim.ts';
import type { Area } from '../sim/world/area.ts';
import { groundY } from './actors.ts';
import type { Outlined } from './marker.ts';
import { cageLampGeometry, CLUE_MODELS, lostPackGeometry, mouthGeometry } from './models/caves.ts';
import { rootLightGeometry } from './models/underground.ts';
import { Batch } from './props.ts';
import { castPart } from './voxel.ts';

const made = new Map<string, BufferGeometry>();
const once = (name: string, make: () => BufferGeometry) => made.get(name) ?? made.set(name, make()).get(name)!;

/** What belongs to a cave and is neither ground nor a plant: its lamps, its way out and what there is to look at. And packs that were lost, wherever they are. */
export class FittingsView {
  readonly group = new Group();
  private area: Area | null = null;
  private fixed: Mesh[] = [];
  private clues: Mesh[] = [];
  /** All packs are one draw call and one shadow. Several who died at the same camp leave as many of them. */
  private packs: Batch;
  private at = new Map<number, Matrix4>();
  /** What was laid out last. */
  private laid = '';

  constructor(private material: Material) {
    this.packs = new Batch(this.group, once('pack', lostPackGeometry), material, true, 8);
    this.packs.flush();
  }

  private stand(geometry: BufferGeometry, a: Area, x: number, y: number): Mesh {
    const mesh = new Mesh(geometry, this.material);
    mesh.matrixAutoUpdate = false;
    mesh.position.set(x, groundY(a, x, y), y);
    mesh.updateMatrix();
    mesh.castShadow = mesh.receiveShadow = true;
    castPart(mesh);
    this.group.add(mesh);
    return mesh;
  }

  update({ area, state }: Sim): void {
    if (area !== this.area) {
      this.area = area;
      for (const mesh of [...this.fixed, ...this.clues]) mesh.removeFromParent();
      this.fixed = (area.cave?.lamps ?? []).map((l) => (l.kind === 'mouth' ? this.stand(once('mouth', mouthGeometry), area, l.x, l.y - 0.38) : this.stand(l.kind === 'rootLight' ? once('root light', rootLightGeometry) : once('lamp', cageLampGeometry), area, l.x, l.y)));
      this.clues = (area.cave?.clues ?? []).map(({ id, x, y }) => this.stand(once(`clue ${CLUES[id].look}`, CLUE_MODELS[CLUES[id].look]), area, x, y));
    }
    const here = state.packs.filter((k) => k.area === area.id);
    // One that nobody could get at any more has been moved while somebody else came ashore (`rescue`).
    const laid = [area.id, ...here.map((k) => `${k.id} ${k.x} ${k.y}`)].join();
    if (laid === this.laid) return;
    this.laid = laid;
    this.at.clear();
    this.packs.n = 0;
    for (const k of here) {
      const m = new Matrix4().makeRotationY(k.id * 1.3).setPosition(k.x, groundY(area, k.x, k.y), k.y);
      this.at.set(k.id, m);
      this.packs.add(m.elements);
    }
    this.packs.seen = this.packs.n;
    this.packs.flush();
    // They stay where they are, so whether any of them is in the picture can be told once for all.
    this.packs.mesh.frustumCulled = true;
    this.packs.mesh.computeBoundingSphere();
  }

  /** The heap as it is drawn, to put a line around it. */
  modelOf(id: number): Outlined | null {
    const matrix = this.at.get(id);
    return matrix ? { geometry: this.packs.mesh.geometry, matrix } : null;
  }

  /** The same for something to look at, by its place in the list of the area. */
  clueAt(index: number): Outlined | null {
    return this.clues[index] ?? null;
  }

  /** How many things stand there now. For tests. */
  get shown(): number {
    return this.fixed.length + this.clues.length + this.at.size;
  }
}
