import { isSaved, MOST, openSave, SAVE_VERSION, seal, type Saved } from '../sim/save.ts';
import type { GameState } from '../sim/types.ts';
import { NAME } from './place.ts';

export { NAME };

/** Keeps the game in the browser. What a save looks like is up to `sim/save.ts`. This is about getting it onto the phone and back in one piece. */

/**
 * A place with room for two copies, which are written in turn: if one is damaged, there is still the one before. Whatever lies there may be
 * anything, or from any version.
 */
export interface Shelf {
  /** Both copies, or null for each that is missing. Fails if the place cannot be used. */
  read(): Promise<unknown[]>;
  /** Puts a copy where `choose` says, given what is there. Nobody else gets to write in between. Returns false if it said null. `strict` as in `DatabaseShelf`, where there is such a thing. */
  write(saved: Saved, choose: (there: unknown[]) => number | null, strict?: boolean): Promise<boolean>;
}

const SLOTS = [0, 1];
/** How long the browser may take to answer, in ms. Some never do. */
const PATIENCE = 8000;

function within<T>(work: Promise<T>, ms = PATIENCE): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new DOMException('no answer', 'TimeoutError')), ms)));
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const isNamed = (e: unknown, name: string) => (e as { name?: string } | null)?.name === name;

/** IndexedDB. Large, does not hold up the game, and a write that is cut off leaves the old copy as it was. */
export class DatabaseShelf implements Shelf {
  private db: Promise<IDBDatabase> | null = null;

  /** `strict` waits until the phone itself has written it down, not only the browser. That takes longer, and lasts even if the phone goes off right after. */
  constructor(private name = NAME, private patience = PATIENCE, private durability: IDBTransactionDurability = 'default') {}

  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise((done, fail) => {
      // Throws, or is missing altogether, in some private modes.
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('saves');
      r.onerror = () => fail(r.error);
      r.onsuccess = () => {
        const db = r.result;
        // The browser may shut it at any time, for example when iOS has had the page in the background, or another tab may need it changed.
        db.onclose = db.onversionchange = () => {
          db.close();
          this.db = null;
        };
        done(db);
      };
    }));
  }

  private async once<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, there: unknown[]) => T, durability: IDBTransactionDurability): Promise<T> {
    const db = await this.open();
    return new Promise((done, fail) => {
      const t = db.transaction('saves', mode, { durability });
      const store = t.objectStore('saves');
      let out: T;
      const asked = SLOTS.map((slot) => store.get(slot));
      asked.at(-1)!.onsuccess = () => {
        out = work(store, asked.map((r) => (r.result as unknown) ?? null));
        // Saves the wait for this page to come round again, which it may not.
        if (mode === 'readwrite') t.commit?.();
      };
      t.oncomplete = () => done(out);
      t.onabort = () => fail(t.error);
    });
  }

  private async run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, there: unknown[]) => T, durability = this.durability): Promise<T> {
    try {
      return await within(this.once(mode, work, durability), this.patience);
    } catch (e) {
      this.db = null;
      // Neither gets better by asking again. A connection that was lost does.
      if (isNamed(e, 'QuotaExceededError') || isNamed(e, 'TimeoutError')) throw e;
      return within(this.once(mode, work, durability), this.patience);
    }
  }

  read(): Promise<unknown[]> {
    return this.run('readonly', (_, there) => there);
  }

  write(saved: Saved, choose: (there: unknown[]) => number | null, strict = false): Promise<boolean> {
    return this.run('readwrite', (store, there) => {
      const slot = choose(there);
      if (slot !== null) store.put(saved, slot);
      return slot !== null;
    }, strict ? 'strict' : undefined);
  }

  /**
   * For a place that holds one small thing instead of a game: puts there what `work` makes of what is there, or leaves it if that gives nothing. Nobody else
   * gets to write in between. `work` may also run once more, or long after this has given up. Where there is no database, nothing can be in it.
   */
  async change(work: (there: unknown) => unknown): Promise<void> {
    if (!globalThis.indexedDB) return void work(null);
    await this.run('readwrite', (store, [there]) => {
      const next = work(there);
      if (next !== undefined) store.put(next, SLOTS[0]);
    });
  }
}

/**
 * localStorage. Small, but it writes at once, so it is done before a page that is being closed is gone. Also stands in for a database that does not
 * work.
 */
export class QuickShelf implements Shelf {
  constructor(private name = NAME) {}

  private key = (slot: number) => `${this.name}/save/${slot}`;

