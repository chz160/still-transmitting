/** Numbers a designer would tune. Times are seconds, distances metres (1 tile = 1 m). */

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;

export const PLAYER = {
  radius: 0.3,
  quietSpeed: 2.2,
  walkSpeed: 4.2,
  runSpeed: 5.6,
  /** Joystick tilt below this is a quiet walk. */
  quietTilt: 0.55,
  /** Joystick tilt at or above this is a run. */
  runTilt: 0.97,
  /** How fast velocity follows the stick, per second. High is snappy. */
  accel: 16,
  wadeFactor: 0.6,
  noise: { still: 0, quiet: 1, walk: 4, run: 8 },
  maxHealth: 100,
  maxStamina: 100,
};

export const STAMINA = { chop: 5, attack: 8, dodge: 18, run: 3.5, regen: 16, regenDelay: 0.6, tiredSwing: 1.4 };

export const DODGE = { distance: 3, time: 0.28, invulnerable: 0.24, cooldown: 0.7 };

export const HARVEST = {
  /** Fraction of the swing at which the hit lands. */
  hitAt: 0.42,
  gatherTime: 0.35,
  openTime: 0.7,
  /** Edge-to-edge reach for gathering. */
  reach: 1.15,
};

export const PICKUP = { autoRadius: 0.95, buttonRadius: 1.9, delay: 0.35 };

export const COMBAT = {
  hitAt: 0.35,
  /** Total width of a melee arc in radians. */
  arc: 2.1,
  /** Auto-aim looks for a threat this far beyond weapon reach, and steps toward it. */
  aimSlack: 1.1,
  lunge: 0.5,
  playerKnock: 0.55,
  /** Grace after being hit, so that two enemies cannot land a hit together. */
  hurtGrace: 0.45,
  arrowSpeed: 18,
};

export const KEPT_AI = {
  watchMin: 11,
  watchMax: 16,
  retreatAt: 8,
  leaveAfterChase: 6,
  circleMin: 4,
  circleMax: 6,
  maxAttackers: 2,
  feintChance: 0.35,
  feintStop: 2.5,
  woundedBelow: 0.3,
  sightRange: 18,
  /** Watchers get bolder the longer they are left alone. */
  boldAfter: [14, 26] as const,
};
