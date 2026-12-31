import { BOT, STYLES, type Style } from '../../../src/data/bot.ts';
import { TICK_RATE } from '../../../src/data/tuning.ts';
import type { EndId } from '../../../src/data/after.ts';
import { TIME } from '../../../src/data/light.ts';
import { NODES } from '../../../src/data/nodes.ts';
import { MAP_CELL, type PlaceId } from '../../../src/data/places.ts';
import { FIRE } from '../../../src/data/structures.ts';
import { AnimalSigns } from '../../../src/audio/animalSigns.ts';
import { Signs } from '../../../src/audio/signs.ts';
import { Bot } from '../../../src/bot/bot.ts';
import { bestWeapon } from '../../../src/bot/layers/fight.ts';
import { needs } from '../../../src/bot/layers/needs.ts';
import type { Act, Layer, Mind } from '../../../src/bot/mind.ts';
import { middle, unlit } from '../../../src/bot/places.ts';
import { isBeast } from '../../../src/bot/view.ts';
import { feed, goNear, obtain, workAt } from '../../../src/bot/work.ts';
import type { Point } from '../../../src/sim/path.ts';
import type { Sim } from '../../../src/sim/sim.ts';
import { isSeen, mapWidth } from '../../../src/sim/systems/places.ts';
import type { Input } from '../../../src/sim/types.ts';

/**
 * Who plays in the playthroughs: the automated player of `src/bot`, which knows no more than the picture and the sounds tell, with a wish of its own on top. A chapter that is about a raid needs
 * somebody loud, and one about a capture somebody who does not defend themselves. All that they do is still an `Input`.
 */
export type Wish =
  /** Lives as carefully as the bot does. */
  | { to: 'live' }
  /** Fells trees and breaks rocks around the camp all day, and stays up at night. */
  | { to: 'be loud' }
  /** Walks up to whoever is there and lets them strike. Where nobody is, waits outside, or in a cave goes to where it hears somebody. */
  | { to: 'fall'; in?: PlaceId }
  /** Walks there, over ground that it need not know yet. */
  | { to: 'go'; at: Point; near: number }
  /** Goes after crabs, hares and deer that it sees, and looks for some where there are none. */
  | { to: 'hunt' }
  /** Sees to it that there is a fire for the night, and stays beside it. The bot does without one if the day has gone into other things. */
  | { to: 'sit by the fire' };

const within = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** How far from the camp somebody loud goes for a tree or a rock, in metres. */
const YARD = 50;

export class Person {
  readonly bot: Bot;
  wish: Wish = { to: 'live' };
  /** Its own, because `awake` changes it on the way. */
  private readonly style: Style = { ...STYLES.careful };

  constructor({ seed, end, awake = false }: { seed: number; end?: EndId | undefined; awake?: boolean }) {
    this.bot = new Bot({ seed, style: this.style, ears: [new Signs(), new AnimalSigns()], ...(end && { end }) });
    this.awake = awake;
    const { mind } = this.bot;
    if (end === 'transmit') {
      // Whoever means to use it at the root does not leave it at home in the box.
      const needed = mind.needs.bind(mind);
      mind.needs = (item) => item === 'modulator' || needed(item);
    }
    const layers = this.bot.layers as Layer[];
    // On the way somewhere a full bag is no matter. With it the bot would stop at every bush, to throw away what comes back into its hand a moment later (#172).
    const tidy = layers.find((o) => o.name === 'bag')!;
    layers[layers.indexOf(tidy)] = { name: 'bag', think: (m) => (this.wish.to === 'go' ? null : tidy.think(m)) };
    // Whoever wants to fall does not mind anything else. The rest comes after what keeps one alive.
    layers.unshift({ name: 'wish', think: (m) => (this.wish.to === 'fall' ? this.fall(m, this.wish.in) : null) });
    layers.splice(layers.findIndex((o) => o.name === 'sleep'), 0, { name: 'wish', think: (m) => (this.wish.to === 'be loud' ? this.fell(m) : this.wish.to === 'go' ? this.go(m, this.wish) : this.wish.to === 'hunt' ? this.hunt(m) : this.wish.to === 'sit by the fire' ? this.sitDown(m) : null) });
  }

