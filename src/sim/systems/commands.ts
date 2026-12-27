import { ITEMS } from '../../data/items.ts';
import { count, has } from '../pack.ts';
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
      let n = Math.min(Math.floor(c.count), count(p.pack, c.item));
      if (n > 0) {
        // Stack by stack, so that each torch keeps its own wear.
        while (n > 0) {
          const stack = p.pack.findLast((s) => s.item === c.item)!;
          const k = Math.min(n, stack.n);
          stack.n -= k;
          n -= k;
          if (!stack.n) p.pack.splice(p.pack.indexOf(stack), 1);
          spill(sim, p.area, p.x + Math.cos(p.facing) * 1.2, p.y + Math.sin(p.facing) * 1.2, c.item, k, 1.2, stack.wear);
        }
        if (p.weapon === c.item && !has(p.pack, c.item)) p.weapon = null;
      }
      break;
    }
  }
}
