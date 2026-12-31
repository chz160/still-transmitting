import type { AnimalKind } from '../../src/data/animals.ts';
import type { KeptType } from '../../src/data/enemies.ts';
import { ITEMS, type ItemId } from '../../src/data/items.ts';
import { SITES } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { NODES, type NodeKind } from '../../src/data/nodes.ts';
import { RECIPES } from '../../src/data/recipes.ts';
import { STRUCTURES } from '../../src/data/structures.ts';
import { HARVEST, PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add, count } from '../../src/sim/pack.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { populate } from '../../src/sim/systems/animals.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { idleInput, type Input } from '../../src/sim/types.ts';
import { standAt, tryRaise } from './build.ts';
import { bout, fighter } from './fighter.ts';
import { Hunter, matador } from './hunter.ts';
import { evening } from './night.ts';

/** Weapons and bases on the scales, for docs/BALANCE.md: the same fights and the same raids with each of them. `scripts/scales.ts` prints them as tables. */

export type Hand = ItemId | null;
/** Everybody from bare hands to what lies in the caves. */
export const HANDS: readonly Hand[] = [null, 'club', 'stoneAxe', 'spear', 'bow', 'machete', 'steelPick'];
export const ARROWS = 20;

/** Two kinds of people: one who notices most blows in time, and one who is slow and misses a good third. */
export const SKILL = { steady: { react: 0.3, slips: 0.1 }, clumsy: { react: 0.42, slips: 0.35 } } as const;
export type Skill = keyof typeof SKILL;

/** The one who fights with whatever is in the hand. With a bow they shoot at whom they see, as long as no blow is on its way to them. */
export function armed(seed: number, skill: Skill): (sim: Sim) => Partial<Input> {
  const melee = fighter(seed, SKILL[skill]);
  return (sim) => {
    const p = sim.state.player;
    const input = melee(sim);
    if (p.weapon !== 'bow' || input.dodge || !count(p.pack, 'arrow')) return input;
    const near = sim.state.kept.filter((k) => k.mode !== 'down' && Math.hypot(k.x - p.x, k.y - p.y) < ITEMS.bow.tool!.reach && sees(sim, k));
    return near.length ? { ...input, action: true } : input;
  };
}

export interface Weighed {
  won: number;
  seconds: number;
  lost: number;
  arrows: number;
}

/** The same groups by day in the open, on so many seeds. All but the first number are means. */
export function duel(who: KeptType[], weapon: Hand, skill: Skill, seeds: number): Weighed {
  const out: Weighed = { won: 0, seconds: 0, lost: 0, arrows: 0 };
  for (let seed = 1; seed <= seeds; seed++) {
    const plays = armed(seed, skill);
    let given = false;
    const b = bout(seed, who, (sim) => {
      if (!given && weapon === 'bow') add(sim.state.player.pack, 14, 'arrow', ARROWS);
      given = true;
      return plays(sim);
    }, { weapon, raid: who.includes('breaker') });
    out.won += Number(b.won);
    out.seconds += b.seconds / seeds;
    out.lost += b.lost / seeds;
    // Those that lie there to be picked up again are not taken off.
    if (weapon === 'bow') out.arrows += (ARROWS - count(b.sim.state.player.pack, 'arrow')) / seeds;
  }
  return out;
}

/** What somebody has around their fire, on the same shelf of the island: which walls, and how many rows of spikes before each gate. */
export const LAYOUTS = {
  camp: { name: 'no walls', ring: null, rows: 0 },
  wood: { name: 'wood', ring: 'wall', rows: 0 },
  stone: { name: 'stone', ring: 'stoneWall', rows: 0 },
  row: { name: 'wood, one row of spikes', ring: 'wall', rows: 1 },
  spikes: { name: 'wood, two rows', ring: 'wall', rows: 2 },
  stoneSpikes: { name: 'stone, two rows', ring: 'stoneWall', rows: 2 },
  onlySpikes: { name: 'no walls, two rows', ring: null, rows: 2 },
  fires: { name: 'wood, three fires', ring: 'wall', rows: 0, fires: 3 },
} as const satisfies Record<string, { name: string; ring: 'wall' | 'stoneWall' | null; rows: number; fires?: number }>;
export type LayoutId = keyof typeof LAYOUTS;

export interface Siege {
  /** Blows and pieces that it took, and the seconds from their coming until it was over. */
  health: number;
  pieces: number;
  seconds: number;
  /** Times that a trap went off. */
  sprung: number;
  /** Whether they got the player, and whether they lost their nerve. */
  fell: boolean;
  beaten: boolean;
}

/** How far out from a gate each row is, and how far to either side it goes: where they come through, and beside it. */
const ROWS = [1.6, 2.7];
const BESIDE = [-2, -1, 0, 1, 2];

function base(layout: LayoutId, seed: number, day: number, value: number): Sim {
  const { ring, rows, ...more } = LAYOUTS[layout];
  const fires = 'fires' in more ? more.fires : 0;
  const sim = evening('raid', { site: 1, seed, value, day, fires });
  const s = sim.state;
  if (!fires) for (const o of s.structures) if (o.kind === 'campfire') o.burns = 1e9;
  const walls = s.structures.filter((o) => o.kind === 'wall');
  const gates = s.structures.filter((o) => o.kind === 'gate');
  if (ring !== 'wall') s.structures = s.structures.filter((o) => !walls.includes(o) && (ring || !gates.includes(o)));
  sim.base.refresh();
  if (ring === 'stoneWall') for (const { x, y } of walls) tryRaise(sim, 'stoneWall', x, y);
  const { x: mx, y: my } = SITES[1]!;
  for (const g of gates) {
    const d = Math.hypot(g.x - mx, g.y - my);
    const [ux, uy] = [(g.x - mx) / d, (g.y - my) / d];
    for (const k of BESIDE) for (const out of ROWS.slice(0, rows)) tryRaise(sim, 'spikeTrap', Math.round(g.x + ux * out - uy * k), Math.round(g.y + uy * out + ux * k));
  }
  sim.base.refresh();
  return sim;
}

