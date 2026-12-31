import { openSave, seal, type Saved } from '../sim/save.ts';
import type { GameState } from '../sim/types.ts';
import { isPlain, MOST_PACKED, pack, PACKED_TYPE, readUpTo, unpack } from './backupBody.ts';
import { isCode, makeCode } from './backupCode.ts';
import { DatabaseShelf, NAME } from './saves.ts';

/**
 * A second copy of the game on the internet, under a code that is made here. Optional: nothing in the game waits for it, and whatever goes wrong
 * is only told to a player who looks at the page for it.
 */

export type Failure =
  | 'away' // no connection, no answer, or one that makes no sense
  | 'busy' // too many requests from here
  | 'unknown' // no copy under this code
  | 'gone' // this phone has no code any more, or another one than it had a moment ago
  | 'other' // the copy is of another game, or one that this phone does not know
  | 'full' // no room for new copies
  | 'refused' // too large, or not taken for a save
  | 'newer' // from a newer version of the game
  | 'damaged';

/** What the server may say, and what that means here. Anything else did not come from it. */
const WORDS: Record<string, Failure> = { busy: 'busy', unknown: 'unknown', other: 'other', full: 'full', large: 'refused', save: 'refused', type: 'refused' };

/** What this phone remembers. */
export interface Link {
  code: string;
  /** Checksum of the copy that is there, as far as this phone knows. Empty if it does not, or if its own game may not be on the disk: see `Backup.keep`. */
  sum: string;
  /** Checksums of the copies that were sent before that, the latest at the end. Any of them may be the one that is there, if an answer got lost. */
  sent: string[];
  /** Of which game each of these is, and when in it. What is missing here comes from an older version. */
  of?: Record<string, Moment>;
  /** Which game the copy is of: each has a seed of its own. */
  seed: number;
  /** When the last copy was made, or null if it is one that was loaded here. */
  at: number | null;
  /** When the last one was tried. */
  tried: number;
  failed: Failure | null;
  /** When in its game the copy was made (`GameState.tick`). A game that is earlier than this has come back from before. Missing in notes of older versions. */
  tick?: number;
  /** The copy was loaded here, but it is not certain that this phone has kept its game. */
  loaded?: true;
  /** What was written down before this, by `n`, may know of copies that this phone must not take for its own any more. */
  from?: number;
}

/** What tells two states apart, and which is the later one if they are of the same game. */
type Moment = Pick<GameState, 'seed' | 'tick'>;
/** Copies by their checksums, as in a link. */
type Copies = Pick<Link, 'sum' | 'sent' | 'of'>;
/** The same in any note: there may be none. */
type Some = Partial<Copies>;
const isBehind = (game: Moment, link: Link) => game.seed === link.seed && link.tick !== undefined && game.tick < link.tick;

/** Why the copy is not renewed. */
export type Stalled =
  | 'game' // it is of another game
  | 'loaded' // it was loaded here, but the game on this phone is not that one, or an earlier one
  | 'older' // it is further on than the game on this phone, which has come back from before
  | 'unsure' // it was loaded here, and it is not certain that this phone has kept it
  | 'strange'; // this phone does not know it

/**
 * What is written down, in two places: a link, or without one only `n`, which says that the code was forgotten. It then keeps an older link in the other place from
 * coming back. `fresh` is a code that was made and has no copy yet, as far as that place knows. It is kept for the next try, because the first one may have arrived. With it stand the checksums of
 * the copies that were sent under it (`sent`, `of`), as in a link: the place may be behind, and there may be a later copy under this code that it never heard of.
 *
 * How the two places come together (`Backup.secure`), and what this phone may replace without asking:
 * - `n`: the higher one is the later note, and wins. What the player chooses always gets a higher one.
 *   Except that a new code from a visit in which this phone knew of nothing (`n` is 0) is not undone by an older note without a backup: the player may have been shown it.
 * - The checksums (`sum`, `sent`) of both are put together if both have the same code. Knowing one means that this copy may go without a question.
 * - `from`: except those in a note whose `n` is not higher than this. The player went back to an earlier game, loaded a copy, or turned the backup on where there was a copy that nobody here knew.
 * - `went`: when each game was, by its seed, as the player went on with it while the other place did not answer. That place may know of a later copy of the game, which then no longer counts, and nothing
 *   here would show that. So this is applied to its note before anything else.
 * - `Backup.loose` is in neither place: copies that only the open page may replace.
 */
