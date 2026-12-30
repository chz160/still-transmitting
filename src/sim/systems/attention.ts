import { ATTENTION, HOME, OMENS, RAID, STAGES, TRAIL, type Stage } from '../../data/attention.ts';
import { TIME } from '../../data/light.ts';
import { NODES } from '../../data/nodes.ts';
import { DT } from '../../data/tuning.ts';
import type { Point } from '../path.ts';
import type { Sim } from '../sim.ts';
import type { AreaId, SimEvent } from '../types.ts';
import type { Home } from './home.ts';
import { endRaid, missRaid, nearness, planRaid } from './raid.ts';
import { interest } from './after.ts';
import { stepTraces } from './traces.ts';
import { dayNumber, dayTime, phase } from './time.ts';
import { rattling } from './decoy.ts';
import { nightVisit } from './unseen.ts';
import { carries } from './weather.ts';

/**
 * How interested the Kept are: a hidden number that goes up with noise, fire and blood, and down with time. What they do about it changes only at dusk
 * and at dawn. The player never sees the number. They see who comes (`islandVisits.ts`), what is left behind (`traces.ts`), and hear the birds.
 */

/** Counts the times that it has turned to dusk or to dawn since the first dawn of the game. Two for each day, the even ones at dawn. */
export const turnOf = (sim: Sim): number => dayNumber(sim) * 2 + (dayTime(sim) >= TIME.duskStarts ? 1 : 0);

/** The most that there can be today. */
const most = (sim: Sim): number => ATTENTION.caps[dayNumber(sim) - 1] ?? ATTENTION.most;

/** Changes the value, within what is possible today. */
export function stir(sim: Sim, by: number): void {
  const a = sim.state.attention;
  a.value = Math.max(0, Math.min(most(sim), a.value + by));
}

/** What an event adds. Noise counts for less in the rain (`share`), blood does not. */
function gainOf(e: SimEvent, share: number): number {
  const { chop, treeFall, mine, kill, fight } = ATTENTION.gains;
  switch (e.type) {
    case 'nodeHit':
      return NODES[e.kind].harvest === 'mine' ? mine * share : chop * share;
    case 'nodeGone':
      return NODES[e.kind].harvest === 'chop' ? treeFall * share : 0;
    case 'keptHit':
      // Being dragged off costs nothing, because nobody hits them then. Finishing one that is down does.
      return fight * share + (e.dead ? kill : 0);
    // It sounds like a fight whoever it is that gets hit. An animal that dies is no blood of theirs, so there is nothing more for that.
    case 'animalHit':
    case 'playerHurt':
      return fight * share;
    default:
      return 0;
  }
}

/** The base, or null where the player has none in this area. */
export const homeHere = (sim: Sim): Home | null => (sim.home?.area === sim.state.player.area ? sim.home : null);

/** The base, if the player is near enough to it for the Kept to go for it. */
export function homeNear(sim: Sim, within: number = HOME.about): Home | null {
  const home = homeHere(sim);
  const p = sim.state.player;
  return home && Math.hypot(home.x - p.x, home.y - p.y) < within ? home : null;
}

function farFrom(sim: Sim, at: (Point & { area: AreaId }) | null): boolean {
  const p = sim.state.player;
  return !at || at.area !== p.area || Math.hypot(at.x - p.x, at.y - p.y) > ATTENTION.away;
}

/** What time does by itself. Asked for every tick, and by the second while the player sleeps. */
export function fade(sim: Sim, seconds: number): void {
  const { loud } = sim.state.attention;
  const away = farFrom(sim, sim.home) && farFrom(sim, loud);
  // There is rock between a cave and those who would have to hear it.
  const drawn = !sim.area.cave && rattling(sim).length > 0;
  const fires = phase(sim) === 'night' ? sim.lamps.filter((l) => l.kind === 'campfire').length : 0;
  stir(sim, ((fires * ATTENTION.fire * interest(sim) - ATTENTION.fades - (away ? ATTENTION.fadesAway : 0) - (drawn ? ATTENTION.decoy : 0)) * seconds) / 60);
}

/** The stage that belongs to the value now. No raid can begin on the first nights, whatever the caps are set to. */
export function stageFor(sim: Sim): Stage {
  const { value } = sim.state.attention;
  const all = (Object.keys(STAGES) as Stage[]).filter((s) => value >= STAGES[s]);
  const stage = all.at(-1)!;
  return stage === 'raid' && dayNumber(sim) < RAID.firstNight ? 'probe' : stage;
}

/** Decides at dusk and at dawn what they do until the next one. `slept` if the player has not seen the night. */
export function turnStage(sim: Sim, slept = false): void {
  const a = sim.state.attention;
  const turn = turnOf(sim);
  if (turn === a.turned) return;
  const dawn = turn % 2 === 0;
  // Those who are left of a raid go home with the light. If it never came, it costs them nothing, and they may come another night.
  if (a.raid?.group) endRaid(sim);
  // A night that was skipped by more than a turn has nobody who could have left anything. After one in which somebody did come, what they did is all
  // that there is: whoever has beaten a raid is not robbed behind their back as well.
  if (dawn && sim.state.visits && !a.came && turn === a.turned + 1 && (slept || !homeNear(sim, TRAIL.unseen))) nightVisit(sim, a.stage);
  a.turned = turn;
  a.raid = null;
  a.came = false;
  a.stage = stageFor(sim);
  if (!dawn && a.stage === 'raid' && sim.state.visits) a.raid = planRaid(sim);
}

/** Comes after everything that makes a noise. */
export function stepAttention(sim: Sim): void {
  const a = sim.state.attention;
  // There is rock between whatever happens in a cave and those on the island, and nobody goes up to tell them.
  if (!sim.area.cave) {
    const share = carries(sim);
    const cares = interest(sim);
    for (const e of sim.events) {
      const gain = gainOf(e, share);
      if (gain) stir(sim, gain * cares);
    }
    // A decoy is there to lead away from the player, not to them.
    for (const n of sim.state.noises) if (n.radius >= ATTENTION.loud && n.kind !== 'rattle') a.loud = { area: sim.state.player.area, x: n.x, y: n.y };
  }
  passTime(sim, DT);
  stepTraces(sim);
}

/** What happens by the clock alone. In every tick, and by the second while the player is carried off. */
export function passTime(sim: Sim, seconds: number): void {
  fade(sim, seconds);
  turnStage(sim);
  if (sim.area.cave) missRaid(sim);
}

/** A raid is on its way: the direction that it will come from, and how near it is, from 0 at dusk to 1 when they are there. Null at any other time. */
export function gathering(sim: Sim): { from: number; near: number } | null {
  const { raid } = sim.state.attention;
  if (!raid || raid.over || raid.group || sim.state.player.area !== 'island') return null;
  return { from: raid.from, near: nearness(sim, raid) };
}

/** Whether this is the night of a raid, from dusk to dawn. Animals lie low then and keep quiet, whether it is still to come, there, or over. */
export const raidNight = (sim: Sim): boolean => sim.state.attention.raid !== null;

/**
 * Whether everything that sings or calls has gone quiet: one of the Kept is about, or a raid is on its way. Birds (`audio/omens.ts`) and animals at
 * their food (`audio/animalSigns.ts`) ask this before they make a sound.
 */
export function hushed(sim: Sim): boolean {
  const { kept, player: p } = sim.state;
  return raidNight(sim) || kept.some((k) => k.area === p.area && !k.dead && Math.hypot(k.x - p.x, k.y - p.y) < OMENS.hush);
}