/** Materials in the walls, gates and spikes of a base, with the rope in its fibre. */
export function price(layout: LayoutId): { wood: number; stone: number; fibre: number; pieces: number } {
  const out = { wood: 0, stone: 0, fibre: 0, pieces: 0 };
  for (const { kind } of base(layout, 1, 4, 85).state.structures) {
    if (!['wall', 'stoneWall', 'gate', 'spikeTrap'].includes(kind)) continue;
    const { wood = 0, stone = 0, rope = 0 } = STRUCTURES[kind].cost;
    out.wood += wood;
    out.stone += stone;
    out.fibre += rope * RECIPES.rope.needs.fibre!;
    out.pieces++;
  }
  return out;
}

/** One raid that is forced on somebody at home. With `weapon` null and no `skill` they only sit there. */
export function besiege(layout: LayoutId, seed: number, { weapon = 'spear' as Hand, skill = 'steady' as Skill | null, day = 4, value = 85 } = {}): Siege {
  const sim = base(layout, seed, day, value);
  const p = sim.state.player;
  p.pack = weapon ? [{ item: weapon, n: 1 }] : [];
  if (weapon === 'bow') add(p.pack, 14, 'arrow', ARROWS);
  add(p.pack, 14, 'lantern', 1);
  p.weapon = weapon;
  const plays = skill && armed(seed, skill);
  const out: Siege = { health: 0, pieces: 0, seconds: 0, sprung: 0, fell: false, beaten: false };
  let came = -1;
  for (let i = 0; i < (TIME.day - TIME.duskStarts) * TICK_RATE; i++) {
    Object.assign(p.needs, { hunger: 100, thirst: 100, warmth: 100 });
    const hp = p.hp;
    sim.step({ ...idleInput(), ...(plays && plays(sim)) });
    out.health += Math.max(0, hp - p.hp);
    for (const e of sim.events) {
      if (e.type === 'raid') came = sim.state.tick;
      if (e.type === 'pieceGone' && e.broken) out.pieces++;
      if (e.type === 'sprung') out.sprung++;
      if (e.type === 'keptBreak') out.beaten = true;
    }
    const { raid } = sim.state.attention;
    out.seconds = came < 0 ? 0 : (sim.state.tick - came) / TICK_RATE;
    if (p.defeated) out.fell = true;
    if (p.defeated || (came > 0 && (!raid || raid.over))) break;
  }
  return out;
}

/** Seconds that a hunt takes from 22 m off, with a means over those that came to something, how many did, and the health that it cost. */
export function chase(kind: AnimalKind, weapon: ItemId, seeds: number): { got: number; seconds: number; lost: number } {
  const out = { got: 0, seconds: 0, lost: 0 };
  for (let seed = 1; seed <= seeds; seed++) {
    const sim = newGame({ seed, area: 'island', peaceful: true });
    populate(sim);
    const p = sim.state.player;
    const an = sim.state.animals.find((o) => o.kind === kind)!;
    const way = sim.paths.find(sim.area, an, sim.area.spawn, { limit: 1e6 })!;
    standAt(sim, way[22]!.x, way[22]!.y);
    p.weapon = weapon;
    p.pack.push({ item: weapon, n: 1 }, { item: 'arrow', n: 10 });
    const h = new Hunter(sim, kind, seed);
    // Whoever knows what a boar does gets out of its way first and hits then.
    const dodges = matador(seed);
    let got = false;
    for (let i = 0; i < 240 * TICK_RATE && !got && !p.defeated; i++) {
      const hp = p.hp;
      const beast = kind === 'boar' ? sim.state.animals.find((o) => o.kind === 'boar' && o.angry > 0 && Math.hypot(o.x - p.x, o.y - p.y) < 10) : undefined;
      if (beast) {
        sim.step({ ...idleInput(), ...dodges(sim) });
        h.seconds += 1 / TICK_RATE;
      } else h.step();
      out.lost += Math.max(0, hp - p.hp) / seeds;
      got = sim.events.some((e) => e.type === 'animalHit' && e.dead && e.kind === kind);
    }
    if (got) {
      out.got++;
      out.seconds += h.seconds;
    }
  }
  out.seconds /= out.got || 1;
  return out;
}

/** Seconds from one plant of a kind to the next and for picking it: the middle of all of them on the island. */
export function round(kind: NodeKind): number {
  const { area } = newGame({ seed: 1, area: 'island' });
  const all = area.nodes.filter((n) => n.kind === kind);
  const gaps = all.map((n) => Math.min(...all.filter((o) => o !== n).map((o) => Math.hypot(o.x - n.x, o.y - n.y)))).sort((a, b) => a - b);
  const { harvest } = NODES[kind];
  return gaps[Math.floor(gaps.length / 2)]! / PLAYER.walkSpeed + (harvest === 'open' ? HARVEST.openTime : HARVEST.gatherTime);
}
