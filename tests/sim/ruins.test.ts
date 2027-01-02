import { describe, expect, it } from 'vitest';
import { KEPT, type KeptType } from '../../src/data/enemies.ts';
import { ITEM_IDS, ITEMS, type ItemId } from '../../src/data/items.ts';
import { SITES } from '../../src/data/island.ts';
import { RUIN } from '../../src/data/ruins.ts';
import { STRUCTURES } from '../../src/data/structures.ts';
import { REMEMBERED } from '../../src/data/survivors.ts';
import { wrongWith } from '../../src/bot/check.ts';
import { gearWrong } from '../../src/bot/keygear.ts';
import { journalOf } from '../../src/sim/journal.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { cloneState, openSave, seal } from '../../src/sim/save.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { atHand, pickTarget } from '../../src/sim/systems/context.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { REQUIRED, sourceOf, whereabouts } from '../../src/sim/systems/required.ts';
import { fade } from '../../src/sim/systems/ruins.ts';
import { canPlace, gapTo, isRuin, shelterNear } from '../../src/sim/systems/structures.ts';
import type { AreaId, Fallen, GameState, SimEvent, Stack, Structure } from '../../src/sim/types.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { clear, standAt } from '../helpers/build.ts';
import { run, scriptedInputs, until } from '../helpers/inputs.ts';
import { readLine } from '../helpers/ledger.ts';
import { CAVE_IDS, flood } from '../helpers/reach.ts';
import { camp, die, next, plant, put, reload } from '../helpers/ruins.ts';

const [COAST, PINES, FEN, RIDGE] = SITES as unknown as [typeof SITES[number], typeof SITES[number], typeof SITES[number], typeof SITES[number]];
const share = (n: number, all: number) => n / all;
const boxOf = (...items: ItemId[]): Stack[] => items.map((item) => ({ item, n: ITEMS[item].required ? 1 : 3 }));
const PLAIN = ITEM_IDS.filter((id) => !ITEMS[id].required && !ITEMS[id].tool);

/** Somebody has had a camp at a site, and has died in it. Whoever comes next stands at the shore. */
function fallen(seed: number, site: { x: number; y: number } = PINES, boxes: Stack[][] = [], peaceful = true): { sim: Sim; f: Fallen; was: Structure[] } {
  const sim = newGame({ seed, area: 'island', peaceful });
  clear(sim, site.x, site.y, 9);
  put(sim, 'island', { x: site.x + 0.5, y: site.y + 2.5 });
  const was = structuredClone(camp(sim, site.x, site.y, boxes));
  die(sim);
  next(sim);
  return { sim, f: sim.state.fallen.at(-1)!, was };
}
const ruinOf = (sim: Sim, nth: number) => sim.state.structures.filter((o) => o.ruin === nth);

