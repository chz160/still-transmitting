import { G } from '../sim/world/area.ts';

/** Top colours per ground type: base and two accents. */
export const GROUND: Record<number, { top: [number, number, number]; side: number }> = {
  [G.deep]: { top: [0x1d3b44, 0x1b3740, 0x204049], side: 0x18323a },
  [G.shallow]: { top: [0x8a8a68, 0x7f8262, 0x959270], side: 0x6c6d52 },
  [G.sand]: { top: [0xc9b78a, 0xc1ad7f, 0xd3c296], side: 0xa08d63 },
  [G.shingle]: { top: [0x94948a, 0x87887f, 0xa3a297], side: 0x6f7069 },
  [G.grass]: { top: [0x6f8f4a, 0x668545, 0x7b9a51], side: 0x6b553a },
  [G.forest]: { top: [0x4c6b3c, 0x456238, 0x587644], side: 0x57452f },
  [G.mud]: { top: [0x5d5a3c, 0x545137, 0x676543], side: 0x453f2a },
  [G.rock]: { top: [0x82857f, 0x787b76, 0x8e918a], side: 0x646762 },
  [G.ash]: { top: [0x4c4c50, 0x444448, 0x57565a], side: 0x3a393d },
  [G.pale]: { top: [0xa9ab8c, 0x9ea180, 0xb8b99b], side: 0x77694f },
  [G.path]: { top: [0x9a8159, 0x8f7751, 0xa58c63], side: 0x6b553a },
  [G.plank]: { top: [0x8a6a45, 0x7d5f3d, 0x94734c], side: 0x5d4630 },
  [G.cave]: { top: [0x57575c, 0x4f4f55, 0x616066], side: 0x45444a },
  [G.wall]: { top: [0x2b2a30, 0x28272c, 0x302e35], side: 0x4a4850 },
};

export const WATER = { shallow: 0x4d9a98, deep: 0x1f5663, foam: 0xd9ece4 };
