import type { KeptType } from './enemies.ts';

/** What becomes of a base when its owner has died, GAME_DESIGN section 7. Distances are metres, times seconds. */
export const RUIN = {
  /** The chance of each piece that it is gone. */
  falls: 0.45,
  /** The part of its health that the rest has left. */
  health: [0.2, 0.6] as const,
  /** The part of the stacks that is left in a box that still stands. */
  stacks: 0.5,
  /** The part of the ruins that somebody lives in, and who that is. Each of these is as likely as the others. */
  lived: 0.4,
  dwellers: [['watcher'], ['watcher', 'watcher'], ['caller', 'watcher', 'watcher']] as readonly (readonly KeptType[])[],
  /** So many stand at the same time. The oldest one more fades to a grave marker. */
  most: 5,

  /** Two things that somebody can take up or read are at least this far apart. */
  apart: 1.4,
  /** Whoever comes this near to the outermost piece has come to it. */
  about: 5,
  /** They are there when the player is still this far away, so nobody sees them come. They stand this far from the middle at most. */
  comes: [19, 36] as const,
  posts: 6,
  /** One of them is on the radio every so often while the player is this near and nobody has noticed them, so that nobody stumbles into them. */
  talks: 7,
  heard: 18,
  /** Nothing is built this near to a journal, a grave marker or the remains of somebody, and no tree grows there. */
  keepFree: 0.9,
} as const;
