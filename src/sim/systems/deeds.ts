import { NODES } from '../../data/nodes.ts';
import type { CaveId } from '../../data/places.ts';
import type { Sim } from '../sim.ts';

/** Writes down what the survivor does, for the account that is all that will be left of it (#30). Comes last in a tick, and only listens. */
export function stepDeeds(sim: Sim): void {
  const { deeds } = sim.state.player;
  const once = <T>(list: T[], o: T) => void (list.includes(o) || list.push(o));
  for (const e of sim.events) {
    switch (e.type) {
      case 'keptHit':
        // A trap that kills one while its owner is far away is still their doing.
        if (e.dead) deeds.beaten++;
        break;
      case 'animalHit':
        if (e.dead) deeds.hunted++;
        break;
      case 'worked':
        if (e.verb === 'build' && e.done) deeds.built++;
        break;
      case 'woke':
        if (e.by === 'dawn') deeds.nights++;
        break;
      case 'region':
        once(deeds.regions, e.region);
        break;
      case 'entered':
        if (sim.area.cave) once(deeds.caves, e.area as CaveId);
        break;
      case 'looked':
        // Also what somebody else had seen before: this one has now seen it too.
        once(deeds.clues, e.clue);
        break;
      case 'nodeGone': {
        const { area } = sim;
        const name = NODES[e.kind].barrier && area.nodes[area.nodeAt[e.node]!]?.name;
        if (name) once(deeds.opened, `${area.id} ${name}`);
        break;
      }
      default:
    }
  }
}
