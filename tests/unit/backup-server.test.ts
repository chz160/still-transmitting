import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOST_PACKED, MOST_UNPACKED, pack, PACKED_TYPE, unpack } from '../../src/platform/backupBody.ts';
import { makeCode } from '../../src/platform/backupCode.ts';
import { RAID, TRACES, type TraceKind } from '../../src/data/attention.ts';
import { ITEM_IDS } from '../../src/data/items.ts';
import { BOX } from '../../src/data/structures.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, openSave, SAVE_VERSION, seal, sumOf, type Saved } from '../../src/sim/save.ts';
import { spill } from '../../src/sim/systems/drops.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { bind } from '../../src/sim/systems/keptGroup.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import { idleInput } from '../../src/sim/types.ts';
import { askerOf, KEEP_DAYS, PER_SHELF, savedIn } from '../../worker/backup.ts';
import { backupServer, type BackupServer } from '../helpers/backupServer.ts';
import { armed, untilCell } from '../helpers/captive.ts';

const DAY = 86_400_000;
const game = (seed = 1) => seal(newGame({ seed, peaceful: true }).state, 0, '', '2026-12-01 10:00');
/** With the checksum put right again, as somebody would who means harm. */
const forged = (o: object) => {
  const s = { ...game(), ...o } as Saved;
  return { ...s, sum: sumOf(s) };
};
const state = (o: object) => ({ text: JSON.stringify({ ...(JSON.parse(game().text) as object), ...o }) });

let server: BackupServer;
beforeEach(() => void (server = backupServer()));
afterEach(() => vi.useRealTimers());

const headers = (code: string, more = {}) => ({ authorization: `Bearer ${code}`, 'content-type': PACKED_TYPE, ...more });
const put = (code: string, body: BodyInit | null, more = {}) => server.call({ method: 'PUT', headers: headers(code, more), body });
const send = async (code: string, saved: object, more = {}) => put(code, await pack(JSON.stringify(saved)), more);
const get = (code: string) => server.call({ headers: headers(code) });
const said = async (r: Response) => [r.status, ((await r.json()) as { error?: string }).error ?? 'ok'] as const;

