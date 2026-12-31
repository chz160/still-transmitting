import { describe, expect, it } from 'vitest';
import { wrongWith } from '../../src/bot/check.ts';
import { gearWrong } from '../../src/bot/keygear.ts';
import { SPORES } from '../../src/data/hazards.ts';
import { ITEMS, type ItemId } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import { NODES } from '../../src/data/nodes.ts';
import { ENDED } from '../../src/data/journal.ts';
import { BARRIERS } from '../../src/data/places.ts';
import { GOALS } from '../../src/data/story.ts';
import { DODGE, PLAYER } from '../../src/data/tuning.ts';
import { blockedTile, obstacleDepth } from '../../src/sim/move.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { openSave, seal } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { isFinal } from '../../src/sim/systems/capture.ts';
import { intoSpores, pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { hurtPlayer } from '../../src/sim/systems/player.ts';
import { goThrough } from '../../src/sim/systems/ways.ts';
import type { AreaId, Input, SimEvent } from '../../src/sim/types.ts';
import { getArea, mouthOf } from '../../src/sim/world/world.ts';
import { raise, standAt } from '../helpers/build.ts';
import { until } from '../helpers/inputs.ts';

/** What spores do to somebody without the mask: GAME_DESIGN section 10. That nobody gets past them is in `barriers.test.ts`. */

type Drive = Partial<Input>;
/** From where one comes to spores: a place in front of them, and which way they are. */
interface Side { name: string; area: AreaId; x: number; y: number; into: 1 | -1 }
const MOUTH = mouthOf('choir');
const GAP = getArea('sump').nodes.find((n) => n.kind === 'spores')!;
const SIDES: Side[] = [
  { name: 'the mouth of the Choir', area: 'island', x: MOUTH.x, y: MOUTH.y + 1.3, into: -1 },
  { name: 'the gap in the Sump, from the south', area: 'sump', x: GAP.x, y: GAP.y + 1.3, into: -1 },
  { name: 'the gap in the Sump, from the north', area: 'sump', x: GAP.x, y: GAP.y - 1.3, into: 1 },
];
const [CHOIR, SOUTH] = SIDES as [Side, Side, Side];
const NEEDS = { hunger: 100, thirst: 100, warmth: 100 };

function before(s: Side, ...pack: ItemId[]): Sim {
  const sim = newGame({ seed: 1, area: 'island', peaceful: true });
  sim.state.animals = [];
  sim.state.gone = [];
  Object.assign(sim.state.player, { pack: pack.map((item) => ({ item, n: 1 })), weapon: null });
  if (s.area !== 'island') {
    sim.state.player.area = s.area;
    sim.state.caves.sump = { rooms: 1023, laid: [] };
    sim.paths.prepare(sim.area);
  }
  standAt(sim, s.x, s.y, (s.into * Math.PI) / 2);
  return sim;
}

/** Plays on and collects what happens. They are kept fed, dry and rested, so that nothing else takes or gives health. */
function play(sim: Sim, seconds: number, drive: Drive | ((i: number) => Drive) = {}, tended = true): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    if (tended) Object.assign(sim.state.player, { needs: { ...NEEDS, hunger: 49 }, stamina: 100 });
    sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [], ...(typeof drive === 'function' ? drive(i) : drive) });
    all.push(...sim.events);
  }
  return all;
}
/** What they stand in that nobody can stand in, or null. */
const stuckIn = (sim: Sim): string | null => {
  const { x, y } = sim.state.player;
  return blockedTile(sim, sim.area, Math.floor(x), Math.floor(y), 'player') || obstacleDepth(sim, sim.area, x, y, PLAYER.radius, 'player') > 0.05 ? `stuck at ${x}, ${y}` : null;
};
const coughs = (all: SimEvent[]) => all.filter((e) => e.type === 'cough');
/** How far they are on their own side of the front of the mouth, or the middle of the gap. */
const off = (sim: Sim, s: Side) => (sim.state.player.y - (s.area === 'island' ? MOUTH.y : GAP.y)) * -s.into;
const go = (s: Side, tilt = 1): Drive => ({ move: { x: 0, y: s.into * tilt } });
/** They try again, on foot, after letting go. */
const tryAgain = (sim: Sim, s: Side) => {
  play(sim, 0.1);
  standAt(sim, s.x, s.y, 0);
  return coughs(play(sim, 2, go(s)));
};
const reload = (sim: Sim): Sim => {
  const open = openSave(JSON.parse(JSON.stringify(seal(sim.state, 1, 'a', 'b'))), 'b');
  if (!('state' in open)) throw new Error(open.problem);
  return new Sim(open.state);
};

