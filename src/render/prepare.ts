import {
  BackSide, BoxGeometry, BufferAttribute, Group, InstancedMesh, Mesh, MeshDepthMaterial, SkinnedMesh, WebGLRenderTarget, type BufferGeometry, type Camera, type DirectionalLight, type Scene, type WebGLProgram,
  type WebGLRenderer,
} from 'three';

/** A block with all that the game's models have, to stand in for one. */
export function block(): BufferGeometry {
  const g = new BoxGeometry(1, 1, 1);
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  g.setAttribute('glow', new BufferAttribute(new Float32Array(n), 1));
  g.deleteAttribute('uv');
  return g;
}

/** One of each thing that can be drawn. */
export interface Looks {
  /** What the picture behind the title shows, so that it does not have to wait for the rest. */
  first: readonly Mesh[];
  later: readonly Mesh[];
}

/** How often to come back for a program that the browser is still busy with, before waiting for it. */
const PATIENCE = 120;

const NOTHING = new Group();
const BLOCK = block();

/**
 * Builds every graphics program before it is needed, a few at a time, because building one can hold up the picture for longer than a frame.
 *
 * Which program draws a thing depends on its material, on whether it is a plain, an instanced or a skinned mesh, on the lights, and on whether there
 * are shadows. So each of the `looks` is built with the game's own lights, once with shadows and once without: the quality drops when frames are late
 * already, which is the worst moment to wait for new ones.
 */
export class Programs {
  /** Those that the first picture needs are there. */
  drawable = false;
  /** All of them are, and drawing with one for the first time costs nothing more than later on. */
  ready = false;
  /** Those that were built after that, which should be none. Only noticed in preview builds. */
  readonly late: string[] = [];
  /** One round for the first picture, and one for all else. The programs of a round are given to the browser together, and then finished one by one. */
  private rounds: ((r: WebGLRenderer) => void)[][] = [];
  private done = new Set<WebGLProgram>();
  private asked = 0;
  private newest = 0;
  /** What three.js draws the shadow map with. It keeps its own to itself, but shares the program with this one. */
  private depth = new MeshDepthMaterial({ side: BackSide });

  constructor(private scene: Scene, private camera: Camera, private sun: DirectionalLight, readonly looks: Looks) {}

  /** From the beginning: at the start, and with every new graphics context, which has lost them all. */
  restart(shadows: boolean): void {
    this.ready = this.drawable = false;
    this.done.clear();
    this.asked = 0;
    const casts = [new Mesh(BLOCK, this.depth), new InstancedMesh(BLOCK, this.depth, 1), new SkinnedMesh(BLOCK, this.depth)];
    const { first, later } = this.looks;
    const links = (looks: readonly Mesh[], shadows: boolean) => looks.map((o) => (r: WebGLRenderer) => this.link(r, o, shadows));
    const depth = casts.map((o) => (r: WebGLRenderer) => this.linkDepth(r, o));
    // Also for what has no light on it: that keeps the program of its first picture, but three.js tells them apart, and the first picture may come with either.
    const other = links([...first, ...later], !shadows);
    // The shadow map comes first because the browser is asked something then, and answers only after it has built all programs that it has been given.
    this.rounds = shadows ? [[...depth, ...links(first, true)], [...links(later, true), ...other]] : [links(first, false), [...depth, ...links(later, false), ...other]];
  }

  /** The browser has all of this round to build, and there is time for something else. */
  get waiting(): boolean {
    return !this.rounds[0]?.length;
  }

  /** Somebody is waiting for all of it, not for a picture. It takes less time in one round. */
  hurry(): void {
    if (this.rounds.length > 1) this.rounds = [this.rounds.flat()];
  }

  /** Hands one more to the browser, or finishes one that the browser has built meanwhile. Returns false if there is nothing to do for now. */
  step(r: WebGLRenderer): boolean {
    if (this.ready) return false;
    const programs = r.info.programs!;
    const round = this.rounds[0]!;
    if (round.length) {
      const n = programs.length;
      // Many looks share one.
      while (programs.length === n && round.length) round.shift()!(r);
      return true;
    }
    for (const p of programs as (WebGLProgram & { isReady(): boolean })[]) {
      if (this.done.has(p)) continue;
      if (!p.isReady() && this.asked++ < PATIENCE) return false;
      // three.js asks for these when it first draws with a program, and that waits until the browser is done with it.
      p.getUniforms();
      p.getAttributes();
      this.done.add(p);
      this.asked = 0;
      return true;
    }
    this.rounds.shift();
    this.drawable = true;
    this.ready = !this.rounds.length;
    this.newest = Math.max(0, ...programs.map((p) => p.id));
    return !this.ready;
  }

  /** All that is left, at once. */
  finish(r: WebGLRenderer): void {
    this.hurry();
    while (!this.ready) {
      this.asked = PATIENCE;
      this.step(r);
    }
  }

  /**
   * Counts the lights and shadows anew. three.js draws the shadow map with the count of the picture before, so after every change of shadows the first
   * picture would otherwise build programs for a count that never comes again. The same goes for a scene that has never been drawn, or not with these lights.
   */
  settle(r: WebGLRenderer, scene = this.scene): void {
    r.compile(NOTHING, this.camera, scene);
  }

  /** Looks for programs that were built in the middle of play. */
  watch(r: WebGLRenderer): void {
    if (!this.ready) return;
    for (const p of r.info.programs!) {
      if (p.id <= this.newest) continue;
      this.newest = p.id;
      this.late.push(p.name);
      console.error(`A graphics program was built in the middle of play: ${p.name}. Whatever was drawn for the first time belongs in Engine.looks, see "Getting ready" in docs/ARCHITECTURE.md. ${p.cacheKey.slice(-160)}`);
    }
  }

  private link(r: WebGLRenderer, o: Mesh, shadows: boolean): void {
    const { enabled } = r.shadowMap;
    const { castShadow } = this.sun;
    const { geometry } = o;
    r.shadowMap.enabled = this.sun.castShadow = shadows;
    // The marks around a target get their model later. The program depends on what a model has.
    if (!geometry.getAttribute('position')) o.geometry = BLOCK;
    r.compile(o, this.camera, this.scene);
    o.geometry = geometry;
    r.shadowMap.enabled = enabled;
    this.sun.castShadow = castShadow;
    if (enabled !== shadows) this.settle(r);
  }

  private linkDepth(r: WebGLRenderer, o: Mesh): void {
    // Colours are written differently into a texture than onto the screen, which goes into the program as well.
    const target = new WebGLRenderTarget(1, 1);
    r.setRenderTarget(target);
    this.link(r, o, true);
    r.setRenderTarget(null);
    target.dispose();
  }
}