  private there(): unknown[] {
    return SLOTS.map((slot) => {
      const raw = localStorage.getItem(this.key(slot));
      if (raw === null) return null;
      try {
        // The state is JSON already. Wrapped up once more it would grow by a fifth.
        const end = raw.indexOf('\n');
        return { ...(JSON.parse(raw.slice(0, end)) as object), text: raw.slice(end + 1) };
      } catch {
        return 'damaged';
      }
    });
  }

  // Both do all their work before they return, which is the point.
  async read(): Promise<unknown[]> {
    return this.there();
  }

  async write({ text, ...head }: Saved, choose: (there: unknown[]) => number | null): Promise<boolean> {
    const slot = choose(this.there());
    if (slot !== null) localStorage.setItem(this.key(slot), `${JSON.stringify(head)}\n${text}`);
    return slot !== null;
  }
}

/**
 * Which copy to write over: never the best one there is. Null if there is one that this page must not overtake, because a newer version of the game
 * wrote it, or another page that has gone on since this one last looked. `bad` has the numbers of those that turned out to be damaged.
 */
export function slotFor(there: readonly unknown[], next: Saved, bad: ReadonlySet<number> = new Set()): number | null {
  const good = there.map((o) => (isSaved(o) && !bad.has(o.n) ? o : null));
  if (good.some((o) => o && (o.v > SAVE_VERSION || (o.by !== next.by && o.n >= next.n)))) return null;
  // A second try at the same copy.
  const same = good.findIndex((o) => o?.by === next.by && o.n === next.n);
  if (same >= 0) return same;
  const [a, b] = good.map((o) => o?.n ?? -1) as [number, number];
  return a <= b ? 0 : 1;
}

/** Why the game is not being saved. */
export type Trouble =
  | 'blocked' // the browser keeps nothing
  | 'full'
  | 'taken' // the game went on in another tab
  | 'newer'; // there is a save from a newer version, which must not be lost

export interface Found {
  state?: GameState;
  /** Why there is none although there may have been a game. `silent`: there is one, or a later one than `state`, but the browser does not hand it over now. */
  problem?: 'damaged' | 'newer' | 'silent';
  /** A copy was damaged that may have been the latest. */
  older?: true;
}

export const randomWord = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;

export class Saves {
  trouble: Trouble | null = null;
  onTrouble: (t: Trouble) => void = () => {};
  /** Only to tell pages apart. It is made anew each time. */
  private readonly by = randomWord().toString(36);
  /** Number of the latest save that this page knows of. */
  private n = 0;
  private bad = new Map<Shelf, Set<number>>();
  /** Places that could not be read when the game was opened, and have not been written to since. */
  private unread = new Set<Shelf>();
  private ready = false;
  /** What `load` finds, for whoever comes before it is done. */
  private opening: Promise<Found> = Promise.resolve({});
  /** Neither place could be read when the game was opened, and nothing hints at a game in them. */
  private barren = false;
  /** For a game that has taken the place of another one, until the first save of it has arrived. That one is written strictly. `kept` once that has worked, which it cannot in localStorage. */
  private firm: { kept: boolean } | null = null;
  /** The last state that was sent off, and the last that has arrived. */
  private sent = '';
  private kept = '';
  private next: Saved | null = null;
  private busy = false;
  /** What is still being written, in the slower place and in the quick one. */
  private slowly: Promise<void> = Promise.resolve();
  private quickly: Promise<void> = Promise.resolve();
  /** The save that stands for the game as it is: what this page opened, or handed over last. */
  private latest: Saved | null = null;
  /** Whether this page has saved since it last looked. Before that, the latest copy is naturally by another one. */
  private wrote = false;

  /**
   * `quick` has to write before it returns. It gets what must be safe at once, and everything if `main` fails. Games under different names know
   * nothing of each other.
   */
  constructor(private build: string, private name = NAME, private main: Shelf = new DatabaseShelf(name), private quick: Shelf = new QuickShelf(name)) {}

  /** Finds the latest game that can be read. Also makes this the page that the game goes on in, if it saves. */
  load(): Promise<Found> {
    return (this.opening = this.find());
  }

