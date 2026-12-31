import { BOT, CAVE_AIMS, JUNK } from '../../data/bot.ts';
import { ITEM_IDS, ITEMS, type ItemId } from '../../data/items.ts';
import { PLACES, type Barrier, type CaveId } from '../../data/places.ts';
import { keyTo } from '../../sim/pack.ts';
import { regionAt } from '../../sim/world/area.ts';
import type { Act, Mind } from '../mind.ts';
import { middle } from '../places.ts';
import { goNear, obtain, workAt } from '../work.ts';
import { explore } from './explore.ts';

/** From one cave to the next, and how somebody who comes after a death gets back what that takes. It goes by what one remembers, by the journal and by the signal, as a person would. */

const CAVE_IDS = Object.keys(CAVE_AIMS) as CaveId[];
const PART: ItemId = 'modulator';
const keyFor = (barrier: Barrier): ItemId | undefined => ITEM_IDS.find((id) => ITEMS[id].tool?.clears === barrier);

/** What it had, still has a use for, and has neither with it nor in a box that it knows. */
const missing = (m: Mind): ItemId[] => (m.decided ? [] : [...m.had].filter((id) => !m.owns(id) && (id !== PART || m.end === 'transmit')));

/** Whether there is time enough before dusk to go far, and it is fit for that. */
export function setsOut(m: Mind): boolean {
  const { needs, hp } = m.view.me;
  return m.view.time <= BOT.setsOut && hp >= BOT.fit && Math.min(needs.thirst, needs.hunger, needs.warmth) >= BOT.fed;
}

/**
 * Into a cave. What stands in the way is cleared with what the bag has for that. Everybody has read that the Tidewell is at the west end of the Wreck Coast. The mouths of the others it knows once it has walked
 * past them.
 */
export function goInto(m: Mind, id: CaveId): Act | null {
  const { memory } = m;
  const mouth = memory.mouths.get(id);
  const { cave: barrier, region } = PLACES[id];
  if (!mouth && barrier !== 'open') return explore(m, 'looks for a way under the ground');
  // Along the beach, and rather to the west.
  if (!mouth) return explore(m, 'looks for the cave on the Wreck Coast', (x, y) => (regionAt(memory.area, x, y) === region ? 0 : 80) + x);
  const { verb } = m.view.target ?? {};
  const act = workAt(m, `mouth ${id}`, mouth, (t) => (t.verb === 'enter' && t.place === id) || t.verb === 'cut' || t.verb === 'break', `goes into ${PLACES[id].name}`);
  // It opens with a press of its own.
  return act && verb === 'enter' ? { ...act, action: (act.action ?? false) && !m.held } : act;
}

/** What is still to be done before it can go into a cave: null if it can go, false if it cannot get in. */
export function keyInHand(m: Mind, id: CaveId): Act | null | false {
  const { cave: barrier } = PLACES[id];
  if (!barrier || barrier === 'open' || keyTo(m.view.me.pack, barrier)) return null;
  // Growth and rubble are cleared for good, and a bag that lies in there lets its people in.
  if ((barrier !== 'spores' && m.hasBeen(id)) || m.bags.some((b) => b.map === id)) return null;
  const key = keyFor(barrier);
  return (key && m.owns(key) && obtain(m, key, 1, `for ${PLACES[id].name}`)) || false;
}

/** The part that has to be fitted at the root, once it has been told there that it needs one. */
export const fetchPart = (m: Mind): Act | null => (m.asked && !m.decided && m.end === 'transmit' ? obtain(m, PART, 1, 'to fit it at the root') : null);

/** Goes back for what somebody had who has died. */
export function inherit(m: Mind): Act | null {
  const { view: v, memory } = m;
  if (!missing(m).length || !setsOut(m)) return null;
  const { me } = v;
  const [bag] = m.bags;
  if (bag && bag.map !== me.area) {
    const act = keyInHand(m, bag.map as CaveId) || goInto(m, bag.map as CaveId);
    if (act) return act;
  } else if (bag?.at) {
    const { x, y } = bag.at;
    const near = Math.hypot(x - me.x, y - me.y);
    // A bag full of leaves has no room for what is in the other one.
    const junk = near < BOT.bagFrom ? me.pack.find((o) => JUNK.includes(o.item)) : undefined;
    if (junk) return { why: `makes room for the bag: drops ${junk.item}`, commands: [{ type: 'drop', item: junk.item, count: junk.n }] };
    const go = goNear(m, `bag ${Math.floor(x)},${Math.floor(y)}`, bag.at, BOT.fell - 1, 'goes to where the last one fell');
    if (go) return go;
    const look = explore(m, 'looks for the way to where the last one fell', (tx, ty) => 4 * Math.hypot(tx - x, ty - y));
    if (look) return look;
  }
  // The boxes of the old camp. Of what is in one it knows once it has looked into it.
  const looked = memory.boxes();
  const box = memory.everything().find((s) => s.box && !looked.includes(s) && !memory.avoided(`look ${s.id}`));
  if (box) {
    const go = goNear(m, `look ${box.id}`, middle(box), 1.5, 'looks into the box of an old camp');
    if (go) return go;
    memory.avoid(`look ${box.id}`);
  }
  if (m.bags.length) return null;
  // It is back in a cave, or still there. Then it is fetched like the first time.
  const goal = v.goal();
  const cave = CAVE_IDS.find((id) => goal.includes(`in ${PLACES[id].name.replace(/^The /, 'the ')}`));
  if (!cave) return follow(m);
  for (const item of CAVE_AIMS[cave].gear) if (!m.owns(item)) m.had.delete(item);
  return null;
}

/** Off to where the directions of the last signals cross. */
function follow(m: Mind): Act | null {
  const last = m.signals.at(-1);
  if (!last) return null;
  const off = (h: { x: number; y: number; way: number }, x: number, y: number) => {
    const d = Math.atan2(y - h.y, x - h.x) - h.way;
    return (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180) / Math.PI;
  };
  if (m.view.signal !== null) m.outing = null;
  return explore(m, 'follows the signal', (x, y) => (off(last, x, y) > BOT.astray ? Infinity : m.signals.reduce((sum, h) => sum + off(h, x, y) / BOT.turns, 0)));
}
