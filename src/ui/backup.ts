import type { Backup, Failure, Link, Stalled } from '../platform/backup.ts';
import { canPack } from '../platform/backupBody.ts';
import { CODE_LENGTH, readCode, showCode, type Mistyped } from '../platform/backupCode.ts';
import type { GameState } from '../sim/types.ts';
import type { PageName, Pages } from './pages.ts';

type Name = PageName extends infer N ? (N extends `backup ${infer S}` ? S : never) : never;

/** What the pages for the backup need of the game. */
export interface BackupHost {
  pages: Pages;
  backup: Backup;
  /** The game that is open, or null if there is none to speak of. */
  here(): GameState | null;
  /** In words: "Day 3, dusk". */
  dayOf(state: GameState): string;
  /** Puts this game in the place of the open one on the phone, which is not saved any more from here on. Tells whether it is there to stay, which may take long. */
  keep(state: GameState): Promise<boolean>;
  /** Goes on with this game, and keeps it. */
  load(state: GameState): void;
  /** Whether the open game would be gone with the page. */
  unsaved(): boolean;
  /** Gets the newest version of the game, and starts that. */
  reload(): void;
}

/** How long, in ms, the buttons that cannot be undone sleep on a new page. The second half of a double tap would else hit the one that is now under the finger. */
const SETTLE = 500;
/** How long, in ms, a game that is loaded waits for the phone to have written it down. A slow or broken browser does that while the player goes on. */
const MOMENT = 3000;

const SAFE = 'Your game is safe on this phone.';
export const FAILED: Record<Failure, string> = {
  away: 'The backup cannot be reached right now. Try again later.',
  busy: 'Too many tries. Wait a minute, then try again.',
  unknown: 'There is no copy for this code. Look at it again. A copy is also deleted if it was not renewed for half a year.',
  gone: 'The code was forgotten or changed in another tab.',
  other: 'The copy is of another game, or one that this phone does not know.',
  full: 'There is no room for new backups right now. Try again another day.',
  refused: 'The backup did not take this game.',
  newer: 'This copy is from a newer version of the game. It is safe. Reload to get that version, with a connection to the internet, then load the copy again. Keep the recovery code at hand for that.',
  damaged: 'This copy cannot be opened.',
};
/** What a failed copy means for the player. */
export const notCopied = (f: Failure) => `${FAILED[f]} ${SAFE}`;
export const NO_ROOM = 'There is no room to put your present game aside. If you press Load again, it is gone for good.';
export const NOT_COPYING = 'Your browser does not allow copying. Hold a finger on the code to copy it, or write it down.';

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
function news(link: Link, why: Stalled | null): string {
  if (why === 'game') return 'The copy is of another game, not of the one you are playing.';
  if (why === 'loaded') return 'The copy is the game that you loaded, not the one you are playing. Load it again to go on with it.';
  if (why === 'older') return 'The copy is further on than the game on this phone. Back up now shows both games first.';
  if (why === 'strange') return 'This phone does not know the copy, so it no longer renews it. Back up now shows both games first.';
  if (link.loaded) return 'This phone may not have kept the game that you loaded. Back up now shows both games first.';
  const last = link.at === null ? 'The copy is the game that you loaded.' : `Last copy: ${ago(Date.now() - link.at)}.`;
  return link.failed ? `${last} The last try failed. ${FAILED[link.failed]}` : `${last} It is renewed after sleep and when you pause.`;
}

const STALLED: Record<Stalled, string> = {
  game: 'Your backup is of another game, not of this one. Open Backup to change that.',
  strange: 'Your backup has stopped: this phone does not know the copy that is there. Open Backup to choose.',
  loaded: 'This is not the game that you loaded. That one is still in your backup. Open Backup to load it again.',
  older: 'Your backup is further on than this game. Open Backup to choose.',
  unsure: 'Your backup has stopped: this phone may not have kept the game that you loaded. Open Backup to choose.',
};
/** Why the player is asked before a copy of the same game is replaced. */
const ASKED = {
  loaded: 'You loaded the copy here, but this phone could not store that game for good.',
  here: 'This phone had the game of the copy, but may have gone back to an earlier one since.',
  strange: 'This phone does not know the copy: it may be from another phone or browser, the home screen, or here before a restart.',
};

