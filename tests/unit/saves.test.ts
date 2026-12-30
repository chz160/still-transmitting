import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseShelf, QuickShelf, Saves, slotFor, type Shelf, type Trouble } from '../../src/platform/saves.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, SAVE_VERSION, seal, sumOf, type Saved } from '../../src/sim/save.ts';
import type { GameState } from '../../src/sim/types.ts';

const BUILD = '2026-12-01 10:00';
const base = newGame({ seed: 1, peaceful: true }).state;
/** A game that can be told from others by its tick. */
const at = (tick: number): GameState => ({ ...cloneState(base), tick });

/** Two places in memory. Like a database, it hands out copies, and answers later. */
class Fake implements Shelf {
  slots: unknown[] = [null, null];
  fails: string | null = null;
  hangs = false;
  writes = 0;
  /** Of each write that was asked for, whether strictly. */
  strict: boolean[] = [];
  constructor(private quick = false) {}
  private check() {
    if (this.fails) throw new DOMException('no', this.fails);
  }
  async read() {
    if (!this.quick) await Promise.resolve();
    this.check();
    return structuredClone(this.slots);
  }
  async write(saved: Saved, choose: (there: unknown[]) => number | null, strict = false) {
    this.strict.push(strict);
    if (!this.quick) await Promise.resolve();
    while (this.hangs) await new Promise((done) => setTimeout(done, 1));
    const slot = choose(this.slots);
    if (slot === null) return false;
    this.check();
    this.slots[slot] = structuredClone(saved);
    this.writes++;
    return true;
  }
  get ticks() {
    return this.slots.map((s) => (s ? (JSON.parse((s as Saved).text) as GameState).tick : null));
  }
}

const settle = () => new Promise((done) => setTimeout(done, 15));
async function page(main: Shelf, quick: Shelf, build = BUILD) {
  const saves = new Saves(build, undefined, main, quick);
  const troubles: Trouble[] = [];
  saves.onTrouble = (t) => troubles.push(t);
  return { saves, troubles, found: await saves.load() };
}
const damage = (o: unknown) => ({ ...(o as Saved), text: (o as Saved).text.slice(0, 500) });

describe('saving in turn', () => {
  it('keeps the last two games, and opens the latest', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves, found, troubles } = await page(main, quick);
    expect(found).toEqual({});
    for (const t of [10, 20, 30]) {
      saves.save(at(t));
      await settle();
    }
    expect([...main.ticks].sort()).toEqual([20, 30]);
    expect(quick.ticks).toEqual([null, null]);
    expect((await page(main, quick)).found.state?.tick).toBe(30);
    expect(troubles).toEqual([]);
  });

  it('does nothing if nothing has changed', async () => {
    const main = new Fake();
    const { saves } = await page(main, new Fake(true));
    saves.save(at(10));
    saves.save(at(10));
    await settle();
    saves.save(at(10));
    saves.save(at(10), true);
    await settle();
    expect(main.writes).toBe(1);
  });

  it('writes before it returns if the page may be gone, and again if the slower one has not arrived', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves } = await page(main, quick);
    main.hangs = true;
    saves.save(at(10));
    expect(quick.ticks).toEqual([null, null]);
    saves.save(at(10), true);
    // Not a moment later: this is all the time there is.
    expect(quick.ticks).toContain(10);
    const next = await page(new Fake(), quick);
    expect(next.found.state?.tick).toBe(10);
    main.hangs = false;
    await settle();
  });

  it('knows for sure when a game is safe, for which one of the two places is enough', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves, troubles } = await page(main, quick);
    expect(await saves.sure(at(10))).toBe(true);
    // Kept already.
    expect(await saves.sure(at(10))).toBe(true);
    // The database never answers.
    main.hangs = true;
    expect(await saves.sure(at(20))).toBe(true);
    expect((await page(new Fake(), quick)).found.state?.tick).toBe(20);
    main.hangs = false;
    await settle();
    quick.fails = 'QuotaExceededError';
    expect(await saves.sure(at(30))).toBe(true);
    expect(main.ticks).toContain(30);
    main.fails = 'QuotaExceededError';
    expect(await saves.sure(at(40))).toBe(false);
    expect(troubles).toEqual(['full']);
    // It gets better, and what was refused before is written after all.
    main.fails = quick.fails = null;
    expect(await saves.sure(at(40))).toBe(true);
  });

  it('is never sure of a game that another page has gone on with, or while there is one from a newer version', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves, troubles } = await page(main, quick);
    expect(await saves.sure(at(10))).toBe(true);
    const other = await page(main, quick);
    expect(await other.saves.sure(at(50))).toBe(true);
    expect(await saves.sure(at(20))).toBe(false);
    expect(troubles).toEqual(['taken']);
    expect(await saves.sure(at(10))).toBe(false);
    other.saves.trouble = 'newer';
    expect(await other.saves.sure(at(50))).toBe(false);
  });

  it('leaves out what is outdated already when the phone is slow', async () => {
    const main = new Fake();
    const { saves } = await page(main, new Fake(true));
    main.hangs = true;
    for (let t = 1; t <= 20; t++) saves.save(at(t));
    main.hangs = false;
    await settle();
    expect(main.writes).toBe(2);
    expect(main.ticks).toContain(20);
  });

  it('takes the later one of both places, whatever the clock says', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves } = await page(main, quick);
    saves.save(at(10));
    await settle();
    main.fails = 'UnknownError';
    vi.setSystemTime(new Date('2001-01-01'));
    saves.save(at(20), true);
    await settle();
    vi.useRealTimers();
    main.fails = null;
    expect((await page(main, quick)).found.state?.tick).toBe(20);
  });
});

