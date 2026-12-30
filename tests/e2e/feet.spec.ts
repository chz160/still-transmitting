import { expect as strict, test, type Browser, type Page } from '@playwright/test';
import type { Lab, Take } from '../../src/audio/lab.ts';
import { CAVES } from '../../src/data/caves.ts';
import { HEARING, type SoundName } from '../../src/data/cues.ts';
import type { CaveId } from '../../src/data/places.ts';
import { GROUND_STEPS, SWELL, WINDY, type Bed, type Part } from '../../src/data/sounds.ts';
import { G } from '../../src/sim/world/area.ts';
import { buildCave } from '../../src/sim/world/cave.ts';
import { BANDS, bands, db, loudest, peak, prominence, unpack } from '../helpers/audio.ts';
import { holdFrames } from '../helpers/page.ts';

/**
 * The player's own steps: how much there is to hear of them in each cave, with its echo and what is always heard there, against grass and sand on the island. Nobody can listen in a test. It
 * goes by the pitches that the surroundings leave free and by how long a step goes on, and it does not say whether that is pleasant.
 */

declare const window: Window & { __audio: Lab };
const expect = strict.configure({ timeout: 20_000 });
const RATE = 32000;

/** As in play: the sim gives a step every 0.3 s at any speed, and `Game.react` these strengths, to which `heard.spec.ts` holds it. */
const EVERY = 0.3;
const GAITS = { run: 1, walk: 0.65, softly: 0.25 };
type Gait = keyof typeof GAITS;
const NAMES = Object.keys(GAITS) as Gait[];
const STEPS = 8;
/** The echo of a cave fades in first, and the first steps of a row do not have those of others behind them yet. */
const START = 3;
const LEAD = 2;
const ROW = STEPS * EVERY + 1.2;

const ground = (name: keyof typeof G): Part => GROUND_STEPS[name];
const nameOf = (part: Part): SoundName => (part === ground('chill') ? 'splash' : 'step');
const wind = (share: number) => share * (1 - SWELL.wind[2] / 2);

/** Every ground that somebody can stand on in one of the caves, by the plan of the cave. */
const UNDER = (Object.keys(CAVES) as CaveId[]).flatMap((cave) => {
  const lies = new Set(buildCave(cave).ground);
  return (Object.keys(G) as (keyof typeof G)[]).filter((g) => g !== 'wall' && lies.has(G[g])).map((g) => ({ cave, ground: g, part: ground(g), bed: CAVES[cave].sound.bed }));
});
/** Inland by day, with the wind as it is in the mean. The sea or a fire would cover more. */
const OPEN = [
  { ground: 'grass', beds: { breeze: wind(WINDY.coast) } }, { ground: 'sand', beds: { breeze: wind(WINDY.coast) } }, { ground: 'forest', beds: { breeze: wind(WINDY.pinewood) } },
] as const satisfies { ground: keyof typeof G; beds: Partial<Record<Bed, number>> }[];

let page: Page;
test.describe.configure({ mode: 'default' });
test.beforeAll(async ({ browser }: { browser: Browser }) => {
  page = await browser.newPage();
  // The game itself does nothing here, so that all the time is for the sounds.
  await holdFrames(page, false);
  await page.goto('/?map=test');
  await page.waitForFunction(() => '__audio' in window, null, { polling: 50 });
});
test.afterAll(() => page.close());

/** Everything here is in the middle, so both sides are the same and one says it all. */
async function take(t: Take): Promise<Float32Array> {
  const r = await page.evaluate((t) => window.__audio.take(t, 32000), t);
  return unpack(r.left);
}
const cut = (d: Float32Array, from: number, to: number) => d.slice(Math.round(from * RATE), Math.round(to * RATE));