type Note = { n: number; fresh?: string; went?: Record<string, number> } & Partial<Link>;

/** The place that is there after the phone went off without warning. The browser writes localStorage down when it likes, IndexedDB at once if asked to. */
export interface Vault {
  /** Puts there what `work` makes of what is there, or leaves it if that gives nothing. Nobody else gets to write in between. */
  change(work: (there: unknown) => unknown): Promise<void>;
}

/** How long to wait for an answer, in ms. */
const PATIENCE = 20_000;
/** The same for the browser's database, before a copy goes out without it. */
const VAULT_PATIENCE = 3000;
/** The same for the game to be on the disk. */
const GAME_PATIENCE = 3000;
/** How many of its copies a phone knows again. Whoever plays without a connection sends one a minute at most, and the last that arrived must still be among them. */
const KNOWN = 200;
/** The least time between two copies that are made without being asked for. */
export const EVERY = 5 * 60_000;
/** The same after one that got no answer. Whoever has played without a connection should not wait long for a copy once there is one. */
export const EVERY_AWAY = 60_000;

type Answer = { bytes: Uint8Array<ArrayBuffer> } | { failed: Failure; sum?: string };

const isLink = (o: Partial<Link>): o is Link => isCode(o.code ?? '') && Array.isArray(o.sent);
/** Whatever lies there may be damaged, or from a version that did not count yet. */
function noteIn(o: unknown): Note {
  const { n, fresh, went, ...link } = (o ?? {}) as Partial<Note>;
  const { sent, of, from } = link;
  return { n: Number.isFinite(n) ? n! : 0, ...(went && { went }), ...(isLink(link) ? link : isCode(fresh ?? '') && { fresh, sent: Array.isArray(sent) ? sent : [], ...(of && { of }), ...(from !== undefined && { from }) }) };
}
const codeOf = (o: Omit<Note, 'n'>) => o.code ?? o.fresh;
const isEmpty = (o: Omit<Note, 'n'>) => !codeOf(o);
/** What comes of it within a moment, or false. Timers that ran out while the page was asleep say nothing, so it then gets another moment. */
async function soon(work: Promise<boolean>): Promise<boolean> {
  for (;;) {
    const since = performance.now();
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), GAME_PATIENCE)));
    const done = await Promise.race([work, late]).finally(() => clearTimeout(timer));
    if (done !== null) return done;
    if (performance.now() - since < 2 * GAME_PATIENCE) return false;
  }
}
/** Every copy that any of them knows, the latest at the end. */
function known(...links: Some[]): Pick<Link, 'sent' | 'of'> {
  const sent = [...new Set(links.flatMap((l) => [...(l.sent ?? []), l.sum ?? '']))].filter(Boolean).slice(-KNOWN);
  const of = Object.entries(Object.assign({}, ...links.map((l) => l.of)) as Record<string, Moment>).filter(([sum]) => sent.includes(sum));
  return { sent, of: Object.fromEntries(of) };
}
const copyOf = (sum: string, { seed, tick }: Moment): Copies => ({ sum, sent: [], of: { [sum]: { seed, tick } } });
const isLater = (copy: Moment, game: Moment) => copy.seed === game.seed && copy.tick > game.tick;
/** What a phone may still count as its own when the player goes on with this game: no copy that is later. The same note if that takes nothing away. */
function goneBack(note: Note, game: Moment): Note {
  if (!note.sent) return note;
  const behind = isLink(note) && isBehind(game, note);
  // Of those that an older version sent it is not known when they were made.
  const sent = note.sent.filter((sum) => (note.of?.[sum] ? !isLater(note.of[sum], game) : !behind));
  if (behind ? !note.sum && note.failed === 'other' && sent.length === note.sent.length : sent.length === note.sent.length) return note;
  return { ...note, ...known({ sum: behind ? '' : note.sum, sent, of: note.of }), ...(behind && { sum: '', failed: 'other' as const }) };
}

