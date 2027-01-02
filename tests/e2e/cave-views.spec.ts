import { expect, test } from '@playwright/test';
import { fromEveryPlace } from '../helpers/cave-views.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { CAVE_IDS, goInto } from '../helpers/underground.ts';

/** Every cave from all four sides: whether the camera shows who is there and what is to be found, and what the pictures cost. The places in the Rootcellar and the Choir are in files of their own (`fromEveryPlace` says why). */

declare const window: Window & TestWindow;
test.use(ON_ISLAND);
test.setTimeout(240_000);

fromEveryPlace(['tidewell', 'sump']);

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
      // No lamp hangs where the water of the Sump has been. Whoever has come that far has had the lantern for a long time. Without any light it is only seen from nearer than this looks from.
      if (id === 'sump') state.player.pack.push({ item: 'lantern', n: 1 });
      // What is in a safe is to be found once that is open, and nobody may see it before. In the Sump that stands where the water has to be gone first.
      state.puzzles[id] = { steps: id === 'sump' ? { sumpShut: 0, sumpDry: 0, sumpShift: 0 } : {}, seen: [], idle: 0, day: 0, noted: 0, open: true, by: null };
      if (cave.heap) state.packs = [{ id: 9001, area: id, ...cave.heap, pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null }];
      engine.render(1, 10, null);
      const { drops } = engine as unknown as { drops: Map<number, { visible: boolean }> };
      // All packs are one mesh, so it is taken away in the game itself.
      const { packs } = state;
      const pack = { set visible(on: boolean) { state.packs = on ? packs : []; } };
      // In a safe it is in a thing with a back. From behind that there is the glint of the safe over it, for as long as there is something to be had from that, so the thing is taken away as a whole.
      const { drops: all } = state;
      const whole = (item: string) => ({ set visible(on: boolean) { state.drops = on ? all : all.filter((d) => d.item !== item); } });
      const safe = (at: { x: number; y: number }) => area.stations.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < 0.1);
      const things = [
        ...cave.gear.map(({ item, x, y }) => ({ name: item as string, x, y, model: safe({ x, y }) ? whole(item) : drops.get(state.drops.find((d) => d.item === item)!.id)! })),
        ...cave.clues.map(({ id, x, y }, i) => ({ name: id as string, x, y, model: engine.fittings.clueAt(i) as unknown as { visible: boolean } })),
        ...(cave.heap ? [{ name: 'the pack', ...cave.heap, model: pack }] : []),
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
            // The glint comes and goes. The picture is taken in the middle of it.
            if (safe({ x, y })) {
              const { group } = (engine as unknown as { glints: { group: { children: { visible: boolean; position: { x: number; z: number } }[] } } }).glints;
              const glints = () => group.children.some((o) => o.visible && Math.hypot(o.position.x - x, o.position.z - y) < 0.8);
              for (let i = 0; i < 48 && glints(); i++) engine.render(1, 0.1, null);
              for (let i = 0; i < 48 && !glints(); i++) engine.render(1, 0.1, null);
              engine.render(1, 0.2, null);
            }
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
