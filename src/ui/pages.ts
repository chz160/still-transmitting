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
    <p>When an arm goes up, dodge. Then hit back before it recovers.</p>
    <button class="go" data-act="again">Try again</button>
  </section>`;

export const turnPage = () => `<section class="page solid turn" hidden><div>${icon('phone')}</div><h2>Turn your phone</h2><p>Still Transmitting is played sideways.</p></section>`;
