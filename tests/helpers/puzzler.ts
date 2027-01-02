import { SAFE, SHIFT, STATIONS, type LeverId, type StationId } from '../../src/data/puzzles.ts';
import { TIME } from '../../src/data/light.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { CaveId } from '../../src/data/places.ts';
import type { PersonId } from '../../src/data/story.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { freshPuzzle, isDone, rightCount, stationJob } from '../../src/sim/systems/puzzles.ts';
import { rhythmOf } from '../../src/sim/systems/supper.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { idleInput, type SimEvent } from '../../src/sim/types.ts';
import { solidGround } from '../../src/sim/world/area.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { standAt } from './build.ts';

export const DAY = TIME.day * 30;
export const NOON = 0.42;
export const MIDNIGHT = 0.9;

/** A game on the third day in which the player stands before the mouth of a cave, that of the Tidewell if nothing is said, at a part of the day from 0 to 1. */
export function atMouth({ seed = 1, peaceful = true, at = NOON, cave = 'tidewell' as CaveId } = {}): Sim {
  const sim = newGame({ seed, area: 'island', peaceful });
  sim.state.animals = [];
  setClock(sim, 2 + at);
  const { x, y } = mouthOf(cave);
  standAt(sim, x, y + 1);
  return sim;
}
/** Moves the clock on to a day and a part of it, counted from 0. */
export const setClock = (sim: Sim, days: number): void => void (sim.state.tick = Math.round(days * DAY));

/** Puts the player where the button is for a station, and nobody else in the way. They have to be on its map, or it is their first step to go there. */
export function goTo(sim: Sim, id: StationId): void {
  const area = STATIONS[id].outside ? 'island' : STATIONS[id].puzzle;
  if (sim.state.player.area !== area) goThrough(sim, STATIONS[id].puzzle);
  const a = getArea(area);
  const { x, y } = a.stations.find((s) => s.id === id)!;
  for (const r of [0.8, 1, 1.2, 1.4, 1.6]) for (let i = 0; i < 24; i++) {
    const [px, py] = [x + Math.cos((i * Math.PI) / 12) * r, y + Math.sin((i * Math.PI) / 12) * r];
    if ([[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].some(([dx, dy]) => solidGround(a, Math.floor(px + dx!), Math.floor(py + dy!)))) continue;
    standAt(sim, px, py);
    // A room has to come out of the black before there is anything in it.
    sim.step(idleInput());
    // The journal of somebody who fell right here comes first, until it has been read.
    if (pickTarget(sim)?.verb === 'read') {
      sim.step({ ...idleInput(), action: true });
      sim.step(idleInput());
    }
    const t = pickTarget(sim);
    if (t?.verb === 'station' && t.station === id) return;
  }
  throw new Error(`nobody can stand at ${id}`);
}

/** Holds the button for so long, then lets go of it. Returns what happened. */
export function hold(sim: Sim, seconds: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < seconds * 30; i++) {
    sim.step({ ...idleInput(), action: true });
    all.push(...sim.events);
  }
  sim.step(idleInput());
  return [...all, ...sim.events];
}
export function wait(sim: Sim, seconds: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < seconds * 30; i++) {
    sim.step(idleInput());
    all.push(...sim.events);
  }
  return all;
}

/** Goes there and does what there is to do. */
export function work(sim: Sim, id: StationId): SimEvent[] {
  goTo(sim, id);
  return hold(sim, stationJob(sim, id)!.seconds + 0.2);
}
/** Waits until the door of the safe has gone round, and presses the button at it for what is in there. */
export function takeOut(sim: Sim): SimEvent[] {
  wait(sim, SAFE.bolt + SAFE.swings);
  return work(sim, 'tideSafe');
}
export function tell(sim: Sim, count = rightCount(sim.state.seed, 'tidewell')): SimEvent[] {
  sim.step({ ...idleInput(), commands: [{ type: 'report', count }] });
  return [...sim.events];
}
/** The safe stands open and nothing else has been done, as for somebody who had the machete before there was a puzzle. For tests about something else. */
export const openSafe = (sim: Sim): void => void (sim.state.puzzles.tidewell = { ...freshPuzzle(), open: true });
/** Tells the bell on the long table how they know it, or something else. */
export function ring(sim: Sim, rhythm: readonly boolean[] = rhythmOf(sim)): SimEvent[] {
  sim.step({ ...idleInput(), commands: [{ type: 'ring', rhythm: [...rhythm] }] });
  return [...sim.events];
}
/** All of the Rootcellar up to the bell, which has its power then. */
export function toBell(sim: Sim): void {
  for (const id of ['rootHook', 'towerWinch', 'rootBox', 'rootBox', 'rootBox', 'rootTable'] as const) work(sim, id);
}
/** Meets the reason for the panels, and then cleans all of them. */
export function clean(sim: Sim): SimEvent[] {
  const sat = work(sim, 'tideScreen');
  return [...sat, ...(['tidePanel1', 'tidePanel2', 'tidePanel3'] as const).flatMap((id) => work(sim, id))];
}
/** The whole of the Tidewell, by day. */
export function solve(sim: Sim): void {
  for (const id of ['tideBox', 'tidePanel1', 'tidePanel2', 'tidePanel3', 'tideBox', 'tideScreen'] as const) work(sim, id);
  tell(sim);
}
/** Taps levers of the board in the Sump, or the wire, with its page open. The player has to stand at it. */
export function pull(sim: Sim, ...levers: (LeverId | 'wire')[]): SimEvent[] {
  return levers.flatMap((lever) => {
    sim.step({ ...idleInput(), commands: [{ type: 'pull', lever }] });
    return [...sim.events];
  });
}
/** Goes to the board and has both pumps run: with the lever of the mast pulled down, as it has to be. */
export function pumpBoth(sim: Sim): void {
  work(sim, 'sumpBoard');
  if (!isDone(sim, 'sumpWire')) pull(sim, 'wire');
  if (sim.state.sump.up.includes('mast')) pull(sim, 'mast');
  for (const id of ['pumpA', 'pumpB'] as const) if (!sim.state.sump.up.includes(id)) pull(sim, id);
}
/** All of the Sump up to the wheel on the ring, then up to the sluice that is shut, then up to the dry pit. */
export function toWheel(sim: Sim): void {
  pumpBoth(sim);
  wait(sim, 35);
  work(sim, 'sumpWheel');
}
export function toShut(sim: Sim): void {
  toWheel(sim);
  work(sim, 'sumpSluice');
  work(sim, 'sumpSluice');
}
export function toPit(sim: Sim): void {
  toShut(sim);
  work(sim, 'sumpBoard');
  if (!sim.state.sump.up.includes('pumpA')) pull(sim, 'pumpA');
  wait(sim, 180);
}
/** Tells the screen in the pit who is on shift. */
export function relieve(sim: Sim, who: PersonId = SHIFT.on): SimEvent[] {
  sim.step({ ...idleInput(), commands: [{ type: 'relieve', who }] });
  return [...sim.events];
}
