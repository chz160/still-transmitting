import {
  BASE, CELL, CLEARINGS, COVES, DRAWING, GROUPS, GROWTH, HILLS, LANDINGS, LETTERS, ORCHARD, PONDS, REEFS, SEED, SHORE, SITES, SIZE, STREAM, TERRACE, TRAILS, type Surface,
} from '../../data/island.ts';
import type { Region } from '../../data/needs.ts';
import { MOUTH_NODES, NODES, type NodeKind } from '../../data/nodes.ts';
import { PLACE_IDS, PLACES } from '../../data/places.ts';
import { OUTWORKS, STATION_IDS, STATIONS } from '../../data/puzzles.ts';
import { REGION_IDS } from '../../data/regions.ts';
import { addNode, createArea, G, regionAt, SEA, shutCracks, solidGround, type Area, type Ground } from './area.ts';
import { fbm, hash2 } from './noise.ts';

const N = SIZE;
/** Square roots are exact everywhere, `Math.hypot` need not be: the island must not differ from phone to phone. */
const len = (x: number, y: number) => Math.sqrt(x * x + y * y);
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

const SURFACE: Record<Exclude<Surface, null>, Ground> = { path: G.path, plank: G.plank, cinder: G.cinder };

/** Turns the drawing in `data/island.ts` into a map: land, heights, water, trails, landmarks and what grows. */
export function buildIsland(): Area {
  const steps = islandInSteps();
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** The same with a halt after each part that takes long, for whoever has something else to do in between. */
export function* islandInSteps(): Generator<void, Area> {
  const a = createArea('island', N, N);
  const letter = yield* letters(a);
  yield;
  const h = yield* heights(letter);
  yield;
  const water = pour(h, letter);
  yield;
  const trail = cutTrails(h, raiseSites(h, letter, water));
  yield;
  yield* settle(a, h, letter, water, trail);
  raisePlaces(a);
  shutMouths(a);
  a.landings = Object.values(LANDINGS).map(({ x, y }) => ({ region: regionAt(a, x, y), x: x + 0.5, y: y + 0.5 }));
  for (const id of STATION_IDS) {
    const { outside } = STATIONS[id];
    const at = a.places.find((p) => p.id === outside?.place);
    if (outside && at) a.stations.push({ id, x: at.x + outside.dx, y: at.y + outside.dy });
  }
  a.doors = [...a.places.flatMap((p) => p.mouth ?? []), ...a.landings.map(({ x, y }) => ({ x, y }))];
  a.spawn = { x: LANDINGS.coast.x + 0.5, y: LANDINGS.coast.y + 0.5 };
  yield;
  yield* plant(a, letter, trail);
  yield;
  // After the plants, so that all of them stand where they stood before there was anything here.
  for (const p of a.places) {
    const o = OUTWORKS[p.id];
    if (!o) continue;
    const rock = { ...o.rock, x: p.x + o.rock.x, y: p.y + o.rock.y };
    for (let y = rock.y; y < rock.y + rock.h; y++) for (let x = rock.x; x < rock.x + rock.w; x++) a.solid[y * N + x] = 1;
    a.outworks.push({ place: p.id, puzzle: o.puzzle, cable: o.cable.map(([dx, dy]) => ({ x: p.x + dx, y: p.y + dy })), rock });
  }
  shutCracks(a);
  return a;
}

/** The drawing as a grid, with sea around it. Reading it anew for every tile took a third of the time. */
const WIDE = DRAWING.length + 8;
const GRID = Array.from({ length: WIDE * WIDE }, (_, i) => (DRAWING[Math.floor(i / WIDE) - 4]?.[(i % WIDE) - 4] ?? ' ').trim());
const drawn = (cx: number, cy: number) => GRID[(cy + 4) * WIDE + cx + 4] ?? '';

/** So many rows are made in one go where every tile takes long. */
const ROWS = Math.ceil(N / 3);

/** Which letter of the drawing each tile belongs to, with the edges roughened. Sea is an empty string. Also fills in `region`, out to sea too. */
function* letters(a: Area): Generator<void, string[]> {
  const at = drawn;
  const out = new Array<string>(N * N);
  for (let y = 0; y < N; y++) {
    if (y && y % ROWS === 0) yield;
    for (let x = 0; x < N; x++) {
      // How much of the surroundings is land. A coast drawn in squares comes out round.
      const fx = (x + 0.5) / CELL - 0.5;
      const fy = (y + 0.5) / CELL - 0.5;
      const [cx, cy] = [Math.floor(fx), Math.floor(fy)];
      let land = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        if (at(cx + dx, cy + dy)) land += (dx ? fx - cx : 1 - fx + cx) * (dy ? fy - cy : 1 - fy + cy);
      }
      if (land + (fbm(x * 0.09, y * 0.09, SEED) - 0.5) * 0.7 < 0.5) {
        out[y * N + x] = '';
        continue;
      }
      const wx = x + (fbm(x * 0.13, y * 0.13, SEED + 1) - 0.5) * 9;
      const wy = y + (fbm(x * 0.13, y * 0.13, SEED + 2) - 0.5) * 9;
      const [mx, my] = [Math.floor(wx / CELL), Math.floor(wy / CELL)];
      let best = at(mx, my);
      for (let r = 1; !best && r < 4; r++) {
        for (let k = 0; !best && k < 8; k++) best = at(mx + Math.round([1, 0, -1, 0, 1, 1, -1, -1][k]! * r), my + Math.round([0, 1, 0, -1, 1, -1, 1, -1][k]! * r));
      }
      out[y * N + x] = best || 's';
    }
  }
  // The water belongs to whoever's shore it is.
  const reached = new Uint8Array(N * N);
  let edge: number[] = [];
  for (let i = 0; i < N * N; i++) {
    if (!out[i]) continue;
    a.region[i] = REGION_IDS.indexOf(LETTERS[out[i]!] as (typeof REGION_IDS)[number]);
    reached[i] = 1;
    edge.push(i);
  }
  while (edge.length) {
    const next: number[] = [];
    for (const i of edge) {
      for (const o of besides(i)) {
        if (reached[o]) continue;
        reached[o] = 1;
        a.region[o] = a.region[i]!;
        next.push(o);
      }
    }
    edge = next;
  }
  return out;
}

