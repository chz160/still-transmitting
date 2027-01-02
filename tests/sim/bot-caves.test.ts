import { describe, expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { Signs } from '../../src/audio/signs.ts';
import { CAVE_AIMS, STYLES, type StyleId } from '../../src/data/bot.ts';
import { CAVES } from '../../src/data/caves.ts';
import { before, outing, READY, setOut } from '../helpers/caver.ts';
import { CAVE_IDS } from '../helpers/reach.ts';
import type { CaveId } from '../../src/data/places.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { getArea } from '../../src/sim/world/world.ts';

const ears = () => [new Signs(), new AnimalSigns()];
const SEEDS = [1, 2, 3, 4, 5];
/** The way through the Sump leads out and in again, past a boar that may have come to the mouth in the meantime. Nobody goes near one then, and the bot sees to something else until it has gone, as in a whole game. */
const inTurns = (sim: Sim, id: CaveId) => ({ limit: 1200, until: () => CAVE_AIMS[id].gear.every((item) => sim.state.player.pack.some((o) => o.item === item)) });

describe('the bot goes to the end of a cave with nothing but its Input', () => {
  // From the mouth, on the day on which somebody is expected there, with the gear of that time.
  it.each(CAVE_IDS)('%s, on five seeds, and comes out with what lies there', (id) => {
    const all = SEEDS.map((seed) => {
      const sim = before(id, seed);
      return outing(sim, id, { seed, ears: ears(), ...(id === 'sump' && inTurns(sim, id)) });
    });
    console.log(`${id}: ${all.map((o) => `${o.seconds} s, least health ${o.hp}, ${o.clues} clues`).join('; ')}`);
    for (const [i, o] of all.entries()) {
      const label = `${id}, seed ${SEEDS[i]}: ${JSON.stringify(o)}`;
      expect(o, label).toMatchObject({ back: true, taken: false, wrong: null });
      expect(o.gear, label).toEqual(expect.arrayContaining([...CAVE_AIMS[id].gear]));
      // The end of each: whatever lies there, and in the Choir, where nothing does, every room.
      if (id === 'choir') expect(o.rooms, label).toBe(new Set(CAVES.choir.rows.join('').match(/\d/g)).size);
    }
    // Somebody who goes through all of it, or nearly, finds most of what there is to look at.
    const mean = all.reduce((n, o) => n + o.clues, 0) / all.length;
    const half = getArea(id).cave!.clues.length / 2;
    // What the Sump keeps is on no way through all of it any more (#207). Two of its four clues are off that way, for whoever looks around, and the bot does not when it has what it came for.
    if (id === 'sump') expect(mean).toBeGreaterThanOrEqual(half);
    else expect(mean).toBeGreaterThan(half);
  }, 120_000);

  // By ear it takes other ways and has to fight more often, so some come out for water or a tin and go in again.
  it.each(CAVE_IDS.flatMap((id) => (['normal', 'hard'] as const).map((on) => [id, on] as const)))('%s on %s, without what is not shown there', (id, on) => {
    for (const seed of [3, 4]) {
      const sim = before(id, seed, on);
      const has = () => CAVE_AIMS[id].gear.every((item) => sim.state.player.pack.some((o) => o.item === item));
      const o = outing(sim, id, { seed, ears: ears(), limit: 1200, until: has });
      const label = `${id} on ${on}, seed ${seed}: ${JSON.stringify(o)}`;
      expect(o, label).toMatchObject({ back: true, taken: false, wrong: null });
      expect(o.gear, label).toEqual(expect.arrayContaining([...CAVE_AIMS[id].gear]));
    }
  }, 120_000);

  it.each((Object.keys(STYLES) as StyleId[]).filter((s) => s !== 'careful' && !STYLES[s].learns && STYLES[s].cavesFrom !== null))('also in the style %s', (style) => {
    const o = outing(before('rootcellar', 11), 'rootcellar', { seed: 11, style, ears: ears() });
    expect(o, JSON.stringify(o)).toMatchObject({ back: true, wrong: null });
  }, 60_000);

  // In some games it is hurt by a guard, goes home to rest before it has what the cave keeps, and would come back another day, which `outing` does not wait for: in the Tidewell in 16 of 840 on Normal, and 12
  // before the store (#250). That is so in the Rootcellar as well. Which ones these are changes with every second that anything takes. 21 is one of them since the store has shelves (#239).
  it.each([22, 23, 24])('through all four in order in one game, each with nothing but the key gear that it found before (seed %i)', (seed) => {
    const sim = before('tidewell', seed);
    const p = sim.state.player;
    for (const id of CAVE_IDS) {
      if (id !== 'tidewell') {
        // Some days later, at the next mouth, with fresh supplies. Whatever opens a way is from the caves before.
        const next = before(id, seed).state;
        const own = p.pack.filter((s) => CAVE_IDS.some((c) => CAVE_AIMS[c].gear.includes(s.item)));
        const got = READY[id].gear.filter((item) => CAVE_IDS.some((c) => CAVE_AIMS[c].gear.includes(item)));
        expect(own.map((s) => s.item).sort()).toEqual([...got].sort());
        setOut(sim, id);
        Object.assign(p, { x: next.player.x, y: next.player.y, prevX: next.player.x, prevY: next.player.y, hp: 100, needs: { ...next.player.needs } });
        p.pack = [...own, ...next.player.pack.filter((s) => !own.some((o) => o.item === s.item))];
        Object.assign(sim.state, { animals: next.animals, kept: sim.state.kept.filter((k) => k.post) });
        sim.paths.prepare(sim.area);
      }
      const o = outing(sim, id, { seed, ears: ears(), ...(id === 'sump' && inTurns(sim, id)) });
      expect(o, `${id}: ${JSON.stringify(o)}`).toMatchObject({ back: true, taken: false, wrong: null });
    }
    expect(sim.state.caves.choir!.rooms & (1 << 5)).toBeTruthy();
    expect(sim.state.player.pack.map((s) => s.item)).toEqual(expect.arrayContaining(['machete', 'lantern', 'steelPick', 'filterMask', 'modulator']));
  }, 120_000);
});