describe('a copy', () => {
  it('comes back exactly as it was sent, and only under its own code', async () => {
    const [a, b] = [makeCode(), makeCode()];
    expect(await said(await send(a, game(1)))).toEqual([200, 'ok']);
    expect(await said(await send(b, game(2)))).toEqual([200, 'ok']);
    const r = await get(a);
    expect(r.headers.get('content-type')).toBe(PACKED_TYPE);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(JSON.parse((await unpack(new Uint8Array(await r.arrayBuffer())))!)).toEqual(game(1));
  });

  it('is taken of every moment in which somebody is carried off: during the fall, in the cell, and out again without the pack', async () => {
    const sim = newGame({ seed: 3, area: 'island' });
    armed(sim);
    const states = [];
    defeat(sim, 'kept');
    states.push(cloneState(sim.state));
    untilCell(sim);
    states.push(cloneState(sim.state));
    sim.step(idleInput());
    states.push(cloneState(sim.state));
    goThrough(sim, 'tidewell');
    states.push(cloneState(sim.state));
    // The end of this one, and the beginning of the next.
    defeat(sim, 'boar');
    states.push(cloneState(sim.state));
    applyNow(sim, [{ type: 'next' }]);
    states.push(cloneState(sim.state));
    expect(states[5]!.fallen).toHaveLength(1);
    expect(states.map((o) => [o.v, o.player.area, o.player.defeated, o.player.waking, o.packs.length])).toEqual([[SAVE_VERSION, 'island', true, null, 0], [SAVE_VERSION, 'tidewell', false, 'kept', 1], [SAVE_VERSION, 'tidewell', false, null, 1], [SAVE_VERSION, 'island', false, null, 1], [SAVE_VERSION, 'island', true, null, 1], [SAVE_VERSION, 'island', false, null, 1]]);
    for (const o of states) {
      const code = makeCode();
      const saved = seal(o, 4, 'a', '2026-12-01 10:00');
      expect(await said(await send(code, saved))).toEqual([200, 'ok']);
      const back = JSON.parse((await unpack(new Uint8Array(await (await get(code)).arrayBuffer())))!) as Saved;
      expect(openSave(back, '2026-12-01 10:00')).toEqual({ state: o });
    }
  });

  it('is kept under a hash of the code, with the day and nothing else', async () => {
    const code = makeCode();
    await server.call({ method: 'PUT', body: await pack(JSON.stringify(game())), headers: headers(code, { 'cf-connecting-ip': '203.0.113.77', 'user-agent': 'SomePhone/9', 'accept-language': 'nl', cookie: 'a=b' }) });
    const [row, ...more] = server.rows();
    expect(more).toEqual([]);
    expect(Object.keys(row!).sort()).toEqual(['code_hash', 'data', 'sum', 'updated_at']);
    expect(row!.code_hash).toBe(createHash('sha256').update(code).digest('hex'));
    expect(row!.updated_at).toBe(Math.floor(Date.now() / DAY));
    expect(row!.sum).toBe(game().sum);
    // The game itself, and nothing that came with it.
    expect(JSON.parse((await unpack(new Uint8Array(row!.data)))!)).toEqual(game());
    const everything = JSON.stringify(row) + Buffer.from(row!.data).toString('latin1');
    for (const secret of [code, '203.0.113.77', 'SomePhone']) expect(everything).not.toContain(secret);
  });

  it('can be deleted, once', async () => {
    const [a, b] = [makeCode(), makeCode()];
    await send(a, game());
    await send(b, game());
    expect(await said(await server.call({ method: 'DELETE', headers: headers(a) }))).toEqual([200, 'ok']);
    expect(await said(await get(a))).toEqual([404, 'unknown']);
    expect(await said(await server.call({ method: 'DELETE', headers: headers(a) }))).toEqual([404, 'unknown']);
    expect((await get(b)).status).toBe(200);
  });

  it('is replaced only by who knows what is there', async () => {
    const code = makeCode();
    await send(code, game(1));
    const r = await send(code, game(2));
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: 'other', sum: game(1).sum });
    expect((await send(code, game(2), { 'x-replaces': game(3).sum })).status).toBe(409);
    expect(server.rows()[0]!.sum).toBe(game(1).sum);
    expect((await send(code, game(2), { 'x-replaces': game(1).sum })).status).toBe(200);
    // The answer got lost, and the phone sends the same again.
    expect((await send(code, game(2), { 'x-replaces': game(1).sum })).status).toBe(200);
    expect(server.rows().map((o) => o.sum)).toEqual([game(2).sum]);
  });
});

