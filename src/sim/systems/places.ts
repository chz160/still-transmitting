import { FOUND_WITHIN, MAP_CELL, MAP_SIGHT } from '../../data/places.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';
import { regionAt, type Area } from '../world/area.ts';
import { toPlace } from '../world/island.ts';
import { sightRadius } from './light.ts';

/** Squares of the map to a row. */
export const mapWidth = (a: Area): number => Math.ceil(a.w / MAP_CELL);

/** Whether a square of the map has been looked at. */
export function isSeen(seen: string, cell: number): boolean {
  return ((parseInt(seen[cell >> 2] ?? '0', 16) >> (cell & 3)) & 1) === 1;
}

/** Keeps in mind what the player has seen of the island, and says so when they come to a new part of it. */
export function stepPlaces(sim: Sim): void {
  const a = sim.area;
  // Nobody covers more than a metre and a half in this time. The caves have a map of their own, or none.
  if (a.id !== 'island' || sim.state.tick % (TICK_RATE / 5) !== 0) return;
  const { known, player: p } = sim.state;

  const region = regionAt(a, p.x, p.y);
  // Not on the line between two of them, or a walk along it would announce each in turn.
  if (region !== known.region && [[3, 0], [-3, 0], [0, 3], [0, -3]].every(([dx, dy]) => regionAt(a, p.x + dx!, p.y + dy!) === region)) {
    known.region = region;
    sim.emit({ type: 'region', region });
  }

  const sight = sightRadius(sim);
  for (const place of a.places) {
    if (known.found.includes(place.id) || toPlace(place, p.x, p.y) > Math.min(FOUND_WITHIN, sight)) continue;
    known.found.push(place.id);
    sim.emit({ type: 'found', place: place.id, x: place.x, y: place.y });
  }

  const w = mapWidth(a);
  const r = Math.min(MAP_SIGHT, sight);
  let digits: string[] | null = null;
  for (let cy = Math.max(0, Math.floor((p.y - r) / MAP_CELL)); cy <= Math.min(w - 1, Math.floor((p.y + r) / MAP_CELL)); cy++) {
    for (let cx = Math.max(0, Math.floor((p.x - r) / MAP_CELL)); cx <= Math.min(w - 1, Math.floor((p.x + r) / MAP_CELL)); cx++) {
      const cell = cy * w + cx;
      const here = cx === Math.floor(p.x / MAP_CELL) && cy === Math.floor(p.y / MAP_CELL);
      if (!here && Math.hypot((cx + 0.5) * MAP_CELL - p.x, (cy + 0.5) * MAP_CELL - p.y) > r) continue;
      // Within one look no square comes up twice.
      if (isSeen(known.seen, cell)) continue;
      digits ??= (known.seen || '0'.repeat(Math.ceil((w * w) / 4))).split('');
      digits[cell >> 2] = (parseInt(digits[cell >> 2]!, 16) | (1 << (cell & 3))).toString(16);
    }
  }
  if (digits) known.seen = digits.join('');
}
