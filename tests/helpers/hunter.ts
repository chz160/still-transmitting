import { ANIMALS, LIVES, type AnimalKind } from '../../src/data/animals.ts';
import { REGION_IDS } from '../../src/data/regions.ts';
import { angleDiff } from '../../src/sim/move.ts';
import type { Point } from '../../src/sim/path.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget } from '../../src/sim/systems/context.ts';
import { isAnimal } from '../../src/sim/systems/foes.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { idleInput, type Animal, type Input } from '../../src/sim/types.ts';

/** How far to each side the picture shows something, in metres: a hunter does not know about what is outside of it. */
const PICTURE = 11;

/**
 * Somebody who hunts one kind of animal and only sends `Input`, like a person. They know nothing but what they can see, walk about until something
 * turns up, creep up on it, stop when it looks up, and go after one that they have hit. Every decision comes a moment late.
 */
export class Hunter {
  /** Seconds that the hunt took, arrows shot, and how many hit. */
  seconds = 0;
  shots = 0;
  hits = 0;
  private readonly rng: Rng;
  private to: Point | null = null;
  private route: Point[] = [];
  private lost = 0;
  /** The one they are after, and where they last saw it. */
  private prey: { an: Animal; at: Point } | null = null;
  private held = idleInput();

  constructor(readonly sim: Sim, readonly kind: AnimalKind, seed = 1, private readonly creep = true) {
    this.rng = Rng.seeded(seed + 700);
  }

  private walk(at: Point, tilt: number): Partial<Input> {
    const { sim } = this;
    const p = sim.state.player;
    // A new way now and then, or when the old one leads elsewhere.
    if (!this.to || Math.hypot(this.to.x - at.x, this.to.y - at.y) > 1.5 || !this.route.length) {
      this.to = { x: at.x, y: at.y };
      this.route = sim.paths.find(sim.area, p, at, { near: 1, limit: 6000, who: 'player' }) ?? [];
    }
    while (this.route.length && Math.hypot(this.route[0]!.x - p.x, this.route[0]!.y - p.y) < 0.35) this.route.shift();
    const next = this.route[0] ?? at;
    const d = Math.hypot(next.x - p.x, next.y - p.y) || 1;
    return { move: { x: ((next.x - p.x) / d) * tilt, y: ((next.y - p.y) / d) * tilt } };
  }

  private decide(): Partial<Input> {
    const { sim, kind } = this;
    const p = sim.state.player;
    const d = (o: Point) => Math.hypot(o.x - p.x, o.y - p.y);
    const seen = sim.state.animals.filter((o) => o.kind === kind && o.mode !== 'down' && d(o) < PICTURE && sees(sim, o));
    // The one that is hurt first, then the nearest.
    seen.sort((a, b) => Number(b.hp < ANIMALS[kind].hp) - Number(a.hp < ANIMALS[kind].hp) || d(a) - d(b));
    const an = seen[0];
    if (an) {
      this.prey = { an, at: { x: an.x, y: an.y } };
      this.lost = 0;
      const t = pickTarget(sim);
      if (t?.verb === 'attack' && isAnimal(t.foe) && t.foe.kind === kind) return { action: true };
      const hurt = an.hp < ANIMALS[kind].hp;
      // It has looked up: stand still until it goes on feeding, unless it is running already.
      if (this.creep && !hurt && an.mode === 'alert' && d(an) < ANIMALS[kind].wary.walk) return {};
      return this.walk(an, hurt || an.mode === 'flee' || !this.creep ? 1 : d(an) < ANIMALS[kind].wary.walk + 2 ? 0.45 : 0.8);
    }
    // Where it went out of sight.
    if (this.prey && this.lost < 6 && d(this.prey.at) > 1.5) {
      const { an: gone, at } = this.prey;
      // It ran on for a moment while they were looking.
      if (this.lost < 0.3) this.prey.at = { x: gone.x, y: gone.y };
      return this.walk(at, 1);
    }
    this.prey = null;
    if (!this.to || d(this.to) < 2 || !this.route.length) {
      // Into the part of the island where they live, and there from one place to the next.
      const { area } = sim;
      const own = area.nodes.filter((n) => REGION_IDS[area.region[n.tile]!] === LIVES[kind].region);
      // The small map has no regions.
      const wild = own.length ? own : [...area.nodes];
      wild.sort((a, b) => d(a) - d(b));
      const near = wild.filter((n) => d(n) > 12 && d(n) < 32);
      const at = near.length ? near[this.rng.int(0, near.length - 1)]! : wild[0]!;
      this.to = null;
      return this.walk(at, 0.8);
    }
    return this.to ? this.walk(this.to, 0.8) : {};
  }

  step(): void {
    const { sim } = this;
    // Five decisions a second.
    if (sim.state.tick % 6 === 0) this.held = { ...idleInput(), ...this.decide() };
    this.lost += 1 / 30;
    this.seconds += 1 / 30;
    sim.step(this.held);
    this.shots += sim.events.filter((e) => e.type === 'shoot').length;
    this.hits += sim.events.filter((e) => e.type === 'animalHit').length;
  }

  /** Goes on until one of them is down. False if that takes too long. */
  hunt(max: number): boolean {
    for (let i = 0; i < max * 30; i++) {
      this.step();
      if (this.sim.events.some((e) => e.type === 'animalHit' && e.dead && e.kind === this.kind)) return true;
    }
    return false;
  }
}

/** Somebody who has read what a boar does: waits for the charge, dodges to the side of it, and hits back while it pants. `react` is seconds. */
export function matador(seed: number, { react = 0.3, slips = 0.08 } = {}): (sim: Sim) => Partial<Input> {
  const r = Rng.seeded(seed + 500);
  let notice = Infinity;
  return (sim) => {
    const p = sim.state.player;
    if (sim.events.some((e) => e.type === 'animalWindup')) notice = r.chance(slips) ? Infinity : react * r.range(0.8, 1.4);
    const an = sim.state.animals.filter((o) => o.mode !== 'down').sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    if (!an) return {};
    const d = Math.hypot(an.x - p.x, an.y - p.y) || 0.01;
    const to = { x: (an.x - p.x) / d, y: (an.y - p.y) / d };
    if (an.mode === 'strike' || an.mode === 'charge') {
      // They look at the button: it lights up once the boar has chosen its line.
      notice -= 1 / 30;
      const line = Math.abs(angleDiff(an.facing, Math.atan2(-to.y, -to.x)));
      return { dodge: notice <= 0 && p.dodgeCd <= 0 && (an.mode === 'charge' || an.t > 0.55) && line < 0.6 };
    }
    if (an.mode === 'recover') return { move: { x: to.x * (d > 1.7 ? 1 : 0), y: to.y * (d > 1.7 ? 1 : 0) }, action: d < 2.7 };
    return {};
  };
}
