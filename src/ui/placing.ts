import { BUILD, PLACING, STRUCTURES, type StructureKind } from '../data/structures.ts';
import { DT } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import { isAngryMode } from '../sim/systems/animals.ts';
import { sees } from '../sim/systems/light.ts';
import { canPlace, contents, footprint, gapTo, type PlaceProblem } from '../sim/systems/structures.ts';
import type { Command, KeptMode, SimEvent, Structure, Turn } from '../sim/types.ts';

/** What the player has in hand to place with: a blueprint, or the crowbar for taking down. */
export type Tool = StructureKind | 'clear';

/** Where the outline is. */
export interface Spot {
  kind: StructureKind;
  /** North-west corner, in tiles. */
  x: number;
  y: number;
  rot: Turn;
  /** Why nothing can be placed there. */
  problem: PlaceProblem | null;
  /** What was marked out here a moment ago, so that this is no mistake yet. */
  fresh: boolean;
}

/** The place button as the thumb has it: went down since the last tick, and is down. */
export interface Thumb {
  pressed: boolean;
  held: boolean;
}

/** Modes in which one that is near does not want to fight. A Hollow that listens has heard nothing yet. */
const CALM: ReadonlySet<KeptMode> = new Set(['watch', 'retreat', 'flee', 'down', 'listen', 'lured']);

/** Whether the player needs both thumbs for a fight. What is hidden must not give itself away by this, unless it is already coming. */
export function hardPressed(sim: Sim): boolean {
  const p = sim.state.player;
  // A boar only once it is after the player: one that lives nearby must not keep them from building.
  if (sim.state.animals.some((an) => an.area === p.area && isAngryMode(an) && Math.hypot(an.x - p.x, an.y - p.y) < PLACING.fight)) return true;
  return sim.state.kept.some((k) => {
    if (k.area !== p.area || k.mode === 'down') return false;
    const d = Math.hypot(k.x - p.x, k.y - p.y);
    return (!CALM.has(k.mode) && !k.prey && d < PLACING.fight) || (d < PLACING.near && sees(sim, k));
  });
}

/** From 0 to 3: how a piece has to be turned so that its front looks at a player who looks this way. */
const facingBack = (facing: number): Turn => ((Math.round((facing * 2) / Math.PI) + 5) % 4) as Turn;

/**
 * Marking out and taking down: the outline that goes ahead of the player, and what the three buttons do with it. Knows nothing of the screen. It
 * reads the sim and answers with commands, one tick at a time, so that what a press does is what the outline showed.
 */
export class Placing {
  tool: Tool | null = null;
  rot: Turn = 0;
  /** Makes room for a fight. The tool stays in hand, and nothing can be placed. */
  waiting = false;
  /** Where the next piece would go. Null while waiting, or with another tool. */
  spot: Spot | null = null;
  /** What would be taken down. */
  piece: Structure | null = null;
  /** From 0 to 1: how far the button has been held for taking down. */
  progress = 0;
  /** The last press did nothing. Read and cleared by the screen. */
  refused = false;
  /** The thumb came up before the piece was down. */
  hasty = false;
  private calm = 0;
  private settle = 0;
  private laid: { x: number; y: number } | null = null;
  /** The thumb is laying a row. */
  private laying = false;
  /** The piece that the thumb went down for. */
  private meant = 0;

  /** The three buttons are there. */
  get on(): boolean {
    return this.tool !== null && !this.waiting;
  }

  /** The buttons have been there for long enough that a tap on them was meant for them. The same goes for those that come back. */
  get settled(): boolean {
    return this.settle <= 0;
  }

  start(sim: Sim, tool: Tool): void {
    this.tool = tool;
    this.hasty = false;
    this.spot = this.piece = null;
    this.rot = facingBack(sim.state.player.facing);
    this.waiting = hardPressed(sim);
    this.calm = 0;
    this.swap();
    this.aim(sim);
  }

  stop(): void {
    if (this.tool === null) return;
    this.tool = this.spot = this.piece = null;
    this.waiting = false;
    this.swap();
  }

  turn(sim: Sim): void {
    if (!this.on || this.tool === 'clear') return;
    this.rot = ((this.rot + 1) % 4) as Turn;
    this.aim(sim);
  }

  /** Lets go of the button without doing anything: a call came, or the phone was turned. */
  release(): void {
    this.laying = false;
    this.meant = this.progress = 0;
  }

  private swap(): void {
    this.settle = PLACING.settle;
    this.laid = null;
    this.release();
  }

  /** Call before each tick. Returns what the thumb asks for, to go with that tick. */
  step(sim: Sim, thumb: Thumb): Command | null {
    this.settle = Math.max(0, this.settle - DT);
    if (this.tool === null) return null;
    this.look(sim);
    if (this.waiting) return null;
    if (!thumb.held && this.progress > 0) this.refused = this.hasty = true;
    if (!thumb.held) this.release();
    // Acts on what the player saw when the thumb came down, and only then moves the outline on.
    const pressed = thumb.pressed && this.settled;
    return this.tool === 'clear' ? this.clear(sim, pressed, thumb.held) : this.mark(sim, pressed, thumb.held);
  }

