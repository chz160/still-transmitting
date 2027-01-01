import { ITEMS, WEAPON_IDS, type ItemId } from '../../data/items.ts';
import { SIGHT } from '../../data/cues.ts';
import { CAVE_SIGHT, DAY_SIGHT, LIGHT_RANGE, LIGHTS, TIME, type LightKind } from '../../data/light.ts';
import { DT } from '../../data/tuning.ts';
import { RAIN } from '../../data/weather.ts';
import { has, secondsLeft } from '../pack.ts';
import { lineClear, type Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, Player, Stack } from '../types.ts';
import { heightAt } from '../world/area.ts';
import { isOpen } from './caves.ts';
import { withRound } from './puzzles.ts';
import { isSilent } from './after.ts';
import { darkness } from './time.ts';
import { inTheRain } from './weather.ts';

/** A light that stands somewhere in the world. */
export interface Lamp {
  kind: LightKind;
  area: AreaId;
  x: number;
  y: number;
  /** In the player's hand. */
  carried?: true;
}

/** What the player sees by at night: the lantern, a burning torch, or only their own eyes. */
export function ownLight(p: Player): 'bare' | 'torch' | 'lantern' {
  if (has(p.pack, 'lantern')) return 'lantern';
  return p.weapon === 'torch' && has(p.pack, 'torch') ? 'torch' : 'bare';
}

/** The torch that is burning: the one with the least left. A torch that was never lit has no wear yet. */
export function burningTorch(p: Player): Stack | null {
  if (p.weapon !== 'torch') return null;
  let best: Stack | null = null;
  for (const s of p.pack) if (s.item === 'torch' && (!best || secondsLeft(s) < secondsLeft(best))) best = s;
  return best;
}

/** What the hand takes up when the last torch is gone: the hardest blow in the bag, or null for bare hands. */
function bestBlade(p: Player): ItemId | null {
  const all = WEAPON_IDS.filter((id) => id !== 'torch' && !ITEMS[id].tool!.ranged && has(p.pack, id));
  return all.sort((a, b) => ITEMS[b].tool!.damage - ITEMS[a].tool!.damage)[0] ?? null;
}

/** Burns down the torch in the player's hand. The next one is lit from it, if there is one. In the dark nobody should be left with bare fists. Rain puts it out before that, and then all that are in the bag are wet. */
export function stepLight(sim: Sim): void {
  const p = sim.state.player;
  const torch = burningTorch(p);
  const wet = inTheRain(sim);
  if (!wet) p.soaked = Math.max(0, p.soaked - RAIN.dries * DT);
  if (!torch) return;
  if (wet && (p.soaked += DT) >= RAIN.douses) {
    p.weapon = bestBlade(p);
    return sim.emit({ type: 'doused', item: 'torch', next: p.weapon });
  }
  torch.wear = secondsLeft(torch) - DT;
  if (torch.wear > 1e-6) return;
  p.pack.splice(p.pack.indexOf(torch), 1);
  if (!has(p.pack, 'torch')) p.weapon = bestBlade(p);
  sim.emit({ type: 'burnedOut', item: 'torch', next: p.weapon });
}

/** Whether a relay of the beacon runs. In the dark phase of the last fight they fail, and can be started again for a while. Once the beacon is cut none does. */
export const relayRuns = (sim: Sim, index: number): boolean => {
  const { finale: { relays }, tick } = sim.state;
  return !isSilent(sim) && (!relays.length || tick < relays[index]!);
};

/** The lights that stand in the cave that the player is in and are on. In that phase the root in the last room goes dark as well. */
export function caveLamps(sim: Sim): readonly Lamp[] {
  const { cave } = sim.area;
  if (!cave) return NONE;
  // This is asked for every tile that the player looks at, so there is a list for each of the usual cases.
  if (isSilent(sim) && cave.relays.length) return cave.farOff;
  if (!sim.state.finale.relays.length) return cave.relays.length ? cave.allOn : withRound(sim, cave.id, cave.lamps);
  return [...cave.farOff, ...cave.relays.filter((_, i) => relayRuns(sim, i))];
}

/**
 * Every light that can reach what is around the player, the player's own first, then the nearest. The renderer draws exactly this list.
 * Fills `out`, so that it can be asked for every frame.
 */
