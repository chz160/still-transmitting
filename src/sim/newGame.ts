import { NEEDS, WARMTH } from '../data/needs.ts';
import { PLAYER } from '../data/tuning.ts';
import { Rng } from './rng.ts';
import { SAVE_VERSION } from './save.ts';
import { Sim } from './sim.ts';
import type { AreaId, GameState } from './types.ts';
import { getArea } from './world/world.ts';
import { populate } from './systems/animals.ts';
import { turnOf } from './systems/attention.ts';
import { spawnKept } from './systems/kept.ts';
import { firstSky } from './systems/weather.ts';

export interface NewGameOptions {
  seed: number;
  area?: AreaId;
  /** Starts with no enemies and no animals, and none come. The sky stays clear. For tests. */
  peaceful?: boolean;
}

export function newGame({ seed, area = 'test', peaceful = false }: NewGameOptions): Sim {
  const at = getArea(area).spawn;
  const state: GameState = {
    v: SAVE_VERSION,
    seed,
    rng: Rng.seeded(seed).s,
    tick: 0,
    nextId: 2,
    player: {
      id: 1, area, x: at.x, y: at.y, prevX: at.x, prevY: at.y, facing: -Math.PI / 2, vx: 0, vy: 0,
      name: 'Survivor', hp: PLAYER.maxHealth, stamina: PLAYER.maxStamina, rest: 9,
      needs: { thirst: NEEDS.full, warmth: WARMTH.day, hunger: NEEDS.full }, warned: { thirst: 0, warmth: 0, hunger: 0 },
      act: null, aim: null, striking: false, pressed: null, dodge: null, dodgeCd: 0, grace: 0,
      sinceHurt: 99, soaked: 0, noise: 0, pack: [], weapon: null, quick: null, wants: null, defeated: false, cause: null, captured: false, held: false, waking: null,
    },
    kept: [],
    groups: {},
    animals: [],
    gone: [],
    blowAt: 0,
    noises: [],
    weather: firstSky(seed, area === 'island' && !peaceful),
    visits: peaceful ? null : { lull: 0 },
    quiet: 0,
    attention: { value: 0, stage: 'watch', turned: 0, loud: null, raid: null, came: false },
    traces: [],
    known: { region: null, seen: '', found: [], clues: [] },
    drops: [],
    packs: [],
    arrows: [],
    decoys: [],
    structures: [],
    nodes: {},
    caves: {},
    woken: 0,
  };
  const sim = new Sim(state);
  state.attention.turned = turnOf(sim);
  if (state.visits && area === 'island') populate(sim);
  if (state.visits && area === 'test') spawnKept(sim, 'watcher', at.x - 2, at.y - 16);
  return sim;
}
