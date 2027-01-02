import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE, maySend, Plays } from '../../src/platform/plays.ts';
import type { Play } from '../../src/platform/playsBody.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { defeat } from '../../src/sim/systems/needs.ts';
import { cloneState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import type { GameState } from '../../src/sim/types.ts';
import { armed, untilCell } from '../helpers/captive.ts';
import { playsServer, type PlaysServer } from '../helpers/playsServer.ts';

/** The phone's side of the play statistics (#202). */

const NAME = 'still-transmitting';
const KEY = `${NAME}/plays`;
let store: Map<string, string>;
let heard: Map<string, (() => void)[]>;
let server: PlaysServer;
/** What became of each request. */
let net: 'fine' | 'none' | 'hangs' | 'error';
let sent: { play: Play; init: RequestInit }[];
let on: boolean;

/** Another phone has other storage and the same server. */
const newPhone = () => {
  store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
};
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 20) });
  newPhone();
  heard = new Map();
  vi.stubGlobal('window', { addEventListener: (t: string, f: () => void) => void heard.set(t, [...(heard.get(t) ?? []), f]) });
  server = playsServer();
  net = 'fine';
  sent = [];
  on = true;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ask = (async (url: string, init: RequestInit) => {
  expect(url).toBe('/api/plays');
  sent.push({ play: JSON.parse(init.body as string) as Play, init });
  if (net === 'none') throw new TypeError('Failed to fetch');
  if (net === 'error') return new Response('no', { status: 500 });
  if (net === 'hangs') return new Promise<Response>((_, fail) => init.signal!.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError'))));
  return server.send(init.body as string, init.headers as Record<string, string>);
}) as typeof fetch;
const open = (may = true) => new Plays(may, () => on, () => ({ quality: 'auto', level: 'high' }), '2f3efc0', NAME, ask);
const fire = (type: string) => heard.get(type)?.forEach((f) => f());
const FRAME = 100;
/** The page as the game has it: a picture after the other, and a save each minute. */
async function run(p: Plays, s: GameState, seconds: number, playing = true, touches = false): Promise<void> {
  for (let i = 0; i < (seconds * 1000) / FRAME; i++) {
    await vi.advanceTimersByTimeAsync(FRAME);
    if (touches && i % 600 === 0) fire('pointerdown');
    if (playing) p.drew(FRAME / 6, 'high');
    p.pass(FRAME, playing, s);
    if (playing && i % 600 === 599) p.look(s);
  }
}
const settled = () => vi.advanceTimersByTimeAsync(1);
const game = (seed = 7) => newGame({ seed, area: 'island', peaceful: true });
const names = (p: Play) => p.moments.map(([what, of, nth]) => [what, of, nth > 1 ? nth : ''].filter(Boolean).join(' '));

describe('who sends anything', () => {
  const live = { host: LIVE[0]!, robot: false, map: 'island', scene: false, asked: false };
  it('a page at the address of players, and no other', () => {
    for (const host of LIVE) expect(maySend({ ...live, host })).toBe(true);
    for (const host of ['localhost', '127.0.0.1', '192.168.1.20', '', 'stilltransmitting.com.elsewhere.test', 'my-stilltransmitting.com']) expect(maySend({ ...live, host }), host).toBe(false);
  });
  it('not a browser that a program steers, the test map or a measured scene', () => {
    expect(maySend({ ...live, robot: true })).toBe(false);
    expect(maySend({ ...live, map: 'test' })).toBe(false);
    expect(maySend({ ...live, scene: true })).toBe(false);
  });
  it('but the test that is about this, though never from a measured scene', () => {
    expect(maySend({ ...live, host: 'localhost', robot: true, asked: true })).toBe(true);
    expect(maySend({ ...live, scene: true, asked: true })).toBe(false);
  });
  it('and whoever may not writes nothing down, listens to nothing and counts nothing', async () => {
    const p = open(false);
    p.look(game().state);
    await run(p, game().state, 30);
    p.away();
    p.obey();
    expect([sent.length, store.size, heard.size]).toEqual([0, 0, 0]);
  });
});

describe('a game', () => {
  it('is told of as soon as it begins, with nothing that leads to a person, a save or a backup', async () => {
    const { state } = game(123_456_789);
    const p = open();
    p.look(state);
    await run(p, state, 2);
    expect(server.games()).toEqual([{
      v: 2, id: expect.stringMatching(/^[0-9a-f]{32}$/), n: 2, build: '2f3efc0', began: true, play: expect.any(Number), pages: 0, day: 1, area: 'island', region: '', nth: 1, difficulty: 'normal', quality: 'auto', level: 'high', fps: 0,
      moments: [['begun', '', 1, 1, 0]],
    }]);
    const { init } = sent[0]!;
    expect(init.body).not.toMatch(new RegExp(`123456789|${state.player.name}|seed`));
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', keepalive: true, headers: { 'content-type': 'application/json' } });
    expect(Object.keys(init.headers!)).toEqual(['content-type']);
  });

  it('has a number that says nothing about it: the same game gets another one on another phone, and both go on side by side', async () => {
    const { state } = game();
    const a = open();
    a.look(state);
    await run(a, state, 60);
    newPhone();
    // From a backup, some time later.
    state.tick = 9000;
    const b = open();
    b.look(state);
    await run(b, state, 30);
    await run(a, state, 700);
    await run(b, state, 700);
    // Two rows, so two ids.
    expect(server.games().map((g) => g.began).sort()).toEqual([false, true]);
    for (const g of server.games()) expect(g.play).toBeGreaterThan(560);
  });

  it('is told from the landing to the ending, each moment once with its day and the minutes of play', async () => {
    const sim = game();
    const s = sim.state;
    const p = open();
    p.look(s);
    const { player } = s;
    player.deeds.regions.push('coast');
    await run(p, s, 60);
    player.deeds.regions.push('pinewood');
    player.deeds.caves.push('tidewell');
    armed(sim);
    player.pack.push({ item: 'machete', n: 1 });
    await run(p, s, 60);
    player.deeds.raided = true;
    await run(p, s, 5);
    defeat(sim, 'kept');
    p.look(s);
    await run(p, s, 3);
    untilCell(sim);
    p.look(s);
    await run(p, s, 60);
    s.player.waking = null;
    // Later raids are not the first.
    s.player.deeds.raids = 2;
    await run(p, s, 5);
    s.tick += 60 * 60 * 30;
    defeat(sim, 'thirst');
    p.look(s);
    await run(p, s, 5);
    applyNow(sim, [{ type: 'next' }]);
    p.look(s);
    await run(p, s, 30);
    s.finale.end = { choice: 'transmit', tick: s.tick, by: { nth: 2, name: 'x' }, at: 'leaving', told: 2 };
    p.look(s);
    await run(p, s, 15);
    s.finale.end.at = 'away';
    p.look(s);
    await run(p, s, 15);
    const [play] = server.games() as [Play];
    expect(names(play)).toEqual(['begun', 'region coast', 'region pinewood', 'cave tidewell', 'gear machete', 'raid', 'raidEnd fell', 'taken kept', 'death thirst', 'next 2', 'choice transmit 2', 'ending 2']);
    const at = play.moments.map((m) => m[4]!);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(Math.abs(at[2]! - 60)).toBeLessThanOrEqual(2);
    expect(play.moments[8]![3]).toBeGreaterThan(1);
    expect(play.nth).toBe(2);
  });

  it('that was there before the statistics says what had happened, and not when', async () => {
    const sim: Sim = game();
    sim.state.tick = 50_000;
    sim.state.player.deeds.regions.push('coast', 'ridge');
    const p = open();
    p.look(sim.state);
    await run(p, sim.state, 20);
    sim.state.player.deeds.regions.push('fen');
    await run(p, sim.state, 20);
    const [play] = server.games() as [Play];
    expect(play.began).toBe(false);
    expect(play.moments).toEqual([['region', 'coast', 1, null, null], ['region', 'ridge', 1, null, null], ['region', 'fen', 1, expect.any(Number), 20]]);
  });
});

describe('the time', () => {
  it('counts play and pages apart, and no phone that lies around', async () => {
    const { state } = game();
    const p = open();
    p.look(state);
    await run(p, state, 120);
    fire('pointerdown');
    await run(p, state, 60, false);
    // The phone goes off, and is taken up the next day.
    p.away();
    await vi.advanceTimersByTimeAsync(86_400_000);
    p.pass(86_400_000, false, state);
    fire('pointerdown');
    await run(p, state, 1000, false);
    p.look(state);
    p.away();
    await settled();
    const [play] = server.games() as [Play];
    expect(play.play).toBe(120);
    // A minute, and then until nobody has touched it for three.
    expect(play.pages).toBeGreaterThanOrEqual(238);
    expect(play.pages).toBeLessThanOrEqual(242);
  });

  it('counts a long gap in the middle of play for no more than a second', async () => {
    const { state } = game();
    const p = open();
    p.look(state);
    await run(p, state, 20);
    p.pass(3_600_000, true, state);
    await run(p, state, 20);
    p.look(state);
    p.drop();
    await settled();
    const [play] = server.games() as [Play];
    expect(play.play).toBeGreaterThanOrEqual(40);
    expect(play.play).toBeLessThanOrEqual(41);
  });

  it('and the number go on after a reload, and what was missed in between is found', async () => {
    const { state } = game();
    const p = open();
    p.look(state);
    await run(p, state, 90);
    p.look(state);
    p.away();
    await settled();
    const [{ id, play }] = server.games() as [Play];
    expect(play).toBe(90);
    state.tick = 5000;
    state.player.deeds.regions.push('fen');
    const q = open();
    q.look(state);
    await run(q, state, 30);
    q.look(state);
    await run(q, state, 601);
    expect(server.rows()).toHaveLength(1);
    expect(server.games()[0]).toMatchObject({ id, began: true });
    expect(server.games()[0]!.play).toBeGreaterThan(690);
    expect(names(server.games()[0]!)).toEqual(['begun', 'region fen']);
  });

  it('is told in few messages: four hours with a look at another app every ten minutes', async () => {
    const { state } = game();
    const p = open();
    p.look(state);
    for (let i = 0; i < 24; i++) {
      if (i < 5) state.player.deeds.regions.push((['coast', 'pinewood', 'fen', 'orchard', 'ridge'] as const)[i]!);
      await run(p, state, 600);
      p.look(state);
      // Hidden, gone and blurred, as browsers say it.
      for (let k = 0; k < 3; k++) p.away();
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(sent.length).toBeLessThanOrEqual(60);
    // What came less than a minute after the message before waits for the next start.
    expect(server.games()[0]!.play).toBeGreaterThanOrEqual(14_400 - 60);
  }, 60_000);

  it('goes with the pictures per second of the level that is on, without the time of a load', async () => {
    const { state } = game();
    const p = open();
    p.look(state);
    for (let i = 0; i < 300; i++) p.drew(33, 'high');
    for (let i = 0; i < 400; i++) p.drew(16.67, 'low');
    p.drew(3000, 'low');
    p.look(state);
    p.away();
    await settled();
    expect(server.games()[0]!.fps).toBe(60);
  });
});

describe('without a connection', () => {
  it.each(['none', 'error', 'hangs'] as const)('it waits (%s), little by little, and comes once and whole when there is one', async (how) => {
    const { state } = game();
    net = how;
    const p = open();
    p.look(state);
    state.player.deeds.regions.push('coast');
    await run(p, state, 1300);
    expect(sent.length).toBeGreaterThan(3);
    expect(sent.length).toBeLessThan(14);
    expect(server.rows()).toEqual([]);
    expect(store.get(KEY)!.length).toBeLessThan(2000);
    net = 'fine';
    await run(p, state, 125);
    fire('online');
    await settled();
    expect(server.rows()).toHaveLength(1);
    expect(names(server.games()[0]!)).toEqual(['begun', 'region coast']);
  });

  it('what is left goes out with the next start, also of an earlier game, and nothing twice', async () => {
    net = 'none';
    for (const seed of [1, 2]) {
      const { state } = game(seed);
      const p = open();
      p.look(state);
      await run(p, state, 40);
      p.look(state);
    }
    net = 'fine';
    sent = [];
    open();
    await vi.advanceTimersByTimeAsync(6000);
    expect(server.games().map((g) => g.play)).toEqual([40, 40]);
    expect(sent).toHaveLength(2);
    open();
    await vi.advanceTimersByTimeAsync(6000);
    fire('online');
    await settled();
    expect(sent).toHaveLength(2);
  });

  it('a death right after another message goes out when the player leaves for the title', async () => {
    const sim = game();
    const p = open();
    p.look(sim.state);
    await run(p, sim.state, 2);
    expect(server.rows()).toHaveLength(1);
    sim.state.player.captured = true;
    defeat(sim, 'thirst');
    p.look(sim.state);
    p.drop();
    await settled();
    expect(names(server.games()[0]!)).toEqual(['begun', 'death thirst']);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(sent).toHaveLength(2);
  });

  it('a game that was left without one goes out from the title, in ever fewer tries, and also while another is played', async () => {
    const { state } = game(1);
    net = 'none';
    const p = open();
    p.look(state);
    await run(p, state, 30);
    p.drop();
    await settled();
    sent = [];
    await vi.advanceTimersByTimeAsync(12 * 3_600_000);
    expect(sent.length).toBeGreaterThan(8);
    expect(sent.length).toBeLessThan(20);
    net = 'fine';
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(server.games().map((g) => g.play)).toEqual([30]);

    const [two, three] = [game(2).state, game(3).state];
    net = 'none';
    p.look(two);
    await run(p, two, 30);
    p.drop();
    await settled();
    p.look(three);
    net = 'fine';
    sent = [];
    await run(p, three, 400);
    expect(server.rows()).toHaveLength(3);
    expect(sent.length).toBeLessThanOrEqual(3);
  });

  it('a game that was left while a message was on its way goes out after that', async () => {
    const { state } = game();
    net = 'hangs';
    const p = open();
    p.look(state);
    await run(p, state, 2);
    state.player.deeds.regions.push('fen');
    p.look(state);
    p.drop();
    net = 'fine';
    await vi.advanceTimersByTimeAsync(200_000);
    expect(server.games().map(names)).toEqual([['begun', 'region fen']]);
  });

  it('two tabs with the same game never give one number twice, and neither takes anything back that the other has told', async () => {
    const { state } = game();
    const other = new Sim(cloneState(state)).state;
    const a = open();
    a.look(state);
    await run(a, state, 30);
    // The second one goes on with the game, and then the first again, as somebody does who has lost sight of a tab. Each of them has its own count in its memory.
    const b = open();
    b.look(other);
    other.player.deeds.regions.push('fen');
    for (let i = 0; i < 4; i++) {
      await run(b, other, 320);
      await run(a, state, 320);
    }
    const ids = new Set(sent.map(({ play }) => play.id));
    expect(ids.size).toBe(1);
    const numbers = sent.map(({ play }) => play.n);
    expect(numbers.length).toBeGreaterThan(6);
    expect(numbers).toEqual([...numbers].sort((x, y) => x - y));
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it('an answer that got lost makes no second game and no second death', async () => {
    const { state } = game();
    const p = new Plays(true, () => true, () => ({ quality: 'auto', level: 'high' }), '', NAME, async (url, init) => {
      await ask(url, init);
      throw new TypeError('connection lost');
    });
    p.look(state);
    await run(p, state, 400);
    expect(sent.length).toBeGreaterThan(2);
    expect(server.rows()).toHaveLength(1);
    expect(names(server.games()[0]!)).toEqual(['begun']);
  });

  it('remembers eight games at most, and one with many lives stays within a message', async () => {
    net = 'none';
    for (let seed = 1; seed <= 11; seed++) open().look(game(seed).state);
    expect((JSON.parse(store.get(KEY)!) as { seed: number }[]).map((k) => k.seed)).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    const { state } = game(20);
    const p = open();
    net = 'fine';
    p.look(state);
    for (let nth = 2; nth < 60; nth++) {
      state.player.nth = nth;
      p.look(state);
    }
    state.player.deeds.regions.push('ridge');
    p.look(state);
    p.away();
    await settled();
    const last = server.games().at(-1)!;
    expect(last.moments).toHaveLength(38);
    expect(names(last).at(-1)).toMatch(/^region ridge/);
  });
});

describe('the switch', () => {
  it('stops what is on its way, throws away what waits and leaves nothing on the phone', async () => {
    const { state } = game();
    net = 'hangs';
    const p = open();
    p.look(state);
    await run(p, state, 2);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.init.signal!.aborted).toBe(false);
    on = false;
    p.obey();
    expect(sent[0]!.init.signal!.aborted).toBe(true);
    net = 'fine';
    await run(p, state, 700);
    p.look(state);
    p.away();
    fire('online');
    open();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(1);
    expect(store.size).toBe(0);
  });

  it('counts in another tab too, which has not been told', async () => {
    const { state } = game();
    const p = open();
    p.look(state);
    await run(p, state, 2);
    on = false;
    store.clear();
    await run(p, state, 1300);
    expect(sent).toHaveLength(1);
    expect(store.size).toBe(0);
  });

  it('on again begins anew, with another number', async () => {
    const { state } = game();
    const p = open();
    p.look(state);
    await run(p, state, 20);
    state.tick = 600;
    on = false;
    p.obey();
    on = true;
    p.obey();
    p.look(state);
    await run(p, state, 700);
    expect(new Set(sent.map((o) => o.play.id)).size).toBe(2);
    expect(server.games().map((g) => g.began).sort()).toEqual([false, true]);
  });
});

describe('a browser that', () => {
  it('keeps nothing tells of each visit by itself, and nothing fails', async () => {
    const no = () => {
      throw new DOMException('no', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: no, setItem: no, removeItem: no });
    const { state } = game();
    const p = open();
    p.look(state);
    await run(p, state, 700);
    expect(server.rows()).toHaveLength(1);
    expect(server.games()[0]!.play).toBeGreaterThan(590);
    p.obey();
  });

  it('has two tabs with the same game open keeps what the further one had, when the other one speaks', async () => {
    const { state } = game();
    const a = open();
    a.look(state);
    await run(a, state, 30);
    a.look(state);
    const b = open();
    b.look(state);
    state.player.deeds.regions.push('coast');
    await run(b, state, 90);
    b.look(state);
    b.away();
    await settled();
    const before = server.games();
    fire('online');
    await settled();
    expect(server.games()).toEqual(before);
    expect(before[0]!.play).toBeGreaterThanOrEqual(118);
  });

  it.each(['{', 'null', '{}', '[1,null,{}]', '[{"seed":7,"got":[0,0],"play":{"v":1}}]', '[{"seed":7,"got":["a",0]}]'])('has %s lying there begins anew', async (text) => {
    store.set(KEY, text);
    const p = open();
    p.look(game().state);
    await run(p, game().state, 2);
    expect(server.rows()).toHaveLength(1);
  });

  it('has two tabs does not lose what the other has counted', async () => {
    const { state } = game();
    const a = open();
    a.look(state);
    await run(a, state, 60);
    // The game goes on in the other one, and later here again.
    a.drop();
    const b = open();
    b.look(state);
    await run(b, state, 60);
    b.look(state);
    b.drop();
    a.look(state);
    await run(a, state, 60);
    a.look(state);
    a.away();
    await settled();
    expect(server.rows()).toHaveLength(1);
    expect(server.games()[0]!.play).toBeGreaterThanOrEqual(178);
  });
});

it('changes nothing about the game', async () => {
  const { state } = game();
  const before = JSON.stringify(state);
  const p = open();
  p.look(state);
  await run(p, state, 30);
  p.away();
  expect(JSON.stringify(state)).toBe(before);
});
