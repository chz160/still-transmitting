import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Backup, EVERY, EVERY_AWAY } from '../../src/platform/backup.ts';
import { pack } from '../../src/platform/backupBody.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, SAVE_VERSION, seal, sumOf, type Saved } from '../../src/sim/save.ts';
import type { GameState } from '../../src/sim/types.ts';
import { rob } from '../../src/sim/systems/theft.ts';
import { backupServer, type BackupServer } from '../helpers/backupServer.ts';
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

const tickThere = async (b: Backup) => {
  const r = await b.fetch(b.link!.code);
  return 'state' in r ? r.state.tick : r.failed;
};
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
  const settle = () => new Promise((done) => setTimeout(done, 30));

  it('does nothing without a backup', async () => {
    phone().auto(at(10));
    await settle();
    expect(requests).toEqual([]);
  });

  it('renews the copy, but not all the time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const b = phone();
    await b.start(at(10));
    b.auto(at(20));
    await settle();
    b.auto(at(30));
    await settle();
    expect(await tickThere(b)).toBe(20);
    vi.setSystemTime(Date.now() + EVERY);
    b.auto(at(40));
    await settle();
    expect(await tickThere(b)).toBe(40);
  });

  it('says nothing when it fails, and notes it for the page', async () => {
    const b = phone();
    await b.start(at(10));
    way = down;
    expect(() => b.auto(at(20))).not.toThrow();
    await settle();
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
    await settle();
    const n = requests.length;
    way = null;
    vi.setSystemTime(Date.now() + EVERY_AWAY - 1);
    b.auto(at(30));
    await settle();
    expect(requests).toHaveLength(n);
    vi.setSystemTime(Date.now() + 1);
    b.auto(at(40));
    await settle();
    expect(await tickThere(b)).toBe(40);
    // And then as seldom as ever.
    vi.setSystemTime(Date.now() + EVERY_AWAY);
    b.auto(at(50));
    await settle();
    expect(await tickThere(b)).toBe(40);
  });

  it('never puts another game in the place of the copy', async () => {
    const b = phone();
    await b.start(at(500));
    b.auto(at(1, 2));
    await settle();
    expect(await b.now(at(1, 2))).toBe('other');
    expect(await tickThere(b)).toBe(500);
    // Only when the player says so.
    expect(await b.now(at(1, 2), true)).toBeNull();
    expect(await tickThere(b)).toBe(1);
    expect(b.follows(at(9, 2))).toBe(true);
  });

  it('stops when the copy comes from another phone, until the player decides', async () => {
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
    await settle();
    expect(old.link!.failed).toBe('other');
    const n = requests.length;
    old.auto(at(30));
    await settle();
    expect(requests).toHaveLength(n);
    expect(await tickThere(old)).toBe(900);
    expect(await old.now(at(40), true)).toBeNull();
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
      expect(await b.now(state, true)).toBeNull();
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
    expect(await plant(b, { v: SAVE_VERSION + 1 })).toEqual({ failed: 'newer' });
    expect(await b.fetch(b.link!.code)).toEqual({ failed: 'newer' });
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
    expect(await plant(b, { sum: 'f'.repeat(16) })).toEqual({ failed: 'damaged' });
    // Handed out by somebody who means harm, and past the server's own check.
    for (const n of ['<img src=x onerror=alert(1)>', '1" onclick="alert(1)']) {
      const trap = at(10);
      trap.player.pack = [{ item: 'wood', n: n as unknown as number }];
      expect(await plant(b, { text: JSON.stringify(trap) })).toEqual({ failed: 'damaged' });
    }
    server.db.prepare('UPDATE backups SET data = ?').run(new Uint8Array([1, 2, 3]));
    expect(await b.fetch(b.link!.code)).toEqual({ failed: 'damaged' });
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
