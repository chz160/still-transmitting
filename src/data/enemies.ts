export type KeptType = 'watcher' | 'caller' | 'breaker' | 'hollow' | 'warden';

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
}

export const KEPT: Record<KeptType, KeptDef> = {
  watcher: { name: 'Watcher', hp: 45, damage: 9, speed: 5.0, radius: 0.32, reach: 1.45, windup: 0.55, leap: 1.1, recover: 0.95, knock: 0.7, evade: 0.85 },
  caller: { name: 'Caller', hp: 35, damage: 6, speed: 4.4, radius: 0.32, reach: 1.35, windup: 0.55, leap: 0.8, recover: 1, knock: 0.8, evade: 0.5 },
  breaker: { name: 'Breaker', hp: 130, damage: 22, speed: 3.2, radius: 0.48, reach: 1.9, windup: 0.85, leap: 0.5, recover: 1.3, knock: 0.2, evade: 0 },
  hollow: { name: 'Hollow', hp: 55, damage: 14, speed: 4.8, radius: 0.34, reach: 1.4, windup: 0.5, leap: 1.2, recover: 0.9, knock: 0.6, evade: 0.2 },
  warden: { name: 'The Warden', hp: 420, damage: 24, speed: 3.8, radius: 0.8, reach: 2.6, windup: 0.8, leap: 1, recover: 1.2, knock: 0, evade: 0 },
};