describe('damage', () => {
  async function two() {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves } = await page(main, quick);
    for (const t of [10, 20]) {
      saves.save(at(t));
      await settle();
    }
    return { main, quick, last: main.ticks.indexOf(20) };
  }

  it('to the latest copy opens the one before it, says so, and never writes over the good one', async () => {
    const { main, quick, last } = await two();
    main.slots[last] = damage(main.slots[last]);
    const { saves, found } = await page(main, quick);
    expect(found).toMatchObject({ state: { tick: 10 }, older: true });
    saves.save(at(30));
    await settle();
    expect(main.ticks[1 - last]).toBe(10);
    expect(main.ticks[last]).toBe(30);
  });

  it('to the older copy does not matter', async () => {
    const { main, quick, last } = await two();
    main.slots[1 - last] = damage(main.slots[1 - last]);
    const { found } = await page(main, quick);
    expect(found.state?.tick).toBe(20);
    expect(found.older).toBeUndefined();
  });

  it('to both is said, and a new game can be saved in their place', async () => {
    const { main, quick } = await two();
    main.slots = [damage(main.slots[0]), 'nonsense'];
    const { saves, found } = await page(main, quick);
    expect(found).toEqual({ problem: 'damaged' });
    saves.save(at(40));
    await settle();
    expect((await page(main, quick)).found.state?.tick).toBe(40);
  });

  it('that gives a copy an absurd number does not stop the counting', async () => {
    const { main, quick, last } = await two();
    main.slots[last] = { ...(main.slots[last] as Saved), n: Number.MAX_SAFE_INTEGER };
    const { saves } = await page(main, quick);
    saves.save(at(50));
    await settle();
    expect((await page(main, quick)).found.state?.tick).toBe(50);
  });
});

describe('a newer version', () => {
  const newer = (() => {
    const head = { ...seal(at(99), 7, 'x', '2027-06-01 10:00'), v: SAVE_VERSION + 1 };
    return { ...head, sum: sumOf(head) };
  })();

  it.each([true, false])('is never written over, also not by a page that was open before (looked first: %s)', async (first) => {
    const [main, quick] = [new Fake(), new Fake(true)];
    if (first) main.slots[1] = newer;
    const { saves, found, troubles } = await page(main, quick);
    if (first) expect(found).toEqual({ problem: 'newer' });
    main.slots = [null, newer];
    saves.save(at(10));
    saves.save(at(20), true);
    await settle();
    expect(main.slots).toEqual([null, newer]);
    if (!first) expect(troubles).toEqual(['taken']);
  });
});

