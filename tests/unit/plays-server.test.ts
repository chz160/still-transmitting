import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backup } from '../../worker/backup.ts';
import { MOST, plays } from '../../worker/plays.ts';
import { MOMENTS, MOST_BYTES, MOST_MOMENTS, playIn, QUALITY_WORDS, type Moment, type Play, type What } from '../../src/platform/playsBody.ts';
import { QUALITIES } from '../../src/platform/settings.ts';
import { report } from '../../scripts/playsTable.ts';
import { AT, playsServer, type PlaysServer } from '../helpers/playsServer.ts';

/** The Worker's side of the play statistics (#202). */

const HOUR = 3_600_000;
const idOf = (i: number) => i.toString(16).padStart(32, '0');
const play = (o: Partial<Play> = {}): Play => ({
  v: 2, id: idOf(1), n: 2, build: '2f3efc0', began: true, play: 720, pages: 65, day: 1, area: 'island', region: 'pinewood', nth: 1, difficulty: 'normal', quality: 'auto', level: 'medium', fps: 60,
  moments: [['begun', '', 1, 1, 0], ['region', 'coast', 1, 1, 0], ['region', 'pinewood', 1, 1, 640]], ...o,
});

let server: PlaysServer;
beforeEach(() => void (server = playsServer()));
afterEach(() => vi.useRealTimers());
const said = async (r: Response) => [r.status, ((await r.json()) as { error?: string }).error ?? 'ok'] as const;
const OK = [200, 'ok'];
const posted = () => new Request(`${AT}/api/plays`, { method: 'POST', headers: { origin: AT, 'content-type': 'application/json' }, body: JSON.stringify(play()) });

describe('a message', () => {
  it('makes one row for each game, which the next one replaces', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 20, 40) });
    expect(await said(await server.send(play()))).toEqual(OK);
    vi.setSystemTime(Date.UTC(2026, 11, 31, 22, 5));
    const later = play({ n: 3, play: 9000, day: 4 });
    expect(await said(await server.send(later))).toEqual(OK);
    await server.send(play({ id: idOf(2) }));
    const hour = Date.UTC(2026, 11, 31) / HOUR;
    expect(server.rows()).toEqual([
      { id: idOf(1), first: hour + 20, last: hour + 22, n: 3, body: JSON.stringify(later) },
      { id: idOf(2), first: hour + 22, last: hour + 22, n: 2, body: JSON.stringify(play({ id: idOf(2) })) },
    ]);
  });

  it('counts once however often it comes, and one that was overtaken changes nothing', async () => {
    await server.send(play({ n: 5, play: 5000 }));
    const before = server.rows();
    expect(await said(await server.send(play({ n: 5, play: 5000 })))).toEqual(OK);
    expect(await said(await server.send(play({ n: 4, play: 4000 })))).toEqual(OK);
    expect(server.rows()).toEqual(before);
  });

  it('leaves nothing about who sent it: only the fields of the message, and the hour', async () => {
    await server.send(play(), { 'cf-connecting-ip': '203.0.113.77', 'user-agent': 'Somebody/1.0', 'accept-language': 'de-AT', referer: `${AT}/?who=me` });
    const all = JSON.stringify([server.rows(), server.db.prepare('SELECT * FROM days').all()]);
    expect(all).not.toMatch(/203\.0|Somebody|de-AT|who=me/);
    expect(Object.keys(server.rows()[0]!)).toEqual(['id', 'first', 'last', 'n', 'body']);
    expect(readFileSync('worker/plays.ts', 'utf8')).not.toMatch(/console\.|request\.cf|user-agent/i);
  });
});

/** What a page sends that was opened before there was a difficulty (#231). */
const before = (o: Partial<Play> = {}): Play => {
  const { difficulty: _, ...rest } = play(o);
  return { ...rest, v: 1 };
};
describe('a message of the version before', () => {
  it('is let in as it is, and so is the next one of the same game after the update', async () => {
    expect(await said(await server.send(before()))).toEqual(OK);
    expect(server.games()).toEqual([before()]);
    expect(await said(await server.send(play({ n: 3, difficulty: 'easy' })))).toEqual(OK);
    expect(server.games()).toEqual([play({ n: 3, difficulty: 'easy' })]);
  });
});