describe('a base whose owner has died', () => {
  it('loses 45 % of its pieces, and the rest is at 20 to 60 % of its health, over many games', () => {
    let [all, left, sum] = [0, 0, 0];
    const tenths = new Array<number>(4).fill(0);
    const seen = new Set<string>();
    const shares: number[] = [];
    for (let seed = 1; seed <= 150; seed++) {
      const { sim, f, was } = fallen(seed);
      const ruin = ruinOf(sim, 1);
      expect(f.left).toBe('ruin');
      // Nothing else has become of it: each piece is still where it was, and whatever is gone was theirs.
      expect(sim.state.structures).toEqual(ruin);
      for (const o of ruin) {
        expect(was.find((w) => w.id === o.id)).toMatchObject({ kind: o.kind, x: o.x, y: o.y, rot: o.rot });
        const health = o.hp / STRUCTURES[o.kind].hp;
        expect(health).toBeGreaterThanOrEqual(0.2);
        expect(health).toBeLessThanOrEqual(0.6);
        sum += health;
        tenths[Math.min(3, Math.floor((health - 0.2) * 10))]!++;
        seen.add(o.kind);
      }
      all += was.length;
      left += ruin.length;
      shares.push(share(ruin.length, was.length));
    }
    expect(share(all - left, all)).toBeCloseTo(0.45, 1.5);
    expect(sum / left).toBeCloseTo(0.4, 1.5);
    for (const n of tenths) expect(n / left).toBeCloseTo(0.25, 1.3);
    // Any kind can stay, and no two games are alike.
    expect(seen.size).toBeGreaterThanOrEqual(11);
    expect(new Set(shares).size).toBeGreaterThan(12);
    // Each time there is something left, and never all of it.
    expect(Math.min(...shares)).toBeGreaterThan(0.25);
    expect(Math.max(...shares)).toBeLessThan(0.85);
  });

  it('is looted: half of the stacks of a box that still stands are there, and they are as they were', () => {
    let [had, have, odd] = [0, 0, 0];
    for (let seed = 1; seed <= 120; seed++) {
      const boxes = [PLAIN.slice(0, 8), PLAIN.slice(8, 13), PLAIN.slice(2, 3)].map((b) => boxOf(...b));
      const { sim, was } = fallen(seed, PINES, boxes);
      for (const o of ruinOf(sim, 1)) {
        if (!o.box) continue;
        const before = was.find((w) => w.id === o.id)!.box!;
        had += before.length;
        have += o.box.length;
        if (before.length === 8) expect(o.box).toHaveLength(4);
        if (before.length === 1) odd += o.box.length;
        for (const s of o.box) expect(before).toContainEqual(s);
      }
      // What was in the others is gone with them.
      expect(sim.state.drops).toEqual([]);
    }
    expect(share(have, had)).toBeCloseTo(0.5, 1.5);
    // Of one stack it is there in half of the games.
    expect(odd).toBeGreaterThan(15);
    expect(odd).toBeLessThan(55);
  });

  it('is lived in by one to three of the Kept in 40 % of the games', () => {
    const n = [0, 0, 0, 0];
    for (let seed = 1; seed <= 500; seed++) {
      const sim = newGame({ seed, area: 'test', peaceful: true });
      plant(sim, 'wall', 23, 14);
      sim.base.refresh();
      die(sim);
      next(sim);
      const all = sim.state.fallen[0]!.dwellers;
      n[all.length]!++;
      for (const type of all) expect(Object.keys(KEPT)).toContain(type);
    }
    expect(n).toHaveLength(4);
    expect(share(n[1]! + n[2]! + n[3]!, 500)).toBeCloseTo(0.4, 1.2);
    expect(Math.min(...n.slice(1))).toBeGreaterThan(30);
  });

  it('does nothing any more, belongs to nobody and hides no fresh footprint', () => {
    const { sim } = fallen(3);
    const s = sim.state;
    s.structures = [];
    for (const o of camp(sim, PINES.x, PINES.y)) o.ruin = 1;
    for (const kind of ['print', 'flag'] as const) s.traces.push({ kind, area: 'island', x: PINES.x + 1, y: PINES.y + 1, facing: 0, until: 1e9 });
    sim.base.refresh();
    expect(sim.home).toBeNull();
    expect(sim.lamps).toEqual([]);
    expect(sim.stations).toEqual([]);
    put(sim, 'island', { x: PINES.x - 1.5, y: PINES.y - 0.5 });
    expect(shelterNear(sim)).toBeNull();
    expect(sim.base.blocks(sim.area, (PINES.y - 4) * sim.area.w + PINES.x + 1, 'player')).toBe(true);
    // The gate hangs open for everybody.
    expect(sim.base.blocks(sim.area, (PINES.y + 4) * sim.area.w + PINES.x, 'kept')).toBe(false);
    const was = structuredClone(s.structures);
    run(sim, 30);
    expect(s.structures).toEqual(was);
  });

  it('leaves nothing of a fire, a trap or a drying rack at work, and no trace of the Kept in it', () => {
    let kinds = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const sim = newGame({ seed, area: 'island', peaceful: true });
      clear(sim, PINES.x, PINES.y, 9);
      put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 2.5 });
      camp(sim, PINES.x, PINES.y, [boxOf('wood')]);
      plant(sim, 'storage', PINES.x + 2, PINES.y + 2, { box: [], taken: { item: 'wood', n: 3 } });
      const far = { kind: 'flag' as const, area: 'island' as const, x: PINES.x + 40, y: PINES.y, facing: 0, until: 1e9 };
      sim.state.traces = [{ ...far, x: PINES.x + 2 }, far];
      die(sim);
      next(sim);
      for (const o of ruinOf(sim, 1)) {
        expect(Object.keys(o).sort()).toEqual(['area', ...(o.kind === 'storage' ? ['box'] : []), 'done', 'hp', 'id', 'kind', 'put', 'rot', 'ruin', 'solid', 'x', 'y'].sort());
        if (['campfire', 'dryingRack', 'collector', 'snare', 'spikeTrap', 'standingTorch'].includes(o.kind)) kinds++;
      }
      expect(sim.state.traces).toEqual([far]);
    }
    expect(kinds).toBeGreaterThan(20);
  });

  it('changes in the moment of the landing and never after it, whether somebody is there or not', () => {
    const { sim } = fallen(5, PINES, [boxOf('wood', 'stone')]);
    const s = sim.state;
    const was = [cloneState(s).structures, structuredClone(s.fallen)];
    // Close by, with the ruin in the picture, and then far away.
    for (const at of [{ x: PINES.x + 0.5, y: PINES.y + 9.5 }, s.player.ashore]) {
      put(sim, 'island', at);
      for (let i = 0; i < 3; i++) {
        run(sim, 40);
        s.tick += 4000;
        s.player.hp = 100;
      }
    }
    // They may have come to it, and nothing else.
    expect([s.structures, s.fallen]).toEqual(was);
    expect(s.player.deeds.ruins).toEqual([s.fallen[0]!.name]);
  });

  it('is one ruin with all that they built, however many camps they had, and what was only marked out is gone', () => {
    const sim = newGame({ seed: 8, area: 'island', peaceful: true });
    put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 2.5 });
    const ids = [...camp(sim, PINES.x, PINES.y), ...camp(sim, FEN.x, FEN.y), plant(sim, 'standingTorch', 60, 150)].map((o) => o.id);
    const ghost = plant(sim, 'wall', PINES.x + 1, PINES.y + 1, { done: false, solid: false, put: { wood: 2 }, hp: 0 });
    sim.base.refresh();
    const { home } = sim;
    die(sim);
    next(sim);
    const f = sim.state.fallen[0]!;
    // The place of it is where they lived.
    expect(f.home).toMatchObject({ x: home!.x, y: home!.y, region: 'pinewood' });
    expect(f.home!.kinds).toContain('shelter');
    expect(sim.state.structures.every((o) => ids.includes(o.id) && o.ruin === 1)).toBe(true);
    expect(sim.state.structures.some((o) => o.x > 170)).toBe(true);
    expect(sim.state.structures.find((o) => o.id === ghost.id)).toBeUndefined();
  });

  it('is there even of a single torch post, and there is none of somebody who built nothing. Their journal lies beside them', () => {
    let posts = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const sim = newGame({ seed, area: 'island', peaceful: true });
      if (seed > 4) plant(sim, 'standingTorch', 60, 150);
      sim.base.refresh();
      put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 2.5 });
      die(sim);
      next(sim);
      const f = sim.state.fallen[0]!;
      expect(f.left).toBe(seed > 4 ? 'ruin' : null);
      posts += sim.state.structures.length;
      const at = seed > 4 ? { x: 60.5, y: 150.5 } : f;
      const off = Math.hypot(f.journal.x - at.x, f.journal.y - at.y);
      expect(off).toBeLessThan(4);
      if (seed <= 4) expect(off).toBeGreaterThanOrEqual(RUIN.apart);
      expect(f.dwellers.length === 0 || seed > 4).toBe(true);
    }
    expect(posts).toBeGreaterThan(1);
    expect(posts).toBeLessThan(8);
  });
});

