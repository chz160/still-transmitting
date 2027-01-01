import { PLACING } from '../../data/structures.ts';
import { DT } from '../../data/tuning.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { Kept, KeptMode, SimEvent } from '../types.ts';
import { isAngryMode } from './animals.ts';
import { incoming, isPeaceful } from './foes.ts';
import { sees } from './light.ts';

/** Whether somebody is about whom the player has to look after first. None of this gives away one who is hidden, unless they are already coming. */

/** Modes in which one that is near does not want to fight. A Hollow that listens has heard nothing yet. */
const CALM: ReadonlySet<KeptMode> = new Set(['watch', 'retreat', 'flee', 'down', 'listen', 'lured', 'rooted', 'back']);

/** Whether the player needs both thumbs for a fight. */
export function hardPressed(sim: Sim): boolean {
  const p = sim.state.player;
  // A boar only once it is after the player: one that lives nearby must not keep them from building.
  if (sim.state.animals.some((an) => an.area === p.area && isAngryMode(an) && Math.hypot(an.x - p.x, an.y - p.y) < PLACING.fight)) return true;
  return sim.state.kept.some((k) => {
    if (k.area !== p.area || k.mode === 'down' || isPeaceful(k)) return false;
    const d = Math.hypot(k.x - p.x, k.y - p.y);
    return (!CALM.has(k.mode) && !k.prey && d < PLACING.fight) || (d < PLACING.near && sees(sim, k));
  });
}

/** Whether the player has no way out on foot, and only because of what is built. */
export const shutIn = (sim: Sim): boolean => sim.paths.shutIn(sim.area, sim.state.player);

/** Whether a blow has just landed on the player, out of the dark as well. */
export const isHit = (events: readonly SimEvent[]): boolean => events.some((e) => e.type === 'playerHurt' || e.type === 'cough');

/** Whether the tools for building and taking down have to make room in this moment. Whoever is shut in cannot walk away from those who stand about outside, so there only a blow that is on its way counts. */
const makesRoom = (sim: Sim): boolean => isHit(sim.events) || (hardPressed(sim) && (!shutIn(sim) || incoming(sim) !== null));

/**
 * For how many seconds the tools have been making room, or null while they are there. Ask once before each tick, with the last answer, or with null for one that is only now taken in hand. The screen
 * and the bot both go by it, so that nobody can take down what a person could not.
 *
 * They come back once the player has been left alone for a while. But around somebody who is shut in there may always be one who strikes, and they would starve in there. So for them the time runs from the
 * first blow on, and the next ones do not begin it anew.
 */
export function awayFor(sim: Sim, was: number | null): number | null {
  const now = makesRoom(sim);
  if (was === null) return now ? 0 : null;
  const t = now && !shutIn(sim) ? 0 : was + DT;
  return now || t < PLACING.calm ? t : null;
}

/** One of those is up to something, but quietly. */
const QUIET: ReadonlySet<KeptMode> = new Set([...CALM, 'guard', 'scout', 'probe', 'fetch', 'drag']);

/**
 * Whether one of the Kept fights near any of these places, or is near one of them and seen. Unlike `hardPressed` this counts those too who are after something
 * that is built: walls may go up under their hands, but nothing may be taken out of them.
 */
export function keptNear(sim: Sim, places: readonly Point[]): boolean {
  const near = (k: Kept, within: number) => places.some((at) => Math.hypot(k.x - at.x, k.y - at.y) < within);
  return sim.state.kept.some((k) => k.area === sim.state.player.area && k.mode !== 'down' && !isPeaceful(k) && ((!QUIET.has(k.mode) && near(k, PLACING.fight)) || (near(k, k.prey ? PLACING.fight : PLACING.near) && sees(sim, k))));
}

/** Whether a raid is going on, from the moment in which the player is told of it until those who came have had enough. Also while they look for one who has slipped away. */
export function raidOn(sim: Sim): boolean {
  const { attention: { raid }, groups } = sim.state;
  return !!(raid?.left && !raid.over) || Object.values(groups).some((g) => g.raid && !g.broken);
}