  private async find(): Promise<Found> {
    this.ready = this.wrote = this.barren = false;
    this.next = this.firm = this.latest = null;
    this.sent = this.kept = '';
    this.unread.clear();
    const errors: unknown[] = [];
    const all = await Promise.all([this.main, this.quick].map(async (shelf) => {
      try {
        return (await shelf.read()).filter((o) => o !== null).map((saved) => ({ shelf, saved, n: isSaved(saved) ? saved.n : -1 }));
      } catch (e) {
        errors.push(e);
        this.unread.add(shelf);
        return [];
      }
    }));
    this.bad.clear();
    const copies = all.flat().sort((a, b) => b.n - a.n);
    const last = this.last();
    // Counts on from what cannot be read as well. Once it can, what is played from here on is still the latest.
    this.n = Math.max(0, last ?? 0, ...copies.map((c) => c.n));
    this.trouble = errors.length === 2 ? 'blocked' : null;
    this.ready = true;
    let found: Found = {};
    let at = -1;
    const damaged: typeof copies = [];
    for (const c of copies) {
      const o = openSave(c.saved, this.build);
      if ('state' in o) {
        found = { state: o.state };
        this.latest = c.saved as Saved;
        at = c.n;
        break;
      }
      if (o.problem === 'newer') {
        this.trouble = 'newer';
        return { problem: 'newer' };
      }
      damaged.push(c);
      this.bad.set(c.shelf, (this.bad.get(c.shelf) ?? new Set()).add(c.n));
    }
    // One that is past telling its number counts as well. Those behind the one that was opened do not matter.
    const garbage = copies.some((c) => c.n < 0);
    // Without the number of the last save, a place that fails may have a later one. If both fail at once, the browser just keeps nothing.
    const later = last === null ? errors.length === 1 || errors.some((e) => isNamed(e, 'TimeoutError')) : last > Math.max(0, at);
    this.barren = errors.length === 2 && !later;
    if (this.unread.has(this.main) && later) return { ...found, problem: 'silent' };
    if (found.state) return damaged.some((c) => c.n > at) || garbage ? { ...found, older: true } : found;
    return copies.length ? { problem: 'damaged' } : {};
  }

  /**
   * Number of the last save that was tried here, by any page. It is kept apart from the saves, so that it is known what is missing if the database
   * cannot be read. 0 if there was none, null if there is no telling.
   */
  private last(): number | null {
    try {
      const n = Number(localStorage.getItem(`${this.name}/last`) ?? 0);
      return Number.isInteger(n) && n >= 0 && n < MOST ? n : null;
    } catch {
      return null;
    }
  }

  /** Before the save itself, so that it is never behind. */
  private count(): void {
    this.n++;
    try {
      localStorage.setItem(`${this.name}/last`, `${Math.max(this.n, this.last() ?? 0)}`);
    } catch {
      // Then a failing database is taken to have a later game.
    }
  }

  /**
   * Keeps the game as it is now. Takes a moment of this frame to write it out as text. The rest goes on by itself. `last` is for a page that may be
   * gone right after this.
   */
  save(state: GameState, last = false): void {
    if (!this.ready || this.trouble === 'taken' || this.trouble === 'newer') return;
    const saved = seal(state, this.n + 1, this.by, this.build);
    if (saved.text === this.kept || (saved.text === this.sent && !last)) return;
    this.sent = saved.text;
    this.latest = saved;
    this.count();
    this.wrote = true;
    if (last) this.quickly = this.put(this.quick, saved).catch(() => {});
    // If the phone is slow, only the latest one waits.
    this.next = saved;
    if (!this.busy) this.slowly = this.drain();
  }

  /** Keeps the game as `save` does with `last`, and says whether this state is safe on the phone. One of the two places is enough: the next start looks into both. */
  async sure(state: GameState): Promise<boolean> {
    this.save(state, true);
    if (!this.ready || this.trouble === 'taken' || this.trouble === 'newer') return false;
    const { sent } = this;
    await this.quickly;
    // It gives up by itself if the browser does not answer.
    if (this.kept !== sent) await this.slowly;
    return this.kept === sent;
  }

  /**
   * Keeps a game that takes the place of the one before, and says whether it is there to stay, so that no start can come back with the game before. Only a strict write to the database is. Where that
   * does not work the game goes to localStorage, which the browser writes down when it likes. A browser that never kept anything has no game before. May take long if the browser does not answer.
   * `spared` says whether a game that is found on the phone only now is in safety.
   */
  async replace(state: GameState, spared: () => boolean = () => false): Promise<boolean> {
    if (!this.ready) {
      const { state: other, problem } = await this.opening;
      // The player is offered that one, or asked about it, and has not agreed to lose it.
      if (problem === 'silent' || (other && !spared())) return false;
    }
    const firm = (this.firm = { kept: false });
    // Also if it is the same as the last one that was kept: that may not be on the disk yet.
    this.sent = this.kept = '';
    this.save(state);
    await this.slowly;
    return firm.kept || this.empty;
  }

  /** This browser has never kept anything, so no start can come back with an older game. */
  private get empty(): boolean {
    return this.barren && this.unread.size === 2 && this.trouble === 'blocked';
  }

