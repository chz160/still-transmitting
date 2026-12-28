import type { AreaId } from '../types.ts';
import type { Area } from './area.ts';
import { buildCave } from './cave.ts';
import { buildIsland } from './island.ts';
import { buildTestIsland } from './testIsland.ts';

const builders: Partial<Record<AreaId, () => Area>> = { test: buildTestIsland, island: buildIsland, tidewell: () => buildCave('tidewell') };
const built = new Map<AreaId, Area>();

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

/** Where one comes out of a cave: its mouth on the island. */
export const mouthOf = (cave: AreaId): { x: number; y: number } => getArea('island').places.find((o) => o.id === cave)!.mouth!;