describe.each(SIDES)('$name, without the mask', (s) => {
  const WAYS: [string, Drive | ((i: number) => Drive)][] = [
    ['at a run', go(s)], ['at a walk', go(s, 0.8)], ['softly', go(s, 0.4)], ['at a slant', { move: { x: 0.2, y: s.into * 0.6 } }],
    ['with a dodge', (i) => ({ ...go(s), dodge: i === 2 })], ['with a dodge and nothing else', (i) => (i === 2 ? { ...go(s), dodge: true } : {})],
    ['with the button', { action: true }], ['with the stick and the button', { ...go(s), action: true }],
  ];

  it.each(WAYS)('hurts whoever goes in %s, once, however long that is held, and sends them back out', (_, drive) => {
    const sim = before(s);
    const from = off(sim, s);
    const all = play(sim, 60, drive);
    expect(coughs(all)).toMatchObject([{ damage: SPORES.damage, dx: 0, dy: -s.into }]);
    expect(sim.state.player.hp).toBe(100 - SPORES.damage);
    // It says nothing about what it takes, and nobody has struck them.
    expect(all.filter((e) => ['refused', 'playerHurt', 'entered', 'masked', 'holdsBreath'].includes(e.type))).toEqual([]);
    expect(stuckIn(sim)).toBeNull();
    // As far out as they were, or farther, and out of the reach of the button.
    expect(off(sim, s)).toBeGreaterThan(from);
    expect(pickTarget(sim)).toBeNull();
  });

  it('drives them back over open ground and never beyond a cliff or into rock, wherever they came in', () => {
    const wide = s.area === 'island' ? SPORES.mouth : 0.17;
    for (let i = 0; i <= 12; i++) {
      const sim = before(s);
      standAt(sim, s.x + (i / 6 - 1) * wide, s.y, 0);
      const height = () => sim.area.height[Math.floor(sim.state.player.y) * sim.area.w + Math.floor(sim.state.player.x)]!;
      let last = height();
      let far = 0;
      for (let k = 0; k < 60; k++) {
        const [e] = coughs(play(sim, 1 / 30, go(s)));
        if (e) far = off(sim, s);
        expect(stuckIn(sim)).toBeNull();
        expect(Math.abs(height() - last)).toBeLessThanOrEqual(1);
        last = height();
      }
      expect(far, `at ${i}`).toBeGreaterThan(0);
      expect(off(sim, s) - far).toBeGreaterThan(1.2);
      expect(off(sim, s) - far).toBeLessThan(SPORES.back + 0.1);
    }
  });

  it('tickles in the throat first, and only now and then', () => {
    const sim = before(s);
    standAt(sim, s.x, s.y - s.into * (s.area === 'island' ? 0.6 : 1), 0);
    const all = play(sim, 3, go(s));
    const at = (type: string) => all.findIndex((e) => e.type === type);
    expect(at('tickle')).toBeGreaterThanOrEqual(0);
    expect(at('tickle')).toBeLessThan(at('cough'));
    expect(all.filter((e) => e.type === 'tickle')).toHaveLength(1);
    expect(play(sim, 60).filter((e) => e.type === 'tickle')).toEqual([]);
  });

  it('makes them cough again when they try again, but takes no health for a moment', () => {
    const sim = before(s);
    expect(coughs(play(sim, 1, go(s)))).toHaveLength(1);
    // Let go and pushed forward again while it still goes on. They are slow, and not in again before it is over.
    expect(coughs(play(sim, 0.1))).toEqual([]);
    expect(coughs(play(sim, 1.2, go(s))).map((e) => e.damage)).toEqual([0]);
    expect(sim.state.player.hp).toBe(100 - SPORES.damage);
    play(sim, SPORES.again);
    expect(tryAgain(sim, s).map((e) => e.damage)).toEqual([SPORES.damage]);
  });

  it('is the end of whoever tries again and again, after as many tries as it takes and not one for nothing', () => {
    for (const hp of [100, 50, SPORES.damage + 1, SPORES.damage, 3]) {
      const sim = before(s);
      const p = sim.state.player;
      // Been taken before, or they would wake up in the cell.
      Object.assign(p, { hp, captured: true });
      const tries = Math.ceil(hp / SPORES.damage);
      for (let i = 1; i <= tries; i++) {
        expect(p.defeated, `${hp} health, before try ${i}`).toBe(false);
        play(sim, SPORES.again);
        // So that nothing heals in between.
        p.hp = hp - (i - 1) * SPORES.damage;
        expect(tryAgain(sim, s), `${hp} health, try ${i}`).toHaveLength(1);
      }
      expect(p).toMatchObject({ defeated: true, hp: 0, cause: 'spores' });
      expect(sim.cough).toBeNull();
      expect(off(sim, s)).toBeGreaterThan(0);
      expect(stuckIn(sim)).toBeNull();
    }
  });

  it.each(WAYS)('does not kill whoever holds on %s, however little health is left after the first time', (_, drive) => {
    const sim = before(s);
    sim.state.player.hp = SPORES.damage + 1;
    const all: SimEvent[] = [];
    for (let i = 0; i < 90 * 30; i++) {
      // Nothing heals them meanwhile.
      if (sim.state.player.hp < SPORES.damage) sim.state.player.hp = 1;
      all.push(...play(sim, 1 / 30, typeof drive === 'function' ? drive(i) : drive));
    }
    expect(coughs(all)).toHaveLength(1);
    expect(sim.state.player).toMatchObject({ hp: 1, defeated: false });
  });

  it('is no less for somebody who starves, and it is spores that they die of', () => {
    const sim = before(s);
    const p = sim.state.player;
    p.needs.hunger = 0;
    play(sim, 2, {}, false);
    const [e] = coughs(play(sim, 2, go(s), false));
    expect(e).toMatchObject({ damage: SPORES.damage });
    Object.assign(p, { hp: 1, captured: true });
    play(sim, SPORES.again - 1, {}, false);
    p.hp = 1;
    standAt(sim, s.x, s.y, 0);
    const all = play(sim, 2, go(s), false);
    expect(all.filter((o) => o.type === 'defeat')).toHaveLength(1);
    expect(p).toMatchObject({ defeated: true, cause: 'spores', hp: 0 });
  });

  it('takes the first one alive and is the death of the second, and nothing that it takes to finish is lost by either', () => {
    // Everything but the mask, which lies where it always did, with all the ways to it open.
    const sim = before(s, 'machete', 'steelPick', 'lantern', 'spear');
    const p = sim.state.player;
    sim.state.nodes.island = Object.fromEntries(sim.areaOf('island').places.filter((o) => o.shut !== undefined).map((o) => [o.shut!, { cleared: o.id }]));
    p.hp = 1;
    // Whoever is on the far side has come there with it. They have put it down a few steps off.
    if (s.into === 1) sim.state.drops.push({ id: 902, area: 'sump', x: GAP.x, y: GAP.y - 4, item: 'filterMask', n: 1, delay: 0 });
    expect(gearWrong(sim, { given: true })).toBeNull();
    const taken = play(sim, 10, go(s));
    expect(coughs(taken)).toHaveLength(1);
    expect(taken.find((e) => e.type === 'captured')).toMatchObject({ cause: 'spores' });
    expect(p).toMatchObject({ area: 'tidewell', captured: true, defeated: false, pack: [] });
    expect(sim.state.packs).toHaveLength(1);
    expect(sim.state.packs[0]!.pack.map((o) => o.item)).toEqual(['machete', 'steelPick', 'lantern', 'spear']);
    expect(gearWrong(sim, { given: true })).toBeNull();

    // Once more, with the bag.
    Object.assign(p, { area: s.area, held: false, hp: 1, pack: sim.state.packs[0]!.pack, lost: null });
    sim.state.packs = [];
    sim.paths.prepare(sim.area);
    standAt(sim, s.x, s.y, 0);
    play(sim, 0.1);
    play(sim, 2, go(s));
    expect(isFinal(sim)).toBe(true);
    expect(p.cause).toBe('spores');
    expect(ENDED[p.cause!]).toBe('Died of the spores');
    expect(gearWrong(sim, { given: true })).toBeNull();
    // Whoever comes next can get to the bag with bare hands, or the things in it are back where they came from.
    play(sim, 0.1, { commands: [{ type: 'next' }] });
    expect(sim.state.player).toMatchObject({ defeated: false, captured: false, nth: 2 });
    expect(gearWrong(sim, { given: true, landed: true })).toBeNull();
    expect(wrongWith(sim, true)).toBeNull();
  });

  it('drives them back also with one of the Kept behind them, and leaves neither in the other nor in rock', () => {
    for (const type of ['hollow', 'watcher', 'breaker'] as const) {
      const sim = before(s);
      const k = spawnKept(sim, type, s.x, s.y - s.into * 1.1);
      Object.assign(k, { area: s.area, mode: 'recover', t: 0, until: 9 });
      const all = play(sim, 1.5, go(s));
      expect(coughs(all), type).toHaveLength(1);
      expect(stuckIn(sim), type).toBeNull();
      expect(off(sim, s), type).toBeGreaterThan(0);
      expect(wrongWith(sim), type).toBeNull();
      expect(Math.hypot(k.x - sim.state.player.x, k.y - sim.state.player.y), type).toBeGreaterThan(0.4);
    }
  });

  it('is not tried anew by a stick that was held through a blow', () => {
    const sim = before(s);
    until(sim, 3, () => sim.cough !== null, () => go(s) as Input);
    const all: SimEvent[] = [];
    for (let i = 0; i < 6; i++) {
      all.push(...play(sim, 2, go(s)));
      hurtPlayer(sim, 2, 0, s.into);
    }
    expect(coughs(all)).toEqual([]);
    play(sim, 0.1);
    expect(coughs(play(sim, 2, go(s)))).toHaveLength(1);
  });

  it('is not tried by a thumb that was down before they came within reach', () => {
    const sim = before(s);
    // The ledge in front of the Choir is too shallow to be out of reach on it, except to the side.
    if (s.area === 'island') standAt(sim, s.x + 1.9, s.y, 0);
    else standAt(sim, s.x, s.y - s.into * 1.7, 0);
    const held: Drive = { action: true };
    const all = play(sim, 0.2, held);
    expect(intoSpores(pickTarget(sim))).toBe(false);
    // To a place right in front of it, where the button reaches it and the body does not touch it.
    const way = () => ({ x: s.x - sim.state.player.x, y: s.y + s.into * 0.05 - sim.state.player.y });
    const near = () => Math.hypot(way().x, way().y) < 0.05;
    for (let i = 0; i < 6 * 30 && !near(); i++) {
      const { x, y } = way();
      const slow = 0.5 / Math.hypot(x, y);
      all.push(...play(sim, 1 / 30, { ...held, move: { x: x * slow, y: y * slow } }));
    }
    all.push(...play(sim, 20, held));
    expect(coughs(all)).toEqual([]);
    expect(sim.state.player.hp).toBe(100);
    // They have been within reach of it all the time: it takes no more than to lift the thumb and press.
    expect(intoSpores(pickTarget(sim))).toBe(true);
    play(sim, 0.1);
    expect(coughs(play(sim, 0.5, held))).toMatchObject([{ damage: SPORES.damage }]);
  });

  it('is not tried anew by a button that was held through blows, which bring them back within reach', () => {
    const sim = before(s);
    const held: Drive = { action: true };
    const all: SimEvent[] = [];
    let within = 0;
    for (let i = 0; i < 15; i++) {
      all.push(...play(sim, 2, held));
      expect(hurtPlayer(sim, 2, 0, s.into)).toBe(true);
      if (intoSpores(pickTarget(sim))) within++;
    }
    expect(coughs(all)).toMatchObject([{ damage: SPORES.damage }]);
    expect(within).toBeGreaterThan(5);
    expect(sim.state.player.hp).toBe(100 - SPORES.damage - 15 * 2);
    play(sim, 0.1);
    expect(coughs(play(sim, 0.5, held))).toHaveLength(1);
  });

  it('lets them go on at once if the mask comes into the bag while the stick is still held', () => {
    const sim = before(s);
    until(sim, 3, () => sim.cough !== null, () => go(s) as Input);
    sim.state.player.pack.push({ item: 'filterMask', n: 1 });
    const all = play(sim, 3, go(s));
    expect(coughs(all)).toEqual([]);
    // At the Choir the ground of the mouth stops everybody: one goes in with the button.
    expect(off(sim, s)).toBeLessThan(s.area === 'island' ? PLAYER.radius + 0.2 : -1);
  });

  it('lets them come right up to it and stand there', () => {
    const sim = before(s);
    const all: SimEvent[] = [];
    until(sim, 2, () => (all.push(...sim.events), off(sim, s) < (s.area === 'island' ? PLAYER.radius : NODES.spores.radius + PLAYER.radius) + 0.12), () => ({ move: { x: 0, y: s.into * 0.7 } }));
    all.push(...play(sim, 20));
    expect(coughs(all)).toEqual([]);
    expect(sim.state.player.hp).toBe(100);
  });

  it('leaves them on their side after a reload in the middle, and does not hurt them by itself', () => {
    let sim = before(s);
    for (const after of [0.02, 0.1, 0.4, 0.9]) {
      standAt(sim, s.x, s.y, 0);
      until(sim, 3, () => sim.cough !== null, () => go(s) as Input);
      play(sim, after, go(s));
      sim = reload(sim);
      expect(stuckIn(sim)).toBeNull();
      expect(off(sim, s)).toBeGreaterThan(0);
      const { hp } = sim.state.player;
      expect(coughs(play(sim, 5))).toEqual([]);
      expect(sim.state.player.hp).toBeGreaterThanOrEqual(hp);
      play(sim, 1);
    }
  });

  it('is the same for whoever is cold, slow, spent, or out at night in the rain or in fog', () => {
    for (const [name, change] of Object.entries({
      cold: (sim: Sim): unknown => (sim.state.player.needs.warmth = 5), hungry: (sim: Sim): unknown => (sim.state.player.needs.hunger = 5), spent: (sim: Sim): unknown => (sim.state.player.stamina = 0),
      rain: (sim: Sim) => Object.assign(sim.state.weather, { now: 'rain' }), fog: (sim: Sim) => Object.assign(sim.state.weather, { now: 'fog' }), night: (sim: Sim): unknown => (sim.state.tick = 360 * 30),
      raid: (sim: Sim): unknown => (sim.state.tick = TIME.day * 30 * 6 + 380 * 30),
    })) {
      const sim = before(s);
      change(sim);
      const all = coughs(play(sim, 6, go(s), false));
      expect(all, name).toMatchObject([{ damage: SPORES.damage }]);
      expect(off(sim, s), name).toBeGreaterThan(1.7);
      expect(stuckIn(sim), name).toBeNull();
    }
  });

});

