import { nextInTime, OWN_SCRIPT, startNext } from '../platform/offline.ts';
import { decide, remember, triedVersions, type Step } from '../platform/renewal.ts';
import { askUpdatePage, GONE, type Pages, updatePage } from './pages.ts';

/** How long nobody must have touched the page before it opens itself again, in ms. */
const REST = 1000;
/** How long the button then says so before it happens. Whoever was on the way to it at that moment is there by then, and their tap counts. */
const NOTICE = 500;

/** What a new version needs of the game. */
export interface UpdatesHost {
  pages: Pages;
  /** The page that a start leads to by itself is open (`Facts.atStart`). */
  atStart(): boolean;
  /** Play has been chosen since the page was opened. */
  chosen(): boolean;
  /** Keeps the open game. Returns whether it is safe on the phone, also if there is none to lose. */
  keep(): Promise<boolean>;
}

/** Starts a new version of the game, or offers it. What of the two is decided in `platform/renewal.ts`. A tap always comes first. */
export class Updates {
  private next: string | null = null;
  /** Runs while the page is about to open again by itself. */
  private timer: ReturnType<typeof setTimeout> | null = null;
  private fingers = new Set<number>();
  /** The title is there before this is, so a touch may just have been missed. */
  private touched = performance.now();
  /** It has been told to, and is still here. */
  private leaving = false;
  /** What has run in this visit is still known after a reload. */
  private recalls: boolean;

  constructor(private host: UpdatesHost) {
    // Whatever has run in this visit is no news, or two versions could take turns.
    this.recalls = remember(OWN_SCRIPT);
    // On their way down, before the button does anything. Keys and screen readers click without a pointer.
    for (const t of ['pointerdown', 'keydown', 'click'] as const) window.addEventListener(t, (e) => this.touch(e), true);
    for (const t of ['pointerup', 'pointercancel'] as const) window.addEventListener(t, (e) => this.lift(e), true);
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) this.leaving = false;
    });
  }

  private step(pressed = false, kept = false): Step {
    return decide({ own: OWN_SCRIPT, next: this.next, pressed, atStart: this.host.atStart(), chosen: this.host.chosen(), kept, tried: this.recalls ? triedVersions() : null });
  }

  /** What the next start gets, whenever that may have changed. */
  hear(next: string | null): void {
    this.next = next;
    this.look();
  }

  /** Does what is right on the page that is open now. Call it when that has changed. */
  look(): void {
    if (this.leaving) return this.host.pages.restarting(true);
    clearTimeout(this.timer ?? undefined);
    this.timer = null;
    this.host.pages.restarting(false);
    const step = this.step();
    this.host.pages.offerUpdate(step === 'offer');
    if (step === 'load') this.timer = setTimeout(() => this.announce(), Math.max(0, this.touched + REST - performance.now()));
  }

  private touch(e: Event): void {
    if (e instanceof PointerEvent && e.type === 'pointerdown') this.fingers.add(e.pointerId);
    this.touched = performance.now();
    if (this.timer === null) return;
    // Calls it off. The version counts as tried, so from now on it is offered.
    if (this.leaving) window.stop();
    this.leaving = false;
    this.look();
  }

  private lift(e: PointerEvent): void {
    if (this.fingers.delete(e.pointerId) && this.timer !== null) this.look();
  }

  private announce(): void {
    // Once it is lifted, the wait begins anew.
    if (this.fingers.size) return;
    // What a tap has done is known only now.
    if (this.step() !== 'load') return this.look();
    this.host.pages.restarting(true);
    this.timer = setTimeout(() => void this.load(), NOTICE);
  }

  private async load(): Promise<void> {
    const { timer, next } = this;
    const now = await nextInTime();
    // Somebody was faster.
    if (timer !== this.timer) return;
    if (now !== next) return this.hear(now);
    if (this.step() !== 'load') return this.look();
    this.recalls = remember(next!);
    if (!this.recalls) return this.look();
    this.leaving = true;
    location.reload();
  }

  /** "Update now". `back` opens the page again that it stands on. */
  async press(back: () => void): Promise<void> {
    const { pages, keep } = this.host;
    pages.open('update', updatePage());
    const kept = await keep();
    // Another tab has the game now, and the page says so.
    if (pages.name !== 'update') return;
    if (this.step(true, kept) === 'ask') this.ask(back);
    else await this.go(back);
  }

  private ask(back: () => void): void {
    this.host.pages.open('sure', askUpdatePage(), { keep: back, over: () => void this.go(back) });
  }

  private async go(back: () => void): Promise<void> {
    const { pages } = this.host;
    pages.open('update', updatePage());
    // It is no news to the one that comes after it, either.
    if (this.next) remember(this.next);
    await startNext();
    if (pages.name !== 'update') return;
    this.next = null;
    back();
    pages.note(GONE);
  }
}
