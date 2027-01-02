import { BOT, CAVE_AIMS } from '../../data/bot.ts';
import { KEPT } from '../../data/enemies.ts';
import { DECOY } from '../../data/gear.ts';
import { ITEMS } from '../../data/items.ts';
import { TIME } from '../../data/light.ts';
import { NODES } from '../../data/nodes.ts';
import type { CaveId } from '../../data/places.ts';
import { LAST_CAVE } from '../../data/story.ts';
import { GATES } from '../../data/puzzles.ts';
import { PLACE, PLAYER, TICK_RATE } from '../../data/tuning.ts';
import { fits, keyTo } from '../../sim/pack.ts';
import type { Point } from '../../sim/path.ts';
import { staysThere } from '../../sim/systems/capture.ts';
import { G } from '../../sim/world/area.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import { unlit } from '../places.ts';
import type { SeenKept } from '../view.ts';
import { makeRoom, roomForKey } from '../work.ts';
import { fitForHim } from './ending.ts';
import type { Fight } from './fight.ts';
import { treat } from './needs.ts';
import { buttonIn, Puzzles } from './puzzles.ts';
import type { Go } from './solver.ts';

/**
 * Under the ground. Out of a cell: breaks the door, looks for the pack, and leaves by the light of day, softly and with a berth around every guard that it has seen or heard.
 * Whoever has walked in goes from room to room in the same way until they have what lies there, and then out again. With those who can see it fights as anywhere else.
 * Under the ground it takes the place of all other layers, because a camp and everything that belongs to one is out of reach there.
 */
export class Escape implements Layer {
  readonly name = 'escape';
  /** Where guards were last seen or heard. */
  private guards: (Point & { at: number })[] = [];
  private goal: Point | null = null;
  /** The tick in which it came in here or woke here. */
  private since = 0;
  private inside: CaveId | null = null;
  /** Since when one of the blind is behind it, and when that was last so. */
  private hunt = { since: 0, last: -Infinity };
  /** Until when the tin that it threw rattles. It hears that. */
  private tin = -Infinity;
  /** What it has seen lying or standing there and means to go to, wherever it has got to since. */
  private spotted = new Map<string, Point & { why: string }>();

  constructor(private fight: Fight, private puzzles = new Puzzles()) {}

