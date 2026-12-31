/**
 * Preview builds only: `?scene=raid`, `?scene=forest` and `?scene=warden` open a game that stands ready in one of the three scenes that cost a phone the most, and `?scene` lists them (#41, `src/trial`).
 *
 * Whoever opens one has a game of their own on this phone. So such a page gets a storage that is empty, belongs to it alone and is gone with it, in the place of everything that the browser keeps
 * for this address. Nothing that saves, backs up or remembers has to know, and nothing can be forgotten here. `start.ts` and `main.ts` import this before anything else, because the settings are read at once.
 */
export const TRIALS = ['raid', 'forest', 'warden'] as const;
export type TrialName = (typeof TRIALS)[number];

/** Which one this page was asked for. Null in every ordinary game, and always in what players get. */
export const TRIAL: TrialName | 'list' | null = __PREVIEW__ ? asked() : null;

function asked(): TrialName | 'list' | null {
  // Not in a test that reads the words of a page without one.
  const scene = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('scene');
  return scene === null ? null : (TRIALS.find((t) => t === scene) ?? 'list');
}

/** What the page is to find there: neither story nor explanations, which would stand still in the middle of the minute. */
const THERE = { scenes: 'off', tips: 'off' };

/** As much of `Storage` as the game asks for. */
class Forgetful {
  private kept = new Map<string, string>(Object.entries(THERE));
  get length(): number {
    return this.kept.size;
  }
  key(n: number): string | null {
    return [...this.kept.keys()][n] ?? null;
  }
  getItem(key: string): string | null {
    return this.kept.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.kept.set(key, `${value}`);
  }
  removeItem(key: string): void {
    this.kept.delete(key);
  }
  clear(): void {
    this.kept.clear();
  }
}

function standApart(): void {
  const own = { localStorage: new Forgetful(), sessionStorage: new Forgetful(), indexedDB: undefined, caches: undefined };
  for (const [name, value] of Object.entries(own)) Object.defineProperty(window, name, { value, configurable: true });
  // A browser that says yes and does nothing would hand out the real ones.
  for (const [name, value] of Object.entries(own)) if ((window as unknown as Record<string, unknown>)[name] !== value) throw new Error(`${name} is still that of the game`);
}

if (__PREVIEW__ && TRIAL) {
  try {
    standApart();
  } catch (e) {
    document.body.textContent = 'This browser cannot keep the scenes apart from your game, so they do not open here. Your game is as it was.';
    // Ends this script, and with it whatever would have opened the storage.
    throw e;
  }
}
