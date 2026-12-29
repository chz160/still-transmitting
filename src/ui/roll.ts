import { make } from './hud.ts';
import { icon } from './icons.ts';

/** A list that scrolls up and down, and shows that it goes on and where one is in it. Phones hide their own scroll bars. */
export class Roll {
  readonly root: HTMLElement;
  readonly scroller: HTMLElement;

  constructor(kind = '') {
    this.root = make(`<div class="roll ${kind}"><div class="scroll"></div><div class="more">${icon('down')}</div><div class="track"><i></i></div></div>`);
    this.scroller = this.root.querySelector<HTMLElement>('.scroll')!;
    this.scroller.addEventListener('scroll', () => this.mark(), { passive: true });
    // Also when it comes into the page, and when the phone's bars come and go.
    new ResizeObserver(() => this.mark()).observe(this.scroller);
  }

  mark(): void {
    const { scrollTop, clientHeight, scrollHeight } = this.scroller;
    this.root.classList.toggle('long', scrollHeight > clientHeight + 8);
    this.root.classList.toggle('below', scrollTop + clientHeight < scrollHeight - 8);
    this.root.style.setProperty('--part', `${clientHeight / scrollHeight}`);
    this.root.style.setProperty('--from', `${scrollTop / scrollHeight}`);
  }
}
