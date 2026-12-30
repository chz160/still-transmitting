/**
 * What this phone has already said about something in a game, by its seed: what is explained once is not explained again after a reload, nor from an older save of the same game. It
 * is no part of the game that is played, so it is not in the save. A new game says it all again, because somebody else may be playing.
 */
const KEY = 'still-transmitting/told';

/** Whatever lies there may be damaged or from another version. */
export function readTold(seed: number): string[] {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { seed?: unknown; said?: unknown } | null;
    if (kept?.seed === seed && Array.isArray(kept.said)) return kept.said.filter((w) => typeof w === 'string');
  } catch {
    // Nothing is kept in this browser, or it cannot be read.
  }
  return [];
}

/** Adds to what has been said in this game. Whatever else was said stays, because more than one thing speaks. */
export function keepTold(seed: number, said: readonly string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ seed, said: [...new Set([...readTold(seed), ...said])] }));
  } catch {
    // It lasts until the page is closed.
  }
}
