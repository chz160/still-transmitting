import { MeshBasicMaterial, type BufferGeometry } from 'three';
import { expect, test } from 'vitest';
import { partsOf } from '../../src/audio/parts.ts';
import { CAVES } from '../../src/data/caves.ts';
import type { CaveId } from '../../src/data/places.ts';
import { coveredFromCamera, wayToCamera } from '../../src/render/cover.ts';
import { SHADOWLESS } from '../../src/render/models/props.ts';
import { WATER } from '../../src/render/palette.ts';
import { PropsView } from '../../src/render/props.ts';
import { floorOf, groundY, isSunk, lieY, sunkOf } from '../../src/render/sunk.ts';
import { CHUNK, meshChunk } from '../../src/render/terrain.ts';
import { toLinear } from '../../src/render/voxel.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { SimEvent } from '../../src/sim/types.ts';
import { G, type Area, type MapNode } from '../../src/sim/world/area.ts';
import { buildCave } from '../../src/sim/world/cave.ts';

/** The room that is drawn under water. To whoever plays it is the floor that it always was: nothing may slow them down there or be harder to find. */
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

test('who and what is in the room is where its floor and its water are drawn', () => {
  const { surface } = sunkOf(a)!;
  const chunks = new Map<string, ReturnType<typeof meshChunk>>();
  /** The heights at which a mesh has something level over the middle of a tile. */
  const over = (g: BufferGeometry, x: number, y: number) => {
    const [p, n, index] = [g.getAttribute('position'), g.getAttribute('normal'), g.index!];
    const out = new Set<number>();
    for (let i = 0; i < index.count; i += 3) {
      const at = [0, 1, 2].map((k) => index.getX(i + k));
      const [xs, zs] = [at.map((k) => p.getX(k)), at.map((k) => p.getZ(k))];
      if (n.getY(at[0]!) < 0.9 || Math.min(...xs) > x || Math.max(...xs) < x || Math.min(...zs) > y || Math.max(...zs) < y) continue;
      out.add(+p.getY(at[0]!).toFixed(3));
    }
    return [...out];
  };
  for (const t of room) {
    const { x, y } = middle(t);
    const [cx, cy] = [Math.floor(x / CHUNK), Math.floor(y / CHUNK)];
    const key = `${cx},${cy}`;
    if (!chunks.has(key)) chunks.set(key, meshChunk(a, cx, cy));
    const { ground, water } = chunks.get(key)!;
    // Somebody stands on the floor, and what is small lies at the surface.
    expect(over(ground, x, y), `floor at ${x}, ${y}`).toEqual([+groundY(a, x, y).toFixed(3)]);
    expect(over(water!, x, y), `water at ${x}, ${y}`).toEqual([+surface.toFixed(3)]);
    expect(Math.abs(lieY(a, x, y) - surface)).toBeLessThan(0.05);
  }
});

test('what can be harvested there is not under the water', () => {
  const there = a.nodes.filter((n) => isSunk(a, n.x, n.y));
  expect(new Set(there.map((n) => n.kind))).toEqual(new Set(['wreckage', 'driftwood']));
  const props = new PropsView(new MeshBasicMaterial());
  const { item } = props as unknown as { item(area: Area, n: MapNode): { y: number; h: number } };
  for (const n of there) {
    const { y, h } = item.call(props, a, n);
    const out = y + h - sunkOf(a)!.surface;
    expect(out, n.kind).toBeGreaterThan(0.2);
    // What is low is nearly all of it above the water: its highest point alone is a few pixels.
    if (SHADOWLESS.has(n.kind)) expect(out / h, n.kind).toBeGreaterThan(0.85);
  }
});

test('the deeper water is clearly darker than what is beside it, so that people see where they get slow', () => {
  const light = (hex: number) => [0.2126, 0.7152, 0.0722].reduce((sum, w, k) => sum + w * toLinear(hex)[k]!, 0);
  // Through the water the floor is seen too, so less of it is left in the picture.
  expect(light(WATER.thin) / light(WATER.pool)).toBeGreaterThan(5);
});

test('feet in it sound like feet in the pool', () => {
  const sim = { area: a } as Sim;
  const step = (t: number) => partsOf(sim, { type: 'step', ...middle(t), ground: a.ground[t]!, loud: 4 } as SimEvent);
  for (const t of room) expect(step(t)).toEqual(['step/water']);
  expect(step(Math.floor(a.spawn.y) * a.w + Math.floor(a.spawn.x))).toEqual(['step/cave']);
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
