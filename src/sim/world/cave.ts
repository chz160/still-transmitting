import { CAVE_KEEPER, CAVE_LAMP, CAVE_TABLE, DECOR, CAVE_DECOR, CAVE_DOORWAYS, CAVE_FLOOR, CAVE_GROUND, CAVE_HAZARDS, CAVE_KEPT, CAVE_LATER, CAVE_LIGHTS, CAVE_THINGS, CAVES, type CavePlan } from '../../data/caves.ts';
import { NODES } from '../../data/nodes.ts';
import type { CaveId } from '../../data/places.ts';
import { STATIONS, type StationId } from '../../data/puzzles.ts';
import { addNode, createArea, G, HAZARD_GROUND, inLastRoom, SEA, shutCracks, type Area, type Cave } from './area.ts';
import type { Lamp } from '../systems/light.ts';
import { hash2 } from './noise.ts';

/** Makes the map of a cave out of its text plan in `data/caves.ts`. */
export function buildCave(id: CaveId): Area {
  return raiseCave(id, CAVES[id]);
}

/** The same for any plan. A mistake in one is an error here, and not something that a player finds. */
export function raiseCave(id: CaveId, { rows, gear, clues, stations = {}, cable = [], lampsFrom, branches = [], sits = {}, pit, before = {} }: CavePlan): Area {
  const m = CAVE_GROUND.margin;
  const a = createArea(id, Math.max(...rows.map((r) => r.length)) + m * 2, rows.length + m * 2);
  a.ground.fill(G.wall);
  a.height.fill(SEA + CAVE_GROUND.wall);
  const cave: Cave = { id, lamps: [], rooms: new Uint16Array(a.w * a.h), wake: null, heap: null, guards: [], posts: [], hazard: null, decor: [], relays: [], allOn: [], farOff: [], later: {}, gear: [], clues: [], doors: [], round: [], cable: cable.map(([x, y]) => ({ x: x + m, y: y + m })), branches: branches.map((line) => line.map(([x, y]) => ({ x: x + m, y: y + m }))), pit: null, runsIn: pit ? { x: pit.runsIn[0] + m, y: pit.runsIn[1] + m } : null, table: [], keeper: null };
  a.cave = cave;
  rows.forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (c === '#' || c === ' ') return;
      const tx = x + m;
      const ty = y + m;
      const tile = ty * a.w + tx;
      const at = { x: tx + 0.5, y: ty + 0.5 };
      const water = c === '~';
      const hazard = CAVE_HAZARDS[c];
      a.ground[tile] = water ? G.shallow : hazard ? HAZARD_GROUND[hazard] : c === '=' ? G.plank : G.cave;
      // The black water is a step deeper, so one gets into it, and out again, only where there is shallow water beside it.
      a.height[tile] = water ? SEA - 1 : hazard === 'chill' ? SEA - 2 : SEA;
      if (hazard) {
        cave.hazard ??= { id: hazard, at: [] };
        if (cave.hazard.id !== hazard) throw new Error(`${id}: one hazard is enough for a cave`);
        cave.hazard.at.push(at);
        return;
      }
      const thing = CAVE_THINGS[c];
      const light = CAVE_LIGHTS[c];
      const decor = CAVE_DECOR[c];
      const kept = CAVE_KEPT[c];
      const later = CAVE_LATER[c];
      if (thing) {
        // What closes a gap has to fill it, so it stands exactly in the middle. A door looks along the wall that it is in.
        const shuts = CAVE_DOORWAYS.includes(c);
        const across = row[x - 1] !== '#' && row[x - 1] !== undefined;
        const turn = shuts && thing !== 'boulder' ? (across ? 0.25 : 0) : hash2(x, y, 13);
        addNode(a, thing, tx, ty, shuts ? 0.5 : hash2(x, y, 11), shuts ? 0.5 : hash2(x, y, 12), turn);
        if (thing === 'cellDoor') cave.doors.push(tile);
      } else if (light) {
        cave.lamps.push({ kind: light, area: id, ...at });
        // The way out, and where the map puts whoever has lost their place.
        if (light === 'mouth') a.spawn = at;
        // A post with a lamp on it can be seen past, but not walked through.
        else a.solid[tile] = 1;
      } else if (decor) {
        cave.decor.push({ kind: decor, ...at });
        if (decor === 'relay') cave.relays.push({ kind: 'relay', area: id, ...at });
        const { half, high } = DECOR[decor];
        for (let dy = -half; dy <= half; dy++) for (let dx = -half; dx <= half; dx++) a.solid[tile + dy * a.w + dx] = high ? 2 : 1;
      } else if (gear[c]) {
        cave.gear.push({ item: gear[c], ...at });
        // What it is locked in stays there when it is open.
        if (stations[c]) {
          a.stations.push({ id: stations[c], ...at });
          a.solid[tile] = 1;
        }
      } else if (stations[c]) {
        a.stations.push({ id: stations[c], ...at });
        if (!STATIONS[stations[c]].wall) a.solid[tile] = 1;
      }
      else if (clues[c]) {
        cave.clues.push({ id: clues[c], ...at });
        // It stands on something, a chest or a table.
        a.solid[tile] = 1;
      }
      else if (c === CAVE_LAMP) {
        const side = [[0, -1], [-1, 0], [1, 0], [0, 1]].find(([dx, dy]) => (rows[y + dy!]?.[x + dx!] ?? '#') === '#');
        if (!side) throw new Error(`${id}: there is no rock for the lamp at ${x},${y}`);
        cave.round.push({ ...at, dx: side[0]!, dy: side[1]!, turn: 0 });
      }
      else if (c === CAVE_TABLE) {
        cave.table.push(at);
        a.solid[tile] = 1;
      }
      // The tile is as free as any other: whether somebody is in the way there is for the state to say (`isBarred`).
      else if (c === CAVE_KEEPER) cave.keeper = { ...at, tile };
      else if (c === '@') cave.wake = at;
      else if (c === 'P') cave.heap = at;
      else if (c === 'H') cave.guards.push(at);
      else if (kept) cave.posts.push({ type: kept, ...at });
      else if (later) {
        cave.later[later] = at;
        // She has not moved from there for years, and nobody pushes her aside.
        if (later === 'vale') a.solid[tile] = 1;
      }
      else if (!water && !CAVE_FLOOR.includes(c)) throw new Error(`${id}: nobody knows what ${c} is`);
    });
  });
  pit?.depth.forEach((row, dy) => [...row].forEach((depth, dx) => {
    const tile = (pit.at[1] + dy + m) * a.w + pit.at[0] + dx + m;
    if (a.ground[tile] !== G.chill) throw new Error(`${id}: the pit is not in the water`);
    a.height[tile] = SEA - Number(depth);
    (cave.pit ??= new Set()).add(tile);
  }));
  for (const [what, all, there] of [['gear', gear, cave.gear], ['clue', clues, cave.clues], ['station', stations, a.stations]] as const) {
    if (Object.keys(all).length !== there.length) throw new Error(`${id}: some ${what} of the list is not in the plan, or twice`);
  }
  for (const [name, { at: [x, y], holds }] of Object.entries(sits) as [StationId, NonNullable<(typeof sits)[StationId]>][]) {
    const tile = (y + m) * a.w + x + m;
    if (a.ground[tile] === G.wall || a.solid[tile]) throw new Error(`${id}: there is no room for ${name}`);
    const at = { x: x + m + 0.5, y: y + m + 0.5 };
    a.stations.push({ id: name, ...at });
    if (!STATIONS[name].wall) a.solid[tile] = 1;
    if (holds) cave.gear.push({ item: holds, ...at });
  }
  for (const g of cave.gear) {
    const was = before[g.item];
    if (was) g.before = { x: was[0] + m + 0.5, y: was[1] + m + 0.5 };
  }
  const { table } = cave;
  // It hangs over the middle, from no rock.
  if (table.length) cave.round.push({ x: (table[0]!.x + table.at(-1)!.x) / 2, y: table[0]!.y, dx: 0, dy: 0, turn: 0 });
  shutCracks(a);
  a.doors = [a.spawn];
  nameRooms(a, cave, rows);
  inTurn(a, cave, lampsFrom && { x: lampsFrom[0] + m, y: lampsFrom[1] + m });
  // It has no lamp to stand in: the light falls from the root itself on the floor in front of it.
  const hearts = cave.decor.filter((d) => d.kind === 'heart').map(({ x, y }): Lamp => ({ kind: 'heart', area: id, x, y: y + DECOR.heart.half + 1 }));
  cave.allOn = [...cave.lamps, ...cave.relays, ...hearts];
  cave.farOff = cave.lamps.filter((l) => !inLastRoom(a, l));
  for (const n of a.nodes) if (NODES[n.kind].barrier) n.name = [...Array(10).keys()].filter((d) => cave.rooms[n.tile]! & (1 << d)).join('-');
  return a;
}

