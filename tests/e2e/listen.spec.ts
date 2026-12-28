import { expect as strict, test, type Browser, type Page } from '@playwright/test';
import type { Lab, Take } from '../../src/audio/lab.ts';
import { STAGES, type Stage } from '../../src/data/attention.ts';
import { MARKS, SOUND_CUES, type MarkLook, type SoundName } from '../../src/data/cues.ts';
import { LEVELS, LOUD, type Levelled } from '../../src/data/levels.ts';
import { MOODS, type Figure, type Mood } from '../../src/data/music.ts';
import { BED_NAMES, GROUND_STEPS, VOLUME, type Bed, type Part } from '../../src/data/sounds.ts';
import type { ClipName } from '../../src/audio/clips.ts';
import { above, apart, BANDS, bands, db, differ, loudest, manner, overall, peak, unpack } from '../helpers/audio.ts';

/**
 * Nobody can listen in a test, so these measure what the browser renders: the same clips, score and mixer as in play. They say that every sound is there, how loud
 * it is on a phone, and that those which must be told apart have little in common. They do not say that it sounds good.
 */

declare const window: Window & { __audio: Lab };
const expect = strict.configure({ timeout: 20_000 });

const RATE = 32000;
let page: Page;
let clips: Record<ClipName, Float32Array>;
let beds: Record<Bed, Float32Array>;

test.describe.configure({ mode: 'default' });

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  page = await browser.newPage();
  // The game itself does nothing here, so that all the time is for the sounds.
  await page.addInitScript(() => (window.requestAnimationFrame = () => 0));
  await page.goto('/?map=test');
  const all = await page.evaluate(async () => {
    const lab = window.__audio;
    const [clips, beds] = [{} as Record<string, string>, {} as Record<string, string>];
    for (const n of lab.names.clips) clips[n] = (await lab.clip(n)).data;
    for (const n of lab.names.beds) beds[n] = (await lab.bed(n)).data;
    return { clips, beds };
  });
  const unpacked = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, unpack(v)]));
  clips = unpacked(all.clips) as typeof clips;
  beds = unpacked(all.beds) as typeof beds;
});
test.afterAll(() => page.close());

async function take(t: Take, rate = RATE): Promise<[Float32Array, Float32Array]> {
  const r = await page.evaluate(({ t, rate }) => window.__audio.take(t, rate), { t, rate });
  return [unpack(r.left), unpack(r.right)];
}

const LOOKS: readonly MarkLook[] = ['sign', 'alarm', 'call', 'threat'];
const lookOf = (n: SoundName): MarkLook | null => ((c) => ('mark' in c ? c.mark : null))(SOUND_CUES[n]);
/** What the player makes as well: these sounds are known by where they come from. */
const COMMON: readonly SoundName[] = ['step', 'splash', 'swing', 'chop', 'mine', 'rustle', 'open', 'pickup', 'dodge', 'shoot'];
/** What tells that somebody is there or that something comes. */
const CUES = (Object.keys(SOUND_CUES) as SoundName[]).filter((n) => LOOKS.includes(lookOf(n)!) && !COMMON.includes(n));
const FIGURES: Figure[] = ['ticks', 'answer', 'carrier'];