describe('what is refused', () => {
  const bad: [string, unknown][] = [
    ['no JSON', '{"v":1'], ['a list', []], ['null', null], ['a field too many', { ...play(), name: 'Noah' }], ['a field too few', (({ fps: _, ...o }) => o)(play())],
    ['another version', { ...play(), v: 3 }], ['the old version with a field that it did not have', { ...play(), v: 1 }], ['the new version without it', (({ difficulty: _, ...o }) => o)(play())], ['a free word as the difficulty', { ...play(), difficulty: 'Noah' }], ['an id of another kind', play({ id: 'ABCD-EFGH' })], ['no count', play({ n: 0 })], ['half a second', play({ play: 1.5 })], ['time that runs back', play({ pages: -1 })],
    ['a free word as the build', play({ build: 'my name' })], ['an unknown place', { ...play(), area: 'Vienna' }], ['the test map', play({ area: 'test' })], ['an unknown region', play({ region: 'here' })],
    ['a browser string as the quality', play({ quality: 'Mozilla/5.0' })], ['an unknown level', play({ level: 'ultra' })], ['no truth', { ...play(), began: 1 }],
    ['an unknown moment', { ...play(), moments: [['slept', '', 1, 1, 0]] }], ['one from the prototype', { ...play(), moments: [['toString', '', 1, 1, 0]] }], ['a cause of another moment', { ...play(), moments: [['region', 'kept', 1, 1, 0]] }],
    ['a moment with more to say', { ...play(), moments: [['begun', '', 1, 1, 0, 'x']] }], ['half known times', { ...play(), moments: [['begun', '', 1, null, 0]] }], ['no moments', { ...play(), moments: {} }],
    ['too many moments', play({ moments: Array.from({ length: MOST_MOMENTS + 1 }, (): Moment => ['begun', '', 1, 1, 0]) })],
  ];
  it.each(bad)('%s', async (_, body) => {
    expect(await said(await server.send(body))).toEqual([400, 'play']);
    expect(server.ran).toEqual([]);
  });

  it('what is too large, whatever it says about its length', async () => {
    const large = JSON.stringify(play()) + ' '.repeat(MOST_BYTES);
    expect(await said(await server.send(large))).toEqual([413, 'large']);
    expect(await said(await server.send(large, { 'content-length': '10' }))).toEqual([413, 'large']);
    expect(server.ran).toEqual([]);
  });

  it('everything but a POST of JSON from a page of the same address', async () => {
    for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS', 'HEAD']) expect((await server.call({ method })).status, method).toBe(405);
    expect(await said(await server.send(play(), { origin: 'https://elsewhere.test' }))).toEqual([403, 'origin']);
    expect(await said(await server.call({ method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))).toEqual([403, 'origin']);
    // The kinds that a page of another address may send without asking first.
    expect(await said(await server.send(play(), { 'content-type': 'text/plain' }))).toEqual([415, 'type']);
    expect(server.ran).toEqual([]);
  });

  it('more than so many from one line in a minute, by a limiter of its own', async () => {
    server = playsServer(2);
    const from = (ip: string) => server.send(play(), { 'cf-connecting-ip': ip });
    for (const want of [200, 200, 429]) expect((await from('2001:db8:1:2::1')).status).toBe(want);
    expect((await from('2001:db8:1:2:ffff::9')).status).toBe(429);
    expect((await from('2001:db8:1:3::1')).status).toBe(200);
  });
});

describe('somebody who sends made-up games', () => {
  it('gets no more in than the limits of a day, and beyond them costs one look at one row', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 12) });
    for (let i = 1; i <= MOST.fresh; i++) await server.send(play({ id: idOf(i) }));
    expect(await said(await server.send(play({ id: idOf(9999) })))).toEqual([429, 'full']);
    expect(server.rows()).toHaveLength(MOST.fresh);
    // Those that are known go on.
    expect(await said(await server.send(play({ n: 9 })))).toEqual(OK);
    server.db.prepare('UPDATE days SET messages = ?').run(MOST.messages);
    server.ran.length = 0;
    expect(await said(await server.send(play({ n: 10 })))).toEqual([429, 'full']);
    expect(server.ran).toHaveLength(1);
    expect(server.rows()[0]!.n).toBe(9);
    vi.setSystemTime(Date.UTC(2027, 0, 1, 0, 1));
    expect(await said(await server.send(play({ n: 10 })))).toEqual(OK);
    expect(await said(await server.send(play({ id: idOf(9999) })))).toEqual(OK);
  });

  it('cannot fill the table beyond its limit, nor have it counted again and again', async () => {
    const fill = server.db.prepare('INSERT INTO plays (id, first, last, n, body) VALUES (?, ?, ?, 1, ?)');
    const now = Math.floor(Date.now() / HOUR);
    for (let i = 0; i < MOST.games; i++) fill.run(idOf(i + 50_000), now, now, '{}');
    for (let i = 0; i < MOST.fresh + 20; i++) expect(await said(await server.send(play({ id: idOf(i + 1) })))).toEqual([429, 'full']);
    expect(server.rows()).toHaveLength(MOST.games);
    expect(server.ran.filter((s) => s.includes('COUNT(*)'))).toHaveLength(MOST.fresh);
  });

  it('leaves most of what the free plan writes and reads in a day to the backups, also if it happens to the preview and to production', () => {
    const [writes, reads, workers] = [100_000, 5_000_000, 2];
    // Two rows for a message and one more for a new game, and all old games go on the same day.
    expect(workers * (MOST.messages * 2 + MOST.fresh + MOST.games)).toBeLessThan(writes * 0.15);
    // For a message four rows, and for a new game the table twice, and once more all the days.
    expect(workers * (MOST.messages * 4 + MOST.fresh * (2 * MOST.games + MOST.days))).toBeLessThan(reads * 0.1);
  });
});

