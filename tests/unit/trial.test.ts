import { build } from 'vite';
import { expect, test } from 'vitest';
import { ChipClock, Meter, screenRate, slowestSecond, spread, type Frame } from '../../src/trial/meter.ts';
import { cannot, lostInScene, numbersPage, startCard, type Screen } from '../../src/trial/pages.ts';

/** What a phone made of a scene (#41), in made-up frames. */

const frame = (more: Partial<Frame> = {}): Frame => ({ ms: 1000 / 60, work: 5, world: 0.5, calls: 100, triangles: 90_000, level: 'medium', ...more });
const screen = (most: number, idle = most, play = most): Screen => ({ most, idle, play });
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
  expect(cannot(s, s, screen(120))).toContain('does not tell how busy the graphics chip is');
  for (let i = 0; i < 10; i++) m.chip(4);
  expect(m.summary().chip).toEqual({ mean: 4, p99: 4, n: 13 });
  expect(cannot(m.summary(), s, screen(120))).toContain('rough');
});

test('the page tells a screen that shows no more from a phone that is too slow for it', () => {
  const at = (fps: number, rate: Screen) => {
    const s = fed(new Array<Frame>(600).fill(frame({ ms: 1000 / fps })));
    return cannot(s, s, rate);
  };
  const nothing = 'tell nothing either';
  const slow = 'the phone was too slow for more.';
  const full = 'the phone was too slow for more, so little or nothing is left.';
  // The screen is the limit.
  for (const hz of [59.9, 60, 61]) expect(at(60, screen(hz))).toContain(`This screen shows no more than ${hz.toFixed(0)}, so the frames without the cap ${nothing}`);
  expect(at(119, screen(120))).toContain('The 119 without the cap are all that this screen shows, so there may be more left');
  // The phone is.
  expect(at(60, screen(120, 120, 60))).toContain(`This screen can show 120, but without the cap only 60 came: ${slow}`);
  expect(at(41, screen(60, 60, 41))).toContain(`This screen can show 60, but without the cap only 41 came: ${full}`);
  expect(at(60, screen(120, 0, 60))).toContain(slow);
  expect(at(92, screen(120))).toContain('Only the 92 without the cap of 60 tell what it has left');
  // It could be either.
  expect(at(60, screen(120, 60, 60))).toContain('at the end it asked for only 60, even with nothing to draw. So the frames without the cap do not tell');
  expect(at(30, screen(60, 30, 30))).toContain('This screen can show 60, but at the end it asked for only 30');
  for (const [fps, rate] of [[60, screen(120, 120, 60)], [60, screen(120, 60, 60)], [60, screen(90)], [41, screen(60)], [92, screen(120)]] as const) expect(at(fps, rate)).not.toContain(nothing);
});

test('more pixels than in play tell what the graphics chip has left, whatever the screen can show', () => {
  const at = (play: number, two: number, three: number, more: { cap?: number; level?: string } = {}) => {
    const s = fed(new Array<Frame>(600).fill(frame({ ms: 1000 / play, level: more.level ?? 'high' })));
    return cannot(s, s, screen(60), [two, three].map((fps, i) => ({ times: i + 2, fps, cap: more.cap ?? 60 })));
  };
  const clear = 'so the graphics chip has clear room left.';
  // A picture may be missing.
  expect(at(59.9, 60, 59)).toContain(`With 3 times the pixels of high quality 59 a second still came, ${clear}`);
  // The quality is part of it: after a drop it is less than the best.
  expect(at(60, 60, 60, { level: 'medium' })).toContain(`With 3 times the pixels of medium quality 60 a second still came, ${clear}`);
  // The cap makes 45 of a screen of 90 Hz.
  expect(at(45, 45, 45, { cap: 45 })).toContain(clear);
  expect(at(60, 60, 48)).toContain('With 2 times the pixels of high quality 60 still came, with 3 times only 48, so the graphics chip has some room left.');
  // What held with more pixels had room, so something else was in the way of the smaller step, or of play.
  for (const [play, two] of [[60, 41], [57, 60], [30, 30]] as const) expect(at(play, two, 60)).toContain(clear);
  expect(at(60, 41, 30)).toContain('With 2 times the pixels of high quality only 41 came, so there is no room for so many. How much less there is this does not tell.');
  // On a screen that waits for its next refresh a chip that needs 20 ms and one that needs 30 both make 30 a second.
  for (const [play, two, three] of [[30, 30, 30], [30, 30, 20], [20, 20, 20]] as const) {
    expect(at(play, two, three)).toContain('Too few pictures came in play already, so more pixels do not tell what the graphics chip has left.');
    expect(at(play, two, three)).not.toMatch(/room left/);
  }
});