describe('two tabs', () => {
  it('the one that was overtaken notices when it saves, and destroys nothing', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const a = await page(main, quick);
    a.saves.save(at(10));
    await settle();
    const b = await page(main, quick);
    b.saves.save(at(500));
    await settle();
    a.saves.save(at(11));
    await settle();
    expect(a.troubles).toEqual(['taken']);
    a.saves.save(at(12), true);
    await settle();
    expect((await page(main, quick)).found.state?.tick).toBe(500);
    // Taking it back is one more look.
    expect((await a.saves.load()).state?.tick).toBe(500);
    a.saves.save(at(501));
    await settle();
    b.saves.save(at(502));
    await settle();
    expect(b.troubles).toEqual(['taken']);
  });

  it('coming back to the front is enough to notice, but a page that has only looked at the game is no rival', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const a = await page(main, quick);
    a.saves.save(at(10));
    await settle();
    const b = await page(main, quick);
    await a.saves.check();
    await b.saves.check();
    expect([...a.troubles, ...b.troubles]).toEqual([]);
    b.saves.save(at(20));
    await settle();
    await a.saves.check();
    expect(a.troubles).toEqual(['taken']);
    await b.saves.check();
    expect(b.troubles).toEqual([]);
  });

  it('hear at once that the game goes on elsewhere', async () => {
    const { saves, troubles } = await page(new Fake(), new Fake(true));
    saves.heard('something/else', 'x');
    expect(troubles).toEqual([]);
    saves.heard('still-transmitting/open', 'x');
    expect(troubles).toEqual(['taken']);
  });
});

describe('a browser that does not play along', () => {
  it('without a database keeps the game in the other place, both copies in turn', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    main.fails = 'InvalidStateError';
    const { saves, troubles } = await page(main, quick);
    for (const t of [10, 20, 30]) {
      saves.save(at(t));
      await settle();
    }
    expect(troubles).toEqual([]);
    expect([...quick.ticks].sort()).toEqual([20, 30]);
    expect((await page(main, quick)).found.state?.tick).toBe(30);
  });

  it('is found out before the game starts if it keeps nothing at all', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    main.fails = quick.fails = 'SecurityError';
    expect((await page(main, quick)).saves.trouble).toBe('blocked');
  });

  it('that is full says so once, keeps what there is, and goes on when there is room', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves, troubles } = await page(main, quick);
    saves.save(at(10));
    await settle();
    main.fails = quick.fails = 'QuotaExceededError';
    for (const t of [20, 30]) {
      saves.save(at(t));
      await settle();
    }
    expect(troubles).toEqual(['full']);
    expect(main.ticks).toContain(10);
    main.fails = quick.fails = null;
    saves.save(at(40));
    await settle();
    expect(saves.trouble).toBeNull();
    expect(main.ticks).toContain(40);
  });

  it('has written nothing if it was cut off halfway', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves } = await page(main, quick);
    saves.save(at(10));
    await settle();
    main.hangs = true;
    saves.save(at(20));
    // The page is gone here.
    expect((await page({ read: async () => main.slots, write: async () => true }, quick)).found.state?.tick).toBe(10);
    main.hangs = false;
  });
});

const storage = () => {
  const map = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) });
  return map;
};

