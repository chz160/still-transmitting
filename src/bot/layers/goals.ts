import { BOT, CAMP, CAVE_AIMS, SEWS } from '../../data/bot.ts';
import { TIME } from '../../data/light.ts';
import { ITEMS, type ItemId } from '../../data/items.ts';
import type { RecipeId } from '../../data/recipes.ts';
import type { CaveId } from '../../data/places.ts';
import { STRUCTURES, type StructureKind } from '../../data/structures.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import { fits, mostDrinks } from '../../sim/pack.ts';
import { missing, repairNeeds } from '../../sim/systems/build.ts';
import { waterIn } from '../../sim/systems/structures.ts';
import type { Structure } from '../../sim/types.ts';
import { campSite, middle, roomy } from '../places.ts';
import { fetchPart, goInto, inherit, keyInHand, setsOut } from './quest.ts';
import { goNear, obtain, workAt, workOn, outdone } from '../work.ts';
import { explore } from './explore.ts';
import { findFood, foodCarried } from './needs.ts';

/**
 * What the bot is working towards, the most important first. The first goal that is not reached yet and that it can do something for is what it
 * does.
 */
export interface Goal {
  name: string;
  /** What to do for it now, or null if it is reached or has to wait. */
  step(m: Mind): Act | null;
}

const own = (item: ItemId, n = 1): Goal => ({ name: item, step: (m) => (outdone(m, item) ? null : obtain(m, item, n, ITEMS[item].name.toLowerCase())) });

/** Something made of hide, once it carries enough of that. There is no use in fetching the rest before. */
const sew = (item: ItemId): Goal => ({
  name: item,
  step(m) {
    if (m.owns(item)) return null;
    const hide = m.recipe(item as RecipeId).needs.find((o) => o.item === 'hide')!;
    return hide.have >= hide.need ? obtain(m, item, 1, ITEMS[item].name.toLowerCase()) : null;
  },
});

/** Lays in supplies up to one number as soon as there are fewer than another. */
function stock(name: ItemId, low: (m: Mind) => number, high: (m: Mind) => number, have: (m: Mind) => number, get: (m: Mind, n: number) => Act | null): Goal {
  return {
    name,
    step(m) {
      if (have(m) < low(m)) m.filling.add(name);
      else if (have(m) >= high(m)) m.filling.delete(name);
      return m.filling.has(name) ? get(m, high(m)) : null;
    },
  };
}

/** Puts up a piece of the camp: chooses the ground, marks it out, brings what it takes. */
function build(kind: StructureKind, from: number, to: number): Goal {
  return {
    name: kind,
    step(m) {
      if (m.piece(kind) || m.memory.avoided(`build ${kind}`)) return null;
      const ghost = m.piece(kind, false);
      if (ghost) return supply(m, ghost);
      const { camp } = m;
      if (!camp) return settleDown(m);
      const go = goNear(m, 'camp', camp, 1.6, `goes to the camp for a ${kind}`);
      if (go) return go;
      const p = m.view.me;
      const spots: { x: number; y: number; d: number }[] = [];
      // Beside an old camp there is not always room where it would like to have it.
      const most = to + (m.memory.avoided(`near ${kind}`) ? BOT.wider : 0);
      for (let y = Math.floor(p.y) - 6; y <= p.y + 6; y++) {
        for (let x = Math.floor(p.x) - 6; x <= p.x + 6; x++) {
          const [w, h] = STRUCTURES[kind].size;
          const d = Math.hypot(x + w / 2 - camp.x, y + h / 2 - camp.y);
          if (d >= from && d <= most && !m.mayPlace(kind, x, y) && roomy(m, kind, x, y)) spots.push({ x, y, d });
        }
      }
      const spot = spots.sort((a, b) => a.d - b.d)[0];
      if (spot) return { why: `marks out a ${kind}`, commands: [{ type: 'place', kind, x: spot.x, y: spot.y, rot: 0 }] };
      if (most === to) {
        m.memory.avoid(`near ${kind}`, BOT.noRoom);
        return { why: `looks for room for a ${kind}` };
      }
      m.say(`finds no room for a ${kind}`);
      if (kind === 'campfire' || kind === 'shelter') {
        // No place to live. It looks for another one.
        const { w } = m.memory.area;
        for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) m.memory.avoid(`camp ${(Math.floor(camp.y) + y) * w + Math.floor(camp.x) + x}`, 1e6);
        if (!m.memory.pieces().length) m.camp = null;
      }
      m.memory.avoid(`build ${kind}`, m.camp ? BOT.noRoom : 30);
      return null;
    },
  };
}

