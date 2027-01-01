import { BOT } from '../../data/bot.ts';
import { ITEMS, WEAPON_IDS, type ItemId } from '../../data/items.ts';
import { TICK_RATE } from '../../data/tuning.ts';
import type { Point } from '../../sim/path.ts';
import type { AnimalMode, KeptMode } from '../../sim/types.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import { middle } from '../places.ts';
import { isBeast, type SeenAnimal, type SeenKept } from '../view.ts';

/**
 * Everything about the Kept: getting out of the way of blows, hitting back, running, and walking up to those who only stare.
 * About boars as well, which it leaves alone until one charges.
 */

const FIGHTS: ReadonlySet<KeptMode> = new Set(['circle', 'charge', 'strike', 'sweep', 'recover', 'evade', 'stagger', 'hunt']);
const OPEN: ReadonlySet<KeptMode> = new Set(['recover', 'stagger']);
/** What an angry boar does. */
const RAGES: ReadonlySet<AnimalMode> = new Set(['hunt', 'strike', 'charge', 'recover', 'stagger']);

/** The hardest blow in the bag. */
export function bestWeapon(m: Mind): ItemId | null {
  const all = WEAPON_IDS.filter((id) => m.have(id) > 0 && (!ITEMS[id].tool!.ranged || m.have('arrow') > 0) && id !== 'bow');
  return all.sort((a, b) => ITEMS[b].tool!.damage - ITEMS[a].tool!.damage)[0] ?? null;
}

/** Whether the button is on them, and not on a hare that sits in between. */
const aimsAt = (m: Mind, id: number): boolean => m.view.target?.verb === 'attack' && m.view.target.foe.id === id;

export class Fight implements Layer {
  readonly name = 'fight';
  /** For each raised arm: at which tick it is noticed. Infinity for one that goes unnoticed. */
  private notices = new Map<string, number>();
  private chase: { id: number; until: number } | null = null;
  /** Watchers that it has tried to send off, and until when it leaves them alone. */
  private ignore = new Map<number, number>();
  private lastBlow = 0;
  private hp = 100;
  private away: Point | null = null;
  /** Since when the Dodge button is lit. */
  private lit: number | null = null;
  /** The boar that lowers its head or runs, and since when. */
  private braced: { id: number; at: number } | null = null;
  /** It is getting out of the way of a boar that has not noticed it yet. */
  private wary = false;

