import { NEEDS, WARMTH } from '../data/needs.ts';
import { FIRST_LOOK, FIRST_NAMES, LAST_NAMES, LOOKS, NEVER_TWICE, type Look } from '../data/survivors.ts';
import { PLAYER } from '../data/tuning.ts';
import { Rng } from './rng.ts';
import type { AreaId, Deeds, Player } from './types.ts';

/** Who the player is: a name, a look, and everything that begins anew with another survivor. */

/** Dice of their own, by the game and by which survivor it is, so that who comes does not depend on what has happened, and the other way round. */
const dice = (seed: number, nth: number): Rng => Rng.seeded(seed ^ Math.imul(nth, 0x9e3779b1) ^ 0x51ab);

/** Neither name has been heard before, as far as anybody remembers. */
export function nameFor(seed: number, nth: number, before: readonly { name: string }[]): string {
  const rng = dice(seed, nth);
  const taken = new Set(before.flatMap((o) => o.name.split(' ')));
  const pick = (list: readonly string[]) => rng.pick(list.filter((n) => !taken.has(n)));
  return `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
}

/** Drawn from parts. `last` is the look of the one before, whom nobody may take them for. */
export function lookFor(seed: number, nth: number, last: Look): Look {
  const rng = dice(seed, nth);
  // Not the numbers that the name was drawn with.
  rng.next();
  rng.next();
  const draw = <K extends keyof Look>(part: K): Look[K] => {
    const all = LOOKS[part] as readonly string[] as readonly Look[K][];
    return rng.pick((NEVER_TWICE as readonly (keyof Look)[]).includes(part) ? all.filter((o) => o !== last[part]) : all);
  };
  return { skin: draw('skin'), hair: draw('hair'), cut: draw('cut'), build: draw('build'), clothes: draw('clothes'), orange: draw('orange'), own: draw('own') };
}

export const noDeeds = (since: number): Deeds => ({ since, beaten: 0, hunted: 0, built: 0, nights: 0, regions: [], caves: [], read: [], opened: [], taken: null, out: false, first: { built: null, beaten: null }, raids: 0, raided: false, mended: 0, ruins: [] });

/**
 * Somebody who has just come ashore, well and with nothing. The whole of `Player` is written out here, so whatever is added to it begins anew with every survivor. What is to outlast
 * them belongs into another part of the state.
 */
export function freshPlayer(who: { name: string; look: Look; nth: number }, area: AreaId, at: { x: number; y: number }, tick: number): Player {
  return {
    id: 1, area, x: at.x, y: at.y, prevX: at.x, prevY: at.y, facing: -Math.PI / 2, vx: 0, vy: 0,
    name: who.name, look: who.look, nth: who.nth, ashore: { tick, x: at.x, y: at.y }, deeds: noDeeds(tick),
    hp: PLAYER.maxHealth, stamina: PLAYER.maxStamina, rest: 9,
    needs: { thirst: NEEDS.full, warmth: WARMTH.day, hunger: NEEDS.full }, warned: { thirst: 0, warmth: 0, hunger: 0 },
    act: null, aim: null, striking: false, pressed: null, dodge: null, dodgeCd: 0, grace: 0,
    sinceHurt: 99, soaked: 0, noise: 0, pack: [], weapon: null, quick: null, wants: null, defeated: false, cause: null, captured: false, held: false, waking: null, lost: null,
  };
}

/** The first of a game. */
export const firstPlayer = (seed: number, area: AreaId, at: { x: number; y: number }): Player => freshPlayer({ name: nameFor(seed, 1, []), look: { ...FIRST_LOOK }, nth: 1 }, area, at, 0);
