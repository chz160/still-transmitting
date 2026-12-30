import type { Flat, Key, Track } from '../../data/scenes.ts';

type Numbers = readonly number[];

const isKeys = <T>(t: unknown): t is readonly Key<T>[] => Array.isArray(t) && Array.isArray(t[0]);
/** The moments of a track. One that never changes has a single one. */
export const keysOf = <T extends number | string | Numbers>(t: Track<T>): readonly Key<T>[] => (isKeys<T>(t) ? t : [[0, t as T]]);

/** Between which two keys a moment is, and how far on the way, 0 to 1. */
export function between<T extends number | string | Numbers>(track: Track<T>, t: number): [T, T, number] {
  const keys = keysOf(track);
  let i = 0;
  while (i < keys.length - 1 && t >= keys[i + 1]![0]) i++;
  const [t0, a] = keys[i]!;
  const next = keys[i + 1];
  if (!next || t <= t0) return [a, a, 0];
  const k = (t - t0) / (next[0] - t0);
  return [a, next[1], next[2] === 'soft' ? k * k * (3 - 2 * k) : k];
}

export function numberAt(track: Track<number>, t: number): number {
  const [a, b, k] = between(track, t);
  return a + (b - a) * k;
}

/** Into `out`, because this is asked for everything in every frame. */
export function spotAt<T extends Numbers>(track: Track<T>, t: number, out: number[]): number[] {
  const [a, b, k] = between(track, t);
  for (let i = 0; i < a.length; i++) out[i] = a[i]! + (b[i]! - a[i]!) * k;
  return out;
}

/** How far somebody has walked by then, in metres, so that their feet do not slide. */
export function walked(path: Track<Flat>, t: number): number {
  let sum = 0;
  const keys = keysOf(path);
  for (let i = 1; i < keys.length && keys[i - 1]![0] < t; i++) {
    const [t0, a] = keys[i - 1]!;
    const [t1, b, how] = keys[i]!;
    const k = Math.min(1, (t - t0) / (t1 - t0));
    sum += Math.hypot(b[0] - a[0], b[1] - a[1]) * (how === 'soft' ? k * k * (3 - 2 * k) : k);
  }
  return sum;
}

/** Which way they go at that moment, or where they last went, or will go first: radians from south toward east, as a model turns. Null for what never moves. */
export function heading<T extends Numbers>(path: Track<T>, t: number): number | null {
  const keys = keysOf(path);
  let turn: number | null = null;
  for (let i = 1; i < keys.length; i++) {
    const [t0, a] = keys[i - 1]!;
    const b = keys[i]![1];
    const last = a.length - 1;
    const [dx, dz] = [b[0]! - a[0]!, b[last]! - a[last]!];
    if (Math.hypot(dx, dz) < 0.05) continue;
    if (turn !== null && t0 > t) break;
    turn = Math.atan2(dx, dz);
  }
  return turn;
}

export const isThere = ({ from = -Infinity, to = Infinity }: { from?: number; to?: number }, t: number): boolean => t >= from && t < to;
