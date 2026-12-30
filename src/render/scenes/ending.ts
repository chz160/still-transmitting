import type { Material } from 'three';
import { END, endScene, type EndFacts } from '../../data/endScene.ts';
import type { PlotId, Scene } from '../../data/scenes.ts';
import { Sim } from '../../sim/sim.ts';
import { applyNow } from '../../sim/systems/commands.ts';
import { homeFrom } from '../../sim/systems/home.ts';
import { remainsAt } from '../../sim/systems/remains.ts';
import { burning, middleOf } from '../../sim/systems/structures.ts';
import { nextLanding } from '../../sim/systems/survivors.ts';
import { darkness } from '../../sim/systems/time.ts';
import { skyOver } from '../../sim/systems/weather.ts';
import type { AreaId } from '../../sim/types.ts';
import { heightAt, regionAt } from '../../sim/world/area.ts';
import { toPlace } from '../../sim/world/island.ts';
import { fatesOf, Plot, viewOf } from './plot.ts';

/**
 * The world as it will be once somebody else has come ashore, worked out on a copy: the game itself makes the ruin, by the same rules and with the same dice as it will when the button is pressed.
 * So the scene shows the ruin that is really there afterwards, and the game does not know that anybody has looked. Nothing else of it may be shown, least of all where the next one lands.
 */
export class Aftermath {
  private copy: Sim | null = null;
  private over = false;

  constructor(private readonly sim: Sim) {}

  /** In two steps, because each of them takes a while. Whoever asks earlier gets both at once. */
  readonly pieces = [() => void this.begin(), () => void this.get()];

  private begin = (): Sim => (this.copy ??= new Sim(structuredClone(this.sim.state)));

  get(): Sim {
    const copy = this.begin();
    if (!this.over) applyNow(copy, [{ type: 'next' }]);
    this.over = true;
    return copy;
  }
}

/** The views ask the game for what is where the player is. For another map than that they get a copy in which somebody stands there. */
function lookout(sim: Sim, area: AreaId): Sim {
  if (sim.state.player.area === area) return sim;
  const state = structuredClone(sim.state);
  Object.assign(state.player, { area, x: 0, y: 0, prevX: 0, prevY: 0 });
  return new Sim(state);
}

export interface Ending {
  /** The piece of the map that the days go over, which can be made while the survivor still falls. Null if there is none. */
  plot: Plot | null;
  set: PlotId;
  /** The scene itself, once all of it is wanted. */
  scene(): Scene;
}

/** The scene of the end of this survivor. Changes nothing in the game. */
export function endOf(sim: Sim, { turn: own, blocks, decor }: { turn: number; blocks: Material; decor: number }): Ending {
  const { area, state } = sim;
  const { player: p } = state;
  const under = area.cave !== undefined;
  const dark = darkness(sim);
  const beds: EndFacts['beds'] = { breeze: 0.4, ...(skyOver(sim) === 'rain' && { rain: 0.8 }), ...(!under && regionAt(area, p.x, p.y) === 'coast' && { sea: 0.6 }) };
  // The same that decides where their ruin is (`leaveRuin`).
  const home = homeFrom(state.structures.filter((s) => s.ruin === undefined && s.done), 1);
  const set: PlotId = home ? 'home' : 'grave';
  if (!home && under) return { plot: null, set, scene: () => endScene({ under, dark, beds, plot: null }) };

  const middle = home ?? remainsAt(sim, nextLanding(sim));
  const before = lookout(sim, home?.area ?? p.area);
  const land = before.area;
  const after = new Aftermath(sim);
  const round = (home?.r ?? 1.5) + END.around;
  const near = Math.max(END.near.least, Math.min(END.near.most, END.fits / round));
  const turn = viewOf(before, land, middle, round, own);
  const from = (o: { x: number; y: number }) => [o.x - middle.x, o.y - middle.y] as const;
  const scene = (): Scene => {
    const fires = before.state.structures.filter((s) => s.area === land.id && s.kind === 'campfire' && burning(before, s)).map((s) => from(middleOf(s))).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    const mast = land.places.find((o) => o.id === 'mast' && toPlace(o, middle.x, middle.y) < MAST_SEEN);
    const falls = fatesOf(before, after.get(), land).filter((o) => o.falls).map(({ s, at }) => ({ id: s.id, at: at!, spot: from(middleOf(s)) }));
    return endScene({
      under, dark, beds,
      plot: {
        set, near, turn, floor: heightAt(land, Math.floor(middle.x), Math.floor(middle.y)) / 2, fire: fires[0] ?? null, mast: mast ? from(mast) : null,
        // Another camp of theirs goes as well, but not in this picture.
        falls: falls.filter(({ spot }) => Math.hypot(...spot) < round).sort((a, b) => a.at - b.at),
      },
    });
  };
  return { set, plot: new Plot(before, after, middle, round, near, turn, blocks, decor), scene };
}
/** Farther off nothing of it is in the picture, in metres. */
const MAST_SEEN = 30;
