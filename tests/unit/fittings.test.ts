import { MeshBasicMaterial, Vector3, type InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { FittingsView } from '../../src/render/fittings.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import type { Point } from '../../src/sim/path.ts';
import { raise, standAt } from '../helpers/build.ts';

/** Where each heap is in the picture, by the matrix that it is drawn with. */
function drawn(view: FittingsView, { state, area }: Sim): (Point & { id: number })[] {
  return state.packs.filter((k) => k.area === area.id).map(({ id }) => {
    const at = new Vector3().setFromMatrixPosition(view.modelOf(id)!.matrix);
    return { id, x: at.x, y: at.z };
  });
}
const lying = ({ state, area }: Sim) => state.packs.filter((k) => k.area === area.id).map(({ id, x, y }) => ({ id, x, y }));

describe('a heap', () => {
  it('is drawn where it lies, also after it was moved out of closed walls while somebody else came ashore', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const view = new FittingsView(new MeshBasicMaterial());
    const s = sim.state;
    const die = () => {
      Object.assign(s.player, { captured: true, defeated: true, hp: 0, cause: 'boar', pack: [{ item: 'machete', n: 1 }] });
      applyNow(sim, [{ type: 'next' }]);
      view.update(sim);
    };
    standAt(sim, 72.5, 110.5);
    die();
    expect(drawn(view, sim)).toEqual(lying(sim));
    const was = { ...s.packs[0]! };
    for (const n of sim.area.nodes) if (Math.hypot(n.x - 72, n.y - 110) < 6) sim.nodeChange('island', n.tile).back = 1e9;
    for (let i = -2; i <= 2; i++) for (const [x, y] of [[i, -2], [i, 2], [-2, i], [2, i]] as const) if (!sim.base.at(sim.area, (110 + y) * sim.area.w + 72 + x)) raise(sim, 'wall', 72 + x, 110 + y);
    standAt(sim, 72.5, 120.5);
    die();
    expect(Math.hypot(s.packs[0]!.x - was.x, s.packs[0]!.y - was.y)).toBeGreaterThan(1);
    expect(s.packs).toHaveLength(2);
    expect(drawn(view, sim)).toEqual(lying(sim));
    expect(view.shown).toBe(2);
  });

  it('is one draw call and one shadow together with all others, and none where there is none', () => {
    const sim = newGame({ seed: 2, area: 'island', peaceful: true });
    const view = new FittingsView(new MeshBasicMaterial());
    const meshes = () => view.group.children.filter((o) => o.visible) as InstancedMesh[];
    view.update(sim);
    expect(meshes()).toHaveLength(0);
    // More than it has room for at first.
    for (let i = 0; i < 20; i++) sim.state.packs.push({ id: 50 + i, area: 'island', x: 60.5 + i, y: 110.5, pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null });
    view.update(sim);
    expect(meshes()).toHaveLength(1);
    const [mesh] = meshes();
    expect(mesh!.count).toBe(20);
    expect(drawn(view, sim)).toEqual(lying(sim));
    // It goes by where they are whether the camera sees any of them.
    expect(mesh!.frustumCulled).toBe(true);
    for (const { x, y } of sim.state.packs) expect(mesh!.boundingSphere!.containsPoint(new Vector3(x, mesh!.boundingSphere!.center.y, y))).toBe(true);
    sim.state.packs = sim.state.packs.slice(0, 1);
    view.update(sim);
    expect(meshes().map((o) => o.count)).toEqual([1]);
    expect(drawn(view, sim)).toEqual(lying(sim));
    sim.state.packs = [];
    view.update(sim);
    expect(meshes()).toHaveLength(0);
    expect(view.shown).toBe(0);
  });

  it('is drawn where it lies in another game on the same map, whose heap has the same number', () => {
    const view = new FittingsView(new MeshBasicMaterial());
    for (const x of [72.5, 80.5]) {
      const sim = newGame({ seed: 2, area: 'island', peaceful: true });
      sim.state.packs.push({ id: 5, area: 'island', x, y: 110.5, pack: [{ item: 'wood', n: 1 }], weapon: null, quick: null });
      view.update(sim);
      expect(drawn(view, sim)).toEqual([{ id: 5, x, y: 110.5 }]);
    }
  });
});
