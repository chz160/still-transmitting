import { ATTENTION, HOME } from '../../data/attention.ts';
import { KEPT } from '../../data/enemies.ts';
import { TIME } from '../../data/light.ts';
import { DT, KEPT_AI as AI, PACK } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';
import type { Kept, KeptMode } from '../types.ts';
import { interest, isHaven } from './after.ts';
import { homeHere, stir } from './attention.ts';
import { circle, enter, watchAgain } from './keptBrain.ts';
import { groupOf } from './keptGroup.ts';
import { fearsLight, fireAt, shinesOn } from './keptMove.ts';
import { dayTime, phase, untilDawn } from './time.ts';

/**
 * Visitors who cannot get at the player have enough of it after a while and go away until morning. Otherwise whoever stays at home by a fire could not sleep
 * before they had gone out and fought. Raiders are not like that, nor those who keep a ruin or a cave.
 */

/** In a fight, or what would be one if there were not a light or a wall between. */
const KEEN: ReadonlySet<KeptMode> = new Set(['circle', 'charge', 'evade', 'lead', 'call']);
/** Whoever does one of these goes along when the others go. Those who still have something to do here, or a blow to finish, do that first. */
const IDLE: ReadonlySet<KeptMode> = new Set([...KEEN, 'watch', 'retreat']);

/** Whether this one is a visitor who goes home some time. By day nobody wants to sleep, and they may stand there for as long as they like. */
function isVisitor(sim: Sim, k: Kept): boolean {
  const now = phase(sim);
  return (now === 'dusk' || now === 'night') && !sim.area.cave && !k.post && !KEPT[k.type].blind && !groupOf(sim, k)?.raid;
}

/** One that breaks walls is not kept out by them, and neither are those who came with it. */
const breaksIn = (sim: Sim, k: Kept): boolean => sim.state.kept.some((o) => KEPT[o.type].wrecks && o.mode !== 'down' && (o === k || (k.group > 0 && o.group === k.group)));

/** Whether the light of a fire or closed walls keep it from the player, and it is one that will give up because of that. */
export function isHeldOff(sim: Sim, k: Kept): boolean {
  const p = sim.state.player;
  if (k.area !== p.area || !isVisitor(sim, k)) return false;
  return (fearsLight(sim, k) && fireAt(sim, p) !== null) || (sim.paths.shutOff(sim.area, k, p) && !breaksIn(sim, k));
}

/** Done with what it came for, it turns to the player: looks at them first, or comes straight to the edge of whatever keeps it from them, and stays there for so many seconds. */
export function turnToPlayer(sim: Sim, k: Kept, stays: number = PACK.edgeTime): void {
  if (!isHeldOff(sim, k)) return watchAgain(sim, k);
  k.bold = PACK.edgeTime - stays;
  circle(sim, k, AI.waitFirst);
}

/**
 * Counts how long it has been held off without a break, and goes once that is enough. Returns whether it went. A player who steps out of the light or opens a gate, or whose fire goes out,
 * begins anew: nobody gets rid of them by a moment in the light.
 */
export function hasEnough(sim: Sim, k: Kept): boolean {
  if (!KEEN.has(k.mode) || groupOf(sim, k)?.broken) return false;
  k.bold = isHeldOff(sim, k) ? k.bold + DT : 0;
  if (k.bold < PACK.edgeTime) return false;
  giveUp(sim, k);
  return true;
}

/** What is left of the quiet that somebody has brought by giving up, for a player who has been asleep or in a cave meanwhile. 0 if nobody has, or the night is over. */
export const quietLeft = (sim: Sim, lull: number): number => (lull < 0 && dayTime(sim) >= TIME.duskStarts ? -untilDawn(sim) : 0);

/** Whether it is a campfire at home that keeps them from the player. Any other light says nothing about where somebody lives. */
function atHomeFire(sim: Sim): boolean {
  const p = sim.state.player;
  const home = homeHere(sim);
  if (!home || !fireAt(sim, p) || isHaven(sim, p)) return false;
  return sim.lamps.some((l) => l.kind === 'campfire' && l.area === p.area && shinesOn(l, p.x, p.y) && Math.hypot(l.x - home.x, l.y - home.y) <= HOME.reach);
}

/** The first who give up in a night, and only because of a fire at home, tell the others of it. Returns whether that has made them any more interested. */
function tell(sim: Sim): boolean {
  const { attention, visits } = sim.state;
  if (!visits || visits.lull < 0 || !atHomeFire(sim)) return false;
  const before = attention.value;
  stir(sim, ATTENTION.told * interest(sim));
  return attention.value > before;
}

/** They walk away, its group and everybody else who only stands there for the same reason. This is no victory: nobody has lost their nerve. */
export function giveUp(sim: Sim, k: Kept): void {
  const { groups, kept, player: p, visits } = sim.state;
  for (const o of kept) {
    const along = o === k || (k.group > 0 && o.group === k.group);
    if (!along && !(IDLE.has(o.mode) && isHeldOff(sim, o))) continue;
    const g = groups[o.group];
    // Whoever is still busy comes after them as soon as that is done.
    if (g) g.broken = true;
    if (o !== k && !IDLE.has(o.mode)) continue;
    enter(o, 'flee', PACK.walksOff);
    o.bold = 0;
  }
  const told = tell(sim);
  // By themselves nobody else comes before morning. Those who have a set time in the night still do.
  if (visits && p.area === 'island') visits.lull = -untilDawn(sim);
  sim.emit({ type: 'keptLeave', id: k.id, x: k.x, y: k.y, told });
}
