import type { ItemId } from './items.ts';
import type { CaveId, PlaceId } from './places.ts';
import type { PersonId } from './story.ts';

/**
 * The puzzles of the caves (docs/PUZZLES.md, which is the only place that may give them away in words). A puzzle is a list of steps, each with what has to be done before it, and stations
 * at which they are done. All of it is data: `sim/systems/puzzles.ts` knows no step by name but for what it sets off, and one test walks through every order of them.
 */

/**
 * What goes on a ring of its own instead of into the bag. None of the bag's places are needed for it, and it cannot be put down, stored or used up. Saved under these names. Players read `PARTS`: to them the
 * breaker is what they flip, and what burns out in it is a fuse.
 */
export type PartId = 'handle' | 'breaker' | 'wheel' | 'coat' | 'crystal';
/** `back`: what the journal says to whoever comes after somebody who died with it. */
export const PARTS: Record<PartId, { name: string; back: string }> = {
  handle: { name: 'Handle', back: 'The handle hangs on its hook again.' },
  breaker: { name: 'Fuse', back: 'The spare fuse is back in its box.' },
  wheel: { name: 'Wheel', back: 'The wheel leans against its shaft at the gauge house.' },
  coat: { name: 'Coat', back: 'The coat hangs on its rail again.' },
  crystal: { name: 'Crystal', back: 'The crystal is back in the mast.' },
};
export const PART_IDS = Object.keys(PARTS) as PartId[];

/** Saved under these names, and counted by them, so none of them is ever renamed. */
export type StepId = 'tideWipe1' | 'tideWipe2' | 'tideWipe3' | 'tideSun' | 'tideLever' | 'tideAsk' | 'tideCount'
  | 'rootBurnt' | 'rootHandle' | 'rootWind' | 'rootFit' | 'rootLever' | 'rootBell'
  | 'sumpPump' | 'sumpWire' | 'sumpMast' | 'sumpHalf' | 'sumpWheel' | 'sumpFit' | 'sumpShut' | 'sumpDry' | 'sumpShift';

export interface StepDef {
  puzzle: CaveId;
  /** What has to be done before. */
  needs: readonly StepId[];
  /** Happens by itself, wherever the player is: as soon as there is daylight, or once the water stands low enough. Without this it is done at a station. */
  by?: 'daylight' | 'water';
  /** The station with a page of its own on which it is done. Most are done by the button, and there the station names the step. */
  at?: StationId;
  /** The part that is taken with it. Whoever dies loses it again, so a step like this may have to be done once more. */
  gives?: PartId;
  /** Whoever dies with that part leaves it at where it is wanted, and not at where it was found: this is done for good, and the part is taken from there. */
  leans?: true;
  /** The part that has to be on the ring, and stays there where it is fitted. */
  fits?: PartId;
}

export const STEPS: Record<StepId, StepDef> = {
  tideWipe1: { puzzle: 'tidewell', needs: [] },
  tideWipe2: { puzzle: 'tidewell', needs: [] },
  tideWipe3: { puzzle: 'tidewell', needs: [] },
  tideSun: { puzzle: 'tidewell', needs: ['tideWipe1', 'tideWipe2', 'tideWipe3'], by: 'daylight' },
  tideLever: { puzzle: 'tidewell', needs: ['tideSun'] },
  tideAsk: { puzzle: 'tidewell', needs: ['tideLever'] },
  tideCount: { puzzle: 'tidewell', needs: ['tideAsk'] },
  rootBurnt: { puzzle: 'rootcellar', needs: [] },
  rootHandle: { puzzle: 'rootcellar', needs: [], gives: 'handle' },
  rootWind: { puzzle: 'rootcellar', needs: ['rootHandle'], gives: 'breaker' },
  rootFit: { puzzle: 'rootcellar', needs: ['rootBurnt'], fits: 'breaker' },
  rootLever: { puzzle: 'rootcellar', needs: ['rootFit'] },
  rootBell: { puzzle: 'rootcellar', needs: ['rootLever'] },
  sumpPump: { puzzle: 'sump', needs: [], at: 'sumpBoard' },
  sumpWire: { puzzle: 'sump', needs: [], at: 'sumpBoard' },
  sumpMast: { puzzle: 'sump', needs: ['sumpWire'], at: 'sumpBoard' },
  sumpHalf: { puzzle: 'sump', needs: ['sumpMast', 'sumpPump'], by: 'water' },
  sumpWheel: { puzzle: 'sump', needs: ['sumpHalf'], gives: 'wheel', leans: true },
  sumpFit: { puzzle: 'sump', needs: ['sumpWheel'], fits: 'wheel' },
  sumpShut: { puzzle: 'sump', needs: ['sumpFit'] },
  sumpDry: { puzzle: 'sump', needs: ['sumpShut', 'sumpPump'], by: 'water' },
  sumpShift: { puzzle: 'sump', needs: ['sumpDry'] },
};
export const STEP_IDS = Object.keys(STEPS) as StepId[];

