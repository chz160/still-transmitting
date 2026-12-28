import type { Backup, Failure, Link } from '../platform/backup.ts';
import { canPack } from '../platform/backupBody.ts';
import { CODE_LENGTH, readCode, showCode, type Mistyped } from '../platform/backupCode.ts';
import type { GameState } from '../sim/types.ts';
import type { Pages } from './pages.ts';

/** What the pages for the backup need of the game. */
export interface BackupHost {
  pages: Pages;
  backup: Backup;
  /** The game that is open, or null if there is none to speak of. */
  here(): GameState | null;
  /** In words: "Day 3, dusk". */
  dayOf(state: GameState): string;
  /** Goes on with this game, and keeps it. */
  load(state: GameState): void;
}

const SAFE = 'Your game is safe on this phone.';
const FAILED: Record<Failure, string> = {
  away: 'The backup cannot be reached right now. Try again later.',
  busy: 'Too many tries. Wait a minute, then try again.',
  unknown: 'There is no copy for this code. Look at it again. A copy is also deleted if it was not renewed for half a year.',
  other: 'The copy is of another game, or a later one from another phone.',
  full: 'There is no room for new backups right now. Try again another day.',
  refused: 'The backup did not take this game.',
  newer: 'This copy is from a newer version of the game. It is safe. Reload this page to get that version, then load it again.',
  damaged: 'This copy cannot be opened.',
};
/** What a failed copy means for the player. */
const notCopied = (f: Failure) => `${FAILED[f]} ${SAFE}`;

const mistyped = (m: Mistyped): string =>
  m.problem === 'length'
    ? `A code has ${CODE_LENGTH} letters and digits. This one has ${m.has}.`
    : m.problem === 'letters'
      ? 'There is a character in it that no code has. Codes have no 0, O, 1, I or L.'
      : 'There is a typing mistake in the code. Compare it once more.';

function ago(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  if (min < 1) return 'just now';
  const [n, unit] = min < 60 ? [min, 'minute'] : min < 60 * 24 ? [Math.floor(min / 60), 'hour'] : [Math.floor(min / 60 / 24), 'day'];
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
}

const button = (act: string, text: string, quiet = true) => `<button type="button" class="go${quiet ? ' quiet' : ''}" data-act="${act}">${text}</button>`;
const page = (title: string, text: string, buttons: string) => `
  <section class="page solid backup">
    <h2>${title}</h2>
    ${text}
    <p class="say" role="status"></p>
    <div class="row">${buttons}</div>
  </section>`;

/** Said about a backup that is on. */
function news(link: Link, follows: boolean): string {
  if (!follows) return 'The copy is of another game, not of the one you are playing.';
  if (link.failed === 'other') return 'The copy now comes from another phone, so this one has stopped renewing it.';
  const last = link.at === null ? 'The copy is the game that you loaded.' : `Last copy: ${ago(Date.now() - link.at)}.`;
  return link.failed ? `${last} The last try failed. ${FAILED[link.failed]}` : `${last} It is renewed after sleep and when you pause.`;
}

/** The pages for the backup. Each action opens the next page or says on the open one what went wrong. */
export class BackupPages {
  /** Counts the pages, so that an answer that comes late does nothing on a later one. */
  private turn = 0;
  /** Leads to where the player came from. */
  private leave = () => {};

  constructor(private host: BackupHost) {}

  /** Whether one of them is open. */
  get isOpen(): boolean {
    return this.host.pages.name.startsWith('backup');
  }

  private show(name: string, html: string, actions: Record<string, () => void>): HTMLElement {
    this.turn++;
    this.host.pages.open(`backup ${name}`, html, actions);
    return this.host.pages.root.querySelector<HTMLElement>('.backup')!;
  }

  private say(text: string): void {
    const p = this.host.pages.root.querySelector('.say');
    if (p) p.textContent = text;
  }

