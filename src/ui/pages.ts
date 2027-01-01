import { ENDED } from '../data/journal.ts';
import type { Need, Region } from '../data/needs.ts';
import { PLACES, type CaveId } from '../data/places.ts';
import { REGIONS } from '../data/regions.ts';
import type { Trouble } from '../platform/saves.ts';
import type { SimEvent } from '../sim/types.ts';
import type { Ending } from '../sim/systems/survivors.ts';
import { make } from './hud.ts';
import { onTap } from './input.ts';

/** Every page that there is. `tests/helpers/screens.ts` opens them all, and its test fails for one that is only in here. */
export const PAGE_NAMES = [
  'title', 'difficulty', 'silent', 'sure', 'newer', 'taken', 'pause', 'update', 'settings', 'bag', 'box', 'clue', 'talk', 'card', 'woke', 'captured', 'defeat', 'journal', 'choice', 'surely', 'credits', 'after', 'station',
  'backup off', 'backup on', 'backup replace', 'backup forget', 'backup load', 'backup newer', 'backup sure',
] as const;
export type PageName = (typeof PAGE_NAMES)[number];

/** How long a page does nothing after the action button has opened it and it can be seen, in ms. It comes up under that thumb, and the second half of a double tap must not cook or burn anything. */
export const ASLEEP = 350;
/** What each button does, by its `data-act`. It gets the button that was tapped. */
type Actions = Record<string, (b: HTMLElement) => void>;

/** Full-screen pages. Only one is open at a time. */
export class Pages {
  private current: HTMLElement | null;
  /** The line of `news` on the open page, also while a note is in its place. */
  private line = '';
  name: PageName | '' = '';
  /** Any button of a page that was opened here. */
  onPress = () => {};

  /** `root` holds the title from the first moment on. */
  constructor(readonly root: HTMLElement) {
    this.current = root.firstElementChild as HTMLElement;
  }

  private answer(actions: Actions): (b: HTMLElement) => void {
    return (b) => {
      this.onPress();
      actions[b.dataset.act ?? '']?.(b);
    };
  }

  /** `asleep` if it comes up under a thumb that may tap twice: then it does nothing for a moment after it has been drawn. */
  open(name: PageName, html: string, actions: Actions = {}, asleep = false): void {
    this.close();
    this.name = name;
    const page = make(html);
    this.current = page;
    if (asleep) this.sleep(page);
    onTap(this.current, this.answer(actions));
    this.root.append(this.current);
  }

  /**
   * The page that is there from the start becomes this one. Putting the same page in its place would lose the thumb that is on a button at that
   * moment. Returns what answers its buttons.
   */
  adopt(name: PageName, actions: Actions): (b: HTMLElement) => void {
    this.name = name;
    return this.answer(actions);
  }

  /** Puts a note above the buttons of the open page, in place of the one that was there. Empty takes it away. */
  note(text: string): void {
    this.current?.querySelector('.note')?.remove();
    if (!text) return this.news(this.line);
    this.current?.querySelector('.news')?.remove();
    this.current?.querySelector('.row, .go')?.before(make(`<p class="note">${text}</p>`));
  }

  get hasNote(): boolean {
    return Boolean(this.current?.querySelector('.note'));
  }

  /** Adds a line at the bottom that moves nothing on the open page. A note matters more, and there is no room for both, so it waits until that is gone. */
  news(text: string): void {
    this.line = text;
    this.current?.querySelector('.news')?.remove();
    if (text && !this.current?.querySelector('.note')) this.current?.append(make(`<p class="news">${text}</p>`));
  }

  /** Shows "Update now" on the pause page, or takes it away. It has a place of its own, so nothing moves away from under a thumb. */
  offerUpdate(there: boolean): void {
    if (this.name !== 'pause') return;
    this.current!.querySelector<HTMLElement>('.update')!.hidden = !there;
    this.news(there ? NEW_VERSION : '');
  }

