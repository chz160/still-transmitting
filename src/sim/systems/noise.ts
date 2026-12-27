import { NODES } from '../../data/nodes.ts';
import { NOISE, type NoiseKind } from '../../data/noise.ts';
import type { Sim } from '../sim.ts';
import type { SimEvent } from '../types.ts';

export interface Noise {
  kind: NoiseKind;
  x: number;
  y: number;
  /** How far it carries in metres. */
  radius: number;
}

/**
 * Works out what could be heard in this tick from what the player just did, so that nothing that makes a noise has to know who listens.
 * Hollows go by it, and so does whatever else counts noise.
 */
export function stepNoise(sim: Sim): void {
  const p = sim.state.player;
  sim.noises = [];
  if (p.noise > 0) sim.noises.push({ kind: 'step', x: p.x, y: p.y, radius: p.noise });
  for (const e of sim.events) {
    const kind = kindOf(e);
    if (kind && 'x' in e) sim.noises.push({ kind, x: e.x, y: e.y, radius: NOISE[kind] });
  }
}

function kindOf(e: SimEvent): keyof typeof NOISE | null {
  switch (e.type) {
    case 'swing':
    case 'shoot':
    case 'dodge':
    case 'rummage':
      return e.type;
    case 'nodeHit':
      return NODES[e.kind].harvest === 'mine' ? 'mine' : 'chop';
    case 'nodeGone':
      return NODES[e.kind].harvest === 'chop' ? 'treeFall' : NODES[e.kind].harvest === 'mine' ? 'rockBreak' : null;
    case 'keptHit':
    case 'playerHurt':
      return 'fight';
    default:
      return null;
  }
}

/** The clearest thing to be heard from a place, or null. */
export function hearFrom(sim: Sim, x: number, y: number): Noise | null {
  let best: Noise | null = null;
  let clear = 0;
  for (const n of sim.noises) {
    const over = n.radius - Math.hypot(n.x - x, n.y - y);
    if (over <= clear) continue;
    clear = over;
    best = n;
  }
  return best;
}
