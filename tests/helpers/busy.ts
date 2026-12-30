/** In ms on the clock on the wall: only for whoever waits for something that never comes. Work is measured with what is below, or a busy machine would pass for a slow game. */
export const WAITS = 600_000;

/**
 * What some work costs, in ms of processor time of this process. Time in which other programs have the processor does not count, so a busy machine
 * changes next to nothing, while work that takes longer by itself costs more on any machine. The game's own work never waits for anything, so on an
 * idle machine this is the time that passes. Each test file has a process of its own (Vitest's `forks`), so none counts what another one does.
 */
export function busyMs(work: () => void): number {
  const before = process.cpuUsage();
  work();
  const { user, system } = process.cpuUsage(before);
  return (user + system) / 1000;
}

/** Keeps the processor busy for so many ms, however long other programs hold it up. */
export function toil(ms: number): void {
  const now = () => process.cpuUsage().user + process.cpuUsage().system;
  const from = now();
  while (now() - from < ms * 1000);
}
