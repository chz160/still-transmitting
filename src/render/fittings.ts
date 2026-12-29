import { Group, Mesh, type BufferGeometry, type Material } from 'three';
import { CLUES } from '../data/clues.ts';
import type { Sim } from '../sim/sim.ts';
import type { Area } from '../sim/world/area.ts';
import { groundY } from './actors.ts';
import type { Outlined } from './marker.ts';
import { cageLampGeometry, CLUE_MODELS, lostPackGeometry, mouthGeometry } from './models/caves.ts';
import { rootLightGeometry } from './models/underground.ts';
import { castPart } from './voxel.ts';

const made = new Map<string, BufferGeometry>();
const once = (name: string, make: () => BufferGeometry) => made.get(name) ?? made.set(name, make()).get(name)!;

/** What belongs to a cave and is neither ground nor a plant: its lamps, its way out and what there is to look at. And packs that were lost, wherever they are. */
export class FittingsView {
  readonly group = new Group();
  private area: Area | null = null;
  private fixed: Mesh[] = [];
  private clues: Mesh[] = [];
  private packs = new Map<number, Mesh>();

  constructor(private material: Material) {}

  private stand(geometry: BufferGeometry, a: Area, x: number, y: number, turn = 0): Mesh {
    const mesh = new Mesh(geometry, this.material);
    mesh.rotation.y = turn;
    mesh.matrixAutoUpdate = false;
    this.put(mesh, a, x, y);
    mesh.castShadow = mesh.receiveShadow = true;
    castPart(mesh);
    this.group.add(mesh);
    return mesh;
  }

  private put(mesh: Mesh, a: Area, x: number, y: number): void {
    mesh.position.set(x, groundY(a, x, y), y);
    mesh.updateMatrix();
  }

  update({ area, state }: Sim): void {
    if (area !== this.area) {
      this.area = area;
      this.group.clear();
      this.packs.clear();
      this.fixed = (area.cave?.lamps ?? []).map((l) => (l.kind === 'mouth' ? this.stand(once('mouth', mouthGeometry), area, l.x, l.y - 0.38) : this.stand(l.kind === 'rootLight' ? once('root light', rootLightGeometry) : once('lamp', cageLampGeometry), area, l.x, l.y)));
      this.clues = (area.cave?.clues ?? []).map(({ id, x, y }) => this.stand(once(`clue ${CLUES[id].look}`, CLUE_MODELS[CLUES[id].look]), area, x, y));
    }
    for (const k of state.packs) {
      if (k.area !== area.id) continue;
      const mesh = this.packs.get(k.id);
      if (!mesh) this.packs.set(k.id, this.stand(once('pack', lostPackGeometry), area, k.x, k.y, k.id * 1.3));
      // One that nobody could get at any more has been moved while somebody else came ashore (`rescue`).
      else if (mesh.position.x !== k.x || mesh.position.z !== k.y) this.put(mesh, area, k.x, k.y);
    }
    for (const [id, mesh] of this.packs) {
      if (state.packs.some((k) => k.id === id && k.area === area.id)) continue;
      mesh.removeFromParent();
      this.packs.delete(id);
    }
  }

  /** The heap as it is drawn, to put a line around it. */
  modelOf(id: number): Outlined | null {
    return this.packs.get(id) ?? null;
  }

  /** The same for something to look at, by its place in the list of the area. */
  clueAt(index: number): Outlined | null {
    return this.clues[index] ?? null;
  }

  /** How many things stand there now. For tests. */
  get shown(): number {
    return this.fixed.length + this.clues.length + this.packs.size;
  }
}
