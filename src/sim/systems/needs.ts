import type { LightKind } from '../../data/light.ts';
import { DRAIN, HEALING, LASTS, NEEDS, SHIVER, WARMTH, WEAK, type Need, type Region } from '../../data/needs.ts';
import { SLEEP } from '../../data/sleep.ts';
import { DT, PLAYER } from '../../data/tuning.ts';
import { has } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { Cause, Player } from '../types.ts';
import { G, isWater, regionAt } from '../world/area.ts';
import { burningTorch } from './light.ts';
import { darkness, dayNumber } from './time.ts';
import { rainedOn, raining, underRoof } from './weather.ts';
import { heaterOf } from './sump.ts';
import { groundNow } from './water.ts';

/** In the order that the HUD shows them. */
export const NEED_IDS: readonly Need[] = ['thirst', 'warmth', 'hunger'];

/** 0 is fine, 1 weakens the player and 2 costs health. */
export type NeedLevel = 0 | 1 | 2;

const levelOf = (value: number): NeedLevel => (value <= 0 ? 2 : value < NEEDS.weakBelow ? 1 : 0);
export const needLevel = (p: Player, need: Need): NeedLevel => levelOf(p.needs[need]);
const low = (p: Player, need: Need) => p.needs[need] < NEEDS.weakBelow;

export const staminaCap = (p: Player): number => (low(p, 'hunger') ? WEAK.staminaCap : PLAYER.maxStamina);
/** Parts of the usual rate, speed and time. */
export const staminaRegen = (p: Player): number => (low(p, 'thirst') ? WEAK.regen : 1);
export const pace = (p: Player): number => (low(p, 'warmth') ? WEAK.pace : 1);
export const swingTime = (p: Player): number => (low(p, 'warmth') ? WEAK.swing : 1);

/** Everything around the player that makes them warmer or colder. */
export interface Surroundings {
  /** 0 by day to 1 at night. */
  dark: number;
  region: Region;
  /** Under the ground, where neither the hour nor the region matters. */
  cave?: boolean;
  /** Standing in water. */
  wet: boolean;
  /** In the black water of the Sump, up to the chest. */
  chill?: boolean;
  rain: boolean;
  /** On the first day, with no fire built yet. */
  first?: boolean;
  /** Under a roof. */
  covered: boolean;
  coat: boolean;
  /** Burning in the hand. */
  torch: boolean;
  /** Fires in the area, with their distance in metres. */
  heat: readonly { kind: LightKind; dist: number }[];
}

/** What a fire gives to somebody so far from it. */
function warms({ kind, dist }: Surroundings['heat'][number]): number {
  const h = WARMTH.heat[kind];
  return h && dist <= h.within ? h.warmth : 0;
}

/** Whether they stand near enough to a fire to be warmed by it. The picture asks with every frame, so nothing is made for the garbage collector here. */
export function byFire(sim: Sim): boolean {
  const { lamps, state: { player: p } } = sim;
  const heater = heaterOf(sim);
  if (heater && (heater.x - p.x) ** 2 + (heater.y - p.y) ** 2 <= WARMTH.heat.heater!.within ** 2) return true;
  for (const l of lamps) {
    const heat = WARMTH.heat[l.kind];
    if (heat && l.area === p.area && (l.x - p.x) ** 2 + (l.y - p.y) ** 2 <= heat.within ** 2) return true;
  }
  return false;
}

/** Whether it is the rain that takes their warmth now. Beside a fire it does not get the better of them. */
export const chilled = (sim: Sim): boolean => rainedOn(sim) && !byFire(sim);

/** Both answers. The figure, the drops, the bar and the sign beside the hour all show them, so `Game.frame` finds them once for all of these. */
export interface Comfort {
  byFire: boolean;
  chilled: boolean;
}
export function comfort(sim: Sim, into: Comfort): Comfort {
  into.byFire = byFire(sim);
  into.chilled = !into.byFire && rainedOn(sim);
  return into;
}

const heatAround = (sim: Sim): Surroundings['heat'] => {
  const p = sim.state.player;
  const heater = heaterOf(sim);
  return [...sim.lamps.filter((l) => l.area === p.area), ...(heater ? [heater] : [])].map((l) => ({ kind: l.kind, dist: Math.hypot(l.x - p.x, l.y - p.y) }));
};

/** The warmth that the player would settle at if nothing changed, 0 to 100. */
export function warmthTarget(s: Surroundings): number {
  let t = s.cave ? WARMTH.cave : WARMTH.day + (WARMTH.night - WARMTH.day) * s.dark + WARMTH.region[s.region];
  if (s.rain && !s.covered && !s.coat) t = inRain(t, s);
  if (s.wet) t += WARMTH.wading;
  if (s.torch) t += WARMTH.torch;
  if (s.coat) t += WARMTH.coat;
  // Only the warmest counts: a ring of fires is not a furnace.
  t += Math.max(0, ...s.heat.map(warms));
  if (s.chill) t += WARMTH.chill;
  return Math.max(0, Math.min(NEEDS.full, t));
}

