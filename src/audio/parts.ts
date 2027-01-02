import { isSunk } from '../render/sunk.ts';
import { ITEM_PARTS, GROUND_STEPS, HIDES, NODE_PARTS, PIECE_PARTS, SWING_RATES, TOOL_PARTS, type Part } from '../data/sounds.ts';
import { GEAR } from '../data/gear.ts';
import { ITEMS, type ItemId } from '../data/items.ts';
import { NODES } from '../data/nodes.ts';
import { keyTo } from '../sim/pack.ts';
import type { Sim } from '../sim/sim.ts';
import { bestTool } from '../sim/systems/context.ts';
import type { SimEvent } from '../sim/types.ts';
import { G } from '../sim/world/area.ts';

const BY_GROUND = Object.entries(GROUND_STEPS).reduce<Part[]>((all, [ground, part]) => ((all[G[ground as keyof typeof G]] = part), all), []);

const tool = (item: ItemId | null): Part => (item && TOOL_PARTS[item]) || 'with/hands';

/** What the player strikes with at this moment. An arrow lands after the bow is down again. */
function weapon(sim: Sim): Part {
  const { act, weapon } = sim.state.player;
  return tool(act?.kind === 'attack' ? act.weapon : weapon === 'bow' ? 'bow' : null);
}

/** What exactly is heard when this happens: what the tool is and what it meets. Nothing if the plain sound says it all. */
export function partsOf(sim: Sim, e: SimEvent): readonly Part[] | undefined {
  switch (e.type) {
    case 'step':
      // Feet sound like what is seen under them, also where the water is only drawn.
      return [isSunk(sim.area, e.x, e.y) ? 'step/water' : (BY_GROUND[e.ground] ?? 'step/earth')];
    case 'nodeHit': {
      const job = NODES[e.kind].harvest;
      const { barrier } = NODES[e.kind];
      const used = barrier ? keyTo(sim.state.player.pack, barrier) : job === 'chop' || job === 'mine' ? bestTool(sim.state.player, job).item : null;
      return [tool(used), NODE_PARTS[e.kind].hit];
    }
    case 'rummage':
      return [NODE_PARTS[e.kind].hit];
    case 'nodeGone': {
      const { gone } = NODE_PARTS[e.kind];
      return gone && [gone];
    }
    case 'fill':
      return ['water/fill'];
    case 'keptHit':
      return [e.trap ? 'with/point' : weapon(sim), 'on/gear'];
    case 'animalHit':
      return [weapon(sim), HIDES[e.kind]];
    case 'pieceHit':
      // A knock is a sign of its own, and sounds the same on everything.
      return e.knock ? undefined : ['with/club', PIECE_PARTS[e.kind]];
    case 'pieceGone':
      return [e.broken ? (PIECE_PARTS[e.kind] === 'on/rock' ? 'break/rock' : 'break/planks') : 'break/apart'];
    case 'worked':
      if (e.verb === 'feed') return ['fire/feed'];
      if (e.verb !== 'build' && e.verb !== 'repair') return undefined;
      if (e.done && e.verb === 'build' && (e.kind === 'campfire' || e.kind === 'standingTorch')) return ['fire/light'];
      return ['with/hammer', PIECE_PARTS[e.kind]];
    case 'relocated':
      return [PIECE_PARTS[e.kind]];
    case 'pickup':
      return [ITEM_PARTS[e.item] ?? 'get/soft'];
    case 'decoyHit':
      return ['take/metal'];
    case 'crafted':
      return ['use/make'];
    case 'used':
      return GEAR.drinks.has(e.item) ? ['use/drink'] : ITEMS[e.item].kind === 'medicine' ? ['use/bind'] : undefined;
    default:
      return undefined;
  }
}

/** The pitch of the player's own stroke. */
export function swingRate(sim: Sim): number {
  const { act } = sim.state.player;
  return (act?.kind === 'attack' && act.weapon && SWING_RATES[act.weapon]) || 1;
}
