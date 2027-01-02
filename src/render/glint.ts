import { Group, Mesh, MeshBasicMaterial, Shape, ShapeGeometry, Vector3, type Quaternion } from 'three';
import { ITEMS } from '../data/items.ts';
import { GATES, STATIONS } from '../data/puzzles.ts';
import type { Sim } from '../sim/sim.ts';
import { inSight } from '../sim/systems/light.ts';
import { inSafe, openStations } from '../sim/systems/puzzles.ts';
import { groundY } from './actors.ts';
import { flashes } from './flashes.ts';

/** Seconds from one glint to the next, and how long it lasts. */
const EVERY = 2.4;
const LASTS = 0.6;
/** How large it is, as a part of the most, for those who want less flashing: it is there all the time. */
const STEADY = 0.7;
/** Metres above the ground, then from there to the right and towards the camera, so that it sits on the edge of the thing and is not lost in it. */
const UP = 0.5;
const STATION_UP = 1;
/** Over the edge of the safe, or nobody would see it who looks at the back of that. */
const SAFE_UP = 1.7;
/** The case in the Sump stands in a pit, and its edge covers more than that from behind. */
const PIT_UP = 2.3;
const BESIDE = new Vector3(0.2, 0, 0.4);
/** From the middle to a tip, and to the notch between two tips. Drawn with four long thin tips, because a plain cross looks like a sign for healing. */
const TIP = 0.34;
const NOTCH = 0.055;

function star(): ShapeGeometry {
  const s = new Shape();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? NOTCH : TIP;
    const a = (i * Math.PI) / 4;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return new ShapeGeometry(s);
}

/**
 * A small star that shows now and then on what there is only one of in the world, and where something can be done at a puzzle, so that it stands out from salvage and furniture. Only where the player sees the
 * thing itself: it gives nothing away about a black room.
 */
export class GlintView {
  readonly group = new Group();
  private stars: Mesh[] = [];
  private material = new MeshBasicMaterial({ name: 'glint', color: 0xfff1c4 });
  private shape = star();
  /** There is none before something is found. This is an example for their program. */
  readonly look = new Mesh(this.shape, this.material);
  private beside = new Vector3();

  update(sim: Sim, time: number, facing: Quaternion): void {
    let n = 0;
    for (const d of sim.state.drops) {
      if (d.area !== sim.area.id || !ITEMS[d.item].required || inSafe(d)) continue;
      const t = ((time + d.id * 0.7) % EVERY) / LASTS;
      if ((t >= 1 && !flashes.steady) || !inSight(sim, d.x, d.y)) continue;
      this.shine(n++, d.x, groundY(sim.area, d.x, d.y) + UP, d.y, t, facing);
    }
    // One for all that is still to be done at a place where several things are done alike.
    const marks = new Set<string>();
    openStations(sim).forEach(({ id, x, y, idle }, i) => {
      const t = ((time + 1.1 + i * 0.5) % EVERY) / LASTS;
      const { mark = id } = STATIONS[id];
      if (idle || marks.has(mark) || !inSight(sim, x, y)) return;
      marks.add(mark);
      if (t < 1 || flashes.steady) this.shine(n++, x, groundY(sim.area, x, y) + (id === 'sumpCase' ? PIT_UP : sim.area.cave && GATES[sim.area.cave.id]?.safe === id ? SAFE_UP : STATION_UP), y, t, facing);
    });
    for (; n < this.stars.length; n++) this.stars[n]!.visible = false;
  }

  private shine(n: number, x: number, y: number, z: number, t: number, facing: Quaternion): void {
    const s = (this.stars[n] ??= this.add());
    s.position.set(x, y, z).add(this.beside.copy(BESIDE).applyQuaternion(facing));
    s.quaternion.copy(facing);
    s.scale.setScalar(flashes.steady ? STEADY : Math.sin(t * Math.PI));
    s.visible = true;
  }

  private add(): Mesh {
    const s = new Mesh(this.shape, this.material);
    this.group.add(s);
    return s;
  }
}