  think(m: Mind): Act | null {
    const { view: v, memory } = m;
    const { cave, spawn } = memory.area;
    if (!cave) {
      // Whoever did not find everything has had enough of it for a day.
      if (this.inside && !this.puzzles.outside(m, this.inside)) memory.avoid(this.inside, TIME.day);
      this.inside = null;
      this.guards = [];
      this.spotted.clear();
      this.goal = null;
      return null;
    }
    if (!this.inside) {
      [this.since, m.fought] = [v.tick, 0];
      // It has been everywhere, perhaps as a captive who only wanted to get out, and something must still lie here. So it goes through the rooms again.
      if (!v.me.held && CAVE_AIMS[cave.id].gear.some((item) => !m.owns(item)) && !this.puzzles.knows(m, cave.id) && !unlit(m, [])) {
        memory.lookAgain();
        return { why: 'goes through the rooms again' };
      }
    }
    this.inside = cave.id;
    this.listen(m);
    const dodge = this.fight.dodge(m);
    if (dodge) return dodge;
    const p = v.me;
    const after = v.kept.find((k) => k.doing === 'hunt' && k.d < BOT.shakeOff);
    // Nobody finds the bag with one of the blind right behind them, but steps are what it goes by. So away, and then not a sound.
    if (after) {
      if (v.tick - this.hunt.last > TICK_RATE || v.tick < this.tin) this.hunt.since = v.tick;
      this.hunt.last = v.tick;
      const lure = this.lure(m, after);
      if (lure) return lure;
      // One that cannot be lost has to be fought. Whoever was taken has nothing to do that with.
      const blow = !p.held && v.tick - this.hunt.since > BOT.hunted * TICK_RATE ? this.fight.think(m) : null;
      return blow ?? this.shake(m, after);
    }
    // Those who see do not lose anybody who only goes softly.
    if (v.kept.some((k) => !KEPT[k.type].blind && !k.calm && k.doing !== 'guard' && k.d < BOT.fightWithin)) {
      const act = this.fight.think(m);
      if (act) return act;
    }
    const care = p.held ? null : treat(m);
    if (care) return care;
    const quiet = { quiet: true, shun: this.guards };
    const go: Go = (key, to, near, why) => {
      const move = m.legs.toward(key, to, near, quiet) ?? m.legs.toward(key, to, near, { quiet: true });
      return move && this.breathes(m, { why, move });
    };
    if (v.target?.verb === 'force') return m.press(v.target, 'breaks the door');
    if (v.target?.verb === 'recover' && !v.target.obstacle) return m.press(v.target, 'takes its pack');
    // What is left of one once the bag is full is no reason to turn back for it, unless it is what the next cave takes.
    const room = roomForKey(m);
    if (room) return room;
    const pack = v.packs.find((k) => !staysThere(p, k));
    if (pack) {
      const act = go('pack', pack, 1, 'goes for its pack');
      if (act) return act;
    }
    const [theirs] = p.held ? [] : m.bags.filter((b) => b.map === cave.id && b.at);
    if (theirs) {
      const act = go('their bag', theirs.at!, 1, 'goes to where the last one fell');
      if (act) return act;
    }
    // The guards are blind, so there is no harm in a light.
    if (!p.held && !m.have('lantern') && m.have('torch') && p.weapon !== 'torch') return { why: 'lights a torch', commands: [{ type: 'equip', item: 'torch' }] };
    const spent = (v.tick - this.since) / TICK_RATE;
    const find = p.held ? null : this.finds(m, go);
    if (find) return find;
    if (!p.held && !v.chamber && m.room && this.hasBusiness(m)) {
      const act = go('room', m.room, 1, 'goes to the last room');
      if (act) return act;
    }
    // What is left to do outside may be right before the mouth.
    const wants = !p.held && this.wants(m, spent);
    const step = wants ? this.puzzles.within(m, cave.id, go, (o) => this.fight.think(o)) : null;
    if (step) return step;
    const button = p.held ? buttonIn(v) : undefined;
    if (button && !memory.avoided('button')) {
      if (v.target?.verb === 'station' && v.target.station === button.id) return m.press(v.target, 'presses what glows on the wall');
      const act = go('button', button, 1, 'goes to what glows on the wall');
      if (act) return act;
      memory.avoid('button');
    }
    // A door that is still whole is in the way of everything else.
    const door = !p.held ? undefined : [...memory.standing()].find((n) => n.kind === 'cellDoor' && !memory.avoided(`door ${n.tile}`));
    if (door && Math.hypot(door.x - p.x, door.y - p.y) < BOT.cell) {
      const act = go('door', door, 1, 'goes to the door');
      if (act) return act;
      memory.avoid(`door ${door.tile}`);
    }
    // The light can be seen from far off, over ground that it does not know yet.
    const out = memory.isKnown(spawn.x, spawn.y) && memory.route(p, spawn, 0) !== null;
    // Whoever was taken with nothing on them looks around for it before they give that up.
    if (!out || (p.held ? !p.pack.length && spent < BOT.misses : wants && !this.puzzles.outside(m, cave.id))) {
      const act = this.search(m, go) ?? (p.held ? null : this.clear(m, go));
      if (act) return act;
      if (!p.held) m.through.add(cave.id);
    }
    // One press for each thing, so the thumb comes up between the bag and the way out.
    if (out && Math.hypot(spawn.x - p.x, spawn.y - p.y) < PLACE.leaveReach * 0.7) return { why: 'goes out', action: v.target?.verb === 'enter' && !m.held };
    return (out ? go('out', spawn, 0, 'goes to the light') : null) ?? { why: 'finds no way on' };
  }

  /** Whether there is something left to do in the last room, and it can do it now. */
  private hasBusiness(m: Mind): boolean {
    if (this.inside !== LAST_CAVE || m.decided) return false;
    return m.won ? m.end === 'silence' || (m.end === 'transmit' && (!m.asked || m.have('modulator') > 0)) : fitForHim(m);
  }

  /** Whether there is a reason to stay for somebody who came by themselves. */
  private wants(m: Mind, spent: number): boolean {
    const { gear, visit } = CAVE_AIMS[this.inside!];
    // Somebody's bag lies somewhere in here.
    if (m.bags.some((b) => b.map === this.inside) && spent < visit && m.view.me.hp > BOT.hurt) return true;
    return spent - m.fought < visit && m.view.me.hp > BOT.hurt && m.view.time - m.fought < TIME.duskStarts && !(gear.length ? gear.every((item) => m.have(item)) : m.through.has(this.inside!));
  }