export class Backup {
  /** What could not be written down, in a browser that keeps nothing or is full. */
  private memory: Note | null = null;
  /** One request after the other. At the head, what this phone knows is put together from both places. */
  private last: Promise<unknown>;
  /** The other place has been read since the page was opened. From then on localStorage has the latest, because only a browser that ends forgets. */
  private met = false;
  /** The other place did not answer in time, so nothing waits for it any more until it does. */
  private slow = false;
  /**
   * Checksums of copies that were sent while it was not certain that their game is on the disk. For as long as this page is open it has a game that is at least as new, so it may replace them. They are not
   * written down: a phone that goes off may come back with an older game, and must then ask.
   */
  private loose: Copies[] = [];
  /** A code that this page has made and that has no copy yet. It may be written down nowhere, for the same reason. */
  private made: string | null = null;
  /**
   * Puts the game on the disk to stay, and says whether that has worked: only then can this phone not come back with an older one. The checksum of a copy is written down after that and not
   * before, because a phone that knows a copy replaces it without asking.
   */
  keep: (state: GameState) => Promise<boolean> = async () => true;
  /** Checksum of the copy that was in the way of the last one sent, in the server's words. */
  private inTheWay = '';
  private readonly key: string;
  private readonly asideKey: string;

  constructor(
    private build: string, name = NAME, private ask: typeof fetch = (...a) => fetch(...a), private patience = PATIENCE,
    // Not where the game is, or saving would wait for it.
    private vault: Vault = new DatabaseShelf(`${name}/backup`, VAULT_PATIENCE, 'strict'),
  ) {
    this.key = `${name}/backup`;
    this.asideKey = `${name}/aside`;
    this.last = this.secure(false);
  }

  /** Read anew each time, because another tab may have changed it. */
  private get here(): Note {
    if (this.memory) return this.memory;
    try {
      return noteIn(JSON.parse(localStorage.getItem(this.key) ?? 'null'));
    } catch {
      return { n: 0 };
    }
  }

  private set here(note: Note) {
    this.memory = null;
    try {
      localStorage.setItem(this.key, JSON.stringify(note));
    } catch {
      // Lasts as long as the page, unless the other place takes it. The player has been told to write the code down.
      this.memory = note;
    }
  }

  /** Null if there is no backup. */
  get link(): Link | null {
    const { here } = this;
    return isLink(here) ? here : null;
  }

  /**
   * Writes it down in both places. `chosen` if the player wants it so. Anything else does not count as later than what the other place may hold, as long as that
   * has not been read: this page may know an older code only. With `anew` nothing counts any more that was known of the copies before.
   */
  private write(note: Omit<Note, 'n'>, chosen: boolean, anew = false): Promise<void> {
    const later = chosen || this.met;
    // By the clock, so that it is later than what a phone that went off no longer knows of, and counted on if somebody has set that back.
    const n = later ? Math.max(Date.now(), this.here.n + 1) : this.here.n;
    // The other place may have answered since the note was read, and has then left its mark here.
    const { went, from } = this.here;
    this.here = { ...note, n, went, ...(!isEmpty(note) && { from: anew ? n : from }) };
    return this.secure(later);
  }

  /** Makes both places the same, by the later one, once the other place has been told of the games that have gone back (`went`). `mine`: that is what this page has just written. Never fails, and waits once for a browser that does not answer. */
  private async secure(mine: boolean): Promise<void> {
    const done = this.vault.change((there) => {
      this.met = true;
      const [{ went = {}, ...a }, old] = [this.here, noteIn(there)];
      const b = Object.entries(went).reduce((o, [seed, tick]) => goneBack(o, { seed: Number(seed), tick }), old);
      const cut = b !== old;
      // Between two of the same age the one that knows of a code wins: one from a visit in which this phone knew of nothing has no number.
      const wins = mine || (isEmpty(a) ? a.n > b.n : a.n >= b.n || (!!a.fresh && !a.n && !isLink(b)));
      // Most phones have no backup, and nothing to write down.
      if (!a.n && !b.n && isEmpty(a) && isEmpty(b)) return undefined;
      const note: Note = wins ? { ...a, n: mine || cut || a.n < b.n ? Math.max(a.n, b.n + 1) : a.n } : { ...b, n: cut ? b.n + 1 : b.n };
      const counts = (wins ? b : a).n > (note.from ?? -1);
      if (codeOf(a) && codeOf(a) === codeOf(b) && counts) Object.assign(note, wins ? known(b, a) : known(a, b));
      // If this does not get there in the end, what is there now must not count the next time.
      if (cut || (wins && a.from !== undefined && a.from === a.n)) note.from = note.n;
      delete note.went;
      this.here = note;
      return note;
    }).then(() => {
      this.slow = false;
      // Forgotten for good, and not even that is left here.
      if (isEmpty(this.here) && !this.memory) localStorage.removeItem(this.key);
    }).catch((e: unknown) => {
      this.slow = (e as { name?: string } | null)?.name === 'TimeoutError';
    });
    if (!this.slow) await done;
  }

