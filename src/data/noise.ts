/** How far things can be heard, as a radius in metres. Steps and dodges are in `PLAYER.noise`, because they go with the speeds. */
export const NOISE = {
  swing: 3,
  chop: 12,
  mine: 14,
  treeFall: 24,
  rockBreak: 18,
  /** A machete in growth, and rubble that gives way under the steel pick like any rock. */
  cut: 10,
  /** Dry roots under a foot that does not go softly. The whole cellar hears it. */
  crack: 13,
  rummage: 3,
  /** Somebody who has breathed in spores. More than a step, less than a run. */
  cough: 6,
  /** Rotten planks give way with a groan. Low, or a captive would wake the guards before they could do anything about them. */
  force: 3.5,
  shoot: 4,
  /** A blow that lands, on either side. */
  fight: 10,
  /** A trap that goes off under someone. */
  trap: 10,
  /** Hammering, and taking something down. */
  build: 8,
  /** A blow against something built, and what it sounds like when that breaks. */
  wreck: 14,
  collapse: 20,
  /** A decoy, for as long as it runs. */
  rattle: 14,
  /** A bell that nobody sits down to. */
  bell: 14,
  /** A relay of the beacon that starts up. In the dark it brings the Warden from anywhere in the room. */
  relay: 24,
} as const;

export type NoiseKind = keyof typeof NOISE | 'step';
