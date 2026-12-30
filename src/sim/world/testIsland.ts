import { addNode, createArea, G, regionAt, SEA, shutCracks, type Area } from './area.ts';
import { fbm, hash2 } from './noise.ts';

/** Not nearer to the west: the level ground at 21, 33 is the only patch of its size, and tests need it. */
const POND = { x: 40, y: 39 };

/** The small island from the first milestone. Kept as a compact arena for tests. */
export function buildTestIsland(): Area {
  const n = 56;
  const a = createArea('test', n, n);
  const mid = n / 2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const r = Math.hypot(x + 0.5 - mid, (y + 0.5 - mid) * 1.08) + (fbm(x * 0.12, y * 0.12, 7) - 0.5) * 11;
      let h: number;
      if (r > 24) h = SEA - 3;
      else if (r > 22.4) h = SEA - 1;
      else if (r > 19) h = SEA;
      else h = SEA + 1 + Math.round(Math.max(0, fbm(x * 0.09, y * 0.09, 31) - 0.42) * 7);
      // A terrace in the north to test cliffs, with a ramp on its south side.
      const onRamp = x >= 27 && x <= 30 && y >= 15 && y <= 22;
      if (onRamp) h = Math.min(SEA + 6, SEA + 2 + Math.max(0, 20 - y));
      else if (y < 20 && x > 20 && x < 38 && r < 18) h = SEA + 6;
      a.height[i] = h;
      const f = fbm(x * 0.15, y * 0.15, 53);
      a.ground[i] = h < SEA - 1 ? G.deep : h < SEA ? G.shallow : h === SEA ? G.sand : h >= SEA + 5 ? G.rock : f > 0.47 ? G.forest : G.grass;
    }
  }
  // A pond a short walk from the start, for fresh water. Its bank is one step down, so that it can be waded into and out of again.
  for (let y = POND.y - 3; y <= POND.y + 3; y++) {
    for (let x = POND.x - 3; x <= POND.x + 3; x++) {
      const d = Math.hypot(x - POND.x, y - POND.y);
      const i = y * n + x;
      if (d > 2.3) continue;
      const water = d < 1.5;
      a.height[i] = water ? SEA - 1 : SEA;
      a.ground[i] = water ? G.shallow : G.mud;
      if (water) a.fresh[i] = 1;
    }
  }
  const spawn = { x: 28.5, y: 44.5 };
  a.spawn = spawn;
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const g = a.ground[y * n + x]!;
      const r = hash2(x, y, 5);
      const put = (kind: Parameters<typeof addNode>[1]) => addNode(a, kind, x, y, hash2(x, y, 6), hash2(x, y, 8), hash2(x, y, 9));
      const ramp = y >= 15 && y <= 21 && x >= 26 && x <= 31;
      if (ramp || Math.hypot(x - spawn.x, y - spawn.y) < 3) continue;
      if (g === G.forest) {
        if (r < 0.16) put('pine');
        else if (r < 0.2) put('fern');
        else if (r < 0.215) put('bush');
        else if (r < 0.222) put('herb');
      } else if (g === G.grass) {
        if (r < 0.02) put('birch');
        else if (r < 0.035) put('bush');
        else if (r < 0.05) put('stones');
        else if (r < 0.058) put('boulder');
        else if (r < 0.075) put('fern');
      } else if (g === G.sand) {
        if (r < 0.04) put('driftwood');
        else if (r < 0.055) put('stones');
        else if (r < 0.072) put('crate');
      } else if (g === G.mud) {
        if (r < 0.4) put('reeds');
      } else if (g === G.rock) {
        if (r < 0.1) put('boulder');
        else if (r < 0.15) put('stones');
      }
    }
  }
  shutCracks(a);
  // Its beach is all one region, so whoever comes next lands as far as possible from where the first one did.
  const clear = (i: number) => [0, 1, -1, n, -n, n + 1, n - 1, 1 - n, -1 - n].every((d) => a.ground[i + d] === G.sand && a.nodeAt[i + d]! < 0);
  const beach = [...a.ground.keys()].filter(clear).map((i) => ({ region: regionAt(a, i % n, 0), x: (i % n) + 0.5, y: Math.floor(i / n) + 0.5 }));
  const from = (o: { x: number; y: number }) => Math.hypot(o.x - spawn.x, o.y - spawn.y);
  a.landings = [{ region: regionAt(a, spawn.x, spawn.y), ...spawn }, ...beach.sort((p, q) => from(q) - from(p)).slice(0, 1)];
  return a;
}