describe('a database that fails when the game is opened, and works again later', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** What a page leaves behind that saved at these ticks. After the first ones it was hidden, so that they are in localStorage too. */
  async function played(hidden: number[], after: number[]) {
    const map = storage();
    const [main, quick] = [new Fake(), new QuickShelf()];
    const { saves } = await page(main, quick);
    for (const t of [...hidden, ...after]) {
      saves.save(at(t), hidden.includes(t));
      await settle();
    }
    return { map, main, quick };
  }

  for (const error of ['UnknownError', 'TimeoutError']) {
    it(`is not taken for an empty one, nor for another tab: ${error}`, async () => {
      const { main, quick } = await played([], [800, 900]);
      main.fails = error;
      const { saves, found, troubles } = await page(main, quick);
      expect(found).toEqual({ problem: 'silent' });
      // One more try, now that it works, finds everything.
      main.fails = null;
      expect((await saves.load()).state?.tick).toBe(900);

      main.fails = error;
      await saves.load();
      saves.save(at(5));
      await settle();
      main.fails = null;
      await saves.check();
      for (const t of [6, 7]) {
        saves.save(at(t));
        await settle();
      }
      expect(troubles).toEqual([]);
      expect(main.ticks).toContain(7);
      expect((await page(main, quick)).found).toMatchObject({ state: { tick: 7 } });
    });

    it(`and leaves an older copy: that one is offered as such, and going on from it lasts: ${error}`, async () => {
      const { main, quick } = await played([50], [800, 900]);
      main.fails = error;
      const { saves, found, troubles } = await page(main, quick);
      expect(found).toMatchObject({ state: { tick: 50 }, problem: 'silent' });
      saves.save(at(1100));
      await settle();
      main.fails = null;
      saves.save(at(1200));
      await settle();
      expect(troubles).toEqual([]);
      expect((await page(main, quick)).found.state?.tick).toBe(1200);
    });
  }

  it('is no reason for a word if nothing is missing', async () => {
    const { map, main, quick } = await played([], [800, 900]);
    // The usual end of a visit: the page is hidden, and the last save is in both places.
    const { saves } = await page(main, quick);
    saves.save(at(950), true);
    await settle();
    main.fails = 'UnknownError';
    const { found } = await page(main, quick);
    expect(found.state?.tick).toBe(950);
    expect(found.problem ?? found.older).toBeUndefined();

    map.clear();
    main.fails = 'TimeoutError';
    expect((await page(main, quick)).found, 'nobody was ever here').toEqual({});
  });

  it('keeps a game that nobody knew of, if even localStorage cannot tell', async () => {
    const { main } = await played([], [800, 900]);
    vi.unstubAllGlobals();
    vi.stubGlobal('localStorage', undefined);
    main.fails = 'UnknownError';
    const { saves, troubles } = await page(main, new QuickShelf());
    expect(saves.trouble).toBe('blocked');
    main.fails = null;
    saves.save(at(5));
    await settle();
    expect(saves.trouble).toBe('blocked');
    expect(troubles).toEqual([]);
    expect([...main.ticks].sort()).toEqual([800, 900]);
  });
});

describe('the place in localStorage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gives back exactly what was put in, also after damage to the text around it', async () => {
    const map = storage();
    const shelf = new QuickShelf();
    const saved = seal(at(10), 1, 'a', BUILD);
    await shelf.write(saved, (there) => slotFor(there, saved));
    expect((await shelf.read()).filter(Boolean)).toEqual([saved]);
    const [key, text] = [...map][0]!;
    for (const bad of [text.slice(5), text.slice(0, 40), '', '\n', 'null\n']) {
      map.set(key, bad);
      const { found } = await page(new Fake(), shelf);
      expect(found, JSON.stringify(bad.slice(0, 20))).toEqual({ problem: 'damaged' });
    }
  });
});

describe('a database that never answers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('is given up after some seconds, and the player is told that there may be a game', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('indexedDB', { open: () => ({}) });
    const asked = page(new DatabaseShelf(), new Fake(true));
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await asked).found).toEqual({ problem: 'silent' });
  });
});

