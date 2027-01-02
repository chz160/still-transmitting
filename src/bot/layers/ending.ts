import { BOT } from '../../data/bot.ts';
import { ITEMS, type ItemId } from '../../data/items.ts';
import { DT, TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../../sim/path.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import type { Chamber } from '../view.ts';
import { bestWeapon } from './fight.ts';

/** With something to hit him with, well and not hungry. Otherwise it comes back another time. */
export function fitForHim(m: Mind): boolean {
  const { hp, needs } = m.view.me;
  return bestWeapon(m) !== null && hp >= BOT.fit && Math.min(needs.thirst, needs.hunger, needs.warmth) >= BOT.weary;
}

/**
 * The last room of the Choir: it hears Vale out, and fights the Warden once it is fit for that. It goes by the marks on the ground and by what he can be seen to do, notices them as late as any
 * raised arm, misses some, and hits him while he is open.
 */
export class Ending implements Layer {
  readonly name = 'ending';
  /** For each mark: at which tick it is noticed. Infinity for one that goes unnoticed. */
  private notices = new Map<number, number>();

  /** Where it last fought him, on which map and when. */
  private fought: { at: Point; map: unknown; tick: number } | null = null;

  think(m: Mind): Act | null {
    const { view: v } = m;
    // The scene and the pages after it have a single way on.
    if (v.away) return { why: 'sails', commands: [{ type: v.away === 'leaving' ? 'left' : 'return' }], rest: true };
    const c = v.chamber;
    if (!c) return this.goBack(m);
    const { warden } = c;
    m.won = warden.beaten;
    if (warden.up) {
      this.fought = { at: { x: warden.x, y: warden.y }, map: m.memory, tick: v.tick };
      m.fought += DT;
      return this.fight(m, c);
    }
    if (c.unheard) return this.talk(m, c);
    if (warden.beaten) return this.decide(m, c);
    if (!fitForHim(m)) return null;
    const move = m.legs.toward('warden', warden, 2);
    return move && { why: 'goes to the root', move };
  }

  /** Goes to the root and says there what it was told to choose. Without the modulator it asks where that is, once, and leaves the room to those layers that fetch things. */
  private decide(m: Mind, c: Chamber): Act | null {
    const { end } = m;
    if (!end || !c.root) return null;
    const lacks = end === 'transmit' && !m.have('modulator');
    if (lacks && this.sent === m.view.me.nth) return null;
    if (c.asked) {
      if (lacks) {
        this.sent = m.view.me.nth;
        m.asked = true;
      }
      return { why: lacks ? 'asks where the modulator is' : `chooses to ${end}`, commands: [lacks ? { type: 'seek' } : { type: 'choose', end }] };
    }
    const t = m.view.target;
    if (t?.verb === 'decide') return m.press(t, 'stands at the root');
    const move = m.legs.toward('root', c.root, 0.8);
    return move && { why: 'goes to the root', move };
  }
  /** Which of them has asked already. */
  private sent = 0;

  /** Rolled out through the door. If it is still fit it goes in again. */
  private goBack(m: Mind): Act | null {
    const f = this.fought;
    if (!f || m.won || f.map !== m.memory || m.view.tick - f.tick > BOT.returns * TICK_RATE || !fitForHim(m)) return null;
    const move = m.legs.toward('warden', f.at, 2);
    return move && { why: 'goes back to him', move };
  }

  private talk(m: Mind, c: Chamber): Act | null {
    const t = m.view.target;
    if (t?.verb === 'talk') return { ...m.press(t, 'talks to Vale'), action: !m.held };
    const move = m.legs.toward('vale', c.vale, 1);
    return move && { why: 'goes to Vale', move };
  }

  private noticed(m: Mind, since: number): boolean {
    let at = this.notices.get(since);
    if (at === undefined) {
      at = m.rng.chance(m.style.slips) ? Infinity : since + m.style.react * (m.view.warned ? 1 : BOT.unwarned) * m.rng.range(0.8, 1.4) * TICK_RATE;
      this.notices.set(since, at);
      if (this.notices.size > 20) this.notices.delete(this.notices.keys().next().value!);
    }
    return m.view.tick >= at;
  }

  /** On foot, and not into a wall. */
  private out(m: Mind, way: number): Point {
    const p = m.view.me;
    for (const off of [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4]) {
      const [x, y] = [Math.cos(way + off), Math.sin(way + off)];
      if (m.lineClear(p, { x: p.x + x * 2, y: p.y + y * 2 })) return { x, y };
    }
    return { x: Math.cos(way), y: Math.sin(way) };
  }

  private fight(m: Mind, c: Chamber): Act {
    const { view: v } = m;
    const p = v.me;
    const { warden: w, mark } = c;
    if (mark?.inside && this.noticed(m, mark.since)) {
      // Straight out of it, by the button if that is ready.
      return { why: `out of the way: ${mark.blow}`, ...(p.dodgeCd <= 0 && p.stamina > 1 ? { dodge: true } : { move: this.out(m, mark.out) }) };
    }
    const open = w.doing === 'recover' || w.doing === 'stagger';
    // Busy with a bandage: that takes both hands.
    if (p.act?.kind === 'use') return { why: 'puts on a bandage' };
    if (p.hp < BOT.patches && !mark && !(open && p.hp > BOT.hurt)) {
      const item = (['poultice', 'bandage'] as ItemId[]).find((o) => m.have(o));
      if (item) return { why: `uses the ${item}`, commands: [{ type: 'use', item }] };
    }
    const bow = m.have('bow') > 0 && m.have('arrow') > 0;
    const best = bow && (!open || w.d > BOT.bowCloses || p.weapon === 'bow') ? 'bow' : bestWeapon(m) ?? null;
    if (p.weapon !== best && !p.act) return { why: `takes the ${best}`, commands: [{ type: 'equip', item: best }] };
    const to = (at: Point, tilt: number) => {
      const d = Math.hypot(at.x - p.x, at.y - p.y) || 1;
      return { x: ((at.x - p.x) / d) * tilt, y: ((at.y - p.y) / d) * tilt };
    };
    // A hit is worth nothing if there is no breath left for a dodge.
    const aimed = v.target?.verb === 'attack' && p.stamina > BOT.breath;
    const reach = p.weapon ? ITEMS[p.weapon].tool!.reach : 1.4;
    if (open && best !== 'bow') return { why: 'hits him while he is open', move: w.d > reach ? to(w, 1) : { x: 0, y: 0 }, action: aimed };
    // From near he is as quick as with anything else, so it waits for him to be open.
    if (bow && (open || w.d > BOT.bowFrom)) return { why: 'shoots at him', action: aimed && !(mark && w.d < BOT.bowFrom) };
    const dark = c.relays.some((r) => !r.on);
    if (dark && !mark) {
      const lit = c.relays.filter((r) => r.on);
      if (v.target?.verb === 'start') return { why: 'starts a relay', action: true };
      if (p.act?.kind === 'start') return { why: 'starts a relay' };
      if (!lit.length) {
        const r = [...c.relays].sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]!;
        const move = m.legs.toward(`relay ${r.index}`, r, 1, { quiet: w.d < 5 });
        if (move) return { why: 'goes to a relay', move };
      }
    }
    // Just out of his reach, so that he strikes and misses.
    if (w.d < BOT.keepsOff[0]) return { why: 'keeps off', move: to({ x: 2 * p.x - w.x, y: 2 * p.y - w.y }, 0.8) };
    if (w.d > BOT.keepsOff[1] && !mark) return { why: 'goes nearer', move: to(w, 0.8) };
    return { why: 'waits for his blow', rest: true };
  }
}