test('every sound can be heard, is as loud as it is meant to be, and starts and ends without a click', () => {
  const wrong: string[] = [];
  for (const [name, d] of Object.entries(clips) as [ClipName, Float32Array][]) {
    const loud = loudest([d], RATE, true);
    const by = LOUD[name] - loud;
    if (Math.abs(by) > 0.7) wrong.push(`${name}: ${loud.toFixed(1)} LUFS on a phone instead of ${LOUD[name]}. LEVELS should be ${(LEVELS[name] * 10 ** (by / 20)).toPrecision(3)}`);
    if (peak(d) > 0.95) wrong.push(`${name}: a peak of ${peak(d).toFixed(2)} clips`);
    // Whatever begins or ends away from nothing makes a click. The first and the last ms are far below the rest.
    const [first, last] = [peak(d.subarray(0, 8)), peak(d.subarray(-32))];
    if (first > peak(d) * 0.12 || last > peak(d) * 0.01) wrong.push(`${name}: begins at ${first.toFixed(3)} and ends at ${last.toFixed(3)}`);
  }
  for (const [name, d] of Object.entries(beds) as [Bed, Float32Array][]) {
    const loud = overall([d], 24000, true);
    const id: Levelled = `bed/${name}`;
    if (Math.abs(LOUD[id] - loud) > 0.7) wrong.push(`${id}: ${loud.toFixed(1)} instead of ${LOUD[id]}. LEVELS should be ${(LEVELS[id] * 10 ** ((LOUD[id] - loud) / 20)).toPrecision(3)}`);
    // Where the end meets the beginning nothing jumps farther than it does anywhere else, and it is as loud as elsewhere.
    const jumps = d.map((v, i) => Math.abs(v - d[(i + 1) % d.length]!));
    const most = peak(jumps.subarray(0, -1));
    if (jumps.at(-1)! > most) wrong.push(`${id}: jumps by ${jumps.at(-1)} at its seam, elsewhere by ${most} at most`);
  }
  expect(wrong).toEqual([]);
  expect(Object.keys({ ...clips }).length + BED_NAMES.length).toBe(Object.keys(LOUD).length);
});

test('what warns is louder than what is only there, and a phone can play all of it', () => {
  const on = (n: Levelled) => LOUD[n];
  for (const n of CUES) {
    // Half of its energy or nearly is where the speaker of a phone gives something.
    expect(above(clips[n], RATE), n).toBeGreaterThan(0.4);
    expect(on(n), n).toBeGreaterThanOrEqual(-24);
  }
  const mean = (look: MarkLook) => ((all) => all.reduce((n, v) => n + v, 0) / all.length)(CUES.concat('chirp', 'forage', 'patter').filter((n) => lookOf(n) === look).map(on));
  const [threat, call, sign, beast] = (['threat', 'call', 'sign', 'beast'] as const).map(mean) as [number, number, number, number];
  expect(threat).toBeGreaterThan(call);
  expect(call).toBeGreaterThan(sign);
  expect(sign).toBeGreaterThan(beast + 5);
  // One's own feet, at a run, are far below the feet of somebody behind.
  for (const g of new Set(Object.values(GROUND_STEPS))) expect(on(g), g).toBeLessThanOrEqual(on('tread') - 8);
  for (const b of BED_NAMES) expect(on(`bed/${b}`), b).toBeLessThanOrEqual(on('tread') - 6);
});

/** A little faster or slower, as in play. */
const bent = (d: Float32Array, k: number) => Float32Array.from({ length: Math.floor(d.length / k) }, (_, i) => {
  const p = i * k;
  const j = Math.floor(p);
  return d[j]! * (1 - p + j) + (d[j + 1] ?? 0) * (p - j);
});
/** Two that differ by this are not taken for each other. */
const DISTINCT = 0.3;

test('every off-screen cue and every figure of a stage can be told from all others', () => {
  const all: Record<string, Float32Array> = Object.fromEntries([...CUES, 'ping' as const, 'hum' as const, 'warn' as const, ...FIGURES.map((f) => `figure/${f}` as const)].map((n) => [n, clips[n]]));
  const names = Object.keys(all);
  const close = names.flatMap((a, i) => names.slice(i + 1).map((b) => ({ of: [a, b], pair: `${a} and ${b}`, by: apart(all[a]!, all[b]!, RATE) }))).sort((a, b) => a.by - b.by);
  console.log('closest:', close.slice(0, 5).map((c) => `${c.pair} ${c.by.toFixed(2)}`).join(', '));
  expect(close.filter((c) => c.by < DISTINCT)).toEqual([]);
  // The measure itself: the same sound a little faster or slower is nearer to itself than any other sound is, by a clear margin.
  for (const n of names) {
    const other = close.find((c) => c.of.includes(n))!;
    for (const k of [0.95, 1.05]) expect(apart(all[n]!, bent(all[n]!, k), RATE), `${n} at ${k}, next to ${other.pair}`).toBeLessThan(other.by - 0.07);
  }
});

