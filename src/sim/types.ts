import type { ItemId } from '../data/items.ts';
import type { Harvest, NodeKind } from '../data/nodes.ts';
import type { KeptType } from '../data/enemies.ts';
import type { NoiseKind } from '../data/noise.ts';
import type { Need, Region } from '../data/needs.ts';
import type { Barrier, PlaceId } from '../data/places.ts';
import type { RecipeId } from '../data/recipes.ts';
import type { RngState } from './rng.ts';

export type AreaId = 'test' | 'island' | 'tidewell' | 'rootcellar' | 'sump' | 'choir';

/** Menu actions. They travel in the same frame as movement, so the bot and a person act the same way. */
export type Command =
  | { type: 'equip'; item: ItemId | null }
  | { type: 'setQuick'; item: ItemId | null }
  | { type: 'use'; item: ItemId }
  | { type: 'drop'; item: ItemId; count: number }
  /** Moves a stack onto another place in the bag. The two merge if they can, or else change places. Places count from 0. */
  | { type: 'move'; from: number; to: number }
  | { type: 'craft'; recipe: RecipeId };

/** One frame of player intent. The only way anything outside the sim can affect it. */
export interface Input {
  /** World-axis direction with length 0 to 1 (joystick tilt). */
  move: { x: number; y: number };
  /** Context button held. */
  action: boolean;
  /** Pressed this frame. */
  dodge: boolean;
  quick: boolean;
  commands: Command[];
}

export const idleInput = (): Input => ({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });

export interface Body {
  id: number;
  area: AreaId;
  x: number;
  y: number;
  /** Position at the previous tick, for smooth drawing. */
  prevX: number;
  prevY: number;
  /** Radians; 0 faces +x, positive turns toward +y. */
  facing: number;
  vx: number;
  vy: number;
}

export interface Stack {
  item: ItemId;
  n: number;
  /** Seconds of use left, for things that burn out. */
  wear?: number;
}

export type PlayerAct =
  | { kind: 'attack'; t: number; dur: number; done: boolean; weapon: ItemId | null }
  | { kind: Harvest; t: number; dur: number; done: boolean; node: number }
  | { kind: 'use'; t: number; dur: number; done: boolean; item: ItemId }
  /** Drawing water. */
  | { kind: 'fill'; t: number; dur: number; done: boolean };

/** What the context button is on. It names the thing rather than pointing at it, because it is saved. */
export interface Aim {
  on: 'kept' | 'drop' | 'node' | 'water' | 'place';
  /** An id, the tile for a node, or the place in the list of the area's places. Water is all one, so it is always 0. */
  id: number;
}

/** Why something in reach cannot be done right now. */
export type Obstacle = 'bagFull' | 'noPick' | 'enoughWater' | Barrier;

/** What brought the player down. */
export type Cause = 'kept' | Need;

export interface Player extends Body {
  name: string;
  hp: number;
  stamina: number;
  /** Seconds since stamina was last spent. */
  rest: number;
  /** 100 is fed, watered and warm. */
  needs: Record<Need, number>;
  /** How bad each need was when the player was last told: 0 fine, 1 low, 2 empty. */
  warned: Record<Need, 0 | 1 | 2>;
  act: PlayerAct | null;
  /** Kept from tick to tick, so that the button does not flicker between two things that are about as near. */
  aim: Aim | null;
  /** The button has been down since a blow. Until it is let go it does not start on the trees when an enemy hops back. */
  striking: boolean;
  dodge: { t: number; dx: number; dy: number } | null;
  dodgeCd: number;
  /** Seconds of protection left after taking a hit. */
  grace: number;
  /** Seconds since anything last took health. */
  sinceHurt: number;
  /** Noise made this tick, as a radius in metres. */
  noise: number;
  pack: Stack[];
  weapon: ItemId | null;
  /** What the player has chosen for the quick button. Null, or something they have run out of, leaves the choice to `quickItem`. */
  quick: ItemId | null;
  /** To be eaten, drunk or put on as soon as the hands are free: the press came during a blow or a dodge. */
  wants: ItemId | null;
  defeated: boolean;
  /** Set with `defeated`. */
  cause: Cause | null;
}

export type KeptMode =
  | 'watch' // stand off and stare
  | 'retreat' // back away from an approaching player
  | 'circle' // in a fight, waiting for an opening
  | 'charge' // running in; may be a feint
  | 'strike' // wind-up and hit
  | 'recover' // open to a counter
  | 'evade' // hopping back out of reach
  | 'stagger' // was just hit
  | 'flee' // gone for now
  | 'down' // out of the fight: dead, or lying until an ally drags it away
  | 'lead' // a Caller keeping back while the others fight
  | 'call' // a Caller on the radio, bringing others in
  | 'fetch' // going to one that is down
  | 'drag' // pulling it away
  | 'listen' // a Hollow standing in the dark
  | 'hunt' // a Hollow on its way to what it heard
  | 'wreck'; // a Breaker on its way to a structure

