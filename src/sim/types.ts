import type { EndId } from '../data/after.ts';
import type { Errand, Stage, TraceKind } from '../data/attention.ts';
import type { Layout } from '../data/controls.ts';
import type { Difficulty } from '../data/difficulty.ts';
import type { AnimalKind } from '../data/animals.ts';
import type { ClueId } from '../data/clues.ts';
import type { ItemId } from '../data/items.ts';
import type { Harvest, NodeKind } from '../data/nodes.ts';
import type { KeptType } from '../data/enemies.ts';
import type { HazardId } from '../data/hazards.ts';
import type { NoiseKind } from '../data/noise.ts';
import type { Need, Region } from '../data/needs.ts';
import type { Barrier, CaveId, PlaceId } from '../data/places.ts';
import type { PersonId } from '../data/story.ts';
import type { LeverId, PartId, StationId, StationLabel, StepId } from '../data/puzzles.ts';
import type { RecipeId } from '../data/recipes.ts';
import type { StructureKind } from '../data/structures.ts';
import type { TalkId } from '../data/vale.ts';
import type { Blow, Stage as Phase } from '../data/warden.ts';
import type { Look } from '../data/survivors.ts';
import type { Weather } from '../data/weather.ts';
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
  | { type: 'craft'; recipe: RecipeId }
  /** Puts down a ghost, with its north-west corner on this tile. `canPlace` says beforehand whether that works. */
  | { type: 'place'; kind: StructureKind; x: number; y: number; rot: Turn }
  /** Takes a piece down, or a ghost away. */
  | { type: 'dismantle'; id: number }
  /** Puts a piece somewhere else, with all that is in it. `canMove` says beforehand whether that works. Until this comes, nothing about the piece has changed. */
  | { type: 'relocate'; id: number; x: number; y: number; rot: Turn }
  /** Puts one material into a damaged piece. The screen of a box needs this, because the button opens the box. */
  | { type: 'mend'; id: number }
  /** Puts one piece of wood on a fire. The page for cooking needs this, because the button opens that page. */
  | { type: 'feed'; id: number }
  /** Moves a stack, or part of it, from the bag into a storage box, and back. Places count from 0. */
  | { type: 'stash'; id: number; from: number; n?: number }
  | { type: 'fetch'; id: number; from: number; n?: number }
  /** Goes on as the next survivor. It does something only once it is over for this one, and is the only thing that does then. */
  | { type: 'next' }
  /** The player has had the journal open. What they found before that is not new any more. */
  | { type: 'noted' }
  /** What they tell the screen of the Tidewell: how many lamps burn, room by room, in the order of `ROUND.rooms`. */
  | { type: 'report'; count: number[] }
  /** The bell on the long table, by the four strokes that somebody has given it: long or short. */
  | { type: 'ring'; rhythm: boolean[] }
  /** A lever of the board in the Sump, or the wire around one of them. */
  | { type: 'pull'; lever: LeverId | 'wire' }
  /** Who is on shift, as somebody tells the screen in the pit who takes over from them. */
  | { type: 'relieve'; who: PersonId }
  /** The choice at the root, which is made once in a game (`ending.ts`). */
  | { type: 'choose'; end: EndId }
  /** They want to be led to the modulator. */
  | { type: 'seek' }
  /** The ending has been shown, or skipped. Then the game waits on the page after it, */
  | { type: 'left' }
  /** and from there they go back to the island. */
  | { type: 'return' }
  /** How hard it is from now on. It works at any time, also when it is over for this one. */
  | { type: 'difficulty'; to: Difficulty };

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
  /**
   * Where the camera stands around the player, in radians, as in `render/direction.ts`. Left out if the picture is not as wide as that of a phone held sideways.
   * Only for those who watch: they want to be seen.
   */
  view?: number;
  /** Where the controls lie over that picture, also only for them. Without it they take it to be the way it is at first. */
  layout?: Layout;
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

/** What a thief carries. Only things that do not wear out are ever taken. */
export interface Loot {
  item: ItemId;
  n: number;
}

/** Quarter turns. */
export type Turn = 0 | 1 | 2 | 3;

/** What the button does at a structure. */
export type WorkVerb = 'build' | 'repair' | 'feed' | 'hang' | 'take' | 'store' | 'sleep';

/** Something that was built, or its ghost. Everything that runs on time is kept as ticks, so that it goes on while time is skipped. */
export interface Structure {
  id: number;
  kind: StructureKind;
  area: AreaId;
  /** Tile of its north-west corner. */
  x: number;
  y: number;
  rot: Turn;
  /** Materials that are in it. */
  put: Partial<Record<ItemId, number>>;
  /** Until then it is a ghost: it does nothing and stops nobody. */
  done: boolean;
  /** Health. 0 for a ghost. */
  hp: number;
  /** It stands in the way now. That waits until nobody is inside it, so a piece can never close around someone. */
  solid: boolean;
  /** Campfire, standing torch: when it goes out. */
  burns?: number;
  /** Storage box. */
  box?: Stack[];
  /** Drying rack: when each piece of meat is dry. */
  hung?: number[];
  /** Water collector: how much is in it, and when that was worked out. */
  water?: number;
  since?: number;
  /** Snare: when it may catch something next. */
  next?: number;
  caught?: true;
  /** Spike trap: when it is ready again. */
  ready?: number;
  /** Storage box: what the Kept have taken out of it, until the player opens it. */
  taken?: Loot;
  /** What is left of somebody else's base, and the number of that survivor. Without it a piece belongs to the one who is alive. A ruined piece does nothing but stand there until it is whole again. */
  ruin?: number;
}