test('every kind of ground, every tool and every material has a sound of its own', () => {
  for (const group of ['step', 'with', 'on', 'take', 'break', 'get'] as const) {
    const names = (Object.keys(clips) as ClipName[]).filter((n): n is Part => n.startsWith(`${group}/`));
    expect(names.length).toBeGreaterThan(2);
    const same = names.flatMap((a, i) => names.slice(i + 1).map((b) => [a, b, apart(clips[a], clips[b], RATE)] as const)).filter(([, , by]) => by < 0.15);
    expect(same, group).toEqual([]);
  }
});

const minute = (mood: Mood, stage: Stage, seed: number): Take => ({ seconds: 60, music: { mood, stage, seed } });

/** Two minutes of each kind, which differ only by chance, and how far each is from the others. */
async function compare(kinds: readonly (readonly [Mood, Stage])[]): Promise<void> {
  const heard: { kind: string; like: number[] }[] = [];
  for (const [mood, stage] of kinds) {
    for (const seed of [1, 2]) {
      const kind = `${mood} ${stage}`;
      const [l, r] = await take(minute(mood, stage, seed), 16000);
      expect(peak(l), kind).toBeLessThan(0.5);
      const loud = overall([l, r], 16000, true);
      // There is music, and there is room above it.
      expect(loud, kind).toBeGreaterThan(-44);
      expect(loud, kind).toBeLessThan(-33);
      heard.push({ kind, like: manner(l.map((v, i) => v + r[i]!), 16000) });
    }
  }
  const pairs = heard.flatMap((a, i) => heard.slice(i + 1).map((b) => ({ a, b, by: differ(a.like, b.like) }))).sort((p, q) => p.by - q.by);
  const same = pairs.filter((p) => p.a.kind === p.b.kind).at(-1)!;
  const other = pairs.find((p) => p.a.kind !== p.b.kind)!;
  console.log(`the same kind of music: at most ${same.by.toFixed(1)} dB apart. Others: at least ${other.by.toFixed(1)} (${other.a.kind} and ${other.b.kind})`);
  expect(other.by).toBeGreaterThan(same.by * 1.5);
}

test('a minute of music tells the time of day, and whether there is rock above', async () => {
  test.slow();
  await compare((Object.keys(MOODS) as Mood[]).map((m) => [m, 'watch']));
});

for (const hour of ['night', 'day'] as const) {
  test(`a minute of music in the ${hour} tells each stage of attention`, async () => {
    test.slow();
    await compare((Object.keys(STAGES) as Stage[]).map((s) => [hour, s]));
  });
}

test('a cue is heard over music, sea, fire and wind, also where it can only just be heard', async () => {
  // As loud as all of it gets, and the phone set as it comes.
  const beds = { sea: { gain: 1, pan: -0.5 }, fire: { gain: 1, pan: 0 }, breeze: { gain: 1, pan: 0 }, rain: { gain: 1, pan: 0 } };
  // The farthest from which a tread is played, and what is left of it there.
  const gain = (1 - 11 / 24) ** 1.5;
  const at = 8;
  for (const [mood, stage] of [['day', 'watch'], ['night', 'raid'], ['dawn', 'watch'], ['cave', 'watch']] as const) {
    for (const name of ['tread', 'brush', 'murmur', 'windup'] as const) {
      const scene: Take = { seconds: 12, music: { mood, stage, seed: 3 }, beds, effects: [{ at, name, options: { gain: name === 'windup' ? 1 : gain, pan: 0 } }] };
      const [rest] = await take({ ...scene, only: 'rest' });
      const [cue] = await take({ seconds: 12, effects: scene.effects });
      const long = clips[name].length / RATE;
      const cut = (d: Float32Array, from: number, to: number) => bands(d.subarray(Math.round(from * RATE), Math.round(to * RATE)), RATE);
      const [c, r, before] = [cut(cue, at, at + long + 0.05), cut(rest, at, at + long + 0.05), cut(rest, at - 1.5, at - 0.1)];
      const power = (b: number[][], k: number) => b.reduce((n, f) => n + f[k]!, 0) / b.length;
      const total = (b: number[][]) => db(BANDS.reduce((n, _, k) => n + power(b, k), 0));
      // It stands out by 6 dB or more in some band, for as long as it lasts, or for a tenth of it at least.
      const best = Math.max(...BANDS.map((_, k) => db(power(c, k)) - db(power(r, k))));
      const label = `${name} in ${mood} ${stage}`;
      expect(best, label).toBeGreaterThan(6);
      // And that is because the rest steps back.
      expect(total(before) - total(r), label).toBeGreaterThan(5);
    }
  }
});