describe('somebody who coughs', () => {
  it('stops short at a wall behind them, and is not hurt again and again for want of room', () => {
    // Nothing can be built so near to a mouth. If it stands there all the same, nobody may end up in it.
    let sim = before(CHOIR);
    standAt(sim, 20, 20);
    const walls = [-3, -2, -1, 0, 1, 2].map((dx) => ({ ...raise(sim, 'wall', Math.floor(MOUTH.x) + dx, MOUTH.y + 8), y: MOUTH.y + 1 }));
    sim.state.structures = walls.map((o, i) => ({ ...o, id: 800 + i }));
    sim = reload(sim);
    standAt(sim, MOUTH.x, MOUTH.y + 0.5, 0);
    expect(coughs(play(sim, 1, go(CHOIR)))).toHaveLength(1);
    expect(stuckIn(sim)).toBeNull();
    expect(off(sim, CHOIR)).toBeLessThan(1);
    expect(coughs(play(sim, 20))).toEqual([]);
    expect(coughs(play(sim, 20, go(CHOIR))).length).toBeLessThanOrEqual(1);
    expect(coughs(play(sim, 20, { ...go(CHOIR), action: true })).length).toBeLessThanOrEqual(1);
  });

  it('is not safe from the Kept, and not held fast: a blow lands and frees them, and so does a dodge', () => {
    const sim = before(SOUTH);
    until(sim, 3, () => sim.cough !== null, () => go(SOUTH) as Input);
    expect(hurtPlayer(sim, 9, 0, 1)).toBe(true);
    expect(sim.state.player.hp).toBe(100 - SPORES.damage - 9);
    expect(sim.cough).toBeNull();
    // Right after a blow the spores drive back, but take nothing on top of it.
    standAt(sim, SOUTH.x, SOUTH.y, 0);
    expect(coughs(play(sim, 1, go(SOUTH))).map((e) => e.damage)).toEqual([0]);
    const y = sim.state.player.y;
    play(sim, DODGE.time, (i) => ({ dodge: i === 0, move: { x: 0, y: 1 } }));
    expect(sim.cough).toBeNull();
    expect(sim.state.player.y - y).toBeGreaterThan(2);
  });

  it('can strike back at once when it is over, also with the stick still held into the spores', () => {
    const sim = before(SOUTH, 'spear');
    sim.state.player.weapon = 'spear';
    play(sim, 3, go(SOUTH));
    expect(sim.cough).not.toBeNull();
    const { x, y } = sim.state.player;
    const k = spawnKept(sim, 'watcher', x, y + 1.3);
    Object.assign(k, { area: 'sump', mode: 'recover', t: 0, until: 9 });
    const all = play(sim, 1, (i) => ({ ...go(SOUTH), action: i > 2 }));
    expect(all.some((e) => e.type === 'swing')).toBe(true);
  });

  it('is heard by the blind, like somebody who walks', () => {
    const sim = before(SOUTH);
    until(sim, 3, () => sim.cough !== null, () => go(SOUTH) as Input);
    expect(sim.state.noises.some((n) => n.kind === 'cough')).toBe(true);
  });

  it('drops the meal but not the wish for it', () => {
    const sim = before(CHOIR, 'bandage');
    sim.state.player.hp = 40;
    until(sim, 3, () => sim.cough !== null, () => go(CHOIR) as Input);
    const all = play(sim, 6, (i) => ({ quick: i === 3 }));
    expect(all.filter((e) => e.type === 'used')).toHaveLength(1);
  });
});

