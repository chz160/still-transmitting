import { Bot } from '../../src/bot/bot.ts';
import { explore } from '../../src/bot/layers/explore.ts';
import type { Act, Layer, Mind } from '../../src/bot/mind.ts';
import { workAt } from '../../src/bot/work.ts';
import { BOT, JUNK } from '../../src/data/bot.ts';
import type { ItemId } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import type { Region } from '../../src/data/needs.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { PLACES, type CaveId } from '../../src/data/places.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { endingOf, type Ending } from '../../src/sim/systems/survivors.ts';
import { regionAt } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { untilCell } from './captive.ts';
import { CAVE_IDS, flood } from './reach.ts';
import { die, next, put } from './ruins.ts';

/** Places in the bag that it keeps free for what it has come for. */
const ROOM = 6;

/** What the one who comes next has been told. */
export interface Told {
  /** Where the bag of the last one lies, as the page about their death says. */
  bags: Ending['bags'];
  /** The caves on the map page, which everybody finds there who comes after somebody who has found them. */
  mouths: { id: CaveId; x: number; y: number }[];
}
export const toldBy = (sim: Sim, ending: Ending): Told => ({
  bags: ending.bags,
  mouths: sim.area.places.flatMap(({ id, mouth }) => (mouth && sim.state.known.found.includes(id) ? [{ id: id as CaveId, x: mouth.x, y: mouth.y }] : [])),
});

export interface Fetched {
  /** Seconds until they stood in the cave that they wanted to get into, or -1. */
  seconds: number;
  /** The caves that they went into on the way. */
  through: string[];
  log: string[];
}

/**
 * Somebody who has never played before comes ashore with what the sea leaves them, and plays with nothing but the thumbs of the bot and its eyes: no tile of the map is known to them, only what the
 * game tells. They look for the thing in the region or the cave that the page about the death has named, or in the Tidewell if it names none, and then go into the next cave with it.
 */
export function heir(sim: Sim, told: Told, needs: ItemId, to: CaveId, { seed = 1, days = 3 } = {}): Fetched {
  const log: string[] = [];
  const bot = new Bot({ seed, log: (line) => void log.push(line) });
  const goTo = (m: Mind, id: CaveId): Act | null => {
    const known = m.memory.mouths.get(id);
    if (known) {
      const act = workAt(m, `mouth ${id}`, known, (t) => (t.verb === 'enter' && t.place === id) || t.verb === 'cut' || t.verb === 'break', `goes into the ${id}`);
      return act && m.view.target?.verb === 'enter' ? { ...act, action: (act.action ?? false) && !m.held } : act;
    }
    const pin = told.mouths.find((o) => o.id === id);
    if (pin) return explore(m, `goes to where the map shows the ${id}`, (x, y) => 2 * Math.hypot(x - pin.x, y - pin.y));
    return explore(m, `looks for the ${id}`, (x, y) => (regionAt(m.memory.area, x, y) === PLACES[id].region ? 0 : 80));
  };
  const quest: Layer = {
    name: 'quest',
    think(m) {
      if (m.memory.area.cave) return null;
      if (m.have(needs)) return goTo(m, to);
      // A bag full of leaves has no room for what is in the other one. A person would throw them out there, and this one does it before.
      const junk = m.freeStacks < ROOM ? m.view.me.pack.find((o) => JUNK.includes(o.item)) : undefined;
      if (junk) return { why: `throws away ${junk.item}`, commands: [{ type: 'drop', item: junk.item, count: junk.n }] };
      const at = told.bags[0] ?? 'tidewell';
      // Under the ground it turns back as soon as it gets dark outside, so it does not go there in the evening.
      if (at in PLACES) return m.view.time > BOT.setsOut ? null : goTo(m, at as CaveId);
      return explore(m, `looks for the bag ${at}`, (x, y) => (regionAt(m.memory.area, x, y) === (at as Region) ? 0 : 80));
    },
  };
  // It does not settle down. The rest of what it does is to stay alive.
  (bot.layers as Layer[]).splice(bot.layers.findIndex((l) => l.name === 'goals'), 1, quest);
  const p = sim.state.player;
  const from = sim.state.tick;
  const through: string[] = [];
  while (sim.state.tick - from < days * TIME.day * TICK_RATE && !p.defeated) {
    sim.step(bot.think(sim));
    if (p.area !== through.at(-1) && sim.area.cave) through.push(p.area);
    if (p.area === to && p.pack.some((o) => o.item === needs)) return { seconds: (sim.state.tick - from) / TICK_RATE, through, log };
  }
  return { seconds: -1, through, log };
}

/** A game in which somebody has been in all the caves up to this one, has opened the ways there, and has all that lay in them. Or everything, without one. */
export function found(seed: number, upTo?: CaveId): Sim {
  const sim = newGame({ seed, area: 'island', peaceful: true });
  const s = sim.state;
  const been = upTo ? CAVE_IDS.slice(0, CAVE_IDS.indexOf(upTo) + 1) : CAVE_IDS;
  s.caves = Object.fromEntries(been.map((id) => [id, { rooms: 1, laid: getArea(id).cave!.gear.map((g) => g.item) }]));
  s.known.found.push(...CAVE_IDS.slice(0, been.length + 1));
  const island = getArea('island');
  for (const id of been) {
    const n = island.nodes.find((o) => o.tile === island.places.find((p) => p.id === id)!.shut);
    if (n?.name && n.kind !== 'spores') sim.nodeChange('island', n.tile).cleared = n.name;
  }
  s.player.pack = been.flatMap((id) => getArea(id).cave!.gear.map((g) => ({ item: g.item, n: 1 })));
  return sim;
}

/** What opens each cave but the first, and the one before it, in which that lies from the beginning. */
export const STEPS: readonly { been: CaveId; needs: ItemId; to: CaveId }[] = [
  { been: 'tidewell', needs: 'machete', to: 'rootcellar' }, { been: 'rootcellar', needs: 'steelPick', to: 'sump' }, { been: 'sump', needs: 'filterMask', to: 'choir' },
];

/** One death anywhere, drawn from a seed, and what the next one makes of it. For long runs outside of the tests. */
export function legacy(seed: number): Fetched & { story: string } {
  const rng = Rng.seeded(seed ^ 0x2f3d);
  const { been, needs, to } = STEPS[seed % STEPS.length]!;
  const sim = found(seed, been);
  const p = sim.state.player;
  // Half of them on the island, the others in one of the caves that they had come to.
  const area = rng.chance(0.5) ? 'island' : rng.pick(CAVE_IDS.slice(0, CAVE_IDS.indexOf(been) + 1));
  const a = getArea(area);
  const t = rng.pick([...flood(sim, a, area === 'island' ? p : a.spawn, new Set(p.pack.map((o) => o.item)))]);
  put(sim, area, { x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 });
  const taken = rng.chance(0.3);
  if (taken) {
    defeat(sim, 'kept');
    untilCell(sim);
  }
  die(sim);
  const ending = endingOf(sim);
  next(sim);
  const story = `${needs} for the ${to}, ${taken ? 'left in the pile by somebody who was taken' : 'died'} in the ${area} at ${t % a.w}, ${Math.floor(t / a.w)}, told ${ending.bags.join()}`;
  return { ...heir(sim, toldBy(sim, ending), needs, to, { seed, days: 6 }), story };
}
