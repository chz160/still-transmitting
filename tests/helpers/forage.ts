import { ANIMALS } from '../../src/data/animals.ts';
import { AWAITED, RECIPES, type RecipeId } from '../../src/data/recipes.ts';
import type { ItemId } from '../../src/data/items.ts';
import { NODES } from '../../src/data/nodes.ts';
import { count, packSize } from '../../src/sim/pack.ts';
import { Rng } from '../../src/sim/rng.ts';
import type { Point } from '../../src/sim/path.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { pickTarget, type Target } from '../../src/sim/systems/context.ts';
import { recipeState } from '../../src/sim/systems/crafting.ts';
import { G } from '../../src/sim/world/area.ts';
import { idleInput, type Command, type Input } from '../../src/sim/types.ts';
import { Hunter } from './hunter.ts';

/** More of one thing than any recipe takes. */
const MANY = 20;

/**
 * Someone who only sends `Input`, like a person. Without `eyes` they know where everything is. With them they see that many metres, wander
 * where they see nothing useful, and take a moment to decide each time.
 */
export class Forager {
  /** What was handed over because its source is not in the game yet. */
  readonly given = new Set<ItemId>();
  constructor(readonly sim: Sim, private readonly eyes = Infinity, private readonly rng = Rng.seeded(sim.state.seed + 99)) {}

  private step(input: Partial<Input>): void {
    this.sim.step({ ...idleInput(), ...input });
    if (this.sim.state.player.defeated) throw new Error(`died of ${this.sim.state.player.cause}`);
  }

  send(...commands: Command[]): void {
    this.step({ commands });
  }

  have(item: ItemId): number {
    return count(this.sim.state.player.pack, item);
  }

