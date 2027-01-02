import { expect as strict, test, type Browser, type Page } from '@playwright/test';
import type { Lab, Take } from '../../src/audio/lab.ts';
import { OMENS, STAGES, type Stage } from '../../src/data/attention.ts';
import { HEARING, MARKS, SIGNS, SOUND_CUES, type MarkLook, type SignName, type SoundName } from '../../src/data/cues.ts';
import { marks, SOUND_ROWS } from '../../src/data/difficulty.ts';
import { LEVELS, LOUD, type Levelled } from '../../src/data/levels.ts';
import { FIGURE_SECONDS, FIGURES as FIGURES_OF, FIRST, MOODS, STAGE_SOUNDS, type Figure, type Mood } from '../../src/data/music.ts';
import { SIGNAL } from '../../src/data/signal.ts';
import { BED_NAMES, GROUND_STEPS, VOLUME, WEATHER, type Bed, type Part } from '../../src/data/sounds.ts';
import type { ClipName } from '../../src/audio/clips.ts';
import { holdFrames } from '../helpers/page.ts';
import { above, apart, BANDS, bands, db, differ, evenBeat, heldNote, loudest, manner, overall, peak, unpack } from '../helpers/audio.ts';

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
  await holdFrames(page, false);
  await page.goto('/?map=test');
  await page.waitForFunction(() => '__audio' in window, null, { polling: 50 });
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

const LOOKS: readonly MarkLook[] = ['sign', 'alarm', 'call', 'threat', 'beacon', 'voice'];
const lookOf = (n: SoundName): MarkLook | null => ((c) => ('mark' in c ? c.mark : 'like' in c ? c.like : null))(SOUND_CUES[n]);
/** What the player makes as well: these sounds are known by where they come from. */
const COMMON: readonly SoundName[] = ['step', 'splash', 'swing', 'chop', 'mine', 'rustle', 'open', 'pickup', 'dodge', 'shoot'];
/** What tells that somebody is there or that something comes, also if it has no mark. */
const CUES = (Object.keys(SOUND_CUES) as SoundName[]).filter((n) => LOOKS.includes(lookOf(n)!) && !COMMON.includes(n));
const FIGURES: Figure[] = ['ticks', 'answer', 'crowd'];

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
  const all: Record<string, Float32Array> = Object.fromEntries([...CUES, 'ping' as const, ...FIGURES.map((f) => `figure/${f}` as const)].map((n) => [n, clips[n]]));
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

/** The note that is loudest in each piece of a sound, in half tones above 400 Hz, while there is something to hear. */
function tune(d: Float32Array, piece = 2048): number[] {
  const most = peak(d);
  const out: number[] = [];
  for (let at = 0; at + piece <= d.length; at += piece / 2) {
    const part = d.subarray(at, at + piece);
    if (peak(part) < most * 0.3) continue;
    let best = 0;
    let note = 0;
    for (let n = 0; n <= 36; n += 0.25) {
      const w = (2 * Math.PI * 400 * 2 ** (n / 12)) / RATE;
      let [re, im] = [0, 0];
      for (let i = 0; i < piece; i++) {
        const v = part[i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / piece));
        re += v * Math.cos(w * i);
        im += v * Math.sin(w * i);
      }
      if (re * re + im * im > best) [best, note] = [re * re + im * im, n];
    }
    out.push(note);
  }
  return out;
}

test('the signal of the beacon stays on one note, and nobody can take it for a warning', () => {
  // A player took a raid's warning, which rises and falls, for a clue. This is a clue, and must not be taken for a warning.
  const notes = tune(clips.signal);
  expect(notes.length).toBeGreaterThan(10);
  expect(Math.max(...notes) - Math.min(...notes)).toBeLessThanOrEqual(0.5);
  const warnings: ClipName[] = ['hum', 'radio', 'call', 'tones', 'alarm', 'charge', 'swell', ...FIGURES.map((f) => `figure/${f}` as const)];
  const far = warnings.map((n) => ({ n, by: apart(clips.signal, clips[n], RATE) })).sort((a, b) => a.by - b.by);
  console.log('the signal and', far.map(({ n, by }) => `${n} ${by.toFixed(2)}`).join(', '));
  expect(far[0]!.by).toBeGreaterThan(0.4);
});

