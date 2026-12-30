import { ITEMS, type ItemId } from '../../data/items.ts';
import { RACK } from '../../data/structures.ts';
import { RECIPE_IDS, RECIPES, STATION_REACH, type RecipeDef, type RecipeId, type Station } from '../../data/recipes.ts';
import { count, fitsAfter, take, turnInto } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, Structure } from '../types.ts';
import { hang } from './build.ts';
import { burning, middleOf, pieceById } from './structures.ts';

/** A finished structure that recipes can need. Fires are not here: whether one burns is what `sim.lamps` says. */
export interface StationAt {
  kind: Exclude<Station, 'fire'>;
  area: AreaId;
  x: number;
  y: number;
  /** The structure itself. */
  id?: number;
}

/** The one question that crafting asks about structures. */
export function stationNear(sim: Sim, kind: Station): boolean {
  const p = sim.state.player;
  const all = kind === 'fire' ? sim.lamps.filter((l) => l.kind === 'campfire') : sim.stations.filter((s) => s.kind === kind);
  return all.some((s) => near(p, s));
}
const near = (p: { area: AreaId; x: number; y: number }, s: { area: AreaId; x: number; y: number }) => s.area === p.area && Math.hypot(s.x - p.x, s.y - p.y) <= STATION_REACH;

/** The drying racks in reach. Meat is hung on them and taken down when it is dry, so this recipe does not end in the bag. */
const racksNear = (sim: Sim): Structure[] =>
  sim.stations.filter((s) => s.kind === 'dryingRack' && near(sim.state.player, s)).flatMap((s) => (s.id === undefined ? [] : (pieceById(sim, s.id) ?? [])));
const hasRoom = (rack: Structure) => rack.hung!.length < RACK.holds;

/** The campfire that one stands at: the one that was `pressed`, if any, or else the nearest that burns. One that is out only if no other is in reach, because nothing can be cooked there. */
export function fireNear(sim: Sim, pressed: number | null = null): Structure | null {
  const p = sim.state.player;
  const all = sim.state.structures.filter((s) => s.kind === 'campfire' && s.done).map((s) => ({ s, at: { area: s.area, ...middleOf(s) } })).filter(({ at }) => near(p, at));
  const far = ({ at }: (typeof all)[number]) => Math.hypot(at.x - p.x, at.y - p.y);
  const rank = ({ s }: (typeof all)[number]) => (s.id === pressed ? 0 : burning(sim, s) ? 1 : 2);
  return all.sort((a, b) => rank(a) - rank(b) || far(a) - far(b))[0]?.s ?? null;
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
  /** How many of the result are in the bag already. */
  owned: number;
  /** What it goes with is not in the bag, such as a bow for arrows. It can be made all the same. */
  early: boolean;
  /** The bag has no place for the result, even with the materials gone from it. For drying: there is no place on the rack. */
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
  const racks = recipe.station === 'dryingRack' ? racksNear(sim) : [];
  const full = racks.length ? !racks.some(hasRoom) : !fitsAfter(p, recipe.needs, recipe.makes, recipe.n);
  return { id, recipe, needs, missing, station: recipe.station ?? null, near, owned: count(p.pack, recipe.makes), early: recipe.goesWith !== undefined && !count(p.pack, recipe.goesWith), full, ready: !missing.length && near && !full };
}

/** Every recipe in the order of the design. Only reads. */
export const recipeList = (sim: Sim): RecipeState[] => RECIPE_IDS.map((id) => recipeState(sim, id));

/**
 * What to cook first, of all that can be made at the fire right now: what gives most for the worse of thirst and hunger, as the quick button has it.
 * If nothing helps with that, what gives most for the other. `full` if there would be something, but the bag has no room for any of it, and null if there is nothing.
 */
export function cookFirst(sim: Sim): RecipeId | 'full' | null {
  const { hunger, thirst } = sim.state.player.needs;
  const [worse, other] = hunger < thirst ? (['hunger', 'thirst'] as const) : (['thirst', 'hunger'] as const);
  const all = RECIPE_IDS.filter((id) => RECIPES[id].station === 'fire').map((id) => recipeState(sim, id)).filter((r) => r.near && !r.missing.length);
  const gives = (r: RecipeState, need: 'hunger' | 'thirst') => ITEMS[r.recipe.makes].use?.[need] ?? 0;
  const [best] = all.filter((r) => r.ready).sort((a, b) => gives(b, worse) - gives(a, worse) || gives(b, other) - gives(a, other));
  return best?.id ?? (all.length ? 'full' : null);
}

/** Turns materials into the result at once, or changes nothing at all. Meat to be dried is hung up instead. */
export function craft(sim: Sim, id: RecipeId): boolean {
  const s = recipeState(sim, id);
  const racks = s.station === 'dryingRack' ? racksNear(sim) : [];
  if (!s.ready) {
    if (s.full && s.near && !s.missing.length) sim.emit({ type: 'refused', why: racks.length ? 'rackFull' : 'bagFull' });
    return false;
  }
  const p = sim.state.player;
  const rack = racks.find(hasRoom);
  if (rack) {
    for (const { item, need } of s.needs) take(p.pack, item, need);
    hang(sim, rack);
    sim.emit({ type: 'worked', verb: 'hang', id: rack.id, kind: rack.kind, ...middleOf(rack), done: false });
    return true;
  }
  turnInto(p, s.recipe.needs, s.recipe.makes, s.recipe.n);
  sim.emit({ type: 'crafted', item: s.recipe.makes, n: s.recipe.n });
  return true;
}
