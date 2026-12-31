import { ATTENTION, PROBE, RAID, STAGES } from '../../data/attention.ts';
import { TIME } from '../../data/light.ts';
import { KEPT_AI as AI, PACK, TICK_RATE } from '../../data/tuning.ts';
import type { KeptType } from '../../data/enemies.ts';
import type { Sim } from '../sim.ts';
import type { Attention, Kept } from '../types.ts';
import { getArea, mouthOf } from '../world/world.ts';
import { isHaven, muster } from './after.ts';
import { arriveTogether, room } from './keptArrive.ts';
import { circle } from './keptBrain.ts';
import { dayNumber, dayTime } from './time.ts';

/** The one night in many on which they come for the player. Nothing makes them hesitate then, until their nerve breaks or it gets light. */

/** At dusk: when they will come, and from where. */
export function planRaid(sim: Sim): NonNullable<Attention['raid']> {
  const { player } = sim.state;
  const { rng } = sim;
  // For somebody under the ground, from around the place where they will come out.
  const [p, a] = sim.area.cave ? [mouthOf(player.area), getArea(mouthOf(player.area).area)] : [player, sim.area];
  const dark = sim.state.tick + Math.round((TIME.nightStarts - dayTime(sim)) * TICK_RATE);
  let from = rng.range(-Math.PI, Math.PI);
  // Not from the sea, if it can be helped: the glow would hang over the water.
  for (let i = 0; i < 12 && !room(sim, p.x + Math.cos(from) * AI.arriveAt[0], p.y + Math.sin(from) * AI.arriveAt[0], 0.5, a); i++) from = rng.range(-Math.PI, Math.PI);
  return { since: dark - Math.round((TIME.nightStarts - TIME.duskStarts) * TICK_RATE), at: dark + Math.round(rng.range(RAID.after[0], RAID.after[1]) * TICK_RATE), from, group: 0, over: false };
}

type Raid = NonNullable<Attention['raid']>;

/** How near one that is on its way has come, from 0 at dusk to 1. */
export const nearness = (sim: Sim, { since, at }: Raid): number => Math.max(0, Math.min(1, (sim.state.tick - since) / (at - since)));

/** Has it come at another time than it was going to. Its signs go on from how `near` it was when they were last seen, or it would seem to move off. */
export function putOff(sim: Sim, raid: Raid, at: number, near: number): void {
  raid.at = at;
  const n = Math.min(near, RAID.nearest);
  if (at > sim.state.tick) raid.since = Math.floor((sim.state.tick - n * at) / (1 - n));
}

/** Who comes. More of them for more attention, and later in the game. */
export function raidParty(sim: Sim): readonly KeptType[] {
  const { value } = sim.state.attention;
  const n = RAID.least + Math.floor(Math.max(0, value - STAGES.raid) / RAID.points) + Math.floor(Math.max(0, dayNumber(sim) - RAID.firstNight) / RAID.days);
  return muster(sim, RAID.party.slice(0, Math.min(RAID.most, n)));
}

/** Brings them in once it is time, and notices when they have had enough. */
export function stepRaid(sim: Sim): void {
  const { attention: { raid }, groups, tick } = sim.state;
  if (!raid || raid.over || tick < raid.at) return;
  if (raid.group) {
    // Broken, or nobody is left of them.
    if (groups[raid.group]?.broken ?? true) endRaid(sim);
    return;
  }
  // Nobody goes to where the beacon tells them to stay away. They turn round, and that was all for this night. It calms nobody.
  if (isHaven(sim, sim.state.player)) return void (raid.over = true);
  if ((tick - raid.at) % (RAID.again * TICK_RATE)) return;
  // Whoever is still about from the day makes room.
  for (const g of Object.values(groups)) g.broken = true;
  const about = sim.state.kept.filter((k) => k.area === sim.state.player.area && k.mode !== 'down').length;
  const all = arriveTogether(sim, muster(sim, raid.left ?? raidParty(sim)).slice(0, Math.max(1, PACK.most - about)), true, { from: raid.from, side: RAID.side });
  if (all.length) comeFor(sim, all);
}

/** They have not come to watch. */
export function comeFor(sim: Sim, all: Kept[]): void {
  const { attention, tick } = sim.state;
  const [first] = all;
  for (const k of all) circle(sim, k, AI.waitFirst);
  attention.raid = { since: tick, at: tick, from: 0, ...attention.raid, group: first!.group, over: false };
  delete attention.raid.left;
  attention.came = true;
  sim.emit({ type: 'raid', x: first!.x, y: first!.y });
}

/** Whoever is left goes, on foot. There is not another one in the same night, and it takes them a while to be ready for the next. */
export function endRaid(sim: Sim): void {
  const { attention, groups } = sim.state;
  const raid = attention.raid!;
  if (raid.over) return;
  raid.over = true;
  attention.value = ATTENTION.afterRaid;
  const g = groups[raid.group];
  if (g) g.broken = true;
}

/** It was due while the player lay in a cell. They know where that is, and that was all for this night. For whoever has gone under the ground by themselves they wait. */
export function missRaid(sim: Sim): void {
  const { attention: { raid }, player, tick } = sim.state;
  if (player.held && raid && !raid.group && !raid.over && tick >= raid.at) raid.over = true;
}

/**
 * The player is gone from the map, carried off or into a cave, and from here on nobody sees what happens there. Those who were in the middle of something go on
 * without them, and if the player is not back before dawn there is what a night leaves behind that nobody saw (`nightVisit`). Those who had done what they came for do not do it again.
 */
export function loseSight(sim: Sim, taken: boolean): void {
  const { attention, groups, tick } = sim.state;
  const { raid } = attention;
  if (raid?.group && !raid.over) {
    const left = sim.state.kept.filter((k) => k.group === raid.group && k.mode !== 'down' && k.mode !== 'flee').map((k) => k.type);
    // They have got whom they came for.
    if (taken) endRaid(sim);
    // Somebody who has only slipped away from them has calmed nobody. Those who are left look for them, and are there again soon after they come out (`comeOut`).
    else if (left.length && !groups[raid.group]?.broken) Object.assign(raid, { group: 0, at: tick, left });
    // They had enough already.
    else return endRaid(sim);
    attention.came = false;
  } else if (Object.values(groups).some(({ errand: e }) => e?.do === 'probe' && e.left === PROBE.knocks && tick < e.until)) attention.came = false;
}