test('no figure of the radio is made like a siren or an alarm: it holds no note and has no even beat', () => {
  const like = (d: Float32Array) => [heldNote(d, RATE), evenBeat(d, RATE)] as const;
  for (const f of FIGURES) {
    const [held, beat] = like(clips[`figure/${f}`]);
    console.log(`${f}: holds a note for ${held.toFixed(2)} s, beat ${beat.toFixed(2)}`);
    expect(held, f).toBeLessThan(0.1);
    expect(beat, f).toBeLessThan(0.45);
    // And a phone gives it.
    expect(above(clips[`figure/${f}`], RATE), f).toBeGreaterThan(0.8);
  }
  // The measures themselves: two notes in turn, as a siren has them, and five beeps.
  const sine = (seconds: number, at: (t: number) => number) => Float32Array.from({ length: seconds * RATE }, (_, i) => at(i / RATE));
  expect(like(sine(2, (t) => 0.3 * Math.sin(2 * Math.PI * (t % 1 < 0.5 ? 900 : 650) * t)))[0]).toBeGreaterThan(0.4);
  expect(like(sine(2, (t) => (t % 0.4 < 0.15 ? 0.3 * Math.sin(2 * Math.PI * 1000 * t) : 0)))[1]).toBeGreaterThan(0.8);
  // Our own warning before a raid is even, and is to stay so.
  expect(like(clips.hum)[1]).toBeGreaterThan(0.8);
});

