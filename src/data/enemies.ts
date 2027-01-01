export type KeptType = 'watcher' | 'caller' | 'breaker' | 'hollow' | 'warden' | 'steward';

export interface KeptDef {
  name: string;
  hp: number;
  damage: number;
  /** Top speed in m/s. They use less of it unless charging or fleeing. */
  speed: number;
  radius: number;
  /** Distance from which a strike lands. */
  reach: number;
  /** Seconds between raising the arm and the hit. Never below 0.45. */
  windup: number;
  /** Metres it lunges at the end of the wind-up. Makes stepping straight back a poor answer. */
  leap: number;
  /** Seconds after a strike that missed when it cannot act. This is the player's opening. */
  recover: number;
  /** Knockback taken per hit in metres. */
  knock: number;
  /** Chance that it hops back from a swing that it sees coming. */
  evade: number;
  /** The group loses its nerve when this one goes down. */
  leads?: true;
  /** Stays out of the fight, and calls for others this many times. */
  calls?: number;
  /** Goes for structures when there are any. */
  wrecks?: true;
  /** Walks through hits. Only one that lands while it is open stops it. */
  steady?: true;
  /** Sees nothing and has no group. It goes by what it hears. */
  blind?: true;
  /** A second kind of blow, with a wind-up of its own. */
  sweep?: Sweep;
}

/**
 * A blow all round, at the height of the hips. While it winds up, the Kept strides along with the player's feet, so stepping aside or back is no
 * answer. A dodge is: the Kept loses them then, and stays where it is.
 */
export interface Sweep {
  /** Part of its blows that are one. */
  chance: number;
  /** Seconds until it lands. Never below 0.45. */
  windup: number;
  /** How fast it goes along, in m/s. */
  stride: number;
  /** As near as it comes, from middle to middle: farther than for its other blow, or it would stand in front of the player with its whole back. */
  apart: number;
  /** How far it reaches, on every side. Less than a dodge carries, or an early one would be punished. */
  reach: number;
  /** Seconds that it is open afterwards. */
  recover: number;
  /** Never against somebody who could not dodge it: with less stamina than this, or with this many seconds to go until the next dodge. */
  stamina: number;
  ready: number;
}

export const KEPT: Record<KeptType, KeptDef> = {
  watcher: { name: 'Watcher', hp: 45, damage: 9, speed: 5.0, radius: 0.32, reach: 1.45, windup: 0.55, leap: 1.1, recover: 0.95, knock: 0.7, evade: 0.85 },
  caller: { name: 'Caller', hp: 35, damage: 6, speed: 4.4, radius: 0.32, reach: 1.35, windup: 0.55, leap: 0.8, recover: 1, knock: 0.8, evade: 0.5, leads: true, calls: 2 },
  breaker: { name: 'Breaker', hp: 130, damage: 22, speed: 3.2, radius: 0.48, reach: 1.9, windup: 0.85, leap: 0.5, recover: 1.3, knock: 0.2, evade: 0, leads: true, wrecks: true, steady: true,
    sweep: { chance: 0.45, windup: 0.95, stride: 5, apart: 1.35, reach: 2.2, recover: 1.6, stamina: 10, ready: 0.3 } },
  hollow: { name: 'Hollow', hp: 55, damage: 14, speed: 4.8, radius: 0.34, reach: 1.4, windup: 0.5, leap: 1.2, recover: 0.9, knock: 0.6, evade: 0.2, blind: true },
  /** He does nobody any harm and comes to none (`systems/supper.ts`), so his numbers are only how wide he is and how he walks. */
  steward: { name: 'Hugh Lomax', hp: 1, damage: 0, speed: 2.3, radius: 0.36, reach: 0, windup: 1, leap: 0, recover: 1, knock: 0, evade: 0, steady: true },
  warden: { name: 'The Warden', hp: 420, damage: 24, speed: 3.8, radius: 0.8, reach: 2.6, windup: 0.8, leap: 1, recover: 1.2, knock: 0, evade: 0 },
};

/**
 * Who comes to the test island and when, in seconds of the day, so that every type can be met in the open. One Watcher is always about.
 * On the real island attention decides: see `data/attention.ts`.
 */
export const VISITS: readonly { at: number; types: readonly KeptType[] }[] = [
  { at: 200, types: ['caller'] },
  { at: 300, types: ['breaker', 'watcher'] },
  { at: 365, types: ['hollow'] },
  { at: 420, types: ['caller', 'breaker', 'watcher'] },
];
/** Seconds without a Watcher before another one comes. */
export const VISIT_LULL = 10;
/** With this many about, those who came before leave when the next ones come. All of them leave at this time of the day. */
export const VISIT_CROWD = 3;
export const VISITORS_LEAVE = 10;
