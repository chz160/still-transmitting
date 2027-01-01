import { HUNT, SEWS } from '../../data/bot.ts';
import { ANIMALS, LIVES, type AnimalKind } from '../../data/animals.ts';
import { RECIPES, type RecipeId } from '../../data/recipes.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../../sim/path.ts';
import { regionAt } from '../../sim/world/area.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import { explore } from './explore.ts';
import { bestWeapon } from './fight.ts';

/** Those that give hide. A hare is gone before anybody with a spear is near it, and a crab gives nothing to wear. */
const GAME = (Object.keys(ANIMALS) as AnimalKind[]).filter((kind) => ANIMALS[kind].drops.some((d) => d.item === 'hide'));

/** The hides for the next thing that it would like to wear. */
export function hidesWanted(m: Mind): number {
  const next = SEWS.find((id) => !m.owns(id));
  return next ? Math.max(0, (RECIPES[next as RecipeId].needs.hide ?? 0) - m.have('hide')) : 0;
}

/** Somebody who hunts: creeps up to a deer or a boar, strikes, and runs after what is hurt. What the boar does about it is for the layer that fights. */
export class Hunt implements Layer {
  readonly name = 'hunt';
  private day = -1;
  /** Ticks that it has spent on it today. */
  private spent = 0;
  private prey: { id: number; since: number } | null = null;
  private leaves = new Map<number, number>();
  /** Where such animals were last seen. */
  private seen = new Map<number, Point>();

  think(m: Mind): Act | null {
    const { view: v, style, memory } = m;
    const p = v.me;
    if (!style.hunts || memory.area.cave) return null;
    if (v.day !== this.day) [this.day, this.spent] = [v.day, 0];
    for (const an of v.animals) if (GAME.includes(an.kind)) this.seen.set(an.id, { x: an.x, y: an.y });
    const best = bestWeapon(m);
    const [from, to] = HUNT.hours;
    if (!best || !m.piece('shelter') || !hidesWanted(m) || p.hp < style.healBelow || v.time < from || v.time > to || this.spent > HUNT.most * TICK_RATE) return null;
    const an = v.animals.filter((o) => GAME.includes(o.kind) && o.d < HUNT.from && !((this.leaves.get(o.id) ?? 0) > v.tick)).sort((a, b) => a.d - b.d)[0];
    this.spent++;
    if (!an) {
      this.prey = null;
      return this.search(m);
    }
    if (this.prey?.id !== an.id) this.prey = { id: an.id, since: v.tick };
    const lost = v.tick - this.prey.since > HUNT.after * TICK_RATE;
    const runs = an.doing === 'flee';
    const move = lost ? null : m.legs.toward(`hunt ${an.id}`, an, 1, runs ? { hurry: true } : { quiet: an.d < HUNT.softly });
    if (!move) {
      this.leaves.set(an.id, v.tick + HUNT.leaves * TICK_RATE);
      return null;
    }
    if (p.weapon !== best) return { why: `takes the ${best}`, commands: [{ type: 'equip', item: best }] };
    const why = `hunts the ${an.kind}`;
    if (v.target?.verb === 'attack' && v.target.foe.id === an.id) return { why, move, action: true };
    // It has looked up. Whoever stands still now is forgotten again.
    if (an.doing !== 'alert' || an.d < 3) return { why, move };
    m.legs.rest();
    return { why, rest: true };
  }

  /** Where it has seen some, or else where it knows that they live. */
  private search(m: Mind): Act | null {
    const { me } = m.view;
    for (const [id, at] of [...this.seen].sort(([, a], [, b]) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))) {
      if (Math.hypot(at.x - me.x, at.y - me.y) < HUNT.softly / 2) this.seen.delete(id);
      else {
        const move = m.legs.toward(`hunting ${id}`, at, 1);
        if (move) return { why: 'goes to where it has seen game', move };
        this.seen.delete(id);
      }
    }
    const homes = GAME.map((kind) => LIVES[kind].region);
    return explore(m, 'looks for game', (x, y) => (homes.includes(regionAt(m.memory.area, x, y)) ? 0 : 60));
  }
}
