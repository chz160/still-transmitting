import { expect, test, type Page } from '@playwright/test';
import { ANIMAL_KINDS } from '../../src/data/animals.ts';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { TIME } from '../../src/data/light.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import type { Target } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { clear, standAt, tryRaise } from '../helpers/build.ts';
import { captive } from '../helpers/captive.ts';
import { countGl, holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';

/**
 * The ground is drawn after everything solid that stands on it, so that nothing is worked out for the parts of it that trees and walls cover.
 * Nobody would see it if that got lost: the picture is the same either way, and only the phone would have more to do.
 */

test.use(ON_ISLAND);
test.describe.configure({ timeout: 180_000 });

/** One thing as it was handed to WebGL for the picture: what it belongs to, and whether it is see-through. */
interface Drawn { of: string; clear: boolean }
interface Shot { drawn: Drawn[]; differ: number; shaded: number[] }
interface Thing { parent: Thing | null; renderOrder: number; material: { transparent: boolean } }
declare const window: Window & TestWindow & {
  /** Shows a game from one of four sides, with everything in its place and time standing still. */
  pose(state: object, turn: number, target?: string): void;
  shot(): Drawn[];
  /** The same moment with the ground drawn first and last. */
  both(): Shot & { first: Drawn[] };
};

async function open(page: Page, draw = true): Promise<void> {
  await countGl(page, draw);
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate(() => {
    const g = window.__game;
    const { engine } = g;
    const parts = engine as unknown as Record<'terrain' | 'props' | 'landmarks' | 'structures' | 'fittings' | 'traces' | 'marker' | 'ghost', { group: Thing }> & {
      particles: { mesh: Thing }; weather: { mesh: Thing }; player: { group: Thing }; actors: Thing; kept: Map<number, { group: Thing }>; animals: Map<number, { group: Thing }>; swing: { jump(quarters: number): void };
      terrain: { waiting: boolean; floor: Thing; group: Thing & { children: Thing[] } };
    };
    g.play();
    g.pause();
    engine.settings.quality = 3;
    engine.applyQuality();
    let target: Target | null = null;
    const name = (o: Thing): string => {
      if (o === parts.terrain.floor) return 'floor';
      const groups: [string, Thing][] = [
        ...(['terrain', 'props', 'landmarks', 'structures', 'fittings', 'traces', 'marker', 'ghost'] as const).map((k): [string, Thing] => [k, parts[k].group]),
        ['particles', parts.particles.mesh], ['rain', parts.weather.mesh], ['player', parts.player.group],
        ...[...parts.kept.values()].map((v): [string, Thing] => ['kept', v.group]), ...[...parts.animals.values()].map((v): [string, Thing] => ['animal', v.group]),
        ['loose', parts.actors],
      ];
      for (let at: Thing | null = o; at; at = at.parent) for (const [n, group] of groups) if (at === group) return n === 'terrain' ? (o.material.transparent ? 'water' : 'ground') : n;
      return 'unknown';
    };
    window.pose = (state, turn, verb) => {
      (g as unknown as { show(sim: Sim): void }).show(new (g.sim.constructor as new (state: object) => Sim)(state));
      parts.swing.jump(turn);
      const { skip } = window.__gl;
      window.__gl.skip = true;
      // The camera, the light and everybody arrive, and all of the ground.
      do engine.render(1, 10, null);
      while (parts.terrain.waiting);
      const { sim } = g;
      const p = sim.state.player;
      const near = [...sim.area.nodes].filter((n) => n.kind !== 'reeds').sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]!;
      target = verb === 'chop' ? { verb, node: near.tile, kind: near.kind, x: near.x, y: near.y } : verb === 'attack' ? { verb, foe: sim.state.kept[0]!, x: p.x, y: p.y } : null;
      if (verb) {
        engine.onEvents([{ type: 'pickup', x: p.x + 1, y: p.y, item: 'wood', n: 1 }]);
        engine.outline = { look: { kind: 'shelter', x: Math.floor(p.x) + 1, y: Math.floor(p.y) + 1, rot: 1, ok: verb === 'chop' } };
      }
      engine.render(1, 0.05, target);
      window.__gl.skip = skip;
    };
    window.shot = () => {
      const drawn: Drawn[] = [];
      const { renderer } = engine;
      const real = renderer.renderBufferDirect;
      renderer.renderBufferDirect = (...a: Parameters<typeof real>) => {
        // The shadow map is drawn with a camera of its own.
        if (a[0] === engine.camera) drawn.push({ of: name(a[4] as unknown as Thing), clear: a[3].transparent });
        real.apply(renderer, a);
      };
      engine.render(1, 0, target);
      renderer.renderBufferDirect = real;
      return drawn;
    };
    window.both = () => {
      const { terrain } = parts;
      const grab = () => {
        const drawn = window.shot();
        const gl = engine.renderer.getContext();
        const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
        const px = new Uint8Array(w * h * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return { drawn, px };
      };
      const last = grab();
      const solid = terrain.group.children.filter((m) => !m.material.transparent);
      const was = solid.map((m) => m.renderOrder);
      for (const m of solid) m.renderOrder = m === terrain.floor ? -1 : -2;
      const first = grab();
      solid.forEach((m, i) => (m.renderOrder = was[i]!));
      let differ = 0;
      const shaded = [0, 0];
      for (let i = 0; i < last.px.length; i += 4) {
        if ([0, 1, 2].some((k) => last.px[i + k] !== first.px[i + k])) differ++;
        shaded[0]! += first.px[i]! / (last.px.length / 4);
        shaded[1]! += last.px[i]! / (last.px.length / 4);
      }
      return { drawn: last.drawn, first: first.drawn, differ, shaded };
    };
  });
}

/** A new game with the player at a place on the island at a time of day. */
function at(x: number, y: number, time: number): Sim {
  const sim = newGame({ seed: 5, area: 'island' });
  standAt(sim, x, y);
  Object.assign(sim.state, { tick: (time - TIME.start) * 30, visits: null, animals: [], kept: [] });
  Object.assign(sim.state.player, { pack: [{ item: 'torch', n: 1, wear: 300 }], weapon: 'torch' });
  return sim;
}

/** The same with a raid on a small camp, animals, and everything that lies about. */
function busy(x: number, y: number, time: number): Sim {
  const sim = at(x, y, time);
  const { state } = sim;
  clear(sim, x, y, 1.5);
  const round = (i: number, n: number, r: number) => ({ x: x + Math.cos((i / n) * 2 * Math.PI + 0.3) * r, y: y + Math.sin((i / n) * 2 * Math.PI + 0.3) * r });
  for (const [i, kind] of (['campfire', 'wall', 'stoneWall', 'storage', 'standingTorch', 'spikeTrap'] as const).entries()) {
    const to = round(i, 6, 4);
    tryRaise(sim, kind, Math.floor(to.x), Math.floor(to.y));
  }
  for (const s of state.structures) {
    if (s.kind === 'wall') s.hp = 30;
    if (s.burns !== undefined) s.burns = 1e9;
  }
  sim.base.refresh();
  for (const [i, type] of (Object.keys(KEPT) as KeptType[]).entries()) {
    const to = round(i, 4, 1.8);
    Object.assign(spawnKept(sim, type, to.x, to.y), { mode: i ? 'circle' : 'strike', t: 0.3, facing: i });
  }
  ANIMAL_KINDS.forEach((kind, i) => spawnAnimal(sim, kind, round(i + 0.5, 4, 2).x, round(i + 0.5, 4, 2).y));
  const area = state.player.area;
  state.traces = (['print', 'flag', 'lid', 'print', 'flag', 'lid'] as const).map((kind, i) => ({ kind, area, ...round(i, 6, 2.6), facing: i, until: 1e9 }));
  state.drops = (['wood', 'stone', 'fibre'] as const).map((item, i) => ({ id: 9000 + i, area, ...round(i, 3, 1.2), item, n: 1, delay: 0 }));
  Object.assign(state.weather, { now: 'rain', since: state.tick - 900 });
  const from = { x, y: y + 1 };
  state.arrows = [{ id: 9100, area, ...from, prevX: from.x, prevY: from.y, vx: 18, vy: 0, left: 5, damage: 1 }];
  return sim;
}
/** In the cave with a guard, a lost pack and the door, between the lamp and the way out. */
function below(): Sim {
  const sim = captive({ seed: 5 });
  const { wake } = sim.area.cave!;
  standAt(sim, wake!.x + 1, wake!.y);
  Object.assign(sim.state.packs[0]!, { x: wake!.x + 1.8, y: wake!.y + 0.6 });
  sim.state.animals = [];
  Object.assign(sim.state.kept[0]!, { x: wake!.x + 0.2, y: wake!.y + 0.9, mode: 'circle' });
  return sim;
}
const plain = (sim: Sim) => JSON.parse(JSON.stringify(sim.state)) as object;

/** At the wreck, where the sea is in the picture, and under the mast with its lamps. */
const BEACH = [119.5, 172.5] as const;
const MAST = [135.5, 40.5] as const;
const WOOD = [70.5, 112.5] as const;

const isGround = (d: Drawn) => d.of === 'ground' || d.of === 'floor';

test('the ground is drawn after everything solid and before everything see-through', async ({ page }) => {
  await open(page, false);
  const seen = new Set<string>();
  for (const [spot, sim, target] of [[BEACH, busy(...BEACH, 289), 'attack'], [MAST, busy(...MAST, 401), 'chop'], ['the cell', below(), 'attack']] as const) {
    const state = plain(sim);
    for (let turn = 0; turn < 4; turn++) {
      const drawn = await page.evaluate(([state, turn, target]) => {
        window.pose(state, turn, target);
        return window.shot();
      }, [state, turn, target] as [object, number, string]);
      for (const d of drawn) seen.add(`${d.of}${d.clear ? ', see-through' : ''}`);
      const order = drawn.map((d) => (d.clear ? 2 : isGround(d) ? 1 : 0));
      const where = `at ${String(spot)}, side ${turn}: ${drawn.map((d) => d.of).join(' ')}`;
      expect(order, where).toEqual([...order].sort());
      // The earth inside the ground comes after the ground that covers it.
      expect(drawn.filter(isGround).map((d) => d.of).slice(0, -1), where).not.toContain('floor');
      expect(drawn.filter((d) => d.of === 'ground').length, where).toBeGreaterThan(3);
    }
  }
  // All of it was really there.
  expect([...seen]).toEqual(expect.arrayContaining([
    'animal', 'fittings', 'floor', 'ghost, see-through', 'ground', 'kept', 'landmarks', 'landmarks, see-through', 'loose', 'marker, see-through', 'particles', 'player', 'props', 'rain, see-through', 'structures', 'traces',
    'water, see-through',
  ]));
});

test('the picture is the same as with the ground drawn first', async ({ page }) => {
  await open(page);
  for (const [name, sim, turn, target] of [
    ['a raid on the beach at dusk', busy(...BEACH, 289), 2, 'attack'],
    ['a raid under the mast at night', busy(...MAST, 401), 0, 'chop'],
    ['the wood by day', at(...WOOD, 120), 1, undefined],
    ['the cell', below(), 0, 'attack'],
    // The cut-away opens the slope in front of the player, and the earth inside it shows.
    ['behind a cliff', at(133.5, 23.5, 120), 3, undefined],
  ] as const) {
    const s = await page.evaluate(([state, turn, target]) => {
      window.pose(state, turn, target);
      return window.both();
    }, [plain(sim), turn, target] as const);
    console.log(`${name}: ${s.differ} pixels differ`);
    // Otherwise the same thing was drawn twice.
    expect(isGround(s.first[0]!), name).toBe(true);
    expect(isGround(s.drawn[0]!), name).toBe(false);
    // Where two faces are equally far away, whichever is drawn last shows. That is a pixel here and there. More of them would be something solid that does not write its depth, so that the ground is painted over it.
    expect(s.differ, name).toBeLessThan(20);
  }
});

test('far less of the picture is worked out for nothing', async ({ page }) => {
  // Every shader adds one step of brightness instead of a colour, so the picture tells how often each pixel was worked out.
  await page.addInitScript(() => {
    const P = WebGL2RenderingContext.prototype;
    const { enable, disable, blendFunc, clearColor, shaderSource } = P;
    const real = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, ...a: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, o?: object) {
      const gl = real.call(this, kind, kind === 'webgl2' ? { ...o, antialias: false } : o);
      if (gl instanceof WebGL2RenderingContext) {
        enable.call(gl, gl.BLEND);
        blendFunc.call(gl, gl.ONE, gl.ONE);
      }
      return gl;
    } as typeof HTMLCanvasElement.prototype.getContext;
    P.disable = function (what) {
      if (what !== this.BLEND) disable.call(this, what);
    };
    P.blendFunc = P.blendFuncSeparate = P.blendEquation = P.blendEquationSeparate = () => {};
    P.clearColor = function () {
      clearColor.call(this, 0, 0, 0, 0);
    };
    P.shaderSource = function (shader, source) {
      shaderSource.call(this, shader, source.includes('pc_fragColor') ? source.replace(/\}\s*$/, 'pc_fragColor = vec4(1.0 / 255.0);\n}') : source);
    };
  });
  await open(page);
  const shades = (sim: Sim) => page.evaluate((state) => (window.pose(state, 0), window.both().shaded[1]!), plain(sim));
  const wet = at(...WOOD, 120);
  Object.assign(wet.state.weather, { now: 'rain', since: wet.state.tick - 900 });
  const [dry, rain] = [await shades(at(...WOOD, 120)), await shades(wet)];
  console.log(`rain: ${dry.toFixed(3)} times without it, ${rain.toFixed(3)} with it`);
  // Thin streaks, and nothing that lies over the whole picture.
  expect(rain).toBeGreaterThan(dry);
  expect(rain).toBeLessThan(dry + 0.1);
  for (const [name, sim, most] of [['wood', at(...WOOD, 120), 0.8], ['raid', busy(...BEACH, 289), 0.9]] as const) {
    const { shaded: [first, last] } = await page.evaluate((state) => {
      window.pose(state, 0);
      return window.both();
    }, plain(sim));
    console.log(`${name}: each pixel worked out ${first!.toFixed(2)} times with the ground first, ${last!.toFixed(2)} times with it last`);
    // The ground fills the picture, so there is no pixel that is never worked out.
    expect(last, name).toBeGreaterThan(0.99);
    expect(last! / first!, name).toBeLessThan(most);
  }
});
