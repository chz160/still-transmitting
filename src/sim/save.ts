import type { GameState } from './types.ts';

/** Order-independent only in that JSON key order is fixed by construction; used to compare runs. */
export function hashState(state: GameState): string {
  const text = JSON.stringify(state);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b + text.charCodeAt(i), 0x5bd1e995) ^ (b >>> 13);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

export const cloneState = (state: GameState): GameState => JSON.parse(JSON.stringify(state)) as GameState;
