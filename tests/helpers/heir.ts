import { Bot } from '../../src/bot/bot.ts';
import { explore } from '../../src/bot/layers/explore.ts';
import type { Act, Layer, Mind } from '../../src/bot/mind.ts';
import { middle } from '../../src/bot/places.ts';
import { goNear, obtain, workAt } from '../../src/bot/work.ts';
import { BOT, JUNK } from '../../src/data/bot.ts';
import { SITES } from '../../src/data/island.ts';
import type { ItemId } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import type { Region } from '../../src/data/needs.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { PLACES, type CaveId } from '../../src/data/places.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { whereabouts } from '../../src/sim/systems/required.ts';
import { goalOf } from '../../src/sim/systems/signal.ts';
import { endingOf, type Ending } from '../../src/sim/systems/survivors.ts';
import { regionAt } from '../../src/sim/world/area.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { clear } from './build.ts';
import { untilCell } from './captive.ts';
import { CAVE_IDS, flood } from './reach.ts';
import { camp, die, next, plant, put } from './ruins.ts';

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

/** Degrees off the last bearings that weigh as much as a step of the way there, and how many of them it goes by. */
const TURNS = 5;
const BEARINGS = 3;
/** Degrees to one side of the last one to which it still goes. */
const ASIDE = 75;
/** Seconds after which it tries again to get to what it has seen. */
const AGAIN = 10;

/**
 * Somebody who has never played before comes ashore with what the sea leaves them, and plays with nothing but the thumbs of the bot and its eyes: no tile of the map is known to them, only what the
 * game tells. That is the page about the death, the map, the goal in the journal and the signal, of which only the direction can be made out. They look for the thing there, and then go into the
 * next cave with it. `deaf` is for somebody who never hears the signal.
 */