function besides(i: number): number[] {
  const x = i % N;
  const out: number[] = [];
  if (x > 0) out.push(i - 1);
  if (x < N - 1) out.push(i + 1);
  if (i >= N) out.push(i - N);
  if (i < N * N - N) out.push(i + N);
  return out;
}

/** Distance in tiles to the nearest tile for which `is` holds, near enough. */
function distances(is: (i: number) => boolean): Float32Array {
  const d = new Float32Array(N * N);
  for (let i = 0; i < d.length; i++) d[i] = is(i) ? 0 : 999;
  const pass = (from: number, to: number, by: number) => {
    for (let y = from; y !== to; y += by) {
      for (let x = from; x !== to; x += by) {
        const i = y * N + x;
        const before = x - by >= 0 && x - by < N;
        const after = x + by >= 0 && x + by < N;
        let least = before ? Math.min(d[i]!, d[i - by]! + 1) : d[i]!;
        if (y !== from) {
          const row = i - by * N;
          least = Math.min(least, d[row]! + 1);
          if (before) least = Math.min(least, d[row - by]! + 1.414);
          if (after) least = Math.min(least, d[row + by]! + 1.414);
        }
        d[i] = least;
      }
    }
  };
  pass(0, N, 1);
  pass(N - 1, -1, -1);
  return d;
}

