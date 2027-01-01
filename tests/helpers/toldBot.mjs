/** Loaded before `scripts/bot.ts` by its test: each process that plays says which game it was told to play and to which end, and ends. */
if (process.env.BOT_CHILD) {
  process.on('message', ({ seed, end }) => {
    console.log(`told ${seed} ${end ?? 'none'}`);
    process.exit(0);
  });
}
