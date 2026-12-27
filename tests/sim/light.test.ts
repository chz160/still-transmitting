import { expect, it } from 'vitest';
import type { ItemId } from '../../src/data/items.ts';
import { LIGHTS, type LightKind } from '../../src/data/light.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState } from '../../src/sim/save.ts';
import { inSight, isLit, lightsAround, sightRadius } from '../../src/sim/systems/light.ts';
import { darkness, dayNumber, dayTime, isNight, phase, skipTime, untilDawn, type Phase } from '../../src/sim/systems/time.ts';
import { Sim } from '../../src/sim/sim.ts';
import { run } from '../helpers/inputs.ts';

const game = () => newGame({ seed: 1, peaceful: true });

/** A game some seconds into the first day. */
function at(seconds: number): Sim {
  const sim = game();
  skipTime(sim, seconds - dayTime(sim));
  return sim;
}
const NIGHT = 400;

it('runs the day of GAME_DESIGN section 2', () => {
  const sim = game();
  expect(dayTime(sim)).toBe(40);
  expect([phase(sim), dayNumber(sim)]).toEqual(['day', 1]);
  const spent: Record<Phase, number> = { dawn: 0, day: 0, dusk: 0, night: 0 };
  const order: Phase[] = [];
  skipTime(sim, untilDawn(sim));
  expect([dayTime(sim), dayNumber(sim)]).toEqual([0, 2]);
  while (dayNumber(sim) === 2) {
    const now = phase(sim);
    spent[now]++;
    if (order.at(-1) !== now) order.push(now);
    expect(isNight(sim)).toBe(now === 'night');
    sim.state.tick++;
  }
  expect(order).toEqual(['dawn', 'day', 'dusk', 'night']);
  expect(Object.values(spent).map((n) => n / 30)).toEqual([30, 255, 45, 150]);
  expect(phase(sim)).toBe('dawn');
});

it('only moves on when the sim does, and carries on from a save', () => {
  const sim = game();
  run(sim, 100);
  expect(dayTime(sim)).toBe(140);
  const loaded = new Sim(cloneState(sim.state));
  expect([dayTime(loaded), dayNumber(loaded)]).toEqual([140, 1]);
});

it('gets dark and light again without jumps', () => {
  const sim = at(30);
  expect(darkness(sim)).toBe(0);
  let last = 0;
  for (let i = 0; i < 480 * 30; i++) {
    sim.state.tick++;
    const now = darkness(sim);
    expect(Math.abs(now - last)).toBeLessThan(0.002);
    expect(now).toBe(isNight(sim) ? 1 : phase(sim) === 'day' ? 0 : now);
    last = now;
  }
});

it('sleeping to dawn lets plants grow back', () => {
  const sim = at(300);
  const node = sim.area.nodes.find((n) => n.kind === 'pine')!;
  sim.nodeChange('test', node.tile).back = sim.state.tick + 170 * 30;
  skipTime(sim, untilDawn(sim));
  run(sim, 1);
  expect(sim.nodeOn(sim.area, node.tile)).toBe(node);
});

it('shows as much by day and night as GAME_DESIGN section 6 says', () => {
  expect(sightRadius(at(200))).toBe(26);
  const sim = at(NIGHT);
  const p = sim.state.player;
  expect(sightRadius(sim)).toBe(4);
  p.pack.push({ item: 'torch', n: 1 });
  // In the bag it gives no light.
  expect(sightRadius(sim)).toBe(4);
  p.weapon = 'torch';
  expect(sightRadius(sim)).toBe(7);
  p.pack.push({ item: 'lantern', n: 1 });
  expect(sightRadius(sim)).toBe(8.5);
  expect(LIGHTS.campfire.radius).toBe(8);
  expect(LIGHTS.standingTorch.radius).toBe(6);
});

it('knows whether a point is lit', () => {
  const sim = at(NIGHT);
  const { x, y } = sim.state.player;
  // Eyes used to the dark see a little, but light nothing.
  expect([isLit(sim, x + 3.9, y), inSight(sim, x + 3.9, y), inSight(sim, x + 4.1, y)]).toEqual([false, true, false]);
  for (const [kind, radius] of [['campfire', 8], ['standingTorch', 6]] as [LightKind, number][]) {
    // Far from the player: what stands by a distant fire is lit too.
    sim.lamps = [{ kind, area: 'test', x: x - 30, y }];
    for (const [d, lit] of [[radius - 0.1, true], [radius + 0.1, false]] as const) {
      expect(isLit(sim, x - 30, y + d), `${kind} at ${d}`).toBe(lit);
      expect(inSight(sim, x - 30, y + d), `${kind} at ${d}`).toBe(lit);
    }
    sim.lamps[0]!.area = 'tidewell';
    expect(isLit(sim, x - 30, y)).toBe(false);
  }
  sim.lamps = [];
  sim.state.player.pack.push({ item: 'torch', n: 1 });
  sim.state.player.weapon = 'torch';
  expect([isLit(sim, x, y + 6.9), isLit(sim, x, y + 7.1)]).toEqual([true, false]);
  expect(isLit(at(200), x, y + 20)).toBe(true);
});