const made = new Map<string, Promise<Float32Array>>();
const once = (key: string, make: () => Promise<Float32Array>) => made.get(key) ?? made.set(key, make()).get(key)!;
const beds = (levels: Partial<Record<Bed, number>>) => once(`bed ${JSON.stringify(levels)}`, async () => cut(await take({ seconds: 8, beds: Object.fromEntries(Object.entries(levels).map(([b, gain]) => [b, { gain, pan: 0 }])) }), 2, 8));
/** Somebody runs, walks and goes softly, one after the other, with a pause between. */
const rows = (part: Part, under: boolean) => once(`${part} ${under}`, () => take({
  seconds: START + ROW * NAMES.length, under,
  effects: NAMES.flatMap((gait, row) => Array.from({ length: STEPS }, (_, i) => ({ at: START + row * ROW + i * EVERY, name: nameOf(part), options: { gain: GAITS[gait], as: [part], own: true } }))),
}));
const steps = async (part: Part, under: boolean, gait: Gait) => {
  const from = START + NAMES.indexOf(gait) * ROW;
  return cut(await rows(part, under), from + LEAD * EVERY, from + STEPS * EVERY);
};

interface Line { on: string; wet: boolean; loud: number; phone: { most: number; whole: number }; full: { most: number; whole: number } }
async function measure(on: string, part: Part, under: boolean, levels: Partial<Record<Bed, number>>, gait: Gait): Promise<Line> {
  const [d, bed] = [await steps(part, under, gait), await beds(levels)];
  return { on, wet: part === ground('chill'), loud: loudest([d, d], RATE, true), phone: prominence([d], [bed], RATE, true), full: prominence([d], [bed], RATE) };
}
/** Steps in the open and in every cave, at one speed. */
async function all(gait: Gait): Promise<{ open: Line[]; under: Line[] }> {
  const open: Line[] = [];
  const under: Line[] = [];
  for (const o of OPEN) open.push(await measure(o.ground, ground(o.ground), false, o.beds, gait));
  for (const u of UNDER) under.push(await measure(`${u.cave}: ${u.ground}`, u.part, true, { [u.bed]: 1 }, gait));
  const show = ({ most, whole }: Line['phone']) => `${(most * 100).toFixed(1)} / ${(whole * 100).toFixed(2)}`;
  console.log([`${gait}: loudest moment in LUFS, then on a phone and on headphones how much there is to hear, at its loudest / all the time`, ...[...open, ...under].map((l) => `${l.on.padEnd(20)} ${l.loud.toFixed(1)}   ${show(l.phone)}   ${show(l.full)}`)].join('\n'));
  return { open, under };
}

test('in every cave a step stands out no more than one on grass or on sand, on a phone and on headphones', async () => {
  test.slow();
  expect(new Set(UNDER.map((u) => u.ground))).toEqual(new Set(['cave', 'shallow', 'plank', 'roots', 'chill', 'pores']));
  for (const gait of ['run', 'walk'] as const) {
    const { open, under } = await all(gait);
    for (const out of ['phone', 'full'] as const) {
      for (const of of ['most', 'whole'] as const) {
        const [grass, sand] = (['grass', 'sand'] as const).map((g) => open.find((o) => o.on === g)![out][of]) as [number, number];
        // A splash lasts longer than a step on grass, about as long as one on sand.
        for (const l of under) expect.soft(l[out][of], `${gait}, ${l.on}, ${out}, ${of}`).toBeLessThanOrEqual(l.wet ? sand : Math.min(grass, sand));
      }
    }
  }
});

test('whoever goes softly in a cave still hears it, and hears a walk and a run apart from it', async () => {
  test.slow();
  const { open, under } = await all('softly');
  const [grass, sand] = (['grass', 'sand'] as const).map((g) => open.find((o) => o.on === g)!) as [Line, Line];
  for (const l of under) {
    for (const out of ['phone', 'full'] as const) {
      expect.soft(l[out].most, `${l.on}, ${out}`).toBeGreaterThan(grass[out].most * 0.6);
      // They have to stay audible, so they are not held to grass, but to sand and a tenth.
      for (const of of ['most', 'whole'] as const) expect.soft(l[out][of], `${l.on}, ${out}, ${of}, against sand`).toBeLessThan(sand[out][of] * 1.1);
    }
  }
  for (const part of new Set(UNDER.map((u) => u.part))) {
    const [run, walk, softly] = await Promise.all(NAMES.map(async (gait) => loudest([await steps(part, true, gait)], RATE, true)));
    expect(run! - walk!, part).toBeGreaterThan(3);
    expect(walk! - softly!, part).toBeGreaterThan(6);
  }
});