/** The lie of the land before anybody walked on it, in steps, not yet rounded. */
function* heights(letter: string[]): Generator<void, Float32Array> {
  const h = new Float32Array(N * N);
  const inland = distances((i) => !letter[i]);
  const out = distances((i) => !!letter[i]);
  // Each region has its own level. They run into each other over a few tiles.
  const cells = DRAWING.length;
  const base = (cx: number, cy: number): number | null => {
    const l = drawn(cx, cy);
    return l ? BASE[LETTERS[l]!] : null;
  };
  const soft = new Float32Array(cells * cells);
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      let [sum, n] = [0, 0];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const b = base(cx + dx, cy + dy);
        if (b !== null) [sum, n] = [sum + b, n + 1];
      }
      soft[cy * cells + cx] = n ? sum / n : 3;
    }
  }
  const level = (x: number, y: number) => {
    const fx = Math.max(0, Math.min(cells - 1.001, (x + 0.5) / CELL - 0.5));
    const fy = Math.max(0, Math.min(cells - 1.001, (y + 0.5) / CELL - 0.5));
    const [cx, cy] = [Math.floor(fx), Math.floor(fy)];
    const [tx, ty] = [fx - cx, fy - cy];
    const at = (ox: number, oy: number) => soft[(cy + oy) * cells + cx + ox]!;
    return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - ty) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * ty;
  };
  const widest = Math.max(...Object.values(SHORE).map((s) => s.wade));
  for (let y = 0; y < N; y++) {
    if (y % ROWS === 0) yield;
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const l = letter[i]!;
      if (!l) {
        // The bottom drops away. How far one can wade depends on the shore.
        if (out[i]! > widest + 1) {
          h[i] = SEA - 3;
          continue;
        }
        const near = LETTERS[nearestLetter(letter, x, y)] ?? 'coast';
        h[i] = out[i]! <= SHORE[near].wade + (fbm(x * 0.2, y * 0.2, SEED + 3) - 0.5) * 2 ? SEA - 1 : SEA - 3;
        continue;
      }
      const region = LETTERS[l]!;
      const shore = SHORE[region];
      let v = level(x, y);
      const wild = fbm(x * 0.07, y * 0.07, SEED + 4) - 0.5;
      for (const o of HILLS) {
        const up = o.h * smooth(1 - len(x - o.x, y - o.y) / o.r);
        v += o.ledge ? Math.round((up + wild) / o.ledge) * o.ledge : up;
      }
      v += wild * (region === 'fen' ? 1.4 : region === 'coast' ? 2.2 : 3);
      if (region === 'ridge') v = Math.round((v - 4) / TERRACE) * TERRACE + 4;
      for (const c of COVES) v = Math.min(v, SEA + Math.max(0, len(x - c.x, y - c.y) - c.r) * c.rise);
      h[i] = Math.max(SEA, Math.min(v, SEA + Math.max(0, inland[i]! - shore.beach) * shore.rise));
    }
  }
  // Level ground
  for (const c of CLEARINGS) {
    let [sum, n] = [0, 0];
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) [sum, n] = [sum + h[(c.y + y) * N + c.x + x]!, n + 1];
    const at = Math.max(SEA + 1, Math.round(sum / n));
    around(c.x, c.y, c.r + 4, (i, d) => {
      if (letter[i]) h[i] = at + (h[i]! - at) * smooth((d - c.r) / 4);
    });
  }
  for (const o of REEFS) around(o.x, o.y, o.r + 1, (i, d) => void (d < o.r && (h[i] = SEA + o.h * (1 - (d / o.r) ** 2 * 0.6))));
  return h;
}

function nearestLetter(letter: string[], x: number, y: number): string {
  for (let r = 1; r < 6; r++) {
    for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]] as const) {
      const l = x + dx >= 0 && x + dx < N ? letter[(y + dy) * N + x + dx] : '';
      if (l) return l;
    }
  }
  return 's';
}

function around(x: number, y: number, r: number, each: (i: number, d: number) => void): void {
  for (let ty = Math.max(0, Math.floor(y - r)); ty <= Math.min(N - 1, Math.ceil(y + r)); ty++) {
    for (let tx = Math.max(0, Math.floor(x - r)); tx <= Math.min(N - 1, Math.ceil(x + r)); tx++) {
      const d = len(tx - x, ty - y);
      if (d <= r) each(ty * N + tx, d);
    }
  }
}