  /**
   * Whether the game as it is now is there to stay, so that no start can come back with an older one. Everything that is written by `save` goes by itself and as quickly as ever. This then
   * writes the same save once more, strictly and in its own place, so it takes nothing from another tab either. For a state that has been saved or opened just now, or that whoever called `load` saves as
   * soon as that is done. May take long, like `replace`.
   */
  async firmly(state: GameState): Promise<boolean> {
    const { seed, tick } = state;
    if (!this.ready) {
      // Somebody new may be in play before a slow browser has said that there is no game yet. Nothing was saved until then.
      await this.opening;
      if (!this.wrote) return this.empty;
    }
    const { latest } = this;
    if (!latest || this.trouble === 'newer') return this.empty;
    if (this.wrote && seal(state, 0, '', this.build).text !== latest.text) return false;
    await this.slowly;
    // A page that the browser has put to sleep wakes up with its patience at an end, although the answer is there.
    for (let i = 0; i < 2; i++) {
      try {
        return await this.settle(latest, seed, tick);
      } catch {
        // Once more, or not at all.
      }
    }
    return this.empty;
  }

  private async settle(mine: Saved, seed: number, tick: number): Promise<boolean> {
    const bad = this.bad.get(this.main);
    const [top] = (await this.main.read()).filter(isSaved).filter((o) => !bad?.has(o.n)).sort((a, b) => b.n - a.n);
    let best = mine;
    if (top && top.n >= mine.n && !(top.n === mine.n && top.by === mine.by)) {
      // The game has gone on meanwhile, here or in another tab. That is as good, if it is the same game.
      const o = openSave(top, this.build);
      if (!('state' in o) || o.state.seed !== seed || o.state.tick < tick) return false;
      best = top;
    }
    if (!(await this.main.write(best, (there) => slotFor(there, best, bad), true))) return false;
    this.unread.delete(this.main);
    return true;
  }

  private async drain(): Promise<void> {
    this.busy = true;
    while (this.next) {
      const saved = this.next;
      this.next = null;
      await this.keep(saved);
    }
    this.busy = false;
  }

  private async put(shelf: Shelf, saved: Saved, strict = false): Promise<void> {
    if (await shelf.write(saved, (there) => slotFor(there, saved, this.bad.get(shelf)), strict)) {
      this.kept = saved.text;
      this.unread.delete(shelf);
    } else if (this.unread.has(shelf)) {
      // Not another tab, but a game that was there all the time. The player does not know of it, so it stays, and this one has to go elsewhere.
      throw new Error('there is a game here that could not be read before');
    } else this.tell('taken');
  }

  private async keep(saved: Saved): Promise<void> {
    let full = false;
    const { firm } = this;
    for (const shelf of [this.main, this.quick]) {
      try {
        await this.put(shelf, saved, firm !== null);
        if (this.trouble === 'taken') return;
        this.trouble = null;
        if (firm && shelf === this.main) firm.kept = true;
        if (this.firm === firm) this.firm = null;
        return;
      } catch (e) {
        full ||= isNamed(e, 'QuotaExceededError');
      }
    }
    this.tell(full ? 'full' : 'blocked');
  }

  private tell(t: Trouble): void {
    if (this.trouble === t || this.trouble === 'taken') return;
    this.trouble = t;
    this.onTrouble(t);
  }

  /** Looks whether the game has gone on in another tab. For a page that comes back to the front. */
  async check(): Promise<void> {
    if (!this.ready) return;
    for (const shelf of [this.main, this.quick].filter((o) => !this.unread.has(o))) {
      const there = await shelf.read().catch(() => []);
      if (there.some((o) => isSaved(o) && !this.bad.get(shelf)?.has(o.n) && o.by !== this.by && (this.wrote ? o.n >= this.n : o.n > this.n))) this.tell('taken');
    }
  }

  /** Tells the other tabs that the game goes on in this one. They stop at once. */
  claim(): void {
    try {
      localStorage.setItem(`${this.name}/open`, this.by);
    } catch {
      // They find out when they next save.
    }
  }

  /** What another tab has just written to localStorage. */
  heard(key: string | null, value: string | null): void {
    if (key === `${this.name}/open` && value !== null && value !== this.by) this.tell('taken');
  }
}

/**
 * Asks the browser not to clear the saves when the phone runs short of room. Most decide that by themselves. Firefox would put a question to the
 * player, and there is no way to find out beforehand except by which browser it is.
 */
export async function askToStay(): Promise<void> {
  try {
    if (!navigator.storage?.persist || (await navigator.storage.persisted())) return;
    const answer = await navigator.permissions.query({ name: 'persistent-storage' }).then((p) => p.state, () => 'prompt');
    if (answer === 'granted' || (answer === 'prompt' && !CSS.supports('-moz-appearance', 'none'))) await navigator.storage.persist();
  } catch {
    // Then they stay as long as the browser likes.
  }
}
