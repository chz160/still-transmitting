import type { ItemId } from '../../data/items.ts';
import { RECIPE_IDS, RECIPES, STATION_REACH, type RecipeDef, type RecipeId, type Station } from '../../data/recipes.ts';
import { count, fitsAfter, stow, take } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { AreaId } from '../types.ts';

/** A finished structure that recipes can need. Fires are not here: whether one burns is what `sim.lamps` says. */
export interface StationAt {
  kind: Exclude<Station, 'fire'>;
  area: AreaId;
  x: number;
  y: number;
}

/** The one question that crafting asks about structures. */
export function stationNear(sim: Sim, kind: Station): boolean {
  const p = sim.state.player;
  const all = kind === 'fire' ? sim.lamps.filter((l) => l.kind === 'campfire') : sim.stations.filter((s) => s.kind === kind);
  return all.some((s) => s.area === p.area && Math.hypot(s.x - p.x, s.y - p.y) <= STATION_REACH);
}

/** A recipe as it stands right now, for the bag screen and the automated player. */
export interface RecipeState {
  id: RecipeId;
  recipe: RecipeDef;
  needs: { item: ItemId; need: number; have: number }[];
  /** The part of `needs` that there is not enough of. */
  missing: { item: ItemId; need: number; have: number }[];
  station: Station | null;
  /** True if it needs no station. */
  near: boolean;
  /** The bag has no place for the result, even with the materials gone from it. */
  full: boolean;
  /** Whether the command would do it. */
  ready: boolean;
}

export function recipeState(sim: Sim, id: RecipeId): RecipeState {
  const p = sim.state.player;
  const recipe = RECIPES[id];
  const needs = (Object.entries(recipe.needs) as [ItemId, number][]).map(([item, need]) => ({ item, need, have: count(p.pack, item) }));
  const missing = needs.filter((n) => n.have < n.need);
  const near = !recipe.station || stationNear(sim, recipe.station);
  const full = !fitsAfter(p, recipe.needs, recipe.makes, recipe.n);
  return { id, recipe, needs, missing, station: recipe.station ?? null, near, full, ready: !missing.length && near && !full };
}

/** Every recipe in the order of the design. Only reads. */
export const recipeList = (sim: Sim): RecipeState[] => RECIPE_IDS.map((id) => recipeState(sim, id));

/** Turns materials into the result at once, or changes nothing at all. */
export function craft(sim: Sim, id: RecipeId): boolean {
  const s = recipeState(sim, id);
  if (!s.ready) {
    if (s.full && s.near && !s.missing.length) sim.emit({ type: 'refused', why: 'bagFull' });
    return false;
  }
  const p = sim.state.player;
  for (const { item, need } of s.needs) take(p.pack, item, need);
  stow(p, s.recipe.makes, s.recipe.n);
  sim.emit({ type: 'crafted', item: s.recipe.makes, n: s.recipe.n });
  return true;
}