  /** Whether they stay up at night, or lie down as soon as they can. */
  set awake(on: boolean) {
    this.style.sleeps = !on;
  }

  get doing() {
    return this.bot.doing;
  }

  think(sim: Sim): Input {
    return this.bot.think(sim);
  }

  /**
   * Somebody who goes on with a game that they have saved. They know their camp, and of the island what the page with the map shows.
   * Has to be asked before the first tick.
   */
  goOn(sim: Sim, camp: Point | null): void {
    const { mind } = this.bot;
    mind.perceive(sim);
    mind.camp = camp;
    const { memory } = mind;
    const { area: a } = memory;
    const { known } = sim.state;
    if (a.cave || !known.seen) return;
    const cells = mapWidth(a);
    for (let y = 0; y < a.h; y++) {
      for (let x = 0; x < a.w; x++) {
        const tile = y * a.w + x;
        if (memory.known[tile] || !isSeen(known.seen, Math.floor(y / MAP_CELL) * cells + Math.floor(x / MAP_CELL))) continue;
        memory.known[tile] = 1;
        if (a.fresh[tile]) memory.fresh.add(tile);
        const n = a.nodes[a.nodeAt[tile]!];
        if (n && sim.nodeOn(a, tile)) memory.nodes.set(tile, { tile, kind: n.kind, x: n.x, y: n.y });
      }
    }
    for (const { id, mouth } of a.places) if (mouth && known.found.includes(id)) memory.mouths.set(id, mouth);
  }

  /** Ticks beside a tree that it cannot get at. */
  private idle = 0;
  private fell(m: Mind): Act | null {
    const { view: v, camp } = m;
    if (!camp || v.phase !== 'day' || v.time > TIME.duskStarts - 15) return null;
    const flood = m.memory.flood(v.me, YARD);
    const picks = m.have('stonePick') + m.have('steelPick') > 0;
    let best: { x: number; y: number; tile: number } | null = null;
    let least = Infinity;
    for (const n of m.memory.standing()) {
      if (!(NODES[n.kind].harvest === 'chop' || (picks && NODES[n.kind].harvest === 'mine')) || m.memory.avoided(`node ${n.tile}`) || within(n, camp) > YARD) continue;
      const d = m.memory.stepsTo(flood, n.x, n.y);
      if (d < least) [best, least] = [n, d];
    }
    if (!best) return null;
    const { tile } = best;
    // Not for the wood, so whatever falls stays there.
    if (v.target && 'node' in v.target && v.target.node === tile && !v.target.obstacle) return { why: 'makes a noise', action: true };
    if (within(v.me, best) < 1.2 && ++this.idle > 40) {
      m.memory.avoid(`node ${tile}`);
      this.idle = 0;
    }
    const move = m.legs.toward(`fell ${tile}`, best, 1);
    if (!move) m.memory.avoid(`node ${tile}`);
    return { why: 'goes to a tree', ...(move && { move }) };
  }

  private fall(m: Mind, under?: PlaceId): Act | null {
    const { view: v } = m;
    const p = v.me;
    // Kept that stand off come in on somebody who does not move.
    const foe = v.kept.find((k) => k.doing !== 'down' && k.doing !== 'flee');
    if (foe) return foe.d > 2 ? { why: 'walks up to them', move: m.legs.toward(`foe ${foe.id}`, foe, 1, { hurry: true }) ?? { x: (foe.x - p.x) / foe.d, y: (foe.y - p.y) / foe.d } } : { why: 'lets them strike', rest: true };
    if (m.memory.area.cave) {
      const h = v.heard.at(-1);
      const move = h && m.legs.toward('sound', h, 1, { hurry: true });
      if (move) return { why: 'goes to the sound', move };
      // There is somebody where it is dark.
      const dark = unlit(m, []);
      const on = dark && m.legs.toward(`dark ${dark.x},${dark.y}`, dark, 0);
      if (dark && within(dark, p) < 0.5) m.memory.avoid(`see ${Math.floor(dark.y) * m.memory.area.w + Math.floor(dark.x)}`);
      return on ? { why: 'goes on into the dark', move: on } : { why: 'waits in the dark', rest: true };
    }
    // It should not be hunger that they die of.
    const care = needs.think(m);
    if (care) return care;
    const mouth = under && m.memory.mouths.get(under);
    if (mouth) return workAt(m, `mouth ${under}`, mouth, (t) => t.verb === 'enter', 'goes back in');
    const gate = m.camp && m.memory.pieces().find((s) => s.kind === 'gate');
    if (m.camp && gate) {
      const g = middle(gate);
      const out = { x: g.x + (g.x - m.camp.x) * 0.5, y: g.y + (g.y - m.camp.y) * 0.5 };
      if (within(out, p) > 1.5) {
        const move = m.legs.toward('outside', out, 1);
        if (move) return { why: 'goes out of the gate', move };
      }
    }
    return { why: 'waits for them', rest: true };
  }

