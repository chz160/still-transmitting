import { DT } from '../data/tuning.ts';
import { Rng } from './rng.ts';
import type { AreaId, GameState, Input, SimEvent } from './types.ts';
import { getArea } from './world/world.ts';
import type { Area, MapNode } from './world/area.ts';
import { stepPlayer } from './systems/player.ts';
import { stepKept } from './systems/kept.ts';
import { stepDrops } from './systems/drops.ts';
import { stepArrows } from './systems/arrows.ts';
import { runCommands } from './systems/commands.ts';
import { Paths } from './path.ts';

/**
 * One running game. `state` is exactly what gets saved. Everything else is a cache that can be rebuilt from it.
 */
export class Sim {
  readonly rng: Rng;
  events: SimEvent[] = [];
  readonly paths = new Paths(this);

  constructor(public readonly state: GameState) {
    this.rng = new Rng(state.rng);
  }

  /** The area the player is in. Only this one is simulated. */
  get area(): Area {
    return getArea(this.state.player.area);
  }

  step(input: Input): void {
    const s = this.state;
    s.tick++;
    this.events = [];
    for (const b of [s.player, ...s.kept, ...s.arrows]) {
      b.prevX = b.x;
      b.prevY = b.y;
    }
    if (s.player.defeated) return;
    if (s.tick % 300 === 0) this.tidyNodes();
    runCommands(this, input);
    stepPlayer(this, input);
    stepKept(this);
    stepArrows(this);
    stepDrops(this);
  }

  emit(e: SimEvent): void {
    this.events.push(e);
  }

  id(): number {
    return this.state.nextId++;
  }

  /** The node on a tile if it is standing, else null. */
  nodeOn(area: Area, tile: number): MapNode | null {
    const i = area.nodeAt[tile];
    if (i === undefined || i < 0) return null;
    const change = this.state.nodes[area.id]?.[tile];
    // Reading must not change state: the renderer and HUD call this too. `tidyNodes` clears what has grown back.
    if (change?.back !== undefined && this.state.tick < change.back) return null;
    return area.nodes[i]!;
  }

  /** Forgets nodes that have grown back, so the save does not collect them. */
  private tidyNodes(): void {
    for (const map of Object.values(this.state.nodes)) {
      for (const [tile, c] of Object.entries(map)) if (c.back !== undefined && this.state.tick >= c.back) delete map[Number(tile)];
    }
  }

  nodeChange(area: AreaId, tile: number) {
    const map = (this.state.nodes[area] ??= {});
    const c = (map[tile] ??= {});
    if (c.back !== undefined && this.state.tick >= c.back) delete c.back;
    return c;
  }

  get seconds(): number {
    return this.state.tick * DT;
  }
}
