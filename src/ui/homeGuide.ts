import { canFullscreen, isInstalled } from '../platform/screen.ts';

const SEEN = 'still-transmitting/home-guide';
/** Also counts where the browser keeps nothing. */
let closed = false;

/** Only what the browser can do decides, never which one it says it is. */
function wanted(): boolean {
  if (closed || canFullscreen() || isInstalled()) return false;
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
      <p>In your browser, tap ${SHARE} Share, perhaps under •••. Then “Add to Home Screen”.</p>
      <p class="dim">Do it first: a game begun here may not come along.</p>
      <button class="go quiet" data-act="closeGuide">Got it</button>
    </aside>`
    : '';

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
