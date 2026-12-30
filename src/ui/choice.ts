import { ENDS, type EndId } from '../data/after.ts';

/**
 * The choice at the root (GAME_DESIGN section 1). Two pages: on the first one there are two cards that say what each end does, on the second one there is what has been picked, once more, and the button that does it.
 *
 * Nothing on them may say which of the two is right: they look the same, are as large and as near to the thumbs, have as many words, and change places from game to game.
 */

interface Words {
  name: string;
  /** On the card. */
  card: readonly string[];
  /** On the second page. */
  sure: readonly string[];
}
export const CHOICE: Record<EndId, Words> = {
  silence: {
    name: 'Silence it',
    card: ['Burn the root, cut the beacon.', 'Nobody is called here again.', 'The Choir dies, and Vale too.'],
    sure: ['You set fire to the root and cut the beacon. It stays dark for good.', 'Nobody is called here again. The Choir dies. Vale is half of it, and dies with it.'],
  },
  transmit: {
    name: 'Keep transmitting',
    card: ['Fit the modulator into it.', 'It warns people to stay away.', 'The Choir and the Kept live on.'],
    sure: ['You fit the modulator into the beacon. That uses it up.', 'It warns people to stay away, in Vale’s words. The Choir lives, and so do the Kept. Vale stays to tend it.'],
  },
};
/** It goes for both, and stands on both pages. */
export const FOR_GOOD = 'It cannot be undone.';

const lines = (all: readonly string[]) => all.map((p) => `<p>${p}</p>`).join('');
const NOT_YET = '<button class="go quiet not" data-act="not">Not yet</button>';

/** The first page. `seed` is that of the game: which of the two is on the left is no advice. */
export function choicePage(seed: number, has: boolean): string {
  const order = seed % 2 ? [...ENDS].reverse() : ENDS;
  const card = (end: EndId) => `<button class="end" data-act="${end}"><b>${CHOICE[end].name}</b>${lines(CHOICE[end].card)}</button>`;
  return `
  <section class="page veil decide" role="dialog" aria-label="The beacon">
    <header><h2>What becomes of the beacon?</h2><p>${has ? FOR_GOOD : 'You lack the modulator.'}</p></header>
    ${order.map(card).join('')}
    ${NOT_YET}
  </section>`;
}

/**
 * The second page. `side` is where the card was that led here: the button that does it is on the other side, away from that finger. `where` says where the modulator is, for whoever picks what needs it
 * and does not have it. Then there is nothing to do here but to go and get it.
 */
export function surelyPage(end: EndId, side: 'left' | 'right', where: string | null): string {
  const { name, sure } = CHOICE[end];
  const lacks = where !== null;
  return `
  <section class="page veil decide surely ${side}" role="dialog" aria-label="${name}">
    <header><h2>${name}${lacks ? '' : '?'}</h2></header>
    <article class="end">${lacks ? lines(['For this you need the modulator, and it is not in your bag.', where, 'Nothing is decided until you come back.']) : lines(sure) + `<p><b>${FOR_GOOD}</b></p>`}</article>
    ${NOT_YET}
    <button class="go do" data-act="${lacks ? 'lead' : 'do'}">${lacks ? 'Lead me there' : name}</button>
  </section>`;
}