  think(m: Mind): Act | null {
    const { view: v } = m;
    const p = v.me;
    if (p.hp < this.hp - 2 || p.act?.kind === 'attack') this.lastBlow = v.tick;
    this.hp = p.hp;
    this.lit = v.lit ? (this.lit ?? v.tick) : null;
    const act = this.dodge(m) ?? this.dodgeCharge(m);
    if (act) return act;
    const foes = v.kept.filter((k) => FIGHTS.has(k.doing) && !k.atPiece && k.d < BOT.fightWithin);
    if (!foes.length) {
      const boar = this.boar(m);
      if (boar) return boar;
      this.away = null;
      this.lastBlow = Math.max(this.lastBlow, v.tick - TICK_RATE);
      return this.sendOff(m);
    }
    // Nobody dares to come in, or can: there are better things to do than to wait for them.
    if (v.tick - this.lastBlow > BOT.bored * TICK_RATE && foes[0]!.d > 3) return null;
    if (p.hp < m.style.leaveBelow) {
      const run = this.run(m, foes);
      if (run) return run;
    }
    const best = bestWeapon(m);
    if (best && p.weapon !== best) return { why: `takes the ${best}`, commands: [{ type: 'equip', item: best }] };
    const near = foes.find((k) => OPEN.has(k.doing) && k.d < 3.4) ?? foes.find((k) => k.d < 2.1);
    if (near && !foes.some((k) => k.raised !== null && this.known(v.tick, k))) {
      const step = near.d > 1.6 ? 0.8 : 0;
      return { why: `hits the ${near.type}`, move: { x: ((near.x - p.x) / near.d) * step, y: ((near.y - p.y) / near.d) * step }, action: v.target?.verb === 'attack' };
    }
    const to = foes.find((k) => k.doing === 'charge' || k.doing === 'hunt') ?? foes[0]!;
    const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(to.y - p.y, to.x - p.x) - p.facing), Math.cos(Math.atan2(to.y - p.y, to.x - p.x) - p.facing)));
    return { why: `faces the ${to.type}`, ...(turn > 0.5 && { move: { x: ((to.x - p.x) / to.d) * 0.4, y: ((to.y - p.y) / to.d) * 0.4 } }) };
  }

  private known(tick: number, k: SeenKept): boolean {
    return (this.notices.get(`${k.id}/${tick - Math.round(k.raised! * TICK_RATE)}`) ?? Infinity) <= tick;
  }

  /** A thumb takes its time, and misses some. */
  private noticed(m: Mind, key: string, since: number): boolean {
    let at = this.notices.get(key);
    if (at === undefined) {
      at = m.rng.chance(m.style.slips) ? Infinity : since + m.style.react * (m.view.warned ? 1 : BOT.unwarned) * m.rng.range(0.8, 1.4) * TICK_RATE;
      this.notices.set(key, at);
      if (this.notices.size > 60) this.notices.delete(this.notices.keys().next().value!);
    }
    return m.view.tick >= at;
  }

  dodge(m: Mind): Act | null {
    const { view: v } = m;
    const p = v.me;
    for (const k of v.kept.filter((o) => o.raised !== null && !o.atPiece && o.d < BOT.arm).sort((a, b) => b.raised! - a.raised!)) {
      const since = v.tick - Math.round(k.raised! * TICK_RATE);
      if (!this.noticed(m, `${k.id}/${since}`, since)) continue;
      const [ux, uy] = [(k.x - p.x) / (k.d || 1), (k.y - p.y) / (k.d || 1)];
      // To the side with fewer of them.
      const crowd = (s: number) => v.kept.filter((o) => Math.hypot(o.x - (p.x - uy * s * 3), o.y - (p.y + ux * s * 3)) < 2.2).length;
      const s = crowd(1) <= crowd(-1) ? 1 : -1;
      return { why: `dodges the ${k.type}`, move: { x: -uy * s, y: ux * s }, dodge: p.dodgeCd <= 0 };
    }
    // One that is heard and not seen: the red mark says from where.
    for (const h of v.heard) {
      if (h.what !== 'windup' || Math.hypot(h.x - p.x, h.y - p.y) > BOT.arm || v.tick - h.at > 0.6 * TICK_RATE || v.kept.some((k) => Math.hypot(k.x - h.x, k.y - h.y) < (h.rough ? BOT.ears.same : 1.5))) continue;
      if (this.noticed(m, `heard/${h.at}`, h.at)) return { why: 'dodges what it heard', dodge: p.dodgeCd <= 0 };
    }
    return null;
  }

  /**
   * A boar runs in a straight line, so the way out is to the side. The button lights up when it has chosen that line, and a dodge without a direction
   * goes the right way. Of one that it only hears it knows no more than where the mark is.
   */
  private dodgeCharge(m: Mind): Act | null {
    const { view: v } = m;
    const p = v.me;
    const an = v.animals.find((o) => o.doing === 'strike' || o.doing === 'charge');
    // Where the button says nothing it goes by the boar: from when it lowers its head, as with one that it only hears.
    if (!an || this.braced?.id !== an.id) this.braced = an ? { id: an.id, at: v.tick } : null;
    if (an && !v.warned) return this.noticed(m, `braced/${an.id}/${this.braced!.at}`, this.braced!.at + BOT.chooses * TICK_RATE) ? { why: `dodges the ${an.kind}`, dodge: p.dodgeCd <= 0 } : null;
    if (an) return this.lit !== null && this.noticed(m, `lit/${this.lit}`, this.lit) ? { why: `dodges the ${an.kind}`, dodge: p.dodgeCd <= 0 } : null;
    for (const h of v.heard) {
      const d = Math.hypot(h.x - p.x, h.y - p.y);
      if (h.what !== 'snort' || d > BOT.fightWithin || !this.noticed(m, `snort/${h.at}`, h.at + BOT.chooses * TICK_RATE)) continue;
      return { why: 'dodges what it heard', move: { x: -(h.y - p.y) / (d || 1), y: (h.x - p.x) / (d || 1) }, dodge: p.dodgeCd <= 0 };
    }
    return null;
  }

  /** An angry boar gets hit while it pants. Whoever has nothing to hit it with, or is hurt, runs. A peaceful one it gives room. */
  private boar(m: Mind): Act | null {
    const { view: v } = m;
    const p = v.me;
    const beasts = v.animals.filter((o) => isBeast(o.kind));
    const an = beasts.find((o) => RAGES.has(o.doing) && o.d < BOT.fightWithin);
    if (an) {
      this.wary = false;
      const best = bestWeapon(m);
      if (!best || p.hp < m.style.leaveBelow) {
        const run = this.run(m, [an]);
        if (run) return run;
      }
      if (best && p.weapon !== best) return { why: `takes the ${best}`, commands: [{ type: 'equip', item: best }] };
      const to = { x: (an.x - p.x) / (an.d || 1), y: (an.y - p.y) / (an.d || 1) };
      if ((an.doing === 'recover' || an.doing === 'stagger') && an.d < BOT.counter) return { why: `hits the ${an.kind}`, move: an.d > 1.6 ? to : { x: 0, y: 0 }, action: aimsAt(m, an.id) };
      return { why: `waits for the ${an.kind}` };
    }
    const near = m.style.shunsBoars ? beasts.find((o) => o.d < (this.wary ? BOT.berth : BOT.tooNear)) : undefined;
    this.wary = near !== undefined;
    const move = near && this.leave(m, [near], false);
    return move ? { why: `keeps away from the ${near!.kind}`, move } : null;
  }

  /** To a fire that burns, where the Kept do not come. Without one, to wherever they are not. */
  private run(m: Mind, foes: readonly (SeenKept | SeenAnimal)[]): Act | null {
    const { view: v } = m;
    const p = v.me;
    const fire = !foes.some((o) => 'kind' in o) && m.memory.pieces().find((s) => s.kind === 'campfire' && s.done && m.burns(s) > 10);
    if (fire) {
      const at = middle(fire);
      if (Math.hypot(at.x - p.x, at.y - p.y) < 2.5) return null;
      const move = m.legs.toward('safety', at, 1, { hurry: true });
      if (move) return { why: 'runs to the fire', move };
    }
    const move = this.leave(m, foes, true);
    return move ? { why: 'runs', move } : null;
  }

  /** The stick for the way to a place that is far from them. */
  leave(m: Mind, foes: readonly Point[], hurry: boolean, quiet = false): Point | null {
    const p = m.view.me;
    if (!this.away || Math.hypot(this.away.x - p.x, this.away.y - p.y) < 2) {
      const { w } = m.memory.area;
      const flood = m.memory.flood(p, BOT.away[1]);
      const boars = m.style.shunsBoars ? m.memory.boars : [];
      let most = -Infinity;
      this.away = null;
      for (let i = 0; i < flood.n; i += 3) {
        const tile = flood.order[i]!;
        if (flood.dist[tile]! < (m.memory.area.cave ? BOT.aside : BOT.away[0])) continue;
        const at = { x: (tile % w) + 0.5, y: Math.floor(tile / w) + 0.5 };
        // From one boar to the next would be no way out.
        if (boars.some((b) => Math.hypot(b.x - at.x, b.y - at.y) < BOT.berth)) continue;
        const safe = Math.min(...foes.map((k) => Math.hypot(k.x - at.x, k.y - at.y))) - flood.dist[tile]! * 0.3;
        if (safe > most) [most, this.away] = [safe, at];
      }
    }
    const move = this.away && m.legs.toward('away', this.away, 1, { hurry, quiet, shun: foes });
    // No way there, so somewhere else the next time.
    if (!move) this.away = null;
    return move;
  }

  /** Someone who is walked up to for long enough goes for good, without a fight. */
  private sendOff(m: Mind): Act | null {
    const { view: v } = m;
    const p = v.me;
    // In a cave they stand near each other, and whoever goes after one has all of them.
    if (m.memory.area.cave || !m.style.chases || p.hp < m.style.healBelow || v.phase === 'night') return null;
    const k = v.kept.find((o) => (o.doing === 'watch' || o.doing === 'retreat' || o.doing === 'lead') && o.d < BOT.chaseWithin && !((this.ignore.get(o.id) ?? 0) > v.tick));
    if (!k) return null;
    if (this.chase?.id !== k.id) this.chase = { id: k.id, until: v.tick + BOT.chase * TICK_RATE };
    const best = bestWeapon(m);
    if (best && p.weapon !== best) return { why: `takes the ${best}`, commands: [{ type: 'equip', item: best }] };
    const move = v.tick < this.chase.until ? m.legs.toward(`chase ${k.id}`, k, 1, { hurry: true }) : null;
    if (!move) {
      this.ignore.set(k.id, v.tick + BOT.ignore * TICK_RATE);
      this.chase = null;
      return null;
    }
    return { why: `walks up to the ${k.type}`, move, action: aimsAt(m, k.id) };
  }
}