  private sitDown(m: Mind): Act | null {
    const { view: v } = m;
    const fire = m.piece('campfire');
    if (!fire || v.phase === 'dawn' || v.time < TIME.duskStarts - BOT.evening) return null;
    const dark = v.phase === 'night';
    if (m.burns(fire) < FIRE.burns && (m.have(FIRE.fuel) || !dark)) return feed(m, fire, 'for the night');
    if (!dark) return obtain(m, FIRE.fuel, BOT.nightWood, 'for the night');
    return goNear(m, 'fireside', middle(fire), 3, 'goes to the fire', true) || { why: 'sits by the fire', rest: true };
  }

  private hunt(m: Mind): Act | null {
    const { view: v } = m;
    const prey = v.animals.find((o) => !isBeast(o.kind));
    if (!prey) return null;
    const best = bestWeapon(m);
    if (best && v.me.weapon !== best) return { why: `takes the ${best}`, commands: [{ type: 'equip', item: best }] };
    const move = m.legs.toward(`prey ${prey.id}`, prey, 1, { hurry: true }) ?? { x: (prey.x - v.me.x) / prey.d, y: (prey.y - v.me.y) / prey.d };
    return { why: `goes after the ${prey.kind}`, ...(prey.d > 1.3 && { move }), action: v.target?.verb === 'attack' && v.target.foe.id === prey.id };
  }

  /** Where it goes next on ground that it does not know, and until which tick. */
  private step: { to: Point; until: number } | null = null;
  private go(m: Mind, { at, near }: { at: Point; near: number }): Act | null {
    const { me: p } = m.view;
    // What there is to do there it knows by itself.
    if (within(p, at) <= near) return null;
    const { memory } = m;
    let to = at;
    const { tick } = m.view;
    if (this.step && tick < this.step.until && within(p, this.step.to) > 1.5) to = this.step.to;
    // Somebody who comes ashore elsewhere may know the place from before, but no way from here to there.
    else if (!memory.isKnown(at.x, at.y) || memory.avoided('way there')) {
      // Along the edge of what it knows, wherever that is nearest to the goal.
      const flood = memory.flood(p);
      let least = Infinity;
      for (let k = 0; k < flood.n; k++) {
        const tile = flood.order[k]!;
        const o = { x: (tile % memory.area.w) + 0.5, y: Math.floor(tile / memory.area.w) + 0.5 };
        if (memory.avoided(`way ${tile}`)) continue;
        const cost = within(o, at) + flood.dist[tile]! * 0.2;
        if (cost < least) [least, to] = [cost, o];
      }
      if (within(p, to) < 1.5) memory.avoid(`way ${Math.floor(to.y) * memory.area.w + Math.floor(to.x)}`, 120);
      this.step = { to, until: tick + 2 * TICK_RATE };
    }
    const move = m.legs.toward(`go ${Math.floor(to.x)},${Math.floor(to.y)}`, to, 1);
    if (move) return { why: 'goes there', move };
    // Not that way, then. Without this they would stand there, or do something else, until they think of the same way again.
    memory.avoid(to === at ? 'way there' : `way ${Math.floor(to.y) * memory.area.w + Math.floor(to.x)}`, to === at ? 10 : 120);
    this.step = null;
    return null;
  }
}