  /** Whether the copy is of this game, so that it may be replaced without asking. */
  follows = (state: GameState): boolean => this.link?.seed === state.seed;

  /** One request after the other, so that a slow one never undoes a later one. */
  private queue<T>(work: () => Promise<T>): Promise<T> {
    const done = this.last.then(work);
    this.last = done.catch(() => {});
    return done;
  }

  /** As it leaves the phone. The counter and the name of the page belong to the copies that are kept here, and nobody else needs them. */
  private wrap = (state: GameState) => seal(state, 0, '', this.build);

  /** What keeps the copy from being renewed until the player decides. */
  stalled(state: Moment): Stalled | null {
    const { link } = this;
    if (!link) return null;
    const behind = isBehind(state, link);
    if (link.loaded && (behind || link.seed !== state.seed)) return 'loaded';
    if (link.seed !== state.seed) return 'game';
    return behind ? 'older' : link.failed !== 'other' ? null : link.loaded ? 'unsure' : 'strange';
  }

  /** What this phone can say of a copy that it asks about: it was loaded here, or its game was here before. */
  whence(copy: Moment): 'loaded' | 'here' | null {
    const { link } = this;
    return !link || link.seed !== copy.seed || link.tick !== copy.tick ? null : link.loaded ? 'loaded' : 'here';
  }

  /**
   * The player goes on with this game. If it is an earlier one than the copy, this phone no longer counts that as its own: once the game has been played for longer, nothing else would show that the
   * two have gone different ways. `mine` says whether this page keeps the game, and not another tab, which may have the later one.
   */
  goOn({ seed, tick }: Moment, mine: () => Promise<boolean>): void {
    const game = { seed, tick };
    const before = this.here;
    const after = goneBack(before, game);
    const less = after !== before;
    if (this.met && !less) return;
    // The other place may know of a later copy. It hears of this as soon as it answers, in this visit or another one.
    const went = this.met ? before.went : { ...before.went, [seed]: Math.min(tick, before.went?.[seed] ?? tick) };
    // At once, because the page may be gone before anything else is known, and the next one opens a game that has gone on.
    this.here = { ...after, went, ...(less && { from: before.n }) };
    const mark = JSON.stringify(this.here);
    const taken = mine().then((o) => !o);
    void this.queue(async () => {
      // If that takes long, it is better to ask once without need than never.
      if (await soon(taken)) {
        if (JSON.stringify(this.here) === mark) this.here = before;
        return;
      }
      this.loose = this.loose.filter((o) => !isLater(o.of![o.sum]!, game));
      // A copy that was on its way may have been written down since.
      const { here } = this;
      const now = goneBack(here, game);
      await this.write(now, false, less || now !== here);
    });
  }

  /**
   * Makes a code and the first copy. There is no backup before that has worked. If there is one by then, its code stays. Gives `other` if the backup is on but the copy is not of this game as it is
   * now: the player is then asked before it is replaced, as ever.
   */
  start(state: GameState): Promise<Failure | null> {
    const saved = this.wrap(state);
    const { seed, tick } = state;
    const copy = copyOf(saved.sum, state);
    const safe = this.keep(state);
    return this.queue(async () => {
      // The player may have been shown that code already, so nothing may take its place. It came from another tap, another tab or the other place.
      const there = () => (this.stalled({ seed, tick }) ? 'other' : null);
      if (this.link) return there();
      const code = this.here.fresh ?? (this.made ??= makeCode());
      const sure = await soon(safe);
      // Before it is sent, as in `now`: if the answer never comes, or the phone forgets that it did, this is what it still knows its copy by.
      if (sure) await this.write({ fresh: code, ...known(this.here, ...this.loose, copy) }, false);
      if (this.link) return there();
      // The code alone says nothing about what lies under it: a phone that went off may have forgotten that there is a backup already. So only what it has sent may go, and that only for the same game.
      this.loose.push(copy);
      const { fresh, sent = [], of = {} } = this.here;
      const own = fresh === code ? sent.filter((sum) => of[sum]?.seed === seed && !isLater(of[sum], { seed, tick })) : [];
      const link: Link = { code, sum: '', ...known({ sent: own, of }), seed, at: null, tried: 0, failed: null };
      const failed = await this.put(link, saved, { seed, tick }, sure);
      if (failed && failed !== 'other') return failed;
      if (this.link) return there();
      this.made = null;
      // If there is a copy that this phone does not know, it stays that way, whatever the other place says later: the player is about to be asked.
      await this.write({ ...link, failed, ...(sure && known(link, ...this.loose.splice(0))) }, true, failed !== null);
      if (!sure) this.follow(code, saved.sum, safe);
      return failed;
    });
  }

