import {
  BoxGeometry, Color, DirectionalLight, Group, HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial, OrthographicCamera, Scene, SkinnedMesh,
  Vector3, WebGLRenderer, type Object3D, type RenderTarget, type Texture, type BufferGeometry
} from 'three';
import { ANIMALS } from '../data/animals.ts';
import { GLIMPSE, STIRS, SWAY } from '../data/cues.ts';
import { tells } from '../data/difficulty.ts';
import { END } from '../data/endScene.ts';
import { BREATH } from '../data/hazards.ts';
import { CAVE_DIM, GUTTER, LIGHTS } from '../data/light.ts';
import { PLACES } from '../data/places.ts';
import { ITEMS } from '../data/items.ts';
import { NODES } from '../data/nodes.ts';
import type { Scene as Tale, Shot } from '../data/scenes.ts';
import { RAIN } from '../data/weather.ts';
import { FIRST_LOOK, type Look } from '../data/survivors.ts';
import type { Target } from '../sim/systems/context.ts';
import { isSilent } from '../sim/systems/after.ts';
import { isOpen, shownRooms } from '../sim/systems/caves.ts';
import { burningTorch, inSight, inTheOpen, lightsAround, ownLight, sightRadius, type Lamp } from '../sim/systems/light.ts';
import { seesPlace } from '../sim/systems/structures.ts';
import { breathAt } from '../sim/systems/hazards.ts';
import { isPeaceful } from '../sim/systems/foes.ts';
import { darkAt, darkness, dayTime } from '../sim/systems/time.ts';
import { comfort, type Comfort } from '../sim/systems/needs.ts';
import { skyOver } from '../sim/systems/weather.ts';
import { levelAt } from '../sim/systems/water.ts';
import type { Sim } from '../sim/sim.ts';
import type { Animal, AreaId, Player, SimEvent } from '../sim/types.ts';
import { angleDiff } from '../sim/move.ts';
import { regionAt } from '../sim/world/area.ts';
import { RegionAir } from './air.ts';
import { AnimalView } from './animals.ts';
import { ActorView, groundY, keptGeometry, KeptView, PlayerView } from './actors.ts';
import { DecoysView } from './decoys.ts';
import { outfitFor, personGeometry, PLAYER_OUTFIT } from './models/people.ts';
import { COVER_REACH, coveredFromCamera } from './cover.ts';
import { ELEVATION, Swing, worldToScreen } from './direction.ts';
import { EarshotView } from './earshot.ts';
import { Particles } from './effects.ts';
import { blankEnvironment, environmentAt, SteadySun, underGround } from './environment.ts';
import { chamberModels, ChamberView } from './chamber.ts';
import { cavernModels, CavernsView, swollen } from './caverns.ts';
import { fittingModels, FittingsView } from './fittings.ts';
import { ROUND, SUPPER } from '../data/puzzles.ts';
import { TICK_RATE } from '../data/tuning.ts';
import { BLOWS } from '../data/warden.ts';
import { gateOpen, inSafe, poweredAt } from '../sim/systems/puzzles.ts';
import { isSeated, supperOn } from '../sim/systems/supper.ts';
import { blowDue, wardenOf } from '../sim/systems/warden.ts';
import { flashes } from './flashes.ts';
import { GhostView, type GhostLook } from './ghost.ts';
import { GlintView } from './glint.ts';
import { LandmarksView } from './landmarks.ts';
import { stationModels, StationsView } from './stations.ts';
import { SumpView } from './sump.ts';
import { blockMaterial, LampMaps, RoomMap, uniforms } from './lighting.ts';
import { TargetMarker, type Outlined } from './marker.ts';
import { animalGeometry } from './models/animals.ts';
import { MAST_AT } from './models/landmarks.ts';
import { outfitOf } from './models/people.ts';
import { ModelQueue } from './models/queue.ts';
import { splinters } from './models/structures.ts';
import { dropGeometry, dropTurn, toolGeometry } from './models/tools.ts';
import { block, Programs, type Looks } from './prepare.ts';
import { PropsView, type View } from './props.ts';
import { AutoQuality, LEVELS } from './quality.ts';
import { endOf, type Ending } from './scenes/ending.ts';
import { seaward, Stage, type Anchor } from './scenes/stage.ts';
import { numberAt } from './scenes/track.ts';
import { StrokesView } from './supper.ts';
import { TracesView } from './traces.ts';
import { StructuresView } from './structures.ts';
import { TerrainView, WATER_Y, type Box } from './terrain.ts';
import { WardenView } from './warden.ts';
import { WeatherView } from './weather.ts';
import { isSunk, lieY } from './sunk.ts';

/** Height of the view in metres. Small enough that a figure is about a thumb tall on a phone. */
const VIEW_HEIGHT = 10.5;
const DISTANCE = 60;
/** How far shadows reach to each side of the player, in metres. */
const SHADOWS = 15;
/** From how far away, in metres, what others do can still be felt in the picture, and how near it is felt in full. */
const JOLT = 8;
const JOLT_FULL = 3;
/** Animals farther from the player than this have no figure. They are well outside the picture there, in every direction. */
const STAGE = 22;

/** In a scene the root draws breath at this part of its pace, and goes no further than this part of the way to blowing. */
const DRAWS = 0.5;
const DRAWN = 0.95;
const ALL_ROOMS = 0xffff;

/** Another place that the picture is about (`Shot.there`), on the map. */
interface Elsewhere {
  x: number;
  z: number;
  sees: number;
  much: number;
}
function elsewhere(shot: { shot: Shot; t: number } | null, p: { x: number; y: number }): Elsewhere | null {
  const there = shot?.shot.there;
  return there ? { x: p.x + there.at[0], z: p.y + there.at[1], sees: numberAt(there.sees, shot.t), much: numberAt(there.much ?? 1, shot.t) } : null;
}

const onStage = (an: Animal, p: Player) => an.area === p.area && Math.hypot(an.x - p.x, an.y - p.y) <= STAGE;

/** Where something is, seen from the player and as the picture is turned: to the right and up, and how far off. In metres. */
export interface Bearing { right: number; up: number; dist: number }

export interface EngineSettings {
  /** 'auto' or a fixed index into LEVELS. */
  quality: 'auto' | number;
  /** 1, or 0 for those who want the picture to keep still. */
  shake: number;
}

export interface FrameStats {
  /** Pictures drawn per second. */
  fps: number;
  /** How often per second the screen asked for one. */
  asked: number;
  capped: boolean;
  /** Time spent on simulation, scene updates and draw calls, in ms. */
  work: number;
  /** Average time between frames, in ms. */
  frame: number;
  /** Longest recent time between frames, in ms. */
  worst: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  /** Canvas with its antialiasing, shadow map and data textures. */
  textureBytes: number;
  quality: string;
}

/** Every texture and target the game makes has four bytes per value: RGBA8 colour, 24-bit depth (padded), or RGBA32F with four values. */
const VALUE_BYTES = 4;
const dataBytes = (t: Texture) => {
  const { width, height, data } = t.image as { width: number; height: number; data?: ArrayBufferView | null };
  return data ? data.byteLength : width * height * VALUE_BYTES;
};
const targetBytes = (t: RenderTarget) => {
  const one = t.width * t.height * VALUE_BYTES;
  // With antialiasing, colour and depth are stored once per sample, and the colour once more when resolved.
  return t.textures.length * one * (t.samples ? t.samples + 1 : 1) + (t.depthBuffer ? one * (t.samples || 1) : 0);
};

/** Seconds between two flakes from the same spores, and from how far away they are drawn. */
const SMOKE = { every: 0.16, within: 16 };
/** How wet somebody has to be to drip, and the seconds between two drops, or two wisps of steam beside a fire. */
const DRIPS = { from: 0.4, every: 0.11, steams: 0.16 };
const WATER = [0xcfe6f5, 0xa9cbe2, 0xe6f3fb];
const STEAM = [0xe3e9ea, 0xcdd6d8];
const DROP = { n: 1, speed: 0.15, up: 0.1, gravity: 9, life: 0.45, size: 0.075, colors: WATER };
const WISP = { n: 1, speed: 0.12, up: 0.55, gravity: -0.2, life: 1.1, size: 0.13, drag: 0.3, colors: STEAM };
/** Somewhere on their clothes, in metres from the middle. */
const aside = () => (Math.random() - 0.5) * 0.45;
const SPORE_COLORS = [0xffd27a, 0xffe7b0, 0xd9a53a];

/** Somebody who lies with their head or their feet right toward the camera looks as if they stood there. They are turned until they lie across the picture. */
export function acrossFrom(turn: number, camera: number): number {
  const off = angleDiff(turn, camera);
  return camera + Math.sign(off || 1) * Math.max(ACROSS.least, Math.min(ACROSS.most, Math.abs(off)));
}
const ACROSS = { least: 1.2, most: 1.9 };

/** What takes the longest of all that an engine consists of. Whoever makes these before it leaves the page free in between. */
export interface Parts {
  /** Throws what the browser said if it refused. */
  renderer: () => WebGLRenderer;
  /** What the player looks like at first. It belongs to the engine from then on. */
  body: BufferGeometry;
}
/** Throws if the browser refuses a context. */
export const makeRenderer = (canvas: HTMLCanvasElement) => new WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
export const makeBody = () => personGeometry(PLAYER_OUTFIT);