  /** Waits for an answer on the open page, with only the way back left to press. Gives nothing if the player has gone on in the meantime. */
  private async wait<T>(work: Promise<T>): Promise<T | undefined> {
    const { turn } = this;
    const buttons = [...this.host.pages.root.querySelectorAll<HTMLButtonElement>('.backup button:not([data-act=back])')];
    for (const b of buttons) b.disabled = true;
    this.say('One moment…');
    const done = await work;
    if (turn !== this.turn || !this.isOpen) return undefined;
    for (const b of buttons) b.disabled = false;
    this.say('');
    return done;
  }

  open(leave: () => void): void {
    this.leave = leave;
    this.main();
  }

  /** For somebody who has no game here yet. */
  openLoad(leave: () => void): void {
    this.leave = leave;
    this.typing();
  }

  private main(said = ''): void {
    const { backup, here } = this.host;
    const back = () => this.leave();
    const { link } = backup;
    const game = here();
    if (!link || !canPack()) {
      const able = canPack();
      this.show(
        'off',
        page(
          'Backup',
          able
            ? `<p>Keeps a second copy of your game on the internet, in case your phone loses it. There is no account. You get a code instead.</p>
               <p class="dim">Whoever has the code can load your game. A lost code cannot be recovered. A copy that is not renewed for half a year is deleted.</p>`
            : `<p>This browser is too old to make a backup. ${SAFE}</p>`,
          (able && game ? button('start', 'Turn on', false) : '') + (able ? button('load', 'Load a game') : '') + button('back', 'Back'),
        ),
        {
          start: () => void this.wait(backup.start(game!)).then((f) => f !== undefined && (f ? this.say(notCopied(f)) : this.main('Your game has a copy now. Write the code down.'))),
          load: () => this.typing(),
          back,
        },
      );
      return this.say(said);
    }
    const follows = !game || backup.follows(game);
    const root = this.show(
      'on',
      page(
        'Backup',
        `<div class="row"><span class="code">${showCode(link.code)}</span>${button('copy', 'Copy')}</div>
         <p>Whoever has this code can load your game. If you lose it, nobody can get it back, so write it down.</p>`,
        (game ? button('now', 'Back up now', false) : '') + button('load', 'Load a game') + button('forget', 'Forget code') + button('back', 'Back'),
      ),
      {
        copy: () => void this.copy(link.code),
        now: () => (follows && link.failed !== 'other' ? this.now(game!) : this.askReplace(game!, follows)),
        load: () => this.typing(),
        forget: () => this.askForget(),
        back,
      },
    );
    // The page is a place to select text in, unlike the rest of the game.
    keepToItself(root.querySelector<HTMLElement>('.code')!);
    this.say(said || news(link, follows));
  }

  private now(game: GameState, replace = false): void {
    void this.wait(this.host.backup.now(game, replace)).then((f) => {
      if (f === undefined) return;
      if (f === 'other') this.askReplace(game, true);
      else this.main(f ? notCopied(f) : 'Your game has been copied.');
    });
  }

  private askReplace(game: GameState, sameGame: boolean): void {
    const which = sameGame ? 'The copy comes from another phone, and may be further on than this game.' : 'The copy is of another game than this one.';
    this.show('replace', page('Replace the copy?', `<p>${which} If you replace it, it is gone for good.</p>`, button('back', 'Keep the copy', false) + button('over', 'Replace it')), {
      back: () => this.main(),
      over: () => this.now(game, true),
    });
  }

  private askForget(): void {
    const { backup } = this.host;
    const forget = (copy: boolean) => void this.wait(backup.forget(copy)).then((f) => f !== undefined && (f ? this.say(FAILED[f]) : this.main(copy ? 'The copy is deleted.' : 'The code is forgotten.')));
    this.show(
      'forget',
      page(
        'Forget the code?',
        `<p>This phone then makes no more backups. The game on it stays.</p>
         <p class="dim">You can delete the copy as well. Otherwise it stays for half a year, for whoever has the code.</p>`,
        button('back', 'Cancel', false) + button('forget', 'Forget code') + button('delete', 'Delete copy too'),
      ),
      { back: () => this.main(), forget: () => forget(false), delete: () => forget(true) },
    );
  }

