import { CAVES } from '../../data/caves.ts';
import type { CaveId } from '../../data/places.ts';
import type { AreaId } from '../types.ts';
import type { Area } from './area.ts';
import { buildCave } from './cave.ts';
import { buildIsland, islandInSteps } from './island.ts';
import { buildTestIsland } from './testIsland.ts';

/** What lies under the open sky. Nothing asks which these are, so another one only has to be added here. */
const lands: Partial<Record<AreaId, () => Area>> = { test: buildTestIsland, island: buildIsland };
const builders: Partial<Record<AreaId, () => Area>> = { ...lands, ...Object.fromEntries((Object.keys(CAVES) as CaveId[]).map((id) => [id, () => buildCave(id)])) };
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

/** Whether there is a map of it in this version. */
export const isArea = (id: string): id is AreaId => Object.hasOwn(builders, id);

/** Where one comes out of a cave: its mouth, on whatever map that is. */
export function mouthOf(cave: AreaId): { area: AreaId; x: number; y: number } {
  for (const area of (Object.keys(lands) as AreaId[]).reverse()) {
    const mouth = getArea(area).places.find((o) => o.id === cave)?.mouth;
    if (mouth) return { area, ...mouth };
  }
  throw new Error(`Nothing leads to ${cave}`);
}
