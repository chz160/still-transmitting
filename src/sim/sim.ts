import { LAYOUT, type Layout } from '../data/controls.ts';
import type { HazardId } from '../data/hazards.ts';
import { DAY_SIGHT } from '../data/light.ts';
import { NODES } from '../data/nodes.ts';
import { DT } from '../data/tuning.ts';
import { Rng } from './rng.ts';
import type { CaveId } from '../data/places.ts';
import type { AreaId, GameState, Input, NodeChange, SimEvent, Structure } from './types.ts';
import { getArea } from './world/world.ts';
import type { Area, MapNode } from './world/area.ts';
import { openRooms } from './systems/caves.ts';
import { stepFallen } from './systems/capture.ts';
import { stepDeeds } from './systems/deeds.ts';
import { stepPlayer } from './systems/player.ts';
import { prepareAnimals, stepAnimals } from './systems/animals.ts';
import { stepKept } from './systems/kept.ts';
import { stepFinale } from './systems/warden.ts';
import { isAway, stepAfter } from './systems/after.ts';
import { stepAway } from './systems/ending.ts';
import { stepDrops } from './systems/drops.ts';
import { stepArrows } from './systems/arrows.ts';
import { stepDecoys } from './systems/decoy.ts';
import { stepLight, type Lamp } from './systems/light.ts';
import { inTheWayOf, StructureMap, stepStructures } from './systems/structures.ts';
import { stepAttention } from './systems/attention.ts';
import type { Home } from './systems/home.ts';
import { stepHazards, wearsMask } from './systems/hazards.ts';
import type { Cough } from './systems/spores.ts';
import { stepNoise } from './systems/noise.ts';
import { stepRuins } from './systems/ruins.ts';
import { stepPlaces } from './systems/places.ts';
import { stepSignal } from './systems/signal.ts';
import { isBarred, stepPuzzles } from './systems/puzzles.ts';
import { stepNeeds } from './systems/needs.ts';
import { clearFor, stepWeather } from './systems/weather.ts';
import { runCommands } from './systems/commands.ts';
import type { StationAt } from './systems/crafting.ts';
import type { Walker } from './move.ts';
import { Paths } from './path.ts';
import { stepSupper } from './systems/supper.ts';

/**
 * One running game. `state` is exactly what gets saved. Everything else is a cache that can be rebuilt from it.
 */
export class Sim {
  readonly rng: Rng;
  events: SimEvent[] = [];
  readonly paths = new Paths(this);
  /** Fires and torches that burn somewhere in the world. Rebuilt from the structures, so not saved. */
  lamps: Lamp[] = [];
  /** Finished pieces that stand in the way, which is what a Breaker goes for. Rebuilt like the lamps. */
  breakables: Structure[] = [];
  /** Finished workbenches and drying racks, in the same way. A burning campfire is a lamp. */
  stations: StationAt[] = [];
  /** How far one sees by day, in metres. Fog shortens it, for the player and for everybody else. Worked out from the state, like the lamps, so not saved. */
  clearFor = DAY_SIGHT;
  /** How the picture is turned, if that is known. Every `Input` says it anew, so not saved. */
  view: number | null = null;
  /** Where the controls lie over it. In the same way. */
  layout: Layout = LAYOUT;
  /** The tick at which the player was last near each hazard, or had the mask on, so that words about it come only once in a while. And whether the mask is on. Neither changes anything, so not saved. */
  told: Partial<Record<HazardId | 'mask' | 'spores' | 'breath', number>> = {};
  masked: boolean;
  /** They hold their breath before spores that they may go through without the mask (`barredBy`). In the same way. */
  holdsBreath = false;
  /** They have gone into spores and cough. Like all that follows about spores it is not saved: see `Cough`. */
  cough: Cough | null = null;
  /** The way out of the spores that the stick was last pushed into, for as long as it has not pointed anywhere else since (`letGo`). */
  tried: { dx: number; dy: number } | null = null;
  /** The tick at which spores last took health from them (`SPORES.again`). */
  choked = -Infinity;
  /** Seconds that they have been leaning into some. */
  leans = 0;
  /** The tick at which they last took what was in a safe, for as long as the line about that is read (`reads`). A game that is loaded has no line on the screen, so not saved. */
  tookOut = -Infinity;
  /** How wet the bed of the Sump was in the last tick, as far as anybody goes another way for it (`stepWater`), and when somebody last stood at the edge of its pit. In the same way. */
  wet: number | null = null;
  brink = -Infinity;
  /** The lights of the cave with its power back, for as many lamps as have come on (`withRound`), and the rooms that those hang in. Rebuilt when that changes. */
  round: { id: CaveId; n: number; lamps: readonly Lamp[]; rooms: number; hot: boolean } | null = null;
  /** Where the player lives, or null. Rebuilt in the same way. */
  home: Home | null = null;
  /** What is built where. Fills the lists above. Call `refresh` after any change to `state.structures`. */
  readonly base = new StructureMap(this);