describe('whoever has left something in the Choir', () => {
  const left: [string, (sim: Sim) => void][] = [
    ['their pack', (sim) => {
      sim.state.packs.push({ id: 900, area: 'choir', ...getArea('choir').spawn, pack: [{ item: 'filterMask', n: 1 }], weapon: null, quick: null });
      sim.state.player.lost = { pack: 900, carried: [{ item: 'filterMask', n: 1 }] };
    }],
    ['the mask itself', (sim) => void sim.state.drops.push({ id: 901, area: 'choir', ...getArea('choir').spawn, item: 'filterMask', n: 1, delay: 0 })],
  ];
  it.each(left)('%s: holds their breath, is told so once, and goes in unhurt', (_, leave) => {
    const sim = before(CHOIR);
    leave(sim);
    const all = play(sim, 10, go(CHOIR));
    expect(all.filter((e) => e.type === 'holdsBreath')).toHaveLength(1);
    expect(all.filter((e) => ['cough', 'tickle', 'refused'].includes(e.type))).toEqual([]);
    expect(sim.holdsBreath).toBe(true);
    expect(pickTarget(sim)).toMatchObject({ verb: 'enter' });
    expect(pickTarget(sim)!.obstacle).toBeUndefined();
    play(sim, 0.5, { action: true });
    expect(sim.state.player).toMatchObject({ area: 'choir', hp: 100 });
    expect(sim.holdsBreath).toBe(false);
    // Out again with nothing left in there, they are in front of the same air as everybody else, but not in it.
    sim.state.packs = [];
    sim.state.drops = [];
    sim.state.player.pack = [];
    goThrough(sim, 'choir');
    expect(coughs(play(sim, 3))).toEqual([]);
    expect(sim.holdsBreath).toBe(false);
    expect(coughs(play(sim, 2, go(CHOIR)))).toHaveLength(1);
  });

  it('gets no farther in the Sump for it', () => {
    const sim = before(SOUTH);
    left[0]![1](sim);
    expect(coughs(play(sim, 3, go(SOUTH)))).toHaveLength(1);
  });
});

