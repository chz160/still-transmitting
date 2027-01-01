import type { Material } from 'three';
import { SIGHT } from '../data/cues.ts';
import { tells } from '../data/difficulty.ts';
import { WARDEN_STANCES } from '../data/wardenScene.ts';
import { angleDiff } from '../sim/move.ts';
import type { Sim } from '../sim/sim.ts';
import { sees } from '../sim/systems/light.ts';
import { blowDue, blowOf } from '../sim/systems/warden.ts';
import type { Kept } from '../sim/types.ts';
import type { Area } from '../sim/world/area.ts';
import { KeptView } from './actors.ts';
import { applyPose } from './anim.ts';
import type { Figure } from './models/people.ts';

type Turn = readonly [x: number, y: number, z: number];
/** How he holds himself, in turns of the bones. A limb goes forward with a negative x. What is left out moves as it does in everybody. */
interface Hold {
  /** Metres that the hips are lower than when he stands. */
  sinks?: number;
  /** All of him, around the hips. */
  lean?: Turn;
  body?: Turn;
  head?: Turn;
  armL?: Turn;
  armR?: Turn;
  legL?: Turn;
  legR?: Turn;
}
const LIMBS = ['lean', 'body', 'head', 'armL', 'armR', 'legL', 'legR'] as const;

/**
 * Each of them has an outline that none of the others has, because that is what tells his blows apart for somebody who neither hears them nor looks at the ground: one arm out to the side, both arms up, a fist in the
 * ground, head down with both arms back. The right one is the arm that the root has thickened.
 */
const HOLDS = {
  /** As the scene in which he is met leaves off. */
  hangs: { sinks: 0.12, ...WARDEN_STANCES.slumps },
  heaves: { sinks: 0.05, ...WARDEN_STANCES.strains },
  /** Listens into the dark, one hand held out. */
  listens: { sinks: 0.1, body: [0.3, 0.25, 0], head: [0.1, 0.5, 0.25], armL: [-1.25, 0, -0.35], armR: [0.2, 0, 0.25] },
  /** The heavy arm far out to the side and back. */
  swings: { sinks: 0.08, body: [0.12, -0.95, 0], head: [0, 0.75, 0], armL: [-0.7, 0, 0.25], armR: [0.2, 0, 1.55], legL: [-0.35, 0, 0], legR: [0.35, 0, 0] },
  swung: { sinks: 0.18, body: [0.4, 1.05, 0], head: [0.1, -0.7, 0], armL: [0.6, 0, -0.5], armR: [-1.35, 0, -0.35], legL: [-0.2, 0, 0], legR: [0.45, 0, 0] },
  /** Both arms straight up, on his toes. */
  lifts: { sinks: -0.1, body: [-0.35, 0, 0], head: [-0.3, 0, 0], armL: [-2.95, 0, -0.18], armR: [-2.95, 0, 0.18], legL: [-0.1, 0, -0.06], legR: [0.25, 0, 0.06] },
  slams: { sinks: 0.42, body: [1.05, 0, 0], head: [-0.3, 0, 0], armL: [-1.15, 0, -0.1], armR: [-1.15, 0, 0.1], legL: [-1.0, 0, -0.1], legR: [0.55, 0, 0.1] },
  /** On one knee, with his fist in the ground. */
  digs: { sinks: 0.55, body: [0.85, 0.35, 0], head: [-0.55, -0.2, 0], armL: [0.5, 0, -0.55], armR: [-0.95, 0, 0.1], legL: [-1.5, 0, -0.1], legR: [0.85, 0, 0.1] },
  /** Low, head first, with both arms behind him. */
  braces: { sinks: 0.28, lean: [0.35, 0, 0], body: [0.75, 0, 0], head: [-0.65, 0, 0], armL: [1.15, 0, -0.45], armR: [1.15, 0, 0.45], legL: [-1.05, 0, 0], legR: [0.55, 0, 0] },
  /** Out of breath, with his hands on his knees. */
  bends: { sinks: 0.2, body: [0.8, 0, 0], head: [0.25, 0, 0], armL: [-0.75, 0, 0.1], armR: [-0.7, 0, -0.05], legL: [-0.45, 0, -0.12], legR: [-0.35, 0, 0.12] },
  /** Down on both knees in the wires. */
  kneels: { sinks: 0.68, lean: [0.05, 0, 0], body: [0.55, 0.25, 0.15], head: [0.4, 0, 0.3], armL: [-0.5, 0, -0.35], armR: [0.3, 0, 0.5], legL: [1.25, 0, -0.15], legR: [1.1, 0, 0.15] },
  /** On the floor with his hands in his lap, off duty. */
  sits: { sinks: 0.98, lean: [-0.08, 0, 0], body: [0.3, 0, 0], head: [0.42, 0, 0], armL: [-0.62, 0, 0.32], armR: [-0.62, 0, -0.18], legL: [-1.42, 0, -0.16], legR: [-1.36, 0, 0.16] },
} as const satisfies Record<string, Hold>;
export type HoldId = keyof typeof HOLDS;