/** Fresh water: 1 where it stands or runs. Its banks go down to it by single steps, so that one can get in and out anywhere. */
function pour(h: Float32Array, letter: string[]): Uint8Array {
  const water = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) if (letter[i] === 'w') water[i] = 1;
  for (const p of PONDS) around(p.x, p.y, p.r + 1, (i, d) => void (d + (fbm((i % N) * 0.3, Math.floor(i / N) * 0.3, SEED + 5) - 0.5) * 1.6 < p.r && (water[i] = 1)));
  for (const [x, y] of samples(STREAM.points)) around(x, y, STREAM.width / 2, (i) => void (letter[i] && (water[i] = 1)));
  const far = distances((i) => water[i] === 1);
  for (let i = 0; i < N * N; i++) {
    if (water[i]) h[i] = SEA - 1;
    else if (letter[i]) h[i] = Math.max(SEA, Math.min(h[i]!, SEA + Math.max(0, far[i]! - 1.2) * 0.75));
  }
  return water;
}

/** Points along a line drawn smoothly through the given ones, half a tile apart or less. */
function samples(points: readonly (readonly [number, number])[]): [number, number][] {
  const out: [number, number][] = [];
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]!;
  for (let i = 0; i < points.length - 1; i++) {
    const [p, q, r, s] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const n = Math.ceil(len(r[0] - q[0], r[1] - q[1]) * 2.4);
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const f = (c: 0 | 1) => 0.5 * (2 * q[c] + (r[c] - p[c]) * t + (2 * p[c] - 5 * q[c] + 4 * r[c] - s[c]) * t * t + (3 * q[c] - p[c] - 3 * r[c] + s[c]) * t * t * t);
      out.push([f(0), f(1)]);
    }
  }
  out.push([...at(points.length - 1)] as [number, number]);
  return out;
}

/** Marks level ground in the list of what is already cut to its height. A trail that comes through it has to meet it, like another trail. */
const SITE = 1;
/** Steps that a trail may rise in one tile. Rounded to whole steps, two tiles side by side are never more than one apart. */
const SLOPE = 0.42;

/** Levels the trails into the land, so that every one of them can be walked. Returns each tile's trail plus one, or 0. */
function cutTrails(h: Float32Array, cut: Uint8Array): Uint8Array {
  const trail = new Uint8Array(N * N);
  TRAILS.forEach((t, id) => {
    const line = samples(t.points);
    const n = line.length;
    const tile = (k: number) => Math.round(line[k]![1]) * N + Math.round(line[k]![0]);
    const step = (k: number) => len(line[k]![0] - line[k - 1]![0], line[k]![1] - line[k - 1]![1]) * SLOPE;
    // The highest line below the ground and the lowest above it that are nowhere too steep. Halfway between them there is least to dig.
    const lie = (from: (k: number) => number, sign: 1 | -1) => {
      const v = Float32Array.from({ length: n }, (_, k) => from(k));
      for (let k = 1; k < n; k++) v[k] = sign * Math.min(sign * v[k]!, sign * v[k - 1]! + step(k));
      for (let k = n - 2; k >= 0; k--) v[k] = sign * Math.min(sign * v[k]!, sign * v[k + 1]! + step(k + 1));
      return v;
    };
    const ground = (k: number) => Math.max(SEA, h[tile(k)]!);
    const below = lie(ground, 1);
    const above = lie(ground, -1);
    // Where another trail is already, this one has to meet it.
    const most = lie((k) => (cut[tile(k)] ? h[tile(k)]! : 99), 1);
    const least = lie((k) => (cut[tile(k)] ? h[tile(k)]! : -99), -1);
    const at = below.map((v, k) => Math.max(least[k]!, Math.min(most[k]!, (v + above[k]!) / 2)));
    const near = new Map<number, [number, number]>();
    line.forEach(([x, y], k) => around(x, y, t.width / 2 + 2, (i, d) => void (d < (near.get(i)?.[0] ?? 99) && near.set(i, [d, k]))));
    for (const [i, [d, k]] of near) {
      if (cut[i]) {
        if (!trail[i] && t.surface && d <= t.width / 2) trail[i] = id + 1;
        continue;
      }
      if (d <= t.width / 2) {
        h[i] = at[k]!;
        cut[i] = 1;
        if (t.surface) trail[i] = id + 1;
      } else if (Math.abs(h[i]! - at[k]!) < 2.6 && h[i]! >= SEA) h[i] = at[k]! + (h[i]! - at[k]!) * smooth((d - t.width / 2) / 2);
    }
  });
  return trail;
}