describe('what somebody has done for a ruin', () => {
  /** With enough wood in the bag, in front of a ruined piece of this kind that is alone in the pines. */
  function before(kind: Structure['kind'], more: Partial<Structure> = {}): { sim: Sim; piece: Structure } {
    const { sim } = fallen(3);
    sim.state.structures = [];
    const piece = plant(sim, kind, PINES.x, PINES.y, { ruin: 1, hp: STRUCTURES[kind].hp * 0.25, ...more });
    sim.base.refresh();
    Object.assign(sim.state.fallen[0]!.journal, { x: PINES.x + 6, y: PINES.y + 6 });
    put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 1.6 });
    Object.assign(sim.state.player, { facing: -Math.PI / 2, pack: ['wood', 'stone', 'leaves', 'fibre', 'rope'].map((item) => ({ item: item as ItemId, n: 20 })) });
    return { sim, piece };
  }
  const tapping = (sim: Sim) => ({ action: sim.state.tick % 40 < 36 });

  it('makes a piece theirs as soon as it is whole, and it works again', () => {
    const { sim, piece } = before('campfire');
    expect(pickTarget(sim)).toMatchObject({ verb: 'repair' });
    const seen: SimEvent[] = [];
    until(sim, 60, () => (seen.push(...sim.events), !isRuin(piece)), tapping);
    expect(piece).toMatchObject({ hp: STRUCTURES.campfire.hp });
    expect(piece.ruin).toBeUndefined();
    expect(piece.burns).toBeGreaterThan(sim.state.tick);
    expect(seen.filter((e) => e.type === 'reclaimed')).toMatchObject([{ kind: 'campfire' }]);
    expect(sim.state.player.deeds).toMatchObject({ mended: 1, built: 0 });
    expect(sim.lamps).toHaveLength(1);
    // And now it is part of their ruin when they die, whoever built it.
    die(sim);
    next(sim);
    expect(sim.state.fallen[1]!.left).toBe('ruin');
    expect(ruinOf(sim, 1)).toEqual([]);
  });

  it('is counted however it is made whole: from the page of a box, while the game stands still, as well as with the button', () => {
    const { sim, piece } = before('storage', { box: [{ item: 'rope', n: 2 }] });
    const { tick } = sim.state;
    for (let i = 0; i < 9 && isRuin(piece); i++) applyNow(sim, [{ type: 'mend', id: piece.id }]);
    expect(piece).toMatchObject({ hp: STRUCTURES.storage.hp, box: [{ item: 'rope', n: 2 }] });
    expect(sim.state.tick).toBe(tick);
    expect(sim.state.player.deeds.mended).toBe(1);
    // Mending one's own box is no such deed.
    piece.hp = 1;
    applyNow(sim, [{ type: 'mend', id: piece.id }]);
    run(sim, 1);
    expect(sim.state.player.deeds.mended).toBe(1);
    const wall = plant(sim, 'wall', PINES.x - 5, PINES.y, { ruin: 1, hp: 20 });
    sim.base.refresh();
    put(sim, 'island', { x: PINES.x - 4.5, y: PINES.y + 1.6 });
    sim.state.player.facing = -Math.PI / 2;
    until(sim, 60, () => !isRuin(wall), tapping);
    expect(sim.state.player.deeds.mended).toBe(2);
    die(sim);
    next(sim);
    const said = journalOf(sim.state.fallen[1]!).lines.find((o) => o.id === 'mended')!.text;
    expect(readLine('mended', said)).toEqual({ pieces: 'two pieces' });
  });

  it('does not mend anything while a thumb is only held down', () => {
    const { sim, piece } = before('wall');
    const { hp } = piece;
    // Whoever has chopped something and holds on does not spend their wood on a stranger's wall.
    sim.state.player.pressed = { verb: 'chop', id: -1 };
    run(sim, 5, { action: true });
    expect(piece.hp).toBe(hp);
  });

  it('opens a box as it is, and leaves the bed and the fire alone', () => {
    const { sim } = before('storage', { box: [{ item: 'rope', n: 2 }] });
    expect(pickTarget(sim)).toMatchObject({ verb: 'store' });
    const seen: SimEvent[] = [];
    until(sim, 3, () => (seen.push(...sim.events), seen.some((e) => e.type === 'openBox')), tapping);
    expect(seen.some((e) => e.type === 'openBox')).toBe(true);
    for (const kind of ['shelter', 'campfire', 'workbench', 'collector', 'dryingRack', 'snare'] as const) expect(pickTarget(before(kind).sim), kind).toMatchObject({ verb: 'repair' });
  });

  it('stays the ruin of the first when the second one dies next to it and has not touched it', () => {
    const { sim } = fallen(4);
    const first = structuredClone(ruinOf(sim, 1));
    put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 2.5 });
    plant(sim, 'campfire', PINES.x - 1, PINES.y + 2);
    sim.base.refresh();
    die(sim);
    next(sim);
    expect(ruinOf(sim, 1)).toEqual(first);
    expect(sim.state.fallen.map((f) => f.left)).toEqual(['ruin', 'ruin']);
    const [a, b] = sim.state.fallen.map((f) => f.journal);
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThanOrEqual(RUIN.apart);
  });
});

