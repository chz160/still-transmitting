import type { EndId } from '../data/after.ts';
import { CLUE_COUNT } from '../data/clues.ts';
import { CREDITS, NAMED } from '../data/credits.ts';
import { TIME } from '../data/light.ts';
import { TICK_RATE } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import { dayOf } from '../sim/systems/time.ts';

const DID: Record<EndId, string> = { silence: 'silenced the beacon', transmit: 'gave the beacon a voice' };
const lived = (ticks: number): string => {
  const days = Math.floor(ticks / (TIME.day * TICK_RATE));
  return days < 1 ? 'less than a day' : days === 1 ? 'one day' : `${days} days`;
};

/** What this game has come to. Nothing for one that has not been brought to its end. */
function story({ state: { finale, fallen, known } }: Sim): string {
  const { end } = finale;
  if (!end) return '';
  // Only the latest dozen are remembered, so how many there were is what the number of the one who decided says.
  const before = end.by.nth - 1;
  const named = fallen.filter((o) => o.nth < end.by.nth).slice(-NAMED);
  const more = before - named.length;
  // After the choice so many may have come that nobody from before it is remembered.
  const others = more === 1 ? 'One other' : `${more} others`;
  return `<p><b>Day ${dayOf(end.tick)}. ${end.by.name} ${DID[end.choice]}.</b></p>
      <p>${named.length ? `Before them: ${named.map((o) => `${o.name}, ${lived(o.until - o.ashore.tick)}`).join('; ')}${more ? `; and ${more} more` : ''}.` : before ? `${others} lived here before them.` : 'Nobody lived here before them.'}</p>
      <p>Notes found: ${known.clues.length} of ${CLUE_COUNT}</p>`;
}

/** One page, and one tap ends it. `sim` is the game that has come to its end, or null for whoever only wants to know what the game is made of. */
export const creditsPage = (sim: Sim | null, back: string): string => `
  <section class="page solid credits" role="dialog" aria-label="Credits">
    <div>
      <h2>${CREDITS.title}</h2>
      ${sim ? story(sim) : ''}
    </div>
    <div class="made">${CREDITS.made.map((p) => `<p>${p}</p>`).join('')}<p>With ${CREDITS.uses.map((o) => `${o.name} (${o.licence} licence)`).join(', ')} and the letters of your phone.</p><button class="go" data-act="on">${back}</button></div>
  </section>`;

/** What is different from now on, said once. The rules are in `data/after.ts` and `sim/systems/after.ts`. */
export const AFTERWARDS: Record<EndId, readonly string[]> = {
  silence: [
    'The mast is dark. Nobody follows it here any more.',
    'Nobody leads the Kept. They notice you half as much, and at most three come in a raid.',
    'The root is dead, and Vale is gone.',
  ],
  transmit: [
    'The beacon speaks, and people stay away.',
    'The Kept hear it too. None of them comes near the mast: there you are safe.',
    'Vale is still down there, if you want to talk to her.',
  ],
};
export const TURNED = 'There is little fuel, and only open sea. You can turn the boat round.';

export const afterPage = (end: EndId): string => `
  <section class="page solid after" role="dialog" aria-label="What is different now">
    <h2>What is different now</h2>
    <ul>${AFTERWARDS[end].map((p) => `<li>${p}</li>`).join('')}</ul>
    <p>${TURNED}</p>
    <div class="row"><button class="go" data-act="back">Back to the island</button><button class="go quiet" data-act="new">New game</button></div>
  </section>`;
