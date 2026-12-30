import { NODES } from '../../data/nodes.ts';
import type { CaveId } from '../../data/places.ts';
import type { Sim } from '../sim.ts';

/**
 * Writes down what the survivor does, as plain numbers and names, for the account that is all that will be left of it (`journal.ts`). Comes last in a tick, and only listens.
 * What can also be done from a page, while the game stands still, never comes by here: that is counted where it is done, as `reclaim` does (`build.ts`).
 */
export function stepDeeds(sim: Sim): void {
  const { attention: { raid }, player: p, tick } = sim.state;
  const { deeds } = p;
  const once = <T>(list: T[], o: T) => void (list.includes(o) || list.push(o));
  for (const e of sim.events) {
    switch (e.type) {
      case 'keptHit':
        // A trap that kills one while its owner is far away is still their doing.
        if (!e.dead) break;
        // The first is only known if nobody can have come before the counting began.
        if (!deeds.beaten && deeds.since === p.ashore.tick) deeds.first.beaten = tick;
        deeds.beaten++;
        break;
      case 'animalHit':
        if (e.dead) deeds.hunted++;
        break;
      case 'worked':
        if (e.verb !== 'build' || !e.done) break;
        if (!deeds.built && deeds.since === p.ashore.tick) deeds.first.built = { kind: e.kind, tick };
        deeds.built++;
        break;
      case 'woke':
        if (e.by === 'dawn') deeds.nights++;
        break;
      case 'region':
        once(deeds.regions, e.region);
        break;
      case 'entered':
        if (sim.area.cave) once(deeds.caves, e.area as CaveId);
        else if (deeds.taken !== null) deeds.out = true;
        break;
      case 'raid':
        deeds.raided = true;
        break;
      case 'looked':
        // Also what somebody else had seen before: this one has now seen it too.
        once(deeds.read, e.clue);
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
  // One that has got what it came for ends as well (`takeAway`), but not like this.
  if (deeds.raided && !p.defeated && (!raid || raid.over)) {
    deeds.raided = false;
    deeds.raids++;
  }
}
