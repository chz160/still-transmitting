import { ANIMALS } from '../data/animals.ts';
import { DT } from '../data/tuning.ts';
import { PLACE_IDS, PLACES, type CaveId } from '../data/places.ts';
import { BEACON } from '../data/beacon.ts';
import { BEACON_SCENE as RULE, beaconScene } from '../data/placeScenes.ts';
import type { Scene } from '../data/scenes.ts';
import { keepTold, readTold } from '../platform/told.ts';
import type { Sim } from '../sim/sim.ts';
import { isAngryMode } from '../sim/systems/animals.ts';
import { hardPressed } from '../sim/systems/danger.ts';
import { heightAt } from '../sim/world/area.ts';
import { toPlace } from '../sim/world/island.ts';
import { isSilent } from '../sim/systems/after.ts';
import { phase } from '../sim/systems/time.ts';
import type { AreaId, Input, SimEvent } from '../sim/types.ts';

/**
 * What `platform/told.ts` keeps: the beacon has been found and its scene is still to come, or has been; and somebody was carried into the Tidewell who had never gone in by its mouth. Each is written down by the
 * version that has the scenes, so a game in which it happened before that knows of none.
 */
const [WAITS, SEEN, CARRIED] = ['beacon found', 'beacon scene', 'carried into the tidewell'];

const CAVE_IDS = PLACE_IDS.filter((id): id is CaveId => PLACES[id].cave !== undefined);

/**
 * Decides when the scenes of the first time in a cave and at the beacon come (`data/placeScenes.ts`, and "The first time in a cave and at the beacon" in docs/DECISIONS.md). It only looks at the game. Which caves
 * somebody has been in stands in the game itself, on whichever phone it goes on.
 */
export class PlaceScenes {
  private sim: Sim | null = null;
  private said: string[] = [];
  /** The caves that somebody had been in before this tick. */
  private been = new Set<AreaId>();
  /** The one that the player has just come into for the first time. */
  private into: CaveId | null = null;
  /** Seconds since a button was last used, since they last walked, and that they have been near the mast. */
  private free = 0;
  private stood = 0;
  private near = 0;

  /** Another game, or the same one from a save. */
  private open(sim: Sim): void {
    if (sim === this.sim) return;
    Object.assign(this, { sim, said: readTold(sim.state.seed), into: null, free: 0, stood: 0, near: 0 });
    this.look(sim);
  }

  private look(sim: Sim): void {
    for (const id of CAVE_IDS) if (sim.state.caves[id]) this.been.add(id);
      else this.been.delete(id);
  }

  /** Play goes on after something else was open. */
  begin(): void {
    this.free = this.stood = this.near = 0;
  }

  /** Before each tick. */
  before(sim: Sim): void {
    this.open(sim);
    this.look(sim);
  }

  /** After it, with what happened in it. Returns the cave whose scene comes as soon as there is a picture of it. */
  after(sim: Sim, events: readonly SimEvent[]): CaveId | null {
    this.open(sim);
    for (const e of events) {
      if (e.type === 'found' && e.place === 'mast') this.keep(WAITS!);
      if (e.type === 'captured' && !this.been.has('tidewell')) this.keep(CARRIED!);
      if (e.type !== 'entered') continue;
      const { cave } = sim.area;
      // Nothing comes along through the mouth of a cave, and those who keep it stand where they always do. If ever somebody is after the player all the same, there is no scene, and no later one either.
      const first = cave && (!this.been.has(cave.id) || (cave.id === 'tidewell' && this.takes(CARRIED!)));
      this.into = first && !hardPressed(sim) && !sim.state.player.defeated ? cave.id : null;
    }
    return this.into;
  }

  /** The cave whose scene comes now, before anything else happens in there. Once. */
  arrives(sim: Sim): CaveId | null {
    this.open(sim);
    const { into } = this;
    this.into = null;
    return into !== null && sim.area.cave?.id === into ? into : null;
  }

  /** Whether the scene of the beacon may come soon, so that what it shows should be made. */
  expects(sim: Sim): boolean {
    this.open(sim);
    return !this.said.includes(SEEN!) && (this.said.includes(WAITS!) || !sim.state.known.found.includes('mast')) && toMast(sim) < RULE.prepare;
  }

  /** Before each tick, with what the player does in it. `busy` and `ready` as for the scene before a raid (`RaidScene.due`). True if the scene of the beacon comes now, and then never again. */
  atBeacon(sim: Sim, input: Input, busy: boolean, ready: boolean): boolean {
    this.open(sim);
    if (this.said.includes(SEEN!) || !this.said.includes(WAITS!)) return false;
    this.free = busy || input.action || input.dodge || input.quick || input.commands.length ? 0 : this.free + DT;
    this.stood = input.move.x || input.move.y ? 0 : this.stood + DT;
    this.near = toMast(sim) < RULE.within ? this.near + DT : 0;
    if (!this.near || !ready || this.free < RULE.hands || (this.stood < RULE.still && this.near < RULE.patience) || !isCalm(sim)) return false;
    this.keep(SEEN!);
    return true;
  }

  private takes(word: string): boolean {
    if (!this.said.includes(word) || this.said.includes(`${word}, back`)) return false;
    this.keep(`${word}, back`);
    return true;
  }

  private keep(word: string): void {
    if (this.said.includes(word)) return;
    this.said.push(word);
    keepTold(this.sim!.state.seed, [word]);
  }
}

/** The scene as it would be now, from where the player stands. */
export function sceneAtBeacon(sim: Sim): Scene {
  const { area, state: { player: p } } = sim;
  const mast = area.places.find((o) => o.id === 'mast')!;
  const up = (at: { x: number; y: number }) => heightAt(area, Math.floor(at.x), Math.floor(at.y)) / 2;
  return beaconScene([mast.x - p.x, mast.y - p.y], up(mast) - up(p), isSilent(sim) ? null : sim.seconds % BEACON.every, phase(sim) === 'dusk' || phase(sim) === 'night');
}

/** Metres to the edge of what stands at the beacon. */
function toMast({ area, state: { player: p } }: Sim): number {
  const mast = area.places.find((o) => o.id === 'mast');
  return mast ? toPlace(mast, p.x, p.y) : Infinity;
}

/** Nothing is after the player nor could be in a moment, and nobody is on their way who has signs that the scene would cover. */
function isCalm(sim: Sim): boolean {
  const { attention: { raid }, animals, arrows, kept, player: p } = sim.state;
  if (p.defeated || p.held || p.waking || p.act || p.dodge || p.striking || p.wants || p.sinceHurt < RULE.hurt || hardPressed(sim)) return false;
  // From dusk on it is told by a hum and a glow at the edge of the screen.
  if (raid && !raid.over) return false;
  const far = (o: { x: number; y: number }) => Math.hypot(o.x - p.x, o.y - p.y);
  if (arrows.some((o) => o.area === p.area) || kept.some((k) => k.area === p.area && k.mode !== 'down' && far(k) < RULE.kept)) return false;
  return !animals.some((an) => an.area === p.area && an.mode !== 'down' && (isAngryMode(an) || (ANIMALS[an.kind].fights && far(an) < RULE.boar)));
}
