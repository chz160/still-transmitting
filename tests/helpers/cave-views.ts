import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { CaveId } from '../../src/data/places.ts';
import { G } from '../../src/sim/world/area.ts';
import { SHOWN } from '../../src/render/models/worn.ts';
import { MANY_LOOKS } from './looks.ts';
import { countGl, holdFrames, type TestWindow } from './page.ts';
import { goInto } from './underground.ts';

/** The longest browser tests of all. They stand in three files, so that they do not all end up on one of the machines that share the tests: `--shard` goes by the names of the files and the number of tests, and knows nothing of time. */

declare const window: Window & TestWindow;

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles', number>;

/** Pixels of the coat that have to be in the picture. Nearly everywhere there are about 100. */
const COAT = 16;
const PARTS = 2;

/** Tests that go to every place in these caves and look from all four sides. Each cave in parts, because a slow machine takes its time over that. Where there is water that can be pumped out, all that was under it is a test of its own. */
export function fromEveryPlace(ids: readonly CaveId[]): void {
  for (const id of ids) {
    const halves = Array.from({ length: PARTS }, (_, part) => ({ part, parts: PARTS, dry: false }));
    for (const { part, parts, dry } of id === 'sump' ? [...halves, { part: 0, parts: 1, dry: true }] : halves) {
      test(`from every place in the ${id} and from all four sides the player can be seen, inside the budgets (${dry ? 'where the water was' : `${part + 1} of ${parts}`})`, async ({ page }) => {
        await page.setViewportSize({ width: 458, height: 206 });
        await countGl(page, true);
        await holdFrames(page);
        await goInto(page, id);
        const { views, places, calls, triangles } = await page.evaluate(([id, part, parts, dry, { wall, chill, shallow }, looks, worn]) => {
          const g = window.__game;
          const { sim, engine } = g;
          const { area, state } = sim;
          g.mode = 'held';
          engine.settings.quality = 1;
          engine.applyQuality();
          const gl = engine.renderer.getContext();
          // Whatever is nearer to the camera than this place is cut away around it. In front of everything, it leaves all of it whole.
          const { mat } = engine as unknown as { mat: Parameters<typeof engine.renderer.properties.get>[0] };
          const cut = (engine.renderer.properties.get(mat) as { uniforms: { uCut: { value: { set(...at: number[]): unknown } } } }).uniforms.uCut.value;
          const { set } = cut;
          const p = state.player;
          // All rooms seen, and with the lantern, which shows the most that there can be in the picture. The mask would cover a part of the face.
          state.caves[id]!.rooms = 0xffff;
          if (dry) state.puzzles[id] = { steps: { sumpShut: 0, sumpDry: 0 }, seen: [], idle: 0, day: 0, noted: 0, open: false, by: null };
          const bare = [{ item: 'spear' as const, n: 1 }, { item: 'lantern' as const, n: 1 }];
          const dressed = [...bare, ...worn.filter((item) => item !== 'lantern').map((item) => ({ item, n: 1 }))];
          const out = { views: [] as { at: string; open: number; shut: number }[], places: 0, calls: 0, triangles: 0 };
          const w = 60;
          const pixels = new Uint8Array(w * w * 4);
          const coat = () => {
            engine.render(1, 10, null);
            gl.readPixels((gl.drawingBufferWidth - w) / 2, (gl.drawingBufferHeight - w) / 2, w, w, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            let n = 0;
            for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! > 60 && pixels[i]! > pixels[i + 1]! * 1.5 && pixels[i + 1]! > pixels[i + 2]! * 1.2) n++;
            return n;
          };
          // Every place beside something high, and some in the open. A larger cave gets no more pictures, but other ones: those are spread over all of it.
          const spots: { x: number; y: number }[] = [];
          for (let y = 0; y < area.h; y++) for (let x = 0; x < area.w; x++) {
            const tile = y * area.w + x;
            if (area.ground[tile] === wall || area.solid[tile] || area.nodeAt[tile]! >= 0) continue;
            if (dry ? area.ground[tile] !== chill && area.ground[tile] !== shallow : area.cave!.pit?.has(tile)) continue;
            const beside = [tile - 1, tile + 1, tile - area.w, tile + area.w].some((o) => area.ground[o] === wall || area.solid[o]);
            if (beside ? (x + y) % 2 : (x + y) % 6) continue;
            spots.push({ x, y });
          }
          const each = Math.max(1, spots.length / 170);
          const mine = Array.from({ length: Math.floor(spots.length / each) }, (_, i) => spots[Math.floor(i * each)]!).filter((_, i) => i % parts === part);
          const { become } = engine as unknown as { become(look: object): void };
          for (const { x, y } of mine) {
            // Every third of them wears all that can be worn.
            p.pack = out.places % 3 === 1 ? dressed : bare;
            // Somebody else in every place, so that the check is about all who may come.
            become.call(engine, looks[(out.places + part) % looks.length]!);
            Object.assign(p, { x: x + 0.5, y: y + 0.5, prevX: x + 0.5, prevY: y + 0.5 });
            out.places++;
            for (let turn = 0; turn < 4; turn++) {
              engine.rotate(1);
              for (let i = 0; i < 2; i++) engine.render(1, 10, null);
              const open = coat();
              out.calls = Math.max(out.calls, engine.stats.calls);
              out.triangles = Math.max(out.triangles, engine.stats.triangles);
              cut.set = () => set.call(cut, 0, 0, 1e6, 0);
              const shut = coat();
              cut.set = set;
              out.views.push({ at: `${x},${y} turn ${turn}, survivor ${(out.places - 1 + part) % looks.length}`, open, shut });
            }
          }
          return out;
        }, [id, part, parts, dry, G, MANY_LOOKS, SHOWN] as const);
        const hidden = views.filter((v) => v.open < COAT).map((v) => `${v.at}: ${v.open}`);
        const opened = views.filter((v) => v.shut < v.open * 0.8);
        console.log(`${id}: ${views.length} views from ${places} places, ${calls} draw calls and ${triangles} triangles at most. Walls would cover more than a fifth of the player in ${opened.length} of them, and leave ${Math.min(...views.map((v) => v.shut))} pixels in the worst`);
        expect(views.length).toBeGreaterThan(150);
        expect(hidden).toEqual([]);
        // Few walls hide all of somebody, so the check above would hardly notice it if they were no longer cut away. This does: where they cover a part, it is opened.
        expect(opened.length).toBeGreaterThan(10);
        expect(calls).toBeLessThan(budgets.drawCalls);
        expect(triangles).toBeLessThan(budgets.triangles);
      });
    }
  }
}
