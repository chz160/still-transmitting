import { SITES } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import type { AreaId } from '../../src/sim/types.ts';
import { heightAt } from '../../src/sim/world/area.ts';
import { clear, standAt } from './build.ts';
import { camp, plant, put } from './ruins.ts';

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
  'in the cell': () => under(day(200), 'tidewell'),
} as const satisfies Record<string, () => Sim>;
export type End = keyof typeof ENDS;
