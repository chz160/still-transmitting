import { SITES } from '../../src/data/island.ts';
import type { ItemId } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import type { AreaId, Drop } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { clear, standAt } from './build.ts';
import { camp, die, next, plant, put } from './ruins.ts';

/** Free tiles in the thick of the wood, each with trees between it and the camera. */
const WOOD = [[95, 72], [97, 72], [99, 73], [101, 73], [94, 74]] as const;

/** Survivors whose next fall is the last, each in another place and with something else to leave behind. For the scene of their end (`render/scenes/ending.ts`). */

const SITE = (region: string) => SITES.find((s) => s.region === region)!;

/** The third day, at so many seconds of it. Whoever was there has gone, and whoever walks the island stays away. */
function day(at: number, seed = 5): Sim {
  const sim = newGame({ seed, area: 'island' });
  Object.assign(sim.state, { kept: [], animals: [], visits: null, tick: (2 * TIME.day + at) * 30 });
  sim.state.player.captured = true;
  return sim;
}

function camped(at: number, region: string, more: (sim: Sim, x: number, y: number) => void = () => {}): Sim {
  const sim = day(at);
  const { x, y } = SITE(region);
  clear(sim, x, y, 8);
  camp(sim, x, y, [[{ item: 'wood', n: 5 }], []]);
  for (let i = -3; i <= 3; i++) for (const dx of [-4, 4]) plant(sim, 'stoneWall', x + dx, y + i);
  standAt(sim, x + 0.5, y + 1.5, 0.8);
  more(sim, x, y);
  sim.base.refresh();
  return sim;
}
const under = (sim: Sim, area: AreaId): Sim => {
  put(sim, area, { x: 0, y: 0 });
  const { wake } = sim.area.cave!;
  const { x, y } = wake ?? sim.area.spawn;
  // Straight in from the door, as far as there is floor.
  const floor = heightAt(sim.area, Math.floor(x), Math.floor(y));
  const free = (d: number, far: number) => {
    const [tx, ty] = [Math.floor(x + Math.cos(d) * far), Math.floor(y + Math.sin(d) * far)];
    return !sim.area.solid[ty * sim.area.w + tx] && heightAt(sim.area, tx, ty) === floor;
  };
  const way = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12).find((d) => [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].every((far) => free(d, far)));
  const at = wake ? { x, y } : { x: x + Math.cos(way!) * 3.5, y: y + Math.sin(way!) * 3.5 };
  standAt(sim, at.x, at.y);
  return sim;
};

/** A hundred pieces: a second wall all round the first, with a gate below that of the other. */
const hundred = (sim: Sim, x: number, y: number) => {
  for (let i = -7; i < 7; i++) for (const [dx, dy] of [[i, -7], [i + 1, 7], [-7, i + 1], [7, i]] as const) plant(sim, dx === 0 && dy === 7 ? 'gate' : 'wall', x + dx, y + dy);
};

/** Somebody who has fallen at a place where trees or a slope stand between them and the camera. */
const hidden = (at: number, x: number, y: number, more: (sim: Sim) => void = () => {}): Sim => {
  const sim = day(at);
  more(sim);
  standAt(sim, x, y, 0.8);
  sim.base.refresh();
  return sim;
};

/** Something that somebody has put down there. */
const loose = (sim: Sim, item: ItemId, x: number, y: number, n = 1): Drop => {
  const d: Drop = { id: sim.id(), area: sim.area.id, x, y, item, n, delay: 0 };
  sim.state.drops.push(d);
  return d;
};
/** A pack that lies there since somebody was there. */
const pack = (sim: Sim, x: number, y: number, opened: boolean) =>
  void sim.state.packs.push({ id: sim.id(), area: sim.area.id, x, y, pack: [{ item: 'wood', n: 3 }, { item: 'rope', n: 1 }], weapon: null, quick: null, ...(opened && { opened }) });