/* Those who live there */

describe('the Kept in a ruin', () => {
  /** A ruin with these in it, and the player far from it. */
  function lived(dwellers: KeptType[], seed = 6): { sim: Sim; f: Fallen } {
    const { sim, f } = fallen(seed);
    f.dwellers = [...dwellers];
    // Nobody else comes to that shore.
    Object.assign(sim.state, { animals: [], visits: { lull: -1e6 }, quiet: 0 });
    return { sim, f };
  }
  /** Walks toward the ruin in a straight line from this far away. */
  const walk = (sim: Sim, from: number, to: number, each: (off: number) => void = () => {}) => {
    for (let d = from; d > to; d -= 0.12) {
      put(sim, 'island', { x: PINES.x + d, y: PINES.y + 0.5 });
      sim.state.player.hp = 100;
      run(sim, 1 / 30);
      each(d);
    }
  };
  const guards = (sim: Sim) => sim.state.kept.filter((k) => k.ruin !== undefined);

  it('are at their posts before anybody can see the place, and are heard from there before anybody stumbles into them', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { sim } = lived(['caller', 'watcher', 'watcher'], seed);
      const p = sim.state.player;
      put(sim, 'island', { x: PINES.x + 30, y: PINES.y + 5.5 });
      let heard = 0;
      const known = new Set<number>();
      const nearest = () => Math.min(...sim.state.kept.map((k) => Math.hypot(k.x - p.x, k.y - p.y)));
      // They run, which is the fastest way to stumble into somebody.
      until(sim, 30, () => {
        for (const e of sim.events) if (e.type === 'keptSignal') heard ||= nearest();
        for (const k of sim.state.kept) {
          expect(k.post).toBeDefined();
          // None of them appears any nearer than one that comes in the ordinary way.
          if (!known.has(k.id)) expect(Math.hypot(k.x - p.x, k.y - p.y)).toBeGreaterThan(18.5);
          known.add(k.id);
        }
        return nearest() < 14;
      }, () => ({ move: { x: -1, y: 0 } }));
      expect(nearest()).toBeLessThan(14);
      expect(guards(sim).map((k) => [k.type, k.mode])).toEqual([['caller', 'guard'], ['watcher', 'guard'], ['watcher', 'guard']]);
      expect(heard).toBeGreaterThan(14);
    }
  });

  it('are not there again once they have been killed, also after the game was closed, and those who are left still are', () => {
    let { sim } = lived(['watcher', 'watcher']);
    walk(sim, 40, 20);
    expect(guards(sim)).toHaveLength(2);
    const [k] = guards(sim);
    Object.assign(k!, { hp: 0, mode: 'down', t: 0, until: 1 });
    run(sim, 4);
    expect(sim.state.fallen[0]!.dwellers).toEqual(['watcher']);
    sim = reload(sim);
    put(sim, 'island', sim.state.player.ashore);
    run(sim, 8);
    sim.state.kept = [];
    walk(sim, 40, 20);
    expect(guards(sim)).toHaveLength(1);
    Object.assign(guards(sim)[0]!, { hp: 0, mode: 'down', t: 0, until: 1 });
    run(sim, 2);
    put(sim, 'island', sim.state.player.ashore);
    run(sim, 8);
    walk(sim, 40, 20);
    expect(guards(sim)).toEqual([]);
    expect(sim.state.fallen[0]!.dwellers).toEqual([]);
  });

  it('do not live in what somebody has made their own camp', () => {
    const { sim } = lived(['watcher']);
    camp(sim, PINES.x, PINES.y);
    walk(sim, 40, 20);
    expect(guards(sim)).toEqual([]);
  });

  it('do not count as somebody who has come for the player, so the shore is as quiet as before', () => {
    const { sim } = lived(['watcher', 'watcher']);
    walk(sim, 40, 24);
    expect(guards(sim)).toHaveLength(2);
    expect(Object.values(sim.state.groups).some((g) => g.raid || g.errand)).toBe(false);
  });
});

