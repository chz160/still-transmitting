import { ATTENTION, HOME, SCOUT } from '../../data/attention.ts';
import { KEPT } from '../../data/enemies.ts';
import { DT, KEPT_AI as AI, PACK, TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { GaveUp, Kept, KeptMode } from '../types.ts';
import { interest, isHaven } from './after.ts';
import { homeHere, stir } from './attention.ts';
import { circle, enter, watchAgain } from './keptBrain.ts';
import { groupOf } from './keptGroup.ts';
import { fearsLight, fireAt, shinesOn } from './keptMove.ts';
import { burning, middleOf } from './structures.ts';
import { phase, untilDawn } from './time.ts';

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

/** Seconds that it will still be here if nothing changes: what it has to do first, and then the wait. Rather too many than too few. */
function staysFor(sim: Sim, k: Kept): number {
  const errand = groupOf(sim, k)?.errand;
  const busy = errand ? Math.max(0, errand.until - sim.state.tick) / TICK_RATE : 0;
  if (k.mode === 'flee' || groupOf(sim, k)?.broken) return 0;
  if (k.mode === 'scout') return Math.max(SCOUT.stares, busy - SCOUT.sooner);
  if (k.mode === 'watch') return Math.max(0, k.until - k.bold) / AI.boldHeld + PACK.edgeTime;
  return (k.mode === 'probe' ? busy : 0) + PACK.edgeTime - (KEEN.has(k.mode) ? k.bold : 0);
}

/** Whether the light of one of these falls on the player and will for so many seconds more. */
const isLitBy = (sim: Sim, kinds: readonly ('campfire' | 'standingTorch')[], seconds = 0): boolean => {
  const { player: p, structures, tick } = sim.state;
  return structures.some((s) => kinds.some((kind) => s.kind === kind && s.area === p.area && burning(sim, s) && s.burns! > tick + seconds * TICK_RATE && shinesOn({ kind, area: s.area, ...middleOf(s) }, p.x, p.y)));
};

/** Whether what holds one of them off does so until it goes. Walls do. A fire may burn down before. */
export const outlasts = (sim: Sim, k: Kept): boolean =>
  (sim.paths.shutOff(sim.area, k, sim.state.player) && !breaksIn(sim, k)) || isLitBy(sim, ['campfire', 'standingTorch'], staysFor(sim, k));

/** Whether more wood would keep the light on the player burning. A standing torch takes none: it lasts until first light. */
export const takesWood = (sim: Sim): boolean => isLitBy(sim, ['campfire']);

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

/** What there is to know of those who have given up in this night, or null. */
const tonight = (sim: Sim): GaveUp | null => {
  const gone = sim.state.visits?.gaveUp;
  return gone && sim.state.tick < gone.until ? gone : null;
};

/** In nobody's reach: in the light of a fire, or with closed walls around. */
const isSheltered = (sim: Sim, at: Point): boolean => fireAt(sim, at) !== null || sim.paths.closedIn(sim.area, [Math.floor(at.y) * sim.area.w + Math.floor(at.x)]);

/** Whether nobody else comes by themselves tonight, because somebody has given up. */
export const isQuiet = (sim: Sim): boolean => tonight(sim)?.quiet ?? false;

/**
 * That is for those who stay in, or a fire anywhere would buy a whole night to walk about in. Returns whether the player ends it now by going out into the dark, away from where they were. Then they are
 * visited like anybody else, also when they are back.
 */
export function endsQuiet(sim: Sim): boolean {
  const gone = tonight(sim);
  const p = sim.state.player;
  if (!gone?.quiet || Math.hypot(p.x - gone.x, p.y - gone.y) <= PACK.quietWithin || isSheltered(sim, p)) return false;
  gone.quiet = false;
  return true;
}

/** Whether it is a campfire at home that keeps them from the player. Any other light says nothing about where somebody lives. */
function atHomeFire(sim: Sim): boolean {
  const p = sim.state.player;
  const home = homeHere(sim);
  if (!home || !fireAt(sim, p) || isHaven(sim, p)) return false;
  return sim.lamps.some((l) => l.kind === 'campfire' && l.area === p.area && shinesOn(l, p.x, p.y) && Math.hypot(l.x - home.x, l.y - home.y) <= HOME.reach);
}

/**
 * Those who give up because of a fire at home tell the others of it, once in a night. Returns whether that has made them any more interested. Not in the night of a raid: its size goes by the interest
 * at the moment in which it comes, and what was to be seen at dusk must stay true.
 */
function tell(sim: Sim): boolean {
  const { attention, visits } = sim.state;
  if (!visits || tonight(sim)?.told || attention.raid || !atHomeFire(sim)) return false;
  const before = attention.value;
  stir(sim, ATTENTION.told * interest(sim));
  return attention.value > before;
}

/** They walk away, its group and everybody else who only stands there for the same reason. This is no victory: nobody has lost their nerve. */
export function giveUp(sim: Sim, k: Kept): void {
  const { groups, kept, player: p, tick, visits } = sim.state;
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
  if (visits) visits.gaveUp = { x: p.x, y: p.y, until: tick + Math.round(untilDawn(sim) * TICK_RATE), quiet: true, told: told || (tonight(sim)?.told ?? false) };
  sim.emit({ type: 'keptLeave', id: k.id, x: k.x, y: k.y, told });
}