  /** Call after each tick, and whenever the player may have moved: brings the outline to where the player looks now. */
  aim(sim: Sim): void {
    const { tool } = this;
    if (tool === null || this.waiting || sim.state.player.defeated) {
      this.spot = this.piece = null;
      return;
    }
    if (tool === 'clear') {
      const was = this.piece;
      this.piece = this.nearest(sim);
      if (this.piece?.id !== was?.id) this.hasty = false;
      return;
    }
    const { x, y } = this.ahead(sim, tool);
    if (this.laid && (this.laid.x !== x || this.laid.y !== y)) this.laid = null;
    this.spot = { kind: tool, x, y, rot: this.rot, problem: canPlace(sim, tool, x, y, this.rot), fresh: this.laid !== null };
  }

  /** Makes room as soon as somebody comes for the player, and takes its place again once they have been left alone for a while. */
  private look(sim: Sim): void {
    if (hardPressed(sim)) {
      this.calm = 0;
      this.wait();
    } else if (this.waiting && (this.calm += DT) >= PLACING.calm) {
      this.waiting = false;
      this.swap();
      this.aim(sim);
    }
  }

  onEvents(events: readonly SimEvent[]): void {
    // Whoever is hit out of the dark needs the dodge button too.
    if (this.tool !== null && events.some((e) => e.type === 'playerHurt')) {
      this.calm = 0;
      this.wait();
    }
  }

  private wait(): void {
    if (this.waiting) return;
    this.waiting = true;
    this.spot = this.piece = null;
    this.swap();
  }

  /** The tile in front of the player. It stays where it is until the player clearly aims at the next, or it would jump about under a thumb that is not quite steady. */
  private ahead(sim: Sim, kind: StructureKind): { x: number; y: number } {
    const p = sim.state.player;
    const { x1, y1 } = footprint(kind, 0, 0, this.rot);
    // As far as the edge of the square around the player, so that it is never the ground under their feet.
    const [c, s] = [Math.cos(p.facing), Math.sin(p.facing)];
    const along = (0.5 + x1 / 2 + PLACING.steady + 0.01) / Math.max(Math.abs(c), Math.abs(s));
    const corner = (at: number, size: number, was: number | undefined) => (was !== undefined && Math.abs(at - was - size / 2) <= 0.5 + PLACING.steady ? was : Math.floor(at - size / 2 + 0.5));
    const was = this.spot?.kind === kind ? this.spot : null;
    return { x: corner(p.x + c * along, x1, was?.x), y: corner(p.y + s * along, y1, was?.y) };
  }

  private mark(sim: Sim, pressed: boolean, held: boolean): Command | null {
    const { spot } = this;
    if (!spot || !(pressed || (held && this.laying))) return null;
    const { kind, x, y, rot } = spot;
    if (canPlace(sim, kind, x, y, rot)) {
      if (pressed) this.refused = true;
      return null;
    }
    if (STRUCTURES[kind].row) {
      this.laid = { x, y };
      this.laying = true;
    } else this.stop();
    return { type: 'place', kind, x, y, rot };
  }

  private nearest(sim: Sim): Structure | null {
    const p = sim.state.player;
    const at = { x: p.x + Math.cos(p.facing) * BUILD.reach, y: p.y + Math.sin(p.facing) * BUILD.reach };
    let best: Structure | null = null;
    let least = PLACING.clearWithin;
    for (const s of sim.state.structures) {
      if (s.area !== p.area || gapTo(s, p) > BUILD.reach) continue;
      // The same one as before, if it is a close call.
      const d = gapTo(s, at) - (s.id === this.piece?.id ? PLACING.steady * 2 : 0);
      if (d >= least) continue;
      least = d;
      best = s;
    }
    return best;
  }

  private clear(sim: Sim, pressed: boolean, held: boolean): Command | null {
    const s = this.piece;
    if (pressed) {
      this.release();
      if (!s) this.refused = true;
      else this.meant = s.id;
    }
    // Never on to the next one: that was not what the thumb went down for.
    if (!held || !s || s.id !== this.meant) {
      this.release();
      return null;
    }
    this.progress += DT / holdFor(sim, s);
    if (this.progress < 1) return null;
    this.release();
    return { type: 'dismantle', id: s.id };
  }
}

/** Seconds to hold the button for taking something down. Lines on the ground go at a tap, but nobody should lose what they have built to a slip. */
export const holdFor = (sim: Sim, s: Structure): number => (s.done ? PLACING.holdDone : Object.keys(s.put).length || contents(sim, s).length ? PLACING.hold : DT);