/* One after the other */

describe('eight survivors in a row', () => {
  const SITE_OF = [COAST, PINES, FEN, RIDGE];
  it('leave at most five ruins, and grave markers for the rest, with all that it takes to finish in one place each, whenever the game is closed', { timeout: 120_000 }, () => {
    for (let seed = 1; seed <= 4; seed++) {
      let sim = newGame({ seed, area: 'island', peaceful: true });
      // All five have been found, and lie in boxes of the first, in a bag, and in the wood.
      sim.state.caves = Object.fromEntries(CAVE_IDS.map((id) => [id, { rooms: 1, laid: getArea(id).cave!.gear.map((g) => g.item) }]));
      const checkAll = (when: string) => {
        for (const item of REQUIRED) expect(whereabouts(sim, item), `${item} ${when}`).toHaveLength(1);
      };
      const back = new Set<string>();
      for (let n = 1; n <= 8; n++) {
        const site = SITE_OF[(seed + n) % 4]!;
        // Every second camp stands in the ruin of an older one, a few steps on.
        const at = { x: site.x + (n % 2), y: site.y + (n % 3) };
        clear(sim, at.x, at.y, 9);
        put(sim, 'island', { x: at.x + 0.5, y: at.y + 2.5 });
        const { drops, structures } = sim.state;
        // Whoever comes next gathers up all of it, wherever it is, and puts it into boxes.
        sim.state.drops = drops.filter((d) => !ITEMS[d.item].required);
        for (const o of [...structures.map((k) => k.box ?? []), ...sim.state.packs.map((k) => k.pack)]) for (let i = o.length; i--; ) if (ITEMS[o[i]!.item].required) o.splice(i, 1);
        sim.state.packs = sim.state.packs.filter((k) => k.pack.length);
        sim.state.player.pack = [{ item: REQUIRED[n % 5]!, n: 1 }, { item: 'wood', n: 4 }];
        camp(sim, at.x, at.y, [REQUIRED.filter((_, i) => i !== n % 5).slice(0, 3), REQUIRED.filter((_, i) => i !== n % 5).slice(3)].map((b) => boxOf(...b, 'stone')));
        checkAll(`with ${n}`);
        sim = reload(sim);
        die(sim);
        checkAll(`${n} dead`);
        sim = reload(sim);
        const graves = sim.state.fallen.filter((f) => f.left === 'grave').map((f) => f.journal);
        next(sim);
        sim = reload(sim);
        checkAll(`after ${n}`);
        for (const item of REQUIRED) for (const w of whereabouts(sim, item)) back.add(w.in);
        const { fallen: all } = sim.state;
        expect(all).toHaveLength(n);
        expect(all.filter((f) => f.left === 'ruin')).toHaveLength(Math.min(5, n));
        // The oldest go first, and stay where they are from then on.
        expect(all.map((f) => f.left)).toEqual(all.map((f) => (f.nth <= n - 5 ? 'grave' : 'ruin')));
        expect(all.filter((f) => f.left === 'grave').map((f) => f.journal).slice(0, graves.length)).toEqual(graves);
        for (const f of all) {
          expect(ruinOf(sim, f.nth).length > 0, `${f.nth} of ${n}`).toBe(f.left === 'ruin');
          expect(f.dwellers.length <= (f.left === 'ruin' ? 3 : 0)).toBe(true);
        }
        // Everything of the dead can be got to on foot, with bare hands.
        const reach = flood(sim, sim.area, sim.state.player, new Set());
        const free = (o: { x: number; y: number }) => reach.has(Math.floor(o.y) * sim.area.w + Math.floor(o.x)) && !sim.base.blocks(sim.area, Math.floor(o.y) * sim.area.w + Math.floor(o.x), 'player');
        for (const f of all) expect([free(f), free(f.journal)], `${f.nth} of ${n}`).toEqual([true, true]);
        for (const k of sim.state.packs) expect(free(k)).toBe(true);
      }
      // In the ruin that has gone, and in boxes that fell, there was some of it.
      expect([...back].sort()).toEqual(expect.arrayContaining(['box', 'heap']));
    }
  });

  it('are forgotten one day, and their marker with them, but nothing that it takes to finish', () => {
    let sim = newGame({ seed: 1, area: 'test', peaceful: true });
    for (let n = 1; n <= REMEMBERED + 2; n++) {
      put(sim, 'test', { x: 20.5 + (n % 5), y: 16.5 });
      plant(sim, 'campfire', 18 + n, 12);
      sim.base.refresh();
      die(sim);
      next(sim);
      sim = reload(sim);
    }
    expect(sim.state.fallen.map((f) => f.nth)).toEqual(Array.from({ length: REMEMBERED }, (_, i) => i + 3));
    expect(sim.state.structures.every((o) => sim.state.fallen.some((f) => f.nth === o.ruin && f.left === 'ruin'))).toBe(true);
  });
});

