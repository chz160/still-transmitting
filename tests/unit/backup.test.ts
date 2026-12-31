import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Backup, EVERY, EVERY_AWAY, type Vault } from '../../src/platform/backup.ts';
import { pack } from '../../src/platform/backupBody.ts';
import { DatabaseShelf } from '../../src/platform/saves.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, SAVE_VERSION, seal, sumOf, type Saved } from '../../src/sim/save.ts';
import type { GameState } from '../../src/sim/types.ts';
import { rob } from '../../src/sim/systems/theft.ts';
import { backupServer, newerCopy, type BackupServer } from '../helpers/backupServer.ts';
import { evening, untilThen } from '../helpers/night.ts';
import { MAPS, richGame } from '../helpers/richGame.ts';

const BUILD = '2026-12-01 10:00';
const games = [1, 2, 3].map((seed) => newGame({ seed, peaceful: true }).state);
/** The same game at different times goes by its tick. */
const at = (tick: number, seed = 1): GameState => ({ ...cloneState(games[seed - 1]!), tick });

const storage = () => {
  const map = new Map<string, string>();
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
};

let server: BackupServer;
/** Every request, and what stands in front of the server for the next ones. */
let requests: { url: string; init: RequestInit }[];
let way: ((go: () => Promise<Response>, init: RequestInit) => Promise<Response>) | null;
const ask = ((url: string, init: RequestInit) => {
  requests.push({ url, init });
  const go = () => server.call(init);
  return way ? way(go, init) : go();
}) as typeof fetch;
const phone = (build = BUILD, patience?: number) => new Backup(build, undefined, ask, patience);
const own = () => storage();
let first: ReturnType<typeof storage>;
/** Another phone from here on, or the first one again. */
const hold = (s: ReturnType<typeof storage>) => vi.stubGlobal('localStorage', s);