export type PlayerAct =
  | { kind: 'attack'; t: number; dur: number; done: boolean; weapon: ItemId | null }
  | { kind: Harvest; t: number; dur: number; done: boolean; node: number }
  | { kind: 'use'; t: number; dur: number; done: boolean; item: ItemId }
  | { kind: 'work'; t: number; dur: number; done: boolean; verb: WorkVerb; piece: number }
  /** Drawing water. */
  | { kind: 'fill'; t: number; dur: number; done: boolean }
  /** Starting a relay of the beacon, by its place in the list of the room. */
  | { kind: 'start'; t: number; dur: number; done: boolean; relay: number }
  /** Working at a station of a puzzle. */
  | { kind: 'station'; t: number; dur: number; done: boolean; station: StationId };

/** What the context button is on. It names the thing rather than pointing at it, because it is saved. */
export interface Aim {
  on: 'kept' | 'animal' | 'drop' | 'node' | 'water' | 'piece' | 'place' | 'pack' | 'clue' | 'journal' | 'relay' | 'vale' | 'root' | 'station';
  /** An id, the tile for a node, the number of the survivor for a journal, or the place in the list of the area's places, clues or relays, or that in `STATION_IDS`. Water is all one, a cave has one way out, and there is one Vale, so these are always 0. */
  id: number;
}

/** Why something in reach cannot be done right now. */
export type Obstacle = 'bagFull' | 'noPick' | 'enoughWater' | 'noWaterskin' | 'noMaterial' | 'rackFull' | 'tooEarly' | 'enemyNear' | 'enemyWaits' | 'fireLow' | 'onTheirWay' | 'tooWet' | Barrier;

/** What brought the player down. */
export type Cause = 'kept' | 'boar' | 'spores' | Need;

/** What a survivor has done, for the account of it that the next ones read (#30). The world keeps no record of who did what, so it is counted here. */
export interface Deeds {
  /** The tick from which on these are counted. Later than the landing only for somebody from a game of before this was counted: nothing may be claimed about the time until then. */
  since: number;
  /** Kept that they put down for good, animals that they killed, pieces that they finished building, nights that they slept through. */
  beaten: number;
  hunted: number;
  built: number;
  nights: number;
  /** In the order in which they first came there or did it. An opened barrier has the name of its map and its own. */
  regions: Region[];
  caves: CaveId[];
  read: ClueId[];
  opened: string[];
  /** The tick in which they woke in the cell, or by which they had, if that was before these were counted. Null for never. */
  taken: number | null;
  /** They have been out of there again. */
  out: boolean;
  /** The first piece that they finished, and when the first of the Kept fell to them. Null as long as there is none, or if nobody counted at that time. */
  first: { built: { kind: StructureKind; tick: number } | null; beaten: number | null };
  /** Raids that they lived through. `raided` as long as one is still going on. */
  raids: number;
  raided: boolean;
  /** Pieces of ruins that they made whole again, and the names of those whose ruins they have come to. */
  mended: number;
  ruins: string[];
}

export interface Player extends Body {
  name: string;
  look: Look;
  /** The how manieth survivor of this game this is, from 1. */
  nth: number;
  /** When and where the sea put them down. */
  ashore: { tick: number; x: number; y: number };
  deeds: Deeds;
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
  /** What the button was first used for since it went down, or `refused` or `nothing`, or `opened` after a box or cooking, `looked` after a clue, `slept` after a night and `moved` on another map. It does not go over to feeding a fire, cooking or finishing off a Kept by itself. */
  pressed: { verb: string; id: number } | null;
  dodge: { t: number; dx: number; dy: number } | null;
  dodgeCd: number;
  /** Seconds of protection left after taking a hit. */
  grace: number;
  /** Seconds since anything last took health, or since the fall. */
  sinceHurt: number;
  /** Seconds that the rain has fallen on the torch in their hand. Out of the rain it dries again. */
  soaked: number;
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
  /** This survivor has been taken to the cells once, so the next defeat is the last. */
  captured: boolean;
  /** They were carried off and have not been out since. Until then the Kept take them for caught, and no raid waits for them outside. */
  held: boolean;
  /** They lie in the cell and have not got up yet, and this is what brought them down. The page that explains it all goes by it, also after the game was closed. */
  waking: Cause | null;
  /** What was thrown down for them when they were taken, less what they have fetched since. Null once they have all of it back. */
  lost: Bag | null;
}

