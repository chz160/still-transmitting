import type { Stage } from '../data/attention.ts';
import { CAPTURE, CAVES } from '../data/caves.ts';
import { BEACON } from '../data/beacon.ts';
import type { Mood } from '../data/music.ts';
import { PLACES } from '../data/places.ts';
import { REGION_IDS } from '../data/regions.ts';
import { BEDS, BED_NAMES, FOLLOW, SWELL, TORCH_FIRE, WEATHER, WINDY, type Bed } from '../data/sounds.ts';
import type { Weather } from '../data/weather.ts';
import { worldToScreen } from '../render/direction.ts';
import type { Sim } from '../sim/sim.ts';
import { isSilent } from '../sim/systems/after.ts';
import { gathering } from '../sim/systems/attention.ts';
import { isOpen } from '../sim/systems/caves.ts';
import { isDone } from '../sim/systems/puzzles.ts';
import { isUp } from '../sim/systems/sump.ts';
import { darkness, phase } from '../sim/systems/time.ts';
import { G, type Area } from '../sim/world/area.ts';
import { silence, type Levels } from './mixer.ts';

/** How much of its sound is left to a basin without water. */
const DRY = 0.5;
/** Near is loud, and it is gone at the end of its reach. */
const fall = (away: number, within: number) => Math.max(0, 1 - away / within) ** 1.5;
const swell = (t: number, [a, b, part]: readonly [number, number, number]) => 1 - part * (0.5 - 0.25 * (Math.sin((t * 2 * Math.PI) / a) + Math.sin((t * 2 * Math.PI) / b)));

/**
 * What is around the player: water, fires, wind and the hour. It only reads the game. Everything that it finds comes from something that is on the screen as
 * well (`BEDS`).
 */
export class Scape {
  readonly levels: Levels = silence();
  mood: Mood = 'day';
  stage: Stage = 'watch';
  under = false;
  /** What is always there in the cave that the player is in. */
  private bed: Bed = 'cave';
  /** A raid is on its way and hums. That is the voice of the stage until they are there: the figure on the radio would cover it. */
  hums = false;
  /** Both come from the game in every frame: what the sky does, and how much of it is there yet, from 0 to 1. */
  weather: Weather = 'clear';
  much = 1;
  /** The debug hook of preview builds. `null` asks the game. */
  pretend: { under: boolean | null; stage: Stage | null } = { under: null, stage: null };
  private t = 0;
  private since: number = FOLLOW.every;
  private flash = -1;

  /** `dt` is the time since the last call. Whether the beacon has just lit up near the player. */
  step(sim: Sim, yaw: number, dt: number): boolean {
    this.t += dt;
    this.since += dt;
    const { cave } = sim.area;
    const under = this.pretend.under ?? cave !== undefined;
    // Not a moment of the sea in there, nor of the rock outside.
    if (under !== this.under) this.since = FOLLOW.every;
    this.under = under;
    const own = CAVES[cave?.id ?? CAPTURE.cave].sound;
    // The root is what one hears in there.
    this.bed = isSilent(sim) && own.bed === 'choir' ? 'cave' : own.bed;
    this.mood = this.under ? own.mood : phase(sim);
    const { stage, raid } = sim.state.attention;
    // Once a raid has had enough nobody else comes, and what is over is not to be heard any longer. Under ground there is only the rock.
    this.stage = this.pretend.stage ?? (this.under || raid?.over ? 'watch' : stage);
    this.hums = !this.under && gathering(sim) !== null;
    if (this.since >= FOLLOW.every) {
      this.since = 0;
      this.look(sim, yaw);
    }
    const flash = Math.floor(sim.seconds / BEACON.every);
    const lit = this.flash >= 0 && flash !== this.flash;
    this.flash = flash;
    return lit && this.levels.mast.gain > 0;
  }

