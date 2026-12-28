import type { KeptType } from './enemies.ts';

/** Sleeping, GAME_DESIGN section 2. */

/** How interested the Kept are, GAME_DESIGN section 5. */
export type Stage = 'watch' | 'scout' | 'probe' | 'raid';

export const SLEEP = {
  /** Nobody lies down with one of them this near, in metres. */
  enemyWithin: 14,
  /** Seconds that lying down takes, and how long the thumb may still be on the stick. After that, walking breaks it off. */
  lieDown: 1.2,
  settle: 0.5,
  /** Part of the usual rate at which needs fall. */
  needs: 0.6,
  /** A need that has taken this much health wakes the sleeper, or half of what there was, if that is less. Nobody dies in their sleep. */
  pain: 20,
  /** What is left of the chance of being attacked if the shelter is walled in. */
  enclosed: 0.5,
  /** When they come: a part of what is left of the night. */
  when: [0.25, 0.75] as const,
};

/** The chance that somebody comes in the night, and who. */
export const NIGHT_ATTACK: Record<Stage, { chance: number; who: readonly KeptType[] }> = {
  watch: { chance: 0, who: ['watcher'] },
  scout: { chance: 0.1, who: ['watcher'] },
  probe: { chance: 0.35, who: ['watcher', 'watcher'] },
  raid: { chance: 0.7, who: ['breaker', 'watcher', 'watcher'] },
};
