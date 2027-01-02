import type { CaveId } from '../../data/places.ts';
import { CAPTURE } from '../../data/caves.ts';
import { KEPT } from '../../data/enemies.ts';
import type { ClueId } from '../../data/clues.ts';
import { CALLER } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, CaveState } from '../types.ts';
import { getArea } from '../world/world.ts';
import { sendOff, spawnKept } from './keptArrive.ts';
import { enter } from './keptBrain.ts';
import { litRooms } from './puzzles.ts';
import { sourceOf } from './required.ts';
import { leaveTable } from './supper.ts';

/**
 * What has become of the caves. All of it belongs to the world and not to the survivor: which rooms somebody has been in, and what has been laid out. A cave that nobody
 * has been in has no entry, so a new one needs no migration.
 */
export const caveState = (sim: Sim, id: CaveId): CaveState => (sim.state.caves[id] ??= { rooms: 0, laid: [] });

/** The rooms of a cave that are not black, as bits: those that somebody has been in, and those in which lamps have come on. The map knows only the first. */
export const shownRooms = (sim: Sim, id: CaveId): number => (sim.state.caves[id]?.rooms ?? 0) | litRooms(sim, id);

/** Whether the room that a point is in is not black, or it is no room at all. Under the open sky there are none. A doorway belongs to both of its rooms. */
export function isOpen(sim: Sim, x: number, y: number): boolean {
  const { cave, w } = sim.area;
  if (!cave) return true;
  const bits = cave.rooms[Math.floor(y) * w + Math.floor(x)] ?? 0;
  return !bits || (bits & shownRooms(sim, cave.id)) !== 0;
}

/** Opens the room that the player has come into. The whole of it, so that nothing that is there can be missed by where one stands. */
export function openRooms(sim: Sim): void {
  const { cave, w } = sim.area;
  if (!cave) return;
  const p = sim.state.player;
  const bits = cave.rooms[Math.floor(p.y) * w + Math.floor(p.x)] ?? 0;
  // The first who comes here, or somebody who was here in a version of the game that knew less about it.
  if (!sim.state.caves[cave.id]) {
    layOut(sim);
    if (sim.state.visits) manCave(sim);
  }
  const state = caveState(sim, cave.id);
  if (bits & ~state.rooms) state.rooms |= bits;
}

/**
 * Those who keep a cave have gone back to where they stand, and the fight that they were in is over. Whoever a Caller had brought in has no place there and has gone
 * again, or they would wait where the player was last seen, which is mostly the way out. While nobody is there, nobody sees them do it.
 */
export function postGuards(sim: Sim, id: AreaId): void {
  for (const k of sim.state.kept) {
    if (!k.post || k.area !== id) continue;
    k.group = 0;
    if (k.mode === 'down' || k.type === 'steward') continue;
    enter(k, KEPT[k.type].blind ? 'listen' : 'guard');
    Object.assign(k, { ...k.post, prevX: k.post.x, prevY: k.post.y, vx: 0, vy: 0, bold: 0, chased: 0, grudge: 0, callIn: CALLER.first, heard: null, quiet: 99 });
  }
  leaveTable(sim, id);
  sendOff(sim, id, (k) => !k.post);
}

/**
 * Lays out what belongs in the cave that the player has come to and has never been laid there, as loose things that lie there until somebody takes them. A list instead of
 * a yes or no, because a later version may put more into a cave that somebody has been in already.
 */
export function layOut(sim: Sim): void {
  const { cave } = sim.area;
  if (!cave) return;
  const { laid } = caveState(sim, cave.id);
  for (const { item } of cave.gear) {
    if (laid.includes(item)) continue;
    laid.push(item);
    sim.state.drops.push({ id: sim.id(), ...sourceOf(sim, item)!, item, n: 1, delay: 0 });
  }
}

/** Puts somebody at each post in the cave that the player is in that nobody has. The guards of captives are of the Hollow. */
export function manCave(sim: Sim): void {
  const { cave } = sim.area;
  if (!cave) return;
  for (const at of [...cave.guards.slice(0, CAPTURE.guards).map((g) => ({ type: 'hollow' as const, ...g })), ...cave.posts]) {
    if (sim.state.kept.some((k) => k.area === cave.id && k.post?.x === at.x && k.post.y === at.y)) continue;
    const k = spawnKept(sim, at.type, at.x, at.y);
    k.post = { x: at.x, y: at.y };
    if (!KEPT[at.type].blind) k.mode = 'guard';
  }
}

/** Whether what is to be looked at there has been found already. */
export const isKnownClue = (sim: Sim, id: ClueId): boolean => sim.state.known.clues.includes(id);

export function lookAt(sim: Sim, index: number): void {
  const clue = getArea(sim.state.player.area).cave?.clues[index];
  if (!clue) return;
  const { clues } = sim.state.known;
  const first = !clues.includes(clue.id);
  if (first) clues.push(clue.id);
  sim.emit({ type: 'looked', clue: clue.id, first, x: clue.x, y: clue.y });
}
