import { STYLES } from '../../src/data/bot.ts';

/** Loaded before `scripts/bot.ts` by its test: a careful bot that never eats or drinks, so no game of it is ever good enough, whatever the balance is. */
Object.assign(STYLES.careful, { eatBelow: 0, drinkBelow: 0 });
