import { DAY_SIGHT } from '../../data/light.ts';
import { ROOF } from '../../data/structures.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import { FOG, RAIN, SPELL, type Weather } from '../../data/weather.ts';
import { has } from '../pack.ts';
import { Rng } from '../rng.ts';
import type { Sim } from '../sim.ts';
import type { Point } from '../path.ts';
import type { AreaId, Sky } from '../types.ts';
import { regionAt } from '../world/area.ts';
import { getArea } from '../world/world.ts';
import { fillCollectors, shelterNear } from './structures.ts';

/**
 * The weather is one for the whole island, and there is none under ground. It comes in spells. The next one is decided `SPELL.warns` before it begins, by dice
 * of its own, so that nothing else in a game changes with the weather. Everything goes by the clock, so it is right after time was skipped.
 */

const underSky = (area: AreaId): boolean => !getArea(area).cave;

const ticks = (seconds: number) => Math.round(seconds * TICK_RATE);

/** The dice of one spell. */
const diceOf = (seed: number, turn: number) => Rng.seeded(seed ^ Math.imul(turn + 1, 0x85ebca6b));

function kindOf(sim: Sim, turn: number): Weather {
  const { area, state: { player: p, seed } } = sim;
  const fog = SPELL.chance.fog * (area.id === 'island' ? SPELL.foggier[regionAt(area, p.x, p.y)] ?? 1 : 1);
  const roll = diceOf(seed, turn).next();
  if (roll < fog) return 'fog';
  const { rain, clear } = SPELL.chance;
  return (roll - fog) / (1 - fog) < rain / (rain + clear) ? 'rain' : 'clear';
}

function lengthOf(seed: number, turn: number): number {
  const dice = diceOf(seed, turn);
  dice.next();
  return ticks(dice.range(SPELL.lasts[0], SPELL.lasts[1]));
}

/** The sky of a new game. It is clear at first. If it does not `change`, it stays as it is until something sets it. */
export const firstSky = (seed: number, change: boolean): Sky => ({ now: 'clear', since: 0, until: change ? lengthOf(seed, 0) : null, next: null, turn: 0 });

/** Moves the weather on to the present tick, over as many spells as have passed. Comes before everything that asks for it. */
export function stepWeather(sim: Sim): void {
  const { tick, seed, weather: w } = sim.state;
  while (w.until !== null) {
    if (!w.next && tick >= w.until - ticks(SPELL.warns)) w.next = kindOf(sim, w.turn + 1);
    if (tick < w.until) break;
    // Up to here it was the old weather.
    fillCollectors(sim, w.until);
    // The same again goes on without a break.
    if (w.next !== w.now) w.since = w.until;
    w.now = w.next!;
    w.next = null;
    w.turn++;
    w.until += lengthOf(seed, w.turn);
  }
  sim.clearFor = clearFor(sim);
}

/** What the sky does over the player, or over another area. */
export const skyOver = (sim: Sim, area: AreaId = sim.state.player.area): Weather => (underSky(area) ? sim.state.weather.now : 'clear');

export const raining = (sim: Sim, area?: AreaId): boolean => skyOver(sim, area) === 'rain';

export const underRoof = (sim: Sim): boolean => shelterNear(sim, ROOF) !== null;

/** Whether the rain falls on the player. */
export const inTheRain = (sim: Sim): boolean => raining(sim) && !underRoof(sim);

/** Whether it also makes them cold. A coat keeps it off. */
export const rainedOn = (sim: Sim): boolean => inTheRain(sim) && !has(sim.state.player.pack, 'hideCoat');

/** The part of a noise that is left of it: how far it carries, and how much attention it draws. */
export const carries = (sim: Sim): number => (raining(sim) ? 1 - RAIN.hides : 1);

/** What will be there in a moment, if it is something else than now, and how far it has come, from 0 to 1. */
export function comingUp(sim: Sim): { what: Weather; near: number } | null {
  const { tick, player, weather: { now, next, until } } = sim.state;
  if (!next || next === now || until === null || !underSky(player.area)) return null;
  return { what: next, near: Math.max(0, Math.min(1, 1 - (until - tick) / ticks(SPELL.warns))) };
}

/** How much of it is there: it grows from 0 to 1, and fades again before something else comes. */
export function strength(sim: Sim, area?: AreaId): number {
  const { tick, weather: { now, since, until, next } } = sim.state;
  if (skyOver(sim, area) === 'clear') return 0;
  const goes = until !== null && next !== null && next !== now ? (until - tick) / ticks(SPELL.swells) : 1;
  return Math.max(0, Math.min(1, (tick - since) / ticks(SPELL.swells), goes));
}

/** How far one sees by day, or toward a light at night. For the player's eyes and for everybody else's. */
export const clearFor = (sim: Sim): number => (skyOver(sim) === 'fog' ? DAY_SIGHT + (FOG.sight - DAY_SIGHT) * strength(sim) : DAY_SIGHT);

/**
 * Whether the fog hides where something happens: it is too far off to be seen, and so it has no mark and is heard dull, from no side (`DULLED` in `data/sounds.ts`). The one answer for sounds, marks
 * and the ears of the bot. It closes in and opens again with the sight. What is heard and marked through it all the same is `THROUGH_FOG` in `data/cues.ts`.
 */
export const lostInFog = (sim: Sim, at: Point): boolean => {
  const p = sim.state.player;
  return sim.clearFor < DAY_SIGHT && Math.hypot(at.x - p.x, at.y - p.y) >= sim.clearFor;
};

/** The part of the player's steps that is left for animals which only run from them. */
export const stepsCarry = (sim: Sim): number => (skyOver(sim) === 'fog' ? 1 - FOG.dulls * strength(sim) : carries(sim));

/** Whether a torch cannot be lit: the rain has only just put it out, and nothing has dried since. */
export const tooWet = (sim: Sim): boolean => sim.state.player.soaked >= RAIN.douses;

/** For tests and preview builds: this weather from now on, for ever or until something else comes. `soon` only announces it. */
export function setWeather(sim: Sim, now: Weather, soon = false): void {
  const { tick, weather: w } = sim.state;
  if (soon) Object.assign(w, { next: now, until: tick + ticks(SPELL.warns) });
  else Object.assign(w, { now, since: tick - ticks(SPELL.swells), until: null, next: null });
  sim.clearFor = clearFor(sim);
}