export function lightsAround(sim: Sim, out: Lamp[] = [], at: { x: number; y: number } = sim.state.player): Lamp[] {
  const p = sim.state.player;
  out.length = 0;
  for (const list of [sim.lamps, caveLamps(sim)]) for (const l of list) if (l.area === p.area && away(l, at) < LIGHT_RANGE + LIGHTS[l.kind].radius) out.push(l);
  out.sort((a, b) => away(a, at) - away(b, at));
  const own = ownLight(p);
  if (own !== 'bare') out.unshift({ kind: own, area: p.area, x: p.x, y: p.y, carried: true });
  return out;
}
const NONE: readonly Lamp[] = [];
const away = (l: Lamp, at: { x: number; y: number }) => Math.hypot(l.x - at.x, l.y - at.y);

/** Whether a fire, torch or lantern reaches a point in the player's area. */
function reached(sim: Sim, at: { x: number; y: number }): boolean {
  const p = sim.state.player;
  const own = ownLight(p);
  if (own !== 'bare' && Math.hypot(at.x - p.x, at.y - p.y) < LIGHTS[own].radius) return true;
  const near = (l: Lamp) => l.area === p.area && away(l, at) < LIGHTS[l.kind].radius;
  return sim.lamps.some(near) || caveLamps(sim).some(near);
}

/** Whether a point in the player's area has light on it: daylight, or a fire, torch or lantern in reach. */
export function isLit(sim: Sim, x: number, y: number): boolean {
  return darkness(sim) < TIME.litUntil || reached(sim, { x, y });
}

/** How far the player sees where no other light falls. */
export function sightRadius(sim: Sim): number {
  // By ratio, not by metres, so that the world closes in at an even pace through dusk.
  const own = ownLight(sim.state.player);
  return sim.clearFor * ((own === 'bare' && sim.area.cave ? CAVE_SIGHT : LIGHTS[own].radius) / sim.clearFor) ** darkness(sim);
}

/** Whether there is light enough for the player to make out something at this point, in a room that is not black. Says nothing about what stands in between: see `sees`. */
export function inSight(sim: Sim, x: number, y: number): boolean {
  const p = sim.state.player;
  if (!isOpen(sim, x, y)) return false;
  const d = Math.hypot(x - p.x, y - p.y);
  // A fire shows from afar, but not through fog.
  if (sim.clearFor < DAY_SIGHT && d >= sim.clearFor) return false;
  return d < sightRadius(sim) || reached(sim, { x, y });
}

/**
 * Whether nothing covers somebody who stands there from the player. Sight is mutual: whoever has a clear view of the player can be seen, and a
 * ledge hides only what is lower than it on both sides. So only the higher of the two has to look: it sees over more, and all else that can be in
 * between covers one from the other in both directions.
 */
export function inTheOpen(sim: Sim, at: Point): boolean {
  const p = sim.state.player;
  const d = Math.hypot(at.x - p.x, at.y - p.y);
  if (d < 0.5) return true;
  const [sx, sy] = [-(at.y - p.y) / d, (at.x - p.x) / d];
  const height = (q: Point) => heightAt(sim.area, Math.floor(q.x), Math.floor(q.y));
  for (const side of [0, 1, -1]) {
    const eye = { x: p.x + sx * side * SIGHT.lean, y: p.y + sy * side * SIGHT.lean };
    const body = { x: at.x + sx * side * SIGHT.shoulder, y: at.y + sy * side * SIGHT.shoulder };
    const [from, to] = height(eye) > height(body) ? [eye, body] : [body, eye];
    if (lineClear(sim, sim.area, from, to, 'sight')) return true;
  }
  return false;
}

/**
 * Whether the player sees somebody (a Kept, an animal) who stands there. This is the one answer for everything that could give them away: what
 * is drawn, the context button, health bars, and the marks at the edge of the screen.
 */
export const sees = (sim: Sim, at: Point): boolean => (glows(at) || inSight(sim, at.x, at.y)) && inTheOpen(sim, at);
/** Somebody whom the dark does not hide. */
const glows = (at: Point): boolean => 'type' in at && at.type === 'warden';