/** What only the Warden does (`systems/warden.ts`). Like the others he is also open (`recover`), caught in a relay (`stagger`) and beaten (`down`). */
export type WardenMode =
  | 'rooted' // hangs on the root, until somebody comes near
  | 'wake' // getting up, or going from one phase to the next: nothing hurts him
  | 'back' // on his way to the root again, because nobody is there any more
  | 'stalk' // going after somebody, or in the dark after what he hears
  | 'swing' // the four blows, each from its first sign until it lands
  | 'slam'
  | 'burst'
  | 'brace' // about to run
  | 'rush'; // running
export type KeptMode =
  | WardenMode
  | 'guard' // at its post in a cave, until it sees or hears somebody
  | 'watch' // stand off and stare
  | 'retreat' // back away from an approaching player
  | 'circle' // in a fight, waiting for an opening
  | 'charge' // running in; may be a feint
  | 'strike' // wind-up and hit
  | 'sweep' // the same for a blow all round, which only a dodge avoids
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
  | 'wreck' // a Breaker on its way to a structure
  | 'scout' // going round the base
  | 'probe' // on its way to knock on a wall, or at a box
  | 'lured' // going to see what rattles
  | GuestMode;
/** What only those do who are called to a table, and the one who calls them (`systems/supper.ts`). */
export type GuestMode =
  | 'bars' // in a doorway, and lets nobody through
  | 'comes' // on its way to the long table
  | 'sits' // at it, or getting up from it
  | 'goes'; // on its way back from there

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
  /** Grows while the player ignores it; decides when watching turns into a fight. From then on the seconds that a light or walls have kept it from the player; decides when it gives up. */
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
  /** The structure that it is on its way to or about to hit, or 0 for the player. */
  prey: number;
  /** Structures that it could not get to, and the tick until which it leaves them alone. */
  spared?: { id: number; until: number }[];
  /** Where the last thing that it heard was. Only the blind go by this. */
  heard: { x: number; y: number } | null;
  /** Seconds since it heard anything. */
  quiet: number;
  /** Times that it can still call for others, and seconds until it may. */
  calls: number;
  callIn: number;
  /** Seconds that it goes on after whoever hit it, before it turns to structures again. */
  grudge: number;
  /** Its place at the long table, by its number (`seatsOf`). */
  seat?: number;
  /** Where it keeps guard. While it hears nothing it stays near there. */
  post?: { x: number; y: number };
  /** What it carries off. It drops that when it goes down. */
  loot?: Loot;
  /** It has gone after a decoy once, and does not do so again. */
  wise?: true;
  /** The number of the survivor in whose ruin it lives. Gone as soon as it has been driven out of there. */
  ruin?: number;
}

/** The three that a Kept has too mean the same: an arm or a head is up, it is open to a counter, it is out of the fight. */
export type AnimalMode =
  | 'feed' // eats, and strolls from time to time
  | 'alert' // stands still and stares at what it noticed
  | 'flee'
  | 'stagger' // was just hit
  | 'hunt' // an angry one trotting after the player
  | 'strike' // scraping the ground before it charges
  | 'charge' // running, in a straight line
  | 'recover' // panting
  | 'down'; // dead

/** What an animal is afraid of. */
export type Fright = 'player' | 'noise' | 'kept';

export interface Animal extends Body {
  kind: AnimalKind;
  hp: number;
  mode: AnimalMode;
  /** Seconds in this mode, and a goal for them where the mode has one. */
  t: number;
  until: number;
  /** Where it lives. */
  home: { x: number; y: number };
  /** Where that is what it stares at or runs from. */
  from: { x: number; y: number } | null;
  fright: Fright;
  /** The way that it walks or runs, in radians, or null while it stands. */
  way: number | null;
  /** Seconds before it looks for another one. */
  steer: number;
  /** Seconds that something has kept it from moving. */
  stuck: number;
  /** Seconds that it has stared at the player, or gone after them without an open way to them. */
  nerve: number;
  /** Seconds that it goes on after the player. */
  angry: number;
  /** Seconds that it still leaves the player alone after giving up on them, unless they hurt it or come to where it can charge. */
  spares: number;
  /** A charge can hit only once, dodged or not. */
  struck: boolean;
}

/** Something that could be heard in the last tick. */
export interface Noise {
  kind: NoiseKind;
  x: number;
  y: number;
  /** How far it carries in metres. */
  radius: number;
  /** The body that it came from, or 0. */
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
  /** What they do before they turn to the player: around this place, whose outermost piece is `r` from the middle, until this tick, with so many flags or blows left. */
  errand?: { do: Errand; x: number; y: number; r: number; until: number; left: number };
}

/** How interested the Kept are. Never shown to the player, who has to read it from the signs. */
export interface Attention {
  /** 0 to 100. */
  value: number;
  /** What the Kept do about it. It follows the value at dusk and at dawn only. */
  stage: Stage;
  /** The dusk or dawn at which that was last decided, counted from the beginning. */
  turned: number;
  /** Where the last loud noise came from. */
  loud: { area: AreaId; x: number; y: number } | null;
  /**
   * The raid of this night, or null. They come at a tick, from a direction, and are this group once they are there. One that is `over` stays until dawn.
   * `since` is the tick from which on its signs grow. `left` are those who are still after a player who slipped away from them into a cave.
   */
  raid: { since: number; at: number; from: number; group: number; over: boolean; left?: KeptType[] } | null;
  /** Somebody has got to the base or come for the sleeper since the last turn. Whoever really came leaves their own signs, and nobody else's are added. */
  came: boolean;
}

