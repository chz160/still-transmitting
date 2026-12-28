import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLACE_IDS, PLACES } from '../../src/data/places.ts';
import { beaconAt } from '../../src/render/landmarks.ts';
import { LANDMARK_BLOCK, landmarkGeometry, landmarkVox, MAST_AT, MAST_LAMPS } from '../../src/render/models/landmarks.ts';
import { GROUND } from '../../src/render/palette.ts';
import { CHUNK, meshChunk } from '../../src/render/terrain.ts';
import { BEACON } from '../../src/data/beacon.ts';
import { REGION_IDS } from '../../src/data/regions.ts';
import { G, SEA } from '../../src/sim/world/area.ts';
import { buildIsland } from '../../src/sim/world/island.ts';
import { getArea } from '../../src/sim/world/world.ts';

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'buildMapMs' | 'buildChunkMs', number>;

/** Blocks along one side of a tile. */
const PER = 1 / LANDMARK_BLOCK;

describe('landmark models', () => {
  it.each(PLACE_IDS)('%s stands where its plan says, so that nobody walks through it or into nothing', (id) => {
    const { plan } = PLACES[id];
    const v = landmarkVox(id);
    expect([v.w, v.d]).toEqual([plan[0]!.length * PER, plan.length * PER]);
    plan.forEach((row, ty) => [...row].forEach((c, tx) => {
      let top = 0;
      let lowest = Infinity;
      // A cable or a sill on the ground is stepped over.
      for (let y = c === '.' || c === '=' ? 1 : 0; y < v.h; y++) {
        for (let k = 0; k < PER * PER; k++) {
          if (v.get(tx * PER + (k % PER), y, ty * PER + Math.floor(k / PER)) < 0) continue;
          top = Math.max(top, (y + 1) * LANDMARK_BLOCK);
          lowest = Math.min(lowest, y * LANDMARK_BLOCK);
        }
      }
      const where = `${id} ${tx}, ${ty} '${c}'`;
      // Hides what is behind it
      if (c === '#') expect(top, where).toBeGreaterThanOrEqual(1.6);
      if (c === 'o') expect(top, where).toBeGreaterThanOrEqual(0.4);
      // Nothing to bump into with the head
      if (c === '.' || c === '=') expect(lowest, where).toBeGreaterThanOrEqual(1.7);
    }));
  });

  it('are light enough to draw several at once', () => {
    for (const id of PLACE_IDS) expect(landmarkGeometry(id).index!.count / 3, id).toBeLessThan(9000);
  });

  it('only the mast is thin and tall. What could hide a fight behind it stays under four metres', () => {
    for (const id of PLACE_IDS) {
      const v = landmarkVox(id);
      // Rows that are more than half full from side to side, seen from any of the four sides
      let bulk = 0;
      for (let y = 0; y < v.h; y++) {
        let n = 0;
        for (let x = 0; x < v.w; x++) for (let z = 0; z < v.d; z++) if (v.get(x, y, z) >= 0) n++;
        if (n > v.w * v.d * 0.25) bulk = (y + 1) * LANDMARK_BLOCK;
      }
      expect(bulk, id).toBeLessThanOrEqual(4);
    }
  });

  it('the mast carries its lamps where it stands, one of them at the top', () => {
    const v = landmarkVox('mast');
    const { plan } = PLACES.mast;
    const [x, z] = [(MAST_AT.x + plan[0]!.length / 2) * PER, (MAST_AT.z + plan.length / 2) * PER];
    let top = 0;
    for (let y = 0; y < v.h; y++) for (let dx = -3; dx < 3; dx++) for (let dz = -3; dz < 3; dz++) if (v.get(Math.floor(x + dx), y, Math.floor(z + dz)) >= 0) top = (y + 1) * LANDMARK_BLOCK;
    expect(top).toBeGreaterThan(8);
    expect(Math.max(...MAST_LAMPS)).toBeGreaterThan(top - 0.6);
  });
});

describe('the beacon', () => {
  it('blinks slowly, with darkness in between, and never flickers', () => {
    const samples = Array.from({ length: 600 }, (_, i) => beaconAt(i / 60));
    expect(Math.max(...samples)).toBeGreaterThan(0.95);
    const starts = samples.filter((v, i) => i && v > 0 && samples[i - 1] === 0).length;
    // WCAG: at most three flashes in any one second
    expect(starts / 10).toBeLessThan(0.5);
    expect(samples.filter((v) => v === 0).length).toBeGreaterThan(300);
    expect(BEACON.every).toBeGreaterThan(BEACON.flash * 2);
  });
});

describe('the ground', () => {
  const a = getArea('island');

  it('has a colour of its own in each region', () => {
    const main = REGION_IDS.map((_, r) => {
      const c = [0, 0, 0];
      let n = 0;
      for (let i = 0; i < a.ground.length; i++) {
        if (a.region[i] !== r || a.height[i]! < SEA) continue;
        const hex = GROUND[a.ground[i]!]!.top[0];
        c[0]! += hex >> 16;
        c[1]! += (hex >> 8) & 255;
        c[2]! += hex & 255;
        n++;
      }
      return c.map((v) => v / n);
    });
    for (let p = 0; p < main.length; p++) for (let q = 0; q < p; q++) {
      const d = Math.hypot(...main[p]!.map((v, k) => v - main[q]![k]!));
      expect(d, `${REGION_IDS[p]} and ${REGION_IDS[q]}`).toBeGreaterThan(28);
    }
  });

  it('is built one piece at a time, and the largest piece is quick to build', () => {
    const n = a.w / CHUNK;
    let worst = { ms: 0, triangles: 0, at: '' };
    let total = 0;
    for (let cy = 0; cy < n; cy++) {
      for (let cx = 0; cx < n; cx++) {
        let ms = Infinity;
        let triangles = 0;
        // The shortest of three, because other programs only ever make it longer. A piece that still seems slow gets more tries: on a busy
        // machine all three can be interrupted, but one that really is slow stays slow.
        for (let go = 0; go < 3 || (ms >= budgets.buildChunkMs && go < 40); go++) {
          const t = performance.now();
          const { ground, water } = meshChunk(a, cx, cy);
          ms = Math.min(ms, performance.now() - t);
          triangles = (ground.index!.count + (water?.index!.count ?? 0)) / 3;
        }
        total += triangles;
        if (ms > worst.ms) worst = { ms, triangles, at: `${cx}, ${cy}` };
      }
    }
    console.log(`island ground: ${total} triangles in ${n * n} pieces; slowest piece ${worst.ms.toFixed(1)} ms with ${worst.triangles} triangles at ${worst.at}`);
    expect(worst.ms).toBeLessThan(budgets.buildChunkMs);
  });

  it('the open sea costs next to nothing', () => {
    const { ground, water } = meshChunk(a, 0, 0);
    expect(a.ground[0]).toBe(G.deep);
    expect((ground.index!.count + water!.index!.count) / 3).toBeLessThan(400);
  });

  it('the map is made quickly when the game starts', () => {
    const times = [0, 1, 2, 3, 4].map(() => {
      const t = performance.now();
      buildIsland();
      return performance.now() - t;
    });
    console.log(`island built in ${times.map((t) => t.toFixed(0)).join(', ')} ms`);
    expect(Math.min(...times)).toBeLessThan(budgets.buildMapMs);
  });
});