  /** The field is at the very top: a keyboard leaves little more than that on a phone that lies on its side. */
  private typing(): void {
    const { backup, dayOf } = this.host;
    const aside = backup.aside();
    const root = this.show(
      'load',
      `<section class="page solid backup typing">
        <h2><label for="code">Type your recovery code</label></h2>
        <form class="row">
          <input id="code" type="text" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go" maxlength="80" />
          ${button('get', 'Load', false)}${button('back', 'Back')}
        </form>
        <p class="say" role="status"></p>
        ${aside ? `<div class="row">${button('aside', `Back to the game from before: ${dayOf(aside)}`)}</div>` : ''}
      </section>`,
      { get: () => this.get(field.value), back: () => (this.host.here() || backup.link ? this.main() : this.leave()), aside: () => this.askLoad(aside!, null) },
    );
    const field = root.querySelector('input')!;
    keepToItself(field);
    // Some phones leave the page pushed up when the keyboard goes.
    field.addEventListener('blur', () => window.scrollTo(0, 0));
    root.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      this.get(field.value);
    });
    field.value = backup.link ? showCode(backup.link.code) : '';
    this.say('Small letters are fine, and so are missing dashes.');
  }

  private get(typed: string): void {
    const read = readCode(typed);
    if ('problem' in read) return this.say(mistyped(read));
    // Or the keyboard would cover what comes next.
    (document.activeElement as HTMLElement | null)?.blur();
    void this.wait(this.host.backup.fetch(read.code)).then((r) => {
      if (!r) return;
      if ('failed' in r) this.say(FAILED[r.failed]);
      else this.askLoad(r.state, { code: read.code, sum: r.sum });
    });
  }

  /** Says first what becomes of the game that is open. `from` is null for the one that was put aside. */
  private askLoad(state: GameState, from: { code: string; sum: string } | null): void {
    const { backup, here, dayOf } = this.host;
    const game = here();
    const aside = from && backup.aside();
    const { link } = backup;
    const texts = [
      `It is from ${dayOf(state)}.`,
      game && `Your present game (${dayOf(game)}) is put aside. You can go back to it from the page where you type the code.`,
      game && aside && `It takes the place of the one from before (${dayOf(aside)}), which is then gone.`,
    ].filter(Boolean);
    const other = from && link && link.code !== from.code ? 'This phone then goes on with the code you typed. Write the old one down first if you still want it.' : '';
    let anyway = false;
    this.show(
      'sure',
      page('Load this game?', `<p>${texts.join(' ')}</p>${other && `<p class="dim">${other}</p>`}`, button('back', 'Cancel', !game) + button('over', 'Load it', !!game)),
      {
        back: () => this.typing(),
        over: () => {
          if (game && !backup.setAside(game) && !anyway) {
            anyway = true;
            return this.say('There is no room to put your present game aside. If you press Load again, it is gone for good.');
          }
          if (from) backup.adopt(from.code, from.sum, state);
          this.host.load(state);
        },
      },
    );
  }

  /** Browsers may refuse this, for example without a safe connection. The code is then marked, ready for the phone's own way to copy. */
  private async copy(code: string): Promise<void> {
    const text = showCode(code);
    const { turn } = this;
    let done = await Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => true, () => false);
    if (turn !== this.turn) return;
    if (!done) {
      const el = this.host.pages.root.querySelector('.code')!;
      getSelection()?.selectAllChildren(el);
      try {
        done = document.execCommand('copy');
      } catch {
        // Then by hand.
      }
    }
    this.say(done ? 'Copied. Keep it where you find it without this phone.' : 'Your browser does not allow copying. Hold a finger on the code to copy it, or write it down.');
  }
}

/** The game takes keys, long presses and selections for itself everywhere. In here they belong to the text. */
function keepToItself(el: HTMLElement): void {
  for (const t of ['keydown', 'keyup', 'contextmenu', 'selectstart', 'dblclick', 'touchmove']) el.addEventListener(t, (e) => e.stopPropagation());
}
