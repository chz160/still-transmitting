import type { GameState } from '../sim/types.ts';
import { dayOf } from '../sim/systems/time.ts';
import { GEAR, MOST_MOMENTS, PLAYS_VERSION, playIn, type Moment, type Play, type What } from './playsBody.ts';

/**
 * Tells the Worker how far games get, unless the player has switched that off: "Play statistics" in docs/ARCHITECTURE.md. Nothing in the game waits for it or knows how it went. It reads the state of the
 * game and never changes it, and it goes by that state and not by events, so that a moment that was missed is found with the next look.
 */

/** Where players play. From any other address nothing is sent and nothing is written down: not from a build on somebody's own machine, nor from one in the same network. */
export const LIVE = ['stilltransmitting.com', 'still-transmitting-preview.chz160.workers.dev', 'still-transmitting.chz160.workers.dev'];

/** `robot` for a browser that a program steers, as in the tests, also when they look at the live address. `asked` is for the test that is about this. */
export const maySend = (at: { host: string; robot: boolean; map: string; scene: boolean; asked: boolean }): boolean => !at.scene && (at.asked || (LIVE.includes(at.host) && !at.robot && at.map === 'island'));

const KEY = 'plays';
/** Times in seconds. */
const RULES = {
  /** Between two looks at the game in play. */
  look: 1,
  /** With nothing new but the time. */
  every: 600,
  /** After something has happened, so that what comes together goes together. */
  soon: 10,
  /** After a try that did not work. */
  again: 120,
  /** Where no game is played, each try that fails doubles that, up to this. */
  seldom: 3600,
  /** The least between two messages because the page goes away, if nothing has happened. */
  leaving: 60,
  /** Less than this is not worth a message. */
  worth: 15,
  /** How long an answer may take. */
  patience: 20,
  /** After the start, before what is left from the last time goes out. */
  start: 5,
  /** A page that lies open without a touch counts for this long. */
  idle: 180,
  /** What one picture may count for: a longer gap is a phone that was away. */
  gap: 1,
  /** Pictures are counted over about this long, and it takes the other to say anything. */
  frames: 60,
  enough: 3,
} as const;
/** Longer than this, in ms, is a load and says nothing about the phone. */
const STALL = 400;
/** Games that a phone remembers. The ones after that are forgotten, sent or not. */
const GAMES = 8;
/** Moments that come once for each survivor stop here, so that there is always room for those that come once in a game. */
const REPEATED = 36;
const EACH: readonly What[] = ['taken', 'death', 'next'];

/** What lies on the phone about a game. `seed` tells it which game that is, and stays here. */
interface Kept {
  seed: number;
  /** Seconds and moments that have arrived. */
  got: [seconds: number, moments: number];
  play: Play;
}
const secondsOf = (p: Play) => p.play + p.pages;
const isKept = (o: unknown): o is Kept => {
  const k = o as Partial<Kept> | null;
  return typeof k?.seed === 'number' && Array.isArray(k.got) && k.got.length === 2 && k.got.every(Number.isFinite) && playIn(k.play) !== null;
};
const isNew = ({ got, play }: Kept) => play.moments.length > got[1];
const isDue = (k: Kept) => isNew(k) || secondsOf(k.play) >= k.got[0] + RULES.worth;

type Fact = [what: What, of: string, nth: number, day: number];

