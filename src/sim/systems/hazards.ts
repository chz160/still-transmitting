import { BREATH, HAZARDS, MASK, ROOTS, SPORES, type HazardId } from '../../data/hazards.ts';
import { PLACES } from '../../data/places.ts';
import { DT, PLAYER, TICK_RATE } from '../../data/tuning.ts';
import { keyTo } from '../pack.ts';
import type { Sim } from '../sim.ts';
import { G, groundAt, HAZARD_GROUND } from '../world/area.ts';
import { isSilent } from './after.ts';
import { isOpen } from './caves.ts';
import { hurtPlayer } from './player.ts';
import { airAhead } from './spores.ts';
import { barredBy } from './ways.ts';
import { groundNow } from './water.ts';

/** The hazards of the caves: roots that crack, and the root that breathes. The cold of the black water is a need like any other cold (`needs.ts`). */

/** Seconds since the root last began to swell. It goes by the clock of the world, so nothing has to be saved. Dead, it rests for good. */
export const breathAt = (sim: Sim): number => (isSilent(sim) ? BREATH.every - 1 : (sim.state.tick / TICK_RATE) % BREATH.every);

/** Whether spores are coming out of the pores now. */
export const blows = (sim: Sim): boolean => {
  const t = breathAt(sim);
  return t >= BREATH.swell && t < BREATH.swell + BREATH.blows;
};

/** Whether the player is somewhere that takes the mask, and has it. Then it is on. */
export function wearsMask(sim: Sim): boolean {
  const { player: p } = sim.state;
  if (keyTo(p.pack, 'spores') === null) return false;
  const { cave, places, nodes } = sim.area;
  const near = (at: { x: number; y: number }) => Math.hypot(at.x - p.x, at.y - p.y) < MASK.within;
  if (!cave) return places.some((o) => o.mouth && PLACES[o.id].cave === 'spores' && near(o.mouth));
  return PLACES[cave.id].cave === 'spores' || nodes.some((n) => n.kind === 'spores' && near(n));
}

/** Runs right after the player has moved, so that a crack is heard with the step that made it. */
export function stepHazards(sim: Sim): void {
  const on = wearsMask(sim);
  // Not again for somebody who walks to and fro there. The mask on the face shows it at any time.
  if (on && !sim.masked && isNews(sim, 'mask')) sim.emit({ type: 'masked' });
  sim.masked = on;
  if (on) sim.told.mask = sim.state.tick;
  sniff(sim);
  const hazard = sim.area.cave?.hazard;
  if (!hazard) return;
  // Pores that rest for good are nothing to be warned of.
  if (hazard.id !== 'pores' || !isSilent(sim)) tell(sim, hazard.id, hazard.at);
  if (hazard.id === 'roots') tread(sim);
  if (hazard.id === 'pores') breathe(sim, hazard.at);
}

/** Whether it is long enough since the player was last near this to speak of it again. */
const isNews = (sim: Sim, id: keyof Sim['told'], again = HAZARDS.again): boolean => sim.state.tick - (sim.told[id] ?? -Infinity) > again * TICK_RATE;

/** Somebody without the mask comes to spores. Those that would keep them out tickle in the throat before they hurt. Before the others they hold their breath, or it would look as if the air did nothing. */
function sniff(sim: Sim): void {
  const { area, state: { player: p, tick } } = sim;
  const air = airAhead(sim);
  if (air && air.gap < SPORES.near && isOpen(sim, air.x, air.y)) {
    if (!sim.cough && isNews(sim, 'spores', SPORES.nearAgain)) sim.emit({ type: 'tickle', x: p.x, y: p.y });
    sim.told.spores = tick;
  }
  sim.holdsBreath = !sim.masked && area.places.some(({ id, mouth }) => mouth && PLACES[id].cave === 'spores' && Math.hypot(mouth.x - p.x, mouth.y - p.y) < MASK.within && barredBy(sim, id) === null);
  if (!sim.holdsBreath) return;
  if (isNews(sim, 'breath')) sim.emit({ type: 'holdsBreath' });
  sim.told.breath = tick;
}

/** Says what a hazard is before the player gets to it. */
function tell(sim: Sim, id: HazardId, at: readonly { x: number; y: number }[]): void {
  const { player: p, tick } = sim.state;
  if (tick % (TICK_RATE / 5) !== 0) return;
  // Water that has been pumped out is nothing to be warned of.
  const near = at.find((o) => Math.hypot(o.x - p.x, o.y - p.y) < HAZARDS.tellWithin && isOpen(sim, o.x, o.y) && groundNow(sim, sim.area, o.x, o.y) === HAZARD_GROUND[id]);
  if (!near) return;
  if (isNews(sim, id)) sim.emit({ type: 'hazard', what: id, ...near });
  sim.told[id] = tick;
}

/** Somebody who goes softly makes no sound on the roots. Everybody else does with every step. */
function tread(sim: Sim): void {
  const p = sim.state.player;
  if (groundAt(sim.area, p.x, p.y) !== G.roots) return;
  const loud = sim.events.some((e) => e.type === 'dodge' || (e.type === 'step' && e.loud >= PLAYER.noise.walk));
  if (loud || (p.dodge && p.dodge.t % ROOTS.dodgeEvery < DT)) sim.emit({ type: 'crack', x: p.x, y: p.y });
}

function breathe(sim: Sim, pores: readonly { x: number; y: number }[]): void {
  const p = sim.state.player;
  const t = breathAt(sim);
  const begins = (from: number) => t >= from && t < from + DT - 1e-6;
  if (begins(0) || begins(BREATH.swell)) {
    let near: { x: number; y: number } | null = null;
    let least = BREATH.within;
    for (const o of pores) {
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d < least) [least, near] = [d, o];
    }
    if (near) sim.emit({ type: begins(0) ? 'swell' : 'breath', ...near });
  }
  if (!blows(sim) || groundAt(sim.area, p.x, p.y) !== G.pores) return;
  if (p.sinceHurt >= BREATH.hurts || t < BREATH.swell + DT * 2) hurtPlayer(sim, BREATH.damage, 0, 0, 'spores');
}