test('the figure of each stage is heard over the music of its hour, beside the sea and a fire', async () => {
  for (const mood of ['day', 'night'] as const) {
    for (const stage of ['scout', 'probe', 'raid'] as const) {
      const figure = STAGE_SOUNDS[stage].figure!;
      const beds = { sea: { gain: 0.6, pan: -0.5 }, fire: { gain: 0.6, pan: 0 }, [mood === 'night' ? 'dark' : 'breeze']: { gain: 1, pan: 0 } };
      const seconds = FIRST.figure + FIGURE_SECONDS[figure] + 0.2;
      const by: number[] = [];
      for (const seed of [3, 11]) {
        const [all] = await take({ seconds, music: { mood, stage, seed }, beds });
        // The same, with the figure held back.
        const [rest] = await take({ seconds, music: { mood, stage, seed, hums: true }, beds });
        // By 200 ms at a time, which is what the ear adds up. Half of the figure, by the number of its strokes, has to stand out at the least.
        const power = (d: Float32Array, from: number) => {
          const b = bands(d.subarray(Math.round(from * RATE), Math.round((from + 0.2) * RATE)), RATE);
          return BANDS.map((_, k) => b.reduce((n, f) => n + f[k]!, 0) / b.length);
        };
        const alone = all.map((v, i) => v - rest[i]!);
        const at = alone.findIndex((v) => Math.abs(v) > 1e-4) / RATE;
        expect(Math.abs(at - FIRST.figure)).toBeLessThan(0.15);
        const out = FIGURES_OF[figure].map((s) => {
          const [a, r] = [power(alone, at + s.at - 0.02), power(rest, at + s.at - 0.02)];
          return Math.max(...a.map((v, k) => db(v) - db(r[k]!)));
        }).sort((x, y) => x - y);
        by.push(out[Math.floor(out.length / 2)]!);
      }
      const label = `${stage} by ${mood}: ${by.map((v) => v.toFixed(1)).join(' and ')} dB`;
      console.log(label);
      expect.soft(Math.min(...by), label).toBeGreaterThan(6);
    }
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

/** What is left at this distance, as in `Game.playAt`. */
const from = (away: number) => (1 - away / HEARING.earshot) ** 1.5;

/** By how many dB each of these stands out of the rest in its best band while it lasts, and by how many the rest has stepped back for it. The phone is set as it comes. */
async function standOut(scene: Pick<Take, 'music' | 'beds'>, cues: readonly { name: SoundName; gain: number; dull?: boolean; behind?: number }[], gap: number): Promise<{ name: SoundName; by: number; back: number }[]> {
  let end = 2;
  const effects = cues.map(({ name, gain, dull, behind }) => {
    // On a step of the lab, or the measured time would begin before the sound does.
    const at = Math.ceil((end + gap) * 20) / 20;
    end = at + clips[name].length / RATE;
    return { at, name, options: { gain, pan: 0, dull, behind } };
  });
  const seconds = end + 0.5;
  const [rest] = await take({ seconds, ...scene, effects, only: 'rest' });
  const [cue] = await take({ seconds, effects });
  const power = (d: Float32Array, from: number, to: number) => {
    const b = bands(d.subarray(Math.round(from * RATE), Math.round(to * RATE)), RATE);
    return BANDS.map((_, k) => b.reduce((n, f) => n + f[k]!, 0) / b.length);
  };
  const total = (p: number[]) => db(p.reduce((n, v) => n + v, 0));
  return effects.map(({ at, name }) => {
    const long = clips[name].length / RATE;
    const [c, r, before] = [power(cue, at, at + long + 0.05), power(rest, at, at + long + 0.05), power(rest, at - 1.5, at - 0.1)];
    return { name, by: Math.max(...c.map((v, k) => db(v) - db(r[k]!))), back: total(before) - total(r) };
  });
}

// As loud as all of it gets.
const LOUD_BEDS = { sea: { gain: 1, pan: -0.5 }, fire: { gain: 1, pan: 0 }, rain: { gain: 1, pan: 0 } };

for (const [mood, stage] of [['day', 'watch'], ['night', 'raid'], ['dawn', 'watch'], ['cave', 'watch']] as const) {
  test(`every cue is heard over the music of ${mood} and ${stage}, sea, fire, wind and rain, also where it can only just be heard`, async () => {
    test.slow();
    const beds = { ...LOUD_BEDS, [mood === 'night' ? 'dark' : 'breeze']: { gain: 1, pan: 0 } };
    // The farthest from which the small signs are played. The others are heard from as far, though that is not all the way.
    const all = CUES.filter((n) => n !== 'hum').map((name) => ({ name, gain: name === 'signal' ? Math.min(...Object.values(SIGNAL.gain)) : 'mark' in SOUND_CUES[name] ? from(SIGNS[name as SignName]?.within ?? 14) : 1 }));
    // Each at two moments, because by chance a note that has just begun may lie in the same place.
    const got: Record<string, { by: number[]; back: number[] }> = {};
    for (const seed of [3, 11]) {
      for (let i = 0; i < all.length; i += 6) {
        for (const g of await standOut({ music: { mood, stage, seed: seed + i }, beds }, all.slice(i, i + 6), 4)) {
          const o = (got[g.name] ??= { by: [], back: [] });
          o.by.push(g.by);
          o.back.push(g.back);
        }
      }
    }
    const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;
    const list = Object.entries(got).sort(([, a], [, b]) => mean(a.by) - mean(b.by));
    const line = list.map(([n, { by }]) => `${n} ${by.map((v) => v.toFixed(1)).join(' and ')}`).join(', ');
    console.log(line);
    expect(list).toHaveLength(CUES.length - 1);
    expect(mean(list[0]![1].by), line).toBeGreaterThan(6);
    expect(Math.min(...list.flatMap(([, g]) => g.by)), line).toBeGreaterThan(3);
    // And that is because the rest steps back.
    expect(mean(list.flatMap(([, g]) => g.back))).toBeGreaterThan(10);
  });
}

/** What Normal or Hard do not mark, and the player has to hear: who is there, and what comes. Not what they do themselves. */
const BY_EAR = CUES.filter((n) => 'mark' in SOUND_CUES[n] && !marks('hard', n));
/** Only heard in the last room of the Choir. */
const WARDENS: readonly SoundName[] = ['bough', 'hoist', 'well', 'stamp', 'footfall', 'tear', 'crash', 'glance', 'valves', 'dies'];
/** The share of it that is above 2 kHz. */
const highOf = (d: Float32Array) => ((all) => all.filter((_, k) => BANDS[k]! >= 2000).reduce((n, v) => n + v, 0) / all.reduce((n, v) => n + v, 0))(BANDS.map((_, k) => bands(d, RATE).reduce((n, b) => n + b[k]!, 0)));

test('whatever is not marked on Normal and Hard is heard from behind as well, as far off as it is played, over the music, the sea, a fire and the night', async () => {
  test.slow();
  // A blow is dodged at arm's length. All else has to be told from far off.
  const all = BY_EAR.map((name) => ({ name, behind: 1, gain: name === 'signal' ? SIGNAL.gain.night : from(SIGNS[name as SignName]?.within ?? (SOUND_ROWS[name] === 'attack' ? 5 : 14)) }));
  const got: { name: SoundName; by: number }[] = [];
  const beds = { sea: LOUD_BEDS.sea, fire: LOUD_BEDS.fire, dark: { gain: 1, pan: 0 } };
  // The Warden is where there is neither sea nor fire.
  const below = all.filter((o) => WARDENS.includes(o.name));
  for (const [list, scene] of [[all.filter((o) => !below.includes(o)), { music: { mood: 'night', stage: 'probe', seed: 3 }, beds }], [below, { music: { mood: 'cave', stage: 'watch', seed: 3 }, beds: { cave: { gain: 1, pan: 0 } } }]] as const) {
    for (let i = 0; i < list.length; i += 6) got.push(...(await standOut({ ...scene, music: { ...scene.music, seed: 3 + i } }, list.slice(i, i + 6), 4)));
  }
  got.sort((a, b) => a.by - b.by);
  const line = got.map((g) => `${g.name} ${g.by.toFixed(1)}`).join(', ');
  console.log(line);
  expect(got).toHaveLength(BY_EAR.length);
  expect(got[0]!.by, line).toBeGreaterThan(3);
});

test('by ear one can tell left from right, and before from behind', async () => {
  test.slow();
  const names = ['call', 'tread', 'murmur', 'snap', 'grunt', 'knock', 'charge', 'windup', 'signal'] as const;
  const got = [];
  for (const name of names) {
    const one = (options: { pan: number; behind?: number }) => take({ seconds: 4, effects: [{ at: 0.5, name, options }] });
    const [[l, r], [front], [back]] = [await one({ pan: name === 'signal' ? SIGNAL.byEar : 1 }), await one({ pan: 0 }), await one({ pan: 0, behind: 1 })];
    got.push({ name, side: loudest([r], RATE) - loudest([l], RATE), dull: highOf(back) / highOf(front), softer: loudest([front], RATE, true) - loudest([back], RATE, true) });
  }
  const line = got.map((g) => `${g.name}: ${g.side.toFixed(0)} dB to its side, from behind ${(g.dull * 100).toFixed(0)}% of what is high and ${g.softer.toFixed(1)} LU softer on a phone`).join('\n');
  console.log(line);
  for (const g of got) {
    expect(g.side, line).toBeGreaterThan(15);
    // It must not go away for that.
    expect(g.softer, line).toBeLessThan(9);
  }
  // What has hardly anything high in it cannot lose it. For most it is plain.
  expect(got.filter((g) => g.dull < 0.6).length, line).toBeGreaterThanOrEqual(6);
});

test('what the fog hides is heard over the fog, a fire and the sea on a phone, by day and by night, and it is dull and on neither side', async () => {
  test.slow();
  const names = ['tread', 'murmur', 'forage', 'grunt', 'call', 'radio', 'hit'] as const;
  const dull = names.map((name) => ({ name, gain: 1, dull: true }));
  for (const mood of ['day', 'night'] as const) {
    // The rest of the surroundings is as much as fog lets through.
    const beds = { fog: { gain: 1, pan: 0 }, fire: { gain: 1, pan: 0 }, sea: { gain: WEATHER.fog.rest, pan: 0 } };
    const got = await standOut({ music: { mood, stage: 'watch', seed: 3 }, beds }, dull, 3);
    const line = `${mood}: ${got.map((g) => `${g.name} ${g.by.toFixed(1)}`).join(', ')} dB`;
    console.log(line);
    expect(Math.min(...got.map((g) => g.by)), line).toBeGreaterThan(5);
  }
  /** The share of it that is above 2 kHz. */
  const high = (d: Float32Array) => ((all) => all.filter((_, k) => BANDS[k]! >= 2000).reduce((n, v) => n + v, 0) / all.reduce((n, v) => n + v, 0))(BANDS.map((_, k) => bands(d, RATE).reduce((n, b) => n + b[k]!, 0)));
  for (const name of names) {
    const [[l, r], [plain]] = [await take({ seconds: 2, effects: [{ at: 0.5, name, options: { pan: 1, dull: true } }] }), await take({ seconds: 2, effects: [{ at: 0.5, name, options: { pan: 0 } }] })];
    expect(l, name).toEqual(r);
    const phone = (d: Float32Array) => loudest([d], RATE, true);
    console.log(`${name}: ${phone(l).toFixed(1)} LUFS dull on a phone, ${phone(plain).toFixed(1)} plain`);
    // Softer than the same beside the player, and still something.
    expect(phone(l), name).toBeLessThan(phone(plain) - 3);
    expect(high(l), name).toBeLessThan(high(plain) * 0.6);
    expect(phone(l), name).toBeGreaterThan(-50);
  }
});

test('the hum before a raid is heard over all else from dusk on, and louder until they come', async () => {
  test.slow();
  // One swell after the other, as in play, from the first at dusk to the last.
  const gap = OMENS.hum - clips.hum.length / RATE;
  const [least, most] = OMENS.humGain;
  const swells = [0, 0, 0.5, 1].map((near) => ({ name: 'hum' as const, gain: (least + (most - least) * near) * from(OMENS.humAt) }));
  for (const mood of ['dusk', 'night'] as const) {
    for (const [place, beds] of Object.entries({ inland: {}, 'by the shore and a fire in the rain': LOUD_BEDS })) {
      const got = (await standOut({ music: { mood, stage: 'raid', seed: 3, hums: true }, beds: { ...beds, dark: { gain: 1, pan: 0 } } }, swells, gap)).map((g) => g.by);
      const label = `${mood}, ${place}: ${got.map((n) => n.toFixed(1)).join(', ')} dB`;
      console.log(label);
      expect(Math.min(...got), label).toBeGreaterThan(6);
      expect(got.at(-1)! - got[0]!, label).toBeGreaterThan(3);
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

test('under ground a sound comes back from the rock, and in the open it does not', async () => {
  const after = async (under: boolean) => {
    const [l] = await take({ seconds: 3, under, effects: [{ at: 1.5, name: 'click' }] });
    const end = 1.5 + clips.click.length / RATE;
    return peak(l.subarray(Math.round((end + 0.05) * RATE), Math.round((end + 0.35) * RATE)));
  };
  expect(await after(false)).toBeLessThan(0.0005);
  expect(await after(true)).toBeGreaterThan(0.005);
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

test('the sounds of the whole game take little memory, wherever somebody goes', async () => {
  // All that can be heard at once on the island: between two weathers, at dusk, with a fire at the shore, near the mast and the mouth of a cave. Then into every cave, and out again into the fog.
  const out: Bed[] = ['sea', 'breeze', 'dark', 'fire', 'mast', 'choir'];
  const caves: Bed[][] = [['cave', 'fire'], ['drip', 'fire', 'pumps'], ['choir', 'fire']];
  const places: Bed[][] = [[...out, 'rain'], [...out, 'fog'], ...caves, [...out, 'rain'], ...caves.reverse(), [...out, 'fog']];
  const way = await page.evaluate((places) => window.__audio.way(places), places);
  const mb = way.map((w) => w.bytes / 1024 / 1024);
  console.log(`all sounds: ${mb.map((n) => n.toFixed(1)).join(', ')} MB; there after ${way.map((w) => w.ms.toFixed(0)).join(', ')} ms`);
  expect(Math.max(...mb)).toBeLessThan(16);
  // Nothing breaks off.
  expect(way.flatMap((w) => w.lost)).toEqual([]);
  // No place has a bed that this way does not come by.
  expect(new Set(places.flat()).size).toBe(BED_NAMES.length);
  expect(Object.keys(MARKS).length).toBe(9);
});
