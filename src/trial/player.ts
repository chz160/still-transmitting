import { Rng } from '../sim/rng.ts';
import type { Sim } from '../sim/sim.ts';
import { depthIn, isOpenWarden } from '../sim/systems/warden.ts';
import { idleInput, type Input } from '../sim/types.ts';
import type { Trial } from './scenes.ts';

/** Seconds from one place that is walked to to the next, and from one turn of the picture to the next. */
const WALKS = [1.2, 2.6] as const;
export const TURNS = 9;

/**
 * Plays a scene for whoever holds the phone, so that each run is the same: walks about, strikes at what is near, gets out of the way, and now and then works at what the button offers. No good
 * player, but the picture and the simulation have to do for it what they do for one. Costs next to nothing itself, because its time counts as the game's.
 */
export function player({ around }: Trial): (sim: Sim) => Input {
  const r = Rng.seeded(41);
  let to = { x: around.x, y: around.y };
  let until = 0;
  return (sim) => {
    const { tick, player: p, kept } = sim.state;
    const input = idleInput();
    let near: (typeof kept)[number] | null = null;
    let d = 6;
    for (const k of kept) {
      const far = k.mode === 'down' || k.area !== p.area ? Infinity : Math.hypot(k.x - p.x, k.y - p.y);
      if (far < d) [near, d] = [k, far];
    }
    const blow = near && (near.type === 'warden' ? depthIn(sim, near, p) > 0 && near.t > 0.45 : (near.mode === 'strike' || near.mode === 'sweep') && near.t > 0.3 && d < 3.4);
    if (near && blow) {
      // To the side, off the line between the two.
      const s = near.id % 2 ? 1 : -1;
      return { ...input, move: { x: (-(near.y - p.y) / d) * s, y: ((near.x - p.x) / d) * s }, dodge: p.dodgeCd <= 0 };
    }
    // They do not run after anybody: the fight is where the scene is.
    const strayed = Math.hypot(p.x - around.x, p.y - around.y) > around.r + 2;
    if (near && !strayed && (near.type === 'warden' ? isOpenWarden(sim, near) && d < 4.5 : d < 2.6)) {
      const walk = d > 1.7 ? 0.9 : 0.1;
      return { ...input, move: { x: ((near.x - p.x) / d) * walk, y: ((near.y - p.y) / d) * walk }, action: d < 2.6 && tick % 20 < 10 };
    }
    if (tick >= until || Math.hypot(to.x - p.x, to.y - p.y) < 0.5 || Math.hypot(to.x - around.x, to.y - around.y) > around.r + 1) {
      const a = r.range(0, Math.PI * 2);
      const far = around.r * Math.sqrt(r.next());
      to = { x: around.x + Math.cos(a) * far, y: around.y + Math.sin(a) * far };
      until = tick + Math.round(r.range(...WALKS) * 30);
    }
    const l = Math.hypot(to.x - p.x, to.y - p.y) || 1;
    // Every third time they stop for what there is to do.
    const works = Math.floor(tick / 90) % 3 === 2;
    return { ...input, move: works ? input.move : { x: (to.x - p.x) / l, y: (to.y - p.y) / l }, action: works };
  };
}
