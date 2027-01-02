import { MeshBasicMaterial, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { PLACE_IDS, PLACES, type PlaceId } from '../../src/data/places.ts';
import { COVER_REACH, coveredFromCamera } from '../../src/render/cover.ts';
import { LandmarksView } from '../../src/render/landmarks.ts';
import { LANDMARK_BLOCK, landmarkModel } from '../../src/render/models/landmarks.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { Rng } from '../../src/sim/rng.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { heightAt } from '../../src/sim/world/area.ts';

/** Metres from the ground to the player's eyes, and how far they lean to either side for a look. */
const EYES = 1.6;
const LEANS = [-0.15, 0, 0.15];
/** Places on a body: metres to the side and above the ground. */
const BODY = [0.3, 0.7, 1.1, 1.5, 1.8, 1.95].flatMap((up) => [-0.25, 0, 0.25].map((side) => [side, up] as const));

const sim = newGame({ seed: 5, peaceful: true, area: 'island' });
const { area } = sim;
sim.state.tick = 150 * 30;
// Only the landmarks are in question here.
for (const n of area.nodes) sim.nodeChange(area.id, n.tile).back = 1e9;

const clear = (px: number, py: number, kx: number, ky: number): boolean => {
  Object.assign(sim.state.player, { x: px, y: py });
  return sees(sim, { x: kx, y: ky });
};

/** Which part of somebody can be seen past the blocks that are drawn. */
function visible(id: PlaceId, px: number, py: number, kx: number, ky: number): number {
  const { vox } = landmarkModel(id);
  const place = area.places.find((p) => p.id === id)!;
  const [x0, y0] = [place.x - place.half.x, place.y - place.half.y];
  const d = Math.hypot(kx - px, ky - py);
  const [sx, sy] = [-(ky - py) / d, (kx - px) / d];
  return Math.max(...LEANS.map((lean) => {
    const [ex, ey] = [px + sx * lean, py + sy * lean];
    return BODY.filter(([side, up]) => {
      const [tx, ty] = [kx + sx * side, ky + sy * side];
      for (let i = 1, n = Math.ceil(d / 0.05); i < n; i++) {
        const t = i / n;
        const [x, y, z] = [ex + (tx - ex) * t - x0, EYES + (up - EYES) * t, ey + (ty - ey) * t - y0].map((v) => Math.floor(v / LANDMARK_BLOCK)) as [number, number, number];
        if (x >= 0 && y >= 0 && z >= 0 && x < vox.w && y < vox.h && z < vox.d && vox.get(x, y, z) >= 0) return false;
      }
      return true;
    }).length / BODY.length;
  }));
}

describe('who can be seen past a landmark', () => {
  it.each(PLACE_IDS)('%s hides about whom its model hides', (id) => {
    const { plan } = PLACES[id];
    const place = area.places.find((p) => p.id === id)!;
    const [x0, y0] = [place.x - place.half.x, place.y - place.half.y];
    const level = heightAt(area, Math.floor(place.x), Math.floor(place.y));
    const free = (x: number, y: number) => {
      const t = Math.floor(y) * area.w + Math.floor(x);
      return !area.solid[t] && area.height[t] === level;
    };
    const r = Rng.seeded(7);
    let [n, shown, kept] = [0, 0, 0];
    for (let i = 0; i < 200_000 && n < 1000; i++) {
      const [px, py] = [r.range(x0 - 6, x0 + plan[0]!.length + 6), r.range(y0 - 6, y0 + plan.length + 6)];
      const [turn, d] = [r.range(0, Math.PI * 2), r.range(1, 10)];
      const [kx, ky] = [px + Math.cos(turn) * d, py + Math.sin(turn) * d];
      if (!free(px, py) || !free(kx, ky)) continue;
      // Past or through the landmark, not beside it
      if (!Array.from({ length: 19 }, (_, k) => plan[Math.floor(py + ((ky - py) * (k + 1)) / 20 - y0)]?.[Math.floor(px + ((kx - px) * (k + 1)) / 20 - x0)]).some((c) => c && c !== '.' && c !== '=')) continue;
      n++;
      const part = visible(id, px, py, kx, ky);
      const seen = clear(px, py, kx, ky);
      if (seen && part === 0) shown++;
      if (!seen && part > 1 / 3) kept++;
    }
    console.log(`${id}: of ${n}, ${shown} are shown whom the blocks hide, and ${kept} hidden who could be seen`);
    expect(n).toBe(1000);
    // Better to show somebody too many than to hide an enemy in plain view. The legs of the tower are too thin to hide anybody on purpose.
    expect(shown / n).toBeLessThan(id === 'tower' ? 0.25 : 0.15);
    expect(kept / n).toBeLessThan(0.06);
  });

  it.each([
    ['over the wall of the cabin', 101.5, 128, 106.5, 128, true],
    ['through its door', 106.5, 133, 106.5, 128.5, true],
    ['from inside it, out over the wall', 106.5, 128, 101.5, 128, true],
    ['behind its chimney', 106.5, 123.5, 106.5, 127, false],
    ['on the other side of the wreck', 119.5, 173.5, 119.5, 182, false],
    ['between its two halves', 123.5, 173.5, 123.5, 180.5, true],
    ['between two tents', 58.5, 49.5, 58.5, 56, true],
    ['behind a tent', 55.5, 49.5, 55.5, 55.5, false],
    ['behind the glasshouse', 50, 34.5, 50, 41.5, false],
    ['past the end of it', 45, 34.5, 45, 41.5, true],
    ['under the survey tower', 84, 90.5, 84, 97, true],
    ['behind the gauge house', 164.5, 121.5, 164.5, 126, false],
  ] as const)('%s', (_, px, py, kx, ky, seen) => {
    expect(clear(px, py, kx, ky)).toBe(seen);
    // It works both ways, or a Kept could watch a player who has no chance to know.
    expect(clear(kx, ky, px, py)).toBe(seen);
  });
});

it('landmarks cover somebody behind them from the camera, but not through their openings', () => {
  const view = new LandmarksView(new MeshBasicMaterial());
  const covered = (x: number, y: number, turn: number) => {
    view.update(area, x, y, 40, new PerspectiveCamera(), 0, 0, { clean: [false, false, false], needle: 0, winch: { down: 0, turn: null }, sluice: { fitted: false, turn: 0 }, rests: false });
    return coveredFromCamera(area, [], x, y, heightAt(area, Math.floor(x), Math.floor(y)) / 2, Math.PI / 4 + (turn * Math.PI) / 2, view.tall(x, y, COVER_REACH));
  };
  // The camera looks from the south-east, then from the north-west.
  for (const [what, x, y] of [['gauge house', 162.5, 123], ['stone pipes', 104, 45.5], ['chimney', 105.5, 124.5], ['roots of the giant', 53.5, 119.5]] as const) {
    expect(covered(x, y, 0), what).toBe(true);
    expect(covered(x, y, 2), what).toBe(false);
  }
  expect(covered(120.5, 179, 2), 'wheelhouse of the wreck').toBe(true);
  expect(covered(120.5, 179, 0), 'wheelhouse of the wreck').toBe(false);
  // Inside the cabin, and between the halves of the wreck
  for (const [x, y] of [[106.5, 128], [123.5, 177.5]] as const) for (const turn of [0, 1, 2, 3]) expect(covered(x, y, turn), `${x}, ${y} turn ${turn}`).toBe(false);
});
