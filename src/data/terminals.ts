import type { PersonId } from './story.ts';

/**
 * What can be read on the screens of the expedition. They are not notes: they do not count among those, because one cannot walk past them, and the journal has none of them. The same
 * tests look at both (`tests/unit/clues.test.ts` and `tests/unit/terminals.test.ts`).
 */
export type TerminalId = 'agnesKeys' | 'rennPower' | 'hughSupper' | 'hughTools' | 'rennSluice' | 'agnesMasks' | 'valeKept';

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
  hughSupper: {
    by: 'hugh', date: '20 January, fourth year', year: 4,
    text: [
      'Supper is at six. I ring as always, and they come. Stefan has not said a word since the new year, but he passes the salt.',
      'Nobody eats. Agnes wants me to stop, because of the stores. There is nothing wrong with the stores. We have food for thirty for two years, because nobody eats.',
      'They like to be called for something.',
    ],
  },
  hughTools: {
    by: 'hugh', date: '2 December, third year', year: 3, to: 'Tools out',
    text: [
      'Shovel, T. Renn. Back.',
      'Steel pick, T. Renn, for the Sump. Back, and he had sharpened it.',
      'Winch handle, T. Renn. Back. He hung it up with the coats, and I have stopped arguing.',
      'Lamp, S. Moll. Not back. He says that he can hear where he is going.',
    ],
  },
  rennSluice: {
    by: 'tobias', date: '1 October, second year', year: 2,
    text: [
      'Pumps off, sluice open. I have thrown the wheel in after it, so that nobody shuts it out of kindness. Agnes would.',
      'The board carries the mast or the pumps. It does not carry both, and I know which I would pick.',
      'If the mast goes down, it comes up again by itself. I have seen to that.',
    ],
  },
  agnesMasks: {
    by: 'agnes', date: '28 September, second year', year: 2,
    text: [
      'Masks only at the change of shift, and only from my hand. That way I see everybody twice a day, and count.',
      'Judith does not speak, but she is on time, and she reads every instrument down here. So I write her in like the others.',
      'Whoever relieves her, please say good night.',
    ],
  },
  valeKept: {
    by: 'vale', date: '29 September, second year', year: 2,
    text: [
      'What we know, as far as I can tell. It repeats. Whatever is near it for long is repeated too: a knock, a step, somebody’s evening.',
      'We thought that it took something out of them. I think it keeps what they did most often, and lets go of the rest.',
      'Judith measured. So she measures. I try to do something new every day.',
    ],
  },
};
export const TERMINAL_IDS = Object.keys(TERMINALS) as TerminalId[];
