import { RAID } from '../../data/attention.ts';
import { KEPT } from '../../data/enemies.ts';
import { BREAKER, TICK_RATE } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';
import type { Kept, Structure } from '../types.ts';
import { getArea } from '../world/world.ts';
import { isHaven } from './after.ts';
import type { Senses } from './keptBrain.ts';
import { canHit, fearsLight, fireAt } from './keptMove.ts';
import { gapTo, isRuin, middleOf, tilesAround } from './structures.ts';

/** What a Breaker goes for: `sim.breakables`, which is every finished piece that stands in the way. It walks over traps and snares like anyone else. */

/** How near its middle comes to the edge of a piece that it hits. */
export const wreckRange = (k: Pick<Kept, 'type'>) => KEPT[k.type].reach * 0.8;

/** Whether it stands in light that it would rather keep out of. */
export const inTheLight = (sim: Sim, k: Kept) => fearsLight(sim, k) && fireAt(sim, k) !== null;

/** One that may be hit now. Whatever stands in the light of a fire is safe at night, like whoever sits there, unless this is a raid. */
export const isPrey = (sim: Sim, k: Kept, s: Structure) => s.area === k.area && !k.spared?.some((o) => o.id === s.id && o.until > sim.state.tick) && !isHaven(sim, middleOf(s), s.area) && !(fearsLight(sim, k) && fireAt(sim, middleOf(s)));

/** The blows that one of them needs to break a piece. */
const blowsFor = (k: Kept, s: Structure) => Math.ceil(s.hp / KEPT[k.type].damage);

/**
 * The piece that it goes for: the nearest that it notices and could get to. Raiders want to get in. As long as walls keep them from the player, they
 * first go for what would open a way, whatever else stands about, and rather for what is weak than for what is near. In a single ring that is never a corner. Where no one piece
 * would open a way, as with a second ring or boxes all around the first, they take the nearest as at any other time, and that may be a corner.
 */
export function preyFor(sim: Sim, k: Kept): Structure | null {
  const a = getArea(k.area);
  const { player: p, groups } = sim.state;
  const far = wreckRange(k);
  const raids = groups[k.group]?.raid === true && p.area === k.area && sim.paths.shutOff(a, k, p);
  const all: { s: Structure; d: number }[] = [];
  for (const s of sim.breakables) {
    const d = gapTo(s, k);
    if (d >= (raids ? RAID.notices : BREAKER.notices) || !isPrey(sim, k, s)) continue;
    if (raids && sim.paths.joins(a, tilesAround(sim, s), k, p)) all.push({ s, d: d + blowsFor(k, s) * RAID.blow - RAID.notices * 10 });
    // What is left of somebody else's base is nothing to them, unless it keeps them from the player.
    else if (d < BREAKER.notices && !isRuin(s)) all.push({ s, d });
  }
  all.sort((x, y) => x.d - y.d);
  // Mostly the first one will do. Behind closed walls none of what stands inside does, but the walls themselves do.
  return all.find(({ s }) => sim.paths.mayReach(a, k, middleOf(s), { accept: (x, y) => gapTo(s, { x: x + 0.5, y: y + 0.5 }) < far }))?.s ?? null;
}

/** The piece that it is after, for as long as that stands. It stays with it even where the way there leads farther off than it notices a new one. */
export const preyOf = (sim: Sim, k: Kept): Structure | null => sim.breakables.find((s) => s.id === k.prey && isPrey(sim, k, s)) ?? null;

/** Gives up on a piece for a while. */
export function spare(sim: Sim, k: Kept, s: Structure): void {
  const { tick } = sim.state;
  k.spared = [...(k.spared ?? []).filter((o) => o.until > tick), { id: s.id, until: tick + BREAKER.tryAgain * TICK_RATE }];
  k.prey = 0;
}

/** Whether the player stands in its way. Nobody does from behind a wall. */
export const inItsWay = (sim: Sim, k: Kept, s: Senses) => s.d < BREAKER.inTheWay && canHit(sim, getArea(k.area), k, sim.state.player);