export type StationId = 'tideScreen' | 'tideBox' | 'tidePanel1' | 'tidePanel2' | 'tidePanel3' | 'cellButton' | 'rootBox' | 'rootTable' | 'rootHook' | 'towerWinch' | 'rootDesk' | 'rootSeat' | 'tideSafe'
  | 'sumpGlow' | 'sumpBoard' | 'sumpDesk' | 'sumpWheel' | 'sumpSluice' | 'sumpScreen' | 'sumpCase';

export type StationLabel = 'Look' | 'Flip' | 'Wipe' | 'Press' | 'Fit' | 'Take' | 'Wind' | 'Ring' | 'Sit' | 'Turn';

export interface StationDef {
  puzzle: CaveId;
  /** What the button says there, unless there is something else to do now (`stationJob`). */
  label: StationLabel;
  /** Seconds that it takes. At 0 it is done at once. A `Look` never takes any. */
  seconds: number;
  /** A thumb that is still down from something else does nothing here. */
  press?: true;
  /** The step that is done here. */
  step?: StepId;
  /** What the map takes for the end of it, if that is another step than the one that is done here. */
  until?: StepId;
  /** It hangs on the wall, or is no more than a place to sit, and stands in nobody's way. */
  wall?: true;
  /** Out on the island, at a landmark: metres from the middle of its plan. It has to be on something solid there, of the landmark or of what `OUTWORKS` has. */
  outside?: { place: PlaceId; dx: number; dy: number };
  /** Where the map puts the mark for it. Several that belong together share one, that of the first. Without this there is none. */
  mark?: StationId;
}

/** In saved games a station goes by its place in this list, so new ones are added at the end. */
export const STATIONS: Record<StationId, StationDef> = {
  tideScreen: { puzzle: 'tidewell', label: 'Look', seconds: 0, press: true, step: 'tideCount', mark: 'tideScreen' },
  tideBox: { puzzle: 'tidewell', label: 'Flip', seconds: 0.5, press: true, step: 'tideLever', mark: 'tideBox' },
  tidePanel1: { puzzle: 'tidewell', label: 'Wipe', seconds: 3, step: 'tideWipe1', outside: { place: 'tidewell', dx: -12.35, dy: -10.3 }, mark: 'tidePanel2' },
  tidePanel2: { puzzle: 'tidewell', label: 'Wipe', seconds: 3, step: 'tideWipe2', outside: { place: 'tidewell', dx: -11.8, dy: -10.3 }, mark: 'tidePanel2' },
  tidePanel3: { puzzle: 'tidewell', label: 'Wipe', seconds: 3, step: 'tideWipe3', outside: { place: 'tidewell', dx: -11.25, dy: -10.3 }, mark: 'tidePanel2' },
  cellButton: { puzzle: 'tidewell', label: 'Press', seconds: 0, press: true, wall: true },
  rootBox: { puzzle: 'rootcellar', label: 'Flip', seconds: 0.5, press: true, step: 'rootLever', mark: 'rootBox' },
  rootTable: { puzzle: 'rootcellar', label: 'Ring', seconds: 0, press: true, step: 'rootBell', mark: 'rootTable' },
  rootHook: { puzzle: 'rootcellar', label: 'Take', seconds: 0, press: true, step: 'rootHandle' },
  towerWinch: { puzzle: 'rootcellar', label: 'Wind', seconds: 4, press: true, step: 'rootWind', outside: { place: 'tower', dx: -1.5, dy: 1.5 }, mark: 'towerWinch' },
  rootDesk: { puzzle: 'rootcellar', label: 'Look', seconds: 0, press: true },
  rootSeat: { puzzle: 'rootcellar', label: 'Sit', seconds: 0.5, press: true, wall: true },
  tideSafe: { puzzle: 'tidewell', label: 'Look', seconds: 0, press: true },
  sumpGlow: { puzzle: 'sump', label: 'Look', seconds: 0, press: true, wall: true },
  sumpBoard: { puzzle: 'sump', label: 'Look', seconds: 0, press: true, until: 'sumpDry', mark: 'sumpBoard' },
  sumpDesk: { puzzle: 'sump', label: 'Look', seconds: 0, press: true, until: 'sumpShut', mark: 'sumpDesk' },
  sumpWheel: { puzzle: 'sump', label: 'Take', seconds: 0, press: true, step: 'sumpWheel', wall: true },
  sumpSluice: { puzzle: 'sump', label: 'Turn', seconds: 4, press: true, step: 'sumpShut', outside: { place: 'gauge', dx: 1, dy: 0 }, mark: 'sumpSluice' },
  sumpScreen: { puzzle: 'sump', label: 'Look', seconds: 0, press: true, step: 'sumpShift', mark: 'sumpScreen' },
  sumpCase: { puzzle: 'sump', label: 'Look', seconds: 0, press: true },
};
export const STATION_IDS = Object.keys(STATIONS) as StationId[];

