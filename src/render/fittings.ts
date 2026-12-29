import { Group, Mesh, type BufferGeometry, type Material } from 'three';
import { CLUES, type ClueDef, type ClueId } from '../data/clues.ts';
import type { LightKind } from '../data/light.ts';
import type { Sim } from '../sim/sim.ts';
import type { Area } from '../sim/world/area.ts';
import { groundY } from './actors.ts';
import type { Outlined } from './marker.ts';
import { cageLampGeometry, CLUE_MODELS, lostPackGeometry, mouthGeometry } from './models/caves.ts';
import { once } from './models/once.ts';
import { rootLightGeometry } from './models/underground.ts';
import { castPart } from './voxel.ts';

const LAMP_MODELS: Partial<Record<LightKind, () => BufferGeometry>> = { mouth: mouthGeometry, rootLight: rootLightGeometry, cageLamp: cageLampGeometry };
const lampOf = (kind: LightKind) => once(`lamp ${kind}`, LAMP_MODELS[kind]!);
const clueLike = (look: ClueDef['look']) => once(`clue ${look}`, CLUE_MODELS[look]);
const clueOf = (id: ClueId) => clueLike(CLUES[id].look);
export const lostPack = () => once('pack', lostPackGeometry);

/** Makes each model that this map asks for, one at a time. */
export function fittingModels({ cave }: Area): (() => void)[] {
  const kinds = new Set(cave?.lamps.map((l) => l.kind));
  return [...[...kinds].map((kind) => () => void lampOf(kind)), ...(cave?.clues ?? []).map(({ id }) => () => void clueOf(id))];
}

/** The same for all caves, and the pack. */
export const allFittingModels: readonly (() => void)[] = [
  ...(Object.keys(LAMP_MODELS) as LightKind[]).map((kind) => () => void lampOf(kind)),
  ...(Object.keys(CLUE_MODELS) as ClueDef['look'][]).map((look) => () => void clueLike(look)),
  () => void lostPack(),
];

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
    mesh.position.set(x, groundY(a, x, y), y);
    mesh.rotation.y = turn;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = mesh.receiveShadow = true;
    castPart(mesh);
    this.group.add(mesh);
    return mesh;
  }

  update({ area, state }: Sim): void {
    if (area !== this.area) {
      this.area = area;
      this.group.clear();
      this.packs.clear();
      this.fixed = (area.cave?.lamps ?? []).map((l) => this.stand(lampOf(l.kind), area, l.x, l.y - (l.kind === 'mouth' ? 0.38 : 0)));
      this.clues = (area.cave?.clues ?? []).map(({ id, x, y }) => this.stand(clueOf(id), area, x, y));
    }
    for (const k of state.packs) if (k.area === area.id && !this.packs.has(k.id)) this.packs.set(k.id, this.stand(lostPack(), area, k.x, k.y, k.id * 1.3));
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