  /** The button that starts the game says that the page is about to open itself again. It works as before, and stays as large. */
  restarting(on: boolean): void {
    const b = this.current?.querySelector<HTMLElement>('[data-act=play], [data-act=resume]');
    if (!b || (b.dataset.was !== undefined) === on) return;
    b.style.width = on ? `${b.offsetWidth}px` : '';
    if (on) b.dataset.was = b.textContent!;
    b.textContent = on ? 'Wait…' : b.dataset.was!;
    if (!on) delete b.dataset.was;
  }

  private sleep(page: HTMLElement): void {
    let until = Infinity;
    requestAnimationFrame(() => (until = performance.now() + ASLEEP));
    page.addEventListener('pointerdown', (e) => e.timeStamp < until && e.stopPropagation(), { capture: true });
  }

  /** Opens a page that keeps itself up to date and answers its own buttons. */
  show(name: PageName, page: HTMLElement, asleep = false): void {
    this.close();
    this.name = name;
    this.current = page;
    if (asleep) this.sleep(page);
    this.root.append(page);
  }

  get page(): HTMLElement | null {
    return this.current;
  }

  close(): void {
    this.current?.remove();
    this.current = null;
    this.name = '';
    this.line = '';
  }
}

/** Said on the title page. */
export const DAMAGED = 'Your last game was damaged and cannot be opened. You can start a new one.';

/** Why the game is not being kept, first in a few words. */
export const NOT_SAVED: Record<Exclude<Trouble, 'taken'>, [string, string]> = {
  blocked: ['Your game is not being saved', 'This browser does not let the game keep anything, as in a private tab. If you close this page, your game is gone.'],
  full: ['No room to save your game', 'Your phone is full. Make some room, and saving goes on by itself. Until then your game is gone if you close this page.'],
  newer: ['Your game is not being saved', 'There is a game from a newer version here, which stays as it is. This one is gone if you close the page.'],
};

export const OLDER = 'The latest copy of your game was damaged. This is the one before it, so the last minutes may be missing.';

/** Said when a game is found on the phone only after the player has loaded one from a backup. */
export const PUT_ASIDE = 'Another game was found on this phone and put aside. To go back to it, open Backup and Load a game.';
export const NOT_KEPT = 'There was a game on this phone already, so the one that you loaded was not kept. You can load it again.';

/** Said on the pause page. */
export const NEW_VERSION = 'A new version is ready. It keeps your game.';
export const GONE = 'The new version could not be started. Your game goes on in this one.';

const NEW_GAME = '<button class="go quiet" data-act="new">New game</button>';

/** Also what a player sees who comes back. `day` is then where they were. */
export const pausePage = (day = '', name = '') => `
  <section class="page veil paused">
    <h2>Paused${name && `<small>${name}</small>`}</h2>
    ${day && `<p>${day}</p>`}
    <div class="row"><button class="go" data-act="resume">${day ? 'Continue' : 'Resume'}</button>${NEW_GAME}<button class="go quiet" data-act="backup">Backup</button><button class="go quiet" data-act="settings">Settings</button></div>
    ${__PREVIEW__ ? '<div class="row"><button class="go quiet" data-act="stats">Performance readout</button><button class="go quiet" data-act="measure">Measure this phone</button></div>' : ''}
    <button class="go quiet update" data-act="update" hidden>Update now</button>
  </section>`;

/** For the moment until the new version opens. It has no buttons, so that nobody is back in play when the page goes. */
export const updatePage = () => `
  <section class="page veil">
    <h2>Updating…</h2>
    <p>The new version opens in a moment.</p>
  </section>`;

/** Asked when "Update now" could not save the game first. */
export const askUpdatePage = () => `
  <section class="page veil">
    <h2>Update without saving?</h2>
    <p>Your game cannot be saved right now. If you update anyway, it goes back to the last save, or is gone if there is none.</p>
    <div class="row"><button class="go" data-act="keep">Keep my game</button><button class="go quiet" data-act="over">Update anyway</button></div>
  </section>`;

/** There is a game that the browser does not hand over now. `day` is that of an older copy, if there is one. */
export const silentPage = (day = '') => `
  <section class="page solid">
    <h2>Your game does not open</h2>
    <p>Your browser cannot get at ${day ? 'the latest copy' : 'it'} right now, but it is probably still there. Closing the browser and opening it again may help.</p>
    ${day && `<p>There is an older copy, from ${day}. If you go on from that one, it takes the place of the latest.</p>`}
    <div class="row"><button class="go" data-act="retry">Try again</button>${day ? '<button class="go quiet" data-act="older">Play the older one</button>' : NEW_GAME}</div>
  </section>`;

