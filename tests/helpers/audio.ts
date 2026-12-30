/**
 * Measures sound, because no test can listen. Loudness goes by ITU-R BS.1770 (the ear hears the middle better than the bass) in windows of 200 ms, which is about
 * how long the ear adds up a short sound. With `phone` everything below 500 Hz is taken away first, as the speaker of a phone does.
 */

export function unpack(text: string): Float32Array {
  const b = Buffer.from(text, 'base64');
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

export const db = (power: number): number => 10 * Math.log10(Math.max(1e-12, power));
export const peak = (d: Float32Array): number => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

type Filter = (d: Float32Array) => Float32Array;
function biquad(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Filter {
  return (d) => {
    const out = new Float32Array(d.length);
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    for (let i = 0; i < d.length; i++) {
      const x = d[i]!;
      const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      [x2, x1, y2, y1] = [x1, x, y1, y];
      out[i] = y;
    }
    return out;
  };
}
function highpass(rate: number, f: number, q: number): Filter {
  const w = (2 * Math.PI * f) / rate;
  const [c, a] = [Math.cos(w), Math.sin(w) / (2 * q)];
  return biquad((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + a, -2 * c, 1 - a);
}
function shelf(rate: number, f: number, gain: number): Filter {
  const A = 10 ** (gain / 40);
  const w = (2 * Math.PI * f) / rate;
  const c = Math.cos(w);
  const s = 2 * Math.sqrt(A) * (Math.sin(w) / Math.SQRT2);
  return biquad(A * (A + 1 + (A - 1) * c + s), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - s), A + 1 - (A - 1) * c + s, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - s);
}
/** A phone's speaker, steep below 500 Hz. */
export const throughPhone = (d: Float32Array, rate: number): Float32Array => [0.541, 1.307].reduce((x, q) => highpass(rate, 500, q)(x), d);

/** As the ear weighs it, which hears the middle better than the bass. */
export const throughEar = (d: Float32Array, rate: number): Float32Array => highpass(rate, 38, 0.5)(shelf(rate, 1500, 4)(d));

/** Loudness window by window, in LUFS. Several channels add up. */
export function loudness(channels: readonly Float32Array[], rate: number, { phone = false, window = 0.2, hop = 0.05 } = {}): number[] {
  const heard = channels.map((d) => throughEar(phone ? throughPhone(d, rate) : d, rate));
  const n = Math.round(window * rate);
  const out: number[] = [];
  const length = heard[0]!.length;
  for (let at = 0; at === 0 || at + n / 2 < length; at += Math.round(hop * rate)) {
    let sum = 0;
    for (const d of heard) for (let i = at; i < Math.min(length, at + n); i++) sum += d[i]! ** 2;
    out.push(db(sum / n) - 0.69);
  }
  return out;
}
export const loudest = (channels: readonly Float32Array[], rate: number, phone = false): number => Math.max(...loudness(channels, rate, { phone, hop: 0.01 }));
/** Over a long time, by power, without the pauses. */
export function overall(channels: readonly Float32Array[], rate: number, phone = false): number {
  const all = loudness(channels, rate, { phone }).filter((l) => l > -70);
  return db(all.reduce((n, l) => n + 10 ** (l / 10), 0) / Math.max(1, all.length));
}

/** Once round the circle, backwards, in `size` steps. The same for every spectrum, which is most of the work. */
function turns(size: number): readonly [Float64Array, Float64Array] {
  let t = TURNS.get(size);
  if (!t) TURNS.set(size, (t = [Float64Array.from({ length: size }, (_, i) => Math.cos((-2 * Math.PI * i) / size)), Float64Array.from({ length: size }, (_, i) => Math.sin((-2 * Math.PI * i) / size))]));
  return t;
}
const TURNS = new Map<number, readonly [Float64Array, Float64Array]>();

/** Power spectrum of `size` samples from `at`, with a Hann window. */
function spectrum(d: Float32Array, at: number, size: number): Float64Array {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const [cos, sin] = turns(size);
  for (let i = 0; i < size; i++) re[i] = (d[at + i] ?? 0) * (0.5 - 0.5 * cos[i]!);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j]!, re[i]!];
  }
  for (let len = 2; len <= size; len <<= 1) {
    for (let i = 0; i < size; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const t = (k * size) / len;
        const a = i + k;
        const b = a + len / 2;
        const x = re[b]! * cos[t]! - im[b]! * sin[t]!;
        const y = re[b]! * sin[t]! + im[b]! * cos[t]!;
        re[b] = re[a]! - x;
        im[b] = im[a]! - y;
        re[a] = re[a]! + x;
        im[a] = im[a]! + y;
      }
    }
  }
  return Float64Array.from({ length: size / 2 }, (_, i) => (re[i]! ** 2 + im[i]! ** 2) / size ** 2);
}

