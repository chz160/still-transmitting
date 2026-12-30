import { MeshBasicMaterial, Vector3, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { StructuresView } from '../../src/render/structures.ts';
import { rangesOf } from '../../src/render/voxel.ts';
import type { View } from '../../src/render/props.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import type { Point } from '../../src/sim/path.ts';
import type { LostPack } from '../../src/sim/types.ts';
import { raise, standAt } from '../helpers/build.ts';

/** The camera above a place. */
const above = (x: number, z: number): View => ({ x, y: 0, z, yaw: 0, halfW: 12, halfH: 8, leanX: 0.5, leanZ: 0.3 });
/** Where each heap is in the picture, by the matrix that it is drawn with. */
function drawn(view: StructuresView, { state, area }: Sim): (Point & { id: number })[] {
  return state.packs.filter((k) => k.area === area.id).map(({ id }) => {
    const at = new Vector3().setFromMatrixPosition(view.remains.modelOf(id)!.matrix);
    return { id, x: at.x, y: at.z };
  });
}
const lying = ({ state, area }: Sim) => state.packs.filter((k) => k.area === area.id).map(({ id, x, y }) => ({ id, x, y }));

describe('a heap', () => {
  it('is drawn where it lies, also after it was moved out of closed walls while somebody else came ashore', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const view = new StructuresView(new MeshBasicMaterial());
    const s = sim.state;
    const die = () => {
      Object.assign(s.player, { captured: true, defeated: true, hp: 0, cause: 'boar', pack: [{ item: 'machete', n: 1 }] });
      applyNow(sim, [{ type: 'next' }]);
      view.update(sim, above(72.5, 114), 0);
    };
    standAt(sim, 72.5, 110.5);
    die();
    expect(drawn(view, sim)).toEqual(lying(sim));
    const was = { ...s.packs[0]! };
    for (const n of sim.area.nodes) if (Math.hypot(n.x - 72, n.y - 110) < 6) sim.nodeChange('island', n.tile).back = 1e9;
    // Nothing can be built on a journal, so this one lies outside.
    Object.assign(s.fallen[0]!.journal, { x: 72.5, y: 118.5 });
    for (let i = -2; i <= 2; i++) for (const [x, y] of [[i, -2], [i, 2], [-2, i], [2, i]] as const) if (!sim.base.at(sim.area, (110 + y) * sim.area.w + 72 + x)) raise(sim, 'wall', 72 + x, 110 + y);
    // Those of the second one would fall in part when they die. These belong to a ruin already.
    for (const o of s.structures) o.ruin = 1;
    standAt(sim, 72.5, 120.5);
    die();
    expect(Math.hypot(s.packs[0]!.x - was.x, s.packs[0]!.y - was.y)).toBeGreaterThan(1);
    expect(s.packs).toHaveLength(2);
    expect(drawn(view, sim)).toEqual(lying(sim));
  });

  it('looks different once something has been taken out of it, and whole again with another pack on top, still in one draw call with the others', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const view = new StructuresView(new MeshBasicMaterial());
    const meshes = () => view.group.children.filter((o) => o.visible) as Mesh[];
    const heaps = [0, 1].map((i): LostPack => ({ id: 50 + i, area: 'island', x: 68.5 + 2 * i, y: 110.5, pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null }));
    sim.state.packs.push(...heaps);
    const look = () => {
      view.update(sim, above(70, 110), 0);
      const { geometry } = view.remains.modelOf(50)!;
      geometry.computeBoundingBox();
      return { geometry, high: geometry.boundingBox!.max.y };
    };
    const whole = look();
    const drawn = meshes()[0]!.geometry;
    heaps[0]!.opened = true;
    const rest = look();
    // Told from the other by its outline: it has sunk down to half the height.
    expect(rest.high).toBeLessThan(whole.high * 0.55);
    expect(meshes()).toHaveLength(1);
    // The mesh was made again, at once.
    expect(meshes()[0]!.geometry).not.toBe(drawn);
    expect(view.remains.modelOf(51)!.geometry).toBe(whole.geometry);
    delete heaps[0]!.opened;
    expect(look().geometry).toBe(whole.geometry);
  });

  it('is one draw call and one shadow together with all others, and none where there is none or where nobody looks', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const view = new StructuresView(new MeshBasicMaterial());
    const meshes = () => view.group.children.filter((o) => o.visible) as Mesh[];
    const here = above(70, 110);
    const triangles = () => rangesOf(meshes()[0]!.geometry).main[1] / 3;
    view.update(sim, here, 0);
    expect(meshes()).toHaveLength(0);
    const bag = (i: number) => ({ id: 50 + i, area: 'island' as const, x: 60.5 + i, y: 110.5, pack: [{ item: 'wood' as const, n: 1 }], weapon: null, quick: null });
    sim.state.packs.push(bag(0));
    view.update(sim, here, 0);
    const one = triangles();
    for (let i = 1; i < 20; i++) sim.state.packs.push(bag(i));
    view.update(sim, here, 0);
    expect(meshes()).toHaveLength(1);
    expect(triangles()).toBe(one * 20);
    expect(meshes()[0]!.castShadow).toBe(true);
    expect(rangesOf(meshes()[0]!.geometry).shadow[1]).toBeGreaterThan(0);
    expect(drawn(view, sim)).toEqual(lying(sim));
    view.update(sim, above(150, 40), 0);
    expect(meshes()).toHaveLength(0);
    view.update(sim, here, 0);
    sim.state.packs = sim.state.packs.slice(0, 1);
    view.update(sim, here, 0);
    expect(triangles()).toBe(one);
    expect(drawn(view, sim)).toEqual(lying(sim));
    sim.state.packs = [];
    view.update(sim, here, 0);
    expect(meshes()).toHaveLength(0);
  });

  it('is drawn where it lies in another game on the same map, whose heap has the same number', () => {
    const view = new StructuresView(new MeshBasicMaterial());
    for (const x of [72.5, 80.5]) {
      const sim = newGame({ seed: 2, area: 'island', peaceful: true });
      sim.state.packs.push({ id: 5, area: 'island', x, y: 110.5, pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null });
      view.update(sim, above(x, 110), 0);
      expect(drawn(view, sim)).toEqual([{ id: 5, x, y: 110.5 }]);
    }
  });
});