  /** Makes a copy now. `over`: in the place of the one with this checksum and of no other, which the player has agreed to. Empty if there was none any more. */
  now(state: GameState, over?: string): Promise<Failure | null> {
    const saved = this.wrap(state);
    const { seed, tick } = state;
    const copy = copyOf(saved.sum, state);
    const safe = this.keep(state);
    return this.queue(async () => {
      const sure = await soon(safe);
      const before = this.link;
      if (!before) return 'gone';
      if (over === undefined && (before.seed !== seed || isBehind({ seed, tick }, before))) return 'other';
      this.loose.push(copy);
      // Before it is sent: if the answer never comes, this phone still knows the copy for its own. The game is at least as new as all that were sent from this page.
      await this.write({ ...before, tried: Date.now(), ...(sure && known(before, ...this.loose.splice(0))) }, false);
      // Another code may have come in the meantime, by hand or from another tab, or the one that is there has been forgotten. The same goes for after.
      const link = this.link;
      if (link?.code !== before.code) return 'gone';
      link.failed = await this.put(link, saved, { seed, tick }, sure, over);
      const there = this.link;
      // Another tab may have sent one meanwhile, and without the other place nothing else would bring the two together.
      if (there?.code === link.code) await this.write({ ...link, ...known(link, there) }, false);
      if (!sure) this.follow(link.code, saved.sum, safe);
      return link.failed;
    });
  }

  /** The game of a copy was not on the disk in time. Once it is, that copy and those before it count like any other. Nothing waits for that. */
  private follow(code: string, sum: string, safe: Promise<boolean>): void {
    void safe.then(async (sure) => {
      if (!sure) return;
      await this.queue(async () => {
        const { link } = this;
        const at = this.loose.findIndex((o) => o.sum === sum);
        if (link?.code !== code || at < 0) return;
        await this.write({ ...link, ...known(link, ...this.loose.splice(0, at + 1)) }, false);
      });
    }).catch(() => {});
  }

  /** Makes a copy if there is a backup and the last one is a while ago. Goes on by itself and says nothing. */
  auto(state: GameState): void {
    const link = this.link;
    if (!link || this.stalled(state) || Math.abs(Date.now() - link.tried) < (link.failed === 'away' ? EVERY_AWAY : EVERY)) return;
    void this.now(state).catch(() => {});
  }

  /** `over` as in `now`. */
  private async put(link: Link, saved: Saved, { seed, tick }: Moment, sure: boolean, over?: string): Promise<Failure | null> {
    const body = await pack(JSON.stringify(saved));
    if (body.length > MOST_PACKED) return 'refused';
    const send = (over: string) => this.call('PUT', link.code, { 'content-type': PACKED_TYPE, ...(over && { 'x-replaces': over }) }, body);
    const { sent, of = {} } = known(link, ...this.loose);
    // Not one that is later than this game, nor one of another game, which can be if the answer got lost.
    const own = sent.filter((sum) => !of[sum] || (of[sum].seed === seed && !isLater(of[sum], { seed, tick })));
    let r = await send(over ?? link.sum);
    if ('failed' in r && r.failed === 'other' && r.sum && over === undefined && own.includes(r.sum)) r = await send(r.sum);
    this.inTheWay = ('failed' in r && r.sum) || '';
    if ('failed' in r) return r.failed;
    Object.assign(link, { sum: sure ? saved.sum : '', seed, tick, at: Date.now() });
    delete link.loaded;
    return null;
  }