  /** Every place that gives this, nearest first. */
  private places(item: ItemId): { at: Point; is: (t: Target | null) => boolean }[] {
    const { sim } = this;
    const { area, state: { player: p } } = sim;
    const seen = (at: Point) => Math.hypot(at.x - p.x, at.y - p.y) <= this.eyes;
    const out: { at: Point; is: (t: Target | null) => boolean }[] = [];
    if (item === 'dirtyWater') area.fresh.forEach((f, i) => f && out.push({ at: { x: (i % area.w) + 0.5, y: Math.floor(i / area.w) + 0.5 }, is: (t) => t?.verb === 'fill' && !t.obstacle }));
    // Trees and rocks are slow by hand, so what only has to be picked up comes first.
    const cost = (kind: keyof typeof NODES) => (NODES[kind].harvest === 'chop' ? 25 : 0);
    const nodes = area.nodes.filter((n) => sim.nodeOn(area, n.tile) && NODES[n.kind].drops.some((d) => d.item === item) && !(NODES[n.kind].harvest === 'mine' && !this.have('stonePick')));
    nodes.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) + cost(a.kind) - Math.hypot(b.x - p.x, b.y - p.y) - cost(b.kind));
    return [...out, ...nodes.map((n) => ({ at: n, is: (t: Target | null) => t !== null && 'node' in t && t.node === n.tile && !t.obstacle }))].filter((o) => seen(o.at));
  }

  /** Walks until the button is on what was wanted. False if there is no way. */
  private go(at: Point, is: (t: Target | null) => boolean): boolean {
    const { sim } = this;
    const p = sim.state.player;
    const route = sim.paths.find(sim.area, p, at, { near: 1 });
    if (!route) return false;
    for (let i = 0; i < 30 * 60; i++) {
      const t = pickTarget(sim);
      if (is(t)) return true;
      while (route.length && Math.hypot(route[0]!.x - p.x, route[0]!.y - p.y) < 0.25) route.shift();
      const to = route[0] ?? at;
      const d = Math.hypot(to.x - p.x, to.y - p.y) || 1;
      const tilt = 0.8;
      this.step({ move: { x: ((to.x - p.x) / d) * tilt, y: ((to.y - p.y) / d) * tilt } });
      if (!route.length && i > 30 * 40) return false;
    }
    return false;
  }

  /** A walk of a few seconds to somewhere else. */
  private wander(): void {
    const { area, state: { player: p } } = this.sim;
    for (let i = 0; i < 50; i++) {
      const ang = this.rng.range(0, Math.PI * 2);
      const at = { x: p.x + Math.cos(ang) * 9, y: p.y + Math.sin(ang) * 9 };
      const tile = Math.floor(at.y) * area.w + Math.floor(at.x);
      if (area.ground[tile] === undefined || area.ground[tile] === G.shallow || !this.sim.paths.open(area, Math.floor(at.x), Math.floor(at.y))) continue;
      if (this.sim.paths.find(area, p, at)) return void this.go(at, () => Math.hypot(at.x - p.x, at.y - p.y) < 1.5);
    }
    throw new Error('nowhere to go');
  }

  /** Makes a bow and arrows if need be, and goes after deer until there are n of what they give. */
  private hunt(item: ItemId, n: number): void {
    const { state } = this.sim;
    const p = state.player;
    if (!this.have('bow')) this.make('bow');
    const hunter = new Hunter(this.sim, 'deer');
    for (let tries = 0; this.have(item) < n; tries++) {
      if (tries > 20) throw new Error(`no luck in getting ${item}`);
      while (this.have('arrow') < 5) this.make('arrows');
      this.send({ type: 'equip', item: 'bow' });
      hunter.hunt(60);
      // With a bow in hand the button goes to every deer in view that they look at, also while they want to fill a bottle.
      this.send({ type: 'equip', item: null });
      // It lies there for a moment before it can be picked up.
      for (let i = 0; i < 45; i++) this.step({});
      for (const d of state.drops.filter((o) => o.item === item)) this.go(d, () => !state.drops.includes(d) || Math.hypot(d.x - p.x, d.y - p.y) < 0.3);
      for (let i = 0; i < 30; i++) this.step({ action: pickTarget(this.sim)?.verb === 'pickup' });
    }
  }

  /** Throws out what they have far too much of when the bag is nearly full, as a person would. Bushes give more leaves than anybody needs. */
  private tidy(): void {
    const { pack } = this.sim.state.player;
    if (pack.length < packSize(this.sim.state.player) - 2) return;
    for (const item of new Set(pack.map((s) => s.item))) if (this.have(item) > MANY) this.send({ type: 'drop', item, count: this.have(item) - MANY });
  }

  /** Goes on gathering until there are n. */
  gather(item: ItemId, n: number): void {
    const { sim } = this;
    while (this.have(item) < n) {
      if (AWAITED[item]) {
        this.given.add(item);
        sim.state.player.pack.push({ item, n });
        return;
      }
      if (ANIMALS.deer.drops.some((d) => d.item === item)) return this.hunt(item, n);
      if (this.eyes < Infinity) for (let i = 0; i < 45; i++) this.step({});
      this.tidy();
      const place = this.places(item).find((o) => this.go(o.at, o.is));
      if (!place && this.eyes < Infinity) {
        this.wander();
        continue;
      }
      if (!place) throw new Error(`nothing left that gives ${item}`);
      // Holds the button until the place is used up and what came out of it is in the bag, or there is enough water.
      for (let i = 0; i < 30 * 40; i++) {
        const t = pickTarget(sim);
        const act = sim.state.player.act;
        if (!act && !(t && !t.obstacle && (place.is(t) || t.verb === 'pickup')) && !sim.state.drops.some((d) => d.delay > 0)) break;
        if (item === 'dirtyWater' && this.have(item) >= n) break;
        this.step({ action: t !== null && !t.obstacle && (place.is(t) || t.verb === 'pickup') });
      }
    }
  }

  /** Makes something from nothing, with everything that goes into it. */
  make(id: RecipeId): void {
    const { needs } = RECIPES[id];
    for (let round = 0; ; round++) {
      const lacks = recipeState(this.sim, id).missing[0];
      if (!lacks) break;
      if (round > 60) throw new Error(`cannot get ${lacks.item} for ${id}`);
      const made = (Object.keys(RECIPES) as RecipeId[]).find((r) => RECIPES[r].makes === lacks.item);
      if (made) this.make(made);
      else this.gather(lacks.item, needs[lacks.item]!);
    }
    const { makes, n } = RECIPES[id];
    const before = this.have(makes);
    this.send({ type: 'craft', recipe: id });
    if (this.have(makes) !== before + n) throw new Error(`${id} was not made`);
  }
}
