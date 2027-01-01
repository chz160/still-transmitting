import type { Need } from './needs.ts';
import { RECIPES } from './recipes.ts';
import { STRUCTURES } from './structures.ts';

/**
 * What the game explains, and how (`ui/firstSteps.ts`, `ui/cards.ts`; who may speak when is in docs/DECISIONS.md, "Who explains what, and when"): the first steps of a new player by short prompts, and what
 * the needs and the Kept do by a card that stops the game once. Never what the story is about: who they are, the clues and the beacon are for the player to find out. Times are seconds, distances metres.
 */

/** What a new player learns, in this order as long as nothing in reach says otherwise. */
export const STEPS = ['move', 'gather', 'chop', 'turn', 'craft', 'fire'] as const;
export type Step = (typeof STEPS)[number];
/** What a prompt speaks of: a control in play, or in the bag the button that is next. It gets a ring. */
export type Points = 'stick' | 'action' | 'rotate' | 'bag' | 'place';

const { wood } = RECIPES.club.needs;
const fire = STRUCTURES.campfire.cost;

/** Each is read while playing, on a small phone in a column of 130 px, so none has more than 33 letters. "The big button" is the only one that has no sign that stays the same. */
export const PROMPTS = {
  walk: { step: 'move', text: 'Drag the ring to walk', points: 'stick' },
  find: { step: 'gather', text: 'Walk up to driftwood or stones', points: null },
  gather: { step: 'gather', text: 'Hold the big button to take it', points: 'action' },
  tree: { step: 'chop', text: 'Now walk up to a tree', points: null },
  chop: { step: 'chop', text: 'Hold the big button to fell it', points: 'action' },
  turn: { step: 'turn', text: 'Tap this arrow to look around', points: 'rotate' },
  wood: { step: 'craft', text: `Gather ${wood} wood for a club`, points: null },
  craft: { step: 'craft', text: 'Open the bag: Craft, then Make', points: 'bag' },
  fuel: { step: 'fire', text: `A fire takes ${fire.wood} wood, ${fire.stone} stones`, points: null },
  plan: { step: 'fire', text: 'Open the bag: Build, Campfire', points: 'bag' },
  free: { step: 'fire', text: 'Walk on to a free place', points: null },
  mark: { step: 'fire', text: 'Mark a place with this button', points: 'place' },
  build: { step: 'fire', text: 'Hold the big button to build it', points: 'action' },
  outline: { step: 'fire', text: 'Go back to your outline', points: null },
} as const satisfies Record<string, { step: Step; text: string; points: Points | null }>;
export type PromptId = keyof typeof PROMPTS;

export const TEACHING = {
  /** A game that is already older than this when a phone first sees it belongs to somebody who knows how to play. */
  fresh: 60,
  /** After the landing, and after each thing that is done: whoever goes on by themselves is not told. */
  first: 1.5,
  pause: 3,
  /** With something in reach and nothing done about it, sooner. */
  reach: 0.8,
  /** What is on the screen stays until something else has been right for so long, or it would flicker at every step. */
  steady: 0.6,
  /** It steps back if nobody minds it, and comes again. */
  stays: 25,
  rests: 40,
  /** What counts as walking. */
  walked: 1,
} as const;

/** The first time that each of these happens. What matters most comes first, if two are due. */
export const CARD_IDS = ['raid', 'need', 'probe', 'scout', 'flag'] as const;
export type CardId = (typeof CARD_IDS)[number];
interface Words {
  title: string;
  text: string;
}
/** What it is, and what to do. Under 25 words each, with the title. */
export const CARDS: Record<Exclude<CardId, 'need'>, Words> = {
  scout: { title: 'They have noticed you', text: 'That clicking is your radio: it picks up others by itself. Keep quiet or far away, and they lose interest.' },
  probe: { title: 'They will test your walls', text: 'After dark some come up, strike a wall and run. Step close, and they leave. Mend what breaks.' },
  raid: { title: 'They are coming', text: 'Get behind your walls with a weapon in hand, and mend what they strike. They give up, or leave at dawn.' },
  flag: { title: 'A survey flag', text: 'Not yours. They mark where they mean to come back. Put up walls here, or make less noise.' },
};
/** The first need that weakens the player. The others are only said in a few words, as is this one if the cards are turned off or no card can come in time. */
export const NEED_CARDS: Record<Need, Words> = {
  thirst: { title: 'You are thirsty', text: 'Your stamina returns slowly. Take water at a pool, boil it at a fire, then drink.' },
  warmth: { title: 'You are cold', text: 'You walk and work more slowly. Warm up at a fire, carry a torch, or find a roof.' },
  hunger: { title: 'You are hungry', text: 'You tire sooner. Eat berries from the bushes, or hunt, and cook the meat at a fire.' },
};
/** The one for the cold, if it comes from the rain. */
export const RAIN_CARD: Words = { title: 'You are cold and wet', text: 'You walk and work more slowly. Go to a fire or a roof. A hide coat keeps rain off.' };

/** When a card may stop the game. */
export const CARD_RULE = {
  /** Between two of them, and between one and a scene. */
  apart: 60,
  /** After any other page. */
  settled: 6,
  /** For so long no button has been touched and nobody has walked. For somebody who never stands still it comes anyway after `patience`. */
  hands: 1.2,
  still: 0.6,
  patience: 12,
  /** So long a need that gets low goes without words because its card is on the way. Then it is said in a message instead, whatever has held the card up. More than `settled` and `patience`, so whoever walks all the time gets the card. */
  owed: 20,
  /** But it is told at least so long before it begins to hurt, at the speed at which it falls at most. Thirst and hunger leave minutes. Cold leaves 21 s in all, so its card has 6 of them: the rest is for a torch or the way to a fire. */
  ahead: 15,
  /** Since anything took health. */
  hurt: 8,
  /** None of the Kept is this near, and no boar. Those who are on their way in a raid come on fast. */
  kept: 20,
  boar: 9,
  /** So near a flag is well inside the picture. */
  flag: 6,
} as const;

/** What is said once in passing, and never within so many seconds of one another or of a card. That about pieces has nothing to do with what a card is about, so it keeps as far from one as another card (`CARD_RULE.apart`). */
export const LINES = { apart: 12, stays: 5000 } as const;
/** Said when somebody stands in fog for the first time: what it takes and what it gives. */
export const IN_FOG = 'Fog hides where sounds come from. It hides you too';
/** Said to whoever has built this many pieces and never taken one down or moved one. */
export const TAKE_DOWN = { pieces: 3, text: 'Pieces can come down again: bag, Build' };
/** Said each time that what is built has closed around the player, also while the Kept stand outside: then the button for it stays (`awayFor` in `sim/systems/danger.ts`). */
export const SHUT_IN = 'Shut in? Take down a piece: bag, Build';
/** After the scene before the first raid, which shows what is coming and not what to do. */
export const AFTER_SCENE = 'Get behind your walls, weapon in hand';
export const SKIPPED = 'First steps skipped';
