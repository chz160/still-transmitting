import { DIFFICULTIES, SUGGESTED, type Difficulty } from '../data/difficulty.ts';

interface Words {
  name: string;
  /** On the page before a new game. */
  card: string;
  /** In the settings, under the three of them. */
  line: string;
  /** In the settings under the volumes: with the effects on, and turned off. */
  sound: { on: string; off: string };
}
/** What the player reads about each of them. It says what they will see and hear, and never that one of them is for somebody who cannot do better. */
export const DIFFICULTY_WORDS: Record<Difficulty, Words> = {
  easy: { name: 'Easy', card: 'Marks at the edge show all that you hear.', line: 'Marks at the edge show all that you hear.', sound: { on: 'Marks at the screen edge show what you hear, except what fog hides.', off: 'Marks at the screen edge show what you would hear, except what fog hides.' } },
  normal: { name: 'Normal', card: 'Only attacks and raids are marked.', line: 'Only attacks and raids are marked. Best with headphones.', sound: { on: 'Only attacks and raids are marked. The rest you have to hear.', off: 'Only attacks and raids are marked. Without effects you miss the rest.' } },
  hard: { name: 'Hard', card: 'No marks. Watch and listen.', line: 'Nothing is marked. Best with headphones.', sound: { on: 'Nothing is marked. You have to hear it.', off: 'Nothing is marked. Without effects you miss most of it.' } },
};
export const NEEDS_SOUND = 'Normal and Hard need sound, best with headphones. You can change this later.';
/** Under the volumes on the title page, where no game is open that could say how hard it is. */
export const SOUND_ANYWHERE = 'On Easy, marks at the screen edge show what you hear. Normal and Hard need the effects.';
export const FOR_NEW = 'Start here';

/** Asked once before a new game. `fresh` for somebody who has not played here before: they get a hint which one to take. */
export const difficultyPage = (fresh: boolean) => `
  <section class="page veil levels" role="dialog" aria-label="How hard should it be?">
    <header><button class="back" data-act="back" aria-label="Back">‹</button><h2>How hard should it be?</h2></header>
    ${DIFFICULTIES.map((d) => `<button class="level" data-act="${d}"><b>${DIFFICULTY_WORDS[d].name}</b><span>${DIFFICULTY_WORDS[d].card}</span>${fresh && d === SUGGESTED ? `<em>${FOR_NEW}</em>` : ''}</button>`).join('')}
    <p>${NEEDS_SOUND}</p>
  </section>`;
