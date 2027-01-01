import { Group, Mesh, type BufferGeometry, type Material } from 'three';
import { CLUES, type ClueDef, type ClueId } from '../data/clues.ts';
import type { LightKind } from '../data/light.ts';
import type { Sim } from '../sim/sim.ts';
import { isSilent } from '../sim/systems/after.ts';
import { inLastRoom, type Area } from '../sim/world/area.ts';
import { groundY } from './actors.ts';
import type { Outlined } from './marker.ts';
import { cageLampGeometry, CLUE_MODELS, mouthGeometry } from './models/caves.ts';
import { once } from './models/once.ts';
import { embersGeometry } from './models/puzzles.ts';
import { rootLightGeometry } from './models/underground.ts';
import { castPart } from './voxel.ts';

const LAMP_MODELS: Partial<Record<LightKind, () => BufferGeometry>> = { mouth: mouthGeometry, rootLight: () => rootLightGeometry(true), cageLamp: cageLampGeometry, embers: embersGeometry };
export const lampGeometry = (kind: LightKind) => once(`lamp ${kind}`, LAMP_MODELS[kind]!);
/** A knot in the last room once the root is dead. */
const deadKnot = () => once('lamp rootLight, dead', () => rootLightGeometry(false));
const clueLike = (look: ClueDef['look']) => once(`clue ${look}`, CLUE_MODELS[look]);
const clueOf = (id: ClueId) => clueLike(CLUES[id].look);

/** Makes each model that this map asks for, one at a time. */
export function fittingModels({ cave }: Area): (() => void)[] {
  const kinds = new Set(cave?.lamps.map((l) => l.kind));
  return [...[...kinds].map((kind) => () => void lampGeometry(kind)), ...(cave?.relays.length ? [() => void deadKnot()] : []), ...(cave?.clues ?? []).map(({ id }) => () => void clueOf(id))];
}

/** The same for all caves. */
export const allFittingModels: readonly (() => void)[] = [
  ...(Object.keys(LAMP_MODELS) as LightKind[]).map((kind) => () => void lampGeometry(kind)),
  () => void deadKnot(),
  ...(Object.keys(CLUE_MODELS) as ClueDef['look'][]).map((look) => () => void clueLike(look)),
];

/** What belongs to a cave and is neither ground nor a plant: its lamps, its way out and what there is to look at. */
export class FittingsView {
  readonly group = new Group();
  private area: Area | null = null;
  private dead = false;
  private fixed: Mesh[] = [];
  private clues: Mesh[] = [];
  private open = true;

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

  /** `clues` is false for a picture that gives nothing away of what there is to be found. */
  update(sim: Sim, clues = true): void {
    const { area } = sim;
    const dead = isSilent(sim);
    if (area !== this.area || dead !== this.dead) {
      this.area = area;
      this.dead = dead;
      for (const mesh of [...this.fixed, ...this.clues]) mesh.removeFromParent();
      this.fixed = (area.cave?.lamps ?? []).map((l) => this.stand(dead && l.kind === 'rootLight' && inLastRoom(area, l) ? deadKnot() : lampGeometry(l.kind), area, l.x, l.y - (l.kind === 'mouth' ? 0.38 : 0)));
      this.clues = (area.cave?.clues ?? []).map(({ id, x, y }) => this.stand(clueOf(id), area, x, y));
      this.open = true;
    }
    if (clues !== this.open) for (const mesh of this.clues) mesh.visible = clues;
    this.open = clues;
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
