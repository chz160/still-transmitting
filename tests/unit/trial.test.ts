import { build } from 'vite';
import { expect, test } from 'vitest';
import { ChipClock, Meter, slowestSecond, spread, type Frame } from '../../src/trial/meter.ts';
import { cannot, numbersPage, startCard } from '../../src/trial/pages.ts';

/** What a phone made of a scene (#41), in made-up frames. */

const frame = (more: Partial<Frame> = {}): Frame => ({ ms: 1000 / 60, work: 5, world: 0.5, calls: 100, triangles: 90_000, level: 'medium', ...more });
const fed = (frames: Frame[], step = 0) => {
  const m = new Meter();
  for (const f of frames) m.whole(m.frame(f, step), f.work + 2);
  return m.summary();
};

test('a steady minute', () => {
  const s = fed(new Array<Frame>(3000).fill(frame()));
  expect(s.fps).toBeCloseTo(60);
  expect(s.slowest).toBe(60);
  expect(s.late).toBe(0);
  expect(s.gap.p99).toBeCloseTo(16.67, 1);
  expect([s.work.mean, s.whole!.mean, s.world.mean]).toEqual([5, 7, 0.5]);
  expect(s.levels).toEqual([['medium', expect.closeTo(50, 1)]]);
});

test('hitches show in the slowest hundredth, the slowest second and the late frames, and hardly in the average', () => {
  // In each 50th picture one was left out, and two seconds in the middle ran at half the rate.
  const frames = Array.from({ length: 3000 }, (_, i) => frame({ ms: (1000 / 60) * (i % 50 === 0 || (i > 1500 && i < 1560) ? 2 : 1) }));
  const s = fed(frames);
  expect(s.fps).toBeGreaterThan(57);
  expect(s.gap.p99).toBeCloseTo(33.3, 1);
  expect(s.gap.longest).toBeCloseTo(33.3, 1);
  expect(s.late).toBe(60 + 58);
  expect(s.slowest).toBeLessThan(35);
  expect(s.slowest).toBeGreaterThan(25);
});

test('on a screen whose cap is slower than 60 a picture in its time is not late', () => {
  const step = 1000 / 45;
  expect(fed(new Array<Frame>(500).fill(frame({ ms: step })), step).late).toBe(0);
  expect(fed(new Array<Frame>(500).fill(frame({ ms: step * 2 })), step).late).toBe(500);
});

test('a second is counted only if it is whole, and one without any picture counts as none', () => {
  expect(slowestSecond(new Array<number>(90).fill(1000 / 60))).toBe(60);
  expect(slowestSecond([...new Array<number>(60).fill(1000 / 60), 2500, ...new Array<number>(60).fill(1000 / 60)])).toBe(0);
  expect(spread([])).toEqual({ mean: 0, p99: 0 });
});

test('the levels are told in turn, and the most draw calls of any picture', () => {
  const s = fed([...new Array<Frame>(120).fill(frame()), frame({ calls: 131, level: 'high' }), ...new Array<Frame>(59).fill(frame({ level: 'high' }))]);
  expect(s.levels.map(([name, t]) => [name, Math.round(t)])).toEqual([['medium', 2], ['high', 1]]);
  expect(s.calls.most).toBe(131);
  expect(s.calls.mean).toBeLessThan(101);
});

test('what the browser does not tell is not made up', () => {
  const m = new Meter();
  for (let i = 0; i < 100; i++) m.frame(frame());
  // Three answers are no average.
  for (let i = 0; i < 3; i++) m.chip(4);
  const s = m.summary();
  expect(s.whole).toBeNull();
  expect(s.chip).toBeNull();
  expect(cannot(s, s, 120)).toContain('does not tell how busy the graphics chip is');
  expect(cannot(s, s, 60)).toContain('no more than 60');
  for (let i = 0; i < 10; i++) m.chip(4);
  expect(m.summary().chip).toEqual({ mean: 4, p99: 4, n: 13 });
  expect(cannot(m.summary(), s, 120)).toContain('rough');
});