/** In dB above what is always heard in the cave, as `listen.spec.ts` asks it of the cues: clearly, and at least a little. */
const BACK = { run: 6, walk: 3 };

test('on every ground of a cave the echo of a run and of a walk can be heard over what is always there', async () => {
  test.slow();
  const FIRST = 0.15; // Nothing has come back yet.
  const AFTER = 1.2;
  const out: string[] = [];
  for (const u of UNDER) {
    const one = (under: boolean, gait: Gait) => once(`one ${u.part} ${under} ${gait}`, () => take({ seconds: START + AFTER + 0.3, under, effects: [{ at: START, name: nameOf(u.part), options: { gain: GAITS[gait], as: [u.part], own: true } }] }));
    const bed = bands(await beds({ [u.bed]: 1 }), RATE);
    const usual = BANDS.map((_, k) => bed.map((f) => f[k]!).sort((a, b) => a - b)[bed.length >> 1]!);
    for (const gait of ['run', 'walk'] as const) {
      const [wet, dry] = [await one(true, gait), await one(false, gait)];
      const [a, b] = [cut(wet, START, START + FIRST), cut(dry, START, START + FIRST)];
      // The same step outside, made as loud as the one in the cave, is all of it but the echo.
      const share = a.reduce((n, v, i) => n + v * b[i]!, 0) / b.reduce((n, v) => n + v * v, 0);
      const echo = wet.map((v, i) => v - share * dry[i]!);
      expect(peak(cut(echo, START, START + FIRST)), `${u.part}: what is left before anything comes back`).toBeLessThan(peak(a) / 100);
      const by = Math.max(...bands(cut(echo, START + FIRST, START + AFTER), RATE).flatMap((f) => f.map((v, k) => db(v) - db(usual[k]!))));
      out.push(`${u.cave}: ${u.ground}, ${gait} ${by.toFixed(1)}`);
      expect.soft(by, out.at(-1)).toBeGreaterThan(BACK[gait]);
    }
  }
  console.log(`how far the echo of a step stands out of the bed on a phone, in dB\n${out.join('\n')}`);
});

test('steps come back from the rock too, but far less than anything else', async () => {
  const back = async (part: Part, name: SoundName, as?: readonly Part[]) => {
    const long = await page.evaluate((n) => window.__audio.clip(n), part);
    const end = START + unpack(long.data).length / RATE;
    const d = await take({ seconds: end + 1, under: true, effects: [{ at: START, name, options: { as, own: true } }] });
    // After it is over, against the sound itself.
    return 20 * Math.log10(peak(cut(d, end + 0.02, end + 0.5)) / peak(cut(d, START, end)));
  };
  const [step, stroke] = [await back('step/cave', 'step', ['step/cave']), await back('with/stone', 'mine', ['with/stone'])];
  console.log(`what comes back: of a step ${step.toFixed(1)} dB, of a stroke ${stroke.toFixed(1)} dB`);
  // chz160 liked the echo as it is, so this is held to the number and not to `ECHO`, which it would follow.
  expect(Math.abs(stroke - -10)).toBeLessThan(1);
  expect(step).toBeGreaterThan(-36);
  expect(step).toBeLessThan(stroke - 6);
});

