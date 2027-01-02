import { Color, Group, Mesh, type BufferGeometry, type Material, type MeshLambertMaterial } from 'three';
import { GLIMPSE, SIGHT } from '../data/cues.ts';
import { tells } from '../data/difficulty.ts';
import { KEPT, type KeptType } from '../data/enemies.ts';
import { ITEMS, type ItemId } from '../data/items.ts';
import { SOAKS } from '../data/needs.ts';
import { SUPPER } from '../data/puzzles.ts';
import { DODGE, DT } from '../data/tuning.ts';
import { has, keyTo } from '../sim/pack.ts';
import type { Sim } from '../sim/sim.ts';
import { bestTool } from '../sim/systems/context.ts';
import { isWounded } from '../sim/systems/keptBrain.ts';
import { inSight, sees } from '../sim/systems/light.ts';
import { shivering, type Comfort } from '../sim/systems/needs.ts';
import { isPeaceful } from '../sim/systems/foes.ts';
import { lifted } from '../sim/systems/puzzles.ts';
import { strength } from '../sim/systems/weather.ts';
import type { Body, Kept, KeptMode, Player } from '../sim/types.ts';
import { angleDiff } from '../sim/move.ts';
import type { Area } from '../sim/world/area.ts';
import { applyPose, restPose } from './anim.ts';
import { flashes } from './flashes.ts';
import { blockMaterial, presenceOf, type Cut } from './lighting.ts';
import { spoonAt, strokeOf } from './supper.ts';
import { Figure, outfitOf, personGeometry, PLAYER_OUTFIT, type Outfit } from './models/people.ts';
import { toolGeometry } from './models/tools.ts';
import { dress, SHOWN, wornGeometry } from './models/worn.ts';

