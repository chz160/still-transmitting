import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { AnimalSigns } from '../../src/audio/animalSigns.ts';
import { Signs } from '../../src/audio/signs.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { sees } from '../../src/sim/systems/light.ts';
import { bare, camp } from '../helpers/build.ts';
import { HERD, RAID } from '../helpers/crowd.ts';
import { measureBeside } from '../helpers/yardstick.ts';

/*
 * In a file of its own, because each file has a process of its own. After the other time tests the same looks take 1.3 times as long: by then the compiler
 * has seen the code used in more ways and has to allow for all of them. Nothing else may be measured or played here before.
 */

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8')) as Record<'simTickMeanMs' | 'simTickP99Ms', number>;

/** Drawing asks at up to 60 frames a second and the signs once a tick. All of that together may take this part of the time for a tick. */
const SHARE = 0.1;

/**
 * And this many yards (`helpers/yardstick.ts`), 1.4 times what it takes. Twice as much is too much on any machine, also on one that is so quick that
 * the time above would let it pass, and a slow machine alone changes nothing. Raise one only for something that the player gets for it.
 */
const YARDS = { wood: 2.2, base: 2.05, Pinewood: 4.8 };
const TICKS = 4000;
/** The first is slow, because the code is only being compiled. */
const RUNS = 8;

it.each(['wood', 'base', 'Pinewood'] as const)('finds out who of a full raid can be seen in a small part of the time for a tick, in a %s', (where) => {
  const sim = newGame({ seed: 5, peaceful: true, area: where === 'Pinewood' ? 'island' : 'test' });
  const s = sim.state;
  let far = 13;
  if (where !== 'base') {
    // The thickest part of it, because a blocked view takes the longest.
    const pines = sim.area.nodes.filter((n) => n.kind === 'pine');
    const thick = (n: (typeof pines)[number]) => pines.filter((o) => Math.hypot(o.x - n.x, o.y - n.y) < 10).length;
    const middle = pines.reduce((a, b) => (thick(b) > thick(a) ? b : a));
    Object.assign(s.player, { x: middle.x + 0.7, y: middle.y + 0.7 });
  } else {
    // Its ring of walls lies between the player and everyone.
    expect(camp(bare(sim), 23, 14).length).toBeGreaterThanOrEqual(60);
    Object.assign(s.player, { x: 22.5, y: 13.5 });
    far = 9;
  }
  // Noon, because at night the distance alone answers for most of them.
  s.tick = 150 * 30;
  for (const type of RAID) spawnKept(sim, type, 0, 0);
  // And the animals of the region, which are asked about in the same way.
  if (where === 'Pinewood') for (const kind of HERD) spawnAnimal(sim, kind, 0, 0);
  let hidden = 0;
  const cost = measureBeside(TICKS, RUNS, () => {
    const signs = new Signs();
    const small = new AnimalSigns();
    return {
      before: (i) => {
        s.kept.forEach((k, n) => {
          const a = n * 0.9 + i * 0.01;
          Object.assign(k, { prevX: k.x, prevY: k.y, x: s.player.x + Math.cos(a) * far, y: s.player.y + Math.sin(a) * far });
        });
        s.animals.forEach((an, n) => Object.assign(an, { x: s.player.x + Math.cos(n * 0.45 - i * 0.007) * 11, y: s.player.y + Math.sin(n * 0.45 - i * 0.007) * 11 }));
      },
      work: () => {
        signs.step(sim, () => {});
        small.step(sim);
        for (let frame = 0; frame < 2; frame++) {
          for (const k of s.kept) if (!sees(sim, k)) hidden++;
          for (const an of s.animals) sees(sim, an);
        }
      },
    };
  });
  const share = hidden / (RUNS * TICKS * 2 * RAID.length);
  console.log(`sight in a ${where}: mean ${cost.mean.toFixed(3)} ms, p99 ${cost.p99.toFixed(3)} ms a tick for ${RAID.length} and ${s.animals.length} animals, ${(share * 100).toFixed(0)}% of them hidden`);
  console.log(`sight in a ${where}: ${cost.yards.toFixed(2)} yards of ${(1000 * cost.yard).toFixed(1)} µs, on a machine ${cost.slow.toFixed(2)} times slower than the test machine`);
  expect(share).toBeGreaterThan(0.3);
  expect(cost.yards).toBeLessThan(YARDS[where]);
  // As they would be on the test machine. A quicker one gets no more than that.
  expect(cost.mean / cost.slow).toBeLessThan(budgets.simTickMeanMs * SHARE);
  expect(cost.p99 / cost.slow).toBeLessThan(budgets.simTickP99Ms * SHARE);
});