/** How far a site stands above its surroundings, in steps. A body climbs one at a time. */
const SHELF = 2;
/** Half the width of a ramp, and how steep it is, in steps a tile. */
const RAMP = { half: 2, slope: 0.62 };

/** Lifts the sites out of the land around them, with a ramp at each way in. Trails cut ramps of their own. Returns which tiles are not to be changed. */
function raiseSites(h: Float32Array, letter: string[], water: Uint8Array): Uint8Array {
  const done = new Uint8Array(N * N);
  for (const s of SITES) {
    let [sum, n] = [0, 0];
    around(s.x, s.y, s.r, (i) => void ([sum, n] = [sum + h[i]!, n + 1]));
    const level = Math.max(SEA + SHELF + 1, Math.round(sum / n) + 1);
    around(s.x, s.y, s.r + 12, (i, d) => {
      if (!letter[i] || water[i]) return;
      if (d <= s.r) {
        h[i] = level;
        done[i] = SITE;
        return;
      }
      const [dx, dy] = [(i % N) - s.x, Math.floor(i / N) - s.y];
      const onRamp = s.ways.some(([x, y]) => {
        const l = len(x - s.x, y - s.y);
        const [ux, uy] = [(x - s.x) / l, (y - s.y) / l];
        return dx * ux + dy * uy > 0 && Math.abs(dx * uy - dy * ux) <= RAMP.half;
      });
      const fall = (d - s.r) * RAMP.slope;
      if (onRamp) h[i] = Math.max(level - fall, Math.min(level + fall, h[i]!));
      // Lower all around, and back up to the land as it was farther out, by steps that can be walked.
      else h[i] = Math.max(SEA, Math.min(h[i]!, level - SHELF + Math.max(0, d - s.r - 3) * RAMP.slope));
    });
  }
  return done;
}

/** Rounds the heights and decides what each tile is made of. */
function* settle(a: Area, h: Float32Array, letter: string[], water: Uint8Array, trail: Uint8Array): Generator<void, void> {
  for (let i = 0; i < N * N; i++) {
    if (i === (N * N) >> 1) yield;
    const v = (a.height[i] = Math.round(h[i]!));
    const l = letter[i]!;
    const [x, y] = [i % N, Math.floor(i / N)];
    if (trail[i]) {
      // Over water, whatever the trail is made of elsewhere.
      a.ground[i] = water[i] ? G.plank : SURFACE[TRAILS[trail[i]! - 1]!.surface!];
      continue;
    }
    if (v < SEA) {
      a.ground[i] = v < SEA - 1 ? G.deep : G.shallow;
      a.fresh[i] = water[i]!;
      continue;
    }
    const n = fbm(x * 0.14, y * 0.14, SEED + 6);
    a.ground[i] = !l ? G.rock : groundOf(l, LETTERS[l]!, v, n);
  }
  yield;
  // Mud where the land meets fresh water, but not under planks.
  const wet = distances((i) => a.fresh[i] === 1);
  for (let i = 0; i < N * N; i++) if (wet[i]! > 0 && wet[i]! < 1.5 && a.height[i] === SEA && !trail[i]) a.ground[i] = G.mud;
}