export interface Kept extends Body {
  type: KeptType;
  hp: number;
  mode: KeptMode;
  /** Seconds in the current mode. */
  t: number;
  /** Mode-specific timer goal. */
  until: number;
  /** What it does after this mode, where that depends on how it got here. */
  next: 'circle' | 'charge' | 'evade';
  /** Circling direction. */
  spin: 1 | -1;
  feint: boolean;
  /** Grows while the player ignores it; decides when watching turns into a fight. */
  bold: number;
  /** Seconds the player has been chasing it. */
  chased: number;
  /** Points still to walk through, nearest first. */
  route: { x: number; y: number }[];
  /** Seconds before it may look for a new route. */
  plan: number;
  /** Seconds that something has kept it from moving. */
  stuck: number;
  /** Key in `state.groups`, or 0 for one on its own. */
  group: number;
  /** While down: nobody can help it any more. */
  dead: boolean;
  /** The downed one that it is fetching or dragging, or 0. */
  ward: number;
  /** The structure that it is about to hit, or 0 for the player. */
  prey: number;
  /** Where the last thing that it heard was. Only the blind go by this. */
  heard: { x: number; y: number } | null;
  /** Seconds since it heard anything. */
  quiet: number;
  /** Times that it can still call for others, and seconds until it may. */
  calls: number;
  callIn: number;
  /** Seconds that it goes on after whoever hit it, before it turns to structures again. */
  grudge: number;
}

/** Something that could be heard in the last tick. */
export interface Noise {
  kind: NoiseKind;
  x: number;
  y: number;
  /** How far it carries in metres. */
  radius: number;
  /** The body that it came from. */
  of: number;
}

/** Kept that came together. They fight together and lose their nerve together. */
export interface KeptGroup {
  size: number;
  /** How many of them have gone down, whether or not they were dragged away since. */
  down: number;
  /** Their nerve has gone. */
  broken: boolean;
  /** On a raid nothing makes them hesitate. */
  raid: boolean;
}

export interface Drop {
  id: number;
  area: AreaId;
  x: number;
  y: number;
  item: ItemId;
  n: number;
  /** Seconds before it can be collected, so that it visibly lands first. */
  delay: number;
  wear?: number;
  /** The button was pressed for it while it was still coming down, so it goes into the bag when it lands. */
  wanted?: true;
  /** The player has been told that the bag has no room for it. */
  left?: true;
  /** Put down on purpose, and the player has not stepped away from it since. Until then only the button picks it up again. */
  shed?: true;
}

export interface Arrow {
  id: number;
  area: AreaId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  left: number;
  damage: number;
}

/** What has changed about a map node, keyed by tile index. Untouched nodes are absent. */
export interface NodeChange {
  hp?: number;
  /** Tick when it grows back. Present means it is gone now. */
  back?: number;
}

/** What the survivors have seen of the island. */
export interface Known {
  /** The region that the player was last told they are in. Null before the first time. */
  region: Region | null;
  /** The squares of the map that have been looked at: one bit each, row by row, as hexadecimal digits. Empty for none. */
  seen: string;
  /** In the order in which they were found. */
  found: PlaceId[];
}

/** The whole save. Plain JSON only. */
export interface GameState {
  v: number;
  seed: number;
  rng: RngState;
  tick: number;
  nextId: number;
  player: Player;
  kept: Kept[];
  groups: Record<number, KeptGroup>;
  /** Tick at which the last blow lands that a Kept has raised its arm for. The next one has to leave room for a dodge. */
  blowAt: number;
  noises: Noise[];
  /** Until attention (#18): seconds without a Watcher on the test island, and without anybody on the real one. Null where nobody comes by themselves. */
  visits: { lull: number } | null;
  known: Known;
  drops: Drop[];
  arrows: Arrow[];
  nodes: Partial<Record<AreaId, Record<number, NodeChange>>>;
}

/** Things that just happened, for sound, particles and the HUD. Cleared every tick. */
export type SimEvent =
  | { type: 'step'; x: number; y: number; ground: number; loud: number }
  | { type: 'swing'; x: number; y: number }
  | { type: 'rummage'; node: number; kind: NodeKind; x: number; y: number; dx: number; dy: number }
  | { type: 'nodeHit'; node: number; kind: NodeKind; x: number; y: number; dx: number; dy: number; weak: boolean }
  | { type: 'nodeGone'; node: number; kind: NodeKind; x: number; y: number; dx: number; dy: number }
  | { type: 'pickup'; item: ItemId; n: number; x: number; y: number }
  | { type: 'refused'; why: Obstacle }
  | { type: 'keptHit'; id: number; x: number; y: number; dx: number; dy: number; damage: number; dead: boolean }
  | { type: 'keptSpot'; id: number; x: number; y: number }
  | { type: 'keptWindup'; id: number; x: number; y: number; seconds: number }
  | { type: 'keptStrike'; id: number; x: number; y: number; hit: boolean }
  | { type: 'keptFlee'; id: number; x: number; y: number }
  /** Running in. Real or not: nothing here says which. */
  | { type: 'keptCharge'; id: number; x: number; y: number }
  | { type: 'keptCall'; id: number; x: number; y: number; seconds: number }
  | { type: 'keptHear'; id: number; x: number; y: number }
  /** Down but alive. */
  | { type: 'keptDown'; id: number; x: number; y: number }
  | { type: 'keptDrag'; id: number; x: number; y: number }
  /** A whole group loses its nerve at once. */
  | { type: 'keptBreak'; x: number; y: number }
  | { type: 'playerHurt'; x: number; y: number; dx: number; dy: number; damage: number }
  | { type: 'dodge'; x: number; y: number }
  | { type: 'dodged'; x: number; y: number }
  | { type: 'shoot'; x: number; y: number }
  | { type: 'used'; item: ItemId }
  | { type: 'fill'; x: number; y: number }
  | { type: 'crafted'; item: ItemId; n: number }
  /** `next` is what the hand holds now. */
  | { type: 'burnedOut'; item: ItemId; next: ItemId | null }
  | { type: 'need'; need: Need; level: 1 | 2 }
  /** The player has come into another part of the island. */
  | { type: 'region'; region: Region }
  /** A landmark has been reached for the first time. */
  | { type: 'found'; place: PlaceId; x: number; y: number }
  | { type: 'defeat' };
