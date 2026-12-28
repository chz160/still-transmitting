import type { AreaId } from '../types.ts';
import type { Area } from './area.ts';
import { buildIsland, islandInSteps } from './island.ts';
import { buildTestIsland } from './testIsland.ts';

const builders: Partial<Record<AreaId, () => Area>> = { test: buildTestIsland, island: buildIsland };
const built = new Map<AreaId, Area>();

/** Has an area ready for `getArea`, with halts on the way. Only the island takes long enough for that. */
export function* areaInSteps(id: AreaId): Generator<void, void> {
  if (id === 'island' && !built.has(id)) built.set(id, yield* islandInSteps());
  else getArea(id);
}

/** Areas are the same in every game, so each is built once and shared. */
export function getArea(id: AreaId): Area {
  let a = built.get(id);
  if (!a) {
    const build = builders[id];
    if (!build) throw new Error(`Unknown area ${id}`);
    a = build();
    built.set(id, a);
  }
  return a;
}