/** Bands of a third of an octave, from 500 Hz on: what a phone gives, about as finely as the ear tells pitches apart. */
export const BANDS = Array.from({ length: 13 }, (_, i) => 500 * 2 ** (i / 3)).filter((f) => f < 9000);
/** The same down to where headphones still give something. */
export const WIDE = [...Array.from({ length: 7 }, (_, i) => 500 / 2 ** ((7 - i) / 3)), ...BANDS];
const EDGE = 2 ** (1 / 6);

/** Power in each band, for each moment. */
export function bands(d: Float32Array, rate: number, hop = 0.025, size = 1024, list: readonly number[] = BANDS): number[][] {
  const out: number[][] = [];
  for (let at = 0; at < d.length; at += Math.round(hop * rate)) {
    const p = spectrum(d, at, size);
    out.push(list.map((f) => {
      const [a, b] = [Math.floor((f / EDGE / rate) * size), Math.ceil(((f * EDGE) / rate) * size)];
      let sum = 0;
      for (let i = a; i < Math.min(b, p.length); i++) sum += p[i]!;
      return sum;
    }));
  }
  return out;
}

/** The ear hears ten times the power as twice as loud. */
const EAR = 0.3;
/** Below this, in each band, a phone in somebody's hands is not heard at all. */
const NOTHING = 1e-10;
/** Of so many moments what is always there is taken, or a drop that falls would count as if it fell all the time. */
const MOMENTS = 60;

/**
 * How much there is to hear of a sound in what is always there: by how much louder each band seems with it than without, all of them together. So it counts that a bed covers some pitches and
 * leaves others free. `most` is the loudest tenth of the time, `whole` the mean over all of it: a sound that comes back again and again, or takes longer, has more of that.
 */
export function prominence(sound: readonly Float32Array[], bed: readonly Float32Array[], rate: number, phone = false): { most: number; whole: number } {
  const list = phone ? BANDS : WIDE;
  const heard = (channels: readonly Float32Array[]) => {
    const each = channels.map((d) => bands(throughEar(phone ? throughPhone(d, rate) : d, rate), rate, 0.025, 1024, list));
    return each[0]!.map((f, i) => f.map((_, k) => each.reduce((n, b) => n + b[i]![k]!, NOTHING / each.length)));
  };
  const all = heard(bed);
  const around = Array.from({ length: MOMENTS }, (_, i) => all[Math.floor((i * (all.length - 2)) / MOMENTS)]!.map((v) => [v, v ** EAR] as const));
  const more = heard(sound).map((f) => around.reduce((n, b) => n + f.reduce((m, v, k) => m + (v + b[k]![0]) ** EAR - b[k]![1], 0), 0) / MOMENTS);
  const loudest = [...more].sort((a, b) => b - a).slice(0, Math.ceil(more.length / 10));
  const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;
  return { most: mean(loudest), whole: mean(more) };
}

/** The part of its energy, from 0 to 1, that lies above a pitch. */
export function above(d: Float32Array, rate: number, f = 500): number {
  let [high, all] = [0, 0];
  for (let at = 0; at < d.length; at += 1024) {
    const p = spectrum(d, at, 2048);
    for (let i = 1; i < p.length; i++) {
      all += p[i]!;
      if ((i * rate) / 2048 >= f) high += p[i]!;
    }
  }
  return high / all;
}

/** How far below its loudest moment a sound is still taken note of, in dB. */
const DEPTH = 15;

/** What a sound looks like to the ear: how loud each band is at each moment, from 0 to 1. Neighbours run into each other a little, as they do in the ear. */
function figure(d: Float32Array, rate: number): number[][] {
  const known = FIGURES.get(d);
  if (known) return known;
  const b = bands(d, rate).map((f) => f.map((v, k) => 0.25 * (f[k - 1] ?? v) + 0.5 * v + 0.25 * (f[k + 1] ?? v)));
  const most = db(Math.max(...b.map((f) => Math.max(...f))));
  const m = b.map((f) => f.map((v) => Math.max(0, 1 + (db(v) - most) / DEPTH)));
  // It begins and ends where there is something to hear.
  const loud = m.map((f) => f.some((v) => v > 0.2));
  const heard = m.slice(Math.max(0, loud.indexOf(true)), loud.lastIndexOf(true) + 1);
  FIGURES.set(d, heard);
  return heard;
}
const FIGURES = new WeakMap<Float32Array, number[][]>();

/** What it costs to leave out a moment of 25 ms even if it is silent, so that rhythm counts. Below that nobody hears a difference. */
const SKIP = 0.5;

/**
 * How different two sounds are by pitch and rhythm, but not by loudness: 0 for the same, 1 for two that have nothing in common. One is turned into the other at the least cost,
 * by changing moments, leaving some out and putting some in.
 */