  private look(sim: Sim, yaw: number): void {
    const { levels, t } = this;
    for (const b of BED_NAMES) levels[b].gain = 0;
    if (this.under) {
      Object.assign(levels[this.bed], { gain: BEDS[this.bed].gain, pan: 0 });
      // Most of what dripped there fell into the water.
      if (this.bed === 'drip' && isDone(sim, 'sumpDry')) levels.drip.gain *= DRY;
      this.fires(sim, yaw);
      if (sim.area.cave?.pit) this.pumps(sim, yaw);
      return;
    }
    const p = sim.state.player;
    const { bed, rest: left } = WEATHER[this.weather];
    const rest = 1 - (1 - left) * this.much;
    if (bed) levels[bed].gain = BEDS[bed].gain * this.much;
    const dark = darkness(sim);
    const region = REGION_IDS[sim.area.region[Math.floor(p.y) * sim.area.w + Math.floor(p.x)] ?? 0]!;
    const wind = WINDY[region] * swell(t, SWELL.wind) * rest;
    levels.breeze.gain = BEDS.breeze.gain * wind * (1 - dark);
    levels.dark.gain = BEDS.dark.gain * wind * dark;
    this.sea(sim.area, p.x, p.y, yaw, rest * swell(t, SWELL.sea), sim.clearFor);
    this.fires(sim, yaw);
    // Neither the beacon nor the root is there any more.
    if (isSilent(sim)) return;
    const mast = sim.area.places.find((o) => o.id === 'mast');
    if (mast) this.place('mast', mast.x - p.x, mast.y - p.y, yaw, fall(Math.hypot(mast.x - p.x, mast.y - p.y), BEDS.mast.within!) * rest);
    // The spores hum to somebody in front of them as well, and not only behind them.
    const mouth = sim.area.places.find((o) => o.mouth && PLACES[o.id].cave === 'spores')?.mouth ?? sim.area.nodes.find((n) => n.kind === 'spores' && isOpen(sim, n.x, n.y));
    if (mouth) this.place('choir', mouth.x - p.x, mouth.y - p.y, yaw, fall(Math.hypot(mouth.x - p.x, mouth.y - p.y), BEDS.choir.within!));
  }

  /** The one that is nearest of those that run. */
  private pumps(sim: Sim, yaw: number): void {
    const p = sim.state.player;
    const runs = sim.area.cave!.decor.filter((d) => d.kind === 'pump').filter((_, i) => isUp(sim, i ? 'pumpB' : 'pumpA'));
    const near = runs.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    if (near) this.place('pumps', near.x - p.x, near.y - p.y, yaw, fall(Math.hypot(near.x - p.x, near.y - p.y), BEDS.pumps.within!));
  }

  private place(bed: 'sea' | 'fire' | 'mast' | 'choir' | 'pumps', dx: number, dy: number, yaw: number, gain: number): void {
    const l = this.levels[bed];
    l.gain = gain * BEDS[bed].gain;
    const d = Math.hypot(dx, dy);
    // Something at the player's feet is on neither side.
    if (gain) l.pan = d < 0.01 ? 0 : (worldToScreen(dx, dy, yaw).right / d) * Math.min(1, d / 5);
  }

  /** The sea is on the side where most of it is near. Only salt water: a pond lies still. */
  private sea(a: Area, px: number, py: number, yaw: number, share: number, clear: number): void {
    const within = BEDS.sea.within!;
    let nearest = Infinity;
    let [dx, dy, all] = [0, 0, 0];
    // Every second tile will do.
    for (let y = Math.max(0, Math.floor(py - within)); y < Math.min(a.h, py + within); y += 2) {
      for (let x = Math.max(0, Math.floor(px - within)); x < Math.min(a.w, px + within); x += 2) {
        const i = y * a.w + x;
        if (a.ground[i]! > G.shallow || a.fresh[i]) continue;
        const [ox, oy] = [x + 0.5 - px, y + 0.5 - py];
        const d = Math.hypot(ox, oy) + 0.5;
        nearest = Math.min(nearest, d);
        const w = 1 / d ** 3;
        dx += ox * w;
        dy += oy * w;
        all += d * w;
      }
    }
    if (nearest >= within) return;
    this.place('sea', (dx / all) * within, (dy / all) * within, yaw, fall(nearest, within) * share);
    // In fog it is somewhere, like everything that is too far off to be seen.
    if (nearest > clear) this.levels.sea.pan = 0;
  }

  /** All fires in reach are one, from the middle of them. A louder one pulls it to its side, so nothing jumps when another becomes the nearest. */
  private fires(sim: Sim, yaw: number): void {
    const p = sim.state.player;
    let [dx, dy, all, power] = [0, 0, 0, 0];
    for (const l of sim.lamps) {
      const g = l.area === p.area ? fall(Math.hypot(l.x - p.x, l.y - p.y), BEDS.fire.within!) * (l.kind === 'campfire' ? 1 : TORCH_FIRE) : 0;
      if (!g) continue;
      dx += (l.x - p.x) * g;
      dy += (l.y - p.y) * g;
      all += g;
      power += g * g;
    }
    if (all) this.place('fire', dx / all, dy / all, yaw, Math.min(1, Math.sqrt(power)));
  }
}