describe('a game that takes the place of another one', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is written strictly, says when it is there, and the saves after it are as quick as ever', async () => {
    const main = new Fake();
    const { saves } = await page(main, new Fake(true));
    saves.save(at(10));
    await settle();
    main.hangs = true;
    let kept: boolean | null = null;
    const done = saves.replace(at(900)).then((k) => (kept = k));
    await settle();
    expect(kept).toBeNull();
    main.hangs = false;
    expect(await done).toBe(true);
    expect(main.ticks).toContain(900);
    saves.save(at(910));
    await settle();
    expect(main.strict).toEqual([false, true, false]);
    expect((await page(main, new Fake(true))).found.state?.tick).toBe(910);
  });

  it('is written once more if it is the game that was kept last, because that may not be on the disk', async () => {
    const main = new Fake();
    const { saves } = await page(main, new Fake(true));
    saves.save(at(10));
    await settle();
    expect(await saves.replace(at(10))).toBe(true);
    expect(main.strict).toEqual([false, true]);
  });

  it('waits behind a save of the game before, and is still written strictly if play goes on meanwhile', async () => {
    const main = new Fake();
    const { saves } = await page(main, new Fake(true));
    main.hangs = true;
    saves.save(at(10));
    const done = saves.replace(at(900));
    saves.save(at(905));
    await settle();
    main.hangs = false;
    expect(await done).toBe(true);
    expect(main.strict).toEqual([false, true]);
    expect([...main.ticks].sort()).toEqual([10, 905]);
  });

  it('goes to the other place if the database does not work, but is not said to be there to stay: the browser may lose that again', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves } = await page(main, quick);
    main.fails = 'UnknownError';
    expect(await saves.replace(at(900))).toBe(false);
    expect(quick.ticks).toContain(900);
    expect(saves.trouble).toBeNull();
    main.fails = null;
    expect(await saves.replace(at(905))).toBe(true);
    main.fails = 'UnknownError';
    quick.fails = 'QuotaExceededError';
    expect(await saves.replace(at(910))).toBe(false);
    expect(saves.trouble).toBe('full');
  });

  it('needs no place to stay in a browser that never kept anything, because no older game can come back there', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    main.fails = quick.fails = 'SecurityError';
    const no = () => {
      throw new DOMException('no', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: no, setItem: no });
    const { saves } = await page(main, quick);
    expect(await saves.replace(at(900))).toBe(true);
    expect(saves.trouble).toBe('blocked');
    // Once it has kept one, that may come back.
    main.fails = null;
    saves.save(at(910));
    await settle();
    main.fails = 'SecurityError';
    expect(await saves.replace(at(920))).toBe(false);
    expect(saves.trouble).toBe('blocked');
  });

  it.each([
    ['could be read when the game was opened', null],
    ['did not answer when the game was opened', 'TimeoutError'],
  ])('is not said to be there if nothing can be written, and the database %s', async (_, atStart) => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const no = () => {
      throw new DOMException('no', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: no, setItem: no });
    main.fails = atStart;
    quick.fails = 'SecurityError';
    const { saves } = await page(main, quick);
    main.fails = 'TimeoutError';
    expect(await saves.replace(at(900))).toBe(false);
    expect(saves.trouble).toBe('blocked');
  });

  it('is not said to be there if another tab has gone on', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves } = await page(main, quick);
    const other = (await page(main, quick)).saves;
    other.save(at(20));
    await settle();
    expect(await saves.replace(at(900))).toBe(false);
    expect(main.ticks).not.toContain(900);
  });

  it('waits until it is known what is on the phone, and leaves alone what is found there', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const fresh = new Saves(BUILD, undefined, main, quick);
    void fresh.load();
    expect(await fresh.replace(at(10))).toBe(true);
    const again = new Saves(BUILD, undefined, main, quick);
    void again.load();
    expect(await again.replace(at(900))).toBe(false);
    expect(main.ticks).not.toContain(900);
  });

  it('asks the real database for that, and only for that one save', async () => {
    const asked: unknown[] = [];
    vi.stubGlobal('indexedDB', {
      open: () => {
        const transaction = (_: string, mode: string, { durability }: IDBTransactionOptions) => {
          asked.push([mode, durability]);
          throw new DOMException('that was all', 'QuotaExceededError');
        };
        const r = { result: { transaction }, onsuccess: () => {} };
        queueMicrotask(() => r.onsuccess());
        return r;
      },
    });
    const saves = new Saves(BUILD, undefined, new DatabaseShelf('x'), new Fake(true));
    await saves.load();
    await saves.replace(at(10));
    saves.save(at(20));
    await settle();
    expect(asked).toEqual([['readonly', 'default'], ['readwrite', 'strict'], ['readwrite', 'default']]);
  });
});

