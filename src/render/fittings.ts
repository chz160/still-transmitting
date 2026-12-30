import { Group, Mesh, type BufferGeometry, type Material } from 'three';
import { CLUES } from '../data/clues.ts';
import type { Sim } from '../sim/sim.ts';
import type { Area } from '../sim/world/area.ts';
import { groundY } from './actors.ts';
import type { Outlined } from './marker.ts';
import { cageLampGeometry, CLUE_MODELS, mouthGeometry } from './models/caves.ts';
import { rootLightGeometry } from './models/underground.ts';
import { castPart } from './voxel.ts';

const made = new Map<string, BufferGeometry>();
const once = (name: string, make: () => BufferGeometry) => made.get(name) ?? made.set(name, make()).get(name)!;

/** What belongs to a cave and is neither ground nor a plant: its lamps, its way out and what there is to look at. */
export class FittingsView {
  readonly group = new Group();
  private area: Area | null = null;
  private fixed: Mesh[] = [];
  private clues: Mesh[] = [];

  constructor(private material: Material) {}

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

  update({ area }: Sim): void {
    if (area !== this.area) {
      this.area = area;
      for (const mesh of [...this.fixed, ...this.clues]) mesh.removeFromParent();
      this.fixed = (area.cave?.lamps ?? []).map((l) => (l.kind === 'mouth' ? this.stand(once('mouth', mouthGeometry), area, l.x, l.y - 0.38) : this.stand(l.kind === 'rootLight' ? once('root light', rootLightGeometry) : once('lamp', cageLampGeometry), area, l.x, l.y)));
      this.clues = (area.cave?.clues ?? []).map(({ id, x, y }) => this.stand(once(`clue ${CLUES[id].look}`, CLUE_MODELS[CLUES[id].look]), area, x, y));
    }
  }

  /** Something to look at as it is drawn, by its place in the list of the area, to put a line around it. */
  clueAt(index: number): Outlined | null {
    return this.clues[index] ?? null;
  }

  /** How many things stand there now. For tests. */
  get shown(): number {
    return this.fixed.length + this.clues.length;
  }
}