it('a game that nobody has gone on with for a year is gone with the next new one', async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 1) });
  await server.send(play());
  await server.send(play({ id: idOf(2) }));
  vi.setSystemTime(Date.UTC(2026, 0, 1) + (MOST.days - 1) * 24 * HOUR);
  await server.send(play({ id: idOf(2), n: 3 }));
  vi.setSystemTime(Date.UTC(2026, 0, 1) + (MOST.days + 1) * 24 * HOUR);
  await server.send(play({ id: idOf(3) }));
  expect(server.rows().map((r) => r.id)).toEqual([idOf(2), idOf(3)]);
});

it('says so without a reason when the database or the limiter fails, or is not there', async () => {
  const no = () => {
    throw new Error('D1_ERROR: secret');
  };
  const fetch = (env: object) => plays(posted(), env as never);
  for (const env of [{ ...server.env, PLAYS: { prepare: no } }, { ...server.env, PLAYS_LIMITER: { limit: no } }, {}]) {
    const r = await fetch(env);
    expect([r.status, await r.text()]).toEqual([503, '{"error":"away"}']);
  }
  expect((await fetch(server.env)).status).toBe(200);
});

it('touches nothing that belongs to the backups, and the backups nothing of it', async () => {
  const none = new Proxy({}, { get: (_, k) => { throw new Error(`asked for ${String(k)}`); } });
  const both = { DB: none, LIMITER: none, ...server.env };
  const r = await plays(posted(), both as never);
  expect(r.status).toBe(200);
  const seen: string[] = [];
  const env = { PLAYS: none, PLAYS_LIMITER: none, DB: none, LIMITER: { limit: async () => (seen.push('LIMITER'), { success: true }) } };
  expect((await backup(new Request(`${AT}/api/backup`), env as never)).status).toBe(404);
  expect(seen).toEqual(['LIMITER']);
  // In the settings of the Workers too: four databases and four limiters, none of them shared.
  const config = readFileSync('wrangler.jsonc', 'utf8');
  expect(new Set(config.match(/"namespace_id": "\d+"/g))).toHaveProperty('size', 4);
  expect(new Set(config.match(/"database_name": "[^"]+"/g))).toHaveProperty('size', 4);
});

describe('the list of what may be said', () => {
  it('fits into a message at its longest', () => {
    const all = (Object.entries(MOMENTS) as [What, readonly string[]][]).flatMap(([what, of]) => of.map((o) => [what, o] as const)).sort((a, b) => b.join().length - a.join().length);
    const moments = Array.from({ length: MOST_MOMENTS }, (_, i): Moment => [...all[i % all.length]!, 10_000, 100_000, 10_000_000]);
    const longest = play({ n: 1_000_000_000, build: '2f3efc0+', began: false, play: 10_000_000, pages: 10_000_000, day: 100_000, area: 'rootcellar', nth: 10_000, difficulty: 'normal', quality: 'medium', level: 'medium', fps: 1000, moments });
    expect(playIn(longest)).toEqual(longest);
    expect(JSON.stringify(longest).length).toBeLessThan(MOST_BYTES);
  });
  it('has the same qualities as the settings', () => expect(QUALITY_WORDS).toEqual(QUALITIES));
  it('has words for all of it in the table', () => {
    for (const [what, all] of Object.entries(MOMENTS) as [What, readonly string[]][])
      for (const of of all) expect(report([{ id: idOf(1), first: 0, last: 0, n: 1, body: JSON.stringify(play({ moments: [[what, of, 1, 1, 0]] })) }], 'here'), `${what} ${of}`).not.toContain('undefined');
  });
});