describe('somebody who is forgotten while their base is still a ruin', () => {
  /** The first has a camp, and so many after them build nothing. */
  function lonely(seed: number, after: number, dwellers: KeptType[] = []): Sim {
    const { sim, f } = fallen(seed, PINES, [boxOf('machete', 'wood'), boxOf('modulator')]);
    // It has been in the Tidewell, and the sump has never been entered.
    sim.state.caves = { tidewell: { rooms: 1, laid: ['machete'] } };
    f.dwellers = dwellers;
    for (let n = 0; n < after; n++) {
      die(sim);
      next(sim);
    }
    return sim;
  }

  it('takes it along, so that no ruin stands without a journal, and none is a sixth', () => {
    let sim = lonely(1, REMEMBERED - 1, ['watcher']);
    // Until then nothing has changed: it is the only ruin.
    expect(sim.state.fallen[0]).toMatchObject({ nth: 1, left: 'ruin' });
    expect(ruinOf(sim, 1).length).toBeGreaterThan(10);
    // What the one who is alive has built or mended is not of that ruin.
    const own = plant(sim, 'campfire', FEN.x, FEN.y);
    sim.state.kept = [{ ruin: 1 }, {}].map((o, i) => ({ id: 9000 + i, area: 'island', mode: 'guard', ...o })) as never;
    sim.base.refresh();
    die(sim);
    next(sim);
    expect(sim.state.fallen.map((f) => f.nth)).toEqual(Array.from({ length: REMEMBERED }, (_, i) => i + 2));
    expect(ruinOf(sim, 1)).toEqual([]);
    expect(sim.state.kept.some((k) => k.ruin === 1)).toBe(false);
    expect(sim.state.structures.every((o) => o.id === own.id && o.ruin === REMEMBERED + 1)).toBe(true);
    expect(sim.base.blocks(sim.area, (PINES.y - 4) * sim.area.w + PINES.x + 1, 'player')).toBe(false);
    for (let n = 0; n < 7; n++) {
      put(sim, 'island', { x: COAST.x + 0.5, y: COAST.y + 3.5 });
      for (let i = 0; i < 6; i++) plant(sim, 'wall', COAST.x + i, COAST.y - n);
      sim.base.refresh();
      die(sim);
      next(sim);
      sim = reload(sim);
      const standing = [...new Set(sim.state.structures.map((o) => o.ruin))];
      expect(standing.length).toBeLessThanOrEqual(RUIN.most);
      for (const nth of standing) expect(sim.state.fallen.find((f) => f.nth === nth)).toMatchObject({ left: 'ruin' });
      expect(wrongWith(sim, true)).toBeNull();
    }
  });

  it('leaves what it takes to finish: it is back where it came from, once each', () => {
    let boxes = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const sim = lonely(seed, REMEMBERED - 1);
      const was = whereabouts(sim, 'machete');
      expect(was).toHaveLength(1);
      die(sim);
      next(sim);
      for (const item of ['machete', 'modulator'] as const) expect(whereabouts(sim, item).filter((o) => o.in === 'box'), item).toEqual([]);
      const now = whereabouts(sim, 'machete');
      expect(now).toHaveLength(1);
      if (was[0]!.in !== 'box') continue;
      boxes++;
      expect(now[0]).toMatchObject({ in: 'source', ...sourceOf(sim, 'machete') });
    }
    expect(boxes).toBeGreaterThan(2);
  });
});

describe('what it takes to finish', () => {
  it('goes back to where it came from when the oldest ruin fades, or lies loose where its box has fallen, and is never looted', () => {
    let [fell, stood] = [0, 0];
    for (let seed = 1; seed <= 40; seed++) {
      const { sim } = fallen(seed, PINES, [boxOf('machete', 'wood', 'stone', 'fibre', 'rope'), boxOf('modulator')]);
      sim.state.caves = { tidewell: { rooms: 1, laid: ['machete', 'lantern'] } };
      for (const item of ['machete', 'modulator'] as const) {
        const [w, ...more] = whereabouts(sim, item);
        expect(more.filter((o) => o.in !== 'source')).toEqual([]);
        expect(['box', 'loose']).toContain(w!.in);
        if (w!.in === 'box') stood++;
        else fell++;
      }
      const kept = whereabouts(sim, 'machete')[0]!.in;
      for (let n = 0; n < 5; n++) {
        put(sim, 'island', { x: FEN.x + 0.5, y: FEN.y + 2.5 });
        plant(sim, 'campfire', FEN.x + n, FEN.y);
        sim.base.refresh();
        die(sim);
        next(sim);
      }
      expect(sim.state.fallen[0]!.left).toBe('grave');
      const at = whereabouts(sim, 'machete');
      expect(at).toHaveLength(1);
      expect(at[0]).toMatchObject(kept === 'box' ? { in: 'source', ...sourceOf(sim, 'machete') } : { in: 'loose' });
      // The sump has not been entered yet, so the modulator lies there from the beginning.
      if (kept === 'box') expect(sim.state.drops.filter((d) => d.item === 'machete')).toHaveLength(1);
    }
    expect(Math.min(fell, stood)).toBeGreaterThan(20);
  });
});

/* Within reach */

it('that falls sends those away who lived in it, and nobody else', () => {
  const { sim, f } = fallen(6);
  const [home, other] = [spawnKept(sim, 'watcher', PINES.x, PINES.y), spawnKept(sim, 'watcher', PINES.x + 2, PINES.y)];
  home.ruin = f.nth;
  fade(sim, f);
  expect(f.left).toBe('grave');
  expect(sim.state.kept.map((k) => k.id)).toEqual([other.id]);
});

