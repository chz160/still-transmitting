import { OMENS } from '../data/attention.ts';
import type { SoundName } from '../data/cues.ts';
import type { NodeKind } from '../data/nodes.ts';
import { DAY_SIGHT } from '../data/light.ts';
import { DT } from '../data/tuning.ts';
import type { Sim } from '../sim/sim.ts';
import { gathering, hushed } from '../sim/systems/attention.ts';
import { phase } from '../sim/systems/time.ts';

/** Something that is heard from a place. */
export interface Omen {
  sound: Extract<SoundName, 'chirp' | 'flutter' | 'hum'>;
  x: number;
  y: number;
  gain: number;
}

const PERCHES: ReadonlySet<NodeKind> = new Set(['pine', 'birch', 'paleTree', 'deadTree', 'bush']);

/**
 * Birds, and the hum before a raid. Birds sing by day until one of the Kept comes near: then they fly up from a tree on that side, and it is quiet.
 * They are silent in fog. Before a raid they are gone from dusk on, and the hum takes their place. This is only sound and picture, so it is worked out here and never saved.
 */
export class Omens {
  /** Seconds until the next bird, and until the next swell of the hum. */
  private bird: number = OMENS.bird[0];
  private hum = 0;
  private singing = false;

  /** Call once after each tick. `random` gives numbers from 0 to 1. */
  step(sim: Sim, random: () => number = Math.random): Omen | null {
    const p = sim.state.player;
    if (sim.area.id !== 'island') {
      // Whoever comes back hears it all anew: the birds that sang when they left have not been waiting to fly up.
      Object.assign(this, { bird: OMENS.calm, hum: 0, singing: false });
      return null;
    }
    this.hum -= DT;
    this.bird -= DT;
    // None sings in fog, and then none flies up either: that would show on which side somebody is whom the fog hides.
    const fog = sim.clearFor < DAY_SIGHT;
    if (fog) Object.assign(this, { singing: false, bird: Math.max(this.bird, OMENS.calm) });
    const near = gathering(sim);
    if (near) {
      if (this.singing) return this.fly(sim, near.from);
      if (this.hum > 0) return null;
      this.hum = OMENS.hum;
      const [least, most] = OMENS.humGain;
      return { sound: 'hum', x: p.x + Math.cos(near.from) * OMENS.humAt, y: p.y + Math.sin(near.from) * OMENS.humAt, gain: least + (most - least) * near.near };
    }
    // Nobody sings in the dark.
    if (phase(sim) === 'night') this.singing = false;
    else if (hushed(sim)) {
      if (this.singing) return this.fly(sim, sideOfTheNearest(sim));
      this.bird = Math.max(this.bird, OMENS.calm);
    } else if (this.bird <= 0) {
      const [least, most] = OMENS.bird;
      this.bird = least + random() * (most - least);
      const at = perch(sim, random() * Math.PI * 2, Math.PI);
      if (!at) return null;
      this.singing = true;
      return { sound: 'chirp', ...at, gain: 1 };
    }
    return null;
  }

  private fly(sim: Sim, from: number): Omen | null {
    this.singing = false;
    this.bird = OMENS.calm;
    const at = perch(sim, from, 0.9);
    return at && { sound: 'flutter', ...at, gain: 1 };
  }
}

function sideOfTheNearest(sim: Sim): number {
  const { kept, player: p } = sim.state;
  const away = (k: { x: number; y: number }) => Math.hypot(k.x - p.x, k.y - p.y);
  const [k] = kept.filter((o) => o.area === p.area && !o.dead).sort((a, b) => away(a) - away(b));
  return k ? Math.atan2(k.y - p.y, k.x - p.x) : 0;
}

/** The tree or bush that lies best in a direction, within `side` radians of it, or null. */
function perch(sim: Sim, ang: number, side: number): { x: number; y: number } | null {
  const a = sim.area;
  const { x: px, y: py } = sim.state.player;
  const [least, most] = OMENS.perch;
  let best: { x: number; y: number } | null = null;
  let off = side;
  for (let y = Math.max(0, Math.floor(py - most)); y <= Math.min(a.h - 1, py + most); y++) {
    for (let x = Math.max(0, Math.floor(px - most)); x <= Math.min(a.w - 1, px + most); x++) {
      const n = sim.nodeOn(a, y * a.w + x);
      if (!n || !PERCHES.has(n.kind)) continue;
      const d = Math.hypot(n.x - px, n.y - py);
      const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(n.y - py, n.x - px) - ang), Math.cos(Math.atan2(n.y - py, n.x - px) - ang)));
      if (d < least || d > most || turn >= off) continue;
      off = turn;
      best = { x: n.x, y: n.y };
    }
  }
  return best;
}