/**
 * The lamps come on by the way that somebody would walk to them from where the power comes in, so that the light runs away from there. In the list they stand by the same way from `known`, because what has been
 * seen of them is kept by their places in it, and so is which of them are broken.
 */
function inTurn(a: Area, cave: Cave, known?: { x: number; y: number }): void {
  const box = a.stations.find((s) => STATIONS[s.id].label === 'Flip');
  if (!box) return;
  const near = (from: { x: number; y: number }) => {
    const far = new Map([[Math.floor(from.y) * a.w + Math.floor(from.x), 0]]);
    for (const [t, d] of far) for (const n of [t - 1, t + 1, t - a.w, t + a.w]) if (a.ground[n] !== G.wall && !far.has(n)) far.set(n, d + 1);
    const way = (l: { x: number; y: number }) => far.get(Math.floor(l.y) * a.w + Math.floor(l.x)) ?? Infinity;
    return (p: { x: number; y: number }, q: { x: number; y: number }) => way(p) - way(q);
  };
  cave.round.sort(near(known ?? box));
  [...cave.round].sort(near(box)).forEach((l, turn) => (l.turn = turn));
}

/** Finds out what belongs together between the doorways. Each room goes by the digit on its floor, and a doorway belongs to all rooms that it touches. */
function nameRooms(a: Area, cave: Cave, rows: CavePlan['rows']): void {
  const m = CAVE_GROUND.margin;
  const letter = (tile: number) => rows[Math.floor(tile / a.w) - m]?.[(tile % a.w) - m] ?? '#';
  const free = (tile: number) => !'# '.includes(letter(tile));
  const isDoorway = (tile: number) => CAVE_DOORWAYS.includes(letter(tile));
  /** Everything that hangs together with a tile and is of its sort. */
  const flood = (from: number): number[] => {
    const all = new Set([from]);
    for (const t of all) for (const n of [t - 1, t + 1, t - a.w, t + a.w]) if (free(n) && isDoorway(n) === isDoorway(from)) all.add(n);
    return [...all];
  };
  const seen = new Set<number>();
  const doorways: number[] = [];
  for (let tile = 0; tile < a.ground.length; tile++) {
    if (!free(tile) || seen.has(tile)) continue;
    if (isDoorway(tile)) {
      doorways.push(tile);
      continue;
    }
    const room = flood(tile);
    const names = room.map(letter).filter((c) => /\d/.test(c));
    const where = `${cave.id}: the room at ${(tile % a.w) - m},${Math.floor(tile / a.w) - m}`;
    if (names.length !== 1) throw new Error(`${where} has ${names.length || 'no'} digits`);
    const bit = 1 << Number(names[0]);
    if (cave.rooms.includes(bit)) throw new Error(`${where} has the digit of another one`);
    for (const t of room) {
      seen.add(t);
      cave.rooms[t] = bit;
    }
  }
  for (const tile of doorways) {
    if (cave.rooms[tile]) continue;
    const all = flood(tile);
    const bits = all.reduce((sum, t) => [t - 1, t + 1, t - a.w, t + a.w].reduce((s, n) => s | (isDoorway(n) ? 0 : cave.rooms[n]!), sum), 0);
    for (const t of all) cave.rooms[t] = bits;
  }
}
