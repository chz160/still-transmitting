import { describe, expect, it } from 'vitest';
import { placeNames, type Name, type Spot } from '../../src/ui/names.ts';

/** A map of 200 by 100 px with a region on each side of a line down its middle. */
const [W, H] = [200, 100];
const name = (halfW: number, mid: { x: number; y: number }, owns: Name['owns'] = () => true, two?: number): Name => ({
  shapes: [{ halfW, halfH: 9 }, ...(two ? [{ halfW: two, halfH: 18 }] : [])],
  mid,
  owns,
});
const left = (x: number) => x < W / 2;
const right = (x: number) => x >= W / 2;
const at = (s: Spot | null) => s && [s.x, s.y];
const wall = (from: number, to: number, y: number) => Array.from({ length: Math.floor((to - from) / 10) + 1 }, (_, i) => ({ x: from + i * 10, y }));

describe('names on the map', () => {
  it('stand in the middle of their region where nothing is in the way', () => {
    const spots = placeNames([name(30, { x: 50, y: 50 }, left), name(30, { x: 150, y: 40 }, right)], [], W, H);
    expect(spots.map(at)).toEqual([[50, 50], [150, 40]]);
  });

  it('keep clear of marks, of each other and of the edge', () => {
    const marks = [{ x: 60, y: 50 }, { x: 140, y: 30 }];
    const names = [name(40, { x: 60, y: 50 }), name(45, { x: 80, y: 60 }), name(30, { x: 195, y: 2 })];
    const spots = placeNames(names, marks, W, H).map((s) => s!);
    spots.forEach((s, i) => {
      expect(s.x - s.halfW).toBeGreaterThanOrEqual(4);
      expect(s.x + s.halfW).toBeLessThanOrEqual(W - 4);
      expect(s.y - s.halfH).toBeGreaterThanOrEqual(4);
      expect(s.y + s.halfH).toBeLessThanOrEqual(H - 4);
      for (const m of marks) expect(Math.abs(m.x - s.x) >= s.halfW + 11 || Math.abs(m.y - s.y) >= s.halfH + 11).toBe(true);
      for (const o of spots.slice(i + 1)) expect(Math.abs(o.x - s.x) >= s.halfW + o.halfW || Math.abs(o.y - s.y) >= s.halfH + o.halfH).toBe(true);
    });
  });

  it('try another order when the first name takes the only place of the second', () => {
    // Only the top and the bottom are free, and the second name may only stand at the top.
    const marks = wall(0, W, 50);
    const names = [name(80, { x: 100, y: 30 }), name(80, { x: 100, y: 20 }, (_, y) => y < 50)];
    const [first, second] = placeNames(names, marks, W, H);
    expect(second!.y).toBeLessThan(50);
    expect(first!.y).toBeGreaterThan(50);
  });

  it('take two lines where there is no room for one', () => {
    const marks = [10, 30, 50, 70, 90].map((y) => ({ x: 100, y }));
    const [spot] = placeNames([name(60, { x: 50, y: 50 }, left, 30)], marks, W, H);
    expect(spot).toMatchObject({ shape: 1, halfW: 30 });
    expect(placeNames([name(60, { x: 50, y: 50 }, left)], marks, W, H)).toEqual([null]);
  });

  it('are left out where they could only stand at another region, except the one where the player is', () => {
    const marks = wall(0, 100, 50).flatMap(({ x }) => [10, 30, 50, 70, 90].map((y) => ({ x, y })));
    const names = [name(25, { x: 50, y: 50 }, left), name(25, { x: 150, y: 50 }, right)];
    expect(placeNames(names, marks, W, H).map(Boolean)).toEqual([false, true]);
    expect(placeNames(names, marks, W, H, 0).map(Boolean)).toEqual([true, true]);
  });

  it('of the region where the player is stands even if two others have to go for it', () => {
    // One line is free. The others fit beside each other, or the long one alone.
    const marks = [...wall(0, W, 25), ...wall(0, W, 75)];
    const names = [name(40, { x: 50, y: 50 }), name(40, { x: 150, y: 50 }), name(90, { x: 100, y: 50 })];
    expect(placeNames(names, marks, W, H).map(Boolean)).toEqual([true, true, false]);
    expect(placeNames(names, marks, W, H, 2).map(Boolean)).toEqual([false, false, true]);
  });
});