/**
 * What belongs to a landmark and stands away from it, in metres from the middle of its plan. `rock`: whole tiles that it stands on, which nobody can walk or build on. They have to be in the water in front of the
 * shore, where nothing grows and nobody has ever been able to build, so that nothing is under them in an older game. `cable` leads there from the mouth, on the side on which nobody comes.
 */
export const OUTWORKS: Partial<Record<PlaceId, { puzzle: CaveId; rock: { x: number; y: number; w: number; h: number }; cable: readonly (readonly [dx: number, dy: number])[] }>> = {
  tidewell: {
    puzzle: 'tidewell',
    rock: { x: -12.5, y: -11, w: 2, h: 1 },
    cable: [
      [-0.5, 0.2], [-0.75, 1.15], [-1.1, 2.2], [-2.3, 2.35], [-3.5, 2.3], [-4, 1.6], [-3.95, -0.5], [-4.1, -2.4], [-4.9, -3.8], [-6.1, -4.8], [-7.2, -5.8], [-8.3, -6.8], [-9.2, -7.9], [-9.9, -9],
      [-10.3, -9.7], [-10.6, -10.05],
    ],
  },
};

export const STATION = {
  /** Seconds from one stroke of the cloth to the next. */
  stroke: 0.6,
  /** Seconds after the lever was thrown in which a press does nothing, unless the player walks on. */
  settles: 1.2,
  /** Seconds that it takes to put a part where it is wanted, at a station where something else takes longer. */
  fits: 0.5,
  /** Metres from its middle within which the button gets it. */
  reach: 1.7,
  /** With one of the Kept this near and after the player none is offered. */
  foes: 8,
};


/** The lamps of the expedition, which burn as soon as a cave has power: `i` in its plan. Only in the Tidewell are some of them broken, and only there does somebody ask about them. */
export const ROUND = {
  /** The rooms that are asked about, by their digit in the plan, in the order of the drawings. */
  rooms: [2, 5, 7] as readonly number[],
  /** So many hang in each of these. By the seed at least one burns, and at most all. Those anywhere else always do. */
  each: 4,
  /** Seconds after the breaker until the first comes on, and from one to the next. */
  first: 0.7,
  every: 0.42,
  /** While they come on the picture draws back: so much of its size is left, so much of the way to the middle of the lamps it goes, in so many seconds, and it stays there for so long after the last. Whoever walks on has it back at once. */
  back: { near: 0.6, towards: 0.42, eases: 1.3, stays: 1.4 },
  /** From how near a lamp counts as looked at, for the picture in the journal. */
  noted: 8,
};