describe('a game that must be on the disk before its copy leaves', () => {
  it('is written once more, strictly and in its own place, while ordinary saves stay as they are', async () => {
    const main = new Fake();
    const { saves } = await page(main, new Fake(true));
    saves.save(at(10));
    saves.save(at(20));
    await settle();
    saves.save(at(30));
    expect(await saves.firmly(at(30))).toBe(true);
    expect([...main.ticks].sort()).toEqual([20, 30]);
    saves.save(at(40));
    await settle();
    expect(main.strict.filter(Boolean)).toHaveLength(1);
    expect(main.strict.at(-1)).toBe(false);
  });

  it('is not said to be there before it is, nor if it only went to the other place', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const { saves } = await page(main, quick);
    main.hangs = true;
    saves.save(at(10));
    let safe: boolean | null = null;
    const done = saves.firmly(at(10)).then((o) => (safe = o));
    await settle();
    expect(safe).toBeNull();
    main.hangs = false;
    expect(await done).toBe(true);
    main.fails = 'UnknownError';
    saves.save(at(20));
    expect(await saves.firmly(at(20))).toBe(false);
    expect(quick.ticks).toContain(20);
    // Once the database works again, it goes there as well.
    main.fails = null;
    expect(await saves.firmly(at(20))).toBe(true);
    expect(main.ticks).toContain(20);
  });

  it('waits for a browser that has not said yet what it has, and is not taken for a game that is found then', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const fresh = new Saves(BUILD, undefined, main, quick);
    void fresh.load().then(() => fresh.save(at(10)));
    // Not kept, because it is not known yet where.
    fresh.save(at(10));
    expect(await fresh.firmly(at(10))).toBe(true);
    expect(main.ticks).toContain(10);
    const again = new Saves(BUILD, undefined, main, quick);
    void again.load();
    expect(await again.firmly(at(5))).toBe(false);
  });

  it('is there as well if the game has gone on while a slow browser opened', async () => {
    const main = new Fake();
    const saves = new Saves(BUILD, undefined, main, new Fake(true));
    const state = at(10);
    void saves.load().then(() => saves.save(state));
    const safe = saves.firmly(state);
    state.tick = 12;
    await settle();
    state.tick = 20;
    expect(await safe).toBe(true);
    expect(main.ticks).toContain(12);
  });

  it('is not said to be there if this state was never handed over', async () => {
    const { saves } = await page(new Fake(), new Fake(true));
    expect(await saves.firmly(at(10))).toBe(false);
    saves.save(at(10));
    expect(await saves.firmly(at(20))).toBe(false);
  });

  it('is there right after a start too, also from another build or out of the quick place, and is not taken from another tab', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const a = await page(main, quick);
    a.saves.save(at(10));
    await settle();
    main.hangs = true;
    a.saves.save(at(20), true);
    await settle();
    // Closed before the database had it. The quick one did.
    const slots = structuredClone(main.slots);
    const again = Object.assign(new Fake(), { slots });
    const b = await page(again, quick, 'another build');
    expect(b.found.state?.tick).toBe(20);
    expect(await b.saves.firmly(b.found.state!)).toBe(true);
    expect([...again.ticks].sort()).toEqual([10, 20]);
    expect(again.strict).toEqual([true]);
    // The page that wrote it still may go on with it.
    const c = await page(again, quick);
    await c.saves.firmly(c.found.state!);
    await b.saves.check();
    expect(b.troubles).toEqual([]);
    main.hangs = false;
  });

  it('counts if another tab has gone on with it, but not if that is another game', async () => {
    const main = new Fake();
    const a = await page(main, new Fake(true));
    a.saves.save(at(10));
    await settle();
    const b = await page(main, new Fake(true));
    b.saves.save(at(20));
    await settle();
    expect(await a.saves.firmly(at(10))).toBe(true);
    expect([...main.ticks].sort()).toEqual([10, 20]);
    b.saves.save({ ...at(30), seed: 2 });
    b.saves.save({ ...at(40), seed: 2 });
    await settle();
    expect(await a.saves.firmly(at(10))).toBe(false);
    expect(a.troubles).toEqual([]);
  });

  it('gets a second try, because a page that was asleep has lost its patience although the answer is there', async () => {
    const main = new Fake();
    const { saves } = await page(main, new Fake(true));
    saves.save(at(10));
    await settle();
    const real = main.write.bind(main);
    let tries = 0;
    main.write = async (...a) => {
      if (!tries++) throw new DOMException('no answer', 'TimeoutError');
      return real(...a);
    };
    expect(await saves.firmly(at(10))).toBe(true);
    expect(tries).toBe(2);
  });

  it('needs no place in a browser that never kept anything', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    main.fails = quick.fails = 'SecurityError';
    storage();
    const { saves } = await page(main, quick);
    saves.save(at(10));
    expect(await saves.firmly(at(10))).toBe(true);
    vi.unstubAllGlobals();
  });

  it('may take the place of one that is found only now, if that is in safety', async () => {
    const [main, quick] = [new Fake(), new Fake(true)];
    const a = await page(main, quick);
    a.saves.save(at(10));
    await settle();
    const again = new Saves(BUILD, undefined, main, quick);
    void again.load();
    expect(await again.replace(at(900), () => true)).toBe(true);
    expect([...main.ticks].sort()).toEqual([10, 900]);
  });
});