describe('what is not taken', () => {
  it.each(['POST', 'PATCH', 'OPTIONS', 'HEAD'])('the method %s', async (method) => {
    const r = await server.call({ method, headers: headers(makeCode()) });
    expect(r.status).toBe(405);
    expect(r.headers.get('allow')).toBe('GET, PUT, DELETE');
    expect(server.asked.size).toBe(0);
  });

  it('a code that cannot be: the answer is the same as for one that is not there', async () => {
    const good = makeCode();
    await send(good, game());
    const plain = async (r: Response) => [r.status, [...r.headers], await r.text()];
    const unknown = await plain(await get(makeCode()));
    const typo = (good[0] === '2' ? '3' : '2') + good.slice(1);
    for (const bad of ['', 'x', typo, good.toLowerCase(), good.slice(1), "' OR 1=1 --"]) {
      expect(await plain(await get(bad)), bad).toEqual(unknown);
      expect(await said(await send(bad, game())), bad).toEqual([404, 'unknown']);
    }
    expect(await plain(await server.call())).toEqual(unknown);
    // Not from the address, where it would end up in logs.
    expect(await plain(await server.call({}, `https://game.test/api/backup?code=${good}`))).toEqual(unknown);
    expect(server.rows()).toHaveLength(1);
  });

  it('another type', async () => {
    for (const type of ['application/json', 'text/plain', 'multipart/form-data']) expect(await said(await send(makeCode(), game(), { 'content-type': type }))).toEqual([415, 'type']);
    expect(server.rows()).toEqual([]);
  });

  it.each<[string, () => unknown]>([
    ['nothing', () => null],
    ['a list', () => [game()]],
    ['another object', () => ({ hello: 1 })],
    ['a wrong checksum', () => ({ ...game(), sum: '0'.repeat(16) })],
    ['a changed state', () => ({ ...game(), text: game(2).text })],
    ['something besides the save', () => ({ ...game(), photo: 'x' })],
    ['a missing part', () => ({ ...game(), land: undefined })],
    ['a later version', () => forged({ v: SAVE_VERSION + 1, ...state({ v: SAVE_VERSION + 1 }) })],
    ['a version from before the first', () => forged({ v: 0, ...state({ v: 0 }) })],
    ['two different versions', () => forged({ v: SAVE_VERSION - 1 })],
    ['a long name', () => forged({ by: 'x'.repeat(500) })],
    ['a build that is no text', () => forged({ build: { a: 1 } })],
    ['maps that are no fingerprints', () => forged({ land: { island: 'my diary' } })],
    ['a state that is no JSON', () => forged({ text: 'hello' })],
    ['a state that is a word', () => forged({ text: '"hello"' })],
    ['a state without a player', () => forged(state({ player: null }))],
    ['a state without a time', () => forged(state({ tick: 'now' }))],
    ['a state with HTML in it', () => forged(state({ rng: ['<img src=x onerror=alert(1)>'] }))],
    ['a state with HTML in disguise', () => forged({ text: game().text.replace('"tick"', '"x":"\\u003cb\\u003e","tick"') })],
    ['a state without structures', () => forged(state({ structures: {} }))],
  ])('%s', async (_, make) => {
    expect(await said(await send(makeCode(), make() as object))).toEqual([400, 'save']);
    expect(server.rows()).toEqual([]);
  });

  it('what is not packed, or cut off', async () => {
    const whole = await pack(JSON.stringify(game()));
    for (const body of [null, 'hello', JSON.stringify(game()), whole.slice(0, whole.length - 40)]) expect(await said(await put(makeCode(), body))).toEqual([400, 'save']);
    expect(await said(await send(makeCode(), game(), { 'x-replaces': 'DROP TABLE' }))).toEqual([400, 'save']);
  });
});