const ease = (t: number) => t * t * (3 - 2 * t);
const part = (t: number, from: number, to: number) => ease(Math.max(0, Math.min(1, (t - from) / (to - from))));

/** Puts a figure so far (0 to 1) from how it is into one of those. */
export function holdSo(f: Figure, id: HoldId, share: number): void {
  if (share <= 0) return;
  const to: Hold = HOLDS[id];
  f.bones[0]!.position.y -= (to.sinks ?? 0) * share;
  LIMBS.forEach((name, i) => {
    const want = to[name];
    if (!want) return;
    const { rotation: r } = f.bones[i]!;
    r.set(r.x + (want[0] - r.x) * share, r.y + (want[1] - r.y) * share, r.z + (want[2] - r.z) * share);
  });
}

/** What he shines with in the dark phase. */
const GLOW = { color: 0x24685a, much: 0.42 };

/** Where his health bar is, in metres over the ground. */
export const WARDEN_HEAD = 3.7;

/** How long he takes for a new way to stand, in seconds. A blow comes down faster than anything else. */
const TURNS = { blow: 0.09, else: 0.22 };

/** The Warden. He is drawn like any of the Kept, but nothing that he does is like what they do. */
export class WardenView extends KeptView {
  private now: { hold: HoldId | null; share: number } = { hold: null, share: 1 };
  private was: HoldId | null = null;
  /** Of his last blow: how he stands while he is open depends on it. */
  private blow: HoldId = 'bends';

  constructor(material: Material, id: number) {
    super('warden', material, id);
  }

  override sync(k: Kept, sim: Sim, a: Area, alpha: number, dt: number): void {
    this.show(sees(sim, k), dt, SIGHT.linger);
    this.place(a, k, alpha, dt);
    const o = this.pose;
    const blow = blowOf(k);
    const due = blow ? blowDue(k, blow) : 0;
    const wide = blow || (k.mode !== 'down' && o.hurt < SIGHT.struck) ? 1.5 : 0;
    this.open = this.open < wide ? Math.min(wide, this.open + dt * 15) : Math.max(wide, this.open - dt * 4);
    o.look = k.mode === 'stalk' && sim.state.finale.stage < 3 ? Math.max(-0.9, Math.min(0.9, angleDiff(k.facing, Math.atan2(sim.state.player.y - k.y, sim.state.player.x - k.x)))) : 0;
    o.crouch = k.mode === 'stalk' ? 0.35 : 0;
    applyPose(this.figure, o);
    const { hold, share, quick } = this.wants(k, sim, due);
    if (hold !== this.now.hold) {
      this.was = this.now.hold;
      this.now = { hold, share: 0 };
    }
    this.now.share = Math.min(1, this.now.share + dt / (quick ? TURNS.blow : TURNS.else));
    if (this.was) holdSo(this.figure, this.was, 1 - ease(this.now.share));
    if (hold) holdSo(this.figure, hold, ease(this.now.share) * share);
    // Trembles once it is about to come down.
    if (due > 0.55 && blow !== 'rush') this.figure.bones[4]!.rotation.z += Math.sin(o.time * 60) * 0.04;
    const raised = blow !== null && k.mode !== 'rush' && tells(sim.state.difficulty, 'glow');
    // Where nothing shines on him the growth does, so that all of him can be made out from across the room, on a phone by day as well.
    const dark = sim.state.finale.stage === 3 && k.mode !== 'down';
    this.light(0xa9b8ad, raised ? due : dark ? GLOW.much : -1, raised ? 0x8a3a14 : GLOW.color);
  }

  private wants(k: Kept, sim: Sim, due: number): { hold: HoldId | null; share: number; quick?: boolean } {
    switch (k.mode) {
      case 'rooted':
        return { hold: 'hangs', share: 1 };
      case 'wake': {
        if (sim.state.finale.stage === 3) return { hold: 'listens', share: 1 };
        const t = k.t / Math.max(0.1, k.until);
        return t < 0.7 ? { hold: 'heaves', share: 1 } : { hold: null, share: 1 };
      }
      case 'swing':
        this.blow = 'swung';
        return { hold: 'swings', share: part(due, 0, 0.35) };
      case 'slam':
        this.blow = 'slams';
        return { hold: 'lifts', share: part(due, 0, 0.35) };
      case 'burst':
        this.blow = 'digs';
        return { hold: 'digs', share: 1 };
      case 'brace':
      case 'rush':
        this.blow = 'bends';
        return { hold: 'braces', share: 1 };
      case 'recover':
        // First he stands as the blow has left him, then he gets his breath back.
        return k.t < k.until * 0.45 ? { hold: this.blow, share: 1, quick: true } : { hold: 'bends', share: 1 };
      case 'stagger':
        return { hold: 'kneels', share: 1, quick: true };
      case 'down':
        return { hold: 'sits', share: 1 };
      default: {
        // After one that has landed he goes on at once, but it has to be seen that it came down.
        if (this.blow !== 'bends' && k.t < 0.16) return { hold: this.blow, share: 1, quick: true };
        this.blow = 'bends';
        return { hold: sim.state.finale.stage === 3 && k.quiet > 1 ? 'listens' : null, share: 0.8 };
      }
    }
  }
}
