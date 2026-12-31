import type { CDPSession, Page } from '@playwright/test';
import type { Mesh, Scene } from 'three';
import { countGl, type TestWindow } from './page.ts';

/** Counts all that a page can pile up: what lies on the graphics chip, and what is left in the browser once the garbage is collected (#41). */

/** On the graphics chip, by the calls that make and delete them. */
const ON_CHIP = ['Buffer', 'Texture', 'Program', 'Shader', 'VertexArray', 'Framebuffer', 'Renderbuffer', 'Query', 'Sampler'] as const;
type OnChip = Record<(typeof ON_CHIP)[number], number>;
interface Shape {
  id: number;
  index: object | null;
  attributes: Record<string, object>;
  /** three.js listens for the end of all that is on the chip. */
  _listeners?: { dispose?: unknown[] };
}
declare const window: Window & TestWindow & { __chip: OnChip; __shapes: WeakRef<Shape>[]; __spare: { upTo: number; meshes: number; frames: Set<unknown> }; __making: { geometry: Shape; mesh: Mesh } | null };

export interface Counts {
  /** As the renderer counts them. */
  geometries: number;
  textures: number;
  programs: number;
  chip: OnChip;
  textureBytes: number;
  nodes: number;
  listeners: number;
  /** Audio nodes that the browser has not let go of. */
  audio: number;
  /** MB that are still held, by scripts and by the browser for them, but for the code itself: that grows for a long time, as the browser makes better versions of what runs often. */
  heap: number;
  /** The same by what it is, as how many and how many bytes. */
  kinds: Map<string, [number, number]>;
}

/** Must run before the game does. Nothing is drawn, but everything for it is made and handed over. */
export async function countAll(page: Page): Promise<Counter> {
  await countGl(page, false);
  await page.addInitScript((kinds) => {
    window.__shapes = [];
    window.__spare = { upTo: -1, meshes: -1, frames: new Set() };
    window.__making = null;
    // three.js gives this mark to every geometry as it is made. Whoever counts must not be the one who keeps them.
    Object.defineProperty(Object.prototype, 'isBufferGeometry', {
      configurable: true,
      set(this: Shape, value) {
        Object.defineProperty(this, 'isBufferGeometry', { value });
        if (window.__spare.upTo < 0) window.__shapes.push(new WeakRef(this));
      },
    });
    const held = Object.fromEntries(kinds.map((k) => [k, 0])) as unknown as typeof window.__chip;
    window.__chip = held;
    const P = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const kind of kinds) {
      const [make, drop] = [P[`create${kind}`]!, P[`delete${kind}`]!];
      // Somebody may delete the same thing twice, or nothing at all.
      const there = new WeakSet();
      P[`create${kind}`] = function (...a) {
        const o = make.apply(this, a) as object | null;
        if (o) {
          there.add(o);
          held[kind]++;
          const now = window.__making;
          if (kind === 'VertexArray' && now && now.geometry.id <= window.__spare.upTo && (!('isInstancedMesh' in now.mesh) || now.mesh.id <= window.__spare.meshes)) window.__spare.frames.add(o);
        }
        return o;
      };
      P[`delete${kind}`] = function (o) {
        if (o && there.delete(o)) held[kind]--;
        window.__spare.frames.delete(o);
        return drop.call(this, o);
      };
    }
  }, ON_CHIP);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const least: Record<string, number> = {};
  return () => count(page, cdp, least);
}
type Counter = () => Promise<Counts>;

/**
 * Has the game make every model that it makes ahead of time. These are kept for good, and each goes to the chip when it is first seen, which in one round is this one and in another
 * that. There is an end to them, so from here on that no longer counts, nor does a mesh that is there for the whole game and is given one after the other, such as the mark around a
 * target. Whatever is made later does count, and so does each new batch (`InstancedMesh`) that is drawn with one of them: three.js keeps something for every one of those.
 */
export async function madeAhead(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { engine } = window.__game as unknown as { engine: { prepared: boolean; prepare(ms: number, hurry: boolean): void; scene: Scene; renderer: { renderBufferDirect(...a: unknown[]): void } } };
    while (!engine.prepared) engine.prepare(1000, true);
    window.__spare.upTo = Math.max(...window.__shapes.map((g) => g.deref()?.id ?? 0));
    // Each new object has the next number.
    window.__spare.meshes = new (engine.scene.constructor as typeof Scene)().id;
    const { renderer } = engine;
    const draw = renderer.renderBufferDirect;
    renderer.renderBufferDirect = (...a) => {
      window.__making = { geometry: a[2] as Shape, mesh: a[4] as Mesh };
      draw.apply(renderer, a);
      window.__making = null;
    };
  });
}

/**
 * Sounds end by the real clock, and there is always a note of the music about. So these are the fewest that there have been in so many looks. If that is more than in any count before, it
 * may still be a long note, so there are more looks: a sound ends, and what has been left behind does not.
 */
const LOOKS = 12;
const MORE_LOOKS = 50;
/** What a sound has as long as it lasts. */
const SOUNDS = ['JSEventListeners', 'AudioHandlers'];

