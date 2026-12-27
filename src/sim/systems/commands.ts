import { ITEMS } from '../../data/items.ts';
import { count, has, take } from '../pack.ts';
import type { Sim } from '../sim.ts';
import type { Command, Input } from '../types.ts';
import { spill } from './drops.ts';
import { startUse } from './player.ts';

/** Applies menu actions. Anything impossible is ignored: the UI may be a frame out of date. */
export function runCommands(sim: Sim, input: Input): void {
  for (const c of input.commands) run(sim, c);
}

function run(sim: Sim, c: Command): void {
  const p = sim.state.player;
  switch (c.type) {
    case 'equip':
      if (c.item === null || (has(p.pack, c.item) && ITEMS[c.item].tool?.damage)) p.weapon = c.item;
      break;
    case 'setQuick':
      if (c.item === null || ITEMS[c.item].use) p.quick = c.item;
      break;
    case 'use':
      startUse(sim, c.item);
      break;
    case 'drop': {
      const n = Math.min(Math.floor(c.count), count(p.pack, c.item));
      const wear = p.pack.findLast((s) => s.item === c.item)?.wear;
      if (n > 0 && take(p.pack, c.item, n)) {
        spill(sim, p.area, p.x + Math.cos(p.facing) * 1.2, p.y + Math.sin(p.facing) * 1.2, c.item, n, 1.2, wear);
        if (p.weapon === c.item && !has(p.pack, c.item)) p.weapon = null;
      }
      break;
    }
  }
}