function groundOf(l: string, region: Region, v: number, n: number): Ground {
  if (v === SEA && region !== 'fen') return region === 'ridge' ? G.shingle : region === 'coast' && l !== 'g' ? G.sand : l === 'g' || n > 0.5 ? G.shingle : G.sand;
  switch (l) {
    case 's': return v > SEA + 1 ? G.dune : G.sand;
    case 'g': return G.shingle;
    case 'd': return n > 0.56 ? G.sand : G.dune;
    case 'P': return G.forest;
    case 'p': return n > 0.5 ? G.grass : G.forest;
    case 'b': return G.grass;
    case 'f': case 'F': case 'w': return n > 0.62 ? G.mud : G.sedge;
    case 'c': return n > 0.42 ? G.growth : G.pale;
    case 'o': case 'O': return G.pale;
    case 'R': return n > 0.55 ? G.ash : G.rock;
    default: return n > 0.6 ? G.rock : G.ash;
  }
}

/** Sets the landmarks down on level ground. */
function raisePlaces(a: Area): void {
  for (const id of PLACE_IDS) {
    const p = PLACES[id];
    const [w, d] = [p.plan[0]!.length, p.plan.length];
    const [x0, y0] = [p.x - Math.floor(w / 2), p.y - Math.floor(d / 2)];
    const level = Math.max(SEA, a.height[p.y * N + p.x]!);
    const mouths: [number, number][] = [];
    for (let y = -1; y <= d; y++) {
      for (let x = -1; x <= w; x++) {
        const i = (y0 + y) * N + x0 + x;
        const c = p.plan[y]?.[x] ?? '.';
        // Where nothing stands, a step is no trouble.
        if (c !== '.' || Math.abs(a.height[i]! - level) > 1) {
          a.height[i] = level;
          a.fresh[i] = 0;
          if (a.ground[i]! <= G.shallow) a.ground[i] = c === '.' ? G.sand : G.mud;
        }
        if (c === '=') a.ground[i] = G.plank;
        if (c === '*') {
          a.ground[i] = G.cave;
          mouths.push([x0 + x + 0.5, y0 + y + 1]);
        }
        a.solid[i] = c === '#' ? 2 : c === 'o' || c === '*' ? 1 : 0;
      }
    }
    const mean = (c: 0 | 1) => mouths.reduce((s, m) => s + m[c], 0) / mouths.length;
    a.places.push({ id, x: x0 + w / 2, y: y0 + d / 2, half: { x: w / 2, y: d / 2 }, ...(mouths.length && { mouth: { x: mean(0), y: Math.max(...mouths.map((m) => m[1])) } }) });
  }
}

/** Puts what fills the mouth of a cave into it. In the front row, so that it is within reach from outside. */
function shutMouths(a: Area): void {
  for (const p of a.places) {
    const { cave } = PLACES[p.id];
    const kind = cave && cave !== 'open' && MOUTH_NODES[cave];
    if (!kind || !p.mouth) continue;
    const [tx, ty] = [Math.floor(p.mouth.x), p.mouth.y - 1];
    addNode(a, kind, tx, ty, 0.5, 0.5, 0);
    p.shut = ty * a.w + tx;
    a.nodes.at(-1)!.name = p.id;
  }
}

/** Metres from a point to the edge of what stands at a place. */
export function toPlace(p: { x: number; y: number; half: { x: number; y: number } }, x: number, y: number): number {
  return len(Math.max(0, Math.abs(x - p.x) - p.half.x), Math.max(0, Math.abs(y - p.y) - p.half.y));
}