describe('size', () => {
  it('says no by the length that is announced, without reading', async () => {
    const pull = vi.fn();
    const body = new ReadableStream({ pull }, { highWaterMark: 0 });
    const r = await server.call({ method: 'PUT', headers: headers(makeCode(), { 'content-length': `${MOST_PACKED + 1}` }), body, duplex: 'half' } as RequestInit);
    expect(await said(r)).toEqual([413, 'large']);
    expect(pull).not.toHaveBeenCalled();
  });

  it.each([{}, { 'content-length': '10' }])('stops reading once there is too much, whatever was announced: %o', async (more) => {
    let sent = 0;
    const body = new ReadableStream({
      pull(c) {
        if (sent > 4e6) return c.close();
        sent += 16_384;
        c.enqueue(new Uint8Array(16_384));
      },
    });
    const r = await server.call({ method: 'PUT', headers: headers(makeCode(), more), body, duplex: 'half' } as RequestInit);
    expect(await said(r)).toEqual([413, 'large']);
    expect(sent).toBeLessThan(MOST_PACKED + 100_000);
  });

  it('stops unpacking as well', async () => {
    const bomb = gzipSync(Buffer.alloc(80 * 1024 * 1024, 32));
    expect(bomb.length).toBeLessThan(MOST_PACKED);
    expect(await said(await put(makeCode(), bomb))).toEqual([413, 'large']);
    expect(server.rows()).toEqual([]);
  });

  it('takes the largest save that the game can make', async () => {
    const sim = newGame({ seed: 4, area: 'island' });
    // No two numbers alike, because those pack best.
    const odd = (n: number) => Math.abs(Math.sin(n) * 1000) % 100;
    sim.area.nodes.forEach((n, i) => Object.assign(sim.nodeChange('island', n.tile), { hp: odd(i), back: Math.floor(odd(i + 0.5) * 1e5) }));
    for (let i = 0; i < 200; i++) spill(sim, 'island', 28 + odd(i), 40, ITEM_IDS[i % ITEM_IDS.length]!, 1);
    for (let i = 0; i < 60; i++) {
      const box = Array.from({ length: BOX }, (_, k) => ({ item: 'machete' as const, n: 1, wear: odd(i * 50 + k) }));
      sim.state.structures.push({ id: sim.id(), kind: 'storage', area: 'island', x: 12 + i, y: 14, rot: 1, put: {}, done: true, hp: odd(i), solid: true, box, taken: { item: 'machete', n: 1 } });
    }
    // As many footprints, flags and lids as can lie about, and seven raiders who have all been in a box.
    for (const [kind, { most }] of Object.entries(TRACES) as [TraceKind, { most: number }][]) {
      for (let i = 0; i < most; i++) sim.state.traces.push({ kind, area: 'island', x: odd(i), y: odd(i + 0.3), facing: odd(i + 0.6), until: Math.floor(odd(i) * 1e5) });
    }
    const raiders = Array.from({ length: RAID.most }, (_, i) => spawnKept(sim, 'watcher', odd(i), odd(i + 0.5)));
    bind(sim, raiders, true);
    raiders.forEach((k, i) => Object.assign(k, { loot: { item: 'machete', n: 1 }, route: Array.from({ length: 40 }, (_, n) => ({ x: odd(i * 50 + n), y: odd(i * 50 + n + 0.5) })) }));
    sim.state.known.seen = Array.from({ length: 2704 }, (_, i) => Math.floor(odd(i) % 16).toString(16)).join('');
    const saved = seal(sim.state, 0, '', '2026-12-01 10:00');
    const text = JSON.stringify(saved);
    const packed = await pack(text);
    console.log(`largest save: ${(text.length / 1024).toFixed(0)} KB, packed ${(packed.length / 1024).toFixed(0)} KB`);
    expect(text.length).toBeGreaterThan(150_000);
    expect((await send(makeCode(), saved)).status).toBe(200);
    const { saveBytes } = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as { saveBytes: number };
    expect(MOST_UNPACKED).toBeGreaterThan(saveBytes);
  });
});

