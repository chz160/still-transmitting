/** The recovery code of a backup. It is the only key to it, so it is made to be written down on paper and typed in again. Shared with the Worker. */

/** Without 0, O, 1, I and L, which look alike. That leaves 31, a prime, and `check` depends on that. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
/** How many are drawn at random: 31^23 is about 2^114. */
const DRAWN = 23;
/** With the one at the end that shows a typing mistake. */
export const CODE_LENGTH = DRAWN + 1;
const GROUP = 4;

/**
 * The last character. Each place has a weight of its own, so one wrong character or two that changed places never give the same one again: the
 * difference is a product of two numbers that are both smaller than a prime.
 */
function check(drawn: string): string {
  let sum = 0;
  for (let i = 0; i < drawn.length; i++) sum += (i + 1) * LETTERS.indexOf(drawn[i]!);
  // Weighted so that the check character can change places with its neighbour just as little as any other two.
  const last = DRAWN + 1;
  for (let i = 0; i < LETTERS.length; i++) if ((sum + last * i) % LETTERS.length === 0) return LETTERS[i]!;
  throw new Error('not a prime number of letters');
}

export function makeCode(random: (into: Uint8Array<ArrayBuffer>) => Uint8Array = (into) => crypto.getRandomValues(into)): string {
  let drawn = '';
  while (drawn.length < DRAWN) {
    for (const byte of random(new Uint8Array(DRAWN))) {
      // The bytes above the last multiple of 31 would make some letters more likely than others.
      if (byte < 248 && drawn.length < DRAWN) drawn += LETTERS[byte % LETTERS.length];
    }
  }
  return drawn + check(drawn);
}

/** Exactly as it is made: no spaces, no dashes, capitals only. */
export const isCode = (text: string): boolean => text.length === CODE_LENGTH && [...text].every((c) => LETTERS.includes(c)) && check(text.slice(0, DRAWN)) === text[DRAWN];

/** For people: in groups. */
export const showCode = (code: string): string => code.match(new RegExp(`.{1,${GROUP}}`, 'g'))!.join('-');

/** What is wrong with a code that somebody typed. `letters`: there is one in it that no code has. */
export type Mistyped = { problem: 'length'; has: number } | { problem: 'letters' | 'typo' };

/** Reads what somebody typed or pasted. Capitals, spaces and dashes of any kind do not matter. */
export function readCode(text: string): { code: string } | Mistyped {
  const code = text.toUpperCase().replace(/[\s\p{Pd}\p{Cf}_.,]/gu, '');
  if ([...code].some((c) => !LETTERS.includes(c))) return { problem: 'letters' };
  if (code.length !== CODE_LENGTH) return { problem: 'length', has: code.length };
  return isCode(code) ? { code } : { problem: 'typo' };
}