export function apart(a: Float32Array, b: Float32Array, rate: number): number {
  const [x, y] = [figure(a, rate), figure(b, rate)];
  const sum = (f: number[]) => f.reduce((n, v) => n + v, 0);
  let row = [0, ...y.map(((n) => (f: number[]) => (n += sum(f) + SKIP))(0))];
  for (const f of x) {
    const next = [row[0]! + sum(f) + SKIP];
    y.forEach((g, j) => {
      const change = f.reduce((n, v, k) => n + Math.abs(v - g[k]!), 0);
      next.push(Math.min(row[j]! + change, row[j + 1]! + sum(f) + SKIP, next[j]! + sum(g) + SKIP));
    });
    row = next;
  }
  return row.at(-1)! / [...x, ...y].reduce((n, f) => n + sum(f) + SKIP, 0);
}

/**
 * What a minute of music is known by: how loud each band is, and how much it moves up and down in slow, middling and quick beats. In dB, so that a difference of
 * 6 is one that everybody hears.
 */
export function manner(d: Float32Array, rate: number): number[] {
  const hop = 0.05;
  const b = bands(d, rate, hop, 2048);
  const all = db(b.reduce((n, f) => n + f.reduce((k, v) => k + v, 0), 0) / b.length);
  const mean = BANDS.map((_, k) => db(b.reduce((n, f) => n + f[k]!, 0) / b.length));
  // How the loudness goes up and down, by the speed of it.
  const line = b.map((f) => Math.sqrt(f.reduce((k, v) => k + v, 0)));
  const mid = line.reduce((n, v) => n + v, 0) / line.length;
  const beats = [[0.05, 0.3], [0.3, 1], [1, 2.2], [2.2, 4], [4, 9]].map(([from, to]) => {
    let sum = 0;
    let n = 0;
    for (let f = from!; f < to!; f += 0.05, n++) {
      let [c, s] = [0, 0];
      line.forEach((v, i) => {
        c += (v - mid) * Math.cos(2 * Math.PI * f * i * hop);
        s += (v - mid) * Math.sin(2 * Math.PI * f * i * hop);
      });
      sum += (c * c + s * s) / (line.length * mid) ** 2;
    }
    return db(sum / n);
  });
  return [...mean.map((m) => Math.max(-40, m - all)), ...beats];
}
/** The mean difference of two of them, in dB. */
export const differ = (a: readonly number[], b: readonly number[]): number => a.reduce((n, v, i) => n + Math.abs(v - b[i]!), 0) / a.length;

/** Seconds for which it holds one note at the longest: most of what a phone gives of it lies close around one pitch, and stays there. A siren is that, a click or static is not. */
export function heldNote(d: Float32Array, rate: number): number {
  const hop = 0.01;
  const size = 1024;
  const frames = Array.from({ length: Math.ceil(d.length / rate / hop) }, (_, i) => {
    const p = spectrum(d, Math.round(i * hop * rate), size);
    const from = Math.ceil((500 * size) / rate);
    let [all, top] = [0, from];
    for (let k = from; k < p.length; k++) {
      all += p[k]!;
      if (p[k]! > p[top]!) top = k;
    }
    let near = 0;
    for (let k = top - 2; k <= top + 2; k++) near += p[k] ?? 0;
    return { all, at: top, note: near / all > 0.4 };
  });
  const most = Math.max(...frames.map((f) => f.all));
  let [run, best, was] = [0, 0, -1];
  for (const { all, at, note } of frames) {
    // 25 dB below the loudest there is nothing to follow.
    if (!note || all < most / 300) run = 0;
    else run = Math.abs(at - was) <= 1 ? run + 1 : 1;
    was = at;
    best = Math.max(best, run);
  }
  return best * hop;
}

/** How evenly it beats, from 0 to 1: how much its loudness is like itself some 0.15 to 1.2 seconds later. An alarm goes on in the same beat. */
export function evenBeat(d: Float32Array, rate: number): number {
  const loud = loudness([d], rate, { phone: true, window: 0.04, hop: 0.01 }).map((l) => 10 ** (l / 20));
  const mean = loud.reduce((n, v) => n + v, 0) / loud.length;
  const v = loud.map((l) => l - mean);
  let best = 0;
  for (let lag = 15; lag <= Math.min(120, v.length / 2); lag++) {
    let [ab, aa, bb] = [0, 0, 0];
    for (let i = lag; i < v.length; i++) {
      ab += v[i]! * v[i - lag]!;
      aa += v[i]! ** 2;
      bb += v[i - lag]! ** 2;
    }
    best = Math.max(best, ab / Math.sqrt(aa * bb));
  }
  return best;
}