function* plant(a: Area, letter: string[], trail: Uint8Array): Generator<void, void> {
  const roll = (i: number, k: number) => hash2(i % N, Math.floor(i / N), SEED + k);
  const onTrail = distances((i) => trail[i]! > 0);
  const nearWater = distances((i) => a.fresh[i] === 1);
  yield;
  const walkable = reach(a);
  /** Tiles where nothing may stand, and those where nothing may that hides others (1) or that is in the way at all (2). */
  const free = new Uint8Array(N * N);
  const open = new Uint8Array(N * N);
  for (const c of CLEARINGS) around(c.x, c.y, c.r, (i) => (open[i] = 1));
  for (const s of SITES) around(s.x, s.y, s.r, (i) => (open[i] = 1));
  for (const l of Object.values(LANDINGS)) around(l.x, l.y, 5, (i, d) => ((open[i] = 2), void (d < 2 && (free[i] = 1))));
  for (const p of a.places) {
    around(p.x, p.y, Math.max(p.half.x, p.half.y) + 4, (i) => {
      const d = toPlace(p, (i % N) + 0.5, Math.floor(i / N) + 0.5);
      if (d < 2.2) open[i] = 1;
      if (d < 0.9) free[i] = 1;
    });
    if (p.mouth) around(p.mouth.x, p.mouth.y + 2, 4, (i) => (free[i] = 1));
  }
  const solidNear = (i: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const o = a.nodeAt[i + dy * N + dx];
      if (o !== undefined && o >= 0 && NODES[a.nodes[o]!.kind].radius > 0) return true;
    }
    return false;
  };
  /** A tree beside a ledge or the water could close the only way past it. */
  const tight = (i: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const o = i + dy * N + dx;
      if (solidGround(a, o % N, Math.floor(o / N)) || Math.abs(a.height[o]! - a.height[i]!) > 1) return true;
    }
    return false;
  };
  const fits = (i: number, kind: NodeKind) => {
    if (!walkable[i] || free[i] || trail[i] || a.nodeAt[i]! >= 0 || a.ground[i]! <= G.shallow || a.solid[i]) return false;
    return NODES[kind].radius === 0 || open[i] !== 2 && !(open[i] && NODES[kind].blocksSight) && onTrail[i]! > 1.3 && !solidNear(i) && !tight(i);
  };
  const put = (i: number, kind: NodeKind) => fits(i, kind) && addNode(a, kind, i % N, Math.floor(i / N), roll(i, 11), roll(i, 12), roll(i, 13));

  yield;
  // By hand first, then what grows by itself around it.
  GROUPS.forEach((g, id) => {
    const spots: number[] = [];
    around(g.x, g.y, g.r, (i) => spots.push(i));
    spots.sort((p, q) => roll(p, 20 + id) - roll(q, 20 + id) || p - q);
    let next = 0;
    for (const [kind, count] of Object.entries(g.of) as [NodeKind, number][]) {
      for (let left = count; left > 0 && next < spots.length; next++) {
        const i = spots[next]!;
        if (kind === 'reeds' && nearWater[i]! > 2.5) continue;
        if (put(i, kind)) left--;
      }
      // What did not suit one kind may suit the next.
      next = 0;
    }
  });
  yield;
  for (let i = 0; i < N * N; i++) {
    if (i === (N * N) >> 1) yield;
    const l = letter[i]!;
    if (!l) continue;
    const [x, y] = [i % N, Math.floor(i / N)];
    if (l === 'O' && x % ORCHARD.across === 0 && y % ORCHARD.down === 0) {
      if (roll(i, 14) > ORCHARD.gone) put(i, 'paleTree');
      continue;
    }
    if (l === 'O' && (x % ORCHARD.across < 2 || y % ORCHARD.down < 2)) continue;
    let r = roll(i, 10);
    for (const [kind, chance] of Object.entries(GROWTH[l]!) as [NodeKind, number][]) {
      if (r < chance) {
        put(i, kind);
        break;
      }
      r -= chance;
    }
  }
}

/** Tiles that can be walked to from the first landing, before anything grows. */
function reach(a: Area): Uint8Array {
  const seen = new Uint8Array(N * N);
  const todo = [LANDINGS.coast.y * N + LANDINGS.coast.x];
  seen[todo[0]!] = 1;
  while (todo.length) {
    const i = todo.pop()!;
    for (const o of besides(i)) {
      if (seen[o] || solidGround(a, o % N, Math.floor(o / N)) || Math.abs(a.height[o]! - a.height[i]!) > 1) continue;
      seen[o] = 1;
      todo.push(o);
    }
  }
  return seen;
}