export function heir(sim: Sim, told: Told, needs: ItemId, to: CaveId, { seed = 1, days = 3, deaf = false } = {}): Fetched {
  const log: string[] = [];
  const bot = new Bot({ seed, log: (line) => void log.push(line) });
  /** From where the signal was heard, and which way it was. */
  const heard: { x: number; y: number; way: number }[] = [];
  /** It has seen the thing lie there. */
  let lies: { x: number; y: number } | null = null;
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
  const around = (m: Mind, at: { x: number; y: number }) => explore(m, 'looks for a way to it', (x, y) => 4 * Math.hypot(x - at.x, y - at.y));
  /** Takes it from the ground or out of a box, once it is in sight. It looks into every box of a ruin that it comes past. */
  const take = (m: Mind): Act | null => {
    const drop = m.view.drops.find((d) => d.item === needs);
    if (drop) lies = { x: drop.x, y: drop.y };
    // There may be no way to it that it knows yet. Then it looks for one around there, and tries again after a while.
    if (lies) return workAt(m, `the ${needs}, ${Math.floor(m.view.seconds / AGAIN)}`, lies, (t) => t.verb === 'pickup' && t.drop.item === needs, `picks up the ${needs}`) ?? around(m, lies);
    const looked = m.memory.boxes();
    const box = looked.find((s) => s.box!.some((o) => o.item === needs));
    if (box) return obtain(m, needs, 1, 'what the signal leads to') ?? around(m, middle(box));
    const shut = m.memory.everything().find((s) => s.box && !looked.includes(s));
    return shut ? goNear(m, `look ${shut.id}`, middle(shut), 1.5, 'looks into the box of a ruin') || around(m, middle(shut)) : null;
  };
  /** Degrees between the way to a place and that in which the signal was heard. */
  const off = (h: { x: number; y: number; way: number }, x: number, y: number) => {
    const d = Math.atan2(y - h.y, x - h.x) - h.way;
    return (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180) / Math.PI;
  };
  /** Off to where the directions of the last signals cross. It never goes back from where the last of them was, so one that leads astray leads it astray, and does not just make it search the island. */
  const follow = (m: Mind): Act => explore(m, 'follows the signal', (x, y) => (off(heard.at(-1)!, x, y) > ASIDE ? Infinity : heard.reduce((sum, h) => sum + off(h, x, y) / TURNS, 0)))
    ?? { why: 'waits for the next signal', rest: true };
  const quest: Layer = {
    name: 'quest',
    think(m) {
      if (m.memory.area.cave) return null;
      if (m.have(needs)) return goTo(m, to);
      // A bag full of leaves has no room for what is in the other one. A person would throw them out there, and this one does it before.
      const junk = m.freeStacks < ROOM ? m.view.me.pack.find((o) => JUNK.includes(o.item)) : undefined;
      if (junk) return { why: `throws away ${junk.item}`, commands: [{ type: 'drop', item: junk.item, count: junk.n }] };
      const act = take(m);
      if (act) return act;
      const [at] = told.bags;
      const goal = goalOf(sim);
      const cave = CAVE_IDS.find((id) => id === at) ?? CAVE_IDS.find((id) => goal.includes(PLACES[id].name.replace(/^The /, 'the ')));
      // Under the ground it turns back as soon as it gets dark outside, so it does not go there in the evening.
      if (cave) return m.view.time > BOT.setsOut ? null : goTo(m, cave);
      if (heard.length) return follow(m);
      if (at) return explore(m, `looks for the bag ${at}`, (x, y) => (regionAt(m.memory.area, x, y) === (at as Region) ? 0 : 80));
      // Whoever has been told nothing goes nowhere until they are. So if the game leaves them without a word, they never find it.
      return { why: 'waits for the radio', rest: true };
    },
  };
  // It does not settle down. The rest of what it does is to stay alive.
  (bot.layers as Layer[]).splice(bot.layers.findIndex((l) => l.name === 'goals'), 1, quest);
  const p = sim.state.player;
  const from = sim.state.tick;
  const through: string[] = [];
  while (sim.state.tick - from < days * TIME.day * TICK_RATE && !p.defeated) {
    sim.step(bot.think(sim));
    for (const e of sim.events) {
      if (e.type !== 'signal' || deaf || sim.area.cave) continue;
      log.push(`hears it at ${sim.seconds.toFixed(0)} s, from ${p.x.toFixed(0)}, ${p.y.toFixed(0)}, towards ${e.x.toFixed(0)}, ${e.y.toFixed(0)}`);
      heard.push({ x: p.x, y: p.y, way: Math.atan2(e.y - p.y, e.x - p.x) });
      heard.splice(0, heard.length - BEARINGS);
      // It turns to where that was, whatever it was about to look at.
      bot.mind.outing = null;
    }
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

/** Puts all that they carry into a box at home, which will be a ruin when they have died. */
export function store(sim: Sim, { x, y }: { x: number; y: number }): void {
  clear(sim, x, y, 7);
  put(sim, 'island', { x: x + 0.5, y: y + 6.5 });
  camp(sim, x, y);
  plant(sim, 'storage', x, y, { box: sim.state.player.pack });
  sim.state.player.pack = [];
  sim.base.refresh();
}

/** One death anywhere, drawn from a seed, and what the next one makes of it. For long runs outside of the tests. */
export function legacy(seed: number): Fetched & { story: string } {
  const rng = Rng.seeded(seed ^ 0x2f3d);
  const { been, needs, to } = STEPS[seed % STEPS.length]!;
  const sim = found(seed, been);
  const p = sim.state.player;
  // Half of them have left everything at home. The box stands or falls, by the dice of the ruin.
  const stored = rng.chance(0.5);
  const keys = new Set(p.pack.map((o) => o.item));
  if (stored) store(sim, rng.pick(SITES));
  // Half of them on the island, the others in one of the caves that they had come to.
  const area = rng.chance(0.5) ? 'island' : rng.pick(CAVE_IDS.slice(0, CAVE_IDS.indexOf(been) + 1));
  const a = getArea(area);
  const t = rng.pick([...flood(sim, a, area === 'island' ? p : a.spawn, keys)]);
  put(sim, area, { x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 });
  const taken = rng.chance(0.3);
  if (taken) {
    defeat(sim, 'kept');
    untilCell(sim);
  }
  die(sim);
  const ending = endingOf(sim);
  next(sim);
  const [lies] = whereabouts(sim, needs);
  const story = `${needs} for the ${to}, ${stored ? `at home (now ${lies!.in} at ${lies!.x.toFixed(0)}, ${lies!.y.toFixed(0)})` : 'in the bag'}, ${taken ? 'left in the pile by somebody who was taken' : 'died'} in the ${area} at ${t % a.w}, ${Math.floor(t / a.w)}, told ${ending.bags.join() || 'nothing'}`;
  return { ...heir(sim, toldBy(sim, ending), needs, to, { seed, days: 6 }), story };
}
