/**
 * How far this phone has got with the scene of a game, so that nobody who closes the game in the middle of it sees it from the beginning again. It is no part of the game that is played, so it
 * is not in the save: a game is the same with and without its scenes.
 */
const KEY = 'still-transmitting/scene';
/** The opening has begun here once, so the title offers it again. */
const SEEN = 'still-transmitting/opening';

export interface Reached {
  /** Which game, and which of its survivors. */
  seed: number;
  nth: number;
  scene: string;
  shot: number;
}

/** Whatever lies there may be damaged or from another version. */
export function readReached(seed: number, nth: number): { scene: string; shot: number } | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Reached> | null;
    if (kept?.seed === seed && kept.nth === nth && typeof kept.scene === 'string' && Number.isInteger(kept.shot)) return { scene: kept.scene, shot: kept.shot! };
  } catch {
    // Nothing is kept in this browser, or it cannot be read.
  }
  return null;
}

/** Null when it is over. */
export function keepReached(at: Reached | null): void {
  try {
    if (at) localStorage.setItem(KEY, JSON.stringify(at));
    else localStorage.removeItem(KEY);
  } catch {
    // Then the game starts without the rest of it.
  }
}

export const openingSeen = (): boolean => {
  try {
    return localStorage.getItem(SEEN) !== null;
  } catch {
    return false;
  }
};
export function keepSeen(): void {
  try {
    localStorage.setItem(SEEN, '1');
  } catch {
    // The title does not offer it then.
  }
}

/** Tests that are about play go past every scene. There is no such switch in what players get. */
export const scenesOff = (): boolean => {
  if (!__PREVIEW__) return false;
  try {
    return localStorage.getItem('scenes') === 'off';
  } catch {
    return false;
  }
};
