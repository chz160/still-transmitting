import { STRUCTURES, type StructureKind } from '../../src/data/structures.ts';
import { openSave, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { idleInput, type AreaId, type Cause, type Stack, type Structure } from '../../src/sim/types.ts';
import { standAt } from './build.ts';

/** Closes the game and opens it again. */
export function reload(sim: Sim): Sim {
  const open = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'a', 'b'))), 'b');
  if (!('state' in open)) throw new Error(open.problem);
  return new Sim(open.state);
}

/** The last end of the one who is there, wherever they are. */
export function die(sim: Sim, cause: Cause = 'kept'): void {
  sim.state.player.captured = true;
  defeat(sim, cause);
  sim.step(idleInput());
}
/** Somebody else comes ashore, and takes the thumb off the button. */
export function next(sim: Sim): void {
  applyNow(sim, [{ type: 'next' }]);
  sim.step(idleInput());
}

/** Puts the player somewhere, also on another map. */
export function put(sim: Sim, area: AreaId, at: { x: number; y: number }): void {
  if (sim.state.player.area !== area) {
    sim.state.player.area = area;
    sim.paths.prepare(sim.area);
  }
  standAt(sim, at.x, at.y);
}

/** A finished piece, whatever is there. For bases that are looked at and not lived in. */
export function plant(sim: Sim, kind: StructureKind, x: number, y: number, more: Partial<Structure> = {}): Structure {
  const s: Structure = { id: sim.id(), kind, area: sim.area.id, x, y, rot: 0, put: { ...STRUCTURES[kind].cost }, done: true, solid: true, hp: STRUCTURES[kind].hp, ...more };
  sim.state.structures.push(s);
  return s;
}

/** A square of walls with a gate and all that one lives by in it, around a point on level ground: 45 pieces. The boxes hold what is given. */
export function camp(sim: Sim, x: number, y: number, boxes: Stack[][] = []): Structure[] {
  const { tick } = sim.state;
  const all: Structure[] = [];
  const add = (...a: [StructureKind, number, number, Partial<Structure>?]) => void all.push(plant(sim, a[0], x + a[1], y + a[2], a[3]));
  for (let i = -4; i <= 4; i++) for (const [dx, dy] of [[i, -4], [i, 4], [-4, i], [4, i]] as const) if (Math.abs(dx) < 4 || (Math.abs(dy) === 4 && dy === i)) add(dx === 0 && dy === 4 ? 'gate' : dy === -4 ? 'stoneWall' : 'wall', dx, dy);
  add('shelter', -3, -3);
  add('campfire', 0, -2, { burns: tick + 9000 });
  add('workbench', 2, -3);
  add('dryingRack', 3, -1, { hung: [tick + 100] });
  add('collector', 3, 1, { water: 3, since: tick });
  add('standingTorch', -3, 3, { burns: tick + 9000 });
  add('snare', 6, 0, { ready: tick + 100 });
  add('spikeTrap', 0, 5);
  boxes.forEach((box, i) => add('storage', -3 + i, 1, { box: structuredClone(box) }));
  sim.base.refresh();
  return all;
}