/** How the safe opens, in seconds: the bolt, then the door, which goes round to so many degrees. Until it has, there is nothing to do at it: a thumb that taps on would have all of it behind them unseen. What is said of it then stays for so many milliseconds. */
export const SAFE = { bolt: 0.35, swings: 1.3, to: 172, reads: 6500 };

/**
 * The machine in the Sump: a board that carries less than what hangs on it, and the water that follows from it. Heights are metres, as everywhere on a map: the floor of the cave is at 1, the bed of its basin at 0.
 * Nothing about the water is counted up from tick to tick. How high it stands follows from where it stood when something last changed, and from the clock (`systems/water.ts`).
 */
export type LeverId = 'lamps' | 'heater' | 'pumpA' | 'pumpB' | 'mast';
export const LEVERS: Record<LeverId, { word: string; takes: number }> = {
  lamps: { word: 'Lamps', takes: 1 }, heater: { word: 'Heater', takes: 2 }, pumpA: { word: 'Pump', takes: 3 }, pumpB: { word: 'Pump', takes: 3 }, mast: { word: 'Mast', takes: 5 },
};
export const LEVER_IDS = Object.keys(LEVERS) as LeverId[];
export const SUMP = {
  carries: 9,
  /** Seconds until the lever of the mast goes up again by itself, and for how many of them before that it ticks: from once a second to so many times. From how near that is heard. */
  back: 150,
  ticks: 20,
  fastest: 4,
  heard: 12,
  /** Where the water stands when nothing takes it out, with one pump against what runs in, with both, and where the last of it is gone: the bottom of the pit. */
  full: 0.86,
  hand: 0.76,
  half: -0.35,
  dry: -1.5,
  /** Metres a second that both pumps take out, which is half with one, and that come back with none. */
  sinks: 0.0265,
  returns: 0.02,
  /** So much water over the ground is up to the chest, and as cold as it is. Below that it is like any shallow water. */
  cold: 0.3,
  /** As long as it stands higher than this only a light is to be seen of her. */
  head: 0.2,
  /** How long it is until the edge of the pit is told of again, and how near one has to be. */
  brink: { again: 90, within: 0.1 },
  /** From how near a pump that runs is heard. */
  hum: 14,
  /** What happens at the change of the shift, in seconds after it: she turns her head, she goes, a line says so, and the lid of the case comes up. Until that is up nothing is offered there. Then how fast she walks. */
  shift: { turns: 0.8, goes: 4.2, looks: 4.4, lid: 5.2, opens: 0.8, walks: 1.5 },
  /** Hours that the screen has counted. They are nine and a half years: from the end of September of the second year to the spring of the twelfth, which is now. */
  hours: '84,096',
};
/**
 * Who was ever on shift down there, as the screen lists them, and who is. `faces`: to where she looks, which is to the instruments beside the screen. `way`: hers out of there, from the pit over the planks and along
 * the bank to the mouth of the cave, by the middles of tiles of its plan.
 */
export const SHIFT: { names: readonly PersonId[]; on: PersonId; faces: number; way: readonly (readonly [x: number, y: number])[] } = {
  names: ['tobias', 'agnes', 'stefan', 'judith', 'vale', 'hugh'],
  on: 'judith',
  faces: -0.3,
  way: [[25, 18], [26, 18], [26, 17], [25, 17], [24, 17], [23, 16], [22, 15.5], [19, 15.5], [16, 15.7], [15.8, 20], [15.5, 24], [12, 26], [7.4, 27.4]],
};

/** What a puzzle guards. It cannot be had until the step is done, unless somebody had got as far as that before there were puzzles. `safe`: the station that it is locked in, and how many seconds that takes to open. Nothing may tell what is in there before it is open. */
export const GATES: Partial<Record<CaveId, { gear: ItemId; step: StepId; safe?: StationId; opens?: number }>> = {
  tidewell: { gear: 'machete', step: 'tideCount', safe: 'tideSafe', opens: SAFE.bolt + SAFE.swings },
  rootcellar: { gear: 'steelPick', step: 'rootBell' },
  sump: { gear: 'filterMask', step: 'sumpShift', safe: 'sumpCase', opens: SUMP.shift.lid + SUMP.shift.opens },
};

