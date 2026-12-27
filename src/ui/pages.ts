import { icon } from './icons.ts';
import { make } from './hud.ts';

/** Full-screen pages. Only one is open at a time. */
export class Pages {
  readonly root = make('<div class="layer"></div>');
  private current: HTMLElement | null = null;
  name = '';

  open(name: string, html: string, actions: Record<string, () => void> = {}): void {
    this.close();
    this.name = name;
    this.current = make(html);
    this.current.addEventListener('click', (e) => {
      const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act) actions[act]?.();
    });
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
    <p>Watch for the raised arm. Dodge as it falls, then hit back.</p>
    <button class="go" data-act="again">Try again</button>
  </section>`;

export const lostPage = () => `
  <section class="page solid" hidden>
    <h2>The picture is gone</h2>
    <p></p>
    <button class="go">Try now</button>
  </section>`;

export const lostText = (tries: number) =>
  tries
    ? `Still no picture after ${tries} ${tries === 1 ? 'try' : 'tries'}. This can take a few minutes. The game keeps trying, and closing other apps may help. Leave this page open: your game waits here.`
    : 'The browser has taken the graphics away. This is usually short. Your game is paused and waits for you.';

export const turnPage = () => `<section class="page solid turn" hidden><div>${icon('phone')}</div><h2>Turn your phone</h2><p>Still Transmitting is played sideways.</p></section>`;
