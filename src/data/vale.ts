/**
 * What Vale says (GAME_DESIGN section 11). She is half Choir: she says *we*, forgets what she wrote, and is dry about it. All of it has to fit the notes (`data/clues.ts`) and the people (`data/story.ts`),
 * which `tests/unit/vale.test.ts` goes over. It must not say what becomes of her if the root dies, nor what there is to choose between: that is for #34.
 */

/** With so many of the notes found she says something else. */
export const VALE_KNOWS = 10;

export type TalkId = 'stranger' | 'known' | 'again' | 'after' | 'afterKnown';

/** A few sentences to a page, so that nobody has to scroll, and few pages. */
export const TALKS: Record<TalkId, readonly string[]> = {
  /** Nobody has talked to her before, and little has been read. */
  stranger: [
    'You are dripping on the floor. Good. The ones that we only imagine never drip.',
    'Imogen Vale. That is the name. We have kept it dry for eleven years. Say it now and then while you are here. It helps.',
    'You will have questions. The answers lie about in these caves, in other people’s handwriting. Read them. They tell it better than we do now.',
    'That is Tobias by the root. He looks after the relays. He means no harm. But when somebody comes near the root, he gets up.',
  ],
  /** The same, or a second time, with most of the notes read. */
  known: [
    'You have read what is written down here. It shows. Others ask who we are. You ask how we are. Nobody has done that since Agnes.',
    'We are not unhappy. That is the trouble with it. I am sorry about the boats. That one is mine, not ours.',
    'So you know why there is a light, and what it costs. Something has to be decided in this room. We have put it off for eleven years. I would sooner not do it alone.',
    'Tobias first. He was given the relays to look after, and nobody has told him to stop. When somebody comes near the root, he gets up.',
  ],
  /** Somebody has woken him and did not win. It may have been this survivor or one before, so she does not say which. */
  again: [
    'Somebody went near the root. Was it you, or the one before you? We mix people up. It is not meant unkindly.',
    'He has gone back to it. But he does not begin anew, and nor need you. He never mends himself. Only other things.',
    'When he runs, he does not look. He put up those relays himself, and he still walks into them.',
    'If it gets dark, walk softly. He has only his ears then. A relay that starts up is louder than you are.',
  ],
  after: [
    'He is sitting. Look at his hands. They have not been still for six years.',
    'He is not dead. Nobody here is. He is off duty.',
    'The way to the root is open now. Go and look at it, if you like. It will not mind, and we do not either.',
    'What becomes of it is not decided. We thought we would be quicker about it, once we could.',
  ],
  afterKnown: [
    'He is sitting. Look at his hands. They have not been still for six years. Thank you. I could not do it. He held my wrists.',
    'He is not dead. You know that. Nobody here is crossed out.',
    'The way to the root is open now. You know what hangs on it, on one side and on the other. We need not tell you.',
    'So there are two of us now who know, and one of us can still walk about. That is more than we had.',
  ],
};
export const TALK_IDS = Object.keys(TALKS) as TalkId[];