/** The pages for the backup. Each action opens the next page or says on the open one what went wrong. */
export class BackupPages {
  /** Counts the pages, so that an answer that comes late does nothing on a later one. */
  private turn = 0;
  /** Leads to where the player came from. */
  private leave = () => {};
  /** A request is on its way that changes what the first page has to show. */
  private changing = false;
  /** A game that is loaded is on its way to the phone. Nothing may lead back to the one before. */
  loading = false;

  constructor(private host: BackupHost) {}

  /** Whether one of them is open. */
  get isOpen(): boolean {
    return this.host.pages.name.startsWith('backup');
  }

  /** For the pause page: that this game has no backup although the player has turned it on. Nobody would look for that on a page of its own. */
  note(game: GameState): string {
    const why = this.host.backup.stalled(game);
    return why ? STALLED[why] : '';
  }

  private show(name: Name, html: string, actions: Record<string, () => void>): HTMLElement {
    this.turn++;
    this.host.pages.open(`backup ${name}`, html, actions);
    return this.host.pages.root.querySelector<HTMLElement>('.backup')!;
  }

  /** Like `show`, for a page that asks first. The buttons in `grave` wake up a moment later. */
  private ask(name: Name, html: string, actions: Record<string, () => void>, grave: string[]): void {
    const root = this.show(name, html, actions);
    const buttons = grave.map((act) => root.querySelector<HTMLButtonElement>(`[data-act=${act}]`)!);
    for (const b of buttons) b.disabled = true;
    setTimeout(() => buttons.forEach((b) => (b.disabled = false)), SETTLE);
  }

  private say(text: string): void {
    const p = this.host.pages.root.querySelector('.say');
    if (p) p.textContent = text;
  }

  /** Leaves only the buttons that need no answer. Returns how to undo that. */
  private hold(): () => void {
    const { root } = this.host.pages;
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.backup button:not([data-act=back], [data-act=copy])')];
    for (const b of buttons) b.disabled = true;
    // What is on its way cannot be called off, so this must not say "Cancel".
    const back = root.querySelector('.backup [data-act=back]')!;
    const { textContent } = back;
    back.textContent = 'Back';
    this.say('One moment…');
    return () => {
      for (const b of buttons) b.disabled = false;
      back.textContent = textContent;
      this.say('');
    };
  }

  /** Waits for an answer on the open page. Gives nothing if the player has gone on in the meantime. With `stay` they cannot: it is short, and too late to turn back. */
  private async wait<T>(work: Promise<T>, stay = false): Promise<T | undefined> {
    const { turn } = this;
    const release = this.hold();
    if (stay) this.host.pages.root.querySelector<HTMLButtonElement>('.backup [data-act=back]')!.disabled = true;
    const done = await work;
    if (turn !== this.turn || !this.isOpen) return undefined;
    release();
    return done;
  }

  /** The same for what changes the backup. Whoever has gone back to the first page waits there, and is told there. */
  private async change(work: Promise<Failure | null>, tell: (failed: Failure | null) => void): Promise<void> {
    this.changing = true;
    const sure = work.catch((): Failure => 'away');
    const here = (await this.wait(sure)) !== undefined;
    const failed = await sure;
    this.changing = false;
    if (!here) {
      if (!/^backup (on|off)$/.test(this.host.pages.name)) return;
      this.main();
    }
    tell(failed);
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
    this.first(said);
    if (this.changing) this.hold();
  }