/** Something that the Kept have left on the ground. */
export interface Trace {
  kind: TraceKind;
  area: AreaId;
  x: number;
  y: number;
  /** Radians, like `Body.facing`. */
  facing: number;
  /** The tick at which it is gone. */
  until: number;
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
  /** Put down on purpose. Walking over it never picks it up again, only a press of the button that is meant for it. */
  shed?: true;
}

/** Everything that a survivor carried, in one heap that is taken up at once. What was thrown down for a captive, and what lies beside the dead. */
export interface LostPack {
  id: number;
  area: AreaId;
  x: number;
  y: number;
  pack: Stack[];
  /** What was in the hand and on the quick button. */
  weapon: ItemId | null;
  quick: ItemId | null;
  /** Somebody has been at it since the last pack was put there: this is the rest. It is looted when the living one dies. */
  opened?: true;
}

/** What one survivor has in a heap (`LostPack`, by its id). Those who are brought to the same cell share one, so the heap alone does not say whose things they are. */
export interface Bag {
  pack: number;
  carried: Stack[];
}

/** Somebody who came before. The remains, the ruin and the journal go by this. */
export interface Fallen {
  nth: number;
  name: string;
  look: Look;
  ashore: Player['ashore'];
  /** The tick in which it was over, and what brought that about. */
  until: number;
  cause: Cause;
  /** Where the remains lie. Somebody with nothing but their hands can always get there, so it may be a few steps from where they fell. */
  area: AreaId;
  x: number;
  y: number;
  /**
   * All that was theirs, by the heap that it was left in: first what they had with them, which lies with the remains, then what they never fetched from the cell. Empty if there was
   * nothing. A heap is there for as long as nobody has taken all of it.
   */
  bags: Bag[];
  /** The region that they came ashore in, and the one that they fell in. Null for under the ground, and for somebody of whom an older game did not write it down. */
  shore: Region | null;
  region: Region | null;
  /** Their base, if they had finished anything that still stood: its middle, how far it reached, and what stood there in the end, each kind once. What is left of it is in `structures`, with their number. */
  home: { area: AreaId; x: number; y: number; r: number; region: Region; kinds: StructureKind[] } | null;
  /** What stands there now. Null if they had none. */
  left: 'ruin' | 'grave' | null;
  /** The Kept who live in the ruin and have not been driven out, whether they are about at the moment or not. */
  dwellers: KeptType[];
  /** Where their journal lies: in the ruin, at the grave marker, or beside the remains of somebody who had no base. Once somebody has `read` it, the map shows the remains. */
  journal: { area: AreaId; x: number; y: number; read: boolean };
  /** What they had on their ring. It went back to where it belongs. */
  ring: PartId[];
  deeds: Deeds;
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
  /** It has gone through somebody whom nothing hurts. */
  through?: true;
}

/** A rattling tin that was thrown or let fall. */
export interface Decoy {
  id: number;
  area: AreaId;
  /** Where it lies, or will come down. */
  x: number;
  y: number;
  /** The hand that it left. */
  from: { x: number; y: number };
  /** Seconds that it is still in the air, and that it will rattle after that. */
  air: number;
  left: number;
  /** Blows of the blind that it still takes. */
  blows: number;
  /** The player has been told what comes of it: that somebody goes there, or that nobody does. */
  told: boolean;
}

/** What has changed about a map node, keyed by tile index. Untouched nodes are absent. */
export interface NodeChange {
  hp?: number;
  /** Tick when it grows back. Present means it is gone now. */
  back?: number;
  /** The name of a barrier that is open. It stays that for good, for whoever comes after as well. */
  cleared?: string;
}

/** What went on around someone who slept: fires that went out, water that ran together, meat that got dry, hares that were caught. */
export interface Night {
  fires: number;
  water: number;
  meat: number;
  hares: number;
}

/** The weather of the island. */
export interface Sky {
  now: Weather;
  /** The ticks at which it began and at which it ends. With null it stays. */
  since: number;
  until: number | null;
  /** What comes after it, once that is decided. */
  next: Weather | null;
  /** Spells that have passed. The dice of each go by its number. */
  turn: number;
}

/** What the survivors have seen of the island. */
export interface Known {
  /** The region that the player was last told they are in. Null before the first time. */
  region: Region | null;
  /** The squares of the map that have been looked at: one bit each, row by row, as hexadecimal digits. Empty for none. */
  seen: string;
  /** In the order in which they were found. */
  found: PlaceId[];
  /** What was looked at in the caves, in the same order. The journal lists it. */
  clues: ClueId[];
}