/** Smooth ground height, so that steps are walked up rather than jumped. */
export function groundY(a: Area, x: number, y: number): number {
  const tx = Math.max(0, Math.min(a.w - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(a.h - 1, Math.floor(y)));
  return a.height[ty * a.w + tx]! / 2;
}

/** How far a struck figure is still jerked aside, 0 to 1. */
export const flinch = (sinceHit: number): number => Math.max(0, 1 - sinceHit / 0.16);

/** How brightly it lights up, 0 to 1. Blood, sound and the bar above its head say it as well. */
const hitFlash = (sinceHit: number): number => (flashes.steady ? 0 : flinch(sinceHit));

/** A raised arm glows red. A blow that has to be dodged glows in the colour of the Dodge button when it is lit. */
const WINDUP_COLOR = 0x8a3a14;
const SWEEP_COLOR = 0x9a7c26;

/** What water leaves of the colour of cloth, skin and hair. */
const DRY = new Color(0xffffff);
const WET = new Color(0xa6b5c8);

/** One drawn person or animal, made of a mesh and its bones: smooths position and turning, and chooses the pose. */
export class ActorView {
  readonly group = new Group();
  readonly pose = restPose();
  /** Must match the material that the figure is made with, or it would change shape when it lights up. */
  protected shadow = true;
  protected readonly cut: Cut = 'none';
  private lit: MeshLambertMaterial | null = null;
  private tool: Mesh | null = null;
  private tilt = 0;
  private toolItem: ItemId | null = null;
  private y: number | null = null;
  private yaw: number | null = null;
  private lastX = 0;
  private lastZ = 0;
  /** In sight, or only a moment ago. The figure, its health bar and the openings in the trees around it all go by this. */
  shown = true;
  /** Seconds out of sight, and how much of the figure is drawn, 0 to 1. Null before the first look. */
  private hidden = 0;
  private there: number | null = null;
  /** 0 to 1: how wet the clothes are. They get darker with it, and colder. */
  wet = 0;
  /** Seconds left of the dark shape, and how far the figure is one, 0 to 1. */
  private glimpse = 0;
  private shape = 0;

  constructor(readonly figure: Figure, private material: Material) {
    this.group.add(figure.mesh);
  }

  /**
   * Tells whether the player sees this one. It is there at once when it is first met, then comes and goes softly, and one that is out of
   * sight for less than `linger` seconds stays. What does not show costs no draw call and throws no shadow. Needs a material with the
   * `figure` cut.
   */
  show(seen: boolean, dt: number, linger = 0): void {
    this.hidden = seen ? 0 : this.hidden + dt;
    if (this.there === null) this.there = Number((this.shown = seen));
    else if (seen) this.shown = true;
    else if (this.hidden >= linger) this.shown = false;
    this.there = this.shown ? Math.min(1, this.there + dt / SIGHT.fadeIn) : Math.max(0, this.there - dt / SIGHT.fadeOut);
    this.glimpse = Math.max(0, this.glimpse - dt);
    // One that steps into the light out of its own shape takes on its colours rather than appearing twice.
    this.shape = this.there <= 0 && this.glimpse > 0 ? 1 : Math.max(0, this.shape - dt / SIGHT.fadeIn);
    this.figure.mesh.visible = this.presence > 0;
    this.figure.mesh.castShadow = this.shadow && this.there > 0.5;
  }

  /** Whether anything of it is on the screen, be it only its shape. */
  get drawn(): boolean {
    return this.figure.mesh.visible;
  }

  /** How much of it is drawn: the figure itself, or its shape for a moment. */
  private get presence(): number {
    const shape = Math.min(1, this.glimpse / GLIMPSE.fade, (GLIMPSE.time - this.glimpse) / GLIMPSE.fade);
    return Math.max(this.there ?? 1, this.glimpse > 0 ? Math.max(0.01, shape) : 0);
  }

  /** Shows its dark shape for a moment, if it cannot be seen. */
  loom(): void {
    if (!this.shown && this.glimpse <= 0) this.glimpse = GLIMPSE.time;
  }

  /**
   * Brightens the figure just after a hit, or steadily while it winds up for one (0 to 1), and draws it as far as it is there. Each figure
   * needs its own material for this, made when it first needs one; the shader is shared.
   */
  protected light(hitColor: number, windup = 0, windupColor = WINDUP_COLOR): void {
    const flash = hitFlash(this.pose.hurt);
    const { presence } = this;
    if (flash <= 0 && windup <= 0 && presence >= 1 && this.shape <= 0 && this.wet <= 0) {
      this.figure.mesh.material = this.material;
      return;
    }
    this.lit ??= blockMaterial(this.cut);
    presenceOf(this.lit).set(presence, this.shape);
    this.lit.color.copy(DRY).lerp(WET, this.wet);
    this.lit.emissive.setHex(flash > 0 ? hitColor : windupColor).multiplyScalar(flash > 0 ? flash : Math.max(0, Math.min(1, windup * 1.6)));
    this.figure.mesh.material = this.lit;
  }

  hold(item: ItemId | null): void {
    if (item === this.toolItem) return;
    this.toolItem = item;
    if (this.tool) {
      this.tool.removeFromParent();
      this.tool = null;
    }
    const g = item ? toolGeometry(item) : null;
    if (!g) return;
    this.tool = new Mesh(g, this.material);
    this.tool.castShadow = true;
    this.tool.frustumCulled = false;
    this.tool.position.set(0, -0.6, 0.06);
    this.tilt = item === 'bow' ? 0.2 : 1.35;
    this.figure.bones[4]!.add(this.tool);
    this.pose.holding = true;
  }

  protected act(): void {
    applyPose(this.figure, this.pose);
    if (this.tool) this.tool.rotation.x = this.tilt + this.pose.wrist;
  }

  /** Moves toward the body's drawn position. */
  place(a: Area, b: Body, alpha: number, dt: number): void {
    const x = b.prevX + (b.x - b.prevX) * alpha;
    const z = b.prevY + (b.y - b.prevY) * alpha;
    const target = groundY(a, x, z);
    this.y = this.y === null || Math.abs(target - this.y) > 2 ? target : this.y + (target - this.y) * Math.min(1, dt * 16);
    const yaw = Math.PI / 2 - b.facing;
    this.yaw = this.yaw === null ? yaw : this.yaw + angleDiff(yaw, this.yaw) * Math.min(1, dt * 18);
    this.group.position.set(x, this.y, z);
    this.group.rotation.y = this.yaw;
    const moved = Math.hypot(x - this.lastX, z - this.lastZ);
    this.lastX = x;
    this.lastZ = z;
    const v = dt > 0 && moved < 2 ? moved / dt : 0;
    this.pose.speed += (v - this.pose.speed) * Math.min(1, dt * 14);
    // Distance drives the stride, a little slower than life so that it reads at this size.
    this.pose.stride += Math.min(moved, 1) * 2.9;
    this.pose.time += dt;
    this.pose.hurt += dt;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.figure.dispose();
    this.lit?.dispose();
  }
}

/** Seconds that a small cough takes. */
const CLEARS = 0.7;

export class PlayerView extends ActorView {
  private readonly body: BufferGeometry;
  private readonly on = new Set<ItemId>();
  private masked = false;

  /** The body can be made ahead, because it takes long. It belongs to this view from then on. */
  constructor(material: Material, private readonly outfit = PLAYER_OUTFIT, body = personGeometry(outfit)) {
    super(new Figure(body, material, outfit), material);
    this.body = body;
  }

  /** Also the body itself, which is made for this one alone, with and without what it wears. */
  override dispose(): void {
    super.dispose();
    this.figure.mesh.geometry.dispose();
    this.body.dispose();
  }

  /** Puts on what is in the bag. That changes seldom, so the figure is made anew each time and stays one draw call. For the first picture of a game this is done ahead of it. */
  wear(p: Player, masked: boolean): void {
    let same = masked === this.masked;
    for (const id of SHOWN) {
      // Whoever lies there has let go of the lantern.
      const on = has(p.pack, id) && !(id === 'lantern' && p.defeated);
      if (on === this.on.has(id)) continue;
      same = false;
      if (on) this.on.add(id);
      else this.on.delete(id);
    }
    if (same) return;
    this.masked = masked;
    const { mesh } = this.figure;
    if (mesh.geometry !== this.body) mesh.geometry.dispose();
    const worn = wornGeometry(this.on, this.outfit, masked);
    mesh.geometry = worn ? dress(this.body, worn) : this.body;
  }

  private seen = false;

  /** Another game. */
  forget(): void {
    this.seen = false;
  }

  /** Wet and cold, so that it can be seen on them and not only read off the bar (GAME_DESIGN section 3). Somebody who has just been loaded in the rain is wet already. */
  chill(sim: Sim, { byFire, chilled }: Comfort, dt: number, still: boolean): void {
    const p = sim.state.player;
    if (!this.seen) this.wet = Number(chilled);
    this.seen = true;
    const by = chilled ? strength(sim) / SOAKS.wet : -1 / (byFire ? SOAKS.fire : SOAKS.air);
    this.wet = Math.max(0, Math.min(1, this.wet + by * dt));
    const aim = p.defeated ? 0 : shivering(p);
    this.pose.shiver += (aim - this.pose.shiver) * Math.min(1, dt * 3);
    if (this.pose.shiver < 0.01) this.pose.shiver = 0;
    this.pose.trembles = !still;
  }

  /** Seconds of a small cough that are left, before spores that they are not in yet. */
  private clears = 0;
  clearThroat(): void {
    this.clears = CLEARS;
  }

  sync(p: Player, a: Area, alpha: number, dt: number, { masked = false, cough = null, holdsBreath = false }: Partial<Pick<Sim, 'masked' | 'cough' | 'holdsBreath'>> = {}): void {
    this.place(a, p, alpha, dt);
    this.clears = Math.max(0, this.clears - dt);
    this.wear(p, masked);
    const act = p.act;
    const o = this.pose;
    o.swing = act ? Math.min(1, act.t / act.dur) : -1;
    let item: ItemId | null = p.weapon;
    if (act) {
      switch (act.kind) {
        case 'attack':
          item = act.weapon;
          o.swingKind = act.weapon === 'spear' ? 'thrust' : act.weapon === 'bow' ? 'shoot' : 'slash';
          break;
        case 'chop':
        case 'mine':
          item = bestTool(p, act.kind).item;
          o.swingKind = 'chop';
          break;
        case 'cut':
        case 'break':
          item = keyTo(p.pack, act.kind === 'cut' ? 'growth' : 'rubble');
          o.swingKind = 'chop';
          break;
        case 'force':
          item = null;
          o.swingKind = 'chop';
          break;
        case 'use':
          item = ITEMS[act.item].kind === 'gadget' ? act.item : null;
          o.swingKind = item ? 'slash' : 'eat';
          break;
        default:
          item = null;
          o.swingKind = 'reach';
      }
    }
    if (p.defeated) item = null;
    const at = act?.kind === 'station' ? act.station : null;
    const sits = at === 'rootSeat' && act?.done === true && !p.defeated;
    o.sits = Math.max(0, Math.min(1, o.sits + (sits ? dt : -dt) / SUPPER.sits));
    o.cranks = at === 'towerWinch' && !act!.done && act!.dur > 0 ? strokeOf(act!.t) : -1;
    if (o.cranks >= 0 || sits) o.swing = -1;
    this.hold(item);
    o.holding = item !== null;
    o.covers = holdsBreath;
    // Whoever still leans on the stick stands there bent over.
    o.cough = cough && !p.defeated ? cough.t : this.clears > 0 ? CLEARS - this.clears : -1;
    o.choking = cough ? 1 : 0.45;
    o.dodge = p.dodge ? Math.min(1, (p.dodge.t + alpha / 30) / DODGE.time) : -1;
    if (p.dodge) this.group.rotation.y = Math.atan2(p.dodge.dx, p.dodge.dy);
    o.down = p.defeated ? Math.min(1, o.down + dt * 1.6) : 0;
    this.act();
    this.light(0xc4402f);
  }
}

/** How far each of them bends, by what it is doing. */
const CROUCH: Partial<Record<KeptMode, number>> = { circle: 0.75, charge: 0.5, sweep: 0.5, recover: 0.9, hunt: 0.9, call: 0, wreck: 0.4 };

/** Seconds in which one of them lifts its head, and lets it sink again. */
const LIFT = 0.35;

/** Seconds in which a hand is put out, and taken back. */
const REACHES = 0.16;

/** How much of its fall a figure covers in a second. */
const FALL = 2.4;

/** The part of the swing that is shown after the blow has come down, over so many seconds. */
const BLOW = { quick: { time: 0.4, from: 0.3, to: 0.7 }, heavy: { time: 1.05, from: 0.02, to: 1 }, sweep: { time: 1.2, from: 0.02, to: 1 } };

/** Seconds until one that was hurt badly limps, and until it no longer does. */
const LIMP = 0.4;

const keptGeometries = new Map<Outfit, BufferGeometry>();
export function keptGeometry(outfit: Outfit): BufferGeometry {
  let g = keptGeometries.get(outfit);
  if (!g) keptGeometries.set(outfit, (g = personGeometry(outfit)));
  return g;
}

export class KeptView extends ActorView {
  protected override readonly cut = 'figure';
  /** How far the view is opened onto this one, in figure sizes. Grows while it winds up, because that is the player's cue to dodge, and after a hit. */
  open = 0;
  private readonly size: number;
  /** Its last blow was one all round. What it did before does not show from how it stands afterwards. */
  private swept = false;

  constructor(public readonly type: KeptType, material: Material, id = 0) {
    const outfit = outfitOf(type, id);
    super(new Figure(keptGeometry(outfit), material, outfit), material);
    this.pose.kept = true;
    this.size = outfit.scale ?? 1;
  }

  sync(k: Kept, sim: Sim, a: Area, alpha: number, dt: number): void {
    // The edge of a trunk comes and goes with every step, so that is bridged. The dark is not: someone is either in the light or not.
    this.show(sees(sim, k), dt, inSight(sim, k.x, k.y) ? SIGHT.linger : 0);
    this.place(a, k, alpha, dt);
    const o = this.pose;
    const def = KEPT[k.type];
    const p = sim.state.player;
    o.heavy = this.type === 'breaker';
    o.lift = Math.max(0, Math.min(1, o.lift + (k.mode !== 'down' && k.type !== 'warden' && lifted(sim) ? dt : -dt) / LIFT));
    const raised = k.mode === 'strike' || k.mode === 'sweep';
    if (raised) this.swept = k.mode === 'sweep';
    o.windup = raised ? k.t / (this.swept && def.sweep ? def.sweep : def).windup : -1;
    o.low = this.swept;
    o.limp = Math.max(0, Math.min(1, o.limp + (isWounded(k) && k.mode !== 'down' ? dt : -dt) / LIMP));
    // A little less for one that was hit than for one that strikes, who comes first if there are too many.
    const wide = this.size * (raised ? 1 : k.mode !== 'down' && o.hurt < SIGHT.struck ? 0.9 : 0);
    // Quick to open, slower to close, so that the trees do not flicker between two blows.
    this.open = this.open < wide ? Math.min(wide, this.open + this.size * dt * 10) : Math.max(wide, this.open - this.size * dt * 2.5);
    const blow = this.swept ? BLOW.sweep : o.heavy ? BLOW.heavy : BLOW.quick;
    o.swing = k.mode === 'recover' && k.t < blow.time ? blow.from + (k.t / blow.time) * (blow.to - blow.from) : -1;
    o.swingKind = this.swept ? 'sweep' : o.heavy ? 'slam' : 'slash';
    // It only ever goes down. The clock tells how far it had come before this view was made; later on it stands still for one that is
    // dragged, and starts again for one that dies.
    o.down = k.mode === 'down' ? Math.min(1, Math.max(o.down + dt * FALL, k.t * FALL)) : 0;
    o.stirs = k.mode === 'down' && !k.dead;
    // One that was sitting there already when somebody came in has not just sat down.
    o.sits = k.mode === 'sits' ? Math.min(1, Math.max(o.sits + dt / SUPPER.sits, k.t / SUPPER.sits)) : Math.max(0, o.sits - dt / SUPPER.sits);
    o.hand = Math.max(0, Math.min(1, o.hand + (k.mode === 'bars' && k.t < k.until ? dt : -dt) / REACHES));
    const spoon = spoonAt(sim, k, alpha * DT);
    o.spoon = spoon?.up ?? -1;
    o.high = spoon?.long ?? false;
    o.busy = k.mode === 'call' ? 'call' : k.mode === 'drag' ? 'drag' : k.mode === 'listen' || (k.mode === 'hunt' && k.t < k.until) ? 'grope' : 'none';
    o.crouch = CROUCH[k.mode] ?? (isPeaceful(k) ? 0.1 : k.hp < def.hp * 0.3 ? 0.8 : def.blind ? 0.7 : 0.1);
    const turn = angleDiff(k.facing, Math.atan2(p.y - k.y, p.x - k.x));
    // The blind do not look at anyone.
    o.look = def.blind || k.mode === 'flee' || k.mode === 'down' || k.mode === 'drag' ? 0 : Math.max(-1.1, Math.min(1.1, turn));
    this.act();
    this.light(0xa9b8ad, tells(sim.state.difficulty, 'glow') ? o.windup : 0, this.swept ? SWEEP_COLOR : WINDUP_COLOR);
  }
}