it.each(SIDES)('with the mask: $name lets them through at once, with the mask on and without a cough', (s) => {
  const sim = before(s, 'filterMask');
  const all = play(sim, 2, { ...go(s), action: s.area === 'island' });
  expect(all.filter((e) => e.type === 'masked')).toHaveLength(1);
  expect(all.filter((e) => ['cough', 'tickle', 'holdsBreath'].includes(e.type))).toEqual([]);
  if (s.area === 'island') expect(sim.state.player.area).toBe('choir');
  else expect(off(sim, s)).toBeLessThan(-1);
});

describe('the words of a barrier', () => {
  it('hint and never name what it takes, tell growth and rubble apart, and fit on the button of a small phone', () => {
    const { growth, rubble, spores } = BARRIERS;
    expect(spores.asks).toBeNull();
    const all = [growth.asks, rubble.asks, growth.shut, rubble.shut, spores.shut];
    expect(new Set(all).size).toBe(all.length);
    // Neither the thing nor anything else that somebody could go and look for in the bag or among the recipes.
    const things = Object.values(ITEMS).map((o) => o.name).filter((n) => n !== 'Stone');
    for (const words of all) {
      for (const n of [...things, 'machete', 'pick', 'blade', 'mask', 'filter', 'steel', 'tool', 'you need', 'it takes']) expect(words.toLowerCase(), n).not.toMatch(new RegExp(`\\b${n.toLowerCase()}\\b`));
    }
    for (const words of [growth.asks, rubble.asks]) expect(words.length).toBeLessThanOrEqual(45);
    // That it can be got past.
    for (const words of [growth.asks, rubble.asks, growth.shut, rubble.shut]) expect(words).toMatch(/It wants /);
  });

  it('are not in the sentence about what to do now either: it names only what somebody has had in their hands, and not what it is for', () => {
    for (const goal of Object.values(GOALS)) expect(goal).not.toMatch(/you need the|machete|pick|mask|growth|rubble|spores/i);
  });
});