/** What is different in a cave since somebody was there, besides what lies about in it and what stands on its map. */
export interface CaveState {
  /** The rooms that somebody has been in: one bit each, by the digit of the room in the plan. */
  rooms: number;
  /** What has been laid out there. From then on it is a thing like any other, wherever it is. */
  laid: ItemId[];
}

/** How far somebody has got with the puzzle of a cave. It belongs to the world. What the seed decides is worked out from it and not kept here. */
export interface PuzzleState {
  /** The tick at which each step was done. */
  steps: Partial<Record<StepId, number>>;
  /** Stations that somebody has laid a hand on, for the marks on the map and for the journal. */
  seen: StationId[];
  /** Seconds of play since the last step, as `HINT_AFTER` counts them, and the day on which somebody was last at a station. */
  idle: number;
  day: number;
  /** What somebody has looked at, as bits. In the Tidewell one for each lamp since it burns, in the order in which they come on. All else is in `NOTED`. */
  noted: number;
  /** What it guards stands open, whatever the steps say: it did in a game from before there were puzzles. */
  open: boolean;
  /** Who gave the last answer, as the screen says it. */
  by: string | null;
}

/** What has happened in the last room of the Choir. It belongs to the world, so whoever comes next goes on from there. */
export interface Finale {
  /** The phase of the Warden that somebody has reached: 0 as long as nobody has woken him, 4 once he is beaten. */
  stage: Phase;
  /** Whose entrance has been shown. In the game and not on the phone, because it happens once in this world, and a lost fight or a move to another phone must not bring it again. */
  met: ('vale' | 'warden')[];
  /** What Vale has said, each once, the last of them at the end. */
  talks: TalkId[];
  /** In the dark phase, until which tick each relay runs. Empty at any other time, when all of them do. */
  relays: number[];
  /** They have asked to be led to the modulator. Only for this survivor. */
  seeks: boolean;
  /** What somebody has decided at the root, or null. It is never taken back. */
  end: End | null;
}

export interface End {
  choice: EndId;
  tick: number;
  /** Whose choice it was. By name as well, because those of long ago are forgotten. */
  by: { nth: number; name: string };
  /** `leaving`: the ending has not been shown to its end. `away`: it has, and nobody is on the island. In both the world stands still. `back`: the game goes on. */
  at: 'leaving' | 'away' | 'back';
  /** The last survivor who knows of it. */
  told: number;
}

/** Visitors have given up on the player in this night (`systems/keptLeave.ts`). Of no meaning any more from the tick `until` on, which is at dawn. */
export interface GaveUp {
  /** Where the player was. */
  x: number;
  y: number;
  until: number;
  /** Nobody else comes by themselves. That ends when the player goes out into the dark. */
  quiet: boolean;
  /** They have told the others of the fire, which they do once in a night. */
  told: boolean;
}

/**
 * The whole save. Plain JSON only. Any change to a field, here or in a type that is used here, needs a new `SAVE_VERSION`: see "Saves" in
 * docs/ARCHITECTURE.md. A test fails otherwise.
 */
export interface GameState {
  v: number;
  seed: number;
  rng: RngState;
  tick: number;
  nextId: number;
  /** How much is shown, and how often somebody only watches (`data/difficulty.ts`). It belongs to the world, so the next survivor has it as well. */
  difficulty: Difficulty;
  player: Player;
  kept: Kept[];
  groups: Record<number, KeptGroup>;
  /** Those on the whole island. Only the ones near the player move. */
  animals: Animal[];
  /** Those that were killed, and the tick at which others may take their place. */
  gone: { kind: AnimalKind; back: number }[];
  /** Tick at which the last blow lands that a Kept or a boar has begun. The next one has to leave room for a dodge. */
  blowAt: number;
  noises: Noise[];
  weather: Sky;
  /** `lull`: seconds without anybody about, or on the test island without a Watcher. Null where nobody comes by themselves. */
  visits: { lull: number; gaveUp: GaveUp | null } | null;
  /** The tick until which nobody new comes, because the player has just come out from under the ground. Of no meaning once it has passed. */
  quiet: number;
  attention: Attention;
  traces: Trace[];
  known: Known;
  drops: Drop[];
  packs: LostPack[];
  /** Those who came before, the last of them at the end. Only so many are remembered (`REMEMBERED`). */
  fallen: Fallen[];
  arrows: Arrow[];
  decoys: Decoy[];
  structures: Structure[];
  nodes: Partial<Record<AreaId, Record<number, NodeChange>>>;
  /** Those that somebody has been in. */
  caves: Partial<Record<AreaId, CaveState>>;
  /** How the story is told. `next` is the tick at which the signal of the beacon is due, `heard` whether anybody has heard it, and `noted` how many of `known.clues` the journal has shown. */
  story: { next: number; heard: boolean; noted: number };
  /** The day in whose night somebody last came to the sleeper, or 0. They come once in a night at most. */
  woken: number;
  finale: Finale;
  /** Those that somebody has begun. */
  puzzles: Partial<Record<AreaId, PuzzleState>>;
  /** What is on the ring, or fitted where it was wanted. What is in neither is where it belongs. */
  parts: Partial<Record<PartId, 'held' | 'fitted'>>;
  /** The beacon's note is thin from one tick until another, or null. `gone`: it is not there at all. */
  thin: { from: number; until: number; gone: boolean } | null;
  /** The last time that the bell in the Rootcellar has called them to the table: on which day, and from one tick until another. */
  supper: { day: number; from: number; until: number } | null;
  /**
   * What moves by itself in the Sump. `up`: the levers that are up. `mast`: the tick at which its lever goes up again, or null while it is up. `water`: how high it stood when a pump or the sluice last changed, in metres
   * on the map, and when that was. Where it stands now follows from these (`systems/water.ts`).
   */
  sump: { up: LeverId[]; mast: number | null; water: { from: number; since: number } };
}

