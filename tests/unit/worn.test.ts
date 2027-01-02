import { Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { DECOY } from '../../src/data/gear.ts';
import { ITEM_IDS, ITEMS, type ItemId } from '../../src/data/items.ts';
import { PlayerView } from '../../src/render/actors.ts';
import { DecoysView } from '../../src/render/decoys.ts';
import { flashes } from '../../src/render/flashes.ts';
import { SHOWN } from '../../src/render/models/worn.ts';
import { newGame } from '../../src/sim/newGame.ts';

const wearing = (...items: ItemId[]) => {
  const { state, area } = newGame({ seed: 1, peaceful: true });
  state.player.pack = items.map((item) => ({ item, n: 1 }));
  return { p: state.player, area };
};
const meshes = (view: PlayerView): number => {
  let n = 0;
  view.group.traverse((o) => void (n += Number(o instanceof Mesh && o.visible)));
  return n;
};

describe('what the player wears', () => {
  it('has a model for everything that is worn, and for the lantern', () => {
    expect([...SHOWN].sort()).toEqual([...ITEM_IDS.filter((id) => ITEMS[id].kind === 'worn'), 'lantern', 'filterMask'].filter((id, i, all) => all.indexOf(id) === i).sort());
  });

  it('is one mesh with the body, however much it is, and only made anew when it changes', () => {
    const view = new PlayerView(new MeshBasicMaterial());
    const { p, area } = wearing();
    const see = (masked = false) => {
      view.sync(p, area, 1, 1 / 60, { masked });
      return view.figure.mesh.geometry;
    };
    const bare = see();
    const [n, size] = [meshes(view), bare.getIndex()!.count];
    let last = bare;
    for (const item of SHOWN) {
      p.pack.push({ item, n: 1 });
      const now = see();
      expect(now, item).not.toBe(last);
      expect(now.getIndex()!.count, item).toBeGreaterThan(last.getIndex()!.count);
      expect(meshes(view), item).toBe(n);
      expect(see()).toBe(now);
      last = now;
    }
    // Every block of it hangs on a bone that the figure has.
    const bones = view.figure.bones.length;
    expect(Math.max(...(last.getAttribute('skinIndex').array as Uint8Array))).toBeLessThan(bones);
    expect(see(true)).not.toBe(last);
    p.pack.length = 0;
    expect(see()).toBe(bare);
    expect(bare.getIndex()!.count).toBe(size);
  });
});

describe('a decoy on the ground', () => {
  /** How far its ring is out and how much the tin leans, at the beginning of a beat and later in it. */
  const at = (beat: number, { calm = false, steady = false } = {}) => {
    const sim = newGame({ seed: 1, peaceful: true, difficulty: 'easy' });
    const { x, y } = sim.state.player;
    sim.state.decoys = [{ id: 1, area: sim.area.id, x: x + 1, y, from: { x, y }, air: 0, left: DECOY.rattles - 3 - beat, blows: 3, told: false }];
    const view = new DecoysView(new MeshBasicMaterial());
    flashes.steady = steady;
    view.update(sim, 0, calm);
    flashes.steady = false;
    const m = view.tins.mesh.instanceMatrix.array;
    const { visible, geometry } = view.rings.mesh;
    const { position, color } = geometry.attributes;
    // Every second corner is on the outside.
    return { lean: Math.acos(Math.min(1, m[5]!)), hop: m[13]!, ring: Math.hypot(position!.getX(1) - x - 1, position!.getZ(1) - y), shine: color!.getW(1), seen: visible };
  };
  const beats = Array.from({ length: 40 }, (_, i) => i / 40);
  const range = (all: number[]) => Math.max(...all) - Math.min(...all);

  it('shakes with every beat, and a ring goes out from it', () => {
    const all = beats.map((b) => at(b));
    expect(range(all.map((o) => o.lean))).toBeGreaterThan(0.2);
    expect(range(all.map((o) => o.hop))).toBeGreaterThan(0.05);
    expect(all.every((o) => o.seen)).toBe(true);
    expect(all.at(-1)!.ring).toBeGreaterThan(all[0]!.ring * 3);
  });

  it('has a ring that stays as it is with less flashing', () => {
    const all = beats.map((b) => at(b, { steady: true }));
    expect(range(all.map((o) => o.ring))).toBe(0);
    expect(range(all.map((o) => o.shine))).toBe(0);
    expect(all[0]!.shine).toBeGreaterThan(0.4);
  });

  it('is three draw calls with its shadow, however many there are, and none when they are gone', () => {
    const sim = newGame({ seed: 1, peaceful: true, difficulty: 'easy' });
    const { x, y } = sim.state.player;
    const view = new DecoysView(new MeshBasicMaterial());
    const drawn = () => (view.group.children as Mesh[]).filter((m) => m.visible).length;
    expect(drawn()).toBe(0);
    for (const n of [1, 5, 12]) {
      sim.state.decoys = Array.from({ length: n }, (_, i) => ({ id: i + 1, area: sim.area.id, x: x + i * 0.1, y, from: { x, y }, air: 0, left: 5, blows: 3, told: false }));
      view.update(sim, 0, false);
      // One for the tins, which are drawn once more for their shadows, and one for the rings.
      expect(drawn(), `${n}`).toBe(2);
      expect(view.tins.mesh.count).toBe(n);
      expect(view.rings.mesh.geometry.drawRange.count).toBe(n * 24 * 6);
    }
    view.reset();
    expect(drawn()).toBe(0);
  });

  it('only leans over once a beat with less shaking', () => {
    const all = beats.map((b) => at(b, { calm: true }));
    expect(range(all.map((o) => o.hop))).toBe(0);
    const lean = all.map((o) => o.lean);
    expect(lean.filter((v, i) => i > 0 && i < lean.length - 1 && v > lean[i - 1]! && v >= lean[i + 1]!)).toHaveLength(1);
  });
});