/** `day` is that of the game that would be lost, if it is known. */
export const surePage = (day: number | null) => `
  <section class="page veil">
    <h2>Start over?</h2>
    <p>${day ? `Your game is on day ${day}.` : 'Your last game is probably still there.'} A new game takes its place, and it is gone for good.</p>
    <div class="row"><button class="go" data-act="keep">Keep my game</button><button class="go quiet" data-act="over">Start over</button></div>
  </section>`;

export const takenPage = () => `
  <section class="page solid">
    <h2>Playing somewhere else</h2>
    <p>Your game went on in another tab or window. Only one of them can keep it.</p>
    <button class="go" data-act="here">Play here</button>
  </section>`;

export const newerPage = () => `
  <section class="page solid">
    <h2>This is an old version</h2>
    <p>Your game was last played in a newer version of Still Transmitting. It is safe. Reload to get that version, with a connection to the internet.</p>
    <div class="row"><button class="go" data-act="reload">Reload</button><button class="go quiet" data-act="unsaved">Play without saving</button></div>
  </section>`;

/** What something is and what to do about it, the first time that it happens. The button is in the middle and never where a thumb was in play. */
export const cardPage = ({ title, text }: { title: string; text: string }) => `
  <section class="page veil card">
    <h2>${title}</h2>
    <p>${text}</p>
    <button class="go" data-act="on">Go on</button>
  </section>`;

const RESTLESS: Record<Need, string> = { thirst: 'Thirst does not let you sleep on.', hunger: 'Hunger does not let you sleep on.', warmth: 'You are too cold to sleep on.' };
const some = (n: number, one: string, more: string) => (n === 1 ? one : more.replace('#', `${n}`));

/** What a sleeper wakes to. `day` is the one that it is now. */
export function wokePage({ by, need, night, sky }: Extract<SimEvent, { type: 'woke' }>, day: number): string {
  const water = Math.floor(night.water);
  const news = [
    night.fires && some(night.fires, 'A fire went out.', '# fires went out.'),
    night.meat && some(night.meat, 'A piece of meat is dry.', '# pieces of meat are dry.'),
    night.hares && some(night.hares, 'A snare has caught a hare.', '# snares have caught a hare.'),
    water && 'There is fresh water in the collector.',
    sky === 'rain' && 'It is raining.',
    sky === 'fog' && 'There is thick fog.',
  ].filter(Boolean);
  const [title, text] =
    by === 'kept' ? ['A noise in the dark', 'It is still night, and somebody is coming. You have a moment to get ready.'] : by === 'need' ? ['You wake up', RESTLESS[need!]] : [`Day ${day}`, 'You slept until dawn.'];
  return `
  <section class="page solid">
    <h2>${title}</h2>
    <p>${text}</p>
    ${news.length ? `<p class="dim">${news.join(' ')}</p>` : ''}
    <button class="go" data-act="up">Get up</button>
  </section>`;
}

const inCave = (id: CaveId) => `in ${PLACES[id].name.replace('The', 'the')}`;

/** The end of somebody with whom the player may have spent hours, so it says who that was before anything else, and gives no advice. Somebody else goes on from here. */
export function defeatPage({ name, days, cause, bags }: Ending): string {
  const where = bags.map((bag) => (bag in REGIONS ? REGIONS[bag as Region].where : inCave(bag as CaveId))).join(' and ');
  const lived = days < 1 ? 'less than a day' : days < 2 ? 'one day' : `${Math.floor(days)} days`;
  return `
  <section class="page veil ended">
    <h2>${name}</h2>
    <p>Lived ${lived} on the island. ${ENDED[cause]}.</p>
    ${where && `<p class="dim">${bags.length > 1 ? 'What was carried' : 'The bag'} still lies ${where}, for whoever comes next.</p>`}
    <div class="row"><button class="go" data-act="next">Next survivor</button><button class="go quiet" data-act="title">To the title</button></div>
  </section>`;
}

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
