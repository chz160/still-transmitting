/**
 * Loaded before `scripts/bot.ts` by its test, which gives it `--patience 2`. In the processes that play, seed 2 dies in the middle of a game and seed 3
 * never ends, as an error in the runtime or an endless loop would have it.
 */
const PATIENCE = 2000;

if (process.env.BOT_CHILD) {
  process.on('message', ({ seed }) => {
    if (seed === 2) process.exit(7);
    if (seed === 3) process.kill(process.ppid, 'SIGUSR2');
    while (seed === 3);
  });
} else {
  // The patience only begins to run out when seed 3 hangs. The other games take as long as the machine needs for them, and that must not look the same.
  const { setTimeout: set, clearTimeout: clear } = globalThis;
  const held = new Map();
  globalThis.setTimeout = (f, ms, ...rest) => {
    if (ms !== PATIENCE) return set(f, ms, ...rest);
    // The bot waits for its processes in the meantime, so nothing else has to keep it open.
    const timer = set(() => {}, 2 ** 31 - 1);
    held.set(timer, f);
    return timer;
  };
  globalThis.clearTimeout = (timer) => {
    held.delete(timer);
    clear(timer);
  };
  process.on('SIGUSR2', () => {
    for (const [timer, f] of held) set(() => held.has(timer) && (globalThis.clearTimeout(timer), f()), PATIENCE);
  });
}
