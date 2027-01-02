import { SUMP } from '../data/puzzles.ts';
import { SUGGESTED, type Difficulty } from '../data/difficulty.ts';
import { SIGNAL } from '../data/signal.ts';
import { TICK_RATE } from '../data/tuning.ts';
import { firstPlayer } from './person.ts';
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
  difficulty?: Difficulty;
}

export function newGame({ seed, area = 'test', peaceful = false, difficulty = SUGGESTED }: NewGameOptions): Sim {
  const at = getArea(area).spawn;
  const state: GameState = {
    v: SAVE_VERSION,
    seed,
    rng: Rng.seeded(seed).s,
    tick: 0,
    nextId: 2,
    difficulty,
    player: firstPlayer(seed, area, at),
    kept: [],
    groups: {},
    animals: [],
    gone: [],
    blowAt: 0,
    noises: [],
    weather: firstSky(seed, area === 'island' && !peaceful),
    visits: peaceful ? null : { lull: 0, gaveUp: null },
    quiet: 0,
    attention: { value: 0, stage: 'watch', turned: 0, loud: null, raid: null, came: false },
    traces: [],
    known: { region: null, seen: '', found: [], clues: [] },
    drops: [],
    packs: [],
    fallen: [],
    arrows: [],
    decoys: [],
    structures: [],
    nodes: {},
    caves: {},
    story: { next: SIGNAL.ashore * TICK_RATE, heard: false, noted: 0 },
    woken: 0,
    finale: { stage: 0, met: [], talks: [], relays: [], seeks: false, end: null },
    puzzles: {},
    parts: {},
    thin: null,
    supper: null,
    sump: { up: ['mast'], mast: null, water: { from: SUMP.full, since: 0 } },
  };
  const sim = new Sim(state);
  state.attention.turned = turnOf(sim);
  if (state.visits && area === 'island') populate(sim);
  if (state.visits && area === 'test') spawnKept(sim, 'watcher', at.x - 2, at.y - 16);
  return sim;
}