/** The beacon's note gets thin when somebody takes power from it. */
export const THIN = {
  /** Seconds that it lasts. */
  tideLever: 20,
  rootLever: 40,
  sumpMast: SUMP.back,
  /** Seconds in which the Kept only lift their heads. */
  lift: 2,
  /** How much faster they are then, and what no part of that may go beyond, in metres a second. A run is faster still. */
  pace: 1.15,
  most: 5.4,
};

/**
 * What somebody taps with a spoon, over and over, and what the bell has to be told: long and short, four of them. By the seed it is one of these. They are those that can still be told apart when they
 * come again and again: none that is all alike, none that only goes to and fro, and none that is only different in its first stroke.
 */
export const RHYTHMS: readonly (readonly [boolean, boolean, boolean, boolean])[] = ['-..-', '.--.', '--..', '..--', '--.-', '-.--', '..-.', '.-..', '---.', '...-'].map((s) => [...s].map((c) => c === '-') as [boolean, boolean, boolean, boolean]);
export const SPOON = {
  /** Seconds from one time to the next, and from one stroke to the next. */
  every: 5,
  apart: 0.72,
  /** How long the arm is on its way for a long and for a short one. The stroke falls at the end of it. */
  swing: { long: 0.6, short: 0.3 },
  /** From how near it is noted in the journal, if it can be seen. */
  noted: 11,
};

/**
 * What somebody has looked at, as bits. In the Rootcellar each of the four strokes, the lid of the box, and whoever stands in the doorway. In the Tidewell, after one bit for each lamp, what is in the safe, by somebody
 * who had no room for it. In the Sump the lever of the mast while there was wire on it, the page at the desk, the screen, and what is in the case, by somebody who had no room for it.
 */
export const NOTED = { strokes: 0b1111, lid: 1 << 4, keeper: 1 << 5, safe: 1 << 20, wire: 1, desk: 1 << 1, screen: 1 << 2, case: 1 << 3 };

/** Whoever stands in the doorway. */
export const KEEPER = {
  /** From how near a hand is laid on somebody who wants to get past, from middle to middle, and how long that takes, and how far they are put back. */
  hand: 1.15,
  takes: 0.5,
  back: 1.3,
  /** How near somebody has to be to know that there is no getting past. */
  met: 7,
};

/** What the bell does. */
export const SUPPER = {
  /** Seconds that it lasts, from the bell on. */
  lasts: 75,
  /** How long they listen before they come, and how long the last of them does. */
  listens: [0.6, 2] as const,
  last: 5,
  /** Metres a second. The last of them takes their time. */
  walks: 3.3,
  slow: 2.3,
  /** Seconds that they need to sit down and to get up, and how far apart they get up. */
  sits: 0.7,
  rises: 1.2,
  /** From the middle of the table to where somebody sits at its side, and at its head from the middle of its last tile. */
  aside: 0.88,
  head: 1,
  /** They come to their place from behind, from so far. */
  behind: 0.8,
  /** So many metres they would rather go round than over somebody who sits. */
  round: 40,
  /** The player squeezes past those who sit: so much is left of how hard two bodies push each other apart. Between the table and the rock there is no room behind a back, and somebody could be shut in there for a minute. */
  gives: 0.12,
  /** Somebody who stands this near to a place keeps it. */
  crowds: 0.75,
  /** Seconds after the player has sat down until the salt comes, and how long it is on its way. */
  salt: 2.2,
  passes: 1.4,
  /** The picture draws back to show them come, for so many seconds, as it does for lamps. */
  shows: 14,
};

/** Seconds of play without a new step after which the journal says a little more. They count while the player is in the cave, or has been at one of its stations that day. */
export const HINT_AFTER = 480;

