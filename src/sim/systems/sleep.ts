import type { Need } from '../../data/needs.ts';
import { ATTENTION, type Stage } from '../../data/attention.ts';
import { NIGHT_ATTACK, SLEEP } from '../../data/sleep.ts';
import { TIME } from '../../data/light.ts';
import { KEPT_AI, TICK_RATE } from '../../data/tuning.ts';
import { Rng } from '../rng.ts';
import type { Sim } from '../sim.ts';
import type { Animal, Kept, Night, Structure } from '../types.ts';
import { isAngryMode, passNight } from './animals.ts';
import { isHaven, muster } from './after.ts';
import { fade, stir, turnStage } from './attention.ts';
import { arriveTogether, sendOff } from './keptArrive.ts';
import { runDown } from './decoy.ts';
import { isPeaceful } from './foes.ts';
import { circle } from './keptBrain.ts';
import { isHeldOff, outlasts, takesWood } from './keptLeave.ts';
import { comeFor, nearness, putOff } from './raid.ts';
import { passNeeds, staminaCap } from './needs.ts';
import { burning, dryOn, stepStructures, tilesAround, waterIn } from './structures.ts';
import { dayNumber, phase, untilDawn } from './time.ts';
import { skyOver, stepWeather } from './weather.ts';

/** Why the player cannot lie down now, or null. */
export function sleepProblem(sim: Sim): 'tooEarly' | 'enemyNear' | 'enemyWaits' | 'fireLow' | 'onTheirWay' | null {
  if (!['dusk', 'night'].includes(phase(sim))) return 'tooEarly';
  const { attention: { raid }, player: p } = sim.state;
  // Nobody sleeps while they are at the walls.
  if (raid?.group && !raid.over && sim.state.kept.some((k) => k.group === raid.group && k.mode !== 'down')) return 'enemyNear';
  const near = (k: Kept | Animal) => k.area === p.area && k.mode !== 'down' && Math.hypot(k.x - p.x, k.y - p.y) < SLEEP.enemyWithin;
  const close = sim.state.kept.filter((k) => near(k) && !isPeaceful(k));
  const boar = sim.state.animals.some((an) => isAngryMode(an) && near(an));
  // Those who cannot get in here go away by themselves, and only then is that said: not if the fire that holds them off goes out before that.
  if (boar || close.some((k) => !isHeldOff(sim, k))) return 'enemyNear';
  if (close.length) return close.every((k) => outlasts(sim, k)) ? 'enemyWaits' : takesWood(sim) ? 'fireLow' : 'enemyNear';
  // Nor while those whom they have slipped away from are coming back. The luck of the night would mostly let them sleep through it, and otherwise send a whole new raid, also those who have been put down.
  // It lasts until they are there or, if they do not come, until dawn. A raid that nobody has met yet is what that luck is about.
  return raid?.left && !raid.over ? 'onTheirWay' : null;
}

/** How interested the Kept are now. Where nobody comes by themselves or goes near, nobody comes to a sleeper either. After a raid has been beaten the night is quiet. */
export function stageNow(sim: Sim): Stage {
  const { attention, visits } = sim.state;
  return !visits || attention.raid?.over || isHaven(sim, sim.state.player) ? 'watch' : attention.stage;
}

export const attackChance = (stage: Stage, enclosed: boolean): number => NIGHT_ATTACK[stage].chance * (enclosed ? SLEEP.enclosed : 1);

/** The luck of this night, from 0 to 1. Whoever gets up and lies down again has the same, or every try would add to the chance that somebody comes. */
const luckOf = (sim: Sim): number => Rng.seeded(sim.state.seed ^ Math.imul(dayNumber(sim), 0x9e3779b1)).next();

/** Whether walls and gates keep everyone away from a shelter, on all sides. */
export const enclosed = (sim: Sim, shelter: Structure): boolean => sim.paths.closedIn(sim.areaOf(shelter.area), tilesAround(sim, shelter));

/** Those who have just woken the player and are still on their way. */
export function besiegers(sim: Sim): Kept[] {
  const { kept, player: p, woken } = sim.state;
  if (woken !== dayNumber(sim)) return [];
  return kept.filter((k) => k.area === p.area && k.mode === 'circle' && k.t < KEPT_AI.waitFirst[0] && Math.hypot(k.x - p.x, k.y - p.y) > SLEEP.enemyWithin);
}

