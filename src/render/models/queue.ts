import type { BufferGeometry } from 'three';
import type { TraceKind } from '../../data/attention.ts';
import { CAVES } from '../../data/caves.ts';
import { NODES, type NodeKind } from '../../data/nodes.ts';
import type { CaveId } from '../../data/places.ts';
import type { Area } from '../../sim/world/area.ts';
import { getArea } from '../../sim/world/world.ts';
import { keptGeometry } from '../actors.ts';
import { outlineOf } from '../cover.ts';
import { allCavernModels } from '../caverns.ts';
import { allChamberModels } from '../chamber.ts';
import { allFittingModels } from '../fittings.ts';
import { leftovers } from '../props.ts';
import { allRemainModels } from '../remains.ts';
import { LOOKS } from '../structures.ts';
import { ANIMAL_LOOKS, animalGeometry } from './animals.ts';
import { landmarkGeometry } from './landmarks.ts';
import { KEPT_OUTFITS } from './people.ts';
import { propGeometry, VARIANTS } from './props.ts';
import { outsideModels } from './outside.ts';
import { allPuzzleModels } from './puzzles.ts';
import { structureGeometry, type Look } from './structures.ts';
import { allItemModels } from './tools.ts';
import { traceGeometry } from './traces.ts';

/** `square` for what stands in quarter turns. */
const withOutline = (g: BufferGeometry, square = false) => void outlineOf(g, square);
const TRACES: readonly TraceKind[] = ['print', 'flag', 'lid'];
const structure = (look: Look) => () => withOutline(structureGeometry(look), true);

/**
 * Making a model takes a few milliseconds, and a large landmark a few frames' worth. So all that can turn up in the middle of play is made ahead of time,
 * one after the other. Everything is kept where it is made, so whoever needs a model before its turn makes it then, and the queue finds it done.
 */
export class ModelQueue {
  private area: Area | null = null;
  private next: (() => void)[] = [];
  // What comes without a warning, or in a fight, is at the front.
  private todo: (() => void)[] = [
    ...KEPT_OUTFITS.map((o) => () => void keptGeometry(o)),
    ...ANIMAL_LOOKS.map(([kind, id]) => () => void animalGeometry(kind, id)),
    ...(Object.keys(NODES) as NodeKind[]).flatMap((kind) => Array.from({ length: VARIANTS }, (_, v) => () => withOutline(propGeometry(kind, v)))),
    ...LOOKS.map(structure),
    ...allItemModels,
    ...TRACES.map((kind) => () => void traceGeometry(kind)),
    ...leftovers,
    ...allCavernModels,
    ...allFittingModels,
    ...outsideModels,
    ...allPuzzleModels,
    ...allChamberModels,
    ...allRemainModels,
    // The map of a cave, which the simulation would otherwise build in the middle of a tick when somebody goes in.
    ...(Object.keys(CAVES) as CaveId[]).map((id) => () => void getArea(id)),
  ];

  get done(): boolean {
    return !this.todo.length && !this.next.length;
  }

  /** What the next picture shows is not all there yet. */
  get short(): boolean {
    return this.next.length > 0;
  }

  /** What the next picture shows goes before all else, in place of what was last asked for here. */
  first(todo: (() => void)[]): void {
    this.next = todo;
  }

  /** What will be wanted soon goes before the rest, but no picture waits for it. What is new here is taken in, and of what was here before only that comes along which is still to be made. */
  soon(some: readonly (() => void)[]): void {
    this.todo = [...this.left(some), ...this.without(some)];
  }

  /** The same, but behind the rest. */
  later(some: readonly (() => void)[]): void {
    this.todo = [...this.without(some), ...this.left(some)];
  }

  private left(some: readonly (() => void)[]): (() => void)[] {
    const todo = new Set(this.todo);
    const left = some.filter((o) => !this.known.has(o) || todo.has(o));
    for (const o of some) this.known.add(o);
    return left;
  }
  private without(some: readonly (() => void)[]): (() => void)[] {
    const these = new Set(some);
    return this.todo.filter((o) => !these.has(o));
  }
  private readonly known = new WeakSet<() => void>();

  /** Landmarks take the longest, and are far off at first. */
  enter(area: Area): void {
    if (area === this.area) return;
    this.area = area;
    this.todo.push(...area.places.map((p) => () => void landmarkGeometry(p.id)));
  }

  /** Makes the next one. Returns false if there is none left. */
  step(): boolean {
    const next = this.next.shift() ?? this.todo.shift();
    next?.();
    return next !== undefined;
  }
}