export class Engine {
  /** Missing only while `lost` is true because the browser has refused a picture from the start. */
  renderer!: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 140);
  readonly quality = new AutoQuality();
  readonly settings: EngineSettings;
  readonly stats: FrameStats = { fps: 0, asked: 0, capped: true, work: 0, frame: 0, worst: 0, calls: 0, triangles: 0, geometries: 0, textures: 0, textureBytes: 0, quality: '' };
  readonly env = blankEnvironment();
  /** The browser has taken the graphics context away or never gave one. Nothing is drawn until it comes back or `renew` gets a new one. */
  lost = false;
  /** The screen does not show the present scene, size or quality yet. While the game is paused, it draws only when this is set. */
  stale = true;
  onLost: () => void = () => {};
  /** There is a picture again. */
  onBack: () => void = () => {};
  /** The browser has let the game draw at some time, so whatever is lost may come back by itself. */
  had = false;
  /** There is a picture. After a loss there is none until the next one is drawn. */
  drawn = false;
  private returning = false;
  /** The next picture shows more than a quiet coast, so it waits for all programs and not only for those of the title. */
  private busy = false;
  /** The world is ready for the first picture, but its programs are not. */
  private laid = false;
  /** A felled tree has just hit the ground in the picture, so its thud can come at the same moment. */
  onTreeDown: (x: number, y: number) => void = () => {};
  private samples = 0;
  private swing = new Swing();
  private yaw = this.swing.yaw;
  private focus = new Vector3();
  private shake = 0;
  private bump = { x: 0, y: 0 };
  private sim: Sim | null = null;
  private terrain = new TerrainView();
  private mat = blockMaterial();
  private plain = blockMaterial('none');
  private figures = blockMaterial('figure');
  private props = new PropsView(this.mat);
  readonly landmarks = new LandmarksView(this.mat);
  readonly structures = new StructuresView(this.mat);
  readonly fittings = new FittingsView(this.mat);
  readonly stations = new StationsView(this.mat);
  readonly caverns = new CavernsView(this.mat);
  readonly chamber = new ChamberView(this.mat, this.plain);
  readonly sump = new SumpView(this.mat, this.plain);
  readonly traces = new TracesView(this.plain);
  private particles = new Particles(this.plain);
  private player: PlayerView;
  /** Whose body that is. */
  private look = JSON.stringify(FIRST_LOOK);
  private kept = new Map<number, KeptView>();
  private animals = new Map<number, AnimalView>();
  private drops = new Map<number, Mesh>();
  private arrows = new Map<number, Mesh>();
  private decoys = new DecoysView(this.mat);
  private glints = new GlintView();
  private actors = new Group();
  private marker = new TargetMarker();
  private ghost = new GhostView();
  private earshot = new EarshotView();
  readonly strokes = new StrokesView();
  /** How far the player is heard, in metres, and how much of the ring that shows it is there. */
  loud = { radius: 0, share: 0 };
  /** What is about to be placed, or the piece with this id that is about to be taken down. */
  outline: { look: GhostLook; id?: number; like?: number } | null = null;
  private sun = new DirectionalLight(0xffffff, 2);
  private hemi = new HemisphereLight(0xffffff, 0x888888, 1.5);
  private dirty = true;
  /** The canvas has yet to take on the window's size and the quality level. */
  private unfit = true;
  private refillAt = 0;
  private time = 0;
  private dripping = 0;
  private stirring = 0;
  private comfort: Comfort = { byFire: false, chilled: false };
  private smoking: { area: string; at: { x: number; y: number; wide: number }[]; wait: number } = { area: '', at: [], wait: 0 };
  /** Reused every frame, so that drawing leaves nothing for the garbage collector. */
  private view: View = { x: 0, y: 0, z: 0, yaw: 0, halfW: 1, halfH: 1, leanX: 0, leanZ: 0 };
  private middle = new Vector3();
  private lamps: Lamp[] = [];
  private maps = new LampMaps();
  private rooms = new RoomMap();
  private steady = new SteadySun();
  private air = new RegionAir();
  private weather = new WeatherView();
  /** The player's own light as drawn. It follows the real one within a moment, so that lighting a torch opens up the dark instead of blinking. */
  private own = { radius: 0, color: new Color() };
  private seen = new Set<number>();
  /** Plays the shots of a scene, with what is in this engine. */
  readonly stage: Stage;
  private shot: { shot: Shot; t: number; clock: number } | null = null;
  readonly programs: Programs;
  readonly models = new ModelQueue();
  private land = (x: number, y: number, z: number, dx: number, dz: number) => {
    for (let i = 1; i < 4; i++) this.particles.burst(x + dx * i, y + 0.2, z + dz * i, { n: 9, speed: 1.6, up: 1.4, gravity: 5, life: 0.8, colors: [0x376746, 0x5d8740, 0xa79c7e] });
    this.nudge(dx * 0.4, dz * 0.4, 0.3);
    this.onTreeDown(x + dx * 2, z + dz * 2);
  };

  /** `quality` as it will be in the first picture, because its programs depend on that. */
  constructor(private canvas: HTMLCanvasElement, quality: EngineSettings['quality'], { renderer, body }: Parts) {
    this.player = new PlayerView(this.plain, PLAYER_OUTFIT, body);
    this.settings = { quality, shake: 1 };
    this.scene.add(
      this.terrain.group, this.props.group, this.landmarks.group, this.structures.group, this.fittings.group, this.stations.group, this.caverns.group, this.chamber.group, this.sump.group, this.traces.group, this.actors, this.decoys.group, this.marker.group, this.ghost.group, this.glints.group, this.earshot.mesh, this.strokes.group,
    );
    this.lend(this.scene);
    this.actors.add(this.player.group);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.03;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -SHADOWS;
    cam.right = cam.top = SHADOWS;
    cam.near = 1;
    cam.far = 70;
    this.stage = new Stage({ blocks: this.plain, ...this.terrain.paints, bits: this.particles, lantern: () => this.landmarks.lantern() });
    this.programs = new Programs(this.scene, this.camera, this.sun, this.looks());
    try {
      this.renderer = this.open(canvas, renderer());
      // It may have been lost again before anybody here was listening.
      if (this.renderer.getContext().isContextLost()) throw new Error('the graphics context is gone already');
      this.readSamples();
    } catch (e) {
      // Shown to the player as a missing picture, so a mistake in the code would otherwise go unnoticed.
      console.error(e);
      this.lost = true;
    }
    if (this.lost) return;
    this.had = true;
    this.fit();
    this.programs.restart(this.level.shadow > 0);
  }

  /**
   * One of each thing that can be drawn, for building its graphics program ahead of time. What is in the scene from the start is in here by itself, hidden
   * or not. Whatever is only added to the scene later needs an example here.
   */
  private looks(): Looks {
    const all: Mesh[] = [];
    const seen = new Set<Object3D>();
    this.scene.traverse((o) => o instanceof Mesh && all.push(o));
    // Nothing flies about yet.
    this.scene.traverseVisible((o) => !(o instanceof InstancedMesh && !o.count) && seen.add(o));
    const b = block();
    const first = [
      ...all.filter((o) => seen.has(o)),
      ...this.terrain.looks,
      // Trees and all that is built.
      new InstancedMesh(b, this.mat, 1),
      // Landmarks, loose things and falling trees, and what is in the player's hand.
      new Mesh(b, this.mat), new Mesh(b, this.plain),
    ];
    // What lies on the ground, the Kept and the animals. One that lights up has a material of its own but the same program.
    const later = [...all.filter((o) => !seen.has(o)), new InstancedMesh(b, this.plain, 1), new SkinnedMesh(b, this.figures), new Mesh(arrowShape, arrowMaterial), this.caverns.look, this.glints.look];
    return { first, later };
  }

  /** Whether nothing more has to be built to draw anything in the game. */
  get ready(): boolean {
    return !this.lost && this.programs.ready;
  }

  /** The browser is building programs by itself, so this is the time for other work. */
  get waiting(): boolean {
    return this.lost || this.programs.waiting;
  }

  /** Whether all that the next picture shows is made, so that it takes no longer than any other. */
  get stocked(): boolean {
    return !this.models.short;
  }

  /** Whether the models are made as well. */
  get prepared(): boolean {
    return this.ready && this.models.done;
  }

  /** Gets on with what will be needed later, for about so many ms, but by one step at least. With `hurry` somebody waits for all of it. */
  prepare(ms: number, hurry = false): void {
    if (this.lost) return;
    if (hurry) this.programs.hurry();
    const end = performance.now() + ms;
    const { waiting } = this.programs;
    // Models are made while the browser is busy with the programs, and those of the next picture before it is asked for any of these.
    do {
      if (this.models.short && (this.programs.waiting || this.programs.drawable)) {
        this.models.step();
        // Whatever the browser is given now, the first picture would have to wait for.
        if (!this.models.short && this.programs.drawable && !this.drawn) return;
      } else if (!this.programs.step(this.renderer) && !this.models.step()) return;
      // The browser has them all now. To ask for the first one at once would be to wait for it.
      if (waiting !== this.programs.waiting) return;
    } while (performance.now() < end);
  }

  /** Builds all programs that are still missing and what the next picture shows, however long it takes. */
  finish(): void {
    if (this.lost) return;
    this.programs.finish(this.renderer);
    while (this.models.short) this.models.step();
  }

  private open(canvas: HTMLCanvasElement, renderer: WebGLRenderer): WebGLRenderer {
    renderer.info.autoReset = false;
    // three.js asks for the context back and rebuilds its own objects on these events. Its listeners were added first, so it is ready again
    // when ours run. A canvas that has been replaced no longer matters.
    canvas.addEventListener('webglcontextlost', () => {
      if (this.renderer !== renderer) return;
      this.lost = true;
      // Browsers show a white page with a broken-image mark in its place, which is a flashbang in a dark game.
      canvas.style.visibility = 'hidden';
      this.onLost();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (this.renderer === renderer) this.found();
    });
    return renderer;
  }

  private found(): void {
    this.lost = this.drawn = false;
    this.canvas.style.visibility = '';
    // All programs are built with the lights of the game's own picture. A scene takes them again with its next one.
    this.lend(this.scene);
    this.readSamples();
    this.applyQuality();
    this.programs.restart(this.level.shadow > 0);
    // Anything may be in this picture, not only what is behind the title.
    this.programs.hurry();
    this.returning = true;
    this.laid = false;
  }

  /**
   * Browsers can keep a lost context for good and still allow a new one, at once or minutes later. This puts a fresh canvas in place of the
   * dead one and draws the same world on it. Returns false if the browser refuses.
   */
  renew(): boolean {
    if (!this.lost) return true;
    const canvas = this.canvas.cloneNode() as HTMLCanvasElement;
    let next: WebGLRenderer;
    try {
      next = this.open(canvas, makeRenderer(canvas));
    } catch {
      return false;
    }
    if (next.getContext().isContextLost()) {
      next.dispose();
      return false;
    }
    // The only target the game holds on to. Everything else is uploaded again when the new renderer first meets it.
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    if (this.renderer) this.renderer.dispose();
    this.canvas.replaceWith(canvas);
    this.canvas = canvas;
    this.renderer = next;
    this.found();
    return true;
  }

  /** How many samples the browser really gave the canvas. Zero without antialiasing. */
  private readSamples(): void {
    const gl = this.renderer.getContext();
    this.samples = gl.getParameter(gl.SAMPLES) as number;
  }

  /** Current direction from the player to the camera, for turning stick movement into map movement. */
  get cameraYaw(): number {
    return this.swing.target;
  }

  rotate(by: 1 | -1): void {
    this.swing.turn(by);
  }

  setSim(sim: Sim): void {
    // The first one is what stands behind the title, which should have its picture early.
    const known = this.sim !== null;
    this.sim = sim;
    for (const list of [this.kept, this.animals]) {
      for (const v of list.values()) v.dispose();
      list.clear();
    }
    for (const list of [this.drops, this.arrows]) {
      for (const m of list.values()) m.removeFromParent();
      list.clear();
    }
    this.decoys.reset();
    this.strokes.reset();
    this.chamber.reset();
    this.sump.reset();
    this.terrain.clear();
    this.structures.reset();
    this.particles.clear();
    this.stage.forget();
    this.stage.drop();
    this.ending?.plot?.rest();
    this.ending = null;
    this.bump.x = this.bump.y = this.shake = 0;
    this.own.radius = 0;
    this.rooms.reset();
    this.steady.reset();
    this.air.reset();
    this.weather.reset();
    this.player.forget();
    this.dirty = this.stale = true;
    const p = sim.state.player;
    this.focus.set(p.x, groundY(sim.area, p.x, p.y), p.y);
    this.become(p.look);
    this.models.first(this.wanted(sim));
    // To build one in the middle of that picture would hold up the page.
    this.busy = known && !this.programs.ready && this.crowded(sim);
    if (this.busy) this.programs.hurry();
  }

  /** Whether there is something about that has a program of its own (`looks`, those for later). */
  private crowded(sim: Sim): boolean {
    const { area, state: { player: p, kept, animals, drops, arrows, traces, decoys } } = sim;
    const here = (o: { area: AreaId }) => o.area === area.id;
    return Boolean(area.cave) || skyOver(sim) === 'rain' || animals.some((an) => onStage(an, p)) || [kept, arrows, traces, decoys, drops.filter((d) => ITEMS[d.item].required)].some((list) => list.some(here));
  }

  /**
   * All that the next picture of a game has to make, one after the other. Each part of the scene says what it will ask for. What is left out here is made
   * by whoever needs it, in the middle of that picture.
   */
  private wanted(sim: Sim): (() => void)[] {
    const { area, state: { player: p, kept, animals, drops } } = sim;
    const { view } = this.level;
    return [
      ...this.terrain.pieces(area, p.x, p.y, view, this.ahead),
      ...this.props.models(sim, area, p.x, p.y, view, this.ahead),
      ...this.landmarks.models(area, p.x, p.y, view),
      ...this.structures.models(sim),
      ...cavernModels(area),
      ...fittingModels(area),
      ...stationModels(area),
      ...chamberModels(area),
      ...this.traces.models(sim),
      ...kept.filter((k) => k.area === p.area).map((k) => () => void keptGeometry(outfitOf(k.type, k.id))),
      ...animals.filter((an) => onStage(an, p)).map((an) => () => void animalGeometry(an.kind, an.id)),
      ...drops.filter((d) => d.area === area.id).map((d) => () => void dropGeometry(d.item)),
      () => p.weapon && void toolGeometry(p.weapon),
      () => this.player.wear(p, sim.masked),
    ];
  }

  /** Another survivor has another body. */
  private become(look: Look): void {
    const now = JSON.stringify(look);
    if (now === this.look) return;
    this.look = now;
    this.player.dispose();
    this.player = new PlayerView(this.plain, outfitFor(look));
    this.actors.add(this.player.group);
  }

  /** The level in force, whether chosen or automatic. */
  get level() {
    return LEVELS[this.settings.quality === 'auto' ? this.quality.level : this.settings.quality]!;
  }

  /** Call after a change of quality. Takes effect with the next picture. */
  applyQuality(): void {
    this.unfit = this.stale = true;
  }

  /** Call after a change of the window's size. Takes effect with the next picture. */
  resize(): void {
    this.unfit = this.stale = true;
  }

  /** Changing a canvas's size wipes it, so this happens only right before drawing. Otherwise the player would see a black frame. */
  private fit(): void {
    this.unfit = false;
    const q = this.level;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixels));
    this.renderer.shadowMap.enabled = q.shadow > 0;
    this.sun.castShadow = q.shadow > 0;
    // Freed at once, also when shadows go off, so that a lower level really needs less memory.
    if (this.sun.shadow.map && this.sun.shadow.map.width !== q.shadow) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
    if (q.shadow) this.sun.shadow.mapSize.set(q.shadow, q.shadow);
    this.programs.settle(this.renderer, this.sun.parent as Scene);
    this.props.density = q.decor;
    this.particles.amount = this.weather.amount = q.particles;
    this.dirty = true;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setSize(w, h, false);
    // Very wide phones see more to the sides; a narrow window zooms out a little instead of cropping.
    const vh = Math.max(VIEW_HEIGHT, 15 / (w / h));
    const vw = (vh * w) / h;
    Object.assign(this.camera, { left: -vw / 2, right: vw / 2, top: vh / 2, bottom: -vh / 2 });
    this.camera.updateProjectionMatrix();
  }

  /** Reacts to what happened in one simulation tick. */
  onEvents(events: readonly SimEvent[]): void {
    const a = this.sim!.area;
    const y = (x: number, z: number) => groundY(a, x, z);
    for (const e of events) {
      if (GLIMPSE.at.includes(e.type) && 'id' in e && tells(this.sim!.state.difficulty, 'glimpse')) this.glimpse(e.id);
      this.chamber.onEvent(e, this.sim!);
      this.stations.onEvent(e);
      this.sump.onEvent(e);
      this.strokes.onEvent(e);
      switch (e.type) {
        case 'rummage':
          this.props.shake(e.node, e.dx, e.dy);
          break;
        case 'nodeHit': {
          this.props.shake(e.node, e.dx, e.dy);
          const rock = ['mine', 'break'].includes(NODES[e.kind].harvest);
          if (NODES[e.kind].barrier === 'growth') {
            this.particles.burst(e.x - e.dx * 0.5, y(e.x, e.y) + 0.8, e.y - e.dy * 0.5, { n: 12, speed: 2, up: 2.8, dx: -e.dx * 0.8, dz: -e.dy * 0.8, spread: 0.7, size: 0.1, colors: GROWTH });
            this.nudge(e.dx, e.dy, 0.07);
            break;
          }
          this.particles.burst(e.x - e.dx * 0.4, y(e.x, e.y) + 0.8, e.y - e.dy * 0.4, {
            n: 9, speed: 2.4, up: 3, dx: -e.dx * 0.8, dz: -e.dy * 0.8, spread: 0.6, size: rock ? 0.1 : 0.09, colors: rock ? [0x9b9d95, 0xb7b9b0, 0x6f726c] : [0xd6b27c, 0xb98f5a, 0x5b4433],
          });
          if (!rock) this.particles.burst(e.x, y(e.x, e.y) + 2.6, e.y, { n: 4, speed: 0.8, up: 0.2, gravity: 2.5, life: 1.3, drag: 1, size: 0.09, colors: [0x376746, 0x5d8740] });
          this.nudge(e.dx, e.dy, e.weak ? 0.07 : 0.1);
          break;
        }
        case 'nodeGone':
          if (NODES[e.kind].harvest === 'chop') this.props.fell(e.node, e.dx, e.dy);
          else if (NODES[e.kind].barrier) this.particles.burst(e.x, y(e.x, e.y) + 0.6, e.y, { n: 34, speed: 2.4, up: 3, size: 0.13, life: 0.8, colors: NODES[e.kind].barrier === 'growth' ? GROWTH : [0x9b9d95, 0x7b7d76, 0xb7b9b0] });
          else this.particles.burst(e.x, y(e.x, e.y) + 0.3, e.y, { n: e.kind === 'boulder' ? 22 : 8, speed: 1.8, up: 2.6, colors: e.kind === 'boulder' || e.kind === 'stones' ? [0x9b9d95, 0x7b7d76] : e.kind === 'crate' || e.kind === 'driftwood' || e.kind === 'cellDoor' ? [0xa98050, 0x7d5d37, 0xb5a68c] : [0x5d8740, 0x7aa04c, 0xb5a68c] });
          if (NODES[e.kind].harvest !== 'chop') this.nudge(e.dx, e.dy, e.kind === 'boulder' ? 0.14 : 0.05);
          this.dirty = true;
          break;
        case 'crack':
          this.particles.burst(e.x, y(e.x, e.y) + 0.1, e.y, { n: 7, speed: 1.3, up: 2.2, gravity: 9, life: 0.45, size: 0.08, colors: [0xd0b88c, 0x9c8056, 0x7a5c3c] });
          break;
        // Salt and droppings that come off the glass.
        case 'rubs':
          this.particles.burst(e.x, y(e.x, e.y) + 0.9, e.y + 0.25, { n: 6, speed: 0.9, up: 0.7, size: 0.07, life: 0.7, gravity: 5, colors: [0xd9d3c0, 0xb9b09a, 0xf0ece0] });
          break;
        // Dust of five years, shaken out of the box. The bang is heard, seen here, and felt only by whoever wants that.
        case 'lever':
          this.particles.burst(e.x, y(e.x, e.y) + 1, e.y, { n: e.holds ? 16 : 7, speed: 1.1, up: 0.9, size: 0.08, life: 0.9, gravity: 1.6, drag: 1.2, colors: [0x8d948e, 0x6d746f, 0xa9aea6] });
          // Something in it has burnt: that hangs over the box for a while, and it can be smelt, as they say.
          if (e.burns) {
            this.particles.burst(e.x, y(e.x, e.y) + 0.95, e.y + 0.2, { n: 26, speed: 0.7, up: 1.5, gravity: -0.35, life: 2.6, size: 0.17, drag: 0.5, colors: SOOT });
            this.particles.burst(e.x, y(e.x, e.y) + 0.8, e.y + 0.25, { n: 10, speed: 2.1, up: 2, gravity: 7, life: 0.5, size: 0.06, colors: EMBERS });
          }
          this.nudge(0, 0.5, e.burns ? 0.2 : e.holds ? 0.1 : 0.05);
          break;
        // That of the Rootcellar is somebody who walks away.
        case 'gate':
          if (e.puzzle !== 'rootcellar' && !e.before) this.particles.burst(e.x, y(e.x, e.y) + 0.8, e.y, { n: 8, speed: 1, up: 1, size: 0.06, life: 0.6, colors: [0xa9bac2, 0x7c8a90] });
          break;
        case 'worked':
          this.chips(e.x, y(e.x, e.y) + 0.4, e.y, e.verb === 'feed' ? EMBERS : CHIPS, e.done ? 18 : 6);
          if (e.done) this.nudge(0, 0.5, 0.12);
          break;
        // The grass under it goes, and comes back.
        case 'placed':
          this.dirty = true;
          break;
        case 'relocated':
          this.dirty = true;
          this.particles.burst(e.x, y(e.x, e.y) + 0.1, e.y, { n: 7, speed: 1.2, up: 0.8, size: 0.12, life: 0.5, colors: [0xc9b78a, 0xa79c7e, 0x8a7a5a] });
          break;
        case 'pieceGone':
          this.dirty = true;
          if (!seesPlace(this.sim!, e)) break;
          if (!e.broken) this.chips(e.x, y(e.x, e.y) + 0.6, e.y, CHIPS, 12);
          else {
            this.structures.collapse(e.id);
            // Lumps that roll out and lie there for a moment, and the dust that they raise.
            this.particles.burst(e.x, y(e.x, e.y) + 0.6, e.y, { n: 22, speed: 1.7, up: 2.2, size: 0.2, life: 1.7, drop: 0.52, colors: splinters(e.kind) });
            this.particles.burst(e.x, y(e.x, e.y) + 0.3, e.y, { n: 12, speed: 1.5, up: 0.7, size: 0.17, life: 0.9, gravity: 0.6, drag: 1.5, drop: 0.2, colors: [0xc9b78a, 0xa79c7e, 0x8a7a5a] });
          }
          break;
        case 'pieceGives':
          if (!seesPlace(this.sim!, e)) break;
          this.structures.strike(e.id, 0.7, 0.7, this.settings.shake === 0, true);
          this.particles.burst(e.x, y(e.x, e.y) + 0.9, e.y, { n: 10, speed: 1.6, up: 1.8, size: 0.14, life: 1.1, drop: 0.84, colors: splinters(e.kind) });
          break;
        case 'pieceHit':
          // In the dark it is only heard. The slam on the ground that comes with it can still be felt.
          if (!seesPlace(this.sim!, e)) break;
          this.structures.strike(e.id, e.dx, e.dy, this.settings.shake === 0);
          this.chips(e.x - e.dx * 0.5, y(e.x, e.y) + 0.8, e.y - e.dy * 0.5, splinters(e.kind), 9);
          this.nudge(e.dx, e.dy, 0.1 * this.felt(e.x, e.y));
          break;
        case 'sprung':
          if (seesPlace(this.sim!, e)) this.chips(e.x, y(e.x, e.y) + 0.3, e.y, CHIPS, 10);
          break;
        case 'keptHit': {
          // A trap can hit one in the same frame in which it arrives, before it has a figure.
          const figure = this.kept.get(e.id);
          if (figure) figure.pose.hurt = 0;
          if (this.shows(e.id)) this.particles.burst(e.x, y(e.x, e.y) + 1.1, e.y, { n: e.dead ? 22 : 11, speed: 2.6, up: 2.4, dx: e.dx, dz: e.dy, spread: 0.6, colors: e.bark ? ROOTS : [0x7df0c8, 0xb9c8b4, 0x55665a] });
          this.nudge(e.dx, e.dy, (e.bark ? 0.08 : 0.16) * (e.trap ? this.felt(e.x, e.y) : 1));
          break;
        }
        // Cloth and dust, and nothing that bleeds. He does not so much as turn his head.
        case 'through':
          if (this.shows(e.id)) this.particles.burst(e.x, y(e.x, e.y) + 1.1, e.y, { n: 9, speed: 1, up: 0.8, gravity: 1.5, life: 0.8, size: 0.09, drag: 1, colors: [0xe4dcc4, 0xb9ad92, 0x8a7a5a] });
          break;
        case 'handed':
          this.nudge(e.dx, e.dy, 0.1);
          break;
        case 'animalHit': {
          const figure = this.animals.get(e.id);
          if (figure) figure.pose.hurt = 0;
          if (this.shows(e.id)) this.particles.burst(e.x, y(e.x, e.y) + ANIMALS[e.kind].radius + 0.3, e.y, { n: e.dead ? 14 : 8, speed: 2.2, up: 2.2, dx: e.dx, dz: e.dy, spread: 0.6, size: 0.08, colors: e.kind === 'crab' ? [0xe0723f, 0xa83e24] : [0xa9855a, 0xd9b98c, 0x8c2430] });
          this.nudge(e.dx, e.dy, 0.1);
          break;
        }
        case 'animalBolt':
        case 'animalWindup':
        case 'animalCharge':
          // Earth flies from under its feet. The scraping of a boar can be told from its walk by that alone.
          if (this.shows(e.id)) this.dust(e.x, y(e.x, e.y), e.y, e.type === 'animalBolt' ? 5 : 12);
          break;
        case 'animalStop':
          if (this.shows(e.id)) this.dust(e.x, y(e.x, e.y), e.y, e.at === 'wall' ? 22 : 10);
          if (e.at === 'wall') this.nudge(0.6, 0.6, 0.22 * this.felt(e.x, e.y));
          break;
        case 'keptStrike':
          // The heavy ones hit the ground whether they hit anyone or not.
          if (this.kept.get(e.id)?.type !== 'breaker') break;
          if (this.shows(e.id)) this.particles.burst(e.x, y(e.x, e.y) + 0.2, e.y, { n: 18, speed: 2.6, up: 2.2, gravity: 7, life: 0.7, size: 0.12, colors: [0xc9b78a, 0xa79c7e, 0x8a7a5a] });
          this.nudge(0.6, 0.6, 0.3 * this.felt(e.x, e.y));
          break;
        case 'wardenStep':
          if (this.shows(e.id)) this.dust(e.x, y(e.x, e.y), e.y, 4);
          this.nudge(0, 0.5, 0.05 * this.felt(e.x, e.y));
          break;
        case 'wardenStrike': {
          const { x, y: z } = e.at ?? e;
          const seen = this.shows(e.id) || seesPlace(this.sim!, { x, y: z });
          if (seen && e.blow === 'swing') this.dust(x, y(x, z), z, 6);
          else if (seen) this.particles.burst(x, y(x, z) + 0.2, z, { n: e.blow === 'slam' ? 34 : 18, speed: e.blow === 'slam' ? 4.6 : 1.8, up: e.blow === 'burst' ? 5 : 2.6, gravity: 7, life: 0.7, size: 0.13, colors: ROOTS });
          this.nudge(0.6, 0.6, { swing: 0.12, slam: 0.36, burst: 0.16, rush: 0.16 }[e.blow] * this.felt(x, z));
          break;
        }
        case 'wardenCrash':
          if (this.shows(e.id)) this.particles.burst(e.x, y(e.x, e.y) + 1.4, e.y, { n: 30, speed: 3.4, up: 3.2, gravity: 6, life: 0.9, size: 0.09, colors: SPARKS });
          this.nudge(0.6, 0.6, 0.4 * this.felt(e.x, e.y));
          break;
        case 'relay':
          this.particles.burst(e.x, y(e.x, e.y) + 1.9, e.y, { n: e.on ? 12 : 6, speed: 1.4, up: 2, gravity: 6, life: 0.6, size: 0.07, colors: SPARKS });
          break;
        case 'wardenTurn':
          if (e.to === 2 && this.shows(e.id)) this.particles.burst(e.x, y(e.x, e.y) + 1.8, e.y, { n: 36, speed: 3, up: 3, gravity: 7, life: 1, size: 0.15, colors: ROOTS });
          break;
        case 'keptCall':
          if (this.shows(e.id)) this.particles.burst(e.x, y(e.x, e.y) + 2.6, e.y, { n: 12, speed: 1.4, up: 1.2, gravity: 0.6, life: e.seconds, size: 0.08, drag: 0.8, colors: [0xffb04a, 0xffe0a0] });
          break;
        case 'flagged':
          if (seesPlace(this.sim!, e)) this.particles.burst(e.x, y(e.x, e.y) + 0.2, e.y, { n: 6, speed: 0.8, up: 1.4, gravity: 5, life: 0.5, size: 0.08, colors: [0xff5a2c, 0xa79c7e] });
          break;
        case 'stolen':
          if (seesPlace(this.sim!, e)) this.chips(e.x, y(e.x, e.y) + 0.7, e.y, CHIPS, 14);
          break;
        case 'keptDrag':
          if (this.shows(e.id)) this.particles.burst(e.x, y(e.x, e.y) + 0.1, e.y, { n: 6, speed: 0.8, up: 0.8, gravity: 3, life: 0.6, size: 0.1, colors: [0xc9b78a, 0xa79c7e] });
          break;
        case 'playerHurt':
          this.player.pose.hurt = 0;
          this.particles.burst(e.x, y(e.x, e.y) + 1.1, e.y, { n: 8, speed: 2.4, up: 2, dx: e.dx, dz: e.dy, spread: 0.5, colors: [0xb8323f, 0x8c2430] });
          this.nudge(e.dx, e.dy, 0.34);
          this.shake = Math.max(this.shake, 0.22);
          break;
        case 'cough':
          // What they have breathed in, and what the breath blows up around them. No red on the figure: nobody has struck it.
          this.particles.burst(e.x - e.dx * 0.4, y(e.x, e.y) + 1.2, e.y - e.dy * 0.4, { n: 26, speed: 1.5, up: 1.1, gravity: 0.5, life: 1.3, size: 0.11, drag: 1.2, colors: SPORE_COLORS });
          this.nudge(e.dx, e.dy, 0.3);
          break;
        case 'tickle':
          this.player.clearThroat();
          break;
        case 'dodge':
        case 'step':
          if (e.type === 'dodge' || e.loud >= 8) this.particles.burst(e.x, y(e.x, e.y) + 0.1, e.y, { n: e.type === 'dodge' ? 7 : 2, speed: 0.9, up: 0.8, gravity: 3, life: 0.45, size: 0.1, colors: this.raised(e.x, e.y) });
          break;
        // Another map, or another place on it. Nothing of the old one may be left in the picture, and the camera must not fly there.
        case 'captured':
        case 'landed':
        case 'entered':
          this.setSim(this.sim!);
          break;
        case 'packBack':
        case 'pickup':
          this.particles.burst(e.x, y(e.x, e.y) + 0.4, e.y, { n: 4, speed: 0.6, up: 2.2, gravity: 4, life: 0.4, size: 0.06, colors: [0xfff1c4, 0xf6d98a] });
          break;
        default:
      }
    }
  }

  /** What feet throw up there. */
  private raised(x: number, y: number): number[] {
    return isSunk(this.sim!.area, x, y) ? DROPS : DUST;
  }
  private dust(x: number, y: number, z: number, n: number): void {
    this.particles.burst(x, y + 0.1, z, { n, speed: 1.5, up: 1.6, gravity: 5, life: 0.6, size: 0.1, colors: this.raised(x, z) });
  }

  /** Whether a Kept or an animal is in the picture. Slightly slower than `sees` to say no, so that nothing about it flickers. */
  shows(id: number): boolean {
    return (this.kept.get(id) ?? this.animals.get(id))?.shown ?? false;
  }

  /**
   * Whether a tree, a slope, a landmark or something built covers somebody who stands there on the screen, although the player may have a clear
   * view of them. The camera looks from another side than the player.
   */
  covered(x: number, y: number): boolean {
    const { area } = this.sim!;
    const things = [...this.props.tall(x, y, COVER_REACH), ...this.structures.tall(x, y, COVER_REACH)];
    return coveredFromCamera(area, things, x, y, groundY(area, x, y), this.cameraYaw, this.landmarks.tall(x, y, COVER_REACH));
  }

  /** Whether the ground covers somebody who stands there on the screen. Unlike everything else it does not open in front of one that was hit. */
  buried(x: number, y: number): boolean {
    const { area } = this.sim!;
    return coveredFromCamera(area, [], x, y, groundY(area, x, y), this.cameraYaw);
  }

  /** The dark shape of one that only the dark hides. Behind a tree or beyond the fog there is nothing to see of it. */
  private glimpse(id: number): void {
    const sim = this.sim!;
    const k = sim.state.kept.find((o) => o.id === id);
    if (k && this.bearing(k.x, k.y).dist < Math.min(GLIMPSE.within, sim.clearFor) && isOpen(sim, k.x, k.y) && !inSight(sim, k.x, k.y) && inTheOpen(sim, k)) this.kept.get(id)?.loom();
  }

  /** Birds leave a tree. Two or three are enough to be seen as birds. */
  birds(x: number, y: number): void {
    this.particles.burst(x, groundY(this.sim!.area, x, y) + 2.6, y, { n: 7, speed: 2.4, up: 3.4, gravity: -1.5, life: 1.6, size: 0.17, drag: 0.4, colors: [0x23292b, 0x3a4446, 0xd9dccf] });
  }

  /** Moves the leaves of a plant that somebody goes through. For those who asked for less motion it bends once and comes back. */
  brush(tile: number, tree: boolean, dx: number, dy: number): void {
    this.props.brush(tile, dx, dy, { ...SWAY[tree ? 'tree' : 'plant'], ...(this.settings.shake === 0 && { beats: 0.5 }) });
  }

  private chips(x: number, y: number, z: number, colors: number[], n: number): void {
    this.particles.burst(x, y, z, { n, speed: 1.8, up: 2.6, size: 0.08, colors });
  }

  /** How much of a blow that somebody else strikes there reaches the player: 1 nearby, 0 far away. */
  felt(x: number, y: number): number {
    const { dist } = this.bearing(x, y);
    return Math.max(0, Math.min(1, (JOLT - dist) / (JOLT - JOLT_FULL)));
  }

  /** Spores that stand in a gap or a mouth never stop drifting. That is what tells them from a plant that only looks strange. */
  private smoke(sim: Sim, dt: number): void {
    const a = sim.area;
    if (this.smoking.area !== a.id) {
      const inside = a.nodes.filter((n) => n.kind === 'spores').map(({ x, y }) => ({ x, y, wide: 0.5 }));
      const mouths = a.places.filter((o) => o.mouth && PLACES[o.id].cave === 'spores').map((o) => ({ x: o.mouth!.x, y: o.mouth!.y - 0.6, wide: 1.3 }));
      this.smoking = { area: a.id, at: [...inside, ...mouths], wait: 0 };
    }
    this.smoking.wait -= dt;
    if (this.smoking.wait > 0) return;
    this.smoking.wait = SMOKE.every;
    const p = sim.state.player;
    for (const o of this.smoking.at) {
      if (Math.hypot(o.x - p.x, o.y - p.y) > SMOKE.within || !isOpen(sim, o.x, o.y)) continue;
      this.particles.burst(o.x + (Math.random() - 0.5) * 2 * o.wide, groundY(a, o.x, o.y) + 0.5 + Math.random() * 0.7, o.y, { n: 1, speed: 0.35, up: 0.5, gravity: 0.1, life: 2.4, size: 0.11, drag: 0.2, colors: SPORE_COLORS });
    }
  }

  /**
   * What the world itself shows of a blow before it comes, on every difficulty, where the body alone does not: the ground that stirs under the player's feet when the root comes up through it, the more
   * the nearer it is, and the earth that a boar throws up while it scrapes in the dark and comes running, where it could not be seen in time.
   */
  private stir(sim: Sim, dt: number): void {
    this.stirring -= dt;
    if (this.stirring > 0 || dt <= 0) return;
    this.stirring = STIRS.every;
    const w = wardenOf(sim);
    if (w?.mode === 'burst' && w.heard) {
      const due = blowDue(w, 'burst');
      const { x, y } = w.heard;
      if (isOpen(sim, x, y)) for (let i = 0; i < 1 + due * STIRS.most; i++) {
        const [turn, far] = [Math.random() * Math.PI * 2, Math.sqrt(Math.random()) * BLOWS.burst.reach];
        const at = { x: x + Math.cos(turn) * far, y: y + Math.sin(turn) * far };
        this.particles.burst(at.x, groundY(sim.area, at.x, at.y) + 0.12, at.y, { n: 1, speed: 0.3, up: 1 + due * 1.6, gravity: 6, life: 0.55, size: 0.1 + due * 0.09, drop: 0.14, colors: ROOTS });
      }
    }
    for (const an of sim.state.animals) {
      if (an.area !== sim.area.id || (an.mode !== 'strike' && an.mode !== 'charge') || !ANIMALS[an.kind].fights || this.shows(an.id)) continue;
      // Only the dark hides it. Behind a rock or beyond the fog there is nothing to see of it.
      if (this.bearing(an.x, an.y).dist < Math.min(STIRS.within, sim.clearFor) && isOpen(sim, an.x, an.y) && inTheOpen(sim, an)) this.dust(an.x, groundY(sim.area, an.x, an.y), an.y, 3);
    }
  }

  /** Water runs off whoever stands in the rain, and beside a fire they steam until they are dry. */
  private drip(steams: boolean, dt: number): void {
    const { wet } = this.player;
    this.dripping -= dt;
    if (wet < DRIPS.from || this.dripping > 0 || dt <= 0) return;
    const { x, y, z } = this.player.group.position;
    this.dripping = steams ? DRIPS.steams : DRIPS.every / wet;
    this.particles.burst(x + aside(), y + (steams ? 1.3 : 0.6 + Math.random() * 0.7), z + aside(), steams ? WISP : DROP);
  }

  /** How far the picture has drawn back to show how the lamps of a cave come on, from 0 to 1, and which way. */
  private back = 0;
  private wave = { x: 0, z: 0 };

  /**
   * The lamps run away into the cave, out of the picture, and that is the one moment in which somebody sees how large it is. And when a bell has called them all, one wants to see who comes. Not for whoever wants
   * the picture to keep still, and not for long if they walk on.
   */
  private drawBack(sim: Sim, dt: number, plays: boolean): void {
    const { cave } = sim.area;
    const { player: p, supper, tick } = sim.state;
    const since = cave ? poweredAt(sim, cave.id) : undefined;
    const t = since === undefined ? Infinity : (tick - since) / TICK_RATE;
    const lamps = cave && t < ROUND.first + ROUND.every * cave.round.length + ROUND.back.stays;
    const guests = cave && cave.table.length > 0 && supperOn(sim) && !isSeated(sim) && tick - supper!.from < SUPPER.shows * TICK_RATE;
    const on = plays && this.settings.shake > 0 && (lamps || guests) && Math.hypot(p.vx, p.vy) < 0.5;
    if (on && this.back === 0) {
      const { round, table } = cave!;
      const list = guests ? table : round;
      const middle = (of: 'x' | 'y') => list.reduce((sum, l) => sum + l[of], 0) / list.length;
      this.wave = { x: (middle('x') - p.x) * ROUND.back.towards, z: (middle('y') - p.y) * ROUND.back.towards };
    }
    this.back = plays ? Math.max(0, Math.min(1, this.back + (on ? dt : -dt * 2) / ROUND.back.eases)) : 0;
  }

  private nudge(dx: number, dy: number, by: number): void {
    this.bump.x += dx * by * this.settings.shake;
    this.bump.y += dy * by * this.settings.shake;
  }

  /** Draws one frame. `alpha` is how far to blend from the last tick to this one. `felt` is what the rain and a fire do to the player, for whoever has found that already. */
  render(alpha: number, dt: number, target: Target | null, felt?: Comfort): void {
    const sim = this.sim;
    if (!sim || this.lost) return;
    if (this.unfit) this.fit();
    // The world is laid out once, while the browser builds the programs for its first picture.
    const able = this.busy ? this.programs.ready : this.programs.drawable;
    if (!able && (this.laid || !this.programs.waiting)) return;
    this.time += dt;
    const p = sim.state.player;
    const a = sim.area;
    const q = this.level;

    const { shot } = this;
    const about = elsewhere(shot, p);
    if ((about !== null) !== this.elsewhere) {
      this.elsewhere = about !== null;
      this.rooms.reset();
      // In a cave that is the look into the dark of somebody who stands at its mouth. On a wide phone they would be at the edge of it, cut in half.
      this.player.group.visible = !about || !a.cave;
    }
    // They lie there by now, however few pictures there were of the fall.
    if (shot?.shot.alone && p.defeated) this.player.pose.down = 1;
    const how = felt ?? comfort(sim, this.comfort);
    this.player.chill(sim, how, dt, this.settings.shake === 0);
    this.drip(how.byFire, dt);
    this.player.sync(p, a, alpha, dt, sim);
    // Whoever lies there.
    if (shot?.shot.alone) this.player.group.rotation.y = acrossFrom(this.player.group.rotation.y, this.yaw);
    const alone = shot?.shot.alone === true || about !== null;
    this.syncKept(sim, alpha, dt, alone, shot?.shot.without === 'warden');
    this.syncAnimals(sim, alpha, dt, alone);
    this.syncLoose(sim, alpha, alone);
    this.decoys.update(sim, alpha, this.settings.shake === 0);
    this.strokes.update(sim, dt);

    const at = this.player.group.position;
    // Look slightly ahead of the player, so there is more warning in the direction of travel.
    const ahead = 0.9;
    const k = 1 - Math.exp(-dt * 7);
    this.focus.x += (at.x + (p.vx / 5) * ahead - this.focus.x) * k;
    this.focus.z += (at.z + (p.vy / 5) * ahead - this.focus.z) * k;
    this.focus.y += (at.y + 0.7 - this.focus.y) * (1 - Math.exp(-dt * 5));
    this.yaw = this.swing.step(dt);
    const look = this.middle.set(0, 0, 0);
    if (shot) this.act(shot, look);
    else this.stage.tidy(p.x, p.y);
    this.drawBack(sim, dt, shot === null);
    const back = this.back * this.back * (3 - 2 * this.back);
    if (!shot) {
      look.x += this.wave.x * back;
      look.z += this.wave.z * back;
    }
    this.zoom(shot ? numberAt(shot.shot.camera.near, shot.t) : 1 - (1 - ROUND.back.near) * back);
    this.bump.x *= Math.exp(-dt * 13);
    this.bump.y *= Math.exp(-dt * 13);
    this.shake = Math.max(0, this.shake - dt);
    const j = this.shake * 0.5 * this.settings.shake;
    const fx = this.focus.x + look.x + this.bump.x + Math.sin(this.time * 71) * j;
    const fz = this.focus.z + look.z + this.bump.y + Math.sin(this.time * 83) * j;
    this.aimAt(fx, this.focus.y + look.y, fz, this.yaw + (shot ? numberAt(shot.shot.camera.turn ?? 0, shot.t) : 0));
    this.glints.update(sim, this.time, this.camera.quaternion);
    // Nor does a look into the dark of a cave tell what there is to lay a hand on.
    this.glints.group.visible = !about;

    this.models.enter(a);
    // From here on whatever is still missing is made by those who need it.
    this.models.first([]);
    this.terrain.flow(a, a.cave?.pit ? levelAt(sim) : undefined);
    const changed = this.terrain.update(a, p.x, p.y, q.view, false, this.ahead);
    if (changed || this.dirty || sim.state.tick > this.refillAt) {
      this.props.refill(sim, a, p.x, p.y, q.view, this.ahead);
      this.dirty = false;
      // Catches things that grew back.
      this.refillAt = sim.state.tick + 150;
    }
    this.view.x = fx;
    this.view.y = this.focus.y + look.y;
    this.view.z = fz;
    this.view.yaw = this.yaw;
    this.view.halfW = this.camera.right / this.camera.zoom;
    this.view.halfH = this.camera.top / this.camera.zoom;
    if (a.cave) underGround(a.cave.id, this.env);
    else environmentAt(dayTime(sim), this.env);
    this.steady.hold(this.env, dayTime(sim), at.x, at.z);
    if (!a.cave) this.air.apply(regionAt(a, p.x, p.y), this.env, dt);
    this.weather.apply(sim, this.env, darkness(sim), dt);
    const bright = shot ? numberAt(shot.shot.bright ?? 1, shot.t) : 1;
    this.env.ambient *= bright;
    this.env.sunPower *= bright;
    this.weather.fall(fx, this.focus.y, fz, this.camera);
    this.landmarks.update(a, p.x, p.y, q.view, this.camera, darkness(sim), isSilent(sim) ? null : sim.seconds + (shot?.clock ?? 0), this.stations.outside(sim, this.time));
    // Near the horizon a shadow has no end, but it fades into the haze long before.
    const lean = Math.min(3, 1 / Math.tan(this.env.sunHeight));
    this.view.leanX = -Math.sin(this.env.sunTurn) * lean;
    this.view.leanZ = -Math.cos(this.env.sunTurn) * lean;
    this.props.cull(this.view);
    this.props.animate(dt, this.land);
    this.structures.update(sim, this.view, this.time);
    this.fittings.update(sim, !about);
    this.stations.update(sim, this.time, dt);
    this.sump.update(sim, this.time, dt);
    this.chamber.update(sim, dt, shot?.shot.without, (this.camera.top - this.camera.bottom) / this.camera.zoom / window.innerHeight);
    // The world stands still in a scene, and the root would hang in the middle of a breath. It draws a slow one, and nothing comes of it.
    const breath = about ? Math.min(shot!.t * DRAWS, BREATH.swell * DRAWN) : breathAt(sim);
    this.caverns.update(sim, about ? { x: about.x, y: about.z } : p, breath);
    this.traces.update(sim, this.view);
    this.smoke(sim, dt);
    if (!shot) this.stir(sim, dt);
    this.particles.update(dt);
    this.placeMarker(target, dt);
    this.earshot.show(at, this.loud, (this.camera.top - this.camera.bottom) / window.innerHeight);
    const o = this.outline;
    const model = o?.id ?? o?.like;
    const there = model === undefined ? null : this.structures.modelOf(model);
    this.ghost.show(o?.look ?? null, a, o?.id === undefined ? there && { geometry: there.geometry } : there, this.time);
    this.light(at, dt, breath, about);
    uniforms.uOwnColor.value.multiplyScalar(bright);

    this.laid = !able;
    if (this.laid) return;
    this.present(this.scene);
    // Ground arrives one piece a frame, so a paused game goes on drawing until it is all there.
    this.stale = this.terrain.waiting || this.rooms.opening;
  }

  /** Puts the camera around a point. */
  private aimAt(x: number, y: number, z: number, yaw: number): void {
    const flat = Math.cos(ELEVATION) * DISTANCE;
    this.camera.position.set(x + Math.sin(yaw) * flat, y + Math.sin(ELEVATION) * DISTANCE, z + Math.cos(yaw) * flat);
    this.camera.lookAt(x, y, z);
    this.camera.updateMatrixWorld();
  }

  private zoom(near: number): void {
    if (this.camera.zoom === near) return;
    this.camera.zoom = near;
    this.camera.updateProjectionMatrix();
  }

  /** Draws what has been set up. */
  private present(scene: Scene): void {
    const q = this.level;
    this.renderer.info.reset();
    this.renderer.render(scene, this.camera);
    this.drawn = true;
    if (this.returning) {
      this.returning = false;
      this.onBack();
    }
    if (__PREVIEW__) this.programs.watch(this.renderer);
    const info = this.renderer.info;
    this.stats.calls = info.render.calls;
    this.stats.triangles = info.render.triangles;
    this.stats.geometries = info.memory.geometries;
    this.stats.textures = info.memory.textures;
    this.stats.quality = this.settings.quality !== 'auto' ? q.name : `auto ${q.name}${this.quality.aim === 30 ? ', aims for 30' : ''}`;
  }

  /** The sun, the rain and all that flies about are wherever the picture is made: on the map of the game, or on the stage of a scene. */
  private lend(to: Scene): void {
    if (this.sun.parent === to) return;
    to.add(this.particles.mesh, this.sun, this.sun.target, this.hemi, this.weather.mesh);
    if (this.had && !this.lost) this.programs.settle(this.renderer, to);
  }

  /** Draws a moment of a scene. `clock` is the time since it began. The simulation stands still meanwhile, and nothing in here writes to it. */
  play(shot: Shot, t: number, clock: number, dt: number): void {
    if (this.lost || !this.ready) return;
    if (this.unfit) this.fit();
    if (shot.set === 'world') {
      this.lend(this.scene);
      this.shot = { shot, t, clock };
      this.render(1, dt, null);
      this.shot = null;
      return;
    }
    this.lend(this.stage.scene);
    this.time += dt;
    const { stage, env, camera } = this;
    const before = clock - dt;
    this.jolt(shot, t, dt);
    this.zoom(numberAt(shot.camera.near, t));
    const at = stage.aim(shot, t, this.middle);
    const [x, y, z] = [at.x + this.bump.x, at.y, at.z + this.bump.y];
    this.aimAt(x, y, z, numberAt(shot.camera.turn ?? Math.PI / 4, t));
    stage.play(shot, t, before + dt, camera, this.sim!.state.player.look, null);
    const sky = stage.sky(shot, t);
    const cave = stage.caveOf(shot);
    const dark = cave ? 1 : darkAt(sky.time);
    if (cave) underGround(cave, env);
    else environmentAt(sky.time, env);
    env.ambient *= sky.bright;
    env.sunPower *= sky.bright;
    this.weather.show(env, dark, sky.clouds, 0, sky.rain);
    this.weather.fall(x, y, z, camera);
    this.particles.update(dt);
    this.shine(x, y, z, SHADOWS / camera.zoom);
    // Nobody stands in this picture for whom anything has to be hidden, opened or lit.
    const u = uniforms;
    u.uPlayer.value.set(x, y, z);
    u.uSight.value = 1e3;
    u.uVeil.value = 0;
    u.uCut.value.set(0, 0, 0, 1e6);
    u.uLampPower.value.set(0, 0);
    for (const f of u.uFoes.value) f.w = 0;
    const lamp = stage.light;
    u.uOwn.value.set(lamp.at.x, lamp.at.y + 0.6, lamp.at.z, lamp.power > 0 ? lamp.radius : 0);
    u.uOwnColor.value.copy(lamp.color).multiplyScalar(lamp.power);
    const rooms = u.uRoomSize.value.clone();
    u.uRoomSize.value.set(0, 0);
    this.present(stage.scene);
    u.uRoomSize.value.copy(rooms);
    this.stale = false;
  }

  /** The picture belongs to the game again. `stays` is what the scene leaves lying on the map. */
  endScene(stays: readonly string[] = []): void {
    this.stage.end(stays);
    // Nobody waits any more for what has not been made of it by now, and one of the Kept may come at any moment.
    for (const todo of this.rehearsed.values()) this.models.later(todo);
    // Nor will that one come again.
    this.rehearsed.delete(END.id);
    this.lend(this.scene);
    this.zoom(1);
    this.bump.x = this.bump.y = 0;
    this.anchor = null;
    this.ahead = null;
    this.stale = true;
  }

  /**
   * Has the ground and the plants ready that a scene shows on the map beyond what is around the player: from now on they are made like those that somebody walks towards, one piece in each picture, until the
   * scene is over or null is asked for. With `now` the next picture waits for them, for a map that somebody has just come to.
   */
  foresee(tale: Tale | null, now = false): void {
    this.ahead = tale && this.boxOf(tale);
    if (now) this.models.first(this.wanted(this.sim!));
  }
  private ahead: Box | null = null;
  /** Whether all of the ground is there that was asked for. */
  get laidOut(): boolean {
    return !this.terrain.waiting;
  }

  /** All of the map that comes into the picture in the shots that are about another place. The higher the camera looks, the farther behind that the ground lies which is seen there. */
  private boxOf({ shots }: Tale): Box | null {
    const p = this.sim!.state.player;
    const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (const o of shots) {
      if (!o.there) continue;
      for (const t of [0, o.seconds / 2, o.seconds]) {
        const [x, up, z] = this.stage.aim(o, t, new Vector3()).toArray();
        const yaw = this.swing.target + numberAt(o.camera.turn ?? 0, t);
        const back = up / Math.tan(ELEVATION);
        const far = Math.hypot(this.camera.right, this.camera.top / Math.sin(ELEVATION)) / numberAt(o.camera.near, t);
        const [mx, my] = [p.x + x - Math.sin(yaw) * back, p.y + z - Math.cos(yaw) * back];
        Object.assign(box, { x0: Math.min(box.x0, mx - far), x1: Math.max(box.x1, mx + far), y0: Math.min(box.y0, my - far), y1: Math.max(box.y1, my + far) });
      }
    }
    return Number.isFinite(box.x0) ? box : null;
  }

  /** Makes the models of a scene ahead of time for the survivor that there is now: before those of anything that is not needed yet, or, if the scene may never come, after all others. */
  rehearse(tale: Tale, when: 'soon' | 'later' = 'soon'): void {
    const { look } = this.sim!.state.player;
    const key = this.stage.keyOf(tale, look);
    let todo = this.rehearsed.get(key);
    if (!todo) this.rehearsed.set(key, (todo = this.stage.pieces(tale, look)));
    else if (when === 'later' || this.stage.has(tale, look)) return;
    this.models[when](todo);
  }
  /** What is made for each scene. Some of it may still be in the queue. */
  private rehearsed = new Map<string, (() => void)[]>();

  /** The survivor has fallen for the last time. Begins to make the piece of the map that the scene of it is played on, so that most of it is there when they lie on the ground. */
  foreseeEnd(): void {
    this.ending = endOf(this.sim!, { turn: this.cameraYaw, blocks: this.plain, decor: this.level.decor });
    if (this.ending.plot) this.models.soon(this.ending.plot.early);
  }
  private ending: Ending | null = null;

  /** The scene of it, whose models are still to be asked for like those of any other. */
  endOfSurvivor(): Tale {
    if (!this.ending) this.foreseeEnd();
    const { plot, set, scene } = this.ending!;
    const tale = scene();
    this.stage.lay(tale.id, set, plot);
    // Whoever was there before had another one.
    this.rehearsed.delete(tale.id);
    this.ending = null;
    return tale;
  }

  /** Whether a scene can be played at once, without any dark in which something is made. */
  has(tale: Tale): boolean {
    return this.ready && this.stage.has(tale, this.sim!.state.player.look);
  }

  /** Whether a scene can be played without a stutter. If not, gets on with it for about so many ms, while the screen is still dark. */
  rehearsal(tale: Tale, ms: number): boolean {
    this.rehearse(tale);
    const { look } = this.sim!.state.player;
    const end = performance.now() + ms;
    while (!this.stage.has(tale, look) && performance.now() < end) this.models.step();
    return this.stage.has(tale, look);
  }

  /** How far to the side something in the scene is on the screen, from -1 to 1. Null if it is not there to be seen. */
  sideOf(id: string): number | null {
    // That one is on the map and not on the stage.
    const mast = id === 'mast' ? this.sim?.area.places.find((o) => o.id === 'mast') : undefined;
    const at = mast ? this.middle.set(mast.x + MAST_AT.x, 0, mast.y + MAST_AT.z) : this.stage.spotOf(id, this.middle);
    return at && Math.max(-1, Math.min(1, at.project(this.camera).x));
  }

  /** What a scene adds to the picture of the game: the survivor does what it says, and `look` is where the camera looks from them. */
  private act({ shot, t, clock }: { shot: Shot; t: number; clock: number }, look: Vector3): void {
    const { area, state: { player: p } } = this.sim!;
    const { group, figure } = this.player;
    this.anchor ??= { x: p.x, y: p.y, sea: shot.way ?? seaward(area, p.x, p.y), floor: (x, y) => groundY(area, x, y) };
    const { sea } = this.anchor;
    this.stage.play(shot, t, clock, this.camera, p.look, { group: this.actors, anchor: this.anchor });
    if (shot.player) {
      const inland = sea + Math.PI;
      group.rotation.y = inland + angleDiff(group.rotation.y, inland) * numberAt(shot.player.face ?? 1, t);
      this.stage.pose(figure, shot.player.pose, t);
    }
    this.stage.aim(shot, t, look).applyAxisAngle(UP, sea);
  }
  private anchor: Anchor | null = null;
  /** The picture is about another place than that of the player. */
  private elsewhere = false;

  /** The picture is struck in a scene. */
  private jolt(shot: Shot, t: number, dt: number): void {
    this.bump.x *= Math.exp(-dt * 9);
    this.bump.y *= Math.exp(-dt * 9);
    for (const j of shot.jolts ?? []) if (j.at <= t && j.at > t - dt) this.nudge(0.6, 0.8, j.by);
  }

  /**
   * Adds up what is really allocated, from the canvas and targets that exist. The browser keeps further copies of the canvas for the screen,
   * and some phones resolve antialiasing without storing every sample, so this is what the game asks for, not a reading from the phone.
   */
  readMemory(): void {
    const gl = this.renderer.getContext();
    const one = gl.drawingBufferWidth * gl.drawingBufferHeight * VALUE_BYTES;
    // Every sample has a colour and a depth. The picture is then resolved into one more colour buffer.
    let bytes = this.samples ? one * (this.samples * 2 + 1) : one * 2;
    if (this.sun.shadow.map) bytes += targetBytes(this.sun.shadow.map);
    for (const s of [this.scene, this.stage.scene]) s.traverse((o) => {
      if (o instanceof SkinnedMesh && o.skeleton.boneTexture) bytes += dataBytes(o.skeleton.boneTexture);
    });
    bytes += dataBytes(uniforms.uLampGlow.value) + dataBytes(uniforms.uLampFrom.value) + dataBytes(uniforms.uRooms.value);
    this.stats.textureBytes = bytes;
  }

  /** Sun, sky and air as `env` has them, with shadows for so many metres to each side of a point. */
  private shine(x: number, y: number, z: number, reach: number): void {
    const e = this.env;
    const cam = this.sun.shadow.camera;
    if (cam.right !== reach) {
      cam.left = cam.bottom = -reach;
      cam.right = cam.top = reach;
      cam.updateProjectionMatrix();
    }
    this.sun.color.copy(e.sun);
    this.sun.intensity = e.sunPower;
    this.hemi.color.copy(e.sky);
    this.hemi.groundColor.copy(e.ground);
    this.hemi.intensity = e.ambient;
    // Snapping to shadow texels stops shadow edges from crawling while walking.
    const texel = (reach * 2) / (this.level.shadow || 1024);
    const sx = Math.round(x / texel) * texel;
    const sz = Math.round(z / texel) * texel;
    this.sun.target.position.set(sx, y, sz);
    const flat = Math.cos(e.sunHeight) * 35;
    this.sun.position.set(sx + Math.sin(e.sunTurn) * flat, y + Math.sin(e.sunHeight) * 35, sz + Math.cos(e.sunTurn) * flat);
    uniforms.uTime.value = this.time;
    uniforms.uFog.value.copy(e.fog);
    this.renderer.setClearColor(e.fog);
  }

  private light(at: Vector3, dt: number, breath: number, there: Elsewhere | null): void {
    const e = this.env;
    const { cave } = this.sim!.area;
    // What the picture is about: the player, or in a scene another place.
    const mid = uniforms.uPlayer.value.copy(at);
    if (there) mid.set(at.x + (there.x - at.x) * there.much, at.y, at.z + (there.z - at.z) * there.much);
    this.shine(mid.x, mid.y, mid.z, SHADOWS);
    this.lightPools(at, dt, breath, there);
    // By day one sees farther than any scene asks for.
    if (there) uniforms.uSight.value += ((cave ? there.sees : Math.max(there.sees, uniforms.uSight.value)) - uniforms.uSight.value) * there.much;
    // Paler than the night, darker than a fog by day.
    const pale = e.fog.r + e.fog.g + e.fog.b < 0.4;
    uniforms.uShape.value.copy(e.fog).lerp(pale ? PALE : INK, pale ? 0.24 : 0.6);
    const c = uniforms.uCut.value;
    const v = this.middle.set(at.x, at.y + 0.85, at.z).applyMatrix4(this.camera.matrixWorldInverse);
    c.set(v.x, v.y, v.z, at.y);
    this.uncover();
  }

  /** Hands the shader the lights that the sim says are there, and how far the player sees. */
  private lightPools(at: Vector3, dt: number, breath: number, there: Elsewhere | null): void {
    const sim = this.sim!;
    const p = sim.state.player;
    const dark = darkness(sim);
    const waver = flashes.steady ? 0 : Math.sin(this.time * 9.1) * 0.5 + Math.sin(this.time * 23.7) * 0.3 + Math.sin(this.time * 4.3) * 0.2;
    // Lights are for the dark. By day a fire only warms the ground around it a little.
    const strength = 0.12 + 0.88 * dark;

    const def = LIGHTS[ownLight(p)];
    const torch = burningTorch(p);
    // A torch that is about to go out says so, burned down or wet.
    const weak = torch?.wear === undefined ? 0 : Math.max(0, 1 - Math.min(torch.wear, RAIN.douses - p.soaked) / GUTTER);
    const power = def.power * strength * (1 + waver * (def.flicker + weak * 0.2) - weak * 0.35);
    const k = this.own.radius ? 1 - Math.exp(-dt * 9) : 1;
    this.own.radius += (def.radius - this.own.radius) * k;
    this.own.color.lerp(tint.setHex(def.color).multiplyScalar(power), k);

    // The sim's own distance, except in the moment after a torch is lit or lost.
    uniforms.uSight.value = sightRadius(sim) * (this.own.radius / def.radius) ** dark;
    // A little of everything comes through, but in a cave only of the rooms that somebody has been in or that have a lamp in them.
    const { cave } = sim.area;
    this.rooms.update(sim.area, there ? ALL_ROOMS : cave ? shownRooms(sim, cave.id) : 0, dt);
    uniforms.uVeil.value = cave ? 1 - CAVE_DIM : 1 - 0.1 * dark - dark * (1 - dark);
    uniforms.uOwn.value.set(at.x, at.y + def.height, at.z, this.own.radius);
    uniforms.uOwnColor.value.copy(this.own.color);
    const mid = there ?? at;
    const standing = lightsAround(sim, this.lamps, { x: mid.x, y: mid.z });
    if (standing[0]?.carried) standing.shift();
    this.maps.update(standing, mid.x, mid.z, (x, y) => groundY(sim.area, x, y));
    const flicker = standing.reduce((n, l) => n + LIGHTS[l.kind].flicker, 0) / (standing.length || 1);
    // The root under the mast swells with light before it blows. Between two breaths it is dim. With less flashing its light is even, and the pores that rise, the sound and the mark tell of the breath.
    const swells = cave?.hazard?.id === 'pores' && !flashes.steady ? 1 - BREATH.light / 3 + BREATH.light * swollen(breath) : 1;
    uniforms.uLampPower.value.set(standing.length ? strength * swells : 0, flashes.steady ? 0 : flicker);
  }

  /** Opens the view onto the Kept that are raising an arm or were just hit, and boars likewise, most open first. */
  private uncover(): void {
    const slots = uniforms.uFoes.value;
    for (const s of slots) s.w = 0;
    for (const list of [this.kept, this.animals]) for (const v of list.values()) {
      let least = slots[0]!;
      for (const s of slots) if (s.w < least.w) least = s;
      // Trees that open where nobody is to be seen would give the place away.
      if (!v.shown || v.open <= least.w) continue;
      const { x, y, z } = v.group.position;
      least.set(x, y, z, v.open);
    }
  }

  private syncKept(sim: Sim, alpha: number, dt: number, none: boolean, noWarden: boolean): void {
    const seen = this.seen;
    seen.clear();
    for (const k of none ? [] : sim.state.kept) {
      if (k.area !== sim.state.player.area || (noWarden && k.type === 'warden')) continue;
      seen.add(k.id);
      let v = this.kept.get(k.id);
      if (!v) {
        v = k.type === 'warden' ? new WardenView(this.figures, k.id) : new KeptView(k.type, this.figures, k.id);
        this.kept.set(k.id, v);
        this.actors.add(v.group);
      }
      v.sync(k, sim, sim.area, alpha, dt);
    }
    this.prune(this.kept, seen);
  }

  private syncAnimals(sim: Sim, alpha: number, dt: number, none: boolean): void {
    const seen = this.seen;
    const p = sim.state.player;
    seen.clear();
    for (const an of none ? [] : sim.state.animals) {
      if (!onStage(an, p)) continue;
      seen.add(an.id);
      let v = this.animals.get(an.id);
      if (!v) {
        v = new AnimalView(an.kind, this.figures, an.id);
        this.animals.set(an.id, v);
        this.actors.add(v.group);
      }
      v.sync(an, sim, sim.area, alpha, dt);
    }
    this.prune(this.animals, seen);
  }

  private prune(list: Map<number, ActorView>, seen: Set<number>): void {
    for (const [id, v] of list) {
      if (seen.has(id)) continue;
      v.dispose();
      list.delete(id);
    }
  }

  private syncLoose(sim: Sim, alpha: number, still: boolean): void {
    const a = sim.area;
    const seen = this.seen;
    seen.clear();
    for (const d of sim.state.drops) {
      if (d.area !== a.id) continue;
      seen.add(d.id);
      let m = this.drops.get(d.id);
      if (!m) {
        m = new Mesh(dropGeometry(d.item), this.mat);
        m.castShadow = true;
        m.rotation.y = dropTurn(d.id);
        this.drops.set(d.id, m);
        this.actors.add(m);
      }
      // Pops up out of the ground, then lies still.
      const hop = d.delay > 0 ? Math.sin(Math.min(1, d.delay / 0.35) * Math.PI) * 0.5 : 0;
      m.position.set(d.x, lieY(a, d.x, d.y) + hop, d.y);
      if (!inSafe(d)) continue;
      m.visible = gateOpen(sim, a.cave!.id);
      this.stations.place(a, m, d.x, d.y);
    }
    for (const [id, m] of this.drops) {
      if (seen.has(id)) continue;
      m.removeFromParent();
      this.drops.delete(id);
    }
    seen.clear();
    for (const r of still ? [] : sim.state.arrows) {
      seen.add(r.id);
      let m = this.arrows.get(r.id);
      if (!m) {
        m = new Mesh(arrowShape, arrowMaterial);
        this.arrows.set(r.id, m);
        this.actors.add(m);
        m.rotation.y = Math.PI / 2 - Math.atan2(r.vy, r.vx);
      }
      m.position.set(r.prevX + (r.x - r.prevX) * alpha, groundY(a, r.x, r.y) + 0.95, r.prevY + (r.y - r.prevY) * alpha);
    }
    for (const [id, m] of this.arrows) {
      if (seen.has(id)) continue;
      m.removeFromParent();
      this.arrows.delete(id);
    }
  }

  private placeMarker(t: Target | null, dt: number): void {
    if (this.sim!.state.player.defeated) t = null;
    // Somebody who does nobody any harm is not marked like a foe. Who wants to strike at them has to want it.
    if (t?.verb === 'attack' && 'mode' in t.foe && isPeaceful(t.foe)) t = null;
    let around: Outlined | null = null;
    let { x, y } = t ?? { x: 0, y: 0 };
    if (t?.verb === 'attack') {
      const v = this.kept.get(t.foe.id) ?? this.animals.get(t.foe.id);
      if (v) ({ x, z: y } = v.group.position);
    } else if (t?.verb === 'pickup') {
      const m = this.drops.get(t.drop.id);
      if (m) {
        m.updateMatrix();
        around = m;
      }
    } else if (t && t.verb !== 'fill' && t.verb !== 'enter' && t.verb !== 'talk' && t.verb !== 'decide') around = t.verb === 'start' ? this.chamber.relayAt(t.index, this.sim!) : t.verb === 'recover' ? this.structures.remains.modelOf(t.lost.id) : t.verb === 'read' ? this.structures.remains.journalOf(t.of.nth) : t.verb === 'look' ? this.fittings.clueAt(t.index) : t.verb === 'station' ? this.stations.stationAt(t.station, this.sim!) : 'piece' in t ? this.structures.modelOf(t.piece.id) : this.props.modelOf(t.node);
    this.marker.place(t, around, x, t?.verb === 'fill' ? WATER_Y : lieY(this.sim!.area, x, y), y, this.time, dt);
  }

  /** Where something stands on the screen, in CSS px, `up` metres above the ground there. */
  onScreen(x: number, y: number, up: number): { x: number; y: number } {
    const at = this.point.set(x, groundY(this.sim!.area, x, y) + up, y).project(this.camera);
    return { x: ((at.x + 1) / 2) * window.innerWidth, y: ((1 - at.y) / 2) * window.innerHeight };
  }
  private point = new Vector3();

  /** How tall a piece is that is built, marked out or about to be, in metres. */
  heightOf(id: number | null): number {
    const g = id === null ? null : this.structures.modelOf(id)?.geometry;
    if (!g) return this.ghost.height;
    if (!g.boundingBox) g.computeBoundingBox();
    return g.boundingBox!.max.y;
  }

  /** Screen direction of a map point from the player, for edge cues and stereo. */
  bearing(x: number, y: number): Bearing {
    const p = this.sim!.state.player;
    const d = Math.hypot(x - p.x, y - p.y);
    return { ...worldToScreen(x - p.x, y - p.y, this.cameraYaw), dist: d };
  }
}

const UP = new Vector3(0, 1, 0);
const tint = new Color();
const PALE = new Color(0x4a6470);
const INK = new Color(0x1c2624);
const CHIPS = [0xd6b27c, 0xb98f5a, 0x5b4433];
/** What the Warden tears out of the ground, and what flies from a relay. */
const ROOTS = [0x6b4a40, 0x4a3436, 0xffb648, 0x8a6f58];
const DUST = [0xc9b78a, 0xa79c7e, 0x8a7a5a];
const DROPS = [0x9fd0cb, 0x5f9c97, 0xe6f2ec];
const SPARKS = [0xeaf8ff, 0xa8e4ff, 0xffe9b0];
const GROWTH = [0x5fa58c, 0x4f8f7a, 0x9ff0cf, 0xb39468];
const SOOT = [0x3a3532, 0x4c4642, 0x25221f, 0x5d5650];
const EMBERS = [0xffc45a, 0xff7a2a];
const arrowShape = new BoxGeometry(0.05, 0.05, 0.7);
const arrowMaterial = new MeshBasicMaterial({ name: 'arrow', color: 0xd9c9a0 });