describe('strangers', () => {
  it('get ten requests a minute, for each line of their own', async () => {
    server = backupServer(10);
    const from = (ip: string) => server.call({ headers: headers(makeCode(), { 'cf-connecting-ip': ip }) });
    for (let i = 0; i < 10; i++) expect((await from('203.0.113.1')).status).toBe(404);
    const r = await from('203.0.113.1');
    expect(await said(r)).toEqual([429, 'busy']);
    expect(r.headers.get('retry-after')).toBe('60');
    expect((await from('203.0.113.2')).status).toBe(404);
    // Neither do they get to write or delete.
    const code = makeCode();
    const mine = headers(code, { 'cf-connecting-ip': '203.0.113.1' });
    expect((await server.call({ method: 'PUT', headers: mine, body: await pack(JSON.stringify(game())) })).status).toBe(429);
    expect((await server.call({ method: 'DELETE', headers: mine })).status).toBe(429);
    expect(server.rows()).toEqual([]);
  });

  it('the limit is the one in the settings of both Workers', () => {
    const settings = readFileSync('wrangler.jsonc', 'utf8');
    expect(settings.match(/"name": "LIMITER", "namespace_id": "\d+", "simple": \{ "limit": 10, "period": 60 \}/g)).toHaveLength(2);
  });

  it('cannot get around it with the many addresses of one line', () => {
    const key = (ip: string) => askerOf(new Request('https://game.test', { headers: { 'cf-connecting-ip': ip } }));
    expect(key('2001:db8:1:2:aaaa::1')).toBe(key('2001:0db8:0001:0002:bbbb:cccc:dddd:eeee'));
    expect(key('2001:db8:1:2::1')).not.toBe(key('2001:db8:1:3::1'));
    expect(key('2001:db8::1')).toBe('2001:db8:0:0');
    expect(key('203.0.113.1')).toBe('203.0.113.1');
  });

  it('cannot fill the database, nor push anybody out of it', async () => {
    const code = makeCode();
    await send(code, game(1));
    const shelf = createHash('sha256').update(code).digest('hex').slice(0, 2);
    const fill = server.db.prepare('INSERT INTO backups VALUES (?, ?, ?, ?)');
    const today = Math.floor(Date.now() / DAY);
    for (let i = 1; i < PER_SHELF; i++) fill.run(shelf + i.toString(16).padStart(62, '0'), new Uint8Array(1), today, '');
    // Another code whose hash starts the same.
    let late = makeCode();
    while (createHash('sha256').update(late).digest('hex').slice(0, 2) !== shelf) late = makeCode();
    expect(await said(await send(late, game(2)))).toEqual([507, 'full']);
    expect((await send(code, game(3), { 'x-replaces': game(1).sum })).status).toBe(200);
    // The whole database at its fullest, in a D1 database of 500 MB.
    expect(256 * PER_SHELF * MOST_PACKED).toBeLessThan(500 * 1024 * 1024);
    // The others still have room.
    let other = makeCode();
    while (createHash('sha256').update(other).digest('hex').slice(0, 2) === shelf) other = makeCode();
    expect((await send(other, game(2))).status).toBe(200);
  });

  it('leave nothing behind for good: what nobody renews goes after half a year, a few at a time', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-10T12:00:00Z') });
    const [old, kept, last] = [makeCode(), makeCode(), makeCode()];
    await send(old, game(1));
    await send(kept, game(1));
    vi.setSystemTime(Date.now() + (KEEP_DAYS - 1) * DAY);
    await send(kept, game(2), { 'x-replaces': game(1).sum });
    expect((await get(old)).status).toBe(200);
    vi.setSystemTime(Date.now() + 2 * DAY);
    await send(last, game(3));
    expect((await get(old)).status).toBe(404);
    expect((await get(kept)).status).toBe(200);
    expect(KEEP_DAYS).toBeGreaterThanOrEqual(182);
    const plan = server.db.prepare('EXPLAIN QUERY PLAN SELECT code_hash FROM backups WHERE updated_at < ? ORDER BY updated_at LIMIT ?').all(1, 1);
    expect(JSON.stringify(plan)).toContain('backups_updated');
  });
});

describe('when something behind it fails', () => {
  it.each(['limiter', 'database'])('the %s: a clean answer without details, and no log', async (what) => {
    const logs = (['log', 'warn', 'error', 'info'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const fail = () => {
      throw new Error('D1_ERROR: secret details');
    };
    if (what === 'limiter') server.env.LIMITER.limit = fail;
    else server.env.DB.prepare = fail;
    for (const r of [await get(makeCode()), await send(makeCode(), game()), await server.call({ method: 'DELETE', headers: headers(makeCode()) })]) {
      expect(r.status).toBe(503);
      expect(await r.text()).toBe('{"error":"away"}');
    }
    for (const l of logs) {
      expect(l).not.toHaveBeenCalled();
      l.mockRestore();
    }
  });
});

it('takes the saves of every version that players may still have', () => {
  for (let v = 1; v <= SAVE_VERSION; v++) {
    for (const file of [`v${v}.json`, `v${v}.island.json`].map((f) => `tests/fixtures/saves/${f}`).filter(existsSync)) {
      const text = readFileSync(file, 'utf8').trim();
      const s = { n: 5, by: 'k3x9', v, build: '2026-12-01 10:00', land: { test: '0123456789abcdef' }, text };
      expect(savedIn(JSON.stringify({ ...s, sum: sumOf(s) })), file).not.toBeNull();
    }
  }
});