describe('remains and journals', () => {
  it('can be got to from the shore when the walls of a ruin stand all around the place', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { sim } = fallen(seed, COAST);
      const s = sim.state;
      s.caves.tidewell = { rooms: 1, laid: ['machete', 'lantern'] };
      // Every wall of the ruin has stayed, and has no gate.
      s.structures = [];
      const [X, Y] = [PINES.x, PINES.y];
      clear(sim, X, Y, 9);
      Object.assign(s.fallen[0]!.journal, { x: X + 1.5, y: Y + 1.5 });
      for (let i = -2; i <= 2; i++) for (const [dx, dy] of [[i, -2], [i, 2], [-2, i], [2, i]] as const) if (!s.structures.some((o) => o.x === X + dx && o.y === Y + dy)) plant(sim, 'stoneWall', X + dx, Y + dy, { ruin: 1 });
      const box = plant(sim, 'storage', X + 1, Y, { ruin: 1, box: boxOf('lantern', 'wood') });
      sim.base.refresh();
      put(sim, 'island', { x: X + 0.5, y: Y + 0.5 });
      s.player.pack = [{ item: 'machete', n: 1 }];
      die(sim);
      next(sim);
      const reach = flood(sim, sim.area, s.player, new Set());
      const ok = (o: { x: number; y: number }) => {
        const t = Math.floor(o.y) * sim.area.w + Math.floor(o.x);
        // The flood does not know of walls.
        return reach.has(t) && !(Math.abs(o.x - X - 0.5) < 2 && Math.abs(o.y - Y - 0.5) < 2) && !sim.base.blocks(sim.area, t, 'player');
      };
      const [, f] = s.fallen;
      for (const o of [f!, f!.journal, s.fallen[0]!.journal, ...s.packs]) expect(ok(o), JSON.stringify(o)).toBe(true);
      expect(s.packs.flatMap((k) => k.pack.map((o) => o.item))).toEqual(['machete']);
      expect(box.box).toEqual(boxOf('wood'));
      expect(whereabouts(sim, 'lantern')).toMatchObject([{ in: 'source', area: 'tidewell' }]);
      expect(gearWrong(sim, { landed: true })).toBeNull();
    }
  });

  it('can be got to in every cave, wherever somebody fell, and the button reads and takes there', () => {
    for (const id of CAVE_IDS) {
      const a = getArea(id);
      for (let seed = 1; seed <= 4; seed++) {
        const sim = newGame({ seed, area: 'island', peaceful: true });
        const all = [...flood(sim, a, a.spawn, new Set(REQUIRED))];
        const t = all[Math.floor((all.length - 1) * (seed / 4))]!;
        put(sim, id, { x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5 });
        sim.state.player.pack = [{ item: 'wood', n: 4 }];
        die(sim);
        next(sim);
        const [f] = sim.state.fallen;
        const reach = flood(sim, a, a.spawn, new Set());
        for (const o of [f!, f!.journal]) expect(reach.has(Math.floor(o.y) * a.w + Math.floor(o.x)), `${id} ${seed}`).toBe(true);
        expect(f!.region).toBeNull();
        put(sim, id, f!.journal);
        sim.state.kept = [];
        const verbs: string[] = [];
        const press = (what: string) => until(sim, 6, () => (verbs.push(...sim.events.map((e) => e.type)), verbs.includes(what)), () => ({ action: sim.state.tick % 20 < 10 }));
        press('read');
        // In a corner of a round room the two may lie on both sides of its wall, a step from one another.
        if (!verbs.includes('packBack') && !atHand(sim, f!.x, f!.y)) put(sim, id, f!);
        sim.state.kept = [];
        press('packBack');
        expect(verbs, `${id} ${seed}`).toEqual(expect.arrayContaining(['packBack', 'read']));
      }
    }
  });

  it('stay free: nothing can be built on them, and nothing grows there', () => {
    const { sim, f } = fallen(7);
    for (const o of [f, f.journal]) {
      sim.state.structures = [];
      sim.base.refresh();
      put(sim, 'island', { x: o.x, y: o.y + 1.6 });
      expect(canPlace(sim, 'wall', Math.floor(o.x), Math.floor(o.y), 0)).toBe('grave');
    }
  });

  it('are read with a press of its own, and from then on it is written down that they have been', () => {
    const { sim, f } = fallen(7);
    sim.state.structures = [];
    sim.base.refresh();
    put(sim, 'island', { x: f.journal.x, y: f.journal.y + 0.8 });
    expect(pickTarget(sim)).toMatchObject({ verb: 'read' });
    const seen: SimEvent[] = [];
    until(sim, 2, () => (seen.push(...sim.events), seen.some((e) => e.type === 'read')), () => ({ action: true }));
    expect(seen.filter((e) => e.type === 'read')).toMatchObject([{ nth: 1, first: true }]);
    expect(f.journal.read).toBe(true);
    // Held down it does not open again.
    run(sim, 3, { action: true });
    expect(sim.events.some((e) => e.type === 'read')).toBe(false);
    run(sim, 0.2);
    seen.length = 0;
    until(sim, 2, () => (seen.push(...sim.events), seen.some((e) => e.type === 'read')), () => ({ action: true }));
    expect(seen.filter((e) => e.type === 'read')).toMatchObject([{ first: false }]);
  });
});

