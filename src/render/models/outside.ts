import type { BufferGeometry } from 'three';
import type { PlaceId } from '../../data/places.ts';
import { STATION_IDS, STATIONS } from '../../data/puzzles.ts';
import { mergeUpright, type Part } from '../voxel.ts';
import { landmarkGeometry, LEDGE } from './landmarks.ts';
import { cableGeometry, panelsGeometry, rackModels, winchModels, winchParts, type Needle, type Winch } from './puzzles.ts';

/**
 * What the puzzles of the caves have out on the island. It is one mesh with the landmark that it stands at, because there is room for hardly one more under the open sky (docs/BUDGETS.md).
 * It is only put together again when somebody has changed something there, and that takes less than a millisecond, since the models themselves are kept.
 */
export interface Outside {
  /** Which of the panels at the Tidewell are clean, and what their meter shows. */
  clean: readonly [boolean, boolean, boolean];
  needle: Needle;
  /** The one at the survey tower. */
  winch: Winch;
}

const PANELS = STATION_IDS.flatMap((id) => {
  const { outside, label } = STATIONS[id];
  return outside?.place === 'tidewell' && label === 'Wipe' ? [outside] : [];
});
/** From the dark of the cave to the meter, from the middle of the landmark. */
const CABLE = [[-0.5, 0.2], [-0.75, 1.15], [-1.05, 1.65], [-1.4, 1.72]] as const;

/** Where the middle of the rack is, from the middle of the landmark. */
export const RACK = { x: PANELS.reduce((n, o) => n + o.dx, 0) / PANELS.length, y: LEDGE, z: PANELS[0]!.dy };

const made = new Map<PlaceId, { key: string; geometry: BufferGeometry }>();
let cable: BufferGeometry | undefined;
const cableOut = () => (cable ??= cableGeometry(CABLE.map(([x, y]) => ({ x, y })), () => 0.25));
/** All that goes with the landmark into the first picture, one at a time. Putting it together is quick then, and so is the cable, so the queue for later does without that. */
export const outsideModels: Partial<Record<PlaceId, readonly (() => void)[]>> = { tidewell: [...rackModels, () => void cableOut()], tower: winchModels };
const TOWER = STATIONS.towerWinch.outside!;

/** A landmark with whatever stands there. */
export function outsideGeometry(id: PlaceId, { clean, needle, winch }: Outside): BufferGeometry {
  const base = landmarkGeometry(id);
  if (!outsideModels[id]) return base;
  const key = id === 'tower' ? `${winch.down} ${winch.turn}` : `${clean.join()} ${needle}`;
  const known = made.get(id);
  if (known?.key === key) return known.geometry;
  const at = { quarters: 0, y: 0 };
  const stands: Part = { geometry: base, x: 0, z: 0, ...at, casts: true };
  const parts: Part[] = id === 'tower' ? [stands, ...winchParts(winch, { x: TOWER.dx, z: TOWER.dy })] : [stands, { geometry: panelsGeometry(clean, needle), ...at, ...RACK, casts: true }, { geometry: cableOut(), x: 0, z: 0, ...at }];
  const geometry = mergeUpright(parts);
  geometry.computeBoundingSphere();
  known?.geometry.dispose();
  made.set(id, { key, geometry });
  return geometry;
}
