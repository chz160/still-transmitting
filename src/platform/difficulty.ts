import { DIFFICULTIES, type Difficulty } from '../data/difficulty.ts';

/** Tests that are about something else begin a game without being asked how hard it should be. There is no such switch in what players get. */
export const presetDifficulty = (): Difficulty | null => {
  if (!__PREVIEW__) return null;
  try {
    return DIFFICULTIES.find((d) => d === localStorage.getItem('difficulty')) ?? null;
  } catch {
    return null;
  }
};
