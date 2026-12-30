import type { Stalled } from '../platform/backup.ts';
import { canFullscreen, isInstalled } from '../platform/screen.ts';

const SEEN = 'still-transmitting/home-guide';
/** Also counts where the browser keeps nothing. */
let closed = false;

/** Whether only the home screen leads to a full screen. What the browser can do decides, never which one it says it is. */
export const needsHome = (): boolean => !canFullscreen() && !isInstalled();

function wanted(): boolean {
  if (closed || !needsHome()) return false;
  try {
    return localStorage.getItem(SEEN) === null;
  } catch {
    return true;
  }
}

/** The way to a full screen where a page cannot ask for one: a card for the title page, or nothing. The title page is before the first game, so nobody leaves one behind. */
export const homeGuide = (): string =>
  wanted()
    ? `
    <aside class="home">
      <h2>Play in full screen</h2>
      ${HOW}
      <p class="dim">${FIRST} Find this later in Settings, under Picture.</p>
      <button class="go quiet" data-act="closeGuide">Got it</button>
    </aside>`
    : '';

/** What the code of this phone leads to, if somebody has a game: this one (or there is no code yet), or a copy that is no longer renewed, and why. */
export type Takes = 'own' | Stalled;
const TAKE: Record<Takes, string> = {
  own: 'Your game may not come along, so take its code first. Open Backup, tap “Turn on” if it is there, then “Copy”.',
  game: 'Your backup is of another game, not of this one. Open Backup, tap “Back up now”, and after that “Copy”.',
  strange: 'Your backup has stopped, so it may not be this game. Open Backup, tap “Back up now”, and after that “Copy”.',
  unsure: 'Your backup has stopped, so it may not be this game. Open Backup, tap “Back up now”, and after that “Copy”.',
  // Here the copy may well be the game that they want, so nothing leads straight to writing over it.
  loaded: 'Your backup is the game that you loaded, not this one. Open Backup to choose one, and after that tap “Copy”.',
  older: 'Your backup is further on than this game. Open Backup to choose one, and after that tap “Copy”.',
};

/**
 * The same in the settings, where it can always be found again. Whoever has a `game` already is told how to take it along, because the icon may open with a storage of its own. That comes first: the way to the
 * home screen leads out of the game, and whoever follows it line by line would not read what stands below. The words name the buttons of the backup page, whether or not the backup is on. A code can also be there
 * that leads to something else than this game: then they say so, and lead to a copy of this one.
 */
export const homeSteps = (game: Takes | null): string => `
  <div class="steps">
    <h3>Play in full screen</h3>
    ${game ? `<p>${TAKE[game]}</p><button class="go quiet" data-act="backup">Open Backup</button>` : ''}
    ${HOW}
    <p>${game ? 'Open the icon. Tap “Load a backup”.' : FIRST}</p>
  </div>`;

/** Takes the card away for good. */
export function closeHomeGuide(page: HTMLElement): void {
  closed = true;
  page.querySelector('.home')?.remove();
  try {
    localStorage.setItem(SEEN, '1');
  } catch {
    // It comes back with the next visit.
  }
}

const SHARE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 13V2M6.5 5.2 10 1.8l3.5 3.4M6.5 8H4v10h12V8h-2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const HOW = `<p>In your browser, tap ${SHARE} Share, perhaps under •••. Then “Add to Home Screen”.</p>`;
const FIRST = 'Do it first: a game begun here may stay here.';