/** Brings what a ghost still needs, or what a damaged piece takes to be whole again, and puts it in. */
function supply(m: Mind, s: Readonly<Structure>, verb: 'build' | 'mend' = 'build'): Act | null {
  for (const { item, n } of (verb === 'build' ? missing : repairNeeds)(s as Structure)) {
    const act = obtain(m, item, Math.min(n, ITEMS[item].stack), verb === 'build' ? s.kind : 'repairs');
    if (act) return act;
    if (!m.have(item)) return null;
  }
  return verb === 'build' ? workOn(m, 'piece', s, (t) => t.verb === 'build', `builds the ${s.kind}`) : workOn(m, 'mend', s, (t) => t.verb === 'repair', `mends the ${s.kind}`);
}

function settleDown(m: Mind): Act | null {
  if (m.view.tick < m.siteAgain) return null;
  m.camp = campSite(m);
  if (m.camp) m.say(`chooses a place for its camp: ${m.camp.x}, ${m.camp.y}`);
  else {
    m.siteAgain = m.view.tick + 150;
    m.lacks ??= 'dirtyWater';
  }
  return null;
}

/** A ring of walls with two gates around the camp, wherever the ground lets one be. */
const walls: Goal = {
  name: 'walls',
  step(m) {
    const { camp, memory } = m;
    if (!camp || !m.piece('shelter')) return null;
    const [cx, cy, r] = [Math.floor(camp.x), Math.floor(camp.y), BOT.ring];
    const { w } = memory.area;
    const pieces = memory.everything();
    const wall = m.style.settles ?? 'wall';
    const open: { x: number; y: number; kind: StructureKind; d: number; ghost?: Readonly<Structure> }[] = [];
    for (let i = -r; i <= r; i++) {
      for (const [x, y] of [[cx + i, cy - r], [cx + i, cy + r], [cx - r, cy + i], [cx + r, cy + i]] as const) {
        const tile = y * w + x;
        if (memory.known[tile] !== 1 || memory.avoided(`wall ${tile}`) || memory.isWater(tile) || memory.area.solid[tile]) continue;
        const there = pieces.find((s) => s.x === x && s.y === y);
        if (there?.done) continue;
        open.push({ x, y, kind: i === 0 ? 'gate' : wall, d: Math.hypot(x + 0.5 - m.view.me.x, y + 0.5 - m.view.me.y) - (i === 0 ? 100 : 0) - (there ? 50 : 0), ...(there && { ghost: there }) });
      }
    }
    const next = open.sort((a, b) => a.d - b.d)[0];
    if (!next) return null;
    const tile = next.y * w + next.x;
    // Of each thing that a wall takes enough for several.
    for (const [item, n] of next.kind === 'gate' ? [] : (Object.entries(STRUCTURES[wall].cost) as [ItemId, number][])) {
      const load = Math.min(24, open.length * n);
      if (!m.have(item)) m.filling.add(item);
      if (!m.filling.has(item)) continue;
      const act = m.have(item) < load ? obtain(m, item, load, 'walls') : null;
      if (act) return act;
      m.filling.delete(item);
    }
    if (next.ghost) return supply(m, next.ghost);
    const at = { x: next.x + 0.5, y: next.y + 0.5 };
    const go = goNear(m, `wall ${tile}`, at, 2.4, `goes to where a ${next.kind} belongs`);
    if (go) return go;
    const why = go === false ? 'far' : m.mayPlace(next.kind, next.x, next.y);
    if (!why) return { why: `marks out a ${next.kind}`, commands: [{ type: 'place', kind: next.kind, x: next.x, y: next.y, rot: 0 }] };
    const node = memory.nodes.get(tile);
    if (why === 'overgrown' && node) {
      const act = workAt(m, `node ${tile}`, node, (t) => 'node' in t && t.node === tile, `clears the ground: ${node.kind}`);
      if (act) return act;
    }
    if (why === 'player') {
      // Into the camp, but not from a corner whose neighbours both stand: nobody gets through between those, so it steps out of the ring instead.
      const [dx, dy] = [Math.sign(cx - next.x), Math.sign(cy - next.y)];
      const stands = (x: number, y: number) => pieces.some((s) => s.x === x && s.y === y && s.done);
      const way = Math.abs(cx - next.x) === r && Math.abs(cy - next.y) === r && stands(next.x + dx, next.y) && stands(next.x, next.y + dy) ? -1 : 1;
      return { why: 'steps aside', move: { x: (way * (camp.x - at.x)) / r, y: (way * (camp.y - at.y)) / r } };
    }
    memory.avoid(`wall ${tile}`, 1e6);
    return { why: `no wall there: ${why}` };
  },
};