/** What runs by itself around the sleeper. The difference between two of these is the news of the night. */
function household(sim: Sim): Night {
  const all = sim.state.structures.filter((s) => s.done && s.area === sim.state.player.area);
  const sum = (of: (s: Structure) => number) => all.reduce((n, s) => n + of(s), 0);
  return { fires: sum((s) => (s.kind === 'campfire' && !burning(sim, s) ? 1 : 0)), water: sum(waterIn), meat: sum((s) => dryOn(sim, s)), hares: sum((s) => (s.caught ? 1 : 0)) };
}

/**
 * Lets the night pass, all in one tick: until dawn, or until somebody comes or a need hurts too much. It goes in steps of a second, so that a fire
 * that burns down stops warming at the right time. `stage` can be given by tests.
 */
export function sleep(sim: Sim, shelter: Structure, stage = stageNow(sim)): void {
  const why = sleepProblem(sim);
  // Somebody may have come near while the player was lying down.
  if (why) return sim.emit({ type: 'refused', why });
  const s = sim.state;
  const p = s.player;
  // For a game whose clock was moved by hand. Otherwise the last dusk has long been noticed.
  turnStage(sim);
  const dawn = s.tick + Math.round(untilDawn(sim) * TICK_RATE);
  const before = household(sim);
  const near = s.attention.raid ? nearness(sim, s.attention.raid) : 0;
  // They come once in a night at most. Otherwise whoever has fought them off could not dare to lie down again.
  const attacked = s.woken !== dayNumber(sim) && luckOf(sim) < attackChance(stage, enclosed(sim, shelter));
  const dark = Math.max(s.tick, dawn - (TIME.day - TIME.nightStarts) * TICK_RATE);
  const attack = attacked ? Math.round(dark + (dawn - dark) * sim.rng.range(SLEEP.when[0], SLEEP.when[1])) : -1;

  // Whoever was farther off has gone somewhere else by the time that the player wakes.
  sendOff(sim, p.area);
  s.arrows = s.arrows.filter((a) => a.area !== p.area);
  runDown(sim);
  passNight(sim);
  Object.assign(p, { vx: 0, vy: 0, noise: 0, wants: null });

  const enough = p.hp - Math.min(SLEEP.pain, p.hp / 2);
  let hurts: Need | null = null;
  let foe: Kept | undefined;
  while (s.tick < dawn && !hurts && !foe) {
    const next = attack > s.tick ? attack : dawn;
    const ticks = Math.min(TICK_RATE, next - s.tick);
    s.tick += ticks;
    stepWeather(sim);
    stepStructures(sim);
    fade(sim, ticks / TICK_RATE);
    const need = passNeeds(sim, ticks / TICK_RATE, true);
    if (p.hp <= enough) hurts = need;
    if (s.tick !== attack) continue;
    const all = arriveTogether(sim, muster(sim, NIGHT_ATTACK[stage].who), stage === 'raid');
    // They have not come to watch. This is also the time that the player has to get ready: the way here, and then the wait before the first charge.
    if (stage === 'raid' && all.length) comeFor(sim, all);
    else for (const k of all) circle(sim, k, KEPT_AI.waitFirst);
    foe = all[0];
  }
  if (foe) {
    s.woken = dayNumber(sim);
    s.attention.came = true;
  }
  // A need has woken somebody whom a raid was meant for. The luck of the night has only decided about the time that was slept: if it sends them, they
  // are still on their way, and if not, they come when they would have come anyway, unless that has passed. One that has been fought is over until dawn.
  const { raid } = s.attention;
  if (raid && !raid.group && !raid.over) {
    if (attacked) putOff(sim, raid, attack, near);
    else if (s.tick >= raid.at) raid.over = true;
  }
  if (s.tick >= dawn) {
    stir(sim, -ATTENTION.sleep);
    turnStage(sim, true);
  }
  // Whoever comes by day has not been waiting at the door. What has grown back is there before the player looks.
  if (s.visits) s.visits.lull = 0;
  sim.regrow();
  p.stamina = staminaCap(p);
  const after = household(sim);
  const news = (what: keyof Night) => Math.max(0, after[what] - before[what]);
  sim.emit({
    type: 'woke', by: foe ? 'kept' : hurts ? 'need' : 'dawn', x: foe?.x ?? p.x, y: foe?.y ?? p.y, ...(hurts && { need: hurts }),
    night: { fires: news('fires'), water: news('water'), meat: news('meat'), hares: news('hares') }, sky: skyOver(sim),
  });
}
