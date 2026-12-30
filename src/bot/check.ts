import { ANIMALS } from '../data/animals.ts';
import { KEPT } from '../data/enemies.ts';
import { ITEMS } from '../data/items.ts';
import { RUIN } from '../data/ruins.ts';
import { PLAYER } from '../data/tuning.ts';
import { blockedTile, obstacleDepth } from '../sim/move.ts';
import { packSize } from '../sim/pack.ts';
import { cloneState, hashState, openSave, seal } from '../sim/save.ts';
import { Sim } from '../sim/sim.ts';
import { REQUIRED, whereabouts } from '../sim/systems/required.ts';
import type { Body, Input } from '../sim/types.ts';

/** A thing that it takes to finish of which there is not exactly one. Of a game that was played from its start, to which nobody has given anything. */
export function notOne(sim: Sim): string | null {
  for (const item of REQUIRED) {
    const { length } = whereabouts(sim, item);
    if (length !== 1) return `the ${item} is in ${length} places`;
  }
  return null;
}

/** What must be true of the game at every moment, whoever plays it and however badly. */

/** Everything in a value that is not a proper number, by its path. */
export function badNumbers(value: unknown, path = 'state'): string[] {
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [`${path} is ${value}`];
  if (typeof value !== 'object' || value === null) return value === undefined ? [`${path} is undefined`] : [];
  return Object.entries(value).flatMap(([key, v]) => badNumbers(v, `${path}.${key}`));
}

/** One that lies on the ground is dragged along flat, between trunks that a standing one would not fit through. */
const FLAT = 0.1;
/** How deep in a trunk or rock somebody may be, in metres. One that grows back eases them out. */
const TOUCH = 0.05;

/** The first thing that is wrong, or null. `thorough` looks at every number in the state, which takes a moment. */
export function wrongWith(sim: Sim, thorough = false): string | null {
  const { player: p, kept, animals, structures, drops, packs, caves } = sim.state;
  const [bad] = badNumbers(thorough ? sim.state : { player: p, kept, animals });
  if (bad) return bad;
  if (p.hp < 0 || p.hp > PLAYER.maxHealth || Object.values(p.needs).some((n) => n < 0 || n > 100)) return `health ${p.hp}, needs ${JSON.stringify(p.needs)}`;
  const most = packSize(p);
  if (p.pack.length > most) return `${p.pack.length} stacks in a bag for ${most}`;
  for (const [where, stacks] of [['bag', p.pack], ['box', structures.flatMap((s) => s.box ?? [])], ['drop', drops], ['lost pack', packs.flatMap((k) => k.pack)]] as const) {
    const odd = stacks.find((s) => !Number.isInteger(s.n) || s.n < 1 || (where !== 'drop' && s.n > ITEMS[s.item].stack));
    if (odd) return `${odd.n} ${odd.item} in one stack (${where})`;
  }
  if (packs.some((k) => !k.pack.length)) return 'a lost pack with nothing in it';
  // GAME_DESIGN section 7, rule 8. What the way out depends on is always somewhere that one can get to.
  const everywhere = [...p.pack, ...drops, ...structures.flatMap((s) => s.box ?? []), ...packs.flatMap((k) => k.pack)];
  const lost = Object.values(caves).flatMap((c) => c.laid).find((item) => ITEMS[item].required && !everywhere.some((s) => s.item === item));
  if (lost) return `the ${lost} is nowhere any more`;
  const ruins = sim.state.fallen.filter((f) => f.left === 'ruin').map((f) => f.nth);
  if (ruins.length > RUIN.most) return `${ruins.length} ruins`;
  const stray = structures.find((s) => s.ruin !== undefined && !ruins.includes(s.ruin));
  if (stray) return `a ${stray.kind} of a ruin that is not there`;
  const area = sim.area;
  const bodies: [string, Body, number, 'player' | 'kept'][] = [
    ['the player', p, PLAYER.radius, 'player'],
    ...kept.map((k): [string, Body, number, 'kept'] => [`a ${k.type}`, k, k.mode === 'down' ? FLAT : KEPT[k.type].radius, 'kept']),
    ...animals.map((an): [string, Body, number, 'kept'] => [`a ${an.kind}`, an, ANIMALS[an.kind].radius, 'kept']),
  ];
  for (const [name, b, r, who] of bodies) {
    if (b.area !== p.area) continue;
    const at = `${b.x.toFixed(2)}, ${b.y.toFixed(2)}`;
    if (blockedTile(sim, area, Math.floor(b.x), Math.floor(b.y), who)) return `${name} is inside a wall or in deep water at ${at}`;
    if (obstacleDepth(sim, area, b.x, b.y, r, who) > TOUCH) return `${name} is inside a tree or rock at ${at}`;
  }
  return null;
}

/**
 * Saves the game, opens the copy, and plays both with the same inputs for a while. They have to come out the same, to the last digit.
 */
export class Twin {
  private sim: Sim;
  private left: number;
  readonly from: number;

  constructor(sim: Sim, ticks: number) {
    const opened = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'bot', 'bot'))), 'bot');
    if (!('state' in opened)) throw new Error(`the save of tick ${sim.state.tick} is ${opened.problem}`);
    this.sim = new Sim(opened.state);
    this.left = ticks;
    this.from = sim.state.tick;
  }

  /** Call after each tick of the game with the input that it had. Returns what is wrong, true when it is over and all is well, or false. */
  follow(sim: Sim, input: Input): string | boolean {
    this.sim.step(input);
    if (--this.left > 0) return false;
    if (hashState(this.sim.state) === hashState(sim.state)) return true;
    const [a, b] = [cloneState(sim.state), cloneState(this.sim.state)] as unknown as Record<string, unknown>[];
    const differs = Object.keys(a!).filter((k) => JSON.stringify(a![k]) !== JSON.stringify(b![k]));
    return `a game that was saved and loaded at tick ${this.from} differs by tick ${sim.state.tick}: ${differs.join(', ')}`;
  }
}
