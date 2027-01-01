import { DIFFICULTIES, SUGGESTED, type Difficulty } from '../data/difficulty.ts';

interface Words {
  name: string;
  /** On the page before a new game. */
  card: string;
  /** In the settings, under the three of them. */
  line: string;
}
/** What the player reads about each of them. It says what they will see and hear, and never that one of them is for somebody who cannot do better. */
export const DIFFICULTY_WORDS: Record<Difficulty, Words> = {
  easy: { name: 'Easy', card: 'Marks at the edge show all that you hear.', line: 'Marks at the edge show all that you hear.' },
  normal: { name: 'Normal', card: 'Only attacks and raids are marked.', line: 'Only attacks and raids are marked. Play with sound.' },
  hard: { name: 'Hard', card: 'No marks. Watch and listen.', line: 'Nothing is marked. Play with sound.' },
};
export const NEEDS_SOUND = 'Normal and Hard need sound. You can change this later in the settings.';
export const FOR_NEW = 'Start here';

/** Asked once before a new game. `fresh` for somebody who has not played here before: they get a hint which one to take. */
export const difficultyPage = (fresh: boolean) => `
  <section class="page veil levels" role="dialog" aria-label="How hard should it be?">
    <header><button class="back" data-act="back" aria-label="Back">‹</button><h2>How hard should it be?</h2></header>
    ${DIFFICULTIES.map((d) => `<button class="level" data-act="${d}"><b>${DIFFICULTY_WORDS[d].name}</b><span>${DIFFICULTY_WORDS[d].card}</span>${fresh && d === SUGGESTED ? `<em>${FOR_NEW}</em>` : ''}</button>`).join('')}
    <p>${NEEDS_SOUND}</p>
  </section>`;
