import { G } from '../sim/world/area.ts';

/** Top colours per ground type: base and two accents. */
export const GROUND: Record<number, { top: readonly number[]; side: number }> = {
  [G.deep]: { top: [0x1d3b44, 0x1b3740, 0x204049], side: 0x18323a },
  [G.shallow]: { top: [0x8a8a68, 0x7f8262, 0x959270], side: 0x6c6d52 },
  [G.sand]: { top: [0xc9b78a, 0xc1ad7f, 0xd3c296], side: 0xa08d63 },
  [G.shingle]: { top: [0x94948a, 0x87887f, 0xa3a297], side: 0x6f7069 },
  [G.grass]: { top: [0x6f8f4a, 0x668545, 0x7b9a51], side: 0x6b553a },
  [G.forest]: { top: [0x4c6b3c, 0x456238, 0x587644], side: 0x57452f },
  [G.mud]: { top: [0x5d5a3c, 0x545137, 0x676543], side: 0x453f2a },
  [G.rock]: { top: [0x82857f, 0x787b76, 0x8e918a], side: 0x646762 },
  [G.ash]: { top: [0x57504f, 0x4e4847, 0x625a58], side: 0x3d3737 },
  [G.pale]: { top: [0xc3c1a6, 0xb7b69a, 0xd0ceb6], side: 0x8a7a62 },
  [G.path]: { top: [0x9a8159, 0x8f7751, 0xa58c63], side: 0x6b553a },
  [G.plank]: { top: [0xa78c66, 0x86694a, 0xb49a74], side: 0x5d4630 },
  [G.cave]: { top: [0x57575c, 0x4f4f55, 0x616066], side: 0x45444a },
  [G.wall]: { top: [0x2b2a30, 0x28272c, 0x302e35], side: 0x4a4850 },
  [G.dune]: { top: [0xb3ab69, 0xa89f5f, 0xbfb878], side: 0xa08d63 },
  [G.sedge]: { top: [0x82763e, 0x746937, 0x908348], side: 0x453f2a },
  [G.growth]: { top: [0x86b39a, 0x78a68e, 0x98c2aa], side: 0x5d7568 },
  // The hazards. Each cave has its own (`data/caves.ts`).
  [G.roots]: { top: [0x8d7348, 0x7d653f, 0x9c8154], side: 0x5c4a2e },
  [G.chill]: { top: [0x0d1a26, 0x0b1620, 0x10202e], side: 0x1a2a38 },
  [G.pores]: { top: [0x7a5232, 0x6c482b, 0x875d3a], side: 0x4c321e },
  [G.cinder]: { top: [0x86604f, 0x7b5747, 0x916a58], side: 0x573c32 },
};

export const WATER = { shallow: 0x4d9a98, /** Over the floor of a room, no deeper than an ankle. */ thin: 0x5f9c97, /** Beside that, where it goes up to the knees and slows people down. Dark enough to see where that begins. */ pool: 0x123f4a, deep: 0x1f5663, foam: 0xd9ece4, /** In the basin of the Sump, where it is as cold as ice. */ black: 0x0b1a26 };
