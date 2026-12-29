import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { G } from '../../src/sim/world/area.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { MANY_LOOKS } from '../helpers/looks.ts';
import { CAVE_IDS, goInto } from '../helpers/underground.ts';

/** Every cave from all four sides: whether the camera shows who is there and what is to be found, and what the pictures cost. Each in parts, because a slow machine takes its time over that. */

declare const window: Window & TestWindow;
test.use(ON_ISLAND);
test.setTimeout(240_000);

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'drawCalls' | 'triangles', number>;

/** Pixels of the coat that have to be in the picture. Nearly everywhere there are about 100. */
const COAT = 16;
const PARTS = 2;

for (const id of CAVE_IDS) {
  for (let part = 0; part < PARTS; part++) {
    test(`from every place in the ${id} and from all four sides the player can be seen, inside the budgets (${part + 1} of ${PARTS})`, async ({ page }) => {
      await page.setViewportSize({ width: 458, height: 206 });
      await countGl(page, true);
      await holdFrames(page);
      await goInto(page, id);
      const { views, places, calls, triangles } = await page.evaluate(([id, part, parts, wall, looks]) => {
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
        p.pack = [{ item: 'spear', n: 1 }, { item: 'lantern', n: 1 }];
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
          const beside = [tile - 1, tile + 1, tile - area.w, tile + area.w].some((o) => area.ground[o] === wall || area.solid[o]);
          if (beside ? (x + y) % 2 : (x + y) % 6) continue;
          spots.push({ x, y });
        }
        const each = Math.max(1, spots.length / 170);
        const mine = Array.from({ length: Math.floor(spots.length / each) }, (_, i) => spots[Math.floor(i * each)]!).filter((_, i) => i % parts === part);
        const { become } = engine as unknown as { become(look: object): void };
        for (const { x, y } of mine) {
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
      }, [id, part, PARTS, G.wall, MANY_LOOKS] as const);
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

/** Pixels of a thing that have to be in this small picture. The lantern, which is the smallest, has about 100 where nothing covers it. */
const SEEN = 16;

for (const id of CAVE_IDS) {
  test(`all that is to be found in the ${id}, a pack as well, is in the picture from near and far in its room, whichever way the camera looks`, async ({ page }) => {
    await page.setViewportSize({ width: 458, height: 206 });
    await countGl(page, true);
    await holdFrames(page);
    await goInto(page, id);
    const { views, things } = await page.evaluate((id) => {
      const g = window.__game;
      const { sim, engine } = g;
      const { area, state } = sim;
      const cave = area.cave!;
      g.mode = 'held';
      engine.settings.quality = 1;
      engine.applyQuality();
      state.kept = [];
      state.caves[id]!.rooms = 0xffff;
      state.player.pack = [{ item: 'spear', n: 1 }];
      if (cave.heap) state.packs = [{ id: 9001, area: id, ...cave.heap, pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null }];
      engine.render(1, 10, null);
      const { drops } = engine as unknown as { drops: Map<number, { visible: boolean }> };
      const things = [
        ...cave.gear.map(({ item, x, y }) => ({ name: item as string, x, y, model: drops.get(state.drops.find((d) => d.item === item)!.id)! })),
        ...cave.clues.map(({ id, x, y }, i) => ({ name: id as string, x, y, model: engine.fittings.clueAt(i) as unknown as { visible: boolean } })),
        ...(cave.heap ? [{ name: 'the pack', ...cave.heap, model: engine.fittings.modelOf(9001) as unknown as { visible: boolean } }] : []),
      ];
      const gl = engine.renderer.getContext();
      const n = 70;
      const [there, gone] = [new Uint8Array(n * n * 4), new Uint8Array(n * n * 4)];
      const out: { what: string; pixels: number }[] = [];
      for (let turn = 0; turn < 4; turn++) {
        for (const { name, x, y, model } of things) {
          const bits = cave.rooms[Math.floor(y) * area.w + Math.floor(x)]!;
          const [s, c] = [Math.sin(engine.cameraYaw), Math.cos(engine.cameraYaw)];
          const spots = [...area.ground.keys()].map((tile) => ({ tile, x: (tile % area.w) + 0.5, y: Math.floor(tile / area.w) + 0.5 })).filter((at) => {
            const [dx, dy] = [at.x - x, at.y - y];
            const d = Math.hypot(dx, dy);
            if (d < 2.1 || d > 5 || !(cave.rooms[at.tile]! & bits) || area.solid[at.tile] || area.nodeAt[at.tile]! >= 0) return false;
            // Whoever stands between a thing and the camera covers it, and will take a step.
            return dx * s + dy * c < 0 || Math.abs(dx * c - dy * s) > 1;
          }).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
          for (const at of [spots[0]!, spots.at(-1)!]) {
            Object.assign(state.player, { x: at.x, y: at.y, prevX: at.x, prevY: at.y });
            engine.render(1, 10, null);
            const on = engine.onScreen(x, y, 0.3);
            const corner = [Math.round((on.x / window.innerWidth) * gl.drawingBufferWidth - n / 2), Math.round((1 - on.y / window.innerHeight) * gl.drawingBufferHeight - n / 2)] as const;
            const read = (into: Uint8Array) => gl.readPixels(...corner, n, n, gl.RGBA, gl.UNSIGNED_BYTE, into);
            read(there);
            // The same picture without it. Whatever is different is it.
            model.visible = false;
            engine.render(1, 0, null);
            read(gone);
            model.visible = true;
            let pixels = 0;
            for (let i = 0; i < there.length; i += 4) if ([0, 1, 2].reduce((sum, k) => sum + Math.abs(there[i + k]! - gone[i + k]!), 0) > 24) pixels++;
            out.push({ what: `${name} from ${at.x},${at.y}, turn ${turn}`, pixels });
          }
        }
        engine.rotate(1);
      }
      return { views: out, things: things.length };
    }, id);
    console.log(`${id}: ${views.map((v) => v.pixels).join(' ')}`);
    expect(things).toBe({ tidewell: 6, rootcellar: 5, sump: 6, choir: 4 }[id]);
    expect(views).toHaveLength(things * 2 * 4);
    expect(views.filter((v) => v.pixels < SEEN).map((v) => `${v.what}: ${v.pixels}`)).toEqual([]);
  });
}
