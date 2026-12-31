import { BOT } from '../../data/bot.ts';
import { ITEMS, type ItemId } from '../../data/items.ts';
import { NEEDS } from '../../data/needs.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Need } from '../../data/needs.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import { explore } from './explore.ts';
import { feed, gather, goNear, obtain } from '../work.ts';
import { middle } from '../places.ts';

/** Below this a need goes before everything else but a fight. */
const URGENT = 30;
/** Raw meat is for those who have nothing else. */
const DESPERATE = 10;

/** Things that give less are for something else. */
const LEAST: Record<Need, number> = { thirst: 15, hunger: 10, warmth: 20 };

/** What in the bag would help with a need, the best first. What makes ill comes last, and only when it has to be. */
export function remedy(m: Mind, need: Need): ItemId | null {
  const p = m.view.me;
  const value = p.needs[need];
  const options = [...new Set(p.pack.map((s) => s.item))].filter((id) => {
    const { use, kind } = ITEMS[id];
    const worth = use?.[need] ?? 0;
    if (kind !== 'food' || worth < LEAST[need]) return false;
    if ((use!.health ?? 0) < 0) return value < (need === 'hunger' ? DESPERATE : m.style.boils ? URGENT : m.style.drinkBelow) && p.hp > 15;
    // Not half of a meal for nothing.
    return NEEDS.full - value >= worth * 0.8;
  });
  const ill = (id: ItemId) => ((ITEMS[id].use!.health ?? 0) < 0 ? 1 : 0);
  return options.sort((a, b) => ill(a) - ill(b) || ITEMS[a].use![need]! - ITEMS[b].use![need]!)[0] ?? null;
}

const use = (m: Mind, item: ItemId, why: string): Act => (m.quickItem === item ? { why, quick: true } : { why, commands: [{ type: 'use', item }] });

/** Food by its worth. Meat has to be cooked, so it does not count here. */
const FOOD = { berries: { worth: ITEMS.berries.use!.hunger!, most: 10 }, ration: { worth: ITEMS.ration.use!.hunger!, most: 3 } };
export const findFood = (m: Mind, why: string): Act | null => gather(m, FOOD, why);
/** Mouthfuls of about ten points that are in the bag. */
export const foodCarried = (m: Mind): number => m.view.me.pack.reduce((n, s) => n + ((ITEMS[s.item].use?.hunger ?? 0) >= 10 && s.item !== 'rawMeat' ? (s.n * ITEMS[s.item].use!.hunger!) / 10 : 0), 0);

/** Takes what is in the bag against wounds, thirst and hunger. That can be done anywhere. */
export function treat(m: Mind): Act | null {
  const { view: v, style } = m;
  const p = v.me;
  if (p.act?.kind === 'use' || p.wants) return { why: `takes ${p.act?.kind === 'use' ? p.act.item : p.wants}` };
  if (p.hp < style.healBelow) {
    const cure = m.have('poultice') ? 'poultice' : m.have('bandage') ? 'bandage' : null;
    if (cure) return use(m, cure, `treats itself with a ${cure}`);
  }
  for (const [need, below] of [['thirst', style.drinkBelow], ['hunger', style.eatBelow]] as const) {
    if (p.needs[need] >= below) continue;
    const item = remedy(m, need);
    if (item) return use(m, item, `${need} ${p.needs[need].toFixed(0)}: ${item}`);
  }
  return null;
}

export const needs: Layer = {
  name: 'needs',
  think(m) {
    const p = m.view.me;
    const now = treat(m);
    if (now) return now;
    if (p.needs.thirst < URGENT) {
      const act = obtain(m, 'dirtyWater', 2, 'thirst') ?? explore(m, 'thirst: looks for water');
      if (act) return act;
    }
    if (p.needs.hunger < URGENT) {
      const act = findFood(m, 'hunger') ?? explore(m, 'hunger: looks for food');
      if (act) return act;
    }
    return warmUp(m);
  },
};

/** Cold does not hurt before it is all the way down, so only then is it worth a way. In the rain that is certain to come at night, so a careful one goes sooner. */
function warmUp(m: Mind): Act | null {
  const p = m.view.me;
  const fire = m.piece('campfire');
  const { wet, dark } = m.view;
  const night = dark > 0.5;
  if (p.needs.warmth > (m.warming ? (!wet ? BOT.warmAt : night ? BOT.warmInRain : BOT.warmThrough) : !wet ? BOT.coldBelow : night ? m.style.wetBelow : m.style.wetByDay)) {
    m.warming = false;
    return null;
  }
  if (!fire) return null;
  const at = middle(fire);
  // Nobody dies of the rain by day, so then it is not worth a long way.
  if (Math.hypot(at.x - p.x, at.y - p.y) > (wet && !night && p.needs.warmth > BOT.coldBelow ? BOT.fireNear : 60)) return null;
  m.warming = true;
  if (m.burns(fire) < 10) return feed(m, fire, 'cold');
  const go = goNear(m, 'warmth', at, 3, 'cold: goes to the fire');
  return go === false ? null : (go ?? (m.view.tick % (20 * TICK_RATE) === 0 ? null : { why: 'warms itself', rest: true }));
}
