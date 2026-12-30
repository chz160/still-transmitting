import type { Cause } from '../sim/types.ts';
import type { StructureKind } from './structures.ts';

/**
 * The words of a journal (GAME_DESIGN section 7, rule 6). Somebody writes them by the light of a lamp, about nobody but themselves. Which sentences there are, and whether each is true, is
 * decided in `sim/journal.ts`: here is only how it is said, in more than one way, so that no two of them read alike. Whatever is written here has to be true whenever that fact is. So nothing
 * says what somebody has NOT done, and nothing tells of the island what one is meant to find out in its caves (sections 1 and 12).
 */
export type LineId = 'shore' | 'first' | 'camp' | 'nights' | 'hunted' | 'beaten' | 'raids' | 'ruins' | 'mended' | 'caves' | 'opened' | 'read' | 'cell' | 'cellOn' | 'out' | 'regions' | 'here';

/** Words in braces are filled in. With a capital they begin a sentence. */
export const JOURNAL: Record<LineId, readonly string[]> = {
  shore: ['The sea put me down {where}.', 'I came to {where}, the sea behind me.', 'It began {where}. The sea does not ask.'],
  first: ['The first thing that I built was {thing}, on my {day} day.', 'On my {day} day I had {thing}. That was the first thing I built.'],
  camp: ['My camp is {where}: {things}.', 'I have {things} {where}. I call it home.', '{Things}, {where}. That much is mine.'],
  nights: ['I have slept until morning {times}.', '{Times} I slept until the light came.'],
  hunted: ['I have brought down {animals}. One has to eat.', 'I have learned to hunt: {animals} so far.'],
  beaten: ['{Many} of them will not get up again. I did that.', 'I have killed {many} of them. It does not get easier.', 'I have put down {many} of them for good, and I take no pride in it.'],
  raids: ['They have come in the dark, {times}. I am still here.', '{Times} they came for me at night, and I lived.'],
  ruins: ['I have found what is left of the camp of {name}.', 'Somebody was here before me. I have seen the camp of {name}, or what is left of it.'],
  mended: ['Of what others left broken I have made {pieces} whole again.', 'I have mended {pieces} that others left behind.'],
  caves: ['I have been in {caves}. I do not like it there.', 'I have been under the ground, in {caves}.', 'I know now what the dark is like in {caves}.'],
  opened: ['A way was shut, and I opened it.', 'I have opened a way that was shut before.'],
  read: ['I have seen things under the ground that I will not write down here.', 'What I found under the ground should be seen, not told.'],
  cell: ['On my {day} day I woke up in a cell.', 'They took me. On my {day} day I woke in a cell.'],
  cellOn: ['They took me alive once, and I woke up in a cell.', 'I have woken up in one of their cells.'],
  out: ['I got out.', 'I found the way out.', 'The door did not hold.'],
  regions: ['I have also seen {regions}.', 'I have walked on, as far as {regions}.'],
  here: ['Whoever finds this: I was here.', 'If somebody reads this, I was here.'],
};

/** Which of them there is room for, the most telling first. Those up to `raids` have to fit whatever they say, or the least of them would push out a raid. The others go, and `here` is only for somebody of whom there is hardly anything to tell. They are written in the order of `JOURNAL`. */
export const TELLS: readonly LineId[] = ['shore', 'camp', 'cell', 'cellOn', 'out', 'raids', 'caves', 'read', 'beaten', 'ruins', 'nights', 'hunted', 'mended', 'first', 'opened', 'regions'];
/** So many sentences are something to tell. */
export const ENOUGH = 3;
/** Words in all of a journal, without its last line. With that and what the page says below it, it stays under ninety. */
export const JOURNAL_WORDS = 60;

/** Each thing that somebody can have built, in the order in which a camp is told of. */
export const CALLED: Record<StructureKind, string> = {
  shelter: 'a roof', campfire: 'a fire', wall: 'a wooden wall', stoneWall: 'a stone wall', gate: 'a gate', workbench: 'a workbench', storage: 'a box', collector: 'a rain catcher',
  dryingRack: 'a meat rack', spikeTrap: 'spikes', snare: 'a snare', standingTorch: 'a tall torch',
};
/** So many of them are named. */
export const CALLS = 3;
export const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'] as const;

export const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'] as const;

/** Not in the journal but below it, because nobody writes down their own end. */
export const ENDED: Record<Cause, string> = {
  kept: 'Killed in an attack', boar: 'Killed by a boar', thirst: 'Died of thirst', hunger: 'Died of hunger', warmth: 'Died of the cold', spores: 'Died of the spores',
};
