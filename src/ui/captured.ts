import type { Cause } from '../sim/types.ts';

/** Why the survivor remembers nothing of the way here. */
const FALLS: Record<Cause, string> = {
  kept: 'They did not kill you.',
  boar: 'The boar left you lying there.',
  thirst: 'You collapsed from thirst.',
  hunger: 'You collapsed from hunger.',
  warmth: 'You collapsed from the cold.',
  spores: 'The spores took your breath.',
};

/** All that a player has to know to get out, because nothing else explains it before it is too late. In this order: why, what to do, and what to do when it goes wrong. */
export const TO_GET_OUT = ['They are blind, but come to every sound.', 'Creep: push the stick only a little.', 'If one comes, creep aside and stand still.'];

/** Between the first defeat and the cell. What decides over life and death comes first and is never dimmed; the story is short, or it would not fit on the smallest phone. */
export const capturedPage = (cause: Cause) => `
  <section class="page solid captured">
    <h2>Taken alive</h2>
    <ul>${TO_GET_OUT.map((line) => `<li>${line}</li>`).join('')}</ul>
    <p>The ring around you shows how far you are heard. Fall again, and you will not wake.</p>
    <p class="story">${FALLS[cause]} Half a day later you wake in a cell. Your pack cannot be far.</p>
    <button class="go" data-act="up">Get up</button>
  </section>`;