it('lists the lights around the player: their own first, then the nearest', () => {
  const sim = at(NIGHT);
  const p = sim.state.player;
  const lamp = (kind: LightKind, dx: number) => ({ kind, area: p.area, x: p.x + dx, y: p.y });
  sim.lamps = [lamp('campfire', 20), lamp('standingTorch', -3), lamp('campfire', 9), lamp('campfire', 30), { ...lamp('campfire', 1), area: 'tidewell' }];
  expect(lightsAround(sim).map((l) => l.x - p.x)).toEqual([-3, 9, 20]);
  p.pack.push({ item: 'torch', n: 1 });
  p.weapon = 'torch';
  const kinds = lightsAround(sim).map((l) => l.kind);
  expect(kinds).toEqual(['torch', 'standingTorch', 'campfire', 'campfire']);
  // Asking changes nothing.
  expect(sim.lamps).toHaveLength(5);
});

it.each([1, 8, 9, 20])('counts every one of %i lamps, and offers them all to the renderer', (n) => {
  const sim = at(NIGHT);
  const p = sim.state.player;
  // Far enough apart that none stands in the light of another.
  const turn = (i: number) => (i / n) * Math.PI * 2;
  sim.lamps = Array.from({ length: n }, (_, i) => ({ kind: 'standingTorch' as const, area: p.area, x: p.x + Math.cos(turn(i)) * 21, y: p.y + Math.sin(turn(i)) * 21 }));
  expect(lightsAround(sim)).toHaveLength(n);
  for (const l of sim.lamps) expect([isLit(sim, l.x, l.y), inSight(sim, l.x, l.y)]).toEqual([true, true]);
  expect(isLit(sim, p.x, p.y)).toBe(false);
});

it('burns a torch down in the hand only, then lights the next, then takes up the best weapon', () => {
  const sim = at(NIGHT - 60);
  const p = sim.state.player;
  p.pack.push({ item: 'torch', n: 1 }, { item: 'torch', n: 1, wear: 5 }, { item: 'club', n: 1 });
  const next: (string | null)[] = [];
  run(sim, 10);
  expect(p.pack.map((s) => s.wear)).toEqual([undefined, 5, undefined]);
  p.weapon = 'torch';
  let out = 0;
  const burn = (seconds: number) => {
    for (let i = 0; i < seconds * 30; i++) {
      run(sim, 1 / 30);
      for (const e of sim.events) if (e.type === 'burnedOut') next.push(e.next);
      out = next.length;
    }
  };
  burn(4.9);
  // The one already started goes first.
  expect([out, p.pack.length]).toEqual([0, 3]);
  burn(0.2);
  expect([out, p.pack.length, p.weapon]).toEqual([1, 2, 'torch']);
  burn(179);
  expect([out, p.weapon]).toEqual([1, 'torch']);
  burn(1);
  expect([out, p.weapon, p.pack.map((s) => s.item)]).toEqual([2, 'club', ['club']]);
  expect(next).toEqual(['torch', 'club']);
});

it.each<[string, ItemId[], ItemId | null]>([
  ['the hardest blow of several', ['club', 'stonePick', 'stoneAxe', 'spear'], 'spear'],
  ['key gear when that is best', ['machete', 'spear', 'steelPick'], 'machete'],
  ['no bow, which needs arrows and both hands', ['bow', 'arrow', 'club'], 'club'],
  ['nothing that is no weapon', ['bow', 'lantern', 'filterMask', 'wood'], null],
])('after the last torch the hand takes up %s', (_name, pack, weapon) => {
  const sim = at(NIGHT);
  const p = sim.state.player;
  p.weapon = 'torch';
  p.pack.push(...pack.map((item) => ({ item, n: 1 })), { item: 'torch', n: 1, wear: 0.01 });
  run(sim, 1 / 30);
  expect(sim.events).toContainEqual({ type: 'burnedOut', item: 'torch', next: weapon });
  expect(p.weapon).toBe(weapon);
});
