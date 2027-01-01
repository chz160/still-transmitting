import { KEPT } from '../../data/enemies.ts';
import { DT, KEPT_AI as AI, PACK } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';
import type { Kept, KeptGroup, KeptMode } from '../types.ts';
import { circle, enter, facingIt, fighters, flee, isWounded, sideOf } from './keptBrain.ts';

/** What the Kept do together: rally, surround, look after the downed, and lose their nerve. */

export const groupOf = (sim: Sim, k: Kept): KeptGroup | null => sim.state.groups[k.group] ?? null;

/** Puts Kept into one group. The key is that of the first, which is never used again. */
export function bind(sim: Sim, members: Kept[], raid = false): void {
  const id = members[0]!.id;
  sim.state.groups[id] = { size: members.length, down: 0, broken: false, raid };
  for (const k of members) k.group = id;
}

/** One more joins, called in by another. */
export function join(sim: Sim, k: Kept, group: number): void {
  const g = sim.state.groups[group];
  if (!g) return;
  k.group = group;
  g.size++;
}

/** Not in a fight yet. */
const CALM: ReadonlySet<KeptMode> = new Set(['watch', 'retreat', 'scout', 'probe', 'lured']);

/** When one begins to fight, the rest of the group does too. */
export function rally(sim: Sim, k: Kept): void {
  if (!k.group) return;
  for (const o of sim.state.kept) if (o !== k && o.group === k.group && CALM.has(o.mode)) {
    o.bold = 0;
    circle(sim, o, AI.waitFirst);
  }
}

/** Counts one that has gone down, and tells whether that was too much for the others. */
export function lose(sim: Sim, k: Kept): void {
  const g = groupOf(sim, k);
  if (!g) return;
  g.down++;
  if (g.broken || (g.down < g.size * PACK.nerve && !KEPT[k.type].leads)) return;
  g.broken = true;
  if (sim.state.kept.some((o) => o.group === k.group && o.mode !== 'down')) sim.emit({ type: 'keptBreak', x: k.x, y: k.y });
}

/** An arm that is up still comes down, and one that has its hands on a friend does not let go. */
const RUNS: ReadonlySet<KeptMode> = new Set(['watch', 'retreat', 'circle', 'charge', 'lead', 'call', 'wreck', 'evade', 'listen', 'hunt', 'scout', 'probe', 'lured']);

/** One whose group has lost its nerve gives up as soon as it can. Returns whether it did. */
export function panics(sim: Sim, k: Kept): boolean {
  if (!groupOf(sim, k)?.broken || !RUNS.has(k.mode) || (k.mode === 'charge' && k.next === 'charge')) return false;
  flee(sim, k);
  return true;
}

/**
 * Gives each one on the ring a place of its own around the player's back, and turns it toward that. Between trees it goes round as it can,
 * so this only speaks up now and then.
 */
export function takeSide(sim: Sim, k: Kept): void {
  if (k.route.length || k.plan > 0 || k.t % PACK.thinkAgain >= DT) return;
  const all = fighters(sim, k).filter((o) => o.mode === 'circle');
  if (all.length < 2) return;
  // Angles from the player's back, so that nobody has to change sides to get to the next free place.
  const back = (o: Kept) => {
    const side = sideOf(sim, o);
    return side > 0 ? side - Math.PI : side + Math.PI;
  };
  const place = all.filter((o) => back(o) < back(k) || (back(o) === back(k) && o.id < k.id)).length;
  const off = (place - (all.length - 1) / 2) * PACK.apart - back(k);
  if (Math.abs(off) > PACK.sway) k.spin = off > 0 ? 1 : -1;
}

/** One that is only downed can still be saved. */
export const canBeSaved = (o: Kept) => o.mode === 'down' && !o.dead;

export const ally = (k: Kept, o: Kept) =>
  o !== k && o.area === k.area && o.mode !== 'down' && !KEPT[o.type].blind && !KEPT[k.type].blind && Math.hypot(o.x - k.x, o.y - k.y) < PACK.allyRange;

const FREE: ReadonlySet<KeptMode> = new Set(['watch', 'retreat', 'circle', 'lead', 'flee']);

export const playerGuards = (sim: Sim, o: Kept) => Math.hypot(o.x - sim.state.player.x, o.y - sim.state.player.y) < PACK.guarded;

/** Sends somebody for each one that is down: a Caller if there is one, since it has its hands free, or else the nearest. */
export function sendHelp(sim: Sim): void {
  const { kept } = sim.state;
  for (const o of kept) {
    if (!canBeSaved(o) || o.plan > 0 || playerGuards(sim, o) || kept.some((k) => k.ward === o.id)) continue;
    let best: Kept | null = null;
    let least = Infinity;
    for (const k of kept) {
      if (!ally(o, k) || !FREE.has(k.mode) || isWounded(k)) continue;
      const cost = Math.hypot(k.x - o.x, k.y - o.y) - (KEPT[k.type].calls ? PACK.allyRange : 0);
      if (cost >= least) continue;
      least = cost;
      best = k;
    }
    if (!best) continue;
    enter(best, 'fetch');
    best.ward = o.id;
  }
}

/** Part of the wait on the ring that is left when the player's back is turned. */
export const patience = (sim: Sim, k: Kept) => (facingIt(sim, k) > 2 ? AI.waitBehind : 1);