/** What the rain leaves of a warmth. */
function inRain(t: number, { dark, first }: Surroundings): number {
  const { day, night, least } = WARMTH.rain;
  const takes = first ? WARMTH.firstRain : day;
  // Whoever is colder than that without it does not get warmer by it.
  return Math.max(t + takes + (night - takes) * dark, Math.min(t, least * (1 - dark)));
}

/** Nobody has built a fire on this island yet, and it is still the day of the landing. */
const isFirst = (sim: Sim): boolean => dayNumber(sim) === 1 && !sim.state.structures.some((s) => s.kind === 'campfire' && s.done);

/** 0 to 1: how much they shiver. */
export const shivering = (p: Player): number => Math.max(0, Math.min(1, (SHIVER.from - p.needs.warmth) / (SHIVER.from - SHIVER.most)));

export function surroundings(sim: Sim): Surroundings {
  const p = sim.state.player;
  const ground = groundNow(sim, sim.area, p.x, p.y);
  const rain = raining(sim);
  return {
    dark: darkness(sim),
    wet: isWater(ground),
    ...(ground === G.chill && { chill: true }),
    coat: has(p.pack, 'hideCoat'),
    torch: burningTorch(p) !== null,
    heat: heatAround(sim),
    region: regionAt(sim.area, p.x, p.y),
    ...(sim.area.cave && { cave: true }),
    covered: underRoof(sim),
    rain,
    ...(rain && isFirst(sim) && { first: true }),
  };
}

/** Runs the needs down, and lets them hurt or the player heal. */
export function stepNeeds(sim: Sim): void {
  // Something else was the end of them a moment ago, and that is what they died of.
  if (sim.state.player.defeated) return;
  passNeeds(sim, DT);
}

/**
 * The same for any stretch of time in which nothing around the player changes. Someone asleep needs less, holds no torch, and does not die: whatever
 * takes too much of their health wakes them. Returns the need that hurts most now, if one does.
 */
export function passNeeds(sim: Sim, seconds: number, asleep = false): Need | null {
  const p = sim.state.player;
  const n = p.needs;
  const less = asleep ? SLEEP.needs : 1;
  n.hunger = Math.max(0, n.hunger - (NEEDS.full / LASTS.hunger) * less * seconds);
  n.thirst = Math.max(0, n.thirst - (NEEDS.full / LASTS.thirst) * less * seconds);
  const around = surroundings(sim);
  const target = warmthTarget(asleep ? { ...around, torch: false } : around);
  n.warmth = n.warmth < target ? Math.min(target, n.warmth + WARMTH.warming * seconds) : Math.max(target, n.warmth - (around.chill ? WARMTH.chilling : WARMTH.cooling) * less * seconds);
  for (const need of NEED_IDS) warn(sim, p, need);

  const empty = NEED_IDS.filter((need) => n[need] <= 0);
  if (!empty.length) {
    if (asleep) p.sinceHurt += seconds;
    if (n.hunger > HEALING.above && n.thirst > HEALING.above && p.sinceHurt >= HEALING.after) p.hp = Math.min(PLAYER.maxHealth, p.hp + HEALING.rate * seconds);
    return null;
  }
  const worst = empty.reduce((a, b) => (DRAIN[b] > DRAIN[a] ? b : a));
  const freezing = around.chill && n.warmth <= 0 ? WARMTH.freezing : 0;
  const left = p.hp - (empty.reduce((sum, need) => sum + DRAIN[need], 0) + freezing) * seconds;
  p.hp = asleep ? Math.max(left, Math.min(p.hp, 1) / 2) : left;
  p.sinceHurt = 0;
  if (p.hp <= 0) defeat(sim, worst);
  return worst;
}

/** Says so once when a need gets worse, and not again while it only hovers around the same point. */
function warn(sim: Sim, p: Player, need: Need): void {
  const now = levelOf(p.needs[need]);
  if (now > p.warned[need]) sim.emit({ type: 'need', need, level: now as 1 | 2 });
  p.warned[need] = Math.max(now, Math.min(p.warned[need], levelOf(p.needs[need] - NEEDS.rearm))) as NeedLevel;
}

/** Whoever has not been taken yet will wake up again (`capture.ts`). For the others it is over. */
export function defeat(sim: Sim, cause: Cause): void {
  const p = sim.state.player;
  p.hp = 0;
  p.defeated = true;
  p.cause = cause;
  // Counts the seconds of the fall from here on: see `stepFallen`.
  p.sinceHurt = 0;
  sim.emit({ type: 'defeat' });
}