  private first(said: string): void {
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
            ? `<p>Keeps a second copy of your game on the internet, in case your phone loses it. It is renewed after sleep and when you pause. There is no account. You get a code instead.</p>
               <p class="dim">Whoever has the code can load your game. A lost code cannot be recovered. A copy that is not renewed for half a year is deleted.</p>`
            : `<p>This browser is too old to make a backup. ${SAFE}</p>`,
          (able && game ? button('start', 'Turn on', false) : '') + (able ? button('load', 'Load a game') : '') + button('back', 'Back'),
        ),
        {
          // With "other" there is a code already, and its page says the rest.
          start: () => void this.change(backup.start(game!), (f) => (f && f !== 'other' ? this.say(notCopied(f)) : this.main(f ? '' : 'Your game has a copy now. Write the code down.'))),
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
        now: () => (follows ? this.now(game!) : void this.compare(game!)),
        load: () => this.typing(),
        forget: () => this.askForget(),
        back,
      },
    );
    // The page is a place to select text in, unlike the rest of the game.
    keepToItself(root.querySelector<HTMLElement>('.code')!);
    this.say(said || news(link, game && backup.stalled(game)));
  }

  private now(game: GameState, over?: string): void {
    void this.change(this.host.backup.now(game, over), (f) => {
      if (f === 'other') void this.compare(game);
      else this.main(f ? notCopied(f) : 'Your game has been copied.');
    });
  }

  /** There is a copy that must not go without a word. Looks first at what it is, so that the player can choose between two games and not only between two buttons. */
  private async compare(game: GameState): Promise<void> {
    const { backup } = this.host;
    const { link } = backup;
    if (!link) return this.main(notCopied('gone'));
    const r = await this.wait(backup.fetch(link.code));
    if (!r) return;
    if (!('failed' in r)) this.askReplace(game, r.state, r.sum);
    // It has been deleted meanwhile, so there is nothing to lose. If another one comes just now, that one is asked about.
    else if (r.failed === 'unknown') this.now(game, '');
    else if (r.failed === 'newer' || r.failed === 'damaged') this.askReplace(game, r.failed, r.sum ?? '');
    else this.say(notCopied(r.failed));
  }

  private askReplace(game: GameState, copy: GameState | 'newer' | 'damaged', over: string): void {
    const { backup, dayOf } = this.host;
    const who = (state: GameState) => `${state.player.name}, ${dayOf(state).toLowerCase()}`;
    const there = copy === 'newer' ? 'a game from a newer version' : copy === 'damaged' ? 'a game that cannot be opened' : who(copy);
    const same = backup.follows(game);
    const ahead = typeof copy !== 'string' && copy.seed === game.seed ? game.tick - copy.tick : null;
    // Within the same part of a day both read the same, so nobody should have to look for a difference in the names.
    const far = who(game) === there ? 'a little further on' : 'further on';
    const further = !ahead ? '' : `${ahead > 0 ? 'This phone' : 'The copy'} is ${far}. `;
    const keep = (quiet: boolean) => button('back', 'Keep the copy', quiet);
    const replace = (quiet: boolean) => button('over', 'Replace it', quiet);
    this.ask(
      'replace',
      page(
        'Replace the copy?',
        `<p>Your game is not backed up yet. ${same ? ASKED[(typeof copy !== 'string' && backup.whence(copy)) || 'strange'] : 'The copy is of another game.'}</p>
         <p class="both">The copy: <b>${there}</b><br />This phone: <b>${who(game)}</b></p>`,
        // The later game is what most players want, but only they know.
        ahead !== null && ahead >= 0 ? replace(false) + keep(true) : keep(false) + replace(true),
      ),
      { back: () => this.main('Nothing was copied. The backup is as it was.'), over: () => this.now(game, over) },
      ['over'],
    );
    // In the line that is there anyway, because the lowest screens have no room for one more.
    this.say(`${further}If you replace the copy, it is gone for good.`);
  }

  private askForget(): void {
    const { backup } = this.host;
    const forget = (copy: boolean) => void this.change(backup.forget(copy), (f) => (f ? this.say(FAILED[f]) : this.main(copy ? 'The copy is deleted.' : 'The code is forgotten.')));
    this.ask(
      'forget',
      page(
        'Forget the code?',
        `<p>This phone then makes no more backups. The game on it stays.</p>
         <p class="dim">You can delete the copy as well. Otherwise it stays for half a year, for whoever has the code.</p>`,
        button('back', 'Cancel', false) + button('forget', 'Forget code') + button('delete', 'Delete copy too'),
      ),
      { back: () => this.main(), forget: () => forget(false), delete: () => forget(true) },
      ['forget', 'delete'],
    );
  }

  /** The field is at the very top: a keyboard leaves little more than that on a phone that lies on its side. */
  private typing(typed?: string): void {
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
    // This phone's own code is in it. Another one takes its place, and is not mixed with it: marked when the field is first touched, and once more by the
    // click, which sets the cursor in some browsers. After that, a tap sets the cursor as usual.
    let fresh = false;
    field.addEventListener('focus', () => {
      fresh = true;
      field.select();
    });
    field.addEventListener('click', () => {
      if (fresh) field.select();
      fresh = false;
    });
    field.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text') ?? '';
      if ('problem' in readCode(text)) return;
      e.preventDefault();
      field.value = text.trim();
    });
    field.value = typed ?? (backup.link ? showCode(backup.link.code) : '');
    this.say('Small letters are fine, and so are missing dashes.');
  }

  private get(typed: string): void {
    const read = readCode(typed);
    if ('problem' in read) return this.say(mistyped(read));
    // Or the keyboard would cover what comes next.
    (document.activeElement as HTMLElement | null)?.blur();
    void this.wait(this.host.backup.fetch(read.code)).then((r) => {
      if (!r) return;
      if ('failed' in r) {
        if (r.failed === 'newer') this.askReload(typed);
        else this.say(FAILED[r.failed]);
      }
      else this.askLoad(r.state, { code: read.code, sum: r.sum });
    });
  }

  /** A game on the home screen has no button of the browser to reload it, and a plain reload would only start what is stored on the phone. */
  private askReload(typed: string): void {
    const { here, unsaved, reload } = this.host;
    const lost = here() !== null && unsaved();
    const root = this.show(
      'newer',
      page('This is an old version', lost ? '<p>Your present game is not being saved. If you reload, it is gone.</p>' : '', button('reload', 'Reload', lost) + button('back', 'Back', !lost)),
      {
        reload: () => {
          // Nobody may be back in play by the time that the page goes.
          for (const b of root.querySelectorAll('button')) b.disabled = true;
          this.say('Getting the new version…');
          reload();
        },
        back: () => this.typing(typed),
      },
    );
    this.say(FAILED.newer);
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
    this.ask(
      'sure',
      page('Load this game?', `<p>${texts.join(' ')}</p>${other && `<p class="dim">${other}</p>`}`, button('back', 'Cancel', !game) + button('over', 'Load it', !!game)),
      {
        back: () => this.typing(),
        over: () => {
          if (game && !backup.setAside(game) && !anyway) {
            anyway = true;
            return this.say(NO_ROOM);
          }
          if (from) void this.load(state, from);
          else this.host.load(state);
        },
      },
      ['over'],
    );
  }

  /** The game first and then what the phone knows of the copy. The other way round, a phone that goes off in between would take the later copy for one of its own older game, and write over it. */
  private async load(state: GameState, { code, sum }: { code: string; sum: string }): Promise<void> {
    const { backup, keep } = this.host;
    const safe = keep(state);
    const late = new Promise<null>((done) => setTimeout(() => done(null), MOMENT));
    this.loading = true;
    const kept = await this.wait(Promise.race([safe, late]), true);
    this.loading = false;
    // Something else has come up instead: an older game that was found only now, or another tab.
    if (kept === undefined) return;
    backup.adopt(code, sum, state, kept ?? safe);
    this.host.load(state);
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
    this.say(done ? 'Copied. Keep it where you find it without this phone.' : NOT_COPYING);
  }
}

/** The game takes keys, long presses and selections for itself everywhere. In here they belong to the text. */
function keepToItself(el: HTMLElement): void {
  for (const t of ['keydown', 'keyup', 'contextmenu', 'selectstart', 'dblclick', 'touchmove']) el.addEventListener(t, (e) => e.stopPropagation());
}
