import { openSave, seal, type Saved } from '../sim/save.ts';
import type { GameState } from '../sim/types.ts';
import { isPlain, MOST_PACKED, pack, PACKED_TYPE, readUpTo, unpack } from './backupBody.ts';
import { isCode, makeCode } from './backupCode.ts';
import { NAME } from './saves.ts';

/**
 * A second copy of the game on the internet, under a code that is made here. Optional: nothing in the game waits for it, and whatever goes wrong
 * is only told to a player who looks at the page for it.
 */

export type Failure =
  | 'away' // no connection, no answer, or one that makes no sense
  | 'busy' // too many requests from here
  | 'unknown' // no copy under this code
  | 'other' // the copy is of another game, or a later one from another phone
  | 'full' // no room for new copies
  | 'refused' // too large, or not taken for a save
  | 'newer' // from a newer version of the game
  | 'damaged';

/** What the server may say, and what that means here. Anything else did not come from it. */
const WORDS: Record<string, Failure> = { busy: 'busy', unknown: 'unknown', other: 'other', full: 'full', large: 'refused', save: 'refused', type: 'refused' };

/** What this phone remembers. */
export interface Link {
  code: string;
  /** Checksum of the copy that is there, as far as this phone knows. */
  sum: string;
  /** Checksums of copies that were sent and not confirmed. One of them may have arrived all the same. */
  sent: string[];
  /** Which game the copy is of: each has a seed of its own. */
  seed: number;
  /** When the last copy was made, or null if it is one that was loaded here. */
  at: number | null;
  /** When the last one was tried. */
  tried: number;
  failed: Failure | null;
}

/** How long to wait for an answer, in ms. */
const PATIENCE = 20_000;
/** The least time between two copies that are made without being asked for. */
export const EVERY = 5 * 60_000;
/** The same after one that got no answer. Whoever has played without a connection should not wait long for a copy once there is one. */
export const EVERY_AWAY = 60_000;

type Answer = { bytes: Uint8Array<ArrayBuffer> } | { failed: Failure; sum?: string };

export class Backup {
  /** What could not be written down, in a browser that keeps nothing or is full. */
  private memory: Link | null = null;
  /** A code that was made and has not got a copy yet. Kept for the next try, because the first one may have arrived. */
  private fresh: Link | null = null;
  private last: Promise<unknown> = Promise.resolve();
  private readonly key: string;
  private readonly asideKey: string;

  constructor(private build: string, name = NAME, private ask: typeof fetch = (...a) => fetch(...a), private patience = PATIENCE) {
    this.key = `${name}/backup`;
    this.asideKey = `${name}/aside`;
  }

  /** Read anew each time, because another tab may have changed it. Null if there is no backup. */
  get link(): Link | null {
    if (this.memory) return this.memory;
    try {
      const o = JSON.parse(localStorage.getItem(this.key) ?? 'null') as Link | null;
      return o && isCode(o.code) && Array.isArray(o.sent) ? o : null;
    } catch {
      return null;
    }
  }

  private set link(link: Link | null) {
    this.memory = null;
    try {
      if (link) localStorage.setItem(this.key, JSON.stringify(link));
      else localStorage.removeItem(this.key);
    } catch {
      // Lasts as long as the page. The player has been told to write the code down.
      this.memory = link;
    }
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

  /** What keeps the copy from being renewed until the player decides: it is of another game, or another phone goes on with it. */
  stalled(state: GameState): 'game' | 'phone' | null {
    const { link } = this;
    if (!link) return null;
    return link.seed !== state.seed ? 'game' : link.failed === 'other' ? 'phone' : null;
  }

  /** Makes a code and the first copy. There is no backup before that has worked. If there is one by then, its code stays. */
  start(state: GameState): Promise<Failure | null> {
    const saved = this.wrap(state);
    return this.queue(async () => {
      // The player may have been shown that code already, so nothing may take its place. It came from another tap or another tab.
      const { link } = this;
      if (link) return link.seed === state.seed ? null : 'other';
      this.fresh ??= { code: makeCode(), sum: '', sent: [], seed: 0, at: null, tried: 0, failed: null };
      const failed = await this.put(this.fresh, saved, state.seed, true);
      if (failed) return failed;
      this.link = this.fresh;
      this.fresh = null;
      return null;
    });
  }

  /** Makes a copy now. `replace`: also over one of another game or from another phone, which the player has agreed to. */
  now(state: GameState, replace = false): Promise<Failure | null> {
    const saved = this.wrap(state);
    return this.queue(async () => {
      const link = this.link;
      if (!link) return 'unknown';
      if (!replace && link.seed !== state.seed) return 'other';
      link.tried = Date.now();
      // Before it is sent: if the answer never comes, this phone still knows the copy for its own.
      link.sent = [...link.sent, saved.sum].slice(-8);
      this.link = link;
      link.failed = await this.put(link, saved, state.seed, replace);
      // Another code may have come in the meantime, by hand or from another tab.
      if (this.link?.code === link.code) this.link = link;
      return link.failed;
    });
  }

  /** Makes a copy if there is a backup and the last one is a while ago. Goes on by itself and says nothing. */
  auto(state: GameState): void {
    const link = this.link;
    if (!link || link.failed === 'other' || Math.abs(Date.now() - link.tried) < (link.failed === 'away' ? EVERY_AWAY : EVERY)) return;
    void this.now(state).catch(() => {});
  }

  private async put(link: Link, saved: Saved, seed: number, replace: boolean): Promise<Failure | null> {
    const body = await pack(JSON.stringify(saved));
    if (body.length > MOST_PACKED) return 'refused';
    const send = (over: string) => this.call('PUT', link.code, { 'content-type': PACKED_TYPE, ...(over && { 'x-replaces': over }) }, body);
    let r = await send(link.sum);
    if ('failed' in r && r.failed === 'other' && r.sum && (replace || link.sent.includes(r.sum))) r = await send(r.sum);
    if ('failed' in r) return r.failed;
    Object.assign(link, { sum: saved.sum, sent: [], seed, at: Date.now() });
    return null;
  }

  /** Fetches a game and opens it as if it had been stored here: with the same checks and migrations. Changes nothing yet. */
  fetch(code: string): Promise<{ state: GameState; sum: string } | { failed: Failure }> {
    return this.queue(async () => {
      const r = await this.call('GET', code);
      if ('failed' in r) return { failed: r.failed };
      try {
        const saved = JSON.parse((await unpack(r.bytes))!) as Saved;
        const o = openSave(saved, this.build);
        if ('problem' in o) return { failed: o.problem };
        // Also one in which somebody has just died: the next survivor goes on from there.
        return !isPlain(o.state) ? { failed: 'damaged' } : { state: o.state, sum: saved.sum };
      } catch {
        return { failed: 'damaged' };
      }
    });
  }

  /** From here on this phone renews the copy that it has just loaded. */
  adopt(code: string, sum: string, state: GameState): void {
    this.link = { code, sum, sent: [], seed: state.seed, at: null, tried: 0, failed: null };
  }

  /** Forgets the code. With `copy` the copy goes first, and if that fails, nothing has happened. */
  forget(copy: boolean): Promise<Failure | null> {
    return this.queue(async () => {
      const link = this.link;
      if (copy && link) {
        const r = await this.call('DELETE', link.code);
        if ('failed' in r && r.failed !== 'unknown') return r.failed;
      }
      this.link = this.fresh = null;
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