/** Things that just happened, for sound, particles and the HUD. Cleared every tick. */
export type SimEvent =
  | { type: 'step'; x: number; y: number; ground: number; loud: number }
  | { type: 'swing'; x: number; y: number }
  | { type: 'rummage'; node: number; kind: NodeKind; x: number; y: number; dx: number; dy: number }
  | { type: 'nodeHit'; node: number; kind: NodeKind; x: number; y: number; dx: number; dy: number; weak: boolean }
  | { type: 'nodeGone'; node: number; kind: NodeKind; x: number; y: number; dx: number; dy: number }
  | { type: 'pickup'; item: ItemId; n: number; x: number; y: number }
  /** `item` is the material that is missing. */
  | { type: 'refused'; why: Obstacle; item?: ItemId }
  /** The bag had no room for some of what came out of a piece. It lies on the ground there. */
  | { type: 'spilled' }
  | { type: 'placed'; id: number; kind: StructureKind; x: number; y: number }
  /** The player has put a piece somewhere else. `x`, `y` is where it stands now. */
  | { type: 'relocated'; id: number; kind: StructureKind; x: number; y: number }
  /** The button did its work at a structure. `done` means that this finished it. */
  | { type: 'worked'; verb: WorkVerb; id: number; kind: StructureKind; x: number; y: number; done: boolean }
  /** The screen of a storage box should open. `taken` is what somebody has carried off since the last time. */
  | { type: 'openBox'; id: number; taken?: Loot }
  /** The recipes should open, with this one chosen: the button was pressed at a fire. */
  | { type: 'openCook'; id: number; recipe: RecipeId }
  /** `knock` is a blow of those who only try the walls. */
  | { type: 'pieceHit'; id: number; kind: StructureKind; x: number; y: number; dx: number; dy: number; damage: number; knock?: true }
  /** That blow has left it so weak that the next few bring it down. */
  | { type: 'pieceGives'; id: number; kind: StructureKind; x: number; y: number }
  /** Taken down by the player, or broken. */
  | { type: 'pieceGone'; id: number; kind: StructureKind; x: number; y: number; broken: boolean }
  /** A spike trap went off under someone. */
  | { type: 'sprung'; id: number; x: number; y: number }
  /** `bark` if it was the Warden and only met the root on him. */
  | { type: 'keptHit'; id: number; x: number; y: number; dx: number; dy: number; damage: number; dead: boolean; trap?: true; bark?: true }
  | { type: 'keptSpot'; id: number; x: number; y: number }
  /** `sweep`: this one has to be dodged. */
  | { type: 'keptWindup'; id: number; x: number; y: number; seconds: number; sweep?: true }
  | { type: 'keptStrike'; id: number; x: number; y: number; hit: boolean; sweep?: true }
  | { type: 'keptFlee'; id: number; x: number; y: number }
  /** One, and everybody with it, has had enough of somebody whom they cannot get at. They go away for the night. */
  | { type: 'keptLeave'; id: number; x: number; y: number; told: boolean }
  /** Running in. Real or not: nothing here says which. */
  | { type: 'keptCharge'; id: number; x: number; y: number }
  | { type: 'keptCall'; id: number; x: number; y: number; seconds: number }
  | { type: 'keptHear'; id: number; x: number; y: number }
  /** Down but alive. */
  | { type: 'keptDown'; id: number; x: number; y: number }
  | { type: 'keptDrag'; id: number; x: number; y: number }
  /** A whole group loses its nerve at once. */
  | { type: 'keptBreak'; x: number; y: number }
  /** One that watches has come near enough to be seen. A twig goes. */
  | { type: 'keptNear'; id: number; x: number; y: number }
  /** They talk among themselves: clicks while they look round, two notes before they try the walls. */
  | { type: 'keptSignal'; id: number; x: number; y: number; about: Errand }
  /** A survey flag has been put up. */
  | { type: 'flagged'; x: number; y: number }
  | { type: 'stolen'; id: number; x: number; y: number }
  /** A raid has come. */
  | { type: 'raid'; x: number; y: number }
  | { type: 'animalHit'; id: number; kind: AnimalKind; x: number; y: number; dx: number; dy: number; damage: number; dead: boolean }
  /** It has looked up. */
  | { type: 'animalAlert'; id: number; kind: AnimalKind; x: number; y: number; why: Fright }
  /** It runs. One for a whole herd. */
  | { type: 'animalBolt'; id: number; kind: AnimalKind; x: number; y: number; why: Fright }
  | { type: 'animalWindup'; id: number; x: number; y: number; seconds: number }
  | { type: 'animalCharge'; id: number; x: number; y: number }
  /** The end of a charge: at the player, at something solid, or after a run that hit nothing. */
  | { type: 'animalStop'; id: number; x: number; y: number; at: 'player' | 'wall' | null }
  | { type: 'playerHurt'; x: number; y: number; dx: number; dy: number; damage: number }
  | { type: 'dodge'; x: number; y: number }
  | { type: 'dodged'; x: number; y: number }
  /** `left` arrows are still in the bag. */
  | { type: 'shoot'; x: number; y: number; left: number }
  | { type: 'used'; item: ItemId }
  /** A decoy has left the hand. */
  | { type: 'thrown'; x: number; y: number }
  /** It rattles, once for each time that this is heard. */
  | { type: 'rattle'; id: number; x: number; y: number }
  /** Something has struck it: a Hollow, or a foot that puts an end to it. */
  | { type: 'decoyHit'; id: number; x: number; y: number; broken: boolean }
  /** One of them that can see goes to look. */
  | { type: 'keptLured'; id: number; x: number; y: number }
  /** Somebody in sight goes to a decoy, one of the blind perhaps. Said once for each, unless `unmoved` was. */
  | { type: 'fooled' }
  /** Those in sight who hear it have no use for it, and nobody is left who might still go. Never for a decoy that `fooled` was said about, nor the other way round. */
  | { type: 'unmoved' }
  | { type: 'fill'; x: number; y: number }
  | { type: 'crafted'; item: ItemId; n: number }
  /** `next` is what the hand holds now. */
  | { type: 'burnedOut'; item: ItemId; next: ItemId | null }
  /** The rain has put out the torch in the player's hand. It goes back into the bag. */
  | { type: 'doused'; item: ItemId; next: ItemId | null }
  | { type: 'need'; need: Need; level: 1 | 2 }
  /** The player has slept. `x`, `y` is where the first of those who came stands. `need` is what hurt too much to sleep on, `sky` the weather that they wake to. */
  | { type: 'woke'; by: 'dawn' | 'kept' | 'need'; need?: Need; x: number; y: number; night: Night; sky: Weather }
  /** The player has come into another part of the island. */
  | { type: 'region'; region: Region }
  /** A landmark has been reached for the first time. */
  | { type: 'found'; place: PlaceId; x: number; y: number }
  /** The player has fallen. For one who has been taken before it is the end, else `captured` comes next. */
  | { type: 'defeat' }
  /** The player has woken in a cell, half a day after what brought them down. */
  | { type: 'captured'; cause: Cause }
  /** Another survivor has come ashore, in the world as the last one left it. */
  | { type: 'landed'; x: number; y: number }
  /** They have taken what was in a lost bag, but for so many stacks that did not fit. `took` is from how many something went over, if anything is `left`. `of` is only there for a bag that was not their own: whose it was, or null if nobody is remembered to whom it belonged. `why` says what keeps the rest out, if anything is `left`. */
  | { type: 'packBack'; x: number; y: number; left: number; took?: number; why?: Obstacle; of?: string | null }
  /** The page of a lost pack should open, because the bag has no room for anything that is in it. */
  | { type: 'openPack'; id: number }
  /** They have gone into a cave or come out of one. `left`: a bag is still in there, `of` as above. */
  | { type: 'entered'; area: AreaId; left?: true; of?: string | null }
  /** A dry root broke under the player's foot. */
  | { type: 'crack'; x: number; y: number }
  /** The root begins to swell, and blows. `x`, `y` is the nearest of its pores. */
  | { type: 'swell'; x: number; y: number }
  | { type: 'breath'; x: number; y: number }
  /** The player has come near something that they should know about before they step on it. */
  | { type: 'hazard'; what: HazardId; x: number; y: number }
  /** The mask has gone on, by itself. */
  | { type: 'masked' }
  /** They have gone into spores without the mask, and are driven back in the direction `dx`, `dy`. `damage` may be 0: see `SPORES`. */
  | { type: 'cough'; x: number; y: number; dx: number; dy: number; damage: number }
  /** They clear their throat, because there are spores ahead. */
  | { type: 'tickle'; x: number; y: number }
  /** They come to spores without the mask and may go through, because something of theirs is behind them. */
  | { type: 'holdsBreath' }
  /** `first`: nobody had looked at this before. */
  | { type: 'looked'; clue: ClueId; first: boolean; x: number; y: number }
  /** A journal has been opened: that of the survivor with this number. `first`: nobody had read it before. */
  | { type: 'read'; nth: number; first: boolean; x: number; y: number }
  /** They have come to what is left of somebody's base, for the first time since they came ashore. */
  | { type: 'ruin'; nth: number; name: string; x: number; y: number }
  /** A piece of a ruin is whole again, and theirs from now on. */
  | { type: 'reclaimed'; id: number; kind: StructureKind; x: number; y: number }
  /** They stand at the root, and it is theirs to decide. */
  | { type: 'root'; x: number; y: number }
  | { type: 'chosen'; choice: EndId }
  /** Back on the shore after the ending. */
  | { type: 'returned'; x: number; y: number }
  /** What was decided before this survivor came. */
  | { type: 'decided'; choice: EndId; by: string }
  /** The beacon says a line of its warning. */
  | { type: 'warning'; x: number; y: number; line: number }
  /** Vale or the Warden has been met for the first time in this game. Their entrance is shown now. */
  | { type: 'met'; who: 'vale' | 'warden'; x: number; y: number }
  /** Vale says something. */
  | { type: 'talk'; talk: TalkId; x: number; y: number }
  /** The Warden gets up in this phase, or goes over to it, or is beaten (4). */
  | { type: 'wardenTurn'; id: number; x: number; y: number; to: 1 | 2 | 3 | 4 }
  /** The player has left the room, and he goes back to the root. */
  | { type: 'wardenBack'; id: number; x: number; y: number }
  | { type: 'wardenStep'; id: number; x: number; y: number }
  | { type: 'wardenWindup'; id: number; x: number; y: number; blow: Blow; seconds: number }
  /** Off he goes. */
  /** `at` is where the root has come up, if it was that. */
  | { type: 'wardenStrike'; id: number; x: number; y: number; blow: Blow; hit: boolean; at?: { x: number; y: number } }
  /** He has run into this relay. */
  | { type: 'wardenCrash'; id: number; x: number; y: number; relay: number }
  /** A step of a puzzle is done. For whoever wants to know how far somebody has got (`steps` in the state has the tick). */
  | { type: 'solved'; puzzle: CaveId; step: StepId }
  /** A hand has been laid on a station. `first`: nobody has ever read what stands on that screen. */
  | { type: 'station'; station: StationId; job: StationLabel; x: number; y: number; first?: true }
  /** One stroke of a cloth over a station that takes longer. */
  | { type: 'rubs'; station: StationId; x: number; y: number }
  /** The big lever: it stays up, or drops back. `burns`: something in the box goes up in smoke. */
  | { type: 'lever'; station: StationId; x: number; y: number; holds: boolean; burns?: true }
  /** Something has power again, out there. `x`, `y` is the way to it from where the player is, or null if they are nowhere near. */
  | { type: 'hum'; at: { x: number; y: number } | null }
  /** The beacon's note gets thin for so many seconds. */
  | { type: 'thin'; seconds: number }
  /** A lamp of the expedition comes on. */
  | { type: 'lampOn'; x: number; y: number }
  /** What a puzzle guards stands open now. */
  /** `before`: it stood open already, as in a game from before there were puzzles, so there is nothing to see or to hear. */
  | { type: 'gate'; puzzle: CaveId; x: number; y: number; before?: true }
  /** What a tap on the board has done: to a lever, or to the wire around it. `drops`: that was too much for it. `wired`: it cannot be moved yet. `keeps`: nobody needs its power any more. */
  | { type: 'board'; lever: LeverId | 'wire'; did: 'up' | 'down' | 'drops' | 'wired' | 'keeps' | 'unwound' }
  /** The lever of the mast is about to go up by itself. And it has. `drops`: that was too much for the pumps. */
  | { type: 'ticks'; x: number; y: number }
  | { type: 'springs'; x: number; y: number; drops: boolean }
  /** The water sinks no further, or is all gone, and somebody has come to the edge of the pit while it is still full. */
  | { type: 'water'; now: 'stops' | 'dry' | 'brink' }
  /** She has turned to whoever has relieved her. */
  | { type: 'looksAt' }
  /** What was told at the screen was not right. */
  | { type: 'wrong' }
  /** A stroke of a spoon, and where. */
  | { type: 'tap'; id: number; x: number; y: number; long: boolean }
  /** A hand on the player's chest, which puts them back a step that way. */
  | { type: 'handed'; id: number; x: number; y: number; dx: number; dy: number }
  /** A blow that has gone through somebody like through a coat. */
  | { type: 'through'; id: number; x: number; y: number }
  /** The bell on the long table. If it is how they know it, they come. */
  | { type: 'bell'; x: number; y: number; rhythm: boolean[]; right: boolean }
  /** One of them has sat down at the table, or gets up from it. */
  | { type: 'seat'; id: number; x: number; y: number; up: boolean }
  /** The salt is passed from one place to another. */
  | { type: 'salt'; x: number; y: number; to: { x: number; y: number } }
  /** A door has gone open by itself. */
  | { type: 'slides'; x: number; y: number }
  /** A part has come onto the ring, or has been fitted. */
  | { type: 'part'; part: PartId; to: 'held' | 'fitted' }
  /** A relay has failed, or the player has started it again. */
  | { type: 'relay'; index: number; x: number; y: number; on: boolean }
  /** The beacon is heard in the radio, from where it leads. `first`: nobody has heard it in this game. What goes to the HUD says there whether it is explained (`SignalWords`). */
  | { type: 'signal'; x: number; y: number; first: boolean };