export const ENDS = {
  'in a camp': () => camped(200, 'fen'),
  'in a camp of a hundred pieces in the wood': () => camped(130, 'pinewood', hundred),
  'beside one campfire': () => {
    const sim = day(TIME.duskStarts + 25);
    const { x, y } = SITE('ridge');
    plant(sim, 'campfire', x + 1, y - 2, { burns: sim.state.tick + 9000 });
    standAt(sim, x + 0.5, y + 0.5, 2.4);
    sim.base.refresh();
    return sim;
  },
  'beside one campfire in the thick of the wood': () => hidden(130, 95.5, 73.5, (sim) => plant(sim, 'campfire', 95, 71, { burns: sim.state.tick + 9000 })),
  'in a shelter among trees': () => hidden(130, 100.5, 74.8, (sim) => {
    clear(sim, 100, 73, 2.2);
    plant(sim, 'shelter', 99, 72);
    plant(sim, 'campfire', 101, 74, { burns: sim.state.tick + 9000 });
  }),
  'with nothing built, in the thick of the wood': () => hidden(130, 97.5, 71.5, (sim) => sim.state.player.pack.push({ item: 'wood', n: 3 })),
  'with nothing built, behind a cliff': () => hidden(130, 97.5, 31.5),
  'with nothing built, at night in the rain': () => {
    const sim = day(TIME.nightStarts + 30);
    const { x, y } = SITE('coast');
    standAt(sim, x + 0.5, y + 0.5);
    return sim;
  },
  'with nothing built, at the edge of the water': () => {
    const sim = day(150);
    const { x, y } = sim.area.spawn;
    // Down the shore, as far as one can walk.
    let to = Math.floor(y);
    while (heightAt(sim.area, Math.floor(x), to + 1) >= 2 && to < sim.area.h - 2) to++;
    standAt(sim, Math.floor(x) + 0.5, to + 0.5, 1.6);
    return sim;
  },
  'in the middle of a raid': () => camped(TIME.nightStarts + 20, 'fen', (sim, x, y) => {
    (['breaker', 'watcher', 'watcher'] as const).forEach((type, i) => spawnKept(sim, type, x - 2 + i * 2, y + 2.5));
  }),
  'in a cave, with a camp above it': () => under(camped(200, 'fen'), 'rootcellar'),
  'in a cave, with nothing built': () => under(day(200), 'sump'),
  'in a camp with a pack that is still tied up, and one that has been opened': () => camped(200, 'fen', (sim, x, y) => {
    pack(sim, x + 2.5, y + 2.5, true);
    pack(sim, x - 1.5, y + 2.5, false);
  }),
  'in a small camp beside that of somebody before them': () => {
    const sim = day(200);
    const { x, y } = SITE('fen');
    clear(sim, x - 3, y, 9);
    camp(sim, x, y);
    standAt(sim, x + 0.5, y + 1.5);
    die(sim);
    next(sim);
    sim.state.player.captured = true;
    plant(sim, 'shelter', x - 8, y - 1);
    plant(sim, 'campfire', x - 6, y + 2, { burns: sim.state.tick + 9000 });
    plant(sim, 'storage', x - 8, y + 2, { box: [] });
    standAt(sim, x - 6.5, y + 3.6);
    sim.base.refresh();
    return sim;
  },
  'far from their camp, which stands among trees': () => hidden(130, SITE('coast').x + 0.5, SITE('coast').y + 0.5, (sim) => {
    (['campfire', 'workbench', 'storage', 'standingTorch', 'dryingRack'] as const).forEach((kind, i) => plant(sim, kind, WOOD[i]![0], WOOD[i]![1], { ...(kind === 'storage' && { box: [] }), ...(kind === 'dryingRack' && { hung: [] }) }));
    loose(sim, 'scrap', 99.5, 74.5);
  }),
  'in a camp with key gear in its boxes and things lying about': () => camped(200, 'fen', (sim, x, y) => {
    (['machete', 'lantern', 'steelPick', 'filterMask'] as const).forEach((item, i) => plant(sim, 'storage', x - 1 + i, y - 1, { box: [{ item: 'wood', n: 9 }, { item, n: 1 }] }));
    loose(sim, 'wood', x - 1.6, y + 2.7, 5);
    loose(sim, 'stone', x + 5.4, y + 2.2, 2);
    // Behind walls on all sides nobody gets at it, and it goes back to where it came from.
    loose(sim, 'modulator', x + 6.5, y - 2.5);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) plant(sim, 'stoneWall', x + 6 + dx, y - 3 + dy);
  }),
  // When only one of the two walls is left, the gate between them goes by that.
  'in a camp with gates at corners': () => camped(200, 'fen', (sim, x, y) => {
    for (const [dx, dy] of [[6, 3], [6, -4], [-6, 3], [-6, -4], [0, 7], [0, -7]] as const) {
      plant(sim, 'gate', x + dx, y + dy);
      plant(sim, 'wall', x + dx - 1, y + dy);
      plant(sim, 'wall', x + dx, y + dy - 1);
    }
  }),
  'in the cell': () => under(day(200), 'tidewell'),
} as const satisfies Record<string, () => Sim>;
export type End = keyof typeof ENDS;
