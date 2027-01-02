import { expect, test } from 'vitest';
import { CAVES } from '../../src/data/caves.ts';
import type { CaveId } from '../../src/data/places.ts';
import { coveredFromCamera, wayToCamera } from '../../src/render/cover.ts';
import { floorOf, groundY, isSunk, lieY, sunkOf } from '../../src/render/sunk.ts';
import { G, type Area } from '../../src/sim/world/area.ts';
import { buildCave } from '../../src/sim/world/cave.ts';

/** The room that is drawn under water. To whoever plays it is the floor that it always was: nothing may slow them down there, splash under them or be harder to find. */
const a = buildCave('tidewell');
const look = CAVES.tidewell.look.sunk!;
/** The same cave as it would be drawn without the water. */
const dry: Area = { ...a, cave: undefined };
const room = [...a.ground.keys()].filter((t) => a.cave!.rooms[t] === 1 << look.room && a.ground[t] !== G.wall);
const middle = (t: number) => ({ x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 });

test('there is water over every tile of the room, and it is lower than each way in', () => {
  expect(room.length).toBeGreaterThan(100);
  const { surface } = sunkOf(a)!;
  for (const t of room) {
    const { x, y } = middle(t);
    expect(isSunk(a, x, y)).toBe(true);
    expect(floorOf(a, t)).toBeLessThan(surface - 0.1);
  }
  const ways = [...a.ground.keys()].filter((t) => a.cave!.rooms[t]! & (1 << look.room) && a.cave!.rooms[t] !== 1 << look.room);
  expect(ways.length).toBeGreaterThan(1);
  for (const t of ways) {
    expect(isSunk(a, middle(t).x, middle(t).y)).toBe(false);
    expect(floorOf(a, t)).toBeGreaterThan(surface);
    expect(floorOf(a, t)).toBeLessThan(a.height[t]! / 2);
  }
});

test('it is only drawn: the map has the dry floor and the pool that it always had', () => {
  const floor = room.filter((t) => a.ground[t] === G.cave);
  expect([floor.length, room.length - floor.length]).toEqual([96, 36]);
  expect(new Set(room.map((t) => a.ground[t]))).toEqual(new Set([G.cave, G.shallow]));
  // As high as the floor of every other room.
  expect(new Set(floor.map((t) => a.height[t]))).toEqual(new Set([a.height[Math.floor(a.spawn.y) * a.w + Math.floor(a.spawn.x)]]));
});

test('nothing else is drawn lower', () => {
  for (const id of Object.keys(CAVES) as CaveId[]) {
    const c = buildCave(id);
    const bit = CAVES[id].look.sunk ? 1 << CAVES[id].look.sunk.room : 0;
    for (let t = 0; t < c.ground.length; t++) if (!(c.cave!.rooms[t]! & bit)) expect(floorOf(c, t)).toBe(c.height[t]! / 2);
  }
});

test('from no side does the rock hide more of who stands or what lies there than on a dry floor', () => {
  for (const t of room.filter((t) => !a.solid[t])) {
    const { x, y } = middle(t);
    for (let k = 0; k < 4; k++) {
      const yaw = Math.PI / 4 + (k * Math.PI) / 2;
      const lies = (area: Area) => wayToCamera(x, lieY(area, x, y) + 0.15, y, yaw).buried(area, []);
      const stands = (area: Area) => coveredFromCamera(area, [], x, y, groundY(area, x, y), yaw);
      if (lies(a)) expect(lies(dry), `lies at ${x}, ${y}, turn ${k}`).toBe(true);
      if (stands(a)) expect(stands(dry), `stands at ${x}, ${y}, turn ${k}`).toBe(true);
    }
  }
});
