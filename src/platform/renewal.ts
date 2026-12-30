/** What to do about a new version of the game. Only facts and an answer: who asks the browser, and who reloads, is elsewhere (`offline.ts`, `ui/updates.ts`). */

export interface Facts {
  /** The script of the running version, which stands for it. */
  own: string;
  /** That of the version that the next start gets, or null if nothing new is on the phone. */
  next: string | null;
  /** "Update now" was pressed. */
  pressed: boolean;
  /** The page is open that a start leads to by itself: the title, or the game as it was left. There is nothing on it that has to be read first. */
  atStart: boolean;
  /** Play has been chosen since the page was opened. */
  chosen: boolean;
  /** The game that is open is safe on the phone, or there is none to lose. */
  kept: boolean;
  /** The versions that have run in this visit or were to be loaded, or null if the browser does not remember them through a reload. */
  tried: readonly string[] | null;
}

/** `ask` the player whether the game may be lost. `offer` it on the pause page. */
export type Step = 'nothing' | 'offer' | 'ask' | 'load';

export function decide({ own, next, pressed, atStart, chosen, kept, tried }: Facts): Step {
  if (next === null || next === own) return 'nothing';
  if (pressed) return kept ? 'load' : 'ask';
  // A page that opens itself again and again is lost, also without a connection. So by itself it happens once for each version, and never without a memory of that.
  return atStart && !chosen && tried !== null && !tried.includes(next) ? 'load' : 'offer';
}

/** The script that a start page loads, or null if this is not a start page of the game, but perhaps that of a hotel's Wi-Fi. */
export function scriptOf(html: string): string | null {
  const tag = /<script\b[^>]*\bsrc="[^"]*"[^>]*>/g;
  // Somebody else may have put one of theirs before it.
  for (const [t] of html.matchAll(tag)) {
    const own = /\btype="module"/.test(t) && /\bsrc="(\/assets\/[^"]+\.js)"/.exec(t)?.[1];
    if (own) return own;
  }
  return null;
}

const KEY = 'still-transmitting/versions';

/** What `Facts.tried` says. Each tab has its own, which ends with the visit. */
export function triedVersions(): string[] | null {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept) ? kept.map(String) : null;
  } catch {
    // Switched off, or damaged.
    return null;
  }
}

/** Adds one. Returns whether it will be known after a reload, as far as that can be told. */
export function remember(version: string): boolean {
  const all = triedVersions();
  if (!all) return false;
  if (all.includes(version)) return true;
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...all, version]));
  } catch {
    return false;
  }
  return triedVersions()?.includes(version) ?? false;
}
