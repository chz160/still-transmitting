import type { PersonId } from './story.ts';

/**
 * What can be read on the screens of the expedition. They are not notes: they do not count among those, because one cannot walk past them, and the journal has none of them. The same
 * tests look at both (`tests/unit/clues.test.ts` and `tests/unit/terminals.test.ts`).
 */
export type TerminalId = 'agnesKeys' | 'rennPower';

export interface TerminalDef {
  by: PersonId;
  /** As it stands there, with the year of the expedition. */
  date: string;
  year: number;
  /** Whom it was for, if not whoever stands there. */
  to?: string;
  text: readonly string[];
}

export const TERMINALS: Record<TerminalId, TerminalDef> = {
  agnesKeys: {
    by: 'agnes', date: '3 March, fourth year', year: 4,
    text: [
      'No more keys. They remember where a key hangs, long after they have forgotten what it is for.',
      'So the doors ask something instead. Nothing hard. Walk round, count the lamps, tell the door.',
      'If you stand here and cannot do it, that is not the fault of the lamps. Sit down where you are and wait for me.',
    ],
  },
  rennPower: {
    by: 'tobias', date: '6 May, fifth year', year: 5, to: 'To all stations',
    text: [
      'The mast had too little last night. It will not have too little again. I am taking your lines this evening at six, all of them.',
      'Put away what you are working on. What is locked stays locked. I am sorry about the lamps, Agnes.',
      'I have been sitting without mine for a week. One gets used to it.',
    ],
  },
};
export const TERMINAL_IDS = Object.keys(TERMINALS) as TerminalId[];
