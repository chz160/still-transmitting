import { THEFT } from '../../data/attention.ts';
import { ITEMS } from '../../data/items.ts';
import type { Sim } from '../sim.ts';
import type { Kept, Loot, Stack, Structure } from '../types.ts';
import { spill } from './drops.ts';
import { gapTo, middleOf } from './structures.ts';
import { leaveTrace } from './traces.ts';

/** What goes missing from storage boxes, and how it comes back. */

/** The stack in a box that something can be taken from, or null. Only what can be found again, and never all of it. */
export function prizeIn(s: Structure): Stack | null {
  if (s.taken) return null;
  return (s.box ?? []).filter((o) => THEFT.kinds.includes(ITEMS[o.item].kind) && !ITEMS[o.item].required && o.n >= THEFT.from).sort((p, q) => q.n - p.n)[0] ?? null;
}

/** Takes something out of a box and throws its lid aside. Returns what was taken, or null if there is nothing that they would touch. */
export function rob(sim: Sim, s: Structure): Loot | null {
  const from = prizeIn(s);
  if (!from) return null;
  const n = Math.min(THEFT.most, Math.floor(from.n * THEFT.part));
  from.n -= n;
  s.taken = { item: from.item, n };
  throwLid(sim, s);
  return { item: from.item, n };
}

/** Beside the box, wherever there is room. */
function throwLid(sim: Sim, s: Structure): void {
  const at = middleOf(s);
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) if (leaveTrace(sim, 'lid', { x: at.x + dx * 0.95, y: at.y + dy * 0.95 }, Math.atan2(dy, dx), sim.areaOf(s.area))) break;
}

const pickUpLid = (sim: Sim, s: Structure): void => void (sim.state.traces = sim.state.traces.filter((t) => t.kind !== 'lid' || t.area !== s.area || gapTo(s, t) > 1));

/** Carries a box somewhere else, by `put`. If the player has not yet seen what is missing, the lid lies beside it there too. */
export function withLid(sim: Sim, s: Structure, put: () => void): void {
  if (s.taken) pickUpLid(sim, s);
  put();
  if (s.taken) throwLid(sim, s);
}

/** The player has seen what is missing. The lid goes back on. */
export function closeBox(sim: Sim, s: Structure): Loot | undefined {
  const { taken } = s;
  if (!taken) return undefined;
  delete s.taken;
  pickUpLid(sim, s);
  return taken;
}

/** What it carries falls down with it. */
export function dropLoot(sim: Sim, k: Kept): void {
  if (!k.loot) return;
  spill(sim, k.area, k.x, k.y, k.loot.item, k.loot.n);
  delete k.loot;
}