// While nobody walks there is nothing in the way of the steps, and Chromium lets a gain without a sound stand still: a change that fades only begins with the next step.
test('the first step after the effects were turned up or down is as loud as the ones after it', async () => {
  const [before, turn, first, second] = [START, START + 2, START + 3, START + 4];
  const out: string[] = [];
  for (const under of [false, true]) {
    for (const [from, to] of [[8, 2], [8, 1], [2, 8]] as const) {
      const set = (effects: number) => ({ effects, music: 0, ambience: 0 });
      const walk: Take = { seconds: second + 1, under, effects: [before, first, second].map((at) => ({ at, name: 'step', options: { as: ['step/cave'], own: true } })) };
      const turned = await take({ ...walk, volumes: set(from), turned: { at: turn, volumes: set(to) } });
      const always = await take({ ...walk, volumes: set(to) });
      const loud = (d: Float32Array, at: number) => peak(cut(d, at, at + 0.15));
      const by = [first, second].map((at) => db((loud(turned, at) / loud(always, at)) ** 2));
      out.push(`${under ? 'cave' : 'island'}, ${from} to ${to}: ${by.map((v) => v.toFixed(2)).join(', ')}`);
      expect(db((loud(turned, before) / loud(always, before)) ** 2) * Math.sign(from - to), 'it was set to something else before').toBeGreaterThan(12);
      for (const v of by) expect.soft(Math.abs(v), out.at(-1)).toBeLessThan(0.5);
    }
  }
  console.log(`the first and the second step after a change of volume, in dB against steps that always had it\n${out.join('\n')}`);
});

/** What the player has to notice in each cave: somebody of the Kept who hears, sees or strikes, and the ground itself. */
const NOTICE: Record<CaveId, readonly SoundName[]> = {
  tidewell: ['tread', 'murmur', 'prick', 'gasp', 'call', 'windup'], rootcellar: ['splinter', 'tread', 'prick', 'gasp', 'call'], sump: ['tread', 'prick', 'gasp', 'call', 'windup'], choir: ['swell', 'blow', 'tread', 'prick', 'call', 'windup'],
};

// With all of the steps' echo and none of them quieter, as it was before, a tread behind somebody who runs through water was left with 3 dB.
test('what the player has to hear in a cave stands out of their own running and of all else', async () => {
  test.slow();
  const gain = (1 - 10 / HEARING.earshot) ** 1.5;
  const out: string[] = [];
  let least = Infinity;
  for (const cave of Object.keys(CAVES) as CaveId[]) {
    let at = START - 1;
    const long = new Map<SoundName, number>();
    for (const n of NOTICE[cave]) long.set(n, unpack((await page.evaluate((n) => window.__audio.clip(n), n)).data).length / RATE);
    const cues = NOTICE[cave].map((name) => {
      const cue = { at: (at = Math.ceil((at + 2) * 20) / 20), name, options: { gain: name === 'splinter' ? 1 : gain, pan: 0 } };
      at += long.get(name)!;
      return cue;
    });
    const seconds = at + 1;
    const cue = await take({ seconds, under: true, effects: cues });
    const rest = await take({ seconds, under: true, music: { mood: 'cave', stage: 'watch', seed: 3 }, beds: { [CAVES[cave].sound.bed]: { gain: 1, pan: 0 } }, effects: cues, only: 'rest' });
    for (const u of UNDER.filter((u) => u.cave === cave)) {
      const run = await take({ seconds, under: true, effects: Array.from({ length: Math.floor((seconds - 1) / EVERY) }, (_, i) => ({ at: 1 + i * EVERY, name: nameOf(u.part), options: { as: [u.part], own: true } })) });
      const power = (d: Float32Array, c: (typeof cues)[number]) => ((b) => BANDS.map((_, k) => b.reduce((n, f) => n + f[k]!, 0) / b.length))(bands(cut(d, c.at, c.at + long.get(c.name)! + 0.05), RATE));
      const by = cues.map((c) => {
        const [a, b, own] = [power(cue, c), power(rest, c), power(run, c)];
        return { name: c.name, by: Math.max(...a.map((v, k) => db(v) - db(b[k]! + own[k]!))) };
      });
      least = Math.min(least, ...by.map((c) => c.by));
      out.push(`${cave}, running on ${u.ground}: ${by.map((c) => `${c.name} ${c.by.toFixed(1)}`).join(', ')}`);
    }
  }
  console.log(out.join('\n'));
  expect(least, out.join('\n')).toBeGreaterThan(6);
});
