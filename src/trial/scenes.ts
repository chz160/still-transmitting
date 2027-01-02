import { KEPT } from '../data/enemies.ts';
import { SPIKES, type StructureKind } from '../data/structures.ts';
import { SITES } from '../data/island.ts';
import { TIME } from '../data/light.ts';
import { TICK_RATE } from '../data/tuning.ts';
import { WARDEN } from '../data/warden.ts';
import type { TrialName } from '../platform/apart.ts';
import { newGame } from '../sim/newGame.ts';
import type { Sim } from '../sim/sim.ts';
import { spawnAnimal } from '../sim/systems/animals.ts';
import { turnOf } from '../sim/systems/attention.ts';
import { materials, place, work } from '../sim/systems/build.ts';
import { hurtWarden, startRelay, wardenOf } from '../sim/systems/warden.ts';
import { putDown } from '../sim/systems/ways.ts';
import { setWeather } from '../sim/systems/weather.ts';
import { idleInput, type Turn } from '../sim/types.ts';

/** The three scenes that cost the most, as games that can be played (#41). They are made anew every time, always the same, and belong to no save. */

/** Seconds that a scene can be measured for, at the least. Until then nothing in it may come to an end by itself. */
export const LASTS = 90;

export interface Trial {
  sim: Sim;
  /** Where whoever plays walks about, and how far from it. */
  around: { x: number; y: number; r: number };
  /** After every tick: what keeps the scene from coming to an end, or from getting easier than it was. */
  hold(sim: Sim, seconds: number): void;
}

export const TRIAL_SCENES: Record<TrialName, () => Trial> = { raid, forest, warden };