/** Everything on the list that has happened in this game, as far as its state shows. */
export function factsIn(s: GameState): Fact[] {
  const { player: p, fallen, finale: { end } } = s;
  const today = dayOf(s.tick);
  const lives = [...fallen, p];
  const out: Fact[] = [];
  const add = (what: What, of = '', nth = p.nth, day = today) => void out.push([what, of, nth, day]);
  for (const r of new Set(lives.flatMap((o) => o.deeds.regions))) add('region', r);
  // On their own feet. Whoever is carried into one has not found it.
  for (const c of new Set(lives.flatMap((o) => o.deeds.caves))) add('cave', c);
  for (const g of GEAR) if (p.pack.some((o) => o.item === g)) add('gear', g);
  if (lives.some((o) => o.deeds.raided || o.deeds.raids)) add('raid');
  if (lives.some((o) => o.deeds.raids)) add('raidEnd', 'held');
  else if (fallen.some((o) => o.deeds.raided) || (p.defeated && p.deeds.raided)) add('raidEnd', 'fell');
  for (const f of fallen) add('death', f.cause, f.nth, dayOf(f.until));
  if (p.nth > 1) add('next', '', p.nth, dayOf(p.ashore.tick));
  // What brought them down is known for as long as they have not got up.
  if (p.captured && p.waking) add('taken', p.waking);
  if (p.captured && p.defeated) add('death', p.cause ?? 'kept');
  if (end) add('choice', end.choice, end.by.nth, dayOf(end.tick));
  if (end && end.at !== 'leaving') add('ending', '', end.by.nth, dayOf(end.tick));
  return out;
}

/** The two that can only be there once, whichever it was, and those that are there once for each survivor. */
const keyOf = ([what, of, nth]: readonly [What, string, number, ...unknown[]]) => (EACH.includes(what) ? `${what} ${nth}` : what === 'raidEnd' || what === 'choice' ? what : `${what} ${of}`);

/** Adds what is new. `when` is null for what was there before anybody counted. */
export function addFacts(moments: Moment[], facts: readonly Fact[], when: number | null): boolean {
  const had = new Set(moments.map(keyOf));
  const before = moments.length;
  for (const f of facts) {
    const [what, of, nth, day] = f;
    if (had.has(keyOf(f)) || moments.length >= MOST_MOMENTS || (EACH.includes(what) && moments.filter((m) => EACH.includes(m[0])).length >= REPEATED)) continue;
    moments.push([what, of, nth, when === null ? null : day, when]);
  }
  return moments.length > before;
}

const makeId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** What the game knows about its picture. */
export interface Shown {
  quality: string;
  level: string;
}

export class Plays {
  private readonly key: string;
  /** The game that is played. */
  private now: Kept | null = null;
  /** What could not be written down, in a browser that keeps nothing. */
  private memory: Kept[] | null = null;
  private play = 0;
  private pages = 0;
  private looked = 0;
  private touched = 0;
  /** When the last message left, and whether it arrived. Both by the clock of the page, in seconds. */
  private sent = -Infinity;
  private failed = false;
  /** Tries in a row that did not work. */
  private tries = 0;
  /** The next look at what other games have left. */
  private next: ReturnType<typeof setTimeout> | undefined;
  private busy = false;
  /** What the message about this game had in it that is on its way. A page that goes away says so more than once. */
  private flying: Kept['got'] = [0, 0];
  private calls = new Set<AbortController>();
  private frames = { n: 0, ms: 0, level: '' };