  constructor(public readonly state: GameState) {
    this.rng = new Rng(state.rng);
    this.clearFor = clearFor(this);
    this.base.refresh();
    this.paths.prepare(this.area);
    prepareAnimals(this.area);
    this.masked = wearsMask(this);
  }

  /** Whether something stands in the way on a tile that is not part of the map: what has been built, or somebody who lets nobody through. Him neither the Kept nor the player get past. */
  blocks(a: Area, tile: number, who: Walker): boolean {
    return this.base.blocks(a, tile, who) || isBarred(this, a, tile);
  }

  /** The area the player is in. Only this one is simulated. */
  get area(): Area {
    return getArea(this.state.player.area);
  }

  areaOf(id: AreaId): Area {
    return getArea(id);
  }

  step(input: Input): void {
    const s = this.state;
    this.events = [];
    // Between the choice and the way back nobody is there for whom time could pass.
    if (isAway(this)) return stepAway(this, input);
    s.tick++;
    this.view = input.view ?? null;
    this.layout = input.layout ?? LAYOUT;
    for (const b of [s.player, ...s.kept, ...s.animals, ...s.arrows]) {
      b.prevX = b.x;
      b.prevY = b.y;
    }
    if (s.player.defeated) return stepFallen(this, input);
    // The world stands still until they get up.
    s.player.waking = null;
    if (s.tick % 30 === 0) this.regrow();
    stepWeather(this);
    runCommands(this, input);
    stepPlayer(this, input);
    openRooms(this);
    stepPuzzles(this);
    stepSupper(this);
    stepHazards(this);
    stepStructures(this);
    stepLight(this);
    stepNeeds(this);
    stepDecoys(this);
    stepFinale(this);
    stepKept(this);
    stepRuins(this);
    stepAnimals(this);
    stepArrows(this);
    stepDrops(this);
    stepNoise(this);
    stepAttention(this);
    stepPlaces(this);
    stepSignal(this);
    stepDeeds(this);
    stepAfter(this);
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
    // Reading must not change state: the renderer and HUD call this too. Only `regrow` brings nodes back.
    const c = this.state.nodes[area.id]?.[tile];
    return c?.back === undefined && !c?.cleared ? area.nodes[i]! : null;
  }

  /** Brings back what is due, but never on top of someone or something built: a boulder returning around the player could trap them. */
  regrow(): void {
    const { tick, player, kept, animals, nodes } = this.state;
    for (const [id, map] of Object.entries(nodes) as [AreaId, Record<number, NodeChange>][]) {
      const area = getArea(id);
      const bodies = [player, ...kept, ...animals].filter((b) => b.area === id);
      for (const [key, c] of Object.entries(map)) {
        const tile = Number(key);
        if (c.back === undefined || tick < c.back) continue;
        const n = area.nodes[area.nodeAt[tile]!];
        if (n && bodies.some((b) => Math.hypot(b.x - n.x, b.y - n.y) < NODES[n.kind].radius + 1)) continue;
        if (n && inTheWayOf(this, id, n)) continue;
        delete map[tile];
        this.paths.changed(id);
      }
    }
  }

  nodeChange(area: AreaId, tile: number): NodeChange {
    const map = (this.state.nodes[area] ??= {});
    if (!map[tile]) this.paths.changed(area);
    return (map[tile] ??= {});
  }

  get seconds(): number {
    return this.state.tick * DT;
  }
}