beforeEach(() => {
  server = backupServer();
  requests = [];
  way = null;
  hold((first = own()));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Until all that this page has begun by itself is through, however long that takes. */
const through = (b: Backup) => b['last'];
const tickThere = async (b: Backup) => {
  const r = await b.fetch(b.link!.code);
  return 'state' in r ? r.state.tick : r.failed;
};
/** What a player has seen who agrees to replace the copy. */
const seenBy = async (b: Backup) => (await b.fetch(b.link!.code)).sum!;
const down = async (): Promise<Response> => {
  throw new TypeError('Failed to fetch');
};

describe('backing up', () => {
  it('makes a code, and is on once the first copy has arrived', async () => {
    const b = phone();
    expect(b.link).toBeNull();
    way = down;
    expect(await b.start(at(10))).toBe('away');
    expect(b.link).toBeNull();
    way = null;
    expect(await b.start(at(10))).toBeNull();
    expect(b.link).toMatchObject({ seed: 1, failed: null });
    expect(await tickThere(b)).toBe(10);
    // Also after the page was closed.
    expect(await tickThere(phone())).toBe(10);
  });

  it('makes one code, however often and fast it is asked to', async () => {
    const b = phone();
    expect(await Promise.all([b.start(at(10)), b.start(at(11))])).toEqual([null, null]);
    const { code } = b.link!;
    expect(await b.start(at(12))).toBeNull();
    // Another tab has done it in the meantime.
    expect(await phone().start(at(13))).toBeNull();
    // The code that is there belongs to another game.
    expect(await b.start(at(5, 2))).toBe('other');
    expect(b.link).toMatchObject({ code, seed: 1 });
    expect(server.rows()).toHaveLength(1);
    expect(await tickThere(b)).toBe(10);
  });

  it('makes the copy again if another phone has deleted it', async () => {
    const b = phone();
    await b.start(at(10));
    server.db.prepare('DELETE FROM backups').run();
    expect(await b.now(at(20))).toBeNull();
    expect(await tickThere(b)).toBe(20);
  });

  it('sends the code in a header only, and nothing that tells one page or phone from another', async () => {
    const b = phone();
    await b.start(at(10));
    await b.fetch(b.link!.code);
    await b.now(at(20));
    const { code } = b.link!;
    const [row] = server.rows();
    expect(await b.forget(true)).toBeNull();
    expect(new Set(requests.map(({ init }) => init.method))).toEqual(new Set(['GET', 'PUT', 'DELETE']));
    for (const { url, init } of requests) {
      expect(url).toBe('/api/backup');
      expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
      const { authorization, ...rest } = init.headers as Record<string, string>;
      expect(authorization).toBe(`Bearer ${code}`);
      expect(JSON.stringify(rest)).not.toContain(code);
    }
    const { text: _, ...head } = JSON.parse(new TextDecoder().decode(await new Response(new Blob([new Uint8Array(row!.data)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())) as Saved;
    expect(head).toMatchObject({ n: 0, by: '' });
  });

  it('knows its own copy again when the answer got lost', async () => {
    const b = phone();
    way = async (go) => {
      await go();
      return down();
    };
    expect(await b.start(at(10))).toBe('away');
    way = null;
    expect(await b.start(at(11))).toBeNull();
    // Under the same code, so nothing is left behind.
    expect(server.rows()).toHaveLength(1);
    way = async (go) => {
      await go();
      return down();
    };
    expect(await b.now(at(20))).toBe('away');
    way = null;
    // The page was closed in between.
    expect(await phone().now(at(30))).toBeNull();
    expect(await tickThere(b)).toBe(30);
  });

  it('sends one after the other, so that the latest stays', async () => {
    const b = phone();
    await b.start(at(10));
    let slow = 30;
    way = async (go) => {
      await new Promise((done) => setTimeout(done, (slow -= 10)));
      return go();
    };
    expect(await Promise.all([b.now(at(20)), b.now(at(30))])).toEqual([null, null]);
    expect(await tickThere(b)).toBe(30);
  });

  it('works for as long as the page is open if the browser keeps nothing', async () => {
    vi.stubGlobal('localStorage', undefined);
    const b = phone();
    expect(await b.start(at(10))).toBeNull();
    expect(await b.now(at(20))).toBeNull();
    expect(await tickThere(b)).toBe(20);
    expect(b.setAside(at(1))).toBe(false);
    expect(b.aside()).toBeNull();
  });
});

describe('by itself', () => {
  /** The moment in between is for whatever comes although it should not. What is right does not depend on it. */
  const settle = async (b: Backup) => {
    await through(b);
    await new Promise((done) => setTimeout(done, 30));
    await through(b);
  };

  it('does nothing without a backup', async () => {
    const b = phone();
    b.auto(at(10));
    await settle(b);
    expect(requests).toEqual([]);
  });

  it('renews the copy, but not all the time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const b = phone();
    await b.start(at(10));
    b.auto(at(20));
    await settle(b);
    b.auto(at(30));
    await settle(b);
    expect(await tickThere(b)).toBe(20);
    vi.setSystemTime(Date.now() + EVERY);
    b.auto(at(40));
    await settle(b);
    expect(await tickThere(b)).toBe(40);
  });

  it('says nothing when it fails, and notes it for the page', async () => {
    const b = phone();
    await b.start(at(10));
    way = down;
    expect(() => b.auto(at(20))).not.toThrow();
    await settle(b);
    expect(b.link).toMatchObject({ failed: 'away' });
    way = null;
    expect(await b.now(at(30))).toBeNull();
    expect(b.link).toMatchObject({ failed: null });
  });

  it('tries again sooner when the last try got no answer, but not at every pause', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const b = phone();
    await b.start(at(10));
    way = down;
    b.auto(at(20));
    await settle(b);
    const n = requests.length;
    way = null;
    vi.setSystemTime(Date.now() + EVERY_AWAY - 1);
    b.auto(at(30));
    await settle(b);
    expect(requests).toHaveLength(n);
    vi.setSystemTime(Date.now() + 1);
    b.auto(at(40));
    await settle(b);
    expect(await tickThere(b)).toBe(40);
    // And then as seldom as ever.
    vi.setSystemTime(Date.now() + EVERY_AWAY);
    b.auto(at(50));
    await settle(b);
    expect(await tickThere(b)).toBe(40);
  });

  it('never puts another game in the place of the copy', async () => {
    const b = phone();
    await b.start(at(500));
    b.auto(at(1, 2));
    await settle(b);
    expect(await b.now(at(1, 2))).toBe('other');
    expect(await tickThere(b)).toBe(500);
    // Only when the player says so.
    expect(await b.now(at(1, 2), await seenBy(b))).toBeNull();
    expect(await tickThere(b)).toBe(1);
    expect(b.follows(at(9, 2))).toBe(true);
  });

  it('stops when the copy comes from another phone, until the player decides', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const old = phone();
    await old.start(at(10));
    const { code } = old.link!;
    hold(own());
    const other = phone();
    const r = await other.fetch(code);
    if (!('state' in r)) throw new Error(r.failed);
    other.adopt(code, r.sum, r.state);
    expect(await other.now(at(900))).toBeNull();
    hold(first);
    old.auto(at(20));
    await settle(old);
    expect(old.link!.failed).toBe('other');
    const n = requests.length;
    // Long enough for the next one, if nothing were in the way.
    vi.setSystemTime(Date.now() + EVERY);
    old.auto(at(30));
    await settle(old);
    expect(requests).toHaveLength(n);
    expect(await tickThere(old)).toBe(900);
    expect(await old.now(at(40), await seenBy(old))).toBeNull();
    expect(await tickThere(old)).toBe(40);
  });
});

describe('loading', () => {
  /** Puts something under the code, however it got there. */
  const plant = async (b: Backup, saved: Partial<Saved>) => {
    const s = { ...seal(at(10), 0, '', BUILD), ...saved };
    server.db.prepare('UPDATE backups SET data = ?').run(await pack(JSON.stringify({ ...s, sum: saved.sum ?? sumOf(s) })));
    return b.fetch(b.link!.code);
  };

  it('gives exactly the game that was copied', async () => {
    const b = phone();
    await b.start(at(10));
    const r = await b.fetch(b.link!.code);
    expect(r).toMatchObject({ state: at(10) });
  });

  it('gives back whatever the Kept have done and are about to do: raiders, their errand, footprints, flags, and what is gone from a box', async () => {
    const raid = untilThen(evening('raid', { value: 92 }), (sim) => sim.events.some((e) => e.type === 'raid'));
    const scouts = untilThen(evening('scout'), (sim) => ['flag', 'print'].every((kind) => sim.state.traces.some((t) => t.kind === kind)));
    const box = scouts.state.structures.find((s) => s.kind === 'storage')!;
    box.box = [{ item: 'wood', n: 20 }];
    expect(rob(scouts, box)).not.toBeNull();
    // One before the raid, with the hum in the air, one in which it has come, one with scouts, and two with something in every field that there is.
    const all = [evening('raid', { value: 92, from: 320 }), raid, scouts, ...MAPS.map((map) => richGame('work', map))].map((sim) => sim.state);
    expect(all[1]!.attention.raid!.group).toBeGreaterThan(0);
    expect(all[1]!.kept.length).toBeGreaterThan(2);
    expect(Object.values(all[2]!.groups).some((g) => g.errand)).toBe(true);
    expect(box.taken).toBeDefined();
    const b = phone();
    expect(await b.start(all[0]!)).toBeNull();
    for (const state of all) {
      expect(await b.now(state, await seenBy(b))).toBeNull();
      const r = await b.fetch(b.link!.code);
      expect(r).toEqual({ state: cloneState(state), sum: b.link!.sum });
    }
  });

  it('brings an older version up to date', async () => {
    const b = phone();
    await b.start(at(10));
    const { known: _, ...old } = at(77) as GameState & { known: unknown };
    const r = await plant(b, { v: 2, text: JSON.stringify({ ...old, v: 2 }) });
    expect(r).toMatchObject({ state: { v: SAVE_VERSION, tick: 77, known: { found: [] } } });
  });

  it('leaves a newer version alone, and says so', async () => {
    const b = phone();
    await b.start(at(10));
    expect(await plant(b, { v: SAVE_VERSION + 1 })).toMatchObject({ failed: 'newer' });
    expect(await b.fetch(b.link!.code)).toMatchObject({ failed: 'newer' });
  });

  it('opens a game in which somebody has died for good, because the next survivor goes on from there', async () => {
    const b = phone();
    const over = at(10);
    Object.assign(over.player, { defeated: true, captured: true, hp: 0, cause: 'thirst' });
    await b.start(over);
    expect(await phone().fetch(b.link!.code)).toMatchObject({ state: over });
  });

  it('does not open what is damaged', async () => {
    const b = phone();
    await b.start(at(10));
    expect(await plant(b, { sum: 'f'.repeat(16) })).toEqual({ failed: 'damaged', sum: 'f'.repeat(16) });
    // Handed out by somebody who means harm, and past the server's own check.
    for (const n of ['<img src=x onerror=alert(1)>', '1" onclick="alert(1)']) {
      const trap = at(10);
      trap.player.pack = [{ item: 'wood', n: n as unknown as number }];
      expect(await plant(b, { text: JSON.stringify(trap) })).toMatchObject({ failed: 'damaged' });
    }
    server.db.prepare('UPDATE backups SET data = ?').run(new Uint8Array([1, 2, 3]));
    expect(await b.fetch(b.link!.code)).toEqual({ failed: 'damaged', sum: '' });
  });

  it('replaces a copy that it cannot open only as long as that one is there, whether it can read its checksum or not', async () => {
    const b = phone();
    await b.start(at(10));
    /** One that somebody else has put there. */
    const put = (data: Uint8Array, sum: string) => server.db.prepare('UPDATE backups SET data = ?, sum = ?').run(data, sum);
    const newer = JSON.parse(newerCopy()) as Saved;
    put(await pack(JSON.stringify(newer)), newer.sum);
    // The page was opened anew, and the open game is another one, so nothing was sent that the server could have refused.
    const sum = await seenBy(b);
    expect(sum).toBe(newer.sum);
    const game = seal(at(900), 0, '', BUILD);
    put(await pack(JSON.stringify(game)), game.sum);
    expect(await b.now(at(20, 2), sum)).toBe('other');
    expect(await tickThere(b)).toBe(900);

    put(new Uint8Array([1, 2, 3]), 'a'.repeat(16));
    expect(await b.now(at(20, 2), await seenBy(b))).toBe('other');
    const seen = await seenBy(b);
    put(new Uint8Array([1, 2, 3]), 'b'.repeat(16));
    expect(await b.now(at(20, 2), seen)).toBe('other');
    expect(server.rows()[0]!.sum).toBe('b'.repeat(16));
    expect(await b.now(at(20, 2), await seenBy(b))).toBeNull();
    expect(await tickThere(b)).toBe(20);
  });

  it('replaces nothing if there was no copy when the player looked, and one has come since', async () => {
    const b = phone();
    await b.start(at(10));
    server.db.prepare('DELETE FROM backups').run();
    expect(await b.fetch(b.link!.code)).toEqual({ failed: 'unknown' });
    const { code } = b.link!;
    hold(own());
    const other = phone();
    other.adopt(code, '', at(900));
    expect(await other.now(at(900))).toBeNull();
    hold(first);
    expect(await b.now(at(20), '')).toBe('other');
    expect(await tickThere(b)).toBe(900);
    server.db.prepare('DELETE FROM backups').run();
    expect(await b.now(at(20), '')).toBeNull();
    expect(await tickThere(b)).toBe(20);
  });

  describe('while the loaded game is still on its way to the disk', () => {
    /** A phone with an older game, and a later copy of the same one from elsewhere under its code. */
    const later = async () => {
      const b = phone();
      await b.start(at(10));
      const { code } = b.link!;
      hold(own());
      const other = phone();
      other.adopt(code, '', at(900));
      expect(await other.now(at(900), server.rows()[0]!.sum)).toBeNull();
      hold(first);
      return { b, code, sum: server.rows()[0]!.sum };
    };
    let tell: (safe: boolean) => void;
    const safe = () => new Promise<boolean>((done) => (tell = done));
    const settle = () => new Promise((done) => setTimeout(done, 20));

    it('does not write down that it knows the copy, so that a phone that comes back with the older game asks first', async () => {
      const { b, code, sum } = await later();
      b.adopt(code, sum, at(900), safe());
      await settle();
      expect(b.link).toMatchObject({ code, seed: 1 });
      expect(JSON.stringify([...first.map])).not.toContain(sum);
      // Off and on again, and the older game is back.
      expect(await phone().now(at(20))).toBe('other');
      expect(server.rows()[0]!.sum).toBe(sum);
    });

    it('sends no copy before that is known, and then renews this one without asking', async () => {
      const { b, code, sum } = await later();
      b.adopt(code, sum, at(900), safe());
      const n = requests.length;
      const sent = b.now(at(950));
      await settle();
      expect(requests).toHaveLength(n);
      tell(true);
      expect(await sent).toBeNull();
      expect(await tickThere(phone())).toBe(950);
    });

    it('asks as well if the game could not be kept', async () => {
      const { b, code, sum } = await later();
      b.adopt(code, sum, at(900), safe());
      tell(false);
      expect(await b.now(at(950))).toBe('other');
      b.adopt(code, sum, at(900), false);
      expect(await b.now(at(950))).toBe('other');
      expect(await tickThere(b)).toBe(900);
    });

    it('does not bring back a code that was forgotten meanwhile in another tab', async () => {
      const { b, code, sum } = await later();
      b.adopt(code, sum, at(900), safe());
      await phone().forget(false);
      tell(true);
      expect(await b.now(at(950))).toBe('gone');
      expect(b.link).toBeNull();
    });
  });

  it('keeps room for one game that was put aside', () => {
    const b = phone();
    expect(b.aside()).toBeNull();
    expect(b.setAside(at(10))).toBe(true);
    expect(b.setAside(at(20, 2))).toBe(true);
    expect(phone().aside()).toEqual(at(20, 2));
    first.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    expect(b.setAside(at(30))).toBe(false);
    expect(b.aside()).toEqual(at(20, 2));
  });
});

describe('forgetting', () => {
  it('leaves the copy, or takes it along', async () => {
    const b = phone();
    await b.start(at(10));
    expect(await b.forget(false)).toBeNull();
    expect(b.link).toBeNull();
    expect([...first.map.keys()]).toEqual([]);
    expect(server.rows()).toHaveLength(1);
    await b.start(at(10));
    expect(server.rows()).toHaveLength(2);
    way = down;
    expect(await b.forget(true)).toBe('away');
    expect(b.link).not.toBeNull();
    way = null;
    expect(await b.forget(true)).toBeNull();
    expect(server.rows()).toHaveLength(1);
    expect(b.link).toBeNull();
  });

  it('waits for a copy that is on its way, so that it does not come back', async () => {
    const b = phone();
    await b.start(at(10));
    way = async (go) => {
      await new Promise((done) => setTimeout(done, 20));
      return go();
    };
    const sent = b.now(at(20));
    way = null;
    expect(await b.forget(true)).toBeNull();
    await sent;
    expect(server.rows()).toEqual([]);
    expect(b.link).toBeNull();
  });
});

describe('a phone that goes off without warning', () => {
  const settle = () => new Promise((done) => setTimeout(done, 5));
  /**
   * The browser's database: keeps what it has said it keeps. Every turn takes a moment, one after the other. What a page still has waiting when it goes (`off`) never gets there. Otherwise it would be
   * written once the database answers, and tell the next page what the crash has taken.
   */
  const database = () => {
    const kept = { there: undefined as unknown, way: null as (() => Promise<void>) | null };
    let last: Promise<unknown> = Promise.resolve();
    let open: { gone: boolean }[] = [];
    const page = (): Vault => {
      const me = { gone: false };
      open.push(me);
      const change: Vault['change'] = (work) => {
        const done = last.then(async () => {
          await kept.way?.();
          if (me.gone) throw new DOMException('the page is gone', 'AbortError');
          const next = work(structuredClone(kept.there));
          await Promise.resolve();
          if (next !== undefined) kept.there = structuredClone(next);
        });
        last = done.catch(() => {});
        return done;
      };
      return { change };
    };
    const off = () => {
      for (const o of open) o.gone = true;
      open = [];
    };
    return { kept, page, off };
  };
  const never = async (): Promise<void> => {
    await settle();
    throw new DOMException('no answer', 'TimeoutError');
  };
  let db: ReturnType<typeof database>;
  const here = () => new Backup(BUILD, undefined, ask, undefined, db.page());
  /** localStorage as it was the last time that the browser wrote it down. */
  let written: [string, string][];
  const writeDown = () => (written = [...first.map]);
  /** The pages are gone, and the next one finds a database that answers. */
  const answersNext = () => {
    db.off();
    db.kept.way = null;
  };
  /** Off and on again. */
  const restart = () => {
    db.off();
    first.map.clear();
    for (const [k, v] of written) first.map.set(k, v);
    return here();
  };
  beforeEach(() => {
    db = database();
    writeDown();
  });

  it.each(['before', 'during', 'after'] as const)('still knows its own copies if that happens %s a copy is sent', async (when) => {
    let b = here();
    await b.start(at(10));
    const { code } = b.link!;
    writeDown();
    await b.now(at(20));
    way = async (go) => {
      if (when !== 'before') await go();
      return down();
    };
    if (when === 'after') way = null;
    await b.now(at(30));
    way = null;
    b = restart();
    b.auto(at(40));
    expect(await b.now(at(50))).toBeNull();
    expect(b.link).toMatchObject({ code, failed: null });
    expect(await tickThere(b)).toBe(50);
    expect(server.rows()).toHaveLength(1);
  });

  it('has written the copy down in both places before it leaves', async () => {
    const b = here();
    const seen: string[] = [];
    // The database takes longer than a copy needs to be packed, on any machine. Quicker than that, it would be done in time even if nobody waited for it.
    db.kept.way = async () => {
      for (let i = 0; i < 10; i++) await pack(JSON.stringify(seal(at(i), 0, '', BUILD)));
    };
    way = async (go, init) => {
      const { sum } = JSON.parse(new TextDecoder().decode(await new Response(new Blob([init.body as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())) as Saved;
      const code = (init.headers as Record<string, string>).authorization!.slice(7);
      for (const place of [JSON.stringify(db.kept.there), first.map.get('still-transmitting/backup')!]) {
        expect(place).toContain(code);
        // Of the first one the code is enough: nobody else has it, and whatever lies there may go.
        if (b.link) expect(place).toContain(sum);
      }
      seen.push(sum);
      return go();
    };
    await b.start(at(10));
    await b.now(at(20));
    expect(seen).toHaveLength(2);
  });

  it('uses the code again whose first copy it did not hear of', async () => {
    way = async (go) => {
      await go();
      return down();
    };
    await here().start(at(10));
    way = null;
    const b = restart();
    expect(b.link).toBeNull();
    expect(await b.start(at(20))).toBeNull();
    expect(server.rows()).toHaveLength(1);
  });

  it('tells the database at the next try that the code is new, if that did not work at the first one', async () => {
    way = async (go) => {
      await go();
      return down();
    };
    db.kept.way = never;
    const b = here();
    expect(await b.start(at(10))).toBe('away');
    db.kept.way = null;
    expect(await b.start(at(20))).toBe('away');
    way = null;
    writeDown();
    expect(await restart().start(at(30))).toBeNull();
    expect(server.rows()).toHaveLength(1);
  });

  it.each([['an earlier state of it', at(5)], ['another game', at(20, 2)]])('does not replace the first copy with %s without asking, if the database took the new code and then hung', async (_, state) => {
    // From here on it says nothing any more: what it holds is that the code is new.
    way = async (go) => {
      writeDown();
      db.kept.way = never;
      return go();
    };
    const a = here();
    expect(await a.start(at(10))).toBeNull();
    way = null;
    db.kept.way = null;
    expect(db.kept.there).toHaveProperty('fresh', a.link!.code);
    const b = restart();
    expect(await b.start(state)).toBe('other');
    expect(b.link!.code).toBe(a.link!.code);
    expect(await tickThere(b)).toBe(10);
    // The same game, further on, is what the backup is for.
    const { code } = b.link!;
    first.map.clear();
    db.kept.there = { n: 1, fresh: code, sent: [server.rows()[0]!.sum], of: { [server.rows()[0]!.sum]: { seed: 1, tick: 10 } } };
    expect(await here().start(at(30))).toBeNull();
    expect(server.rows()).toHaveLength(1);
  });

  it('nor a later copy with the same game, if the database took the new code and then hung', async () => {
    way = async (go) => {
      writeDown();
      db.kept.way = never;
      return go();
    };
    const a = here();
    expect(await a.start(at(10))).toBeNull();
    way = null;
    expect(await a.now(at(500))).toBeNull();
    db.kept.way = null;
    const b = restart();
    expect(await b.start(at(110))).toBe('other');
    expect(await tickThere(b)).toBe(500);
  });

  it('takes nothing for its own under a new code that an older version has written down', async () => {
    const a = here();
    expect(await a.start(at(10))).toBeNull();
    const { code } = a.link!;
    first.map.clear();
    db.kept.there = { n: 5, fresh: code };
    const b = here();
    expect(await b.start(at(20))).toBe('other');
    expect(b.link!.code).toBe(code);
  });

  describe('and has only the new code left, while the backup was already on', () => {
    /** Turned on and copied, and off again before the browser has written down more than the code. The database has it all. */
    const crashed = async () => {
      way = async (go) => {
        writeDown();
        return go();
      };
      const a = here();
      expect(await a.start(at(500))).toBeNull();
      way = null;
      expect(JSON.stringify(written)).toContain('fresh');
      db.off();
      return a.link!.code;
    };
    /** Turning it on has replaced nothing, and gives the page that asks: with the code, and with nothing that goes on by itself. */
    const asked = async (b: Backup, code: string, state: GameState) => {
      expect(await b.start(state)).toBe('other');
      expect(await tickThere(b)).toBe(500);
      expect(b.link!.code).toBe(code);
      expect(b.stalled(state)).not.toBeNull();
      // The same for a second tap.
      expect(await b.start(state)).toBe('other');
    };

    it.each(['before it goes on with the game', 'after that'])('does not replace the later copy without asking if the database hangs, when it is turned on again %s', async (when) => {
      const code = await crashed();
      db.kept.way = never;
      let b = restart();
      await through(b);
      expect(b.link).toBeNull();
      if (when === 'after that') b.goOn(at(100), async () => true);
      await asked(b, code, at(110));
      expect(b.stalled(at(110))).toBe('strange');
      if (when !== 'after that') b.goOn(at(110), async () => true);
      // Played for longer than the copy, in this visit and in one in which the database answers.
      expect(await b.now(at(600))).toBe('other');
      answersNext();
      b = here();
      expect(await b.now(at(610))).toBe('other');
      expect(await tickThere(b)).toBe(500);
      // Once, and then no more.
      expect(await b.now(at(620), await seenBy(b))).toBeNull();
      expect(await here().now(at(630))).toBeNull();
      expect(server.rows()).toHaveLength(1);
    });

    it('nor with another game, which would else not count as an earlier one', async () => {
      const code = await crashed();
      db.kept.way = never;
      const b = restart();
      b.goOn(at(5, 2), async () => true);
      await asked(b, code, at(10, 2));
      answersNext();
      const c = here();
      expect(await c.now(at(20, 2))).toBe('other');
      expect(await tickThere(c)).toBe(500);
    });

    it('nor if the database answers in the middle of that, and the player is not told that this game has a copy', async () => {
      const code = await crashed();
      db.kept.way = async () => {
        db.kept.way = null;
        throw new DOMException('not now', 'UnknownError');
      };
      const b = restart();
      await through(b);
      await asked(b, code, at(110));
      expect(b.stalled(at(110))).toBe('older');
    });

    it('nor if the database then says that the code was forgotten, whose copy is still there', async () => {
      const code = await crashed();
      await here().forget(false);
      db.kept.way = async () => {
        db.kept.way = null;
        throw new DOMException('not now', 'UnknownError');
      };
      const b = restart();
      await through(b);
      await asked(b, code, at(110));
      // Whoever turns it on means it, so an older note does not turn it off again.
      const c = here();
      await through(c);
      expect(c.link!.code).toBe(code);
    });

    describe('and the database answered nothing all that time, so it is empty', () => {
      const crashedWithout = async () => {
        db.kept.way = never;
        const code = await crashed();
        db.kept.way = null;
        await settle();
        expect(db.kept.there).toBeUndefined();
        return code;
      };

      it.each([['the older game', at(110)], ['another game', at(10, 2)]])('does not replace the later copy with %s without asking', async (_, state) => {
        const code = await crashedWithout();
        const b = restart();
        await through(b);
        expect(b.link).toBeNull();
        await asked(b, code, state);
        const later = { ...state, tick: 600 };
        expect(await here().now(later)).toBe('other');
        // Once, and then no more.
        const c = here();
        expect(await c.now(later, await seenBy(c))).toBeNull();
        expect(await here().now({ ...state, tick: 610 })).toBeNull();
        expect(server.rows()).toHaveLength(1);
      });

      it('nor in a later visit, because the database does not take the word of localStorage for it', async () => {
        const code = await crashedWithout();
        await through(restart());
        writeDown();
        // A try that gets nowhere writes the code down as well.
        const b = restart();
        way = down;
        expect(await b.start(at(100))).toBe('away');
        way = null;
        writeDown();
        await asked(restart(), code, at(110));
      });

      it('nor does the empty database say that the code was forgotten: over three visits that all end in a crash it stays the only one', async () => {
        const code = await crashedWithout();
        // The second visit. localStorage is not written down again after the first one.
        const b = restart();
        await through(b);
        way = down;
        expect(await b.start(at(100))).toBe('away');
        way = null;
        await asked(restart(), code, at(110));
        expect(server.rows()).toHaveLength(1);
        // Also if nothing is left of localStorage by then.
        first.map.clear();
        db.kept.there = undefined;
        await through(restart());
        first.map.clear();
        const c = here();
        await asked(c, code, at(110));
      });

      it('nor does one that was told of an older code that it was forgotten', async () => {
        await here().start(at(5));
        await here().forget(true);
        const forgotten = db.kept.there;
        expect(JSON.stringify(forgotten)).toMatch(/^\{"n":\d+\}$/);
        db.kept.way = never;
        const code = await crashed();
        db.kept.way = null;
        await settle();
        expect(db.kept.there).toEqual(forgotten);
        await through(restart());
        // The third visit, with what was written down in the first.
        await asked(restart(), code, at(110));
        expect(server.rows()).toHaveLength(1);
      });

      it('but does not put that code in the place of a backup that the database knows of', async () => {
        const a = here();
        await a.start(at(5));
        const { code } = a.link!;
        db.kept.way = never;
        first.map.clear();
        expect(await crashed()).not.toBe(code);
        db.kept.way = null;
        const b = restart();
        await through(b);
        expect(b.link!.code).toBe(code);
        expect(await b.now(at(510))).toBeNull();
        expect(await tickThere(b)).toBe(510);
      });

      it('and uses the code without a question if nothing lies under it', async () => {
        way = async () => {
          writeDown();
          return down();
        };
        db.kept.way = never;
        expect(await here().start(at(10))).toBe('away');
        way = null;
        db.kept.way = null;
        const { fresh } = JSON.parse(new Map(written).get('still-transmitting/backup')!) as { fresh: string };
        const b = restart();
        expect(await b.start(at(20))).toBeNull();
        expect(b.link!.code).toBe(fresh);
        expect(b.stalled(at(20))).toBeNull();
      });
    });
  });

  it('is turned on without a question if the database never answers and the answer got lost, also after a restart, because the checksum of that copy stands beside the code', async () => {
    db.kept.way = never;
    const lost: typeof way = async (go) => {
      await go();
      return down();
    };
    const b = here();
    way = lost;
    expect(await b.start(at(10))).toBe('away');
    expect(await b.start(at(20))).toBe('away');
    way = null;
    // This page has sent what is there.
    expect(await b.start(at(30))).toBeNull();
    expect(server.rows()).toHaveLength(1);
    expect(await here().now(at(40))).toBeNull();

    server.db.prepare('DELETE FROM backups').run();
    first.map.clear();
    way = lost;
    expect(await here().start(at(50))).toBe('away');
    way = null;
    const c = here();
    expect(await c.start(at(60))).toBeNull();
    expect(await here().now(at(70))).toBeNull();
    expect(server.rows()).toHaveLength(1);
  });

  it.each([['another game', at(60, 2)], ['an earlier one', at(40)]])('asks after a lost answer if %s is to take the place of the copy', async (_, state) => {
    way = async (go) => {
      await go();
      return down();
    };
    expect(await here().start(at(50))).toBe('away');
    way = null;
    const b = here();
    expect(await b.start(state)).toBe('other');
    expect(await tickThere(b)).toBe(50);
    expect(await here().now({ ...state, tick: 100 })).toBe('other');
    expect(await b.now({ ...state, tick: 100 }, await seenBy(b))).toBeNull();
    expect(server.rows()).toHaveLength(1);
  });

  it('asks after a lost answer about another game in the same visit, too', async () => {
    way = async (go) => {
      await go();
      return down();
    };
    const b = here();
    expect(await b.start(at(50))).toBe('away');
    way = null;
    expect(await b.start(at(60, 2))).toBe('other');
    expect(await tickThere(b)).toBe(50);
  });

  it('nor does a try that got nowhere in between bring that checksum back', async () => {
    way = async (go) => {
      await go();
      return down();
    };
    expect(await here().start(at(500))).toBe('away');
    writeDown();
    way = down;
    const b = restart();
    await through(b);
    b.goOn(at(100), async () => true);
    expect(await b.start(at(600))).toBe('away');
    way = null;
    const c = restart();
    expect(await c.start(at(610))).toBe('other');
    expect(await tickThere(c)).toBe(500);
  });

  it('knows under a new code what either place knows: here the later copy went out while the database hung', async () => {
    way = down;
    const a = here();
    expect(await a.start(at(10))).toBe('away');
    writeDown();
    expect(await a.start(at(15))).toBe('away');
    way = async (go) => {
      await go();
      return down();
    };
    db.kept.way = never;
    const b = restart();
    expect(await b.start(at(20))).toBe('away');
    way = null;
    answersNext();
    expect(await here().start(at(30))).toBeNull();
    expect(server.rows()).toHaveLength(1);
  });

  it.each(['answers', 'hangs until the next visit'])('asks after a lost answer if the player went on with an earlier game and played past the copy, and the database %s', async (how) => {
    way = async (go) => {
      await go();
      return down();
    };
    expect(await here().start(at(500))).toBe('away');
    way = null;
    writeDown();
    if (how !== 'answers') db.kept.way = never;
    const b = restart();
    await through(b);
    b.goOn(at(100), async () => true);
    await through(b);
    answersNext();
    // Neither of the two places brings the checksum back: one page with both, and one after localStorage was not written down.
    if (how === 'answers') for (const [k, v] of written) first.map.set(k, v);
    const c = here();
    expect(await c.start(at(600))).toBe('other');
    expect(await tickThere(c)).toBe(500);
  });

  it('has the code again that it lost altogether, and makes no other one', async () => {
    const a = here();
    await a.start(at(10));
    const { code } = a.link!;
    const b = restart();
    expect(b.link).toBeNull();
    expect(await b.start(at(20))).toBeNull();
    expect(b.link!.code).toBe(code);
    expect(server.rows()).toHaveLength(1);
  });

  it('takes over the backup of a phone that has it in one place only, with the same code', async () => {
    const link = { code: '', sum: '', sent: [], seed: 1, at: 5, tried: 0, failed: null };
    const old = here();
    await old.start(at(10));
    Object.assign(link, { code: old.link!.code, sum: old.link!.sum });
    db = database();
    first.map.clear();
    first.setItem('still-transmitting/backup', JSON.stringify(link));
    const b = here();
    expect(b.link).toMatchObject(link);
    await through(b);
    expect(db.kept.there).toMatchObject(link);
    expect(await b.now(at(20))).toBeNull();
    expect(b.link!.code).toBe(link.code);
  });

  it('writes nothing down on a phone without a backup', async () => {
    await through(here());
    expect(db.kept.there).toBeUndefined();
    expect([...first.map]).toEqual([]);
  });

  it('does not bring back a code that was forgotten', async () => {
    const a = here();
    await a.start(at(10));
    writeDown();
    expect(await a.forget(false)).toBeNull();
    expect([...first.map]).toEqual([]);
    expect(JSON.stringify(db.kept.there)).toMatch(/^\{"n":\d+\}$/);
    const b = restart();
    await through(b);
    expect(b.link).toBeNull();
    expect([...first.map]).toEqual([]);
    // The next one is there to stay, also if somebody has set the clock back.
    vi.useFakeTimers({ toFake: ['Date'], now: 1000 });
    expect(await b.start(at(20))).toBeNull();
    const { code } = b.link!;
    first.map.clear();
    const c = here();
    await through(c);
    expect(c.link!.code).toBe(code);
  });

  it.each(['a later', 'an earlier'])('does not bring back the copies that no longer count, when localStorage has %s note', async (which) => {
    const a = here();
    await a.start(at(500));
    writeDown();
    a.goOn(at(100), async () => true);
    await a.now(at(110));
    if (which === 'a later') writeDown();
    const b = restart();
    expect(await b.now(at(600))).toBe('other');
    expect(await tickThere(b)).toBe(500);
  });

  describe('and comes back with an older game while the database does not answer', () => {
    const copied = async () => {
      const a = here();
      await a.start(at(10));
      await a.now(at(200));
      const before = [...first.map] as typeof written;
      await a.now(at(500));
      return before;
    };
    const asks = async (b: Backup) => {
      expect(await b.now(at(600))).toBe('other');
      expect(await tickThere(b)).toBe(500);
      // Once, and then no more.
      expect(await b.now(at(610), await seenBy(b))).toBeNull();
      expect(await here().now(at(620))).toBeNull();
    };

    it.each([
      ['has the latest note', 'in the next visit'], ['has the latest note', 'late'],
      ['has the note of an earlier copy', 'in the next visit'], ['has the note of an earlier copy', 'late'],
      ['has lost everything', 'in the next visit'], ['has lost everything', 'late'],
    ])('asks also after that has been played for longer than the copy, if localStorage %s and the database answers %s', async (what, when) => {
      const before = await copied();
      if (what === 'has the latest note') writeDown();
      if (what === 'has the note of an earlier copy') written = before;
      let answer = () => {};
      const late = new Promise<void>((done) => (answer = done));
      db.kept.way = when === 'late' ? () => late : never;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      let b = restart();
      // Later than one of the copies and earlier than the other.
      b.goOn(at(300), async () => true);
      if (when === 'late') answer();
      await vi.runAllTimersAsync();
      vi.useRealTimers();
      await settle();
      if (when !== 'late') {
        // It is played on and opened again, still without an answer.
        b = here();
        b.goOn(at(550), async () => true);
        await settle();
        await settle();
        answersNext();
        b = here();
        b.goOn(at(560), async () => true);
      }
      await asks(b);
    });

    it('asks also if the page was closed right after that', async () => {
      await copied();
      writeDown();
      db.kept.way = never;
      restart().goOn(at(300), () => new Promise(() => {}));
      answersNext();
      await asks(here());
    });

    it('still knows the copies that were made of the older game meanwhile, and those from before it', async () => {
      await copied();
      writeDown();
      db.kept.way = never;
      const b = restart();
      b.goOn(at(300), async () => true);
      expect(await b.now(at(310), await seenBy(b))).toBeNull();
      answersNext();
      const c = here();
      expect(await c.now(at(320))).toBeNull();
      expect(await tickThere(c)).toBe(320);
      expect(c.stalled(at(320))).toBeNull();
    });

    it('stays that way if the database gives up in the middle of the next note', async () => {
      written = await copied();
      db.kept.way = never;
      restart().goOn(at(300), async () => true);
      await settle();
      await settle();
      answersNext();
      const { there } = db.kept;
      here();
      await settle();
      // It has read the old note, and then what was written in its place did not stay.
      db.kept.there = there;
      await asks(here());
    });
  });

  it('does not count what was known before a copy was loaded, if both notes have the same number by accident', async () => {
    const a = here();
    await a.start(at(500));
    const { code, sum } = a.link!;
    db.kept.way = never;
    const b = here();
    b.adopt(code, '0'.repeat(16), at(50));
    answersNext();
    Object.assign(db.kept.there as object, { n: (b.link as unknown as { n: number }).n });
    const c = here();
    await settle();
    expect(c.link!.sent).not.toContain(sum);
    expect(await c.now(at(600))).toBe('other');
  });

  it('asks before it replaces a later copy whose answer it never got', async () => {
    const a = here();
    await a.start(at(500));
    way = async (go) => {
      await go();
      return down();
    };
    expect(await a.now(at(600))).toBe('away');
    way = null;
    writeDown();
    // From the title page, before the game goes on.
    expect(await restart().now(at(550))).toBe('other');
    const b = here();
    b.goOn(at(550), async () => true);
    expect(await b.now(at(700))).toBe('other');
    expect(await tickThere(b)).toBe(600);
  });

  it('does not bring it back either if the database did not work at that moment', async () => {
    const a = here();
    await a.start(at(10));
    db.kept.way = async () => {
      throw new DOMException('blocked', 'UnknownError');
    };
    expect(await a.forget(false)).toBeNull();
    expect(a.link).toBeNull();
    expect(JSON.stringify([...first.map])).not.toContain('code');
    answersNext();
    const b = here();
    await through(b);
    expect(b.link).toBeNull();
    expect([...first.map]).toEqual([]);
  });

  it('sends copies all the same if the database never answers, and waits for it once', async () => {
    let asked = 0;
    db.kept.way = async () => {
      asked++;
      await never();
    };
    const b = here();
    expect(await b.start(at(10))).toBeNull();
    expect(await b.now(at(20))).toBeNull();
    expect(await tickThere(b)).toBe(20);
    expect(asked).toBeGreaterThan(1);
    db.kept.way = () => new Promise((done) => setTimeout(done, 60_000));
    // It would hold up this one for a minute.
    expect(await b.now(at(30))).toBeNull();
    expect(await b.forget(true)).toBeNull();
    expect(server.rows()).toEqual([]);
  });

  it('asks the real one to have each change on the disk before it says that it is done, or a phone whose power goes would lose it', async () => {
    const asked: unknown[][] = [];
    const names: string[] = [];
    const transaction = (...how: unknown[]) => {
      asked.push(how);
      throw new DOMException('that was all', 'UnknownError');
    };
    vi.stubGlobal('indexedDB', {
      open: (name: string) => {
        names.push(name);
        const r = { result: { transaction }, onsuccess: () => {} };
        queueMicrotask(() => r.onsuccess());
        return r;
      },
    });
    const b = phone();
    expect(await b.start(at(10))).toBeNull();
    expect(await b.now(at(20))).toBeNull();
    expect(await b.forget(false)).toBeNull();
    expect(new Set(names)).toEqual(new Set(['still-transmitting/backup']));
    expect(asked.length).toBeGreaterThan(5);
    for (const how of asked) expect(how).toEqual(['saves', 'readwrite', { durability: 'strict' }]);
  });

  it('gives up on a real one that opens and then says nothing', async () => {
    vi.stubGlobal('indexedDB', { open: () => ({}) });
    const b = new Backup(BUILD, undefined, ask, undefined, new DatabaseShelf('x', 20, 'strict'));
    expect(await b.start(at(10))).toBeNull();
    expect(await b.now(at(20))).toBeNull();
    expect(await tickThere(b)).toBe(20);
  });

  it('does not take an old code for the latest while the database has not answered', async () => {
    const a = here();
    await a.start(at(10));
    writeDown();
    await a.forget(false);
    expect(await a.start(at(11))).toBeNull();
    const { code } = a.link!;
    db.kept.way = never;
    // This phone only knows the first code now, and renews that one meanwhile.
    const b = restart();
    expect(await b.now(at(20))).toBeNull();
    expect(b.link!.code).not.toBe(code);
    answersNext();
    const c = here();
    await through(c);
    expect(c.link!.code).toBe(code);
  });

  it('knows its copies again as soon as the database answers, if that was late', async () => {
    await here().start(at(10));
    writeDown();
    const a = here();
    await a.now(at(20));
    const { sum } = a.link!;
    db.kept.way = never;
    const b = restart();
    expect(await b.now(at(30))).toBe('other');
    db.kept.way = null;
    // The same page, without a new start.
    await b.now(at(31));
    // Nothing has waited for it. The database does one thing after the other, so once it has done this one, it has answered.
    await db.page().change(() => undefined);
    expect(b.link!.sent).toContain(sum);
    expect(await b.now(at(40))).toBeNull();
    expect(await tickThere(b)).toBe(40);
  });

  it('does not forget the copies that it made before the database answered', async () => {
    await here().start(at(10));
    writeDown();
    way = down;
    await here().now(at(20));
    way = null;
    db.kept.way = never;
    expect(await restart().now(at(30))).toBeNull();
    answersNext();
    // The next time that the game is opened.
    const b = here();
    expect(await b.now(at(40))).toBeNull();
    expect(await tickThere(b)).toBe(40);
  });

  it('knows the copies of another tab as well, whichever is done first', async () => {
    const [a, b] = [here(), here()];
    await a.start(at(10));
    let answer = () => {};
    const slow = new Promise<void>((done) => (answer = done));
    let one!: Promise<unknown>;
    await new Promise<void>((arrived) => {
      way = async (go) => {
        const r = await go();
        arrived();
        await slow;
        return r;
      };
      one = a.now(at(20));
    });
    expect(requests).toHaveLength(2);
    way = async (go) => {
      await go();
      return down();
    };
    expect(await b.now(at(30))).toBe('away');
    answer();
    expect(await one).toBeNull();
    way = null;
    expect(await restart().now(at(40))).toBeNull();
    // Forgotten in one, it does not come back from the other.
    way = async (go) => {
      const r = await go();
      await settle();
      return r;
    };
    const two = b.now(at(50));
    await b.forget(false);
    await two;
    expect(a.link).toBeNull();
    expect(here().link).toBeNull();
    // Which is not the same as a code without a copy.
    expect(await a.now(at(60))).toBe('gone');
  });

  it('knows the copies of another tab also if the database does not work', async () => {
    db.kept.way = async () => {
      throw new DOMException('blocked', 'UnknownError');
    };
    const [a, b] = [here(), here()];
    await a.start(at(10));
    let answer = () => {};
    const slow = new Promise<void>((done) => (answer = done));
    let one!: Promise<unknown>;
    await new Promise<void>((arrived) => {
      way = async (go) => {
        const r = await go();
        arrived();
        await slow;
        return r;
      };
      one = a.now(at(20));
    });
    expect(requests).toHaveLength(2);
    // It hears that there is another copy, but not that its own has taken the place of that.
    way = async (go) => {
      const r = await go();
      return r.ok ? down() : r;
    };
    expect(await b.now(at(30))).toBe('away');
    answer();
    expect(await one).toBeNull();
    way = null;
    expect(await tickThere(b)).toBe(30);
    expect(await a.now(at(40))).toBeNull();
    expect(await tickThere(a)).toBe(40);
  });

  it('still knows a copy whose answer got lost after a long time without a connection', async () => {
    const b = here();
    await b.start(at(10));
    way = async (go) => {
      await go();
      return down();
    };
    await b.now(at(20));
    way = down;
    for (let i = 0; i < 100; i++) await b.now(at(21 + i));
    way = null;
    expect(await b.now(at(200))).toBeNull();
  });

  it('is stopped as ever by a copy from elsewhere, and replaces only the one that the player has seen', async () => {
    const a = here();
    await a.start(at(10));
    const { code } = a.link!;
    const mine = db;
    hold(own());
    db = database();
    const other = here();
    const r = await other.fetch(code);
    if (!('state' in r)) throw new Error(r.failed);
    other.adopt(code, r.sum, r.state);
    await other.now(at(900));
    const seen = await other.fetch(code);
    if (!('state' in seen)) throw new Error(seen.failed);
    hold(first);
    db = mine;
    writeDown();
    const b = restart();
    expect(await b.now(at(20))).toBe('other');
    expect(b.stalled(at(20))).toBe('strange');
    // The other phone goes on while the player reads the question.
    hold(own());
    db = database();
    const third = here();
    third.adopt(code, seen.sum, seen.state);
    expect(await third.now(at(950))).toBeNull();
    hold(first);
    expect(await b.now(at(20), seen.sum)).toBe('other');
    expect(await tickThere(b)).toBe(950);
    const now = await b.fetch(code);
    if (!('state' in now)) throw new Error(now.failed);
    expect(await b.now(at(20), now.sum)).toBeNull();
    expect(await tickThere(b)).toBe(20);
    expect(b.stalled(at(20))).toBeNull();
    expect(b.link!.code).toBe(code);
  });
});

describe('a game that may not be on the disk', () => {
  const settle = () => new Promise((done) => setTimeout(done, 20));
  /** A phone whose game gets to the disk when the test says so. */
  const slowly = () => {
    const b = phone();
    let tell: (safe: boolean) => void = () => {};
    b.keep = () => new Promise((done) => (tell = done));
    return { b, tell: (safe: boolean) => tell(safe) };
  };
  const without = () => Object.assign(phone(), { keep: async () => false });
  const noted = () => JSON.stringify([...first.map]);
  const sumThere = () => server.rows()[0]!.sum;

  it('keeps its copy waiting, and nothing is written down before that', async () => {
    await phone().start(at(10));
    const { b, tell } = slowly();
    const before = noted();
    const n = requests.length;
    const sent = b.now(at(20));
    await settle();
    expect(requests).toHaveLength(n);
    expect(noted()).toBe(before);
    tell(true);
    expect(await sent).toBeNull();
    expect(noted()).toContain(sumThere());
  });

  it('is copied all the same, but only the page that is open knows the copy: the next one asks', async () => {
    await phone().start(at(10));
    const b = without();
    expect(await b.now(at(20))).toBeNull();
    expect(noted()).not.toContain(sumThere());
    // The game in this page is the later one, so nobody has to be asked.
    expect(await b.now(at(30))).toBeNull();
    expect(await tickThere(b)).toBe(30);
    const sum = sumThere();
    expect(await phone().now(at(25))).toBe('other');
    const c = phone();
    expect(await c.now(at(40))).toBe('other');
    expect(sumThere()).toBe(sum);
    expect(c.whence(at(30))).toBe('here');
    // Once, and then no more.
    expect(await c.now(at(40), await seenBy(c))).toBeNull();
    expect(await phone().now(at(50))).toBeNull();
  });

  it('also when it takes the place of a copy that the player gave up', async () => {
    await phone().start(at(10));
    const b = without();
    expect(await b.now(at(20, 2), await seenBy(b))).toBeNull();
    expect(noted()).not.toContain(sumThere());
    expect(await phone().now(at(30, 2))).toBe('other');
  });

  it('also when it is the first one, under a code that the phone then has in any case', async () => {
    const b = without();
    way = async (go) => {
      await go();
      return down();
    };
    expect(await b.start(at(10))).toBe('away');
    expect(noted()).toBe('[]');
    way = null;
    // The same page uses the code again.
    expect(await b.start(at(11))).toBeNull();
    expect(server.rows()).toHaveLength(1);
    expect(b.link).toMatchObject({ seed: 1, failed: null });
    expect(await phone().now(at(5))).toBe('other');
  });

  it('counts as soon as it gets there, for every copy that was made before', async () => {
    await phone().start(at(10));
    const { b, tell } = slowly();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const sent = b.now(at(20));
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();
    expect(await sent).toBeNull();
    expect(noted()).not.toContain(sumThere());
    tell(true);
    await vi.waitFor(() => expect(noted()).toContain(sumThere()));
    expect(await phone().now(at(30))).toBeNull();
  });

  it('gets another moment if the page was asleep, because the time ran out without it', async () => {
    await phone().start(at(10));
    const { b, tell } = slowly();
    const n = requests.length;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const sent = b.now(at(20));
    const { now } = performance;
    let slept = 0;
    performance.now = () => now.call(performance) + slept;
    await vi.advanceTimersByTimeAsync(2000);
    slept = 3_600_000;
    await vi.advanceTimersByTimeAsync(1000);
    tell(true);
    vi.useRealTimers();
    performance.now = now;
    expect(await sent).toBeNull();
    expect(requests).toHaveLength(n + 1);
    expect(noted()).toContain(sumThere());
  });
});

describe('an older game than the copy', () => {
  const settle = () => new Promise((done) => setTimeout(done, 20));
  const sure = async () => true;

  it('never takes its place without asking, by itself or by hand, and the player is told', async () => {
    await phone().start(at(500));
    const b = phone();
    const n = requests.length;
    b.auto(at(100));
    await settle();
    expect(requests).toHaveLength(n);
    expect(await b.now(at(100))).toBe('other');
    expect(b.stalled(at(100))).toBe('older');
    expect(b.stalled(at(500))).toBeNull();
    expect(await tickThere(b)).toBe(500);
  });

  it('is not forgotten to be one when it has been played for longer than the copy, also after a restart', async () => {
    await phone().start(at(500));
    const b = phone();
    b.goOn(at(100), sure);
    expect(await b.now(at(600))).toBe('other');
    const c = phone();
    expect(await c.now(at(700))).toBe('other');
    expect(c.stalled(at(700))).toBe('strange');
    expect(await c.now(at(700), await seenBy(c))).toBeNull();
    expect(c.stalled(at(700))).toBeNull();
    expect(await phone().now(at(800))).toBeNull();
  });

  it('is noted at once, and stays so however long the phone takes to say whether another tab has the game', async () => {
    await phone().start(at(500));
    const b = phone();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    b.goOn(at(100), () => new Promise(() => {}));
    // Not even that long: the page may be closed at any moment.
    expect(phone().stalled(at(600))).toBe('strange');
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();
    await settle();
    expect(b.stalled(at(600))).toBe('strange');
    expect(await phone().now(at(600))).toBe('other');
  });

  it('keeps nothing else waiting for longer than a moment, if the phone never says whether another tab has the game', async () => {
    await phone().start(at(500));
    const b = phone();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    b.goOn(at(100), () => new Promise(() => {}));
    const sent = b.now(at(600));
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();
    expect(await Promise.race([sent, new Promise((done) => setTimeout(() => done('still waiting'), 2000))])).toBe('other');
    expect(await tickThere(b)).toBe(500);
  });

  it('is not forgotten to be one either if the copy came from this page, which could not keep its game', async () => {
    const b = Object.assign(phone(), { keep: async () => false });
    await b.start(at(400));
    await b.now(at(500));
    b.goOn(at(100), sure);
    expect(await b.now(at(600))).toBe('other');
    expect(await tickThere(b)).toBe(500);
  });

  it('that lies in another tab changes nothing for the one that has gone on', async () => {
    const a = phone();
    await a.start(at(500));
    phone().goOn(at(100), async () => false);
    await settle();
    expect(a.stalled(at(600))).toBeNull();
    expect(await a.now(at(600))).toBeNull();
    // Nor does going on with the latest.
    const c = phone();
    c.goOn(at(600), sure);
    expect(await c.now(at(700))).toBeNull();
  });

  it('is named for what it is after a copy has been loaded that the phone has not kept', async () => {
    const b = phone();
    await b.start(at(500));
    const { code, sum } = b.link!;
    b.adopt(code, sum, at(500), false);
    const c = phone();
    expect(c.stalled(at(100))).toBe('loaded');
    expect(c.stalled(at(100, 2))).toBe('loaded');
    expect(c.whence(at(500))).toBe('loaded');
    expect(c.whence(at(501))).toBeNull();
    expect(c.stalled(at(500))).toBeNull();
    expect(await c.now(at(510))).toBe('other');
    expect(c.stalled(at(510))).toBe('unsure');
    expect(await c.now(at(510), await seenBy(c))).toBeNull();
    expect(c.stalled(at(100, 2))).toBe('game');
  });

  it('is taken as before if an earlier version has not written down how far the copy was', async () => {
    const a = phone();
    await a.start(at(500));
    const { tick: _, from: __, ...old } = a.link!;
    first.setItem('still-transmitting/backup', JSON.stringify(old));
    expect(phone().stalled(at(600))).toBeNull();
    expect(await phone().now(at(600))).toBeNull();
    expect(phone().link!.tick).toBe(600);
  });
});

describe('answers that make no sense', () => {
  const page = '<!doctype html><title>Welcome to our hotel</title>';
  it.each<[string, () => Promise<Response>]>([
    ['no connection', down],
    ['a page with a 200', async () => new Response(page, { headers: { 'content-type': 'text/html' } })],
    ['a page with a 404', async () => new Response(page, { status: 404 })],
    ['an error page', async () => new Response(page, { status: 502 })],
    ['nothing at all', async () => new Response(null, { status: 204 })],
    ['other JSON', async () => Response.json({ status: 'fine' })],
    ['an unknown word', async () => Response.json({ error: 'constructor' }, { status: 400 })],
    ['null', async () => Response.json(null)],
    ['far too much', async () => new Response(new Uint8Array(4e6))],
    ['a cut connection', async () => new Response(new ReadableStream({ pull: (c) => c.error(new TypeError('cut')) }))],
  ])('%s', async (_, answer) => {
    const b = phone();
    await b.start(at(10));
    way = answer;
    expect(await b.now(at(20))).toBe('away');
    expect(await b.fetch(b.link!.code)).toEqual({ failed: 'away' });
    expect(await b.forget(true)).toBe('away');
    way = null;
    expect(await tickThere(b)).toBe(10);
  });

  it('gives up on one that never comes', async () => {
    const b = phone(BUILD, 20);
    way = (_, { signal }) => new Promise((__, fail) => signal!.addEventListener('abort', () => fail(new DOMException('stopped', 'AbortError'))));
    expect(await b.start(at(10))).toBe('away');
  });

  it('passes on what the server says', async () => {
    server = backupServer(1);
    const b = phone();
    expect(await b.start(at(10))).toBeNull();
    expect(await b.now(at(20))).toBe('busy');
    server = backupServer();
    expect(await b.fetch(b.link!.code)).toEqual({ failed: 'unknown' });
  });
});
