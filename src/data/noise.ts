/** How far things can be heard, as a radius in metres. Steps and dodges are in `PLAYER.noise`, because they go with the speeds. */
export const NOISE = {
  swing: 3,
  chop: 12,
  mine: 14,
  treeFall: 24,
  rockBreak: 18,
  rummage: 3,
  shoot: 4,
  /** A blow that lands, on either side. */
  fight: 10,
} as const;

export type NoiseKind = keyof typeof NOISE | 'step';
