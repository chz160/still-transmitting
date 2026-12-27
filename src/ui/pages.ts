import { icon } from './icons.ts';
import { make } from './hud.ts';
import { onTap } from './input.ts';

/** Full-screen pages. Only one is open at a time. */
export class Pages {
  readonly root = make('<div class="layer"></div>');
  private current: HTMLElement | null = null;
  name = '';

  open(name: string, html: string, actions: Record<string, () => void> = {}): void {
    this.close();
    this.name = name;
    this.current = make(html);
    onTap(this.current, (b) => actions[b.dataset.act ?? '']?.());
    this.root.append(this.current);
  }

  close(): void {
    this.current?.remove();
    this.current = null;
    this.name = '';
  }
}

export const titlePage = () => `
  <section class="page title">
    <h1><span>Still</span><span>Transmitting</span></h1>
    <p>Her beacon never stopped. You followed it, and the sea took your boat.</p>
    <button class="go" data-act="play">Play</button>
  </section>`;

export const pausePage = () => `
  <section class="page veil">
    <h2>Paused</h2>
    <div class="row"><button class="go" data-act="resume">Resume</button></div>
    ${__PREVIEW__ ? '<button class="go quiet" data-act="stats">Performance readout</button>' : ''}
  </section>`;

export const defeatPage = () => `
  <section class="page veil">
    <h2>They got you</h2>
    <p>When an arm goes up, dodge. Then hit back before it recovers.</p>
    <button class="go" data-act="again">Try again</button>
  </section>`;

export const lostPage = () => `
  <section class="page solid dark" hidden>
    <h2></h2>
    <p></p>
    <button class="go">Try now</button>
  </section>`;

/** Heading and text for the page above. `before` says whether there has been a picture since the game was opened. */
export function lostText(tries: number, before: boolean): [string, string] {
  const still = `Still no picture after ${tries} ${tries === 1 ? 'try' : 'tries'}.`;
  if (!before) {
    return [
      'No picture yet',
      tries
        ? `${still} The game keeps trying. Close other apps and tabs, or restart your phone. If that does not help, open the game in another browser.`
        : 'Your browser did not let the game draw anything. Closing other apps and browser tabs may help.',
    ];
  }
  return [
    'The picture is gone',
    tries
      ? `${still} This can take a few minutes. The game keeps trying, and closing other apps may help. Leave this page open: your game waits here.`
      : 'The browser has taken the graphics away. This is usually short. Your game is paused and waits for you.',
  ];
}

/** With `canTurn` the page offers to do it, for phones whose own rotation is switched off, and keeps the hint for when that fails. */
export const turnPage = (canTurn: boolean) => `
  <section class="page solid turn" hidden>
    <div>${icon('phone')}</div>
    <h2>Turn your phone</h2>
    <p>Still Transmitting is played sideways.</p>
    ${canTurn ? '<button class="go">Turn the screen for me</button>' : ''}
    <p class="dim"${canTurn ? ' hidden' : ''}>Nothing happening? Switch off your phone’s rotation lock.</p>
  </section>`;
