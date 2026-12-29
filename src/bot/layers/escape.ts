import { BOT } from '../../data/bot.ts';
import { PLACE, PLAYER, TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../../sim/path.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import { unlit } from '../places.ts';
import type { SeenKept } from '../view.ts';
import type { Fight } from './fight.ts';

/**
 * Out of a cell: breaks the door, looks for the pack, and leaves by the light of day, softly and with a berth around every guard that it has seen or heard.
 * Under the ground it takes the place of all other layers, because a camp and everything that belongs to one is out of reach there.
 */
export class Escape implements Layer {
  readonly name = 'escape';
  /** Where guards were last seen or heard. */
  private guards: (Point & { at: number })[] = [];
  private goal: Point | null = null;

  constructor(private fight: Fight) {}

  think(m: Mind): Act | null {
    const { view: v, memory } = m;
    const { cave, spawn } = memory.area;
    if (!cave) {
      this.guards = [];
      this.goal = null;
      return null;
    }
    this.listen(m);
    const dodge = this.fight.dodge(m);
    if (dodge) return dodge;
    const p = v.me;
    const after = v.kept.find((k) => k.doing === 'hunt' && k.d < BOT.shakeOff);
    // Nobody finds the bag with one of the blind right behind them, but steps are what it goes by. So away, and then not a sound.
    if (after) return this.shake(m, after);
    const quiet = { quiet: true, shun: this.guards };
    const go = (key: string, to: Point, near: number, why: string): Act | null => {
      const move = m.legs.toward(key, to, near, quiet) ?? m.legs.toward(key, to, near, { quiet: true });
      return move && { why, move };
    };
    if (v.target?.verb === 'force') return m.press(v.target, 'breaks the door');
    if (v.target?.verb === 'recover' && !v.target.obstacle) return m.press(v.target, 'takes its pack');
    const pack = v.packs[0];
    if (pack) {
      const act = go('pack', pack, 1, 'goes for its pack');
      if (act) return act;
    }
    // A door that is still whole is in the way of everything else.
    const door = [...memory.standing()].find((n) => n.kind === 'cellDoor' && !memory.avoided(`door ${n.tile}`));
    if (door && Math.hypot(door.x - p.x, door.y - p.y) < BOT.cell) {
      const act = go('door', door, 1, 'goes to the door');
      if (act) return act;
      memory.avoid(`door ${door.tile}`);
    }
    // The light can be seen from far off, over ground that it does not know yet.
    const out = memory.isKnown(spawn.x, spawn.y) && memory.route(p, spawn, 0) !== null;
    // Whoever was taken with nothing on them looks everywhere before they give that up.
    if (!p.pack.length || !out) {
      const act = this.search(m, go);
      if (act) return act;
    }
    // One press for each thing, so the thumb comes up between the bag and the way out.
    if (out && Math.hypot(spawn.x - p.x, spawn.y - p.y) < PLACE.leaveReach * 0.7) return { why: 'goes out', action: v.target?.verb === 'enter' && !m.held };
    return (out ? go('out', spawn, 0, 'goes to the light') : null) ?? { why: 'finds no way on' };
  }

  private listen({ view: v }: Mind): void {
    const now = [...v.kept, ...v.heard.filter((h) => h.what === 'sign' && h.at === v.tick)].map(({ x, y }) => ({ x, y, at: v.tick }));
    if (now.length) this.guards = [...this.guards.filter((g) => !now.some((o) => Math.hypot(o.x - g.x, o.y - g.y) < BOT.sameGuard)), ...now];
    this.guards = this.guards.filter((g) => v.tick - g.at < BOT.minds * TICK_RATE);
  }

  /** Steps aside softly, because it goes to where it heard the last step. Only one that is right there can hear even that, so then it is time to run. */
  private shake(m: Mind, k: SeenKept): Act {
    const p = m.view.me;
    const far = k.d > BOT.earshot;
    const move = this.fight.leave(m, [k], !far, far);
    return { why: far ? 'creeps out of its way' : 'runs from the guard', move: move ?? { x: ((p.x - k.x) / (k.d || 1)) * PLAYER.quietTilt, y: ((p.y - k.y) / (k.d || 1)) * PLAYER.quietTilt } };
  }

  private search(m: Mind, go: (key: string, to: Point, near: number, why: string) => Act | null): Act | null {
    const { memory, view: { me } } = m;
    const name = (at: Point) => `see ${Math.floor(at.y) * memory.area.w + Math.floor(at.x)}`;
    if (this.goal && Math.hypot(this.goal.x - me.x, this.goal.y - me.y) < 1.2) {
      memory.avoid(name(this.goal), BOT.errand);
      this.goal = null;
    }
    this.goal ??= unlit(m, this.guards);
    if (!this.goal) return null;
    const act = go(name(this.goal), this.goal, 0, 'feels its way through the dark');
    if (act) return act;
    memory.avoid(name(this.goal), BOT.avoid);
    this.goal = null;
    return { why: 'looks for another way' };
  }
}
