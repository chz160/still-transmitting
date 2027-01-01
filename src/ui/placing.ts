import { BUILD, PLACING, STRUCTURES, type StructureKind } from '../data/structures.ts';
import { DT } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import { awayFor, hardPressed, isHit } from '../sim/systems/danger.ts';
import { canLift, canMove, type MoveProblem, type StayProblem } from '../sim/systems/relocate.ts';
import { canPlace, contents, footprint, gapTo, gateLine, gateTurn, isRuin, pieceById, type GateLine } from '../sim/systems/structures.ts';
import type { Command, SimEvent, Structure, Turn } from '../sim/types.ts';

export { hardPressed };

/** What the player has in hand to place with: a blueprint, the crowbar for taking down, or bare hands for moving. */
export type Tool = StructureKind | 'clear' | 'move';

/** Where the outline is. */
export interface Spot {
  kind: StructureKind;
  /** North-west corner, in tiles. */
  x: number;
  y: number;
  rot: Turn;
  /** Why nothing can be placed there. */
  problem: MoveProblem | null;
  /** What was marked out here a moment ago, so that this is no mistake yet. */
  fresh: boolean;
  /** What decides how it stands, if that is not the player: a gate goes by what is beside it. */
  by?: GateLine['by'] | undefined;
}

/** The place button as the thumb has it: went down since the last tick, and is down. */
export interface Thumb {
  pressed: boolean;
  held: boolean;
}

/** From 0 to 3: how a piece has to be turned so that its front looks at a player who looks this way. */
const facingBack = (facing: number): Turn => ((Math.round((facing * 2) / Math.PI) + 5) % 4) as Turn;

/**
 * Marking out, moving and taking down: the outline that goes ahead of the player, and what the three buttons do with it. Knows nothing of the screen. It
 * reads the sim and answers with commands, one tick at a time, so that what a press does is what the outline showed.
 */
export class Placing {
  tool: Tool | null = null;
  rot: Turn = 0;
  /** Where the next piece would go. Null while waiting, or with another tool. */
  spot: Spot | null = null;
  /** What would be taken down or picked up. */
  piece: Structure | null = null;
  /** Why that one cannot be picked up. */
  fixed: StayProblem | null = null;
  /** The piece that has been picked up, or null. Only the player's mind is on it: in the sim it stands where it stood until it is put down. */
  lifted: number | null = null;
  /** The one that was put down last, until the player goes on to another. */
  moved: number | null = null;
  /** From 0 to 1: how far the button has been held for taking down. */
  progress = 0;
  /** The last press did nothing. Read and cleared by the screen. */
  refused = false;
  /** The thumb came up before the piece was down. */
  hasty = false;
  /** For so many more seconds it says why the piece cannot be turned. */
  private saying = 0;
  /** For how many seconds it has been making room, or null. */
  private away: number | null = null;
  private settle = 0;
  private laid: { x: number; y: number } | null = null;
  /** The thumb is laying a row. */
  private laying = false;
  /** The piece that the thumb went down for. */
  private meant = 0;

  /** Makes room for a fight. The tool stays in hand, and nothing can be placed. */
  get waiting(): boolean {
    return this.away !== null;
  }

  /** The three buttons are there. */
  get on(): boolean {
    return this.tool !== null && !this.waiting;
  }

  /** The buttons have been there for long enough that a tap on them was meant for them. The same goes for those that come back. */
  get settled(): boolean {
    return this.settle <= 0;
  }

  /** There is something in hand that can be turned. */
  get turns(): boolean {
    return this.tool !== 'clear' && (this.tool !== 'move' || this.lifted !== null);
  }

  /** They have tapped on Turn, where it is not theirs to say how the piece stands. */
  get explains(): boolean {
    return this.saying > 0;
  }

  start(sim: Sim, tool: Tool): void {
    this.tool = tool;
    this.hasty = false;
    this.lifted = this.moved = null;
    this.spot = this.piece = null;
    this.rot = facingBack(sim.state.player.facing);
    this.away = awayFor(sim, null);
    this.swap();
    this.aim(sim);
  }

  stop(): void {
    if (this.tool === null) return;
    this.tool = this.spot = this.piece = this.lifted = null;
    this.away = null;
    this.swap();
  }

  /** What cancel does: leaves a piece that was picked up where it is, to choose another, or else puts the tool away. */
  back(sim: Sim): void {
    if (this.lifted === null) return this.stop();
    this.lifted = null;
    this.swap();
    this.aim(sim);
  }

  /** Returns whether it has been turned. */
  turn(sim: Sim): boolean {
    if (!this.on || !this.turns) return false;
    // A gate in line with its walls looks nearly the same from behind, so turning it around would seem to do nothing.
    if (this.spot?.by) {
      this.saying = PLACING.says;
      this.refused = true;
      return false;
    }
    this.rot = ((this.rot + 1) % 4) as Turn;
    this.aim(sim);
    return true;
  }

