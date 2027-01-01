import { ANIMALS } from '../../data/animals.ts';
import { KEPT } from '../../data/enemies.ts';
import { NODES } from '../../data/nodes.ts';
import { DT } from '../../data/tuning.ts';
import type { Sim } from '../sim.ts';
import { heightAt, solidGround } from '../world/area.ts';
import { hurtAnimal } from './animals.ts';
import { spill } from './drops.ts';
import { hurtKept } from './kept.ts';

export function stepArrows(sim: Sim): void {
  const a = sim.area;
  sim.state.arrows = sim.state.arrows.filter((arrow) => {
    if (arrow.area !== a.id) return false;
    const h = heightAt(a, Math.floor(arrow.x), Math.floor(arrow.y));
    const v = Math.hypot(arrow.vx, arrow.vy);
    // Two half steps, because an arrow covers 0.6 m a tick.
    for (let i = 0; i < 2; i++) {
      const nx = arrow.x + (arrow.vx * DT) / 2;
      const ny = arrow.y + (arrow.vy * DT) / 2;
      const tx = Math.floor(nx);
      const ty = Math.floor(ny);
      const n = sim.nodeOn(a, ty * a.w + tx);
      const inNode = n && Math.hypot(n.x - nx, n.y - ny) < NODES[n.kind].radius;
      const wall = heightAt(a, tx, ty) > h + 2 || (solidGround(a, tx, ty) && a.ground[ty * a.w + tx] !== 0) || sim.base.tall(a, ty * a.w + tx) || sim.base.pinched(a, arrow.x, arrow.y, nx, ny);
      if (inNode || wall) {
        land(sim, arrow.x, arrow.y);
        return false;
      }
      arrow.x = nx;
      arrow.y = ny;
      for (const k of sim.state.kept) {
        if (k.area !== a.id || k.mode === 'down' || Math.hypot(k.x - nx, k.y - ny) > KEPT[k.type].radius + 0.25) continue;
        // It goes through him, and on into the dark behind.
        if (k.type === 'steward') {
          if (!arrow.through) hurtKept(sim, k, 0, 0, 0);
          arrow.through = true;
          continue;
        }
        hurtKept(sim, k, arrow.damage, arrow.vx / v, arrow.vy / v);
        land(sim, nx, ny);
        return false;
      }
      for (const an of sim.state.animals) {
        if (an.area !== a.id || an.mode === 'down' || Math.hypot(an.x - nx, an.y - ny) > ANIMALS[an.kind].radius + 0.25) continue;
        hurtAnimal(sim, an, arrow.damage, arrow.vx / v, arrow.vy / v);
        land(sim, nx, ny);
        return false;
      }
    }
    arrow.left -= DT;
    if (arrow.left > 0) return true;
    land(sim, arrow.x, arrow.y);
    return false;
  });
}

/** Two in three can be used again. */
function land(sim: Sim, x: number, y: number): void {
  const a = sim.area;
  if (sim.rng.chance(0.67) && !solidGround(a, Math.floor(x), Math.floor(y))) spill(sim, a.id, x, y, 'arrow', 1, 0.2);
}