/** Empties what has filled up, and mends what was broken, on the way past. */
const upkeep: Goal = {
  name: 'upkeep',
  step(m) {
    const p = m.view.me;
    // It finishes what it has begun, however far the way to the wood is. Otherwise it would turn around as soon as it is not on the way past any more.
    const first = m.tending;
    m.tending = 0;
    for (const s of m.memory.pieces().sort((a, b) => Number(b.id === first) - Number(a.id === first))) {
      const at = middle(s);
      if (!s.done || (s.id !== first && Math.hypot(at.x - p.x, at.y - p.y) > BOT.onTheWay)) continue;
      const ready = (s.kind === 'collector' && waterIn(s as Structure) >= 2 && m.have('cleanWater') < 8 && fits(p, 'cleanWater')) || (s.kind === 'snare' && s.caught && m.have('rawMeat') < 6);
      const act = ready ? workOn(m, 'take', s, (t) => t.verb === 'take', `empties the ${s.kind}`) : null;
      if (act) {
        m.tending = s.id;
        return act;
      }
      // As long as something hangs in it, the button is for that and not for mending. With no room in the bag it would stand there for ever.
      if (s.kind === 'snare' && s.caught) continue;
      if (s.hp >= STRUCTURES[s.kind].hp * (s.id === first ? 1 : BOT.mendBelow)) continue;
      const mend = supply(m, s, 'mend');
      if (mend) {
        m.tending = s.id;
        return mend;
      }
    }
    return null;
  },
};

/** As many as it wants, if it has room for them. */
const drinks = (m: Mind): number => Math.min(m.style.water, mostDrinks(m.view.me));
const water = stock('cleanWater', (m) => (m.style.boils ? 2 : 0), drinks, (m) => m.have('cleanWater'), (m, n) => (m.piece('campfire') ? obtain(m, 'cleanWater', n, 'supplies') : null));
/** Fuel for the night, before it is time to go home. */
const nightWood: Goal = {
  name: 'nightWood',
  step(m) {
    const left = TIME.duskStarts - m.view.time;
    return m.style.homeEarly !== null && left > 0 && left < BOT.evening && m.piece('campfire') ? obtain(m, 'wood', BOT.nightWood, 'for the night') : null;
  },
};
const pondWater = stock('dirtyWater', (m) => (m.style.boils ? 0 : 1), drinks, (m) => m.have('dirtyWater'), (m, n) => obtain(m, 'dirtyWater', n, 'supplies'));
const food = stock('berries', (m) => m.style.food / 2, (m) => m.style.food, foodCarried, (m) => findFood(m, 'supplies'));
const meat: Goal = { name: 'cookedMeat', step: (m) => (m.have('rawMeat') && m.piece('campfire') ? obtain(m, 'cookedMeat', m.have('cookedMeat') + 1, 'supper') : null) };
const bandages = stock('bandage', (m) => m.style.bandages, (m) => m.style.bandages, (m) => m.have('bandage'), (m, n) => obtain(m, 'bandage', n, 'supplies'));

const camp = (kind: StructureKind): Goal => {
  const { from, to } = CAMP.find((c) => c.kind === kind)!;
  return build(kind, from, to);
};

/** What lies in a cave, for whoever has settled in. It goes to one as soon as it has what opens it. */
const cave = (id: CaveId): Goal => ({
  name: id,
  step(m) {
    const { view: v, memory, style } = m;
    const { gear } = CAVE_AIMS[id];
    const first = style.settles ? walls.step(m) : null;
    if (first) return first;
    if (style.cavesFrom === null || v.day < style.cavesFrom || memory.avoided(id) || !setsOut(m)) return null;
    // Where there is nothing to fetch it goes for the sake of the last room, and to see everything if it is not going to decide anything.
    if (gear.length ? gear.every((item) => m.owns(item) || m.had.has(item)) : m.end ? m.decided : m.through.has(id) && m.won) return null;
    const key = keyInHand(m, id);
    if (key !== null) return key || null;
    return (gear.length ? null : fetchPart(m)) ?? goInto(m, id);
  },
});

export const GOALS: readonly Goal[] = [
  own('stoneAxe'), camp('campfire'), camp('shelter'), upkeep, nightWood, water, pondWater, meat, food, own('spear'), bandages,
  camp('collector'), own('torch'), camp('workbench'), own('stonePick'), camp('storage'), camp('snare'), camp('dryingRack'), camp('standingTorch'), camp('spikeTrap'),
  own('poultice'), own('decoy'), ...SEWS.map(sew), { name: 'inherit', step: inherit }, cave('tidewell'), walls, cave('rootcellar'), cave('sump'), cave('choir'),
];

export const goals: Layer = {
  name: 'goals',
  think(m) {
    for (const g of GOALS) {
      m.lacks = null;
      const act = g.step(m);
      if (act) return act;
      // The first three are what the first night depends on. For anything else it does not leave the rest undone.
      if (m.lacks && GOALS.indexOf(g) < 3) {
        const look = explore(m, `looks for ${m.lacks} (${g.name})`);
        if (look) return look;
      }
    }
    return null;
  },
};
