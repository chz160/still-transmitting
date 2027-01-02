import type { BufferGeometry } from 'three';
import type { PlaceId } from '../../data/places.ts';
import { STATION_IDS, STATIONS } from '../../data/puzzles.ts';
import type { Area, Place } from '../../sim/world/area.ts';
import { groundY } from '../actors.ts';
import { mergeUpright, type Part } from '../voxel.ts';
import { landmarkGeometry } from './landmarks.ts';
import { judithSitsGeometry, SHAFT, shaftGeometry, type Sluice } from './sump.ts';
import { cableGeometry, panelsGeometry, rackModels, shoreRock, SHORE_ROCK, winchModels, winchParts, type Needle, type Winch } from './puzzles.ts';

/**
 * What the puzzles of the caves have out on the island. It is one mesh with the landmark that it belongs to, also where it stands away from it, because there is room for hardly one more under the open sky
 * (docs/BUDGETS.md). It is only put together again when somebody has changed something there, and that takes less than a millisecond, since the models themselves are kept.
 */
export interface Outside {
  /** Which of the panels at the Tidewell are clean, and what their meter shows. */
  clean: readonly [boolean, boolean, boolean];
  needle: Needle;
  /** The one at the survey tower. */
  winch: Winch;
  /** The one at the gauge house. */
  sluice: Sluice;
  /** Somebody sits at Vale's camp in the sun. */
  rests: boolean;
}

const PANELS = STATION_IDS.flatMap((id) => {
  const { outside, label } = STATIONS[id];
  return outside?.place === 'tidewell' && label === 'Wipe' ? [outside] : [];
});
/** Where the middle of the rack is, from the middle of the landmark. */
const RACK = { x: PANELS.reduce((n, o) => n + o.dx, 0) / PANELS.length, z: PANELS[0]!.dy };
/** The floor of the cave is so much higher than the ground before it, in metres. */
const SILL = 0.25;

const outworkOf = (a: Area, id: PlaceId) => a.outworks.find((o) => o.place === id);
/** How high what a station stands on is there, in metres. */
export function standsOn(a: Area, x: number, y: number): number {
  const on = a.outworks.some(({ rock: r }) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  return groundY(a, x, y) + (on ? SHORE_ROCK.high : 0);
}

const made = new Map<PlaceId, { key: string; geometry: BufferGeometry }>();
/** There is only one of each, and the ground under it never changes. */
const cables = new Map<PlaceId, BufferGeometry>();
function cableOut(a: Area, p: Place): BufferGeometry {
  let g = cables.get(p.id);
  if (!g) {
    const floor = groundY(a, p.x, p.y);
    const inside = (x: number, y: number) => Math.abs(x) < p.half.x && Math.abs(y) < p.half.y;
    const points = outworkOf(a, p.id)!.cable.map(({ x, y }) => ({ x: x - p.x, y: y - p.y }));
    cables.set(p.id, (g = cableGeometry(points, (x, y) => (inside(x, y) ? SILL : standsOn(a, x + p.x, y + p.y) - floor))));
  }
  return g;
}
/** All that goes with a landmark into the first picture, one at a time. Putting it together is quick then. */
export const outsideModels = (a: Area, p: Place): (() => void)[] =>
  p.id === 'tower' ? [...winchModels] : p.id === 'gauge' ? [false, true].map((fitted) => () => void shaftGeometry({ fitted, turn: 0 })) : outworkOf(a, p.id) ? [...rackModels, () => void shoreRock(), () => void cableOut(a, p)] : [];
const TOWER = STATIONS.towerWinch.outside!;
const GAUGE = STATIONS.sumpSluice.outside!;
/** Where she sits at the camp: on the lower of the cases at its east side with her back to the upper one, from its middle, and how far she has turned to the sun. */
const SEAT = { x: 5.45, y: 0.3, z: 0.62, turn: 0.35 };

/** How far it is from a point to what belongs to a landmark and stands away from it. */
export function toOutwork(a: Area, p: Place, x: number, y: number): number {
  const rock = outworkOf(a, p.id)?.rock;
  return rock ? Math.hypot(rock.x + rock.w / 2 - x, rock.y + rock.h / 2 - y) : Infinity;
}

/** A landmark with whatever belongs to it. */
export function outsideGeometry(a: Area, p: Place, { clean, needle, winch, sluice, rests }: Outside): BufferGeometry {
  const { id } = p;
  const base = landmarkGeometry(id);
  const out = outworkOf(a, id);
  if (!out && id !== 'tower' && id !== 'gauge' && !(id === 'camp' && rests)) return base;
  const key = id === 'tower' ? `${winch.down} ${winch.turn}` : id === 'gauge' ? `${sluice.fitted} ${sluice.turn}` : id === 'camp' ? '' : `${clean.join()} ${needle}`;
  const known = made.get(id);
  if (known?.key === key) return known.geometry;
  const at = { quarters: 0, y: 0 };
  const parts: Part[] = [{ geometry: base, x: 0, z: 0, ...at, casts: true }];
  if (out) {
    const { rock: r } = out;
    const foot = groundY(a, r.x, r.y) - groundY(a, p.x, p.y);
    parts.push(
      { geometry: shoreRock(), quarters: 0, x: r.x + r.w / 2 - p.x, y: foot, z: r.y + r.h / 2 - p.y, casts: true },
      { geometry: panelsGeometry(clean, needle), quarters: 0, ...RACK, y: foot + SHORE_ROCK.high, casts: true },
      { geometry: cableOut(a, p), x: 0, z: 0, ...at },
    );
  } else if (id === 'gauge') parts.push({ geometry: shaftGeometry(sluice), ...at, x: GAUGE.dx + SHAFT.out, z: GAUGE.dy, casts: true });
  else if (id === 'camp') parts.push({ geometry: judithSitsGeometry(), quarters: 0, turn: SEAT.turn, x: SEAT.x, y: SEAT.y, z: SEAT.z, casts: true });
  else parts.push(...winchParts(winch, { x: TOWER.dx, z: TOWER.dy }));
  const geometry = mergeUpright(parts);
  geometry.computeBoundingSphere();
  known?.geometry.dispose();
  made.set(id, { key, geometry });
  return geometry;
}
