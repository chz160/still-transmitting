import { CAVE_FLOOR, CAVE_GROUND, CAVE_LIGHTS, CAVE_THINGS, CAVES } from '../../data/caves.ts';
import type { CaveId } from '../../data/places.ts';
import { addNode, createArea, G, SEA, shutCracks, type Area, type Cave } from './area.ts';
import { hash2 } from './noise.ts';

/** Makes the map of a cave out of its text plan in `data/caves.ts`. */
export function buildCave(id: CaveId): Area {
  const plan = CAVES[id];
  if (!plan) throw new Error(`Nobody has drawn ${id} yet`);
  const { rows } = plan;
  const m = CAVE_GROUND.margin;
  const a = createArea(id, Math.max(...rows.map((r) => r.length)) + m * 2, rows.length + m * 2);
  a.ground.fill(G.wall);
  a.height.fill(SEA + CAVE_GROUND.wall);
  const cave: Cave = { id, lamps: [], wake: null, heap: null, guards: [], doors: [] };
  a.cave = cave;
  rows.forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (c === '#' || c === ' ') return;
      const tx = x + m;
      const ty = y + m;
      const tile = ty * a.w + tx;
      const at = { x: tx + 0.5, y: ty + 0.5 };
      const water = c === '~';
      a.ground[tile] = water ? G.shallow : G.cave;
      a.height[tile] = water ? SEA - 1 : SEA;
      const thing = CAVE_THINGS[c];
      const light = CAVE_LIGHTS[c];
      if (thing) {
        // Doors have to fill their gap, so they stand exactly in the middle and look along the wall that they are in.
        const door = c === 'D';
        const across = row[x - 1] !== '#' && row[x - 1] !== undefined;
        addNode(a, thing, tx, ty, door ? 0.5 : hash2(x, y, 11), door ? 0.5 : hash2(x, y, 12), door ? (across ? 0.25 : 0) : hash2(x, y, 13));
        if (door) cave.doors.push(tile);
      } else if (light) {
        cave.lamps.push({ kind: light, area: id, ...at });
        // The way out, and where the map puts whoever has lost their place.
        if (light === 'mouth') a.spawn = at;
        // A post with a lamp on it can be seen past, but not walked through.
        else a.solid[tile] = 1;
      } else if (c === '@') cave.wake = at;
      else if (c === 'P') cave.heap = at;
      else if (c === 'H') cave.guards.push(at);
      else if (!water && !CAVE_FLOOR.includes(c)) throw new Error(`${id}: nobody knows what ${c} is`);
    });
  });
  shutCracks(a);
  a.doors = [a.spawn];
  return a;
}