/** Words that are said on the spot. */
export const SAID = {
  dead: 'Dead. A cable runs from it into the dark.',
  drops: 'You flip the breaker. Nothing happens.',
  /** The safe, without power and with it. Then what somebody finds who takes the one thing in it, and what is left after that. */
  safe: 'A gun safe. Its lock is dead.',
  safeShut: 'A gun safe. Its lock has power, and stays shut.',
  safeFull: 'Three rifles, rusted solid. And a machete that somebody has kept oiled.',
  safeLeft: 'Three rifles, rusted solid.',
  /** The panels, to whoever has no reason yet to touch them. Nothing in it may sound as if there were one. */
  panels: 'Old solar panels, thick with dirt.',
  night: 'Clean. Now they want a sun.',
  hum: 'A low hum. Something has power again.',
  wrong: 'That is not what I see. Go round again.',
  ask: 'Round of the watch. How many burn?',
  /** `{name}` is the survivor who has told the right number. */
  right: 'Last round: A. Pell, 5 May, fifth year. Relieved by {name}.',
  bell: 'A bell for supper. It is dead.',
  rung: 'They have eaten. Tomorrow again.',
  burns: 'You flip the breaker. The fuse burns out.',
  burnt: 'The fuse is burnt out.',
  lid: 'Somebody has drawn this inside the lid.',
  winch: 'It wants a handle with a square hole.',
  rhythm: 'How did it go?',
  /** Above what stands on the desk of the stores, which asks nobody anything. */
  stores: 'Stores. Just read it. I have nothing to hide but the sugar.',
  nobody: 'Nobody sits down to that. But it was heard.',
  glow: 'Something shines down there. Too deep, and far too cold.',
  /** The desk of the pumps before any of them has had power, and then how the water stands. Under that always what is painted on it. */
  desk: 'The desk for the pumps. Dead. A cable runs from it into the dark.',
  noneOpen: 'No pump is running. The sluice is open.',
  oneOpen: 'One pump is running. As much water runs in as it takes out.',
  bothOpen: 'Both pumps are running. The sluice is open, and more runs in.',
  noneShut: 'No pump is running. The sluice is shut.',
  someShut: 'The sluice is shut. Nothing runs in any more, and the water sinks.',
  allDry: 'The sluice is shut, and the basin is dry.',
  painted: 'Painted on the desk: the basin, a pipe, and at its end a hut on stilts.',
  /** On the board itself. */
  board: `It carries ${SUMP.carries}.`,
  tooMuch: 'That is too much for the board. The lever drops back.',
  wired: 'Somebody has wound wire around this lever, so that it stays up.',
  unwound: 'The wire is off.',
  mastDown: 'You pull the lever down. The mast gets next to nothing.',
  mastUp: 'You push the lever up. The mast has its power again.',
  mastKeeps: 'The basin is dry. The mast keeps its power.',
  /** Once somebody has walked away from it: what that has set off. */
  runsOneOpen: 'One pump is running. The water sinks by a hand, and then no more.',
  runsBothOpen: 'Both pumps are running. The water in the basin begins to sink.',
  runsOneShut: 'One pump is running. Nothing runs in any more, and the water sinks slowly.',
  runsBothShut: 'Both pumps are running. Nothing runs in any more, and the water sinks fast.',
  /** The lever goes up by itself: the pumps drop out with the sluice open and with it shut, or there was room for what ran. */
  backOpen: 'The mast takes its power back. The pumps stop, and the water rises.',
  backShut: 'The mast takes its power back. The pumps stop, and the water stays where it is.',
  back: 'The mast takes its power back.',
  stops: 'The water sinks no further. Somewhere more is running in.',
  brink: 'The ground ends here. It goes down steeply.',
  wheel: 'You take the wheel. It has a round hole. She does not move.',
  /** The shaft at the gauge house: to whoever has no reason yet to touch it, which may not sound as if there were one, and then to whoever has. */
  shaft: 'An iron shaft, and a pipe that goes down into the hill.',
  sluice: 'The shaft of the sluice. Its wheel is gone.',
  sluiceHandle: 'Your handle turns on the round shaft and does not catch.',
  fitted: 'The wheel sits on the shaft.',
  shut: 'You turn the wheel until it stops. The pipe falls silent.',
  sluiceShut: 'The sluice is shut.',
  dry: 'The basin is dry. In the middle, steps go down.',
  case: 'A steel case with a rubber seal. It is shut.',
  caseFull: 'Six hooks, and one mask. The case has kept it dry.',
  caseLeft: 'Six hooks, all of them empty.',
  shift: 'Masks are given out at the change of shift. Who is on shift?',
  notOn: 'Not on this shift.',
  isOn: `On shift for ${SUMP.hours} hours.`,
  /** `{name}` is the survivor who has relieved her. */
  relieved: 'Judith Crane is off shift. Relieved by {name}.',
  relievedBy: `On shift for ${SUMP.hours} hours. Relieved by {name}.`,
  looks: 'She looks at you for a long time. Then she goes up the steps.',
} as const;