test('everything at once does not clip, and left is left', async () => {
  const names = Object.keys(SOUND_CUES) as SoundName[];
  const loud = { effects: VOLUME.most, music: VOLUME.most, ambience: VOLUME.most };
  const beds = Object.fromEntries(BED_NAMES.map((b) => [b, { gain: 1, pan: 0 }]));
  const [l, r] = await take({ seconds: 8, music: { mood: 'night', stage: 'raid' }, beds, volumes: loud, under: true, effects: [1, 1.5, 2, 2.05, 2.1, 5].flatMap((at) => names.map((name) => ({ at, name, options: { gain: 1 } }))) });
  expect(peak(l)).toBeLessThan(1);
  expect(peak(r)).toBeLessThan(1);
  expect(peak(l)).toBeGreaterThan(0.5);

  for (const pan of [-1, 1]) {
    const [l, r] = await take({ seconds: 2, effects: [{ at: 0.5, name: 'windup', options: { pan } }] });
    expect(Math.sign(loudest([r], RATE) - loudest([l], RATE))).toBe(pan);
    expect(Math.abs(loudest([r], RATE) - loudest([l], RATE))).toBeGreaterThan(20);
  }
});

test('music and surroundings are quieter in the bag, silent on a page, and each volume is only for its own', async () => {
  const beds = { sea: { gain: 1, pan: 0 } };
  const level = async (t: Partial<Take>) => overall(await take({ seconds: 6, music: { mood: 'day', stage: 'watch' }, beds, ...t }), RATE);
  const plain = await level({});
  expect(plain - (await level({ quiet: 0.5 }))).toBeGreaterThan(3);
  expect(await level({ quiet: 0 })).toBeLessThan(-60);

  const only = (b: string) => ({ effects: 0, music: 0, ambience: 0, [b]: 10 });
  const each = { effects: { effects: [{ at: 1, name: 'windup' as const }] }, music: { music: { mood: 'day' as const, stage: 'watch' as const } }, ambience: { beds } };
  for (const heard of ['effects', 'music', 'ambience'] as const) {
    for (const set of ['effects', 'music', 'ambience'] as const) {
      const [l, r] = await take({ seconds: 5, volumes: only(set), ...each[heard] });
      // The first moment, in which the volumes move, does not count.
      if (heard === set) expect(peak(l.subarray(RATE)), `${heard} with ${set} on`).toBeGreaterThan(0.005);
      else expect(peak(l.subarray(RATE)) + peak(r.subarray(RATE)), `${heard} with only ${set} on`).toBeLessThan(0.0005);
    }
  }
});

test('the sounds of the whole game take little memory', async () => {
  const mb = await page.evaluate(() => window.__audio.bank.bytes / 1024 / 1024);
  console.log(`all sounds: ${mb.toFixed(1)} MB`);
  expect(mb).toBeLessThan(16);
  expect(Object.keys(MARKS).length).toBe(6);
});
