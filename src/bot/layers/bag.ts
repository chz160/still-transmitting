import { BOT, HOARD } from '../../data/bot.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Layer } from '../mind.ts';
import { middle } from '../places.ts';
import { staysThere } from '../../sim/systems/capture.ts';
import { goNear, holdsKey, makeRoom, roomForKey, spare, wants, workAt } from '../work.ts';

/** Keeps room in the bag, and picks up what lies around. */

export const tidy: Layer = {
  name: 'bag',
  think(m) {
    const { me } = m.view;
    const bound = m.stowing;
    m.stowing = null;
    if (m.freeStacks >= BOT.spareStacks) return null;
    // The way there may lead around something. Without the wider circle it would turn round at the edge of it again and again.
    const box = m.memory.pieces().find((s) => s.kind === 'storage' && s.done && s.box!.length < 14 && Math.hypot(middle(s).x - me.x, middle(s).y - me.y) < (bound === s.id ? 2 : 1) * BOT.boxFrom);
    // The mask is for the Choir, until it is done with that. So is the modulator, for whoever has been told so.
    const later = box ? me.pack.findIndex(({ item }) => HOARD.includes(item) && !m.needs(item) && !(item === 'filterMask' ? !m.decided && !m.through.has('choir') : item === 'modulator' && m.asked && !m.decided)) : -1;
    if (later < 0 && m.freeStacks > 0) return null;
    const from = later >= 0 ? later : spare(m);
    if (from === null) return null;
    // What lies in front of the mouth of a cave has the button before the way in. It would shut itself out.
    if (!m.memory.area.cave && [...m.memory.mouths.values()].some((o) => Math.hypot(o.x - me.x, o.y - me.y) < BOT.doorstep)) return null;
    if (box) {
      const go = goNear(m, `box ${box.id}`, middle(box), 2.8, 'takes things to the box');
      if (go) m.stowing = box.id;
      if (go !== false) return go ?? { why: `puts ${me.pack[from]!.item} into the box`, commands: [{ type: 'stash', id: box.id, from }] };
    }
    return makeRoom(m);
  },
};

export const loot: Layer = {
  name: 'loot',
  think(m) {
    const { view: v, memory } = m;
    const t = v.target;
    if (t?.verb === 'pickup' && !t.obstacle && !t.noted && !t.drop.shed && wants(m, t.drop.item)) return m.press(t, `picks up ${t.drop.item}`);
    const p = v.me;
    // The bag of one who died here. What does not go in stays there, and is not worth coming back for, unless it is key gear.
    const room = roomForKey(m);
    if (room) return room;
    if (t?.verb === 'recover' && !t.obstacle && !memory.avoided(`pack ${t.lost.id}`)) {
      if (m.held && !holdsKey(m, t.lost)) memory.avoid(`pack ${t.lost.id}`);
      return m.press(t, 'takes the bag that lies there');
    }
    const bag = v.packs.find((k) => !memory.avoided(`pack ${k.id}`) && !staysThere(p, k) && Math.hypot(k.x - p.x, k.y - p.y) < BOT.bagFrom);
    if (bag) {
      const move = m.legs.toward(`pack ${bag.id}`, bag, 1);
      if (move) return { why: 'goes for the bag that lies there', move };
      memory.avoid(`pack ${bag.id}`);
    }
    const [journal] = v.journals.filter((j) => !memory.avoided(`journal ${j.nth}`) && Math.hypot(j.x - p.x, j.y - p.y) < BOT.bagFrom);
    if (journal) {
      const read = workAt(m, `journal ${journal.nth}`, journal, (o) => o.verb === 'read', 'reads the journal that lies there');
      if (read) return read;
    }
    const near = v.drops
      .filter((d) => !d.shed && !d.wanted && wants(m, d.item) && !memory.avoided(`drop ${d.id}`) && Math.hypot(d.x - p.x, d.y - p.y) < 7)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    if (!near) return null;
    if (m.fetching?.id !== near.id) m.fetching = { id: near.id, since: v.tick };
    const move = v.tick - m.fetching.since > 2 * BOT.fumbles * TICK_RATE ? null : m.legs.toward(`drop ${near.id}`, near, 0);
    if (move) return { why: `goes for ${near.item}`, move };
    memory.avoid(`drop ${near.id}`);
    return null;
  },
};