  /** Lets go of the button without doing anything: a call came, or the phone was turned. */
  release(): void {
    this.laying = false;
    this.meant = this.progress = 0;
  }

  private swap(): void {
    this.settle = PLACING.settle;
    this.saying = 0;
    this.laid = null;
    this.release();
  }

  /** Call before each tick. Returns what the thumb asks for, to go with that tick. */
  step(sim: Sim, thumb: Thumb): Command | null {
    this.settle = Math.max(0, this.settle - DT);
    this.saying = Math.max(0, this.saying - DT);
    if (this.tool === null) return null;
    this.look(sim);
    if (this.waiting) return null;
    if (!thumb.held && this.progress > 0) this.refused = this.hasty = true;
    if (!thumb.held) this.release();
    // Acts on what the player saw when the thumb came down, and only then moves the outline on.
    const pressed = thumb.pressed && this.settled;
    if (this.tool === 'clear') return this.clear(sim, pressed, thumb.held);
    if (this.tool === 'move') return pressed ? this.move(sim) : null;
    return this.mark(sim, pressed, thumb.held);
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
    if (tool === 'move') return this.aimMove(sim);
    const { x, y } = this.ahead(sim, tool);
    if (this.laid && (this.laid.x !== x || this.laid.y !== y)) this.laid = null;
    const line = tool === 'gate' ? gateLine(sim, sim.area, x, y) : null;
    const rot = gateTurn(line, this.rot);
    const was = this.spot;
    this.spot = { kind: tool, x, y, rot, problem: canPlace(sim, tool, x, y, rot), fresh: this.laid !== null, by: line?.by };
    if (!line || was?.x !== x || was.y !== y) this.saying = 0;
  }

  private aimMove(sim: Sim): void {
    const s = this.lifted === null ? null : pieceById(sim, this.lifted);
    if (s && s.area === sim.state.player.area) {
      const { x, y } = this.ahead(sim, s.kind);
      this.piece = null;
      this.spot = { kind: s.kind, x, y, rot: this.rot, problem: canMove(sim, s, x, y, this.rot), fresh: false };
      return;
    }
    // Broken meanwhile, or left behind on another map.
    if (this.lifted !== null) this.swap();
    this.lifted = this.spot = null;
    // What stands beside something that can be moved is hardly what they came for.
    this.piece = this.nearest(sim, (o) => !!STRUCTURES[o.kind].movable && !isRuin(o)) ?? this.nearest(sim);
    this.fixed = this.piece && canLift(sim, this.piece);
    if (this.piece?.id !== this.moved) this.moved = null;
  }

  /** Makes room as soon as somebody comes for the player, and takes its place again once they have been left alone for a while. */
  private look(sim: Sim): void {
    const was = this.waiting;
    this.away = awayFor(sim, this.away);
    if (this.waiting === was) return;
    this.swap();
    this.aim(sim);
  }

  onEvents(events: readonly SimEvent[]): void {
    // Only now is it down. Then the hands are free for the next.
    const put = this.tool === 'move' && events.find((e) => e.type === 'relocated');
    if (put) {
      this.lifted = this.spot = null;
      this.moved = put.id;
      this.swap();
    }
    // Whoever is hit out of the dark needs the dodge button too.
    if (this.tool === null || this.waiting || !isHit(events)) return;
    this.away = 0;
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
    // Whatever this press leads to is said now.
    this.saying = 0;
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

  /** The first press picks a piece up, the second puts it down. */
  private move(sim: Sim): Command | null {
    const { spot, piece, lifted } = this;
    if (lifted === null) {
      if (!piece || canLift(sim, piece)) this.refused = true;
      else {
        this.lifted = piece.id;
        this.rot = piece.rot;
        this.moved = null;
        // The same button puts it down, and the second half of a double tap must not.
        this.swap();
      }
      return null;
    }
    const s = pieceById(sim, lifted);
    if (s && spot && !canMove(sim, s, spot.x, spot.y, spot.rot)) return { type: 'relocate', id: lifted, x: spot.x, y: spot.y, rot: spot.rot };
    this.refused = true;
    return null;
  }

  private nearest(sim: Sim, may: (s: Structure) => boolean = () => true): Structure | null {
    const p = sim.state.player;
    const at = { x: p.x + Math.cos(p.facing) * BUILD.reach, y: p.y + Math.sin(p.facing) * BUILD.reach };
    let best: Structure | null = null;
    let least = PLACING.clearWithin;
    for (const s of sim.state.structures) {
      if (s.area !== p.area || !may(s) || gapTo(s, p) > BUILD.reach) continue;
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