/** Neither blows nor needs end it. */
function unhurt(sim: Sim): void {
  Object.assign(sim.state.player, { hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
}

/** Seven Kept against a base with walls, fires, traps and all that one lives by, in the Pinewood, at night and in heavy rain, among the animals of the region and beside what is left of an older camp. */
function raid(): Trial {
  const site = SITES[1]!;
  const sim = newGame({ seed: 5, area: 'island', difficulty: 'easy' });
  // The twentieth day, when as many come as ever do, a little before the dark.
  sim.state.tick = Math.round((19 * TIME.day + TIME.nightStarts - TIME.start) * TICK_RATE);
  const p = sim.state.player;
  for (const n of sim.area.nodes) if (Math.hypot(n.x - site.x - 0.5, n.y - site.y - 0.5) < site.r + 1) sim.nodeChange('island', n.tile).back = 1e9;
  settle(sim, site);
  Object.assign(p, { x: site.x + 0.5, y: site.y + 1.5, prevX: site.x + 0.5, prevY: site.y + 1.5 });
  p.pack = [{ item: 'club', n: 1 }, { item: 'paddedVest', n: 1 }, { item: 'lantern', n: 1 }, { item: 'berries', n: 6 }];
  Object.assign(p, { weapon: 'club', quick: 'berries' });
  const { tick } = sim.state;
  Object.assign(sim.state.attention, { value: 100, stage: 'raid', turned: turnOf(sim), raid: { since: tick - 45 * TICK_RATE, at: tick + 1, from: 0.6, group: 0, over: false }, came: false });
  setWeather(sim, 'rain');
  sim.step(idleInput());
  for (let i = 0; i < 300 && !sim.state.attention.raid?.group; i++) sim.step(idleInput());
  // They have been here before: what lies about, and the tracks.
  const at = (r: number, a: number) => ({ area: 'island' as const, x: site.x + 0.5 + Math.cos(a) * r, y: site.y + 0.5 + Math.sin(a) * r });
  sim.state.traces.push(...(['print', 'flag', 'lid'] as const).flatMap((kind, k) => [0, 1, 2, 3].map((i) => ({ kind, ...at(2 + i * 0.8, k * 2 + i), facing: i, until: 1e9 }))));
  sim.state.drops.push(...(['wood', 'stone', 'fibre', 'scrap', 'leaves', 'arrow'] as const).map((item, i) => ({ id: sim.id(), ...at(1.6 + (i % 3) * 0.9, i * 1.05), item, n: 1, delay: 0 })));
  const herd = (['deer', 'deer', 'boar', 'hare', 'hare', 'deer', 'boar'] as const).map((kind, i) => spawnAnimal(sim, kind, at(9 + (i % 3), i * 0.9).x, at(9 + (i % 3), i * 0.9).y));
  // Whoever defends a base stands where they come through.
  const follow = ({ state }: Sim) => {
    let [dx, dy] = [0, 0];
    for (const k of state.kept) [dx, dy] = [dx + k.x - site.x, dy + k.y - site.y];
    const l = Math.hypot(dx, dy) || 1;
    const far = Math.min(site.r - 2.5, l / (state.kept.length || 1));
    Object.assign(trial.around, { x: site.x + 0.5 + (dx / l) * far, y: site.y + 0.5 + (dy / l) * far });
  };
  const trial: Trial = {
    sim,
    around: { x: site.x + 0.5, y: site.y + 0.5, r: 3 },
    hold(s) {
      unhurt(s);
      follow(s);
      const { attention, groups, kept } = s.state;
      // Nobody loses the nerve or falls, or there would be less and less to draw.
      for (const k of kept) k.hp = Math.max(KEPT[k.type].hp, SPIKES.damage + 1);
      const g = groups[attention.raid?.group ?? 0];
      if (g) Object.assign(g, { down: 0, broken: false });
      // They would be far away by the first blow.
      const { tick } = s.state;
      const an = herd[Math.floor(tick / 30) % herd.length]!;
      if (tick % 30 === 0 && Math.hypot(an.x - site.x, an.y - site.y) > 13) Object.assign(an, at(9.5, tick * 0.7), { mode: 'feed', way: null });
      an.hp = Math.max(an.hp, 20);
    },
  };
  // Until they are at the walls, or the minute would begin with an empty picture.
  const there = () => sim.state.kept.filter((k) => Math.hypot(k.x - site.x, k.y - site.y) < site.r + 6).length;
  for (let i = 0; i < 40 * TICK_RATE && there() < 7; i++) {
    sim.step(idleInput());
    trial.hold(sim, 0);
  }
  return trial;
}

/** Ground of a base as somebody would build it: walls along the whole edge, a gate at each way in, and inside all that one lives by, four fires among it. */
function settle(sim: Sim, { x, y, r, ways }: (typeof SITES)[number]): void {
  const on = (tx: number, ty: number) => Math.hypot(tx - x, ty - y) <= r;
  const tiles: { x: number; y: number; edge: boolean }[] = [];
  for (let ty = Math.floor(y - r); ty <= y + r; ty++) {
    for (let tx = Math.floor(x - r); tx <= x + r; tx++) if (on(tx, ty)) tiles.push({ x: tx, y: ty, edge: !(on(tx - 1, ty) && on(tx + 1, ty) && on(tx, ty - 1) && on(tx, ty + 1)) });
  }
  const edge = tiles.filter((t) => t.edge);
  const gates = ways.map(([wx, wy]) => {
    const l = Math.hypot(wx - x, wy - y);
    const far = (t: { x: number; y: number }) => Math.hypot(t.x - x - ((wx - x) / l) * r, t.y - y - ((wy - y) / l) * r);
    return edge.reduce((a, b) => (far(b) < far(a) ? b : a));
  });
  for (const t of edge) raise(sim, gates.includes(t) ? 'gate' : (t.x + t.y) % 3 ? 'wall' : 'stoneWall', t.x, t.y);
  const inner = tiles.filter((t) => !t.edge).sort((a, b) => Math.hypot(b.x - x, b.y - y) - Math.hypot(a.x - x, a.y - y));
  const homes: StructureKind[] = ['shelter', 'campfire', 'workbench', 'storage', 'collector', 'campfire', 'dryingRack', 'standingTorch', 'storage', 'collector', 'campfire', 'standingTorch', 'snare', 'spikeTrap', 'campfire', 'spikeTrap', 'snare'];
  const put: { x: number; y: number }[] = [];
  for (const kind of homes) {
    const spot = inner.find((t) => put.every((o) => Math.hypot(o.x - t.x, o.y - t.y) >= 2) && raise(sim, kind, t.x, t.y));
    if (spot) put.push(spot);
  }
  for (const [i, s] of sim.state.structures.entries()) {
    if (s.burns !== undefined) s.burns = 1e9;
    // Some have been hit before, and look like it.
    if (i % 5 === 0) s.hp *= 0.4;
    if (s.kind === 'collector') Object.assign(s, { water: 5, since: 0 });
  }
  // Outside the walls, overgrown.
  for (const [i, kind] of (['wall', 'storage', 'wall', 'campfire', 'stoneWall', 'workbench', 'wall'] as const).entries()) {
    const a = 1.9 + i * 0.16;
    const s = raise(sim, kind, Math.floor(x + Math.cos(a) * (r + 3 + (i % 2) * 1.4)), Math.floor(y + Math.sin(a) * (r + 3 + (i % 2) * 1.4)));
    if (s) Object.assign(s, { ruin: 1, hp: 1, ...(s.burns !== undefined && { burns: 0 }) });
  }
  sim.base.refresh();
}

/** A finished piece, or null where there is no room for it. */
function raise(sim: Sim, kind: StructureKind, x: number, y: number, rot: Turn = 0) {
  const p = sim.state.player;
  const was = { x: p.x, y: p.y };
  Object.assign(p, { x: x - 0.5, y: y + 0.5 });
  const s = place(sim, kind, x, y, rot);
  Object.assign(p, was);
  if (!s) return null;
  // All its materials, out of a bag that has nothing else in it.
  const own = p.pack;
  for (const item of materials(kind)) {
    p.pack = [{ item, n: 1 }];
    work(sim, s.id, 'build');
  }
  p.pack = own;
  return s;
}

/** Where the Pinewood has the most to draw, of all places on the island (`tests/e2e/budgets.spec.ts` looks for it), just before dusk, when the shadows are longest, with animals. */
const THICKET = { x: 101.5, y: 81.5 };
function forest(): Trial {
  const sim = newGame({ seed: 5, area: 'island', difficulty: 'easy' });
  const p = sim.state.player;
  sim.state.tick = Math.round((2 * TIME.day + TIME.duskStarts - 40 - TIME.start) * TICK_RATE);
  // Nobody comes: this is about the trees. Fog would hide half of them, and the long shadows.
  sim.state.visits = null;
  setWeather(sim, 'clear');
  const free = (x: number, y: number) => sim.paths.open(sim.area, Math.floor(x), Math.floor(y)) && sim.paths.canLeave(sim.area, Math.floor(x), Math.floor(y));
  const near = (r0: number, turn: number) => {
    for (let r = r0, i = 0; i < 200; i++, r += 0.1) {
      const at = { x: Math.floor(THICKET.x + Math.cos(turn + i * 2.4) * r) + 0.5, y: Math.floor(THICKET.y + Math.sin(turn + i * 2.4) * r) + 0.5 };
      if (free(at.x, at.y)) return at;
    }
    return THICKET;
  };
  const start = near(0, 0);
  Object.assign(p, { ...start, prevX: start.x, prevY: start.y, weapon: 'stoneAxe', pack: [{ item: 'stoneAxe', n: 1 }, { item: 'berries', n: 6 }, { item: 'torch', n: 2 }], quick: 'berries' });
  const herd = (['deer', 'deer', 'deer', 'hare', 'hare', 'boar', 'hare', 'deer'] as const).map((kind, i) => spawnAnimal(sim, kind, near(6 + (i % 3), i).x, near(6 + (i % 3), i).y));
  sim.base.refresh();
  return {
    sim,
    around: { ...THICKET, r: 7 },
    hold(s) {
      unhurt(s);
      const { tick } = s.state;
      const an = herd[Math.floor(tick / 30) % herd.length]!;
      if (tick % 30 === 0 && Math.hypot(an.x - s.state.player.x, an.y - s.state.player.y) > 14) Object.assign(an, near(8, tick), { mode: 'feed', way: null });
      an.hp = Math.max(an.hp, 20);
    },
  };
}

/** Seconds at which the second and the third part of the fight begin. */
const PARTS = [20, 40];
/** Seconds from one relay that is started again in the dark to the next. */
const RELIT = 7;
/** The whole fight in the last room, one part after the other: tied to the root, loose, and in the dark with the relays failing. */
function warden(): Trial {
  const sim = newGame({ seed: 1, area: 'island', difficulty: 'easy' });
  const room = sim.areaOf('choir').cave!.later.warden!;
  putDown(sim, 'choir', { x: room.x + 0.6, y: room.y + 3.2 }, -Math.PI / 2);
  Object.assign(sim.state, { kept: [], animals: [], finale: { ...sim.state.finale, stage: 1, met: ['vale', 'warden'] } });
  sim.state.caves.choir!.rooms = 1023;
  const p = sim.state.player;
  p.pack = [{ item: 'spear', n: 1 }, { item: 'paddedVest', n: 1 }, { item: 'lantern', n: 1 }, { item: 'bandage', n: 2 }];
  p.weapon = 'spear';
  sim.step(idleInput());
  return {
    sim,
    around: { x: room.x, y: room.y + 1, r: 4.5 },
    hold(s, seconds) {
      unhurt(s);
      const k = wardenOf(s);
      if (!k) return;
      const { finale } = s.state;
      if (finale.stage < 3 && seconds >= PARTS[finale.stage - 1]!) {
        k.hp = 1;
        hurtWarden(s, k, 1, 1, 0);
      }
      // He is never beaten.
      k.hp = KEPT.warden.hp * WARDEN.from[(finale.stage - 1) as 0 | 1 | 2];
      // In the dark they start one relay after the other, as whoever wants to win has to.
      if (finale.stage === 3 && s.state.tick % (RELIT * TICK_RATE) === 0) startRelay(s, (s.state.tick / (RELIT * TICK_RATE)) % finale.relays.length);
    },
  };
}