  /**
   * Fetches a game and opens it as if it had been stored here: with the same checks and migrations. Changes nothing yet. `sum` is for `now`. Of a copy that cannot
   * be opened it is only the best guess: if it is wrong, nothing is replaced, and the server says which one is there.
   */
  fetch(code: string): Promise<{ state: GameState; sum: string } | { failed: Failure; sum?: string }> {
    return this.queue(async () => {
      const r = await this.call('GET', code);
      if ('failed' in r) return { failed: r.failed };
      let saved: Saved | null = null;
      const not = (failed: Failure) => ({ failed, sum: this.inTheWay || String(saved?.sum ?? '') });
      try {
        saved = JSON.parse((await unpack(r.bytes))!) as Saved;
        const o = openSave(saved, this.build);
        if ('problem' in o) return not(o.problem);
        // Also one in which somebody has just died: the next survivor goes on from there.
        return !isPlain(o.state) ? not('damaged') : { state: o.state, sum: saved.sum };
      } catch {
        return not('damaged');
      }
    });
  }

  /**
   * From here on this phone goes on with this code, and renews the copy that it has just loaded. `safe` says whether that game is there to stay on the phone. If that is not known yet, the
   * checksum follows, and any copy waits for it. Without the checksum the player is asked before that copy is replaced: a phone that comes back with an older game must not do so by itself.
   */
  adopt(code: string, sum: string, state: GameState, safe: boolean | Promise<boolean> = true): void {
    this.loose = [];
    const link: Link = { code, sum: '', sent: [], seed: state.seed, tick: state.tick, at: null, tried: 0, failed: null };
    const copy = copyOf(sum, state);
    void this.write(safe === true ? { ...link, ...copy } : { ...link, loaded: true }, true, true);
    if (typeof safe === 'boolean') return;
    void this.queue(async () => {
      if (!(await safe)) return;
      if (this.link?.code !== code) return;
      // Another one may have come meanwhile, or this one has been forgotten.
      const { loaded: _, ...link } = this.link;
      await this.write({ ...link, ...known(link, copy), sum }, true);
    });
  }

  /** Forgets the code. With `copy` the copy goes first, and if that fails, nothing has happened. */
  forget(copy: boolean): Promise<Failure | null> {
    return this.queue(async () => {
      const link = this.link;
      if (copy && link) {
        const r = await this.call('DELETE', link.code);
        if ('failed' in r && r.failed !== 'unknown') return r.failed;
      }
      await this.write({}, true);
      return null;
    });
  }

  private async call(method: string, code: string, headers: Record<string, string> = {}, body?: Uint8Array<ArrayBuffer>): Promise<Answer> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), this.patience);
    try {
      const r = await this.ask('/api/backup', {
        method, body, signal: stop.signal, headers: { ...headers, authorization: `Bearer ${code}` },
        cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      });
      const bytes = await readUpTo(r.body, MOST_PACKED);
      if (!bytes) return { failed: 'away' };
      if (method === 'GET' && r.ok && r.headers.get('content-type') === PACKED_TYPE) return { bytes };
      // The page of a hotel's network may stand here instead, also with a 200.
      const said = JSON.parse(new TextDecoder().decode(bytes)) as { ok?: unknown; error?: string; sum?: unknown };
      if (method !== 'GET' && r.ok && said.ok === true) return { bytes };
      const failed = !r.ok && Object.hasOwn(WORDS, said.error ?? '') ? WORDS[said.error!]! : 'away';
      return typeof said.sum === 'string' ? { failed, sum: said.sum } : { failed };
    } catch {
      return { failed: 'away' };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Puts a game away before another one takes its place. There is room for one. Returns false if the browser does not keep it. */
  setAside(state: GameState): boolean {
    try {
      localStorage.setItem(this.asideKey, JSON.stringify(this.wrap(state)));
      return true;
    } catch {
      return false;
    }
  }

  /** The game that was put away last. */
  aside(): GameState | null {
    try {
      const o = openSave(JSON.parse(localStorage.getItem(this.asideKey) ?? 'null'), this.build);
      return 'state' in o ? o.state : null;
    } catch {
      return null;
    }
  }
}
