import type { ItemId } from '../../data/items.ts';
import { GATES, STATION } from '../../data/puzzles.ts';
import { DT, PICKUP, PLACE } from '../../data/tuning.ts';
import { canStand } from '../move.ts';
import { fits, keepsOut, stow } from '../pack.ts';
import { lineClear } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, Drop, Stack } from '../types.ts';
import { inOpenSafe, inSafe } from './puzzles.ts';
import { heightAt } from '../world/area.ts';
import { getArea } from '../world/world.ts';

/** Puts an item on the ground near a point, always somewhere that can be stood on. If none is found that is `ok`, it lands at the player's feet, or right there if they are on another map. */
export function spill(sim: Sim, area: AreaId, x: number, y: number, item: ItemId, n: number, delay = PICKUP.delay, wear?: number, ok: (x: number, y: number) => boolean = () => true): void {
  const a = getArea(area);
  const p = sim.state.player;
  const h = heightAt(a, Math.floor(x), Math.floor(y));
  let at = p.area === area ? { x: p.x, y: p.y } : { x, y };
  for (let i = 0; i < 8; i++) {
    const ang = sim.rng.range(0, Math.PI * 2);
    const d = sim.rng.range(0.15, 0.75);
    const nx = x + Math.cos(ang) * d;
    const ny = y + Math.sin(ang) * d;
    if (canStand(sim, a, nx, ny, 0.15, h) && ok(nx, ny)) {
      at = { x: nx, y: ny };
      break;
    }
  }
  sim.state.drops.push({ id: sim.id(), area, ...at, item, n, delay, ...(wear === undefined ? {} : { wear }) });
}

/** How far ahead of the player something lands that they put down. */
const SHED = 1.2;

/**
 * Puts stacks from the bag down in front of the player, but never on the far side of something that the player could not get past. What was put down on purpose stays there until the
 * button is pressed for it. What only fell out, because the bag got smaller, is a loose item like any other.
 */
export function shed(sim: Sim, stacks: Stack[], onPurpose = true): void {
  const p = sim.state.player;
  for (const s of stacks) {
    spill(sim, p.area, p.x + Math.cos(p.facing) * SHED, p.y + Math.sin(p.facing) * SHED, s.item, s.n, PICKUP.delay, s.wear, (x, y) => lineClear(sim, sim.area, p, { x, y }, 'walk'));
    if (onPurpose) sim.state.drops.at(-1)!.shed = true;
  }
}

/** Moves a drop into the pack. Returns false if there was no room for any of it. */
export function collect(sim: Sim, d: Drop): boolean {
  const p = sim.state.player;
  const left = stow(p, d.item, d.n, d.wear);
  if (left === d.n) return false;
  sim.emit({ type: 'pickup', item: d.item, n: d.n - left, x: d.x, y: d.y });
  d.n = left;
  if (!left) sim.state.drops.splice(sim.state.drops.indexOf(d), 1);
  return true;
}

/** Takes what is in the safe that the player stands at. */
export function takeOut(sim: Sim): void {
  const p = sim.state.player;
  const at = sim.area.cave && sim.area.stations.find((s) => s.id === GATES[sim.area.cave!.id]?.safe);
  const d = at && inOpenSafe(sim, sim.area.cave!.id);
  if (!d || Math.hypot(at.x - p.x, at.y - p.y) > STATION.reach + PLACE.enterReach) return;
  if (!collect(sim, d)) sim.emit({ type: 'refused', why: keepsOut(p, d.item, d.wear)! });
}

/**
 * Walking over a loose item picks it up, unless the player has put it down there themselves, and so does a press while it was still in the air, wherever the player has gone since. What is in a safe is taken
 * on its page (`takeOut`): whoever has just opened it would have it in their bag before they had seen it.
 */
export function stepDrops(sim: Sim): void {
  const p = sim.state.player;
  for (const d of [...sim.state.drops]) {
    if (inSafe(d)) continue;
    // There has been room for it since, so if it has to stay behind again, that is worth saying again.
    if (d.left && fits(p, d.item, d.wear)) delete d.left;
    if (d.delay > 0) {
      d.delay = Math.max(0, d.delay - DT);
      if (d.delay > 0 || !d.wanted) continue;
      delete d.wanted;
      if (d.area === p.area && !collect(sim, d)) sim.emit({ type: 'refused', why: keepsOut(p, d.item, d.wear)! });
    } else if (!d.shed && d.area === p.area && Math.hypot(d.x - p.x, d.y - p.y) < PICKUP.autoRadius) collect(sim, d);
  }
}