async function count(page: Page, cdp: CDPSession, least: Record<string, number>): Promise<Counts> {
  const seen: Record<string, number>[] = [];
  const of = (name: string) => Math.min(...seen.map((s) => s[name]!));
  for (let i = 0; i < LOOKS || (i < MORE_LOOKS && SOUNDS.some((b) => of(b) > (least[b] ?? Infinity))); i++) {
    if (i) await page.waitForTimeout(400);
    // The first time, some are only marked: what waits for a finaliser goes with the next.
    for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await cdp.send('Performance.getMetrics');
    seen.push(Object.fromEntries(metrics.map((m) => [m.name, m.value])));
  }
  for (const b of SOUNDS) least[b] = Math.min(least[b] ?? Infinity, of(b));
  // What is gone need not be remembered: that would grow as well.
  await page.evaluate(() => void (window.__shapes = window.__shapes.filter((g) => g.deref())));
  const kinds = await held(cdp);
  const heap = [...kinds.values()].reduce((sum, [, bytes]) => sum + bytes, 0) / 2 ** 20;
  const rest = await page.evaluate(([nodes, listeners, audio]) => {
    const { info } = window.__game.engine.renderer;
    const { upTo, frames } = window.__spare;
    const spare = upTo < 0 ? [] : window.__shapes.map((g) => g.deref()).filter((g) => g !== undefined).filter((g) => g._listeners?.dispose?.length);
    const buffers = new Set(spare.flatMap((g) => [...Object.values(g.attributes), ...(g.index ? [g.index] : [])]));
    return {
      geometries: info.memory.geometries - spare.length, textures: info.memory.textures, programs: info.programs!.length,
      chip: { ...window.__chip, Buffer: window.__chip.Buffer - buffers.size, VertexArray: window.__chip.VertexArray - frames.size }, textureBytes: window.__gl.bytes(),
      nodes: nodes!, listeners: listeners!, audio: audio!,
    };
  }, ['Nodes', ...SOUNDS].map(of));
  return { ...rest, heap, kinds };
}

/** Everything that the garbage collector has to leave, by its kind. */
async function held(cdp: CDPSession): Promise<Counts['kinds']> {
  const chunks: string[] = [];
  const take = ({ chunk }: { chunk: string }) => void chunks.push(chunk);
  cdp.on('HeapProfiler.addHeapSnapshotChunk', take);
  await cdp.send('HeapProfiler.takeHeapSnapshot', {});
  cdp.off('HeapProfiler.addHeapSnapshotChunk', take);
  const { snapshot, nodes, strings } = JSON.parse(chunks.join('')) as { snapshot: { meta: { node_fields: string[]; node_types: [string[]] } }; nodes: number[]; strings: string[] };
  const { node_fields: fields, node_types: [types] } = snapshot.meta;
  const [type, name, size] = ['type', 'name', 'self_size'].map((f) => fields.indexOf(f)) as [number, number, number];
  const kinds: Counts['kinds'] = new Map();
  for (let i = 0; i < nodes.length; i += fields.length) {
    const t = types[nodes[i + type]!]!;
    // `system` is what the browser notes about code and about the shapes of things.
    if (t === 'code' || t === 'object shape' || strings[nodes[i + name]!]!.startsWith('system /')) continue;
    const kind = t.includes('string') ? 'text' : `${t} ${strings[nodes[i + name]!]!.slice(0, 80)}`;
    const k = kinds.get(kind) ?? kinds.set(kind, [0, 0]).get(kind)!;
    k[0]++;
    k[1] += nodes[i + size]!;
  }
  return kinds;
}

/** In one line, for the log. */
export const tell = (c: Counts) =>
  `${c.geometries} geometries, ${c.textures} textures (${(c.textureBytes / 2 ** 20).toFixed(1)} MB), ${c.programs} programs, chip ${Object.values(c.chip).join('/')}, ${c.nodes} nodes, ${c.listeners} listeners, ${c.audio} audio nodes, ${c.heap.toFixed(2)} MB`;

/** What has grown from one count to the next, by name. Memory may waver by `heap` MB, and the others by what `wavers` says. If memory grew more, what has grown the most is named. */
export function grown(from: Counts, to: Counts, heap: number, wavers: Record<string, number> = {}): string[] {
  const flat = ({ chip, heap: _, kinds: __, ...c }: Counts) => ({ ...c, ...Object.fromEntries(Object.entries(chip).map(([k, n]) => [`${k} on the chip`, n])) }) as Record<string, number>;
  const [a, b] = [flat(from), flat(to)];
  const out = Object.keys(b).filter((k) => b[k]! > a[k]! + (wavers[k] ?? 0)).map((k) => `${k}: ${a[k]} to ${b[k]}`);
  if (to.heap > from.heap + heap) {
    const more = [...to.kinds].map(([k, [n, bytes]]) => ({ k, n: n - (from.kinds.get(k)?.[0] ?? 0), kb: (bytes - (from.kinds.get(k)?.[1] ?? 0)) / 1024 })).sort((a, b) => b.kb - a.kb).slice(0, 8);
    out.push(`memory: ${from.heap.toFixed(2)} to ${to.heap.toFixed(2)} MB, most of it ${more.map(({ k, n, kb }) => `${n} more of ${k} (${kb.toFixed(0)} KB)`).join(', ')}`);
  }
  return out;
}
