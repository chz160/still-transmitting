/** Vale's beacon, the light that a player steers by at night. */
export const BEACON = {
  /** Seconds from one flash to the next, and how long each lasts. Slow, like a real mast: nothing on the screen may flicker. */
  every: 3,
  flash: 1.1,
  /** How brightly it burns for those who want less flashing: all the time, and not as bright as a flash. */
  steady: 0.55,
  color: 0xff3b30,
  /** From how far its glow still shows at the edge of the screen, in metres, and from how near its lamps are in the picture themselves. */
  reach: 190,
  inView: 9,
  /** How much of the glow is seen in daylight, where the beacon can be heard. */
  byDay: 0.6,
};
