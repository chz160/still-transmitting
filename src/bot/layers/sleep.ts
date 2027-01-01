import { BOT } from '../../data/bot.ts';
import { TIME } from '../../data/light.ts';
import { PLAYER } from '../../data/tuning.ts';
import type { Structure } from '../../sim/types.ts';
import type { Act, Layer, Mind } from '../mind.ts';
import { middle } from '../places.ts';
import { feed, goNear, workOn } from '../work.ts';

/** Seconds that the walk home will take, with some bends in it. */
export function wayHome(m: Mind): number {
  const s = m.piece('shelter');
  if (!s) return 0;
  const at = middle(s);
  return (Math.hypot(at.x - m.view.me.x, at.y - m.view.me.y) * 1.5) / PLAYER.walkSpeed;
}

/** Home before dark, wood on the fire, and to bed. */
export const sleeping: Layer = {
  name: 'sleep',
  think(m) {
    const { view: v, style } = m;
    const shelter = m.piece('shelter');
    if (!shelter) return null;
    const { act } = v.me;
    if (act?.kind === 'work' && act.verb === 'sleep') return { why: 'lies down' };
    const late = v.phase === 'dusk' || v.phase === 'night';
    if (v.phase === 'dawn') return null;
    if (style.homeEarly === null ? v.phase !== 'night' : !late && m.homeBound !== v.day && v.time + wayHome(m) + style.homeEarly < TIME.duskStarts) return null;
    // Once it has turned back it does not think better of it because the way got shorter.
    m.homeBound = v.day;
    const at = middle(shelter);
    // On its way round to the bed, or to a fire on the far side, it may have to step back out of that. Without the wider circle it would turn round there again and again.
    const go = goNear(m, 'home', at, /^(bed|feed) /.test(m.errand?.key ?? '') ? 8 : 3.5, 'goes home for the night', late);
    if (go === false) return null;
    if (go) return go;
    const fire = m.memory.pieces().find((s) => s.kind === 'campfire' && s.done && Math.hypot(middle(s).x - at.x, middle(s).y - at.y) < 6);
    if (style.homeEarly !== null && fire && m.have('wood') && m.burns(fire) < Math.min(TIME.day - v.time, 90 * BOT.nightWood)) {
      const act = feed(m, fire, 'night');
      if (act) return act;
    }
    if (!late) return { why: 'waits for dusk', rest: true };
    if (!style.sleeps) return { why: 'stays up', rest: true };
    if (style.sitsUp && v.time < TIME.nightStarts + style.sitsUp) return { why: 'sits by the fire', rest: true };
    return bed(m, shelter, fire);
  },
};

function bed(m: Mind, shelter: Readonly<Structure>, fire: Readonly<Structure> | undefined): Act | null {
  const { view: v } = m;
  const t = v.target;
  if (t?.verb === 'sleep' && t.obstacle === 'onTheirWay') {
    m.errand = null;
    return { why: 'cannot sleep: they are coming back' };
  }
  if (t?.verb === 'sleep' && (t.obstacle === 'enemyWaits' || t.obstacle === 'fireLow')) {
    // The button says that they will go, and what it takes.
    const wood = t.obstacle === 'fireLow' && fire && m.have('wood') ? feed(m, fire, 'night') : null;
    if (wood) return wood;
    m.errand = null;
    return { why: 'cannot sleep yet: waits until they go' };
  }
  if (t?.verb === 'sleep' && t.obstacle === 'enemyNear') {
    // That is not the fault of the bed. If the time counted, it would give the bed up and stand beside it for the rest of the night.
    m.errand = null;
    // The button says that somebody is near. They go if one walks up to them, so it looks where the last sound came from.
    const h = v.heard.filter((o) => o.what !== 'snort' && o.what !== 'grunt').at(-1);
    const move = h && m.style.chases && m.view.me.hp > m.style.healBelow ? m.legs.toward('sound', h, 1) : null;
    return move ? { why: 'looks who is there', move } : { why: 'cannot sleep: somebody is near' };
  }
  return workOn(m, 'bed', shelter, (o) => o.verb === 'sleep', 'goes to bed') ?? { why: 'cannot get to its bed' };
}
