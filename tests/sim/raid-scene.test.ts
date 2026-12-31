import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/bot/bot.ts';
import { RAID } from '../../src/data/attention.ts';
import type { StyleId } from '../../src/data/bot.ts';
import { SITES } from '../../src/data/island.ts';
import { TIME } from '../../src/data/light.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { cloneState, hashState } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { gathering } from '../../src/sim/systems/attention.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import { idleInput, type Input } from '../../src/sim/types.ts';
import { RaidScene } from '../../src/ui/raidScene.ts';
import { atStage } from '../helpers/attention.ts';
import { evening, untilThen } from '../helpers/night.ts';

/**
 * When the scene before the first raid comes, over many evenings in which the bot lives in a base: it goes to bed or stays up, builds, gathers, fights who comes. What is asked here is not what the
 * rule asks, but what a player would complain about: what they did and what happened to them just before and just after.
 */

/** Seconds that are looked back and ahead. */
const [BEFORE, AFTER] = [2, 6];

interface Moment {
  /** Whatever a player would complain about. */
  wrong: string[];
  /** Seconds until the raid was there. Null if it never came. */
  left: number | null;
  /** The hum and the glow went on to come from the side that was shown, until the raid was there. */
  agrees: boolean;
  /** Seconds since dusk. */
  at: number;
}
interface Evening {
  moments: Moment[];
  raid: boolean;
  stands: string;
  /** The game went on as if nobody had asked. */
  same: boolean;
}

const busy = (i: Input): boolean => i.action || i.dodge || i.quick || i.commands.length > 0;
const foesNear = (sim: Sim, within: number): boolean => {
  const { player: p, kept, animals } = sim.state;
  return kept.some((k) => k.area === p.area && k.mode !== 'down' && Math.hypot(k.x - p.x, k.y - p.y) < within)
    || animals.some((a) => a.area === p.area && a.kind === 'boar' && a.mode !== 'down' && Math.hypot(a.x - p.x, a.y - p.y) < Math.min(within, 10));
};

/** From before dusk until a minute after the raid could have come. */
function through(seed: number, style: StyleId): Evening {
  const sim = evening('raid', { seed, site: seed % 3, value: 92, fires: seed % 4, day: 3 + (seed % 4), from: TIME.duskStarts - 60 });
  Object.assign(sim.state.player, { pack: [{ item: 'spear', n: 1 }, { item: 'torch', n: 1 }, { item: 'bandage', n: 2 }] });
  const bot = new Bot({ seed, style });
  const rule = new RaidScene();
  const out: Evening = { moments: [], raid: false, stands: '', same: true };
  const last: { input: Input; hurt: boolean; area: string }[] = [];
  let now: { m: Moment; tick: number; from: number } | null = null;
  for (let i = 0; i < 160 * TICK_RATE && !out.raid; i++) {
    const input = bot.think(sim);
    const { state } = sim;
    const was = i % 40 === 0 ? hashState(state) : null;
    const due = rule.due(sim, input, false, true);
    if (was !== null && hashState(state) !== was) out.same = false;
    const { player: p, attention: { raid } } = state;
    if (due) {
      const wrong = new Set<string>();
      for (const w of last.slice(-BEFORE * TICK_RATE)) {
        if (busy(w.input)) wrong.add('a button just before');
        if (w.hurt) wrong.add('hurt just before');
        if (w.area !== 'island') wrong.add('in a cave');
      }
      if (busy(input)) wrong.add('a button held');
      if (p.act) wrong.add(`busy: ${p.act.kind}`);
      if (p.area !== 'island') wrong.add('in a cave');
      if (foesNear(sim, 30)) wrong.add('somebody near');
      if (Math.hypot(sim.home!.x - p.x, sim.home!.y - p.y) > 45) wrong.add('far from the base');
      if (!raid || raid.group) wrong.add('no raid to come');
      const m: Moment = { wrong: [...wrong], left: null, agrees: true, at: dayTime(sim) - TIME.duskStarts };
      out.moments.push(m);
      now = { m, tick: state.tick, from: raid!.from };
    }
    const sign = gathering(sim);
    if (now && sign && sign.from !== now.from) now.m.agrees = false;
    sim.step(input);
    last.push({ input, hurt: sim.events.some((e) => e.type === 'playerHurt'), area: p.area });
    if (last.length > 300) last.shift();
    if (now && state.tick - now.tick < AFTER * TICK_RATE) {
      if (last.at(-1)!.hurt) now.m.wrong.push('hurt just after');
      if (foesNear(sim, 12)) now.m.wrong.push('somebody near just after');
    }
    const group = state.attention.raid?.group;
    if (!group) continue;
    out.raid = true;
    rule.due(sim, input, false, true);
    if (!now) break;
    now.m.left = (state.tick - now.tick) / TICK_RATE;
  }
  out.stands = rule.stands(sim);
  return out;
}