test('the page says how much of the 16.7 ms is used', () => {
  const s = fed(new Array<Frame>(600).fill(frame({ work: 6.34 })));
  const html = numbersPage({ scene: 'raid', play: s, free: s, asked: 120, screen: { width: 915, height: 412, density: 2.625 }, drawn: { width: 1830, height: 824 }, version: 'abc1234', when: '2027-01-02 20:15' });
  expect(html).toContain('8.3 ms, 50%');
  expect(html).toContain('915×412 at 2.00 of 2.63');
  expect(html).toContain('version abc1234');
  expect(startCard('raid')).toContain('data-act="play"');
});

/** A graphics chip that answers late, and sometimes after something else has been in between. */
function chip(there = true) {
  const queries: { ready: boolean; ns: number; gone: boolean }[] = [];
  const s = { disjoint: false, queries };
  const gl = {
    QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2,
    getExtension: () => (there ? { TIME_ELAPSED_EXT: 10, GPU_DISJOINT_EXT: 11 } : null),
    createQuery: () => (queries.push({ ready: false, ns: 5e6, gone: false }), queries.at(-1)!),
    beginQuery: () => {}, endQuery: () => {},
    deleteQuery: (q: (typeof queries)[number]) => (q.gone = true),
    getQueryParameter: (q: (typeof queries)[number], what: number) => (what === 1 ? q.ready : q.ns),
    getParameter: () => s.disjoint,
  };
  return Object.assign(s, { gl: gl as unknown as WebGL2RenderingContext });
}

test('the graphics chip is asked only where the browser allows it, and nothing is left with it', () => {
  const none = chip(false);
  const silent = new ChipClock(none.gl, () => expect.fail());
  silent.begin();
  silent.end();
  silent.look();
  expect(none.queries.length).toBe(0);

  const c = chip();
  const told: number[] = [];
  const clock = new ChipClock(c.gl, (ms) => told.push(ms));
  const ask = () => (clock.begin(), clock.end());
  ask();
  ask();
  clock.look();
  expect(told).toEqual([]);
  c.queries[0]!.ready = true;
  clock.look();
  expect(told).toEqual([5]);
  // Something else had the chip meanwhile.
  c.disjoint = true;
  c.queries[1]!.ready = true;
  clock.look();
  expect(told).toEqual([5]);
  // One that never answers is not asked for ever.
  for (let i = 0; i < 50; i++) ask();
  expect(c.queries.length).toBeLessThan(12);
  clock.drop();
  expect(c.queries.every((q) => q.gone)).toBe(true);
});

test('nothing of it is in what players get, and all of it in a preview', { timeout: 60_000 }, async () => {
  const made = async (mode: string) => {
    const out = await build({ mode, logLevel: 'silent', build: { write: false, emptyOutDir: false } });
    const files = [out].flat().flatMap((o) => ('output' in o ? o.output : []));
    return { names: files.map((f) => f.fileName), text: files.map((f) => (f.type === 'chunk' ? f.code : typeof f.source === 'string' ? f.source : '')).join('\n') };
  };
  const [players, preview] = [await made('production'), await made('preview')];
  // Words of the pages, of the scenes and of the storage that stands in for the real one.
  const words = ['Measure this phone', 'It was broken off', 'Without the cap of 60', 'Three scenes to measure', 'is still that of the game', 'EXT_disjoint_timer_query', '.trial h2'];
  for (const w of words) {
    // three.js knows the name of the clock itself.
    if (w !== 'EXT_disjoint_timer_query') expect(players.text.includes(w), w).toBe(false);
    expect(preview.text.includes(w), w).toBe(true);
  }
  expect(players.names.filter((n) => n.endsWith('.js')).length).toBe(1);
  expect(preview.names.some((n) => /run-.*\.js/.test(n))).toBe(true);
});
