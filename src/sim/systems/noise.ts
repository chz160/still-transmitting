import { NODES, type Harvest } from '../../data/nodes.ts';
import { NOISE } from '../../data/noise.ts';
import type { Sim } from '../sim.ts';
import { rattling } from './decoy.ts';
import { carries } from './weather.ts';
import type { Body, Noise, SimEvent } from '../types.ts';

/**
 * Works out what could be heard in this tick from everything that happened in it, so that nothing that makes a noise has to know who listens.
 * It has to come after all that. So the Kept hear a sound one tick later, which is why it is part of the saved state.
 */
export function stepNoise(sim: Sim): void {
  const p = sim.state.player;
  const noises: Noise[] = [];
  const share = carries(sim);
  if (p.noise > 0) noises.push({ kind: 'step', x: p.x, y: p.y, radius: p.noise * share, of: p.id });
  noises.push(...noisesOf(sim));
  // All of the time, not only at each beat, or it would be drowned out by every step in between.
  for (const d of rattling(sim)) noises.push({ kind: 'rattle', x: d.x, y: d.y, radius: NOISE.rattle * share, of: 0 });
  sim.state.noises = noises;
}

/** What could be heard of everything that has just happened. */
function noisesOf(sim: Sim): Noise[] {
  const share = carries(sim);
  return sim.events.flatMap((e): Noise[] => {
    const kind = kindOf(e);
    return kind && 'x' in e ? [{ kind, x: e.x, y: e.y, radius: NOISE[kind] * share, of: e.type === 'keptHit' || e.type === 'animalHit' || e.type === 'animalStop' ? e.id : kind === 'wreck' || kind === 'collapse' ? 0 : sim.state.player.id }] : [];
  });
}
/** The same for what was done on a page, while the world stood still: it is heard as soon as that goes on. */
export const noteNoises = (sim: Sim): void => void sim.state.noises.push(...noisesOf(sim));

/** What a stroke at a node sounds like, and the last one. */
const HITS: Partial<Record<Harvest, keyof typeof NOISE>> = { chop: 'chop', mine: 'mine', force: 'force', cut: 'cut', break: 'mine' };
const FALLS: Partial<Record<Harvest, keyof typeof NOISE>> = { chop: 'treeFall', mine: 'rockBreak', force: 'force', cut: 'cut', break: 'rockBreak' };

function kindOf(e: SimEvent): keyof typeof NOISE | null {
  switch (e.type) {
    case 'swing':
    case 'shoot':
    case 'rummage':
    case 'crack':
    case 'cough':
      return e.type;
    case 'nodeHit':
      return HITS[NODES[e.kind].harvest] ?? null;
    case 'nodeGone':
      return FALLS[NODES[e.kind].harvest] ?? null;
    case 'packBack':
    case 'relocated':
      return 'rummage';
    case 'keptHit':
      return e.trap ? 'trap' : 'fight';
    case 'animalHit':
    case 'playerHurt':
      return 'fight';
    case 'animalStop':
      return e.at === 'wall' ? 'fight' : null;
    case 'worked':
      return e.verb === 'build' || e.verb === 'repair' ? 'build' : 'rummage';
    case 'pieceHit':
      return 'wreck';
    case 'bell':
      return e.right ? null : 'bell';
    case 'relay':
      return e.on ? 'relay' : null;
    case 'pieceGone':
      return e.broken ? 'collapse' : 'build';
    default:
      return null;
  }
}

/** The clearest thing that somebody can hear, or null. What comes from their own body tells them nothing, nor does a `known` kind of noise. */
export function hearFrom(sim: Sim, who: Body, known?: Noise['kind']): Noise | null {
  let best: Noise | null = null;
  let clear = 0;
  for (const n of sim.state.noises) {
    const over = n.radius - Math.hypot(n.x - who.x, n.y - who.y);
    if (n.of === who.id || n.kind === known || over <= clear) continue;
    clear = over;
    best = n;
  }
  return best;
}