/** On the buttons of the board and of the screen in the pit. */
export const DOES = { unwind: 'Unwind the wire', relieve: 'Take over the shift' } as const;

/** What the journal says under the goal: at once, and after `HINT_AFTER`. Never an order. */
export const PUZZLE_LINES = {
  tideLock: ['There is a gun safe in the store, and its lock is dead.', 'A yellow cable runs from the lock to the way in.'],
  tideDrops: ['The breaker drops back. No power comes into this cave.', 'The cable goes on outside. Something out there has not been cleaned for years.'],
  tideNight: ['The panels are clean, and it is dark.', 'The panels need daylight.'],
  tideHum: ['Something is humming outside the Tidewell.', 'The breaker in the Tidewell might hold now.'],
  tideLit: ['The lamps in the Tidewell burn again.', 'The screen beside the safe is not dark any more.'],
  rootDoor: ['Somebody stands in the doorway and lets nobody through. He does not mean any harm.', 'He taps the same thing with his spoon, again and again.'],
  rootDead: ['There is a supper bell on the long table. It is dead.', 'The cable from the bell goes to a box near the way in.'],
  rootLid: ['The fuse is burnt. Inside the lid is a drawing: four legs and a ladder.', 'There is one thing on the island with four legs and a ladder.'],
  rootTower: ['A box hangs from the tower. The winch has no handle.', 'Six hooks in the Rootcellar, and five coats.'],
  rootPin: ['You have a handle with a square hole.', 'The winch at the tower has a square pin.'],
  rootNew: ['The new fuse is in the box.', 'The breaker on the box is still down.'],
  rootSpare: ['You have spare fuses.', 'There is a gap in the box where the old one burnt.'],
  rootRings: ['The bell works. It has a long and a short ring.', 'The man in the doorway has a rhythm of his own.'],
  sumpGlow: ['Something shines at the bottom of the basin.', 'The pumps are off, and the water comes from somewhere.'],
  sumpBoard: ['The board carries 9, and both pumps are too much.', 'One lever takes more than any other.'],
  sumpWire: ['The lever for the mast is up, and wire holds it there.', 'Wire can be unwound.'],
  sumpLever: ['The wire is off the lever for the mast.', 'Without the mast the board has room for both pumps.'],
  sumpSinks: ['The water sinks as long as both pumps run.', 'The board has room for both pumps only while the mast is down.'],
  sumpHalf: ['The water stops halfway, because more runs in.', 'The wheel of the sluice lies where somebody threw it, in the basin.'],
  sumpHeld: ['You have the wheel of the sluice.', 'A pipe goes into the hill below a house on stilts.'],
  sumpLeans: ['The wheel of the sluice is at the gauge house.', 'The sluice is still open.'],
  sumpShut: ['The sluice is shut. There is still water in the basin.', 'Nothing runs in any more. One pump would do now, and two are faster.'],
  sumpDry: ['The basin is dry. Steps go down in the middle.', 'Somebody stands at the bottom, beside a screen.'],
  sumpAsks: ['The screen asks who is on shift.', 'Somebody has stood there since the water came.'],
  tideAsks: ['The safe asks how many lamps burn.', 'Some lamps in the Tidewell are broken. The safe wants only those that burn.'],
} as const satisfies Record<string, readonly [string, string]>;
export type PuzzleLine = keyof typeof PUZZLE_LINES;
/** The step that gives a cave its power back. */
export const POWER: Partial<Record<CaveId, StepId>> = { tidewell: 'tideLever', rootcellar: 'rootLever' };
