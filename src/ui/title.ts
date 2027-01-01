import { homeGuide } from './homeGuide.ts';

// What index.html shows before the game is there (`src/start.ts`). All of this is written into that page, so import nothing large here.

/**
 * `wait` while it is not known yet whether there is a game to go on with. A note takes the place of the story, and of the guide: they do not fit together
 * on a small phone. Without `backup` there is only Play. `opening` once it has
 * been seen here, so that a new player has nothing to choose from but Play.
 */
export const titlePage = (wait = false, note = '', backup = true, opening = false) => `
  <section class="page title">
    <h1><span>Still</span><span>Transmitting</span></h1>
    ${note ? `<p class="note">${note}</p>` : '<p>Her beacon never stopped. You followed it, and the sea took your boat.</p>'}
    ${wait ? '<p class="late">Looking for your game…</p>' : `<div class="row"><button class="go" data-act="play">Play</button>${backup ? '<button class="go quiet" data-act="load">Load a backup</button>' : ''}${backup && opening ? '<button class="go quiet" data-act="opening">See the opening</button>' : ''}</div>`}
    ${wait || !backup ? '' : `<button class="gear" data-act="settings" aria-label="Settings">${GEAR}</button>`}
    ${wait || note ? '' : homeGuide()}
  </section>`;

const GEAR =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h7M17 7h3M4 17h3M13 17h7"/><circle cx="14" cy="7" r="2.800"/><circle cx="10" cy="17" r="2.800"/></svg>';
const PHONE =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/></svg>';

/** With `canTurn` the page offers to do it, for phones whose own rotation is switched off, and keeps the hint for when that fails. */
export const turnPage = (canTurn: boolean) => `
  <section class="page solid turn" hidden>
    <div>${PHONE}</div>
    <h2>Turn your phone</h2>
    <p>Still Transmitting is played sideways.</p>
    ${canTurn ? '<button class="go">Turn the screen for me</button>' : ''}
    <p class="dim"${canTurn ? ' hidden' : ''}>Nothing happening? Switch off your phone’s rotation lock.</p>
  </section>`;

/** Shows on a button that it was pressed and that the game is not quite ready. It keeps its size, so nothing beside it moves. */
export function starting(b: HTMLElement, on = true): void {
  if (on === b.classList.contains('busy')) return;
  b.style.width = on ? `${b.offsetWidth}px` : '';
  b.classList.toggle('busy', on);
  // The others say what they are for, in words or by a picture, which a second one of these would hide.
  if (b.classList.contains('quiet') || b.classList.contains('gear')) return;
  // On one that says more than its name, only the name.
  const at = b.querySelector('b') ?? b;
  if (on) b.dataset.says = at.textContent;
  at.textContent = on ? 'Starting…' : b.dataset.says!;
  if (b.scrollWidth > b.clientWidth) at.textContent = 'Wait…';
}