const SEEDS = Array.from({ length: 16 }, (_, i) => i + 1);
/**
 * At least so many of these evenings have it, a little less than were measured. The careful bot lies down in the first second of dusk, so it sees the scene only when something has kept it from its
 * bed. In the evenings of the others without it somebody was about all the time.
 */
const OFTEN: Partial<Record<StyleId, number>> = { wakeful: 8, careful: 1, careless: 7 };

describe('the scene before the first raid', () => {
  it.each(Object.keys(OFTEN) as StyleId[])('comes only when nothing happens to a player who is %s, and never twice', (style) => {
    const all = SEEDS.map((seed) => ({ seed, ...through(seed, style) }));
    const told = all.filter((e) => e.moments.length);
    const moments = told.flatMap((e) => e.moments.map((m) => ({ seed: e.seed, ...m })));
    const lefts = moments.flatMap((m) => m.left ?? []);
    process.stdout.write(`${style}: told in ${told.length} of ${all.length}, ${moments.map((m) => m.at.toFixed(0)).join(' ')} s into dusk, the raid at least ${Math.min(...lefts).toFixed(0)} s later; raids without it ${all.filter((e) => e.stands === 'missed').length}\n`);
    expect(moments.filter((m) => m.wrong.length)).toEqual([]);
    for (const e of all) expect(e.moments.length, `seed ${e.seed}`).toBeLessThanOrEqual(1);
    // It ends long before the first of them can be there, also for one who does not skip it.
    for (const left of lefts) expect(left).toBeGreaterThanOrEqual(20);
    // The hum and the glow say the same side as the scene, until they are there.
    expect(moments.filter((m) => !m.agrees)).toEqual([]);
    // One that did not come before the raid never comes.
    for (const e of all) if (e.raid) expect(e.stands).toBe(e.moments.length ? 'seen' : 'missed');
    expect(all.every((e) => e.same), 'the game is not changed by asking').toBe(true);
    expect(told.length).toBeGreaterThanOrEqual(OFTEN[style]!);
  }, 180_000);

  it('shows the side from which they then really come to whoever waits for them, at every base', () => {
    let told = 0;
    for (const seed of Array.from({ length: 16 }, (_, i) => i + 21)) {
      const sim = evening('raid', { seed, site: seed % SITES.length, value: 92, fires: 1, day: 3 + (seed % 4) });
      const rule = new RaidScene();
      let shown: number | null = null;
      untilThen(sim, (s) => {
        const { raid } = s.state.attention;
        if (rule.due(s, idleInput(), false, true)) shown = raid!.from;
        return !!raid?.group;
      });
      if (shown === null) continue;
      told++;
      const { player: p, kept, attention: { raid } } = sim.state;
      const first = kept.find((k) => k.group === raid!.group)!;
      const off = Math.atan2(first.y - p.y, first.x - p.x) - shown;
      expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))), `seed ${seed}`).toBeLessThan(RAID.side + 0.1);
    }
    expect(told).toBeGreaterThanOrEqual(8);
  }, 180_000);

  it.each([5, 6, 9])('does not come before a second raid on a phone that knows nothing of the first, seed %i', (seed) => {
    const sim = evening('raid', { seed, value: 92, fires: 1, site: seed % SITES.length });
    untilThen(sim, (s) => s.state.player.deeds.raids === 1 && s.state.attention.raid === null);
    untilThen(sim, (s) => dayTime(s) >= TIME.duskStarts - 1 && dayTime(s) < TIME.duskStarts, TIME.day);
    atStage(sim, 'raid', 92);
    Object.assign(sim.state, { kept: [], groups: {} });
    // Nothing is stored where this runs, so whoever begins to ask is another phone.
    const [there, rule] = [new Sim(cloneState(sim.state)), new RaidScene()];
    let came = false;
    untilThen(there, (s) => {
      came ||= rule.due(s, idleInput(), false, true);
      return !!s.state.attention.raid?.group;
    });
    expect(came).toBe(false);
    expect(rule.stands(there)).toBe('missed');
  }, 60_000);
});