  /** Goes for what is worth having or looking at, once it is in sight. */
  private finds(m: Mind, go: Go): Act | null {
    const { view: v, memory } = m;
    for (const d of v.drops) if (ITEMS[d.item].required) this.spotted.set(`drop ${d.id}`, { x: d.x, y: d.y, why: `goes for the ${d.item}` });
    for (const c of v.clues) this.spotted.set(`clue ${c.x},${c.y}`, { x: c.x, y: c.y, why: 'goes to have a look' });
    const safe = v.stations.find((s) => s.id === 'tideSafe');
    if (safe?.wants) this.spotted.set('safe', { x: safe.x, y: safe.y, why: 'goes to the open safe' });
    const t = v.target;
    // The page is open from the press until something is taken.
    if (safe?.wants && v.hands.laid === 'tideSafe') return { why: 'takes what is in the safe', commands: [{ type: 'takeOut' }] };
    if (safe?.wants && t?.verb === 'station' && t.station === 'tideSafe') return fits(v.me, GATES.tidewell!.gear) ? m.press(t, 'looks into the safe') : makeRoom(m);
    if (t?.verb === 'pickup' && ITEMS[t.drop.item].required) return t.obstacle === 'bagFull' ? makeRoom(m) : m.press(t, `takes the ${t.drop.item}`);
    if (t?.verb === 'look' && v.clues.some((c) => c.x === t.x && c.y === t.y)) return { why: 'looks at what stands there', action: !m.held };
    const away = (at: Point) => Math.hypot(at.x - v.me.x, at.y - v.me.y);
    for (const [key, at] of [...this.spotted].sort(([, a], [, b]) => away(a) - away(b))) {
      // It has been there, and it is not there any more: taken, or looked at.
      if (away(at) < 2 && ![...v.drops, ...v.clues, ...(safe?.wants ? [safe] : [])].some((o) => o.x === at.x && o.y === at.y)) this.spotted.delete(key);
      else if (!memory.avoided(key)) {
        // The safe is solid and is reached for from beside.
        const act = (key.startsWith('clue') ? null : go(key, at, 0, at.why)) ?? go(key, at, 1, at.why);
        if (act) return act;
        // It may not know the way yet.
        memory.avoid(key, BOT.fumbles);
      }
    }
    return null;
  }

  private listen({ view: v }: Mind): void {
    const now = [...v.kept.filter((k) => !k.calm), ...v.heard.filter((h) => h.what === 'sign' && h.at === v.tick)].map(({ x, y }) => ({ x, y, at: v.tick }));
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

  /** Lets a tin fall and goes on from there. The blind go by the loudest thing that they hear, and that is not the bot any more. */
  private lure(m: Mind, k: SeenKept): Act | null {
    const { me, tick } = m.view;
    if (tick < this.tin || !m.have('decoy') || me.act) return null;
    this.tin = tick + DECOY.rattles * TICK_RATE;
    return { ...this.shake(m, k), why: 'leaves them a tin', commands: [{ type: 'use', item: 'decoy' }] };
  }

  /** Once there is nothing left to see without it: cuts or breaks what closes a gap, if it carries what that takes. */
  private clear(m: Mind, go: Go): Act | null {
    const { view: { me, target }, memory } = m;
    if ((target?.verb === 'cut' || target?.verb === 'break') && !target.obstacle) return m.press(target, `clears the way: ${target.kind}`);
    for (const n of memory.standing()) {
      const { barrier, harvest } = NODES[n.kind];
      if (!barrier || harvest === 'pass' || !keyTo(me.pack, barrier) || memory.avoided(`barrier ${n.tile}`)) continue;
      const act = go(`barrier ${n.tile}`, n, 1, `goes to clear the way: ${n.kind}`);
      if (act) return act;
      memory.avoid(`barrier ${n.tile}`);
    }
    return null;
  }

  /** Does not step onto the pores before the root has let its breath go, and gets off them when it swells. */
  private breathes(m: Mind, act: Act): Act {
    const { view: { breath, me }, memory: { area } } = m;
    if (breath === null || !act.move) return act;
    const on = (x: number, y: number) => area.ground[Math.floor(y) * area.w + Math.floor(x)] === G.pores;
    const tilt = Math.hypot(act.move.x, act.move.y) || 1;
    if (on(me.x, me.y)) return breath < BOT.crosses[0] ? { ...act, why: 'hurries off the pores', move: { x: act.move.x / tilt, y: act.move.y / tilt } } : act;
    const ahead = [0.35, 0.8].some((d) => on(me.x + (act.move!.x / tilt) * d, me.y + (act.move!.y / tilt) * d));
    if (!ahead || (breath >= BOT.crosses[0] && breath <= BOT.crosses[1])) return act;
    m.legs.rest();
    return { why: 'waits until the root rests', rest: true };
  }

  private search(m: Mind, go: Go): Act | null {
    const { memory, view: { me } } = m;
    const name = (at: Point) => `see ${Math.floor(at.y) * memory.area.w + Math.floor(at.x)}`;
    // Right there, because a room shows what is in it only to somebody who stands in its doorway.
    if (this.goal && Math.hypot(this.goal.x - me.x, this.goal.y - me.y) < 0.4) {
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