/* From before there were ruins */

describe('a game from before there were ruins', () => {
  /** As version 12 kept it: the dead with their camps standing, and a base circle. */
  function old(change: (s: GameState & { v: number }) => void = () => {}): GameState {
    const sim = newGame({ seed: 9, area: 'island', peaceful: true });
    put(sim, 'island', { x: PINES.x + 0.5, y: PINES.y + 2.5 });
    camp(sim, PINES.x, PINES.y, [boxOf('machete', 'wood')]);
    const pieces = structuredClone(sim.state.structures);
    sim.state.player.pack = [{ item: 'wood', n: 3 }];
    const { home } = sim;
    die(sim);
    next(sim);
    const s = cloneState(sim.state) as GameState & { v: number };
    s.v = 12;
    s.structures = pieces;
    s.drops = [];
    for (const { deeds } of [s.player, ...s.fallen] as { deeds: Partial<Fallen['deeds']> }[]) for (const k of ['out', 'first', 'raids', 'raided', 'mended', 'ruins'] as const) delete deeds[k];
    for (const f of s.fallen as Partial<Fallen>[]) {
      for (const k of ['shore', 'region', 'left', 'dwellers', 'journal'] as const) delete f[k];
      f.home = { area: home!.area, x: home!.x, y: home!.y, r: home!.r } as Fallen['home'];
    }
    change(s);
    return s;
  }
  const open = (s: GameState): GameState => {
    const o = openSave(seal(s, 1, 'a', 'b'), 'b');
    if (!('state' in o)) throw new Error(o.problem);
    return o.state;
  };

  it('has them when it is opened again, with the journal in them', () => {
    const s = open(old());
    expect(s.structures.length).toBeGreaterThan(10);
    expect(s.structures.length).toBeLessThan(40);
    expect(s.structures.every((o) => o.ruin === 1 && o.hp <= STRUCTURES[o.kind].hp * 0.6)).toBe(true);
    expect(s.fallen[0]).toMatchObject({ left: 'ruin', region: 'pinewood', home: { region: 'pinewood' }, journal: { read: false } });
    expect(Math.hypot(s.fallen[0]!.journal.x - PINES.x, s.fallen[0]!.journal.y - PINES.y)).toBeLessThan(7);
    // And the same whenever it is opened, until somebody plays on in it.
    expect(open(old())).toEqual(s);
  });

  it('leaves a camp as it is that the next one lives in by now, and makes a ruin of one that they have left', () => {
    const lives = (s: GameState) => {
      s.structures.push({ ...structuredClone(s.structures[0]!), id: s.nextId++, kind: 'wall', x: PINES.x + 1, y: PINES.y + 1 });
      s.player.deeds.built = 1;
    };
    const s = open(old(lives));
    expect(s.structures.some((o) => o.ruin !== undefined)).toBe(false);
    expect(s.structures).toHaveLength(old(lives).structures.length);
    expect(s.fallen[0]!.left).toBeNull();
    const away = open(old((o) => {
      o.structures.push({ ...structuredClone(o.structures[0]!), id: o.nextId++, kind: 'shelter', x: FEN.x, y: FEN.y });
      Object.assign(o.player.deeds, { built: 1, nights: 2 });
    }));
    expect(away.fallen[0]!.left).toBe('ruin');
    expect(away.structures.filter((o) => o.ruin === undefined)).toHaveLength(1);
  });

  it('knows the camp of somebody who fell with nothing on them', () => {
    const s = open(old((o) => {
      o.fallen[0]!.bags = [];
      o.packs = [];
    }));
    expect(s.fallen[0]!.left).toBe('ruin');
    expect(s.structures.every((o) => o.ruin === 1)).toBe(true);
  });
});

it('a game with ruins, dwellers and journals goes on the same after it was closed', () => {
  const { sim, f } = fallen(11, COAST, [], false);
  f.dwellers = ['watcher', 'caller'];
  let other = reload(sim);
  const input = scriptedInputs(5);
  put(sim, 'island', { x: COAST.x + 20, y: COAST.y - 6 });
  put(other, 'island', { x: COAST.x + 20, y: COAST.y - 6 });
  for (let i = 0; i < 1500; i++) {
    const now = input();
    for (const o of [sim, other]) {
      o.state.player.hp = 100;
      o.step(structuredClone(now));
    }
    if (i % 200 === 7) other = reload(other);
  }
  expect(cloneState(other.state)).toEqual(cloneState(sim.state));
});

const AREAS: AreaId[] = ['island', 'test'];
it.each(AREAS)('a ruin on the map "%s" is part of no map but its own', (area) => {
  const sim = newGame({ seed: 2, area, peaceful: true });
  plant(sim, 'wall', 23, 14);
  sim.base.refresh();
  die(sim);
  next(sim);
  expect(sim.state.fallen[0]!.home!.area).toBe(area);
  expect(sim.state.structures.every((o) => gapTo(o, { x: 23.5, y: 14.5 }) === 0)).toBe(true);
  standAt(sim, 20.5, 14.5);
  run(sim, 1);
});