test('a canvas that did not get larger is no proof of room, and nothing is said of what was not looked at', () => {
  const s = fed(new Array<Frame>(600).fill(frame()));
  const more = (...times: number[]) => cannot(s, s, screen(60), times.map((times) => ({ times, fps: 60, cap: 60 })));
  expect(more(1, 1)).toContain('The browser gave no larger picture');
  expect(more(1, 1)).not.toContain('room left');
  expect(more(2, 2.4)).toContain('With 2.4 times the pixels');
  expect(more()).not.toMatch(/pixels|undefined|NaN/);
});

test('the page does not say in one breath that there is room and that there is none', () => {
  const s = fed(new Array<Frame>(600).fill(frame()));
  const held = (three: number) => cannot(s, s, screen(120, 120, 60), [{ times: 2, fps: 60, cap: 60 }, { times: 3, fps: three, cap: 60 }]);
  expect(held(60)).toContain('only 60 came: probably something other than the graphics chip was too slow for more');
  // Twice the pixels at 60 is as much as those of play at 120.
  expect(held(40)).toContain('only 60 came: probably something other than the graphics chip was too slow for more');
  const none = [{ times: 2, fps: 50, cap: 60 }, { times: 3, fps: 33, cap: 60 }];
  expect(cannot(s, s, screen(120, 120, 60), none)).toContain('only 60 came: the phone was too slow for more');
  // A chip that needs 10 ms has a good third of the time left, and fails at twice the pixels.
  expect(cannot(s, fed(new Array<Frame>(1000).fill(frame({ ms: 10 }))), screen(120), none)).not.toMatch(/little/);
});

test('one long stop does not decide what is usual, a pace that is slow all the time does', () => {
  // The longest stop that the playtest phone has had.
  for (const at of [0, 40, 150, 299]) {
    const s = fed(Array.from({ length: 300 }, (_, i) => frame({ ms: i === at ? 284 : 1000 / 60 })));
    expect(s.fps).toBeLessThan(58);
    expect(s.usual, `${at}`).toBeGreaterThanOrEqual(59);
  }
  expect(fed(new Array<Frame>(205).fill(frame({ ms: 1000 / 41 }))).usual).toBe(41);
  expect(fed(new Array<Frame>(5).fill(frame())).usual).toBe(5);
  expect(new Meter().summary().usual).toBe(0);
});

test('the rate of the screen comes from calls without a picture, whatever came late among them', () => {
  const steady = (hz: number, n = 40) => new Array<number>(n).fill(1000 / hz);
  for (const hz of [30, 60, 90, 120]) expect(screenRate(steady(hz))).toBeCloseTo(hz, 5);
  expect(screenRate([...steady(120), 40, 16.7, 25, ...steady(120)])).toBeCloseTo(120, 5);
  // Some browsers give a time that is late and then early.
  expect(screenRate(Array.from({ length: 41 }, (_, i) => (i % 2 ? 13.3 : 20)))).toBeCloseTo(60, 0);
  expect(screenRate(steady(120, 7))).toBe(0);
});

test('a picture that is gone in a scene is not said to be of a game that waits', () => {
  for (const tries of [0, 1, 3]) {
    expect(lostInScene(tries)).not.toMatch(/your game/i);
    expect(lostInScene(tries)).toContain('has to be started again');
  }
  expect(lostInScene(1)).toContain('after 1 try.');
});

test('the page says how much of the 16.7 ms is used', () => {
  const s = fed(new Array<Frame>(600).fill(frame({ work: 6.34 })));
  const html = numbersPage({ scene: 'raid', play: s, free: s, more: [{ times: 2, fps: 60, cap: 60 }, { times: 2.996, fps: 48, cap: 60 }], rate: screen(120, 120, 98), screen: { width: 915, height: 412, density: 2.625 }, drawn: { width: 1830, height: 824 }, version: 'abc1234', when: '2027-01-02 20:15' });
  expect(html).toContain('8.3 ms, 50%');
  expect(html).toContain('120, 98');
  expect(html).toContain('915×412 at 2.00 of 2.63');
  expect(html).toContain('version abc1234');
  expect(html).toContain('<dt>At 2, 3 times the pixels</dt><dd>60, 48</dd>');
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
  const words = ['Measure this phone', 'It was broken off', 'has to be started again', 'Without the cap', 'Three scenes to measure', 'is still that of the game', 'EXT_disjoint_timer_query', '.trial h2'];
  for (const w of words) {
    // three.js knows the name of the clock itself.
    if (w !== 'EXT_disjoint_timer_query') expect(players.text.includes(w), w).toBe(false);
    expect(preview.text.includes(w), w).toBe(true);
  }
  expect(players.names.filter((n) => n.endsWith('.js')).length).toBe(1);
  expect(preview.names.some((n) => /run-.*\.js/.test(n))).toBe(true);
});
