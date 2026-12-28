/**
 * Loaded before `scripts/bot.ts` by its test. In the processes that play, seed 2 dies in the middle of a game and seed 3 never ends, as an error
 * in the runtime or an endless loop would have it.
 */
if (process.env.BOT_CHILD) {
  process.on('message', ({ seed }) => {
    if (seed === 2) process.exit(7);
    while (seed === 3);
  });
}