  /** `may` as `maySend` says, and `wants` is the switch, asked anew each time: another tab may have turned it. */
  constructor(private may: boolean, private wants: () => boolean, private shown: () => Shown, private build: string, name: string, private ask: typeof fetch = (...a) => fetch(...a)) {
    this.key = `${name}/${KEY}`;
    if (!may) return;
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => (this.touched = this.time), true);
    window.addEventListener('online', () => void this.catchUp());
    this.catchUpIn(RULES.start);
  }

  private catchUpIn(seconds: number): void {
    clearTimeout(this.next);
    this.next = setTimeout(() => void this.catchUp(), seconds * 1000);
  }

  private get on(): boolean {
    return this.may && this.wants();
  }
  private get time(): number {
    return performance.now() / 1000;
  }

  /** The switch was turned. Off stops what is on its way as well, and nothing is left on the phone. */
  obey(): void {
    if (!this.may || this.wants()) return;
    this.drop();
    this.memory = null;
    for (const c of this.calls) c.abort();
    try {
      localStorage.removeItem(this.key);
    } catch {
      // Then nothing was ever there.
    }
  }

  private read(): Kept[] {
    if (this.memory) return this.memory;
    try {
      const all = JSON.parse(localStorage.getItem(this.key) ?? '[]') as unknown;
      return Array.isArray(all) ? all.filter(isKept) : [];
    } catch {
      return [];
    }
  }

  /** Puts one game back among the others, as the last of them. Another tab may have written in between. */
  private write(kept: Kept): void {
    if (!this.on) return this.obey();
    const all = this.read();
    const old = all.find((k) => k.play.id === kept.play.id);
    if (old) {
      const { play } = kept;
      for (const what of ['n', 'play', 'pages'] as const) play[what] = Math.max(play[what], old.play[what]);
      if (old.play.moments.length > play.moments.length) play.moments = old.play.moments;
      kept.got = [Math.max(kept.got[0], old.got[0]), Math.max(kept.got[1], old.got[1])];
    }
    const next = [...all.filter((k) => k !== old), kept].slice(-GAMES);
    try {
      localStorage.setItem(this.key, JSON.stringify(next));
      this.memory = null;
    } catch {
      this.memory = next;
    }
  }

  /** Something arrived. The game may have gone on meanwhile, here or in another tab, and only this is known to be there. */
  private arrived(id: string, got: Kept['got']): void {
    const kept = this.now?.play.id === id ? this.now : this.read().find((k) => k.play.id === id);
    if (!kept) return;
    kept.got = [Math.max(kept.got[0], got[0]), Math.max(kept.got[1], got[1])];
    this.write(kept);
  }

  /** The game that is played, as it is now. With `keep` it is written down also if nothing has happened. */
  look(s: GameState, keep = true): void {
    if (!this.may || (!this.now && !this.wants())) return;
    let fresh = false;
    if (this.now?.seed !== s.seed) {
      // The one before stays among those that are kept.
      this.drop();
      this.now = this.read().find((k) => k.seed === s.seed) ?? null;
      if (!this.now) {
        const began = s.tick === 0;
        const moments: Moment[] = began ? [['begun', '', 1, 1, 0]] : [];
        addFacts(moments, factsIn(s), began ? 0 : null);
        this.now = { seed: s.seed, got: [0, 0], play: { v: PLAYS_VERSION, id: makeId(), n: 1, build: this.build, began, play: 0, pages: 0, day: 1, area: 'island', region: '', nth: 1, difficulty: s.difficulty, quality: 'auto', level: 'medium', fps: 0, moments } };
        fresh = true;
      }
    }
    const { play } = this.now!;
    this.count();
    fresh = addFacts(play.moments, factsIn(s), play.play) || fresh;
    const { n, ms } = this.frames;
    // One that was begun before the update tells from now on how hard it is.
    Object.assign(play, { v: PLAYS_VERSION, difficulty: s.difficulty, build: this.build, day: dayOf(s.tick), area: s.player.area, region: s.known.region ?? '', nth: s.player.nth, ...this.shown() });
    if (ms >= RULES.enough * 1000) play.fps = Math.round((1000 * n) / ms);
    if (keep || fresh) this.write(this.now!);
  }

  /** Whole seconds go over, and what is left waits for the next. */
  private count(): void {
    const { play } = this.now!;
    for (const what of ['play', 'pages'] as const) {
      const whole = Math.floor(this[what]);
      play[what] += whole;
      this[what] -= whole;
    }
  }

  /** After each picture. `ms` since the last one, and whether the game goes on or stands behind a page. */
  pass(ms: number, playing: boolean, s: GameState): void {
    const { now } = this;
    if (!now) return;
    const seconds = Math.min(ms / 1000, RULES.gap);
    if (playing) this.play += seconds;
    else if (this.time - this.touched < RULES.idle) this.pages += seconds;
    if ((this.looked += seconds) < RULES.look) return;
    this.looked = 0;
    // On a page the game stands still, and whatever changes it there is followed by a save.
    if (playing) this.look(s, false);
    else this.count();
    const since = this.time - this.sent;
    if (this.busy || !this.now || since < (this.failed ? RULES.again : isNew(now) ? RULES.soon : RULES.every) || !isDue(now)) return;
    void this.send(now);
  }

  /** How long a picture of play took, in ms, and at which level. */
  drew(ms: number, level: string): void {
    if (!this.now || ms > STALL) return;
    const f = this.frames;
    if (f.level !== level) Object.assign(f, { n: 0, ms: 0, level });
    f.n++;
    f.ms += ms;
    if (f.ms > RULES.frames * 1000) Object.assign(f, { n: f.n / 2, ms: f.ms / 2 });
  }

  /** The page may be gone at any moment. What has been looked at goes out, if there is anything to say. */
  away(): void {
    const { now } = this;
    if (!now) return;
    const { seed, play } = now;
    const rest = { seed, play, got: [Math.max(now.got[0], this.flying[0]), Math.max(now.got[1], this.flying[1])] as Kept['got'] };
    if (isDue(rest) && (isNew(rest) || this.time - this.sent >= RULES.leaving)) void this.send(now);
  }

  /** The game is left, or goes on in another tab, which writes from now on. Whoever never comes back is known to have stopped here only if this goes out now. */
  drop(): void {
    const { now } = this;
    if (now) this.count();
    this.now = null;
    this.play = this.pages = 0;
    if (!now || !this.on) return;
    this.write(now);
    void this.catchUp();
  }

  /** What other games have left. One after the other, and if one fails, all that are left later. The game that is played looks after itself (`pass`), but need not wait any longer if it has failed. */
  private async catchUp(): Promise<void> {
    clearTimeout(this.next);
    if (!this.on) return;
    if (this.busy) return this.catchUpIn(RULES.soon);
    // Another tab may have got further with this game, or have sent it.
    if (this.now) this.write(this.now);
    const now = this.failed ? undefined : this.now?.play.id;
    for (const { play: { id } } of this.read()) {
      const kept = this.now?.play.id === id ? this.now : this.read().find((k) => k.play.id === id);
      if (kept && id !== now && isDue(kept) && !(await this.send(kept))) break;
    }
    if (this.on && this.read().some((k) => k.play.id !== this.now?.play.id && isDue(k))) this.catchUpIn(Math.min(RULES.seldom, RULES.again * 2 ** Math.max(0, this.tries - 1)));
  }

  /** Says whether it has arrived. The number is written down first, so that no two messages ever have the same. */
  private async send(kept: Kept): Promise<boolean> {
    if (!this.on) {
      this.obey();
      return false;
    }
    const { play } = kept;
    // Another tab may have sent some as well.
    play.n = Math.max(play.n, this.read().find((k) => k.play.id === play.id)?.play.n ?? 0) + 1;
    this.write(kept);
    const got: Kept['got'] = [secondsOf(play), play.moments.length];
    const call = new AbortController();
    const late = setTimeout(() => call.abort(), RULES.patience * 1000);
    this.calls.add(call);
    this.busy = true;
    this.sent = this.time;
    if (kept === this.now) this.flying = got;
    let done = false;
    try {
      // `keepalive` lets it arrive after the page is gone. A browser that does not know that sends it with the next start.
      const r = await this.ask('/api/plays', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(play), keepalive: true, credentials: 'omit', cache: 'no-store', signal: call.signal });
      // What it will never take is not sent again and again. What comes after it may be fine.
      done = r.ok || r.status === 400 || r.status === 413 || r.status === 415;
    } catch {
      // No connection, no answer, blocked, or switched off.
    }
    clearTimeout(late);
    this.calls.delete(call);
    this.busy = this.calls.size > 0;
    this.failed = !done;
    this.tries = done ? 0 : this.tries + 1;
    if (this.flying === got) this.flying = [0, 0];
    if (done && this.on) this.arrived(play.id, got);
    return done;
  }
}
